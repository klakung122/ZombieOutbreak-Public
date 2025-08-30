// DoctorCard.jsx
import React, { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import Swal from 'sweetalert2'
import RoleTimer from './RoleTimer'
import PlayerNameList from './PlayerNameList'
import { socket } from '../../../socket'

const API_BASE = import.meta.env.VITE_API_BASE

export default function DoctorCard({
    token,
    players = [],
    remain,
    endAtNum,
    timerKey,
    meId,                 // id ของเรา (หมอ)
}) {
    const [selectedId, setSelectedId] = useState(null)
    const [uiBusy, setUiBusy] = useState(false)   // ❗ กันกดซ้ำ + โชว์ disabled
    const [locked, setLocked] = useState(false)   // ❗ ล็อกหลังบันทึกสำเร็จ
    const busyRef = useRef(false)
    const confirmOpenRef = useRef(false)
    const [excludedProtectedIds, setExcludedProtectedIds] = useState([])

    // โหลดรายชื่อที่ถูกป้องกัน "เมื่อคืน" แล้วซ่อนไว้คืนนี้
    useEffect(() => {
        let cancelled = false
        async function load() {
            try {
                if (!token) return
                const { data } = await axios.get(
                    `${API_BASE}/api/games/${token}/last-night-protects`,
                    { timeout: 8000 }
                )
                if (!cancelled && data?.ok && Array.isArray(data.ids)) {
                    setExcludedProtectedIds(data.ids.map(Number))
                }
            } catch { }
        }
        load()
        return () => { cancelled = true }
    }, [token])

    const nameById = useMemo(() => {
        const m = new Map()
        players.forEach(p => m.set(Number(p.id), p.player_name || p.name || `Player#${p.id}`))
        return m
    }, [players])

    const confirmAndSubmit = async (targetId) => {
        const targetName = nameById.get(Number(targetId)) || `Player#${targetId}`

        // ป้องกันเปิดยืนยันซ้อน
        if (confirmOpenRef.current) return
        confirmOpenRef.current = true

        const { isConfirmed } = await Swal.fire({
            icon: 'question',
            title: 'ยืนยันการป้องกัน?',
            html: `<div style="font-size:14px">คุณจะ <b>ป้องกัน ${targetName}</b> — หากคืนนี้ถูกกัดจะไม่ติดเชื้อ</div>`,
            showCancelButton: true,
            confirmButtonText: 'ยืนยันป้องกัน',
            cancelButtonText: 'ยกเลิก',
            reverseButtons: true,
            focusConfirm: true,
        })

        confirmOpenRef.current = false
        if (!isConfirmed) { setSelectedId(null); return }

        // เริ่มบันทึก → กันกดซ้ำ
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
                `${API_BASE}/api/games/${token}/actions/doctor`,
                { actorId: meId, targetId },
                { timeout: 10000 }
            )

            Swal.close()
            if (data?.ok) {
                setSelectedId(targetId)
                setLocked(true)                  // ✅ ล็อกเป้าหมายไว้ทั้งคืน
                socket.emit('role:advance', { token, roleCode: 'DOCTOR' })
                await Swal.fire({
                    icon: 'success',
                    title: 'บันทึกแล้ว',
                    text: `ป้องกัน ${targetName} สำเร็จ`,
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
            setUiBusy(false)                   // พร้อมรับคลิกใหม่ (ถ้าไม่ locked)
        }
    }

    const handlePick = (id) => {
        // ❌ ไม่ให้กดซ้ำระหว่างยืนยัน/บันทึก หรือหลังล็อก
        if (uiBusy || locked) return
        // ❌ คลิก id เดิมซ้ำ ไม่ต้องเด้งยืนยันอีก
        if (id === selectedId) return

        setSelectedId(id)
        // รอให้ UI ไฮไลต์ 1 tick แล้วค่อยยืนยัน
        setTimeout(() => confirmAndSubmit(id), 0)
    }

    return (
        <div className='rolecard-con'>
            <div className="detail-role">
                <span>Doctor</span>
                <span>เลือกป้องกันผู้เล่นได้ 1 คน หากผู้เล่นคนนั้นถูกกัดในคืนนี้จะไม่ติดเชื้อ</span>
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
                disabled={uiBusy || locked}     // ✅ ปิดรายการทั้งหมดชั่วคราว/หลังล็อก
                disabledIds={locked && selectedId ? players.map(p => p.id).filter(id => id !== selectedId) : []}
                excludeIds={excludedProtectedIds}
            />
        </div>
    )
}