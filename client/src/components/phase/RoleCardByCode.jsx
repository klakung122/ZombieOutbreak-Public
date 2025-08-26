import React from 'react'
import PoliceCard from './roles/PoliceCard'
import DoctorCard from './roles/DoctorCard'
import AlphaCard from './roles/AlphaCard'

// map โค้ด -> คอมโพเนนต์ปกติ
const MAP = {
    POLICE: PoliceCard,
    INSPECTOR: '',
    HUNTER: '',
    DOCTOR: DoctorCard,
    ALPHA: AlphaCard,
}

export default function RoleCardByCode({ code, ...rest }) {
    const key = String(code || '').toUpperCase()
    const Comp = MAP[key]
    if (!Comp) return null   // หรือจะคืน Pending UI ก็ได้
    return <Comp {...rest} />
}