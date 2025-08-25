import React, { useMemo, useState } from "react";
import axios from "axios";
import RoleTargeter from "./RoleTargeter";

export default function PoliceStep({ token, API_BASE, players, onSuccess }) {
    const police = useMemo(() => players.find(p => p.role_code === "POLICE" && Number(p.is_alive) === 1), [players]);
    const [loading, setLoading] = useState(false);
    const [err, setErr] = useState("");

    if (!police) return <div className="night-step">ข้าม Police (ไม่มี/ตาย)</div>;

    const handleConfirm = async (targetId) => {
        try {
            setLoading(true); setErr("");
            await axios.post(`${API_BASE}/api/games/${token}/actions/police`, { targetId });
            onSuccess?.();
        } catch (e) {
            console.error(e);
            setErr(e?.response?.data?.error || "ทำรายการไม่สำเร็จ");
        } finally { setLoading(false); }
    };

    return (
        <div className="night-step">
            <h3>👮 Police: เลือก 1 คนเพื่อ “กัก” คืนนี้</h3>
            <RoleTargeter
                players={players}
                excludeIds={[police.id]}
                buttonLabel={loading ? "กำลังส่ง…" : "ยืนยันกัก"}
                onConfirm={handleConfirm}
            />
            {err && <p className="error">{err}</p>}
        </div>
    );
}
