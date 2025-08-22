import React, { useEffect, useState, useRef } from 'react'
import '../styles/Player.css'
import { FaWindowClose } from "react-icons/fa"
import { useNavigate } from "react-router-dom"
import axios from 'axios'
import ModalWrapper from '../components/ModalWrapper'
import { QRCodeCanvas } from 'qrcode.react'
import { getPlayerSession, savePlayerSession, clearPlayerSession } from '../utils/storage'
import { socket } from '../socket'

const API_BASE = import.meta.env.VITE_API_BASE

function Player({ token, onStart }) {
    const [players, setPlayers] = useState([])
    const [loading, setLoading] = useState(true)
    const [inviteOpen, setInviteOpen] = useState(false)
    const [error, setError] = useState("")
    const roomUrl = `${window.location.origin}/${token}`
    const qrBoxRef = useRef(null)
    const [joined, setJoined] = useState(() => !!getPlayerSession(token)?.playerName)
    const [nameInput, setNameInput] = useState("")
    const session = React.useMemo(() => getPlayerSession(token), [token])
    const amHost = !!session?.isHost
    const myPlayerId = session?.playerId

    const navigate = useNavigate()

    const openInvite = () => setInviteOpen(true)
    const closeInvite = () => setInviteOpen(false)

    useEffect(() => {
        const s = getPlayerSession(token)
        if (s?.playerId) {
            socket.emit('join-room', { token, playerId: s.playerId })
        }
    }, [token, joined])

    const handleJoin = async () => {
        const name = nameInput.trim();
        if (!name) return alert('กรุณากรอกชื่อ');

        try {
            const res = await axios.post(`${API_BASE}/api/games/${token}/join`, { playerName: name });

            if (res.data.ok) {
                const { playerId, gameId } = res.data;
                savePlayerSession({ token, playerName: name, playerId, gameId, isHost: false });
                socket.emit('join-room', { token, playerId });

                setJoined(true);
                fetchPlayers();
            } else {
                alert(res.data.error || 'เข้าห้องไม่สำเร็จ');
            }
        } catch (e) {
            if (axios.isAxiosError(e) && e.response) {
                if (e.response.status === 409) {
                    alert('มีคนใช้ชื่อนี้แล้ว เลือกชื่ออื่นนะ');
                } else if (e.response.data?.error) {
                    alert(e.response.data.error);
                } else {
                    alert('เกิดข้อผิดพลาดตอนเข้าห้อง');
                }
            } else {
                console.error(e);
                alert('เกิดข้อผิดพลาดตอนเข้าห้อง');
            }
        }
    };

    const fetchPlayers = React.useCallback(async () => {
        try {
            setLoading(true)
            const res = await axios.get(`${API_BASE}/api/games/${token}/players`)
            const list = res.data.players || []
            setPlayers(list); setError(""); return { list }
        } catch (e) {
            if (axios.isAxiosError(e) && [400, 404].includes(e.response?.status)) {
                clearPlayerSession(token)
                navigate('/', { replace: true })
                return { notFound: true }
            }
            console.error(e); setPlayers([]); setError("โหลดรายชื่อผู้เล่นไม่สำเร็จ")
            return { notFound: false }
        } finally { setLoading(false) }
    }, [token, navigate])

    const ensureRedirectIfKicked = React.useCallback((list) => {
        const s = getPlayerSession(token)
        if (s?.playerId && !list.some(p => p.id === s.playerId)) {
            // เราโดนเตะออกแล้ว
            clearPlayerSession(token)
            navigate('/', { replace: true })
        }
    }, [token, navigate])

    useEffect(() => {
        const handleNotFound = () => {
            clearPlayerSession(token)
            navigate('/', { replace: true })
        }

        // โหลดครั้งแรก
        fetchPlayers().then(r => {
            if (r?.list) ensureRedirectIfKicked(r.list)
            else if (r?.notFound) { clearPlayerSession(token); navigate('/', { replace: true }) }
        })

        // ฟัง realtime
        const onPlayersUpdate = async (payload) => {
            if (Array.isArray(payload)) {
                setPlayers(payload)
                setError("")
                setLoading(false)
                ensureRedirectIfKicked(payload)

                // sync isHost ใน localStorage (ออปชัน)
                const s = getPlayerSession(token)
                if (s?.playerId) {
                    const me = payload.find(p => p.id === s.playerId)
                    const nowHost = !!me?.is_host
                    if (s.isHost !== nowHost) savePlayerSession({ ...s, isHost: nowHost })
                }
            } else {
                const r = await fetchPlayers()
                if (r?.list) ensureRedirectIfKicked(r.list)   // ✅ และเช็คตอน fallback
                else if (r?.notFound) { clearPlayerSession(token); navigate('/', { replace: true }) }
            }
        }

        socket.on('players:update', onPlayersUpdate)
        return () => socket.off('players:update', onPlayersUpdate)
    }, [fetchPlayers, token, navigate, ensureRedirectIfKicked])

    const copyLink = async () => {
        await navigator.clipboard.writeText(roomUrl)
        alert('คัดลอกลิงก์แล้ว!')
    }

    const handleKick = React.useCallback(async (pid) => {
        if (!confirm('ลบผู้เล่นคนนี้ออกจากห้องใช่ไหม?')) return
        try {
            setLoading(true)
            await axios.delete(`${API_BASE}/api/games/${token}/players/${pid}`)
            // ไม่จำเป็นต้อง refetch เพราะ server จะ emit 'players:update'
            // แต่จะทำ optimistic ก็ได้:
            setPlayers(prev => prev.filter(p => p.id !== pid))
        } catch (e) {
            console.error(e)
            alert(e?.response?.data?.error || 'ลบไม่สำเร็จ')
        } finally {
            setLoading(false)
        }
    }, [token])

    const handleStartGame = async () => {
        try {
            // แนะนำให้ส่ง playerId ไปด้วย เพื่อให้เซิร์ฟเวอร์เช็คสิทธิ์หัวห้อง
            await axios.post(`${API_BASE}/api/games/${token}/start`, {
                playerId: session?.playerId,
            })
            onStart?.()
        } catch (e) {
            alert(e?.response?.data?.error || 'เริ่มเกมไม่สำเร็จ')
        }
    }

    if (!joined) {
        return (
            <div className="add">
                <h3>เข้าร่วมห้อง {token}</h3>
                <input
                    type="text"
                    className='input'
                    placeholder="ใส่ชื่อผู้เล่น"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                />
                <div className="btn-con">
                    <button className='btn-add no-select' onClick={handleJoin}>เข้าร่วมเกม</button>
                </div>
            </div>
        )
    }

    return (
        <div className='add'>
            <h3>ห้อง: {token}</h3>

            {loading && <div>กำลังโหลด...</div>}
            {error && <div style={{ color: 'crimson' }}>{error}</div>}

            {!loading && !error && players.map(p => (
                <div key={p.id} className="player no-select">
                    {p.player_name}
                    {amHost && !p.is_host && p.id !== myPlayerId && (
                        <FaWindowClose className="icon" onClick={() => handleKick(p.id)} />
                    )}
                </div>
            ))}

            <div className="btn-con">
                <button type="button" className='btn-add no-select' onClick={openInvite}>เชิญเพื่อน</button>
            </div>

            {amHost && (
                <div className="btn-con">
                    <button type="button" className='btn-start no-select' onClick={handleStartGame}>เริ่มเกม</button>
                </div>
            )}

            <ModalWrapper isOpen={inviteOpen} onClose={closeInvite}>
                <div className="invite-modal">
                    <div
                        ref={qrBoxRef}
                        style={{ display: 'grid', placeItems: 'center', padding: '16px', background: '#fff', borderRadius: 12 }}
                    >
                        <QRCodeCanvas
                            value={roomUrl}
                            size={220}           // ปรับขนาดตามต้องการ
                            level="H"
                        />
                    </div>

                    <button type="button" className="btn-copy" onClick={copyLink}>คัดลอกลิงก์</button>
                </div>
            </ModalWrapper>
        </div>
    )
}

export default Player