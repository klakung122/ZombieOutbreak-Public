// NightDirector.jsx (server-driven, hardened)
import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { socket } from '../../socket'
import RoleCardByCode from './RoleCardByCode'
import { playRoleCue } from '../../utils/sfx'

export default function NightDirector({ token, phase, getNowMs, myRole, isAlive = true, players = [], meId, }) {
    const safeNowMs = useCallback(() => {
        try {
            const v = getNowMs ? getNowMs() : Date.now()
            return Number.isFinite(v) ? v : Date.now()
        } catch { return Date.now() }
    }, [getNowMs])

    const [open, setOpen] = useState(false)
    const [roleCode, setRoleCode] = useState(null)
    const [roleEndAt, setRoleEndAt] = useState(null)
    const lastBeginSigRef = useRef(null)
    const lastSleepSigRef = useRef(null)

    const AUDIENCE = useMemo(() => ({
        POLICE: ['POLICE'],
        INSPECTOR: ['INSPECTOR'],
        HUNTER: ['HUNTER'],
        DOCTOR: ['DOCTOR'],
        ALPHA: ['ALPHA'],
    }), [])

    const my = (myRole || '').toUpperCase()

    const isAudience = useCallback((activeCode) => {
        const active = String(activeCode || '').toUpperCase()
        const group = AUDIENCE[active] || [active]
        return group.includes(my)
    }, [AUDIENCE, my])

    const sameRoom = useCallback(
        (t) => String(t || '').toUpperCase() === String(token || '').toUpperCase(),
        [token]
    )

    useEffect(() => {
        const onBegin = ({ token: t, roleCode, endAt }) => {
            if (!sameRoom(t)) return
            setRoleCode(roleCode || null)
            setRoleEndAt(Number(endAt) || null)
            // โชว์เฉพาะคนที่เป็นบทนั้นและยังมีชีวิต
            setOpen(isAlive && isAudience(roleCode))
            const sig = `${String(roleCode || '').toUpperCase()}:${Number(endAt) || 0}`
            if (sig !== lastBeginSigRef.current) {
                playRoleCue(roleCode, 'wake')
                lastBeginSigRef.current = sig
                lastSleepSigRef.current = null
            }
        }

        const onCancel = ({ token: t }) => {
            if (!sameRoom(t)) return
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
            lastBeginSigRef.current = null
            lastSleepSigRef.current = null
        }

        const onNone = ({ token: t }) => {
            if (!sameRoom(t)) return
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
            lastBeginSigRef.current = null
            lastSleepSigRef.current = null
        }

        const onRoleAudio = ({ token: t, roleCode, type }) => {
            if (!sameRoom(t)) return
            if (type !== 'sleep') return
            const sig = `${String(roleCode || '').toUpperCase()}:${Number(roleEndAt) || 0}:sleep`
            if (sig !== lastSleepSigRef.current) {
                playRoleCue(roleCode, 'sleep')
                lastSleepSigRef.current = sig
            }
        }

        socket.on('role:begin', onBegin)
        socket.on('role:cancel', onCancel)
        socket.on('night:sequence:done', onCancel)
        socket.on('role:none', onNone)
        socket.on('role:audio', onRoleAudio)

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
            socket.off('role:audio', onRoleAudio)
            socket.off('connect', onConnect)
            document.removeEventListener('visibilitychange', onVis)
        }
        // ⬇️ ใส่ deps ให้ครบ เพราะใช้ isAudience/isAlive ใน handler
    }, [sameRoom, token, isAudience, isAlive])

    // ปิด overlay เมื่อออกจากกลางคืน
    useEffect(() => {
        if (phase !== 'night') {
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
            lastBeginSigRef.current = null
            lastSleepSigRef.current = null
        }
    }, [phase])

    if (!open) return null

    const endAtNum = Number(roleEndAt)
    const code = roleCode ? String(roleCode).toUpperCase() : ''
    const remainRaw = endAtNum ? (endAtNum - safeNowMs()) / 1000 : 0
    const remain = Number.isFinite(remainRaw) ? Math.ceil(remainRaw) : 0

    // gate ขั้นสุดท้าย กันเผื่อหลุดเงื่อนไข
    if (!roleEndAt || !roleCode || !isAlive || !isAudience(roleCode)) return null

    return (
        <>
            <RoleCardByCode
                token={token}
                code={code}
                remain={remain}
                endAtNum={endAtNum}
                timerKey={`${code}-${endAtNum}`}
                players={players}
                meId={meId}
            />
        </>
    )
}