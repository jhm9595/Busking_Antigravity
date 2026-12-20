'use client'

import React, { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useUser, useClerk } from '@clerk/nextjs'
import { Music, Clock, MessageSquare, Users, Share2, Shield, Calendar, X, LayoutGrid, ArrowLeft, ArrowRight, EyeOff, Maximize2, Minimize2 } from 'lucide-react'
import SongManagement from '@/components/singer/SongManagement'
import PerformanceManagement from '@/components/singer/PerformanceManagement'
import BookingRequestsList from '@/components/singer/BookingRequestsList'
import SingerQRCard from '@/components/singer/SingerQRCard'
import { syncUserProfile, getSinger, registerSinger, updateSingerProfile, getPerformances, updatePerformanceStatus, withdrawUser, updateNickname, getUserPoints, updateTeamId, getTeamMembers } from '@/services/singer'
import { useLanguage } from '@/contexts/LanguageContext'
import ConfirmationModal from '@/components/common/ConfirmationModal'
import FollowersList from '@/components/singer/FollowersList'
import ClockWidget from '@/components/common/ClockWidget'
import PointChargeModal from '@/components/common/PointChargeModal'
import GoogleAd from '@/components/common/GoogleAd'
import DashboardEditPanel, { DashboardWidget } from '@/components/singer/DashboardEditPanel'

const DEFAULT_WIDGETS: DashboardWidget[] = [
    { id: 'performance', titleKey: 'dashboard.widgets.performance', visible: true, size: 'full' },
    { id: 'booking', titleKey: 'dashboard.widgets.booking', visible: true, size: 'half' },
    { id: 'followers', titleKey: 'dashboard.widgets.followers', visible: true, size: 'half' },
    { id: 'qr', titleKey: 'dashboard.widgets.qr', visible: true, size: 'half' },
    { id: 'team', titleKey: 'dashboard.widgets.team', visible: true, size: 'half' },
    { id: 'songs', titleKey: 'dashboard.widgets.songs', visible: true, size: 'half' }
]

export default function SingerDashboard() {
    const { t, language } = useLanguage()
    const router = useRouter()
    const { user, isLoaded } = useUser()
    const { signOut } = useClerk()
    const [isSyncing, setIsSyncing] = useState(true)
    const [isSinger, setIsSinger] = useState(false)
    const [singerData, setSingerData] = useState<Awaited<ReturnType<typeof getSinger>>>(null)
    const [confirmModal, setConfirmModal] = useState({ isOpen: false, title: '', message: '', onConfirm: () => {} })
    const [songsRefreshKey, setSongsRefreshKey] = useState(0)
    const [origin, setOrigin] = useState('')
    const [currentTime, setCurrentTime] = useState(new Date())
    const [userPoints, setUserPoints] = useState(0)
    const [showChargeModal, setShowChargeModal] = useState(false)
    const [isStarting, setIsStarting] = useState(false)
    const [teamMembers, setTeamMembers] = useState<Awaited<ReturnType<typeof getTeamMembers>>>([])

    // 대시보드 커스터마이징 상태
    const [isEditMode, setIsEditMode] = useState(false)
    const [widgets, setWidgets] = useState<DashboardWidget[]>([])
    const [tempWidgets, setTempWidgets] = useState<DashboardWidget[]>([])

    useEffect(() => {
        setOrigin(window.location.origin)
        const timer = setInterval(() => setCurrentTime(new Date()), 1000)
        return () => clearInterval(timer)
    }, [])

    useEffect(() => {
        if (user?.id) {
            getUserPoints(user.id).then(setUserPoints)
        }
    }, [user?.id])

    // 레이아웃 로드
    useEffect(() => {
        const saved = localStorage.getItem('singer_dashboard_layout')
        if (saved) {
            try {
                const parsed: Partial<DashboardWidget>[] = JSON.parse(saved)
                const merged = DEFAULT_WIDGETS.map(def => {
                    const found = parsed.find((p) => p.id === def.id)
                    return found ? { ...def, ...found } : def
                })
                const sorted = [...merged].sort((a, b) => {
                    const idxA = parsed.findIndex((p) => p.id === a.id)
                    const idxB = parsed.findIndex((p) => p.id === b.id)
                    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB)
                })
                setWidgets(sorted)
            } catch (e) {
                setWidgets(DEFAULT_WIDGETS)
            }
        } else {
            setWidgets(DEFAULT_WIDGETS)
        }
    }, [])

    const handleSongsRefresh = () => setSongsRefreshKey(prev => prev + 1)

    useEffect(() => {
        if (!singerData?.teamId) {
            setTeamMembers([])
            return
        }
        getTeamMembers(singerData.teamId).then(setTeamMembers)
    }, [singerData?.teamId])

    const handleJoinTeam = async (teamId: string) => {
        if (!user?.id) return
        const res = await updateTeamId(user.id, teamId)
        if (res.success) {
            const data = await getSinger(user.id)
            setSingerData(data)
        }
    }

    const handleLeaveTeam = async () => {
        if (!user?.id) return
        const res = await updateTeamId(user.id, null)
        if (res.success) {
            const data = await getSinger(user.id)
            setSingerData(data)
        }
    }

    const formatDateTime = () => {
        const dateOptions: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' }
        const timeOptions: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }
        return {
            date: currentTime.toLocaleDateString(language === 'zh-TW' ? 'zh-TW' : language, dateOptions),
            time: currentTime.toLocaleTimeString(language === 'zh-TW' ? 'zh-TW' : language, timeOptions)
        }
    }

    const { date, time } = formatDateTime()

    useEffect(() => {
        async function sync() {
            if (!user || !isLoaded) return
            
            try {
                const [syncResult, initialPoints] = await Promise.all([
                    syncUserProfile({
                        id: user.id,
                        email: user.primaryEmailAddress?.emailAddress,
                        fullName: user.fullName || user.username || 'Singer',
                        imageUrl: user.imageUrl,
                    }),
                    getUserPoints(user.id)
                ])
                setUserPoints(initialPoints)

                const [data, perfs] = await Promise.all([
                    getSinger(user.id),
                    getPerformances(user.id)
                ])

                if (data) {
                    setSingerData(data)
                    setIsSinger(true)
                    
                    const activeLive = perfs.find((p) => p.status === 'live')
                    if (activeLive) {
                        const ignoreCheck = sessionStorage.getItem('ignore_resume_check')
                        if (!ignoreCheck) {
                            setConfirmModal({
                                isOpen: true,
                                title: t('dashboard.alerts.resume_title'),
                                message: t('dashboard.alerts.resume_message').replace('{title}', activeLive.title),
                                onConfirm: () => {
                                    sessionStorage.setItem('ignore_resume_check', 'true')
                                    router.push(`/singer/live?performanceId=${activeLive.id}`)
                                    setConfirmModal(prev => ({ ...prev, isOpen: false }))
                                }
                            })
                        }
                    }
                } else {
                    setIsSinger(false)
                }
            } catch (err) {
                console.error('[Dashboard] Sync Error:', err)
                alert(t('dashboard.sync_error', { message: (err instanceof Error && err.message) || t('common.unknown_error') }))
            } finally {
                setIsSyncing(false)
            }
        }

        if (isLoaded && user) {
            sync()
        } else if (isLoaded && !user) {
            router.push('/')
        }
    }, [user, isLoaded, t, router])

    const handleStartMode = async () => {
        if (!user?.id || isStarting) return
        setIsStarting(true)
        try {
            let perfs
            try {
                perfs = await getPerformances(user.id)
            } catch (err) {
                console.error('Failed to get performances:', err)
                alert(t('dashboard.fetch_performances_failed'))
                return
            }
            
            if (!perfs || perfs.length === 0) {
                alert(t('dashboard.no_scheduled_performance'))
                return
            }
            
            const now = new Date()
            const activeLive = perfs.find((p) => {
                if (p.status !== 'live') return false
                const end = new Date(p.endTime!)
                return now <= end
            })
            if (activeLive) {
                router.push(`/singer/live?performanceId=${activeLive.id}`)
                return
            }

            const tenMinutesFromNow = new Date(now.getTime() + 10 * 60 * 1000)
            const candidates = perfs.filter((p) => {
                if (p.status !== 'scheduled') return false
                const start = new Date(p.startTime)
                const end = new Date(p.endTime!)
                return (now >= start && now <= end) || (start > now && start <= tenMinutesFromNow)
            })

            if (candidates.length === 0) {
                setConfirmModal({
                    isOpen: true,
                    title: t('dashboard.alerts.no_schedule_title'),
                    message: t('dashboard.alerts.no_schedule_message'),
                    onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false }))
                })
                return
            }

            candidates.sort((a, b) => {
                const timeDiffA = Math.abs(new Date(a.startTime).getTime() - now.getTime())
                const timeDiffB = Math.abs(new Date(b.startTime).getTime() - now.getTime())
                return timeDiffA - timeDiffB
            })

            try {
                const best = candidates[0]
                await updatePerformanceStatus(best.id, 'live')
                router.push(`/singer/live?performanceId=${best.id}`)
            } catch (err) {
                console.error('Failed to start performance:', err)
                alert(t('dashboard.start_failed'))
            }
        } finally {
            setIsStarting(false)
        }
    }

    // 레이아웃 편집 제어
    const handleStartEdit = () => {
        setTempWidgets(JSON.parse(JSON.stringify(widgets)))
        setIsEditMode(true)
    }

    const handleSaveLayout = () => {
        localStorage.setItem('singer_dashboard_layout', JSON.stringify(tempWidgets))
        setWidgets(tempWidgets)
        setIsEditMode(false)
    }

    const handleCancelLayout = () => {
        setIsEditMode(false)
    }

    const handleResetLayout = () => {
        setTempWidgets(JSON.parse(JSON.stringify(DEFAULT_WIDGETS)))
    }

    const handleRestoreWidget = (id: string) => {
        setTempWidgets(prev => prev.map(w => w.id === id ? { ...w, visible: true } : w))
    }

    const handleHideWidget = (id: string) => {
        setTempWidgets(prev => prev.map(w => w.id === id ? { ...w, visible: false } : w))
    }

    const handleToggleWidgetSize = (id: string) => {
        setTempWidgets(prev => prev.map(w => w.id === id ? { ...w, size: w.size === 'half' ? 'full' : 'half' } : w))
    }

    const handleMoveWidget = (index: number, direction: 'prev' | 'next') => {
        const targetIndex = direction === 'prev' ? index - 1 : index + 1
        if (targetIndex < 0 || targetIndex >= tempWidgets.length) return
        setTempWidgets(prev => {
            const nextList = [...prev]
            const temp = nextList[index]
            nextList[index] = nextList[targetIndex]
            nextList[targetIndex] = temp
            return nextList
        })
    }

    if (!isLoaded || isSyncing) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground">
                <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mb-4" />
                <p className="font-black italic tracking-widest text-xs uppercase animate-pulse">{t('dashboard.loading')}</p>
            </div>
        )
    }

    if (!isSinger) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-card border border-border p-10 rounded-[40px] text-center shadow-2xl">
                    <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-8 border border-primary/20">
                        <Users className="w-10 h-10 text-primary" />
                    </div>
                    <h2 className="text-3xl font-black text-foreground italic mb-4">{t('dashboard.not_singer_title')}</h2>
                    <p className="text-foreground/70 mb-10 leading-relaxed font-bold italic">{t('dashboard.not_singer_desc')}</p>
                    <button
                        onClick={async () => {
                            const name = prompt(t('dashboard.onboarding_nickname_placeholder'))
                            if (name) {
                                const res = await registerSinger({ id: user!.id, stageName: name })
                                if (res.success) window.location.reload()
                                else alert(res.error === 'NICKNAME_DUPLICATE' ? t('dashboard.error_nickname_taken') : t('dashboard.error_registration_failed'))
                            }
                        }}
                        className="w-full bg-primary py-4 rounded-2xl font-black text-primary-foreground shadow-xl shadow-primary/20 hover:bg-primary/90 hover:scale-105 active:scale-95 transition-all uppercase tracking-widest text-sm"
                    >
                        {t('dashboard.onboarding_btn')}
                    </button>
                </div>
            </div>
        )
    }

    const singerId = user!.id
    const qrValue = `${origin}/singer/${singerId}`
    const displayId = `@${singerId.slice(0, 8)}`

    // 활성 상태의 위젯 리스트
    const currentList = isEditMode ? tempWidgets : widgets
    const activeWidgets = currentList.filter(w => w.visible)

    // 각 위젯 ID에 맞는 내부 JSX 렌더링
    const renderWidgetContent = (id: string) => {
        switch (id) {
            case 'performance':
                return (
                    <section className="bg-card rounded-2xl xl:rounded-[40px] border border-border p-2 overflow-hidden h-full">
                        <PerformanceManagement refreshKey={songsRefreshKey} availablePoints={userPoints} />
                    </section>
                )
            case 'booking':
                return (
                    <section className="bg-card rounded-2xl xl:rounded-[40px] border border-border p-4 md:p-6 xl:p-8 relative overflow-hidden group h-full">
                        <BookingRequestsList userId={singerId} />
                    </section>
                )
            case 'followers':
                return (
                    <section className="bg-card rounded-2xl xl:rounded-[40px] border border-border p-4 md:p-6 xl:p-8 h-full">
                        <FollowersList singerId={singerId} />
                    </section>
                )
            case 'qr':
                return (
                    <section className="bg-primary/5 rounded-[40px] border border-border p-2 backdrop-blur-md shadow-2xl h-full">
                        <SingerQRCard 
                            singerId={singerId}
                            displayId={displayId}
                            nickname={singerData?.stageName}
                            avatarUrl={singerData?.profile?.avatarUrl}
                            qrValue={qrValue}
                            socialLinks={singerData?.socialLinks ? JSON.parse(singerData.socialLinks) : {}}
                            bio={singerData?.bio}
                            hairColor={singerData?.hairColor}
                            topColor={singerData?.topColor}
                            bottomColor={singerData?.bottomColor}
                            onUpdate={async () => {
                                const data = await getSinger(singerId)
                                setSingerData(data)
                            }}
                        />
                    </section>
                )
            case 'team':
                return singerData?.teamId ? (
                    <section className="bg-card rounded-2xl xl:rounded-[40px] border border-border p-4 md:p-6 overflow-hidden h-full">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-xl font-black flex items-center gap-3">
                                <Users className="w-6 h-6 text-primary" />
                                <span>{t('dashboard.team.title')}</span>
                                <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full">{teamMembers.length}</span>
                            </h2>
                            <button 
                                onClick={handleLeaveTeam}
                                className="p-2 hover:bg-foreground/10 rounded-xl text-error transition-all"
                                title={t('dashboard.team.leave')}
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="space-y-3">
                            {teamMembers.map((member) => (
                                <div key={member.id} className="flex items-center gap-3 p-3 rounded-xl bg-foreground/5 hover:bg-foreground/10 transition-all">
                                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary to-primary-dark flex items-center justify-center text-primary-foreground font-bold">
                                        {(member.stageName || 'T').charAt(0)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="font-bold text-sm truncate">{member.stageName}</p>
                                        <p className="text-[10px] text-muted-foreground font-bold uppercase">{member.fanCount} fans</p>
                                    </div>
                                </div>
                            ))}
                            {teamMembers.length === 0 && (
                                <p className="text-center text-sm text-muted-foreground py-4">{t('dashboard.team.empty')}</p>
                            )}
                        </div>
                    </section>
                ) : (
                    <section className="bg-card rounded-2xl xl:rounded-[40px] border border-border p-4 md:p-6 h-full flex flex-col justify-between">
                        <div>
                            <div className="flex items-center gap-3 mb-4">
                                <Users className="w-6 h-6 text-primary" />
                                <h2 className="text-xl font-black">{t('dashboard.team.join_title')}</h2>
                            </div>
                            <p className="text-sm text-muted-foreground mb-4">{t('dashboard.team.join_desc')}</p>
                        </div>
                        <div className="flex gap-2">
                            <input 
                                type="text" 
                                placeholder={t('dashboard.team.team_id_placeholder')}
                                className="flex-1 px-3 py-2 rounded-xl border border-border bg-foreground/5 text-sm"
                                id="teamIdInput"
                            />
                            <button 
                                onClick={() => {
                                    const input = document.getElementById('teamIdInput') as HTMLInputElement
                                    if (input?.value) handleJoinTeam(input.value)
                                }}
                                className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-sm font-bold hover:bg-primary/90 transition-all"
                            >
                                {t('dashboard.team.join_btn')}
                            </button>
                        </div>
                    </section>
                )
            case 'songs':
                return (
                    <section className="bg-card rounded-2xl xl:rounded-[40px] border border-border p-2 overflow-hidden h-full">
                        <SongManagement onSongsUpdated={handleSongsRefresh} />
                    </section>
                )
            default:
                return null
        }
    }

    return (
        <div className="bg-background min-h-screen text-foreground font-display selection:bg-primary/20 pb-20">
            <main className="max-w-7xl mx-auto px-4 md:px-6 py-8 md:py-10 space-y-8 md:space-y-12">
                <header className="flex flex-col md:flex-row justify-between items-end gap-6 md:gap-8 relative overflow-hidden p-6 md:p-10 rounded-[24px] md:rounded-[40px] bg-card shadow-lg border border-border group">
                    <div className="absolute top-0 right-0 w-48 md:w-96 h-48 md:h-96 bg-primary/10 rounded-full blur-[60px] md:blur-[100px] -mr-24 md:-mr-48 -mt-24 md:-mt-48 pointer-events-none" />
                    <div className="relative z-10 flex-1 w-full">
                        <div className="flex flex-col mb-4 md:mb-6">
                            <div className="flex items-center gap-2 md:gap-3 text-muted-foreground font-black italic uppercase tracking-[0.2em] text-[10px] md:text-xs mb-1 md:mb-2">
                                <Clock className="w-3 md:w-3.5 h-3 md:h-3.5" />
                                <span>{date}</span>
                            </div>
                            <div className="text-3xl md:text-4xl font-mono font-black text-foreground tracking-tighter leading-none">
                                {time}
                            </div>
                        </div>
                        <h1 className="text-4xl md:text-6xl font-black text-foreground italic tracking-tighter leading-none mb-2 md:mb-4 group-hover:scale-[1.01] transition-transform duration-500 pr-2">
                            {t('dashboard.welcome').replace('{name}', user?.fullName || user?.username || '')}
                        </h1>
                    </div>
                    <div className="flex flex-col md:flex-row gap-3 md:gap-4 relative z-10 w-full md:w-auto">
                        <div className="flex flex-row md:flex-col items-center md:items-end justify-between md:justify-center px-4 py-2 md:px-6 md:py-0 bg-muted/50 rounded-2xl md:rounded-3xl border border-border">
                            <span className="text-[10px] md:text-xs font-black text-muted-foreground uppercase tracking-widest md:mb-1">{t('common.points')}</span>
                            <div className="flex items-center gap-2 md:gap-3">
                                <span className="text-lg md:text-2xl font-mono font-black text-warning">{userPoints.toLocaleString()}P</span>
                                <div className="flex items-center gap-1.5">
                                    <button onClick={() => setShowChargeModal(true)} className="text-[10px] bg-amber-500/10 hover:bg-amber-500/20 text-warning px-2 md:px-3 py-1.5 rounded-lg border border-amber-500/20 transition-all font-black uppercase whitespace-nowrap">
                                        {t('common.charge')}
                                    </button>
                                    
                                    {/* 대시보드 편집 활성화 버튼 */}
                                    {!isEditMode && (
                                        <button 
                                            onClick={handleStartEdit}
                                            className="text-[10px] bg-primary/10 hover:bg-primary/20 text-primary px-3.5 py-1.5 rounded-lg border border-primary/20 transition-all font-black uppercase whitespace-nowrap flex items-center gap-1.5"
                                        >
                                            <LayoutGrid className="w-3.5 h-3.5" />
                                            <span>{t('dashboard.edit.btn')}</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                        <button
                            onClick={handleStartMode}
                            disabled={isStarting}
                            className="w-full md:w-auto bg-primary text-primary-foreground px-4 md:px-10 py-3 md:py-5 rounded-2xl md:rounded-3xl font-black text-xs md:text-sm uppercase tracking-widest shadow-lg hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2 md:gap-3 border border-border disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isStarting ? (
                                <div className="w-4 md:w-5 h-4 md:h-5 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                            ) : (
                                <><Music className="w-4 md:w-5 h-4 md:h-5" /> {t('dashboard.start_mode')}</>
                            )}
                        </button>
                    </div>
                </header>

                {/* 대시보드 편집기 상단 컨트롤 바 */}
                {isEditMode && (
                    <div className="relative z-20">
                        <DashboardEditPanel
                            hiddenWidgets={tempWidgets.filter(w => !w.visible)}
                            onRestoreWidget={handleRestoreWidget}
                            onSave={handleSaveLayout}
                            onCancel={handleCancelLayout}
                            onReset={handleResetLayout}
                        />
                    </div>
                )}

                {/* 위젯 그리드 영역 */}
                <div className="grid grid-cols-12 gap-8 xl:gap-10">
                    {activeWidgets.map((widget, idx) => {
                        const colSpan = widget.size === 'full' ? 'col-span-12' : 'col-span-12 lg:col-span-6'
                        
                        return (
                            <div 
                                key={widget.id} 
                                className={`${colSpan} flex flex-col relative transition-all duration-300 rounded-3xl ${isEditMode ? 'ring-2 ring-primary/30 ring-offset-4 ring-offset-background bg-card/40' : ''}`}
                            >
                                {/* 편집 상태일 때 상단 위젯 정보 및 제어 헤더 */}
                                {isEditMode && (
                                    <div className="bg-primary/10 border border-primary/20 p-3 flex justify-between items-center rounded-t-3xl px-6 relative z-10 shrink-0">
                                        <div className="flex items-center gap-2">
                                            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                                            <span className="text-xs font-black text-foreground/90 uppercase tracking-wider">
                                                {t(widget.titleKey) || widget.id}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-2.5">
                                            <div className="flex items-center bg-background/50 border border-border/30 rounded-xl overflow-hidden p-0.5">
                                                <button 
                                                    onClick={() => handleMoveWidget(idx, 'prev')} 
                                                    disabled={idx === 0} 
                                                    className="p-1 hover:bg-foreground/10 rounded disabled:opacity-30 transition-all"
                                                >
                                                    <ArrowLeft className="w-3.5 h-3.5 text-foreground" />
                                                </button>
                                                <button 
                                                    onClick={() => handleMoveWidget(idx, 'next')} 
                                                    disabled={idx === activeWidgets.length - 1} 
                                                    className="p-1 hover:bg-foreground/10 rounded disabled:opacity-30 transition-all"
                                                >
                                                    <ArrowRight className="w-3.5 h-3.5 text-foreground" />
                                                </button>
                                            </div>

                                            <button 
                                                onClick={() => handleToggleWidgetSize(widget.id)} 
                                                className="flex items-center gap-1 text-[10px] bg-background/80 hover:bg-foreground/10 text-foreground px-2.5 py-1.5 rounded-xl border border-border/30 transition-all font-black"
                                            >
                                                {widget.size === 'half' ? <Maximize2 className="w-3 h-3 text-primary" /> : <Minimize2 className="w-3 h-3 text-primary" />}
                                                <span>{widget.size === 'half' ? t('dashboard.edit.size_full') : t('dashboard.edit.size_half')}</span>
                                            </button>

                                            <button 
                                                onClick={() => handleHideWidget(widget.id)} 
                                                className="p-1.5 bg-red-500/10 hover:bg-red-500/20 text-error rounded-xl border border-red-500/20 transition-all"
                                                title={t('dashboard.edit.hidden_widgets')}
                                            >
                                                <EyeOff className="w-3.5 h-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                )}
                                
                                <div className={`flex-1 ${isEditMode ? 'opacity-70 pointer-events-none' : ''}`}>
                                    {renderWidgetContent(widget.id)}
                                </div>
                            </div>
                        )
                    })}
                </div>

                <div className="pt-10 border-t border-border/50">
                    <button
                        onClick={() => {
                            setConfirmModal({
                                isOpen: true,
                                title: t('dashboard.withdraw_title'),
                                message: t('dashboard.withdraw_message'),
                                onConfirm: async () => {
                                    const res = await withdrawUser(user!.id)
                                    if (res.success) {
                                        await signOut()
                                        router.push('/')
                                    } else {
                                        alert(t('dashboard.error_withdrawal_failed'))
                                    }
                                }
                            })
                        }}
                        className="w-full py-4 text-xs font-black text-foreground/70 hover:text-error transition-all uppercase tracking-widest border border-dashed border-border rounded-3xl"
                    >
                        {t('dashboard.withdraw_btn')}
                    </button>
                </div>
            </main>

            <ConfirmationModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => {
                    if (confirmModal.title === t('dashboard.alerts.resume_title')) {
                        sessionStorage.setItem('ignore_resume_check', 'true')
                    }
                    setConfirmModal(prev => ({ ...prev, isOpen: false }))
                }}
            />

            {user?.id && (
                <PointChargeModal
                    userId={user.id}
                    isOpen={showChargeModal}
                    onClose={() => setShowChargeModal(false)}
                    onSuccess={(newPoints) => setUserPoints(newPoints)}
                />
            )}
        </div>
    )
}
