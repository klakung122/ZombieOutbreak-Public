import express from 'express'
import { castVote } from '../controllers/actions.js'

const router = express.Router()

router.post('/:token/actions/vote', castVote)

export default router