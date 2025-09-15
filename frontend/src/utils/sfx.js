// src/utils/sfx.js (WebAudio-first, media-element fallback, iOS-hardened)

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

// ---------- WebAudio core ----------
const AudioCtx = (typeof window !== 'undefined')
    ? (window.AudioContext || window.webkitAudioContext)
    : null;

let ctx = null;                 // AudioContext
let gainNode = null;            // master gain (volume 0..1)
let buffers = {};               // {key: AudioBuffer}
let usingWebAudio = false;
let _enabled = false;

const _groupNodes = new Map(); // group => Set<{ stop:()=>void }>
function _groupSet(group) {
    const g = group || 'default';
    if (!_groupNodes.has(g)) _groupNodes.set(g, new Set());
    return _groupNodes.get(g);
}
export function waitGroupIdle(group = 'default', timeoutMs = 6000, pollMs = 80) {
    const set = _groupSet(group);
    if (!set || set.size === 0) return Promise.resolve();
    return new Promise((resolve) => {
        const start = Date.now();
        const tick = () => {
            if (set.size === 0) return resolve();
            if (Date.now() - start >= timeoutMs) return resolve();
            setTimeout(tick, pollMs);
        };
        tick();
    });
}
export function stopGroup(group = 'default') {
    const set = _groupNodes.get(group);
    if (!set) return;
    for (const node of Array.from(set)) { try { node.stop?.() } catch { } set.delete(node); }
}

// fallback media elements (ถ้า WebAudio ใช้ไม่ได้)
const mediaMasters = Object.fromEntries(
    Object.entries(manifest).map(([k, url]) => {
        const a = new Audio(url);
        a.preload = 'auto';
        a.crossOrigin = 'anonymous';
        a.setAttribute?.('playsinline', '');
        return [k, a];
    })
);

let _unlocked = false;
let _listenersAttached = false;
const _lastPlayAt = new Map();

function _attachUnlock() {
    if (_listenersAttached) return;
    _listenersAttached = true;

    const unlock = async () => {
        if (_unlocked) return;
        _unlocked = true;

        // Init WebAudio once
        if (AudioCtx && !ctx) {
            try {
                ctx = new AudioCtx({ latencyHint: 'interactive' });
                gainNode = ctx.createGain();
                gainNode.gain.value = 1;
                gainNode.connect(ctx.destination);
                usingWebAudio = true;
                await ctx.resume();
                // prime a silent buffer (ช่วย iOS)
                const silence = ctx.createBuffer(1, 1, ctx.sampleRate);
                const src = ctx.createBufferSource();
                src.buffer = silence;
                src.connect(gainNode);
                try { src.start(0); } catch { }
            } catch {
                usingWebAudio = false;
            }
        }

        // Preload buffers (parallel)
        if (usingWebAudio) {
            try {
                await Promise.all(Object.entries(manifest).map(async ([k, url]) => {
                    if (buffers[k]) return;
                    const res = await fetch(url, { credentials: 'omit', cache: 'force-cache' });
                    const arr = await res.arrayBuffer();
                    buffers[k] = await ctx.decodeAudioData(arr);
                }));
            } catch {
                // ถ้า decode fail ทั้งหมด → ตกกลับ media element
                usingWebAudio = false;
            }
        }

        // Prime media elements (mute แล้ว play/stop) เป็น fallback
        if (!usingWebAudio) {
            Object.values(mediaMasters).forEach(a => {
                a.muted = true;
                const p = a.play();
                const done = () => { try { a.pause(); a.currentTime = 0; a.muted = false; } catch { } };
                if (p && p.then) p.then(done).catch(done); else done();
            });
        }
    };

    const tryResume = async () => {
        if (ctx && ctx.state !== 'running') {
            try { await ctx.resume(); } catch { }
        }
    };

    const gestures = ['pointerdown', 'touchstart', 'click', 'keydown'];
    gestures.forEach(ev => window.addEventListener(ev, unlock, { once: true, passive: true }));
    gestures.forEach(ev => window.addEventListener(ev, tryResume, { passive: true }));

    document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible') {
            if (ctx && ctx.state !== 'running') {
                try { await ctx.resume(); } catch { }
            }
        }
    }, false);
    window.addEventListener('pageshow', async () => { if (ctx) { try { await ctx.resume(); } catch { } } }, false);
}

// resume helper ก่อนเล่นทุกครั้ง (กัน context suspended)
async function resumeCtx() {
    if (!ctx) return;
    if (ctx.state !== 'running') {
        try { await ctx.resume(); } catch { }
    }
}

// ---------- Public API ----------
export function setSfxEnabled(enabled) { _enabled = !!enabled; }

// เรียกตอนแอพ mount เพื่อเตรียมตัวปลดล็อกเสียง (ไม่ต้องมีเสียงดัง)
export function primeSfx() {
    _attachUnlock(); // แค่ลงทะเบียน gesture listeners ไว้ตั้งแต่เนิ่น ๆ
}

// volume master (เฉพาะ WebAudio)
export function setMasterVolume(v = 1) {
    if (gainNode) gainNode.gain.value = Math.min(1, Math.max(0, v));
}

/**
 * playSfx(key, opts?)
 * opts:
 *  - volume: 0..1
 *  - onceKey: string, windowMs: number
 *  - delayMs: number
 *  - group: string
 *  - stopGroup: boolean
 *  - fallbackMs: number (ใช้กับ media fallback เท่านั้น)
 */
export async function playSfx(key, opts = {}) {
    if (!_enabled) return;
    _attachUnlock();

    const {
        volume = 1,
        onceKey,
        windowMs = 400,
        delayMs = 0,
        group = 'default',
        stopGroup: shouldStopGroup = false,
        fallbackMs = 2500,
    } = opts;

    // throttle
    if (onceKey) {
        const now = Date.now();
        const last = _lastPlayAt.get(onceKey) || 0;
        if (now - last < windowMs) return;
        _lastPlayAt.set(onceKey, now);
    }

    if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs));

    if (usingWebAudio) {
        // WebAudio path
        try {
            await resumeCtx();
            if (shouldStopGroup) stopGroup(group);

            const buf = buffers[key];
            if (!buf) return;

            const src = ctx.createBufferSource();
            src.buffer = buf;

            const g = ctx.createGain();
            g.gain.value = Math.min(1, Math.max(0, volume));

            src.connect(g);
            g.connect(gainNode || ctx.destination);

            const gset = _groupSet(group);
            const handle = { stop: () => { try { src.stop(0); } catch { } gset.delete(handle); } };
            gset.add(handle);

            return new Promise((resolve) => {
                const cleanup = () => { gset.delete(handle); resolve(); };
                src.onended = cleanup;
                try { src.start(0); } catch { cleanup(); }
                // กัน onended ไม่มา
                setTimeout(cleanup, (buf.duration * 1000) + 300);
            });
        } catch {
            // ถ้า WebAudio ล้ม → ตกลง media path
        }
    }

    // Media element fallback (เหมือนของเดิม แต่ resume-friendly)
    return new Promise((resolve) => {
        try {
            if (shouldStopGroup) stopGroup(group);
            const master = mediaMasters[key];
            if (!master) return resolve();
            const node = master.cloneNode(true);
            node.volume = Math.min(1, Math.max(0, volume));
            node.currentTime = 0;
            node.crossOrigin = 'anonymous';
            node.setAttribute?.('playsinline', '');

            const gset = _groupSet(group);
            const handle = { stop: () => { try { node.pause(); node.currentTime = 0; } catch { } gset.delete(handle); } };
            gset.add(handle);

            const clean = () => { gset.delete(handle); node.removeEventListener('ended', onEnd); resolve(); };
            const onEnd = () => clean();

            let tid = setTimeout(clean, (Number.isFinite(node.duration) && node.duration > 0) ? node.duration * 1000 + 200 : fallbackMs);
            node.addEventListener('ended', onEnd, { once: true });

            const p = node.play();
            if (p && p.catch) p.catch(() => {/* autoplay blocked; เรากันด้วย unlock แล้ว */ });
        } catch { resolve(); }
    });
}

export function playRoleSfx(roleCode, type) {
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

export async function playSfxSeq(items, common = {}) {
    for (const it of items) {
        if (!it) continue;
        if (typeof it === 'string') { await playSfx(it, common); }
        else {
            const { key, ...opts } = it;
            if (!key) continue;
            await playSfx(key, { ...common, ...opts });
        }
    }
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
export async function playMorningSequence({ dead, infected, delayAfterWakeMs = 400 }) {
    // ถ้าแท็บไม่โฟกัส ตัด wake ทิ้งเหมือนเดิม
    if (document.hidden) { stopGroup('system'); await sleep(50); }
    else {
        await Promise.race([waitGroupIdle('system', 2500, 80), sleep(900)]);
        await sleep(delayAfterWakeMs);
    }
    return playSfxSeq(
        [
            { key: dead ? 'dead' : 'no_dead', stopGroup: true },
            { key: infected ? 'infected' : 'no_infected' },
        ],
        { group: 'morning' }
    );
}

// export บางอย่างให้เข้าถึงตรงๆ
export const sounds = manifest;