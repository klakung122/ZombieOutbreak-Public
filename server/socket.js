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

    // ===== ปิดคืน -> เปิดกลางวัน (วันเดิม) =====
    async function endNightStartDay(token) {
        const T = String(token).toUpperCase()
        const conn = await pool.getConnection()
        try {
            await conn.beginTransaction()

            const [[g]] = await conn.query(
                'SELECT id, current_day FROM games WHERE name=? LIMIT 1',
                [T]
            )
            if (!g) { await conn.rollback(); return }
            const gameId = g.id
            const dayNum = Number(g.current_day || 1)

            // ปิดคืน (แถวคืนนี้)
            await conn.query(
                `UPDATE phases
         SET ended_at = NOW()
       WHERE game_id=? AND day_number=? AND phase='night' AND ended_at IS NULL`,
                [gameId, dayNum]
            )

            // เปิดกลางวัน (วันเดิม)
            await conn.query(
                `INSERT INTO phases (game_id, day_number, phase, started_at)
         VALUES (?, ?, 'day', NOW())
       ON DUPLICATE KEY UPDATE
         started_at = COALESCE(started_at, VALUES(started_at)),
         ended_at   = NULL`,
                [gameId, dayNum]
            )

            // flip phase ปัจจุบัน
            await conn.query(`UPDATE games SET current_phase='day' WHERE id=?`, [gameId])

            await conn.commit()

            // broadcast เปลี่ยนเฟส + โอเวอร์เลย์
            const ts = Date.now()
            io.to(T).emit('phase:started', {
                token: T,
                gameId,
                dayNumber: dayNum,
                phase: 'day',
                startedAt: new Date().toISOString(),
                ts
            })
            io.to(T).emit('day:wake', { token: T, ts })
        } catch (e) {
            try { await conn.rollback() } catch { }
            console.error('endNightStartDay error:', e)
        } finally {
            conn.release()
        }
    }

    // ===== Night sequence (server-driven) =====
    async function runNightInternal(token) {
        const T = String(token).toUpperCase()
        clearRoomTimer(T)

        const g = await getGameByToken(T)
        if (!g || g.current_phase !== 'night') return

        // ลำดับตายตัวของคืนนี้ (คืนแรกตัด INSPECTOR/HUNTER)
        const BASE_ORDER = buildOrder(g.current_day) // ['POLICE','DOCTOR','ZOMBIE'] ในคืนแรก

        // รองรับ alias (เช่น ZOMBIE กลุ่มนี้มีโค้ดจริงเป็น ALPHA)
        const ALIASES = {
            POLICE: ['POLICE'],
            INSPECTOR: ['INSPECTOR'],
            HUNTER: ['HUNTER'],
            DOCTOR: ['DOCTOR'],
            ZOMBIE: ['ZOMBIE', 'ALPHA', 'ALPHA_ZOMBIE'],
        }
        const hasAny = (group, aliveSet) => (ALIASES[group] || [group]).some(c => aliveSet.has(c))
        const pickOne = (group, aliveSet) => (ALIASES[group] || [group]).find(c => aliveSet.has(c)) || null

        const STEP_MS = 30_000
        let idx = 0

        // ✅ จบคืน: เคลียร์ state แล้ว flip เป็น day
        const endNight = async () => {
            clearRoomTimer(T)
            setRoomState(T, { roleCode: null, endAt: null })
            // (จะ emit night:sequence:done ด้วยก็ได้ ถ้าคลไคลเอนต์ยังฟังอยู่)
            // io.to(T).emit('night:sequence:done', { token: T, ts: nowMs() })
            await endNightStartDay(T) // <-- สำคัญ: เปลี่ยนเฟสเป็น day + emit "ทุกคนลืมตา"
        }

        const step = async () => {
            const g2 = await getGameByToken(T)
            if (!g2 || g2.current_phase !== 'night') {
                clearRoomTimer(T)
                setRoomState(T, { roleCode: null, endAt: null })
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() })
                return
            }

            // ข้ามบทที่ไม่มีคนมีชีวิตในกลุ่มนั้น
            const freshAlive = await getAliveRoleCodes(g2.id) // Set ของ role_code ยังมีชีวิต (เช่น POLICE, DOCTOR, ALPHA)
            while (idx < BASE_ORDER.length && !hasAny(BASE_ORDER[idx], freshAlive)) {
                idx++
            }
            if (idx >= BASE_ORDER.length) {
                await endNight()
                return
            }

            const group = BASE_ORDER[idx]
            const codeToCall = pickOne(group, freshAlive) // โค้ดจริงที่จะ emit (เช่น 'ALPHA')
            beginRole(T, codeToCall, STEP_MS)

            setRoomState(T, {
                timer: setTimeout(() => {
                    idx++
                    step().catch((e) => {
                        clearRoomTimer(T)
                        setRoomState(T, { roleCode: null, endAt: null })
                        io.to(T).emit('role:cancel', { token: T, ts: nowMs() })
                        console.error('night step error:', e)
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
                    console.error('night start error:', e)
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
        socket.on('player:identify', async ({ token, playerId }) => {
            const T = String(token || '').toUpperCase().trim()
            if (!T || !Number.isInteger(playerId)) return

            // ตรวจใน DB ว่าผู้เล่นอยู่ในเกมนี้จริง
            const [[row]] = await pool.query(`
      SELECT gp.id, r.code AS role_code
      FROM game_players gp
      JOIN games g ON g.id=gp.game_id
      LEFT JOIN roles r ON r.id=gp.role_id
      WHERE gp.id=? AND g.name=? LIMIT 1
    `, [playerId, T])
            if (!row) return

            // เข้าห้อง per-role (รองรับหลายคน)
            const role = String(row.role_code || '').toUpperCase()
            socket.join(`${T}:role:${role}`)
            // ถ้าจะรองรับ alias ให้ join ห้อง alias ด้วยก็ได้ เช่น
            if (role === 'ALPHA' || role === 'ALPHA_ZOMBIE') socket.join(`${T}:role:ZOMBIE`)
        })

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