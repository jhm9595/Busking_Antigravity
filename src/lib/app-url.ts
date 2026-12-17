export const PRODUCTION_APP_URL = 'https://minimic.minibig.pw'

/** Canonical origin of the web app, without a trailing slash. */
export function getAppUrl(): string {
    const configured = process.env.NEXT_PUBLIC_APP_URL
    if (configured) return configured.replace(/\/$/, '')
    return process.env.NODE_ENV === 'production' ? PRODUCTION_APP_URL : 'http://localhost:3000'
}

/**
 * Reduces an untrusted return URL to a same-origin path ("/live/abc?x=1").
 * Anything pointing at another origin collapses to the fallback path.
 */
export function toSafeReturnPath(returnUrl: unknown, fallback = '/explore'): string {
    if (typeof returnUrl !== 'string' || !returnUrl) return fallback
    const appUrl = getAppUrl()
    try {
        const target = new URL(returnUrl, appUrl)
        if (target.origin !== new URL(appUrl).origin) return fallback
        const path = `${target.pathname}${target.search}`
        // "//host" and "/\host" are treated as protocol-relative by browsers
        if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) return fallback
        return path
    } catch {
        return fallback
    }
}
