import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuthenticatedWrite, accessErrorCode } from '@/lib/access'
import { getPointPackage } from '@/lib/point-packages'
import { getAppUrl, toSafeReturnPath } from '@/lib/app-url'
import { getKakaoPayConfig, isMockPaymentAllowed, kakaoPayRequest } from '@/lib/kakao-pay'

// POST { packageId, returnUrl? }
// Creates a payment order for the signed-in user. Price and points come from
// the server-side package table; nothing the client sends decides the amount.
export async function POST(req: Request) {
    try {
        const access = await requireAuthenticatedWrite()
        if (!access.allowed || !access.actorUserId) {
            return NextResponse.json({ error: accessErrorCode(access.statusCode) }, { status: access.statusCode })
        }
        const profileId = access.actorUserId

        const body = await req.json().catch(() => ({}))
        const pkg = getPointPackage(body?.packageId)
        if (!pkg) {
            return NextResponse.json({ error: 'INVALID_PACKAGE' }, { status: 400 })
        }

        const profile = await prisma.profile.findUnique({ where: { id: profileId }, select: { id: true } })
        if (!profile) {
            return NextResponse.json({ error: 'PROFILE_NOT_FOUND' }, { status: 404 })
        }

        const config = getKakaoPayConfig()
        if (!config && !isMockPaymentAllowed()) {
            console.error('CRITICAL: KAKAO_PAY_SECRET_KEY is not configured in production')
            return NextResponse.json({ error: 'PAYMENT_NOT_CONFIGURED' }, { status: 503 })
        }

        const order = await prisma.paymentOrder.create({
            data: {
                profileId,
                packageId: pkg.id,
                amount: pkg.price,
                points: pkg.points + pkg.bonus,
                returnPath: toSafeReturnPath(body?.returnUrl),
            },
        })

        const appUrl = getAppUrl()
        const approvalUrl = `${appUrl}/api/payment/kakao/approve?orderId=${order.id}`

        if (!config) {
            // Development only: skip the provider and go straight to approval
            console.warn('KAKAO_PAY_SECRET_KEY missing. Using MOCK payment mode (development only).')
            await prisma.paymentOrder.update({ where: { id: order.id }, data: { tid: `T_MOCK_${order.id}` } })
            const mockUrl = `${approvalUrl}&pg_token=mock`
            return NextResponse.json({ next_redirect_pc_url: mockUrl, next_redirect_mobile_url: mockUrl, _mock: true })
        }

        const result = await kakaoPayRequest(config, 'ready', {
            partner_order_id: order.id,
            partner_user_id: profileId.slice(0, 100),
            item_name: `${pkg.label} (${order.points}P)`.slice(0, 100),
            quantity: 1,
            total_amount: order.amount,
            tax_free_amount: 0,
            approval_url: approvalUrl,
            cancel_url: `${appUrl}/api/payment/kakao/result?payment=cancel&orderId=${order.id}`,
            fail_url: `${appUrl}/api/payment/kakao/result?payment=fail&orderId=${order.id}`,
        })

        if (!result.ok || typeof result.data.tid !== 'string') {
            // Details stay in the server log; the client only gets a generic code
            console.error('Kakao Pay ready failed:', result.status, JSON.stringify(result.data))
            await prisma.paymentOrder.update({ where: { id: order.id }, data: { status: 'failed' } })
            return NextResponse.json({ error: 'PAYMENT_READY_FAILED' }, { status: 502 })
        }

        await prisma.paymentOrder.update({ where: { id: order.id }, data: { tid: result.data.tid } })

        return NextResponse.json({
            next_redirect_pc_url: result.data.next_redirect_pc_url,
            next_redirect_mobile_url: result.data.next_redirect_mobile_url,
        })
    } catch (error) {
        console.error('Payment ready error:', error)
        return NextResponse.json({ error: 'INTERNAL_ERROR' }, { status: 500 })
    }
}
