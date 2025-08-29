// src/components/phase/DeadOverlay.jsx
import React from 'react';

export default function DeadOverlay({ isOpen = false }) {
    if (!isOpen) return null;

    return (
        <div className="dead-overlay">
            <div className="dead-card" role="status" aria-live="polite">
                <div className="dead-title">คุณตายแล้ว</div>
                <div className="dead-sub">เข้าสู่โหมดผู้สังเกตการณ์</div>
                <div className="dead-desc">
                    คุณยังดูเกมต่อได้ แต่ไม่สามารถใช้ความสามารถหรือโหวตได้
                </div>
            </div>
        </div>
    );
}