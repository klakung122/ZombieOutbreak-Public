import { useEffect, useState, useMemo } from 'react'
import Player from './Player'
import Game from './Game'
import WinScreen from '../components/WinScreen'
import { socket } from '../socket'
import { useParams, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { getPlayerSession } from '../utils/storage'

const API_BASE = import.meta.env.VITE_API_BASE
const isValidToken = (t) => /^[A-Z0-9]{5}$/.test(t)

function prettyReason(code, payload = {}) {
    switch (String(code || '')) {
        case 'MADMAN_EXECUTED':
            return 'Madman ถูกโหวตออก';
        case 'ZOMBIE_OUTNUMBER':
            // ถ้า server ใส่มาด้วยจะโชว์  Z vs H
            return `ซอมบี้มีจำนวนมากกว่าหรือเท่ามนุษย์${payload.zombies != null && payload.humans != null ? ` (${payload.zombies} vs ${payload.humans})` : ''}`;
        case 'NO_ZOMBIE_LEFT':
            return 'ซอมบี้ถูกกำจัดจนหมด';
        default:
            // ถ้าไม่รู้จักโค้ด ให้โชว์ข้อความดิบ หรือปล่อยว่าง
            return code || '';
    }
}

function Play() {
    const { token: raw } = useParams()
    const token = useMemo(() => (raw || '').toUpperCase(), [raw])
    const navigate = useNavigate()
    const [phase, setPhase] = useState('lobby') // 'lobby' | 'game' | 'ended'

    // ⬇️ เก็บข้อมูลจบเกม
    const [winInfo, setWinInfo] = useState(null);  // { winner, reason, dayNumber }
    const [winPlayers, setWinPlayers] = useState([]); // players ตอนจบ

    useEffect(() => {
        if (!isValidToken(token)) navigate('/', { replace: true })
    }, [token, navigate])

    // join room
    useEffect(() => {
        const s = getPlayerSession(token)
        if (s?.playerId) socket.emit('room:join', token)

        const onConnect = () => {
            const ss = getPlayerSession(token)
            if (ss?.playerId) socket.emit('room:join', token)
        }
        socket.on('connect', onConnect)
        return () => socket.off('connect', onConnect)
    }, [token])

    // start → game
    useEffect(() => {
        const onStarted = (msg) => {
            if (msg?.token?.toUpperCase() !== token) return
            setPhase('game')
            setWinInfo(null)            // เคลียร์ข้อมูลเก่า
            setWinPlayers([])
        }
        socket.on('game:started', onStarted)
        return () => socket.off('game:started', onStarted)
    }, [token])

    // ended → win screen
    useEffect(() => {
        const onEnded = async (msg) => {
            if (msg?.token?.toUpperCase() !== token) return
            setPhase('ended')
            setWinInfo({
                winner: msg?.winner || 'HUMAN',
                reason: prettyReason(msg?.reason, msg),
                dayNumber: msg?.dayNumber ?? null,
            });
            try {
                const { data } = await axios.get(`${API_BASE}/api/games/${token}/players`)
                setWinPlayers(Array.isArray(data?.players) ? data.players : [])
            } catch { setWinPlayers([]) }
        }
        socket.on('game:ended', onEnded)
        return () => socket.off('game:ended', onEnded)
    }, [token])

    // initial status
    useEffect(() => {
        let alive = true
            ; (async () => {
                try {
                    const { data } = await axios.get(`${API_BASE}/api/games/${token}/status`)
                    if (!alive) return
                    if (!data?.ok) return navigate('/', { replace: true })

                    const status = data.status
                    const lobby = status === 'lobby'
                    const inProgress = status === 'pending' || status === 'game'
                    const ended = status === 'ended'

                    if (ended) {
                        setPhase('ended')
                        // ถ้าต้องการลองดึงผลจบเกมจาก API แยก (ถ้ามี) ก็ทำที่นี่
                        try {
                            const { data: p } = await axios.get(`${API_BASE}/api/games/${token}/players`)
                            setWinPlayers(Array.isArray(p?.players) ? p.players : [])
                        } catch { }
                        // winner/reason อาจไม่ได้จาก endpoint นี้ — ปล่อยเป็น default ได้
                        setWinInfo(v => v || { winner: 'HUMAN', reason: 'เกมจบแล้ว', dayNumber: null })
                    } else if (inProgress) {
                        const session = getPlayerSession(token)
                        if (!session) return navigate('/', { replace: true })
                        setPhase('game')
                    } else if (lobby) {
                        setPhase('lobby')
                    } else {
                        navigate('/', { replace: true })
                    }
                } catch {
                    navigate('/', { replace: true })
                }
            })()
        return () => { alive = false }
    }, [token, navigate])

    useEffect(() => {
        if (phase === 'game') {
            const session = getPlayerSession(token)
            if (!session) navigate('/', { replace: true })
        }
    }, [phase, token, navigate])

    // ⬇️ สลับจอด้วย phase
    if (phase === 'lobby') {
        return <Player token={token} onStart={() => setPhase('game')} />
    }

    if (phase === 'ended') {
        return (
            <WinScreen
                winner={winInfo?.winner}
                reason={winInfo?.reason}
                dayNumber={winInfo?.dayNumber}
                players={winPlayers}
                onExit={() => navigate('/', { replace: true })}
            />
        )
    }

    // phase === 'game'
    return <Game token={token} />
}

export default Play