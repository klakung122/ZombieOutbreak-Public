import pool from "../db.js"
import { scheduleCountdown, cancelCountdown } from '../countdownManager.js'

export const createGame = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const { playerName, gameMode, infectionMode } = req.body;

        // หา mode_id
        const [modes] = await conn.query(
            "SELECT id FROM game_modes WHERE code = ? LIMIT 1",
            [String(gameMode || '').toUpperCase()]
        );
        const modeId = modes.length ? modes[0].id : null;

        // infection mode
        let infectionModeId = 1;
        let infectionPercent = 100;
        if (infectionMode === "100") {
            infectionModeId = 0; infectionPercent = 100;
        } else if (infectionMode === "zombie-based") {
            infectionModeId = 1; infectionPercent = 100;
        } else {
            infectionModeId = 1; infectionPercent = 100;
        }

        // สุ่ม token: A-Z0-9 ความยาว 5 ตัว
        const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        const genToken = (len = 5) =>
            Array.from({ length: len }, () => CHARS[Math.floor(Math.random() * CHARS.length)]).join("");

        // พยายาม insert สูงสุด N ครั้ง กันกรณีชน UNIQUE
        const MAX_TRIES = 8;
        let token = "";
        let gameId = 0, playerId = 0;

        await conn.beginTransaction();
        for (let i = 0; i < MAX_TRIES; i++) {
            token = genToken(5);

            try {
                // insert เกม
                const [gameResult] = await conn.query(
                    `INSERT INTO games (name, status, mode_id, infection_mode_id, infection_percent, expires_at)
   VALUES (?, 'lobby', ?, ?, ?, DATE_ADD(NOW(), INTERVAL 24 HOUR))`,
                    [token, modeId, infectionModeId, infectionPercent]
                );
                gameId = gameResult.insertId;

                // insert player แรกเป็น host
                const [playerResult] = await conn.query(
                    `INSERT INTO game_players (game_id, player_name, role_id, is_alive, is_host)
           VALUES (?, ?, NULL, 1, 1)`,
                    [gameId, playerName]
                );
                playerId = playerResult.insertId;

                // สำเร็จ ออกจากลูป
                await conn.commit();
                return res.json({ ok: true, gameId, token, playerId, isHost: true });
            } catch (err) {
                // ชน UNIQUE ที่ games.name -> roll back แล้วลองสุ่มใหม่
                // (MySQL code: ER_DUP_ENTRY = 'ER_DUP_ENTRY' หรือ errno 1062)
                const errno = err?.errno || err?.code;
                const isDup =
                    err?.code === 'ER_DUP_ENTRY' ||
                    err?.errno === 1062 ||
                    (typeof err?.message === 'string' && err.message.includes('uq_games_name'));

                if (isDup) {
                    // ยกเลิกเฉพาะงานรอบนี้ก่อน แล้วลองใหม่ภายใน transaction เดิมไม่ได้
                    // → ต้อง rollback แล้วเริ่ม transaction ใหม่
                    try { await conn.rollback(); } catch { }
                    await conn.beginTransaction();
                    continue; // try ถัดไป
                }

                // ถ้าไม่ใช่ duplicate -> โยนออก
                throw err;
            }
        }

        // ถ้าครบ MAX_TRIES แล้วยังชน ให้ fail
        try { await conn.rollback(); } catch { }
        return res.status(500).json({ ok: false, error: "Cannot allocate unique room name, please retry." });
    } catch (err) {
        console.error(err);
        try { await conn.rollback(); } catch { }
        res.status(500).json({ ok: false, error: "Internal Server Error" });
    } finally {
        conn.release();
    }
};

export const listPlayersByToken = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const token = String(req.params.token || "").toUpperCase();

        const [g] = await conn.query(
            "SELECT id FROM games WHERE name = ? LIMIT 1",
            [token]
        );
        if (!g.length) {
            return res.status(404).json({ ok: false, error: "ไม่พบห้องนี้" });
        }
        const gameId = g[0].id;

        // ✅ ใช้คอลัมน์ที่มีจริงใน roles: code, name_th, description
        const [players] = await conn.query(
            `SELECT
         gp.id,
         gp.player_name,
         gp.role_id,
         gp.is_alive,
         IFNULL(gp.is_host, 0)  AS is_host,
         IFNULL(gp.is_ready, 0) AS is_ready,
         gp.bullets_remaining,
         gp.created_at,
         r.code        AS role_code,
         r.name_th     AS role_name_th,
         r.description AS role_description
       FROM game_players gp
       LEFT JOIN roles r ON r.id = gp.role_id
       WHERE gp.game_id = ?
       ORDER BY IF(gp.is_host = 1, 0, 1), gp.created_at ASC`,
            [gameId]
        );

        const total = players.length;
        const readyCount = players.reduce((acc, p) => acc + (Number(p.is_ready) === 1 ? 1 : 0), 0);
        const allReady = total > 0 && readyCount === total;

        return res.json({
            ok: true,
            players,
            summary: { total, readyCount, allReady }
        });
    } catch (err) {
        // 👇 ช่วยให้เห็น error จริงใน console ทันที
        console.error("listPlayersByToken error:", err?.sqlMessage || err?.message, {
            code: err?.code,
            errno: err?.errno,
            sqlState: err?.sqlState
        });
        return res.status(500).json({ ok: false, error: "Internal Server Error" });
    } finally {
        conn.release();
    }
};

export const removePlayer = async (req, res) => {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const playerId = Number(req.params.playerId)  // ✅ แปลงเป็นตัวเลข

        await conn.beginTransaction()

        const [g] = await conn.query(
            'SELECT id, status FROM games WHERE name = ? LIMIT 1',
            [token]
        )
        if (!g.length) {
            await conn.rollback()
            return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' })
        }
        const game = g[0]

        if (game.status !== 'lobby') {
            await conn.rollback()
            return res.status(400).json({ ok: false, error: 'เกมเริ่มแล้ว ลบผู้เล่นไม่ได้' })
        }

        const [rows] = await conn.query(
            'SELECT id, is_host FROM game_players WHERE id = ? AND game_id = ? LIMIT 1',
            [playerId, game.id]
        )
        if (!rows.length) {
            await conn.rollback()
            return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่นนี้' })
        }
        if (rows[0].is_host === 1) {
            await conn.rollback()
            return res.status(409).json({ ok: false, error: 'ลบหัวห้องไม่ได้' })
        }

        await conn.query(
            'DELETE FROM game_players WHERE id = ? AND game_id = ?',
            [playerId, game.id]
        )

        const [players] = await conn.query(
            `SELECT
         id,
         player_name,
         role_id,
         is_alive,
         IFNULL(is_host, 0) AS is_host,
         created_at
       FROM game_players
       WHERE game_id = ?
       ORDER BY IF(is_host = 1, 0, 1), created_at ASC`,
            [game.id]
        )

        await conn.commit()

        // ✅ broadcast เฉพาะห้องนี้
        const io = req.app.get('io')
        io.to(token.toUpperCase()).emit('players:update', {
            token: token.toUpperCase(),
            players,
            ts: Date.now(),
        })

        return res.json({ ok: true, players })
    } catch (err) {
        console.error(err)
        try { await conn.rollback() } catch { }
        return res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}

export const joinGame = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const rawToken = String(req.params.token || '');
        const token = rawToken.toUpperCase();
        const playerNameRaw = String(req.body.playerName || '');
        const playerName = playerNameRaw.trim();

        if (!playerName) {
            return res.status(400).json({ ok: false, error: "กรุณากรอกชื่อ" });
        }

        await conn.beginTransaction();

        // หาเกม
        const [games] = await conn.query(
            "SELECT id, status FROM games WHERE name = ? LIMIT 1",
            [token]
        );
        if (!games.length) {
            await conn.rollback();
            return res.status(404).json({ ok: false, error: "ไม่พบห้องนี้" });
        }
        const game = games[0];

        if (game.status !== 'lobby') {
            await conn.rollback();
            return res.status(400).json({ ok: false, error: "เกมเริ่มไปแล้ว" });
        }

        // เช็กชื่อซ้ำในเกมเดียวกัน (case-insensitive)
        const [dup] = await conn.query(
            `SELECT id FROM game_players
       WHERE game_id = ? AND LOWER(TRIM(player_name)) = LOWER(TRIM(?))
       LIMIT 1`,
            [game.id, playerName]
        );
        if (dup.length) {
            await conn.rollback();
            return res.status(409).json({ ok: false, error: "มีคนใช้ชื่อนี้แล้ว เลือกชื่ออื่นนะ" });
        }

        // Insert
        const [result] = await conn.query(
            `INSERT INTO game_players (game_id, player_name, role_id, is_alive)
       VALUES (?, ?, NULL, 1)`,
            [game.id, playerName]
        );

        await conn.commit();
        const io = req.app.get('io')
        io.to(token).emit('players:update', { token })

        return res.json({ ok: true, playerId: result.insertId, gameId: game.id });
    } catch (err) {
        console.error(err);
        try { await conn.rollback(); } catch { }
        return res.status(500).json({ ok: false, error: "Internal Server Error" });
    } finally {
        conn.release();
    }
};

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function buildComposition(playerCount) {
    if (playerCount < 6) {
        throw new Error('ต้องมีผู้เล่นอย่างน้อย 6 คน');
    }
    if (playerCount === 6) {
        return ['Alpha', 'Doctor', 'Police', 'Human', 'Human', 'Human'];
    }
    if (playerCount === 7) {
        return ['Alpha', 'Doctor', 'Police', 'Hunter', 'Human', 'Human', 'Human'];
    }
    if (playerCount === 8) {
        return ['Alpha', 'Carrier', 'Doctor', 'Police', 'Inspector', 'Human', 'Human', 'Human'];
    }
    if (playerCount === 9) {
        return ['Alpha', 'Carrier', 'Doctor', 'Police', 'Hunter', 'Inspector', 'Human', 'Human', 'Human'];
    }
    // >= 10
    const base9 = ['Alpha', 'Carrier', 'Doctor', 'Police', 'Hunter', 'Inspector', 'Human', 'Human', 'Human'];
    const comp10 = [...base9, 'Madman']; // ใส่ Madman เพื่อเพิ่มความปั่น
    const extraHumans = Math.max(0, playerCount - 10);
    return [...comp10, ...Array(extraHumans).fill('Human')];
}

const ROLE_NAME_TO_CODE = {
    Alpha: 'ALPHA',
    Carrier: 'CARRIER',
    Doctor: 'DOCTOR',
    Police: 'POLICE',
    Inspector: 'INSPECTOR',
    Hunter: 'HUNTER',
    Madman: 'MADMAN',
    Human: 'HUMAN',
};

export const pendingGame = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const token = String(req.params.token || '').toUpperCase();
        const playerId = Number(req.body?.playerId);
        if (!Number.isInteger(playerId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid playerId' });
        }

        await conn.beginTransaction();

        const [g] = await conn.query('SELECT id, status FROM games WHERE name=? LIMIT 1', [token]);
        if (!g.length) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' }); }
        const game = g[0];

        if (game.status !== 'lobby') {
            await conn.rollback();
            return res.status(400).json({ ok: false, error: 'เกมเริ่มไปแล้ว' });
        }

        const [me] = await conn.query(
            'SELECT is_host FROM game_players WHERE id=? AND game_id=? LIMIT 1',
            [playerId, game.id]
        );
        if (!me.length || me[0].is_host !== 1) {
            await conn.rollback();
            return res.status(403).json({ ok: false, error: 'เฉพาะหัวห้องเท่านั้นที่เริ่มได้' });
        }

        const [pcRows] = await conn.query('SELECT COUNT(*) AS c FROM game_players WHERE game_id=?', [game.id]);
        const playerCount = Number(pcRows[0].c || 0);
        if (playerCount < 6) {
            await conn.rollback();
            return res.status(400).json({ ok: false, error: 'ต้องมีผู้เล่นอย่างน้อย 6 คน' });
        }

        const [players] = await conn.query(
            'SELECT id FROM game_players WHERE game_id=? ORDER BY created_at ASC, id ASC',
            [game.id]
        );
        const playerIds = players.map(p => p.id);

        const composition = buildComposition(playerCount);
        if (composition.length !== playerIds.length) {
            await conn.rollback();
            return res.status(500).json({ ok: false, error: 'จำนวน role ไม่ตรงกับจำนวนผู้เล่น' });
        }

        // ===== แก้ตรงนี้ให้ใช้ code =====
        const roleCodes = composition.map(n => ROLE_NAME_TO_CODE[n]);
        const uniqueCodes = [...new Set(roleCodes)];

        const [roleRows] = await conn.query(
            `SELECT id, code, team_id, undetectable_as_human
     FROM roles
    WHERE code IN (${uniqueCodes.map(() => '?').join(',')})`,
            uniqueCodes
        )

        const codeToMeta = new Map(
            roleRows.map(r => [
                r.code,
                { id: r.id, teamId: Number(r.team_id), undetect: Number(r.undetectable_as_human) === 1 }
            ])
        )

        const missingCodes = uniqueCodes.filter(c => !codeToMeta.has(c))
        if (missingCodes.length) {
            await conn.rollback()
            return res.status(500).json({ ok: false, error: 'ไม่พบ role codes: ' + missingCodes.join(', ') })
        }

        shuffle(playerIds);
        const roleIds = roleCodes.map(code => codeToMeta.get(code).id);

        for (let i = 0; i < playerIds.length; i++) {
            const pid = playerIds[i]
            const code = roleCodes[i]                    // เช่น 'HUNTER','POLICE',...
            const meta = codeToMeta.get(code)            // { id, teamId, undetect }
            const rid = meta.id

            // Hunter ได้กระสุน 1 นัด, ที่เหลือ 0
            const bullets = (code === 'HUNTER') ? 1 : 0

            // ค่าให้ Inspector เห็น “ดี/ไม่ดี”
            // - ถ้า undetect = true (เช่นพวกที่ตั้งให้หลบเป็นชาวบ้าน) ⇒ ดี
            // - teamId = 1 (Zombie) หรือ 3 (Madman) ⇒ ไม่ดี
            // - อื่น ๆ ⇒ ดี
            const inspectorIsGood = meta.undetect ? 1 : ((meta.teamId === 1 || meta.teamId === 3) ? 0 : 1)

            await conn.query(
                'UPDATE game_players SET role_id=?, bullets_remaining=?, inspector_is_good=? WHERE id=?',
                [rid, bullets, inspectorIsGood, pid]
            )
        }

        // รวมจำนวนต่อ role_id ของเกมนี้
        const countsMap = new Map();
        for (const rid of roleIds) {
            countsMap.set(rid, (countsMap.get(rid) || 0) + 1);
        }

        // เคลียร์สแนปช็อตเดิมของเกมนี้ (กันค่าซ้ำถ้ามีการกดเริ่มซ้ำ)
        await conn.query('DELETE FROM game_role_allocations WHERE game_id=?', [game.id]);

        // bulk insert สแนปช็อตใหม่
        const rows = [...countsMap.entries()].map(([roleId, allocated_count]) => [game.id, roleId, allocated_count]);
        if (rows.length) {
            await conn.query(
                'INSERT INTO game_role_allocations (game_id, role_id, allocated_count) VALUES ' +
                rows.map(() => '(?,?,?)').join(','),
                rows.flat()
            );
        }

        await conn.query(
            "UPDATE games SET status='pending', current_day=1 WHERE id=?",
            [game.id]
        );
        try {
            await conn.query('UPDATE games SET player_count=? WHERE id=?', [playerCount, game.id]);
        } catch (_) { }

        await conn.commit()

        const io = req.app.get('io')

        // แจ้งเฉพาะห้องนี้
        io.to(token).emit('game:started', { token, ts: Date.now() })
        io.to(token).emit('players:update', { token, reason: 'started', ts: Date.now() })

        res.json({ ok: true })
    } catch (e) {
        console.error('startGame error:', e)
        try { await conn.rollback() } catch { }
        res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally {
        conn.release()
    }
}

export const getGameStatus = async (req, res) => {
    const conn = await pool.getConnection()
    try {
        const token = String(req.params.token || '').toUpperCase()
        const [g] = await conn.query(
            "SELECT status, current_day, current_phase FROM games WHERE name=? LIMIT 1",
            [token]
        )
        if (!g.length) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' })
        res.json({ ok: true, ...g[0] })
    } catch (e) {
        console.error(e); res.status(500).json({ ok: false, error: 'Internal Server Error' })
    } finally { conn.release() }
}

export const getPlayerById = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const token = String(req.params.token || '').toUpperCase();
        const playerId = Number(req.params.playerId);
        if (!Number.isInteger(playerId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid playerId' });
        }

        const [g] = await conn.query(
            'SELECT id FROM games WHERE name=? LIMIT 1',
            [token]
        );
        if (!g.length) return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' });
        const gameId = g[0].id;

        const [rows] = await conn.query(
            `SELECT
         gp.id          AS player_id,
         gp.player_name AS player_name,
         gp.is_alive,
         gp.is_host,
         gp.is_ready,            -- ✅ ต้องมีบรรทัดนี้
         gp.role_id,
         r.code        AS role_code,
         r.name_th     AS role_name_th,
         r.description AS role_description
       FROM game_players gp
       LEFT JOIN roles r ON r.id = gp.role_id
       WHERE gp.id = ? AND gp.game_id = ?
       LIMIT 1`,
            [playerId, gameId]
        );

        if (!rows.length) {
            return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่นในห้องนี้' });
        }

        return res.json({ ok: true, player: rows[0] });
    } catch (e) {
        console.error(e);
        return res.status(500).json({ ok: false, error: 'Internal Server Error' });
    } finally {
        conn.release();
    }
};

export const setPlayerReady = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const token = String(req.params.token || '').toUpperCase();
        const playerId = Number(req.params.playerId);
        const { ready } = req.body;

        if (!Number.isInteger(playerId)) {
            return res.status(422).json({ ok: false, error: 'missing/invalid playerId' });
        }
        const readyVal = Number(!!ready);

        await conn.beginTransaction();

        const [g] = await conn.query('SELECT id, status FROM games WHERE name=? LIMIT 1', [token]);
        if (!g.length) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบห้องนี้' }); }
        const game = g[0];

        if (game.status !== 'pending') {
            await conn.rollback();
            return res.status(400).json({ ok: false, error: 'เกมเริ่มแล้ว กดพร้อมไม่ได้' });
        }

        const [p] = await conn.query('SELECT id FROM game_players WHERE id=? AND game_id=? LIMIT 1', [playerId, game.id]);
        if (!p.length) { await conn.rollback(); return res.status(404).json({ ok: false, error: 'ไม่พบผู้เล่นในห้องนี้' }); }

        await conn.query('UPDATE game_players SET is_ready=? WHERE id=?', [readyVal, playerId]);

        const [[sum]] = await conn.query(
            `SELECT SUM(is_ready=1) AS ready, COUNT(*) AS total
       FROM game_players WHERE game_id=?`,
            [game.id]
        );

        await conn.commit();

        const io = req.app.get('io');
        // แจ้งเปลี่ยนสถานะคนที่กด
        io.to(token).emit('players:update', { token, reason: 'ready-changed', playerId, is_ready: readyVal, ts: Date.now() });

        // ถ้าทุกคนพร้อม → ตั้งนับถอยหลัง + เริ่มเกมอัตโนมัติเมื่อครบเวลา
        if (game.status === 'pending' && Number(sum.ready) === Number(sum.total) && sum.total >= 1) {
            scheduleCountdown({
                gameId: game.id,
                token,
                seconds: 5, // ให้ตรงกับ client
                startGameInternal, // ฟังก์ชันภายในด้านบน
                io
            });
        } else {
            // ยังไม่ครบ/มีคนยกเลิก → ยกเลิกนับถอยหลังถ้ากำลังนับอยู่
            cancelCountdown({ gameId: game.id, token, io });
        }

        return res.json({ ok: true, playerId, is_ready: readyVal });
    } catch (e) {
        try { await pool.query('ROLLBACK') } catch { }
        console.error(e);
        return res.status(500).json({ ok: false, error: 'Internal Server Error' });
    } finally {
        conn.release();
    }
};

export async function startGameInternal({ gameId, token, reason = '' }) {
    const conn = await pool.getConnection()
    try {
        await conn.beginTransaction()

        // เช็กว่าเกมอยู่สถานะพร้อมเริ่ม
        const [[g]] = await conn.query(
            'SELECT status FROM games WHERE id=? LIMIT 1',
            [gameId]
        )
        if (!g) { await conn.rollback(); return }
        if (g.status !== 'pending') { await conn.rollback(); return }

        // อัปเดตสถานะเกมและ phase ปัจจุบัน
        await conn.query(
            "UPDATE games SET status='game', current_phase='night' WHERE id=? AND status='pending'",
            [gameId]
        )

        // บันทึก phase คืนที่ 1 (night) และเวลาเริ่ม
        // หมายเหตุ: มี UNIQUE (game_id, day_number, phase) แล้ว
        // ใช้ ON DUPLICATE เพื่อกันกรณีมีแถวนี้อยู่แล้ว
        await conn.query(
            `
      INSERT INTO phases (game_id, day_number, phase, started_at)
      VALUES (?, 1, 'night', NOW())
      ON DUPLICATE KEY UPDATE
        started_at = VALUES(started_at),
        ended_at = NULL
      `,
            [gameId]
        )

        // โหลดรายชื่อผู้เล่นหลังเริ่มเกม
        const [playersAfter] = await conn.query(
            `SELECT id, player_name, role_id, is_alive, IFNULL(is_host,0) AS is_host, created_at
       FROM game_players
       WHERE game_id=?
       ORDER BY IF(is_host=1,0,1), created_at ASC`,
            [gameId]
        )

        await conn.commit()

        // ยิง socket events
        // ... หลัง commit แล้ว
        const io = globalThis.appIo || null
        if (io) {
            const ts = Date.now()
            const T = String(token).toUpperCase()

            io.to(T).emit('game:started', { token: T, reason, ts })
            io.to(T).emit('players:update', { token: T, players: playersAfter, reason: 'game-started', ts })
            io.to(T).emit('phase:started', {
                token: T,
                gameId,
                dayNumber: 1,
                phase: 'night',
                startedAt: new Date().toISOString(),
                ts
            })

            // ✅ เริ่มลำดับกลางคืนทันที + รอให้ตั้ง endAt สำเร็จ
            try {
                if (typeof globalThis.runNight === 'function') {
                    await globalThis.runNight(io, T)            // ใช้ await ให้ชัวร์
                } else {
                    // fallback ชั่วคราว (แต่ควรหลีกเลี่ยง broadcast ทั้งเซิร์ฟเวอร์)
                    io.to(T).emit('night:server:ready', { token: T, ts })
                    io.sockets.emit('night:start', { token: T })
                }
            } catch (err) {
                console.error('runNight failed:', err)
                // แจ้ง client ให้รู้ว่าล้มเหลว (optional)
                io.to(T).emit('role:cancel', { token: T, ts: Date.now() })
            }
        }
    } catch (e) {
        try { await conn.rollback() } catch { }
        console.error('startGameInternal error:', e)
    } finally {
        conn.release()
    }
}