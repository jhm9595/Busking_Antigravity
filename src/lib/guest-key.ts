'use client'

const STORAGE_KEY = 'minimic_guest_key'

/**
 * A random id for this browser, sent when joining a chat room so the realtime
 * server can rate-limit and (if the singer asks) remove one person without an
 * account. The server only keeps a hash of it. Not a credential.
 */
export function getGuestKey(): string | undefined {
    if (typeof window === 'undefined') return undefined
    try {
        let key = window.localStorage.getItem(STORAGE_KEY)
        if (!key || key.length < 16 || key.length > 100) {
            key = window.crypto?.randomUUID?.() ??
                Array.from(window.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
            window.localStorage.setItem(STORAGE_KEY, key)
        }
        return key
    } catch {
        // Storage blocked (private mode etc.): fall back to a per-connection identity
        return undefined
    }
}
