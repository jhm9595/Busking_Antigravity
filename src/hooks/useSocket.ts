'use client'

import { useEffect, useState, useCallback, useRef, useSyncExternalStore } from 'react'
import { io, Socket } from 'socket.io-client'

type SocketStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

interface UseSocketOptions {
    url?: string
    autoConnect?: boolean
    reconnectionAttempts?: number
    reconnectionDelay?: number
    transports?: ('websocket' | 'polling')[]
}

interface UseSocketReturn {
    socket: Socket | null
    status: SocketStatus
    emit: (event: string, data?: unknown) => void
    on: (event: string, callback: (...args: unknown[]) => void) => void
    off: (event: string, callback?: (...args: unknown[]) => void) => void
    connect: () => void
    disconnect: () => void
}

interface SocketState {
    socket: Socket | null
    status: SocketStatus
}

const INITIAL_SOCKET_STATE: SocketState = { socket: null, status: 'disconnected' }

// The connection is an external system; this tiny store lets it publish its
// state so React can read it with useSyncExternalStore.
function createSocketStore() {
    let state = INITIAL_SOCKET_STATE
    const listeners = new Set<() => void>()
    return {
        get: () => state,
        set: (patch: Partial<SocketState>) => {
            state = { ...state, ...patch }
            listeners.forEach((listener) => listener())
        },
        subscribe: (listener: () => void) => {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
    }
}

const getServerSocketState = () => INITIAL_SOCKET_STATE

export function useSocket(options: UseSocketOptions = {}): UseSocketReturn {
    const {
        url,
        autoConnect = true,
        reconnectionAttempts = 5,
        reconnectionDelay = 3000,
        transports = ['websocket', 'polling'],
    } = options

    const [store] = useState(createSocketStore)
    const { socket, status } = useSyncExternalStore(store.subscribe, store.get, getServerSocketState)
    const socketRef = useRef<Socket | null>(null)

    const connect = useCallback(() => {
        if (!url || socketRef.current?.connected) return

        const newSocket = io(url, {
            reconnectionAttempts,
            reconnectionDelay,
            transports,
        })

        newSocket.on('connect', () => {
            store.set({ status: 'connected' })
        })

        newSocket.on('disconnect', () => {
            store.set({ status: 'disconnected' })
        })

        newSocket.on('connect_error', () => {
            store.set({ status: 'error' })
        })

        socketRef.current = newSocket
        store.set({ socket: newSocket, status: 'connecting' })
    }, [url, reconnectionAttempts, reconnectionDelay, transports, store])

    const disconnect = useCallback(() => {
        if (socketRef.current) {
            socketRef.current.disconnect()
            socketRef.current = null
            store.set({ socket: null, status: 'disconnected' })
        }
    }, [store])

    const emit = useCallback((event: string, data?: unknown) => {
        if (socketRef.current?.connected) {
            socketRef.current.emit(event, data)
        }
    }, [])

    const on = useCallback((event: string, callback: (...args: unknown[]) => void) => {
        if (socketRef.current) {
            socketRef.current.on(event, callback)
        }
    }, [])

    const off = useCallback((event: string, callback?: (...args: unknown[]) => void) => {
        if (socketRef.current) {
            if (callback) {
                socketRef.current.off(event, callback)
            } else {
                socketRef.current.off(event)
            }
        }
    }, [])

    useEffect(() => {
        if (autoConnect && url) {
            connect()
        }

        return () => {
            if (socketRef.current) {
                socketRef.current.disconnect()
                socketRef.current = null
            }
        }
    }, [url, autoConnect, connect])

    return {
        socket,
        status,
        emit,
        on,
        off,
        connect,
        disconnect,
    }
}

// Simplified hook for joining a room
interface UseSocketRoomOptions extends UseSocketOptions {
    performanceId?: string
    username?: string
    /** Signed owner token; the server derives the role from it */
    controlToken?: string
}

export function useSocketRoom(options: UseSocketRoomOptions = {}) {
    const { performanceId, username, controlToken, ...socketOptions } = options
    const result = useSocket(socketOptions)

    const joinRoom = useCallback(() => {
        if (!result.socket?.connected || !performanceId) return

        result.emit('join_room', {
            performanceId,
            username: username || 'Guest',
            controlToken,
        })
    }, [result, performanceId, username, controlToken])

    return {
        ...result,
        joinRoom,
    }
}
