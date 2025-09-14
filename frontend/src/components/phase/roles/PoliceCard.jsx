// PoliceCard.jsx
import React, { useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import Swal from 'sweetalert2'
import RoleTimer from './RoleTimer'
import PlayerNameList from './PlayerNameList'
import { socket } from '../../../socket'

const API_BASE = import.meta.env.VITE_API_BASE

export default function PoliceCard({
    token,
    players = [],
    remain,
    endAtNum,
    timerKey,
    meId,               // game_players.id ของเรา (ตำรวจ)
}) {
    const [selectedId, setSelectedId] = useState(null)
    const [uiBusy, setUiBusy] = useState(false)   // กันกดซ้ำ + disable รายการชั่วคราว
    const [locked, setLocked] = useState(false)   // ล็อกหลังบันทึกสำเร็จ (ทั้งคืน)
    const busyRef = useRef(false)                 // กันคลิกรัวในช่วงสั้น ๆ
    const confirmOpenRef = useRef(false)          // กันเปิด SweetAlert ซ้อน
    const [lastNightTargetId, setLastNightTargetId] = useState(null)

    // โหลด "เป้าที่เราขังเมื่อคืน" เพื่อตัดออกจากลิสต์คืนนี้
    useEffect(() => {
        let cancelled = false
        const load = async () => {
            if (!token || !meId) { setLastNightTargetId(null); return }
            try {
                const { data } = await axios.get(
                    `${API_BASE}/api/games/${token}/actions/police/last-night`,
                    { params: { actorId: meId }, timeout: 8000 }
                )
                if (!cancelled) setLastNightTargetId(data?.lastTargetId ?? null)
            } catch {
                if (!cancelled) setLastNightTargetId(null)
            }
        }
        load()
        return () => { cancelled = true }
    }, [token, meId])

    const nameById = useMemo(() => {
        const m = new Map()
        players.forEach(p => m.set(Number(p.id), p.player_name || p.name || `Player#${p.id}`))
        return m
    }, [players])

    // ตัดคนที่เราขังเมื่อคืนออกจากลิสต์คืนนี้
    const playersFiltered = useMemo(() => {
        if (!lastNightTargetId) return players
        const lastId = Number(lastNightTargetId)
        return players.filter(p => Number(p.id) !== lastId)
    }, [players, lastNightTargetId])

    const confirmAndSubmit = async (targetId) => {
        if (!targetId || busyRef.current || !token || !meId) return
        const targetName = nameById.get(Number(targetId)) || `Player#${targetId}`

        // กันเปิด confirm ซ้อน
        if (confirmOpenRef.current) return
        confirmOpenRef.current = true

        const { isConfirmed } = await Swal.fire({
            icon: 'question',
            title: 'ยืนยันการขัง?',
            html: `<div style="font-size:14px">คุณกำลังจะขัง <b>${targetName}</b> ไว้ คืนถัดไปจะใช้ความสามารถไม่ได้</div>`,
            showCancelButton: true,
            confirmButtonText: 'ยืนยันขัง',
            cancelButtonText: 'ยกเลิก',
            reverseButtons: true,
            focusConfirm: true,
        })

        confirmOpenRef.current = false
        if (!isConfirmed) { setSelectedId(null); return }

        // แสดง loader (ไม่ await) แล้วยิง API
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
                `${API_BASE}/api/games/${token}/actions/police`,
                { actorId: meId, targetId },
                { timeout: 10000 }
            )

            Swal.close()

            if (data?.ok) {
                setSelectedId(targetId)
                setLocked(true) // ล็อกเป้าหมายทั้งคืน
                socket.emit('role:advance', { token, roleCode: 'POLICE' })
                await Swal.fire({
                    icon: 'success',
                    title: 'บันทึกแล้ว',
                    text: `ขัง ${targetName} สำเร็จ`,
                    timer: 1000,
                    showConfirmButton: false,
                })
            } else {
                await Swal.fire({
                    icon: 'error',
                    title: 'บันทึกไม่สำเร็จ',
                    text: data?.error || 'โปรดลองอีกครั้ง',
                })
                setSelectedId(null)
            }
        } catch (e) {
            Swal.close()
            await Swal.fire({
                icon: 'error',
                title: 'บันทึกไม่สำเร็จ',
                text: e?.response?.data?.error || e?.message || 'โปรดลองอีกครั้ง',
            })
            setSelectedId(null)
        } finally {
            busyRef.current = false
            setUiBusy(false)
        }
    }

    // คลิกชื่อ → ไฮไลต์ก่อนหนึ่งเฟรม แล้วเด้งยืนยัน
    const handlePick = (id) => {
        if (uiBusy || locked || busyRef.current) return
        if (id === selectedId && locked) return // ล็อกแล้วกดซ้ำไม่ทำอะไร
        setSelectedId(id)
        setTimeout(() => confirmAndSubmit(id), 0)
    }

    return (
        <div className='rolecard-con'>
            <div className="detail-role">
                <span>Police</span>
                <span>เลือกขังผู้เล่น 1 คน — คืนถัดไปผู้เล่นคนนั้นจะไม่สามารถใช้ความสามารถได้</span>
            </div>

            <RoleTimer remain={remain} endAtNum={endAtNum} timerKey={timerKey} />

            <PlayerNameList
                players={playersFiltered}
                meId={meId}
                hideSelf={true}
                hideDead={true}
                selectable={true}
                selectedId={selectedId}
                onChange={handlePick}
                disabled={uiBusy || locked}   // ต้องให้ PlayerNameList รองรับ prop นี้ (ตามที่ทำไว้ก่อนหน้า)
                disabledIds={
                    locked && selectedId
                        ? players.map(p => p.id).filter(id => id !== selectedId) // ล็อคคนอื่นทั้งหมด ยกเว้นที่เลือกไว้
                        : []
                }
            />
        </div>
    )
}