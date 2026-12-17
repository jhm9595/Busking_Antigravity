import { auth } from '@clerk/nextjs/server'
import { evaluateTrustBoundary } from '@/lib/security-contract'

export interface WriteAccess {
    allowed: boolean
    statusCode: number
    reason: string
    actorUserId: string | null
}

/**
 * Pure decision: may `userId` write a resource owned by `ownerId`?
 * Pass `ownerRequired` when the resource must belong to the caller.
 * A missing owner on an owner-required write is treated as "not found".
 */
export function resolveWriteAccess(
    userId: string | null | undefined,
    options: { ownerId?: string | null; ownerRequired?: boolean } = {}
): WriteAccess {
    const actorUserId = userId ?? null
    const ownerRequired = options.ownerRequired ?? false

    if (actorUserId && ownerRequired && !options.ownerId) {
        return { allowed: false, statusCode: 404, reason: 'reject-not-found', actorUserId }
    }

    const decision = evaluateTrustBoundary({
        action: 'write',
        authState: { userId: actorUserId },
        ownerId: options.ownerId ?? undefined,
        ownerRequired,
    })

    return { ...decision, actorUserId }
}

/** The caller must be signed in. Identity always comes from Clerk, never from the request. */
export async function requireAuthenticatedWrite(): Promise<WriteAccess> {
    const authState = await auth()
    return resolveWriteAccess(authState.userId)
}

/** The caller must be signed in AND be `ownerId`. */
export async function requireOwnerWrite(ownerId: string | null | undefined): Promise<WriteAccess> {
    const authState = await auth()
    return resolveWriteAccess(authState.userId, { ownerId, ownerRequired: true })
}

/** Signed-in user id, or null. For optional personalisation of public reads. */
export async function getActorUserId(): Promise<string | null> {
    const authState = await auth()
    return authState.userId ?? null
}

export function accessErrorCode(statusCode: number): 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' {
    if (statusCode === 401) return 'UNAUTHORIZED'
    if (statusCode === 404) return 'NOT_FOUND'
    return 'FORBIDDEN'
}
