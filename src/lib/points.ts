import type { Prisma } from '@prisma/client'

/**
 * Server-only point ledger helpers. This file must never get a 'use server'
 * directive: crediting points is only reachable through verified flows
 * (payment approval, ad reward, sponsorship), never directly from a client.
 */

export type PointTransactionType =
    | 'CHARGE'
    | 'REWARD'
    | 'AD_REWARD'
    | 'SPONSORSHIP'
    | 'CHAT_OPEN'
    | 'PERFORMANCE_REGISTER'

export const MAX_SPONSOR_AMOUNT = 100_000

export function isValidPointAmount(amount: unknown, max = MAX_SPONSOR_AMOUNT): amount is number {
    return typeof amount === 'number' && Number.isInteger(amount) && amount >= 1 && amount <= max
}

export async function creditPoints(
    tx: Prisma.TransactionClient,
    params: { profileId: string; amount: number; type: PointTransactionType; description?: string; targetSingerId?: string }
): Promise<number> {
    const profile = await tx.profile.update({
        where: { id: params.profileId },
        data: { points: { increment: params.amount } },
        select: { points: true },
    })
    await tx.pointTransaction.create({
        data: {
            profileId: params.profileId,
            amount: params.amount,
            type: params.type,
            description: params.description,
            targetSingerId: params.targetSingerId,
        },
    })
    return profile.points
}

/**
 * Atomically deducts points. The balance check and the decrement happen in a
 * single UPDATE so two concurrent requests cannot both spend the same points.
 * Throws INSUFFICIENT_POINTS when the balance is too low.
 */
export async function debitPoints(
    tx: Prisma.TransactionClient,
    params: { profileId: string; amount: number; type: PointTransactionType; description?: string; targetSingerId?: string }
): Promise<void> {
    const updated = await tx.profile.updateMany({
        where: { id: params.profileId, points: { gte: params.amount } },
        data: { points: { decrement: params.amount } },
    })
    if (updated.count !== 1) {
        throw new Error('INSUFFICIENT_POINTS')
    }
    await tx.pointTransaction.create({
        data: {
            profileId: params.profileId,
            amount: -params.amount,
            type: params.type,
            description: params.description,
            targetSingerId: params.targetSingerId,
        },
    })
}
