import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import '../styles/Game.css'
import axios from 'axios'
import { getPlayerSession } from '../utils/storage'
import ModalWrapper from '../components/ModalWrapper'
import { socket } from '../socket'
import { CountdownCircleTimer } from "react-countdown-circle-timer"
import NightDirector from '../components/phase/NightDirector'
import { playSfx } from '../utils/sfx'

const API_BASE = import.meta.env.VITE_API_BASE

function Game({ token }) {
    const [Popup, setPopup] = useState(false)
    const openPopup = () => setPopup(true)
    const closePopup = () => setPopup(false)

    const session = useMemo(() => getPlayerSession(token), [token])
    const playerId = session?.playerId

    const [info, setInfo] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [gameStatus, setGameStatus] = useState('pending')

    const isReady = !!info?.is_ready
    const isHost = info?.is_host === 1 || session?.isHost === true

    // ---- NEW: สถานะ "ทุกคนพร้อม" + นับถอยหลัง ----
    const [allReady, setAllReady] = useState(false);
    const [countdownEndAt, setCountdownEndAt] = useState(null)
    const [countdownKey, setCountdownKey] = useState(0)
    const TOTAL_SECONDS = 5;
    const tsPlayersRef = useRef(0);
    const tsCountdownRef = useRef(0);
    const offsetRef = useRef(0)
    const nowMs = () => Date.now() + offsetRef.current
    const [secTick, setSecTick] = useState(0)
    const [phase, setPhase] = useState('night');
    const [nightOverlay, setNightOverlay] = useState(false);
    const nightTimerRef = useRef(null);
    const nightShownRef = useRef(false);
    const [currentDay, setCurrentDay] = useState(1)
    const [dayOverlay, setDayOverlay] = useState(false)
    const dayTimerRef = useRef(null)
    const [players, setPlayers] = useState([])

    const loadPlayers = useCallback(async () => {
        try {
            const { data } = await axios.get(`${API_BASE}/api/games/${token}/players`)
            if (data?.ok) {
                setPlayers(data.players || [])
                // ถ้ายังใช้ allReady ที่นี่อยู่ ก็สามารถอัปเดตจาก data.summary ได้
                setAllReady(Boolean(data?.summary?.allReady))
            }
        } catch { }
    }, [token])

    useEffect(() => { loadPlayers() }, [loadPlayers])

    useEffect(() => () => clearTimeout(dayTimerRef.current), [])

    const showDayOverlay = useCallback(() => {
        setDayOverlay(true)
        playSfx('wake')
        clearTimeout(dayTimerRef.current)
        dayTimerRef.current = setTimeout(() => setDayOverlay(false), 5000)
    }, [])

    const showNightOverlay = useCallback(() => {
        if (nightShownRef.current) return; // ไม่โชว์ซ้ำรัว ๆ
        nightShownRef.current = true;
        setNightOverlay(true);
        playSfx('sleep')
        clearTimeout(nightTimerRef.current);
        nightTimerRef.current = setTimeout(() => {
            setNightOverlay(false);
        }, 5000);
    }, []);

    useEffect(() => () => clearTimeout(nightTimerRef.current), []);

    useEffect(() => {
        if (phase === 'day') {
            nightShownRef.current = false;
        }
    }, [phase]);

    const fetchStatus = useCallback(async () => {
        try {
            const { data } = await axios.get(`${API_BASE}/api/games/${token}/status`)
            if (data?.ok) {
                setGameStatus(data.status)
                setPhase(data.current_phase)
                setCurrentDay(Number(data.current_day || 1))
            }
        } catch { }
    }, [token])

    useEffect(() => { fetchStatus() }, [fetchStatus])

    useEffect(() => {
        if (!countdownEndAt) return
        let t1, t2
        const align = () => {
            const ms = 1000 - ((Date.now() + offsetRef.current) % 1000)
            t1 = setTimeout(() => {
                setSecTick(x => x + 1)
                t2 = setInterval(() => setSecTick(x => x + 1), 1000)
            }, ms)
        }
        align()
        return () => { clearTimeout(t1); clearInterval(t2) }
    }, [countdownEndAt])

    const displaySecs = useMemo(() => {
        if (!countdownEndAt) return 0
        return Math.max(0, Math.ceil((countdownEndAt - nowMs()) / 1000))
    }, [countdownEndAt, secTick])

    const libRemainRef = useRef(null)
    const lastResyncRef = useRef(0)
    const RESYNC_THRESHOLD = 1.25;
    const RESYNC_COOLDOWN_MS = 4000;

    useEffect(() => {
        if (!countdownEndAt) return
        const id = setInterval(() => {
            const internal = libRemainRef.current
            if (typeof internal !== 'number') return
            const drift = Math.abs(internal - displaySecs)
            const now = performance.now()
            if (!document.hidden && drift > RESYNC_THRESHOLD && now - lastResyncRef.current > RESYNC_COOLDOWN_MS) {
                setCountdownKey(k => k + 1)      // remount วง “นาน ๆ ครั้ง” เท่านั้น
                lastResyncRef.current = now
            }
        }, 1000)
        return () => clearInterval(id)
    }, [countdownEndAt, displaySecs])

    useEffect(() => {
        let mounted = true

        const sample = () => {
            const t0 = Date.now()
            socket.emit('time:ping', t0)
        }

        const onPong = ({ t0, serverNow }) => {
            const t1 = Date.now()
            const rtt = t1 - t0
            // ประมาณ server time ตอน "กลางทาง" เพื่อลดผลกระทบ latency
            const clientMid = t0 + rtt / 2
            const offset = serverNow - clientMid
            if (!mounted) return
            // ใช้ EMA ทำให้ค่า offset นิ่งขึ้น
            offsetRef.current = offset * 0.2 + offsetRef.current * 0.8
        }

        socket.on('time:pong', onPong)
        const id = setInterval(sample, 2000) // ping ทุก 2s
        sample()

        return () => {
            mounted = false
            socket.off('time:pong', onPong)
            clearInterval(id)
        }
    }, [])

    // countdown listeners
    useEffect(() => {
        const sameRoom = (t) => String(t || '').toUpperCase() === token.toUpperCase()

        const onCountdownStart = ({ token: t, endAt, ts, serverNow }) => {
            if (!sameRoom(t)) return
            if (typeof ts === 'number' && ts < tsCountdownRef.current) return
            tsCountdownRef.current = ts ?? Date.now()

            // seed offset จาก serverNow เพื่อลด drift ตอนเริ่ม
            if (typeof serverNow === 'number') {
                const mid = Date.now()
                const seedOffset = serverNow - mid
                offsetRef.current = seedOffset * 0.5 + offsetRef.current * 0.5
            }

            setCountdownEndAt(endAt)
            setCountdownKey(k => k + 1)
        }

        const onCountdownCancel = ({ token: t, ts }) => {
            if (!sameRoom(t)) return
            if (typeof ts === 'number' && ts < tsCountdownRef.current) return
            tsCountdownRef.current = ts ?? Date.now()

            setCountdownEndAt(null)
            setCountdownKey(k => k + 1)
        }

        socket.on('countdown:start', onCountdownStart)
        socket.on('countdown:cancel', onCountdownCancel)
        return () => {
            socket.off('countdown:start', onCountdownStart)
            socket.off('countdown:cancel', onCountdownCancel)
        }
    }, [token])

    useEffect(() => {
        const sync = () => socket.emit('countdown:query', token.toUpperCase());
        sync();

        const onConnect = () => sync();
        socket.on('connect', onConnect);

        const onVis = () => { if (document.visibilityState === 'visible') sync(); };
        document.addEventListener('visibilitychange', onVis);

        return () => {
            socket.off('connect', onConnect);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [token]);

    const refresh = useCallback(async () => {
        if (!playerId) return
        setLoading(true); setError('')
        try {
            const { data } = await axios.get(`${API_BASE}/api/games/${token}/players/${playerId}`)
            if (data?.ok) setInfo(data.player)
            else setError(data?.error || 'โหลดข้อมูลไม่สำเร็จ')
        } catch {
            setError('โหลดข้อมูลไม่สำเร็จ')
        } finally {
            setLoading(false)
        }
    }, [token, playerId])

    // NEW: เช็กว่าทุกคนพร้อมหรือยัง (ดึงรายชื่อผู้เล่นทั้งหมด)
    const checkAllReady = useCallback(async () => {
        try {
            const { data } = await axios.get(`${API_BASE}/api/games/${token}/players`)
            setAllReady(Boolean(data?.summary?.allReady))
        } catch {
            setAllReady(false)
        }
    }, [token])

    // โหลดครั้งแรก/เมื่อ token หรือ playerId เปลี่ยน
    useEffect(() => { refresh(); checkAllReady() }, [refresh, checkAllReady])

    // รีโหลดเมื่อมีสัญญาณจากเซิร์ฟเวอร์
    // players/update & game/started
    useEffect(() => {
        const sameRoom = (t) => String(t || '').toUpperCase() === token.toUpperCase()

        const onPlayersUpdate = (msg) => {
            if (!sameRoom(msg?.token)) return
            const incomingTs = typeof msg?.ts === 'number' ? msg.ts : Date.now()
            if (incomingTs < tsPlayersRef.current) return
            tsPlayersRef.current = incomingTs

            if (msg.reason === 'ready-changed' && msg.playerId) {
                setInfo(prev => (prev && prev.id === msg.playerId)
                    ? { ...prev, is_ready: msg.is_ready }
                    : prev
                )
                checkAllReady()
                loadPlayers()
                return
            }
            Promise.all([refresh(), checkAllReady(), loadPlayers()])
        }

        const onGameStarted = (msg) => {
            if (!sameRoom(msg?.token)) return
            setGameStatus('game')
            setPhase('night')
            nightShownRef.current = false
            setAllReady(false)
            setCountdownEndAt(null)
            setCountdownKey(k => k + 1)
            showNightOverlay()
            refresh()
        }

        // ✅ ฟังการเปลี่ยน phase จากเซิร์ฟเวอร์
        const onPhaseStarted = (msg) => {
            if (!sameRoom(msg?.token)) return
            const p = msg?.phase
            setPhase(p)

            // รีเซ็ตตัวจับเวลา client-side (ถ้ามีใช้อยู่) ทุกครั้งที่เปลี่ยนเฟส
            setCountdownEndAt(null)
            setCountdownKey(k => k + 1)

            if (p === 'night') {
                // เริ่มกลางคืนใหม่
                nightShownRef.current = false
                showNightOverlay()
            } else if (p === 'day') {
                setNightOverlay(false)
                showDayOverlay()   // ← เอา // ออกให้เรียกจริง
            }
        }

        // (ออปชัน) ถ้ามีอีเวนต์เฉพาะเพื่อโชว์ "ทุกคนลืมตา"
        const onDayWake = (msg) => {
            if (!sameRoom(msg?.token)) return
            showDayOverlay()   // ← เอา // ออกให้เรียกจริง
        }

        socket.on('players:update', onPlayersUpdate)
        socket.on('game:started', onGameStarted)
        socket.on('phase:started', onPhaseStarted)
        socket.on('day:wake', onDayWake)

        return () => {
            socket.off('players:update', onPlayersUpdate)
            socket.off('game:started', onGameStarted)
            socket.off('phase:started', onPhaseStarted)
            socket.off('day:wake', onDayWake)
        }
    }, [token, refresh, checkAllReady, showNightOverlay, showDayOverlay, loadPlayers])

    const toggleReady = async () => {
        if (!playerId) return;
        try {
            setLoading(true);
            await axios.patch(`${API_BASE}/api/games/${token}/players/${playerId}/ready`, {
                ready: !isReady
            });
            // อัปเดตสถานะใน local state ทันทีให้ UI ตอบสนองเร็ว
            setInfo(prev => prev ? { ...prev, is_ready: Number(!isReady) } : prev);
            // อัปเดตภาพรวมความพร้อมทั้งห้อง
            checkAllReady()
        } catch (e) {
            alert(e?.response?.data?.error || 'เปลี่ยนสถานะไม่สำเร็จ');
        } finally {
            setLoading(false);
        }
    };

    const playerName = info?.player_name || session?.playerName || 'ผู้เล่น'
    const roleText = info?.role_name_th || info?.role_code || '— ยังไม่มีบทบาท —'
    const ability = info?.role_description || '-'
    const selfId = info?.id ?? session?.playerId ?? null

    return (
        <div className='add'>
            <div className="player check-role no-select" onClick={openPopup}>
                {playerName}
            </div>

            {gameStatus !== 'game' && (
                <div className="btn-con">
                    <button
                        type="button"
                        className={`btn-start ${isReady ? 'is-ready' : ''}`}
                        onClick={toggleReady}
                        disabled={loading || !playerId}
                    >
                        {isReady ? 'ยังไม่พร้อม' : 'พร้อม'}
                    </button>
                </div>
            )}

            {nightOverlay && (
                <div className="night-overlay">
                    <div className="night-overlay__card">ทุกคนหลับตา</div>
                </div>
            )}

            {dayOverlay && (
                <div className="night-overlay">
                    <div className="night-overlay__card">ทุกคนลืมตา</div>
                </div>
            )}

            {countdownEndAt && displaySecs > 0 && (
                <CountdownCircleTimer
                    key={countdownKey}
                    isPlaying
                    duration={TOTAL_SECONDS}              // ต้องตรงกับฝั่ง server
                    initialRemainingTime={displaySecs}    // seed จากเวลา server (offset แล้ว)
                    size={170}
                    strokeWidth={12}
                    colors="#616161"
                    trailColor="rgba(0,0,0,.12)"
                    onComplete={() => ({ shouldRepeat: false })}
                >
                    {({ remainingTime }) => {
                        libRemainRef.current = remainingTime
                        return <span className='countdown'>{displaySecs}</span>
                    }}
                </CountdownCircleTimer>
            )}

            {gameStatus === 'game' && phase === 'night' && (
                <NightDirector
                    token={token}
                    phase={phase}
                    getNowMs={nowMs}
                    myRole={info?.role_code}
                    isAlive={Number(info?.is_alive) === 1}
                    players={players}
                    meId={selfId}
                />
            )}

            <ModalWrapper isOpen={Popup} onClose={closePopup}>
                <div className="role">
                    <span>บทบาท: {roleText}</span>
                    <span>ความสามารถ: {ability}</span>
                </div>
            </ModalWrapper>
        </div>
    )
}

export default Game