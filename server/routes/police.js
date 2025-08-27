// routes.js (ตัวอย่าง)
import express from 'express'
import { policeJail, getMyPoliceJail } from '../controllers/actions.police.js'

const router = express.Router()

router.post('/:token/actions/police', policeJail)
router.get('/:token/actions/police', getMyPoliceJail)

export default router
