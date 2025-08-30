import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CountdownCircleTimer } from 'react-countdown-circle-timer'
import axios from 'axios'
import { socket } from '../../socket'
import PlayerNameList from './roles/PlayerNameList'
import Swal from 'sweetalert2'

const API_BASE = import.meta.env.VITE_API_BASE
const DAY_MS = 180_000 // 3 นาที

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
    // กันกดซ้ำ/กันเปิด Swal ซ้อน
    const busyRef = useRef(false)
    const confirmOpenRef = useRef(false)

    const [visBump, setVisBump] = useState(0);

    const voteKey = useMemo(
        () => (token && meId && currentDay != null) ? `vote:${token}:${currentDay}:${meId}` : null,
        [token, meId, currentDay]
    )

    useEffect(() => {
        const onDaySummary = ({ token: t }) => {
            if (!sameRoom(t)) return;
            setLocked(true); // สรุปผลแล้ว วันนี้โหวตไม่ได้แล้ว
        };
        socket.on('day:summary', onDaySummary);
        return () => socket.off('day:summary', onDaySummary);
    }, [sameRoom]);

    // เมื่อ voteKey (วัน) เปลี่ยน ให้โหลดสถานะโหวตของ "วันนั้น" ใหม่
    useEffect(() => {
        if (phase !== 'day') return
        if (!voteKey) { setSelectedId(null); setLocked(false); return }
        const saved = store.get(voteKey)
        if (saved) {
            setSelectedId(saved.targetId ?? null)
            setLocked(true)          // โหวตไปแล้วของวันนี้
        } else {
            setSelectedId(null)
            setLocked(false)         // ยังไม่โหวตของวันนี้
        }
    }, [voteKey, phase])

    // ใช้ sessionStorage เก็บโหวตของเรา (คงอยู่แค่ภายในแท็บนี้จนกว่าจะปิดแท็บ)
    const store = {
        get(key) { try { return JSON.parse(sessionStorage.getItem(key)) } catch { return null } },
        set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)) } catch { } },
        remove(key) { try { sessionStorage.removeItem(key) } catch { } },
    }

    useEffect(() => {
        const onVis = () => { if (document.visibilityState === 'visible') setVisBump(x => x + 1); };
        document.addEventListener('visibilitychange', onVis);
        return () => document.removeEventListener('visibilitychange', onVis);
    }, []);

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
        // เสถียรกว่า: ปัดเป็นวินาทีด้วย Math.round เพื่อลด off-by-one
        return Math.max(0, Math.round((endAt - safeNowMs()) / 1000))
    }, [endAt, secTick, safeNowMs])

    const isTimeUp = endAt ? (remainSecs <= 0) : false
    useEffect(() => { if (endAt && isTimeUp) setLocked(true) }, [isTimeUp, endAt])

    // ---- set endAt when day starts ----
    // 1) กันกรณีมาไม่ทันอีเวนต์: ถ้า phase เปลี่ยนเป็น day แล้ว ยังไม่มี endAt → ตั้งจากตอนนี้ + 60s (fallback)
    useEffect(() => {
        if (phase === 'day') {
            setLocked(false)
            setEndAt(prev => prev ?? (safeNowMs() + DAY_MS))  // ตั้งเวลาเลย
            if (voteKey) {
                const saved = store.get(voteKey)
                if (saved) {
                    setSelectedId(saved.targetId ?? null)
                    setLocked(true)
                } else {
                    setSelectedId(null)
                }
            } else {
                setSelectedId(null)
            }
            return
        } else {
            // ออกจากกลางวัน → เคลียร์
            setEndAt(null)
            setSelectedId(null)
            setLocked(false)
        }
    }, [phase, safeNowMs, voteKey])

    // 2) ฟังอีเวนต์จากเซิร์ฟเวอร์เพื่อซิงก์ startAt ที่แท้จริง
    useEffect(() => {
        const onPhaseStarted = ({ token: t, phase: p, startedAt, dayNumber }) => {
            if (!sameRoom(t)) return
            if (p !== 'day') return
            const startMs = Date.parse(startedAt) || safeNowMs()
            setEndAt(startMs + DAY_MS)
            // ใช้ dayNumber จากอีเวนต์ เพื่ออ่านสถานะโหวตของ "วันนั้น" ได้ทันที
            const evtKey = (t && meId != null && dayNumber != null)
                ? `vote:${t}:${dayNumber}:${meId}` : null
            const saved = evtKey ? store.get(evtKey) : null
            if (saved) {
                setSelectedId(saved.targetId ?? null)
                setLocked(true)
            } else {
                setSelectedId(null)
                setLocked(false)
            }
        }

        // ✅ ใหม่: ฟัง endAt ที่ server คำนวณส่งมาโดยตรง
        const onDayTimer = ({ token: t, endAt: serverEndAt, serverNow }) => {
            if (!sameRoom(t)) return
            // เชื่อ server: ตั้ง endAt เป็นค่าเดียวกัน
            if (Number(serverEndAt)) setEndAt(Number(serverEndAt))
        }
        socket.on('phase:started', onPhaseStarted)
        socket.on('day:timer', onDayTimer)
        return () => {
            socket.off('phase:started', onPhaseStarted)
            socket.off('day:timer', onDayTimer)
        }
    }, [sameRoom, safeNowMs, meId])

    // ✅ ใหม่: ถ้า client ตรวจจับว่า "หมดเวลาแล้ว" ให้ยิงสัญญาณไป server ด้วย (กันกรณี onComplete ไม่ทำงาน)
    useEffect(() => {
        if (!endAt) return
        if (remainSecs <= 0) {
            socket.emit('day:timeup', { token })
        }
    }, [remainSecs, endAt, token])

    // ฟังเซิร์ฟเวอร์ broadcast ว่าเราโหวตอะไร (กันกรณีรีเฟรช/สลับแท็บ)
    useEffect(() => {
        const onVoteCast = ({ token: t, actorId, targetId }) => {
            if (!sameRoom(t)) return
            if (Number(actorId) !== Number(meId)) return
            setSelectedId(targetId ?? null)
            setLocked(true)
            if (voteKey) store.set(voteKey, { targetId: targetId ?? null, at: Date.now() })
        }
        socket.on('vote:cast', onVoteCast)
        return () => socket.off('vote:cast', onVoteCast)
    }, [sameRoom, meId, voteKey])

    // ✅ ดึงสถานะปัจจุบันเผื่อรีหน้า/เข้าไม่ทันอีเวนต์
    useEffect(() => {
        const T = String(token || '').toUpperCase();
        const ask = () => { if (T) socket.emit('phase:query', T) };

        const onStatus = ({ token: t, phase: p, startedAt }) => {
            if (!sameRoom(t)) return;
            if (p !== 'day' || !startedAt) return;
            const startMs = Date.parse(startedAt);
            if (startMs) setEndAt(startMs + DAY_MS);
        };

        ask();
        socket.on('connect', ask);
        socket.on('phase:status', onStatus);
        const onVis = () => { if (document.visibilityState === 'visible') ask() };
        document.addEventListener('visibilitychange', onVis);

        return () => {
            socket.off('connect', ask);
            socket.off('phase:status', onStatus);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [token, sameRoom]);

    // ---- vote action ----
    const nameById = useMemo(() => {
        const m = new Map()
        players.forEach(p => m.set(Number(p.id), p.player_name || p.name || `Player#${p.id}`))
        return m
    }, [players])

    const submitVote = async (targetId /* null = ข้าม */) => {
        if (!token || !meId || busy || locked || isTimeUp || !isAlive) return
        setBusy(true); busyRef.current = true
        try {
            const payload = { actorId: meId, targetId: targetId ?? null, skip: targetId == null }
            const { data } = await axios.post(
                `${API_BASE}/api/games/${token}/actions/vote`,
                { actorId: meId, targetId: targetId ?? null, skip: targetId == null },
                { timeout: 10000 }
            )
            if (data?.ok) {
                setLocked(true) // เลือกแล้วเลือกเลย
                if (voteKey) store.set(voteKey, { targetId: targetId ?? null, at: Date.now() })
                await Swal.fire({
                    icon: 'success',
                    title: 'ลงคะแนนแล้ว',
                    timer: 1000,
                    showConfirmButton: false,
                })
            } else {
                await Swal.fire({ icon: 'error', title: 'ลงคะแนนไม่สำเร็จ', text: data?.error || 'โปรดลองอีกครั้ง' })
                setSelectedId(null)
            }
        } catch (e) {
            await Swal.fire({ icon: 'error', title: 'ลงคะแนนไม่สำเร็จ', text: e?.response?.data?.error || e?.message || 'โปรดลองอีกครั้ง' })
            setSelectedId(null)
        } finally {
            setBusy(false); busyRef.current = false
        }
    }

    // กดชื่อ → เด้งยืนยัน → โพสต์ทันที
    const confirmAndVote = async (id /* null = ข้าม */) => {
        if (busyRef.current || busy || locked || isTimeUp || !isAlive) return
        const targetName = (id == null) ? 'ข้าม' : (nameById.get(Number(id)) || `Player#${id}`)

        if (confirmOpenRef.current) return
        confirmOpenRef.current = true
        const { isConfirmed } = await Swal.fire({
            icon: 'question',
            title: 'ยืนยันโหวต?',
            html: `<div style="font-size:14px">คุณจะโหวต <b>${targetName}</b></div>`,
            showCancelButton: true,
            confirmButtonText: 'ยืนยันโหวต',
            cancelButtonText: 'ยกเลิก',
            reverseButtons: true,
            focusConfirm: true,
        })

        if (isTimeUp) {
            await Swal.fire({ icon: 'info', title: 'หมดเวลาโหวตแล้ว', timer: 900, showConfirmButton: false })
            return
        }
        confirmOpenRef.current = false
        if (!isConfirmed) { setSelectedId(null); return }
        await submitVote(id ?? null)
    }

    const onPick = (id) => {
        if (busy || locked || isTimeUp || !isAlive) return
        setSelectedId(id)
        // โพสต์ทันทีหลังคอนเฟิร์ม
        setTimeout(() => confirmAndVote(id), 0)
    }

    // ---- render ----
    // ไม่ early-return ด้วย hooks safety; ซ่อนด้วย JSX แทน
    const displayRemain = Math.max(0, Math.min(remainSecs, DAY_MS / 1000));
    const mm = String(Math.floor(displayRemain / 60)).padStart(2, '0');
    const ss = String(displayRemain % 60).padStart(2, '0');
    const titleDay = typeof currentDay === 'number' ? `Day ${currentDay}` : 'Day'

    // กรองรายชื่อ: ไม่แสดงคนตาย, โหวตตัวเองได้/ไม่ได้ปรับตามกติกา (ที่นี่เปิดให้โหวตตัวเองได้; ถ้าไม่ต้องการให้ hideSelf={true})
    return (
        <div className="day-director">
            <div className="day-header">
                <div className="day-title">Day {currentDay} — โหวต</div>

                {endAt && (
                    <CountdownCircleTimer
                        key={`${endAt}-${visBump}`}
                        isPlaying
                        duration={DAY_MS / 1000}   // ใช้ค่าจริงจากคอนสแตนต์
                        initialRemainingTime={displayRemain}
                        size={170}
                        strokeWidth={12}
                        colors="#616161"
                        trailColor="rgba(0,0,0,.12)"
                        onComplete={() => {
                            // บอกเซิร์ฟเวอร์ให้สรุปวันได้เลย (ป้องกันกรณี server timer หลุด sync)
                            socket.emit('day:timeup', { token });
                            return { shouldRepeat: false };
                        }}
                    >
                        {({ remainingTime }) => {
                            const m = String(Math.floor(remainingTime / 60)).padStart(2, '0');
                            const s = String(remainingTime % 60).padStart(2, '0');
                            return <span className="countdown minute">{m}:{s}</span>;
                        }}
                    </CountdownCircleTimer>
                )}
            </div>

            <div className="day-body">
                <PlayerNameList
                    players={players}
                    meId={meId}
                    hideSelf={true}
                    hideDead={true}
                    selectable
                    selectedId={selectedId}
                    onChange={onPick}
                    disabled={busy || locked || isTimeUp || !isAlive}
                    allowSkip={true}
                    skipLabel="ข้าม"
                    skipPosition="top"
                    onSkip={() => {
                        setTimeout(() => confirmAndVote(null), 0);
                    }}
                />
            </div>
        </div>
    )
}