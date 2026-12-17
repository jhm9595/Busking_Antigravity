/**
 * Who is allowed to do what in a realtime room.
 *
 * CANONICAL COPY. realtime-server/lib/realtime-authority.js is a byte-for-byte
 * copy; run `npm run sync:realtime-lib` after editing.
 *
 * The server never trusts a role claimed by the client ("userType: 'singer'").
 * A socket is an owner only when it presented a valid owner control token.
 */
const { verifyRealtimeControlToken } = require('./realtime-control-token.js')

const DEFAULT_CAPACITY = 50
const MAX_CAPACITY = 5000

const AUDIENCE = Object.freeze({
  isOwner: false,
  role: 'audience',
  actorUserId: null,
  capacity: null,
  displayName: null
})

/** Decides the role of a socket joining `performanceId`. */
function resolveJoinAuthority({ performanceId, controlToken } = {}) {
  if (!performanceId || !controlToken) return { ...AUDIENCE }

  const { valid, payload } = verifyRealtimeControlToken(controlToken, performanceId)
  if (!valid) return { ...AUDIENCE }

  const capacity = Number.isFinite(payload.capacity)
    ? Math.min(Math.max(1, Math.floor(payload.capacity)), MAX_CAPACITY)
    : DEFAULT_CAPACITY

  return {
    isOwner: true,
    role: 'owner',
    actorUserId: payload.sub,
    capacity,
    displayName: payload.name || null
  }
}

/**
 * May this socket run an owner-only action on `performanceId`?
 * `socketAuthority` is what the server stored at join time: { role, performanceId, actorUserId }.
 * A control token on the event itself is accepted as an alternative proof.
 */
function authorizeOwnerControl(socketAuthority, { performanceId, controlToken } = {}) {
  if (!performanceId) return { allowed: false, reason: 'MISSING_PERFORMANCE' }

  if (
    socketAuthority &&
    socketAuthority.role === 'owner' &&
    socketAuthority.performanceId === performanceId
  ) {
    return { allowed: true, reason: 'SOCKET_OWNER', actorUserId: socketAuthority.actorUserId || null }
  }

  if (controlToken) {
    const { valid, payload } = verifyRealtimeControlToken(controlToken)
    if (!valid) return { allowed: false, reason: 'INVALID_TOKEN' }
    if (payload.performanceId !== performanceId) return { allowed: false, reason: 'PERFORMANCE_MISMATCH' }
    return { allowed: true, reason: 'TOKEN_OWNER', actorUserId: payload.sub }
  }

  return { allowed: false, reason: 'NOT_OWNER' }
}

module.exports = {
  resolveJoinAuthority,
  authorizeOwnerControl,
  DEFAULT_CAPACITY
}
