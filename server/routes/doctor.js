import express from 'express'
import { doctorProtect, getMyDoctorProtect } from "../controllers/actions.doctor.js"

const router = express.Router()

router.post('/:token/actions/doctor', doctorProtect)
router.get('/:token/actions/doctor', getMyDoctorProtect)

export default router
