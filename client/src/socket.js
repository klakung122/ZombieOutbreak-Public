import { io } from 'socket.io-client'

// ชี้ไปยัง BACKEND ของคุณ
const API_BASE = import.meta.env.VITE_API_BASE

export const socket = io(API_BASE, {
    transports: ['websocket'],
    withCredentials: true,
    autoConnect: true,
})

export function joinRoom(token) {
    const t = String(token || '').toUpperCase().trim()
    if (!t) return
    socket.emit('room:join', t)
}