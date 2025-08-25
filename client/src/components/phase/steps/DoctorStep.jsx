import React, { useMemo, useState } from "react";
import axios from "axios";
import RoleTargeter from "./RoleTargeter";

export default function DoctorStep({ token, API_BASE, players, onSuccess }) {
    const doctor = useMemo(() => players.find(p => p.role_code === "DOCTOR" && Number(p.is_alive) === 1), [players]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState("");

    if (!doctor) return <div className="night-step">ข้าม Doctor (ไม่มี/ตาย)</div>;

    const handleConfirm = async (targetId) => {
        try {
            setLoading(true); setErr("");
            await axios.post(`${API_BASE}/api/games/${token}/actions/doctor`, { targetId });
            onSuccess?.();
        } catch (e) {
            console.error(e);
            setErr(e?.response?.data?.error || "ทำรายการไม่สำเร็จ");
        } finally { setLoading(false); }
    };

    return (
        <div className="night-step">
            <h3>🩺 Doctor: เลือก 1 คนเพื่อป้องกัน</h3>
            <RoleTargeter
                players={players}
                excludeIds={[]} // อนุญาตป้องกันตัวเองหรือไม่ ให้ไปเช็คฝั่งเซิร์ฟเวอร์
                buttonLabel={loading ? "กำลังส่ง…" : "ยืนยันป้องกัน"}
                onConfirm={handleConfirm}
            />
            {err && <p className="error">{err}</p>}
        </div>
    );
}
