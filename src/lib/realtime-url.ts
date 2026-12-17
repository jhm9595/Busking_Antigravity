// Last-resort fallback when NEXT_PUBLIC_REALTIME_SERVER_URL was not provided at build time.
const PRODUCTION_REALTIME_URL = 'https://busking-chat-server-678912953258.us-central1.run.app'
const LOCAL_REALTIME_URL = 'http://localhost:4000'

/** URL of the Socket.io server for the current browser. Returns undefined during SSR. */
export function getRealtimeServerUrl(): string | undefined {
    if (typeof window === 'undefined') return undefined

    const configured = process.env.NEXT_PUBLIC_REALTIME_SERVER_URL
    const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname)

    if (!configured) return isLocal ? LOCAL_REALTIME_URL : PRODUCTION_REALTIME_URL
    // A localhost URL baked into a deployed build can never work for visitors
    if (configured.includes('localhost') && !isLocal) return PRODUCTION_REALTIME_URL
    return configured
}
