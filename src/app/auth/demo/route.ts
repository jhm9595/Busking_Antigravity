import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAppUrl } from '@/lib/app-url'
import { ensureDemoData } from '@/lib/demo-mode'

async function signInDemo() {
    const appUrl = getAppUrl()
    try {
        const supabase = await createClient()

        // Demo user credentials (stored in environment for security)
        // No built-in credentials: demo login only works when both are configured
        const demoEmail = process.env.DEMO_USER_EMAIL
        const demoPassword = process.env.DEMO_USER_PASSWORD
        if (!demoEmail || !demoPassword) {
            return NextResponse.redirect(new URL('/explore?demo=1', appUrl), 303)
        }

        // Sign in as demo user
        const { data, error } = await supabase.auth.signInWithPassword({
            email: demoEmail,
            password: demoPassword,
        })

        if (error) {
            console.error('Demo login error:', error.message)
            return NextResponse.redirect(new URL('/login?error=demo_failed', appUrl))
        }

        // Ensure demo data exists
        try {
            await ensureDemoData()
        } catch (e) {
            // Non-blocking - demo data setup is optional
            console.warn('Demo data setup skipped:', e)
        }

        // Redirect to singer dashboard
        return NextResponse.redirect(new URL('/singer/dashboard', appUrl))
    } catch (error) {
        console.error('Demo auth error:', error)
        return NextResponse.redirect(new URL('/login?error=demo_failed', appUrl))
    }
}

export async function POST() {
    return signInDemo()
}
