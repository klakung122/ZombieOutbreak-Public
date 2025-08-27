const sounds = {
    sleep: new Audio('/sfx/sleep.mp3'),
    wake: new Audio('/sfx/wake.mp3'),

    Doctor_sleep: new Audio('/sfx/Doctor_sleep.mp3'),
    Doctor_wake: new Audio('/sfx/Doctor_wake.mp3'),
    Hunter_wake: new Audio('/sfx/Hunter_wake.mp3'),
    Hunter_sleep: new Audio('/sfx/Hunter_sleep.mp3'),
    Zombie_wake: new Audio('/sfx/Zombie_wake.mp3'),
    Zombie_sleep: new Audio('/sfx/Zombie_sleep.mp3'),
    Police_wake: new Audio('/sfx/Police_wake.mp3'),
    Police_sleep: new Audio('/sfx/Police_sleep.mp3'),
    Inspector_wake: new Audio('/sfx/Inspector_wake.mp3'),
    Inspector_sleep: new Audio('/sfx/Inspector_sleep.mp3'),

    infected: new Audio('/sfx/infected.mp3'),
    no_infected: new Audio('/sfx/no_infected.mp3'),
}

Object.values(sounds).forEach(a => { a.preload = 'auto'; a.volume = 0.85 })

// ปลดล็อก autoplay เมื่อมีการแตะ/กดครั้งแรก
let unlocked = false
function unlockOnce() {
    if (unlocked) return
    unlocked = true
    Object.values(sounds).forEach(a => {
        a.play().then(() => { a.pause(); a.currentTime = 0 }).catch(() => { })
    })
    window.removeEventListener('pointerdown', unlockOnce)
    window.removeEventListener('keydown', unlockOnce)
}
window.addEventListener('pointerdown', unlockOnce)
window.addEventListener('keydown', unlockOnce)

export function playSfx(key) {
    const a = sounds[key]
    if (!a) return
    try { a.currentTime = 0; a.play().catch(() => { }) } catch { }
}

// roleCode (server) -> prefix ของคีย์เสียง
// POLICE / INSPECTOR / HUNTER / DOCTOR / ALPHA
const rolePrefix = {
    POLICE: 'Police',
    INSPECTOR: 'Inspector',
    HUNTER: 'Hunter',
    DOCTOR: 'Doctor',
    ALPHA: 'Zombie',   // ไฟล์เสียงชื่อ Zombie_*
}

export function playRoleCue(roleCode, cue /* 'wake' | 'sleep' */) {
    const pref = rolePrefix[String(roleCode || '').toUpperCase()]
    if (!pref) return
    playSfx(`${pref}_${cue}`)
}