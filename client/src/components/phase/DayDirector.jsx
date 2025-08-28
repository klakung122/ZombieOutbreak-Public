import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { socket } from '../../socket'
import PlayerNameList from './roles/PlayerNameList'
// ถ้า path ต่าง ให้แก้ import ให้ตรงโปรเจกต์คุณ

const API_BASE = import.meta.env.VITE_API_BASE
const DAY_MS = 180_000 // 1 นาที

export default function DayDirector({
    token,
    phase,                 // 'day' | 'night'
    getNowMs,              // ฟังก์ชันเวลาที่ชดเชย offset จาก Game.jsx
    players = [],
    meId,                  // game_players.id ของเรา
    isAlive = true,
    currentDay,            // optional (แสดงหัวข้อ)
}) {
    // ---- helpers ----
    const safeNowMs = useCallback(() => {
        try { const v = getNowMs ? getNowMs() : Date.now(); return Number.isFinite(v) ? v : Date.now() }
        catch { return Date.now() }
    }, [getNowMs])
    const sameRoom = useCallback(
        (t) => String(t || '').toUpperCase() === String(token || '').toUpperCase(),
        [token]
    )

    // ---- state ----
    const [endAt, setEndAt] = useState(null)      // timestamp ms ที่วันนี้จะหมดเวลาโหวต
    const [secTick, setSecTick] = useState(0)     // tick 1 วิ align กับนาฬิกา
    const [selectedId, setSelectedId] = useState(null)
    const [busy, setBusy] = useState(false)
    const [locked, setLocked] = useState(false)   // โหวตแล้ว / หมดเวลา แล้วล็อก
    const mountedRef = useRef(true)

    // ---- align 1s tick ----
    useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false } }, [])
    useEffect(() => {
        if (!endAt) return
        let t1, t2
        const align = () => {
            const ms = 1000 - (safeNowMs() % 1000)
            t1 = setTimeout(() => {
                if (!mountedRef.current) return
                setSecTick(x => x + 1)
                t2 = setInterval(() => setSecTick(x => x + 1), 1000)
            }, ms)
        }
        align()
        return () => { clearTimeout(t1); clearInterval(t2) }
    }, [endAt, safeNowMs])

    // ---- derive remain (secs) ----
    const remainSecs = useMemo(() => {
        if (!endAt) return 0
        return Math.max(0, Math.ceil((endAt - safeNowMs()) / 1000))
    }, [endAt, secTick, safeNowMs])

    const isTimeUp = remainSecs <= 0
    useEffect(() => { if (isTimeUp) setLocked(true) }, [isTimeUp])

    // ---- set endAt when day starts ----
    // 1) กันกรณีมาไม่ทันอีเวนต์: ถ้า phase เปลี่ยนเป็น day แล้ว ยังไม่มี endAt → ตั้งจากตอนนี้ + 60s (fallback)
    useEffect(() => {
        if (phase === 'day') {
            setLocked(false)
            setSelectedId(null)
            setEndAt(prev => prev ?? (safeNowMs() + DAY_MS))
        } else {
            // ออกจากกลางวัน → เคลียร์
            setEndAt(null)
            setSelectedId(null)
            setLocked(false)
        }
    }, [phase, safeNowMs])

    // 2) ฟังอีเวนต์จากเซิร์ฟเวอร์เพื่อซิงก์ startAt ที่แท้จริง
    useEffect(() => {
        const onPhaseStarted = ({ token: t, phase: p, startedAt }) => {
            if (!sameRoom(t)) return
            if (p !== 'day') return
            const startMs = Date.parse(startedAt) || safeNowMs()
            setEndAt(startMs + DAY_MS)
            setLocked(false)
            setSelectedId(null)
        }
        socket.on('phase:started', onPhaseStarted)
        return () => socket.off('phase:started', onPhaseStarted)
    }, [sameRoom, safeNowMs])

    // ---- vote action ----
    const nameById = useMemo(() => {
        const m = new Map()
        players.forEach(p => m.set(Number(p.id), p.player_name || p.name || `Player#${p.id}`))
        return m
    }, [players])

    const submitVote = async (targetId) => {
        if (!token || !meId || !targetId || busy || locked || isTimeUp || !isAlive) return
        setBusy(true)
        try {
            // ปรับเอ็นด์พอยต์ตามแบ็กเอนด์ของคุณได้เลย
            const { data } = await axios.post(
                `${API_BASE}/api/games/${token}/actions/vote`,
                { actorId: meId, targetId },
                { timeout: 10000 }
            )
            if (data?.ok) {
                setLocked(true) // โหวตแล้วล็อก (กันเปลี่ยนใจ)
                // (ออปชัน) emit socket ให้ทุกคนรีเฟรช tally ได้
                socket.emit('vote:cast', { token, actorId: meId, targetId })
            } else {
                alert(data?.error || 'ลงคะแนนไม่สำเร็จ')
            }
        } catch (e) {
            alert(e?.response?.data?.error || e?.message || 'ลงคะแนนไม่สำเร็จ')
        } finally {
            setBusy(false)
        }
    }

    const onPick = (id) => {
        if (busy || locked || isTimeUp || !isAlive) return
        setSelectedId(id)
    }

    // ---- render ----
    // ไม่ early-return ด้วย hooks safety; ซ่อนด้วย JSX แทน
    const mm = Math.floor(remainSecs / 60)
    const ss = String(remainSecs % 60).padStart(2, '0')
    const titleDay = typeof currentDay === 'number' ? `Day ${currentDay}` : 'Day'

    // กรองรายชื่อ: ไม่แสดงคนตาย, โหวตตัวเองได้/ไม่ได้ปรับตามกติกา (ที่นี่เปิดให้โหวตตัวเองได้; ถ้าไม่ต้องการให้ hideSelf={true})
    return (
        <div className="day-director">
            <div className="day-header">
                <div className="day-title">{titleDay} — โหวต</div>
                <div className="day-timer" aria-live="polite">{mm}:{ss}</div>
            </div>

            <div className="day-body">
                <PlayerNameList
                    players={players}
                    meId={meId}
                    hideSelf={false}        // เปลี่ยนเป็น true ถ้าห้ามโหวตตัวเอง
                    hideDead={true}
                    selectable={true}
                    selectedId={selectedId}
                    onChange={onPick}
                    disabled={busy || locked || isTimeUp || !isAlive}
                    disabledIds={[]}        // จะปิดเป็นรายคนก็ส่ง id เพิ่มได้
                />
            </div>

            <div className="day-actions">
                <button
                    type="button"
                    className="btn-primary"
                    disabled={!selectedId || busy || locked || isTimeUp || !isAlive}
                    onClick={() => submitVote(selectedId)}
                >
                    โหวต {selectedId ? (nameById.get(Number(selectedId)) || `#${selectedId}`) : ''}
                </button>
                <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy || locked || isTimeUp || !isAlive}
                    onClick={() => setSelectedId(null)}
                >
                    ล้างเลือก
                </button>
            </div>
        </div>
    )
}