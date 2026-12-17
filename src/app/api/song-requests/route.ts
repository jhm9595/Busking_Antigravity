import { NextResponse } from 'next/server'
import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

// POST: audience song request. Open to guests (no login) by design; every
// field is length-limited and the displayed name of a signed-in user comes
// from their own profile, never from the request.
export async function POST(request: Request) {
    try {
        const body = await request.json().catch(() => null)
        if (!body || typeof body !== 'object') {
            return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
        }

        const performanceId = text(body.performanceId, 100)
        const title = text(body.title, 200)
        const artist = text(body.artist, 200)

        if (!performanceId || !title) {
            return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
        }

        const performance = await prisma.performance.findUnique({
            where: { id: performanceId },
            select: { id: true, status: true }
        })

        if (!performance) {
            return NextResponse.json({ error: 'Performance not found' }, { status: 404 })
        }
        if (performance.status === 'completed' || performance.status === 'canceled') {
            return NextResponse.json({ error: 'PERFORMANCE_ENDED' }, { status: 409 })
        }

        const { userId } = await auth()
        let requesterName = ''
        if (userId) {
            const profile = await prisma.profile.findUnique({ where: { id: userId }, select: { nickname: true } })
            requesterName = profile?.nickname || ''
        } else {
            requesterName = text(body.requesterName, 40)
        }

        const songRequest = await prisma.songRequest.create({
            data: {
                performanceId,
                title,
                artist: artist || 'Unknown',
                requesterName: requesterName || 'Anonymous'
            },
            select: { id: true, requesterName: true }
        })

        return NextResponse.json({ success: true, id: songRequest.id, requesterName: songRequest.requesterName })
    } catch (error) {
        console.error('Song request failed:', error)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}
