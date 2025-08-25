import React, { useMemo, useState } from "react";
import axios from "axios";
import RoleTargeter from "./RoleTargeter";

export default function InspectorStep({ token, API_BASE, players, onSuccess }) {
    const insp = useMemo(() => players.find(p => p.role_code === "INSPECTOR" && Number(p.is_alive) === 1), [players]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState("");

    if (!insp) return <div className="night-step">ข้าม Inspector (ไม่มี/ตาย)</div>;

    const handleConfirm = async (targetId) => {
        try {
            setLoading(true); setErr("");
            await axios.post(`${API_BASE}/api/games/${token}/actions/inspector`, { targetId });
            onSuccess?.();
        } catch (e) {
            console.error(e);
            setErr(e?.response?.data?.error || "ทำรายการไม่สำเร็จ");
        } finally { setLoading(false); }
    };

    return (
        <div className="night-step">
            <h3>🕵️ Inspector: เลือก 1 คนเพื่อตรวจ</h3>
            <RoleTargeter
                players={players}
                excludeIds={[insp.id]}
                buttonLabel={loading ? "กำลังส่ง…" : "ยืนยันตรวจ"}
                onConfirm={handleConfirm}
            />
            {err && <p className="error">{err}</p>}
        </div>
    );
}
