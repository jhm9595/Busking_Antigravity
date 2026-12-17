import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

// POST: booking enquiry. Open to guests (no login) by design; every field is
// length-limited and the response never echoes stored contact details.
// Reading booking requests is owner-only (services/singer.ts getBookingRequests).
export async function POST(request: Request) {
    try {
        const body = await request.json().catch(() => null)
        if (!body || typeof body !== 'object') {
            return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
        }
        const singerId = text(body.singerId, 100)
        const requesterName = text(body.requesterName, 80)
        const contactInfo = text(body.contactInfo, 200)
        const eventType = text(body.eventType, 80)

        if (!singerId || !contactInfo || !eventType || !requesterName) {
            return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
        }

        const singer = await prisma.singer.findUnique({ where: { id: singerId }, select: { id: true } })
        if (!singer) {
            return NextResponse.json({ error: 'Singer not found' }, { status: 404 })
        }

        const eventDate = body.eventDate ? new Date(body.eventDate) : null
        if (eventDate && Number.isNaN(eventDate.getTime())) {
            return NextResponse.json({ error: 'Invalid event date' }, { status: 400 })
        }

        const booking = await prisma.bookingRequest.create({
            data: {
                singerId,
                requesterName,
                contactInfo,
                eventType,
                eventDate,
                location: text(body.location, 300) || null,
                budget: text(body.budget, 100) || null,
                message: text(body.message, 2000) || null,
                status: 'pending'
            },
            select: { id: true, status: true, createdAt: true }
        })

        return NextResponse.json(booking)
    } catch (error) {
        console.error('Error creating booking request:', error)
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
    }
}
