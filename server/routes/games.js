import express from "express";
import { createGame, listPlayersByToken, joinGame } from "../controllers/gameController.js";

const router = express.Router()

router.post("/", createGame);
router.get("/:token/players", listPlayersByToken);
router.post("/:token/join", joinGame)

export default router