// actions.doctor.js
import pool from '../db.js'

/**
 * POST /api/games/:token/actions/doctor
 * body: { actorId: number, targetId: number }
 * กติกา:
 *  - ทำได้เฉพาะตอนกลางคืน
 *  - actor ต้อง role = DOCTOR และยังมีชีวิต
 *  - target ต้องอยู่เกมเดียวกันและยังมีชีวิต
 *  - อนุญาตป้องกันตัวเองได้ (ถ้าจะไม่ให้ ให้บล็อค actorId===targetId)
 *  - อัปเดตเป้าหมายได้ตลอดทั้งคืน (UPSERT ด้วย UNIQUE (phase_id, actor_player_id, action_type))
 */
export async function doctorProtect(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.body?.actorId)
        const targetId = Number(req.body?.targetId)

        if (!Number.isInteger(actorId) || !Number.isInteger(targetId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId or targetId' })
        }

        await conn.beginTransaction()

        // เกมต้องเป็นกลางคืน
        const [[g]] = await conn.query(
            'SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1', [token]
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

        // ตรวจ actor: ต้องเป็นหมอและยังมีชีวิต
        const [[actor]] = await conn.query(
            `SELECT gp.id, gp.is_alive, r.code AS role_code
       FROM game_players gp
       JOIN roles r ON r.id = gp.role_id
       WHERE gp.id=? AND gp.game_id=? LIMIT 1`, [actorId, g.id]
        )
        if (!actor) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่น (actor)' }) }
        if (String(actor.role_code).toUpperCase() !== 'DOCTOR') {
            await conn.rollback(); return res.status(403).json({ ok: false, error: 'ต้องเป็นหมอเท่านั้น' })
        }
        if (Number(actor.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'ผู้เล่นตายแล้ว' })
        }

        // ตรวจ target: ยังมีชีวิต
        const [[target]] = await conn.query(
            `SELECT id, is_alive FROM game_players WHERE id=? AND game_id=? LIMIT 1`,
            [targetId, g.id]
        )
        if (!target) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบเป้าหมาย' }) }
        if (Number(target.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'เลือกได้เฉพาะผู้เล่นที่ยังมีชีวิต' })
        }

        // ถ้า "ไม่อนุญาตป้องกันตัวเอง" ให้เปิดบรรทัดนี้:
        // if (actorId === targetId) {
        //   await conn.rollback(); return res.status(400).json({ ok:false, error:'ห้ามป้องกันตัวเอง' })
        // }

        // UPSERT
        await conn.query(
            `INSERT INTO actions (game_id, phase_id, actor_player_id, target_player_id, action_type)
       VALUES (?,?,?,?, 'PROTECT')
       ON DUPLICATE KEY UPDATE
         target_player_id = VALUES(target_player_id),
         created_at = CURRENT_TIMESTAMP`,
            [g.id, ph.id, actorId, targetId]
        )

        await conn.commit()

        try {
            if (typeof globalThis.tryAdvanceAfterAction === 'function') {
                await globalThis.tryAdvanceAfterAction({ token, roleCode: 'DOCTOR' })
            }
        } catch (_) { }

        return res.json({ ok: true, action: { game_id: g.id, phase_id: ph.id, actor_player_id: actorId, target_player_id: targetId, action_type: 'PROTECT' } })
    } catch (e) {
        try { await conn.rollback() } catch { }
        console.error('doctorProtect error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}

/**
 * GET /api/games/:token/actions/doctor?actorId=123
 * ดึง target ที่หมอเลือกไว้ของ "คืนนี้"
 */
export async function getMyDoctorProtect(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.query?.actorId)
        if (!Number.isInteger(actorId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId' })
        }

        const [[g]] = await conn.query('SELECT id, current_day FROM games WHERE name=? LIMIT 1', [token])
        if (!g) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' })

        const dayNum = Number(g.current_day || 1)
        const [[ph]] = await conn.query(
            `SELECT id FROM phases WHERE game_id=? AND day_number=? AND phase='night'
       ORDER BY id DESC LIMIT 1`, [g.id, dayNum]
        )
        if (!ph) return res.json({ ok: true, targetId: null })

        const [[row]] = await conn.query(
            `SELECT target_player_id
       FROM actions
       WHERE game_id=? AND phase_id=? AND actor_player_id=? AND action_type='PROTECT'
       LIMIT 1`,
            [g.id, ph.id, actorId]
        )

        return res.json({ ok: true, targetId: row?.target_player_id ?? null })
    } catch (e) {
        console.error('getMyDoctorProtect error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}