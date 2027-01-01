import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {gzipAssetURL,aaFontAsset,artAssetURL,readGz,readBytes} from '../download.js';
import {WEB} from './cdp.mjs';
const read=p=>readFileSync(join(WEB,p)),sha=b=>createHash('sha256').update(b).digest('hex');
const m=JSON.parse(read('offline-manifest.json'));
assert.equal(m.gameId,'civ2');assert.equal(m.entry,'index.html');
assert.equal(m.version,sha(JSON.stringify(m.files)));
assert(m.files.length<=2000);assert(m.totalBytes<=256*1024*1024);assert.equal(m.totalBytes,m.files.reduce((n,f)=>n+f.bytes,0));
const paths=new Set(m.files.map(f=>f.path));
assert(!paths.has('hd/art.bin'));
assert(!m.files.some(f=>f.path.startsWith('game/')||f.path.includes(',')||f.path.endsWith('.gz')||f.path.endsWith('.aa')));
for(const f of m.files){const b=read(f.path);assert.equal(b.length,f.bytes);assert.equal(sha(b),f.sha256);}
const art=JSON.parse(read('hd/index.json'));
for(const [name,size] of art){
 const original='hd/f/'+name,target=decodeURIComponent(artAssetURL(name,true));
 assert.equal(artAssetURL(name,false),'hd/f/'+name.split('/').map(encodeURIComponent).join('/'));
 assert(paths.has(target));assert.equal(read(target).length,size);assert.deepEqual(read(target),read(original));
}
for(const f of m.files.filter(f=>f.path.endsWith('.gz.bin'))){
 const original=f.path.slice(0,-4);
 assert.equal(gzipAssetURL(original,false),original);assert.equal(gzipAssetURL(original,true),f.path);
 assert.deepEqual(read(f.path),read(original));
}
const faces=JSON.parse(read('data/fonts_aa/index.json'));
for(const [name,size] of faces){
 const online=aaFontAsset(name,false),offline=aaFontAsset(name,true);
 assert.equal(online.read,readBytes);assert.equal(offline.read,readGz);
 assert(paths.has(offline.url));
 const decoded=await offline.read(new Response(read(offline.url)));
 assert.equal(decoded.length,size);assert.deepEqual(decoded,new Uint8Array(read(online.url)));
}
console.log('PASS offline exact manifest, strict paths, artwork and gzip aliases, all '+faces.length+' lazy AA font faces byte-identical after browser-compatible decoding');
