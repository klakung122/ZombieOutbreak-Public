import express from "express";
import { createGame, listPlayersByToken, joinGame, removePlayer, pendingGame, getGameStatus, getPlayerById, setPlayerReady } from "../controllers/gameController.js";

const router = express.Router()

function validateTokenFormat(req, res, next) {
    const { token } = req.params
    if (!/^[A-Z0-9]{5}$/.test(token)) {
        return res.status(400).json({ ok: false, error: 'รูปแบบโทเคนไม่ถูกต้อง' })
    }
    next()
}

router.post("/", createGame);
router.get("/:token/players", validateTokenFormat, listPlayersByToken);
router.delete('/:token/players/:playerId', validateTokenFormat, removePlayer)
router.post("/:token/join", validateTokenFormat, joinGame)
router.post('/:token/pending', validateTokenFormat, pendingGame);
router.get('/:token/status', validateTokenFormat, getGameStatus)
router.get('/:token/players/:playerId', getPlayerById);
router.patch('/:token/players/:playerId/ready', setPlayerReady);

export default router