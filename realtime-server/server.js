const crypto = require('crypto');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const Redis = require('ioredis');
const { createAdapter } = require('@socket.io/redis-adapter');
const authority = require('./lib/realtime-authority.js');
const { verifyDonationToken } = require('./lib/realtime-control-token.js');
const bannedWords = require('./lib/banned-words.js');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const RATE_LIMIT_WINDOW_MS = 1000;
const RATE_LIMIT_MAX_EVENTS = 3;
const STATE_TTL_SECONDS = 86400;
const MAX_MESSAGE_LENGTH = 500;
const MAX_NAME_LENGTH = 30;
const MAX_HISTORY_MESSAGES = 500;
const RESERVED_NAMES = new Set(['system', 'singer', 'admin']);
// Chat moderation (in memory, no Redis round trip per message)
const SEND_INTERVAL_MS = 2000; // one audience message per person per 2 s
const DUPLICATE_WINDOW_MS = 30000; // the same text again within 30 s is refused
const MODERATION_PRUNE_MS = 60000;

const DEFAULT_ORIGINS = [
  'https://minimic.minibig.pw',
  'https://busking.minibig.pw',
];
const DEV_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000'];

// Set ALLOWED_ORIGINS to override, e.g. to add a Cloud Run preview URL. Separate
// entries with ';' (or spaces/commas). Use ';' in Cloud Run deploys: the deploy
// action splits env_vars on commas, which silently truncated the list before.
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(/[;,\s]+/).map((origin) => origin.trim()).filter(Boolean)
  : [...DEFAULT_ORIGINS, ...(IS_PRODUCTION ? [] : DEV_ORIGINS)];

// Fail fast: without the shared secret no owner can be recognised, and a
// built-in default would let anyone mint owner tokens.
if (IS_PRODUCTION && !process.env.REALTIME_CONTROL_TOKEN_SECRET) {
  console.error('FATAL: REALTIME_CONTROL_TOKEN_SECRET is not set. Refusing to start in production.');
  process.exit(1);
}

function checkOrigin(origin, callback) {
  // Requests without an Origin header are not browsers (health checks, server-to-server)
  if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
  console.warn(`Blocked CORS request from origin: ${origin}`);
  callback(new Error('Not allowed by CORS'));
}

const corsOptions = { origin: checkOrigin, methods: ['GET', 'POST'] };

const app = express();
app.disable('x-powered-by');
app.use(cors(corsOptions));
// Cloud Run's front end reserves /healthz (answers with Google's own 404), so
// /health is the externally reachable check; /healthz is kept for local tools.
app.get(['/health', '/healthz'], (_req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, { cors: corsOptions, maxHttpBufferSize: 16 * 1024 });

const redisClient = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
redisClient.on('error', (err) => console.error('Redis Client Error', err.message));
redisClient.on('connect', () => console.log('Connected to Redis'));

const subClient = redisClient.duplicate();
subClient.on('error', (err) => console.error('Redis Sub Client Error', err.message));
io.adapter(createAdapter(redisClient, subClient));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Per-socket rate limiting. A socket lives on exactly one instance, so in-memory is correct.
const rateLimitStore = new Map();

function checkRateLimit(socketId, eventType) {
  const now = Date.now();
  const key = `${socketId}:${eventType}`;
  let record = rateLimitStore.get(key);

  if (!record || now - record.windowStart > RATE_LIMIT_WINDOW_MS) {
    record = { count: 0, windowStart: now };
    rateLimitStore.set(key, record);
  }

  record.count++;
  return record.count <= RATE_LIMIT_MAX_EVENTS;
}

function clearRateLimits(socketId) {
  for (const key of rateLimitStore.keys()) {
    if (key.startsWith(`${socketId}:`)) rateLimitStore.delete(key);
  }
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  // Strip control characters, collapse whitespace
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function sanitizeUsername(value, isOwner) {
  const name = cleanText(value, MAX_NAME_LENGTH);
  if (!name) return isOwner ? 'Singer' : 'Guest';
  // Audience members cannot pose as the system or the singer
  if (!isOwner && RESERVED_NAMES.has(name.toLowerCase())) return 'Guest';
  return name;
}

function sanitizeAvatar(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    return JSON.stringify(value).length <= 1024 ? value : null;
  } catch {
    return null;
  }
}

function validPerformanceId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 100;
}

const statusKey = (performanceId) => `live_status:${performanceId}`;
const historyKey = (performanceId) => `live_history:${performanceId}`;
const capacityKey = (performanceId) => `live_capacity:${performanceId}`;
const bannedWordsKey = (performanceId) => `live_banned_words:${performanceId}`;
const kickedKey = (performanceId) => `live_kicked:${performanceId}`;

async function getChatStatus(performanceId) {
  return (await redisClient.get(statusKey(performanceId))) || 'closed';
}

async function setChatStatus(performanceId, status) {
  await redisClient.set(statusKey(performanceId), status, 'EX', STATE_TTL_SECONDS);
  io.in(performanceId).emit('chat_status', { status });
}

async function broadcastAndStore(performanceId, message) {
  // Every stored message carries a server-assigned id so it can be deleted
  // later (and identified in a future chat-log export).
  const messageObj = { id: crypto.randomUUID(), ...message };
  try {
    const key = historyKey(performanceId);
    await redisClient
      .multi()
      .rpush(key, JSON.stringify(messageObj))
      .ltrim(key, -MAX_HISTORY_MESSAGES, -1)
      .expire(key, STATE_TTL_SECONDS)
      .exec();
  } catch (err) {
    console.error('Failed to store history:', err.message);
  }
  io.in(performanceId).emit('receive_message', messageObj);
}

function systemMessage(performanceId, message, extra = {}) {
  return {
    performanceId,
    author: 'System',
    message,
    timestamp: new Date().toISOString(),
    type: 'system',
    ...extra,
  };
}

async function countAudience(performanceId) {
  const sockets = await io.in(performanceId).fetchSockets();
  return sockets.filter((s) => s.data && s.data.authority && s.data.authority.role === 'audience').length;
}

/**
 * Owner-only actions. The role was fixed by the server at join time from a signed
 * control token (socket.data.authority); a role claimed in the event payload is ignored.
 */
function authorizeOwnerControl(socket, data) {
  return authority.authorizeOwnerControl(socket.data && socket.data.authority, {
    performanceId: data && data.performanceId,
    controlToken: data && data.controlToken,
  });
}

function rejectUnauthorized(socket, event, reason) {
  console.warn(`Unauthorized ${event} attempt from ${socket.id} (${reason})`);
  socket.emit('authorization_error', { event, code: 'FORBIDDEN', message: 'Not authorized.' });
}

function isInRoom(socket, performanceId) {
  return Boolean(socket.data && socket.data.authority && socket.data.authority.performanceId === performanceId);
}

/** Wraps a handler so a thrown error (e.g. Redis down) can never crash the process. */
function safe(event, handler) {
  return async (data) => {
    try {
      await handler(data && typeof data === 'object' ? data : {});
    } catch (err) {
      console.error(`Handler ${event} failed:`, err);
    }
  };
}

// ---------------------------------------------------------------------------
// Moderation helpers
// ---------------------------------------------------------------------------
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

/**
 * A guest has no account, so the browser keeps a random key in localStorage and
 * sends it on join. The server never stores the raw key: it keeps its hash, and
 * messages carry a per-room id derived from that hash, so the singer can point
 * at a person without learning anything that works in another room.
 */
function guestHashOf(guestKey) {
  if (typeof guestKey !== 'string' || guestKey.length < 16 || guestKey.length > 100) return null;
  return sha256(`guest:${guestKey}`);
}

function senderIdFor(performanceId, guestHash, socketId) {
  return sha256(`${performanceId}:${guestHash || `socket:${socketId}`}`).slice(0, 24);
}

const validSenderId = (value) => typeof value === 'string' && /^[0-9a-f]{24}$/.test(value);
const validMessageId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 64;

// Per person, per room: last attempt time and last accepted text.
const sendState = new Map();
// Per room: the singer's own banned words, already normalised.
const roomBannedWords = new Map();

function checkSendAllowed(performanceId, senderId, normalizedText, now = Date.now()) {
  const key = `${performanceId}:${senderId}`;
  const state = sendState.get(key) || { lastAttemptAt: 0, lastText: null, lastTextAt: 0 };
  if (now - state.lastAttemptAt < SEND_INTERVAL_MS) return 'TOO_FAST';
  state.lastAttemptAt = now;
  sendState.set(key, state);
  if (normalizedText && state.lastText === normalizedText && now - state.lastTextAt < DUPLICATE_WINDOW_MS) {
    return 'DUPLICATE';
  }
  return null;
}

function rememberSentText(performanceId, senderId, normalizedText, now = Date.now()) {
  const state = sendState.get(`${performanceId}:${senderId}`);
  if (state) {
    state.lastText = normalizedText;
    state.lastTextAt = now;
  }
}

function cacheBannedWords(performanceId, words) {
  roomBannedWords.set(performanceId, {
    words,
    compiled: bannedWords.compileWords(words),
    touchedAt: Date.now(),
  });
}

// Drop idle entries so the maps cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [key, state] of sendState) {
    if (now - Math.max(state.lastAttemptAt, state.lastTextAt) > DUPLICATE_WINDOW_MS) sendState.delete(key);
  }
  for (const [key, entry] of roomBannedWords) {
    if (now - entry.touchedAt > STATE_TTL_SECONDS * 1000) roomBannedWords.delete(key);
  }
}, MODERATION_PRUNE_MS).unref();

// With several instances, a change on one instance updates the others' caches.
io.on('banned_words_changed', (payload) => {
  if (payload && validPerformanceId(payload.performanceId) && Array.isArray(payload.words)) {
    cacheBannedWords(payload.performanceId, bannedWords.sanitizeCustomWords(payload.words));
  }
});

function rejectMessage(socket, code) {
  socket.emit('message_rejected', { code });
}

// ---------------------------------------------------------------------------
// Socket handlers
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  socket.on('join_room', safe('join_room', async (data) => {
    const { performanceId, controlToken } = data;
    if (!validPerformanceId(performanceId)) return;

    const previous = socket.data && socket.data.authority;
    const wasOwnerHere = Boolean(previous && previous.role === 'owner' && previous.performanceId === performanceId);

    // SECURITY: role comes from the signed control token, never from the payload.
    const joinAuthority = authority.resolveJoinAuthority({ performanceId, controlToken });
    const isOwner = joinAuthority.isOwner || wasOwnerHere;
    const syncOnly = !isOwner && data.syncOnly === true;
    const alreadyChatting = Boolean(socket.data && socket.data.chatJoined && isInRoom(socket, performanceId));

    if (joinAuthority.isOwner) {
      // The owner's token carries the room capacity configured for the performance
      await redisClient.set(capacityKey(performanceId), String(joinAuthority.capacity), 'EX', STATE_TTL_SECONDS);
    }

    const guestHash = isOwner ? null : guestHashOf(data.guestKey);
    const senderId = senderIdFor(performanceId, guestHash, socket.id);

    // A person the singer removed cannot join the chat again during this performance
    // (watching the page with a sync-only connection is still allowed).
    if (!isOwner && !syncOnly && (await redisClient.sismember(kickedKey(performanceId), senderId))) {
      socket.emit('kicked', { performanceId });
      return;
    }

    if (!isOwner && !syncOnly && !alreadyChatting) {
      const capacity = parseInt(await redisClient.get(capacityKey(performanceId)), 10) || authority.DEFAULT_CAPACITY;
      const sockets = await io.in(performanceId).fetchSockets();
      const chatters = sockets.filter((s) => s.id !== socket.id && s.data && s.data.chatJoined && !s.data.isOwner).length;
      if (chatters >= capacity) {
        socket.emit('join_error', { code: 'ROOM_FULL', message: 'The chat room is full.' });
        return;
      }
    }

    // Leave a previously joined room so one socket is never counted twice
    if (previous && previous.performanceId && previous.performanceId !== performanceId) {
      socket.leave(previous.performanceId);
    }

    socket.data = {
      authority: {
        role: isOwner ? 'owner' : 'audience',
        performanceId,
        actorUserId: joinAuthority.isOwner ? joinAuthority.actorUserId : (wasOwnerHere ? previous.actorUserId : null),
      },
      isOwner,
      username: sanitizeUsername(data.username, isOwner),
      avatarConfig: sanitizeAvatar(data.avatarConfig),
      chatJoined: !syncOnly || alreadyChatting,
      guestHash,
      senderId,
    };

    // Load the singer's banned words once per room per instance; messages then
    // only read the in-memory copy.
    if (!roomBannedWords.has(performanceId)) {
      const stored = await redisClient.get(bannedWordsKey(performanceId));
      let words = [];
      try { words = bannedWords.sanitizeCustomWords(JSON.parse(stored || '[]')); } catch { /* ignore */ }
      // set_banned_words may have filled the cache while we were waiting
      if (!roomBannedWords.has(performanceId)) cacheBannedWords(performanceId, words);
    }

    socket.join(performanceId);

    io.in(performanceId).emit('update_viewing_count', { count: await countAudience(performanceId) });

    const status = await getChatStatus(performanceId);
    socket.emit('chat_status', { status });

    if (status === 'open' || isOwner) {
      const raw = await redisClient.lrange(historyKey(performanceId), 0, -1);
      const history = [];
      for (const item of raw) {
        try { history.push(JSON.parse(item)); } catch { /* skip corrupt entry */ }
      }
      socket.emit('load_history', history);
    } else {
      socket.emit('load_history', []);
    }
  }));

  socket.on('open_chat', safe('open_chat', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'open_chat', decision.reason);
    if (!checkRateLimit(socket.id, 'open_chat')) return;

    const { performanceId } = data;
    await setChatStatus(performanceId, 'open');
    await broadcastAndStore(performanceId, systemMessage(performanceId, 'Chat is now open!', { code: 'CHAT_OPENED' }));
  }));

  socket.on('chat_status_toggled', safe('chat_status_toggled', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'chat_status_toggled', decision.reason);
    if (!checkRateLimit(socket.id, 'chat_status_toggled')) return;

    const { performanceId } = data;
    const enabled = data.enabled === true;
    await setChatStatus(performanceId, enabled ? 'open' : 'closed');
    if (enabled) {
      await broadcastAndStore(performanceId, systemMessage(performanceId, 'Chat is now open!', { code: 'CHAT_OPENED' }));
    }
  }));

  socket.on('send_message', safe('send_message', async (data) => {
    const { performanceId } = data;
    if (!validPerformanceId(performanceId) || !isInRoom(socket, performanceId)) return;
    if (!checkRateLimit(socket.id, 'send_message')) return; // silently drop

    const isOwner = socket.data.isOwner === true;
    if (!isOwner) {
      if (!socket.data.chatJoined) return;
      if ((await getChatStatus(performanceId)) !== 'open') return;
    }

    const message = cleanText(data.message, MAX_MESSAGE_LENGTH);
    if (!message) return;

    const senderId = socket.data.senderId || senderIdFor(performanceId, null, socket.id);
    if (!isOwner) {
      // Flood and word checks apply to the audience; the singer is exempt.
      const normalized = bannedWords.normalizeForMatch(message);
      const tooFastOrRepeated = checkSendAllowed(performanceId, senderId, normalized);
      if (tooFastOrRepeated) return rejectMessage(socket, tooFastOrRepeated);
      const custom = roomBannedWords.get(performanceId);
      if (bannedWords.containsBannedWord(message, custom ? custom.compiled : [])) {
        return rejectMessage(socket, 'BANNED_WORD');
      }
      rememberSentText(performanceId, senderId, normalized);
    }

    // Author, role and timestamp are set by the server, not copied from the payload
    await broadcastAndStore(performanceId, {
      performanceId,
      author: socket.data.username,
      message,
      timestamp: new Date().toISOString(),
      type: isOwner ? 'singer' : 'audience',
      avatarConfig: socket.data.avatarConfig,
      ...(isOwner ? {} : { senderId }),
    });
  }));

  socket.on('set_banned_words', safe('set_banned_words', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'set_banned_words', decision.reason);
    if (!checkRateLimit(socket.id, 'set_banned_words')) return;

    const { performanceId } = data;
    const words = bannedWords.sanitizeCustomWords(data.words);
    cacheBannedWords(performanceId, words);
    io.serverSideEmit('banned_words_changed', { performanceId, words });
    // One write per change, kept as long as the rest of the room state
    await redisClient.set(bannedWordsKey(performanceId), JSON.stringify(words), 'EX', STATE_TTL_SECONDS);
    socket.emit('banned_words_updated', { performanceId, words });
  }));

  socket.on('delete_message', safe('delete_message', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'delete_message', decision.reason);
    if (!checkRateLimit(socket.id, 'delete_message')) return;

    const { performanceId, messageId } = data;
    if (!validMessageId(messageId)) return;

    const key = historyKey(performanceId);
    const raw = await redisClient.lrange(key, 0, -1);
    for (const item of raw) {
      let parsed;
      try { parsed = JSON.parse(item); } catch { continue; }
      if (parsed && parsed.id === messageId) {
        await redisClient.lrem(key, 1, item);
        break;
      }
    }
    // Broadcast even if it was not in history (e.g. already trimmed) so screens agree
    io.in(performanceId).emit('message_deleted', { performanceId, messageId });
  }));

  socket.on('kick_user', safe('kick_user', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'kick_user', decision.reason);
    if (!checkRateLimit(socket.id, 'kick_user')) return;

    const { performanceId, senderId } = data;
    if (!validSenderId(senderId)) return;

    const key = kickedKey(performanceId);
    await redisClient.multi().sadd(key, senderId).expire(key, STATE_TTL_SECONDS).exec();

    const sockets = await io.in(performanceId).fetchSockets();
    for (const target of sockets) {
      if (target.data && !target.data.isOwner && target.data.senderId === senderId) {
        target.emit('kicked', { performanceId });
        target.disconnect();
      }
    }
    socket.emit('user_kicked', { performanceId, senderId });
  }));

  socket.on('system_alert', safe('system_alert', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'system_alert', decision.reason);
    if (!checkRateLimit(socket.id, 'system_alert')) return;

    const { performanceId } = data;
    const message = cleanText(data.message, MAX_MESSAGE_LENGTH);
    if (!message) return;

    await broadcastAndStore(performanceId, systemMessage(performanceId, message, { isAlert: true }));
  }));

  socket.on('song_requested', safe('song_requested', async (data) => {
    const { performanceId } = data;
    if (!validPerformanceId(performanceId) || !isInRoom(socket, performanceId)) return;
    if (!checkRateLimit(socket.id, 'song_requested')) return;

    const title = cleanText(data.title, 200);
    if (!title) return;
    const artist = cleanText(data.artist, 200);
    const username = sanitizeUsername(data.username || socket.data.username, false);

    await broadcastAndStore(
      performanceId,
      systemMessage(performanceId, `🎵 ${title}${artist ? ` - ${artist}` : ''} (${username})`, {
        isRequest: true,
        requestData: { title, artist, username },
      })
    );
    io.in(performanceId).emit('song_requested', { performanceId, title, artist, username });
  }));

  socket.on('donation_received', safe('donation_received', async (data) => {
    const { performanceId, donationToken } = data;
    if (!validPerformanceId(performanceId)) return;
    if (!checkRateLimit(socket.id, 'donation_received')) return;

    // SECURITY: a donation is announced only with a token the web app signed
    // after the points were actually transferred. Amount and name come from the token.
    const { valid, payload } = verifyDonationToken(donationToken, performanceId);
    if (!valid) return rejectUnauthorized(socket, 'donation_received', 'INVALID_DONATION_TOKEN');

    // Each token announces once
    const ttl = Math.max(1, payload.exp - Math.floor(Date.now() / 1000));
    const firstUse = await redisClient.set(`donation_jti:${payload.jti}`, '1', 'EX', ttl, 'NX');
    if (!firstUse) return;

    await broadcastAndStore(performanceId, {
      performanceId,
      author: 'System',
      message: `${payload.name} sponsored ${payload.amount} points! 💖`,
      timestamp: new Date().toISOString(),
      type: 'donation',
      amount: payload.amount,
      donorName: payload.name,
    });
  }));

  socket.on('song_status_updated', safe('song_status_updated', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'song_status_updated', decision.reason);
    if (!checkRateLimit(socket.id, 'song_status_updated')) return;

    const { performanceId } = data;
    io.in(performanceId).emit('song_status_updated', {
      performanceId,
      songId: typeof data.songId === 'string' ? data.songId : undefined,
      status: typeof data.status === 'string' ? data.status : undefined,
    });
  }));

  socket.on('performance_ended', safe('performance_ended', async (data) => {
    const decision = authorizeOwnerControl(socket, data);
    if (!decision.allowed) return rejectUnauthorized(socket, 'performance_ended', decision.reason);

    const { performanceId } = data;
    await redisClient.set(statusKey(performanceId), 'closed', 'EX', STATE_TTL_SECONDS);
    io.in(performanceId).emit('performance_ended', { performanceId });
  }));

  socket.on('disconnect', () => {
    clearRateLimits(socket.id);
    const performanceId = socket.data && socket.data.authority && socket.data.authority.performanceId;
    if (!performanceId) return;

    setTimeout(async () => {
      try {
        io.in(performanceId).emit('update_viewing_count', { count: await countAudience(performanceId) });
      } catch (err) {
        console.error('Error updating viewing count on disconnect', err.message);
      }
    }, 500);
  });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`Realtime Server running on port ${PORT}`);
  console.log(`Allowed origins: ${ALLOWED_ORIGINS.join(', ')}`);
});

function shutdown() {
  io.close(() => {
    redisClient.quit().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
