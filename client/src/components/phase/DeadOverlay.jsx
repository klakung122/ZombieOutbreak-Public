import React from "react";
import { createPortal } from "react-dom";

export default function DeadOverlay({ isOpen = false }) {
    if (!isOpen) return null;

    const content = (
        <div className="dead-overlay" role="dialog" aria-modal="true">
            <div className="dead-card" role="status" aria-live="polite">
                <div className="dead-title">คุณตายแล้ว</div>
                <div className="dead-sub">เข้าสู่โหมดผู้สังเกตการณ์</div>
                <div className="dead-desc">
                    คุณยังดูเกมต่อได้ แต่ไม่สามารถใช้ความสามารถหรือโหวตได้
                </div>
            </div>
        </div>
    );

    // ✅ ใช้ portal กัน overlay ไปติด layout อื่น ๆ (เช่น .add / .container)
    return createPortal(content, document.body);
}