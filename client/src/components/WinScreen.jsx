import React from 'react';

export default function WinScreen({
    winner = 'HUMAN',     // 'ZOMBIE' | 'HUMAN' | 'MADMAN'
    reason = '',
    dayNumber = null,
    players = [],         // [{ id, player_name, name, role_code, is_alive }]
    onExit,               // ปุ่มกลับหน้าแรก/ออกจากห้อง
}) {
    const titleByWinner = {
        ZOMBIE: '👹 Zombie ชนะ',
        HUMAN: '🧑‍🤝‍🧑 มนุษย์ชนะ',
        MADMAN: '🤪 Madman ชนะ',
    };

    const isZombieRole = (rc) => ['ALPHA', 'ALPHA_ZOMBIE', 'ZOMBIE', 'INFECTED'].includes(String(rc || '').toUpperCase());
    const isMadmanRole = (rc) => String(rc || '').toUpperCase() === 'MADMAN';
    const nameOf = (p) => p.player_name || p.name || `Player#${p.id}`;

    const zombies = players.filter(p => isZombieRole(p.role_code));
    const madmen = players.filter(p => isMadmanRole(p.role_code));
    const humans = players.filter(p => !isZombieRole(p.role_code) && !isMadmanRole(p.role_code));

    const accent =
        winner === 'ZOMBIE' ? 'is-zombie' :
            winner === 'MADMAN' ? 'is-madman' : 'is-human';

    return (
        <div className={`winpage ${accent}`}>
            <div className="winpage__card">
                <div className="winpage__title">{titleByWinner[winner] || 'เกมจบ'}</div>
                {dayNumber != null && (
                    <div className="winpage__subtitle">สิ้นสุดที่ Day {dayNumber}</div>
                )}
                {reason && <div className="winpage__reason">{reason}</div>}

                <div className="winpage__groups">
                    <div className="group">
                        <div className="group__title">ฝ่ายซอมบี้</div>
                        {zombies.length ? zombies.map(p => (
                            <div className="group__row" key={p.id}>{nameOf(p)}</div>
                        )) : <div className="group__row is-empty">— ไม่มี —</div>}
                    </div>

                    <div className="group">
                        <div className="group__title">ฝ่ายมนุษย์</div>
                        {humans.length ? humans.map(p => (
                            <div className="group__row" key={p.id}>{nameOf(p)}</div>
                        )) : <div className="group__row is-empty">— ไม่มี —</div>}
                    </div>

                    <div className="group">
                        <div className="group__title">Madman</div>
                        {madmen.length ? madmen.map(p => (
                            <div className="group__row" key={p.id}>{nameOf(p)}</div>
                        )) : <div className="group__row is-empty">— ไม่มี —</div>}
                    </div>
                </div>

                <div className="winpage__actions">
                    {onExit && <button className="btn-start" onClick={onExit}>กลับหน้าแรก</button>}
                </div>
            </div>
        </div>
    );
}