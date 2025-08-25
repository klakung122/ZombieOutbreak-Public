import React, { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import PoliceStep from "./steps/PoliceStep";
import InspectorStep from "./steps/InspectorStep";
import HunterStep from "./steps/HunterStep";
import DoctorStep from "./steps/DoctorStep";
import ZombieStep from "./steps/ZombieStep";

export default function PhaseDirector({ token, API_BASE, onDone }) {
    const [players, setPlayers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [idx, setIdx] = useState(0);
    const [error, setError] = useState("");

    const reloadPlayers = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            // ควรให้ endpoint นี้คืน fields: id, player_name, is_alive (0/1), role_code, bullets_remaining
            const { data } = await axios.get(`${API_BASE}/api/games/${token}/players`);
            setPlayers(data?.players || []);
        } catch (e) {
            console.error(e);
            setError("โหลดรายชื่อผู้เล่นไม่สำเร็จ");
        } finally {
            setLoading(false);
        }
    }, [API_BASE, token]);

    useEffect(() => { reloadPlayers(); }, [reloadPlayers]);

    const isAliveRole = useCallback((code) => {
        return players.some(p => p.role_code === code && Number(p.is_alive) === 1);
    }, [players]);

    const alphaAlive = useMemo(
        () => players.some(p => p.role_code === "ALPHA" && Number(p.is_alive) === 1),
        [players]
    );

    const activeSteps = useMemo(() => {
        const order = ["POLICE", "INSPECTOR", "HUNTER", "DOCTOR", "ZOMBIE"];
        const steps = [];
        if (isAliveRole("POLICE")) steps.push("POLICE");
        if (isAliveRole("INSPECTOR")) steps.push("INSPECTOR");
        if (isAliveRole("HUNTER")) steps.push("HUNTER");
        if (isAliveRole("DOCTOR")) steps.push("DOCTOR");

        // เงื่อนไข "Alpha Zombie ตาย ⇒ ข้าม Zombie ทั้งขั้น"
        if (alphaAlive && (isAliveRole("ALPHA") || players.some(p => p.role_code === "INFECTED" && Number(p.is_alive) === 1))) {
            steps.push("ZOMBIE");
        }
        return steps;
    }, [isAliveRole, alphaAlive, players]);

    // ถ้ารายชื่อเปลี่ยน ให้เริ่มนับขั้นใหม่จาก 0
    useEffect(() => { setIdx(0); }, [activeSteps.length]);

    const handleNext = async () => {
        // รีเฟรชสถานะคนตาย/มีชีวิตทุกครั้งก่อนผ่านไปขั้นถัดไป
        await reloadPlayers();
        if (idx + 1 < activeSteps.length) setIdx(i => i + 1);
        else onDone?.();
    };

    if (loading) return <div className="night-step">กำลังเตรียมรอบกลางคืน…</div>;
    if (error) return <div className="night-step error">{error}</div>;
    if (activeSteps.length === 0) return <div className="night-step">คืนนี้ไม่มีใครทำอะไรได้</div>;

    const step = activeSteps[idx];

    // ส่ง props สำคัญให้ทุกขั้น:
    const shared = { token, API_BASE, players, onSuccess: handleNext };

    switch (step) {
        case "POLICE": return <PoliceStep {...shared} />;
        case "INSPECTOR": return <InspectorStep {...shared} />;
        case "HUNTER": return <HunterStep {...shared} />;
        case "DOCTOR": return <DoctorStep {...shared} />;
        case "ZOMBIE": return <ZombieStep  {...shared} />;
        default: return null;
    }
}
