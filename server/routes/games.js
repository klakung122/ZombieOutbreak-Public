import express from "express";
import { createGame, listPlayersByToken, joinGame, removePlayer } from "../controllers/gameController.js";

const router = express.Router()

router.post("/", createGame);
router.get("/:token/players", listPlayersByToken);
router.delete('/:token/players/:playerId', removePlayer)
router.post("/:token/join", joinGame)

export default router