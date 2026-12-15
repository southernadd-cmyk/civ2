// Real Chromium keyboard-only switch launch smoke test; no original game files.
import assert from 'node:assert/strict';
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
   throw Error('Timed out: '+expression+'; state '+JSON.stringify(await evaluate('({status:document.querySelector("#switch-status")?.textContent, choices:[...document.querySelectorAll("#switch-choices button")].map(b=>b.textContent),dialog:window.civ2SwitchDialog,state:window.civ2SwitchState})').catch(()=>null)));
 };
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
 const shot=async name=>writeFileSync(join(out,name+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 const fit=async()=>{
   const result=await evaluate('(()=>{const p=document.querySelector("#switch-panel"),r=p.getBoundingClientRect();return {page:document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight,panel:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,buttons:[...p.querySelectorAll("button")].every(b=>{const x=b.getBoundingClientRect();return x.width>0&&x.height>0&&x.bottom<=r.bottom+1&&x.right<=r.right+1})}})()');
   assert.deepEqual(result,{page:true,panel:true,buttons:true});
 };
 await send('Page.enable');
 await send('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('civ2-switch-settings',JSON.stringify({autoScan:false,ttsEnabled:false}))"});
 await send('Page.navigate',{url:url+'?switch=1'});
 await wait('window.civ2Start && document.querySelector("#switch-choices button")');
 await fit();await shot('launch');
 await select(/Interactive tutorial/i);
 await wait('document.documentElement.classList.contains("sw-help-active")');
 await select(/Next lesson/i);
 await wait('document.querySelector("#sw-help-view h2")?.textContent==="Practice scanning"');
 await select(/Practice: select me/i);
 await wait('document.querySelector("#sw-help-view")?.textContent.includes("Success!")');
 await fit();await shot('practice');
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
 console.log('Real WASM main menu:',await evaluate('window.civ2SwitchDialog'));
 // Advance each real engine dialog through the scanner, not the host API.
 const setupRules=[
   [/Start a New Game/i,/Start a New Game/i],
   [/Choose Size of World/i,/^Small/i],
   [/Difficulty/i,/Chieftain/i],
   [/Number of Rivals/i,/3 Civilizations/i],
   [/Barbarians/i,/Villages Only/i],
   [/Game Rules/i,/Standard Rules/i],
   [/Gender/i,/^Male$/i],
   [/Your Tribe/i,/Romans?/i],
   [/Type In Your Name/i,/Accept default values/i]
 ];
 const seen=new Set();
 for(let step=0;step<30;step++){
   await wait('window.civ2SwitchDialog || window.civ2SwitchState?.phase==="unit-input"',120000);
   if(await evaluate('window.civ2SwitchState?.phase==="unit-input" && !window.civ2SwitchDialog'))break;
   const dialog=await evaluate('window.civ2SwitchDialog');
   if(!dialog)continue;
   console.log('Setup dialog',dialog.title,JSON.stringify(dialog.choices));
   await shot('setup-'+step);
   const rule=setupRules.find(([title])=>title.test(dialog.title));
   const wanted=rule?rule[1]:/^(Continue|OK|Accept default values)$/i;
   const target=dialog.choices.find(c=>wanted.test(c.label));
   assert.ok(target,'Unhandled setup dialog: '+JSON.stringify(dialog));
   if(rule)seen.add(rule[0].source);
   // Navigate the native dialog's own pages and the general scanner pages.
   for(let attempt=0;attempt<20;attempt++){
     const labels=await evaluate('[...document.querySelectorAll("#switch-choices button")].map(b=>b.textContent)');
     if(labels.includes(target.label)){
       const exact=new RegExp('^'+target.label.replace(/[.*+?^${}()|[\]\\]/g,'\\ // This test stops at the native main menu; no claim of first-turn validation.
 console.log('Switch launch, tutorial, settings and native menu passed');')+'
}finally{if(b)await b.close();server.close();work.remove();}
);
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
 assert.ok(seen.has('Start a New Game'));
 assert.ok(seen.has('Your Tribe'));
 console.log('Switch-only new game reached first unit turn:',await evaluate('window.civ2SwitchState'));
}finally{if(b)await b.close();server.close();work.remove();}
