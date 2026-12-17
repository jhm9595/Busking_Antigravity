'use client'

import React, { createContext, useContext, useEffect, useSyncExternalStore, ReactNode } from 'react'
import { en } from '@/locales/en'
import { ko } from '@/locales/ko'
import { zh } from '@/locales/zh'
import { ja } from '@/locales/ja'
import { zhTW } from '@/locales/zh-tw'

type Language = 'en' | 'ko' | 'zh' | 'ja' | 'zh-TW'
type LocaleData = typeof en

interface LanguageContextType {
    language: Language
    setLanguage: (lang: Language) => void
    t: (path: string, params?: Record<string, string | number>) => string
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined)

const LOCALES: Record<Language, LocaleData> = { en, ko, zh, ja, 'zh-TW': zhTW }

// The chosen language lives outside React (localStorage / browser settings), so it
// is read with useSyncExternalStore: the server render and the hydration render
// use 'en', and the saved or detected language is applied right after hydration.
let clientLanguage: Language | null = null
const languageListeners = new Set<() => void>()

function detectClientLanguage(): Language {
    // Load preference from local storage if available
    const savedLang = localStorage.getItem('app-language') as Language
    if (savedLang && ['en', 'ko', 'zh', 'ja', 'zh-TW'].includes(savedLang)) {
        return savedLang
    }
    // Detect browser language
    const browserLang = navigator.language
    if (browserLang.startsWith('ko')) return 'ko'
    if (browserLang === 'zh-TW' || browserLang === 'zh-HK') return 'zh-TW'
    if (browserLang.startsWith('zh')) return 'zh'
    if (browserLang.startsWith('ja')) return 'ja'
    return 'en'
}

const subscribeToLanguage = (listener: () => void) => {
    languageListeners.add(listener)
    return () => {
        languageListeners.delete(listener)
    }
}

const getClientLanguage = (): Language => clientLanguage ?? (clientLanguage = detectClientLanguage())

const getServerLanguage = (): Language => 'en'

const setClientLanguage = (lang: Language) => {
    clientLanguage = lang
    languageListeners.forEach((listener) => listener())
}

export function LanguageProvider({ children }: { children: ReactNode }) {
    const language = useSyncExternalStore(subscribeToLanguage, getClientLanguage, getServerLanguage)
    const setLanguage = setClientLanguage
    const localeData = LOCALES[language]

    useEffect(() => {
        // Persist the client's language (not the 'en' placeholder used while hydrating)
        const current = getClientLanguage()
        localStorage.setItem('app-language', current)
        document.cookie = `app-language=${current}; path=/; max-age=31536000; samesite=lax`
    }, [language])

    // Helper to get nested object value by string path (e.g. "performance.form.title")
    const t = (path: string, params?: Record<string, string | number>): string => {
        const keys = path.split('.')
        let current: unknown = localeData
        for (const key of keys) {
            const next = (typeof current === 'object' && current !== null)
                ? (current as Record<string, unknown>)[key]
                : undefined
            if (next === undefined) {
                console.warn(`Missing translation key: ${path}`)
                return path
            }
            current = next
        }
        let result = current as string
        if (params) {
            Object.entries(params).forEach(([key, value]) => {
                result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), String(value))
            })
        }
        return result
    }

    return (
        <LanguageContext.Provider value={{ language, setLanguage, t }}>
            {children}
        </LanguageContext.Provider>
    )
}

export function useLanguage() {
    const context = useContext(LanguageContext)
    if (context === undefined) {
        throw new Error('useLanguage must be used within a LanguageProvider')
    }
    return context
}
