import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getActorUserId } from '@/lib/access'
import { creditPoints } from '@/lib/points'
import { buildPaymentReturnUrl } from '@/lib/kakaoRedirect'
import { getKakaoPayConfig, isMockPaymentAllowed, kakaoPayRequest } from '@/lib/kakao-pay'

// GET ?orderId=...&pg_token=...   (browser redirect back from Kakao Pay)
// Everything that matters — who is paid, how many points — is read from the
// order row created in /ready. The query string only identifies the order.
export async function GET(req: Request) {
    const { searchParams } = new URL(req.url)
    const orderId = searchParams.get('orderId')
    const pgToken = searchParams.get('pg_token')

    const order = orderId ? await prisma.paymentOrder.findUnique({ where: { id: orderId } }) : null
    const redirect = (params: Record<string, string | number | undefined>) =>
        NextResponse.redirect(buildPaymentReturnUrl(order?.returnPath, params))

    try {
        const actorUserId = await getActorUserId()
        if (!order || !pgToken || !order.tid || !actorUserId || actorUserId !== order.profileId) {
            return redirect({ payment: 'fail' })
        }

        // Claim the order. Only one request can move it out of "ready", which
        // makes a replayed or double-submitted approval a no-op.
        const claimed = await prisma.paymentOrder.updateMany({
            where: { id: order.id, status: 'ready' },
            data: { status: 'approving' },
        })
        if (claimed.count !== 1) {
            return redirect({ payment: order.status === 'approved' ? 'success' : 'fail' })
        }

        const config = getKakaoPayConfig()
        if (!config) {
            if (!isMockPaymentAllowed() || !order.tid.startsWith('T_MOCK_')) {
                await prisma.paymentOrder.update({ where: { id: order.id }, data: { status: 'failed' } })
                return redirect({ payment: 'error', error: 'system_misconfigured' })
            }
        } else {
            const result = await kakaoPayRequest(config, 'approve', {
                tid: order.tid,
                partner_order_id: order.id,
                partner_user_id: order.profileId.slice(0, 100),
                pg_token: pgToken,
            })

            const paidAmount = (result.data.amount as { total?: number } | undefined)?.total
            if (!result.ok || paidAmount !== order.amount) {
                console.error('Kakao Pay approve failed:', result.status, JSON.stringify(result.data))
                await prisma.paymentOrder.update({ where: { id: order.id }, data: { status: 'failed' } })
                return redirect({ payment: 'fail', error: 'approval_failed' })
            }
        }

        const points = await prisma.$transaction(async (tx) => {
            await tx.paymentOrder.update({
                where: { id: order.id },
                data: { status: 'approved', approvedAt: new Date() },
            })
            return creditPoints(tx, {
                profileId: order.profileId,
                amount: order.points,
                type: 'CHARGE',
                description: `Point charge (${order.packageId}, order ${order.id})`,
            })
        })

        return redirect({ payment: 'success', points })
    } catch (error) {
        // The order stays in "approving" on purpose: if the provider already took
        // the money we must not let it be retried blindly. Reconcile manually.
        console.error(`Payment approve error (order ${orderId}):`, error)
        return redirect({ payment: 'error', error: 'approval_error' })
    }
}
