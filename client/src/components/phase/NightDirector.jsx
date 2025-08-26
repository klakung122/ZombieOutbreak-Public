// NightDirector.jsx (server-driven, hardened)
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { CountdownCircleTimer } from 'react-countdown-circle-timer'
import { socket } from '../../socket'

/**
 * Props:
 *  - token
 *  - phase: 'night' | 'day'
 *  - getNowMs?: () => number   // ถ้าไม่ส่งมา จะ fallback เป็น Date.now()
 */
export default function NightDirector({ token, phase, getNowMs }) {
    const safeNowMs = useCallback(() => {
        try {
            const v = getNowMs ? getNowMs() : Date.now()
            return Number.isFinite(v) ? v : Date.now()
        } catch {
            return Date.now()
        }
    }, [getNowMs])

    const [open, setOpen] = useState(false)
    const [roleCode, setRoleCode] = useState(null)
    const [roleEndAt, setRoleEndAt] = useState(null)
    const [key, setKey] = useState(0)

    const label = useMemo(() => ({
        POLICE: 'ตำรวจ (Police) ทำงาน',
        INSPECTOR: 'ผู้ตรวจ (Inspector) ทำงาน',
        HUNTER: 'นักล่า (Hunter) ทำงาน',
        DOCTOR: 'หมอ (Doctor) ทำงาน',
        ALPHA: 'ซอมบี้ (Zombie) ทำงาน',
    }), [])

    const sameRoom = useCallback(
        (t) => String(t || '').toUpperCase() === String(token || '').toUpperCase(),
        [token]
    )

    useEffect(() => {
        const onBegin = ({ token: t, roleCode, endAt }) => {
            if (!sameRoom(t)) return
            setRoleCode(roleCode || null)
            setRoleEndAt(Number(endAt) || null)
            setKey(k => k + 1)
            setOpen(true)
        }

        const onCancel = ({ token: t }) => {
            if (!sameRoom(t)) return
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
            setKey(k => k + 1)
        }

        const onNone = ({ token: t }) => {
            if (!sameRoom(t)) return
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
        }

        socket.on('role:begin', onBegin)
        socket.on('role:cancel', onCancel)
        socket.on('night:sequence:done', onCancel)
        socket.on('role:none', onNone)

        // เข้าห้อง + ขอสถานะล่าสุด
        const T = String(token || '').toUpperCase()
        if (T) {
            socket.emit('room:join', T)
            socket.emit('role:query', T)
        }

        const onConnect = () => {
            if (T) {
                socket.emit('room:join', T)
                socket.emit('role:query', T)
            }
        }
        socket.on('connect', onConnect)

        const onVis = () => {
            if (document.visibilityState === 'visible' && T) {
                socket.emit('role:query', T)
            }
        }
        document.addEventListener('visibilitychange', onVis)

        return () => {
            socket.off('role:begin', onBegin)
            socket.off('role:cancel', onCancel)
            socket.off('night:sequence:done', onCancel)
            socket.off('role:none', onNone)
            socket.off('connect', onConnect)
            document.removeEventListener('visibilitychange', onVis)
        }
    }, [sameRoom, token])

    // รีเซ็ต/ปิดเมื่อไม่ใช่กลางคืน
    useEffect(() => {
        if (phase !== 'night') {
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
            setKey(k => k + 1)
        }
    }, [phase])

    // --- Fallback แสดง overlay แม้ยังคำนวน remain ไม่ได้ ---
    if (!open) return null

    const endAtNum = Number(roleEndAt)
    const code = roleCode ? String(roleCode).toUpperCase() : ''

    const remainRaw = endAtNum ? (endAtNum - safeNowMs()) / 1000 : 0
    const remain = Number.isFinite(remainRaw) ? Math.ceil(remainRaw) : 0
    const ROLE_SECONDS = 30

    return (
        <div className="night-director-overlay">
            <div className="night-director-card">
                <div style={{ marginBottom: 10 }}>
                    {label[code] || (code ? code : 'กำลังเตรียมบทบาท...')}
                </div>

                {(endAtNum && remain > 0 &&
                    <CountdownCircleTimer
                        key={key}
                        isPlaying
                        duration={ROLE_SECONDS}                 // เริ่มจากเวลาคงเหลือจริง
                        initialRemainingTime={remain}
                        size={170}
                        strokeWidth={12}
                        colors="#616161"
                        trailColor="rgba(0,0,0,.12)"
                        onComplete={() => ({ shouldRepeat: false })}
                    >
                        {({ remainingTime }) => <span className="countdown">{remainingTime}</span>}
                    </CountdownCircleTimer>
                )}
            </div>
        </div>
    )
}