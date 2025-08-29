import pool from '../db.js';

export const castVote = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const token = String(req.params.token || '').toUpperCase();
        const actorId = Number(req.body?.actorId);
        const targetId = (req.body?.targetId == null) ? null : Number(req.body.targetId);

        if (!token || !Number.isInteger(actorId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid actorId/token' });
        }

        await conn.beginTransaction();

        // หาเกม + ต้องอยู่ในเฟส day เท่านั้น
        const [[g]] = await conn.query(
            `SELECT id, current_day, current_phase FROM games WHERE name=? LIMIT 1`, [token]
        );
        if (!g) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'not found' }); }
        if (g.current_phase !== 'day') {
            await conn.rollback(); return res.status(400).json({ ok: false, error: 'not in day phase' });
        }
        const gameId = g.id;
        const dayNum = Number(g.current_day || 1);

        // phase 'day' ของวันนี้
        const [[ph]] = await conn.query(
            `SELECT id FROM phases
       WHERE game_id=? AND day_number=? AND phase='day'
       ORDER BY id DESC LIMIT 1`,
            [gameId, dayNum]
        );
        if (!ph) { await conn.rollback(); return res.status(400).json({ ok: false, error: 'phase not found' }); }
        const phaseId = ph.id;

        // นักโหวตต้องอยู่ในเกมนี้และยังมีชีวิต
        const [[me]] = await conn.query(
            `SELECT id FROM game_players WHERE id=? AND game_id=? AND is_alive=1 LIMIT 1`,
            [actorId, gameId]
        );
        if (!me) { await conn.rollback(); return res.status(403).json({ ok: false, error: 'actor not alive/in game' }); }

        // ถ้าโหวตเป้าหมาย ให้เช็คว่าเป้ายังอยู่ในเกม (จะตาย/เป็นใครไม่เช็คเพิ่มแล้วตามกติกา)
        if (targetId !== null) {
            const [[tg]] = await conn.query(
                `SELECT id FROM game_players WHERE id=? AND game_id=? LIMIT 1`,
                [targetId, gameId]
            );
            if (!tg) { await conn.rollback(); return res.status(400).json({ ok: false, error: 'invalid target' }); }
        }

        // ห้ามโหวตซ้ำ (เลือกได้รอบเดียว)
        const [[dup]] = await conn.query(
            `SELECT 1 FROM votes WHERE phase_id=? AND actor_player_id=? LIMIT 1`,
            [phaseId, actorId]
        );
        if (dup) { await conn.rollback(); return res.status(409).json({ ok: false, error: 'already voted' }); }

        // บันทึกโหวต (targetId = NULL คือ "ข้าม")
        await conn.query(
            `INSERT INTO votes (game_id, phase_id, actor_player_id, target_player_id)
       VALUES (?, ?, ?, ?)`,
            [gameId, phaseId, actorId, targetId]
        );

        // นับคนยังมีชีวิต (สิทธิ์โหวต)
        const [[aliveRow]] = await conn.query(
            `SELECT COUNT(*) AS c FROM game_players WHERE game_id=? AND is_alive=1`,
            [gameId]
        );
        const aliveCount = Number(aliveRow.c || 0);

        // นับคนที่โหวตแล้ว (distinct คน)
        const [[votedRow]] = await conn.query(
            `SELECT COUNT(DISTINCT actor_player_id) AS c
         FROM votes WHERE game_id=? AND phase_id=?`,
            [gameId, phaseId]
        );
        const votedCount = Number(votedRow.c || 0);

        await conn.commit();

        // แจ้ง client ว่าใครโหวตอะไร (เพื่ออัปเดต UI ตัวเอง/คนอื่น)
        try {
            globalThis.appIo?.to(token).emit('vote:cast', {
                token, actorId, targetId: targetId ?? null, ts: Date.now()
            });
        } catch { }

        // ถ้าโหวตครบทุกคน → ปิดกลางวันทันที
        if (votedCount >= aliveCount) {
            // call แบบ async นอกทรานแซกชัน
            setTimeout(() => {
                globalThis.finalizeDayAndStartNight?.(token);
            }, 0);
        }

        return res.json({ ok: true });
    } catch (e) {
        try { await conn.rollback(); } catch { }
        console.error('castVote error:', e);
        return res.status(500).json({ ok: false, error: 'Internal Server Error' });
    } finally {
        conn.release();
    }
};