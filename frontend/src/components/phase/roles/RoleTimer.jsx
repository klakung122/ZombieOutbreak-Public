import React from 'react'
import { CountdownCircleTimer } from 'react-countdown-circle-timer'

export default function RoleTimer({
    remain = 0,
    endAtNum = 0,
    timerKey,
    pendingText = 'กำลังรอสัญญาณเวลา…',
    duration = 20,
    size = 170,
    strokeWidth = 12,
}) {
    const show = endAtNum && remain > 0
    if (!show) return <div style={{ opacity: .85, fontSize: 14 }}>{pendingText}</div>

    // ถ้าเปิดช้า (remain > duration) ไลบรารีจะ clamp → เรา clamp เองเพื่อไม่ให้รีเป็นวงเต็ม
    const initial = Math.max(0, Math.min(remain, duration))

    // เมื่อแท็บกลับมา visible ให้ remount ตัวนับเพื่อรีซิงก์กับเวลาจริง
    const [visBump, setVisBump] = React.useState(0)
    React.useEffect(() => {
        const onVis = () => { if (document.visibilityState === 'visible') setVisBump(x => x + 1) }
        document.addEventListener('visibilitychange', onVis)
        return () => document.removeEventListener('visibilitychange', onVis)
    }, [])

    return (
        <CountdownCircleTimer
            key={`${timerKey ?? `role-${endAtNum}`}-${visBump}`}
            isPlaying
            duration={duration}
            initialRemainingTime={initial}
            size={size}
            strokeWidth={strokeWidth}
            colors="#616161"
            trailColor="rgba(0,0,0,.12)"
            onComplete={() => ({ shouldRepeat: false })}
        >
            {({ remainingTime }) => <span className="countdown">{remainingTime}</span>}
        </CountdownCircleTimer>
    )
}