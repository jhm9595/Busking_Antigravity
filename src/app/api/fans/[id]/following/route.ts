import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getActorUserId } from '@/lib/access'

// GET: singers the signed-in user follows. The id in the path must be the caller's own.
export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params
        const actorUserId = await getActorUserId()
        if (!actorUserId || actorUserId !== id) {
            return NextResponse.json([])
        }

        const follows = await prisma.follow.findMany({
            where: { fanId: actorUserId },
            select: {
                singer: {
                    select: {
                        id: true,
                        stageName: true,
                        profile: { select: { avatarUrl: true } }
                    }
                }
            }
        })

        return NextResponse.json(follows.map((follow) => follow.singer))
    } catch (error) {
        console.error('Error fetching following:', error)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}
