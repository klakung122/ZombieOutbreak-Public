// src/utils/sfx.js
// SFX helper: preload + user-gesture unlock + groups + Promise-based play (queue-able)

const manifest = {
    sleep: '/sfx/sleep.mp3',
    wake: '/sfx/wake.mp3',

    Doctor_sleep: '/sfx/Doctor_sleep.mp3',
    Doctor_wake: '/sfx/Doctor_wake.mp3',
    Hunter_sleep: '/sfx/Hunter_sleep.mp3',
    Hunter_wake: '/sfx/Hunter_wake.mp3',
    Zombie_sleep: '/sfx/Zombie_sleep.mp3',
    Zombie_wake: '/sfx/Zombie_wake.mp3',
    Police_sleep: '/sfx/Police_sleep.mp3',
    Police_wake: '/sfx/Police_wake.mp3',
    Inspector_sleep: '/sfx/Inspector_sleep.mp3',
    Inspector_wake: '/sfx/Inspector_wake.mp3',

    dead: '/sfx/dead.mp3',
    no_dead: '/sfx/no_dead.mp3',
    infected: '/sfx/infected.mp3',
    no_infected: '/sfx/no_infected.mp3',
};

// preload masters
const masters = Object.fromEntries(
    Object.entries(manifest).map(([k, url]) => {
        const a = new Audio(url);
        a.preload = 'auto';
        return [k, a];
    })
);

let _unlocked = false;
let _listenersAttached = false;
let _enabled = true;

// de-bounce map
const _lastPlayAt = new Map();

// groups -> Set<HTMLAudioElement currently playing>
const _groupNodes = new Map(); // group => Set(node)
function _groupSet(group) {
    const g = group || 'default';
    if (!_groupNodes.has(g)) _groupNodes.set(g, new Set());
    return _groupNodes.get(g);
}
export function stopGroup(group = 'default') {
    const set = _groupNodes.get(group);
    if (!set) return;
    for (const node of Array.from(set)) {
        try { node.pause(); node.currentTime = 0; } catch { }
        set.delete(node);
    }
}

function _attachUnlock() {
    if (_listenersAttached) return;
    _listenersAttached = true;
    const unlock = () => {
        if (_unlocked) return;
        _unlocked = true;
        try {
            Object.values(masters).forEach(a => {
                a.muted = true;
                const p = a.play();
                const done = () => { try { a.pause(); a.currentTime = 0; a.muted = false; } catch { } };
                if (p && p.then) p.then(done).catch(done);
                else done();
            });
        } catch { }
    };
    window.addEventListener('click', unlock, { once: true, passive: true });
    window.addEventListener('touchstart', unlock, { once: true, passive: true });
}

/**
 * playSfx(key, opts?) -> Promise<void>
 * opts:
 *  - volume: 0..1 (default 1)
 *  - onceKey: string (throttle duplicate within windowMs)
 *  - windowMs: number (default 400)
 *  - delayMs: number
 *  - group: string ("default")
 *  - stopGroup: boolean (stop all in group before playing)
 *  - fallbackMs: number (safety resolve if 'ended' ไม่มา; default 2500)
 */
export function playSfx(key, opts = {}) {
    if (!_enabled) return Promise.resolve();
    _attachUnlock();

    const {
        volume = 1,
        onceKey,
        windowMs = 400,
        delayMs = 0,
        group = 'default',
        stopGroup = false,
        fallbackMs = 2500,
    } = opts;

    const master = masters[key];
    if (!master) return Promise.resolve();

    // throttle by onceKey
    if (onceKey) {
        const now = Date.now();
        const last = _lastPlayAt.get(onceKey) || 0;
        if (now - last < windowMs) return Promise.resolve();
        _lastPlayAt.set(onceKey, now);
    }

    const run = () => new Promise((resolve) => {
        try {
            if (stopGroup) stopGroupFn(group);
            const node = master.cloneNode(true);
            node.volume = volume;
            node.currentTime = 0;

            // register to group
            const gset = _groupSet(group);
            gset.add(node);

            const clean = () => {
                try { node.pause(); } catch { }
                gset.delete(node);
                node.removeEventListener('ended', onEnd);
                clearTimeout(tid);
                resolve();
            };
            const onEnd = () => clean();
            const tid = setTimeout(clean, fallbackMs);

            node.addEventListener('ended', onEnd);
            const p = node.play();
            if (p && p.catch) p.catch(() => { /* autoplay blocked -> still resolve by fallback */ });
        } catch {
            resolve();
        }
    });

    const stopGroupFn = stopGroup; // just alias for closure clarity

    if (delayMs > 0) {
        return new Promise(res => setTimeout(res, delayMs)).then(run);
    }
    return run();
}

export function setSfxEnabled(enabled) { _enabled = !!enabled; }

export function playRoleSfx(roleCode, type /* 'wake' | 'sleep' */) {
    const code = String(roleCode || '').toUpperCase();
    const t = String(type || '').toLowerCase();
    const keyMap = {
        POLICE: { wake: 'Police_wake', sleep: 'Police_sleep' },
        DOCTOR: { wake: 'Doctor_wake', sleep: 'Doctor_sleep' },
        HUNTER: { wake: 'Hunter_wake', sleep: 'Hunter_sleep' },
        ZOMBIE: { wake: 'Zombie_wake', sleep: 'Zombie_sleep' },
        ALPHA: { wake: 'Zombie_wake', sleep: 'Zombie_sleep' },
        INSPECTOR: { wake: 'Inspector_wake', sleep: 'Inspector_sleep' },
    };
    const key = keyMap[code]?.[t];
    if (key) return playSfx(key, { group: 'role', onceKey: `role-${code}-${t}`, windowMs: 300 });
    return Promise.resolve();
}

/** Queue helper: เล่นเป็นลำดับทีละตัว */
export async function playSfxSeq(items, common = {}) {
    for (const it of items) {
        if (!it) continue;
        if (typeof it === 'string') {
            await playSfx(it, common);
        } else {
            const { key, ...opts } = it;
            if (!key) continue;
            await playSfx(key, { ...common, ...opts });
        }
    }
}

/** morning summary: infected → dead, ทั้งหมดอยู่ใน group 'morning' กันซ้อน */
export function playMorningSummary({ infected, dead }) {
    return playSfxSeq([
        { key: infected ? 'infected' : 'no_infected', stopGroup: true },
        { key: dead ? 'dead' : 'no_dead', delayMs: 100 },
    ], { group: 'morning', fallbackMs: 3000 });
}

// export masters เผื่ออยากเข้าถึงตรง ๆ
export { masters as sounds };