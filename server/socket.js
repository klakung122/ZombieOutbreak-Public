// socket.js
import { Server } from 'socket.io'
import pool from './db.js'
import { getCountdown } from './countdownManager.js'

export function initSocket(server, options = {}) {
    const io = new Server(server, {
        cors: options.cors || { origin: '*', credentials: true },
    })

    // ให้ที่อื่นเรียกใช้งานได้ (เช่น startGameInternal)
    globalThis.appIo = io

    // ===== In-memory state ต่อห้อง =====
    // rooms[token] = { timer, roleCode, endAt }
    const rooms = new Map()
    const nowMs = () => Date.now()

    const setRoomState = (token, patch) => {
        const s = rooms.get(token) || {}
        const ns = { ...s, ...patch }
        rooms.set(token, ns)
        return ns
    }
    const clearRoomTimer = (token) => {
        const s = rooms.get(token)
        if (s?.timer) clearTimeout(s.timer)
        setRoomState(token, { timer: null })
    }

    // ====== Utilities (DB) ======
    async function getGameByToken(token) {
        const [rows] = await pool.query(
            'SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1',
            [token]
        )
        return rows[0] || null
    }

    // ✅ ตัวนี้ห้ามซ้ำ: JOIN roles เพื่อเอา role_code ที่ยังมีชีวิต
    async function getAliveRoleCodes(gameId) {
        const [rows] = await pool.query(
            `
      SELECT r.code AS role_code
      FROM game_players gp
      JOIN roles r ON r.id = gp.role_id
      WHERE gp.game_id=? AND gp.is_alive=1
      `,
            [gameId]
        )
        return new Set(rows.map((r) => String(r.role_code || '').toUpperCase()))
    }

    function buildOrder(day) {
        const base = ['POLICE', 'INSPECTOR', 'HUNTER', 'DOCTOR', 'ALPHA']
        return Number(day) === 1 ? base.filter((c) => c !== 'INSPECTOR' && c !== 'HUNTER') : base
    }

    function beginRole(token, roleCode, durationMs) {
        clearRoomTimer(token)
        const endAt = nowMs() + durationMs
        setRoomState(token, { roleCode, endAt })
        io.to(token).emit('role:begin', {
            token,
            roleCode,
            endAt,
            serverNow: nowMs(),
            ts: nowMs(),
        })
        return endAt
    }

    // ====== Night sequence (server-driven) ======
    async function runNightInternal(token) {
        const T = String(token).toUpperCase()
        clearRoomTimer(T)

        const g = await getGameByToken(T)
        if (!g || g.current_phase !== 'night') return

        // ✅ คงลำดับตายตัวของคืนนี้ (คืนแรกตัด INSPECTOR/HUNTER) – ไม่ filter ที่นี่
        const BASE_ORDER = buildOrder(g.current_day)

        const STEP_MS = 30_000
        let idx = 0

        const endNight = () => {
            clearRoomTimer(T)
            setRoomState(T, { roleCode: null, endAt: null })
            io.to(T).emit('night:sequence:done', { token: T, ts: nowMs() })
        }

        const step = async () => {
            const g2 = await getGameByToken(T)
            if (!g2 || g2.current_phase !== 'night') {
                clearRoomTimer(T)
                setRoomState(T, { roleCode: null, endAt: null })
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() })
                return
            }

            // ✅ เช็กบทที่ยังมีชีวิต แล้ว "เลื่อนไปบทถัดไป" จนกว่าจะเจอบทที่มีคนอยู่
            const freshAlive = await getAliveRoleCodes(g2.id)
            while (idx < BASE_ORDER.length && !freshAlive.has(BASE_ORDER[idx])) {
                idx++
            }
            if (idx >= BASE_ORDER.length) return endNight()

            const code = BASE_ORDER[idx]

            beginRole(T, code, STEP_MS)

            setRoomState(T, {
                timer: setTimeout(() => {
                    idx++
                    step().catch((e) => {
                        clearRoomTimer(T)
                        setRoomState(T, { roleCode: null, endAt: null })
                        io.to(T).emit('role:cancel', { token: T, ts: nowMs() })
                    })
                }, STEP_MS),
            })
        }

        // หน่วง 7 วิก่อนบทแรก
        setRoomState(T, {
            timer: setTimeout(() => {
                step().catch((e) => {
                    clearRoomTimer(T)
                    setRoomState(T, { roleCode: null, endAt: null })
                    io.to(T).emit('role:cancel', { token: T, ts: nowMs() })
                })
            }, 7000),
        })
    }


    // เปิดไว้ให้เรียกจากที่อื่น เช่น startGameInternal
    globalThis.runNight = async (_ioIgnored, token) => {
        await runNightInternal(token)
    }

    // ====== Socket handlers ======
    io.on('connection', (socket) => {
        // join room
        socket.on('room:join', (raw) => {
            const token = String(raw || '').toUpperCase().trim()
            if (!token) return
            socket.join(token)
            socket.emit('room:joined', { token })
        })

        // countdown (ของเดิม)
        socket.on('countdown:query', async (raw) => {
            const token = String(raw || '').toUpperCase().trim()
            if (!token) return
            const [g] = await pool.query('SELECT id FROM games WHERE name=? LIMIT 1', [token])
            if (!g.length) return
            const st = getCountdown(g[0].id)
            if (st?.endAt) {
                socket.emit('countdown:start', {
                    token,
                    endAt: st.endAt,
                    ts: nowMs(),
                    serverNow: nowMs(),
                })
            } else {
                socket.emit('countdown:cancel', { token, ts: nowMs(), serverNow: nowMs() })
            }
        })

        // clock sync (ของเดิม)
        socket.on('time:ping', (t0) => {
            socket.emit('time:pong', { t0, serverNow: nowMs() })
        })

        // role status query (ให้ client ต่อเวลาได้)
        socket.on('role:query', (raw) => {
            const T = String(raw || '').toUpperCase().trim()
            if (!T) return
            const s = rooms.get(T)
            if (s?.roleCode && s?.endAt) {
                socket.emit('role:begin', {
                    token: T,
                    roleCode: s.roleCode,
                    endAt: s.endAt,
                    serverNow: nowMs(),
                    ts: nowMs(),
                })
            } else {
                socket.emit('role:none', { token: T, serverNow: nowMs(), ts: nowMs() })
            }
        })

        // manual control (ถ้าต้องใช้)
        socket.on('night:start', async ({ token }) => {
            const T = String(token || '').toUpperCase().trim()
            if (!T) return
            await runNightInternal(T)
        })
        socket.on('night:cancel', ({ token }) => {
            const T = String(token || '').toUpperCase().trim()
            if (!T) return
            clearRoomTimer(T)
            setRoomState(T, { roleCode: null, endAt: null })
            io.to(T).emit('role:cancel', { token: T, ts: nowMs() })
        })
    })

    return io
}