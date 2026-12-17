import type { Prisma } from '@prisma/client'
import { startOfKSTDay } from '@/lib/kst-time'

// Rewarded-ad policy. Shared by /api/ad/check and /api/ad/complete so the two cannot drift.
export const MAX_ADS_PER_HOUR = 3
export const MIN_COOLDOWN_MINUTES = 10
export const ADS_PER_DAY_LIMIT = 10
export const AD_REWARD_POINTS = 50

export interface AdQuota {
    allowed: boolean
    remaining: { today: number; thisHour: number; cooldownMinutes: number }
    watchedToday: number
}

type Db = Pick<Prisma.TransactionClient, 'pointTransaction'>

export async function getAdQuota(db: Db, profileId: string, now: Date = new Date()): Promise<AdQuota> {
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000)
    const todayStart = startOfKSTDay(now)

    const [adsLastHour, adsToday, mostRecentAd] = await Promise.all([
        db.pointTransaction.count({ where: { profileId, type: 'AD_REWARD', createdAt: { gt: oneHourAgo } } }),
        db.pointTransaction.count({ where: { profileId, type: 'AD_REWARD', createdAt: { gte: todayStart } } }),
        db.pointTransaction.findFirst({
            where: { profileId, type: 'AD_REWARD' },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true }
        })
    ])

    // No previous ad means no cooldown at all
    const minutesSinceLastAd = mostRecentAd
        ? Math.floor((now.getTime() - mostRecentAd.createdAt.getTime()) / 60000)
        : Number.POSITIVE_INFINITY
    const cooldownMinutes = minutesSinceLastAd < MIN_COOLDOWN_MINUTES ? MIN_COOLDOWN_MINUTES - minutesSinceLastAd : 0

    return {
        allowed: adsLastHour < MAX_ADS_PER_HOUR && adsToday < ADS_PER_DAY_LIMIT && cooldownMinutes === 0,
        remaining: {
            today: Math.max(0, ADS_PER_DAY_LIMIT - adsToday),
            thisHour: Math.max(0, MAX_ADS_PER_HOUR - adsLastHour),
            cooldownMinutes
        },
        watchedToday: adsToday
    }
}
