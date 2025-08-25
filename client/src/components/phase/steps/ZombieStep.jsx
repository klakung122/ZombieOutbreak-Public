import React, { useMemo, useState } from "react";
import axios from "axios";
import RoleTargeter from "./RoleTargeter";

/**
 * ZombieStep
 * - เรียกเฉพาะเมื่อ Alpha Zombie ยังมีชีวิต (คัดกรองตั้งแต่ NightDirector)
 * - ให้ Alpha เป็นคนกัด (ผู้เล่น role_code === 'ALPHA')
 */
export default function ZombieStep({ token, API_BASE, players, onSuccess }) {
    const alpha = useMemo(() => players.find(p => p.role_code === "ALPHA" && Number(p.is_alive) === 1), [players]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState("");

    if (!alpha) return <div className="night-step">ข้าม Zombie (Alpha ตายแล้ว)</div>;

    const handleConfirm = async (targetId) => {
        try {
            setLoading(true); setErr("");
            await axios.post(`${API_BASE}/api/games/${token}/actions/zombie`, { targetId });
            onSuccess?.();
        } catch (e) {
            console.error(e);
            setErr(e?.response?.data?.error || "ทำรายการไม่สำเร็จ");
        } finally { setLoading(false); }
    };

    return (
        <div className="night-step">
            <h3>🧟 Zombie: Alpha เลือก 1 คนเพื่อ “กัด”</h3>
            <RoleTargeter
                players={players}
                excludeIds={[alpha.id]} // ห้ามกัดตัวเอง
                buttonLabel={loading ? "กำลังส่ง…" : "ยืนยันกัด"}
                onConfirm={handleConfirm}
            />
            {err && <p className="error">{err}</p>}
        </div>
    );
}
