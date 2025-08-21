export const playerKey = (token) => `zombie.player.${token}`;

export function savePlayerSession({ token, playerName, playerId, gameId, isHost }) {
    const data = { token, playerName, playerId, gameId, isHost: !!isHost };
    localStorage.setItem(playerKey(token), JSON.stringify(data));
    localStorage.setItem('zombie.last', token);
    return data;
}

export function getPlayerSession(token) {
    const raw = localStorage.getItem(playerKey(token));
    return raw ? JSON.parse(raw) : null;
}

export function clearPlayerSession(token) {
    localStorage.removeItem(playerKey(token));
}