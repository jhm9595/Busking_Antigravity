'use client'

import { useEffect, useRef, useCallback, useState, useSyncExternalStore } from 'react'

interface UsePollingOptions {
    interval?: number
    enabled?: boolean
    immediate?: boolean
}

interface UsePollingReturn {
    start: () => void
    stop: () => void
    isPolling: boolean
}

// The interval timer is an external system; this tiny store lets it report
// whether it is running so React can read it with useSyncExternalStore.
function createPollingFlag() {
    let running = false
    const listeners = new Set<() => void>()
    return {
        get: () => running,
        set: (next: boolean) => {
            if (running === next) return
            running = next
            listeners.forEach((listener) => listener())
        },
        subscribe: (listener: () => void) => {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
    }
}

const getServerPollingFlag = () => false

export function usePolling(
    callback: () => void | Promise<void>,
    options: UsePollingOptions = {}
): UsePollingReturn {
    const { interval = 5000, enabled = true, immediate = false } = options

    const [pollingFlag] = useState(createPollingFlag)
    const isPolling = useSyncExternalStore(pollingFlag.subscribe, pollingFlag.get, getServerPollingFlag)
    const intervalRef = useRef<NodeJS.Timeout | null>(null)
    const callbackRef = useRef(callback)
    const isRunningRef = useRef(false)

    // Keep callback ref updated
    useEffect(() => {
        callbackRef.current = callback
    }, [callback])

    const stop = useCallback(() => {
        if (intervalRef.current) {
            clearInterval(intervalRef.current)
            intervalRef.current = null
        }
        pollingFlag.set(false)
        isRunningRef.current = false
    }, [pollingFlag])

    const start = useCallback(() => {
        if (isRunningRef.current) return

        isRunningRef.current = true
        pollingFlag.set(true)

        // Immediate first call
        callbackRef.current()

        intervalRef.current = setInterval(() => {
            callbackRef.current()
        }, interval)
    }, [interval, pollingFlag])

    // Start/stop based on enabled
    useEffect(() => {
        if (enabled) {
            if (immediate) {
                start()
            }
        } else {
            stop()
        }

        return () => stop()
    }, [enabled, immediate, start, stop])

    return {
        start,
        stop,
        isPolling,
    }
}

// Hook with automatic refresh counter for forcing updates
interface UsePollingWithRefreshOptions extends UsePollingOptions {
    refreshKey?: number
}

export function usePollingWithRefresh(
    callback: () => void | Promise<void>,
    options: UsePollingWithRefreshOptions = {}
): UsePollingReturn & { refreshCount: number } {
    const [refreshCount, setRefreshCount] = useState(0)
    const { refreshKey, ...pollingOptions } = options

    const wrappedCallback = useCallback(() => {
        callback()
        setRefreshCount((prev) => prev + 1)
    }, [callback])

    const polling = usePolling(wrappedCallback, pollingOptions)

    // Count a forced refresh when the key changes (state adjusted during render)
    const [seenRefreshKey, setSeenRefreshKey] = useState<number | undefined>(undefined)
    if (refreshKey !== seenRefreshKey) {
        setSeenRefreshKey(refreshKey)
        if (refreshKey !== undefined && refreshKey > 0) {
            setRefreshCount((prev) => prev + 1)
        }
    }

    // Force refresh when key changes
    useEffect(() => {
        if (refreshKey !== undefined && refreshKey > 0) {
            callback()
        }
    }, [refreshKey]) // eslint-disable-line react-hooks/exhaustive-deps

    return {
        ...polling,
        refreshCount,
    }
}
