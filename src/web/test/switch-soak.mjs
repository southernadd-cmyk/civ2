// Phase 8 (docs/SWITCH-IMPLEMENTATION-PLAN.md): the switch edition played for
// many turns with Space and Enter only, by a seeded player that wanders
// through every menu, every screen it meets checked:
//   - a choice to make, and a way out
//   - no blank, unnamed or repeated choice
//   - everything on the page, nothing cut off
//   - what is spoken is what is highlighted (when speech is on)
//   - the game goes on: no screen the player cannot leave, no page error
//
//   node src/web/test/switch-soak.mjs [--seconds=60] [--turns=0] [--seed=1]
//        [--size=1280x800] [--auto] [--speech] [--iframe] [--name=NAME]
//
// (--turns: stop after so many turns; a run that ends its time with fewer
// than --min-turns fails. One browser each: several can run side by side.)
import {join} from 'node:path';
import {mkdirSync, writeFileSync} from 'node:fs';
import {ROOT, serve, browser, tmpDir} from './cdp.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
}));
const seconds = +(args.seconds ?? 60), maxTurns = +(args.turns ?? 0), minTurns = +(args['min-turns'] ?? 1);
const [width, height] = String(args.size ?? '1280x800').split('x').map(Number);
const name = String(args.name ?? [args.size ?? '1280x800', args.auto && 'auto', args.speech && 'speech', args.iframe && 'iframe', 's' + (args.seed ?? 1)].filter(Boolean).join('-'));
let seed = +(args.seed ?? 1) >>> 0;
const random = () => {   // (mulberry32)
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const any = (list) => list[Math.floor(random() * list.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = join(ROOT, 'run', 'web-switch');
mkdirSync(out, {recursive: true});
const log = (...a) => console.log('[' + name + ']', ...a);

// Never chosen by the wandering player: what leaves the game, replaces it,
// or changes the settings the run is about
const AVOID = /^(Exit switch mode|Exit game|Leave switch mode|Return to hub|Load |Accessibility settings|Tutorial and help|Interactive tutorial|Export|Import|Music: |Game options|Save or load|Save game|Read |Repeat |Menu…$|REVOLUTION|Retire|Quit|Disband|Confirm: Disband|Cancel$)/i;
const LEAVE = /^(Close|OK|Done|Continue|Finish|Back( |$)|Cancel$|No\b|Never ?mind|Exit)/i;
const SETUP = [
    [/OpenCiv2/i, /Start a New Game/i], [/Choose Size of World/i, /^Small/i], [/Difficulty/i, /Chieftain/i],
    [/Number of Rivals/i, /3 Civilizations/i], [/Barbarians/i, /Villages Only/i], [/Game Rules/i, /Standard Rules/i],
];

const server = await serve((path) => null), url = 'http://127.0.0.1:' + server.address().port + '/';
const work = tmpDir();
let b, failed = 0;
const problems = new Map();   // (what is wrong -> how often, and where first)
try {
    b = await browser(join(work.path, 'profile'), [width, height], url, true);
    const send = b.send;
    // (the page, or the game's frame inside the hub's page)
    const GAME = args.iframe ? 'document.getElementById("game-frame").contentWindow' : 'window';
    const evaluate = async (expression) => {
        const r = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
        if (r.exceptionDetails)
            throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
    };
    const SNAP = `(()=>{const w=${GAME},d=w.document,p=d.querySelector('#switch-panel');if(!p)return null;
      const bs=[...d.querySelectorAll('#switch-choices button')],r=p.getBoundingClientRect(),s=w.civ2SwitchState,g=w.civ2SwitchDialog,v=w.civ2SwitchWindow;
      return {labels:bs.map(b=>b.textContent),focus:bs.findIndex(b=>b.classList.contains('switch-focus')),
        heading:d.querySelector('#sw-heading')?.textContent,status:d.querySelector('#switch-status')?.textContent,
        phase:s?.phase,turn:s?.turn,unit:s?.unit?.id,canFound:!!w.civ2SwitchCanFound,cities:(w.civ2SwitchCities||[]).length,
        dialog:g?{id:g.id,title:g.title}:null,window:v?{kind:v.kind,report:v.report}:null,
        fit:d.documentElement.scrollWidth<=w.innerWidth&&d.documentElement.scrollHeight<=w.innerHeight&&r.left>=-1&&r.top>=-1&&r.right<=w.innerWidth+1&&r.bottom<=w.innerHeight+1,
        cut:bs.filter(b=>{const x=b.getBoundingClientRect();return x.height<20||x.bottom>r.bottom+1||x.right>r.right+1||b.scrollHeight>b.clientHeight+3||b.scrollWidth>b.clientWidth+3;}).map(b=>b.textContent).concat((()=>{
          // (a game message: all its text showing, and not a second time in the status line)
          const t=d.querySelector('#sw-detail'),q=d.querySelector('#switch-status');
          if(!d.documentElement.classList.contains('sw-message')||!t.textContent)return [];
          return [...(t.scrollHeight>t.clientHeight+1?['message text: '+t.textContent]:[]),...((q.querySelector('[aria-hidden]')||q).textContent.includes(t.textContent)?['message shown twice']:[])];})()),
        spoken:w.__spoken||[],errors:w.__swErrors||[]};})()`;
    const snap = () => evaluate(SNAP).catch(() => null);
    const shot = async (what) => {
        try {
            writeFileSync(join(out, 'soak-' + name + '-' + what + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
        } catch {}
    };
    const problem = async (what, s) => {
        const seen = problems.get(what);
        if (seen) {
            seen.count++;
            return;
        }
        problems.set(what, {count: 1});
        log('PROBLEM:', what, '| turn', s?.turn, '| screen', JSON.stringify(s?.heading), JSON.stringify(s?.labels));
        if (problems.size <= 8)
            await shot('problem-' + problems.size);
    };
    let presses = 0;
    const press = async (code) => {
        const key = code === 'Space' ? ' ' : 'Enter', vk = code === 'Space' ? 32 : 13;
        for (const type of ['keyDown', 'keyUp'])
            await send('Input.dispatchKeyEvent', {type, code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk});
        presses++;
    };

    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `
      try{localStorage.setItem('narbe-scan-settings',JSON.stringify({autoScan:${!!args.auto},scanSpeedIndex:0,waitForSpeech:false}));
      localStorage.setItem('narbe-voice-settings',JSON.stringify({ttsEnabled:${!!args.speech}}));}catch{}
      window.__swErrors=[];window.__spoken=[];
      addEventListener('error',e=>__swErrors.push(String(e.message)));
      addEventListener('unhandledrejection',e=>__swErrors.push(String(e.reason?.stack||e.reason)));
      if(window.speechSynthesis){const sp=speechSynthesis.speak.bind(speechSynthesis);
        speechSynthesis.speak=u=>{__spoken.push(u.text);if(__spoken.length>40)__spoken.shift();sp(u);};}`});
    const game = url + '?switch=1&switchtest=1';
    if (args.iframe) {
        // (a page as the hub's: the game in a frame filling it)
        await send('Page.navigate', {url});
        await sleep(1500);
        await evaluate('document.open();document.write(' + JSON.stringify('<!DOCTYPE html><html><body style="margin:0"><iframe id="game-frame" allow="autoplay" style="border:0;position:fixed;inset:0;width:100%;height:100%" src="' + game + '"></iframe></body></html>') + ');document.close()');
    } else
        await send('Page.navigate', {url: game});
    for (let i = 0; i < 300 && !(await snap())?.labels.length; i++)
        await sleep(100);
    if (args.iframe)
        await evaluate('document.getElementById("game-frame").focus()');

    // A choice reached by scanning, then selected; false when the screen
    // changed under the player (the game's own doing) before it was reached
    const same = (a, b) => b && a.heading === b.heading && JSON.stringify(a.labels) === JSON.stringify(b.labels);
    const choose = async (s, label) => {
        const at = s.labels.indexOf(label), most = args.auto ? 400 : s.labels.length + 3, path = [];
        for (let i = 0; i < most; i++) {
            const now = await snap();
            if (!same(s, now))
                return false;
            path.push(now.focus);
            if (now.focus === at) {
                for (const l of now.cut)
                    await problem('a choice cut off while highlighted: ' + l, now);
                if (args.speech && !args.auto) {
                    // (the voice is given each label as it is highlighted)
                    let heard = now;
                    for (let k = 0; k < 10 && !heard?.spoken.some((t) => t.includes(label)); k++) {
                        await sleep(50);
                        heard = await snap();
                    }
                    if (same(s, heard) && !heard.spoken.some((t) => t.includes(label)))
                        await problem('highlighted but not spoken', {...heard, heading: label});
                }
                await press('Enter');
                return true;
            }
            if (args.auto)
                await sleep(60);
            else {
                await press('Space');
                await sleep(70);   // (the hub's guard ignores presses under 50 ms apart: tremor)
            }
        }
        await problem('a choice scanning does not reach', {...s, labels: [label, path.join(' '), ...s.labels]});
        return false;
    };
    const check = async (s) => {
        const real = s.labels.filter((l) => l !== 'Menu…');
        const waiting = s.heading === 'Please wait';
        if (!real.length && !waiting)
            await problem('no choice on the screen: ' + s.heading, s);
        for (const l of s.labels)
            if (!l.trim() || /^Button \d+$|undefined|\bnull\b|NaN|%STRING|%NUMBER/.test(l))
                await problem('a choice with no proper name: ' + JSON.stringify(l), s);
        for (const l of new Set(s.labels.filter((l, i) => s.labels.indexOf(l) !== i)))
            await problem('the same choice twice: ' + l, s);
        if (!s.fit)
            await problem('the panel does not fit the page: ' + s.heading, s);
        for (const l of s.cut)
            await problem('a choice cut off: ' + l, s);
        for (const e of s.errors)
            await problem('page error: ' + e.slice(0, 300), s);
    };

    const start = Date.now();
    let first = null, playing = 0, ready = 0, lastChange = Date.now(), last = '', wander = 0, unitMoves = 0, lastUnit = '', turns = 0;
    const screens = new Map();
    while (true) {
        // (the time counts from the first turn: loading is not play)
        if (playing && Date.now() - playing > seconds * 1000)
            break;
        if (!playing && Date.now() - start > 240000)
            throw Error('No first turn in four minutes: ' + JSON.stringify(await snap()));
        const s = await snap();
        if (!s) {
            await sleep(100);
            continue;
        }
        const now = JSON.stringify([s.heading, s.labels, s.turn, s.unit, s.phase]);
        if (now !== last) {
            last = now;
            lastChange = Date.now();
        } else if (Date.now() - lastChange > (playing ? 60000 : 180000)) {
            await problem('stuck: nothing changes for a minute', s);
            await shot('stuck');
            break;
        }
        const real = s.labels.filter((l) => l !== 'Menu…');
        if (s.heading === 'Please wait' || !real.length) {
            // (a screen being replaced, or the game at work)
            if (Date.now() - lastChange > 3000)
                await check(s);
            await sleep(60);
            continue;
        }
        // (a screen is judged once it stays: the panel is drawn again within 100 ms)
        if (!same(s, (await sleep(40), await snap())))
            continue;
        await check(s);
        screens.set(s.heading, (screens.get(s.heading) || 0) + 1);
        if (!playing && (s.phase === 'unit-input' || s.phase === 'player-input') && !s.dialog) {
            playing = Date.now();
            first = s.turn;
            ready = presses;
            log('first turn after', Math.round((playing - start) / 1000) + ' s');
        }
        if (first !== null && s.turn !== undefined) {
            turns = Math.max(turns, s.turn - first);
            if (maxTurns && turns >= maxTurns)
                break;
        }
        let label = null;
        const has = (re) => real.find((l) => re.test(l));
        if (!playing) {
            const rule = s.dialog && SETUP.find(([t]) => t.test(s.dialog.title));
            label = (rule && has(rule[1])) || has(/^Enter game/) || has(/^(Continue|OK|Accept)/) || (rule && has(/^Next /)) ||
                any(real.filter((l) => !AVOID.test(l) && !/^(Next |Change |Custom|Random)/.test(l))) || has(/^Next /);
        } else {
            const u = s.turn + ':' + s.unit;
            if (u !== lastUnit) {
                lastUnit = u;
                unitMoves = wander = 0;
            }
            wander++;
            if (s.heading === 'Command council' && s.phase === 'unit-input') {
                unitMoves++;
                // (cities first; then this unit's orders, the empire now and then)
                label = s.canFound && random() < 0.7 ? 'Unit orders' :
                    unitMoves > 3 || random() < 0.3 ? 'End turn now' :
                    any(['Move or attack', 'Move or attack', 'Unit orders', 'Empire management', 'Empire management', 'Explore map — browse only']);
                wander = 0;
            } else if (s.canFound && has(/^Found city/) && random() < 0.8)
                label = has(/^Found city/);
            else if (has(/^End turn( now — .*)?$/) && random() < 0.9)
                label = has(/^End turn/);
            else if (wander > 9)   // (long enough in the menus: out again)
                label = has(LEAVE) || has(/^Next page/);
            if (!real.includes(label)) {
                const open = real.filter((l) => !AVOID.test(l));
                label = any(open.length ? open : real);
            }
        }
        if (label && await choose(s, label))
            await sleep(args.auto ? 40 : 60);
    }
    await shot('end');
    log('screens:', JSON.stringify(Object.fromEntries(screens)));
    log('played', turns, 'turns in', playing ? Math.round((Date.now() - playing) / 1000) + ' s,' : 'no time,', presses - ready, 'presses;',
        problems.size ? problems.size + ' problems' : 'no problems');
    if (turns < minTurns)
        await problem('only ' + turns + ' turns played, ' + minTurns + ' expected', await snap());
    for (const [what, {count}] of problems)
        log('FAILED:', what, '(' + count + ' times)');
    failed = problems.size;
} catch (e) {
    log('FAILED:', e.stack || e);
    failed = 1;
} finally {
    if (b)
        await b.close();
    server.close();
    work.remove();
}
process.exit(failed ? 1 : 0);
