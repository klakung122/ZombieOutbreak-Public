import React from 'react'
import RoleTimer from './RoleTimer'

export default function AlphaCard({ remain, endAtNum, timerKey }) {
    return (
        <div className="night-director-card">
            <div style={{ fontWeight: 700, marginBottom: 4 }}>ซอมบี้ (Alpha) ทำงาน</div>
            <p style={{ margin: '6px 0 10px', opacity: .85 }}>
                เลือกเป้าหมายเพื่อโจมตีในคืนนี้
            </p>

            {/* ใส่อะไรก็ได้ */}
            <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                <button className="btn btn-danger btn-sm">Player A</button>
                <button className="btn btn-danger btn-sm">Player B</button>
            </div>

            <RoleTimer remain={remain} endAtNum={endAtNum} timerKey={timerKey} />
        </div>
    )
}