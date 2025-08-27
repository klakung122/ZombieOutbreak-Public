// routes.js
import express from 'express'
import { alphaBite, getMyAlphaBite } from '../controllers/actions.alpha.js'

const router = express.Router()

router.post('/:token/actions/alpha', alphaBite)
router.get('/:token/actions/alpha', getMyAlphaBite)

export default router