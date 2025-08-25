import React, { useMemo, useState } from "react";
import axios from "axios";
import RoleTargeter from "./RoleTargeter";

export default function HunterStep({ token, API_BASE, players, onSuccess }) {
    const hunter = useMemo(() => players.find(p => p.role_code === "HUNTER" && Number(p.is_alive) === 1), [players]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState("");

    if (!hunter) return <div className="night-step">ข้าม Hunter (ไม่มี/ตาย)</div>;

    const canShoot = Number(hunter.bullets_remaining || 0) > 0;

    const handleConfirm = async (targetId) => {
        try {
            setLoading(true); setErr("");
            await axios.post(`${API_BASE}/api/games/${token}/actions/hunter`, { targetId });
            onSuccess?.();
        } catch (e) {
            console.error(e);
            setErr(e?.response?.data?.error || "ทำรายการไม่สำเร็จ");
        } finally { setLoading(false); }
    };

    if (!canShoot) {
        // ถ้ากระสุนหมด ให้ข้ามอัตโนมัติ
        setTimeout(() => onSuccess?.(), 300);
        return <div className="night-step">Hunter: กระสุนหมด — ข้าม</div>;
    }

    return (
        <div className="night-step">
            <h3>🎯 Hunter: เลือก 1 คนเพื่อยิง (กลางวัน/ตามกติกา)</h3>
            <RoleTargeter
                players={players}
                excludeIds={[hunter.id]}
                buttonLabel={loading ? "กำลังส่ง…" : "ยิง"}
                onConfirm={handleConfirm}
            />
            {err && <p className="error">{err}</p>}
        </div>
    );
}
