// NightDirector.jsx (server-driven, hardened)
import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { socket } from '../../socket'
import RoleCardByCode from './RoleCardByCode'
import { playRoleSfx } from '../../utils/sfx'

export default function NightDirector({ token, phase, getNowMs, myRole, isAlive = true, players = [], meId, isHost = false, }) {
    const safeNowMs = useCallback(() => {
        try {
            const v = getNowMs ? getNowMs() : Date.now()
            return Number.isFinite(v) ? v : Date.now()
        } catch { return Date.now() }
    }, [getNowMs])

    const [open, setOpen] = useState(false)
    const [roleCode, setRoleCode] = useState(null)
    const [roleEndAt, setRoleEndAt] = useState(null)
    const [roleTick, setRoleTick] = useState(0)
    const lastBeginSigRef = useRef(null)
    const lastSleepSigRef = useRef(null)
    const delayedCloseRef = useRef(null)       // ⬅️ ไว้เก็บ timeout ปิดช้า (INSPECTOR)
    const INSPECTOR_GRACE_MS = 5000            // ⬅️ หน่วง 5 วิ

    const inspectorSleepAtRef = useRef(0)
    const isInspectorGrace = useCallback(() => {
        return Date.now() - inspectorSleepAtRef.current < INSPECTOR_GRACE_MS
    }, [])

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
            // ถ้ามีคิวปิดค้างอยู่ (จาก inspector รอบก่อน) ให้ยกเลิกก่อน
            if (delayedCloseRef.current) { clearTimeout(delayedCloseRef.current); delayedCloseRef.current = null }
            setRoleCode(roleCode || null)
            setRoleEndAt(Number(endAt) || null)
            // โชว์เฉพาะคนที่เป็นบทนั้นและยังมีชีวิต
            setOpen(isAlive && isAudience(roleCode))
            const sig = `${String(roleCode || '').toUpperCase()}:${Number(endAt) || 0}`
            if (sig !== lastBeginSigRef.current) {
                if (isHost) playRoleSfx(roleCode, 'wake')
                lastBeginSigRef.current = sig
                lastSleepSigRef.current = null
            }
        }

        const onCancel = ({ token: t }) => {
            if (!sameRoom(t)) return
            // ถ้าอยู่ในช่วงผ่อนผันของ Inspector → รอให้ครบ 5 วิค่อยปิด
            if (isInspectorGrace()) {
                if (delayedCloseRef.current) return // มีตัวตั้งปิดอยู่แล้ว ไม่ทำซ้ำ
                delayedCloseRef.current = setTimeout(() => {
                    setOpen(false); setRoleCode(null); setRoleEndAt(null)
                    delayedCloseRef.current = null
                }, Math.max(0, INSPECTOR_GRACE_MS - (Date.now() - inspectorSleepAtRef.current)))
                return
            }
            if (delayedCloseRef.current) { clearTimeout(delayedCloseRef.current); delayedCloseRef.current = null }
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
            lastBeginSigRef.current = null
            lastSleepSigRef.current = null
        }

        const onNone = onCancel

        const onRoleAudio = ({ token: t, roleCode, type }) => {
            if (!sameRoom(t)) return

            // ทำงานเฉพาะตอน sleep เท่านั้น
            if (type !== 'sleep') return

            const sig = `${String(roleCode || '').toUpperCase()}:${Number(roleEndAt) || 0}:sleep`
            if (sig === lastSleepSigRef.current) return  // กันเล่นซ้ำ

            lastSleepSigRef.current = sig
            if (isHost) playRoleSfx(roleCode, 'sleep')

            const rc = String(roleCode || '').toUpperCase()

            // เคลียร์ timeout เดิมถ้ามี
            if (delayedCloseRef.current) {
                clearTimeout(delayedCloseRef.current)
                delayedCloseRef.current = null
            }

            if (rc === 'INSPECTOR') {
                // บันทึกเวลาเพื่อให้ onCancel/onNone รู้ว่าช่วงนี้เป็น grace window
                inspectorSleepAtRef.current = Date.now()
                delayedCloseRef.current = setTimeout(() => {
                    setOpen(false); setRoleCode(null); setRoleEndAt(null)
                    delayedCloseRef.current = null
                }, INSPECTOR_GRACE_MS)
            } else {
                setOpen(false); setRoleCode(null); setRoleEndAt(null)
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
            if (delayedCloseRef.current) { clearTimeout(delayedCloseRef.current); delayedCloseRef.current = null }
            setOpen(false); setRoleCode(null); setRoleEndAt(null)
            lastBeginSigRef.current = null
            lastSleepSigRef.current = null
        }
    }, [phase])

    const endAtNum = Number(roleEndAt)
    const code = roleCode ? String(roleCode).toUpperCase() : ''

    useEffect(() => {
        if (!roleEndAt) return
        // align กับวินาทีของ nowMs()
        const align = () => {
            const ms = 1000 - (safeNowMs() % 1000)
            const t1 = setTimeout(() => {
                setRoleTick(x => x + 1)
                const t2 = setInterval(() => setRoleTick(x => x + 1), 1000)
                // cleanup
                return () => clearInterval(t2)
            }, ms)
            return () => clearTimeout(t1)
        }
        const cleanup = align()
        return () => (typeof cleanup === 'function' ? cleanup() : undefined)
    }, [roleEndAt, safeNowMs])

    // แล้วคำนวณ remain ใช้ roleTick เป็นเด๊ป เพื่อให้ re-render ทุกวิ
    const remainRaw = endAtNum ? (endAtNum - safeNowMs()) / 1000 : 0
    const remain = Number.isFinite(remainRaw) ? Math.ceil(remainRaw) : 0

    return (
        <div
            style={{
                // ซ่อนตอนยังไม่ถึงคิวเรา แต่ยังคง mount → timer เดินตั้งแต่ role:begin
                visibility: open ? 'visible' : 'hidden',
                position: open ? 'static' : 'absolute',
                left: open ? 'auto' : -99999,
                pointerEvents: open ? 'auto' : 'none',
                alignSelf: 'stretch'
            }}
            aria-hidden={!open}
        >
            <RoleCardByCode
                token={token}
                code={code}
                remain={remain}
                endAtNum={endAtNum}
                timerKey={`${code}-${endAtNum}`}
                players={players}
                meId={meId}
            />
        </div>
    )
}