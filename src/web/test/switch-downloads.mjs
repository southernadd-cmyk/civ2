// The switch edition on a site whose files do not all come at once
// (src/web/download.js): every file refused the first time it is asked for
// (429, as GitHub Pages answers when it is busy), and the game starts all
// the same; a file a start cannot do without refused until the player tries
// again, and the panel says so in words for a player, its Try again chosen
// with Space and Enter only.  (CIV2_WEB: the site; CHROME: the browser.)
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync, writeFileSync} from 'node:fs';
import {ROOT, serve, browser, tmpDir} from './cdp.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = join(ROOT, 'run', 'web-switch');
mkdirSync(out, {recursive: true});
let refuse = () => 0;
const asked = new Map();
const server = await serve((path) => {
    const n = (asked.get(path) || 0) + 1;
    asked.set(path, n);
    // (the page and its modules are the browser's to fetch)
    return /\/$|\.(html|js|svg)$/.test(path) ? 0 : refuse(path, n);
});
const url = 'http://127.0.0.1:' + server.address().port + '/?switch=1&switchtest=1';
const work = tmpDir();
let b;
try {
    b = await browser(join(work.path, 'profile'), [1280, 800], new URL(url).origin, true);
    const {send} = b;
    const evaluate = async (expression) => {
        const r = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
        if (r.exceptionDetails)
            throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
    };
    const PANEL = `(()=>{const q=s=>document.querySelector(s);return {heading:q('#sw-heading')?.textContent,detail:q('#sw-detail')?.textContent,
        labels:[...document.querySelectorAll('#switch-choices button')].map(b=>b.textContent),focus:q('#switch-choices .switch-focus')?.textContent||'',
        off:[...document.querySelectorAll('#switch-choices button')].filter(b=>b.getBoundingClientRect().bottom>Math.min(innerHeight,q('#switch-panel').getBoundingClientRect().bottom)+1).map(b=>b.textContent),
        cut:!q('#sw-detail')?.clientHeight||q('#sw-detail')?.scrollHeight>q('#sw-detail')?.clientHeight+1}})()`;
    const shows = async (pattern, ms = 45000) => {
        let p;
        for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
            p = await evaluate(PANEL).catch(() => null);
            if (p?.labels.some((l) => pattern.test(l)))
                return p;
        }
        writeFileSync(join(out, 'downloads-timeout.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
        throw Error('Not shown: ' + pattern + ' in ' + JSON.stringify(p));
    };
    const press = async (code) => {
        for (const type of ['keyDown', 'keyUp'])
            await send('Input.dispatchKeyEvent', {type, code, key: code === 'Space' ? ' ' : 'Enter', windowsVirtualKeyCode: code === 'Space' ? 32 : 13});
        await sleep(120);
    };
    const choose = async (pattern) => {
        await shows(pattern);
        for (let i = 0; i < 12; i++) {
            if (pattern.test((await evaluate(PANEL)).focus))
                return press('Enter');
            await press('Space');
        }
        throw Error('Not reached: ' + pattern);
    };
    const visit = async (what, rule) => {
        console.log(what);
        asked.clear();
        refuse = rule;
        await send('Page.navigate', {url});
        await choose(/^Enter game/);
    };
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', {source: `localStorage.setItem('narbe-scan-settings','{"autoScan":false}');localStorage.setItem('narbe-voice-settings','{"ttsEnabled":false}')`});

    const missing = [];
    await visit('every file refused once', (path, n) => (n === 1 ? 429 : 0));
    await shows(/^Start a New Game/);
    assert.ok(asked.get('/hd/index.json') >= 2 && asked.get('/civ2.wasm') >= 2, 'nothing was refused');
    for (const [path, n] of asked)
        if (n === 1 && !/\/$|\.(html|js|svg)$/.test(path))
            missing.push(path);
    // (what the background was still fetching at that moment aside)
    console.log('started; asked for once so far:', missing.length, 'of', asked.size);

    for (const file of ['/hd/index.json', '/civ2.wasm', '/data/text/index.json']) {
        let down = true;
        await visit(file + ' refused until tried again', (path) => (down && path === file ? 503 : 0));
        const p = await shows(/^Try again$/);
        console.log(' ', p.heading, '|', p.detail, '|', JSON.stringify(p.labels));
        assert.match(p.detail, /could not be downloaded.*Try again/);
        for (const [width, height] of [[1280, 800], [360, 640], [390, 844], [800, 400]]) {
            await send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false});
            await sleep(400);
            const seen = await evaluate(PANEL), size = width + 'x' + height;
            writeFileSync(join(out, 'downloads-failed-' + size + '.png'), Buffer.from((await send('Page.captureScreenshot', {format: 'png'})).data, 'base64'));
            assert.ok(!seen.cut, 'the message is cut off at ' + size);
            assert.deepEqual(seen.off, [], 'choices off the panel at ' + size);
        }
        await send('Emulation.clearDeviceMetricsOverride');
        down = false;
        await choose(/^Try again$/);
        await shows(/^Start a New Game/);
        console.log('  started after Try again');
    }
    console.log('Downloads that fail: ok');
} finally {
    await b?.close?.();
    server.close();
    work.remove();
}
process.exit(0);
