import { NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { resolveWriteAccess } from '@/lib/access'

// GET: public follower count; `isFollowed` reflects the signed-in user only.
export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params

    try {
        const singer = await prisma.singer.findUnique({
            where: { id },
            select: { fanCount: true }
        })

        if (!singer) {
            return NextResponse.json({ error: 'Singer not found' }, { status: 404 })
        }

        const authState = await auth()
        let isFollowed = false
        if (authState.userId) {
            const follow = await prisma.follow.findUnique({
                where: { singerId_fanId: { singerId: id, fanId: authState.userId } },
                select: { id: true }
            })
            isFollowed = !!follow
        }

        return NextResponse.json({ fanCount: singer.fanCount, isFollowed })
    } catch (error) {
        console.error('Follow status error:', error)
        return NextResponse.json({ error: 'Failed to fetch follow status' }, { status: 500 })
    }
}

// POST: toggle follow for the signed-in user. The fan id is never read from the request.
export async function POST(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params
    try {
        const authState = await auth()
        const access = resolveWriteAccess(authState.userId)
        if (!access.allowed || !access.actorUserId) {
            return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: access.statusCode })
        }
        const fanId = access.actorUserId

        if (fanId === id) {
            return NextResponse.json({ error: 'CANNOT_FOLLOW_SELF' }, { status: 400 })
        }

        const singer = await prisma.singer.findUnique({ where: { id }, select: { id: true } })
        if (!singer) {
            return NextResponse.json({ error: 'Singer not found' }, { status: 404 })
        }

        // fanCount is recomputed from the follows table inside the transaction,
        // so it cannot drift even under concurrent toggles.
        const result = await prisma.$transaction(async (tx) => {
            const removed = await tx.follow.deleteMany({ where: { singerId: id, fanId } })
            let isFollowed = false
            if (removed.count === 0) {
                await tx.follow.create({ data: { singerId: id, fanId } })
                isFollowed = true
            }
            const fanCount = await tx.follow.count({ where: { singerId: id } })
            await tx.singer.update({ where: { id }, data: { fanCount } })
            return { isFollowed, fanCount }
        })

        return NextResponse.json({ success: true, ...result })
    } catch (error) {
        console.error('Follow error:', error)
        return NextResponse.json({ error: 'Failed' }, { status: 500 })
    }
}
