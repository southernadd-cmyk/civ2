// Real Chromium keyboard-only switch launch smoke test; no original game files.
import assert from 'node:assert/strict';
import {legalTargets, quickPlayTribe, tileOffset, targetDirection, tileLabel} from '../switch.js';
import {join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {ROOT,serve,browser,tmpDir} from './cdp.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out=join(ROOT,'run','web-switch');mkdirSync(out,{recursive:true});
const server=await serve(), url='http://127.0.0.1:'+server.address().port+'/';
const work=tmpDir();let b;
try{
 b=await browser(join(work.path,'profile'),[1280,800],url,true);
 const send=b.send;
 const evaluate=async expression=>{
   const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
   if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
   return r.result.value;
 };
 const wait=async(expression,ms=15000)=>{
   const end=Date.now()+ms;
   while(Date.now()<end){if(await evaluate(expression).catch(()=>false))return;await sleep(150);}
   // (what the game showed at that moment: a window the panel does not mirror, a stalled game)
   try{writeFileSync(join(out,'timeout-'+Date.now()+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));}catch{}
   throw Error('Timed out: '+expression+'; state '+JSON.stringify(await evaluate('({status:document.querySelector("#switch-status")?.textContent, page:document.getElementById("status")?.textContent, errors:window.__swErrors, choices:[...document.querySelectorAll("#switch-choices button")].map(b=>b.textContent),dialog:window.civ2SwitchDialog,state:window.civ2SwitchState})').catch(()=>null)));
 };
 // (the page's errors, shown when a wait times out: a game that stopped says why)
 await evaluate('window.__swErrors=[];addEventListener("error",e=>__swErrors.push(String(e.message)));addEventListener("unhandledrejection",e=>__swErrors.push(String(e.reason?.stack||e.reason)));{const ce=console.error;console.error=(...a)=>{__swErrors.push(a.map(x=>String(x?.stack||x)).join(" ").slice(0,600));ce(...a);};}true');
 const press=async(code)=>{
   const key=code==='Space'?' ':'Enter',vk=code==='Space'?32:13;
   for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,code,key,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
   await sleep(120);
 };
 const select=async(pattern)=>{
   const expr='[...document.querySelectorAll("#switch-choices button")].find(b=>b.classList.contains("switch-focus"))?.textContent||""';
   for(let i=0;i<12;i++){
     if(pattern.test(await evaluate(expr))){await press('Enter');return;}
     await press('Space');
   }
   throw Error('Switch choice not reachable: '+pattern);
 };
 // (as a switch user: the choice reached, then a pause before selecting it,
 // while the game republishes its state)
 const selectAfterPause=async(pattern,ms=1500)=>{
   const expr='[...document.querySelectorAll("#switch-choices button")].find(b=>b.classList.contains("switch-focus"))?.textContent||""';
   for(let i=0;i<12;i++){
     if(pattern.test(await evaluate(expr))){await sleep(ms);await press('Enter');return;}
     await press('Space');
   }
   throw Error('Switch choice not reachable: '+pattern);
 };
 const shot=async name=>writeFileSync(join(out,name+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 const fit=async()=>{
   const result=await evaluate('(()=>{const p=document.querySelector("#switch-panel"),r=p.getBoundingClientRect();return {page:document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight,panel:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,buttons:[...p.querySelectorAll("button")].every(b=>{const x=b.getBoundingClientRect();return x.width>0&&x.height>0&&x.bottom<=r.bottom+1&&x.right<=r.right+1})}})()');
   assert.deepEqual(result,{page:true,panel:true,buttons:true});
 };
 // Match the Hub's 200% text-only probe, not just a larger viewport.
 // Every command on the current page must keep its complete label, and the
 // real Next switch must bring that command and its highlight into view.
 const reflow=async name=>{
   for(const [width,height,scale] of [[853,480,1],[320,568,1],[1280,800,2]]){
     await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
     await sleep(250);
     if(scale>1)await evaluate(`(()=>{const p=document.querySelector('#switch-panel'),els=[...p.querySelectorAll('*')].filter(e=>e.getClientRects().length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()));const sizes=els.map(e=>[e,parseFloat(getComputedStyle(e).fontSize),e.getAttribute('style')]);window.__reflowStyles=sizes;for(const [e,size] of sizes)e.style.setProperty('font-size',size*2+'px','important');return sizes.length})()`);
     await sleep(200);
     const columns=await evaluate(`getComputedStyle(document.querySelector('#switch-choices')).gridTemplateColumns.trim().split(' ').length`);
     if(scale>1)assert.equal(columns,1,name+' enlarged commands need a readable single column');
     if(width===853&&scale===1)assert.equal(columns,2,name+' ordinary compact commands should retain two columns');
     const initial=await evaluate(`[...document.querySelectorAll('#switch-choices button')].map(b=>b.textContent)`);
     assert.ok(initial.length>0,name+' missing choices');
     const reached=new Set();
     for(let i=0;i<initial.length+2;i++){
       await press('Space');
       const focus=await evaluate(`(()=>{const b=document.querySelector('#switch-choices .switch-focus'),p=document.querySelector('#switch-panel');if(!b)return null;const r=b.getBoundingClientRect(),q=p.getBoundingClientRect();return {label:b.textContent,visible:r.top>=q.top-1&&r.bottom<=q.bottom+1&&r.left>=q.left-1&&r.right<=q.right+1,hit:b.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2)),cut:b.scrollHeight>b.clientHeight+1||b.scrollWidth>b.clientWidth+1,scale:!window.__reflowStyles||window.__reflowStyles.filter(([e])=>e.matches('#switch-choices button')).every(([e,size])=>e.isConnected&&Math.abs(parseFloat(getComputedStyle(e).fontSize)-size*2)<.1)}})()`);
       if(!focus)continue; // neutral scan stop
       assert.ok(focus.visible&&focus.hit&&!focus.cut&&focus.scale,name+' '+width+'x'+height+' at '+scale+'x: '+JSON.stringify(focus));
       reached.add(focus.label);
     }
     assert.deepEqual([...reached].sort(),[...new Set(initial)].sort(),name+' unreachable command at '+width+'x'+height);
     await shot(name+'-'+width+'x'+height+'-'+scale+'x');
     if(scale>1)await evaluate(`(()=>{for(const [e,,style] of window.__reflowStyles)if(style===null)e.removeAttribute('style');else e.setAttribute('style',style);delete window.__reflowStyles;return true})()`);
   }
   await send('Emulation.clearDeviceMetricsOverride');await sleep(400);
   console.log('All commands reached and intact at compact, 320px and 200% text:',name);
 };
 await send('Page.enable');
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('narbe-scan-settings',JSON.stringify({autoScan:false}));localStorage.setItem('narbe-voice-settings',JSON.stringify({ttsEnabled:false}))"});
 await send('Page.navigate',{url:url+'?switch=1&switchtest=1'});
 await wait('window.civ2Start && document.querySelector("#switch-choices button")');
 await fit();await shot('launch');
 // A real Pause gesture on the save-export action must not activate it.
 // Count attempts and prevent a real download if this regression returns.
 await evaluate(`(()=>{window.__swExportClicks=0;document.getElementById('export-saves').addEventListener('click',e=>{
   window.__swExportClicks++;e.preventDefault();e.stopImmediatePropagation();},{capture:true});
   window.NarbeScanManager.updateSettings({autoScan:true,spaceBrake:true,scanSpeedIndex:0});return true})()`);
 const currentChoice='document.querySelector("#switch-choices .switch-focus")?.textContent||""';
 await wait('/Export saved games/.test('+currentChoice+')',15000);
 await press('Space');
 await wait('document.querySelector("#switch-status")?.textContent.includes("Paused")');
 await sleep(1400);
 assert.match(await evaluate(currentChoice),/Export saved games/,'Pause should hold the highlight');
 assert.equal(await evaluate('window.__swExportClicks'),0,'Pause must not export saves');
 await press('Space');
 await wait('!document.querySelector("#switch-status")?.textContent.includes("Paused")');
 assert.equal(await evaluate('window.__swExportClicks'),0,'Resume must not export saves');
 await evaluate('window.NarbeScanManager.updateSettings({autoScan:false,spaceBrake:true,scanSpeedIndex:1});true');
 await select(/Interactive tutorial/i);
 await wait('document.documentElement.classList.contains("sw-help-active")');
 await select(/Next lesson/i);
 await wait('document.querySelector("#sw-help-view h2")?.textContent==="Practice scanning"');
 await select(/Practice: select me/i);
 await wait('document.querySelector("#sw-help-view")?.textContent.includes("Success!")');
 await fit();await shot('practice');
 // CVP7: each pattern's exercise finished by switch (a wrong answer first)
 for(const [title,steps] of [
   ['Confirm or cancel',[/^Practice: Disband$/,/^Cancel$/,/^Practice: Disband$/,/^Confirm: Disband$/]],
   ['Pick a place on the map',[/^Row 1 south/,/^Back to rows$/,/^Row 1 north/,/^1 north-west — Hills$/]],
   ['Raise and lower',[/^Tax 40% — raise to 50%$/,/^Tax 50% — raise to 60%$/]]]){
   await select(/Next lesson/i);
   await wait('document.querySelector("#sw-help-view h2")?.textContent==='+JSON.stringify(title));
   for(const step of steps){
     await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>'+step+'.test(b.textContent))');
     await select(step);
   }
   await wait('document.querySelector("#sw-help-view")?.textContent.includes("Success!")');
   await fit();
   console.log('Tutorial exercise finished:',title);
 }
 await shot('practice-stepper');
 await select(/Exit tutorial/i);
 await select(/Accessibility settings/i);
 await wait('document.documentElement.classList.contains("sw-settings-active")');
 await select(/Scan settings/i);
 await wait('document.querySelector("#switch-choices")?.textContent.includes("Scanning: Manual")');
 await fit();await shot('settings');
 // Return via pagination: the Back action may be on a second page.
 await select(/Next page/i);
 await select(/Back to settings/i);
 await select(/^Back$/i);
 await select(/Enter game/i);
 await wait('window.civ2SwitchDialog && window.civ2SwitchDialog.choices.length>0',180000);
 await shot('native-menu');
 await reflow('engine-menu');
 console.log('Real WASM main menu:',await evaluate('window.civ2SwitchDialog'));
 // Advance each real engine dialog through the scanner, not the host API.
 const setupRules=[
   [/OpenCiv2/i,/Start a New Game/i],
   [/Choose Size of World/i,/^Custom/i],
   [/Difficulty/i,/Chieftain/i],
   [/Number of Rivals/i,/3 Civilizations/i],
   [/Barbarians/i,/Villages Only/i],
   [/Game Rules/i,/Standard Rules/i],
   [/Gender/i,/^Male$/i],
   [/Your Tribe/i,/Romans?/i],
   [/Choose Your City Style/i,/Classical Forum/i]
 ];
 const seen=new Set();
 for(let step=0;step<30;step++){
   await wait('window.civ2SwitchDialog || window.civ2SwitchState?.phase==="unit-input"',120000);
   if(await evaluate('window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog'))break;
   const dialog=await evaluate('window.civ2SwitchDialog');
   if(!dialog)continue;
   console.log('Setup dialog',dialog.title,JSON.stringify(dialog.choices));
   await shot('setup-'+step);
   if(/^Civ Tutorial(?:: (?:Choose a capital site|Found your capital here))?$/.test(dialog.title)&&dialog.text.join(' ').length<240){
     // A short native tutorial must use the available message area, not
     // collapse to a single line with a redundant More button.
     await wait('document.querySelector("#sw-heading")?.textContent==='+JSON.stringify(dialog.title));
     const full=dialog.text.join(' ').replace(/\s+/g,' ').trim();
     await wait(String.raw`document.querySelector("#sw-detail")?.textContent.replace(/\s+/g," ").trim()===`+JSON.stringify(full));
   }
   // CVP3: the name picker (P5): the leader's name typed letter by letter
   // (and the world's size typed in numbers, that of a small world)
   if(/Type In Your Name|Custom World Size/i.test(dialog.title)&&dialog.edits?.length){
     const size=/Size/.test(dialog.title);
     assert.ok(!seen.has(dialog.title),dialog.title+' asked again: '+JSON.stringify(dialog.edits));
     seen.add(dialog.title);
     const pick=async pattern=>{
       for(let attempt=0;attempt<12;attempt++){
         await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent!=="Menu…")');
         const now=await evaluate('[...document.querySelectorAll("#switch-choices button")].map(b=>b.textContent)');
         if(now.some(l=>pattern.test(l))){await select(pattern);await sleep(150);return;}
         if(now.some(l=>/^Next page/.test(l)))await select(/^Next page/);
         else throw Error('Name picker: '+pattern+' not in '+JSON.stringify(now));
       }
       throw Error('Name picker: pages exhausted for '+pattern);
     };
     await wait('window.civ2SwitchDialog?.id==='+dialog.id+' && [...document.querySelectorAll("#switch-choices button")].some(b=>/^Change /.test(b.textContent))',30000);
     for(const [field,text] of size?[['Width','40'],['Height','50']]:[['','Ada']]){
       await pick(new RegExp('^Change '+field));
       for(const ch of text){await pick(size?(ch<'5'?/^0 1 2 3 4$/:/^5 6 7 8 9$/):/^A B C D E F$/);await pick(new RegExp('^'+ch+'$'));}
       await fit();await shot(size?'number-picker':'name-picker');
       const least=await evaluate('Math.min(...[...document.querySelectorAll("#switch-choices button")].map(b=>b.getBoundingClientRect().height))');
       assert.ok(least>=40,'Small choices in the picker: '+least);
       await pick(new RegExp('^Done — '+text+'$'));
     }
     await pick(size?/^Accept: 40, 50$/:/^Accept: Ada$/);
     await wait('window.civ2SwitchDialog?.id!=='+dialog.id,120000);
     continue;
   }
   const rule=setupRules.find(([title])=>title.test(dialog.title));
   const wanted=rule?rule[1]:/^(Continue|OK|Accept default values)$/i;
   const target=dialog.choices.find(c=>wanted.test(c.label));
   assert.ok(target,'Unhandled setup dialog: '+JSON.stringify(dialog));
   if(rule)seen.add(rule[0].source);
   // The host publishes a dialog before the scanner's 100 ms refresh: wait
   // for a rendered choice of this dialog, not an empty transitional panel.
   await wait('window.civ2SwitchDialog?.id==='+dialog.id+
     ' && [...document.querySelectorAll("#switch-choices button")].some(b=>'+JSON.stringify(dialog.choices.map(c=>c.label))+'.includes(b.textContent))',30000);
   // Navigate the native dialog's own pages and the general scanner pages.
   for(let attempt=0;attempt<20;attempt++){
     const labels=await evaluate('[...document.querySelectorAll("#switch-choices button")].map(b=>b.textContent)');
     if(labels.includes(target.label)){
       const exact={test:label=>label===target.label};
       await select(exact);break;
     }
     if(labels.some(l=>/^Next choices/.test(l)))await select(/^Next choices/);
     else if(labels.some(l=>/^Next page/.test(l)))await select(/^Next page/);
     else throw Error('Cannot reach '+target.label+' in '+JSON.stringify(labels));
     if(attempt===19)throw Error('Pagination exhausted for '+target.label);
   }
   await wait('window.civ2SwitchDialog?.id!=='+dialog.id,120000);
 }
 await wait('window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog',120000);
 await wait('document.documentElement.classList.contains("sw-map-active")');
 await fit();await shot('first-turn');
 await reflow('first-turn');
 assert.ok(seen.has('OpenCiv2'));
 assert.ok(seen.has('Your Tribe'));
 assert.ok(seen.has('Type In Your Name'),'The name dialog was not met');
 assert.ok(seen.has('Choose a Custom World Size'),'The world size was not typed');
 assert.ok(seen.has('Choose Your City Style'));
 console.log('Switch-only new game reached first unit turn:',await evaluate('window.civ2SwitchState'));
 // (the name typed with the picker is the game's own)
 assert.equal(await evaluate('window.civ2SwitchLeader'),'Ada','Leader name not typed into the game');
 // Load-time evidence: what the start waited for from the site's art.
 console.log('Art at first unit turn:',JSON.stringify(await evaluate(`(()=>{const d=window.civ2ArtDemand||[],h=window.civ2Hd||{};
   const got=performance.getEntriesByType('resource').filter(e=>e.name.includes('/hd/f/'));
   return {hdFiles:h.files,hdMB:+(h.bytes/1e6).toFixed(1),demanded:d.length,demandedFirstMs:d[0]?.[1],demandedLastMs:d.at(-1)?.[1],
     fetchedFiles:got.length,fetchedMB:+(got.reduce((n,e)=>n+e.decodedBodySize,0)/1e6).toFixed(1),nowMs:Math.round(performance.now()),
     demandList:d.map(x=>x[0])};})()`)));
 // CVUX02: only the main map shown, filling the game's side of the page
 await wait('!!window.civ2SwitchView');
 {
   // (the map placed at once; given the area's shape once the game has laid
   // it out again: both sides filled)
   const measure=async()=>{
     const r=await evaluate(`(()=>{const v=window.civ2SwitchView,c=document.querySelector('#screen').getBoundingClientRect(),
       g=document.querySelector('#game').getBoundingClientRect();return {v,c:[c.left,c.top,c.width],g:[g.left,g.top,g.width,g.height]};})()`);
     const {v}=r,[cl,ct,cw]=r.c,[gl,gt,gw,gh]=r.g,k=cw/v.screenW;
     const left=cl+v.x*k-gl,top=ct+v.y*k-gt,w=v.w*k,h=v.h*k;
     return {left,top,w,h,gw,gh,info:JSON.stringify({view:v,shownAt:[left,top,w,h].map(Math.round),game:[gw,gh].map(Math.round)})};
   };
   let m=await measure();
   assert.ok(m.left>=-1&&m.top>=-1&&m.left+m.w<=m.gw+1&&m.top+m.h<=m.gh+1,'Map not inside the game area '+m.info);
   assert.ok(Math.abs(m.w-m.gw)<=2||Math.abs(m.h-m.gh)<=2,'Map does not fill the game area '+m.info);
   for(let end=Date.now()+8000;Date.now()<end&&!(Math.abs(m.w-m.gw)<=8&&Math.abs(m.h-m.gh)<=8);){await sleep(250);m=await measure();}
   assert.ok(Math.abs(m.w-m.gw)<=8&&Math.abs(m.h-m.gh)<=8,'Map not given the area\'s shape '+m.info);
   console.log('Map only:',m.info);
   await wait('window.civ2SwitchTargets?.tiles.some(t=>t.terrain>=0&&t.box[2]===96&&t.box[3]===48)');
   console.log('New Switch maps start at the engine’s 150% tile zoom, not a CSS crop.');
 }
 // Measure the actual rendered active-unit tile, allowing native map-edge
 // clamping near poles/flat-world edges and the staggered tile parity.
 async function assertActiveMapCentred(){
   const r=await evaluate(`(()=>{const {unit}=window.civ2SwitchState||{},v=window.civ2SwitchView,m=window.civ2SwitchMap;
     const t=window.civ2SwitchTargets?.tiles.find(t=>t.x===unit?.x&&t.y===unit?.y);
     return {unit,v,m,box:t?.box};})()`);
   assert.ok(r.box,'Active unit tile is missing from the visible map: '+JSON.stringify(r));
   const {unit,v,m,box:[x,y,w,h]}=r;
   const dx=Math.abs(x+w/2-v.x-v.w/2),dy=Math.abs(y+h/2-v.y-v.h/2);
   const allowedY=Math.max(0,v.h/2-Math.min(unit.y,m.height-1-unit.y)*h/2)+h*1.5;
   const allowedX=(m.flat?Math.max(0,v.w/2-Math.min(unit.x,m.width-1-unit.x)*w/2):0)+w*1.5;
   assert.ok(dx<=allowedX&&dy<=allowedY,'Active unit not centred within native map bounds: '+JSON.stringify({r,dx,dy,allowedX,allowedY}));
   console.log('Active map centred:',JSON.stringify({unit,dx,dy}));
 }
 await assertActiveMapCentred();
 await shot('map-only');
 // CVQA03: inspect actual revealed terrain, move to a known land tile,
 // then found a city. Reads are observations only; all actions use keys.
 const state=()=>evaluate('window.civ2SwitchState');
 const labels=()=>evaluate('[...document.querySelectorAll("#switch-choices button")].map(b=>b.textContent)');
 // CVP0: the global menu on every screen; music off and on again
 await chooseAcrossPages(/^Menu…$/);
 await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>/^Music: On$/.test(b.textContent))');
 await select(/^Music: On$/);
 await wait('window.civ2SwitchMusic.on===false && [...document.querySelectorAll("#switch-choices button")].some(b=>/^Music: Off$/.test(b.textContent))');
 await select(/^Music: Off$/);
 await wait('window.civ2SwitchMusic.on===true');
 await select(/^Back$/);
 await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Move or attack")');
 async function chooseAcrossPages(pattern){
   for(let page=0;page<8;page++){
     await wait('document.querySelector("#switch-choices button")');
     const visible=await labels();
     if(visible.some(l=>pattern.test(l))){await select(pattern);return;}
     if(visible.some(l=>/^Next page/.test(l)))await select(/^Next page/);
     else throw Error('Missing choice '+pattern+' in '+JSON.stringify(visible));
   }
   throw Error('Choice pagination exhausted: '+pattern);
 }
 // Native tutorial messages can arrive at any point between commands.
 let researchAdvice=false;
 async function settleGameplay(condition,timeout=30000){
   for(let i=0;i<24;i++){
     await wait('('+condition+') || !!window.civ2SwitchDialog',timeout);
     const dialog=await evaluate('window.civ2SwitchDialog');
     if(!dialog){
       if(await evaluate(condition))return;
       continue;
     }
     console.log('Gameplay dialog:',dialog.title,JSON.stringify(dialog.choices));
     // (CVP7: the game's hints name the panel's choices, no key or mouse)
     if(/^Civ (Tutorial|Rules)/i.test(dialog.title)){
       const hint=[dialog.text||[]].flat().join(' ');
       console.log('Tutorial hint:',hint.slice(0,260));
       assert.doesNotMatch(hint,/press '|press the '|\bclick|\bmouse\b|arrow\s+keys|(ORDERS|KINGDOM)\s+menu/i);
     }
     // The host publishes a dialog before the scanner's 100 ms refresh.
     // Wait for a rendered choice belonging to this dialog, not a stale
     // command list or an empty transitional panel.
     const nativeLabels=JSON.stringify(dialog.choices.map(c=>c.label));
     await wait('window.civ2SwitchDialog?.id==='+dialog.id+
       ' && [...document.querySelectorAll("#switch-choices button")].some(b=>'+nativeLabels+'.includes(b.textContent))',timeout);
     // Informational notices acknowledged with Continue: tutorial tips, the
     // save confirmation, and the difficulty/leader summary the native game
     // shows after loading a saved game.
     // (and any message whose only choice is Continue: the game's random
     // reports, e.g. Bede's history of the richest civilizations)
     const notice=/^(Civ Tutorial|Game saved\.?$|Difficulty Level:)/i.test(dialog.title)||
       (dialog.choices.length===1&&dialog.choices[0].label==='Continue');
     if(notice&&dialog.choices.some(c=>c.label==='Continue')){
       await chooseAcrossPages(/^Continue$/);
     }else if(/Which discovery should/i.test(dialog.title)){
       // (the science advisor's advice, a separate game window, offered here)
       if(dialog.note){
         researchAdvice=true;console.log('Research advice offered:',JSON.stringify(dialog.note));
         assert.ok((await labels()).includes("Read advisor's advice"),'Advice not offered: '+JSON.stringify(await labels()));
       }
       const target=dialog.choices.find(c=>/^Alphabet$/i.test(c.label))||
         dialog.choices.find(c=>c.index>=0&&c.index<10000);
       assert.ok(target,'No available research choice');
       for(let page=0;page<20;page++){
         const visible=await labels();
         if(visible.includes(target.label)){await select({test:l=>l===target.label});break;}
         if(visible.some(l=>/^Next choices/.test(l)))await select(/^Next choices/);
         else if(visible.some(l=>/^Next page/.test(l)))await select(/^Next page/);
         else throw Error('Research choice unreachable: '+target.label);
         if(page===19)throw Error('Research pagination exhausted');
       }
     }else throw Error('Unexpected gameplay dialog: '+JSON.stringify(dialog));
     await wait('window.civ2SwitchDialog?.id!=='+dialog.id,timeout);
   }
   throw Error('Gameplay dialog limit reached: '+condition);
 }
 // CVP2: the menu mirror, on the first turn while the settler has its moves.
 // Unit orders are the game's own Orders menu as it stands for this unit;
 // View's zoom runs through the game's menu command; End turn now ends the
 // turn with the unit's moves unused (D8).
 {
   const unitReady='window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog';
   await settleGameplay(unitReady);
   await chooseAcrossPages(/^Unit orders$/);
   await wait('document.querySelector("#sw-heading")?.textContent==="Unit orders" && window.civ2SwitchMenu?.some(i=>i.menu===4&&i.enabled)',15000);
   const menu=await evaluate('window.civ2SwitchMenu.filter(i=>i.menu===4&&i.enabled&&i.command!==0x490).map(i=>i.label)');
   const orders=await labels();
   assert.ok(orders.some(l=>menu.includes(l))&&!orders.includes('Wait for later'),'Unit orders are not the game\'s Orders menu: '+JSON.stringify({orders,menu}));
   await fit();await shot('unit-orders-mirror');
   await reflow('unit-orders');
   console.log('Unit orders from the game\'s menu:',menu);
   await chooseAcrossPages(/^Back to command council$/);
   await chooseAcrossPages(/^Explore map — browse only$/);
   await chooseAcrossPages(/^Zoom and map view$/);
   const resultBefore=await evaluate('window.civ2SwitchResult?.serial||0');
   await chooseAcrossPages(/^Zoom Out$/);
   await wait('window.civ2SwitchResult?.serial>'+resultBefore+' && window.civ2SwitchResult.command===100000+0x311',30000);
   assert.equal(await evaluate('window.civ2SwitchResult.done'),true,'Zoom Out was refused');
   await settleGameplay(unitReady,60000);
   await shot('zoomed-out');
   await chooseAcrossPages(/^Zoom In$/);
   await settleGameplay(unitReady,60000);
   await chooseAcrossPages(/^Back to exploring$/);
   await chooseAcrossPages(/^Back to command council$/);
   const turn0=(await state()).turn;
   await chooseAcrossPages(/^End turn now$/);
   await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>/^End turn now — /.test(b.textContent))');
   await fit();await shot('end-turn-confirm');
   await chooseAcrossPages(/^End turn now — /);
   await settleGameplay('('+unitReady+') && window.civ2SwitchState.turn>'+turn0,180000);
   console.log('End turn now: turn',turn0,'→',(await state()).turn);
 }
 // CVP3: a checkbox dialog (the game's Game Options): a box toggled, Done;
 // reopened, the game kept it; then put back
 {
   const unitReady='window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog';
   const slide='window.civ2SwitchDialog?.choices.find(c=>/^Fast unit slide/.test(c.label))';
   const openOptions=async()=>{
     await chooseAcrossPages(/^Menu…$/);
     await chooseAcrossPages(/^Game options$/);
     await chooseAcrossPages(/^Game Options$/);
     await wait(slide+'?.checked!==undefined',30000);
   };
   await openOptions();
   const before=await evaluate(slide+'.checked');
   await chooseAcrossPages(/^Fast unit slide\.?: (On|Off)$/);
   await wait(slide+'.checked==='+!before,15000);
   await fit();await shot('game-options');
   await chooseAcrossPages(/^Done$/);
   await settleGameplay(unitReady,60000);
   await openOptions();
   assert.equal(await evaluate(slide+'.checked'),!before,'Game Options did not keep the toggled box');
   await chooseAcrossPages(/^Fast unit slide\.?: (On|Off)$/);
   await wait(slide+'.checked==='+before,15000);
   await chooseAcrossPages(/^Done$/);
   await settleGameplay(unitReady,60000);
   console.log('Game Options toggled and kept: Fast unit slide',before,'→',!before,'→',before);
 }
 // CVP4: map targets (P3) on the real map. Browse: a row highlighted is
 // outlined on the map. Go to a tile: a tile one move away chosen through
 // its row, then the tile; the settler goes there by the game's own Go To.
 {
   const unitReady='window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog';
   await settleGameplay(unitReady);
   await wait('window.civ2SwitchTargets?.tiles.filter(t=>t.terrain>=0).length>8',30000);
   await chooseAcrossPages(/^Explore map — browse only$/);
   // Pan using the actual scan menu, leave it idle, and verify no automatic
   // recentering occurs until the explicit Center command is selected.
   const panUnit=(await state()).unit;
   const panLabels=await labels();
   let pan=panLabels.find(l=>/^Pan /.test(l));
   if(!pan){
     for(let i=0;i<6&&!pan&&(await labels()).some(l=>/^Next page/.test(l));i++){
       await select(/^Next page/);pan=(await labels()).find(l=>/^Pan /.test(l));
     }
   }
   assert.ok(pan,'No nearby revealed tile offered for panning');
   await select({test:l=>l===pan});
   await wait('window.civ2SwitchFocus && (window.civ2SwitchFocus.x!=='+panUnit.x+' || window.civ2SwitchFocus.y!=='+panUnit.y+')');
   const panFocus=await evaluate('window.civ2SwitchFocus');
   await sleep(1200);
   assert.deepEqual(await evaluate('window.civ2SwitchFocus'),panFocus,'Manual pan was overridden while scanning');
   assert.equal((await state()).unit.id,panUnit.id);
   assert.equal((await state()).unit.x,panUnit.x);
   assert.equal((await state()).unit.y,panUnit.y);
   await chooseAcrossPages(/^Center map on active unit$/);
   await wait('window.civ2SwitchFocus?.x==='+panUnit.x+' && window.civ2SwitchFocus?.y==='+panUnit.y);
   await assertActiveMapCentred();
   await chooseAcrossPages(/^Browse tiles on the map$/);
   await wait('document.querySelector("#sw-heading")?.textContent==="Choose a tile"');
   await press('Space');
   await wait('document.querySelectorAll("#sw-targets polygon").length>0',5000);
   await fit();await shot('map-target-row');
   console.log('Map target outlined:',await evaluate('document.querySelector("#switch-choices button.switch-focus")?.textContent'),
     await evaluate('document.querySelectorAll("#sw-targets polygon").length'));
   await chooseAcrossPages(/^Back$/);
   await chooseAcrossPages(/^Back to command council$/);
   const s0=await state(), map=await evaluate('window.civ2SwitchMap');
   const near=await evaluate('window.civ2SwitchTargets.tiles');
   const legal=legalTargets('goto',{...(await evaluate('window.civ2SwitchTargets')),tiles:near},s0.unit,map);
   // (one move away; open ground first, which a settler crosses in one turn)
   const oneMove=legal.filter(t=>{const o=tileOffset(s0.unit,t,map);return (Math.abs(o.dx)+Math.abs(o.dy))/2===1;});
   const target=oneMove.find(t=>[0,1,2,6].includes(t.terrain))||oneMove[0];
   assert.ok(target,'No land tile one move away in view');
   const {dx,dy}=tileOffset(s0.unit,target,map);
   await chooseAcrossPages(/^Move or attack$/);
   await chooseAcrossPages(/^Go to a farther tile$/);
   await wait('document.querySelector("#sw-heading")?.textContent==="Choose a tile"');
   const tileLabel=new RegExp('^'+targetDirection(dx,dy)+' — ');
   if(legal.length>8){
     const rowLabel=new RegExp('^'+(dy?'Row '+Math.abs(dy)+(dy<0?' north':' south'):'Your row')+' — ');
     await chooseAcrossPages(rowLabel);
   }
   await chooseAcrossPages(tileLabel);
   const command=2000000+target.y*4096+target.x;
   // Go To can reveal a village or another informational notice before the
   // engine publishes its command result. Acknowledge actual game notices
   // via the scanner, then still require the exact command and success.
   await settleGameplay('window.civ2SwitchResult?.command==='+command,30000);
   assert.equal(await evaluate('window.civ2SwitchResult.done'),true,'Go to a tile was refused');
   // (still active there, or the game moved on with the settler on that tile)
   await settleGameplay('('+unitReady+') && ((window.civ2SwitchState.unit.id==='+s0.unit.id+' && window.civ2SwitchState.unit.x==='+target.x+' && window.civ2SwitchState.unit.y==='+target.y+')'+
     ' || (window.civ2SwitchState.unit.id!=='+s0.unit.id+' && window.civ2SwitchTargets.tiles.some(t=>t.x==='+target.x+' && t.y==='+target.y+' && t.unitOwner==='+s0.unit.owner+')))',180000);
   await fit();await shot('goto-tile');
   console.log('Go to a tile:',s0.unit.x+','+s0.unit.y,'→',target.x+','+target.y,'('+targetDirection(dx,dy)+', '+legal.length+' legal targets)');
 }
 const start=await state();
 const previousMove=await evaluate('window.civ2SwitchMoved?.serial||0');
 assert.equal(start.phase,'unit-input');
 await select(/^Inspect nearby terrain$/);
 await wait('document.querySelector("#switch-choices button")?.textContent.startsWith("Current tile ")');
 const currentTerrain=await evaluate('window.civ2SwitchTiles.find(t=>t.x==='+start.unit.x+' && t.y==='+start.unit.y+')');
 assert.ok(currentTerrain,'Current square is not in the terrain inspector');
 const currentLabel=tileLabel(currentTerrain).replace(/^Tile /,'Current tile ');
 assert.equal((await labels())[0],currentLabel);
 assert.equal(await evaluate('document.querySelector("#switch-choices .switch-focus")?.textContent||""'),'','Terrain inspector skipped the neutral stop');
 await press('Space');
 await wait('document.querySelector("#switch-choices .switch-focus")?.textContent==='+JSON.stringify(currentLabel));
 const split=await evaluate('({text:document.querySelector("#switch-status").textContent,visualHidden:document.querySelector("#switch-status").lastElementChild?.getAttribute("aria-hidden")})');
 assert.ok(split.text.startsWith(currentLabel+' Choice 1 of '),'Status label/position run together: '+split.text);
 assert.equal(split.visualHidden,'true');
 await fit();await shot('inspect-terrain');
 await chooseAcrossPages(/^Back to orders$/);
 await select(/^Move or attack$/);
 const directions=['North','North-east','East','South-east','South','South-west','West','North-west'];
 const offsets=[[0,-2],[1,-1],[2,0],[1,1],[0,2],[-1,1],[-2,0],[-1,-1]];
 const tiles=await evaluate('window.civ2SwitchTiles');
 const candidates=offsets.map(([dx,dy],i)=>({i,tile:tiles.find(t=>t.x===start.unit.x+dx&&t.y===start.unit.y+dy)}))
   .filter(d=>d.tile&&d.tile.terrain>=0&&d.tile.terrain<10)
   .sort((a,b)=>Number([4,5,8,9].includes(a.tile.terrain))-Number([4,5,8,9].includes(b.tile.terrain)));
 assert.ok(candidates.length,'No revealed neighbouring land tile');
 let moved=false;
 for(const candidate of candidates){
   const prefix=directions[candidate.i]+' — ';
   let found=false;
   for(let page=0;page<8;page++){
     const visible=await labels();
     if(visible.some(l=>l.startsWith(prefix))){
       await selectAfterPause({test:l=>l.startsWith(prefix)});found=true;break;
     }
     // (more than four moves: the row holding this direction first)
     const row=visible.find(l=>/^(Northward|East or west|Southward): /.test(l)&&l.split(': ')[1].split(', ').includes(directions[candidate.i]));
     if(row)await select({test:l=>l===row});
     else if(visible.some(l=>/^Other directions/.test(l)))await select(/^Other directions/);
     else if(visible.some(l=>/^Next page/.test(l)))await select(/^Next page/);
     else break;
   }
   assert.ok(found,'Direction not reachable: '+prefix);
   // The engine reports actual post-move coordinates even when the
   // movement allowance is exhausted and another unit becomes active.
   const completed='window.civ2SwitchMoved?.serial>'+previousMove+
     ' && window.civ2SwitchMoved.id==='+start.unit.id+
     ' && window.civ2SwitchMoved.x==='+candidate.tile.x+
     ' && window.civ2SwitchMoved.y==='+candidate.tile.y;
   for(let retry=0;retry<8;retry++){
     // (a move that ends the turn reports after the other civilizations' turns)
     await wait('('+completed+') || !!window.civ2SwitchDialog || (window.civ2SwitchState?.phase==="unit-input" && window.civ2SwitchState.unit.id==='+start.unit.id+')',120000);
     if(await evaluate(completed)){moved=true;break;}
     const dialog=await evaluate('window.civ2SwitchDialog');
     if(dialog){
       // (tutorial tips, and the game's random Continue-only reports: a village's scrolls, ...)
       assert.ok((/^Civ Tutorial/i.test(dialog.title)&&dialog.choices.some(c=>c.label==='Continue'))||
         (dialog.choices.length===1&&dialog.choices[0].label==='Continue'),'Unexpected movement dialog '+JSON.stringify(dialog));
       await select(/^Continue$/);
       await wait('window.civ2SwitchDialog?.id!=='+dialog.id,15000);
     }else await sleep(250);
   }
   if(moved){
     const result=await evaluate('window.civ2SwitchResult');
     assert.ok(result&&result.done&&result.command===candidate.i+1,'Move result not reported: '+JSON.stringify(result));
     break;
   }
   const now=await state();
   assert.equal(now?.unit?.id,start.unit.id,'Active unit changed without a verified move');
   if((await labels()).includes('Move or attack'))await select(/^Move or attack$/);
 }
 assert.ok(moved,'No movement to a revealed land tile was verified');
 await settleGameplay('window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog');
 await assertActiveMapCentred();
 await fit();await shot('unit-moved');
 // The engine may republish the active unit just after a move; the panel
 // then correctly returns to the command council. Open Unit orders and
 // confirm the submenu is showing, reopening it if the panel reset.
 async function openUnitOrders(){
   for(let i=0;i<5;i++){
     if((await labels()).includes('Move or attack'))await select(/^Unit orders$/);
     try{await wait('document.querySelector("#sw-heading")?.textContent==="Unit orders" && window.civ2SwitchMenu?.some(i=>i.menu===4&&i.enabled)',3000);return;}catch{}
   }
   throw Error('Unit orders did not open: '+JSON.stringify(await labels()));
 }
 // Locate a settler capable of founding a city using the ordinary Wait
 // command; never alter engine state directly or inject commands.
 // (other units are skipped, not waited: a village can give the moved
 // settler's tile a unit of its own, e.g. mercenaries, and Wait would keep
 // returning to it; with every unit done, the turn ends and the search goes on)
 for(let i=0;i<16;i++){
   if(await evaluate('window.civ2SwitchCanFound && window.civ2SwitchState?.phase==="unit-input"'))break;
   if((await state())?.phase==='player-input'){
     await chooseAcrossPages(/^End turn$/);
   }else{
     await openUnitOrders();
     await chooseAcrossPages(/^Skip Turn$/);
   }
   await settleGameplay('["unit-input","player-input"].includes(window.civ2SwitchState?.phase) && !window.civ2SwitchDialog',120000);
 }
 assert.ok(await evaluate('window.civ2SwitchCanFound'),'No eligible active settler');
 const beforeCities=await evaluate('window.civ2SwitchCities');
 const site=(await state()).unit;
 await openUnitOrders();
 await chooseAcrossPages(/^Found city$/);
 await wait('document.querySelector("#switch-choices")?.textContent.includes("Found city with default name")');
 await shot('found-city-confirmation');
 await select(/^Found city with default name$/);
 // Founding may finish the last unit's orders and trigger native tutorial
 // messages before the next human snapshot. Acknowledge only known tutorials,
 // using the scanner, and still require the real city at the founding site.
 const cityExists='window.civ2SwitchCities?.some(c=>c.x==='+site.x+' && c.y==='+site.y+')';
 await settleGameplay(cityExists);
 const cities=await evaluate('window.civ2SwitchCities');
 assert.equal(cities.length,beforeCities.length+1);
 console.log('Verified actual movement and city creation:',cities);
 await shot('city-founded');
 // CVQA04: verify actual engine changes, not just a confirmation screen.
 const ready='["unit-input","player-input"].includes(window.civ2SwitchState?.phase) && !window.civ2SwitchDialog';
 async function openChoice(pattern){
   for(let i=0;i<40;i++){
     await wait('document.querySelector("#switch-choices button")');
     const visible=await labels();
     if(visible.some(l=>pattern.test(l))){await select(pattern);return;}
     if(visible.some(l=>/^Next page/.test(l)))await select(/^Next page/);
     else if(visible.some(l=>/^Next choices/.test(l)))await select(/^Next choices/);
     else throw Error('Cannot reach '+pattern+' in '+JSON.stringify(visible));
   }
   throw Error('Pagination exhausted for '+pattern);
 }
 // Economy menus can have two pagination levels: visit all visible pages
 // of an economy group before advancing to the next group.
 async function chooseEconomy(label){
   for(let group=0;group<30;group++){
     for(let page=0;page<8;page++){
       const visible=await labels();
       if(visible.includes(label)){await select({test:l=>l===label});return;}
       if(visible.some(l=>/^Next choices/.test(l))){await select(/^Next choices/);break;}
       if(visible.some(l=>/^Next page/.test(l)))await select(/^Next page/);
       else throw Error('Economy choice unreachable: '+label+' '+JSON.stringify(visible));
       if(page===7)throw Error('Economy display pagination exhausted');
     }
   }
   throw Error('Economy groups exhausted: '+label);
 }
 await settleGameplay(ready);
 await wait('document.querySelector("#switch-choices")?.textContent.includes("Empire management")');
 const city=cities.find(c=>c.x===site.x&&c.y===site.y);
 assert.ok(city);
 const builds=await evaluate('window.civ2SwitchProduction');
 const build=builds.find(p=>p.city===city.slot&&p.item!==city.building);
 assert.ok(build,'No alternative city production');
 await openChoice(/^Empire management$/);
 // Turn briefing uses only the new player-owned mirror facts. Reading it
 // does not consume a unit movement, turn, gold or stored city resources.
 const beforeBrief=await evaluate('JSON.stringify({turn:window.civ2SwitchState.turn,unit:window.civ2SwitchState.unit,cities:window.civ2SwitchCities,empire:window.civ2SwitchEmpire})');
 assert.equal(typeof city.disorder,'boolean','engine publishes owned city disorder');
 assert.ok(Number.isInteger(await evaluate('window.civ2SwitchEmpire.damagedUnits')),'engine publishes damaged owned units');
 await openChoice(/^Turn briefing$/);
 await wait('document.querySelector("#switch-heading")?.textContent === "Turn briefing" || document.querySelector("#switch-choices")?.textContent.includes("Read turn summary")');
 await fit();await shot('turn-briefing');
 await openChoice(/^Read turn summary$/);
 await openChoice(/^Back to management$/);
 assert.equal(await evaluate('JSON.stringify({turn:window.civ2SwitchState.turn,unit:window.civ2SwitchState.unit,cities:window.civ2SwitchCities,empire:window.civ2SwitchEmpire})'),beforeBrief,'reading the briefing changed game state');
 // A briefing entry opens the existing city council and returns to the briefing.
 await openChoice(/^Turn briefing$/);
 const cityAttention=city.disorder?city.name+' — civil disorder':city.size>1&&city.food===0?city.name+' — no food stored':null;
 if(cityAttention)await openChoice({test:l=>l===cityAttention});
 else {
   await openChoice(/^Review your cities$/);
   await openChoice({test:l=>l.startsWith(city.name+', population ')});
 }
 await wait('window.civ2SwitchCityWindow?.slot==='+city.slot+' && document.documentElement.classList.contains("sw-city-active")');
 await openChoice(/^Back to briefing$/);
 await wait('window.civ2SwitchCityWindow?.slot!=='+city.slot+' && document.querySelector("#switch-choices")?.textContent.includes("Read turn summary")');
 await openChoice(/^Back to management$/);
 await openChoice(/^Your cities$/);
 await openChoice({test:l=>l.startsWith(city.name+', population ')});
 await wait('document.documentElement.classList.contains("sw-city-active")');
 await fit();await shot('city-council');
 await openChoice(/^Change production$/);
 const buildLabel=build.name+', '+build.retained+' of '+build.cost+' shields after change';
 await chooseEconomy(buildLabel);
 await wait('document.querySelector("#switch-choices")?.textContent.includes("Confirm ")');
 await shot('production-confirm');
 await openChoice({test:l=>l==='Confirm '+buildLabel});
 await settleGameplay('window.civ2SwitchCities?.some(c=>c.id==='+city.id+' && c.building==='+build.item+')');
 console.log('Verified production change:',build);
 await openChoice(/^Back$/);
 // CVP5: the game's own city window, driven from the panel
 {
   const cw=async()=>evaluate('window.civ2SwitchCityWindow');
   await wait('window.civ2SwitchCityWindow?.slot==='+city.slot,30000);
   let w=await cw();
   console.log('City window:',JSON.stringify({specialists:w.specialists,tiles:w.tiles.length,worked:w.tiles.filter(t=>t.worked).map(t=>t.index),supported:w.supported.map(u=>u.name),present:w.present.map(u=>u.name)}));
   assert.equal(w.tiles.length>=9,true,'City tiles not published');
   // Worked tiles: free the worked tile (its citizen becomes a specialist), then work it again
   const worked=w.tiles.find(t=>t.worked&&t.index!==20);
   assert.ok(worked,'No worked tile');
   const map=await evaluate('window.civ2SwitchMap');
   const {dy}=tileOffset(city,worked,map);
   const rowLabel=new RegExp('^'+(dy?'Row '+Math.abs(dy)+(dy<0?' north':' south'):'Your row')+' — ');
   await openChoice(/^Worked tiles$/);
   await openChoice(rowLabel);
   await openChoice({test:l=>/ — worked$/.test(l)});
   await settleGameplay('window.civ2SwitchCityWindow?.specialists===1',60000);
   w=await cw();
   assert.equal(w.tiles.find(t=>t.index===worked.index).worked,false,'Tile still worked');
   await fit();await shot('city-tiles');
   await openChoice(/^Back to rows$/);
   await openChoice(rowLabel);
   await openChoice({test:l=>/ — not worked$/.test(l)&&l.startsWith(targetDirection(tileOffset(city,worked,map).dx,dy)+' ')});
   await settleGameplay('window.civ2SwitchCityWindow?.specialists===0',60000);
   console.log('Worked tile freed and worked again:',worked.index,'('+targetDirection(tileOffset(city,worked,map).dx,dy)+')');
   const backToCity={test:l=>l==='Back to '+city.name};
   await openChoice(backToCity);
   // Citizens and units read
   await openChoice(/^Citizens — /);
   await openChoice(/^Read citizens$/);
   await openChoice(backToCity);
   await openChoice(/^Units \(/);
   console.log('City units:',JSON.stringify((await labels()).filter(l=>/^(Supported|In the city): /.test(l))));
   await openChoice(backToCity);
   // Buy: the game's own price dialog, answered without buying
   await openChoice(/^Buy /);
   await wait('window.civ2SwitchDialog',30000);
   const buy=await evaluate('window.civ2SwitchDialog');
   console.log('Buy dialog:',buy.title,JSON.stringify(buy.text||'').slice(0,200),JSON.stringify(buy.choices));
   // (the treasury as the game's own price dialog states it)
   const treasury=Number((JSON.stringify(buy.text||'').match(/Treasury: (\d+)/)||[])[1]);
   const offered=(await labels()).filter(l=>l!=='Menu…'&&!/^Next page/.test(l)&&!/^Read /.test(l));
   const no=offered.find(l=>/^(No|Cancel|OK|Continue)\b/i.test(l)||/\b(not|never)\b/i.test(l))||(offered.length===1?offered[0]:null);
   assert.ok(no,'No way to decline the purchase: '+JSON.stringify(offered));
   await openChoice(new RegExp('^'+no.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$'));
   await wait('!window.civ2SwitchDialog',30000);
   if(Number.isFinite(treasury)){
     await settleGameplay('window.civ2SwitchEmpire?.gold==='+treasury,30000);
     console.log('Purchase declined; treasury still',treasury);
   }
   // Rename through the name picker
   await openChoice(/^Rename city$/);
   await wait('window.civ2SwitchDialog?.edits?.length',30000);
   const pick=async pattern=>openChoice(pattern);
   await pick(/^Change /);
   for(const ch of 'Ada'){await pick(/^A B C D E F$/);await pick(new RegExp('^'+ch+'$'));}
   await pick(/^Done — Ada$/);
   await pick(/^Accept: Ada$/);
   await settleGameplay('window.civ2SwitchCities?.some(c=>c.id==='+city.id+' && c.name==="Ada")',60000);
   console.log('City renamed by switch:',city.name,'→ Ada');
   city.name='Ada';
   await wait('window.civ2SwitchCityWindow?.slot==='+city.slot,30000);
 }
 // Back from city council, city list, management; the city window closes.
 await openChoice(/^Back to cities$/);
 await wait('window.civ2SwitchCityWindow?.slot===-1',30000);
 console.log('City window closed');
 await openChoice(/^Back to orders$/);
 await openChoice(/^Research$/);
 await wait('document.documentElement.classList.contains("sw-research-active")');
 const research=await evaluate('window.civ2SwitchResearch');
 const advance=research.find(a=>!a.current);
 assert.ok(advance,'No alternative research available');
 await fit();await shot('research-council');
 await chooseEconomy(advance.name);
 await openChoice({test:l=>l==='Confirm '+advance.name});
 await settleGameplay('window.civ2SwitchResearch?.some(a=>a.advance==='+advance.advance+' && a.current)');
 console.log('Verified research change:',advance);
 await openChoice(/^Back$/);
 // CVP7: the switch edition's tutorial and wording are what the game reads
 {
   const texts=await evaluate('(()=>{const read=n=>new TextDecoder("windows-1252").decode(window.civ2Fs.get("/data/text/"+n)||new Uint8Array(0));const t=read("TUTORIAL.TXT"),d=read("DESCRIBE.TXT");return {hint:t.includes("choose \\"Unit orders\\", then"),old:/arrow keys|ORDERS menu/.test(t),describe:d.length,patched:d.includes("choose \\"Unit orders\\", then \\"Disband\\""),left:/Orders menu/.test(d)}})()');
   console.log('Switch edition texts:',JSON.stringify(texts));
   assert.ok(texts.hint&&!texts.old&&texts.patched&&!texts.left&&texts.describe>10000,'The game does not have the switch texts');
 }
 // CVP6: the game's own report windows read through the panel, and the tax rates
 {
   const esc=t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
   const closeWindow=async()=>{
     console.log('Window controls:',JSON.stringify(await evaluate('window.civ2SwitchWindow.controls')));
     const buttons=await evaluate('window.civ2SwitchWindow.controls.filter(c=>c.kind===6&&c.enabled).map(c=>c.label.replace(/&/g,""))');
     const close=buttons.find(b=>/^(close|ok|done)$/i.test(b))||buttons.at(-1);
     assert.ok(close,'No button to close the window');
     await openChoice(new RegExp('^'+esc(close)+'$'));
     await wait('!window.civ2SwitchWindow',30000);
     await settleGameplay(ready);
   };
   await openChoice(/^Advisors$/);
   await openChoice(/^City Status/i);
   await wait('window.civ2SwitchWindow?.kind===1 && window.civ2SwitchWindow.texts.length>0 && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Read whole report")',30000);
   const report=await labels();
   console.log('City Status report:',JSON.stringify(report.slice(0,10)));
   // (the whole report: its lines run on over the panel's pages)
   const reportText=await evaluate('window.civ2SwitchWindow.texts.map(t=>t.text).join(" | ")');
   console.log('City Status text:',reportText.slice(0,400));
   assert.ok(reportText.includes(city.name),'City Status does not name '+city.name);
   await fit();await shot('report-city-status');
   await closeWindow();
   await openChoice(/^Back to management$/);
   await openChoice(/^Kingdom$/);
   await openChoice(/^Tax Rate/i);
   await wait('window.civ2SwitchWindow?.kind===2 && !!window.civ2SwitchWindow.rates && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Read rates")',30000);
   const r0=await evaluate('window.civ2SwitchWindow.rates');
   const up=r0.tax<r0.max, want=up?r0.tax+1:r0.tax-1;
   await fit();await shot('tax-rates');
   await openChoice(new RegExp('^Tax '+r0.tax*10+'%.* — '+(up?'raise':'lower')+' to '+want*10+'%$'));
   await wait('window.civ2SwitchWindow?.rates?.tax==='+want+' && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent.startsWith("Tax '+want*10+'%"))',30000);
   const r1=await evaluate('window.civ2SwitchWindow.rates');
   await closeWindow();
   await settleGameplay('window.civ2SwitchEmpire?.taxRate==='+want*10,60000);
   console.log('Tax rate set by switch:',JSON.stringify(r0),'→',JSON.stringify(r1));
   // CVP6 part 2: the throne room looked at from Kingdom; then, on this test
   // page only, two improvements earned: the same section chosen by switch
   // both times, so the second offers it one level up
   const throneShown=stage=>'window.civ2SwitchWindow?.kind===3 && window.civ2SwitchWindow.report==='+stage+' && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Read message")';
   const throneDone=async()=>{await openChoice(/^Continue$/);await wait('!window.civ2SwitchWindow || window.civ2SwitchWindow.kind!==3 || window.civ2SwitchWindow.report===1',30000);};
   await openChoice(/throne room/i);
   await wait(throneShown(3),60000);
   await fit();await shot('throne-room-view');
   await throneDone();
   await settleGameplay(ready);
   let piece='',next='';
   for(let round=0;round<2;round++){
     assert.ok(await evaluate('window.civ2SwitchCommand(window.civ2SwitchState.generation,26)'),'Throne improvement refused');
     await wait(throneShown(0),60000);
     const message=await evaluate('window.civ2SwitchWindow.texts.map(t=>t.text).join(" ")');
     await throneDone();
     await wait(throneShown(1),60000);
     const pieces=await evaluate('window.civ2SwitchWindow.controls.filter(c=>c.enabled&&c.label!=="Continue").map(c=>c.label)');
     console.log('Throne room choice:',message.slice(0,160),JSON.stringify(pieces));
     // (a new room has some sections at level 1 already: the next offer is one level up)
     if(!round){
       piece=pieces[0].split(' (')[0];
       const to=+(pieces[0].match(/level (\d) of 4\)$/)?.[1]||pieces[0].match(/ to (\d) of 4\)$/)?.[1]);
       next=piece+' (level '+to+' to '+(to+1)+' of 4)';
       await fit();await shot('throne-room-choice');
     }
     else assert.ok(pieces.includes(next),'Throne section not raised: '+next+' '+JSON.stringify(pieces));
     await openChoice(new RegExp('^'+esc(piece)+' \\('));
     await wait(throneShown(2),60000);
     await throneDone();
     await wait('!window.civ2SwitchWindow',30000);
     await settleGameplay(ready);
   }
   console.log('Throne room by switch: '+piece+' raised twice, offered next as '+next);
   // CVP8: the spaceship (a ready one, on this test page only): its status
   // read, Launch declined, then launched and the flight closed; and the city
   // view, one of the windows with nothing but Continue
   const shown=kind=>'window.civ2SwitchWindow?.kind==='+kind+' && [...document.querySelectorAll("#switch-choices button")].some(b=>/^(Close|Continue)$/.test(b.textContent))';
   assert.ok(await evaluate('window.civ2SwitchCommand(window.civ2SwitchState.generation,27)'),'Spaceship refused');
   const answered=await evaluate('window.civ2SwitchResult?.serial||0');
   await wait('('+shown(5)+') || (window.civ2SwitchResult?.serial||0)>'+answered,60000);
   assert.ok(await evaluate(shown(5)),'The spaceship window did not open');
   console.log('Spaceship:',JSON.stringify(await evaluate('window.civ2SwitchWindow.texts.map(t=>t.text)')));
   await fit();await shot('spaceship');
   await openChoice(/^Launch$/);
   await openChoice(/^Cancel$/);
   await openChoice(/^Launch$/);
   await openChoice(/^Confirm: Launch the spaceship$/);
   for(let i=0;i<4;i++){
     // (a film of the launch where the game has one, then the flight)
     await wait('('+shown(5)+' && !window.civ2SwitchWindow.controls.some(c=>c.index===1)) || ('+shown(6)+') || !!window.civ2SwitchDialog || ('+ready+' && !window.civ2SwitchWindow)',60000);
     if(await evaluate('!!window.civ2SwitchDialog')){await settleGameplay('!window.civ2SwitchDialog',60000);continue;}
     if(await evaluate('!window.civ2SwitchWindow'))break;
     const serial=await evaluate('window.civ2SwitchWindow.serial');
     console.log('After the launch: window kind',await evaluate('window.civ2SwitchWindow.kind'));
     await shot('spaceship-launched-'+i);
     await openChoice(/^(Close|Continue)$/);
     await wait('window.civ2SwitchWindow?.serial!=='+serial,30000);
   }
   await settleGameplay(ready+' && !window.civ2SwitchWindow',60000);
   assert.ok(await evaluate('window.civ2SwitchCommand(window.civ2SwitchState.generation,28)'),'City view refused');
   const viewed=await evaluate('window.civ2SwitchResult?.serial||0');
   await wait('('+shown(6)+') || (window.civ2SwitchResult?.serial||0)>'+viewed,60000);
   if(await evaluate(shown(6))){
     await fit();await shot('city-view');
    const title=await evaluate('window.civ2SwitchWindow.texts.map(t=>t.text).join(" ")');
    console.log('City view says:',title);
    assert.match(title,/^\S.*: .*\d/,'The city view does not say its city and year');
     await openChoice(/^Continue$/);
     await wait('!window.civ2SwitchWindow',30000);
     console.log('City view left by switch');
   }else console.log('City view: not shown (no pictures for it)');
   await settleGameplay(ready);
   // The words of the end of the game and of a wonder's film: each caption
  // waits for Continue, is read again on request, and is what the panel says
  for(const [command,name,least,words] of [[29,'Another nation reaches Alpha Centauri',5,/Alpha.*CIVILIZATION/s],
      [30,'The last rival destroyed',2,/Babylonians.*rules the whole planet/s],[31,"A wonder's film",1,/Pyramids/]]){
    // (the films come in the background after the start: the game has none until then)
    if(command===31)await wait('!!window.civ2OwnWonders',60000);
    assert.ok(await evaluate('window.civ2SwitchCommand(window.civ2SwitchState.generation,'+command+')'),name+' refused');
    const before=await evaluate('window.civ2SwitchResult?.serial||0'), said=[];
    for(let i=0;i<12;i++){
      await wait('('+shown(6)+') || (window.civ2SwitchResult?.serial||0)>'+before,60000);
      if(!await evaluate(shown(6)))break;
      const serial=await evaluate('window.civ2SwitchWindow.serial');
      const text=await evaluate('window.civ2SwitchWindow.texts.map(t=>t.text.replace(/\\s+/g," ").trim()).join(" ")');
      if(text)said.push(text);
      if(i===0){
        await fit();await shot('scene-'+command);
        // (its window whole beside the panel, not behind it)
        const place=await evaluate('(()=>{const p=window.civ2SwitchWindow.place,v=window.civ2SwitchView,c=document.getElementById("screen").getBoundingClientRect(),a=document.getElementById("screen").parentElement.getBoundingClientRect();if(!p)return null;const k=c.width/v.screenW;return {l:c.left+p.x*k-a.left,r:a.right-(c.left+(p.x+p.w)*k),t:c.top+p.y*k-a.top,b:a.bottom-(c.top+(p.y+p.h)*k)};})()');
        assert.ok(place&&Object.values(place).every(n=>n>=-2),name+': window not whole '+JSON.stringify(place));
        if(text){
          // (a caption stays: longer than the game's own six seconds)
          await new Promise(r=>setTimeout(r,command===29?8000:0));
          assert.equal(await evaluate('window.civ2SwitchWindow?.serial'),serial,name+': the caption did not wait');
          await openChoice(/^Read again$/);
        }
      }
      await openChoice(/^Continue$/);
      await wait('window.civ2SwitchWindow?.serial!=='+serial,30000);
    }
    console.log(name+':',JSON.stringify(said));
    assert.ok(said.length>=least,name+': '+said.length+' captions');
    if(said.length)assert.match(said.join(' '),words,name);
    await settleGameplay(ready+' && !window.civ2SwitchWindow',60000);
  }
  // Every report the Advisors and World menus offer: each of its buttons named
  const offered=await evaluate('window.civ2SwitchMenu.filter(i=>[5,6].includes(i.menu)&&i.enabled).map(i=>({command:i.command,label:i.label}))');
  const named={};
  for(const report of offered){
    if(!await evaluate('window.civ2SwitchMenu.some(i=>i.command==='+report.command+'&&i.enabled)'))continue;
    const before=await evaluate('window.civ2SwitchResult?.serial||0');
    assert.ok(await evaluate('window.civ2SwitchCommand(window.civ2SwitchState.generation,'+(100000+report.command)+')'),report.label+' refused');
    await wait('!!window.civ2SwitchWindow || !!window.civ2SwitchDialog || (window.civ2SwitchResult?.serial||0)>'+before,60000);
    await new Promise(r=>setTimeout(r,400));
    for(let i=0;i<4;i++){
      if(await evaluate('!!window.civ2SwitchDialog')){await settleGameplay('!window.civ2SwitchDialog',60000);continue;}
      if(!await evaluate('!!window.civ2SwitchWindow'))break;
      const {serial,labels:names}=await evaluate('({serial:window.civ2SwitchWindow.serial,labels:window.civ2SwitchWindow.controls.filter(c=>c.kind===6).map(c=>c.label)})');
      named[report.label]=names;
      for(const n of names)assert.ok(n&&!/^Button \d+$/.test(n),report.label+': a button with no name: '+JSON.stringify(names));
      await openChoice(/^(Close|OK|Continue)$/);
      await wait('window.civ2SwitchWindow?.serial!=='+serial,30000);
    }
    await settleGameplay(ready+' && !window.civ2SwitchWindow',60000);
  }
  console.log('Report buttons:',JSON.stringify(named));
  assert.ok(Object.keys(named).length>=6,'Only '+Object.keys(named).length+' reports opened');
  // The Civilopedia: Advances, an entry's page, its description, Back, Close
   await openChoice(/^Back to management$/);
   await openChoice(/^Civilopedia$/);
   const pediaMenu=await labels();
   console.log('Civilopedia menu:',JSON.stringify(pediaMenu));
   await openChoice(/advances/i);
   const pediaAt=page=>'window.civ2SwitchWindow?.kind===4 && window.civ2SwitchWindow.report%10==='+page;
   await wait(pediaAt(0)+' && window.civ2SwitchWindow.controls.some(c=>c.kind===9)',30000);
   const entries=await evaluate('window.civ2SwitchWindow.controls.filter(c=>c.kind===9).map(c=>c.label)');
   console.log('Civilopedia advances:',entries.length,JSON.stringify(entries.slice(0,5)));
   assert.ok(entries.length>20,'Too few advances listed');
   const entry=entries[0];
   await openChoice(new RegExp('^'+esc(entry)+'$'));
   await wait(pediaAt(1)+' && window.civ2SwitchWindow.texts.length>0 && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Read whole entry")',30000);
   const page=await evaluate('window.civ2SwitchWindow.texts.map(t=>t.text).join(" | ")');
   console.log('Civilopedia entry:',page.slice(0,300));
   // (only the page's own text: no other window's, painted meanwhile)
   assert.doesNotMatch(page,/End of Turn|Press ENTER/i);
   assert.ok(page.includes(entry),'Entry page does not name '+entry);
   await fit();await shot('civilopedia-entry');
   await openChoice(/^Description$/);
   await wait(pediaAt(2)+' && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Read description")',30000);
   const description=await evaluate('window.civ2SwitchWindow.texts.map(t=>t.text)');
   console.log('Civilopedia description:',description.length,'paragraphs:',JSON.stringify(description.slice(0,2)).slice(0,300));
   assert.ok(description.length>1,'No description read');
   // (long paragraphs on small pages: each preview shortened to its button,
   // none cut off; the real description put back after)
   await evaluate(`window.__pediaGet=Object.getOwnPropertyDescriptor(window,'civ2SwitchWindow');const real=window.civ2SwitchWindow,long={...real,serial:real.serial+100000,texts:[
     'The horse was first tamed by peoples of the Eurasian steppes, who used it for travel and for war. Mounted warriors could strike and be gone before foot soldiers formed their lines.',
     'Horses reached Babylonia around 2000 BC and spread through Europe and North Africa over the following centuries. They changed farming, trade and the reach of kings.'].map((text,i)=>({...real.texts[0],text,y:i*20}))};
     Object.defineProperty(window,'civ2SwitchWindow',{configurable:true,get:()=>long});0`);
   for(const [width,height] of [[800,480],[360,640],[640,360],[320,568],[390,844]]){
     await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
     await sleep(700);
     const found=new Set();
     for(let i=0;i<8&&found.size<2;i++){
       const now=await evaluate('[...document.querySelectorAll("#switch-choices button")].map(b=>({text:b.textContent,cut:b.scrollHeight>b.clientHeight+3||b.scrollWidth>b.clientWidth+3}))');
       assert.deepEqual(now.filter(c=>c.cut),[],'Cut off at '+width+'x'+height);
       for(const c of now){const m=/^(The horse|Horses) /.exec(c.text);if(m)found.add(m[1]);}
       if(found.size<2){await evaluate('[...document.querySelectorAll("#switch-choices button")].find(b=>b.textContent.startsWith("Next page"))?.click()');await sleep(300);}
     }
     assert.equal(found.size,2,'Paragraphs not shown at '+width+'x'+height);
     await fit();await shot('civilopedia-long-'+width+'x'+height);
   }
   await send('Emulation.clearDeviceMetricsOverride');
   await evaluate('Object.defineProperty(window,"civ2SwitchWindow",__pediaGet);0');
   await sleep(700);
   await openChoice(/^Back$/);
   await wait(pediaAt(1)+' && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Read whole entry")',30000);
   await openChoice(/^Close$/);
   await wait('!window.civ2SwitchWindow',30000);
   await settleGameplay(ready);
   console.log('Civilopedia read by switch: '+entry);
   await openChoice(/^Back to management$/);
   await openChoice(/^World reports$/);
   await openChoice(/^Demographics/i);
   await wait('window.civ2SwitchWindow?.kind===1 && window.civ2SwitchWindow.texts.length>0 && [...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Read whole report")',30000);
   console.log('Demographics report:',JSON.stringify((await labels()).slice(0,8)));
   await closeWindow();
   await openChoice(/^Back to management$/);
 }
 await openChoice(/^Back to command council$/);
 await settleGameplay(ready);
 // Then the remaining units' turns: End turn now when a unit still has
 // moves, End turn once the game waits at the end of the turn.
 const turnBefore=(await state()).turn;
 let advanced=false;
 for(let i=0;i<40;i++){
   await settleGameplay(ready,120000);
   const now=await state();
   if(now.turn>turnBefore){advanced=true;break;}
   if(now.phase==='player-input'){
     await openChoice(/^End turn$/);
     await settleGameplay('('+ready+') && window.civ2SwitchState.turn>'+turnBefore,120000);
     advanced=true;break;
   }
   // End turn now, confirmed (P2), with this unit's moves still unused
   await openChoice(/^End turn now$/);
   await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>/^End turn now — /.test(b.textContent))');
   await shot('end-turn-confirm');
   await openChoice(/^End turn now — /);
   await settleGameplay('('+ready+') && window.civ2SwitchState.turn>'+turnBefore,180000);
   advanced=true;break;
 }
 assert.ok(advanced,'Human turn did not advance');
 assert.ok((await state()).turn>turnBefore);
 assert.ok(await evaluate('window.civ2SwitchCities?.some(c=>c.id==='+city.id+')'),'Founded city missing next turn');
 await fit();await shot('next-turn');
 console.log('Verified next human turn:',await state());
 // Neutral entry: a new turn starts at the command council, never inside a
 // submenu left open on the previous turn.
 await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>b.textContent==="Empire management")',30000);
 assert.ok(!(await labels()).includes('Back to command council'),'New turn must open at the command council');
 // CVQA05: use the native file picker through the scanner. Advance the
 // simulation after saving so loading must restore an older real state.
 const savedTurn=(await state()).turn;
 const savedCity=(await evaluate('window.civ2SwitchCities')).find(c=>c.id===city.id);
 assert.ok(savedCity);
 const savedResearch=(await evaluate('window.civ2SwitchResearch')).find(a=>a.current);
 async function nativeChoice(dialog,label){
   await wait('window.civ2SwitchDialog?.id==='+dialog.id+
     ' && [...document.querySelectorAll("#switch-choices button")].some(b=>'+JSON.stringify(dialog.choices.map(c=>c.label))+'.includes(b.textContent))');
   await chooseEconomy(label);
   await wait('window.civ2SwitchDialog?.id!=='+dialog.id,30000);
 }
 await openChoice(/^Empire management$/);
 await openChoice(/^Save or load$/);
 await openChoice(/^Save game$/);
 await wait('window.civ2SwitchDialog?.choices.some(c=>/^Save as /i.test(c.label))',30000);
 const saveDialog=await evaluate('window.civ2SwitchDialog');
 const saveLabel=saveDialog.choices.find(c=>/^Save as /i.test(c.label)).label;
 const filename=saveLabel.replace(/^Save as /i,'').split(/[\\/]/).pop();
 assert.ok(filename,'Missing native default save filename');
 await fit();await shot('save-picker');
 await nativeChoice(saveDialog,saveLabel);
 await settleGameplay(ready);
 console.log('Saved native game:',filename,savedTurn);
 // Return to the command council from the management menu.
 if((await labels()).some(l=>/^Back to command council$/.test(l)) ||
    !(await labels()).some(l=>/^(End turn|Move or attack)$/.test(l)))
   await openChoice(/^Back to command council$/);
 for(let i=0;i<40;i++){
   await settleGameplay(ready,120000);
   const now=await state();
   if(now.turn>savedTurn)break;
   if(now.phase==='player-input'){
     await openChoice(/^End turn$/);
     await settleGameplay('('+ready+') && window.civ2SwitchState.turn>'+savedTurn,120000);
     break;
   }
   await openChoice(/^Unit orders$/);
   await openChoice(/^Skip Turn$/);
   await sleep(250);
 }
 assert.ok((await state()).turn>savedTurn,'Game must change after saving');
 await openChoice(/^Empire management$/);
 await openChoice(/^Save or load$/);
 await openChoice(/^Load saved game$/);
 await openChoice(/^Load game and replace current session$/);
 await wait('window.civ2SwitchDialog?.choices.some(c=>!c.label.startsWith("[") && c.label.toLowerCase().replace(/\\.sav$/,"") === '+JSON.stringify(filename.toLowerCase().replace(/\.sav$/,""))+')',30000);
 const loadDialog=await evaluate('window.civ2SwitchDialog');
 // (the saves first, then the folders)
 const isFolder=loadDialog.choices.map(c=>c.label.startsWith('['));
 console.log('Load list:',JSON.stringify(loadDialog.choices.map(c=>c.label)));
 assert.ok(isFolder.includes(true)&&!isFolder[0]&&isFolder.lastIndexOf(true)-isFolder.indexOf(true)+1===isFolder.filter(Boolean).length&&
   loadDialog.choices.slice(isFolder.lastIndexOf(true)+1).every(c=>c.label==='Cancel'),'Saves are not listed before folders');
 const loadLabel=loadDialog.choices.find(c=>!c.label.startsWith('[')&&c.label.toLowerCase().replace(/\.sav$/,'')===filename.toLowerCase().replace(/\.sav$/,'')).label;
 await fit();await shot('load-picker');
 await nativeChoice(loadDialog,loadLabel);
 await settleGameplay('('+ready+') && window.civ2SwitchState.turn==='+savedTurn,120000);
 const restored=(await evaluate('window.civ2SwitchCities')).find(c=>c.x===savedCity.x&&c.y===savedCity.y);
 assert.ok(restored,'Saved city missing after load');
 for(const key of ['name','size','food','shields','building'])assert.equal(restored[key],savedCity[key],'Restored city '+key);
 if(savedResearch)assert.ok(await evaluate('window.civ2SwitchResearch?.some(a=>a.current && a.advance==='+savedResearch.advance+')'),'Saved research not restored');
 await fit();await shot('restored-game');
 console.log('Verified native save/load rollback:',filename,savedTurn,restored);
 // Quick Play: from a fresh page, stopped part way, then all the way to the
 // first turn, with the game's own opening message left for the player.
 const picks=async pattern=>{
   for(let i=0;i<8;i++){
     await wait('document.querySelector("#switch-choices button")');
     if((await labels()).some(l=>pattern.test(l)))return select(pattern);
     await select(/^Next page/);await sleep(200);
   }
   throw Error('Not offered: '+pattern);
 };
 for(const stop of [true,false]){
   await send('Page.navigate',{url:url+'?switch=1&switchtest=1&quick='+stop});
   await wait('[...document.querySelectorAll("#switch-choices button")].some(b=>/^Enter game/.test(b.textContent))',60000);
   await select(/^Enter game/);
   await wait('window.civ2SwitchDialog?.title==="OpenCiv2" && [...document.querySelectorAll("#switch-choices button")].some(b=>/^Quick Play/.test(b.textContent))',180000);
   if(!stop){await fit();await shot('quick-play-offer');}
   const autosaves=await evaluate('[...window.civ2Fs.files.keys()].filter(k=>/_auto\\.sav$/i.test(k))');
   // Observe actual stage changes without imposing a fake delay on the game.
   await evaluate(`(()=>{window.__quickDetailsSeen=[];let prev='';const detail=document.querySelector('#sw-detail');
     window.__quickDetailsObserver=new MutationObserver(()=>{const now=detail.textContent;
       if(document.querySelector('#sw-heading').textContent==='Quick Play'&&now!==prev){prev=now;window.__quickDetailsSeen.push(now);}});
     window.__quickDetailsObserver.observe(detail,{childList:true,subtree:true,characterData:true});})()`);
   await select(/^Quick Play — start/);
   await wait('document.querySelector("#sw-heading")?.textContent==="Quick Play"');
   assert.match(await evaluate('document.querySelector("#sw-detail")?.textContent||""'),/Starting a small world.*Automatic civilization choice:|Starting a small world.*You will choose your tribe/);
   if(stop){
     await picks(/^Stop — answer the rest myself$/);
     await wait('window.civ2SwitchDialog && window.civ2SwitchDialog.title!=="OpenCiv2" && document.querySelector("#sw-heading")?.textContent===window.civ2SwitchDialog.title',30000);
     const held=await evaluate('window.civ2SwitchDialog.id');await sleep(1500);
     assert.equal(await evaluate('window.civ2SwitchDialog?.id'),held,'Quick Play went on after Stop');
     continue;
   }
   await fit();await shot('quick-play');
   await wait('/^How It All Began/.test(window.civ2SwitchDialog?.title||"") && document.querySelector("#sw-heading")?.textContent!=="Quick Play"',120000);
   const progress=await evaluate('window.__quickDetailsSeen');
   assert.ok(progress.some(t=>/\d+ of 10 setup choices set/.test(t)),'No real setup progress shown: '+JSON.stringify(progress));
   assert.ok(progress.some(t=>t.includes('Generating world…')),'No generation status shown: '+JSON.stringify(progress));
   await evaluate('window.__quickDetailsObserver.disconnect()');
   const [tribe,leader]=quickPlayTribe(autosaves);
   assert.match(await evaluate('window.civ2SwitchDialog.text.join(" ")'),new RegExp(leader+'.*'+tribe));
   for(let i=0;i<8&&!await evaluate('window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog');i++){
     if(await evaluate('window.civ2SwitchDialog?.choices.some(c=>c.label==="Continue")'))await picks(/^Continue$/);
     await sleep(1200);
   }
   await wait('window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog',60000);
   assert.equal(await evaluate('window.civ2SwitchLeader'),leader);
   await assertActiveMapCentred();
   console.log('Quick Play reached the first turn:',await evaluate('window.civ2SwitchState'));
 }

 // An iframe, like the actual Hub. A raw Pause-role Space arriving before the
 // child's settings sync (its brake is disabled) must still never select.
 // Parent one-switch mode explicitly translates physical input to Enter.
 await send('Page.navigate',{url:url+'?pause-role-test=1'});
 await wait('document.readyState==="complete"');
 await evaluate('document.open();document.write('+JSON.stringify('<!DOCTYPE html><html><body style="margin:0"><iframe id="game-frame" sandbox="allow-scripts allow-same-origin allow-pointer-lock" style="border:0;position:fixed;inset:0;width:100%;height:100%" src="'+url+'?switch=1"></iframe></body></html>')+');document.close()');
 const frame='document.getElementById("game-frame").contentWindow';
 await wait(frame+'.document.querySelector("#switch-choices button")',30000);
 await evaluate(`(()=>{const w=${frame};w.__exportAttempts=0;w.document.getElementById('export-saves').addEventListener('click',e=>{
    w.__exportAttempts++;e.preventDefault();e.stopImmediatePropagation();},{capture:true});
    w.NarbeScanManager.updateSettings({autoScan:true,spaceBrake:false,scanSpeedIndex:0});
    document.getElementById('game-frame').focus();return true})()`);
 const frameChoice=frame+'.document.querySelector("#switch-choices .switch-focus")?.textContent||""';
 await wait('/Export saved games/.test('+frameChoice+')',20000);
 await press('Space');
 assert.equal(await evaluate(frame+'.__exportAttempts'),0,'Unresolved child brake must never select');
 await wait('/Export saved games/.test('+frameChoice+')',20000);
 await press('Enter');
 assert.equal(await evaluate(frame+'.__exportAttempts'),1,'Hub-mapped Select still works in single-input mode');
 console.log('Embedded raw Pause was consumed with a disabled child brake; Enter selected as expected.');


}finally{if(b)await b.close();server.close();work.remove();}
