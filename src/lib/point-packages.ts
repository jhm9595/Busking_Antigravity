/**
 * Point packages. The server is the only source of truth for price and
 * points — the client sends just a package id.
 */
export interface PointPackageDefinition {
    id: 'starter' | 'bronze' | 'silver' | 'gold'
    label: string
    points: number
    bonus: number
    /** Price in KRW */
    price: number
}

export const POINT_PACKAGES: readonly PointPackageDefinition[] = [
    { id: 'starter', label: 'Starter', points: 1000, bonus: 0, price: 1100 },
    { id: 'bronze', label: 'Bronze', points: 5000, bonus: 250, price: 5500 },
    { id: 'silver', label: 'Silver', points: 10000, bonus: 1500, price: 11000 },
    { id: 'gold', label: 'Gold', points: 30000, bonus: 6000, price: 33000 },
]

export function getPointPackage(id: unknown): PointPackageDefinition | null {
    return POINT_PACKAGES.find((pkg) => pkg.id === id) ?? null
}
