// socket.js
import { Server } from 'socket.io'
import pool from './db.js'
import { getCountdown } from './countdownManager.js'

export function initSocket(server, options = {}) {
    const ORIGIN = options?.cors?.origin || '*'

    const io = new Server(server, {
        // สำคัญ: ให้ path ตรงกับ proxy/client
        path: options.path || '/socket.io',
        // เปิด fallback ไว้ก่อน เวลา proxy/เครือข่ายงอแง
        transports: options.transports || ['websocket', 'polling'],
        cors: {
            origin: ORIGIN,           // อย่าใช้ * ถ้ามี credentials
            credentials: true,
            methods: ['GET', 'POST'],
        },
    })

    io.engine.on('connection_error', (err) => {
        console.error('WS conn error:', err.code, err.message, {
            reqOrigin: err.context?.request?.headers?.origin,
        })
    })

    // ให้ที่อื่นเรียกใช้งานได้ (เช่น startGameInternal)
    globalThis.appIo = io

    // ===== In-memory state ต่อห้อง =====
    // rooms[token] = { timer, roleCode, endAt }
    const rooms = new Map()
    const nowMs = () => Date.now()

    const STEP_MS = 20_000;              // ระยะเวลาทำงานของบท (30 วิ)
    const START_DELAY_MS = 7_000;        // หน่วงก่อนเริ่มคืน
    const BETWEEN_ROLE_MS = 5_000;       // ดีเลย์ระหว่างบท
    const INSPECTOR_EXTRA_DELAY_MS = 5_000;
    const DAY_MS = 180_000  // 3 นาที

    function setRoomState(token, patch) {
        const s = rooms.get(token) || {}
        const ns = { ...s, ...patch }
        rooms.set(token, ns)
        return ns
    }

    function clearDayTimer(token) {
        const s = rooms.get(token)
        if (s?.dayTimer) clearTimeout(s.dayTimer)
        setRoomState(token, { dayTimer: null })
    }

    const clearRoomTimer = (token) => {
        const s = rooms.get(token)
        if (s?.timer) clearTimeout(s.timer)
        setRoomState(token, { timer: null })
    }

    // คืนแรกของวันปัจจุบัน current_day
    function baseOrderForDay(day) {
        if (Number(day) === 1) return ['POLICE', 'DOCTOR', 'ALPHA']
        return ['POLICE', 'INSPECTOR', 'HUNTER', 'DOCTOR', 'ALPHA']
    }

    // เซ็ต role codes ที่ยังมีชีวิต (อิงตาราง roles)
    async function getAliveRoleCodesSet(conn, gameId) {
        const [rows] = await conn.query(`
    SELECT UPPER(r.code) AS code
    FROM game_players gp
    JOIN roles r ON r.id = gp.role_id
    WHERE gp.game_id=? AND gp.is_alive=1
  `, [gameId])
        return new Set(rows.map(r => r.code))
    }

    // กระสุนรวมของ Hunter ที่ยังมีชีวิต
    async function getHunterBulletsSum(conn, gameId) {
        const [[row]] = await conn.query(`
    SELECT COALESCE(SUM(gp.bullets_remaining),0) AS bullets
    FROM game_players gp
    JOIN roles r ON r.id = gp.role_id
    WHERE gp.game_id=? AND gp.is_alive=1 AND UPPER(r.code)='HUNTER'
  `, [gameId])
        return Number(row?.bullets || 0)
    }

    // คืนก่อนหน้า (day-1, night) — เอา "บท" ของเป้าที่ถูกขังล่าสุดในคืนนั้น
    async function getPrevNightJailedTargetRole(conn, gameId, dayNum) {
        if (dayNum <= 1) return null
        // หา phase ของคืนก่อนหน้า
        const [[ph]] = await conn.query(`
    SELECT id FROM phases
     WHERE game_id=? AND day_number=? AND phase='night'
     ORDER BY id DESC LIMIT 1
  `, [gameId, dayNum - 1])
        if (!ph) return null

        // หาการขังในคืนนั้น (ล่าสุด)
        const [[a]] = await conn.query(`
    SELECT gp.role_id, UPPER(r.code) AS role_code
    FROM actions ac
    JOIN game_players gp ON gp.id = ac.target_player_id
    JOIN roles r ON r.id = gp.role_id
    WHERE ac.game_id=? AND ac.phase_id=? AND ac.action_type='JAIL'
    ORDER BY ac.created_at DESC LIMIT 1
  `, [gameId, ph.id])
        return a?.role_code || null
    }

    // สร้างแผนบทสำหรับคืนนี้ โดยคัดกรองตามกฎด้านบน
    async function buildNightPlanForGame(gameId, currentDay) {
        const conn = await pool.getConnection()
        try {
            const base = baseOrderForDay(currentDay)
            const aliveSet = await getAliveRoleCodesSet(conn, gameId)
            let plan = base.filter(code => aliveSet.has(code))             // ตัดบทที่ไม่มีคนมีชีวิต

            // Hunter: ไม่มีลูกปืน -> ข้าม
            if (plan.includes('HUNTER')) {
                const bullets = await getHunterBulletsSum(conn, gameId)
                if (bullets <= 0) {
                    plan = plan.filter(c => c !== 'HUNTER')
                }
            }

            // คนถูกขังเมื่อคืน -> ข้าม "บทนั้น" ในคืนนี้ (เวอร์ชันง่าย: ข้ามทั้งบท)
            // ถ้าต้องการข้ามเฉพาะตัวผู้เล่น ให้ “ไม่” ตัดบทที่นี่ แล้วไป filter ที่ layer action แทน
            if (Number(currentDay) > 1) {
                const jailedRoleLastNight = await getPrevNightJailedTargetRole(conn, gameId, currentDay)
                if (jailedRoleLastNight) {
                    // ข้ามเฉพาะบทที่มีความสามารถกลางคืน (ทั้ง 5 บทนี้)
                    const nightAbility = new Set(['POLICE', 'INSPECTOR', 'HUNTER', 'DOCTOR', 'ALPHA'])
                    if (nightAbility.has(jailedRoleLastNight)) {
                        plan = plan.filter(code => code !== jailedRoleLastNight)
                    }
                }
            }

            return plan
        } finally {
            conn.release()
        }
    }


    // นับซอมบี้ที่ยังมีชีวิต
    async function getZombieAliveCount(conn, gameId) {
        const [[row]] = await conn.query(`
    SELECT COUNT(*) AS c
    FROM game_players gp
    JOIN roles r ON r.id = gp.role_id
    WHERE gp.game_id=? AND gp.is_alive=1 AND r.is_zombie=1
  `, [gameId])
        return Number(row?.c || 0)
    }

    // map จำนวนซอมบี้ -> โอกาสติดเชื้อ (%)
    function chanceFromZombieCount(z) {
        if (z <= 1) return 100
        if (z === 2) return 80
        if (z === 3) return 60
        if (z === 4) return 40
        return 20 // 5+
    }

    // role id ของ INFECTED
    async function getRoleIdByCode(conn, code) {
        const [[r]] = await conn.query(`SELECT id FROM roles WHERE UPPER(code)=UPPER(?) LIMIT 1`, [code])
        return r?.id || null
    }

    // คืนนี้ของวันปัจจุบัน
    async function getThisNightPhaseId(conn, gameId, dayNum) {
        const [[ph]] = await conn.query(`
    SELECT id FROM phases
     WHERE game_id=? AND day_number=? AND phase='night'
     ORDER BY id DESC LIMIT 1
  `, [gameId, dayNum])
        return ph?.id || null
    }

    // มี PROTECT ใส่ target ในคืนนี้ไหม
    async function isProtectedThisNight(conn, gameId, phaseId, targetId) {
        const [[r]] = await conn.query(`
    SELECT COUNT(*) AS c
    FROM actions
    WHERE game_id=? AND phase_id=? AND action_type='PROTECT' AND target_player_id=?
  `, [gameId, phaseId, targetId])
        return Number(r?.c || 0) > 0
    }

    // เป้าคือ Doctor หรือเปล่า (Doctor มีภูมิคุ้มกัน)
    async function isTargetDoctor(conn, targetId) {
        const [[r]] = await conn.query(`
    SELECT r.is_immune_infection AS immune
    FROM game_players gp
    JOIN roles r ON r.id = gp.role_id
    WHERE gp.id=? LIMIT 1
  `, [targetId])
        return Number(r?.immune || 0) === 1
    }

    async function resolveNight(token) {
        const T = String(token).toUpperCase()
        const conn = await pool.getConnection()
        let summary = { infected: false, dead: false }

        try {
            await conn.beginTransaction()

            const [[g]] = await conn.query(`
      SELECT id, current_day, infection_mode_id, infection_percent, mode_id
      FROM games WHERE name=? LIMIT 1
    `, [T])
            if (!g) { await conn.rollback(); return summary }

            const gameId = g.id
            const dayNum = Number(g.current_day || 1)

            const phaseId = await getThisNightPhaseId(conn, gameId, dayNum)
            if (!phaseId) { await conn.rollback(); return summary }

            // 1) หักกระสุน
            await conn.query(`
      UPDATE game_players gp
      JOIN (
        SELECT DISTINCT a.actor_player_id AS id
        FROM actions a
        WHERE a.game_id=? AND a.phase_id=? AND a.action_type='SHOOT'
      ) shooter ON shooter.id = gp.id
      SET gp.bullets_remaining = GREATEST(COALESCE(gp.bullets_remaining,0) - 1, 0)
    `, [gameId, phaseId])

            // 2) ยิง -> ตาย
            const [killRes] = await conn.query(`
      UPDATE game_players gp
      JOIN (
        SELECT DISTINCT a.target_player_id AS id
        FROM actions a
        WHERE a.game_id=? AND a.phase_id=? AND a.action_type='SHOOT'
          AND a.target_player_id IS NOT NULL
      ) tgt ON tgt.id = gp.id
      SET gp.is_alive = 0
      WHERE gp.game_id=? AND gp.is_alive=1
    `, [gameId, phaseId, gameId])
            let deadAny = killRes.affectedRows > 0

            const [killedRows] = await conn.query(`
      SELECT DISTINCT a.target_player_id AS id
      FROM actions a
      WHERE a.game_id=? AND a.phase_id=? AND a.action_type='SHOOT'
        AND a.target_player_id IS NOT NULL
    `, [gameId, phaseId])
            const killed = new Set(killedRows.map(r => Number(r.id)))

            await conn.query(`
      INSERT INTO action_results (action_id, result, notes)
      SELECT a.id, 'SUCCESS', 'shot by hunter'
      FROM actions a
      WHERE a.game_id=? AND a.phase_id=? AND a.action_type='SHOOT'
        AND a.target_player_id IS NOT NULL
      ON DUPLICATE KEY UPDATE result='SUCCESS', notes='shot by hunter'
    `, [gameId, phaseId])

            await conn.query(`
      INSERT INTO action_results (action_id, result, notes)
      SELECT a.id, 'FAIL', 'no target'
      FROM actions a
      LEFT JOIN action_results ar ON ar.action_id=a.id
      WHERE a.game_id=? AND a.phase_id=? AND a.action_type='SHOOT'
        AND a.target_player_id IS NULL
        AND ar.action_id IS NULL
    `, [gameId, phaseId])

            // 3) BITE
            const [bites] = await conn.query(`
      SELECT a.id AS action_id, a.target_player_id
      FROM actions a
      WHERE a.game_id=? AND a.phase_id=? AND a.action_type='BITE'
    `, [gameId, phaseId])

            const infectedRoleId = await getRoleIdByCode(conn, 'INFECTED')

            let effectivePercent
            if (Number(g.infection_mode_id) === 1) {
                const z = await getZombieAliveCount(conn, gameId)
                effectivePercent = chanceFromZombieCount(z)
            } else {
                effectivePercent = Number(g.infection_percent || 0)
            }

            let infectedAny = false

            for (const b of bites) {
                const actionId = b.action_id
                const targetId = b.target_player_id

                if (!targetId || killed.has(targetId)) {
                    await conn.query(`
          INSERT INTO action_results (action_id, result, notes)
          VALUES (?, 'FAIL', 'target already dead')
          ON DUPLICATE KEY UPDATE result='FAIL', notes='target already dead'
        `, [actionId])
                    continue
                }

                const immune =
                    await isProtectedThisNight(conn, gameId, phaseId, targetId) ||
                    await isTargetDoctor(conn, targetId)

                if (immune) {
                    await conn.query(`
          INSERT INTO action_results (action_id, result, notes)
          VALUES (?, 'IMMUNE', 'protected or doctor')
          ON DUPLICATE KEY UPDATE result='IMMUNE', notes='protected or doctor'
        `, [actionId])
                    continue
                }

                const roll = Math.floor(Math.random() * 100) + 1
                if (roll <= effectivePercent) {
                    if (Number(g.mode_id) === 2) {
                        // โหมด 2: กัด = ตาย
                        await conn.query(`
            UPDATE game_players
            SET is_alive = 0
            WHERE id=? AND game_id=? AND is_alive=1
          `, [targetId, gameId])

                        await conn.query(`
            INSERT INTO action_results (action_id, result, notes)
            VALUES (?, 'SUCCESS', CONCAT('roll=',?,' instant death'))
            ON DUPLICATE KEY UPDATE result='SUCCESS', notes=CONCAT('roll=',?,' instant death')
          `, [actionId, roll, roll])

                        deadAny = true
                    } else if (infectedRoleId) {
                        // โหมดติดเชื้อ: กลายเป็น INFECTED
                        await conn.query(`
            UPDATE game_players
            SET role_id = ?, inspector_is_good = 0
            WHERE id=? AND game_id=? AND is_alive=1
          `, [infectedRoleId, targetId, gameId])

                        await conn.query(`
            INSERT INTO action_results (action_id, result, notes)
            VALUES (?, 'SUCCESS', CONCAT('roll=',?))
            ON DUPLICATE KEY UPDATE result='SUCCESS', notes=CONCAT('roll=',?)
          `, [actionId, roll, roll])

                        infectedAny = true
                    } else {
                        await conn.query(`
            INSERT INTO action_results (action_id, result, notes)
            VALUES (?, 'FAIL', 'missing INFECTED role')
            ON DUPLICATE KEY UPDATE result='FAIL', notes='missing INFECTED role'
          `, [actionId])
                    }
                } else {
                    await conn.query(`
          INSERT INTO action_results (action_id, result, notes)
          VALUES (?, 'FAIL', CONCAT('roll=',?))
          ON DUPLICATE KEY UPDATE result='FAIL', notes=CONCAT('roll=',?)
        `, [actionId, roll, roll])
                }
            }

            // 4) dynamic infection (ถ้าใช้โหมด dynamic)
            if (Number(g.infection_mode_id) === 1) {
                const z2 = await getZombieAliveCount(conn, gameId)
                const nextPercent = chanceFromZombieCount(z2)
                await conn.query(`UPDATE games SET infection_percent=? WHERE id=?`, [nextPercent, gameId])
            }

            await conn.commit()
            summary = { infected: infectedAny, dead: deadAny }
        } catch (e) {
            try { await conn.rollback() } catch { }
            console.error('resolveNight error:', e)
        } finally {
            conn.release()
        }

        return summary
    }

    async function finishNight(token) {
        const T = String(token).toUpperCase();
        const s = rooms.get(T) || {};
        if (s.finishing) return;

        clearRoomTimer(T);
        setRoomState(T, { finishing: true, roleCode: null, endAt: null, plan: null, idx: 0 });

        io.to(T).emit('night:sequence:done', { token: T, ts: nowMs() });

        try {
            const summary = await resolveNight(T);

            // ✅ เช็คเงื่อนไขจบเกมหลัง resolve คืน
            const ended = await maybeEndGame(T);
            if (ended) return; // จบเลย ไม่ต้องขึ้นกลางวัน

            await endNightStartDay(T, summary);
        } finally {
            setRoomState(T, { finishing: false });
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

    function beginRole(token, roleCode, durationMs) {
        clearRoomTimer(token);
        const endAt = nowMs() + durationMs;

        // รีเซ็ต skippers ทุกครั้งที่เริ่มบทใหม่
        const s = rooms.get(token) || {};
        const skippers = new Set(); // เก็บ actor_player_id ที่กดข้ามบทนี้
        setRoomState(token, { ...s, roleCode, endAt, skippers });

        io.to(token).emit('role:audio', { token, roleCode, type: 'wake', ts: nowMs() });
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
            return await finishNight(T)   // ← จบคืนผ่านทางเดียว
        }

        // เริ่มบท idx ปัจจุบัน
        const code = String(plan[idx]).toUpperCase();
        setRoomState(T, { idx }); // sync idx
        beginRole(T, code, STEP_MS);

        // ตั้งเวลา default: หมดเวลา + เว้นช่วง 5 วิ ค่อยไปบทถัดไป
        clearRoomTimer(T);
        const timer = setTimeout(() => {
            queueAdvanceAfterDelay(T, 0); // ไม่บวกดีเลย์พิเศษ
        }, STEP_MS);
        setRoomState(T, { timer });
    }

    async function queueAdvanceAfterDelay(token, extraDelayMs = 0) {
        const T = String(token).toUpperCase();
        clearRoomTimer(T);
        const s = rooms.get(T) || {};
        if (s.roleCode) {
            io.to(T).emit('role:audio', { token: T, roleCode: s.roleCode, type: 'sleep', ts: nowMs() });
        }
        const timer = setTimeout(() => {
            const s2 = rooms.get(T) || {};
            setRoomState(T, {
                timer: null,
                idx: (s2.idx ?? 0) + 1,
                skippers: new Set(), // เคลียร์เมื่อจบบทนี้
            });
            internalAdvance(T).catch(() => {
                clearRoomTimer(T);
                setRoomState(T, { roleCode: null, endAt: null, skippers: new Set() });
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() });
            });
        }, BETWEEN_ROLE_MS + Math.max(0, extraDelayMs));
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
            const type = getActionTypeFromRole(roleCode);
            let acted = 0;
            let actedActors = new Set();
            if (type) {
                const [rowsActed] = await conn.query(
                    `SELECT DISTINCT actor_player_id AS actorId
     FROM actions WHERE game_id=? AND phase_id=? AND action_type=?`,
                    [g.id, phaseId, type]
                );
                actedActors = new Set(rowsActed.map(r => Number(r.actorId)));
                acted = actedActors.size;
            }

            let skipCount = 0;
            const sNow = rooms.get(T) || {};
            if (sNow.skippers instanceof Set && sNow.skippers.size > 0) {
                // ตรวจสอบว่า skippers เหล่านี้ยังมีชีวิต และเป็นบทนี้จริง (กันเผื่อเปลี่ยนบททันที)
                const ids = [...sNow.skippers];
                if (ids.length) {
                    const [aliveRoleRows] = await conn.query(
                        `SELECT gp.id
       FROM game_players gp
       JOIN roles r ON r.id = gp.role_id
       JOIN games g ON g.id = gp.game_id
       WHERE gp.id IN (${ids.map(() => '?').join(',')})
         AND gp.is_alive=1
         AND UPPER(r.code)=UPPER(?)
         AND g.name=?`,
                        [...ids, roleCode, T]
                    );
                    const aliveSkippers = new Set(aliveRoleRows.map(r => Number(r.id)));
                    skipCount = ids.filter(id => aliveSkippers.has(id) && !actedActors.has(id)).length;
                }
            }

            const actedPlusSkips = acted + skipCount;

            // ถ้าบทนี้มี 0 คนอยู่ -> พร้อมไปต่อทันที
            const ready = (alive === 0) || (actedPlusSkips >= alive && alive > 0);
            if (!ready) return;

            // เพิ่ม delay พิเศษเฉพาะ Inspector ที่ "มีการกดจริง" เท่านั้นตามเดิม
            const roleU = String(roleCode).toUpperCase();
            const didAct = acted > 0; // นับเฉพาะกด action จริง ไม่รวม skip
            const extra = (roleU === 'INSPECTOR' && didAct) ? INSPECTOR_EXTRA_DELAY_MS : 0;

            await queueAdvanceAfterDelay(T, extra);
        } finally {
            conn.release();
        }
    };

    // ปิดคืน > เปิดกลางวัน (วันเดิม) + broadcast
    async function endNightStartDay(token, summary = {}) {
        const T = String(token).toUpperCase()
        const conn = await pool.getConnection()
        try {
            await conn.beginTransaction()

            const [[g]] = await conn.query(
                'SELECT id, current_day, mode_id FROM games WHERE name=? LIMIT 1', [T]
            )
            if (!g) { await conn.rollback(); return }
            const gameId = g.id
            const dayNum = Number(g.current_day || 1)

            await conn.query(`
      UPDATE phases SET ended_at = NOW()
      WHERE game_id=? AND day_number=? AND phase='night' AND ended_at IS NULL
    `, [gameId, dayNum])

            await conn.query(`
      INSERT INTO phases (game_id, day_number, phase, started_at)
      VALUES (?, ?, 'day', NOW())
      ON DUPLICATE KEY UPDATE
        started_at = COALESCE(started_at, VALUES(started_at)),
        ended_at   = NULL
    `, [gameId, dayNum])

            await conn.query(`UPDATE games SET current_phase='day' WHERE id=?`, [gameId])

            await conn.commit()

            const ts = nowMs();
            // ตั้ง “จับเวลา” กลางวัน + broadcast endAt (ให้ไคลเอนต์แสดงวงกลม)
            clearDayTimer(T)
            const dayEndAt = ts + DAY_MS
            const timer = setTimeout(() => finalizeDayAndStartNight(T).catch(console.error), DAY_MS)
            setRoomState(T, { dayTimer: timer, dayEndAt, finalizingDay: false })

            // ประกาศขึ้นกลางวันเพียงครั้งเดียว
            io.to(T).emit('phase:started', {
                token: T, gameId, dayNumber: dayNum,
                phase: 'day', startedAt: new Date(ts).toISOString(),
                serverNow: ts, ts
            })
            io.to(T).emit('day:timer', { token: T, endAt: dayEndAt, serverNow: ts, ts })

            // แผนเสียงตอนเช้า (เวลา absolute จาก server)
            const BASE_PAD_MS = 250
            const AFTER_WAKE_MS = 500
            const AFTER_DEAD_MS = 900
            const wakeAt = ts + BASE_PAD_MS
            const deadAt = wakeAt + AFTER_WAKE_MS
            const infectedAt = deadAt + AFTER_DEAD_MS
            io.to(T).emit('day:wake', {
                token: T, serverNow: ts, ts,
                summary: {
                    infected: Boolean(summary?.infected),
                    dead: Boolean(summary?.dead),
                },
                modeId: g.mode_id,
                plan: { wakeAt, deadAt, infectedAt }
            })
            io.to(T).emit('players:update', { token: T, reason: 'role-changed', ts: nowMs() })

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

        const plan = await buildNightPlanForGame(g.id, g.current_day)
        setRoomState(T, { plan, idx: 0, roleCode: null, endAt: null })

        if (plan.length === 0) {
            return finishNight(T) // ไม่มีบทให้เล่น ก็สรุปคืนแล้วขึ้นกลางวันเลย
        }

        // หน่วงก่อนเริ่มบทแรก
        const t = setTimeout(() => {
            internalAdvance(T).catch(() => {
                clearRoomTimer(T);
                setRoomState(T, { roleCode: null, endAt: null });
                io.to(T).emit('role:cancel', { token: T, ts: nowMs() });
            });
        }, START_DELAY_MS);
        setRoomState(T, { timer: t });
        io.to(T).emit('night:audio', { token: T, type: 'sleep', ts: nowMs() })
    }

    // ให้เรียกจากที่อื่นได้ (startGameInternal)
    globalThis.runNight = async (_ioIgnored, token) => {
        await runNightInternal(token);
    };

    async function getDayPhaseId(conn, gameId, dayNum) {
        const [[ph]] = await conn.query(
            `SELECT id FROM phases
      WHERE game_id=? AND day_number=? AND phase='day'
      ORDER BY id DESC LIMIT 1`,
            [gameId, dayNum]
        );
        return ph?.id || null;
    }

    async function insertSkipVotesForNonVoters(conn, gameId, phaseId) {
        // แทรก "ข้าม" ให้ทุกคนที่ยังไม่โหวต (นับเฉพาะคนยังมีชีวิต)
        await conn.query(
            `INSERT INTO votes (game_id, phase_id, actor_player_id, target_player_id)
     SELECT ?, ?, gp.id, NULL
     FROM game_players gp
     WHERE gp.game_id=? AND gp.is_alive=1
       AND NOT EXISTS (
         SELECT 1 FROM votes v
          WHERE v.game_id=? AND v.phase_id=? AND v.actor_player_id=gp.id
       )`,
            [gameId, phaseId, gameId, gameId, phaseId]
        );
    }

    async function tallyVotes(conn, gameId, phaseId) {
        const [rows] = await conn.query(
            `SELECT target_player_id AS targetId, COUNT(*) AS votes
       FROM votes
      WHERE game_id=? AND phase_id=?
      GROUP BY target_player_id
      ORDER BY votes DESC, target_player_id IS NULL DESC, target_player_id ASC`, // จัด NULL (ข้าม) ไว้ท้ายๆ/หรือปรับตามกติกา
            [gameId, phaseId]
        );
        return rows.map(r => ({ targetId: r.targetId === null ? null : Number(r.targetId), votes: Number(r.votes) }));
    }

    async function saveVoteResults(conn, gameId, phaseId, tally) {
        await conn.query(`DELETE FROM vote_results WHERE phase_id=?`, [phaseId]);
        if (!tally.length) return;

        const maxVotes = Math.max(...tally.map(t => t.votes));
        const rows = tally.map(t => [gameId, phaseId, t.targetId, t.votes, t.votes === maxVotes ? 1 : 0]);

        await conn.query(
            `INSERT INTO vote_results (game_id, phase_id, target_player_id, votes, is_winner)
     VALUES ${rows.map(() => '(?,?,?,?,?)').join(',')}`,
            rows.flat()
        );
    }

    async function maybeFinalizeDayIfAllVoted(token) {
        const T = String(token || '').toUpperCase();
        const s = rooms.get(T) || {};
        if (s.finalizingDay) return; // กันซ้ำ/กันชนกันกับ timer

        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            const [[g]] = await conn.query(
                `SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1`, [T]
            );
            if (!g || g.current_phase !== 'day') { await conn.rollback(); return; }

            const gameId = g.id;
            const dayNum = Number(g.current_day || 1);

            const [[ph]] = await conn.query(
                `SELECT id FROM phases
         WHERE game_id=? AND day_number=? AND phase='day'
         ORDER BY id DESC LIMIT 1`,
                [gameId, dayNum]
            );
            if (!ph) { await conn.rollback(); return; }
            const phaseId = ph.id;

            // คนที่ยังมีชีวิต (นับเฉพาะคนเป็น ๆ)
            const [[aliveRow]] = await conn.query(
                `SELECT COUNT(*) AS c FROM game_players WHERE game_id=? AND is_alive=1`,
                [gameId]
            );
            const alive = Number(aliveRow?.c || 0);

            // จำนวนโหวตที่ลงแล้ว (UNIQUE (phase_id, actor_player_id) กันซ้ำอยู่แล้ว)
            const [[votedRow]] = await conn.query(
                `SELECT COUNT(DISTINCT actor_player_id) AS c
     FROM votes WHERE game_id=? AND phase_id=?`,
                [gameId, phaseId]
            );
            const voted = Number(votedRow?.c || 0);

            await conn.commit();

            // โหวตครบทุกคน → ปิดวันทันที
            if (alive > 0 && voted >= alive) {
                // เคลียร์ server day timer ถ้าเซ็ตไว้ เพื่อไม่ให้ยิงซ้ำ
                clearDayTimer(T);
                // ไปเส้น finalize ปกติ (รวมคะแนน + กติกา NULL=ข้าม/เสมอ=ข้าม)
                await finalizeDayAndStartNight(T);
            }
        } catch (e) {
            try { await conn.rollback(); } catch { }
            console.error('maybeFinalizeDayIfAllVoted error:', e);
        } finally {
            conn.release();
        }
    }


    async function finalizeDayAndStartNight(token) {
        const T = String(token).toUpperCase();
        const conn = await pool.getConnection();
        try {
            const s0 = rooms.get(T) || {};
            if (s0.finalizingDay) return;
            setRoomState(T, { finalizingDay: true });

            await conn.beginTransaction();

            const [[g]] = await conn.query(
                `SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1`, [T]
            );
            if (!g || g.current_phase !== 'day') {
                await conn.rollback();
                setRoomState(T, { finalizingDay: false });
                return;
            }

            const gameId = g.id;
            const dayNum = Number(g.current_day || 1);

            const [[ph]] = await conn.query(
                `SELECT id FROM phases
       WHERE game_id=? AND day_number=? AND phase='day'
       ORDER BY id DESC LIMIT 1`, [gameId, dayNum]
            );
            if (!ph) { await conn.rollback(); setRoomState(T, { finalizingDay: false }); return; }
            const phaseId = ph.id;

            // เติม skip ให้คนที่ยังไม่โหวต
            await conn.query(`
      INSERT INTO votes (game_id, phase_id, actor_player_id, target_player_id)
      SELECT gp.game_id, ?, gp.id, NULL
        FROM game_players gp
       WHERE gp.game_id=? AND gp.is_alive=1
         AND NOT EXISTS (
           SELECT 1 FROM votes v
            WHERE v.phase_id=? AND v.actor_player_id = gp.id
         )
    `, [phaseId, gameId, phaseId]);

            // รวมผล
            const [rows] = await conn.query(
                `SELECT target_player_id AS targetId, COUNT(*) AS votes
     FROM votes
    WHERE phase_id=?
    GROUP BY target_player_id`,
                [phaseId]
            );

            // ตัดสินผลตามกติกาใหม่:
            // - ถ้าแต้มมากสุด "เสมอ" ระหว่าง >= 2 กลุ่ม ⇒ ข้าม
            // - ถ้าแต้มมากสุดมีแค่กลุ่มเดียวและกลุ่มนั้นคือ NULL ⇒ ข้าม
            // - นอกนั้น ⇒ ผู้เล่นคนนั้นถูกโหวตออก
            let winnerId = null;
            let tied = false;

            if (rows.length > 0) {
                const maxVotes = Math.max(...rows.map(r => Number(r.votes)));
                const top = rows.filter(r => Number(r.votes) === maxVotes); // กลุ่มที่ได้แต้มมากสุดทั้งหมด

                if (top.length > 1) {
                    // เสมอกันมากกว่าหนึ่งกลุ่ม ⇒ ข้าม
                    tied = true;
                    winnerId = null;
                } else {
                    // ชนะเดี่ยว
                    const onlyTop = top[0];
                    if (onlyTop.targetId === null) {
                        // ชนะเดี่ยวแต่เป็น NULL ⇒ ข้าม
                        winnerId = null;
                        tied = false;
                    } else {
                        // ผู้เล่นได้มากสุดเดี่ยว ๆ ⇒ ออก
                        winnerId = Number(onlyTop.targetId);
                        tied = false;
                    }
                }
            }

            // ตรวจว่า Winner คือ Madman ไหม + ทำให้ผู้ชนะโหวตตาย
            let madmanExecuted = false;
            if (winnerId !== null) {
                const [[w]] = await conn.query(`
    SELECT UPPER(r.code) AS role_code
    FROM game_players gp JOIN roles r ON r.id=gp.role_id
    WHERE gp.id=? LIMIT 1
  `, [winnerId]);

                madmanExecuted = String(w?.role_code || '') === 'MADMAN';

                // ฆ่าผู้ชนะโหวต (อาจเป็น Madman)
                await conn.query(
                    `UPDATE game_players SET is_alive=0 WHERE id=? AND game_id=? AND is_alive=1`,
                    [winnerId, gameId]
                );
            }

            // ...บันทึกผลรวมลง vote_results
            await conn.query(`DELETE FROM vote_results WHERE phase_id=?`, [phaseId]);
            if (rows.length) {
                const vals = rows.flatMap(r => [
                    gameId,
                    phaseId,
                    r.targetId, // <<-- ใช้ alias เดิม
                    Number(r.votes),
                    winnerId !== null && Number(r.targetId) === winnerId ? 1 : 0
                ]);
                await conn.query(
                    `INSERT INTO vote_results (game_id, phase_id, target_player_id, votes, is_winner)
     VALUES ${rows.map(() => '(?,?,?,?,?)').join(',')}`,
                    vals
                );
            }

            // ปิด day
            await conn.query(
                `UPDATE phases SET ended_at=NOW()
        WHERE game_id=? AND day_number=? AND phase='day' AND ended_at IS NULL`,
                [gameId, dayNum]
            );

            // เปิด night วันถัดไป (ล่วงหน้า) + อัปเดต games
            const nextDay = dayNum + 1;
            await conn.query(`
      INSERT INTO phases (game_id, day_number, phase, started_at)
      VALUES (?, ?, 'night', NOW())
      ON DUPLICATE KEY UPDATE started_at = COALESCE(started_at, VALUES(started_at)), ended_at=NULL
    `, [gameId, nextDay]);
            await conn.query(`UPDATE games SET current_phase='night', current_day=? WHERE id=?`, [nextDay, gameId]);

            await conn.commit();

            // แจ้ง client ให้รีเฟรชรายชื่อ (และสถานะ is_alive) ทันที
            io.to(T).emit('players:update', {
                token: T,
                reason: winnerId != null ? 'death' : 'vote-summary',
                playerId: winnerId ?? null,
                ts: Date.now(),
            })

            // แจ้ง overlay สรุปผล
            clearDayTimer(T);
            setRoomState(T, { dayTimer: null, dayEndAt: null, finalizingDay: false });

            // ...ตอน emit summary ก็ใช้ targetId ด้วย
            const summary = {
                token: T, dayNumber: dayNum,
                winnerId, tied,
                results: rows.map(r => ({
                    targetId: r.targetId,             // <<-- ใช้ targetId
                    votes: Number(r.votes),
                    isWinner: (winnerId && r.targetId === winnerId) ? 1 : 0
                })),
                ts: Date.now()
            };
            io.to(T).emit('day:summary', summary);

            // ✅ รอให้ overlay โชว์ แล้วค่อยตัดสินใจ "จบเกม" หรือ "เข้ากลางคืน"
            setTimeout(() => {
                (async () => {
                    // 1) Madman ถูกโหวตออก -> ชนะทันที
                    const endedByMadman = await maybeEndGame(T, { madmanExecuted });
                    if (endedByMadman) return;

                    // 2) ถ้ายังไม่จบ -> เช็คทีมหลังตาย/ติดเชื้อแล้ว
                    const endedByTeams = await maybeEndGame(T);
                    if (endedByTeams) return;

                    // 3) ยังไม่จบ -> เข้ากลางคืนวันใหม่
                    io.to(T).emit('phase:started', {
                        token: T, phase: 'night', dayNumber: nextDay,
                        startedAt: new Date().toISOString(), ts: Date.now()
                    });
                    try { if (globalThis.runNight) await globalThis.runNight(io, T); }
                    catch (e) { console.error('runNight error', e); }
                })().catch(console.error);
            }, 10000);
        } catch (e) {
            try { await conn.rollback(); } catch { }
            console.error('finalizeDayAndStartNight error:', e);
            setRoomState(T, { finalizingDay: false });
        } finally {
            conn.release();
        }
    }

    globalThis.maybeFinalizeDayIfAllVoted = maybeFinalizeDayIfAllVoted;
    globalThis.finalizeDayAndStartNight = finalizeDayAndStartNight;

    // ===== Win check utils =====
    async function getAliveTeamCounts(conn, gameId) {
        const [[row]] = await conn.query(`
    SELECT
      SUM(CASE WHEN r.is_zombie=1 THEN 1 ELSE 0 END) AS zombies,
      SUM(CASE WHEN r.is_zombie=0 THEN 1 ELSE 0 END) AS humans
    FROM game_players gp
    JOIN roles r ON r.id = gp.role_id
    WHERE gp.game_id=? AND gp.is_alive=1
  `, [gameId]);
        return {
            zombies: Number(row?.zombies || 0),
            humans: Number(row?.humans || 0),
        };
    }

    async function maybeEndGame(token, { madmanExecuted = false } = {}) {
        const T = String(token).toUpperCase();
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();

            const [[g]] = await conn.query(
                `SELECT id, status, current_day FROM games WHERE name=? LIMIT 1`, [T]
            );
            if (!g) { await conn.rollback(); return false; }
            if (g.status === 'ended') { await conn.rollback(); return false; }

            const gameId = g.id;

            // 1) Madman ถูกโหวตออก -> ชนะทันที
            if (madmanExecuted) {
                await conn.query(`UPDATE games SET status='ended' WHERE id=?`, [gameId]);
                await conn.commit();
                io.to(T).emit('game:ended', {
                    token: T,
                    winner: 'MADMAN',
                    reason: 'MADMAN_EXECUTED',
                    dayNumber: g.current_day,           // ⬅️ ใส่เลขวัน
                    ts: Date.now(),
                });
                return true;
            }

            // 2) เช็คทีมหลังจบคืน/หลังมีคนตายจากโหวต
            const { zombies: Z, humans: H } = await getAliveTeamCounts(conn, gameId);

            // Zombie ≥ Human -> Zombie ชนะ
            if (Z > 0 && Z >= H) {
                await conn.query(`UPDATE games SET status='ended' WHERE id=?`, [gameId]);
                await conn.commit();
                io.to(T).emit('game:ended', {
                    token: T,
                    winner: 'ZOMBIE',
                    reason: 'ZOMBIE_OUTNUMBER',
                    dayNumber: g.current_day,           // ⬅️
                    zombies: Z, humans: H,
                    ts: Date.now(),
                });
                return true;
            }

            // Zombie หมด -> Human ชนะ
            if (Z === 0) {
                await conn.query(`UPDATE games SET status='ended' WHERE id=?`, [gameId]);
                await conn.commit();
                io.to(T).emit('game:ended', {
                    token: T,
                    winner: 'HUMAN',
                    reason: 'NO_ZOMBIE_LEFT',
                    dayNumber: g.current_day,           // ⬅️
                    zombies: Z, humans: H,
                    ts: Date.now(),
                });
                return true;
            }

            await conn.rollback(); // ยังไม่จบเกม
            return false;
        } catch (e) {
            try { await conn.rollback(); } catch { }
            console.error('maybeEndGame error:', e);
            return false;
        } finally {
            conn.release();
        }
    }

    // ====== Socket handlers ======
    io.on('connection', (socket) => {
        socket.on('phase:query', async (raw) => {
            const T = String(raw || '').toUpperCase().trim();
            if (!T) return;

            const [[g]] = await pool.query(
                'SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1',
                [T]
            );
            if (!g) return;

            const [[ph]] = await pool.query(
                `SELECT started_at FROM phases
     WHERE game_id=? AND day_number=? AND phase=?
     ORDER BY id DESC LIMIT 1`,
                [g.id, g.current_day, g.current_phase]
            );

            socket.emit('phase:status', {
                token: T,
                phase: g.current_phase,            // 'day' | 'night'
                dayNumber: g.current_day,
                startedAt: ph?.started_at ? new Date(ph.started_at).toISOString() : null,
                serverNow: Date.now(),
                ts: Date.now(),
            });
        });

        socket.on('day:timeup', async ({ token }) => {
            const T = String(token || '').toUpperCase().trim();
            if (!T) return;
            // ✅ ใช้ตัวเดียวกับเส้นทาง “โหวตครบ” และ server timer
            await finalizeDayAndStartNight(T);
        });

        socket.on('role:skip', async ({ token, roleCode, actorId }) => {
            const T = String(token || '').toUpperCase().trim();
            if (!T || !Number.isInteger(actorId) || !roleCode) return;

            const s = rooms.get(T) || {};
            // ต้องเป็นบทเดียวกันกับที่กำลังรัน
            if (!s.roleCode || String(s.roleCode).toUpperCase() !== String(roleCode).toUpperCase()) return;

            // ตรวจสอบใน DB ว่าผู้เล่นนี้อยู่ในเกมนี้จริง, ยังมีชีวิต และบทตรงกัน
            const [[row]] = await pool.query(`
    SELECT gp.id, gp.is_alive, UPPER(r.code) AS role_code
    FROM game_players gp
    JOIN games g ON g.id = gp.game_id
    JOIN roles r ON r.id = gp.role_id
    WHERE gp.id=? AND g.name=? LIMIT 1
  `, [actorId, T]);

            if (!row) return;
            if (Number(row.is_alive) !== 1) return;
            if (String(row.role_code).toUpperCase() !== String(roleCode).toUpperCase()) return;

            // บันทึกว่า actorId "ข้าม" บทนี้แล้ว
            const newSet = new Set(s.skippers instanceof Set ? s.skippers : []);
            newSet.add(actorId);
            setRoomState(T, { skippers: newSet });
        });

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