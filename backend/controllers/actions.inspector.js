// actions.inspector.js
import pool from '../db.js'

/**
 * POST /api/games/:token/actions/inspector
 * body: { actorId:number, targetId:number }
 *
 * เงื่อนไข:
 *  - เฉพาะตอนกลางคืน (night)
 *  - (ถ้าอยากกันคืนแรกด้วย ให้ uncomment ด้านล่าง)
 *  - actor ต้องเป็น INSPECTOR และยังมีชีวิต
 *  - target ต้องอยู่เกมเดียวกันและยังมีชีวิต
 *  - ห้ามส่องตัวเอง
 *  - คืนเดียวกันแก้เป้าหมายได้ (UNIQUE (phase_id, actor_player_id, action_type))
 * ผลลัพธ์:
 *  - คืนค่า is_good (1/0) จากคอลัมน์ gp.inspector_is_good ของ target
 *  - auto-advance ถ้า Inspector ทุกคนทำครบ (ผ่าน globalThis.tryAdvanceAfterAction)
 */
export async function inspectorInspect(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.body?.actorId)
        const targetId = Number(req.body?.targetId)

        if (!Number.isInteger(actorId) || !Number.isInteger(targetId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId or targetId' })
        }
        if (actorId === targetId) {
            return res.status(400).json({ ok: false, error: 'ห้ามส่องตัวเอง' })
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

        // (ออปชัน) กันคืนแรกไม่ให้ส่อง
        // if (Number(g.current_day || 1) === 1) {
        //   await conn.rollback(); return res.status(400).json({ ok:false, error:'คืนแรกยังไม่สามารถส่องได้' })
        // }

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

        // ===== ตรวจ actor: INSPECTOR และยังมีชีวิต
        const [[actor]] = await conn.query(
            `SELECT gp.id, gp.is_alive, r.code AS role_code
         FROM game_players gp
         JOIN roles r ON r.id = gp.role_id
        WHERE gp.id=? AND gp.game_id=? LIMIT 1`,
            [actorId, g.id]
        )
        if (!actor) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่น (actor)' }) }
        if (String(actor.role_code).toUpperCase() !== 'INSPECTOR') {
            await conn.rollback(); return res.status(403).json({ ok: false, error: 'ต้องเป็น Inspector เท่านั้น' })
        }
        if (Number(actor.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'ผู้เล่นตายแล้ว' })
        }

        // ===== ตรวจ target ยังมีชีวิต + ดึงค่าว่า “ดี/ไม่ดี” สำหรับ Inspector
        const [[target]] = await conn.query(
            `SELECT gp.id, gp.is_alive, gp.inspector_is_good
         FROM game_players gp
        WHERE gp.id=? AND gp.game_id=? LIMIT 1`,
            [targetId, g.id]
        )
        if (!target) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบเป้าหมาย' }) }
        if (Number(target.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'เลือกได้เฉพาะผู้เล่นที่ยังมีชีวิต' })
        }

        // ถ้ายังไม่ได้มีคอลัมน์ inspector_is_good ให้ fallback คำนวณจาก roles (ปกติไม่จำเป็น)
        let isGood = target.inspector_is_good
        if (isGood === null || isGood === undefined) {
            const [[tmeta]] = await conn.query(
                `SELECT r.team_id, r.undetectable_as_human
           FROM game_players gp
           JOIN roles r ON r.id = gp.role_id
          WHERE gp.id=? AND gp.game_id=? LIMIT 1`,
                [targetId, g.id]
            )
            isGood = (Number(tmeta?.undetectable_as_human) === 1) ? 1
                : ((Number(tmeta?.team_id) === 1 || Number(tmeta?.team_id) === 3) ? 0 : 1)
        }

        // ===== บันทึก action (อนุญาตแก้เป้าในคืนนี้)
        await conn.query(
            `INSERT INTO actions (game_id, phase_id, actor_player_id, target_player_id, action_type)
       VALUES (?,?,?,?, 'INSPECT')
       ON DUPLICATE KEY UPDATE
         target_player_id = VALUES(target_player_id),
         created_at = CURRENT_TIMESTAMP`,
            [g.id, ph.id, actorId, targetId]
        )

        await conn.commit()

        // ===== auto-advance ถ้า Inspector ทุกคนทำครบ
        try {
            if (typeof globalThis.tryAdvanceAfterAction === 'function') {
                await globalThis.tryAdvanceAfterAction({ token, roleCode: 'INSPECTOR' })
            }
        } catch (_) { }

        return res.json({
            ok: true,
            is_good: Number(isGood) === 1 ? 1 : 0
        })
    } catch (e) {
        try { await conn.rollback() } catch { }
        console.error('inspectorInspect error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}


/**
 * GET /api/games/:token/actions/inspector?actorId=123
 * ดึงผลที่ Inspector คนนี้เลือกไว้ของคืนนี้ (เผื่อรีเฟรชหน้า)
 * คืน: { ok:true, targetId:number|null, is_good:0|1|null }
 */
export async function getMyInspectTonight(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.query?.actorId)
        if (!Number.isInteger(actorId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId' })
        }

        const [[g]] = await conn.query(
            'SELECT id, current_day FROM games WHERE name=? LIMIT 1', [token]
        )
        if (!g) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' })

        const dayNum = Number(g.current_day || 1)
        const [[ph]] = await conn.query(
            `SELECT id FROM phases
         WHERE game_id=? AND day_number=? AND phase='night'
         ORDER BY id DESC LIMIT 1`,
            [g.id, dayNum]
        )
        if (!ph) return res.json({ ok: true, targetId: null, is_good: null })

        const [[row]] = await conn.query(
            `SELECT a.target_player_id, gp.inspector_is_good
         FROM actions a
         LEFT JOIN game_players gp ON gp.id = a.target_player_id
        WHERE a.game_id=? AND a.phase_id=? AND a.actor_player_id=? AND a.action_type='INSPECT'
        LIMIT 1`,
            [g.id, ph.id, actorId]
        )

        return res.json({
            ok: true,
            targetId: row?.target_player_id ?? null,
            is_good: row?.inspector_is_good ?? null
        })
    } catch (e) {
        console.error('getMyInspectTonight error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}