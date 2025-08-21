import pool from "../db.js"

export const createGame = async (req, res) => {
    const conn = await pool.getConnection();
    try {
        const { playerName, gameMode, infectionMode } = req.body;

        // หา mode_id
        const [modes] = await conn.query(
            "SELECT id FROM game_modes WHERE code = ? LIMIT 1",
            [gameMode?.toUpperCase()]
        );
        const modeId = modes.length ? modes[0].id : null;

        // หา infection_mode_id
        let infectionModeId = 1;
        let infectionPercent = 100;
        if (infectionMode === "100") {
            infectionModeId = 1;
            infectionPercent = 100;
        } else if (infectionMode === "zombie-based") {
            infectionModeId = 2;
            infectionPercent = 0; // default
        }

        // gen token ไม่ซ้ำ
        function generateToken(length = 5) {
            const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
            let result = "";
            for (let i = 0; i < length; i++) {
                result += chars.charAt(Math.floor(Math.random() * chars.length));
            }
            return result;
        }
        async function generateUniqueToken() {
            // กันชน name ซ้อนกับเกมที่มีอยู่
            let token = generateToken(5);
            // ลูปจนกว่าจะไม่ซ้ำ (โอกาสซ้ำน้อยมาก แต่ทำให้ชัวร์)
            // ใช้ LIMIT เพื่อความไว
            // หมายเหตุ: ใส่ index ที่ games.name ด้วยจะเร็วขึ้น
            // CREATE UNIQUE INDEX uq_games_name ON games(name);
            // (ถ้าใส่ UNIQUE แล้ว จะรับประกันชั้น DB อีกชั้นหนึ่ง)
            let tries = 0;
            while (tries < 5) {
                const [dup] = await conn.query(
                    "SELECT 1 FROM games WHERE name = ? LIMIT 1",
                    [token]
                );
                if (!dup.length) return token;
                token = generateToken(5);
                tries++;
            }
            return token; // ปล่อยไป ถ้าโชคร้ายจริงๆ ให้ UNIQUE ที่ DB ช่วยกันอีกชั้น
        }

        const token = await generateUniqueToken();

        await conn.beginTransaction();

        // insert เกม
        const [gameResult] = await conn.query(
            `INSERT INTO games (name, status, mode_id, infection_mode_id, infection_percent)
       VALUES (?, 'lobby', ?, ?, ?)`,
            [token, modeId, infectionModeId, infectionPercent]
        );
        const gameId = gameResult.insertId;

        // insert player แรกเป็น host
        const [playerResult] = await conn.query(
            `INSERT INTO game_players (game_id, player_name, role_id, is_alive, is_host)
       VALUES (?, ?, NULL, 1, 1)`,
            [gameId, playerName]
        );
        const playerId = playerResult.insertId;

        await conn.commit();
        res.json({ ok: true, gameId, token, playerId, isHost: true });
    } catch (err) {
        console.error(err);
        try { await conn.rollback(); } catch { }
        res.status(500).json({ ok: false, error: "Internal Server Error" });
    } finally {
        conn.release();
    }
};

export const listPlayersByToken = async (req, res) => {
    const conn = await pool.getConnection()
    try {
        const { token } = req.params

        const [g] = await conn.query(
            "SELECT id FROM games WHERE name = ? LIMIT 1",
            [token]
        )
        if (!g.length) {
            return res.status(404).json({ ok: false, error: "ไม่พบห้องนี้" })
        }
        const gameId = g[0].id

        // คืน is_host (NULL => 0) และเรียงให้ host มาก่อน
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
            [gameId]
        )

        res.json({ ok: true, players })
    } catch (err) {
        console.error(err)
        res.status(500).json({ ok: false, error: "Internal Server Error" })
    } finally {
        conn.release()
    }
}

export const removePlayer = async (req, res) => {
    const conn = await pool.getConnection()
    try {
        const { token, playerId } = req.params

        await conn.beginTransaction()

        // หาเกมจาก token
        const [g] = await conn.query(
            "SELECT id, status FROM games WHERE name = ? LIMIT 1",
            [token]
        )
        if (!g.length) {
            await conn.rollback()
            return res.status(404).json({ ok: false, error: "ไม่พบห้องนี้" })
        }
        const game = g[0]

        // (แนะนำ) ลบได้เฉพาะตอน lobby
        if (game.status !== 'lobby') {
            await conn.rollback()
            return res.status(400).json({ ok: false, error: "เกมเริ่มแล้ว ลบผู้เล่นไม่ได้" })
        }

        // เช็คผู้เล่นเป้าหมาย
        const [rows] = await conn.query(
            "SELECT id, is_host FROM game_players WHERE id = ? AND game_id = ? LIMIT 1",
            [playerId, game.id]
        )
        if (!rows.length) {
            await conn.rollback()
            return res.status(404).json({ ok: false, error: "ไม่พบผู้เล่นนี้" })
        }
        if (rows[0].is_host === 1) {
            await conn.rollback()
            return res.status(409).json({ ok: false, error: "ลบหัวห้องไม่ได้" })
        }

        // ลบผู้เล่น
        await conn.query(
            "DELETE FROM game_players WHERE id = ? AND game_id = ?",
            [playerId, game.id]
        )

        // รายชื่ออัปเดต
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

        // broadcast ไปห้องนี้
        const io = req.app.get('io')
        io.emit('players:update', { token });

        res.json({ ok: true, players })
    } catch (err) {
        console.error(err)
        try { await conn.rollback() } catch { }
        res.status(500).json({ ok: false, error: "Internal Server Error" })
    } finally {
        conn.release()
    }
}

export const joinGame = async (req, res) => {
    const conn = await pool.getConnection()
    try {
        const { token } = req.params
        const { playerName } = req.body

        const [games] = await conn.query(
            "SELECT id, status FROM games WHERE name = ? LIMIT 1",
            [token]
        )
        if (!games.length) {
            return res.status(404).json({ ok: false, error: "Game not found" })
        }
        const game = games[0]

        if (game.status !== 'lobby') {
            return res.status(400).json({ ok: false, error: "Game already started" })
        }

        const [result] = await conn.query(
            `INSERT INTO game_players (game_id, player_name, role_id, is_alive)
       VALUES (?, ?, NULL, 1)`,
            [game.id, playerName]
        )

        // ดึงรายชื่อผู้เล่นล่าสุด
        const [players] = await conn.query(
            `SELECT id, player_name AS name, is_alive
       FROM game_players
       WHERE game_id = ?
       ORDER BY id ASC`,
            [game.id]
        )

        await conn.commit();
        const io = req.app.get('io');
        io.emit('players:update', { token });

        res.json({ ok: true, playerId: result.insertId, gameId: game.id })
    } catch (err) {
        console.error(err)
        res.status(500).json({ ok: false, error: "Internal Server Error" })
    } finally {
        conn.release()
    }
}