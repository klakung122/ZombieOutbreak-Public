import express from 'express'
import { doctorProtect, getMyDoctorProtect, getLastNightProtects } from "../controllers/actions.doctor.js"

const router = express.Router()

router.post('/:token/actions/doctor', doctorProtect)
router.get('/:token/actions/doctor', getMyDoctorProtect)
router.get('/:token/last-night-protects', getLastNightProtects)

export default router
