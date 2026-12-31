// The browser's host for the game's module: the imports src/host/host.h
// describes (as host_sdl.c gives them natively) over a <canvas>, DOM input
// events, WebAudio and an in-page dialog, and the module's run made
// resumable.  The module (tools/build_web.py) is the portable build's
// civ2.wasm passed through Binaryen's asyncify: where the game blocks
// (waiting for input, sleeping, a message box, or busy with only quick looks
// at its input) the module's stack is unwound, the page's event loop runs
// (drawing, input, sound), and the stack is wound back to go on.

import {makeWasi, ExitStatus} from './wasi.js';
import {makeNet} from './net.js';
import {getSetting, setSetting} from './profile.js';

// An edit field's text from the switch panel, as the game is given it: the
// picker's letters, digits, spaces, - and ', the same bytes in the game's code
// page. null where the player left the text the game proposed: the field
// keeps it, whatever its letters.
export function typedText(value, initial) {
    return typeof value !== 'string' || value === initial ? null : value.replace(/[^A-Za-z0-9 '\-]/g, '');
}

const EV = {NONE: 0, QUIT: 1, KEYDOWN: 2, KEYUP: 3, MOTION: 4, BUTTONDOWN: 5, BUTTONUP: 6, EXPOSED: 7, COMMAND: 8,
            WHEEL: 9, RESIZE: 10, CHAR: 11};
const ASYNC_SIZE = 1 << 20;        // the unwound stack's room
const YIELD_MS = 25;               // the longest the game keeps the page busy without a look at its input

// ---- keys: KeyboardEvent -> Windows virtual-key code (as host_sdl.c's vk_of_key) ----

const VK = {Enter: 0x0D, Escape: 0x1B, Backspace: 0x08, Tab: 0x09, Space: 0x20, ArrowUp: 0x26, ArrowDown: 0x28,
            ArrowLeft: 0x25, ArrowRight: 0x27, Home: 0x24, End: 0x23, PageUp: 0x21, PageDown: 0x22, Insert: 0x2D,
            Delete: 0x2E, ShiftLeft: 0xA0, ShiftRight: 0xA1, ControlLeft: 0xA2, ControlRight: 0xA3, AltLeft: 0xA4,
            AltRight: 0xA5, CapsLock: 0x14, NumpadEnter: 0x0D, NumpadAdd: 0x6B, NumpadSubtract: 0x6D,
            NumpadMultiply: 0x6A, NumpadDivide: 0x6F, Minus: 0xBD, Equal: 0xBB, BracketLeft: 0xDB,
            BracketRight: 0xDD, Semicolon: 0xBA, Quote: 0xDE, Backquote: 0xC0, Backslash: 0xDC, Comma: 0xBC,
            Period: 0xBE, Slash: 0xBF};
// the keypad without Num Lock: what its keys are then (e.key)
const KEYPAD_NAV = {Insert: 0x2D, End: 0x23, ArrowDown: 0x28, PageDown: 0x22, ArrowLeft: 0x25, Clear: 0x0C,
                    ArrowRight: 0x27, Home: 0x24, ArrowUp: 0x26, PageUp: 0x21, Delete: 0x2E};

export function vkOf(e) {
    const c = e.code || '';
    if (/^Numpad[0-9]$/.test(c) || c === 'NumpadDecimal') {
        if (/^[0-9.,]$/.test(e.key))
            return c === 'NumpadDecimal' ? 0x6E : 0x60 + +c.slice(6);
        return KEYPAD_NAV[e.key] || (c === 'Numpad5' ? 0x0C : 0);
    }
    if (e.key && e.key.length === 1 && /[a-z0-9]/i.test(e.key))
        return e.key.toUpperCase().charCodeAt(0);
    if (/^Key[A-Z]$/.test(c))
        return c.charCodeAt(3);
    if (/^Digit[0-9]$/.test(c))
        return c.charCodeAt(5);
    if (/^F([1-9]|1[0-2])$/.test(c))
        return 0x70 + +c.slice(1) - 1;
    return VK[c] || 0;
}

// ---- the mouse wheel: notches, fractions added up (as host_sdl.c) ----

export class Wheel {
    constructor() { this.rest = 0; }
    // positive away from the user; deltaMode 0 pixels (100 a notch), 1 lines (3 a notch), 2 pages
    notches(deltaY, deltaMode) {
        const y = -deltaY / (deltaMode === 1 ? 3 : deltaMode === 2 ? 1 : 100);
        if ((this.rest > 0 && y < 0) || (this.rest < 0 && y > 0))
            this.rest = 0;
        this.rest += y;
        const n = Math.trunc(this.rest) | 0;
        this.rest -= n;
        return n;
    }
}

// a touch held this long without moving: the right button's click; a
// finger moved this far (CSS px) before: a drag
const LONG_PRESS = 500, TOUCH_SLOP = 10;

// host.h's host_desktop_scale
export function desktopScale(w, h, scale) {
    const most = Math.min(Math.floor(w / 640), Math.floor(h / 480));
    if (scale < 1) {
        let best = 0;
        scale = 1;
        for (let k = 1; k <= most && (k === 1 || (Math.floor(w / k) >= 800 && Math.floor(h / k) >= 560)); k++) {
            let r = Math.floor(w / k) * Math.floor(h / k) / (1024 * 768);
            if (r < 1)
                r = 1 / r;
            if (k === 1 || r < best) {
                best = r;
                scale = k;
            }
        }
    }
    if (scale > most)
        scale = most;
    return scale < 1 ? 1 : scale;
}

// A phone's or small tablet's page (a touch screen, under 800x600 CSS
// pixels): the desktop sized by the page's CSS pixels rather than the
// device's, so that the game's interface is drawn as large as it can be
// (one desktop pixel a CSS pixel, or less where the page is smaller than
// 640x480: then 640 wide or 480 high, the page's shape kept)
export const smallScreen = (w = window.innerWidth, h = window.innerHeight,
                            coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches) =>
    !!coarse && w > 0 && h > 0 && (w < 800 || h < 600);
// css: the page's size in CSS pixels, dpr: device pixels each -> [w, h, k]:
// the desktop, and its density (the HD frame's device pixels each, 1 or 2).
// A phone held sideways: at most 999 wide (the page's sides then left
// black): from 1000 the game's city window is half as large again
// (city_window_init_size, as the original's), too tall for 480 rows, its
// buttons below the screen
export function smallDesktop(cssW, cssH, dpr) {
    const f = Math.max(1, 640 / cssW, 480 / cssH);
    let w = Math.max(640, Math.round(cssW * f));
    const h = Math.max(480, Math.round(cssH * f));
    if (w >= 1000 && h < 720)
        w = 999;
    return [w, h, Math.max(1, Math.min(2, Math.round(Math.min(cssW / w, cssH / h) * dpr)))];
}

// The switch edition shows only the main map: the desktop (screenW x
// screenH desktop pixels) scaled and placed so that the map's drawing area
// (view: {x, y, w, h} desktop pixels) fills as much of the area (areaW x
// areaH CSS pixels) as it can, centred -> {scale: CSS pixels per desktop
// pixel, left, top: the desktop's corner in the area}; no view: the whole
// desktop fitted
// ... and the desktop that would give the map the area's shape: the
// desktop's other parts (menu, frames, the status windows: chrome) kept,
// the map widened or heightened -> [w, h], or null: already so (within 4)
export function switchDesktopFor(areaW, areaH, screenW, screenH, view) {
    if (!view || view.w <= 0 || view.h <= 0 || areaW <= 0 || areaH <= 0)
        return null;
    const cw = screenW - view.w, ch = screenH - view.h;
    let w = screenW, h = screenH;
    if (areaW / areaH > view.w / view.h)
        w = Math.round(cw + view.h * areaW / areaH);
    else
        h = Math.round(ch + view.w * areaH / areaW);
    w = Math.max(640, w);
    h = Math.max(480, h);
    return Math.abs(w - screenW) > 4 || Math.abs(h - screenH) > 4 ? [w, h] : null;
}
export function switchCrop(areaW, areaH, screenW, screenH, view) {
    const v = view && view.w > 0 && view.h > 0 ? view : {x: 0, y: 0, w: screenW, h: screenH};
    const scale = Math.min(areaW / v.w, areaH / v.h);
    return {scale, left: (areaW - v.w * scale) / 2 - v.x * scale, top: (areaH - v.h * scale) / 2 - v.y * scale};
}

// ARGB (the game's 0xAARRGGBB words) -> the canvas's RGBA bytes, opaque
export function argbToRgba(src, dst, n) {
    for (let i = 0; i < n; i++) {
        const p = src[i];
        dst[i] = 0xff000000 | (p & 0xff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
    }
}

// Snapshot values are copied from the engine, not views into WASM memory.
export function makeSwitchSnapshot(generation, phase, turn, slot, id, type, x, y, owner, movesUsed, orders) {
    return Object.freeze({
        generation, turn,
        phase: phase === 1 ? 'unit-input' : phase === 2 ? 'player-input' : 'busy',
        unit: phase === 1 ? Object.freeze({slot, id, type, x, y, owner, movesUsed, orders}) : null
    });
}

// Commands are single-use and tied to the exact player turn and unit position.
export function matchesSwitchCommand(request,phase,turn,slot,id,x,y) {
    return !!request && request.phase===phase && request.turn===turn &&
        request.slot===slot && request.id===id && request.x===x && request.y===y;
}

// ---- the run ----

// opts: {wasm: ArrayBuffer|Response|WebAssembly.Module (or a promise of one), onFrame: called at the first frame, onPicture: at the first not all black, fs: MemFS, canvas, args, env, messageBox(icon, title, text, labels, ids,
// enter, escape) -> Promise<id>, stats: {} (filled in as it runs: busyMs, resumes),
// relay: the network relay's address, or a function giving it (net.js; none: no network play),
// onRelayUnreachable(relay): a network game's connection could not reach it}
// -> the game's exit code
export async function runGame(opts) {
    const {canvas, fs} = opts;
    const ctx = canvas.getContext('2d', {alpha: false});
    // (the game's text: Windows-1252, or its translation's code page)
    let latin = new TextDecoder('windows-1252');
    try {
        latin = new TextDecoder(opts.codepage || 'windows-1252');
    } catch (e) { /* (a code page the browser has not) */ }
    let exports, memory, asyncData = 0;
    const dv = () => new DataView(memory.buffer);
    const cstr = (p) => {
        const m = new Uint8Array(memory.buffer);
        let e = p;
        while (m[e])
            e++;
        return latin.decode(m.subarray(p, e));
    };

    // -- input: events queued for the game; a wait resolved by the next one
    const queue = [];
    let waiter = null;
    const push = (type, vk = 0, x = 0, y = 0, button = 0) => {
        queue.push([type, vk, x, y, button]);
        if (waiter)
            waiter();
    };
    const take = (out) => {
        const e = queue.shift();
        const v = dv();
        e.forEach((x, i) => v.setInt32(out + 4 * i, x, true));
        return 1;
    };

    // -- the desktop on the canvas: w x h desktop pixels, shown at a whole
    //    number of device pixels each where it fits, else shrunk
    //    HD graphics: the canvas density times larger (host_present_hd)
    let screenW = 640, screenH = 480, follows = false, image = null, density = 1, shown = 1;
    // (a phone's: the desktop by the page's CSS pixels, smallDesktop; its density)
    let small = 0;
    // (the canvas holds no HD frame: the next one put there whole, not
    // only its rows that changed)
    let stale = true;
    // (the whole image put again after rows alone were: present)
    let wholeTimer = 0;
    const dpr = () => window.devicePixelRatio || 1;
    // (the switch edition: the game has the page beside its panel, and shows
    // only the main map, switchCrop)
    const cropped = new URLSearchParams(window.location.search).get('switch') === '1';
    // (or, while a game window is open beside the panel, that window whole)
    let mapView = null, windowView = null;
    const area = () => {
        const box = cropped && canvas.parentElement;
        return box && box.clientWidth > 0 && box.clientHeight > 0
            ? [box.clientWidth, box.clientHeight] : [window.innerWidth, window.innerHeight];
    };
    const viewport = () => area().map((n) => Math.floor(n * dpr()));
    // (whole device pixels for each of the canvas's: crisp; else smoothed)
    const rendering = () => {
        canvas.style.imageRendering = shown >= density && shown % density === 0 ? '' : 'auto';
    };
    const fit = () => {
        if (cropped) {
            const [aw, ah] = area();
            const c = switchCrop(aw, ah, screenW, screenH, windowView || mapView);
            const box = canvas.parentElement;
            if (box)
                box.style.overflow = 'hidden';
            // (the desktop around the map hidden)
            const v = windowView || mapView, k = c.scale;
            const clip = v ? `inset(${v.y * k}px ${(screenW - v.x - v.w) * k}px ${(screenH - v.y - v.h) * k}px ${v.x * k}px)` : '';
            Object.assign(canvas.style, {position: 'absolute', left: c.left + 'px', top: c.top + 'px',
                                         width: (screenW * k) + 'px', height: (screenH * k) + 'px', clipPath: clip});
            shown = c.scale * dpr();
            rendering();
            cursorCache.clear();
            applyCursor();
            return;
        }
        const [vw, vh] = viewport();
        let s = Math.min(vw / screenW, vh / screenH);
        // (whole device pixels each where it fits; a phone's desktop fills its page)
        if (s >= 1 && !small)
            s = Math.floor(s);
        shown = s;
        canvas.style.width = (screenW * s / dpr()) + 'px';
        canvas.style.height = (screenH * s / dpr()) + 'px';
        rendering();
        cursorCache.clear();
        applyCursor();
    };
    const setDensity = (d) => {
        density = d;
        canvas.width = screenW * d;
        canvas.height = screenH * d;
        image = ctx.createImageData(canvas.width, canvas.height);
        stale = true;
        rendering();
    };
    // (the canvas's pixels lost by the browser and given back blank)
    canvas.addEventListener('contextrestored', () => {
        stale = true;
    });
    const setDesktop = (w, h) => {
        screenW = w;
        screenH = h;
        setDensity(1);
        fit();
    };
    const resized = () => {
        fit();
        if (follows && small && smallScreen(...area())) {
            // (the game keeps the density it opened with: the desktop that many times)
            const [w, h] = smallDesktop(...area(), dpr());
            push(EV.RESIZE, 0, w * small, h * small);
        } else if (follows) {
            const [vw, vh] = viewport();
            push(EV.RESIZE, 0, Math.max(vw, 640), Math.max(vh, 480));
        }
    };
    window.addEventListener('resize', resized);
    // (the switch edition: its game's area changes with the panel's layout too)
    if (cropped && canvas.parentElement && window.ResizeObserver) {
        let last = '';
        new ResizeObserver(() => {
            const a = area().join('x');
            if (a !== last) {
                last = a;
                resized();
            }
        }).observe(canvas.parentElement);
    }
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden)
            push(EV.EXPOSED);
    });
    const desktopXY = (e) => {
        const r = canvas.getBoundingClientRect();
        return [Math.floor((e.clientX - r.left) * screenW / r.width), Math.floor((e.clientY - r.top) * screenH / r.height)];
    };
    const button = (b) => (b === 0 ? 1 : b === 2 ? 2 : 3);
    // A touch: a tap the left button's click (pressed when the finger
    // lifts, or moves: a drag), a long press (LONG_PRESS ms without moving)
    // the right button's; other fingers than the first ignored.
    // touch: {id, x, y (desktop), cx, cy (CSS px), timer, down: the left
    // button pressed, right: the right button's click given}
    let touch = null;
    const touchDown = () => {
        clearTimeout(touch.timer);
        touch.down = true;
        push(EV.BUTTONDOWN, 0, touch.x, touch.y, 1);
    };
    canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch' && (!touch || e.pointerId !== touch.id))
            return;
        if (touch && !touch.down && !touch.right) {
            if (Math.hypot(e.clientX - touch.cx, e.clientY - touch.cy) < TOUCH_SLOP)
                return;
            touchDown();
        }
        if (touch && touch.right)
            return;
        const [x, y] = desktopXY(e);
        push(EV.MOTION, 0, x, y);
    });
    canvas.addEventListener('pointerdown', (e) => {
        canvas.focus();
        resumeAudio();
        e.preventDefault();
        if (e.pointerType === 'touch') {
            if (touch || !e.isPrimary)
                return;
            canvas.setPointerCapture(e.pointerId);
            const [x, y] = desktopXY(e);
            touch = {id: e.pointerId, x, y, cx: e.clientX, cy: e.clientY, down: false, right: false};
            push(EV.MOTION, 0, x, y);
            touch.timer = setTimeout(() => {
                if (!touch || touch.down)
                    return;
                touch.right = true;
                push(EV.BUTTONDOWN, 0, touch.x, touch.y, 2);
                push(EV.BUTTONUP, 0, touch.x, touch.y, 2);
                if (navigator.vibrate)
                    navigator.vibrate(20);
            }, LONG_PRESS);
            return;
        }
        canvas.setPointerCapture(e.pointerId);
        const [x, y] = desktopXY(e);
        push(EV.BUTTONDOWN, 0, x, y, button(e.button));
    });
    const touchEnd = (e) => {
        const t = touch;
        touch = null;
        clearTimeout(t.timer);
        if (t.right)
            return;
        if (!t.down)
            push(EV.BUTTONDOWN, 0, t.x, t.y, 1);
        const [x, y] = t.down ? desktopXY(e) : [t.x, t.y];
        push(EV.BUTTONUP, 0, x, y, 1);
    };
    canvas.addEventListener('pointerup', (e) => {
        e.preventDefault();
        if (e.pointerType === 'touch') {
            if (touch && e.pointerId === touch.id)
                touchEnd(e);
            return;
        }
        const [x, y] = desktopXY(e);
        push(EV.BUTTONUP, 0, x, y, button(e.button));
    });
    canvas.addEventListener('pointercancel', (e) => {
        if (touch && e.pointerId === touch.id)
            touchEnd(e);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    const wheel = new Wheel();
    canvas.addEventListener('wheel', (e) => {
        const n = wheel.notches(e.deltaY, e.deltaMode);
        if (n)
            push(EV.WHEEL, 0, 0, 0, n);
        e.preventDefault();
    }, {passive: false});
    const held = new Set();
    const key = (e, down) => {
        if (e.metaKey || dialogOpen)
            return;         // the system's (Command) shortcuts; the message box's own keys
        // a letter beyond ASCII (the keyboard layout's: ĉ, é ...): the
        // character, not its key (the game maps it into its code page)
        if (e.key && e.key.length === 1 && e.key.charCodeAt(0) >= 0x80 &&
            ((!e.ctrlKey && !e.altKey) || (e.getModifierState && e.getModifierState('AltGraph')))) {
            e.preventDefault();
            if (down)
                push(EV.CHAR, e.key.charCodeAt(0));
            return;
        }
        const vk = vkOf(e);
        if (!vk)
            return;
        e.preventDefault();
        if (down)
            held.add(vk);
        else
            held.delete(vk);
        push(down ? EV.KEYDOWN : EV.KEYUP, vk);
    };
    window.addEventListener('keydown', (e) => {
        resumeAudio();
        key(e, true);
    });
    window.addEventListener('keyup', (e) => key(e, false));
    window.addEventListener('blur', () => {
        // keys let go while the page was not looking: up, not stuck down
        for (const vk of held)
            push(EV.KEYUP, vk);
        held.clear();
    });

    // ARGB rows (the game's) onto the canvas, w x h; only rows [top,
    // bottom) where those are all that changed (HD graphics: a unit's move
    // is a few rows of a frame of millions of pixels, which would take
    // longer to convert and put on the canvas than the move's frame lasts)
    function present(pixels, stride, w, h, top = 0, bottom = h) {
        if (!image)
            return;
        top = Math.max(0, Math.min(top, h));
        bottom = Math.max(top, Math.min(bottom, h));
        const dst = new Uint32Array(image.data.buffer);
        if (stride === w * 4)
            argbToRgba(new Uint32Array(memory.buffer, pixels + top * stride, w * (bottom - top)),
                       dst.subarray(top * w), w * (bottom - top));
        else
            for (let y = top; y < bottom; y++)
                argbToRgba(new Uint32Array(memory.buffer, pixels + y * stride, w), dst.subarray(y * w), w);
        clearTimeout(wholeTimer);
        if (top === 0 && bottom === h)
            ctx.putImageData(image, 0, 0);
        else if (bottom > top) {
            ctx.putImageData(image, 0, 0, 0, top, w, bottom - top);
            // (and the whole image again once the rows stop changing: on
            // some phones (Android's Chrome, iOS's Brave) the screen kept
            // the old pixels of rows put this way, a dialog's radio
            // button left set, though the canvas had the new ones; the
            // image already holds every row, so this converts nothing)
            wholeTimer = setTimeout(() => {
                if (image && !stale)
                    ctx.putImageData(image, 0, 0);
            }, 60);
        }
        if (opts.stats)
            opts.stats.memoryBytes = memory.buffer.byteLength;
        if (opts.onFrame) {
            const f = opts.onFrame;
            opts.onFrame = null;
            f();
        }
        // (the first frame not all black: some of its pixels, the main menu's)
        if (opts.onPicture) {
            for (let i = top * w; i < bottom * w; i += 101)
                if (dst[i] & 0xffffff) {
                    const f = opts.onPicture;
                    opts.onPicture = null;
                    f();
                    break;
                }
        }
    }

    // -- cursors: CSS cursors, the game's images scaled as the desktop is
    const SYSTEM_CURSORS = ['default', 'text', 'wait', 'crosshair', 'nwse-resize', 'nesw-resize', 'ew-resize',
                            'ns-resize', 'move', 'not-allowed', 'pointer'];
    const cursors = [null];
    const cursorCache = new Map();
    let cursorNow = 0, cursorShown = true;
    const cursorSlot = (c) => {
        let i = cursors.indexOf(undefined, 1);
        if (i < 0)
            i = cursors.length;
        cursors[i] = c;
        return i;
    };
    const cursorCss = (c) => {
        if (c.css)
            return c.css;
        const r = canvas.getBoundingClientRect();
        const k = Math.max(1, Math.round(r.width / screenW));
        const key = c.id + ':' + k;
        if (!cursorCache.has(key)) {
            const s = (c.w * k <= 128 && c.h * k <= 128) ? k : 1;
            const cv = document.createElement('canvas');
            cv.width = c.w * s;
            cv.height = c.h * s;
            const g = cv.getContext('2d');
            const src = document.createElement('canvas');
            src.width = c.w;
            src.height = c.h;
            src.getContext('2d').putImageData(new ImageData(c.rgba, c.w, c.h), 0, 0);
            g.imageSmoothingEnabled = false;
            g.drawImage(src, 0, 0, cv.width, cv.height);
            cursorCache.set(key, `url(${cv.toDataURL()}) ${c.x * s} ${c.y * s}, default`);
        }
        return cursorCache.get(key);
    };
    let cursorIds = 0;
    function applyCursor() {
        const c = cursors[cursorNow];
        canvas.style.cursor = !cursorShown ? 'none' : c ? cursorCss(c) : 'default';
    }

    // -- sound: PCM queued on WebAudio sources, one after the other (on the
    // page's context where it made one, opts.audio: at the start screen's
    // click, so that the browser lets it play from the opening menu's music)
    let audio = opts.audio || null;
    const devices = [null];
    // (resumed at the page's first click or key, the browser's autoplay
    // policy allowing it then: the sounds queued while resume() is on its
    // way, as that click's own, are scheduled on the context, which plays
    // them once running, not taken as unheard)
    let resuming = false;
    function resumeAudio() {
        if (audio && audio.state === 'suspended' && !resuming) {
            resuming = true;
            const done = () => { resuming = false; };
            audio.resume().then(done, done);
            setTimeout(done, 1000);     // (one the browser holds back: unheard again)
        }
    }
    const audioOk = () => audio && (audio.state === 'running' || (resuming && audio.state === 'suspended'));
    // (volume: host_music_volume's, through a gain node made with the first track)
    const music = {source: null, playing: false, token: 0, volume: 1, gain: null};

    // -- network play: through the relay (opts.relay: 'ws://host:port')
    const net = makeNet(opts.relay, globalThis.WebSocket, opts.onRelayUnreachable);

    // -- the module's imports
    // Opt-in read-only diagnostic. No synchronous callbacks or WASM re-entry.
    const switchEnabled = new URLSearchParams(window.location.search).get('switch') === '1';
    let switchGeneration = 0;
    let switchSnapshot = null;
    let switchTiles = [];
    let switchFocus = null, switchMap = Object.freeze({width:0,height:0,flat:true});
    let switchCities = [], switchFound = false, switchEmpire = null;
    let switchProduction = [], switchResearch = [];
    let switchHealth = null, switchTurn = null, switchBattles = [], battleSerial = 0;
    let switchPending = null, switchMoved = null, moveSerial = 0;
    // (what became of the last order: {serial, command, done, reason}; reason
    // 1 no moves left, 2 not possible there, 3 the game had moved on)
    let switchResult = null, resultSerial = 0;
    // (a game window beside the next decision: {title, text}, host_switch_note_begin)
    let switchNote = null;
    const publishResult = (command, done, reason) => {
        switchResult = Object.freeze({serial: ++resultSerial, command, done: !!done, reason});
    };
    let switchDialogs=[], switchDialogSerial=0, switchLeader='';
    // Map targets (host_switch_target*): the tiles in the main map view,
    // {paradropRange, domain, tiles:[{x, y, terrain (-1 unknown), river,
    // improvements, box: [x, y, w, h] on the game's screen, city, unit, unitOwner}]}
    // The game's city window while open (host_switch_city_*): {slot, happy,
    // unhappy, angry, specialists, foodSurplus, shields, waste, support, sold,
    // disorder, tiles:[{index, x, y, terrain, worked, blocked, food, shields,
    // trade}], specialistTypes:[1..3], buildings/wonders:[{id, name, value}],
    // supported/present:[{id, name, orders, veteran, health}]}; slot -1 closed
    // The window mirror (host_switch_window_*): the game's report window or
    // tax rates while open: {serial, kind (1 report, 2 tax rates), report,
    // texts:[{x, y, text}], controls:[{index, kind (6 button, 8 scroll bar),
    // label, enabled, pos, lo, hi}], rates}; null when none is open
    let switchWindow=null, switchWindowBuild=null, switchWindowSerial=0, switchWindowPending=-1;
    const closedCity=Object.freeze({slot:-1,tiles:[],specialistTypes:[],buildings:[],wonders:[],supported:[],present:[]});
    let switchCityWindow=closedCity, switchCityBuild=null;
    let switchTargets=Object.freeze({paradropRange:0,domain:0,tiles:Object.freeze([])}), switchTargetsBuild=null;
    // The menu mirror (host_switch_menu_*): the game's menu items the panel
    // offers, {menu, command, label, enabled, checked}; its label without the
    // accelerator's & and the key after the tab
    let switchMenu=Object.freeze([]), switchMenuBuild=null;
    const menuLabel=text=>text.split(/[\t|]/)[0].replace(/&(.)/g,'$1').replace(/\.\.\.$/,'…').trim();
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchState', {
            configurable: true, get: () => switchSnapshot
        });
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchTiles', {
            configurable: true, get: () => Object.freeze(switchTiles.slice())
        });
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchView', {
            configurable: true, get: () => mapView && Object.freeze({...mapView, screenW, screenH})
        });
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchFocus', {
            configurable: true, get: () => switchFocus && Object.freeze({...switchFocus})
        });
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchMap', {
            configurable: true, get: () => Object.freeze({...switchMap})
        });
    if (switchEnabled) {
        Object.defineProperty(window, 'civ2SwitchDialog', {configurable:true,get:()=>{
            const d=switchDialogs.at(-1);return d?Object.freeze({id:d.id,title:d.title,text:Object.freeze(d.text.slice()),choices:Object.freeze(d.choices.slice()),
                edits:Object.freeze(d.edits.slice()),
                note:d.note?Object.freeze({title:d.note.title,text:Object.freeze(d.note.text.slice())}):null}):null;
        }});
        // (values: an edit dialog's texts, one a field, kept for the engine to read)
        Object.defineProperty(window, 'civ2SwitchDialogSelect', {configurable:true,value:(id,index,values)=>{
            const d=switchDialogs.at(-1);
            if(!d||d.id!==id||d.pending!==-1||!d.choices.some(c=>c.index===index))return false;
            if(Array.isArray(values))d.values=values.map(v=>String(v));
            d.pending=index;return true;
        }});
        Object.defineProperty(window, 'civ2SwitchLeader', {configurable:true,get:()=>switchLeader});
        Object.defineProperty(window, 'civ2SwitchMoved', {configurable:true,get:()=>switchMoved});
        Object.defineProperty(window, 'civ2SwitchHealth', {configurable:true,get:()=>switchHealth});
        Object.defineProperty(window, 'civ2SwitchTurn', {configurable:true,get:()=>switchTurn});
        Object.defineProperty(window, 'civ2SwitchBattles', {configurable:true,get:()=>Object.freeze(switchBattles.slice())});
        Object.defineProperty(window, 'civ2SwitchProduction', {configurable:true,get:()=>Object.freeze(switchProduction.slice())});
        Object.defineProperty(window, 'civ2SwitchResearch', {configurable:true,get:()=>Object.freeze(switchResearch.slice())});
        Object.defineProperty(window, 'civ2SwitchCities', {configurable:true,get:()=>Object.freeze(switchCities.slice())});
        Object.defineProperty(window, 'civ2SwitchCanFound', {configurable:true,get:()=>switchFound});
        Object.defineProperty(window, 'civ2SwitchMenu', {configurable:true,get:()=>switchMenu});
        Object.defineProperty(window, 'civ2SwitchTargets', {configurable:true,get:()=>switchTargets});
        Object.defineProperty(window, 'civ2SwitchWindow', {configurable:true,get:()=>switchWindow});
        // (a choice in it: a button's index, 100000+index*1000+position for a
        // scroll bar, 10000+rate*100+tenths or 20000+lock for the tax rates)
        Object.defineProperty(window, 'civ2SwitchWindowSelect', {configurable:true,value:(serial,choice)=>{
            if(!switchWindow||switchWindow.serial!==serial||switchWindowPending>=0||!Number.isInteger(choice)||choice<0)return false;
            switchWindowPending=choice;return true;}});
        Object.defineProperty(window, 'civ2SwitchCityWindow', {configurable:true,get:()=>switchCityWindow});
    }
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchResult', {configurable: true, get: () => switchResult});
    // The switch edition's music switch: the game's music heard or not
    // (its gain at 0), kept between visits; the game plays on regardless,
    // so turning it back on is heard at once
    let musicOn = getSetting('music') !== 'off';
    const musicLevel = () => (musicOn || !switchEnabled ? music.volume : 0);
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchMusic', {
            configurable: true, value: Object.freeze({
                get on() { return musicOn; },
                set(on) {
                    musicOn = !!on;
                    setSetting('music', musicOn ? 'on' : 'off');
                    if (music.gain)
                        music.gain.gain.value = musicLevel();
                    return musicOn;
                }
            })
        });
        Object.defineProperty(window, 'civ2SwitchEmpire', {configurable:true,get:()=>switchEmpire});
    if (switchEnabled)
        Object.defineProperty(window, 'civ2SwitchCommand', {
            configurable: true, value: (generation, command, cityId) => {
                const s = switchSnapshot;
                if (!s || s.generation !== generation || switchPending ||
                    dialogOpen || switchDialogs.length || switchWindow || document.querySelector('dialog[open]') ||
                    !Number.isInteger(command)) return false;
                const u = s.unit;
                const phase = s.phase === 'unit-input' ? 1 : s.phase === 'player-input' ? 2 : 0;
                if (command>=5000000 && command<5100000) {
                    // (the city window: open one of the player's cities, or act in the open one)
                    const action=Math.floor((command-5000000)/10000),arg=(command-5000000)%10000;
                    if(!phase)return false;
                    if(action===0){if(!switchCities.some(c=>c.slot===arg&&(cityId===undefined||c.id===cityId)))return false;}
                    else if(switchCityWindow.slot<0||action>6)return false;
                } else if (command>=2000000 && command<4000000) {
                    // (a map target: a known tile in view, for the active unit)
                    const rest=command%1000000,x=rest%4096,y=Math.floor(rest/4096);
                    if(phase!==1||!switchTargets.tiles.some(t=>t.x===x&&t.y===y&&t.terrain>=0))return false;
                } else if (command>=100000) {
                    // (a menu item: offered, enabled; Orders for the active unit only)
                    const item=switchMenu.find(i=>i.command===command-100000);
                    if(!phase||!item||!item.enabled||(item.menu===4&&phase!==1))return false;
                } else if (command>=1000) {
                    if (!phase) return false;
                    if(command>=70000) { if(!switchResearch.some(a=>a.advance===command-70000 && !a.current))return false; }
                    else {const city=Math.floor((command-1000)/256),item=(command-1000)%256-100;
                        if(!switchCities.some(c=>c.slot===city&&c.id===cityId)||!switchProduction.some(p=>p.city===city&&p.item===item))return false;
                    }
                } else if (command===14 || command===15) { if(!phase)return false; }
                // (a throne room improvement earned, a spaceship, the city view, the ends of the game, a film: on a test page only)
                else if (command>=26 && command<=31) { if(!phase||!/[?&]switchtest=1\b/.test(location.search))return false; }
                else if (command>=16 && command<=24) { if(phase!==1)return false; }
                else if (phase === 1 ? command < 1 || (command > 11 && command !== 13) || (command === 13 && !switchFound) : phase !== 2 || command !== 12) return false;
                switchPending = {phase,turn:s.turn,slot:u?.slot??-1,id:u?.id??0,x:u?.x??-1,y:u?.y??-1,command,cityId};
                return true;
            }
        });
    const host = {
        host_switch_view: (x, y, w, h) => {
            mapView = w > 0 && h > 0 ? Object.freeze({x, y, w, h}) : null;
            if (cropped) {
                fit();
                // (the map given the area's shape: the desktop resized once
                // the map's place is known, the game laying it out again)
                const want = follows && !small && switchDesktopFor(...area(), screenW, screenH, mapView);
                if (want)
                    push(EV.RESIZE, 0, want[0], want[1]);
            }
        },
        host_switch_focus: (x,y)=>{if(switchEnabled)switchFocus=Object.freeze({x,y});},
        host_switch_map: (width,height,flat)=>{if(switchEnabled)switchMap=Object.freeze({width,height,flat:!!flat});},
        host_switch_moved: (id,x,y)=>{if(switchEnabled)switchMoved=Object.freeze({serial:++moveSerial,id,x,y});},
        host_switch_production: (city,item,name,cost,retained) => {if(switchEnabled)switchProduction.push(Object.freeze({city,item,name:cstr(name),cost,retained}));},
        host_switch_research: (advance,name,current,progress,cost) => {if(switchEnabled)switchResearch.push(Object.freeze({advance,name:cstr(name),current:!!current,progress,cost}));},
        host_switch_health: (name,hp,maxHp,moves) => {if(switchEnabled)switchHealth=Object.freeze({name:cstr(name),hp,maxHp,moves});},
        host_switch_turn: (turn,human) => {if(switchEnabled)switchTurn=Object.freeze({turn,human:!!human});},
        host_switch_battle: (attacking,won,name,x,y) => {
            if(!switchEnabled)return;
            switchBattles.push(Object.freeze({serial:++battleSerial,attacking:!!attacking,won:!!won,name:cstr(name),x,y}));
            if(switchBattles.length>20)switchBattles.shift();
        },
        host_switch_dialog_begin: title=>{
            if(!switchEnabled)return 0;
            // (a note shown just before, e.g. the advisor's advice: offered with this decision)
            const note=switchNote;switchNote=null;
            switchDialogs.push({id:++switchDialogSerial,title:cstr(title),text:[],choices:[],edits:[],values:null,pending:-1,note});switchPending=null;return 1;
        },
        host_switch_note_begin: (title) => {
            if (!switchEnabled)
                return 0;
            switchNote = {title: cstr(title), text: []};
            return 1;
        },
        host_switch_note_line: (ptr) => {
            if (switchNote)
                switchNote.text.push(cstr(ptr));
        },
        host_switch_dialog_text: ptr=>{const d=switchDialogs.at(-1);if(d)d.text.push(cstr(ptr));},
        host_switch_dialog_choice: (index,ptr)=>{const d=switchDialogs.at(-1);if(d)d.choices.push(Object.freeze({index,label:cstr(ptr)}));},
        // (a checkbox's state: the choice replaced, its label kept)
        host_switch_dialog_check: (index,checked)=>{const d=switchDialogs.at(-1);if(!d)return;
            const i=d.choices.findIndex(c=>c.index===index);if(i>=0)d.choices[i]=Object.freeze({...d.choices[i],checked:!!checked});},
        host_switch_dialog_edit: (field,label,initial,maxLength)=>{const d=switchDialogs.at(-1);
            if(d)d.edits.push(Object.freeze({field,label:cstr(label),initial:cstr(initial),maxLength:maxLength>0?maxLength:255}));},
        // (the field's text as the panel gave it; -1: the field left as it was)
        host_switch_dialog_edit_value: (field,buf,size)=>{const d=switchDialogs.at(-1),v=d?.values?.[field];
            const typed=typedText(v,d?.edits.find(e=>e.field===field)?.initial);
            if(typed===null||size<=0)return -1;
            const bytes=new TextEncoder().encode(typed).subarray(0,size-1);
            const m=new Uint8Array(memory.buffer);m.set(bytes,buf);m[buf+bytes.length]=0;return bytes.length;},
        host_switch_leader: name=>{if(switchEnabled)switchLeader=cstr(name);},
        host_switch_dialog_poll: ()=>{const d=switchDialogs.at(-1);if(!d)return -1;const p=d.pending;d.pending=-1;return p;},
        host_switch_dialog_end: ()=>{switchDialogs.pop();},
        // (where it is on the game's screen, the part off it left out)
        host_switch_window_place: (x, y, w, h) => {
            const l = Math.max(0, x), t = Math.max(0, y), r = Math.min(screenW, x + w), b = Math.min(screenH, y + h);
            if (switchWindowBuild && r - l > 40 && b - t > 40) switchWindowBuild.place = Object.freeze({x: l, y: t, w: r - l, h: b - t});
        },
        host_switch_enabled: () => (switchEnabled ? 1 : 0),
        host_switch_window_begin: (kind, report) => {
            if (!switchEnabled) return;
            switchWindowBuild = kind ? {kind, report, texts: [], controls: [], rates: null} : null;
            if (!kind) switchWindowPending = -1;
        },
        host_switch_window_text: (x, y, text) => {
            if (switchWindowBuild && switchWindowBuild.texts.length < 2000) switchWindowBuild.texts.push(Object.freeze({x, y, text: cstr(text)}));
        },
        host_switch_window_button: (index, kind, label, enabled, pos, lo, hi) => {
            if (switchWindowBuild) switchWindowBuild.controls.push(Object.freeze({index, kind, label: cstr(label), enabled: !!enabled, pos, lo, hi}));
        },
        host_switch_window_rates: (tax, science, lux, max, locks, totalTax, totalScience, upkeep) => {
            if (switchWindowBuild) switchWindowBuild.rates = Object.freeze({tax, science, lux, max,
                locks: [!!(locks & 1), !!(locks & 2), !!(locks & 4)], totalTax, totalScience, upkeep});
        },
        host_switch_window_end: () => {
            if (!switchEnabled) return;
            const w = switchWindowBuild;
            switchWindow = w ? Object.freeze({...w, serial: ++switchWindowSerial, texts: Object.freeze(w.texts), controls: Object.freeze(w.controls)}) : null;
            switchWindowBuild = null;
            const place = switchWindow && switchWindow.place;
            if (String(place && Object.values(place)) !== String(windowView && Object.values(windowView))) {
                windowView = place || null;
                if (cropped) fit();
            }
        },
        host_switch_window_poll: () => { const p = switchWindowPending; switchWindowPending = -1; return p; },
        host_switch_empire: (name,government,year,gold,cityCount,population,unitsCount,military,attack,defense,tax,science,trade,taxRate,scienceRate,advancesCount,damagedUnits)=>{
            if(switchEnabled)switchEmpire=Object.freeze({name:cstr(name),government:cstr(government),year,gold,cityCount,population,unitsCount,military,attack,defense,tax,science,trade,taxRate,scienceRate,advancesCount,damagedUnits:Number.isInteger(damagedUnits)?damagedUnits:null});
        },
        host_switch_city_window: (slot, happy, unhappy, angry, specialists, foodSurplus, shields, waste, support, sold, disorder) => {
            if (!switchEnabled) return;
            switchCityBuild = slot < 0 ? null : {slot, happy, unhappy, angry, specialists, foodSurplus, shields, waste, support,
                sold: !!sold, disorder: !!disorder, tiles: [], specialistTypes: [], buildings: [], wonders: [], supported: [], present: []};
        },
        host_switch_city_tile: (index, x, y, terrain, worked, blocked, food, shields, trade) => {
            if (switchCityBuild) switchCityBuild.tiles.push(Object.freeze({index, x, y, terrain, worked: !!worked, blocked: !!blocked, food, shields, trade}));
        },
        host_switch_city_item: (kind, id, name, a, b, c) => {
            const w = switchCityBuild;
            if (!w) return;
            if (kind === 0) w.specialistTypes.push(a);
            else if (kind === 1 || kind === 2) (kind === 1 ? w.buildings : w.wonders).push(Object.freeze({id, name: cstr(name), value: a}));
            else if (kind === 3 || kind === 4) (kind === 3 ? w.supported : w.present).push(Object.freeze({id, name: cstr(name), orders: a, veteran: !!b, health: c}));
        },
        host_switch_city_window_end: () => {
            if (!switchEnabled) return;
            const w = switchCityBuild;
            switchCityWindow = w ? Object.freeze({...w, tiles: Object.freeze(w.tiles), specialistTypes: Object.freeze(w.specialistTypes),
                buildings: Object.freeze(w.buildings), wonders: Object.freeze(w.wonders), supported: Object.freeze(w.supported),
                present: Object.freeze(w.present)}) : closedCity;
            switchCityBuild = null;
        },
        host_switch_targets_begin: (paradropRange, domain) => { if (switchEnabled) switchTargetsBuild = {paradropRange, domain, tiles: []}; },
        host_switch_target: (x, y, terrain, river, improvements, sx, sy, sw, sh, city, unit, unitOwner) => {
            if (switchTargetsBuild)
                switchTargetsBuild.tiles.push(Object.freeze({x, y, terrain, river: !!river, improvements,
                    box: Object.freeze([sx, sy, sw, sh]), city: cstr(city), unit: cstr(unit), unitOwner}));
        },
        host_switch_targets_end: () => {
            if (switchTargetsBuild)
                switchTargets = Object.freeze({...switchTargetsBuild, tiles: Object.freeze(switchTargetsBuild.tiles)});
            switchTargetsBuild = null;
        },
        host_switch_menu_begin: () => { if (switchEnabled) switchMenuBuild = []; },
        host_switch_menu_item: (menu, cmd, text, flags) => {
            if (switchMenuBuild)
                switchMenuBuild.push(Object.freeze({menu, command: cmd, label: menuLabel(cstr(text)), enabled: !(flags & 1), checked: !!(flags & 4)}));
        },
        host_switch_menu_end: () => {
            if (switchMenuBuild)
                switchMenu = Object.freeze(switchMenuBuild);
            switchMenuBuild = null;
        },
        host_switch_found: available => { if (switchEnabled) switchFound = !!available; },
        host_switch_city: (slot,id,name,x,y,size,food,shields,trade,science,tax,building,disorder) => {
            if (switchEnabled) switchCities.push(Object.freeze({slot,id,name:cstr(name),x,y,size,food,shields,trade,science,tax,building,disorder:Number.isInteger(disorder)?!!disorder:null}));
        },
        host_switch_command: (phase,turn,slot,id,x,y) => {
            const request = switchPending;
            switchPending = null;
            const taken = !(request?.command>=1000 && request.command<70000 && !switchCities.some(c=>c.slot===Math.floor((request.command-1000)/256)&&c.id===request.cityId)) &&
                switchEnabled && !dialogOpen && matchesSwitchCommand(request,phase,turn,slot,id,x,y);
            // (an order the game can no longer take: refused, said so)
            if (request && !taken)
                publishResult(request.command, 0, 3);
            return taken ? request.command : 0;
        },
        host_switch_result: (command, done, reason) => {
            if (switchEnabled)
                publishResult(command, done, reason);
        },
        host_switch_tile: (x,y,terrain,river) => {
            if (switchEnabled) switchTiles.push(Object.freeze({x,y,terrain,river:!!river}));
        },
        host_switch_state: (phase, turn, slot, id, type, x, y, owner, movesUsed, orders) => {
            if (!switchEnabled) return;
            switchTiles = [];
            switchFocus = null;
            switchMap = Object.freeze({width:0,height:0,flat:true});
            switchCities = []; switchFound = false; switchEmpire = null;
            switchProduction = []; switchResearch = []; switchHealth = null;
            switchSnapshot = makeSwitchSnapshot(++switchGeneration, phase, turn, slot, id, type, x, y, owner, movesUsed, orders);
        },
        host_init: () => 1,
        host_quit: () => {},
        host_base_path: (buf, size) => {
            if (size)
                new Uint8Array(memory.buffer)[buf] = 0;
            return 0;
        },
        host_open_window: (w, h) => {
            setDesktop(w, h);
            return 1;
        },
        host_open_maximized_window: (pw, ph, scale) => {
            if (scale < 1 && smallScreen(...area())) {
                const [w, h, k] = smallDesktop(...area(), dpr());
                small = k;
                setDesktop(w, h);
                follows = true;
                dv().setInt32(pw, screenW, true);
                dv().setInt32(ph, screenH, true);
                return k;
            }
            let [cw, ch] = viewport();
            if (cw < 640 || ch < 480) {
                cw = 1024;
                ch = 768;
            }
            const k = desktopScale(cw, ch, scale);
            setDesktop(Math.floor(cw / k), Math.floor(ch / k));
            follows = true;
            dv().setInt32(pw, screenW, true);
            dv().setInt32(ph, screenH, true);
            return k;
        },
        host_open_native_window: () => 0,
        host_display_size: (pw, ph) => {
            dv().setInt32(pw, Math.floor(screen.width * dpr()), true);
            dv().setInt32(ph, Math.floor(screen.height * dpr()), true);
            return 1;
        },
        // (full screen: the page's own, not Alt+Enter's)
        host_full_screen: () => -1,
        host_usable_size: (pw, ph) => {
            const [w, h] = viewport();
            dv().setInt32(pw, w, true);
            dv().setInt32(ph, h, true);
            return 1;
        },
        host_menu_begin: () => {},
        host_menu_add: () => {},
        host_menu_end: () => {},
        // HD graphics (docs/HD-GRAPHICS.md): the frame density times the
        // desktop's size each way, on a canvas of that size shown where the
        // desktop is (at the device's pixels where the density is the
        // desktop's scale: Auto)
        host_present_hd: (pixels, stride, d, top, bottom) => {
            const t = performance.now();
            if (d !== density || canvas.width !== screenW * d || canvas.height !== screenH * d)
                setDensity(d);
            if (stale) {
                top = 0;
                bottom = canvas.height;
            }
            present(pixels, stride, canvas.width, canvas.height, top, bottom);
            stale = false;
            if (opts.stats) {
                // (hdRows: the rows put on the canvas, those that changed)
                opts.stats.hdRows = (opts.stats.hdRows || 0) + Math.max(0, bottom - top);
                opts.stats.hdFrames = (opts.stats.hdFrames || 0) + 1;
                opts.stats.hdMs = (opts.stats.hdMs || 0) + performance.now() - t;
            }
        },
        host_present: (pixels, stride) => {
            if (density !== 1)
                setDensity(1);
            present(pixels, stride, screenW, screenH);
            stale = true;
        },
        host_resize_desktop: (w, h) => {
            if (w !== screenW || h !== screenH)
                setDesktop(w, h);
        },
        host_minimize: () => {},
        host_time_us: () => BigInt(Math.round(performance.now() * 1000)),
        host_cursor_system: (kind) => cursorSlot({css: SYSTEM_CURSORS[kind] || 'default'}),
        host_cursor_image: (argb, w, h, x, y) => {
            const rgba = new Uint8ClampedArray(w * h * 4);
            const src = new Uint32Array(memory.buffer, argb, w * h), dst = new Uint32Array(rgba.buffer);
            for (let i = 0; i < w * h; i++) {
                const p = src[i];
                dst[i] = (p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
            }
            return cursorSlot({id: ++cursorIds, rgba, w, h, x, y});
        },
        host_cursor_set: (c) => {
            if (cursors[c]) {
                cursorNow = c;
                applyCursor();
            }
        },
        host_cursor_free: (c) => {
            if (c > 0 && cursors[c]) {
                cursors[c] = undefined;
                if (cursorNow === c)
                    cursorNow = 0;
            }
        },
        host_cursor_show: (show) => {
            cursorShown = !!show;
            applyCursor();
        },
        host_audio_init: () => {
            try {
                audio = audio || new AudioContext();
                return 1;
            } catch (e) {
                return 0;
            }
        },
        host_audio_open: (freq, ch, bits) => {
            if (!audio)
                return 0;
            return devices.push({freq, ch, bits, sources: new Set(), end: 0, silentEnd: 0}) - 1;
        },
        host_audio_queue: (dev, data, len) => {
            const d = devices[dev];
            if (!d)
                return;
            const bps = d.bits === 8 ? 1 : 2, frames = Math.floor(len / (bps * d.ch));
            if (!frames)
                return;
            // Without a running context (the browser's autoplay policy: none
            // until the page is first clicked or typed at) the sound is not
            // heard but takes its time all the same: were it done at once, a
            // looping sound (the main menu's theme, with no opening video to
            // click away first) would be queued again and again for ever and
            // the game never get on
            if (!audioOk()) {
                const now = performance.now() / 1000;
                d.silentEnd = Math.max(now, d.silentEnd) + frames / d.freq;
                return;
            }
            const buf = audio.createBuffer(d.ch, frames, d.freq);
            const bytes = new Uint8Array(memory.buffer, data, frames * bps * d.ch);
            const words = bps === 2 ? new Int16Array(bytes.slice().buffer) : null;
            for (let c = 0; c < d.ch; c++) {
                const out = buf.getChannelData(c);
                for (let i = 0; i < frames; i++)
                    out[i] = bps === 2 ? words[i * d.ch + c] / 32768 : (bytes[i * d.ch + c] - 128) / 128;
            }
            const src = audio.createBufferSource();
            src.buffer = buf;
            src.connect(audio.destination);
            const at = Math.max(audio.currentTime, d.end);
            src.start(at);
            d.end = at + buf.duration;
            d.sources.add(src);
            src.onended = () => d.sources.delete(src);
        },
        host_audio_queued: (dev) => {
            const d = devices[dev];
            if (!d)
                return 0;
            const left = Math.max(d.silentEnd - performance.now() / 1000, audioOk() ? d.end - audio.currentTime : 0);
            return left > 0 ? Math.ceil(left * d.freq) * d.ch * (d.bits === 8 ? 1 : 2) : 0;
        },
        host_audio_clear: (dev) => {
            const d = devices[dev];
            if (!d)
                return;
            for (const s of d.sources)
                try { s.stop(); } catch (e) { /* not started */ }
            d.sources.clear();
            d.end = 0;
            d.silentEnd = 0;
        },
        host_audio_close: (dev) => {
            host.host_audio_clear(dev);
            devices[dev] = null;
        },
        host_music_play: (file, len) => {
            host.host_music_stop();
            if (!audio)
                return 0;
            const token = ++music.token;
            const bytes = new Uint8Array(memory.buffer, file, len).slice();
            music.playing = true;
            audio.decodeAudioData(bytes.buffer).then((buf) => {
                if (token !== music.token)
                    return;
                const src = audio.createBufferSource();
                src.buffer = buf;
                if (!music.gain) {
                    music.gain = audio.createGain();
                    music.gain.gain.value = musicLevel();
                    music.gain.connect(audio.destination);
                }
                src.connect(music.gain);
                src.onended = () => {
                    if (token === music.token)
                        music.playing = false;
                };
                src.start();
                music.source = src;
            }, () => {
                if (token === music.token)
                    music.playing = false;
            });
            return 1;
        },
        host_music_stop: () => {
            music.token++;
            music.playing = false;
            if (music.source)
                try { music.source.stop(); } catch (e) { /* not started */ }
            music.source = null;
        },
        host_music_playing: () => (music.playing ? 1 : 0),
        host_music_volume: (perMille) => {
            music.volume = Math.min(Math.max(perMille, 0), 1000) / 1000;
            if (music.gain)
                music.gain.gain.value = musicLevel();
        },
        // network play: through a relay (net.js); without one, none
        host_net_local_addr: (buf, size) => {
            if (size <= 0)
                return 0;
            const b = new TextEncoder().encode(net.localAddr()).subarray(0, size - 1);
            const m = new Uint8Array(memory.buffer);
            m.set(b, buf);
            m[buf + b.length] = 0;
            return b.length;
        },
        host_net_udp_open: (port) => net.udpOpen(port),
        host_net_udp_send: (h, ip, port, p, n) => net.udpSend(h, n),
        host_net_udp_recv: () => -1,
        host_net_tcp_open: (port) => net.tcpOpen(port),
        host_net_tcp_listen: (h) => net.tcpListen(h),
        host_net_tcp_accept: (h, ipOut) => {
            const r = net.tcpAccept(h);
            if (r === -1)
                return -1;
            if (ipOut)
                dv().setUint32(ipOut, r[1], true);
            return r[0];
        },
        host_net_tcp_connect: (h, ip, port) => net.tcpConnect(h, ip >>> 0, port),
        host_net_tcp_state: (h) => net.tcpState(h),
        host_net_tcp_send: (h, p, n) => net.tcpSend(h, new Uint8Array(memory.buffer, p, n)),
        host_net_tcp_recv: (h, p, n) => {
            const r = net.tcpRecv(h, n);
            if (typeof r === 'number')
                return r;
            new Uint8Array(memory.buffer).set(r, p);
            return r.length;
        },
        host_net_close: (h) => net.close(h),
    };

    // -- the imports that may block: a promise unwinds the module's stack,
    //    its value is what the import returns once the stack is wound back
    let lastYield = performance.now();
    let pending = null, resumeValue = 0, dialogOpen = false;
    // (a message to itself: the page's turn at once, where setTimeout would
    // wait 4 ms once timeouts nest, as these do)
    const channel = new MessageChannel(), soonQueue = [];
    channel.port1.onmessage = () => soonQueue.shift()();
    const yieldNow = () => new Promise((resolve) => {
        soonQueue.push(resolve);
        channel.port2.postMessage(0);
    });
    const sleepMs = async (ms) => {
        if (ms > 4)
            return new Promise((resolve) => setTimeout(resolve, ms));
        const end = performance.now() + ms;
        do
            await yieldNow();
        while (performance.now() < end);
    };
    const blocking = {
        host_poll_event: (out) => {
            if (queue.length)
                return take(out);
            if (performance.now() - lastYield < YIELD_MS)
                return 0;
            return yieldNow().then(() => () => (queue.length ? take(out) : 0));
        },
        host_wait_event: (out, timeout) => {
            if (queue.length)
                return take(out);
            if (timeout === 0)
                return blocking.host_poll_event(out);
            return new Promise((resolve) => {
                const t = timeout > 0 ? setTimeout(() => {
                    waiter = null;
                    resolve();
                }, timeout) : 0;
                waiter = () => {
                    clearTimeout(t);
                    waiter = null;
                    resolve();
                };
            }).then(() => () => (queue.length ? take(out) : 0));
        },
        host_delay_ms: (ms) => sleepMs(ms).then(() => () => 0),
        // The restart the Settings dialog offers (its choices that
        // need one): the page loaded again (opts.restart, main.js); 2 says
        // so, and the game waits for it
        host_restart: (now) => (now ? opts.restart().then(() => new Promise(() => {})) : 2),
        // The original's files the game lacks, for its Classic graphics: the
        // set-up page's choice (opts.addOriginal, main.js), the game waiting
        // for it; 1 added, 0 not, -1 not here
        host_add_original: () => (opts.addOriginal ? opts.addOriginal().then((r) => () => r) : -1),
        // A lazy file (the game's movies and music: wasi.js, putLazy) read
        // from the store before the game opens it; 1, 0 no such file
        host_file_ready: (path) => {
            const p = fs.ready(cstr(path));
            return p.then((r) => () => r, (e) => {
                console.warn('OpenCiv2: ' + cstr(path) + ': ' + e);
                return () => 0;
            });
        },
        host_message_box: (icon, title, text, n, labels, ids, enter, escape) => {
            const l = [], id = [];
            for (let i = 0; i < Math.min(n, 8); i++) {
                l.push(cstr(dv().getUint32(labels + 4 * i, true)));
                id.push(dv().getInt32(ids + 4 * i, true));
            }
            dialogOpen = true;
            return opts.messageBox(icon, cstr(title), cstr(text), l, id, enter, escape).then((r) => () => {
                dialogOpen = false;
                return r;
            });
        },
    };
    for (const [name, fn] of Object.entries(blocking)) {
        host[name] = (...args) => {
            if (exports.asyncify_get_state() === 2) {      // winding back: the waited-for result
                exports.asyncify_stop_rewind();
                return resumeValue();
            }
            const r = fn(...args);
            if (!(r instanceof Promise))
                return r;
            const v = dv();
            v.setUint32(asyncData, asyncData + 8, true);
            v.setUint32(asyncData + 4, asyncData + ASYNC_SIZE, true);
            exports.asyncify_start_unwind(asyncData);
            pending = r;
            return 0;
        };
    }

    const wasi = makeWasi(fs, opts.args, opts.env, () => memory);
    const imports = {host, wasi_snapshot_preview1: wasi};
    const wasm = await opts.wasm;
    const {instance} = wasm instanceof WebAssembly.Module ? {instance: await WebAssembly.instantiate(wasm, imports)}
        : wasm instanceof Response
        ? await WebAssembly.instantiateStreaming(wasm.clone(), imports).catch(
            async () => WebAssembly.instantiate(await wasm.arrayBuffer(), imports))
        : await WebAssembly.instantiate(wasm, imports);
    exports = instance.exports;
    memory = exports.memory;
    asyncData = exports.malloc(ASYNC_SIZE);
    if (!asyncData)
        throw new Error('no memory for the module');

    // -- the run: _start, and again after each wait, until the game exits
    let code = 0;
    const stats = opts.stats || {};
    stats.busyMs = 0;           // time in the game's code
    stats.resumes = 0;          // its stack wound back after a wait
    for (;;) {
        const t = performance.now();
        try {
            exports._start();
        } catch (e) {
            if (e instanceof ExitStatus) {
                code = e.code;
                break;
            }
            throw e;
        } finally {
            stats.busyMs += performance.now() - t;
        }
        if (exports.asyncify_get_state() !== 1)
            break;              // returned from main
        exports.asyncify_stop_unwind();
        stats.resumes++;
        resumeValue = await pending;
        lastYield = performance.now();
        exports.asyncify_start_rewind(asyncData);
    }
    host.host_music_stop();
    return code;
}
