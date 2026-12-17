import { currentUser } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'

/**
 * Returns the signed-in administrator, or null.
 * An administrator is a Clerk user whose verified primary email is either in
 * the `admins` table or in the ADMIN_EMAILS env var (comma separated, used to
 * bootstrap the first admin).
 */
export async function getCurrentAdmin(): Promise<{ userId: string; email: string; role: string } | null> {
    const user = await currentUser()
    if (!user) return null

    const primary = user.emailAddresses.find((address) => address.id === user.primaryEmailAddressId)
    if (!primary || primary.verification?.status !== 'verified') return null
    const email = primary.emailAddress.toLowerCase()

    const bootstrapAdmins = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean)
    if (bootstrapAdmins.includes(email)) {
        return { userId: user.id, email, role: 'super_admin' }
    }

    const admin = await prisma.admin.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { role: true },
    })
    return admin ? { userId: user.id, email, role: admin.role } : null
}
