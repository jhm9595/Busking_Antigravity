export type PerformanceStatus = 'live' | 'scheduled' | 'completed' | 'canceled'

const DEFAULT_DURATION_MS = 3 * 60 * 60 * 1000

/** Maps any stored status (including the legacy British spelling) to a canonical one. */
function normalizePerformanceStatus(currentStatus: string): PerformanceStatus {
  const normalized = String(currentStatus ?? '').trim().toLowerCase()
  if (normalized === 'cancelled' || normalized === 'canceled') {
    return 'canceled'
  }
  if (normalized === 'live' || normalized === 'completed') {
    return normalized
  }
  // 'scheduled', legacy 'planned' and anything unknown
  return 'scheduled'
}

function resolveStatusAt(now: Date, start: Date, end: Date, current: PerformanceStatus): PerformanceStatus {
  // Terminal states are never overridden by the clock
  if (current === 'canceled' || current === 'completed') {
    return current
  }
  if (now >= end) {
    return 'completed'
  }
  if (now >= start) {
    return 'live'
  }
  // Before the start time: keep 'live' if the singer started early
  return current
}

/**
 * Single source of truth for "what state is this performance in right now".
 * Read-only: callers decide whether to persist `status` when `shouldUpdate` is true.
 */
export function resolvePerformanceStatus(
  startTime: Date,
  endTime: Date | null,
  currentStatus: string
): { status: PerformanceStatus; shouldUpdate: boolean } {
  const normalizedCurrent = normalizePerformanceStatus(currentStatus)
  const safeEndTime = endTime ?? new Date(startTime.getTime() + DEFAULT_DURATION_MS)
  const resolved = resolveStatusAt(new Date(), startTime, safeEndTime, normalizedCurrent)

  return {
    status: resolved,
    shouldUpdate: resolved !== currentStatus
  }
}

export function getPerformanceSortKey(performance: {
  isFollowed: boolean
  status: PerformanceStatus
  startTime: Date
}): number {
  const followPriority = performance.isFollowed ? 0 : 1
  const statusPriority = performance.status === 'live' ? 0 : performance.status === 'scheduled' ? 1 : 2

  return followPriority * 1_000_000_000_000_000 + statusPriority * 100_000_000_000_000 + performance.startTime.getTime()
}
