// routes.js (ตัวอย่าง)
import express from 'express'
import { policeJail, getMyPoliceJail, getMyPoliceJailLastNight } from '../controllers/actions.police.js'

const router = express.Router()

router.post('/:token/actions/police', policeJail)
router.get('/:token/actions/police', getMyPoliceJail)
router.get('/:token/actions/police/last-night', getMyPoliceJailLastNight)

export default router
