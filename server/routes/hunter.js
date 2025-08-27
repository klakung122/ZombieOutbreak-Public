import express from 'express'
import { hunterShoot, getMyHunterStatus } from '../controllers/actions.hunter.js'

const router = express.Router()

router.post('/:token/actions/hunter', hunterShoot)

router.get('/:token/actions/hunter', getMyHunterStatus)

export default router