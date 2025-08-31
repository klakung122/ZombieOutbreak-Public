import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react'
import '../styles/Player.css'
import { FaWindowClose } from "react-icons/fa"
import { useNavigate } from "react-router-dom"
import axios from 'axios'
import ModalWrapper from '../components/ModalWrapper'
import { QRCodeCanvas } from 'qrcode.react'
import { getPlayerSession, savePlayerSession, clearPlayerSession } from '../utils/storage'
import { socket } from '../socket'
import Swal from 'sweetalert2'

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
    const session = useMemo(() => getPlayerSession(token), [token])
    const amHost = !!session?.isHost
    const myPlayerId = session?.playerId
    const lastTsRef = useRef(0)
    const mountedRef = useRef(true)

    const navigate = useNavigate()

    const openInvite = () => setInviteOpen(true)
    const closeInvite = () => setInviteOpen(false)

    useEffect(() => {
        mountedRef.current = true

        const s = getPlayerSession(token)
        if (s?.playerId) {
            // ✅ ให้ตรงกับ backend: 'room:join'
            socket.emit('room:join', token.toUpperCase())
        }

        // ถ้าหลุดแล้วต่อใหม่ ให้ join อัตโนมัติด้วย
        const onConnect = () => {
            const ss = getPlayerSession(token)
            if (ss?.playerId) {
                socket.emit('room:join', token.toUpperCase())
            }
        }
        socket.on('connect', onConnect)

        return () => {
            mountedRef.current = false
            socket.off('connect', onConnect)
        }
    }, [token, joined])

    const handleJoin = async () => {
        const name = nameInput.trim();
        if (!name) {
            Swal.fire({
                icon: 'warning',
                title: 'กรุณากรอกชื่อ',
                confirmButtonText: 'ตกลง',
            });
            return;
        }

        try {
            const res = await axios.post(`${API_BASE}/api/games/${token}/join`, { playerName: name });

            if (res.data.ok) {
                const { playerId, gameId } = res.data;
                savePlayerSession({ token, playerName: name, playerId, gameId, isHost: false });
                socket.emit('join-room', { token, playerId });

                setJoined(true);
                fetchPlayers();

                Swal.fire({
                    icon: 'success',
                    title: 'เข้าห้องสำเร็จ!',
                    text: `${name} เข้าห้องเรียบร้อยแล้ว`,
                    timer: 1500,
                    showConfirmButton: false,
                });
            } else {
                Swal.fire({
                    icon: 'error',
                    title: 'เข้าห้องไม่สำเร็จ',
                    text: res.data.error || 'ลองใหม่อีกครั้ง',
                });
            }
        } catch (e) {
            if (axios.isAxiosError(e) && e.response) {
                if (e.response.status === 409) {
                    Swal.fire({
                        icon: 'error',
                        title: 'ชื่อซ้ำ',
                        text: 'มีคนใช้ชื่อนี้แล้ว เลือกชื่ออื่นนะ',
                    });
                } else if (e.response.data?.error) {
                    Swal.fire({
                        icon: 'error',
                        title: 'ผิดพลาด',
                        text: e.response.data.error,
                    });
                } else {
                    Swal.fire({
                        icon: 'error',
                        title: 'ผิดพลาด',
                        text: 'เกิดข้อผิดพลาดตอนเข้าห้อง',
                    });
                }
            } else {
                console.error(e);
                Swal.fire({
                    icon: 'error',
                    title: 'ผิดพลาด',
                    text: 'เกิดข้อผิดพลาดตอนเข้าห้อง',
                });
            }
        }
    };

    const fetchPlayers = useCallback(async () => {
        try {
            setLoading(true)
            const res = await axios.get(`${API_BASE}/api/games/${token}/players`)
            const list = res.data.players || []
            if (!mountedRef.current) return { list: null }
            setPlayers(list)
            setError("")
            return { list }
        } catch (e) {
            if (axios.isAxiosError(e) && [400, 404].includes(e.response?.status)) {
                clearPlayerSession(token)
                navigate('/', { replace: true })
                return { notFound: true }
            }
            console.error(e)
            if (mountedRef.current) {
                setPlayers([])
                setError("โหลดรายชื่อผู้เล่นไม่สำเร็จ")
            }
            return { notFound: false }
        } finally {
            if (mountedRef.current) setLoading(false)
        }
    }, [token, navigate])

    const ensureRedirectIfKicked = useCallback((list) => {
        const s = getPlayerSession(token)
        if (s?.playerId && !list.some(p => p.id === s.playerId)) {
            // โดนเตะ
            clearPlayerSession(token)
            navigate('/', { replace: true })
        }
    }, [token, navigate])

    useEffect(() => {
        let cancelled = false

        const handleNotFound = () => {
            clearPlayerSession(token)
            navigate('/', { replace: true })
        }

        // โหลดครั้งแรก
        fetchPlayers().then((r) => {
            if (cancelled) return
            if (r?.list) {
                ensureRedirectIfKicked(r.list)
            } else if (r?.notFound) {
                handleNotFound()
            }
        })

        // --- จัดการ players:update / players:refresh ---
        const onPlayersUpdate = async (payload) => {
            if (cancelled) return

            // รองรับ legacy ที่ส่งเป็น array
            const isLegacyArray = Array.isArray(payload)
            const msg = isLegacyArray ? { token, players: payload, ts: Date.now() } : payload

            if (msg?.token?.toUpperCase() !== token.toUpperCase()) return

            // กันแพ็กเกจเก่าทับใหม่
            const incomingTs = typeof msg.ts === 'number' ? msg.ts : Date.now()
            if (incomingTs < lastTsRef.current) return
            lastTsRef.current = incomingTs

            if (Array.isArray(msg.players)) {
                if (!mountedRef.current) return
                setPlayers(msg.players)
                setError("")
                setLoading(false)
                ensureRedirectIfKicked(msg.players)

                const s = getPlayerSession(token)
                if (s?.playerId) {
                    const me = msg.players.find(p => p.id === s.playerId)
                    const nowHost = !!me?.is_host
                    if (s.isHost !== nowHost) savePlayerSession({ ...s, isHost: nowHost })
                }
                return
            }

            // ถ้า server แค่สั่งให้รีเฟรช
            const r = await fetchPlayers()
            if (cancelled) return
            if (r?.list) ensureRedirectIfKicked(r.list)
            else if (r?.notFound) handleNotFound()
        }

        const onPlayersRefresh = async () => {
            const r = await fetchPlayers()
            if (cancelled) return
            if (r?.list) ensureRedirectIfKicked(r.list)
            else if (r?.notFound) handleNotFound()
        }

        socket.on('players:update', onPlayersUpdate)
        socket.on('players:refresh', onPlayersRefresh)

        return () => {
            cancelled = true
            socket.off('players:update', onPlayersUpdate)
            socket.off('players:refresh', onPlayersRefresh)
        }
    }, [fetchPlayers, token, navigate, ensureRedirectIfKicked])

    const copyLink = async () => {
        await navigator.clipboard.writeText(roomUrl)

        Swal.fire({
            toast: true,
            position: 'top',   // หรือ 'bottom-end'
            icon: 'success',
            title: 'คัดลอกลิงก์แล้ว!',
            showConfirmButton: false,
            timer: 2000,
            timerProgressBar: true,
        })
    }

    const handleKick = useCallback(async (pid) => {
        const result = await Swal.fire({
            title: 'ยืนยันการลบ?',
            text: 'ลบผู้เล่นคนนี้ออกจากห้องใช่ไหม?',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'ใช่, ลบเลย',
            cancelButtonText: 'ยกเลิก',
            reverseButtons: true,
        })

        if (!result.isConfirmed) return

        try {
            setLoading(true)
            await axios.delete(`${API_BASE}/api/games/${token}/players/${pid}`)

            // optimistic update
            setPlayers(prev => prev.filter(p => p.id !== pid))

            Swal.fire({
                icon: 'success',
                title: 'ลบสำเร็จ',
                text: 'ผู้เล่นถูกลบออกจากห้องแล้ว',
                timer: 1500,
                showConfirmButton: false,
            })
        } catch (e) {
            console.error(e)
            Swal.fire({
                icon: 'error',
                title: 'ผิดพลาด',
                text: e?.response?.data?.error || 'ลบไม่สำเร็จ',
            })
        } finally {
            setLoading(false)
        }
    }, [token])

    const handleStartGame = async () => {
        try {
            // ส่ง playerId ไปด้วย เพื่อให้เซิร์ฟเวอร์เช็คสิทธิ์หัวห้อง
            await axios.post(`${API_BASE}/api/games/${token}/pending`, {
                playerId: session?.playerId,
            })

            Swal.fire({
                icon: 'success',
                title: 'เริ่มเกมสำเร็จ!',
                text: 'เกมกำลังจะเริ่มต้นแล้ว',
                timer: 1500,
                showConfirmButton: false,
            })

            onStart?.()
        } catch (e) {
            Swal.fire({
                icon: 'error',
                title: 'เริ่มเกมไม่สำเร็จ',
                text: e?.response?.data?.error || 'โปรดลองอีกครั้ง',
            })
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
                        style={{ display: 'grid', justifyContent: 'center', padding: '16px', background: '#fff', borderRadius: 12 }}
                    >
                        <QRCodeCanvas
                            value={roomUrl}
                            size={220}           // ปรับขนาดตามต้องการ
                            level="H"
                        />
                    </div>

                    <button type="button" className="btn-add" onClick={copyLink}>คัดลอกลิงก์</button>
                </div>
            </ModalWrapper>
        </div>
    )
}

export default Player