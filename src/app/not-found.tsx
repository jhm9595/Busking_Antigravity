'use client'

import Link from 'next/link'
import { useLanguage } from '@/contexts/LanguageContext'

export default function NotFound() {
  const { t } = useLanguage()

  return (
    <main className="min-h-[70dvh] flex flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-6xl font-black text-primary">404</p>
      <h1 className="text-2xl font-black">{t('common.not_found_title')}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t('common.not_found_desc')}</p>
      <Link
        href="/"
        className="mt-2 rounded-2xl bg-primary px-6 py-3 text-sm font-black text-primary-foreground transition-transform hover:scale-105 active:scale-95"
      >
        {t('common.go_home')}
      </Link>
    </main>
  )
}
