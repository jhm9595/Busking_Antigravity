'use client'

import React from 'react'
import { Plus, Save, RotateCcw, X, EyeOff } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'

export interface DashboardWidget {
    id: string
    titleKey: string  // locales의 번역 키 매핑
    visible: boolean
    size: 'half' | 'full'
}

interface DashboardEditPanelProps {
    hiddenWidgets: DashboardWidget[]
    onRestoreWidget: (id: string) => void
    onSave: () => void
    onCancel: () => void
    onReset: () => void
}

export default function DashboardEditPanel({
    hiddenWidgets,
    onRestoreWidget,
    onSave,
    onCancel,
    onReset
}: DashboardEditPanelProps) {
    const { t } = useLanguage()

    return (
        <div className="bg-card/85 backdrop-blur-md border border-primary/20 rounded-3xl p-6 shadow-2xl animate-in slide-in-from-top-4 duration-300">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
                <div>
                    <h3 className="text-lg font-black text-foreground italic flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse" />
                        {t('dashboard.edit.panel_title')}
                    </h3>
                    <p className="text-xs text-muted-foreground font-bold mt-1">
                        {t('dashboard.edit.panel_desc')}
                    </p>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                    <button
                        onClick={onReset}
                        className="flex items-center gap-2 px-4 py-2.5 bg-foreground/5 hover:bg-foreground/10 text-foreground/80 hover:text-foreground text-xs font-black rounded-xl border border-border transition-all"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t('dashboard.edit.reset')}</span>
                    </button>
                    <button
                        onClick={onCancel}
                        className="flex items-center gap-2 px-4 py-2.5 bg-foreground/5 hover:bg-foreground/10 text-foreground/70 hover:text-foreground text-xs font-black rounded-xl border border-border transition-all"
                    >
                        <X className="w-3.5 h-3.5" />
                        <span>{t('dashboard.edit.cancel')}</span>
                    </button>
                    <button
                        onClick={onSave}
                        className="flex items-center gap-2 px-5 py-2.5 bg-primary hover:bg-primary/95 text-primary-foreground text-xs font-black rounded-xl shadow-lg shadow-primary/10 transition-all hover:scale-105 active:scale-95"
                    >
                        <Save className="w-3.5 h-3.5" />
                        <span>{t('dashboard.edit.save')}</span>
                    </button>
                </div>
            </div>

            {/* Hidden Widgets Section */}
            <div className="border-t border-border/50 pt-4">
                <h4 className="text-[10px] text-muted-foreground font-black uppercase tracking-widest mb-3 flex items-center gap-1.5">
                    <EyeOff className="w-3 h-3 text-primary" />
                    <span>{t('dashboard.edit.hidden_widgets')}</span>
                    <span className="bg-primary/10 text-primary px-2 py-0.5 rounded-full text-[9px] font-mono">
                        {hiddenWidgets.length}
                    </span>
                </h4>

                {hiddenWidgets.length > 0 ? (
                    <div className="flex flex-wrap gap-3">
                        {hiddenWidgets.map(widget => (
                            <button
                                key={widget.id}
                                onClick={() => onRestoreWidget(widget.id)}
                                className="flex items-center gap-2 px-4 py-2 bg-foreground/5 hover:bg-primary/10 hover:text-primary hover:border-primary/30 border border-dashed border-border rounded-2xl text-xs font-bold transition-all text-left"
                            >
                                <Plus className="w-3.5 h-3.5" />
                                <span>{t(widget.titleKey) || widget.id}</span>
                            </button>
                        ))}
                    </div>
                ) : (
                    <p className="text-xs text-muted-foreground/60 italic font-medium py-1">
                        {t('dashboard.edit.no_hidden_widgets')}
                    </p>
                )}
            </div>
        </div>
    )
}
