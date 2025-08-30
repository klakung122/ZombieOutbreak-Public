// actions.police.js
import pool from '../db.js'

export async function policeJail(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.body?.actorId)
        const targetId = Number(req.body?.targetId)

        if (!Number.isInteger(actorId) || !Number.isInteger(targetId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId or targetId' })
        }
        if (actorId === targetId) {
            return res.status(400).json({ ok: false, error: 'ห้ามเลือกตัวเอง' })
        }

        await conn.beginTransaction()

        // เกม + เฟสปัจจุบันต้องเป็นกลางคืน
        const [[g]] = await conn.query(
            'SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1',
            [token]
        )
        if (!g) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' }) }
        if (g.current_phase !== 'night') {
            await conn.rollback()
            return res.status(400).json({ ok: false, error: 'ทำได้เฉพาะตอนกลางคืน' })
        }

        const dayNum = Number(g.current_day || 1)
        const [[ph]] = await conn.query(
            `SELECT id, started_at, ended_at
       FROM phases
       WHERE game_id=? AND day_number=? AND phase='night'
       ORDER BY id DESC LIMIT 1`,
            [g.id, dayNum]
        )
        if (!ph || ph.ended_at) {
            await conn.rollback()
            return res.status(400).json({ ok: false, error: 'คืนนี้สิ้นสุดแล้ว' })
        }

        // ตรวจ actor ต้องเป็น POLICE และยังมีชีวิต
        const [[actor]] = await conn.query(
            `SELECT gp.id, gp.is_alive, r.code AS role_code
       FROM game_players gp
       JOIN roles r ON r.id = gp.role_id
       WHERE gp.id=? AND gp.game_id=? LIMIT 1`,
            [actorId, g.id]
        )
        if (!actor) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่น (actor)' }) }
        if (String(actor.role_code).toUpperCase() !== 'POLICE') {
            await conn.rollback(); return res.status(403).json({ ok: false, error: 'ต้องเป็นตำรวจเท่านั้น' })
        }
        if (Number(actor.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'ผู้เล่นตายแล้ว' })
        }

        // ตรวจ target ต้องอยู่เกมเดียวกัน และยังมีชีวิต (ถ้าจะอนุญาตล็อกคนตาย เปลี่ยนเงื่อนไขตรงนี้)
        const [[target]] = await conn.query(
            `SELECT id, is_alive FROM game_players WHERE id=? AND game_id=? LIMIT 1`,
            [targetId, g.id]
        )
        if (!target) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบเป้าหมาย' }) }
        if (Number(target.is_alive) !== 1) {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'เลือกได้เฉพาะผู้เล่นที่ยังมีชีวิต' })
        }

        // UPSERT action (แก้เป้าหมายได้ภายในคืนเดียวกัน)
        await conn.query(
            `INSERT INTO actions (game_id, phase_id, actor_player_id, target_player_id, action_type)
       VALUES (?,?,?,?, 'JAIL')
       ON DUPLICATE KEY UPDATE
         target_player_id = VALUES(target_player_id),
         created_at = CURRENT_TIMESTAMP`,
            [g.id, ph.id, actorId, targetId]
        )

        await conn.commit()

        try {
            if (typeof globalThis.tryAdvanceAfterAction === 'function') {
                globalThis.tryAdvanceAfterAction({ token, roleCode: 'POLICE' })
            }
        } catch { }

        // (ออปชัน) แจ้งเฉพาะ actor ผ่าน socket ส่วนตัว ถ้าคุณมีระบบ per-socket ของผู้เล่น
        // io.to(`player:${actorId}`).emit('action:police:updated', { token, actorId, targetId })

        return res.json({ ok: true, action: { game_id: g.id, phase_id: ph.id, actor_player_id: actorId, target_player_id: targetId, action_type: 'JAIL' } })
    } catch (e) {
        try { await conn.rollback() } catch { }
        console.error('policeJail error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}

export async function getMyPoliceJail(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.query?.actorId)
        if (!Number.isInteger(actorId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId' })
        }

        const [[g]] = await conn.query(
            'SELECT id, current_day FROM games WHERE name=? LIMIT 1',
            [token]
        )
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
       WHERE game_id=? AND phase_id=? AND actor_player_id=? AND action_type='JAIL'
       LIMIT 1`,
            [g.id, ph.id, actorId]
        )

        return res.json({ ok: true, targetId: row?.target_player_id ?? null })
    } catch (e) {
        console.error('getMyPoliceJail error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}

export async function getMyPoliceJailLastNight(req, res) {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const actorId = Number(req.query?.actorId)
        if (!Number.isInteger(actorId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId' })
        }

        const [[g]] = await conn.query(
            'SELECT id, current_day FROM games WHERE name=? LIMIT 1',
            [token]
        )
        if (!g) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' })

        const dayNum = Number(g.current_day || 1)
        // คืนก่อนหน้าต้องมีจริง (day > 1)
        if (dayNum <= 1) return res.json({ ok: true, lastTargetId: null })

        // หา phase ของคืนก่อนหน้า
        const [[phPrev]] = await conn.query(
            `SELECT id
         FROM phases
        WHERE game_id=? AND day_number=? AND phase='night'
        ORDER BY id DESC LIMIT 1`,
            [g.id, dayNum - 1]
        )
        if (!phPrev) return res.json({ ok: true, lastTargetId: null })

        // เอา JAIL ของ actor ในคืนนั้น (ล่าสุด)
        const [[row]] = await conn.query(
            `SELECT target_player_id
         FROM actions
        WHERE game_id=? AND phase_id=? AND actor_player_id=? AND action_type='JAIL'
        ORDER BY id DESC LIMIT 1`,
            [g.id, phPrev.id, actorId]
        )

        return res.json({ ok: true, lastTargetId: row?.target_player_id ?? null })
    } catch (e) {
        console.error('getMyPoliceJailLastNight error:', e)
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}