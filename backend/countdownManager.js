// เก็บสถานะนับถอยหลังของแต่ละเกม (in-memory)
export const countdownState = new Map(); // gameId -> { endAt, timer }

/**
 * สั่งเริ่มนับถอยหลังและตั้งเวลาเริ่มเกมอัตโนมัติ
 */
export function scheduleCountdown({ gameId, token, seconds, startGameInternal, io }) {
    // เคลียร์ตัวเก่าถ้ามี
    const prev = countdownState.get(gameId);
    if (prev?.timer) clearTimeout(prev.timer);

    const endAt = Date.now() + seconds * 1000;
    const delay = Math.max(0, endAt - Date.now());

    const timer = setTimeout(async () => {
        try {
            await startGameInternal({ gameId, token, reason: 'countdown-finished' });
        } finally {
            countdownState.delete(gameId);
        }
    }, delay);

    countdownState.set(gameId, { endAt, timer });

    io.to(token).emit('countdown:start', { token, endAt, seconds, ts: Date.now() });
}

/**
 * ยกเลิกนับถอยหลัง (เช่น มีคนยกเลิกพร้อม)
 */
export function cancelCountdown({ gameId, token, io }) {
    const st = countdownState.get(gameId);
    if (st?.timer) clearTimeout(st.timer);
    countdownState.delete(gameId);
    io.to(token).emit('countdown:cancel', { token, ts: Date.now() });
}

/**
 * สำหรับตอบ `countdown:query` (re-sync)
 */
export function getCountdown(gameId) {
    const st = countdownState.get(gameId);
    if (!st) return null;
    if (st.endAt <= Date.now()) return null;
    return { endAt: st.endAt };
}