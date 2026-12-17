import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireOwnerWrite, accessErrorCode } from '@/lib/access'

// GET: follower list of a singer. Owner only — it reveals who follows whom.
export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params
        const access = await requireOwnerWrite(id)
        if (!access.allowed) {
            return NextResponse.json({ error: accessErrorCode(access.statusCode) }, { status: access.statusCode })
        }

        const follows = await prisma.follow.findMany({
            where: { singerId: id },
            select: { fanId: true }
        })

        if (follows.length === 0) {
            return NextResponse.json({ followers: [], anonymousCount: 0 })
        }

        const profiles = await prisma.profile.findMany({
            where: { id: { in: follows.map((f) => f.fanId) } },
            select: { id: true, nickname: true, avatarUrl: true }
        })

        // Followers without a profile row are legacy anonymous device follows
        return NextResponse.json({
            followers: profiles,
            anonymousCount: follows.length - profiles.length
        })
    } catch (error) {
        console.error('Error fetching followers:', error)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}
