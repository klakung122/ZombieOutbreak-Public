import React, { useEffect, useState, useRef } from 'react'
import '../styles/Player.css'
import { FaWindowClose } from "react-icons/fa"
import { useParams, useNavigate } from "react-router-dom"
import axios from 'axios'
import ModalWrapper from '../components/ModalWrapper'
import { QRCodeCanvas } from 'qrcode.react'
import { getPlayerSession, savePlayerSession, clearPlayerSession } from '../utils/storage'
import { socket } from '../socket'

const API_BASE = import.meta.env.VITE_API_BASE

function Player() {
    const { token } = useParams()
    const [players, setPlayers] = useState([])
    const [loading, setLoading] = useState(true)
    const [inviteOpen, setInviteOpen] = useState(false)
    const [error, setError] = useState("")
    const roomUrl = `${window.location.origin}/${token}`
    const qrBoxRef = useRef(null)
    const [joined, setJoined] = useState(false)
    const [nameInput, setNameInput] = useState("")
    const session = React.useMemo(() => getPlayerSession(token), [token])
    const amHost = !!session?.isHost
    const myPlayerId = session?.playerId

    const navigate = useNavigate()

    const openInvite = () => setInviteOpen(true)
    const closeInvite = () => setInviteOpen(false)

    const handleJoin = async () => {
        if (!nameInput.trim()) return alert('กรุณากรอกชื่อ')
        try {
            const res = await axios.post(`${API_BASE}/api/games/${token}/join`, { playerName: nameInput })
            if (res.data.ok) {
                const { playerId, gameId } = res.data
                savePlayerSession({ token, playerName: nameInput.trim(), playerId, gameId, isHost: false })
                setJoined(true)
                fetchPlayers()
            } else {
                alert(res.data.error || 'เข้าห้องไม่สำเร็จ')
            }
        } catch (e) {
            console.error(e)
            alert('เกิดข้อผิดพลาดตอนเข้าห้อง')
        }
    }

    const fetchPlayers = React.useCallback(async () => {
        try {
            setLoading(true)
            const res = await axios.get(`${API_BASE}/api/games/${token}/players`)
            const list = res.data.players || []
            setPlayers(list)
            setError("")
            return list
        } catch (e) {
            console.error(e)
            setPlayers([])
            setError("โหลดรายชื่อผู้เล่นไม่สำเร็จ")
            return null
        } finally {
            setLoading(false)
        }
    }, [token])

    useEffect(() => {
        if (!token) return

        const session = getPlayerSession(token)
        setJoined(!!session?.playerName)

        const ensureRedirectIfKicked = (list) => {
            if (!Array.isArray(list)) return
            const me = getPlayerSession(token)
            if (me?.playerId && !list.some(p => p.id === me.playerId)) {
                // เราโดนลบออกจากห้อง
                clearPlayerSession(token)
                navigate("/", { replace: true }) // เปลี่ยนเป็น path หน้าแรกของโปรเจกต์คุณ
            } else if (me?.playerId) {
                // sync isHost ให้ตรงกับ server เผื่อมีการโอน host
                const mine = list.find(p => p.id === me.playerId)
                const nowHost = !!mine?.is_host
                if (me.isHost !== nowHost) {
                    savePlayerSession({ ...me, isHost: nowHost })
                }
            }
        }

        // โหลดครั้งแรก
        fetchPlayers().then(ensureRedirectIfKicked)

        // ใช้ payload จาก socket ถ้ามี
        const onPlayersUpdate = async (payload) => {
            if (Array.isArray(payload)) {
                setPlayers(payload)
                setError("")
                setLoading(false)
                ensureRedirectIfKicked(payload)
            } else {
                const list = await fetchPlayers()
                ensureRedirectIfKicked(list)
            }
        }

        socket.on("players:update", onPlayersUpdate)
        return () => socket.off("players:update", onPlayersUpdate)
    }, [fetchPlayers, token, navigate])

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
                    <button className='btn-add' onClick={handleJoin}>เข้าร่วมเกม</button>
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
                <div key={p.id} className="player">
                    {p.player_name}
                    {amHost && !p.is_host && p.id !== myPlayerId && (
                        <FaWindowClose className="icon" onClick={() => handleKick(p.id)} />
                    )}
                </div>
            ))}

            <div className="btn-con">
                <button type="button" className='btn-add' onClick={openInvite}>เชิญเพื่อน</button>
            </div>

            <div className="btn-con">
                <button type="button" className='btn-start'>เริ่มเกม</button>
            </div>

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