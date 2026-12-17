/**
 * Lifecycle contract for GET handler read-only verification.
 * Used by test-suite/lifecycle/read-only.test.js
 */

/**
 * Analyzes a GET route source to verify it does NOT write to the database.
 * @param {string} routePath - The route file path (for error messages)
 * @param {string} fileSource - The full source of the route file
 * @returns {{ passesNoWriteContract: boolean, reasons: string[] }}
 */
function extractGetHandler(fileSource) {
    const start = fileSource.search(/export\s+async\s+function\s+GET\b/)
    if (start === -1) return null
    const rest = fileSource.slice(start + 1)
    const next = rest.search(/export\s+async\s+function\s+\w+/)
    return next === -1 ? fileSource.slice(start) : fileSource.slice(start, start + 1 + next)
}

function evaluateGetHandlerNoWriteContract(routePath, fileSource) {
    const reasons = []
    // Only the GET handler is under contract; POST/PATCH in the same file may write.
    const source = extractGetHandler(fileSource)
    if (source === null) {
        return { routePath, hasGetHandler: false, passesNoWriteContract: false, reasons: ['No GET handler found'], foundWrites: [], usesSharedResolver: false }
    }

    // Check for Prisma write operations
    const writePatterns = [
        { pattern: /prisma\.\w+\.update\s*\(/, name: 'prisma.update()' },
        { pattern: /prisma\.\w+\.create\s*\(/, name: 'prisma.create()' },
        { pattern: /prisma\.\w+\.delete\s*\(/, name: 'prisma.delete()' },
        { pattern: /prisma\.\w+\.upsert\s*\(/, name: 'prisma.upsert()' },
        { pattern: /prisma\.\$transaction\s*\(/, name: 'prisma.$transaction()' },
        { pattern: /prisma\.\w+\.updateMany\s*\(/, name: 'prisma.updateMany()' },
        { pattern: /prisma\.\w+\.deleteMany\s*\(/, name: 'prisma.deleteMany()' },
    ]

    const foundWrites = writePatterns
        .filter(({ pattern }) => pattern.test(source))
        .map(({ name }) => name)

    if (foundWrites.length > 0) {
        reasons.push(`Found DB write operations: ${foundWrites.join(', ')}`)
    }

    // Check for shared resolver usage (preferred pattern)
    const usesSharedResolver = /resolvePerformanceStatus\s*\(/.test(source)
    if (!usesSharedResolver) {
        reasons.push('Does not use shared resolvePerformanceStatus() from @/lib/performance-lifecycle')
    }

    // GET handler should not have WRITE or MUTATE in comments
    const hasWriteComment = /(?:WRITE|MUTATE|UPDATE|CREATE|DELETE)\s*:/i.test(source)
    if (hasWriteComment) {
        reasons.push('Source contains WRITE/MUTATE comments suggesting mutation intent')
    }

    return {
        routePath,
        hasGetHandler: true,
        passesNoWriteContract: foundWrites.length === 0,
        reasons,
        foundWrites,
        usesSharedResolver
    }
}

module.exports = { evaluateGetHandlerNoWriteContract }
