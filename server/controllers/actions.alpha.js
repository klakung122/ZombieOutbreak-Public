// actions.alpha.js
import pool from '../db.js'

/**
 * POST /api/games/:token/actions/alpha
 * body: { actorId:number, targetId:number }
 * เงื่อนไข:
 *  - ทำได้เฉพาะตอนกลางคืน
 *  - actor ต้องเป็น ALPHA และยังมีชีวิต
 *  - target ต้องอยู่เกมเดียวกันและยังมีชีวิต
 *  - ห้ามกัดตัวเอง
 *  - คืนเดียวกันแก้เป้าหมายได้ (UPSERT ด้วย UNIQUE (phase_id, actor_player_id, action_type))
 */
export async function alphaBite(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.body?.actorId)
        const targetId = Number(req.body?.targetId)

        if (!Number.isInteger(actorId) || !Number.isInteger(targetId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId or targetId' })
        }
        if (actorId === targetId) {
            return res.status(400).json({ ok: false, error: 'ห้ามกัดตัวเอง' })
        }

        await conn.beginTransaction()

        // เกมต้องเป็นกลางคืน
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

        // ตรวจ actor: ALPHA และยังมีชีวิต
        const [[actor]] = await conn.query(
            `SELECT gp.id, gp.is_alive, r.code AS role_code
       FROM game_players gp
       JOIN roles r ON r.id = gp.role_id
       WHERE gp.id=? AND gp.game_id=? LIMIT 1`,
            [actorId, g.id]
        )
        if (!actor) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่น (actor)' }) }
        if (String(actor.role_code).toUpperCase() !== 'ALPHA') {
            await conn.rollback(); return res.status(403).json({ ok: false, error: 'ต้องเป็น Alpha Zombie เท่านั้น' })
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

        // UPSERT bite
        await conn.query(
            `INSERT INTO actions (game_id, phase_id, actor_player_id, target_player_id, action_type)
       VALUES (?,?,?,?, 'BITE')
       ON DUPLICATE KEY UPDATE
         target_player_id = VALUES(target_player_id),
         created_at = CURRENT_TIMESTAMP`,
            [g.id, ph.id, actorId, targetId]
        )

        await conn.commit()

        // เร่งข้ามบทถ้าผู้เล่นบท ALPHA ทุกคนทำครบแล้ว
        try {
            if (typeof globalThis.tryAdvanceAfterAction === 'function') {
                await globalThis.tryAdvanceAfterAction({ token, roleCode: 'ALPHA' })
            }
        } catch (_) { }

        return res.json({
            ok: true,
            action: {
                game_id: g.id, phase_id: ph.id, actor_player_id: actorId, target_player_id: targetId, action_type: 'BITE'
            }
        })
    } catch (e) {
        try { await conn.rollback() } catch { }
        console.error('alphaBite error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}

/**
 * GET /api/games/:token/actions/alpha?actorId=123
 * ดึงเป้าหมายที่ Alpha เลือกไว้ของคืนนี้
 */
export async function getMyAlphaBite(req, res) {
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
            `SELECT id FROM phases
       WHERE game_id=? AND day_number=? AND phase='night'
       ORDER BY id DESC LIMIT 1`,
            [g.id, dayNum]
        )
        if (!ph) return res.json({ ok: true, targetId: null })

        const [[row]] = await conn.query(
            `SELECT target_player_id
       FROM actions
       WHERE game_id=? AND phase_id=? AND actor_player_id=? AND action_type='BITE'
       LIMIT 1`,
            [g.id, ph.id, actorId]
        )

        return res.json({ ok: true, targetId: row?.target_player_id ?? null })
    } catch (e) {
        console.error('getMyAlphaBite error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}