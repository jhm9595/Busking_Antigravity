'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useLanguage } from '@/contexts/LanguageContext'

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useLanguage()

  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="min-h-[70dvh] flex flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-black">{t('common.error_title')}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t('common.error_desc')}</p>
      {error.digest && <p className="font-mono text-xs text-muted-foreground">ref: {error.digest}</p>}
      <div className="mt-2 flex gap-3">
        <button
          onClick={reset}
          className="rounded-2xl bg-primary px-6 py-3 text-sm font-black text-primary-foreground transition-transform hover:scale-105 active:scale-95"
        >
          {t('common.retry')}
        </button>
        <Link href="/" className="rounded-2xl border border-border px-6 py-3 text-sm font-black">
          {t('common.go_home')}
        </Link>
      </div>
    </main>
  )
}
