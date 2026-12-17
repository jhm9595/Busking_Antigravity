'use client'
import React, { useSyncExternalStore } from 'react'

// The wall clock is an external store: it ticks once a second while subscribed.
// The snapshot is cached between ticks so it stays stable across renders.
let clockNow = 0

const subscribeToClock = (onTick: () => void) => {
    clockNow = Date.now()
    const timer = setInterval(() => {
        clockNow = Date.now()
        onTick()
    }, 1000)
    return () => clearInterval(timer)
}

const getClockSnapshot = (): number | null => clockNow || (clockNow = Date.now())

// There is no clock on the server: render nothing until hydrated
const getServerClockSnapshot = (): number | null => null

export default function ClockWidget() {
    const now = useSyncExternalStore(subscribeToClock, getClockSnapshot, getServerClockSnapshot)

    if (now === null) return null
    const currentTime = new Date(now)

    return (
        <div className="hidden sm:block text-right mr-4">
            <p className="text-sm font-bold text-indigo-600">{currentTime.toLocaleTimeString()}</p>
            <p className="text-xs text-[var(--color-text-muted)]">{currentTime.toLocaleDateString()}</p>
        </div>
    )
}
