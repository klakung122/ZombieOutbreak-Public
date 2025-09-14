import { io } from 'socket.io-client'
const API_BASE = import.meta.env.VITE_API_BASE

export const socket = io(API_BASE, {
    path: '/socket.io',
    transports: ['websocket', 'polling'], // เปิด fallback
    withCredentials: true, // ถ้าไม่ได้ใช้ cookie จะ false ก็ได้
    autoConnect: true,
})
