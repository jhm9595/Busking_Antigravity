import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { auth } from '@clerk/nextjs/server'
import { SignOutButton } from '@clerk/nextjs'
import { Users, Music, MapPin, BarChart3, Shield, LogOut } from 'lucide-react'
import { getCurrentAdmin } from '@/lib/admin'

export const dynamic = 'force-dynamic'

const NAV_ITEMS = [
  { href: '/admin/singers', label: 'Singers', icon: Users, color: 'text-primary' },
  { href: '/admin/venues', label: 'Venues', icon: MapPin, color: 'text-green-500' },
  { href: '/admin/analytics', label: 'Analytics', icon: BarChart3, color: 'text-purple-500' },
  { href: '/admin/moderation', label: 'Moderation', icon: Shield, color: 'text-amber-500' },
  { href: '/admin/live', label: 'Live Music', icon: Music, color: 'text-red-500' },
]

// Server component: the check runs before any admin page is rendered or sent.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { userId } = await auth()
  if (!userId) redirect('/sign-in')

  const admin = await getCurrentAdmin()
  // Non-admins get a 404 so the admin area is not discoverable
  if (!admin) notFound()

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card/50 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 py-3 flex justify-between items-center">
          <Link href="/admin/dashboard" className="text-xl font-black">🛡 Admin</Link>
          <SignOutButton redirectUrl="/">
            <button
              aria-label="Sign out"
              className="p-2 hover:bg-white/10 rounded-xl text-muted-foreground hover:text-foreground transition-all"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </SignOutButton>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 py-8">
        <nav className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
          {NAV_ITEMS.map(({ href, label, icon: Icon, color }) => (
            <Link
              key={href}
              href={href}
              className="p-4 rounded-2xl border border-border bg-card hover:border-primary/40 hover:shadow-lg transition-all text-center"
            >
              <Icon className={`w-8 h-8 mx-auto mb-2 ${color}`} />
              <div className="text-sm font-bold">{label}</div>
            </Link>
          ))}
        </nav>

        <main>{children}</main>
      </div>
    </div>
  )
}
