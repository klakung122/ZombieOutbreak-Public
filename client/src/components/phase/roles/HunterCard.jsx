import React, { useMemo, useRef, useState } from 'react'
import axios from 'axios'
import Swal from 'sweetalert2'
import RoleTimer from './RoleTimer'
import PlayerNameList from './PlayerNameList'
import { socket } from '../../../socket'

const API_BASE = import.meta.env.VITE_API_BASE

export default function HunterCard({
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
    const busyRef = useRef(false)
    const confirmOpenRef = useRef(false)

    const nameById = useMemo(() => {
        const m = new Map()
        players.forEach(p => m.set(Number(p.id), p.player_name || p.name || `Player#${p.id}`))
        return m
    }, [players])

    const confirmAndSubmit = async (targetId) => {
        if (!targetId || busyRef.current || !token || !meId) return
        const targetName = nameById.get(Number(targetId)) || `Player#${targetId}`

        if (confirmOpenRef.current) return
        confirmOpenRef.current = true

        const { isConfirmed } = await Swal.fire({
            icon: 'question',
            title: 'ยืนยันการยิง?',
            html: `<div style="font-size:14px">คุณจะ <b>ยิง ${targetName}</b> (ยิงได้ 1 ครั้ง/เกม)</div>`,
            showCancelButton: true,
            confirmButtonText: 'ยืนยันยิง',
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
                `${API_BASE}/api/games/${token}/actions/hunter`,
                { actorId: meId, targetId },
                { timeout: 10000 }
            )

            Swal.close()

            if (data?.ok) {
                setSelectedId(targetId)
                setLocked(true)
                socket.emit('role:advance', { token, roleCode: 'HUNTER' })
                await Swal.fire({
                    icon: 'success',
                    title: 'บันทึกแล้ว',
                    text: `ยิง ${targetName} สำเร็จ`,
                    timer: 1000,
                    showConfirmButton: false,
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

    // ⬇️ ใหม่: ข้ามคืนนี้
    const handleSkipTonight = async () => {
        if (uiBusy || locked || busyRef.current) return
        if (confirmOpenRef.current) return
        confirmOpenRef.current = true

        const { isConfirmed } = await Swal.fire({
            icon: 'question',
            title: 'ข้ามคืนนี้?',
            text: 'คุณจะไม่ใช้ความสามารถยิงในคืนนี้ และจะไปยังบทถัดไป',
            showCancelButton: true,
            confirmButtonText: 'ยืนยันข้าม',
            cancelButtonText: 'ยกเลิก',
            reverseButtons: true,
            focusConfirm: true,
        })

        confirmOpenRef.current = false
        if (!isConfirmed) return

        busyRef.current = true
        setUiBusy(true)
        try {
            setSelectedId(null)
            setLocked(true)
            // ไม่เรียก API เพราะเป็นการ "ไม่ใช้" ความสามารถ
            socket.emit('role:skip', { token, roleCode: 'HUNTER', actorId: meId })
            socket.emit('role:advance', { token, roleCode: 'HUNTER' })
            await Swal.fire({ icon: 'success', title: 'ข้ามคืนนี้แล้ว', timer: 800, showConfirmButton: false })
        } finally {
            busyRef.current = false
            setUiBusy(false)
        }
    }

    return (
        <div className='rolecard-con'>
            <div className="detail-role">
                <span>Hunter</span>
                <span>เลือกยิงผู้เล่น 1 ครั้ง/เกม</span>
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

                // ⬇️ ปุ่มข้ามคืนนี้
                allowSkip
                skipLabel="ข้าม"
                skipDisabled={uiBusy || locked}
                skipPosition="top"
                onSkip={handleSkipTonight}
            />
        </div>
    )
}