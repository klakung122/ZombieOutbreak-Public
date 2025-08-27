import React from 'react'
import PoliceCard from './roles/PoliceCard'
import InspectorCard from './roles/InspectorCard'
import HunterCard from './roles/HunterCard'
import DoctorCard from './roles/DoctorCard'
import AlphaCard from './roles/AlphaCard'

// map โค้ด -> คอมโพเนนต์ปกติ
const MAP = {
    POLICE: PoliceCard,
    INSPECTOR: InspectorCard,
    HUNTER: HunterCard,
    DOCTOR: DoctorCard,
    ALPHA: AlphaCard,
}

export default function RoleCardByCode({ code, ...rest }) {
    const Comp = MAP[String(code || '').toUpperCase()]
    if (!Comp) return null
    return <Comp {...rest} />
}