import React, { useEffect, useMemo, useState, useCallback } from 'react'
import '../styles/Game.css'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import { getPlayerSession } from '../utils/storage'
import ModalWrapper from '../components/ModalWrapper'
import { socket } from '../socket'

const API_BASE = import.meta.env.VITE_API_BASE

function Game({ token }) {
    const [Popup, setPopup] = useState(false)

    const openPopup = () => setPopup(true)
    const closePopup = () => setPopup(false)

    const session = useMemo(() => getPlayerSession(token), [token])
    const playerId = session?.playerId;

    const [info, setInfo] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')

    const isReady = !!info?.is_ready;

    const refresh = useCallback(async () => {
        if (!playerId) return
        setLoading(true); setError('')
        try {
            // ใช้ AbortController กัน memory leak
            const controller = new AbortController()
            const { data } = await axios.get(
                `${API_BASE}/api/games/${token}/players/${playerId}`,
                { signal: controller.signal }
            )
            if (data?.ok) setInfo(data.player)
            else setError(data?.error || 'โหลดข้อมูลไม่สำเร็จ')
            return () => controller.abort()
        } catch (e) {
            setError('โหลดข้อมูลไม่สำเร็จ')
        } finally {
            setLoading(false)
        }
    }, [token, playerId])

    // โหลดครั้งแรก/เมื่อ token หรือ playerId เปลี่ยน
    useEffect(() => { refresh() }, [refresh])

    // รีโหลดเมื่อมีสัญญาณจากเซิร์ฟเวอร์
    useEffect(() => {
        const onPlayersUpdate = ({ token: t }) => { if (t === token) refresh() }
        const onGameStarted = ({ token: t }) => { if (t === token) refresh() }

        socket.on('players:update', onPlayersUpdate)
        socket.on('game:started', onGameStarted)

        return () => {
            socket.off('players:update', onPlayersUpdate)
            socket.off('game:started', onGameStarted)
        }
    }, [token, refresh])

    // อยากรีโหลดตอนเปิดโมดอลก็ได้
    useEffect(() => { if (Popup) refresh() }, [Popup, refresh])

    const toggleReady = async () => {
        if (!playerId) return;
        try {
            setLoading(true);
            await axios.patch(`${API_BASE}/api/games/${token}/players/${playerId}/ready`, {
                ready: !isReady
            });
            // อัปเดตสถานะใน local state ทันทีให้ UI ตอบสนองเร็ว
            setInfo(prev => prev ? { ...prev, is_ready: Number(!isReady) } : prev);
        } catch (e) {
            alert(e?.response?.data?.error || 'เปลี่ยนสถานะไม่สำเร็จ');
        } finally {
            setLoading(false);
        }
    };

    const playerName = info?.player_name || session?.playerName || 'ผู้เล่น';
    const roleText = info?.role_name_th || info?.role_code || '— ยังไม่มีบทบาท —';
    const ability = info?.role_description || '-';

    return (
        <div className='add'>
            <div className="player check-role no-select" onClick={openPopup}>
                {playerName}
            </div>

            <div className="btn-con">
                <button type="button" className={`btn-start ${isReady ? 'is-ready' : ''}`} onClick={toggleReady}
                    disabled={loading || !playerId}>{isReady ? 'ยังไม่พร้อม' : 'พร้อม'}</button>
            </div>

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