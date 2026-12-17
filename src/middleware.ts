import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

// Routes reachable without signing in. Everything else requires a Clerk session.
// API routes listed here still authenticate their own write handlers.
const isPublicRoute = createRouteMatcher([
    '/',
    // Crawler files (the matcher below does not skip .txt/.xml)
    '/robots.txt',
    '/sitemap.xml',
    '/ads.txt',
    '/about',
    '/privacy',
    '/terms',
    '/contact',
    '/guides(.*)',
    '/explore(.*)',
    '/singer/([^/]+)',
    '/live/([^/]+)',
    '/sign-in(.*)',
    '/sign-up(.*)',
    '/auth/demo(.*)',
    '/auth/callback(.*)',
    '/api/demo(.*)',
    // Guest audience actions (no login by design; the handlers length-limit input)
    '/api/song-requests',
    '/api/booking',
])

// Public read-only APIs: GET/HEAD without a session, every other method needs one.
const isPublicReadApi = createRouteMatcher([
    '/api/performances(.*)',
    '/api/songs(.*)',
    '/api/singers(.*)',
])

const READ_METHODS = new Set(['GET', 'HEAD'])

function isPublicRequest(request: NextRequest) {
    if (isPublicRoute(request)) return true
    return READ_METHODS.has(request.method) && isPublicReadApi(request)
}

// Internal design/prototype pages: never served in production.
const isDevOnlyRoute = createRouteMatcher([
    '/design-flow(.*)',
    '/design-preview(.*)',
    '/design-to-be(.*)',
])

const isDevelopment = process.env.NODE_ENV === 'development'

function withDevCors(response: NextResponse) {
    response.headers.set('Access-Control-Allow-Origin', '*')
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
    return response
}

export default clerkMiddleware(async (auth, request: NextRequest) => {
    const isApi = request.nextUrl.pathname.startsWith('/api')

    // Development only: let external API testing tools through CORS preflight
    if (isDevelopment && isApi && request.method === 'OPTIONS') {
        return withDevCors(new NextResponse(null, { status: 204 }))
    }

    if (!isDevelopment && isDevOnlyRoute(request)) {
        return new NextResponse(null, { status: 404 })
    }

    // SECURITY: everything that is not explicitly public requires authentication.
    // This runs in development too, so auth bugs show up before they ship.
    // /admin is additionally restricted to administrators in src/app/admin/layout.tsx.
    if (!isPublicRequest(request)) {
        await auth.protect()
    }

    const response = NextResponse.next()
    return isDevelopment && isApi ? withDevCors(response) : response
})

export const config = {
    matcher: [
        // Skip Next.js internals and all static files, unless found in search params
        '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
        // Always run for API routes
        '/(api|trpc)(.*)',
    ],
}
