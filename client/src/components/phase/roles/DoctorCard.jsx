import React from 'react'
import RoleTimer from './RoleTimer'

export default function DoctorCard({ remain, endAtNum, timerKey }) {
    return (
        <div className="night-director-card">
            <div style={{ fontWeight: 700, marginBottom: 4 }}>หมอ (Doctor) ทำงาน</div>
            <p style={{ margin: '6px 0 10px', opacity: .85 }}>เลือก 1 คนเพื่อรักษาในคืนนี้</p>

            {/* UI อิสระ */}
            <div className="grid grid-cols-2 gap-2" style={{ marginBottom: 12 }}>
                <button className="btn btn-outline btn-sm">Player A</button>
                <button className="btn btn-outline btn-sm">Player B</button>
            </div>

            <RoleTimer remain={remain} endAtNum={endAtNum} timerKey={timerKey} />
        </div>
    )
}
