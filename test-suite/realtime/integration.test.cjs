// End-to-end check of realtime authority against a RUNNING realtime server + Redis.
// Start the server first (same REALTIME_CONTROL_TOKEN_SECRET), then:
//   REALTIME_TEST_URL=http://127.0.0.1:4010 node test-suite/realtime/integration.test.cjs
const path = require('path')
const root = path.resolve(__dirname, '../..')
const { io } = require(path.join(root, 'node_modules/socket.io-client'))
const tok = require(path.join(root, 'src/lib/realtime-control-token.js'))
const GUEST_KEY = 'itest-guest-key-' + Date.now()
const URL = process.env.REALTIME_TEST_URL || 'http://127.0.0.1:4010', perf = 'itest-' + Date.now()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const results = []
const check = (name, ok) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + name) }
;(async () => {
  const opts = { transports: ['websocket'], extraHeaders: { origin: 'http://localhost:3000' } }
  const aud = io(URL, opts), own = io(URL, opts), evil = io(URL, { transports: ['websocket'], extraHeaders: { origin: 'https://evil.example' } })
  const got = { aud: [], own: [], audErr: [], status: [] }
  aud.on('receive_message', m => got.aud.push(m)); own.on('receive_message', m => got.own.push(m))
  aud.on('authorization_error', e => got.audErr.push(e)); aud.on('chat_status', s => got.status.push(s.status))
  let evilConnected = false; evil.on('connect', () => evilConnected = true)
  await sleep(1200)
  check('audience connects from allowed origin', aud.connected)
  check('foreign origin is rejected', !evilConnected)

  aud.emit('join_room', { performanceId: perf, username: 'Singer', userType: 'singer', guestKey: GUEST_KEY }) // claims singer
  await sleep(400)
  aud.emit('open_chat', { performanceId: perf }); aud.emit('system_alert', { performanceId: perf, message: 'hacked' })
  aud.emit('performance_ended', { performanceId: perf })
  aud.emit('send_message', { performanceId: perf, message: 'while closed', userType: 'singer', type: 'system', author: 'System' })
  aud.emit('donation_received', { performanceId: perf, username: 'x', amount: 99999 })
  await sleep(600)
  check('claimed-singer audience cannot open chat / alert / end', got.audErr.length >= 3 && !got.status.includes('open'))
  check('audience message dropped while chat closed', got.aud.length === 0)
  check('donation without token not announced', !got.aud.some(m => m.type === 'donation'))

  const token = tok.createRealtimeControlToken({ userId: 'owner1', performanceId: perf, capacity: 1, displayName: 'Stage' })
  const other = tok.createRealtimeControlToken({ userId: 'owner1', performanceId: 'other-perf', capacity: 1 })
  own.emit('join_room', { performanceId: perf, username: 'Singer', controlToken: other }) // token for another room
  await sleep(300); own.emit('open_chat', { performanceId: perf }); await sleep(300)
  check('owner token for another performance does not grant control', !got.status.includes('open'))
  own.emit('join_room', { performanceId: perf, username: 'Singer', controlToken: token })
  await sleep(300); own.emit('open_chat', { performanceId: perf, controlToken: token }); await sleep(500)
  check('real owner opens chat', got.status.includes('open'))

  aud.emit('send_message', { performanceId: perf, message: '  hello  ', author: 'System', type: 'singer', timestamp: '1999' })
  own.emit('send_message', { performanceId: perf, message: 'hi all' })
  await sleep(500)
  const a = got.own.find(m => m.message === 'hello'), o = got.aud.find(m => m.message === 'hi all')
  check('audience message: author/type set by server', !!a && a.type === 'audience' && a.author === 'Guest' && a.timestamp !== '1999')
  check('owner message typed as singer', !!o && o.type === 'singer')

  const d = tok.createDonationToken({ userId: 'fan1', performanceId: perf, amount: 100, displayName: 'Fan' })
  aud.emit('donation_received', { performanceId: perf, donationToken: d }); await sleep(1100)
  aud.emit('donation_received', { performanceId: perf, donationToken: d }); await sleep(500)
  const dons = got.own.filter(m => m.type === 'donation')
  check('signed donation announced exactly once with token amount', dons.length === 1 && dons[0].amount === 100 && dons[0].donorName === 'Fan')

  const aud2 = io(URL, opts); let full = false; aud2.on('join_error', e => full = e.code === 'ROOM_FULL')
  await sleep(500); aud2.emit('join_room', { performanceId: perf, username: 'Second', capacity: 9999 }); await sleep(500)
  check('capacity from owner token enforced (client capacity ignored)', full)

  // ---- moderation ---------------------------------------------------------
  const rejected = [], deleted = [], kicked = [], ownUpdates = []
  aud.on('message_rejected', e => rejected.push(e.code))
  aud.on('message_deleted', e => deleted.push(e.messageId))
  aud.on('kicked', () => kicked.push(true))
  own.on('banned_words_updated', e => ownUpdates.push(e.words))
  const lastCode = () => rejected[rejected.length - 1]
  await sleep(2100)

  aud.emit('send_message', { performanceId: perf, message: 'first line' })
  aud.emit('send_message', { performanceId: perf, message: 'second line' })
  await sleep(500)
  const m1 = got.own.find(m => m.message === 'first line')
  check('message gets a server id and a per-room sender id', !!m1 && typeof m1.id === 'string' && /^[0-9a-f]{24}$/.test(m1.senderId || ''))
  check('second message within 2s rejected as TOO_FAST', lastCode() === 'TOO_FAST' && !got.own.some(m => m.message === 'second line'))

  await sleep(2100)
  aud.emit('send_message', { performanceId: perf, message: 'FIRST   line!' }); await sleep(400)
  check('same text again within 30s rejected as DUPLICATE', lastCode() === 'DUPLICATE' && got.own.filter(m => /first/i.test(m.message)).length === 1)

  await sleep(2100)
  aud.emit('send_message', { performanceId: perf, message: '시1발 뭐야' }); await sleep(400)
  check('evasive banned word (시1발) rejected as BANNED_WORD, not broadcast', lastCode() === 'BANNED_WORD' && !got.own.some(m => m.message.includes('발')))

  const errsBefore = got.audErr.length
  aud.emit('set_banned_words', { performanceId: perf, words: ['바나나'] })
  aud.emit('delete_message', { performanceId: perf, messageId: m1 && m1.id })
  await sleep(400)
  aud.emit('kick_user', { performanceId: perf, senderId: m1 && m1.senderId }); await sleep(400)
  check('audience cannot set words / delete / kick (authorization_error x3)',
    got.audErr.length - errsBefore === 3 && deleted.length === 0 && kicked.length === 0 && aud.connected)

  own.emit('set_banned_words', { performanceId: perf, words: ['바나나', ' 바 나나 '], controlToken: token }); await sleep(400)
  check('owner sets banned words (deduplicated after normalisation)', ownUpdates.length === 1 && ownUpdates[0].length === 1)
  await sleep(1800)
  aud.emit('send_message', { performanceId: perf, message: '바 나 나 주세요' }); await sleep(400)
  check('word added by singer is blocked', lastCode() === 'BANNED_WORD' && !got.own.some(m => m.message.includes('나 나')))

  own.emit('delete_message', { performanceId: perf, messageId: m1 && m1.id, controlToken: token }); await sleep(500)
  check('owner delete broadcasts message_deleted', deleted.includes(m1 && m1.id))

  own.emit('kick_user', { performanceId: perf, senderId: m1 && m1.senderId, controlToken: token }); await sleep(600)
  check('kicked audience gets kicked event and is disconnected', kicked.length === 1 && !aud.connected)

  const again = io(URL, opts); let againKicked = false, againHistory = null
  again.on('kicked', () => againKicked = true); again.on('load_history', h => againHistory = h)
  await sleep(500); again.emit('join_room', { performanceId: perf, username: 'Back', guestKey: GUEST_KEY }); await sleep(500)
  check('kicked person cannot rejoin the chat with the same guest key', againKicked && againHistory === null)

  const fresh = io(URL, opts); let freshHistory = null
  fresh.on('load_history', h => freshHistory = h)
  await sleep(500); fresh.emit('join_room', { performanceId: perf, username: 'Fresh', guestKey: GUEST_KEY + '-other' }); await sleep(500)
  check('deleted message is gone from stored history', Array.isArray(freshHistory) && freshHistory.length > 0 && !freshHistory.some(m => m.id === (m1 && m1.id)))

  try {
    const Redis = require(path.join(root, 'realtime-server/node_modules/ioredis'))
    const r = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379')
    const [tw, tk] = await Promise.all([r.ttl('live_banned_words:' + perf), r.ttl('live_kicked:' + perf)])
    check('banned words and kick list expire with the room state (24h TTL)', tw > 86000 && tk > 86000)
    r.disconnect()
  } catch (e) { check('redis ttl check: ' + e.message, false) }

  own.emit('performance_ended', { performanceId: perf }); await sleep(400)
  ;[aud, own, evil, aud2, again, fresh].forEach(s => s.close())
  console.log(results.every(Boolean) ? 'ALL PASS' : 'SOME FAILED'); process.exit(results.every(Boolean) ? 0 : 1)
})()
