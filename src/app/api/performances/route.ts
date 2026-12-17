import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getPerformanceSortKey, resolvePerformanceStatus } from '@/lib/performance-lifecycle'
import { toKSTISOString } from '@/lib/kst-time'
import { debitPoints } from '@/lib/points'
import { auth } from '@clerk/nextjs/server'
import type { Prisma } from '@prisma/client'

export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url)
        // "Followed" personalisation uses the signed-in user, never an id from the URL
        const { userId: fanId } = await auth()
        const query = searchParams.get('query')
        const filter = searchParams.get('filter') // 'all', 'live', 'followed'

        // Fetch followed singers if fanId is present
        let followedSingerIds: string[] = []
        if (fanId) {
            const follows = await prisma.follow.findMany({
                where: { fanId },
                select: { singerId: true }
            })
            followedSingerIds = follows.map(f => f.singerId)
        }

        const whereClause: Prisma.PerformanceWhereInput = {
            status: {
                in: ['live', 'scheduled']
            }
        }

        if (query) {
            whereClause.OR = [
                { title: { contains: query, mode: 'insensitive' } },
                { description: { contains: query, mode: 'insensitive' } },
                { singer: { stageName: { contains: query, mode: 'insensitive' } } }
            ]
        }

        if (filter === 'live') {
            whereClause.status = 'live'
        } else if (filter === 'followed' && fanId) {
            whereClause.singerId = { in: followedSingerIds }
        }

        const performances = await prisma.performance.findMany({
            where: whereClause,
            include: {
                singer: {
                    select: {
                        stageName: true,
                        // Public fields only: no email, no point balance
                        profile: { select: { avatarUrl: true, nickname: true } }
                    }
                }
            },
            orderBy: {
                startTime: 'asc'
            }
        })

        const resolvedPerformances = performances.map((p) => {
            const start = new Date(p.startTime)
            const end = p.endTime ? new Date(p.endTime) : null
            const { status } = resolvePerformanceStatus(start, end, p.status)

            // Add isFollowed flag
            return {
                ...p,
                status,
                isFollowed: followedSingerIds.includes(p.singerId)
            }
        })

        // Filter and Sort
        const validPerformances = resolvedPerformances
            .filter(p => p.status !== 'completed' && p.status !== 'canceled')
            .sort((a, b) => getPerformanceSortKey({
                isFollowed: a.isFollowed,
                status: a.status,
                startTime: new Date(a.startTime)
            }) - getPerformanceSortKey({
                isFollowed: b.isFollowed,
                status: b.status,
                startTime: new Date(b.startTime)
            }))

        return NextResponse.json(validPerformances.map((performance) => ({
            ...performance,
            startTime: toKSTISOString(new Date(performance.startTime)),
            endTime: performance.endTime ? toKSTISOString(new Date(performance.endTime)) : null
        })))
    } catch (error) {
        console.error('Error fetching performances:', error)
        return NextResponse.json(
            { error: 'Internal Server Error' },
            { status: 500 }
        )
    }
}

// POST: Add new performance
export async function POST(request: Request) {
    try {
        // SECURITY: Verify user authentication and authorization
        const { userId: clerkUserId } = await auth()
        if (!clerkUserId) {
            return NextResponse.json({ success: false, error: 'UNAUTHORIZED' }, { status: 401 })
        }

        const data = await request.json()
        
        const { singerId, title, locationText, lat, lng, startTime, endTime, chatEnabled, streamingEnabled, songIds } = data

        // SECURITY: Verify singerId matches the authenticated user
        // Profile.id is Clerk's userId, so singerId === profile.id === clerkUserId
        if (singerId !== clerkUserId) {
            return NextResponse.json({ success: false, error: 'FORBIDDEN' }, { status: 403 })
        }

        // Also verify the singer exists
        const singer = await prisma.singer.findUnique({
            where: { id: singerId }
        })
        
        if (!singer) {
            return NextResponse.json({ success: false, error: 'SINGER_NOT_FOUND' }, { status: 404 })
        }

        if (!title || !String(title).trim()) {
            return NextResponse.json({ success: false, error: 'TITLE_REQUIRED' }, { status: 400 })
        }

        if (!locationText || !String(locationText).trim()) {
            return NextResponse.json({ success: false, error: 'LOCATION_REQUIRED' }, { status: 400 })
        }

        if (!startTime || !endTime) {
            return NextResponse.json({ success: false, error: 'TIME_REQUIRED' }, { status: 400 })
        }

        if (!Array.isArray(songIds) || songIds.length === 0) {
            return NextResponse.json({ success: false, error: 'SONGS_REQUIRED' }, { status: 400 })
        }

        const newStart = new Date(startTime)
        const newEnd = new Date(endTime)

        const durationMs = newEnd.getTime() - newStart.getTime()
        const durationHours = durationMs / (1000 * 60 * 60)
        
        if (Number.isNaN(durationMs)) {
            return NextResponse.json({ success: false, error: 'TIME_REQUIRED' }, { status: 400 })
        }

        if (durationHours < 1) {
            return NextResponse.json({ success: false, error: 'MIN_DURATION_NOT_MET' }, { status: 400 })
        }

        const billableHours = Math.ceil(durationHours)
        const totalCost = billableHours * 1000

        const result = await prisma.$transaction(async (tx) => {
            const existingPerformances = await tx.performance.findMany({
                where: {
                    singerId,
                    status: { in: ['scheduled', 'live'] }
                }
            })

            const overlapping = existingPerformances.find(p => {
                const start = new Date(p.startTime)
                const end = new Date(p.endTime!)
                return (newStart < end) && (newEnd > start)
            })

            if (overlapping) throw new Error('DUPLICATE_SCHEDULE')

            // Balance check + decrement in one statement (no double spend)
            await debitPoints(tx, {
                profileId: singerId,
                amount: totalCost,
                type: 'PERFORMANCE_REGISTER',
                description: `Registration Fee: ${String(title).slice(0, 100)} (${durationHours.toFixed(1)}h)`
            })

            // Only the singer's own songs may go on the setlist
            const ownedSongs = await tx.song.findMany({
                where: { id: { in: songIds }, singerId },
                select: { id: true }
            })
            const ownedIds = new Set(ownedSongs.map((song) => song.id))
            const setlistIds = (songIds as string[]).filter((id, index, all) => ownedIds.has(id) && all.indexOf(id) === index)
            if (setlistIds.length === 0) throw new Error('SONGS_REQUIRED')

            const performance = await tx.performance.create({
                data: {
                    singerId,
                    title: String(title).trim().slice(0, 200),
                    locationText: String(locationText).trim().slice(0, 300),
                    locationLat: lat || 37.5665,
                    locationLng: lng || 126.9780,
                    startTime: newStart,
                    endTime: newEnd,
                    chatEnabled: chatEnabled || false,
                    streamingEnabled: streamingEnabled || false,
                    chatCostPerHour: 0,
                    expectedAudience: 0,
                    chatCapacity: 50,
                    status: 'scheduled',
                    performanceSongs: {
                        create: setlistIds.map((id, index) => ({
                            songId: id,
                            order: index
                        }))
                    }
                }
            })

            return { success: true, id: performance.id }
        })

        return NextResponse.json(result)
    } catch (error) {
        const message = error instanceof Error ? error.message : ''
        if (['INSUFFICIENT_POINTS', 'DUPLICATE_SCHEDULE', 'SONGS_REQUIRED'].includes(message)) {
            return NextResponse.json({ success: false, error: message }, { status: 400 })
        }

        console.error('Failed to add performance:', error)
        return NextResponse.json({ success: false, error: 'UNKNOWN_ERROR' }, { status: 500 })
    }
}
