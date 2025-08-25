import React, { useMemo, useState } from "react";

/**
 * RoleTargeter
 * - รายการเป้าหมายที่ "ยังไม่ตาย"
 * - ซ่อนไม่ให้ยิง/เลือกตัวเอง (ถ้าต้องการ) ด้วย excludeIds
 */
export default function RoleTargeter({
    players,
    excludeIds = [],
    buttonLabel = "ยืนยัน",
    onConfirm
}) {
    const aliveTargets = useMemo(
        () => players.filter(p => Number(p.is_alive) === 1 && !excludeIds.includes(p.id)),
        [players, excludeIds]
    );
    const [targetId, setTargetId] = useState(aliveTargets[0]?.id || null);

    return (
        <div className="role-targeter">
            <select
                className="role-targeter__select"
                value={targetId || ""}
                onChange={(e) => setTargetId(Number(e.target.value))}
            >
                {aliveTargets.map(p => (
                    <option key={p.id} value={p.id}>
                        {p.player_name}
                    </option>
                ))}
            </select>

            <button
                type="button"
                className="btn btn-primary"
                disabled={!targetId}
                onClick={() => onConfirm?.(targetId)}
            >
                {buttonLabel}
            </button>
        </div>
    );
}