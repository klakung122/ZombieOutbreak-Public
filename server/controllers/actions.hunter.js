// actions.hunter.js
import pool from '../db.js'

/**
 * POST /api/games/:token/actions/hunter
 * body: { actorId:number, targetId:number }
 *
 * กติกา:
 *  - ทำได้เฉพาะ "กลางคืน"
 *  - actor ต้องเป็น HUNTER, ยังมีชีวิต, และ bullets_remaining > 0
 *  - target ต้องอยู่เกมเดียวกัน, ยังมีชีวิต, และห้ามยิงตัวเอง
 *  - ยิงสำเร็จ: หักกระสุน 1 นัด (1 ครั้ง/เกม), target ตายทันที (deaths: SHOT)
 *  - กันยิงซ้ำทั้งเกม: ถ้ามี action 'SHOOT' ของ hunter คนนี้ในเกมนี้แล้ว → ปฏิเสธ
 *  - ล็อกแถว (FOR UPDATE) กันกดย้ำ/ชนกันในเวลาเดียวกัน
 */
export async function hunterShoot(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.body?.actorId)
        const targetId = Number(req.body?.targetId)

        if (!Number.isInteger(actorId) || !Number.isInteger(targetId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId or targetId' })
        }
        if (actorId === targetId) {
            return res.status(400).json({ ok: false, error: 'ห้ามยิงตัวเอง' })
        }

        await conn.beginTransaction()

        // ===== เกมต้องกลางคืน
        const [[g]] = await conn.query(
            'SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1',
            [token]
        )
        if (!g) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' }) }
        if (g.current_phase !== 'night') {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'ทำได้เฉพาะตอนกลางคืน' })
        }

        const dayNum = Number(g.current_day || 1)
        const [[ph]] = await conn.query(
            `SELECT id, ended_at FROM phases
       WHERE game_id=? AND day_number=? AND phase='night'
       ORDER BY id DESC LIMIT 1`,
            [g.id, dayNum]
        )
        if (!ph || ph.ended_at) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'คืนนี้สิ้นสุดแล้ว' })
        }

        // ===== กันยิงซ้ำทั้งเกม
        const [[shotBefore]] = await conn.query(
            `SELECT COUNT(*) AS c
         FROM actions
        WHERE game_id=? AND actor_player_id=? AND action_type='SHOOT'`,
            [g.id, actorId]
        )
        if (Number(shotBefore?.c || 0) > 0) {
            await conn.rollback()
            return res.status(400).json({ ok: false, error: 'คุณยิงไปแล้วในเกมนี้ (ยิงได้ 1 ครั้ง/เกม)' })
        }

        // ===== ล็อกแถว actor + target ป้องกัน race
        const [[actor]] = await conn.query(
            `SELECT gp.id, gp.is_alive, gp.bullets_remaining, r.code AS role_code
         FROM game_players gp
         JOIN roles r ON r.id = gp.role_id
        WHERE gp.id=? AND gp.game_id=? LIMIT 1 FOR UPDATE`,
            [actorId, g.id]
        )
        if (!actor) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่น (actor)' }) }
        if (String(actor.role_code).toUpperCase() !== 'HUNTER') {
            await conn.rollback(); return res.status(403).json({ ok: false, error: 'ต้องเป็น Hunter เท่านั้น' })
        }
        if (Number(actor.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'ผู้เล่นตายแล้ว' })
        }
        if (Number(actor.bullets_remaining || 0) <= 0) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'กระสุนหมดแล้ว (ยิงได้ 1 ครั้ง/เกม)' })
        }

        const [[target]] = await conn.query(
            `SELECT id, is_alive
         FROM game_players
        WHERE id=? AND game_id=? LIMIT 1 FOR UPDATE`,
            [targetId, g.id]
        )
        if (!target) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบเป้าหมาย' }) }
        if (Number(target.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'เลือกได้เฉพาะผู้เล่นที่ยังมีชีวิต' })
        }

        // ===== บันทึก action (ครั้งแรกของเกมเท่านั้น)
        await conn.query(
            `INSERT INTO actions (game_id, phase_id, actor_player_id, target_player_id, action_type)
       VALUES (?,?,?,?, 'SHOOT')`,
            [g.id, ph.id, actorId, targetId]
        )

        // ===== หักกระสุน 1 นัด
        await conn.query(
            `UPDATE game_players
          SET bullets_remaining = bullets_remaining - 1
        WHERE id=? AND game_id=? AND bullets_remaining > 0`,
            [actorId, g.id]
        )

        // ===== ยิงตายทันที
        await conn.query(
            `UPDATE game_players SET is_alive=0 WHERE id=? AND game_id=?`,
            [targetId, g.id]
        )

        await conn.query(
            `INSERT INTO deaths (game_id, player_id, phase_id, cause, role_revealed)
       VALUES (?, ?, ?, 'SHOT', 1)`,
            [g.id, targetId, ph.id]
        )

        await conn.commit()

        // ===== broadcast & auto-advance
        const io = globalThis.appIo || null
        const ts = Date.now()
        if (io) {
            io.to(token).emit('players:update', {
                token,
                reason: 'hunter-shot',
                playerId: targetId,
                is_alive: 0,
                ts,
            })
        }

        try {
            if (typeof globalThis.tryAdvanceAfterAction === 'function') {
                await globalThis.tryAdvanceAfterAction({ token, roleCode: 'HUNTER' })
            }
        } catch { }

        return res.json({
            ok: true,
            result: {
                game_id: g.id,
                phase_id: ph.id,
                actor_player_id: actorId,
                target_player_id: targetId,
                action_type: 'SHOOT'
            }
        })
    } catch (e) {
        try { await conn.rollback() } catch { }
        console.error('hunterShoot error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}

/**
 * GET /api/games/:token/actions/hunter?actorId=123
 * ใช้เช็คสถานะกระสุน/เป้าหมายล่าสุดของ hunter คนนี้
 */
export async function getMyHunterStatus(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.query?.actorId)
        if (!Number.isInteger(actorId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId' })
        }

        const [[g]] = await conn.query('SELECT id, current_day FROM games WHERE name=? LIMIT 1', [token])
        if (!g) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' })

        const [[me]] = await conn.query(
            `SELECT bullets_remaining FROM game_players WHERE id=? AND game_id=? LIMIT 1`,
            [actorId, g.id]
        )
        const bullets_remaining = Number(me?.bullets_remaining ?? 0)

        const [[lastShot]] = await conn.query(
            `SELECT target_player_id, created_at
         FROM actions
        WHERE game_id=? AND actor_player_id=? AND action_type='SHOOT'
        ORDER BY id DESC LIMIT 1`,
            [g.id, actorId]
        )

        return res.json({
            ok: true,
            bullets_remaining,
            last_target_id: lastShot?.target_player_id ?? null,
            at: lastShot?.created_at ?? null,
        })
    } catch (e) {
        console.error('getMyHunterStatus error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}