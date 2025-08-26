import React from 'react'
import RoleTimer from './RoleTimer'

export default function PoliceCard({ remain, endAtNum, timerKey, onConfirm }) {
    return (
        <div className="night-director-card">
            <div style={{ fontWeight: 700, marginBottom: 4 }}>ตำรวจ (Police) ทำงาน</div>
            <p style={{ margin: '6px 0 10px', opacity: .85 }}>
                เลือกผู้ต้องสงสัยเพื่อตรวจสอบ (ข้อมูลจะไม่ถูกเปิดเผยต่อสาธารณะ)
            </p>

            <RoleTimer remain={remain} endAtNum={endAtNum} timerKey={timerKey} />
        </div>
    )
}
