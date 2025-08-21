import React, { useEffect, useState, useRef } from 'react'
import '../styles/Player.css'
import { FaWindowClose } from "react-icons/fa"
import { useParams } from "react-router-dom"
import axios from 'axios'
import ModalWrapper from '../components/ModalWrapper'
import { QRCodeCanvas } from 'qrcode.react'
import { getPlayerSession, savePlayerSession } from '../utils/storage'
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
            setPlayers(res.data.players || [])
            setError("")
        } catch (e) {
            console.error(e)
            setPlayers([])
            setError("โหลดรายชื่อผู้เล่นไม่สำเร็จ")
        } finally {
            setLoading(false)
        }
    }, [token])

    useEffect(() => {
        const session = getPlayerSession(token)
        if (session?.playerName) {
            setJoined(true)
        }

        fetchPlayers()

        socket.on("players:update", fetchPlayers)

        return () => {
            socket.off("players:update", fetchPlayers)
        }
    }, [fetchPlayers, token])

    const copyLink = async () => {
        await navigator.clipboard.writeText(roomUrl)
        alert('คัดลอกลิงก์แล้ว!')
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
                <div key={p.id} className='player'>
                    {p.player_name}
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