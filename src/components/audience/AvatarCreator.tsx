'use client'
import React, { useState } from 'react'
import PixelAvatar, { AvatarConfig } from './PixelAvatar'
import { Shuffle, User, Palette, Shirt, Smile, ChevronRight, Check, type LucideIcon } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'

interface AvatarCreatorProps {
    onComplete: (nickname: string, avatarConfig: AvatarConfig | null, userType: 'anon' | 'named') => void
}

// Compact palette with representative colors (6 each)
const HAIR_COLORS = ['#090806', '#71635a', '#FCD34D', '#ca3b1a', '#8d5524', '#4a4a4a']
const TOP_COLORS = ['#2c3e50', '#8e44ad', '#2980b9', '#27ae60', '#f1c40f', '#e74c3c']
const BOTTOM_COLORS = ['#34495e', '#2c3e50', '#1a1a1a', '#27ae60', '#d35400', '#ecf0f1']
const SKIN_COLORS = ['#f0c0a8', '#fcebe6', '#e0ac69', '#8d5524', '#5d4037']

type AvatarTab = 'face' | 'clothes' | 'colors'

const createRandomConfig = (): AvatarConfig => {
    const randItem = (arr: string[]) => arr[Math.floor(Math.random() * arr.length)]
    const randInt = (max: number) => Math.floor(Math.random() * (max + 1))

    return {
        skinColor: randItem(SKIN_COLORS),
        hairStyle: randInt(3),
        hairColor: randItem(HAIR_COLORS),
        hatStyle: 0,
        hatColor: '#000000',
        faceExpression: randInt(2),
        topStyle: randInt(2),
        topColor: randItem(TOP_COLORS),
        bottomStyle: randInt(2),
        bottomColor: randItem(BOTTOM_COLORS)
    }
}

interface CategoryTabProps {
    id: AvatarTab
    icon: LucideIcon
    label: string
    activeTab: AvatarTab
    onSelect: (id: AvatarTab) => void
}

function CategoryTab({ id, icon: Icon, label, activeTab, onSelect }: CategoryTabProps) {
    return (
        <button
            onClick={() => onSelect(id)}
            className="flex-1 flex flex-col items-center py-3 gap-1 transition-all"
            style={{
                color: activeTab === id ? 'var(--color-primary)' : 'var(--color-text-muted)',
                backgroundColor: activeTab === id ? 'var(--color-surface-overlay)' : 'transparent'
            }}
        >
            <Icon className={`w-5 h-5 ${activeTab === id ? 'animate-pulse' : ''}`} />
            <span className="text-[10px] font-black uppercase tracking-widest leading-none" style={{ color: 'var(--color-text-muted)' }}>{label}</span>
            {activeTab === id && <div className="w-1 h-1 rounded-full mt-1" style={{ backgroundColor: 'var(--color-primary)' }} />}
        </button>
    )
}

// Colour grids pick the colour itself; style grids pick the index of the style
type OptionGridProps =
    | { label: string; isColor: true; items: string[]; value: string; onChange: (value: string) => void }
    | { label: string; isColor?: false; items: number[]; value: number; onChange: (value: number) => void }

function OptionGrid(props: OptionGridProps) {
    const { t } = useLanguage()
    const { label, isColor = false } = props
    const options = props.isColor
        ? props.items.map((item, idx) => ({ idx, color: item, selected: props.value === item, select: () => props.onChange(item) }))
        : props.items.map((_, idx) => ({ idx, color: undefined, selected: props.value === idx, select: () => props.onChange(idx) }))

    return (
        <div className="space-y-2">
            <div className="flex justify-between items-center">
                <span className="text-[10px] font-black uppercase tracking-widest italic" style={{ color: 'var(--color-text-muted)' }}>{label}</span>
            </div>
            <div className="flex flex-wrap gap-2">
                {options.map(({ idx, color, selected, select }) => (
                    <button
                        key={idx}
                        onClick={select}
                        className={`transition-all duration-300 relative ${isColor
                            ? 'w-7 h-7 rounded-full border-2 hover:scale-110 shadow-sm'
                            : 'px-3 py-1.5 rounded-xl text-[10px] font-black border uppercase italic'
                            } ${isColor
                                ? (selected ? 'border-white scale-110 shadow-md shadow-white/20' : 'border-transparent')
                                : (selected ? 'shadow-lg' : '')
                            }`}
                        style={isColor ? { backgroundColor: color } : {
                            backgroundColor: selected ? 'var(--color-primary)' : 'var(--color-surface)',
                            borderColor: selected ? 'var(--color-primary)' : 'var(--color-border)',
                            color: selected ? 'var(--color-primary-foreground)' : 'var(--color-text-muted)'
                        }}
                    >
                        {!isColor && (idx === 0 ? t('avatar.options.none') : t('avatar.options.style_label').replace('{n}', idx.toString()))}
                        {isColor && selected && <Check className="w-3 h-3 text-white absolute inset-0 m-auto drop-shadow-md" />}
                    </button>
                ))}
            </div>
        </div>
    )
}

export default function AvatarCreator({ onComplete }: AvatarCreatorProps) {
    const { t } = useLanguage()
    const [nickname, setNickname] = useState('')
    const [userType, setUserType] = useState<'anon' | 'named'>('named')
    const [activeTab, setActiveTab] = useState<AvatarTab>('face')

    // Avatar State: starts from a random look. This component is only mounted
    // on the client (after the user opens the avatar setup), never server-rendered.
    const [config, setConfig] = useState<AvatarConfig>(createRandomConfig)

    const randomize = () => {
        setConfig(createRandomConfig())
    }

    const handleComplete = () => {
        const finalName = userType === 'anon' ? t('avatar.anonymous') : (nickname.trim() || 'Guest')
        onComplete(finalName, config, userType)
    }

    return (
        <div className="w-full max-w-sm rounded-[40px] border shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in duration-500" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            {/* 1. PREVIEW CARD */}
            <div className="p-6 bg-gradient-to-br from-indigo-600/20 via-purple-600/10 to-transparent relative">
                <button
                    onClick={randomize}
                    className="absolute top-6 right-6 p-3 rounded-2xl border transition-all active:rotate-180 duration-500"
                    style={{ backgroundColor: 'var(--color-surface-overlay)', borderColor: 'var(--color-border)', color: 'var(--color-primary)' }}
                    title={t('avatar.random')}
                >
                    <Shuffle className="w-5 h-5" />
                </button>

                <div className="flex flex-col items-center justify-center">
                    <div className="relative group">
                        <div className="absolute inset-0 bg-indigo-500/20 rounded-full blur-3xl group-hover:bg-indigo-500/40 transition-all duration-700" />
                        <div className="relative p-5 rounded-[40px] border shadow-2xl backdrop-blur-sm" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
                            <PixelAvatar config={config} size={100} className="drop-shadow-[0_10px_20px_rgba(0,0,0,0.5)]" />
                        </div>
                    </div>
                    <div className="mt-5 flex flex-col items-center gap-2 w-full">
                        <div className="flex gap-1 p-1 rounded-2xl border w-full max-w-[240px]" style={{ backgroundColor: 'var(--color-surface-overlay)', borderColor: 'var(--color-border)' }}>
                            <button
                                onClick={() => setUserType('named')}
                                className="flex-1 py-2 rounded-xl text-[9px] font-black uppercase transition-all"
                                style={{ 
                                    backgroundColor: userType === 'named' ? 'var(--color-primary)' : 'transparent',
                                    color: userType === 'named' ? 'var(--color-primary-foreground)' : 'var(--color-text-muted)'
                                }}
                            >
                                {t('avatar.use_nickname')}
                            </button>
                            <button
                                onClick={() => setUserType('anon')}
                                className="flex-1 py-2 rounded-xl text-[9px] font-black uppercase transition-all"
                                style={{ 
                                    backgroundColor: userType === 'anon' ? 'var(--color-primary)' : 'transparent',
                                    color: userType === 'anon' ? 'var(--color-primary-foreground)' : 'var(--color-text-muted)'
                                }}
                            >
                                {t('avatar.anonymous')}
                            </button>
                        </div>
                        {userType === 'named' && (
                            <input
                                type="text"
                                maxLength={12}
                                placeholder={t('avatar.nickname_placeholder')}
                                value={nickname}
                                onChange={(e) => setNickname(e.target.value)}
                                className="mt-1 w-48 bg-transparent border-b text-center text-base font-black outline-none py-1 transition-all italic"
                                style={{ 
                                    borderColor: 'var(--color-primary)', 
                                    color: 'var(--color-text-primary)'
                                }}
                            />
                        )}
                    </div>
                </div>
            </div>

            {/* 2. CATEGORY TABS */}
            <div className="flex px-4 border-y" style={{ backgroundColor: 'var(--color-surface-overlay)', borderColor: 'var(--color-border)' }}>
                <CategoryTab id="face" icon={Smile} label="Style" activeTab={activeTab} onSelect={setActiveTab} />
                <CategoryTab id="clothes" icon={Shirt} label="Outfit" activeTab={activeTab} onSelect={setActiveTab} />
                <CategoryTab id="colors" icon={Palette} label="Palette" activeTab={activeTab} onSelect={setActiveTab} />
            </div>

            {/* 3. SETTINGS SHEET */}
            <div className="p-6 h-60 overflow-y-auto custom-scrollbar" style={{ backgroundColor: 'var(--color-surface)' }}>
                <div className="animate-in slide-in-from-right-4 duration-300 space-y-6">
                    {activeTab === 'face' && (
                        <>
                            <OptionGrid label={t('avatar.options.expression')} items={[0, 1, 2]} value={config.faceExpression} onChange={(v: number) => setConfig({ ...config, faceExpression: v })} />
                            <OptionGrid label={t('avatar.options.hair')} items={[0, 1, 2, 3]} value={config.hairStyle} onChange={(v: number) => setConfig({ ...config, hairStyle: v })} />
                        </>
                    )}
                    {activeTab === 'clothes' && (
                        <>
                            <OptionGrid label={t('avatar.options.top')} items={[0, 1, 2]} value={config.topStyle} onChange={(v: number) => setConfig({ ...config, topStyle: v })} />
                            <OptionGrid label={t('avatar.options.bottom')} items={[0, 1, 2]} value={config.bottomStyle} onChange={(v: number) => setConfig({ ...config, bottomStyle: v })} />
                        </>
                    )}
                    {activeTab === 'colors' && (
                        <div className="grid grid-cols-1 gap-6">
                            <OptionGrid label={t('avatar.options.skin_color')} items={SKIN_COLORS} value={config.skinColor} onChange={(v: string) => setConfig({ ...config, skinColor: v })} isColor />
                            <OptionGrid label={t('avatar.options.hair_color')} items={HAIR_COLORS} value={config.hairColor} onChange={(v: string) => setConfig({ ...config, hairColor: v })} isColor />
                            <div className="grid grid-cols-2 gap-4">
                                <OptionGrid label={t('avatar.options.top_color')} items={TOP_COLORS} value={config.topColor} onChange={(v: string) => setConfig({ ...config, topColor: v })} isColor />
                                <OptionGrid label={t('avatar.options.bottom_color')} items={BOTTOM_COLORS} value={config.bottomColor} onChange={(v: string) => setConfig({ ...config, bottomColor: v })} isColor />
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* 4. FOOTER ACTION */}
            <div className="p-6" style={{ backgroundColor: 'var(--color-surface)' }}>
                <button
                    onClick={handleComplete}
                    className="w-full py-4 rounded-[24px] font-black text-xs uppercase tracking-[0.2em] shadow-2xl hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-2 group"
                    style={{ backgroundColor: 'var(--color-text-inverse)', color: 'var(--color-text-primary)' }}
                >
                    {t('avatar.enter_button')}
                    <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
            </div>
        </div>
    )
}
