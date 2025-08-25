export const playerKey = (token) => `zombie.player.${String(token || '').toUpperCase()}`

// save session ลง sessionStorage
export function savePlayerSession({ token, playerName, playerId, gameId, isHost }) {
    const norm = String(token || '').toUpperCase()
    const data = { token: norm, playerName, playerId, gameId, isHost: !!isHost }
    try {
        sessionStorage.setItem(playerKey(norm), JSON.stringify(data))
        sessionStorage.setItem('zombie.last', norm)
    } catch (e) {
        console.warn('sessionStorage unavailable', e)
    }
    return data
}

// ดึง session ถ้ามี
export function getPlayerSession(token) {
    try {
        const raw = sessionStorage.getItem(playerKey(token))
        return raw ? JSON.parse(raw) : null
    } catch {
        return null
    }
}

// ลบ session
export function clearPlayerSession(token) {
    try {
        sessionStorage.removeItem(playerKey(token))
    } catch { }
}