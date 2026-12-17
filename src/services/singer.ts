'use server'

import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import {
    requireAuthenticatedWrite,
    requireOwnerWrite,
    getActorUserId,
    type WriteAccess,
} from '@/lib/access'
import { creditPoints, debitPoints, isValidPointAmount } from '@/lib/points'
import { createRealtimeControlToken, createDonationToken } from '@/lib/realtime-control-token'

// Every function in this file is a public HTTP endpoint (server action).
// None of them may trust an id passed by the caller: identity always comes
// from Clerk via requireAuthenticatedWrite() / requireOwnerWrite().

const CHAT_OPEN_COST = 100
const WELCOME_BONUS_POINTS = 2000

type PerformanceStatus = 'scheduled' | 'live' | 'completed' | 'canceled'
type SongStatus = 'pending' | 'completed'

function denied(statusCode: number) {
    return { success: false as const, error: statusCode === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN' }
}

function assertAllowed(access: WriteAccess): asserts access is WriteAccess & { actorUserId: string } {
    if (!access.allowed || !access.actorUserId) {
        throw new Error(access.statusCode === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN')
    }
}

/** Owner check for anything hanging off a performance. */
async function requirePerformanceOwner(performanceId: string): Promise<WriteAccess> {
    const performance = await prisma.performance.findUnique({
        where: { id: performanceId },
        select: { singerId: true }
    })
    if (!performance) {
        return { allowed: false, statusCode: 404, reason: 'reject-not-found', actorUserId: null }
    }
    const access = await requireOwnerWrite(performance.singerId)
    return access
}

function cleanText(value: unknown, maxLength: number): string {
    return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

// --- Profile & Singer Sync ---
export async function syncUserProfile(user: { id: string, email?: string, fullName?: string | null, imageUrl?: string | null }) {
    const access = await requireOwnerWrite(user.id)
    if (!access.allowed) return denied(access.statusCode)

    try {
        const existing = await prisma.profile.findUnique({ where: { id: user.id } })

        if (!existing) {
            // New users get a one-time welcome bonus, recorded in the ledger atomically
            await prisma.$transaction(async (tx) => {
                await tx.profile.create({
                    data: {
                        id: user.id,
                        email: user.email,
                        role: 'audience',
                        nickname: cleanText(user.fullName, 40) || `user_${user.id.slice(-4)}`,
                        avatarUrl: user.imageUrl,
                        points: 0
                    },
                })
                await creditPoints(tx, {
                    profileId: user.id,
                    amount: WELCOME_BONUS_POINTS,
                    type: 'REWARD',
                    description: 'Welcome Bonus Points'
                })
            })
        } else {
            const needsUpdate = existing.email !== user.email || existing.avatarUrl !== user.imageUrl
            if (needsUpdate) {
                await prisma.profile.update({
                    where: { id: user.id },
                    data: {
                        email: user.email,
                        avatarUrl: user.imageUrl,
                    }
                })
            }
        }
        return { success: true as const }
    } catch (error) {
        console.error('Sync Error:', error)
        return { success: false as const, error: 'SYNC_FAILED' }
    }
}

async function isNicknameUnique(nickname: string, excludeUserId?: string) {
    const existing = await prisma.profile.findFirst({
        where: {
            nickname: { equals: nickname, mode: 'insensitive' },
            NOT: excludeUserId ? { id: excludeUserId } : undefined
        },
        select: { id: true }
    })
    return !existing
}

export async function checkNicknameUnique(nickname: string, excludeUserId?: string) {
    return isNicknameUnique(nickname, excludeUserId)
}

export async function updateNickname(userId: string, newNickname: string) {
    const access = await requireOwnerWrite(userId)
    if (!access.allowed) return denied(access.statusCode)

    const nickname = cleanText(newNickname, 40)
    if (!nickname) return { success: false as const, error: 'NICKNAME_REQUIRED' }

    try {
        const isUnique = await isNicknameUnique(nickname, userId)
        if (!isUnique) return { success: false as const, error: 'NICKNAME_DUPLICATE' }

        await prisma.profile.update({
            where: { id: userId },
            data: { nickname }
        })
        revalidatePath('/singer/dashboard')
        return { success: true as const }
    } catch (error) {
        console.error('Update nickname failed:', error)
        return { success: false as const, error: 'UPDATE_FAILED' }
    }
}

export async function registerSinger(user: { id: string, stageName: string }) {
    const access = await requireOwnerWrite(user.id)
    if (!access.allowed) return denied(access.statusCode)

    const stageName = cleanText(user.stageName, 40)
    if (!stageName) return { success: false as const, error: 'NICKNAME_REQUIRED' }

    try {
        const isUnique = await isNicknameUnique(stageName, user.id)
        if (!isUnique) {
            return { success: false as const, error: 'NICKNAME_DUPLICATE' }
        }

        await prisma.$transaction(async (tx) => {
            await tx.profile.update({
                where: { id: user.id },
                data: {
                    role: 'singer',
                    nickname: stageName
                }
            })

            await tx.singer.upsert({
                where: { id: user.id },
                update: { stageName },
                create: {
                    id: user.id,
                    stageName,
                    isVerified: false,
                    fanCount: 0,
                },
            })
        })
        revalidatePath('/singer/dashboard')
        return { success: true as const }
    } catch (error) {
        console.error('Register Singer Error:', error)
        return { success: false as const, error: 'REGISTER_FAILED' }
    }
}

export async function updateSingerProfile(singerId: string, data: { bio?: string, socialLinks?: string, hairColor?: string, topColor?: string, bottomColor?: string }) {
    const access = await requireOwnerWrite(singerId)
    if (!access.allowed) return denied(access.statusCode)

    try {
        // Whitelist: never spread client input into a Prisma update
        await prisma.singer.update({
            where: { id: singerId },
            data: {
                bio: data.bio,
                socialLinks: data.socialLinks,
                hairColor: data.hairColor,
                topColor: data.topColor,
                bottomColor: data.bottomColor,
            }
        })
        revalidatePath('/singer/dashboard')
        revalidatePath(`/singer/${singerId}`)
        return { success: true as const }
    } catch (error) {
        console.error('Update singer profile failed:', error)
        return { success: false as const, error: 'UPDATE_FAILED' }
    }
}

// --- Chat banned words (per singer, used in every performance) ---
const MAX_BANNED_WORDS = 100
const MAX_BANNED_WORD_LENGTH = 30

function sanitizeBannedWords(input: unknown): string[] {
    if (!Array.isArray(input)) return []
    const seen = new Set<string>()
    const words: string[] = []
    for (const item of input) {
        if (typeof item !== 'string') continue
        const word = item.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_BANNED_WORD_LENGTH)
        const key = word.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
        if (!key || seen.has(key)) continue
        seen.add(key)
        words.push(word)
        if (words.length >= MAX_BANNED_WORDS) break
    }
    return words
}

/** The signed-in singer's own banned words. Nobody else can read them. */
export async function getSingerBannedWords(singerId: string) {
    const access = await requireOwnerWrite(singerId)
    if (!access.allowed) return { ...denied(access.statusCode), words: [] as string[] }

    const singer = await prisma.singer.findUnique({ where: { id: singerId }, select: { bannedWords: true } })
    if (!singer) return { success: false as const, error: 'NOT_FOUND', words: [] as string[] }
    return { success: true as const, words: singer.bannedWords }
}

/** Replaces the signed-in singer's banned words. Returns the stored list. */
export async function updateSingerBannedWords(singerId: string, words: string[]) {
    const access = await requireOwnerWrite(singerId)
    if (!access.allowed) return { ...denied(access.statusCode), words: [] as string[] }

    try {
        const singer = await prisma.singer.update({
            where: { id: singerId },
            data: { bannedWords: sanitizeBannedWords(words) },
            select: { bannedWords: true }
        })
        return { success: true as const, words: singer.bannedWords }
    } catch (error) {
        console.error('Update banned words failed:', error)
        return { success: false as const, error: 'UPDATE_FAILED', words: [] as string[] }
    }
}

// --- Point System ---
/** A user can only read their own balance. Anyone else (including guests) sees 0. */
export async function getUserPoints(userId: string) {
    const actorUserId = await getActorUserId()
    if (!actorUserId || actorUserId !== userId) return 0

    const profile = await prisma.profile.findUnique({
        where: { id: actorUserId },
        select: { points: true }
    })
    return profile?.points || 0
}

// NOTE: there is intentionally no "chargePoints" action. Points are credited only
// by the payment approval route (src/app/api/payment/kakao/approve) after the
// payment provider confirms the charge.

export async function sponsorSinger(fanId: string, singerId: string, amount: number, performanceId?: string) {
    const access = await requireOwnerWrite(fanId)
    if (!access.allowed || !access.actorUserId) return denied(access.statusCode)

    const actorUserId = access.actorUserId
    if (!isValidPointAmount(amount)) return { success: false as const, error: 'INVALID_AMOUNT' }
    if (actorUserId === singerId) return { success: false as const, error: 'CANNOT_SPONSOR_SELF' }

    try {
        const fanName = await prisma.$transaction(async (tx) => {
            const [fan, singer] = await Promise.all([
                tx.profile.findUnique({ where: { id: actorUserId }, select: { nickname: true } }),
                tx.singer.findUnique({ where: { id: singerId }, select: { id: true } })
            ])
            if (!singer) throw new Error('SINGER_NOT_FOUND')
            if (!fan) throw new Error('INSUFFICIENT_POINTS')

            await debitPoints(tx, {
                profileId: actorUserId,
                amount,
                type: 'SPONSORSHIP',
                targetSingerId: singerId,
                description: `Sponsored singer ${singerId}`
            })

            await creditPoints(tx, {
                profileId: singerId,
                amount,
                type: 'REWARD',
                description: `Received sponsorship from fan ${actorUserId}`
            })

            return fan.nickname || 'Anonymous'
        })

        // Proof for the realtime server that this donation really happened
        const donationToken = performanceId
            ? createDonationToken({ userId: actorUserId, performanceId, amount, displayName: fanName })
            : null

        return { success: true as const, donationToken }
    } catch (error) {
        const message = error instanceof Error ? error.message : 'UNKNOWN_ERROR'
        if (message !== 'INSUFFICIENT_POINTS') console.error('Sponsorship failed:', error)
        return { success: false as const, error: message }
    }
}

export async function spendPointsForChat(singerId: string, performanceId: string) {
    const access = await requirePerformanceOwner(performanceId)
    if (!access.allowed || !access.actorUserId) return denied(access.statusCode)

    const actorUserId = access.actorUserId
    try {
        await prisma.$transaction(async (tx) => {
            await debitPoints(tx, {
                profileId: actorUserId,
                amount: CHAT_OPEN_COST,
                type: 'CHAT_OPEN',
                description: `Opened chat for performance ${performanceId}`
            })

            await tx.performance.update({
                where: { id: performanceId },
                data: { chatEnabled: true }
            })
        })
        revalidatePath(`/live/${performanceId}`)
        return { success: true as const }
    } catch (error) {
        return { success: false as const, error: error instanceof Error ? error.message : 'UNKNOWN_ERROR' }
    }
}

// --- Realtime ---
/**
 * Issues the signed token that proves to the realtime server that this socket
 * belongs to the owner of the performance.
 */
export async function createRealtimeOwnerControlToken(performanceId: string) {
    const access = await requirePerformanceOwner(performanceId)
    if (!access.allowed || !access.actorUserId) return { ...denied(access.statusCode), token: null }

    const [performance, singer] = await Promise.all([
        prisma.performance.findUnique({ where: { id: performanceId }, select: { chatCapacity: true } }),
        prisma.singer.findUnique({ where: { id: access.actorUserId }, select: { stageName: true } })
    ])

    const token = createRealtimeControlToken({
        userId: access.actorUserId,
        performanceId,
        role: 'owner',
        capacity: performance?.chatCapacity ?? 50,
        displayName: singer?.stageName
    })

    if (!token) {
        console.error('REALTIME_CONTROL_TOKEN_SECRET is not configured; cannot issue owner control token')
        return { success: false as const, error: 'REALTIME_NOT_CONFIGURED', token: null }
    }

    return { success: true as const, token }
}

// --- Singer Data & Performances (public reads) ---
export async function getSinger(id: string) {
    return await prisma.singer.findUnique({
        where: { id },
        include: {
            // Public profile fields only: never expose email or point balance
            profile: { select: { id: true, nickname: true, avatarUrl: true, role: true } },
            performances: {
                where: { status: { not: 'canceled' } },
                orderBy: { startTime: 'desc' }
            }
        }
    })
}

export async function getPerformances(singerId: string) {
    return await prisma.performance.findMany({
        where: { singerId },
        orderBy: { startTime: 'desc' },
        include: {
            performanceSongs: {
                select: {
                    order: true,
                    status: true,
                    song: {
                        select: {
                            id: true,
                            title: true,
                            artist: true
                        }
                    }
                }
            }
        }
    })
}

export async function getPerformanceById(id: string) {
    const p = await prisma.performance.findUnique({
        where: { id },
        include: {
            performanceSongs: {
                orderBy: { order: 'asc' },
                include: { song: true }
            }
        }
    })
    if (!p) return null
    return {
        ...p,
        songs: p.performanceSongs.map(ps => ({
            ...ps.song,
            status: ps.status,
            order: ps.order
        }))
    }
}

export async function updatePerformanceStatus(id: string, status: PerformanceStatus) {
    assertAllowed(await requirePerformanceOwner(id))

    await prisma.performance.update({
        where: { id },
        data: { status }
    })
    revalidatePath('/singer/dashboard')
    revalidatePath(`/live/${id}`)
}

// --- Songs ---
export async function getSongs(singerId: string) {
    return await prisma.song.findMany({
        where: { singerId, isRepertoire: true },
        orderBy: { createdAt: 'desc' }
    })
}

export async function addSong(data: { singerId: string, title: string, artist: string, youtubeUrl?: string }) {
    assertAllowed(await requireOwnerWrite(data.singerId))

    const title = cleanText(data.title, 200)
    if (!title) throw new Error('TITLE_REQUIRED')

    await prisma.song.create({
        data: {
            singerId: data.singerId,
            title,
            artist: cleanText(data.artist, 200) || 'Unknown',
            youtubeUrl: cleanText(data.youtubeUrl, 500) || null,
        }
    })
    revalidatePath('/singer/dashboard')
}

export async function deleteSong(songId: string) {
    const song = await prisma.song.findUnique({ where: { id: songId }, select: { singerId: true } })
    assertAllowed(await requireOwnerWrite(song?.singerId))

    await prisma.song.delete({ where: { id: songId } })
    revalidatePath('/singer/dashboard')
}

export async function updatePerformanceSetlist(data: {
    performanceId: string,
    singerId: string,
    songIds: string[]
}) {
    const access = await requirePerformanceOwner(data.performanceId)
    if (!access.allowed || !access.actorUserId) return denied(access.statusCode)

    const actorUserId = access.actorUserId
    try {
        await prisma.$transaction(async (tx) => {
            // Only the owner's own songs may be put on the setlist
            const ownedSongs = await tx.song.findMany({
                where: { id: { in: data.songIds }, singerId: actorUserId },
                select: { id: true }
            })
            const ownedIds = new Set(ownedSongs.map(s => s.id))
            const songIds = data.songIds.filter((id, index, all) => ownedIds.has(id) && all.indexOf(id) === index)

            // Preserve the played/pending state of songs that stay on the list
            const existingMapping = await tx.performanceSong.findMany({
                where: { performanceId: data.performanceId },
                select: { songId: true, status: true }
            })
            const statusMap: Record<string, string> = {}
            existingMapping.forEach(m => {
                statusMap[m.songId] = m.status
            })

            await tx.performanceSong.deleteMany({
                where: { performanceId: data.performanceId }
            })

            if (songIds.length > 0) {
                await tx.performanceSong.createMany({
                    data: songIds.map((songId, index) => ({
                        performanceId: data.performanceId,
                        songId,
                        order: index,
                        status: statusMap[songId] || 'pending'
                    }))
                })
            }
        })
        revalidatePath('/singer/dashboard')
        revalidatePath(`/live/${data.performanceId}`)
        revalidatePath('/singer/live')
        return { success: true as const }
    } catch (error) {
        console.error('Failed to update setlist:', error)
        return { success: false as const, error: 'UPDATE_FAILED' }
    }
}

export async function updateSongStatus(performanceId: string, songId: string, status: SongStatus) {
    const access = await requirePerformanceOwner(performanceId)
    if (!access.allowed) return denied(access.statusCode)
    if (status !== 'pending' && status !== 'completed') return { success: false as const, error: 'INVALID_STATUS' }

    try {
        await prisma.performanceSong.updateMany({
            where: { performanceId, songId },
            data: { status }
        })
        revalidatePath(`/live/${performanceId}`)
        revalidatePath(`/singer/live`)
        return { success: true as const }
    } catch (error) {
        console.error('Update song status failed:', error)
        return { success: false as const, error: 'UPDATE_FAILED' }
    }
}

export async function updateSetlistOrder(performanceId: string, songIds: string[]) {
    assertAllowed(await requirePerformanceOwner(performanceId))

    await prisma.$transaction(
        songIds.map((id, index) =>
            prisma.performanceSong.updateMany({
                where: { performanceId, songId: id },
                data: { order: index }
            })
        )
    )
    revalidatePath(`/live/${performanceId}`)
}

// Creating a performance (and charging its registration fee) lives in
// POST /api/performances — there is deliberately no duplicate server action.

export async function deletePerformance(id: string) {
    assertAllowed(await requirePerformanceOwner(id))

    await prisma.performance.delete({ where: { id } })
    revalidatePath('/singer/dashboard')
}

export async function togglePerformanceChat(performanceId: string, enabled: boolean) {
    const access = await requirePerformanceOwner(performanceId)
    if (!access.allowed) return denied(access.statusCode)

    try {
        await prisma.performance.update({
            where: { id: performanceId },
            data: { chatEnabled: Boolean(enabled) }
        })
        revalidatePath(`/live/${performanceId}`)
        revalidatePath('/singer/live')
        return { success: true as const }
    } catch (error) {
        console.error('Failed to toggle chat:', error)
        return { success: false as const, error: 'UPDATE_FAILED' }
    }
}

export async function updatePerformance(data: {
    id: string,
    singerId: string,
    title?: string,
    locationText?: string,
    lat?: number,
    lng?: number,
    startTime?: string,
    endTime?: string,
    chatEnabled?: boolean,
    streamingEnabled?: boolean
}) {
    const access = await requirePerformanceOwner(data.id)
    if (!access.allowed) return denied(access.statusCode)

    try {
        const updateData: {
            title?: string
            locationText?: string
            locationLat?: number
            locationLng?: number
            startTime?: Date
            endTime?: Date
            chatEnabled?: boolean
            streamingEnabled?: boolean
        } = {}
        if (data.title) updateData.title = cleanText(data.title, 200)
        if (data.locationText) updateData.locationText = cleanText(data.locationText, 300)
        if (typeof data.lat === 'number') updateData.locationLat = data.lat
        if (typeof data.lng === 'number') updateData.locationLng = data.lng
        if (data.startTime) updateData.startTime = new Date(data.startTime)
        if (data.endTime) updateData.endTime = new Date(data.endTime)
        if (data.chatEnabled !== undefined) updateData.chatEnabled = Boolean(data.chatEnabled)
        if (data.streamingEnabled !== undefined) updateData.streamingEnabled = Boolean(data.streamingEnabled)

        await prisma.performance.update({
            where: { id: data.id },
            data: updateData
        })
        revalidatePath('/singer/dashboard')
        revalidatePath(`/live/${data.id}`)
        return { success: true as const }
    } catch (error) {
        console.error('Failed to update performance:', error)
        return { success: false as const, error: 'UPDATE_FAILED' }
    }
}

// --- Song requests ---
export async function getPerformanceRequests(performanceId: string) {
    return await prisma.songRequest.findMany({
        where: { performanceId },
        orderBy: { createdAt: 'desc' }
    })
}

/** Audience song request: open to guests by design, all fields length-limited. */
export async function createSongRequest(data: { performanceId: string, title: string, artist?: string, requesterName?: string }) {
    const title = cleanText(data.title, 200)
    if (!title) throw new Error('TITLE_REQUIRED')

    const performanceId = cleanText(data.performanceId, 100)
    const performance = await prisma.performance.findUnique({
        where: { id: performanceId },
        select: { id: true, status: true }
    })
    if (!performance) throw new Error('PERFORMANCE_NOT_FOUND')
    if (performance.status === 'completed' || performance.status === 'canceled') throw new Error('PERFORMANCE_ENDED')

    // A signed-in requester is named from their own profile, never from the request
    const actorUserId = await getActorUserId()
    let requesterName = ''
    if (actorUserId) {
        const profile = await prisma.profile.findUnique({ where: { id: actorUserId }, select: { nickname: true } })
        requesterName = profile?.nickname || ''
    } else {
        requesterName = cleanText(data.requesterName, 40)
    }

    return await prisma.songRequest.create({
        data: {
            performanceId,
            title,
            artist: cleanText(data.artist, 200),
            requesterName: requesterName || 'Anonymous',
            status: 'pending'
        }
    })
}

export async function acceptSongRequest(id: string, _singerId?: string) {
    const existing = await prisma.songRequest.findUnique({ where: { id }, select: { performanceId: true } })
    if (!existing) throw new Error('NOT_FOUND')
    const access = await requirePerformanceOwner(existing.performanceId)
    assertAllowed(access)
    const singerId = access.actorUserId

    return await prisma.$transaction(async (tx) => {
        const request = await tx.songRequest.update({
            where: { id },
            data: { status: 'accepted' }
        })

        const song = await tx.song.create({
            data: {
                singerId,
                title: request.title,
                artist: request.artist || 'Unknown',
                isRepertoire: false,
                tags: '["requested"]'
            }
        })

        const count = await tx.performanceSong.count({
            where: { performanceId: request.performanceId }
        })

        await tx.performanceSong.create({
            data: {
                performanceId: request.performanceId,
                songId: song.id,
                order: count,
                status: 'pending'
            }
        })

        return song
    })
}

export async function rejectSongRequest(id: string) {
    const existing = await prisma.songRequest.findUnique({ where: { id }, select: { performanceId: true } })
    if (!existing) throw new Error('NOT_FOUND')
    assertAllowed(await requirePerformanceOwner(existing.performanceId))

    return await prisma.songRequest.update({
        where: { id },
        data: { status: 'rejected' }
    })
}

// --- Booking requests ---
/** Booking requests contain the requester's contact details: owner only. */
export async function getBookingRequests(singerId: string) {
    const access = await requireOwnerWrite(singerId)
    if (!access.allowed) return []

    return await prisma.bookingRequest.findMany({
        where: { singerId },
        orderBy: { createdAt: 'desc' }
    })
}

export async function createBookingRequest(data: {
    singerId: string,
    name: string,
    contact: string,
    eventType: string,
    eventDate?: string,
    location?: string,
    budget?: string,
    message?: string
}) {
    // Open to guests by design; every field is length-limited.
    const requesterName = cleanText(data.name, 80)
    const contactInfo = cleanText(data.contact, 200)
    const eventType = cleanText(data.eventType, 80)
    if (!requesterName || !contactInfo || !eventType) throw new Error('MISSING_FIELDS')

    const singerId = cleanText(data.singerId, 100)
    const singer = await prisma.singer.findUnique({ where: { id: singerId }, select: { id: true } })
    if (!singer) throw new Error('SINGER_NOT_FOUND')

    const eventDate = data.eventDate ? new Date(data.eventDate) : null
    if (eventDate && Number.isNaN(eventDate.getTime())) throw new Error('INVALID_EVENT_DATE')

    await prisma.bookingRequest.create({
        data: {
            singerId,
            requesterName,
            contactInfo,
            eventType,
            eventDate,
            location: cleanText(data.location, 300) || null,
            budget: cleanText(data.budget, 100) || null,
            message: cleanText(data.message, 2000) || null,
            status: 'pending'
        }
    })
    // The stored contact details are never echoed back to an anonymous caller
    return { success: true as const }
}

// --- Teams ---
export async function updateTeamId(singerId: string, teamId: string | null) {
    const access = await requireOwnerWrite(singerId)
    if (!access.allowed) return denied(access.statusCode)

    try {
        await prisma.singer.update({
            where: { id: singerId },
            data: { teamId: teamId ? cleanText(teamId, 60) || null : null }
        })
        revalidatePath(`/singer/${singerId}`)
        revalidatePath('/singer/dashboard')
        return { success: true as const }
    } catch (error) {
        console.error('Update team failed:', error)
        return { success: false as const, error: 'UPDATE_FAILED' }
    }
}

export async function getTeamMembers(teamId: string) {
    return await prisma.singer.findMany({
        where: { teamId },
        orderBy: { createdAt: 'asc' }
    })
}

// --- Account ---
/** Deletes the caller's own account data. All-or-nothing. */
export async function withdrawUser(userId: string) {
    const access = await requireOwnerWrite(userId)
    if (!access.allowed) return denied(access.statusCode)

    try {
        await prisma.$transaction(async (tx) => {
            // Children first, to respect foreign keys without cascade
            await tx.performanceSong.deleteMany({ where: { performance: { singerId: userId } } })
            await tx.performance.deleteMany({ where: { singerId: userId } })
            await tx.song.deleteMany({ where: { singerId: userId } })
            await tx.bookingRequest.deleteMany({ where: { singerId: userId } })
            await tx.follow.deleteMany({ where: { OR: [{ singerId: userId }, { fanId: userId }] } })
            await tx.pointTransaction.deleteMany({ where: { profileId: userId } })
            await tx.singer.deleteMany({ where: { id: userId } })
            await tx.profile.deleteMany({ where: { id: userId } })
        })

        revalidatePath('/')
        revalidatePath('/singer/dashboard')

        return { success: true as const }
    } catch (error) {
        console.error('Withdrawal error:', error)
        return { success: false as const, error: 'WITHDRAW_FAILED' }
    }
}
