import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { requireAuthenticatedWrite, accessErrorCode } from '@/lib/access'

// GET: public repertoire of a singer
export async function GET(request: Request) {
    try {
        const { searchParams } = new URL(request.url)
        const singerId = searchParams.get('singerId')

        if (!singerId) {
            return NextResponse.json({ error: 'Missing singerId' }, { status: 400 })
        }

        const songs = await prisma.song.findMany({
            where: { singerId, isRepertoire: true },
            orderBy: { createdAt: 'desc' }
        })

        return NextResponse.json(songs)
    } catch (error) {
        console.error('Error fetching songs:', error)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}

// POST: a singer manages their own repertoire
export async function POST(request: Request) {
    try {
        const access = await requireAuthenticatedWrite()
        if (!access.allowed || !access.actorUserId) {
            return NextResponse.json({ error: accessErrorCode(access.statusCode) }, { status: access.statusCode })
        }
        const singerId = access.actorUserId

        const body = await request.json()
        const { action } = body

        switch (action) {
            case 'add': {
                const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : ''
                const artist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 200) : ''
                const youtubeUrl = typeof body.youtubeUrl === 'string' ? body.youtubeUrl.trim().slice(0, 500) : ''

                if (!title) {
                    return NextResponse.json({ error: 'TITLE_REQUIRED' }, { status: 400 })
                }

                const singer = await prisma.singer.findUnique({ where: { id: singerId }, select: { id: true } })
                if (!singer) {
                    return NextResponse.json({ error: 'SINGER_NOT_FOUND' }, { status: 403 })
                }

                await prisma.song.create({
                    data: { singerId, title, artist: artist || 'Unknown', youtubeUrl: youtubeUrl || null }
                })

                revalidatePath('/singer/dashboard')
                return NextResponse.json({ success: true })
            }

            case 'delete': {
                const { songId } = body
                if (typeof songId !== 'string' || !songId) {
                    return NextResponse.json({ error: 'Missing songId' }, { status: 400 })
                }

                // Scoped to the caller's own songs: someone else's id deletes nothing
                const deleted = await prisma.song.deleteMany({ where: { id: songId, singerId } })
                if (deleted.count === 0) {
                    return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
                }

                revalidatePath('/singer/dashboard')
                return NextResponse.json({ success: true })
            }

            default:
                return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
        }
    } catch (error) {
        console.error('Songs API error:', error)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}
