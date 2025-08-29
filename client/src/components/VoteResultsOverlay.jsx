import React from 'react';

export default function VoteResultsOverlay({ isOpen, results = [], players = [], winnerId = null, tied = false, skipReason = null }) {
    const [visible, setVisible] = React.useState(isOpen);
    const [leaving, setLeaving] = React.useState(false);

    // เปิด: โชว์ทันที / ปิด: เล่นแอนิเมชันก่อนแล้วค่อยซ่อน
    React.useEffect(() => {
        if (isOpen) {
            setLeaving(false);
            setVisible(true);
        } else if (visible) {
            setLeaving(true);
            const id = setTimeout(() => { setLeaving(false); setVisible(false); }, 230); // ต้อง <= ระยะใน CSS
            return () => clearTimeout(id);
        }
    }, [isOpen, visible]);

    if (!visible) return null;

    const nameById = React.useMemo(() => {
        const m = new Map();
        players.forEach(p => m.set(Number(p.id), p.player_name || p.name || `Player#${p.id}`));
        return m;
    }, [players]);

    const displayName = (targetId) => {
        if (targetId == null) return 'ข้าม';
        return nameById.get(Number(targetId)) || `Player#${targetId}`;
    };

    const rows = React.useMemo(() => {
        return [...results].sort((a, b) => {
            if (b.votes !== a.votes) return b.votes - a.votes;
            const aSkip = a.targetId == null ? 1 : 0;
            const bSkip = b.targetId == null ? 1 : 0;
            if (aSkip !== bSkip) return aSkip - bSkip;
            return (a.targetId ?? 1e9) - (b.targetId ?? 1e9);
        });
    }, [results]);

    return (
        <div className={`vote-overlay ${leaving ? 'is-leaving' : ''}`}>
            <div className="vote-overlay__card" onClick={e => e.stopPropagation()}>
                <div className="vote-overlay__title">สรุปผลโหวต</div>

                <div className="vote-overlay__list">
                    {rows.map((r, idx) => {
                        const isWin = (winnerId != null && r.targetId === winnerId) || r.isWinner === 1;
                        return (
                            <div
                                key={`${r.targetId ?? 'skip'}-${idx}`}
                                className={`vote-row ${isWin ? 'is-winner' : ''} ${r.targetId == null ? 'is-skip' : ''}`}
                            >
                                <span className="vote-row__name">{displayName(r.targetId)}</span>
                                <span className="vote-row__votes">{r.votes}</span>
                            </div>
                        );
                    })}
                    {rows.length === 0 && (
                        <div className="vote-row is-empty">ยังไม่มีข้อมูลโหวต</div>
                    )}
                </div>

                <div className="vote-overlay__result">
                    {winnerId == null ? (
                        <span>
                            {skipReason === 'TIE' ? 'ผลลัพธ์: เสมอ — ไม่มีใครถูกโหวตออก' : 'ผลลัพธ์: โหวต “ข้าม” มากสุด — ไม่มีใครถูกโหวตออก'}
                        </span>
                    ) : (
                        <span>ถูกโหวตออก: <b>{displayName(winnerId)}</b></span>
                    )}
                </div>

                <div className="vote-overlay__hint">กำลังเข้าสู่กลางคืน…</div>
            </div>
        </div>
    );
}