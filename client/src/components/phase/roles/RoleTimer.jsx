import React from 'react'
import { CountdownCircleTimer } from 'react-countdown-circle-timer'

export default function RoleTimer({
    remain = 0,
    endAtNum = 0,
    timerKey,
    pendingText = 'กำลังรอสัญญาณเวลา…',
    duration = 30,
    size = 170,
    strokeWidth = 12,
}) {
    const show = endAtNum && remain > 0
    if (!show) return <div style={{ opacity: .85, fontSize: 14 }}>{pendingText}</div>

    return (
        <CountdownCircleTimer
            key={timerKey ?? `role-${endAtNum}`}
            isPlaying
            duration={duration}
            initialRemainingTime={remain}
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