'use client'

import { useState } from 'react'
import { ShieldBan, X } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'

const MAX_WORDS = 100
const MAX_WORD_LENGTH = 30

interface BannedWordsPanelProps {
    words: string[]
    /** Persists the full list; resolves to the stored list or null on failure */
    onSave: (words: string[]) => Promise<string[] | null>
    disabled?: boolean
}

/** Singer-only editor for the chat banned-word list (collapsible). */
export default function BannedWordsPanel({ words, onSave, disabled = false }: BannedWordsPanelProps) {
    const { t } = useLanguage()
    const [draft, setDraft] = useState('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const save = async (next: string[]) => {
        setSaving(true)
        setError(null)
        const stored = await onSave(next)
        if (!stored) setError(t('chat.banned_words_error'))
        setSaving(false)
        return stored
    }

    const add = async () => {
        const word = draft.trim().slice(0, MAX_WORD_LENGTH)
        if (!word) return
        const exists = words.some((w) => w.toLowerCase() === word.toLowerCase())
        if (exists) { setDraft(''); return }
        if (await save([...words, word].slice(0, MAX_WORDS))) setDraft('')
    }

    const remove = (word: string) => save(words.filter((w) => w !== word))

    return (
        <details className="relative z-20 border-b border-border bg-background text-foreground shrink-0">
            <summary className="flex items-center gap-2 px-4 min-h-11 cursor-pointer select-none text-xs font-black uppercase tracking-widest">
                <ShieldBan className="w-4 h-4 text-primary" />
                {t('chat.banned_words_title')}
                <span className="ml-auto text-muted-foreground font-mono">{words.length}</span>
            </summary>
            <div className="px-4 pb-4 space-y-3">
                <p className="text-[11px] text-muted-foreground leading-relaxed">{t('chat.banned_words_desc')}</p>
                <form
                    className="flex gap-2"
                    onSubmit={(e) => { e.preventDefault(); add() }}
                >
                    <input
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        maxLength={MAX_WORD_LENGTH}
                        placeholder={t('chat.banned_words_placeholder')}
                        aria-label={t('chat.banned_words_placeholder')}
                        disabled={disabled || saving || words.length >= MAX_WORDS}
                        className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-foreground/5 border border-border text-sm outline-none focus:border-primary"
                    />
                    <button
                        type="submit"
                        disabled={disabled || saving || !draft.trim() || words.length >= MAX_WORDS}
                        className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-black disabled:opacity-40"
                    >
                        {t('chat.banned_words_add')}
                    </button>
                </form>
                {error && <p role="alert" className="text-[11px] text-error">{error}</p>}
                {words.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">{t('chat.banned_words_empty')}</p>
                ) : (
                    <ul className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                        {words.map((word) => (
                            <li key={word} className="flex items-center gap-1 pl-2.5 pr-1 h-8 rounded-full bg-foreground/5 border border-border text-xs">
                                <span className="max-w-[10rem] truncate">{word}</span>
                                <button
                                    type="button"
                                    onClick={() => remove(word)}
                                    disabled={disabled || saving}
                                    aria-label={t('chat.banned_words_remove', { word })}
                                    className="w-6 h-6 flex items-center justify-center rounded-full hover:bg-foreground/10 disabled:opacity-40"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </details>
    )
}
