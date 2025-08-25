import { useEffect, useState, useMemo } from 'react'
import Player from './Player'
import Game from './Game'
import { socket } from '../socket'
import { useParams, useNavigate } from 'react-router-dom'
import axios from 'axios'
import { getPlayerSession } from '../utils/storage'

const API_BASE = import.meta.env.VITE_API_BASE
const isValidToken = (t) => /^[A-Z0-9]{5}$/.test(t)

function Play() {
    const { token: raw } = useParams()
    const token = useMemo(() => (raw || '').toUpperCase(), [raw])
    const navigate = useNavigate()
    const [phase, setPhase] = useState('lobby') // 'lobby' | 'game'

    // validate token
    useEffect(() => {
        if (!isValidToken(token)) navigate('/', { replace: true })
    }, [token, navigate])

    // join socket room เมื่อรู้ token และมี session
    useEffect(() => {
        const s = getPlayerSession(token)
        if (s?.playerId) {
            socket.emit('room:join', token) // ให้ server ฟัง 'room:join'
        }

        // เผื่อหลุดแล้วต่อใหม่ ให้ join อีกครั้ง
        const onConnect = () => {
            const ss = getPlayerSession(token)
            if (ss?.playerId) socket.emit('room:join', token)
        }
        socket.on('connect', onConnect)
        return () => socket.off('connect', onConnect)
    }, [token])

    // รับสัญญาณเริ่มเกม
    useEffect(() => {
        const onStarted = (msg) => {
            if (msg?.token?.toUpperCase() !== token) return
            setPhase('game')
        }
        socket.on('game:started', onStarted)
        return () => socket.off('game:started', onStarted)
    }, [token])

    // เช็กสถานะจาก API ตอนเข้าเพจ/เปลี่ยนห้อง
    useEffect(() => {
        let alive = true
            ; (async () => {
                try {
                    const { data } = await axios.get(`${API_BASE}/api/games/${token}/status`)
                    if (!alive) return

                    if (!data?.ok) return navigate('/', { replace: true })

                    const status = data.status
                    const ended = status === 'ended'
                    const lobby = status === 'lobby'
                    const inProgress = status === 'pending' || status === 'game'

                    if (ended) return navigate('/', { replace: true })

                    if (inProgress) {
                        // เกมเริ่มแล้ว ต้องมี session
                        const session = getPlayerSession(token)
                        if (!session) return navigate('/', { replace: true })
                        setPhase('game') // ใช้ 'game' ให้ตรงกับ socket
                    } else if (lobby) {
                        setPhase('lobby')
                    } else {
                        // เฟสอื่น ๆ ยังไม่รองรับ
                        navigate('/', { replace: true })
                    }
                } catch (e) {
                    console.error(e)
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

    return phase === 'lobby'
        ? <Player token={token} onStart={() => setPhase('game')} />
        : <Game token={token} />
}

export default Play