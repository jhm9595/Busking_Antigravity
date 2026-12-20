'use client'
import React, { useEffect, useState, useRef, useCallback, useSyncExternalStore } from 'react'
import io, { Socket } from 'socket.io-client'
import { Send, Music, MessageCircle, Plus, Heart, Tv, Trash2, UserX } from 'lucide-react'
import PixelAvatar, { AvatarConfig } from '@/components/audience/PixelAvatar'
import AvatarCreator from '@/components/audience/AvatarCreator'
import { useLanguage } from '@/contexts/LanguageContext'
import { getRealtimeServerUrl } from '@/lib/realtime-url'
import { getGuestKey } from '@/lib/guest-key'

interface Message {
    /** Assigned by the realtime server */
    id?: string
    /** Per-room id of the audience member who wrote it (server-assigned) */
    senderId?: string
    performanceId: string
    author: string
    message: string
    timestamp: string
    type: 'singer' | 'audience' | 'system' | 'donation'
    avatarConfig?: AvatarConfig | null
    amount?: number
    donorName?: string
    isRequest?: boolean
    isAlert?: boolean
    /** Machine-readable id of a system message, so it can be shown in the viewer's language */
    code?: string
    requestData?: {
        title: string
        artist?: string
        username: string
    }
}

interface ChatBoxProps {
    performanceId: string
    username: string
    userType: 'singer' | 'audience'
    controlToken?: string | null
    chatCapacity?: number
    avatarConfig?: AvatarConfig | null
    className?: string
    onSocketReady?: (socket: Socket) => void
    onAcceptRequest?: (title: string) => void
    onRejectRequest?: (title: string) => void
    onChatStatusChange?: (status: 'open' | 'closed') => void
    onViewingCountChange?: (count: number) => void
    onSongStatusUpdate?: () => void
    onMessagesChange?: (messages: Message[]) => void
    socket?: Socket | null
    // Sponsor props
    onSponsor?: (amount: number) => void
    onWatchAdSponsor?: () => void
    isSponsoring?: boolean
}

export default function ChatBox({ 
    performanceId, username, userType, controlToken, chatCapacity, avatarConfig, 
    onAcceptRequest, onRejectRequest, onChatStatusChange, 
    onViewingCountChange, onSongStatusUpdate, onMessagesChange, socket: externalSocket, className = '',
    onSponsor, onWatchAdSponsor, isSponsoring = false
}: ChatBoxProps) {
    const { t } = useLanguage()
    const [messages, setMessages] = useState<Message[]>([])
    const [currentMessage, setCurrentMessage] = useState('')
    const bottomRef = useRef<HTMLDivElement>(null)
    // Socket created by this component when the parent does not pass one in.
    // It is published once it has connected (it is not usable before that).
    const [internalSocket, setInternalSocket] = useState<Socket | null>(null)
    const socket = externalSocket ?? internalSocket
    // Connection state is owned by the socket, so read it straight from there
    const subscribeToConnection = useCallback((onChange: () => void) => {
        if (!socket) return () => { }
        socket.on('connect', onChange)
        socket.on('disconnect', onChange)
        return () => {
            socket.off('connect', onChange)
            socket.off('disconnect', onChange)
        }
    }, [socket])
    const isConnected = useSyncExternalStore(subscribeToConnection, () => socket?.connected ?? false, () => false)
    const [chatStatus, setChatStatus] = useState<'open' | 'closed'>('closed')
    const [showAvatarSetup, setShowAvatarSetup] = useState(false)
    const [isJoined, setIsJoined] = useState(userType === 'singer')
    const joinedRoomRef = useRef<string | null>(null) // To prevent duplicate join

    const [localUsername, setLocalUsername] = useState(username || '')
    const [localAvatarConfig, setLocalAvatarConfig] = useState<AvatarConfig | null>(avatarConfig || null)
    const [showSponsorMenu, setShowSponsorMenu] = useState(false)
    const [notice, setNotice] = useState<string | null>(null)
    const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const [isKicked, setIsKicked] = useState(false)

    const showNotice = useCallback((text: string, durationMs = 3000) => {
        setNotice(text)
        if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
        noticeTimerRef.current = setTimeout(() => setNotice(null), durationMs)
    }, [])
    useEffect(() => () => { if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current) }, [])
    
    const effectiveUsername = username || localUsername
    const effectiveAvatarConfig = avatarConfig || localAvatarConfig

    const formatTime = (ts: string) => {
        if (!ts) return ''
        const date = new Date(ts)
        return isNaN(date.getTime()) ? ts : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
    }

    // Initialize/Sync Socket
    useEffect(() => {
        let activeSocket: Socket | null = null

        if (externalSocket) {
            activeSocket = externalSocket
        } else if (isJoined) {
            const url = getRealtimeServerUrl()
            if (url) {
                activeSocket = io(url, { reconnectionAttempts: 5, reconnectionDelay: 2000 })
            }
        }

        if (!activeSocket) return

        const ownSocket = externalSocket ? null : activeSocket
        const handleConnect = () => {
            if (ownSocket) setInternalSocket(ownSocket)
        }
        const handleDisconnect = () => {
            joinedRoomRef.current = null
        }
        const handleChatStatus = (data: { status: 'open' | 'closed' }) => {
            setChatStatus(data.status)
            onChatStatusChange?.(data.status)
        }
        const handleReceiveMessage = (data: Message) => {
            setMessages(list => {
                const newList = [...list, data]
                onMessagesChange?.(newList)
                return newList
            })
            setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50)
        }
        const handleLoadHistory = (history: Message[]) => {
            setMessages(history)
            onMessagesChange?.(history)
            setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100)
        }
        const handleViewingCount = (data: { count: number }) => onViewingCountChange?.(data.count)
        const handleSongStatus = () => onSongStatusUpdate?.()
        const handleRejected = (data: { code?: string }) => {
            const key = data?.code === 'TOO_FAST' ? 'chat.rejected_too_fast'
                : data?.code === 'DUPLICATE' ? 'chat.rejected_duplicate'
                : data?.code === 'BANNED_WORD' ? 'chat.rejected_banned_word'
                : null
            if (key) showNotice(t(key))
        }
        const handleDeleted = (data: { messageId?: string }) => {
            if (!data?.messageId) return
            setMessages(list => {
                const newList = list.filter(m => m.id !== data.messageId)
                if (newList.length !== list.length) onMessagesChange?.(newList)
                return newList
            })
        }
        const handleKicked = () => {
            setIsKicked(true)
            if (userType === 'audience') setIsJoined(false)
            joinedRoomRef.current = null
            showNotice(t('chat.kicked_notice'), 8000)
        }

        activeSocket.on('connect', handleConnect)
        activeSocket.on('disconnect', handleDisconnect)
        activeSocket.on('chat_status', handleChatStatus)
        activeSocket.on('receive_message', handleReceiveMessage)
        activeSocket.on('load_history', handleLoadHistory)
        activeSocket.on('update_viewing_count', handleViewingCount)
        activeSocket.on('song_status_updated', handleSongStatus)
        activeSocket.on('message_rejected', handleRejected)
        activeSocket.on('message_deleted', handleDeleted)
        activeSocket.on('kicked', handleKicked)

        return () => {
            if (activeSocket) {
                activeSocket.off('connect', handleConnect)
                activeSocket.off('disconnect', handleDisconnect)
                activeSocket.off('chat_status', handleChatStatus)
                activeSocket.off('receive_message', handleReceiveMessage)
                activeSocket.off('load_history', handleLoadHistory)
                activeSocket.off('update_viewing_count', handleViewingCount)
                activeSocket.off('song_status_updated', handleSongStatus)
                activeSocket.off('message_rejected', handleRejected)
                activeSocket.off('message_deleted', handleDeleted)
                activeSocket.off('kicked', handleKicked)
                if (!externalSocket) activeSocket.disconnect()
            }
            joinedRoomRef.current = null
        }
    }, [isJoined, externalSocket, performanceId])

    // Unified Idempotent Room Join
    useEffect(() => {
        if (socket && isJoined && isConnected && !isKicked) {
            const joinKey = `${performanceId}:${effectiveUsername}:${controlToken ? 'owner' : 'audience'}`
            if (joinedRoomRef.current !== joinKey) {
                // Random per-browser id for audience members; the server keeps only its hash
                const guestKey = userType === 'audience' ? getGuestKey() : undefined
                socket.emit('join_room', {
                    performanceId, 
                    username: effectiveUsername, 
                    avatarConfig: effectiveAvatarConfig,
                    controlToken: controlToken || undefined,
                    guestKey
                })
                joinedRoomRef.current = joinKey
            }
        }
    }, [socket, isJoined, isConnected, isKicked, performanceId, effectiveUsername, effectiveAvatarConfig, controlToken, userType])

    const deleteMessage = (messageId: string) => {
        socket?.emit('delete_message', { performanceId, messageId, controlToken: controlToken || undefined })
    }

    const kickSender = (senderId: string) => {
        if (!window.confirm(t('chat.kick_confirm'))) return
        socket?.emit('kick_user', { performanceId, senderId, controlToken: controlToken || undefined })
    }

    const handleJoinClick = () => {
        if (isKicked) return
        if (!effectiveUsername || effectiveUsername === 'Guest') {
            setShowAvatarSetup(true)
        } else {
            setIsJoined(true)
        }
    }

    const sendMessage = () => {
        if (currentMessage.trim() && socket && isConnected) {
            const messageData = {
                performanceId,
                // author, role and timestamp are assigned by the server
                message: currentMessage
            }
            socket.emit('send_message', messageData)
            setCurrentMessage('')
        }
    }

    return (
        <div className={`flex flex-col border rounded-xl overflow-hidden ${className}`} style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
            <div className="p-3 border-b flex justify-between items-center shrink-0" style={{ backgroundColor: 'var(--color-surface-elevated)', borderColor: 'var(--color-border)' }}>
                <h3 className="font-bold text-sm" style={{ color: 'var(--color-text-primary)' }}>{t('chat.title')}</h3>
                {userType === 'audience' && isJoined && (
                    <button
                        onClick={() => { setIsJoined(false); joinedRoomRef.current = null }}
                        className="text-xs px-3 py-1 rounded-full transition-colors font-black uppercase italic"
                        style={{ backgroundColor: 'rgba(239, 68, 68, 0.2)', color: 'var(--color-error)' }}
                    >
                        {t('chat.leave')}
                    </button>
                )}
            </div>

            {!isJoined ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 min-h-[350px] text-center" style={{ backgroundColor: 'var(--color-surface)' }}>
                    <div className="w-16 h-16 rounded-full flex items-center justify-center mb-6 border" style={{ backgroundColor: 'var(--color-surface-overlay)', borderColor: 'var(--color-primary)', opacity: 0.1 }}>
                        <MessageCircle className="w-8 h-8" style={{ color: 'var(--color-primary)' }} />
                    </div>
                    <h4 className="font-black italic mb-2 tracking-tight uppercase" style={{ color: 'var(--color-text-primary)' }}>{t('chat.join_title')}</h4>
                    <p className="text-xs mb-8 max-w-[200px] font-bold leading-relaxed uppercase italic" style={{ color: 'var(--color-text-muted)' }}>{t('chat.join_desc')}</p>
                    {isKicked && (
                        <p role="alert" className="text-xs font-bold mb-4" style={{ color: 'var(--color-error)' }}>{t('chat.kicked_notice')}</p>
                    )}
                    <button
                        onClick={handleJoinClick}
                        disabled={isKicked}
                        className="font-black py-4 px-10 rounded-2xl shadow-xl transition-all hover:scale-[1.02] active:scale-95 text-xs uppercase tracking-widest italic"
                        style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-foreground)' }}
                    >
                        {t('chat.join_button')}
                    </button>
                </div>
            ) : (
                <>
                    <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-[350px] custom-scrollbar" style={{ backgroundColor: 'var(--color-surface)' }}>
                        {messages.map((msg, idx) => {
                            if (msg.type === 'donation') {
                                return (
                                    <div key={msg.id ?? idx} className="flex flex-col items-center my-4 animate-in zoom-in duration-500 w-full">
                                        <div className="bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 p-[1px] rounded-2xl shadow-[0_0_20px_rgba(245,158,11,0.2)] w-[95%]">
                                            <div className="rounded-[15px] p-4 flex flex-col items-center relative overflow-hidden" style={{ backgroundColor: 'var(--color-surface)' }}>
                                                <div className="flex items-center gap-2 mb-2 font-black italic text-[11px] uppercase tracking-[0.2em]" style={{ color: '#FCD34D' }}>
                                                    <span className="animate-bounce">💖</span> {t('chat.sponsorship_title')} <span className="animate-bounce">💖</span>
                                                </div>
                                                <p className="font-black text-center text-[13px] mb-1 leading-tight" style={{ color: 'var(--color-text-primary)' }}>
                                                    <span style={{ color: '#FCD34D' }} className="mr-1.5">{msg.donorName || msg.author}</span>
                                                    <span className="opacity-60">{t('chat.sponsored_by')}</span> 
                                                    <span className="font-mono ml-1.5" style={{ color: '#FCD34D' }}>{msg.amount?.toLocaleString()}P</span>
                                                </p>
                                            </div>
                                        </div>
                                        <span className="text-[8px] mt-1.5 font-black uppercase" style={{ color: 'var(--color-text-muted)' }}>{formatTime(msg.timestamp)}</span>
                                    </div>
                                )
                            }

                            if (msg.type === 'system' && msg.isRequest && msg.requestData) {
                                return (
                                    <div key={msg.id ?? idx} className="flex flex-col items-center my-2 w-full">
                                        <div className="border rounded-2xl p-4 w-[90%] text-center" style={{ backgroundColor: 'var(--color-surface-overlay)', borderColor: 'var(--color-primary)', opacity: 0.2 }}>
                                            <div className="text-[11px] font-black uppercase tracking-widest mb-2 italic" style={{ color: 'var(--color-primary)' }}>{t('chat.song_request_title')}</div>
                                            <p className="font-black text-sm mb-1 italic uppercase truncate" style={{ color: 'var(--color-text-primary)' }}>{msg.requestData.title}</p>
                                            <p className="text-xs font-bold italic mb-3" style={{ color: 'var(--color-text-muted)' }}>{t('chat.song_request_by').replace('{username}', msg.requestData.username)}</p>
                                            {userType === 'singer' && onAcceptRequest && (
                                                <button onClick={() => onAcceptRequest(msg.requestData!.title)} className="text-xs font-black px-4 py-2 rounded-xl uppercase italic shadow-lg" style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-foreground)' }}>{t('chat.accept_button')}</button>
                                            )}
                                        </div>
                                    </div>
                                )
                            }

                            const isMe = msg.author === effectiveUsername
                            const isSinger = msg.type === 'singer'
                            const isSystem = msg.type === 'system'

                            if (isSystem) {
                                return (
                                    <div key={msg.id ?? idx} className="flex justify-center my-2">
                                        <span className="border text-[11px] font-black px-3 py-1 rounded-full uppercase italic" style={{ backgroundColor: 'var(--color-surface-overlay)', borderColor: 'var(--color-border)', color: 'var(--color-text-muted)' }}>
                                            {msg.code === 'CHAT_OPENED' ? t('chat.opened_system') : msg.message}
                                        </span>
                                    </div>
                                )
                            }

                            return (
                                <div key={msg.id ?? idx} className={`flex ${isMe ? 'justify-end' : 'justify-start'} w-full gap-3`}>
                                    {!isMe && msg.avatarConfig && (
                                        <div className="shrink-0 self-start mt-1 w-9 h-9 flex items-center justify-center overflow-hidden rounded-xl border" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
                                            <PixelAvatar config={msg.avatarConfig} size={32} />
                                        </div>
                                    )}
                                    <div className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} max-w-[75%]`}>
                                        {!isMe && <span className="text-[11px] font-black mb-1 uppercase tracking-wider italic" style={{ color: 'var(--color-text-muted)' }}>{msg.author} {isSinger && '👑'}</span>}
                                        <div className={`rounded-2xl px-4 py-2.5 text-sm font-medium break-words shadow-sm ${
                                            isMe ? 'rounded-tr-none' : 
                                            isSinger ? 'rounded-tl-none' : 
                                            'rounded-tl-none'
                                        }`} style={{ 
                                            backgroundColor: isMe ? 'var(--color-primary)' : isSinger ? 'rgba(245, 158, 11, 0.1)' : 'var(--color-surface-elevated)', 
                                            color: isMe ? 'var(--color-primary-foreground)' : isSinger ? 'var(--color-text-primary)' : 'var(--color-text-primary)',
                                            borderColor: isSinger ? 'rgba(245, 158, 11, 0.2)' : 'var(--color-border)'
                                        }}>
                                            <p className="leading-relaxed">{msg.message}</p>
                                        </div>
                                        {userType === 'singer' && msg.type === 'audience' && msg.id && (
                                            <div className="flex gap-1 mt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => deleteMessage(msg.id!)}
                                                    aria-label={t('chat.delete_message')}
                                                    className="flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border hover:bg-foreground/10"
                                                    style={{ color: 'var(--color-text-muted)', borderColor: 'var(--color-border)' }}
                                                >
                                                    <Trash2 className="w-3 h-3" /> {t('chat.delete_message')}
                                                </button>
                                                {msg.senderId && (
                                                    <button
                                                        type="button"
                                                        onClick={() => kickSender(msg.senderId!)}
                                                        aria-label={t('chat.kick_user')}
                                                        className="flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border hover:bg-foreground/10"
                                                        style={{ color: 'var(--color-error)', borderColor: 'var(--color-border)' }}
                                                    >
                                                        <UserX className="w-3 h-3" /> {t('chat.kick_user')}
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                        <span className="text-[8px] mt-1 font-bold uppercase" style={{ color: 'var(--color-text-muted)' }}>{formatTime(msg.timestamp)}</span>
                                    </div>
                                    {isMe && msg.avatarConfig && (
                                        <div className="shrink-0 self-start mt-1 w-9 h-9 flex items-center justify-center overflow-hidden rounded-xl border" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-primary)' }}>
                                            <PixelAvatar config={msg.avatarConfig} size={32} />
                                        </div>
                                    )}
                                </div>
                            )
                        })}
                        <div ref={bottomRef} className="pb-[120px]" />
                    </div>

                    <div className="p-4 border-t pb-[120px] md:pb-4 relative" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
                        {notice && (
                            <p role="status" aria-live="polite" className="mb-2 text-xs font-bold px-3 py-2 rounded-xl border" style={{ color: 'var(--color-error)', borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-elevated)' }}>
                                {notice}
                            </p>
                        )}
                        <div className="flex gap-2 p-1.5 rounded-[20px] border transition-colors relative" style={{ backgroundColor: 'var(--color-surface-elevated)', borderColor: 'var(--color-border)' }}>
                            {/* Plus button for sponsor menu */}
                            {userType === 'audience' && onSponsor && onWatchAdSponsor && (
                                <div className="relative">
                                    <button
                                        onClick={() => setShowSponsorMenu(!showSponsorMenu)}
                                        className="p-2.5 rounded-2xl transition shadow-lg hover:bg-foreground/10"
                                        style={{ color: 'var(--color-text-muted)' }}
                                    >
                                        <Plus className="w-4 h-4" />
                                    </button>
                                    
                                    {/* Sponsor menu */}
                                    {showSponsorMenu && (
                                        <div className="absolute bottom-full left-0 mb-2 bg-background border border-border rounded-2xl shadow-2xl p-2 flex flex-col gap-2 min-w-[200px] z-50">
                                            <button
                                                onClick={() => { onSponsor(100); setShowSponsorMenu(false); }}
                                                disabled={isSponsoring || isSponsoring}
                                                className="flex items-center gap-2 px-4 py-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-warning font-black text-xs uppercase tracking-widest transition-all border border-amber-500/30 disabled:opacity-50"
                                            >
                                                <Heart className="w-4 h-4 fill-current" /> {t('live.sponsor_btn')} (100P)
                                            </button>
                                            <button
                                                onClick={() => { onWatchAdSponsor(); setShowSponsorMenu(false); }}
                                                disabled={isSponsoring}
                                                className="flex items-center gap-2 px-4 py-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-success font-black text-xs uppercase tracking-widest transition-all border border-emerald-500/30 disabled:opacity-50"
                                            >
                                                <Tv className="w-4 h-4 fill-current" /> {t('live.sponsor_ad_btn')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            
                            <input
                                type="text"
                                value={currentMessage}
                                onChange={(e) => setCurrentMessage(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && sendMessage()}
                                placeholder={chatStatus === 'closed' && userType === 'audience' ? t('chat.closed_placeholder') : t('chat.placeholder')}
                                disabled={(chatStatus === 'closed' && userType === 'audience') || !isConnected}
                                className="flex-1 bg-transparent px-3 py-2 text-base outline-none italic font-medium"
                                style={{ color: 'var(--color-text-primary)' }}
                            />
                            <button
                                onClick={sendMessage}
                                disabled={!currentMessage.trim() || (chatStatus === 'closed' && userType === 'audience') || !isConnected}
                                className="p-2.5 rounded-2xl transition shadow-lg"
                                style={{ 
                                    backgroundColor: 'var(--color-primary)', 
                                    color: 'var(--color-primary-foreground)',
                                    opacity: !currentMessage.trim() || (chatStatus === 'closed' && userType === 'audience') || !isConnected ? 0.3 : 1
                                }}
                            >
                                <Send className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                </>
            )}

            {showAvatarSetup && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-md p-4">
                    <AvatarCreator
                        onComplete={(name, config) => {
                            setLocalUsername(name)
                            setLocalAvatarConfig(config)
                            setShowAvatarSetup(false)
                            setIsJoined(true)
                        }}
                    />
                </div>
            )}
        </div>
    )
}
