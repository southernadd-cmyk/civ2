// The browser host's logic under node (no browser): keys, the wheel, the
// desktop's scale, pixels, the WASI file system, .zip reading and writing, the player's saves.
//   tools/toolchain/node/bin/node src/web/test/unit.mjs
import {download, DownloadError, readJson, none, WAITS, artRanges, readArtRange, readRangeManifest} from '../download.js';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {typedText, vkOf, Wheel, desktopScale, argbToRgba, smallScreen, smallDesktop, switchCrop, switchDesktopFor, makeSwitchSnapshot, matchesSwitchCommand} from '../host.js';
import {MemFS, makeWasi, normalize} from '../wasi.js';
import {unzip, unzipBlob, zip as makeZip, crc32} from '../zip.js';
import {savesKind, playerFiles, importPath, savesToImport} from '../saves.js';
import {deflateRawSync, inflateRawSync} from 'node:zlib';
import {iniGet, iniSet, hdWanted, hasOriginalPictures, ORIGINAL_PICTURES} from '../options.js';

import {hubProfile, recordName} from '../profile.js';

// A download tried again while its failure may pass, and no longer
{
    const real=globalThis.fetch;
    const run=async(...answers)=>{let asked=0;const waits=[];
        globalThis.fetch=async()=>{const a=answers[Math.min(asked++,answers.length-1)];if(a instanceof Error)throw a;return new Response(a.body??'[1]',{status:a.status??200,headers:a.headers});};
        const got=await download('x.json',readJson,{},async ms=>{waits.push(ms);}).catch(e=>e);return {got,asked,waits};};
    try{
        assert.deepEqual((await run({})).got,[1]);
        let r=await run({status:429},{});assert.deepEqual(r.got,[1]);assert.equal(r.asked,2);
        r=await run(new TypeError('Failed to fetch'),{status:503},{body:'[1'},{});assert.deepEqual(r.got,[1]);assert.equal(r.asked,4);
        r=await run({status:429});assert.ok(r.got instanceof DownloadError);assert.equal(r.got.status,429);assert.equal(r.asked,WAITS.length+1);assert.throws(()=>none(r.got),DownloadError);
        r=await run({status:404});assert.equal(r.asked,1);assert.deepEqual(none(r.got),[]);
        r=await run({status:429,headers:{'Retry-After':'8'}},{});assert.equal(r.waits[0],8000);
        r=await run({status:429,headers:{'Retry-After':'600'}},{});assert.equal(r.waits[0],10000);
    }finally{globalThis.fetch=real;}
}
// Start-art ranges never span an unwanted file or exceed the cap (a large
// singleton remains an individual fetch). Their offsets match the art index.
{
    const index=[['a',2],['b',3],['not-needed',4],['c',4],['d',3],['e',10],['f',1],['g',1]];
    const {groups,total}=artRanges(index,new Set(['a','b','c','d','e','f','g']),6);
    assert.equal(total,28);
    assert.deepEqual(groups.map(g=>[g.start,g.end,g.files.map(f=>f.path)]),[
        [0,5,['a','b']], [9,13,['c']], [13,16,['d']], [16,26,['e']], [26,28,['f','g']]
    ]);
    assert.deepEqual(groups[0].files,[{path:'a',start:0,size:2},{path:'b',start:2,size:3}]);
    const real=globalThis.fetch;
    const digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))]
        .map(b=>b.toString(16).padStart(2,'0')).join('');
    const data=new Uint8Array([1,2,3,4]), hash=await digest(data);
    const fingerprint=await digest(new TextEncoder().encode(JSON.stringify(index)));
    try {
        globalThis.fetch=async(url,opts)=>{
            assert.equal(url,'hd/art.bin');assert.equal(opts.headers.Range,'bytes=9-12');
            return new Response(data,{status:206,headers:{'Content-Range':'bytes 9-12/28'}});
        };
        assert.deepEqual(await readArtRange(9,13,28,hash),data);
        for(const [status,range,body] of [
            [200,null,[1,2,3,4]],
            [206,'bytes 9-12/99',[1,2,3,4]],
            [206,'bytes 8-11/28',[1,2,3,4]],
            [206,'bytes 9-12/28',[1,2]],
            [206,'bytes 9-12/28',[4,3,2,1]],
            [416,null,[]]
        ]){
            globalThis.fetch=async()=>new Response(new Uint8Array(body),{
                status,headers:range?{'Content-Range':range}:{}});
            assert.equal(await readArtRange(9,13,28,hash),null);
        }
        globalThis.fetch=async()=>{throw Error('offline');};
        assert.equal(await readArtRange(9,13,28,hash),null);
        assert.equal(await readArtRange(9,13,28,null),null);
        const valid={index:fingerprint,ranges:[[9,13,hash]]};
        globalThis.fetch=async()=>new Response(JSON.stringify(valid));
        assert.deepEqual(await readRangeManifest(index),new Map([['9:13',hash]]));
        for(const manifest of [{...valid,index:hash},{...valid,ranges:[[9,13,'invalid']]},
            {...valid,ranges:[[9,13,hash],[9,13,hash]]},null]){
            globalThis.fetch=async()=>new Response(JSON.stringify(manifest));
            assert.equal(await readRangeManifest(index),null);
        }
        globalThis.fetch=async()=>new Response(null,{status:404});
        assert.equal(await readRangeManifest(index),null);
    } finally {globalThis.fetch=real;}
}
// CI runs these tests after the web build. Verify the actual generated
// sidecar against the published index and exact art.bin slices, independently
// of the Python grouping implementation; source-only unit runs omit it.
{
    const built = (name) => new URL('../../../build/web/hd/' + name, import.meta.url);
    if (existsSync(built('index.json')) && existsSync(built('art.bin'))) {
        const index = JSON.parse(readFileSync(built('index.json'), 'utf8'));
        const pack = readFileSync(built('art.bin'));
        const manifest = JSON.parse(readFileSync(built('start-ranges.json'), 'utf8'));
        const listed = new Set(JSON.parse(readFileSync(new URL('../art-start.json', import.meta.url), 'utf8')));
        const wanted = new Set(index.filter(([path]) => listed.has(path) || /\.txt$/i.test(path)).map(([path]) => path));
        const {groups,total} = artRanges(index, wanted);
        const digest = async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
            .map(b=>b.toString(16).padStart(2,'0')).join('');
        assert.equal(pack.length,total);
        assert.equal(manifest.index,await digest(new TextEncoder().encode(JSON.stringify(index))));
        const expected=[];
        for(const g of groups.filter(g=>g.files.length>1))
            expected.push([g.start,g.end,await digest(pack.subarray(g.start,g.end))]);
        assert.deepEqual(manifest.ranges,expected);
    }
}
// Whose saves these are: the hub's player's own, the page's own, or nobody's
{
    const id = '0123456789abcdef'.repeat(2), other = 'f'.repeat(32), origin = 'https://h';
    const under = (path, from = origin) => ({location: {origin}, parent: {location: {origin: from, pathname: path}}});
    const alone = {location: {origin}};
    alone.parent = alone;
    assert.deepEqual(hubProfile('?switch=1', under('/switch/')), {mode: 'standalone'});
    for (const path of ['/switch/', '/switch/index.html'])
        assert.deepEqual(hubProfile('?switch=1&hubProfile=' + id, under(path)), {mode: 'profile', id});
    const elsewhere = {location: {origin}, get parent() { return {get location() { throw Error('cross-origin'); }}; }};
    for (const [q, w] of [[id, alone], [id, under('/other/')], [id, under('/x/switch/')], [id, under('/switch/', 'https://x')],
                          [id, elsewhere], ['', under('/switch/')], [id.toUpperCase(), under('/switch/')], [id + '0', under('/switch/')],
                          [id + '&hubProfile=' + other, under('/switch/')]])
        assert.deepEqual(hubProfile('?hubProfile=' + q, w), {mode: 'invalid'}, q);
    const all = ['files', 'music', 'relay'];
    const names = (p) => all.map((r) => recordName(p, r));
    assert.deepEqual(names({mode: 'standalone'}), ['OpenCiv2', 'civ2-switch-music', 'civ2.relay']);
    assert.deepEqual(names({mode: 'profile', id}), all.map((r) => `switch-hub-save-v1:${id}:civ2:${r}`));
    assert.deepEqual(names({mode: 'invalid'}), [null, null, null]);
    assert.equal(new Set([...names({mode: 'standalone'}), ...names({mode: 'profile', id}), ...names({mode: 'profile', id: other})]).size, 9);
    assert.throws(() => recordName({mode: 'standalone'}, 'saves'));
}
// What the switch panel typed, as the game is given it
assert.equal(typedText('40', '50'), '40');
assert.equal(typedText("Ada O'Neil-2", 'Caesar'), "Ada O'Neil-2");
assert.equal(typedText('Zo\u00eb\n', 'Caesar'), 'Zo');
assert.equal(typedText('Zo\u00eb', 'Zo\u00eb'), null);
assert.equal(typedText('50', '50'), null);
assert.equal(typedText(undefined, 'Caesar'), null);

// Read-only accessibility state; no engine pointers or mutable references.
const snapshot = makeSwitchSnapshot(1, 1, 4, 0, 42, 2, 10, 12, 1, 3, -1);
assert.deepEqual(snapshot, {generation: 1, turn: 4, phase: 'unit-input',
    unit: {slot: 0, id: 42, type: 2, x: 10, y: 12, owner: 1, movesUsed: 3, orders: -1}});
assert.ok(Object.isFrozen(snapshot) && Object.isFrozen(snapshot.unit));
assert.equal(makeSwitchSnapshot(2, 0, 4, 0, 42, 2, 10, 12, 1, 3, -1).unit, null);
assert.equal(makeSwitchSnapshot(3, 2, 5, -1, 0, -1, -1, -1, -1, 0, -1).phase, 'player-input');

// One-shot command identity must match the exact engine context.
const request = {phase:1,turn:4,slot:0,id:42,x:10,y:12,command:1};
assert.equal(matchesSwitchCommand(request,1,4,0,42,10,12),true);
assert.equal(matchesSwitchCommand(request,1,4,0,43,10,12),false);
assert.equal(matchesSwitchCommand(request,1,4,0,42,12,12),false);
assert.equal(matchesSwitchCommand(request,2,4,0,42,10,12),false);
assert.equal(matchesSwitchCommand(request,1,5,0,42,10,12),false);
assert.equal(matchesSwitchCommand(null,1,4,0,42,10,12),false);
import {defaults, preferences, tileLabel, citySummary, productionLabel, researchLabel, productionCommand, battleLabel, healthLabel, dialogSummary, dialogText, messagePart, empireReports, compassTiles, unitCondition, cityResources, researchProgress, empireMetrics, empireRates, cycleSetting, tutorialLessons, choiceCapacity} from '../switch.js';
assert.equal(citySummary({name:'Rome',size:2,x:10,y:12,food:3,shields:4,trade:5,science:6,tax:7}),'Rome, population 2, tile 10, 12, food stored 3, shields stored 4, trade 5, science 6, tax 7');
assert.equal(tileLabel({x:1,y:1,terrain:-1,river:false}),'Tile 1, 1: Unexplored');
assert.equal(tileLabel({x:1,y:1,terrain:3,river:true}),'Tile 1, 1: Forest, river');

// keys
assert.equal(vkOf({code: 'KeyA', key: 'a'}), 0x41);
assert.equal(vkOf({code: 'KeyQ', key: 'a'}), 0x41);          // AZERTY: the letter typed
assert.equal(vkOf({code: 'Digit7', key: '&'}), 0x37);
assert.equal(vkOf({code: 'F12', key: 'F12'}), 0x7B);
assert.equal(vkOf({code: 'Numpad8', key: '8'}), 0x68);       // Num Lock on
assert.equal(vkOf({code: 'Numpad8', key: 'ArrowUp'}), 0x26); // off
assert.equal(vkOf({code: 'Numpad5', key: 'Clear'}), 0x0C);
assert.equal(vkOf({code: 'Minus', key: '_'}), 0xBD);
assert.equal(vkOf({code: 'ShiftLeft', key: 'Shift'}), 0xA0);
assert.equal(vkOf({code: 'IntlRo', key: 'ro'}), 0);

// the wheel: notches away from the user positive, fractions added up, reset on turning back
const w = new Wheel();
assert.equal(w.notches(-100, 0), 1);
assert.equal(w.notches(-40, 0), 0);
assert.equal(w.notches(-60, 0), 1);
assert.equal(w.notches(-50, 0), 0);
assert.equal(w.notches(30, 0), 0);          // turned back: the half notch forgotten
assert.equal(w.notches(70, 0), -1);
assert.equal(w.notches(3, 1), -1);          // lines: 3 a notch

// the desktop's scale (host.h's examples)
assert.equal(desktopScale(1920, 1080, 0), 1);
assert.equal(desktopScale(2560, 1440, 0), 2);
assert.equal(desktopScale(3840, 2160, 0), 3);
assert.equal(desktopScale(2940, 1782, 0), 3);
assert.equal(desktopScale(800, 600, 2), 1);

// a phone's desktop: by its CSS pixels, at least 640x480, its shape kept
assert.equal(smallScreen(390, 844, true), true);
assert.equal(smallScreen(844, 390, true), true);
assert.equal(smallScreen(1024, 768, true), false);      // a tablet sideways: as a computer's
assert.equal(smallScreen(390, 844, false), false);      // a small window on a computer: as before
assert.deepEqual(smallDesktop(390, 844, 3), [640, 1385, 2]);
assert.deepEqual(smallDesktop(844, 390, 3), [999, 480, 2]);       // (not 1039: the city window's size)
// switchCrop: the map's area fills the game's, centred; no map: the whole desktop
assert.deepEqual(switchCrop(500, 400, 1000, 800, null), {scale: 0.5, left: 0, top: 0});
assert.deepEqual(switchCrop(600, 400, 1000, 800, {x: 100, y: 50, w: 400, h: 400}), {scale: 1, left: 0, top: -50});
assert.deepEqual(switchCrop(400, 600, 1000, 800, {x: 0, y: 20, w: 200, h: 200}), {scale: 2, left: 0, top: 60});
// switchDesktopFor: the CI page's (730 x 800, the map 526 x 743): widened to 882
assert.deepEqual(switchDesktopFor(730, 800, 730, 800, {x: 11, y: 47, w: 526, h: 743}), [882, 800]);
assert.equal(switchDesktopFor(730, 800, 882, 800, {x: 11, y: 47, w: 678, h: 743}), null);
assert.deepEqual(switchDesktopFor(400, 800, 1000, 800, {x: 0, y: 0, w: 800, h: 700}), [1000, 1700]);
assert.deepEqual(smallDesktop(667, 375, 2), [854, 480, 2]);
assert.deepEqual(smallDesktop(768, 1024, 2), [768, 1024, 2]);
assert.deepEqual(smallDesktop(360, 640, 1), [640, 1138, 1]);

// pixels: ARGB words -> RGBA bytes, opaque
const dst = new Uint32Array(1);
argbToRgba(new Uint32Array([0x00112233]), dst, 1);
assert.deepEqual([...new Uint8Array(dst.buffer)], [0x11, 0x22, 0x33, 0xff]);

// WASI over the memory file system
assert.equal(normalize('/civ2/./a/../B.TXT'), '/civ2/B.TXT');
const fs = new MemFS(), changed = [];
fs.onchange = (p, removed) => changed.push(p + (removed ? ' -' : ''));
fs.put('/civ2/RULES.TXT', new TextEncoder().encode('hello'));
const mem = new WebAssembly.Memory({initial: 1});
const wasi = makeWasi(fs, ['civ2', '/civ2'], {CIV2_DATA: '/data'}, () => mem);
const v = new DataView(mem.buffer), u8 = new Uint8Array(mem.buffer);
const str = (at, s) => { const b = new TextEncoder().encode(s); u8.set(b, at); return b.length; };
// open, read
let n = str(1000, 'civ2/RULES.TXT');
assert.equal(wasi.path_open(3, 0, 1000, n, 0, 2n, 0n, 0, 2000), 0);
const fd = v.getUint32(2000, true);
v.setUint32(3000, 4000, true); v.setUint32(3004, 3, true);
assert.equal(wasi.fd_read(fd, 3000, 1, 3010), 0);
assert.equal(v.getUint32(3010, true), 3);
assert.equal(new TextDecoder().decode(u8.subarray(4000, 4003)), 'hel');
assert.equal(wasi.fd_seek(fd, 0n, 2, 3020), 0);
assert.equal(v.getBigUint64(3020, true), 5n);
assert.equal(wasi.fd_close(fd), 0);
// create, write, rename, unlink
n = str(1000, 'civ2/GAME.SAV');
assert.equal(wasi.path_open(3, 0, 1000, n, 1 | 8, 64n, 0n, 0, 2000), 0);
const out = v.getUint32(2000, true);
str(4000, 'saved!');
v.setUint32(3000, 4000, true); v.setUint32(3004, 6, true);
assert.equal(wasi.fd_write(out, 3000, 1, 3010), 0);
assert.equal(wasi.fd_close(out), 0);
assert.equal(new TextDecoder().decode(fs.get('/civ2/GAME.SAV')), 'saved!');
n = str(1000, 'civ2/GAME.SAV');
const m = str(1100, 'civ2/OTHER.SAV');
assert.equal(wasi.path_rename(3, 1000, n, 3, 1100, m), 0);
assert.equal(fs.get('/civ2/GAME.SAV'), null);
assert.equal(wasi.path_unlink_file(3, 1100, m), 0);
assert.deepEqual([...new Set(changed)], ['/civ2/GAME.SAV', '/civ2/GAME.SAV -', '/civ2/OTHER.SAV', '/civ2/OTHER.SAV -']);
// missing files, /dev/null
n = str(1000, 'civ2/NONE.TXT');
assert.equal(wasi.path_open(3, 0, 1000, n, 0, 2n, 0n, 0, 2000), 44);
n = str(1000, 'dev/null');
assert.equal(wasi.path_open(3, 0, 1000, n, 1, 64n, 0n, 0, 2000), 0);
assert.equal(wasi.fd_write(v.getUint32(2000, true), 3000, 1, 3010), 0);
assert.equal(v.getUint32(3010, true), 6);
// a directory's entries
n = str(1000, 'civ2');
assert.equal(wasi.path_open(3, 0, 1000, n, 2, 0n, 0n, 0, 2000), 0);
assert.equal(wasi.fd_readdir(v.getUint32(2000, true), 5000, 4096, 0n, 3030), 0);
const names = [];
for (let p = 5000, end = 5000 + v.getUint32(3030, true); p < end;) {
    const len = v.getUint32(p + 16, true);
    names.push(new TextDecoder().decode(u8.subarray(p + 24, p + 24 + len)));
    p += 24 + len;
}
assert.deepEqual(names, ['.', '..', 'RULES.TXT']);
// a lazy file (the game's movies and music): its size at once, its bytes
// only once ready, let go when its last descriptor is closed
let loads = 0;
fs.putLazy('/civ2/VIDEO/A.AVI', 4, 1, async () => (loads++, new Uint8Array([1, 2, 3, 4])));
n = str(1000, 'civ2/VIDEO/A.AVI');
assert.equal(wasi.path_filestat_get(3, 0, 1000, n, 6000), 0);
assert.equal(v.getBigUint64(6000 + 32, true), 4n);
assert.equal(loads, 0);
assert.equal(wasi.path_open(3, 0, 1000, n, 0, 2n, 0n, 0, 2000), 29);     // (not ready: EIO)
assert.equal(await fs.ready('/civ2/VIDEO/A.AVI'), 1);
assert.equal(await fs.ready('/civ2/VIDEO/NONE.AVI'), 0);
assert.equal(wasi.path_open(3, 0, 1000, n, 0, 2n, 0n, 0, 2000), 0);
const lazyFd = v.getUint32(2000, true);
v.setUint32(3000, 4000, true); v.setUint32(3004, 4, true);
assert.equal(wasi.fd_read(lazyFd, 3000, 1, 3010), 0);
assert.deepEqual([...u8.subarray(4000, 4004)], [1, 2, 3, 4]);
assert.equal(wasi.fd_close(lazyFd), 0);
assert.equal(fs.files.get('/civ2/VIDEO/A.AVI').data, null);
assert.equal(await fs.ready('/civ2/VIDEO/A.AVI'), 1);
assert.equal(loads, 2);
// exit
assert.throws(() => wasi.proc_exit(3), (e) => e.code === 3);

// .zip: stored and deflated
function zip(files) {
    const parts = [], central = [];
    let at = 0;
    for (const [name, data, deflate] of files) {
        const body = deflate ? deflateRawSync(data) : data, fname = Buffer.from(name);
        const h = Buffer.alloc(30);
        h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(deflate ? 8 : 0, 8); h.writeUInt32LE(body.length, 18);
        h.writeUInt32LE(data.length, 22); h.writeUInt16LE(fname.length, 26);
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(deflate ? 8 : 0, 10); c.writeUInt32LE(body.length, 20);
        c.writeUInt32LE(data.length, 24); c.writeUInt16LE(fname.length, 28); c.writeUInt32LE(at, 42);
        parts.push(h, fname, body);
        central.push(c, fname);
        at += 30 + fname.length + body.length;
    }
    const cd = Buffer.concat(central), e = Buffer.alloc(22);
    e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10);
    e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
    const b = Buffer.concat([...parts, cd, e]);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const text = Buffer.from('RULES '.repeat(100));
const files = await unzip(zip([['Civ2/RULES.TXT', text, true], ['Civ2/Sound\\A.WAV', Buffer.from('wav'), false]]));
assert.deepEqual(files.map((f) => f.name), ['Civ2/RULES.TXT', 'Civ2/Sound/A.WAV']);
assert.equal(Buffer.from(files[0].data).toString(), text.toString());
// the same from a Blob, each file read only when asked (unzipBlob: a game's
// archive never read whole)
const lazyZip = await unzipBlob(new Blob([zip([['Civ2/RULES.TXT', text, true], ['Civ2/Sound\\A.WAV', Buffer.from('wav'), false]])]));
assert.deepEqual(lazyZip.map((f) => [f.name, f.file.size]), [['Civ2/RULES.TXT', text.length], ['Civ2/Sound/A.WAV', 3]]);
assert.equal(Buffer.from(await lazyZip[0].file.arrayBuffer()).toString(), text.toString());
assert.equal(Buffer.from(await lazyZip[1].file.arrayBuffer()).toString(), 'wav');

// .zip written (saves.js's export) and read back: deflated where smaller,
// stored otherwise, an empty file, a name not in ASCII
assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
const big = new Uint8Array(100000).map((_, i) => (i * 7) & 0x3f), noise = new Uint8Array(300).map(() => Math.random() * 256);
const written = await makeZip([{name: 'A.SAV', data: big, mtime: Date.UTC(2026, 10, 14, 12)},
                               {name: 'Scenario/MINE.SCN', data: noise}, {name: 'EMPTY.SAV', data: new Uint8Array(0)},
                               {name: 'Été.SAV', data: Buffer.from('é')}]);
assert.ok(written.length < 20000);          // (the big one deflated)
const back = await unzip(written.buffer);
assert.deepEqual(back.map((f) => f.name), ['A.SAV', 'Scenario/MINE.SCN', 'EMPTY.SAV', 'Été.SAV']);
assert.deepEqual(back[0].data, big);
assert.deepEqual(back[1].data, noise);
assert.equal(back[2].data.length, 0);
assert.equal(Buffer.from(back[3].data).toString(), 'é');
const stored = await makeZip([{name: 'A.SAV', data: big}], {deflate: false});
assert.equal(stored.length, 30 + 5 + big.length + 46 + 5 + 22);
assert.deepEqual((await unzip(stored.buffer))[0].data, big);
// (the same as an independent reader, node's zlib, reads it: the deflated member raw)
const lh = new DataView(written.buffer);
assert.equal(lh.getUint16(8, true), 8);
assert.deepEqual(new Uint8Array(inflateRawSync(written.subarray(30 + 5, 30 + 5 + lh.getUint32(18, true)))), big);

// the player's files: saved games, settings in the game's folder, the scenarios they made
assert.equal(savesKind('GAME.SAV'), 'sav');
assert.equal(savesKind('Scenario/x.mp'), 'scn');
assert.equal(savesKind('civ.ini'), 'settings');
assert.equal(savesKind('Sub/CIV.INI'), null);
assert.equal(savesKind('RULES.TXT'), null);
const T = 1700000000000;
const stored2 = [['Civ2Art.dll', {mtime: T}], ['RULES.TXT', {mtime: T}], ['CIV.INI', {mtime: T + 5}],
                 ['ROME.SCN', {mtime: T}], ['EUROPE.MP', {mtime: T + 3600e3}], ['MINE.SCN', {mtime: T + 3600e3}],
                 ['Scenario/OLD.SCN', {mtime: T}], ['Ca_Auto.SAV', {mtime: T}], ['HALLFAME.DAT', {mtime: T + 9}]];
assert.deepEqual(playerFiles(stored2, {names: ['Civ2Art.dll', 'RULES.TXT', 'ROME.SCN', 'EUROPE.MP', 'Scenario/OLD.SCN',
                                               'CIV.INI'], at: T + 60e3}),
                 ['CIV.INI', 'EUROPE.MP', 'MINE.SCN', 'Ca_Auto.SAV', 'HALLFAME.DAT']);
// (no note of the game's copy: scenarios written well after Civ2Art.dll was copied)
assert.deepEqual(playerFiles(stored2, undefined), ['CIV.INI', 'EUROPE.MP', 'MINE.SCN', 'Ca_Auto.SAV', 'HALLFAME.DAT']);
// where imported files go: folders the game has kept, others left out, the case of what is there
const have = ['RULES.TXT', 'Scenario/OLD.SCN', 'Sound/A.WAV', 'civ.ini', 'GAME.SAV'];
assert.equal(importPath('NEW.SAV', have), 'NEW.SAV');
assert.equal(importPath('Civ2/NEW.SAV', have), 'NEW.SAV');
assert.equal(importPath('my saves/x/NEW.SAV', have), 'NEW.SAV');
assert.equal(importPath('scenario/MINE.SCN', have), 'Scenario/MINE.SCN');
assert.equal(importPath('Civ2/Scenario/MINE.SCN', have), 'Scenario/MINE.SCN');
assert.equal(importPath('CIV.INI', have), 'civ.ini');
assert.equal(importPath('game.sav', have), 'GAME.SAV');
assert.equal(importPath('../../etc/x.SAV', have), 'x.SAV');
const savesZip = await makeZip([{name: 'Civ2/ONE.SAV', data: Buffer.from('1')}, {name: 'Civ2/CIV.INI', data: Buffer.from('i')},
                                {name: 'Civ2/RULES.TXT', data: Buffer.from('no')}]);
const toPut = await savesToImport([{name: 'saves.zip', data: savesZip}, {name: 'TWO.SAV', data: Buffer.from('2')},
                                   {name: 'notes.txt', data: Buffer.from('no')}], have);
assert.deepEqual(toPut.map(([k, d]) => k + '=' + Buffer.from(d)), ['ONE.SAV=1', 'civ.ini=i', 'TWO.SAV=2']);
// ---- the game's Settings in CIV.INI, as the page reads them (options.js) ----

const ini0 = '[Civ2]\r\nFoo=1\r\n\r\n[OpenCiv2]\r\nMode=Standard\r\n\r\n[Other]\r\nx=y\r\n';
assert.equal(iniGet(ini0, 'openciv2', 'MODE'), 'Standard');
assert.equal(iniGet(ini0, 'OpenCiv2', 'Foo'), null);
assert.equal(iniSet(ini0, 'OpenCiv2', 'Mode', 'Classic'), ini0.replace('Mode=Standard', 'Mode=Classic'));
assert.equal(iniSet(ini0, 'OpenCiv2', 'Graphics', 'HD'), ini0.replace('Mode=Standard\r\n', 'Mode=Standard\r\nGraphics=HD\r\n'));
assert.equal(iniSet('', 'OpenCiv2', 'Graphics', 'HD'), '[OpenCiv2]\r\nGraphics=HD\r\n');
assert.equal(iniSet('[A]\nb=1\n', 'OpenCiv2', 'k', 'v'), '[A]\nb=1\n\n[OpenCiv2]\nk=v\n');
const ini1 = iniSet(ini0, 'OpenCiv2', 'Graphics', 'HD');
assert.equal(hdWanted(ini1, null), 0);         // (the density: Auto, unless CIV.INI has GraphicsDensity=)
assert.equal(hdWanted(iniSet(ini1, 'OpenCiv2', 'GraphicsDensity', '2'), null), 2);
assert.equal(hdWanted(ini0, null), 0);         // (HD graphics by default: HD_BY_DEFAULT)
assert.equal(hdWanted('', null), 0);
assert.equal(hdWanted(ini0, '0'), -1);
assert.equal(hdWanted(ini0, '1'), 0);
assert.equal(hdWanted(ini0, ''), 0);
assert.equal(hdWanted(ini0, '3'), 3);
assert.equal(hdWanted(ini1, '0'), -1);
assert.equal(hdWanted(iniSet(ini1, 'OpenCiv2', 'Mode', 'Classic'), '2'), -1);
assert.equal(hdWanted(iniSet(ini1, 'OpenCiv2', 'Mode', 'Classic'), null), -1);   // (an earlier version's)
// Classic graphics (Settings: Graphics=Classic; Standard, as earlier versions wrote it)
assert.equal(hdWanted(iniSet(ini1, 'OpenCiv2', 'Graphics', 'Classic'), null), -1);
assert.equal(hdWanted(iniSet(ini1, 'OpenCiv2', 'Graphics', 'Standard'), null), -1);
assert.equal(hdWanted(iniSet(ini1, 'OpenCiv2', 'Graphics', 'Classic'), '2'), 2);
assert.equal(hdWanted(iniSet(ini1, 'OpenCiv2', 'Graphics', 'Classic'), null, false), 0);
// without the original's pictures: HD graphics whatever is chosen (Classic too)
assert.equal(hasOriginalPictures(ORIGINAL_PICTURES.map((n) => n.toLowerCase()).concat(['RULES.TXT'])), true);
assert.equal(hasOriginalPictures(ORIGINAL_PICTURES.filter((n) => n !== 'TILES.DLL')), false);
assert.equal(hdWanted(ini0, null, false), 0);
assert.equal(hdWanted(ini1, '0', false), 0);
assert.equal(hdWanted(iniSet(ini0, 'OpenCiv2', 'Mode', 'Classic'), null, false), 0);
assert.equal(hdWanted(iniSet(ini0, 'OpenCiv2', 'GraphicsDensity', '2'), null, false), 2);
assert.equal(hdWanted(ini0, '3', false), 3);

console.log('src/web unit tests passed');

assert.equal(productionLabel({name:'Library',retained:12,cost:80}),'Library, 12 of 80 shields after change');
assert.equal(researchLabel({name:'Writing',current:true,progress:5,cost:30}),'Writing, current research, 5 of 30 beakers');
assert.equal(productionCommand(2,-6),1606);

assert.equal(battleLabel({name:'Warriors',attacking:false,won:true,x:4,y:6}),'Warriors defended at tile 4, 6 and won the battle.');
assert.equal(healthLabel({name:'Settlers',hp:8,maxHp:10,moves:3}),'Settlers, health 8 of 10, movement remaining 3 engine points');

assert.equal(dialogSummary({title:'Diplomacy',text:['A treaty is offered','Choose your response']}),'Diplomacy. A treaty is offered Choose your response');
assert.equal(dialogSummary({title:'How It All Began . . .',text:['Caesar, you are now ruler of the Romans. Long','may you reign! Your','people have learned:','\n','Pottery','\n','\n','Alphabet','\n']}),'How It All Began . . . Caesar, you are now ruler of the Romans. Long may you reign! Your people have learned: Pottery. Alphabet');
assert.equal(dialogText({title:'T',text:['Long','may you reign!','\n','','\n','\n','Pottery','\n']}),'Long may you reign!\nPottery');
{
    const text='one two three\nfour five', parts=[];
    for(let at=0;at<text.length;){const to=messagePart(text,at,t=>t.trim().length<=9);parts.push(text.slice(at,to).trim());at=to;}
    assert.deepEqual(parts,['one two','three','four five']);
    assert.equal(messagePart('immeasurable words',0,()=>false),12);
}
assert.equal(dialogSummary({title:'',text:[]}),'Game message');

const empire=empireReports({name:'Romans',government:'Despotism',year:-4000,gold:50,cityCount:2,population:4,unitsCount:3,military:2,attack:3,defense:4,tax:2,science:5,trade:7,taxRate:40,scienceRate:50,advancesCount:3});
assert.equal(empire[0],'Romans, Despotism, 4000 BC');
assert.equal(empire[1],'Cities 2, population 40000');
assert.equal(empire[4],'Tax rate 40 percent, science 50 percent, luxury 10 percent');

const compass=compassTiles({x:4,y:4},[{x:4,y:2,terrain:3},{x:6,y:4,terrain:-1}]);
assert.equal(compass[0].tile.terrain,3);
assert.equal(compass[2].tile.terrain,-1);
assert.equal(compass[1].tile,null);
assert.equal(compass[7].command,8);

assert.equal(unitCondition({hp:5,maxHp:10}),50);
assert.equal(unitCondition({hp:20,maxHp:10}),100);
assert.equal(unitCondition({hp:0,maxHp:0}),0);

assert.deepEqual(cityResources({size:3,food:8,shields:12,trade:4,science:2,tax:1}),[['Population',3],['Food stored',8],['Shields stored',12],['Trade',4],['Science',2],['Tax',1]]);

assert.equal(researchProgress({progress:10,cost:40}),25);
assert.equal(researchProgress({progress:50,cost:40}),100);
assert.equal(researchProgress({progress:0,cost:0}),0);

assert.deepEqual(empireRates({taxRate:40,scienceRate:50}),[['Tax',40],['Science',50],['Luxury',10]]);
assert.deepEqual(empireMetrics({gold:42,cityCount:2,population:5,military:3,science:4,trade:6}),[['Treasury',42],['Cities',2],['Population',50000],['Military units',3],['Science',4],['Trade',6]]);

assert.equal(cycleSetting(5000,[1000,2000,3000,4000,5000]),1000);
assert.equal(cycleSetting(false,[false,true]),true);
assert.equal(cycleSetting('unknown',['off','chosen','auto']),'off');

assert.equal(tutorialLessons.length,11);
assert.equal(tutorialLessons[1].title,'Practice scanning');
assert.ok(tutorialLessons.every(l=>l.title&&l.text&&l.tip));

assert.equal(choiceCapacity(360),3);
assert.equal(choiceCapacity(768),5);
