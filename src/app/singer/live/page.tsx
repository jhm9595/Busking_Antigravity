'use client'

import React, { useEffect, useState, useCallback, Suspense, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
    getPerformanceById,
    updatePerformanceStatus,
    getPerformanceRequests,
    acceptSongRequest,
    rejectSongRequest,
    updateSetlistOrder,
    getSongs,
    updatePerformanceSetlist,
    createSongRequest,
    updateSongStatus,
    getUserPoints,
    spendPointsForChat,
    togglePerformanceChat,
    createRealtimeOwnerControlToken,
    getSingerBannedWords,
    updateSingerBannedWords
} from '@/services/singer'
import { getRealtimeServerUrl } from '@/lib/realtime-url'
import { Music, Clock, MessageCircle, X, Check, Plus, List, GripVertical, Search, MessageSquare, User as UserIcon, Trash2, LayoutDashboard, LogOut, Play, RotateCcw, MessageSquarePlus, Coins } from 'lucide-react'
import { useLanguage } from '@/contexts/LanguageContext'
import ChatBox from '@/components/chat/ChatBox'
import BannedWordsPanel from '@/components/chat/BannedWordsPanel'
import ConfirmationModal from '@/components/common/ConfirmationModal'
import io, { type Socket } from 'socket.io-client'
import type { ChatMessage } from '@/utils/chatDownload'
import { Group as PanelGroup, Panel, Separator as PanelResizeHandle } from 'react-resizable-panels'
import { getEffectiveStatus } from '@/utils/performance'

type PerformanceData = NonNullable<Awaited<ReturnType<typeof getPerformanceById>>>
type SongRequestItem = Awaited<ReturnType<typeof getPerformanceRequests>>[number]
type RepertoireSong = Awaited<ReturnType<typeof getSongs>>[number]
// A song that was just added optimistically has no setlist order yet
type LiveSong = RepertoireSong & { status: string; order?: number }
type LivePerformance = Omit<PerformanceData, 'songs'> & { songs: LiveSong[] }

function LivePerformanceContent() {
    const { t } = useLanguage()
    const router = useRouter()
    const searchParams = useSearchParams()
    const performanceId = searchParams.get('performanceId')

    const [performance, setPerformance] = useState<LivePerformance | null>(null)
    const [requests, setRequests] = useState<SongRequestItem[]>([])
    const [allSongs, setAllSongs] = useState<RepertoireSong[]>([])
    const [fetchError, setFetchError] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [activeTab, setActiveTab] = useState<'setlist' | 'requests' | 'chat'>('setlist')
    const [viewingCount, setViewingCount] = useState(0)
    const [showAddModal, setShowAddModal] = useState(false)
    const [elapsedTime, setElapsedTime] = useState(0)
    const [isReordering, setIsReordering] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [manualSongTitle, setManualSongTitle] = useState('')
    const [manualSongArtist, setManualSongArtist] = useState('')
    const [chatStatus, setChatStatus] = useState<'open' | 'closed'>('closed')
    const socketRef = useRef<Socket | null>(null)
    // Signed proof (issued by the server for the performance owner) that lets this
    // socket run owner-only realtime actions.
    const controlTokenRef = useRef<string | null>(null)
    const [controlToken, setControlToken] = useState<string | null>(null)

    const emitOwnerControlEvent = useCallback((event: string, payload: Record<string, unknown> = {}) => {
        const token = controlTokenRef.current
        if (!socketRef.current || !performanceId) return
        socketRef.current.emit(event, { performanceId, ...payload, controlToken: token })
    }, [performanceId])
    const [isAlertSent, setIsAlertSent] = useState(false)
    const [canOpenChat, setCanOpenChat] = useState(false)
    const [confirmModal, setConfirmModal] = useState({ isOpen: false, title: '', message: '', onConfirm: () => { } })
    const [processingRequestIds, setProcessingRequestIds] = useState<Set<string>>(new Set())
    const [togglingStatusIds, setTogglingStatusIds] = useState<Set<string>>(new Set())
    const optimisticStatusRef = useRef<Record<string, string>>({})
    const [isRefreshingRequests, setIsRefreshingRequests] = useState(false)
    const [addingSongId, setAddingSongId] = useState<string | null>(null)
    const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'connected' | 'error'>('connecting')
    const [socket, setSocket] = useState<Socket | null>(null)
    const [isMobile, setIsMobile] = useState(false)
    const [userPoints, setUserPoints] = useState(0)
    const [isEnablingChat, setIsEnablingChat] = useState(false)
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
    const chatMessagesRef = useRef<ChatMessage[]>([])
    const [showEndModal, setShowEndModal] = useState(false)

    const handleMessagesChange = useCallback((messages: ChatMessage[]) => {
        setChatMessages(messages)
        chatMessagesRef.current = messages
    }, [])

    // The singer's own banned words (stored per singer, reused in every performance)
    const [bannedWords, setBannedWords] = useState<string[]>([])
    const [bannedWordsLoaded, setBannedWordsLoaded] = useState(false)

    useEffect(() => {
        if (!performance?.singerId) return
        let cancelled = false
        getSingerBannedWords(performance.singerId).then((res) => {
            if (cancelled) return
            if (res.success) setBannedWords(res.words)
            setBannedWordsLoaded(true)
        })
        return () => { cancelled = true }
    }, [performance?.singerId])

    // Send the list to the realtime server whenever the socket (re)joins or the list changes
    useEffect(() => {
        if (socket && bannedWordsLoaded) emitOwnerControlEvent('set_banned_words', { words: bannedWords })
    }, [socket, bannedWords, bannedWordsLoaded, emitOwnerControlEvent])

    const saveBannedWords = useCallback(async (words: string[]) => {
        if (!performance?.singerId) return null
        const res = await updateSingerBannedWords(performance.singerId, words)
        if (!res.success) return null
        setBannedWords(res.words)
        return res.words
    }, [performance?.singerId])

    // Fetch user points
    useEffect(() => {
        if (performance?.singerId) {
            getUserPoints(performance.singerId).then(setUserPoints)
        }
    }, [performance?.singerId])

    const handleOpenChat = async (usePoints: boolean = false) => {
        if (!performance || isEnablingChat) return
        
        if (usePoints && userPoints < 100) {
            alert(t('common.insufficient_points'))
            return
        }

        setIsEnablingChat(true)
        try {
            let success = false
            if (usePoints) {
                const res = await spendPointsForChat(performance.singerId, performance.id)
                success = res.success
            } else {
                const res = await togglePerformanceChat(performance.id, true)
                success = res.success
            }

            if (success) {
                // Authoritative signal to socket server to open chat and update Redis
                emitOwnerControlEvent('open_chat')
                if (usePoints) {
                    const newPoints = await getUserPoints(performance.singerId)
                    setUserPoints(newPoints)
                }
                await refreshData()
            } else {
                alert('Failed to open chat.')
            }
        } finally {
            setIsEnablingChat(false)
        }
    }

    // Handle screen resize to toggle between mobile and desktop views
    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 768)
        checkMobile()
        window.addEventListener('resize', checkMobile)
        return () => window.removeEventListener('resize', checkMobile)
    }, [])

    const refreshData = useCallback(async () => {
        if (!performanceId) return
        try {
            const [perfData, reqData] = await Promise.all([
                getPerformanceById(performanceId),
                getPerformanceRequests(performanceId)
            ])
            if (!perfData) return

            if (perfData.songs) {
                perfData.songs = perfData.songs.map((song) => {
                    const os = optimisticStatusRef.current[song.id]
                    return os ? { ...song, status: os } : song
                })
            }
            setPerformance(perfData)
            setRequests(reqData)

            if (perfData.status === 'completed' || perfData.status === 'canceled') {
                router.push('/singer/dashboard')
                return
            }
            if (perfData.singerId) {
                const songs = await getSongs(perfData.singerId)
                setAllSongs(songs)
            }
        } catch (err) {
            console.error(err)
            setFetchError((err instanceof Error && err.message) || 'Unknown error')
        }
    }, [performanceId, router])

    const refreshRequests = useCallback(async () => {
        if (!performanceId) return
        setIsRefreshingRequests(true)
        try {
            const reqData = await getPerformanceRequests(performanceId)
            setRequests(reqData)
        } finally {
            setIsRefreshingRequests(false)
        }
    }, [performanceId])

    useEffect(() => {
        if (!performanceId) {
            router.push('/singer/dashboard')
            return
        }
        refreshData().finally(() => setLoading(false))
    }, [performanceId, router, refreshData])

    useEffect(() => {
        const url = getRealtimeServerUrl()
        if (!url || !performanceId) return

        let cancelled = false
        let s: ReturnType<typeof io> | null = null

        const connect = async () => {
            // Ask the server for the owner control token before joining the room
            const res = await createRealtimeOwnerControlToken(performanceId)
            if (cancelled) return
            const token = res.success ? res.token : null
            if (!token) console.error('Could not obtain realtime owner token:', res.success ? 'empty' : res.error)
            controlTokenRef.current = token
            setControlToken(token)

            s = io(url, { reconnectionAttempts: 5, reconnectionDelay: 3000 })
            const activeSocket = s
            activeSocket.on('connect', () => {
                setRealtimeStatus('connected')
                setSocket(activeSocket)
                activeSocket.emit('join_room', { performanceId, username: 'Singer', controlToken: token })
            })
            activeSocket.on('disconnect', () => {
                setRealtimeStatus('error')
                setSocket(null)
            })
            activeSocket.on('connect_error', (err) => {
                console.error('Socket connection error:', err)
                setRealtimeStatus('error')
                setSocket(null)
            })
            activeSocket.on('song_requested', () => { refreshRequests(); refreshData() })
            activeSocket.on('chat_status', (data: 'open' | 'closed' | { status: 'open' | 'closed' }) => {
                const status = typeof data === 'string' ? data : data.status
                setChatStatus(status)
            })
            socketRef.current = activeSocket
        }
        connect()

        return () => {
            cancelled = true
            if (s) s.disconnect()
            socketRef.current = null
            setSocket(null)
        }
    }, [performanceId, refreshRequests, refreshData])

    useEffect(() => {
        const timer = setInterval(() => {
            if (performance) {
                const now = Date.now()
                const start = new Date(performance.startTime).getTime()
                const end = performance.endTime ? new Date(performance.endTime).getTime() : null
                const status = getEffectiveStatus(performance)
                if (status === 'live' && end) {
                    setElapsedTime(Math.max(0, Math.floor((end - now) / 1000)))
                } else {
                    setElapsedTime(0)
                }
                if ((start - now) <= 10 * 60 * 1000 || status === 'live') setCanOpenChat(true)
                if (end && !isAlertSent && socketRef.current && chatStatus === 'open') {
                    if ((end - now) <= 5 * 60 * 1000) {
                        emitOwnerControlEvent('system_alert', { message: t('live.ending_soon') })
                        setIsAlertSent(true)
                    }
                }
            }
        }, 1000)
        return () => clearInterval(timer)
    }, [performance, isAlertSent, chatStatus, t])

    if (loading) return <div className="h-screen bg-background text-foreground flex items-center justify-center">{t('common.loading')}</div>
    if (fetchError || !performance) return <div className="h-screen bg-background text-foreground flex flex-col items-center justify-center p-4"><h1 className="text-xl font-bold text-error">Error</h1><p>{fetchError || 'Performance not found'}</p></div>

    // Format time with days support (e.g., "1D, 23:35" for > 24 hours)
    const formatTime = (s: number) => {
        if (s <= 0) return '00:00'
        
        const days = Math.floor(s / 86400)
        const hours = Math.floor((s % 86400) / 3600)
        const minutes = Math.floor((s % 3600) / 60)
        const seconds = s % 60
        
        if (days > 0) {
            return `${days}D, ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`
        }
        
        return `${hours.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
    }

    const handleEndPerformance = () => {
        setConfirmModal({
            isOpen: true,
            title: t('live.header.confirm_end'),
            message: t('live.header.confirm_end'),
            onConfirm: async () => {
                emitOwnerControlEvent('performance_ended')
                await updatePerformanceStatus(performanceId!, 'completed')
                
                if (performance?.chatEnabled) {
                    setShowEndModal(true)
                } else {
                    router.push('/singer/dashboard')
                }
            }
        })
    }

    const handleAcceptRequest = async (id: string) => {
        if (processingRequestIds.has(id)) return
        setProcessingRequestIds(p => new Set(p).add(id))
        try {
            const req = requests.find(r => r.id === id)
            if (req && socketRef.current) {
                emitOwnerControlEvent('system_alert', {
                    message: t('live.requests.accepted_alert').replace('{title}', req.title).replace('{artist}', req.artist || '')
                })
            }
            await acceptSongRequest(id)
            await refreshData()
        } finally {
            setProcessingRequestIds(p => { const n = new Set(p); n.delete(id); return n })
        }
    }

    const handleRejectRequest = async (id: string) => {
        if (processingRequestIds.has(id)) return
        setProcessingRequestIds(p => new Set(p).add(id))
        try { await rejectSongRequest(id); await refreshData() }
        finally { setProcessingRequestIds(p => { const n = new Set(p); n.delete(id); return n }) }
    }

    const handleToggleSongStatus = async (id: string, cur: string) => {
        if (togglingStatusIds.has(id)) return
        const next = cur === 'completed' ? 'pending' : 'completed'
        setTogglingStatusIds(p => new Set(p).add(id))
        optimisticStatusRef.current[id] = next
        setPerformance((p) => p && ({ ...p, songs: p.songs.map((s) => s.id === id ? { ...s, status: next } : s) }))
        try {
            // First, update the database
            await updateSongStatus(performanceId!, id, next)
            
            // Short delay to ensure revalidatePath completes and DB is ready
            await new Promise(r => setTimeout(r, 100));
            
            // ONLY emit the socket event AFTER the DB is updated
            emitOwnerControlEvent('song_status_updated', { songId: id, status: next })
            
            delete optimisticStatusRef.current[id]
            await refreshData()
        } catch (e) {
            delete optimisticStatusRef.current[id]
            await refreshData()
        } finally {
            setTogglingStatusIds(p => { const n = new Set(p); n.delete(id); return n })
        }
    }

    const handleMoveSong = async (from: number, to: number) => {
        const ns = [...performance.songs]
        const [m] = ns.splice(from, 1)
        ns.splice(to, 0, m)
        setPerformance({ ...performance, songs: ns })
        await updateSetlistOrder(performanceId!, ns.map(s => s.id))
    }

    const handleRemoveSong = async (id: string) => {
        const ns = performance.songs.filter((s) => s.id !== id)
        setPerformance({ ...performance, songs: ns })
        await updatePerformanceSetlist({ performanceId: performanceId!, singerId: performance.singerId, songIds: ns.map((s) => s.id) })
        emitOwnerControlEvent('song_status_updated')
        await refreshData()
    }

    const handleAddSong = async (id: string) => {
        if (addingSongId) return
        setAddingSongId(id)
        try {
            const added = allSongs.find(s => s.id === id)
            if (added) setPerformance((p) => p && ({ ...p, songs: [...p.songs, { ...added, status: 'pending' }] }))
            const ids = [...performance.songs.map((s) => s.id), id]
            await updatePerformanceSetlist({ performanceId: performanceId!, singerId: performance.singerId, songIds: ids })
            emitOwnerControlEvent('song_status_updated')
            await refreshData()
            setShowAddModal(false)
        } finally { setAddingSongId(null) }
    }

    const handleManualAddSong = async () => {
        if (!manualSongTitle.trim() || !performanceId) return
        await createSongRequest({ performanceId, title: manualSongTitle, artist: manualSongArtist || 'Unknown' })
        await refreshData()
        setActiveTab('requests')
        setShowAddModal(false)
        setManualSongTitle(''); setManualSongArtist('')
    }

    const pendingRequests = requests.filter(r => r.status === 'pending')

    return (
        <div className="bg-background text-foreground h-[100dvh] flex flex-col w-full md:max-w-[100vw] mx-auto font-display overflow-hidden selection:bg-primary/30">
            <header className="px-4 py-3 bg-background/80 backdrop-blur-xl border-b border-border flex justify-between items-center shrink-0 z-20">
                <div className="flex items-center gap-4 min-w-0">
                    <button
                        onClick={() => router.push('/singer/dashboard')}
                        className="p-2 hover:bg-foreground/10 rounded-xl transition-all hover:scale-105 active:scale-95 bg-foreground/5 border border-border"
                        title="Dashboard"
                    >
                        <LayoutDashboard className="w-5 h-5 text-primary" />
                    </button>
                    <div className="min-w-0">
                        <h1 className="text-lg md:text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-gray-400 truncate tracking-tight">{performance.title}</h1>
                        <div className="flex items-center gap-2 text-[10px] md:text-xs">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full border ${realtimeStatus === 'connected' ? 'bg-green-500/10 border-green-500/20 text-success' : 'bg-red-500/10 border-red-500/20 text-error'}`}>
                                <span className={`w-1.5 h-1.5 rounded-full mr-1.5 ${realtimeStatus === 'connected' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-red-500 animate-pulse'}`}></span>
                                {realtimeStatus === 'connected' ? t('common.realtime_ok') : t('common.realtime_err')}
                            </span>
                            {performance?.streamingEnabled && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full border bg-red-500/10 border-red-500/20 text-error">
                                    <span className="w-1.5 h-1.5 rounded-full mr-1.5 bg-red-500 animate-pulse"></span>
                                    Streaming
                                </span>
                            )}
                        </div>
                    </div>
                </div>
                <div className="flex gap-2">
                    <div className="hidden lg:flex flex-col items-end justify-center px-4 border-r border-border bg-black/20 rounded-xl mr-2">
                        <div className="flex items-center gap-1.5 text-warning">
                            <Coins className="w-3.5 h-3.5" />
                            <span className="text-sm font-mono font-black">{userPoints.toLocaleString()}P</span>
                        </div>
                    </div>
                    {performance?.streamingEnabled && (
                        <div className="hidden md:flex flex-col items-center justify-center px-4 border-r border-border">
                            <div className="text-[9px] uppercase font-black text-muted-foreground tracking-[0.2em] mb-0.5">Streaming</div>
                            <div className="flex items-center gap-1.5 text-error">
                                <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                                <span className="text-xs font-bold">LIVE</span>
                            </div>
                        </div>
                    )}
                    {!performance?.chatEnabled && (
                            <button
                                onClick={() => handleOpenChat(true)}
                                disabled={isEnablingChat}
                                className="hidden md:flex bg-amber-500/10 hover:bg-amber-500/20 text-warning px-4 py-2.5 rounded-xl text-xs font-black items-center gap-2 transition-all border border-amber-500/30 shadow-lg shadow-amber-500/5"
                            >
                                {isEnablingChat ? <RotateCcw className="w-4 h-4 animate-spin" /> : <MessageSquarePlus className="w-4 h-4" />}
                                {t('chat.open_with_points')}
                            </button>
                        )}
                    <div className="hidden md:flex flex-col items-end justify-center px-4 border-r border-border">
                        <div className="text-[9px] uppercase font-black text-muted-foreground tracking-[0.2em] mb-0.5">{t('live.header.viewing')}</div>
                        <div className="text-xl font-mono font-black text-primary leading-none">{viewingCount}</div>
                    </div>
                    <div className="hidden md:flex flex-col items-end justify-center px-4 border-r border-border">
                        <div className="text-[9px] uppercase font-black text-muted-foreground tracking-[0.2em] mb-0.5">{t('live.header.time_left')}</div>
                        <div className="text-xl font-mono font-black text-success leading-none">{formatTime(elapsedTime)}</div>
                    </div>
                    <button
                        onClick={handleEndPerformance}
                        className="bg-red-600/90 hover:bg-red-500 text-white px-5 py-2.5 rounded-xl text-sm font-black flex items-center gap-2 shadow-lg shadow-red-600/20 transition-all active:scale-95 border border-red-500/50"
                    >
                        <X className="w-4 h-4" />
                        <span className="hidden sm:inline">{t('live.header.end_btn')}</span>
                    </button>
                </div>
            </header>

            {/* Mobile Tab Selectors */}
            <div className="flex md:hidden bg-background/40 border-b border-border shrink-0 p-1 gap-1">
                <button
                    onClick={() => setActiveTab('setlist')}
                    className={`flex-1 py-3 text-xs font-black transition-all rounded-lg ${activeTab === 'setlist' ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20' : 'text-muted-foreground hover:text-text-secondary'}`}
                >
                    {t('live.tabs.setlist')}
                </button>
                <button
                    onClick={() => setActiveTab('requests')}
                    className={`flex-1 py-3 text-xs font-black transition-all rounded-lg relative ${activeTab === 'requests' ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20' : 'text-muted-foreground hover:text-text-secondary'}`}
                >
                    {t('live.tabs.requests')}
                    {pendingRequests.length > 0 && (
                        <span className="absolute top-1 right-2 w-4 h-4 bg-red-500 text-white text-[8px] flex items-center justify-center rounded-full animate-bounce shadow-lg">
                            {pendingRequests.length}
                        </span>
                    )}
                </button>
                {performance?.chatEnabled ? (
                    <button
                        onClick={() => setActiveTab('chat')}
                        className={`flex-1 py-3 text-xs font-black transition-all rounded-lg ${activeTab === 'chat' ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20' : 'text-muted-foreground hover:text-text-secondary'}`}
                    >
                        {t('live.tabs.chat')}
                    </button>
                ) : (
                    <button
                        onClick={() => handleOpenChat(true)}
                        disabled={isEnablingChat}
                        className="flex-1 py-3 text-xs font-black transition-all rounded-lg text-warning bg-amber-500/10 border border-amber-500/20 flex items-center justify-center gap-2"
                    >
                        {isEnablingChat ? <RotateCcw className="w-3 h-3 animate-spin" /> : <Coins className="w-3 h-3" />}
                        {t('common.points')}
                    </button>
                )}
            </div>

            {/* Streaming Preview - shown when streaming is enabled */}
            {performance?.streamingEnabled && (
                <div className="px-4 py-3 bg-red-500/5 border-b border-red-500/20">
                    <div className="flex items-center justify-between max-w-7xl mx-auto">
                        <div className="flex items-center gap-3">
                            <div className="w-3 h-3 rounded-full bg-red-500 animate-pulse" />
                            <span className="text-sm font-bold text-error">STREAMING ENABLED</span>
                        </div>
                        <button
                            onClick={() => window.open('https://youtube.com/live_dashboard', '_blank')}
                            className="text-xs bg-red-500/10 hover:bg-red-500/20 text-error px-3 py-1.5 rounded-lg border border-red-500/30 transition-all"
                        >
                            Streaming Setup
                        </button>
                    </div>
                </div>
            )}

            <div className="flex-1 min-h-0 relative">
                {isMobile ? (
                    /* MOBILE VIEW: Single tab content taking 100% width */
                    <div className="h-full overflow-hidden">
                        {activeTab === 'setlist' && (
                            <div className="h-full flex flex-col p-4 space-y-5 overflow-y-auto custom-scrollbar bg-background/20">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xl font-black flex items-center gap-3">
                                        <List className="w-6 h-6 text-primary" />
                                        <span>{t('live.setlist.title')}</span>
                                        <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full border border-primary/20 font-bold ml-1">{performance.songs.length}</span>
                                    </h2>
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => setIsReordering(!isReordering)}
                                            className={`p-2 rounded-xl border transition-all ${isReordering ? 'bg-primary border-primary shadow-lg shadow-primary/30' : 'bg-foreground/5 border-border hover:bg-foreground/10'}`}
                                            title={t('live.setlist.reorder_hint')}
                                        >
                                            <GripVertical className="w-4 h-4" />
                                        </button>
                                        <button
                                            onClick={() => setShowAddModal(true)}
                                            className="p-2 bg-gradient-to-br from-primary to-primary-dark rounded-xl shadow-lg shadow-primary/20 hover:scale-105 active:scale-95 transition-all border border-primary/30"
                                            title={t('live.setlist.add_button')}
                                        >
                                            <Plus className="w-4 h-4 text-foreground" />
                                        </button>
                                    </div>
                                </div>
                                <div className="space-y-3">
                                    {performance.songs.map((s, i) => (
                                        <div key={s.id} className={`group relative bg-foreground/5 p-4 rounded-2xl border border-border hover:border-primary/40 transition-all duration-300 ${s.status === 'completed' ? 'opacity-40 grayscale-[0.5]' : ''}`}>
                                            <div className="flex justify-between items-center gap-4">
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-black text-sm text-foreground truncate leading-tight mb-0.5">{s.title}</p>
                                                    <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{s.artist}</p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button onClick={() => handleToggleSongStatus(s.id, s.status)} className={`p-2 rounded-xl border transition-all duration-300 ${s.status === 'completed' ? 'bg-emerald-500/20 border-emerald-500/50 text-success' : 'bg-foreground/5 border-border text-muted-foreground'}`}>
                                                        <Check className="w-4 h-4" />
                                                    </button>
                                                    {isReordering && (
                                                        <div className="flex flex-col gap-1">
                                                            <button disabled={i === 0} onClick={() => handleMoveSong(i, i - 1)} className="p-1 hover:bg-foreground/10 rounded-md text-muted-foreground disabled:opacity-20"><Plus className="w-3 h-3 rotate-45" /></button>
                                                            <button disabled={i === performance.songs.length - 1} onClick={() => handleMoveSong(i, i + 1)} className="p-1 hover:bg-foreground/10 rounded-md text-muted-foreground disabled:opacity-20"><Plus className="w-3 h-3 rotate-180" /></button>
                                                        </div>
                                                    )}
                                                    <DeleteSongButton songId={s.id} onRemove={handleRemoveSong} />
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        {activeTab === 'requests' && (
                            <div className="h-full flex flex-col p-4 space-y-5 overflow-y-auto custom-scrollbar bg-surface/10">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xl font-black flex items-center gap-3">
                                        <MessageCircle className="w-6 h-6 text-primary" />
                                        <span>{t('live.requests.title')}</span>
                                        {pendingRequests.length > 0 && <span className="text-xs bg-red-500 text-white px-2 py-0.5 rounded-full font-bold ml-1 animate-pulse">{pendingRequests.length}</span>}
                                    </h2>
                                    <button onClick={refreshRequests} disabled={isRefreshingRequests} className={`p-2 hover:bg-foreground/10 rounded-xl text-muted-foreground transition-all ${isRefreshingRequests ? 'animate-spin' : ''}`}><RotateCcw className="w-4 h-4" /></button>
                                </div>
                                <div className="space-y-4">
                                    {pendingRequests.map((r) => (
                                        <div key={r.id} className="relative group overflow-hidden bg-foreground/5 p-5 rounded-2xl border border-border hover:border-primary/30 transition-all">
                                            <div className="absolute top-0 right-0 p-3"><span className="text-[9px] font-black text-text-secondary font-mono tracking-tighter bg-foreground/5 px-2 py-0.5 rounded">#{r.id.slice(-4).toUpperCase()}</span></div>
                                            <div className="mb-4"><p className="font-black text-base text-foreground leading-tight mb-1">{r.title}</p><p className="text-[11px] text-muted-foreground font-bold uppercase tracking-widest">{r.artist}</p></div>
                                            <div className="flex items-center gap-3 mb-5 p-2 rounded-xl bg-background/40">
                                                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary/20 to-primary-dark/20 border border-border flex items-center justify-center"><UserIcon className="w-3.5 h-3.5 text-primary" /></div>
                                                <span className="text-[11px] text-text-secondary font-bold truncate">{r.requesterName}</span>
                                            </div>
                                            <div className="flex gap-2">
                                                <button onClick={() => handleAcceptRequest(r.id)} className="flex-1 bg-gradient-to-br from-primary to-primary-dark py-2.5 rounded-xl text-xs font-black text-primary-foreground">{t('live.requests.accept')}</button>
                                                <button onClick={() => handleRejectRequest(r.id)} className="bg-foreground/5 px-3 rounded-xl border border-border hover:text-error transition-all"><X className="w-4 h-4" /></button>
                                            </div>
                                        </div>
                                    ))}
                                    {pendingRequests.length === 0 && <div className="py-12 flex flex-col items-center justify-center text-center opacity-20"><MessageCircle className="w-12 h-12 mb-4" /><p className="text-sm font-bold">{t('live.requests.empty')}</p></div>}
                                </div>
                            </div>
                        )}
                        {activeTab === 'chat' && (
                            <div className="h-full flex flex-col bg-background relative">
                                {chatStatus === 'closed' && (
                                    <div className="absolute inset-0 z-[15] bg-background/95 backdrop-blur-md flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-500">
                                        <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mb-6 border border-primary/20"><MessageSquare className="w-10 h-10 text-primary" /></div>
                                        <h3 className="text-2xl font-black mb-2 text-foreground italic tracking-tight">{t('chat.closed_title')}</h3>
                                        <p className="text-muted-foreground text-sm mb-8 leading-relaxed max-w-[240px] italic">{t('live.chat_ready_desc')}</p>
                                        <button disabled={!canOpenChat} onClick={() => emitOwnerControlEvent('open_chat')} className={`px-8 py-4 rounded-2xl font-bold text-primary-foreground text-sm transition-all w-full max-w-[200px] ${canOpenChat ? 'bg-gradient-to-br from-primary to-primary-dark' : 'bg-foreground/5 text-text-secondary cursor-not-allowed'}`}>
                                            {canOpenChat ? t('chat.open_button') : t('chat.not_ready')}
                                        </button>
                                    </div>
                                )}
                                <BannedWordsPanel words={bannedWords} onSave={saveBannedWords} disabled={!bannedWordsLoaded} />
                                <ChatBox performanceId={performanceId!} username="Singer" userType="singer" controlToken={controlToken} socket={socket} className="flex-1 !rounded-none !border-0" onViewingCountChange={setViewingCount} onChatStatusChange={setChatStatus} onAcceptRequest={(t) => { const r = requests.find(x => x.title === t && x.status === 'pending'); if (r) handleAcceptRequest(r.id) }} onRejectRequest={(t) => { const r = requests.find(x => x.title === t && x.status === 'pending'); if (r) handleRejectRequest(r.id) }} onMessagesChange={handleMessagesChange} />
                            </div>
                        )}
                    </div>
                ) : (
                    /* DESKTOP VIEW: Multi-panel resizable layout */
                    <PanelGroup orientation="horizontal" className="h-full">
                        {/* COLUMN 1: SETLIST */}
                        <Panel
                            defaultSize={33}
                            minSize={20}
                            className="flex flex-col border-r border-border bg-background/20 relative z-10"
                        >
                            <div className="flex-1 flex flex-col p-4 md:p-6 space-y-5 overflow-y-auto custom-scrollbar">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xl font-black flex items-center gap-3">
                                        <List className="w-6 h-6 text-primary" />
                                        <span>{t('live.setlist.title')}</span>
                                        <span className="text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full border border-primary/20 font-bold ml-1">{performance.songs.length}</span>
                                    </h2>
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => setIsReordering(!isReordering)}
                                            className={`p-2 rounded-xl border transition-all ${isReordering ? 'bg-primary border-primary shadow-lg shadow-primary/30' : 'bg-foreground/5 border-border hover:bg-foreground/10'}`}
                                            title={t('live.setlist.reorder_hint')}
                                        >
                                            <GripVertical className="w-4 h-4" />
                                        </button>
                                        <button
                                            onClick={() => setShowAddModal(true)}
                                            className="p-2 bg-gradient-to-br from-primary to-primary-dark rounded-xl shadow-lg shadow-primary/20 hover:scale-105 active:scale-95 transition-all border border-primary/30"
                                            title={t('live.setlist.add_button')}
                                        >
                                            <Plus className="w-4 h-4 text-foreground" />
                                        </button>
                                    </div>
                                </div>

                                <div className="space-y-3">
                                    {performance.songs.map((s, i) => (
                                        <div
                                            key={s.id}
                                            className={`group relative bg-foreground/5 p-4 rounded-2xl border border-border hover:border-primary/40 transition-all duration-300 hover:shadow-2xl hover:shadow-primary/10 ${s.status === 'completed' ? 'opacity-40 grayscale-[0.5]' : ''}`}
                                        >
                                            <div className="flex justify-between items-center gap-4">
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-black text-sm text-foreground truncate leading-tight mb-0.5">{s.title}</p>
                                                    <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">{s.artist}</p>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        onClick={() => handleToggleSongStatus(s.id, s.status)}
                                                        className={`p-2 rounded-xl border transition-all duration-300 ${s.status === 'completed' ? 'bg-emerald-500/20 border-emerald-500/50 text-success' : 'bg-foreground/5 border-border text-muted-foreground hover:border-primary/50 hover:text-primary'}`}
                                                        title={s.status === 'completed' ? t('performance.status.completed') : t('performance.status.scheduled')}
                                                    >
                                                        <Check className="w-4 h-4" />
                                                    </button>
                                                    {isReordering && (
                                                        <div className="flex flex-col gap-1">
                                                            <button
                                                                disabled={i === 0}
                                                                onClick={() => handleMoveSong(i, i - 1)}
                                                                className="p-1 hover:bg-foreground/10 rounded-md text-muted-foreground disabled:opacity-20 transition-all"
                                                            >
                                                                <Plus className="w-3 h-3 rotate-45" />
                                                            </button>
                                                            <button
                                                                disabled={i === performance.songs.length - 1}
                                                                onClick={() => handleMoveSong(i, i + 1)}
                                                                className="p-1 hover:bg-foreground/10 rounded-md text-muted-foreground disabled:opacity-20 transition-all"
                                                            >
                                                                <Plus className="w-3 h-3 rotate-180" />
                                                            </button>
                                                        </div>
                                                    )}
                                                    <DeleteSongButton songId={s.id} onRemove={handleRemoveSong} />
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </Panel>

                        <PanelResizeHandle className="w-px bg-foreground/5 hover:bg-primary/50 transition-colors z-20" />

                        {/* COLUMN 2: REQUESTS */}
                        <Panel
                            defaultSize={33}
                            minSize={20}
                            className="flex flex-col border-r border-border bg-surface/10"
                        >
                            <div className="flex-1 flex flex-col p-4 md:p-6 space-y-5 overflow-y-auto custom-scrollbar">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xl font-black flex items-center gap-3">
                                        <MessageCircle className="w-6 h-6 text-primary" />
                                        <span>{t('live.requests.title')}</span>
                                        {pendingRequests.length > 0 && (
                                            <span className="text-xs bg-red-500 text-white px-2 py-0.5 rounded-full font-bold ml-1 animate-pulse">
                                                {pendingRequests.length}
                                            </span>
                                        )}
                                    </h2>
                                    <button
                                        onClick={refreshRequests}
                                        disabled={isRefreshingRequests}
                                        className={`p-2 hover:bg-foreground/10 rounded-xl text-muted-foreground transition-all ${isRefreshingRequests ? 'animate-spin' : 'hover:scale-110 active:scale-95'}`}
                                    >
                                        <RotateCcw className="w-4 h-4" />
                                    </button>
                                </div>
                                <div className="space-y-4">
                                    {pendingRequests.map((r) => (
                                        <div key={r.id} className="relative group overflow-hidden bg-foreground/5 p-5 rounded-2xl border border-border hover:border-primary/30 transition-all duration-300">
                                            <div className="absolute top-0 right-0 p-3">
                                                <span className="text-[9px] font-black text-text-secondary font-mono tracking-tighter bg-foreground/5 px-2 py-0.5 rounded">#{r.id.slice(-4).toUpperCase()}</span>
                                            </div>

                                            <div className="mb-4">
                                                <p className="font-black text-base text-foreground leading-tight mb-1">{r.title}</p>
                                                <p className="text-[11px] text-muted-foreground font-bold uppercase tracking-widest">{r.artist}</p>
                                            </div>

                                            <div className="flex items-center gap-3 mb-5 p-2 rounded-xl bg-background/40">
                                                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary/20 to-primary-dark/20 border border-border flex items-center justify-center">
                                                    <UserIcon className="w-3.5 h-3.5 text-primary" />
                                                </div>
                                                <span className="text-[11px] text-text-secondary font-bold truncate">{r.requesterName}</span>
                                            </div>

                                            {processingRequestIds.has(r.id) ? (
                                                <div className="w-full bg-primary/10 h-10 rounded-xl animate-pulse flex items-center justify-center">
                                                    <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                                                </div>
                                            ) : (
                                                <div className="flex gap-2">
                                                    <button
                                                        onClick={() => handleAcceptRequest(r.id)}
                                                        className="flex-1 bg-gradient-to-br from-primary to-primary-dark py-2.5 rounded-xl text-xs font-black text-primary-foreground hover:from-primary hover:to-primary-dark transition-all shadow-lg shadow-primary/10 active:scale-95 border border-primary/20"
                                                    >
                                                        {t('live.requests.accept')}
                                                    </button>
                                                    <button
                                                        onClick={() => handleRejectRequest(r.id)}
                                                        className="bg-foreground/5 px-3 rounded-xl border border-border hover:bg-foreground/10 hover:text-error transition-all active:scale-95"
                                                    >
                                                        <X className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                    {pendingRequests.length === 0 && (
                                        <div className="py-12 flex flex-col items-center justify-center text-center opacity-20">
                                            <MessageCircle className="w-12 h-12 mb-4" />
                                            <p className="text-sm font-bold">{t('live.requests.empty')}</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </Panel>

                        <PanelResizeHandle className="w-px bg-foreground/5 hover:bg-primary/50 transition-colors z-20" />

                        {/* COLUMN 3: CHAT */}
                        <Panel
                            defaultSize={34}
                            minSize={25}
                            className="flex flex-col bg-background relative shadow-2xl z-10"
                        >
                            {chatStatus === 'closed' && (
                                <div className="absolute inset-0 z-[15] bg-background/95 backdrop-blur-md flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-500">
                                    <div className="w-20 h-20 bg-primary/10 rounded-full flex items-center justify-center mb-6 border border-primary/20">
                                        <MessageSquare className="w-10 h-10 text-primary" />
                                    </div>
                                    <h3 className="text-2xl font-black mb-2 text-foreground italic tracking-tight">{t('chat.closed_title')}</h3>
                                    <p className="text-muted-foreground text-sm mb-8 leading-relaxed max-w-[240px] italic">{t('live.chat_ready_desc')}</p>
                                    <button
                                        disabled={!canOpenChat}
                                        onClick={() => {
                                            if (socketRef.current?.connected) {
                                                emitOwnerControlEvent('open_chat')
                                            } else {
                                                setChatStatus('open')
                                            }
                                        }}
                                        className={`px-8 py-4 rounded-2xl font-bold text-primary-foreground text-sm transition-all w-full max-w-[200px] shadow-xl ${canOpenChat ? 'bg-gradient-to-br from-primary to-primary-dark hover:from-primary hover:to-primary-dark shadow-primary/30' : 'bg-foreground/5 text-text-secondary cursor-not-allowed grayscale'}`}
                                    >
                                        {canOpenChat ? t('chat.open_button') : t('chat.not_ready')}
                                    </button>
                                </div>
                            )}
                            <BannedWordsPanel words={bannedWords} onSave={saveBannedWords} disabled={!bannedWordsLoaded} />
                            <ChatBox
                                performanceId={performanceId!}
                                username="Singer"
                                userType="singer"
                                controlToken={controlToken}
                                socket={socket}
                                className="flex-1 !rounded-none !border-0"
                                onViewingCountChange={setViewingCount}
                                onChatStatusChange={setChatStatus}
                                onAcceptRequest={(t) => { const r = requests.find(x => x.title === t && x.status === 'pending'); if (r) handleAcceptRequest(r.id) }}
                                onRejectRequest={(t) => { const r = requests.find(x => x.title === t && x.status === 'pending'); if (r) handleRejectRequest(r.id) }}
                                onMessagesChange={handleMessagesChange}
                            />
                        </Panel>
                    </PanelGroup>
                )}
            </div>

            {/* Bottom Bar Mobile Stats */}
            <div className="md:hidden p-4 border-t border-border bg-surface grid grid-cols-2 gap-4 shrink-0">
                <div className="flex flex-col items-center justify-center p-3 bg-surface-elevated/50 rounded-xl border border-border">
                    <div className="flex items-center text-muted-foreground text-[9px] uppercase font-bold tracking-widest mb-1"><Clock className="w-3 h-3 mr-1" /> {t('live.stats.remaining')}</div>
                    <p className="text-xl font-mono font-bold text-success">{formatTime(elapsedTime)}</p>
                </div>
                <div className="flex flex-col items-center justify-center p-3 bg-surface-elevated/50 rounded-xl border border-border">
                    <div className="flex items-center text-muted-foreground text-[9px] uppercase font-bold tracking-widest mb-1"><UserIcon className="w-3 h-3 mr-1 text-primary" /> {t('live.header.viewing')}</div>
                    <p className="text-xl font-mono font-bold text-foreground">{viewingCount}</p>
                </div>
            </div>

            {/* Add Song Modal */}
            {showAddModal && (
                <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4 backdrop-blur-sm">
                    <div className="bg-surface w-full max-w-md rounded-2xl border border-border shadow-2xl flex flex-col max-h-[85vh] overflow-hidden">
                        <div className="p-4 border-b border-border flex justify-between items-center bg-surface/50">
                            <h3 className="text-lg font-bold text-foreground">{t('live.modal.title')}</h3>
                            <button onClick={() => setShowAddModal(false)} className="bg-surface-elevated p-2 rounded-full hover:bg-surface-elevated transition"><X className="w-4 h-4 text-muted-foreground" /></button>
                        </div>
                        <div className="p-4 overflow-y-auto custom-scrollbar">
                            <div className="bg-surface-elevated/40 rounded-xl p-4 mb-6 border border-border">
                                <h4 className="text-[10px] text-primary font-bold mb-3 uppercase tracking-widest">{t('live.modal.manual_entry')}</h4>
                                <div className="space-y-2">
                                    <input type="text" placeholder={t('live.modal.song_title')} value={manualSongTitle} onChange={e => setManualSongTitle(e.target.value)} className="w-full bg-surface border border-border rounded-lg p-3 text-sm focus:ring-1 focus:ring-primary outline-none" />
                                    <input type="text" placeholder={t('live.modal.artist_optional')} value={manualSongArtist} onChange={e => setManualSongArtist(e.target.value)} className="w-full bg-surface border border-border rounded-lg p-3 text-sm focus:ring-1 focus:ring-primary outline-none" />
                                    <button onClick={handleManualAddSong} disabled={!manualSongTitle.trim()} className="w-full bg-primary hover:bg-primary py-3 rounded-xl font-bold text-sm transition disabled:opacity-50">{t('live.modal.add_song')}</button>
                                </div>
                            </div>

                            <div className="relative mb-6">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary" />
                                <input type="text" placeholder={t('live.modal.search_repertoire')} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full bg-surface-elevated border border-border rounded-xl pl-10 p-3 text-sm focus:ring-1 focus:ring-primary outline-none" />
                            </div>

                            <div className="space-y-2">
                                {allSongs.filter(s => !performance.songs.some((ps) => ps.id === s.id) && (s.title.toLowerCase().includes(searchQuery.toLowerCase()) || (s.artist || '').toLowerCase().includes(searchQuery.toLowerCase()))).map(s => (
                                    <button key={s.id} onClick={() => handleAddSong(s.id)} disabled={addingSongId === s.id} className="w-full bg-surface-elevated/50 hover:bg-surface-elevated p-3 rounded-xl flex justify-between items-center border border-border transition disabled:opacity-50">
                                        <div className="text-left"><p className="font-bold text-foreground text-sm">{s.title}</p><p className="text-[10px] text-muted-foreground">{s.artist}</p></div>
                                        {addingSongId === s.id ? <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" /> : <Plus className="w-4 h-4 text-primary" />}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {showEndModal && (
                <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4 backdrop-blur-sm animate-in fade-in duration-300">
                    <div className="bg-card w-full max-w-md rounded-2xl border border-border shadow-2xl flex flex-col overflow-hidden">
                        <div className="p-6 text-center">
                            <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4 border border-primary/20">
                                <MessageCircle className="w-8 h-8 text-primary animate-pulse" />
                            </div>
                            <h3 className="text-xl font-black text-foreground mb-2">{t('live.end_performance')}</h3>
                            <p className="text-muted text-sm mb-6">{t('live.end_performance_desc')}</p>
                            <div className="flex flex-col gap-3">
                                <button
                                    onClick={async () => {
                                        const { downloadChatAsText } = await import('@/utils/chatDownload')
                                        downloadChatAsText(chatMessagesRef.current, performance.title)
                                        setShowEndModal(false)
                                        router.push('/singer/dashboard')
                                    }}
                                    className="w-full bg-primary hover:bg-primary/80 text-primary-foreground py-3 rounded-xl font-bold transition-all shadow-lg shadow-primary/20"
                                >
                                    {t('live.download_chat')}
                                </button>
                                <button
                                    onClick={() => {
                                        setShowEndModal(false)
                                        router.push('/singer/dashboard')
                                    }}
                                    className="w-full bg-foreground/5 hover:bg-foreground/10 text-foreground/70 py-3 rounded-xl font-bold transition-all"
                                >
                                    {t('live.skip')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <ConfirmationModal isOpen={confirmModal.isOpen} title={confirmModal.title} message={confirmModal.message} onConfirm={confirmModal.onConfirm} onCancel={() => setConfirmModal(p => ({ ...p, isOpen: false }))} />
        </div>
    )
}

function DeleteSongButton({ songId, onRemove }: { songId: string, onRemove: (id: string) => Promise<void> }) {
    const [confirming, setConfirming] = useState(false)
    const [_removing, setRemoving] = useState(false)
    useEffect(() => { if (!confirming) return; const t = setTimeout(() => setConfirming(false), 2000); return () => clearTimeout(t) }, [confirming])
    const handleClick = async () => { if (!confirming) { setConfirming(true); return }; setRemoving(true); await onRemove(songId); setRemoving(false); setConfirming(false) }
    return (
        <button onClick={handleClick} className={`p-1.5 rounded-lg transition text-[10px] font-bold flex items-center gap-1 ${confirming ? 'bg-red-600 text-white animate-pulse' : 'bg-surface-elevated text-muted-foreground hover:text-error border border-border'}`}>
            <Trash2 className="w-4 h-4" />
            {confirming && <span>?</span>}
        </button>
    )
}

export default function LivePerformancePage() {
    return (
        <Suspense fallback={<div className="h-screen bg-background text-foreground flex items-center justify-center">Loading...</div>}>
            <LivePerformanceContent />
        </Suspense>
    )
}
