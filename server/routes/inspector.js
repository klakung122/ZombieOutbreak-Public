// routes.js (ตัวอย่าง)
import express from 'express'
import { inspectorInspect, getMyInspectTonight } from '../controllers/actions.inspector.js'

const router = express.Router()

router.post('/:token/actions/inspector', inspectorInspect)

router.get('/:token/actions/inspector', getMyInspectTonight)

export default router