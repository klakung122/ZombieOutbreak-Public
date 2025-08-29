// InspectorCard.jsx
import React, { useMemo, useRef, useState, useEffect } from 'react'
import axios from 'axios'
import Swal from 'sweetalert2'
import RoleTimer from './RoleTimer'
import PlayerNameList from './PlayerNameList'
import { socket } from '../../../socket'

const API_BASE = import.meta.env.VITE_API_BASE

export default function InspectorCard({
    token,
    players = [],
    remain,
    endAtNum,
    timerKey,
    meId,
}) {
    const [selectedId, setSelectedId] = useState(null)
    const [uiBusy, setUiBusy] = useState(false)
    const [locked, setLocked] = useState(false)

    // overlay ผลการส่อง
    const [ovOpen, setOvOpen] = useState(false)
    const [ovGood, setOvGood] = useState(null) // true/false
    const [ovName, setOvName] = useState('')

    const busyRef = useRef(false)
    const confirmOpenRef = useRef(false)

    const nameById = useMemo(() => {
        const m = new Map()
        players.forEach(p => m.set(Number(p.id), p.player_name || p.name || `Player#${p.id}`))
        return m
    }, [players])

    // ⏱️ Auto-hide overlay ใน 5 วินาทีทุกครั้งที่เปิด
    useEffect(() => {
        if (!ovOpen) return
        const id = setTimeout(() => setOvOpen(false), 5000)
        return () => clearTimeout(id)
    }, [ovOpen])

    const confirmAndSubmit = async (targetId) => {
        if (!targetId || busyRef.current || !token || !meId) return
        const targetName = nameById.get(Number(targetId)) || `Player#${targetId}`

        if (confirmOpenRef.current) return
        confirmOpenRef.current = true

        const { isConfirmed } = await Swal.fire({
            icon: 'question',
            title: 'ยืนยันการส่อง?',
            html: `<div style="font-size:14px">คุณจะ <b>ส่อง ${targetName}</b></div>`,
            showCancelButton: true,
            confirmButtonText: 'ยืนยันส่อง',
            cancelButtonText: 'ยกเลิก',
            reverseButtons: true,
            focusConfirm: true,
        })

        confirmOpenRef.current = false
        if (!isConfirmed) { setSelectedId(null); return }

        busyRef.current = true
        setUiBusy(true)
        Swal.fire({
            title: 'กำลังบันทึก...',
            didOpen: () => Swal.showLoading(),
            allowOutsideClick: false,
            allowEscapeKey: false,
            showConfirmButton: false,
        })

        try {
            const { data } = await axios.post(
                `${API_BASE}/api/games/${token}/actions/inspector`,
                { actorId: meId, targetId },
                { timeout: 10000 }
            )

            Swal.close()

            if (data?.ok) {
                setSelectedId(targetId)
                setLocked(true)

                const isGood =
                    data?.is_good ??
                    data?.result?.is_good ??
                    (String(data?.alignment || '').toLowerCase() === 'good') ??
                    null

                setOvGood(Boolean(isGood))
                setOvName(targetName)
                setOvOpen(true)                          // เปิด overlay (จะปิดเองใน 5 วิ)

                // ปล่อยให้ overlay วาดลงจออย่างน้อย 1-2 เฟรมก่อน แล้วค่อยบอกเซิร์ฟเวอร์ไปต่อ
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        socket.emit('role:advance', { token, roleCode: 'INSPECTOR' })
                    })
                })
            } else {
                await Swal.fire({ icon: 'error', title: 'บันทึกไม่สำเร็จ', text: data?.error || 'โปรดลองอีกครั้ง' })
                setSelectedId(null)
            }
        } catch (e) {
            Swal.close()
            await Swal.fire({ icon: 'error', title: 'บันทึกไม่สำเร็จ', text: e?.response?.data?.error || e?.message || 'โปรดลองอีกครั้ง' })
            setSelectedId(null)
        } finally {
            busyRef.current = false
            setUiBusy(false)
        }
    }

    const handlePick = (id) => {
        if (uiBusy || locked || busyRef.current) return
        if (id === selectedId && locked) return
        setSelectedId(id)
        setTimeout(() => confirmAndSubmit(id), 0)
    }

    return (
        <div className='rolecard-con'>
            <div className="detail-role">
                <span>Inspector</span>
                <span>เลือกส่องผู้เล่น 1 คน</span>
            </div>

            <RoleTimer remain={remain} endAtNum={endAtNum} timerKey={timerKey} />

            <PlayerNameList
                players={players}
                meId={meId}
                hideSelf={true}
                hideDead={true}
                selectable={true}
                selectedId={selectedId}
                onChange={handlePick}
                disabled={uiBusy || locked}
                disabledIds={
                    locked && selectedId
                        ? players.map(p => p.id).filter(id => id !== selectedId)
                        : []
                }
            />

            {ovOpen && (
                <div className="night-director-overlay">
                    <div className="night-director-card" style={{ textAlign: 'center' }}>
                        <div style={{ fontSize: 16, marginBottom: 6 }}>
                            ผลการส่อง: <b>{ovName}</b>
                        </div>
                        <div
                            style={{
                                fontSize: 22,
                                fontWeight: 700,
                                padding: '8px 12px',
                                borderRadius: 10,
                                display: 'inline-block',
                                background: ovGood ? 'rgba(46, 204, 113, .15)' : 'rgba(231, 76, 60, .15)',
                                border: `1px solid ${ovGood ? 'rgba(46, 204, 113, .4)' : 'rgba(231, 76, 60, .4)'}`,
                            }}
                        >
                            {ovGood ? 'ฝ่ายคนดี' : 'ฝ่ายผู้ร้าย'}
                        </div>
                        <div style={{ marginTop: 10, fontSize: 12, opacity: .7 }}>
                            ปิดอัตโนมัติใน 5 วินาที
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}