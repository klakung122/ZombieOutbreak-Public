import { Server } from 'socket.io'
import pool from './db.js'
import { getCountdown } from './countdownManager.js'

export function initSocket(server, options = {}) {
    const io = new Server(server, {
        cors: options.cors || { origin: '*', credentials: true }
    })

    // เก็บไว้ใช้ทั่วแอป (เช่น startGameInternal)
    globalThis.appIo = io

    io.on('connection', (socket) => {
        // เข้าห้องตาม token
        socket.on('room:join', (raw) => {
            const token = String(raw || '').toUpperCase().trim()
            if (!token) return
            socket.join(token)
            socket.emit('room:joined', { token })
        })

        // ให้ client ขอ sync สถานะ countdown ปัจจุบัน
        socket.on('countdown:query', async (raw) => {
            const token = String(raw || '').toUpperCase().trim()
            if (!token) return
            const [g] = await pool.query('SELECT id FROM games WHERE name=? LIMIT 1', [token])
            if (!g.length) return
            const st = getCountdown(g[0].id)
            if (st?.endAt) {
                socket.emit('countdown:start', { token, endAt: st.endAt, ts: Date.now(), serverNow: Date.now() })
            } else {
                socket.emit('countdown:cancel', { token, ts: Date.now(), serverNow: Date.now() })
            }
        })

        // clock sync
        socket.on('time:ping', (t0) => {
            socket.emit('time:pong', { t0, serverNow: Date.now() })
        })
    })

    return io
}