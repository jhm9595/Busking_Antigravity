import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuthenticatedWrite, accessErrorCode } from '@/lib/access'
import {
    getAdQuota,
    MAX_ADS_PER_HOUR,
    ADS_PER_DAY_LIMIT,
    MIN_COOLDOWN_MINUTES,
    AD_REWARD_POINTS
} from '@/lib/ad-policy'
import { createAdSession } from '@/lib/ad-session'

// GET: may the signed-in user watch a rewarded ad right now?
export async function GET() {
    try {
        const access = await requireAuthenticatedWrite()
        if (!access.allowed || !access.actorUserId) {
            return NextResponse.json({ error: accessErrorCode(access.statusCode) }, { status: access.statusCode })
        }

        const quota = await getAdQuota(prisma, access.actorUserId)

        return NextResponse.json({
            ...quota,
            limits: {
                maxPerHour: MAX_ADS_PER_HOUR,
                maxPerDay: ADS_PER_DAY_LIMIT,
                cooldownMinutes: MIN_COOLDOWN_MINUTES,
                rewardPoints: AD_REWARD_POINTS
            }
        })
    } catch (error) {
        console.error('Ad check error:', error)
        // Fail closed: an error must never unlock rewards
        return NextResponse.json({ allowed: false, reason: 'error' }, { status: 503 })
    }
}

// POST: start a rewarded-ad session. Issued only while the quota allows a
// reward; /api/ad/complete pays out only for this server-issued session.
export async function POST() {
    try {
        const access = await requireAuthenticatedWrite()
        if (!access.allowed || !access.actorUserId) {
            return NextResponse.json({ error: accessErrorCode(access.statusCode) }, { status: access.statusCode })
        }

        const quota = await getAdQuota(prisma, access.actorUserId)
        if (!quota.allowed) {
            return NextResponse.json({ error: 'AD_QUOTA_EXCEEDED', remaining: quota.remaining }, { status: 403 })
        }

        const session = createAdSession(access.actorUserId)
        if (!session) {
            return NextResponse.json({ error: 'AD_SESSION_UNAVAILABLE' }, { status: 503 })
        }

        return NextResponse.json({ sessionToken: session.token, minWatchSeconds: session.minWatchSeconds, expiresIn: session.expiresIn })
    } catch (error) {
        console.error('Ad session error:', error)
        return NextResponse.json({ error: 'INTERNAL_ERROR' }, { status: 500 })
    }
}
