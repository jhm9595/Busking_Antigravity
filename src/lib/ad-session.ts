import crypto from 'node:crypto'

// Server-issued rewarded-ad sessions. /api/ad/check (POST) issues a signed
// token bound to the user; /api/ad/complete only pays out for a valid,
// unexpired token of the same user that is at least AD_MIN_WATCH_SECONDS old,
// and each token id (jti) can be paid once.

export const AD_MIN_WATCH_SECONDS = 15
export const AD_SESSION_TTL_SECONDS = 10 * 60

const DEV_SECRET = 'dev-ad-session-secret'

interface AdSessionPayload {
    sub: string
    iat: number
    jti: string
}

/** null in production without a secret: sessions are then neither issued nor accepted. */
function getSecret(): string | null {
    const secret = process.env.AD_SESSION_SECRET || process.env.REALTIME_CONTROL_TOKEN_SECRET
    if (secret) return secret
    if (process.env.NODE_ENV === 'production') return null
    return DEV_SECRET
}

function sign(data: string, secret: string) {
    return crypto.createHmac('sha256', secret).update(`ad-session.${data}`).digest('base64url')
}

export function createAdSession(userId: string, now: number = Date.now()) {
    const secret = getSecret()
    if (!secret) return null
    const payload: AdSessionPayload = { sub: userId, iat: Math.floor(now / 1000), jti: crypto.randomUUID() }
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
    return { token: `${encoded}.${sign(encoded, secret)}`, minWatchSeconds: AD_MIN_WATCH_SECONDS, expiresIn: AD_SESSION_TTL_SECONDS }
}

export type AdSessionCheck =
    | { ok: true; jti: string }
    | { ok: false; reason: 'INVALID' | 'WRONG_USER' | 'TOO_EARLY' | 'EXPIRED' }

export function verifyAdSession(token: unknown, userId: string, now: number = Date.now()): AdSessionCheck {
    const secret = getSecret()
    if (!secret || typeof token !== 'string' || token.length > 1024) return { ok: false, reason: 'INVALID' }

    const [encoded, signature, extra] = token.split('.')
    if (!encoded || !signature || extra !== undefined) return { ok: false, reason: 'INVALID' }

    const expected = Buffer.from(sign(encoded, secret))
    const provided = Buffer.from(signature)
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
        return { ok: false, reason: 'INVALID' }
    }

    let payload: AdSessionPayload
    try {
        payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
    } catch {
        return { ok: false, reason: 'INVALID' }
    }
    if (typeof payload?.sub !== 'string' || typeof payload.iat !== 'number' || typeof payload.jti !== 'string') {
        return { ok: false, reason: 'INVALID' }
    }
    if (payload.sub !== userId) return { ok: false, reason: 'WRONG_USER' }

    const age = Math.floor(now / 1000) - payload.iat
    if (age < AD_MIN_WATCH_SECONDS) return { ok: false, reason: 'TOO_EARLY' }
    if (age > AD_SESSION_TTL_SECONDS) return { ok: false, reason: 'EXPIRED' }

    return { ok: true, jti: payload.jti }
}

/** Marker stored in the reward's ledger row so a session can be paid only once. */
export function adSessionMarker(jti: string) {
    return `[ad:${jti}]`
}
