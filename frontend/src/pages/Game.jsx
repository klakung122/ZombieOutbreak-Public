import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import '../styles/Game.css'
import axios from 'axios'
import { getPlayerSession } from '../utils/storage'
import ModalWrapper from '../components/ModalWrapper'
import { socket } from '../socket'
import { CountdownCircleTimer } from "react-countdown-circle-timer"
import NightDirector from '../components/phase/NightDirector'
import DayDirector from '../components/phase/DayDirector'
import VoteResultsOverlay from '../components/VoteResultsOverlay'
import DeadOverlay from '../components/phase/DeadOverlay'
import { playSfx, playMorningSequence, playRoleSfx, setSfxEnabled, primeSfx } from '../utils/sfx'
import { createPortal } from "react-dom";
import Swal from 'sweetalert2'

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

    // Ready + countdown
    const [allReady, setAllReady] = useState(false)
    const [countdownEndAt, setCountdownEndAt] = useState(null)
    const [countdownKey, setCountdownKey] = useState(0)
    const TOTAL_SECONDS = 5
    const tsPlayersRef = useRef(0)
    const tsCountdownRef = useRef(0)

    // clock sync
    const offsetRef = useRef(0)
    const nowMs = () => Date.now() + offsetRef.current
    const [secTick, setSecTick] = useState(0)

    // phase + overlays
    const [phase, setPhase] = useState('night')
    const [nightOverlay, setNightOverlay] = useState(false)
    const nightTimerRef = useRef(null)
    const nightShownRef = useRef(false)

    const [currentDay, setCurrentDay] = useState(1)
    const [phaseStartedAt, setPhaseStartedAt] = useState(null);
    const [dayOverlay, setDayOverlay] = useState(false)
    const dayTimerRef = useRef(null)
    const dayShownRef = useRef(false)
    const lastDayWakeTsRef = useRef(0)
    const morningPlayingRef = useRef(false)

    const [voteOverlayOpen, setVoteOverlayOpen] = useState(false);
    const [voteOverlayData, setVoteOverlayData] = useState({ results: [], winnerId: null, tied: false });
    const voteOverlayTimerRef = useRef(null);
    const lastVoteOverlayTsRef = useRef(0);
    useEffect(() => () => clearTimeout(voteOverlayTimerRef.current), []);

    const daySfxPlayedRef = useRef(false) // กันเสียงตอนเช้าซ้ำ

    const [players, setPlayers] = useState([])

    // ✅ เก็บ timer ของคิวตอนเช้าไว้ใน ref (ประกาศบนสุดของคอมโพเนนต์)
    const morningTimersRef = useRef(new Set());

    // ✅ helper แบบฟังก์ชันธรรมดา (ไม่ใช้ hook ข้างใน)
    const scheduleAt = (absServerMs, fn) => {
        if (typeof absServerMs !== 'number') return;
        const delay = Math.max(0, absServerMs - nowMs());
        const id = window.setTimeout(() => { try { fn?.() } catch { } }, delay);
        morningTimersRef.current.add(id);
        return id;
    };

    // เหนือ useEffect ที่ผูก socket
    const selfId = info?.id ?? session?.playerId ?? null
    const isAlive = Number(info?.is_alive) === 1

    const tokenRef = useRef(token.toUpperCase());
    useEffect(() => { tokenRef.current = token.toUpperCase(); }, [token]);

    const selfIdRef = useRef(selfId);
    useEffect(() => { selfIdRef.current = selfId; }, [selfId]);

    const sameRoom = useCallback((t) => String(t || '').toUpperCase() === tokenRef.current, []);

    // 2.1) ตั้งค่าเริ่มจาก session ทันทีที่ mount (กันเสียงหลุดก่อนรู้ผลจาก API)
    useEffect(() => {
        setSfxEnabled(!!(session?.isHost === true))
        // เตรียมปลดล็อกเสียงล่วงหน้า เพื่อให้ "แตะครั้งแรก" ที่หน้าไหนก็ได้ปลดล็อกทันที
        primeSfx();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])  // run ครั้งเดียวตอน mount

    // 2.2) อัปเดตตามผลจริงจากแบ็กเอนด์ (เมื่อ info มา / host เปลี่ยน)
    useEffect(() => {
        setSfxEnabled(!!isHost)
    }, [isHost])

    // ✅ ล้าง timer ตอน unmount ครั้งเดียว
    useEffect(() => {
        return () => {
            for (const id of morningTimersRef.current) clearTimeout(id);
            morningTimersRef.current.clear();
        };
    }, []);

    const loadPlayers = useCallback(async () => {
        try {
            const { data } = await axios.get(`${API_BASE}/api/games/${token}/players`)
            if (data?.ok) {
                setPlayers(data.players || [])
                setAllReady(Boolean(data?.summary?.allReady))
            }
        } catch { }
    }, [token])

    useEffect(() => { loadPlayers() }, [loadPlayers])

    const showDayOverlay = useCallback(() => {
        if (dayShownRef.current) return
        dayShownRef.current = true
        setDayOverlay(true)
        playSfx('wake', { group: 'system', onceKey: 'wake' })
        clearTimeout(dayTimerRef.current)
        dayTimerRef.current = setTimeout(() => setDayOverlay(false), 5000)
    }, [])
    useEffect(() => () => clearTimeout(dayTimerRef.current), [])

    const showNightOverlay = useCallback(() => {
        if (nightShownRef.current) return
        nightShownRef.current = true
        setNightOverlay(true)
        playSfx('sleep')
        clearTimeout(nightTimerRef.current)
        nightTimerRef.current = setTimeout(() => setNightOverlay(false), 5000)
    }, [])
    useEffect(() => () => clearTimeout(nightTimerRef.current), [])

    useEffect(() => {
        if (phase === 'day') {
            nightShownRef.current = false
        }
    }, [phase])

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

    // align tick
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
    const RESYNC_THRESHOLD = 1.25
    const RESYNC_COOLDOWN_MS = 4000

    useEffect(() => {
        if (!countdownEndAt) return
        const id = setInterval(() => {
            const internal = libRemainRef.current
            if (typeof internal !== 'number') return
            const drift = Math.abs(internal - displaySecs)
            const now = performance.now()
            if (!document.hidden && drift > RESYNC_THRESHOLD && now - lastResyncRef.current > RESYNC_COOLDOWN_MS) {
                setCountdownKey(k => k + 1)
                lastResyncRef.current = now
            }
        }, 1000)
        return () => clearInterval(id)
    }, [countdownEndAt, displaySecs])

    // clock sync with server
    useEffect(() => {
        let mounted = true
        const sample = () => {
            const t0 = Date.now()
            socket.emit('time:ping', t0)
        }
        const onPong = ({ t0, serverNow }) => {
            const t1 = Date.now()
            const rtt = t1 - t0
            const clientMid = t0 + rtt / 2
            const offset = serverNow - clientMid
            if (!mounted) return
            offsetRef.current = offset * 0.2 + offsetRef.current * 0.8
        }
        socket.on('time:pong', onPong)
        const id = setInterval(sample, 2000)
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
        const sync = () => socket.emit('countdown:query', token.toUpperCase())
        sync()
        const onConnect = () => sync()
        socket.on('connect', onConnect)
        const onVis = () => { if (document.visibilityState === 'visible') sync() }
        document.addEventListener('visibilitychange', onVis)
        return () => {
            socket.off('connect', onConnect)
            document.removeEventListener('visibilitychange', onVis)
        }
    }, [token])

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

    const checkAllReady = useCallback(async () => {
        try {
            const { data } = await axios.get(`${API_BASE}/api/games/${token}/players`)
            setAllReady(Boolean(data?.summary?.allReady))
        } catch {
            setAllReady(false)
        }
    }, [token])

    useEffect(() => { refresh(); checkAllReady() }, [refresh, checkAllReady])

    // socket room listeners (players/update, game/started, phase, day:wake)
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

            if (msg.reason === 'death' || msg.reason === 'vote-summary') {
                Promise.all([refresh(), loadPlayers()]);
                return;
            }
            Promise.all([refresh(), checkAllReady(), loadPlayers()])
        }

        const onGameStarted = (msg) => {
            if (!sameRoom(msg?.token)) return
            setGameStatus('game')
            setPhase('night')
            nightShownRef.current = false
            daySfxPlayedRef.current = false
            setAllReady(false)
            setCountdownEndAt(null)
            setCountdownKey(k => k + 1)
            showNightOverlay()
            refresh()
        }

        // 1) รองรับรูปแบบ "day:results" (จาก endDayStartNight)
        const onDayResults = (msg) => {
            if (!sameRoom(msg?.token)) return;
            // msg.results: [{ targetId, votes, isWinner? }], msg.dayNumber
            setVoteOverlayData({
                results: Array.isArray(msg?.results) ? msg.results : [],
                winnerId: null,    // จะคำนวณจาก isWinner ก็ได้ แต่ปล่อยให้ UI เช็ค isWinner ได้เหมือนกัน
                tied: false,       // ถ้าอยากฟันธงว่าต้องเสมอ ให้ให้แบ็กเอนด์ส่งมาด้วย; ไม่งั้น UI จะโชว์ตาม isWinner
            });
            setVoteOverlayOpen(true);

            // กันลืมปิด ถ้า server ช้ากว่าปกติ
            clearTimeout(voteOverlayTimerRef.current);
            voteOverlayTimerRef.current = setTimeout(() => setVoteOverlayOpen(false), 10000);
        };

        // 2) รองรับรูปแบบ "day:summary" (จาก finalizeDayAndStartNight)
        // แทนที่ onDaySummary เดิม
        const onDaySummary = async (msg) => {
            if (!sameRoom(msg?.token)) return;

            // กันแพ็กเก็ตเก่า/ซ้ำ (เช่น สลับแท็บกลับมา)
            const ts = Number(msg?.ts || 0);
            if (ts && ts < lastVoteOverlayTsRef.current) return;
            lastVoteOverlayTsRef.current = ts || Date.now();

            // 1) ดึงสถานะล่าสุดก่อนโชว์ overlay (จะเห็น is_alive เปลี่ยนทันที)
            await Promise.all([refresh(), loadPlayers()]);

            // 2) โชว์ overlay
            setVoteOverlayData({
                results: Array.isArray(msg?.results) ? msg.results : [],
                winnerId: msg?.winnerId ?? null,
                tied: Boolean(msg?.tied),
            });
            setVoteOverlayOpen(true);

            // 3) ปิดเองสอดคล้อง backend (server ดีเลย์ ~3000ms ก่อนเริ่ม night)
            clearTimeout(voteOverlayTimerRef.current);
            voteOverlayTimerRef.current = setTimeout(() => setVoteOverlayOpen(false), 10400);
        };

        const onPhaseStarted = (msg) => {
            if (!sameRoom(msg?.token)) return;

            const p = msg?.phase;
            setPhase(p);
            setCurrentDay(Number(msg?.dayNumber) || 1);                           // ✅ อัปเดตวัน
            setPhaseStartedAt(msg?.startedAt ? Date.parse(msg.startedAt) : null); // ✅ (optional)

            // reset client countdown UI
            setCountdownEndAt(null);
            setCountdownKey(k => k + 1);

            if (p === 'night') {
                setVoteOverlayOpen(false);
                setVoteOverlayData({ results: [], winnerId: null, tied: false });
                nightShownRef.current = false;
                dayShownRef.current = false;
                daySfxPlayedRef.current = false;
                showNightOverlay();
            } else if (p === 'day') {
                setNightOverlay(false);
                dayShownRef.current = false;
                // โหลดข้อมูลใหม่ (optional)
                refresh();
                loadPlayers();
                // identify ห้อง role ด้วย id ปัจจุบัน (ไม่ใช้ค่า stale)
                const id = selfIdRef.current;
                if (id) socket.emit('player:identify', { token: tokenRef.current, playerId: id });
            }
        };

        const onDayWake = async (msg) => {
            if (String(msg?.token || '').toUpperCase() !== token.toUpperCase()) return
            const ts = Number(msg?.ts || 0)
            if (ts && ts <= lastDayWakeTsRef.current) return   // กันซ้ำ frame เดิม
            lastDayWakeTsRef.current = ts

            const modeId = Number(msg?.modeId || 0)

            if (morningPlayingRef.current) return               // กันซ้อนคิว
            morningPlayingRef.current = true
            try {
                const s = msg?.summary || {};
                const plan = msg?.plan || null;

                if (plan && typeof plan.wakeAt === 'number') {
                    scheduleAt(plan.wakeAt, () => { dayShownRef.current = false; showDayOverlay(); });
                    scheduleAt(plan.deadAt, () => {
                        playSfx(s.dead ? 'dead' : 'no_dead', { group: 'morning', stopGroup: true });
                    });
                    if (modeId !== 2) {
                        scheduleAt(plan.infectedAt, () => {
                            playSfx(s.infected ? 'infected' : 'no_infected', { group: 'morning' });
                        });
                    }
                } else {
                    // fallback เดิม
                    dayShownRef.current = false;
                    showDayOverlay();
                    setTimeout(() => {
                        playSfx(s.dead ? 'dead' : 'no_dead', { group: 'morning', stopGroup: true });
                        if (modeId !== 2) {
                            setTimeout(() => {
                                playSfx(s.infected ? 'infected' : 'no_infected', { group: 'morning' });
                            }, 900);
                        }
                    }, 500);
                }
            } finally {
                morningPlayingRef.current = false;
            }

            await Promise.all([refresh(), loadPlayers()]);
            if (selfId) socket.emit('player:identify', { token: token.toUpperCase(), playerId: selfId });
        }

        const onRoleAudio = ({ token: t, roleCode, type }) => {
            if (!sameRoom(t)) return
            // type: 'wake' | 'sleep'
            playRoleSfx(roleCode, type)     // 🔊 DOCTOR_wake, POLICE_sleep, ฯลฯ
        }
        const onNightAudio = ({ token: t, type }) => {
            if (!sameRoom(t)) return
            if (type === 'sleep') playSfx('sleep', { group: 'system', onceKey: 'night-sleep', windowMs: 1000 })
        }

        socket.on('players:update', onPlayersUpdate)
        socket.on('game:started', onGameStarted)
        socket.on('day:results', onDayResults);
        socket.on('day:summary', onDaySummary);
        socket.on('phase:started', onPhaseStarted)
        socket.on('day:wake', onDayWake)
        socket.on('role:audio', onRoleAudio)
        socket.on('night:audio', onNightAudio)

        return () => {
            socket.off('players:update', onPlayersUpdate)
            socket.off('game:started', onGameStarted)
            socket.off('day:results', onDayResults);
            socket.off('day:summary', onDaySummary);
            socket.off('phase:started', onPhaseStarted)
            socket.off('day:wake', onDayWake)
            socket.off('role:audio', onRoleAudio)
            socket.off('night:audio', onNightAudio)
        }
    }, [token, refresh, checkAllReady, showNightOverlay, showDayOverlay, loadPlayers])

    const toggleReady = async () => {
        if (!playerId) return
        try {
            setLoading(true)
            await axios.patch(`${API_BASE}/api/games/${token}/players/${playerId}/ready`, {
                ready: !isReady
            })

            // ✅ อัปเดต state local
            setInfo(prev => prev ? { ...prev, is_ready: Number(!isReady) } : prev)
            checkAllReady()
        } catch (e) {
            Swal.fire({
                icon: 'error',
                title: 'ผิดพลาด',
                text: e?.response?.data?.error || 'เปลี่ยนสถานะไม่สำเร็จ',
            })
        } finally {
            setLoading(false)
        }
    }

    const playerName = info?.player_name || session?.playerName || 'ผู้เล่น'
    const roleText = info?.role_name_th || info?.role_code || '— ยังไม่มีบทบาท —'
    const ability = info?.role_description || '-'

    return (
        <div className='add'>
            <div className="player check-role no-select" onClick={openPopup}>
                {playerName}
            </div>

            {gameStatus !== 'game' && (
                <>
                    <div className="btn-con">
                        <button
                            type="button"
                            className={`btn-start ${isReady ? 'is-ready' : ''}`}
                            onClick={toggleReady}
                            onPointerDown={primeSfx}  // แตะปุ๊บ “ปลดล็อก” ชัวร์
                            disabled={loading || !playerId}
                        >
                            {isReady ? 'ยังไม่พร้อม' : 'พร้อม'}
                        </button>
                    </div>

                    <span className='game-info'>กดที่ชื่อของตัวเองเพื่อเช็คบทบาทก่อนกดพร้อมเสมอ</span>
                </>
            )}

            {(nightOverlay || dayOverlay) && createPortal(
                <div className={`phase-overlay ${nightOverlay ? 'is-night' : 'is-day'}`}>
                    <div className="phase-overlay__card">
                        {nightOverlay ? 'ทุกคนหลับตา' : 'ทุกคนลืมตา'}
                    </div>
                </div>,
                document.body
            )}

            {voteOverlayOpen && createPortal(
                <VoteResultsOverlay
                    isOpen={voteOverlayOpen}
                    results={voteOverlayData.results}
                    winnerId={voteOverlayData.winnerId}
                    tied={voteOverlayData.tied}
                    players={players}
                />,
                document.body
            )}

            {countdownEndAt && displaySecs > 0 && (
                <CountdownCircleTimer
                    key={countdownKey}
                    isPlaying
                    duration={TOTAL_SECONDS}
                    initialRemainingTime={displaySecs}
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
                    isAlive={isAlive}
                    players={players}
                    meId={selfId}
                    isHost={isHost}
                />
            )}

            {gameStatus === 'game' && phase === 'day' && (
                <DayDirector
                    token={token}
                    phase={phase}
                    getNowMs={nowMs}
                    isAlive={isAlive}
                    players={players}
                    meId={selfId}
                    currentDay={currentDay}
                />
            )}

            {gameStatus === 'game' && !isAlive && <DeadOverlay isOpen />}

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