/**
 * Signed tokens the Next.js app hands to the realtime server.
 *
 * CANONICAL COPY. realtime-server/lib/realtime-control-token.js is a byte-for-byte
 * copy (the realtime server is built from its own Docker context). After editing
 * run `npm run sync:realtime-lib`; CI fails when the two drift apart.
 *
 * Two kinds of token share one HMAC secret (REALTIME_CONTROL_TOKEN_SECRET):
 *   - owner:    lets the performance owner control the room (open chat, alerts, end)
 *   - donation: proves a sponsorship was actually paid, so the server can announce it
 */
const crypto = require('node:crypto')

const DEV_SECRET = 'dev-realtime-control-token-secret'
const DEFAULT_TTL_SECONDS = 60 * 60 * 12
const DONATION_TTL_SECONDS = 60 * 2

/** Returns null in production when no secret is configured: tokens are then neither issued nor accepted. */
function getSecret() {
  const secret = process.env.REALTIME_CONTROL_TOKEN_SECRET
  if (secret) return secret
  if (process.env.NODE_ENV === 'production') return null
  return DEV_SECRET
}

function base64UrlEncode(value) {
  return Buffer.from(value).toString('base64url')
}

function base64UrlDecode(value) {
  return Buffer.from(value, 'base64url').toString('utf8')
}

function sign(unsignedToken, secret) {
  return crypto.createHmac('sha256', secret).update(unsignedToken).digest('base64url')
}

function signaturesMatch(provided, expected) {
  const a = Buffer.from(String(provided))
  const b = Buffer.from(String(expected))
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function encodeToken(payload) {
  const secret = getSecret()
  if (!secret) return null
  const encodedPayload = base64UrlEncode(JSON.stringify(payload))
  return `${encodedPayload}.${sign(encodedPayload, secret)}`
}

function decodeToken(token) {
  const secret = getSecret()
  if (!secret || !token || typeof token !== 'string') return null

  const parts = token.split('.')
  if (parts.length !== 2) return null

  const [encodedPayload, providedSignature] = parts
  if (!signaturesMatch(providedSignature, sign(encodedPayload, secret))) return null

  try {
    const decoded = JSON.parse(base64UrlDecode(encodedPayload))
    if (!decoded || typeof decoded !== 'object') return null
    const now = Math.floor(Date.now() / 1000)
    if (typeof decoded.exp !== 'number' || decoded.exp < now) return null
    return decoded
  } catch {
    return null
  }
}

function createRealtimeControlToken(payload, options = {}) {
  if (!payload || !payload.userId || !payload.performanceId) {
    return null
  }

  const issuedAt = Math.floor(Date.now() / 1000)
  const ttlSeconds = Number.isFinite(options.ttlSeconds) ? options.ttlSeconds : DEFAULT_TTL_SECONDS

  return encodeToken({
    sub: payload.userId,
    performanceId: payload.performanceId,
    role: 'owner',
    capacity: Number.isFinite(payload.capacity) && payload.capacity > 0 ? Math.floor(payload.capacity) : 50,
    name: typeof payload.displayName === 'string' ? payload.displayName.slice(0, 40) : undefined,
    iat: issuedAt,
    exp: issuedAt + ttlSeconds
  })
}

function verifyRealtimeControlToken(token, expectedPerformanceId) {
  const decoded = decodeToken(token)

  if (!decoded || decoded.role !== 'owner' || !decoded.sub || !decoded.performanceId) {
    return { valid: false, payload: null }
  }

  if (expectedPerformanceId && decoded.performanceId !== expectedPerformanceId) {
    return { valid: false, payload: null }
  }

  return {
    valid: true,
    payload: {
      sub: decoded.sub,
      performanceId: decoded.performanceId,
      role: decoded.role,
      capacity: decoded.capacity,
      name: decoded.name
    }
  }
}

function createDonationToken(payload) {
  if (!payload || !payload.userId || !payload.performanceId) return null
  if (!Number.isInteger(payload.amount) || payload.amount < 1) return null

  const issuedAt = Math.floor(Date.now() / 1000)

  return encodeToken({
    sub: payload.userId,
    performanceId: payload.performanceId,
    role: 'donation',
    amount: payload.amount,
    name: String(payload.displayName || 'Anonymous').slice(0, 40),
    jti: crypto.randomUUID(),
    iat: issuedAt,
    exp: issuedAt + DONATION_TTL_SECONDS
  })
}

function verifyDonationToken(token, expectedPerformanceId) {
  const decoded = decodeToken(token)

  if (
    !decoded ||
    decoded.role !== 'donation' ||
    !decoded.sub ||
    !decoded.jti ||
    !Number.isInteger(decoded.amount) ||
    decoded.amount < 1 ||
    decoded.performanceId !== expectedPerformanceId
  ) {
    return { valid: false, payload: null }
  }

  return {
    valid: true,
    payload: {
      sub: decoded.sub,
      performanceId: decoded.performanceId,
      amount: decoded.amount,
      name: decoded.name || 'Anonymous',
      jti: decoded.jti,
      exp: decoded.exp
    }
  }
}

module.exports = {
  createRealtimeControlToken,
  verifyRealtimeControlToken,
  createDonationToken,
  verifyDonationToken
}
