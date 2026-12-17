'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getDemoData } from '@/lib/demo-mode'
import { getSinger } from '@/services/singer'
import type { Song } from '@prisma/client'
import { QRCodeSVG } from '@/lib/qrcode'
import { Users, Music, MapPin, QrCode, Star, Calendar } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'

// getSinger() does not load the repertoire, so `songs` is normally absent
type DemoSinger = NonNullable<Awaited<ReturnType<typeof getSinger>>> & { songs?: Song[] }

export default function DemoSingerPage() {
  const router = useRouter()
  const [singer, setSinger] = useState<DemoSinger | null>(null)
  const [loading, setLoading] = useState(true)
  const { t } = useLanguage()
  const [logoData, setLogoData] = useState<{ url: string; aspect: number } | null>(null)

  useEffect(() => {
    if (!singer?.stageName || typeof window === 'undefined') return
    const canvas = document.createElement('canvas')
    const displayId = singer.stageName
    const displayIdWithAt = displayId.startsWith('@') ? displayId : `@${displayId}`
    
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    
    ctx.font = 'bold 24px Inter, system-ui, sans-serif'
    const textMetrics = ctx.measureText(displayIdWithAt)
    const paddingX = 18
    const paddingY = 10
    const textWidth = Math.ceil(textMetrics.width)
    const textHeight = 20
    
    canvas.width = textWidth + paddingX * 2
    canvas.height = textHeight + paddingY * 2
    
    const ctx2 = canvas.getContext('2d')
    if (!ctx2) return
    
    // Draw premium background pill
    const gradient = ctx2.createLinearGradient(0, 0, canvas.width, 0)
    gradient.addColorStop(0, '#6366f1') // Indigo-500
    gradient.addColorStop(1, '#a855f7') // Purple-500
    
    ctx2.fillStyle = gradient
    ctx2.beginPath()
    if (typeof ctx2.roundRect === 'function') {
      ctx2.roundRect(0, 0, canvas.width, canvas.height, canvas.height / 2)
    } else {
      const radius = canvas.height / 2
      ctx2.moveTo(radius, 0)
      ctx2.lineTo(canvas.width - radius, 0)
      ctx2.quadraticCurveTo(canvas.width, 0, canvas.width, radius)
      ctx2.lineTo(canvas.width, canvas.height - radius)
      ctx2.quadraticCurveTo(canvas.width, canvas.height, canvas.width - radius, canvas.height)
      ctx2.lineTo(radius, canvas.height)
      ctx2.quadraticCurveTo(0, canvas.height, 0, canvas.height - radius)
      ctx2.lineTo(0, radius)
      ctx2.quadraticCurveTo(0, 0, radius, 0)
    }
    ctx2.fill()
    
    // White border
    ctx2.strokeStyle = '#ffffff'
    ctx2.lineWidth = 3
    ctx2.stroke()
    
    // Text
    ctx2.fillStyle = '#ffffff'
    ctx2.font = 'bold 20px Inter, system-ui, sans-serif'
    ctx2.textAlign = 'center'
    ctx2.textBaseline = 'middle'
    ctx2.fillText(displayIdWithAt, canvas.width / 2, canvas.height / 2)
    
    setLogoData({
      url: canvas.toDataURL(),
      aspect: canvas.width / canvas.height
    })
  }, [singer?.stageName])

  const getLogoSettings = (qrSize: number) => {
    if (!logoData) return undefined
    const height = qrSize * 0.16
    let width = height * logoData.aspect
    const maxWidth = qrSize * 0.42
    if (width > maxWidth) {
      width = maxWidth
    }
    return {
      src: logoData.url,
      height: height,
      width: width,
      excavate: true,
    }
  }

  useEffect(() => {
    async function loadDemo() {
      try {
        const demoData = await getDemoData()
        if (!demoData?.singerId) {
          router.push('/demo')
          return
        }

        const s = await getSinger(demoData.singerId)
        if (s) setSinger(s)
      } catch (error) {
        console.error('Demo singer load error:', error)
      } finally {
        setLoading(false)
      }
    }
    loadDemo()
  }, [router])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0a0f] text-white">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-cyan-400 border-t-transparent" />
      </div>
    )
  }

  if (!singer) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0a0f] text-white">
        <div className="text-center">
          <h2 className="text-2xl font-black">Demo singer not found</h2>
          <button 
            onClick={() => router.push('/demo')}
            className="mt-4 rounded-2xl bg-cyan-400 px-6 py-3 text-sm font-black text-black"
          >
            Back to Demo Home
          </button>
        </div>
      </div>
    )
  }

  const qrValue = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/demo/singer/${singer.id}`
  const performances = singer.performances || []
  const songs = singer.songs || []

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      {/* Demo Banner */}
      <div className="sticky top-0 z-50 border-b border-amber-400/30 bg-amber-400/10 px-4 py-2 text-center text-sm font-bold uppercase tracking-[0.16em] text-amber-300">
        🎭 DEMO MODE - Singer Profile Preview (No real transactions)
      </div>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {/* Profile Header */}
        <section className="mb-8 rounded-[36px] border border-white/8 bg-[#0f1d31] p-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-center">
            {/* Avatar */}
            <div className="flex h-32 w-32 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-500 text-4xl font-black text-black">
              {(singer.stageName || 'D').charAt(0)}
            </div>

            <div className="flex-1">
              <div className="mb-2 flex items-center gap-3">
                <h1 className="text-4xl font-black italic">{singer.stageName}</h1>
                {singer.isVerified && (
                  <div className="rounded-full bg-emerald-400/10 px-3 py-1 text-[10px] font-black text-emerald-300">Verified</div>
                )}
              </div>
              
              <p className="mb-4 max-w-xl text-sm leading-relaxed text-white/60">{singer.bio}</p>
              
              <div className="flex flex-wrap gap-4 text-sm font-bold text-white/74">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-cyan-300" />
                  {singer.fanCount || 0} Followers
                </div>
                <div className="flex items-center gap-2">
                  <Music className="h-4 w-4 text-emerald-300" />
                  {performances.length} Performances
                </div>
                <div className="flex items-center gap-2">
                  <Star className="h-4 w-4 text-amber-300" />
                  {songs.length} Songs
                </div>
              </div>
            </div>

            {/* QR Code */}
            <div className="text-center">
              <div className="inline-block rounded-2xl border border-white/8 bg-white p-4">
                <QRCodeSVG
                  value={qrValue}
                  size={128}
                  level="H"
                  imageSettings={getLogoSettings(128)}
                />
              </div>
              <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">@{singer.stageName}</p>
            </div>
          </div>
        </section>

        {/* Performances */}
        <section className="mb-8">
          <h2 className="mb-4 text-2xl font-black">Performances</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {performances.map((perf) => (
              <div 
                key={perf.id}
                onClick={() => router.push(`/demo/live/${perf.id}`)}
                className="cursor-pointer rounded-[28px] border border-white/8 bg-white/[0.04] p-6 transition-all hover:border-white/20"
              >
                <div className="mb-3 flex items-center gap-2">
                  <div className={`rounded-full px-3 py-1 text-[10px] font-black uppercase ${
                    perf.status === 'live' ? 'bg-red-500/10 text-red-300' : 
                    perf.status === 'scheduled' ? 'bg-cyan-400/10 text-cyan-300' : 
                    'bg-white/5 text-white/45'
                  }`}>
                    {perf.status === 'live' ? '🔴 Live' : perf.status === 'scheduled' ? '⏰ Scheduled' : perf.status}
                  </div>
                </div>
                <h3 className="mb-2 font-black italic">{perf.title}</h3>
                <div className="flex items-center gap-2 text-sm text-white/60">
                  <MapPin className="h-4 w-4" />
                  {perf.locationText}
                </div>
                <div className="mt-2 flex items-center gap-2 text-sm text-white/60">
                  <Calendar className="h-4 w-4" />
                  {new Date(perf.startTime).toLocaleDateString('ko-KR')}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Songs / Repertoire */}
        <section>
          <h2 className="mb-4 text-2xl font-black">Repertoire</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {songs.slice(0, 6).map((song) => (
              <div key={song.id} className="rounded-2xl border border-white/8 bg-white/[0.04] p-4">
                <div className="font-black">{song.title}</div>
                <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-white/38">{song.artist}</div>
                {song.youtubeUrl && (
                  <a 
                    href={song.youtubeUrl} 
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-[10px] font-bold uppercase tracking-[0.14em] text-cyan-300"
                  >
                    Watch on YouTube →
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  )
}
