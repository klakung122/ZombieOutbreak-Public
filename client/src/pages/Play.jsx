import React, { useEffect, useState, useMemo } from 'react'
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
    const [phase, setPhase] = useState('lobby')

    useEffect(() => {
        if (!isValidToken(token)) {
            navigate('/', { replace: true })
        }
    }, [token, navigate])

    useEffect(() => {
        const onStarted = () => setPhase('game')
        socket.on('game:started', onStarted)
        return () => socket.off('game:started', onStarted)
    }, [])


    useEffect(() => {
        let alive = true;
        (async () => {
            try {
                const { data } = await axios.get(`${API_BASE}/api/games/${token}/status`);
                if (!alive) return;

                if (data?.ok) {
                    const inProgress = data.status === 'in_progress';
                    const finished = data.status === 'finished';

                    if (finished) {
                        navigate('/', { replace: true });
                        return;
                    }

                    if (inProgress) {
                        // ✅ ใช้รูปแบบใหม่: ต้องส่ง token เข้าไป
                        const session = getPlayerSession(token);

                        if (!session) {
                            // ยังไม่เคย join ห้องนี้ -> เด้งกลับ
                            navigate('/', { replace: true });
                            return;
                        }

                        // เคย join แล้ว -> เข้าเกมต่อได้
                        setPhase('game');
                    } else {
                        // lobby อยู่ต่อเพื่อ join
                        setPhase('lobby');
                    }
                } else {
                    navigate('/', { replace: true });
                }
            } catch (e) {
                console.error(e);
                navigate('/', { replace: true });
            }
        })();

        return () => { alive = false; };
    }, [token, navigate]);

    return phase === 'lobby'
        ? <Player token={token} onStart={() => setPhase('game')} />
        : <Game token={token} />
}

export default Play