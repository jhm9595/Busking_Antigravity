import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireAuthenticatedWrite, accessErrorCode } from '@/lib/access'
import { creditPoints } from '@/lib/points'
import { getAdQuota, AD_REWARD_POINTS } from '@/lib/ad-policy'
import { verifyAdSession, adSessionMarker } from '@/lib/ad-session'

// POST: reward the signed-in user for a completed ad.
// Requires a session issued by POST /api/ad/check to the same user, at least
// AD_MIN_WATCH_SECONDS old and not expired; each session pays once, and the
// per-user quota (hour/day/cooldown) is re-checked in the same transaction.
// NOTE: before enabling the rewarded-ad UI, also verify the ad network's
// server-side callback; the session only proves time elapsed, not ad playback.
export async function POST(req: Request) {
    try {
        const access = await requireAuthenticatedWrite()
        if (!access.allowed || !access.actorUserId) {
            return NextResponse.json({ error: accessErrorCode(access.statusCode) }, { status: access.statusCode })
        }
        const profileId = access.actorUserId

        const body = await req.json().catch(() => ({}))
        const session = verifyAdSession(body?.sessionToken, profileId)
        if (!session.ok) {
            return NextResponse.json({ success: false, error: `AD_SESSION_${session.reason}` }, { status: 403 })
        }
        const marker = adSessionMarker(session.jti)

        // Serializable: the quota/replay checks and the reward commit together,
        // so parallel requests cannot each pass the check and all get paid.
        const result = await prisma.$transaction(async (tx) => {
            const alreadyPaid = await tx.pointTransaction.findFirst({
                where: { profileId, type: 'AD_REWARD', description: { contains: marker } },
                select: { id: true }
            })
            if (alreadyPaid) return { error: 'AD_SESSION_USED' as const }

            const quota = await getAdQuota(tx, profileId)
            if (!quota.allowed) return { error: 'AD_QUOTA_EXCEEDED' as const, remaining: quota.remaining }

            const points = await creditPoints(tx, {
                profileId,
                amount: AD_REWARD_POINTS,
                type: 'AD_REWARD',
                description: `Ad reward (+${AD_REWARD_POINTS}P) ${marker}`
            })
            return { points }
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })

        if ('error' in result) {
            return NextResponse.json({ success: false, ...result }, { status: 403 })
        }

        return NextResponse.json({ success: true, points: result.points, rewardPoints: AD_REWARD_POINTS })
    } catch (error) {
        // P2034 = serialization conflict with a concurrent reward request
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
            return NextResponse.json({ success: false, error: 'AD_QUOTA_EXCEEDED' }, { status: 409 })
        }
        console.error('Ad complete error:', error)
        return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 })
    }
}
