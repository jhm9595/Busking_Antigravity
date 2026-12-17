import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getActorUserId } from '@/lib/access'
import { buildPaymentReturnUrl } from '@/lib/kakaoRedirect'

// GET ?payment=cancel|fail&orderId=...   (cancel / fail redirect from Kakao Pay)
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const payment = searchParams.get('payment') === 'cancel' ? 'cancel' : 'fail'
  const orderId = searchParams.get('orderId')

  let returnPath: string | null = null
  try {
    const actorUserId = await getActorUserId()
    const order = orderId ? await prisma.paymentOrder.findUnique({ where: { id: orderId } }) : null
    if (order && actorUserId && order.profileId === actorUserId) {
      returnPath = order.returnPath
      await prisma.paymentOrder.updateMany({
        where: { id: order.id, status: 'ready' },
        data: { status: payment === 'cancel' ? 'canceled' : 'failed' },
      })
    }
  } catch (error) {
    console.error('Payment result error:', error)
  }

  return NextResponse.redirect(buildPaymentReturnUrl(returnPath, { payment }))
}
