'use client'

import React, { useState } from 'react'
import { X, Zap, Star, Trophy, Crown, Check, Coins, ChevronRight } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'

import { POINT_PACKAGES, type PointPackageDefinition } from '@/lib/point-packages'

// Presentation only. Price and points are defined in point-packages.ts and
// re-validated on the server when the order is created.
const PACKAGE_STYLE: Record<PointPackageDefinition['id'], { icon: React.ElementType; color: string }> = {
    starter: { icon: Zap, color: 'from-blue-500 to-primary-dark' },
    bronze: { icon: Star, color: 'from-amber-600 to-orange-700' },
    silver: { icon: Trophy, color: 'from-slate-300 to-slate-500' },
    gold: { icon: Crown, color: 'from-yellow-400 via-amber-500 to-yellow-600' },
}

const packages = POINT_PACKAGES.map((pkg) => ({ ...pkg, ...PACKAGE_STYLE[pkg.id] }))

interface PointChargeModalProps {
    /** Kept for callers; the server charges the signed-in user regardless of this value. */
    userId?: string
    isOpen: boolean
    onClose: () => void
    onSuccess: (newPoints: number) => void
}

export default function PointChargeModal({ isOpen, onClose }: PointChargeModalProps) {
    const { t } = useLanguage()
    const [selectedPackage, setSelectedPackage] = useState<string>('silver')
    const [isSubmitting, setIsSubmitting] = useState(false)

    const handleCharge = async () => {
        const pkg = packages.find(p => p.id === selectedPackage)
        if (!pkg || isSubmitting) return

        setIsSubmitting(true)
        try {
            const res = await fetch('/api/payment/kakao/ready', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ packageId: pkg.id, returnUrl: window.location.href })
            })
            const data = await res.json().catch(() => ({}))

            const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
            const redirectUrl = isMobile ? data.next_redirect_mobile_url : data.next_redirect_pc_url
            if (!res.ok || !redirectUrl) throw new Error(data.error || 'PAYMENT_READY_FAILED')

            // Hand over to Kakao Pay; the approve route credits the points and sends the user back
            window.location.href = redirectUrl
        } catch (error) {
            console.error('Payment initiation failed:', error)
            alert(t('common.payment_ready_failed'))
            setIsSubmitting(false)
        }
    }

    if (!isOpen) return null

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 md:p-4 animate-in fade-in duration-300" style={{ backgroundColor: 'var(--color-background)' }}>
                <div className="w-full max-w-xl rounded-[32px] md:rounded-[48px] border shadow-2xl overflow-hidden flex flex-col relative max-h-[92vh]" style={{ background: 'var(--color-popup, var(--color-card))', border: 'var(--popup-border, 1px solid var(--color-border))', boxShadow: 'var(--popup-shadow, 0 25px 50px -12px rgba(0,0,0,0.25))', backdropFilter: 'var(--popup-backdrop-filter, none)' }}>
                    <div className="absolute top-0 left-0 w-full h-24 bg-gradient-to-b from-[var(--color-primary)]/10 to-transparent pointer-events-none" />
                    
                    <header className="p-5 md:p-8 flex justify-between items-start relative z-10 shrink-0">
                        <div className="flex flex-col">
                            <h2 className="text-xl md:text-3xl font-black italic tracking-tight flex items-center gap-2 md:gap-3 mb-0.5" style={{ color: 'var(--color-text-primary)' }}>
                                <Coins className="w-5 h-5 md:w-8 md:h-8" style={{ color: 'var(--color-primary)' }} />
                                {t('common.charge')}
                            </h2>
                            <p className="text-[10px] md:text-sm font-bold italic" style={{ color: 'var(--color-text-muted)' }}>{t('common.charge_desc')}</p>
                        </div>
                        <button onClick={onClose} className="p-2 rounded-xl border transition-all active:scale-90" style={{ backgroundColor: 'var(--color-surface-overlay)', borderColor: 'var(--color-border)', color: 'var(--color-text-muted)' }}>
                            <X className="w-5 h-5" />
                        </button>
                    </header>

                    <main className="px-5 md:px-8 pb-4 md:pb-8 flex-1 overflow-y-auto custom-scrollbar relative z-10 space-y-6 md:space-y-8">
                        {/* 1. Package Selection */}
                        <div className="grid grid-cols-2 gap-3 md:gap-4">
                            {packages.map((pkg) => (
                                <button
                                    key={pkg.id}
                                    onClick={() => setSelectedPackage(pkg.id)}
                                    className={`relative group p-3 md:p-5 rounded-2xl md:rounded-[32px] border-2 transition-all duration-500 text-left overflow-hidden ${
                                        selectedPackage === pkg.id 
                                        ? 'border-primary shadow-2xl scale-[1.02]' 
                                        : 'border-border hover:border-text-muted'
                                    }`}
                                    style={{ 
                                        backgroundColor: selectedPackage === pkg.id ? 'var(--color-surface-overlay)' : 'var(--color-surface)',
                                        borderColor: selectedPackage === pkg.id ? 'var(--color-primary)' : 'var(--color-border)'
                                    }}
                                >
                                    {selectedPackage === pkg.id && (
                                        <div className="absolute top-2 right-2 md:top-4 md:right-4">
                                            <div className="rounded-full p-0.5 md:p-1 shadow-lg" style={{ backgroundColor: 'var(--color-primary)' }}>
                                                <Check className="w-2 h-2 md:w-3 md:h-3" style={{ color: 'var(--color-primary-foreground)' }} />
                                            </div>
                                        </div>
                                    )}

                                    {pkg.bonus > 0 && (
                                        <div className={`absolute top-0 left-0 px-2 py-0.5 md:px-3 md:py-1 rounded-br-xl md:rounded-br-2xl bg-gradient-to-r ${pkg.color} text-white font-black text-[8px] md:text-xs uppercase tracking-wider shadow-lg`}>
                                            +{((pkg.bonus / pkg.points) * 100).toFixed(0)}% {t('common.bonus')}
                                        </div>
                                    )}

                                    <div className="flex flex-col h-full pt-1 md:pt-2">
                                        <div className="flex items-center gap-2 md:gap-3 mb-2 md:mb-3">
                                            <div className={`p-1.5 md:p-2 rounded-lg md:rounded-xl bg-gradient-to-br ${pkg.color} text-white shadow-lg`}>
                                                <pkg.icon className="w-3.5 h-3.5 md:w-4 md:h-4" />
                                            </div>
                                            <div className="flex flex-col">
                                                <span className="text-[10px] md:text-xs font-black uppercase tracking-widest leading-none mb-0.5 md:mb-1" style={{ color: 'var(--color-text-muted)' }}>{pkg.label}</span>
                                                <span className="text-sm md:text-xl font-mono font-black leading-none" style={{ color: 'var(--color-text-primary)' }}>{(pkg.points + pkg.bonus).toLocaleString()}P</span>
                                            </div>
                                        </div>

                                        <div className="mt-auto flex justify-between items-end">
                                            <div className="flex flex-col">
                                                <span className="text-[8px] md:text-xs font-bold uppercase tracking-wider line-through" style={{ color: 'var(--color-text-muted)' }}>
                                                    {pkg.id === 'starter' ? '' : `₩${(pkg.price * 1.2).toLocaleString()}`}
                                                </span>
                                                <span className="text-xs md:text-base font-black" style={{ color: 'var(--color-primary)' }}>₩{pkg.price.toLocaleString()}</span>
                                            </div>
                                        </div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </main>

                    <footer className="p-4 md:p-8 relative z-10 shrink-0" style={{ backgroundColor: 'var(--color-surface-elevated)', borderColor: 'var(--color-border)', borderTopWidth: '1px', borderTopStyle: 'solid' }}>
                        <button
                            onClick={handleCharge}
                            disabled={isSubmitting}
                            className={`w-full py-3 md:py-4 rounded-xl md:rounded-[20px] font-black text-xs md:text-sm uppercase tracking-[0.2em] shadow-2xl transition-all flex items-center justify-center gap-3 group ${
                                isSubmitting ? 'bg-[var(--color-surface)] text-[var(--color-text-muted)]' : 'hover:scale-[1.02] active:scale-95'
                            }`}
                            style={!isSubmitting ? { backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-foreground)' } : undefined}
                        >
                            {isSubmitting ? (
                                <div className="w-4 h-4 md:w-5 md:h-5 border-2 border-current/30 border-t-current rounded-full animate-spin" />
                            ) : (
                                <>
                                    <span>{t('common.charge')}</span>
                                    <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                                </>
                            )}
                        </button>
                        <p className="mt-2 md:mt-3 text-center text-[9px] md:text-xs text-[var(--color-text-secondary)] font-bold uppercase tracking-widest italic opacity-50">
                            Secure Encrypted Payment via Kakao Pay
                        </p>
                        </footer>                </div>
            </div>
    )
}
