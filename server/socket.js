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

    const STEP_MS = 30_000;              // ระยะเวลาทำงานของบท (30 วิ)
    const START_DELAY_MS = 7_000;        // หน่วงก่อนเริ่มคืน
    const BETWEEN_ROLE_MS = 5_000;       // ดีเลย์ระหว่างบท
    const INSPECTOR_EXTRA_DELAY_MS = 5_000;

    const setRoomState = (token, patch) => {
        const s = rooms.get(token) || {};
        const ns = { ...s, ...patch };
        rooms.set(token, ns);
        return ns;
    };
    const clearRoomTimer = (token) => {
        const s = rooms.get(token);
        if (s?.timer) clearTimeout(s.timer);
        setRoomState(token, { timer: null });
    };

    function advanceNow(T, expectCode) {
        const s = rooms.get(T)
        if (!s) return
        if (expectCode && String(s.roleCode).toUpperCase() !== String(expectCode).toUpperCase()) {
            return // ป้องกันข้ามผิดบท
        }
        clearRoomTimer(T)
        setRoomState(T, { idx: (s.idx || 0) + 1 })
        if (typeof s.step === 'function') {
            s.step().catch(() => {
                clearRoomTimer(T)
                setRoomState(T, { roleCode: null, endAt: null })
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() })
            })
        }
    }

    // ====== Utilities (DB) ======
    async function getGameByToken(token) {
        const [rows] = await pool.query(
            'SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1',
            [token]
        );
        return rows[0] || null;
    }

    function getActionTypeFromRole(roleCode) {
        switch (String(roleCode).toUpperCase()) {
            case 'POLICE': return 'JAIL';
            case 'INSPECTOR': return 'INSPECT';
            case 'HUNTER': return 'SHOOT';
            case 'DOCTOR': return 'PROTECT';
            case 'ALPHA': return 'BITE';
            default: return null;
        }
    }

    async function getNightPhaseId(conn, gameId, dayNum) {
        const [[ph]] = await conn.query(
            `SELECT id FROM phases
     WHERE game_id=? AND day_number=? AND phase='night'
     ORDER BY id DESC LIMIT 1`,
            [gameId, dayNum]
        );
        return ph?.id || null;
    }

    async function countAliveActorsForRole(conn, gameId, roleCode) {
        const [[r]] = await conn.query(
            `SELECT COUNT(*) AS c
       FROM game_players gp
       JOIN roles r ON r.id = gp.role_id
      WHERE gp.game_id=? AND gp.is_alive=1 AND UPPER(r.code)=UPPER(?)`,
            [gameId, String(roleCode || '').toUpperCase()]
        )
        return Number(r?.c || 0)
    }

    async function countActionsThisNight(conn, gameId, phaseId, roleCode) {
        const type = getActionTypeFromRole(roleCode);
        if (!type) return 0;
        const [[r]] = await conn.query(
            `SELECT COUNT(*) AS c
       FROM actions
      WHERE game_id=? AND phase_id=? AND action_type=?`,
            [gameId, phaseId, type]
        );
        return Number(r?.c || 0);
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
        const base = ['POLICE', 'INSPECTOR', 'HUNTER', 'DOCTOR', 'ALPHA'];
        return Number(day) === 1 ? base.filter(c => c !== 'INSPECTOR' && c !== 'HUNTER') : base;
    }

    function beginRole(token, roleCode, durationMs) {
        clearRoomTimer(token);
        const endAt = nowMs() + durationMs;
        setRoomState(token, { roleCode, endAt });
        io.to(token).emit('role:begin', { token, roleCode, endAt, serverNow: nowMs(), ts: nowMs() });
        return endAt;
    }

    async function internalAdvance(token) {
        const T = String(token).toUpperCase();
        const s = rooms.get(T) || {};
        let { idx = 0, plan = [] } = s;

        const g = await getGameByToken(T);
        if (!g || g.current_phase !== 'night') {
            clearRoomTimer(T);
            setRoomState(T, { roleCode: null, endAt: null });
            io.to(T).emit('role:cancel', { token: T, ts: nowMs() });
            return;
        }

        // ข้ามบทที่ “ไม่มีคนมีชีวิตอยู่” ตอนนี้
        const [freshRows] = await pool.query(
            `SELECT UPPER(r.code) AS code
       FROM game_players gp JOIN roles r ON r.id=gp.role_id
      WHERE gp.game_id=? AND gp.is_alive=1`,
            [g.id]
        );
        const aliveSet = new Set(freshRows.map(r => r.code));

        while (idx < plan.length && !aliveSet.has(String(plan[idx]).toUpperCase())) {
            idx++;
        }

        if (idx >= plan.length) {
            // จบลำดับคืนนี้
            clearRoomTimer(T);
            setRoomState(T, { roleCode: null, endAt: null, plan: null, idx: 0 });
            io.to(T).emit('night:sequence:done', { token: T, ts: nowMs() });

            // ไปกลางวันทันที
            if (typeof endNightStartDay === 'function') {
                await endNightStartDay(T);
            }
            return;
        }

        // เริ่มบท idx ปัจจุบัน
        const code = String(plan[idx]).toUpperCase();
        setRoomState(T, { idx }); // sync idx
        beginRole(T, code, STEP_MS);

        // ตั้งเวลา default: หมดเวลา + เว้นช่วง 5 วิ ค่อยไปบทถัดไป
        clearRoomTimer(T);
        const timer = setTimeout(() => {
            io.to(T).emit('role:audio', { token: T, roleCode: code, type: 'sleep', ts: nowMs() })

            const s2 = rooms.get(T) || {};
            setRoomState(T, { timer: null, roleCode: s2.roleCode, endAt: s2.endAt, plan: s2.plan, idx: idx + 1 });
            internalAdvance(T).catch(() => {
                clearRoomTimer(T);
                setRoomState(T, { roleCode: null, endAt: null });
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() });
            });
        }, STEP_MS + BETWEEN_ROLE_MS);
        setRoomState(T, { timer });
    }

    async function queueAdvanceAfterDelay(token, extraDelayMs = 0) {
        const T = String(token).toUpperCase();
        clearRoomTimer(T);
        const s = rooms.get(T) || {};
        if (s.roleCode) {
            io.to(T).emit('role:audio', { token: T, roleCode: s.roleCode, type: 'sleep', ts: nowMs() })
        }
        const timer = setTimeout(() => {
            const s2 = rooms.get(T) || {};
            // ขยับ idx + ไปต่อ
            setRoomState(T, { timer: null, idx: (s2.idx ?? 0) + 1 });
            internalAdvance(T).catch(() => {
                clearRoomTimer(T);
                setRoomState(T, { roleCode: null, endAt: null });
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() });
            });
        }, BETWEEN_ROLE_MS + (extraDelayMs || 0));
        setRoomState(T, { timer });
    }

    globalThis.tryAdvanceAfterAction = async ({ token, roleCode }) => {
        const T = String(token || '').toUpperCase();
        const s = rooms.get(T);
        if (!s || String(s.roleCode).toUpperCase() !== String(roleCode).toUpperCase()) {
            return; // ไม่ใช่บทที่กำลังทำงานอยู่
        }

        const g = await getGameByToken(T);
        if (!g || g.current_phase !== 'night') return;

        const conn = await pool.getConnection();
        try {
            const dayNum = Number(g.current_day || 1);
            const phaseId = await getNightPhaseId(conn, g.id, dayNum);
            if (!phaseId) return;

            const alive = await countAliveActorsForRole(conn, g.id, roleCode);
            const acted = await countActionsThisNight(conn, g.id, phaseId, roleCode);

            // ถ้าบทนี้มี 0 คนอยู่ ก็ถือว่าพร้อมไปต่อทันที
            const ready = (alive === 0) || (acted >= alive && alive > 0);
            if (!ready) return;

            // 🧠 เว้นช่วง 5 วิ ทุกบท
            // 🔎 ถ้า Inspector กดยืนยันแล้ว → เพิ่มอีก 5 วิ
            const extra = (String(roleCode).toUpperCase() === 'INSPECTOR') ? INSPECTOR_EXTRA_DELAY_MS : 0;

            await queueAdvanceAfterDelay(T, extra);
        } finally {
            conn.release();
        }
    };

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
        const T = String(token).toUpperCase();
        clearRoomTimer(T);

        const g = await getGameByToken(T);
        if (!g || g.current_phase !== 'night') return;

        const plan = buildOrder(g.current_day);           // เก็บไว้ทั้งคืน
        setRoomState(T, { plan, idx: 0, roleCode: null, endAt: null });

        // หน่วงก่อนเริ่มบทแรก
        const t = setTimeout(() => {
            internalAdvance(T).catch(() => {
                clearRoomTimer(T);
                setRoomState(T, { roleCode: null, endAt: null });
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() });
            });
        }, START_DELAY_MS);
        setRoomState(T, { timer: t });
    }

    // ให้เรียกจากที่อื่นได้ (startGameInternal)
    globalThis.runNight = async (_ioIgnored, token) => {
        await runNightInternal(token);
    };

    // ====== Socket handlers ======
    io.on('connection', (socket) => {
        socket.on('role:advance', async ({ token, roleCode }) => {
            try {
                await globalThis.tryAdvanceAfterAction({ token, roleCode });
            } catch (e) {
                console.error('role:advance error', e);
            }
        });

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