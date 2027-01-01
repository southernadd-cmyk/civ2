// Real WASM Switch Edition inside a same-origin Hub-protocol fixture. The
// actual Hub is tested independently. No original Civilization II data.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,existsSync,statSync} from 'node:fs';
import {join,resolve,extname} from 'node:path';
import {WEB,browser,tmpDir} from './cdp.mjs';
const manifest=JSON.parse(readFileSync(join(WEB,'offline-manifest.json'),'utf8'));
const profile='0123456789abcdef0123456789abcdef',hits=[];
let denied=false;
const fixture=`<!doctype html><meta charset="utf-8"><body><button id="launch">Launch</button><div id="holder"></div><script>
window.launch=()=>{const f=document.createElement('iframe');f.id='game';f.sandbox='allow-scripts allow-same-origin allow-pointer-lock';f.allow='autoplay; fullscreen';f.style='width:100vw;height:94vh;border:0';f.src='/civ2/index.html?hubOffline=1&hubOfflineVersion=${manifest.version}&hubProfile=${profile}';document.getElementById('holder').replaceChildren(f);};
addEventListener('message',e=>{const f=document.querySelector('#game');if(e.origin!==location.origin||e.source!==f?.contentWindow)return;if(e.data?.action==='focusBackButton'){f.remove();document.getElementById('launch').focus();}});
</script></body>`;
const shellWorker="self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open('civ2-fixture-shell');await c.add('/switch/');await self.skipWaiting()})()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(caches.match('/switch/'))})";
const types={'.html':'text/html','.js':'text/javascript','.wasm':'application/wasm','.json':'application/json','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.ttf':'font/ttf','.otf':'font/otf'};
const server=createServer((req,res)=>{const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);hits.push(p);const send=(code,type,bytes)=>{res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store'});res.end(bytes)};
 if(denied)return send(503,'text/plain','network disabled');
 if(p==='/switch/')return send(200,'text/html',fixture);if(p==='/switch/worker.js')return send(200,'text/javascript',shellWorker);
 if(!p.startsWith('/civ2/'))return send(404,'text/plain','not found');const f=resolve(WEB,p.slice('/civ2/'.length)||'index.html');
 if(!f.startsWith(WEB+'/')||!existsSync(f)||!statSync(f).isFile())return send(404,'text/plain','not found');
 send(200,types[extname(f)]||'application/octet-stream',readFileSync(f));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,work=tmpDir();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let b;
try{
 b=await browser(join(work.path,'profile'),[1280,800],origin,true);const {send}=b;
 const evalNow=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
 const child='document.querySelector("#game")?.contentWindow';
 const game=expr=>evalNow(`(()=>{const w=${child};if(!w)return null;return (${expr})})()`);
 const ready='w.civ2SwitchState && ["unit-input","player-input"].includes(w.civ2SwitchState.phase) && !w.civ2SwitchDialog';
 const names=()=>game('[...w.document.querySelectorAll("#switch-choices button")].map(b=>b.textContent)');
 async function wait(fn,ms=120000){for(const end=Date.now()+ms;Date.now()<end;await sleep(200)){if(await fn().catch(()=>false))return}throw Error('Timed out '+JSON.stringify(await names().catch(()=>null))+' '+JSON.stringify(await game('w.civ2SwitchDialog') .catch(()=>null)))}
 async function press(code){const key=code==='Space'?' ':'Enter',vk=code==='Space'?32:13;for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,code,key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});await sleep(140)}
 async function choose(pattern){for(let page=0;page<12;page++){await wait(async()=>((await names())||[]).length>0);const list=await names(),label=list.find(x=>pattern.test(x))||list.find(x=>/^Next page/.test(x));assert(label,'missing '+pattern+' in '+list.join(','));for(let n=0;n<28;n++){const focus=await game('w.document.querySelector("#switch-choices .switch-focus")?.textContent||""');if(focus===label){await press('Enter');await sleep(300);if(pattern.test(label))return label;break}await press('Space');if(n===27)throw Error('cannot scan '+label)}}throw Error('pagination exhausted')}
 await send('Page.enable');await send('Network.enable');await send('ServiceWorker.enable');
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"if(location.pathname==='/switch/'){localStorage.setItem('narbe-scan-settings',JSON.stringify({autoScan:false,scanSpeedIndex:0,spaceBrake:false,parking:'off',waitForSpeech:true}));localStorage.setItem('narbe-voice-settings',JSON.stringify({ttsEnabled:false}));}"});
 await send('Page.navigate',{url:origin+'/switch/'});await wait(()=>evalNow('typeof window.launch==="function"'));
 await evalNow(`(async()=>{const root=new URL('/civ2/',location.origin),get=p=>fetch(new URL(p,root),{cache:'no-store'}),sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),n=>n.toString(16).padStart(2,'0')).join('');
 const m=await(await get('offline-manifest.json')).json();if(await sha(new TextEncoder().encode(JSON.stringify(m.files)))!==m.version)throw Error('manifest digest');
 const cacheName='switch-hub-offline-v1:civ2:'+m.version,cache=await caches.open(cacheName);let n=0;
 await Promise.all(Array.from({length:4},async()=>{while(n<m.files.length){const f=m.files[n++],r=await get(f.path),data=await r.clone().arrayBuffer();if(!r.ok||data.byteLength!==f.bytes||await sha(data)!==f.sha256)throw Error('invalid '+f.path);await cache.put(new URL(f.path.split('/').map(encodeURIComponent).join('/'),root).href,r)}}));
 const game=await(await cache.match(new URL('hub.config.json',root))).json();await(await caches.open('switch-hub-offline-meta-v1')).put(new URL('offline-installed.json',root).href,new Response(JSON.stringify({...m,cacheName,game:{...game,path:'/civ2/'}})));
 const reg=await navigator.serviceWorker.register(new URL('offline-worker.js',root),{scope:'/civ2/'});const end=Date.now()+20000;while(!reg.active||reg.active.state!=='activated'){if(Date.now()>end)throw Error('activation');await new Promise(r=>setTimeout(r,100))}
 await navigator.serviceWorker.register('/switch/worker.js',{scope:'/switch/'});await navigator.serviceWorker.ready;return true})()`);
 console.log('Installed '+manifest.files.length+' exact files');denied=true;const after=hits.length;
 await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});console.log('Offline network set');
 async function enter(){await evalNow('window.launch();true');console.log('iframe launched');await wait(async()=>((await names())||[]).some(x=>/^Enter game/.test(x)));console.log('entry choices ready');assert(await game('new URLSearchParams(w.location.search).get("switch")==="1"'));await evalNow('document.querySelector("#game").focus();true');await choose(/^Enter game/);console.log('Enter game selected');await wait(()=>game('w.civ2SwitchDialog?.title==="OpenCiv2"'));await wait(async()=>((await names())||[]).some(x=>/^Quick Play/.test(x)))}
 // The host publishes a dialog before the 100 ms switch refresh. In particular
 // the end of Quick Play can expose the native intro while the rendered menu
 // still says Repeat details/Stop. Wait for the scanner to actually show the
 // native dialog before moving the physical-switch focus.
 async function settle(){for(let n=0;n<14;n++){
   await wait(async()=>await game(ready)||!!await game('w.civ2SwitchDialog'));
   if(await game(ready))return;
   const d=await game('w.civ2SwitchDialog');if(!d)continue;
   let label;
   if(d.choices.some(c=>c.label==='Continue'))label='Continue';
   else if(/Which discovery should/i.test(d.title))label=d.choices.find(c=>c.index>=0&&c.index<10000).label;
   else throw Error('unexpected '+d.title);
   await wait(()=>game('w.civ2SwitchDialog?.id!=='+JSON.stringify(d.id)+' || (w.document.querySelector("#sw-heading")?.textContent!=="Quick Play" && [...w.document.querySelectorAll("#switch-choices button")].some(b=>'+JSON.stringify(d.choices.map(c=>c.label))+'.includes(b.textContent)))'));
   if(await game('w.civ2SwitchDialog?.id')!==d.id)continue;
   await choose({test:x=>x===label});
   await wait(()=>game('w.civ2SwitchDialog?.id!=='+JSON.stringify(d.id)));
 }throw Error('did not reach real turn')}
 await enter();console.log('native menu ready');await choose(/^Quick Play/);console.log('Quick Play selected');await wait(()=>game('/^How It All Began/.test(w.civ2SwitchDialog?.title||"") && w.document.querySelector("#sw-heading")?.textContent!=="Quick Play"'));await settle();console.log('first turn ready');const first=await game('w.civ2SwitchState.turn'),leader=await game('w.civ2SwitchLeader');
 await choose(/^End turn now$/);await choose(/^End turn now —/);await settle();await wait(()=>game('w.civ2SwitchState.turn>'+first));const turn=await game('w.civ2SwitchState.turn');console.log('next turn',turn);
 await choose(/^Menu…$/);await choose(/^Save game$/);await wait(()=>game('w.civ2SwitchDialog?.choices.some(c=>/^Save as /.test(c.label))'));
 const save=await game('w.civ2SwitchDialog.choices.find(c=>/^Save as /.test(c.label)).label'),name=save.replace(/^Save as /,'').split(/[\\/]/).pop();
 await choose({test:x=>x===save});await settle();console.log('saved',name);await evalNow(`${child}.civ2Flush()`);
 await choose(/^Menu…$/);await choose(/^Exit game$/);await choose(/^Return to hub/);await wait(()=>evalNow('!document.querySelector("#game")'));
 await send('ServiceWorker.stopAllWorkers');await send('Page.navigate',{url:origin+'/switch/'});await wait(()=>evalNow('typeof window.launch==="function"'));
 await enter();await choose(/^Load a Game|^Load Game|^Load Saved Game/i);await choose({test:x=>x.toLowerCase()===name.toLowerCase()||x.toLowerCase().includes(name.toLowerCase())});await settle();
 assert.equal(await game('w.civ2SwitchState.turn'),turn);assert.equal(await game('w.civ2SwitchLeader'),leader);
 await choose(/^Menu…$/);await choose(/^Exit game$/);await choose(/^Return to hub/);await wait(()=>evalNow('!document.querySelector("#game")'));
 assert(!hits.slice(after).some(p=>p.startsWith('/civ2/')&&!p.endsWith('/offline-worker.js')),JSON.stringify(hits.slice(after)));
 console.log('PASS real offline Switch Edition turn '+first+' -> '+turn+', native save '+name+', cold resume and return');
}finally{await b?.close();server.close();work.remove()}
