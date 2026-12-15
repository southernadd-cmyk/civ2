// Experimental scanner for real browser controls and read-only terrain.
export const defaults = Object.freeze({autoScan:true,scanInterval:2000,inputSensitivity:50,spaceBrake:true,waitForSpeech:false,parking:'off',loopsBeforeParking:2,ttsEnabled:true,rate:1,pitch:1,volume:1,voiceName:''});
export function preferences(p, patch) {
    const q={...p,...patch}, r={...defaults};
    for(const k of ['autoScan','spaceBrake','waitForSpeech','ttsEnabled']) if(typeof q[k]==='boolean') r[k]=q[k];
    for(const [k,values] of Object.entries({scanInterval:[1000,2000,3000,4000,5000],inputSensitivity:[50,100,200,300],parking:['off','chosen','auto'],loopsBeforeParking:[1,2,3],rate:[.5,.75,1,1.25,1.5,2],pitch:[.5,.75,1,1.25,1.5],volume:[.25,.5,.75,1]})) if(values.includes(q[k])) r[k]=q[k];
    if(typeof q.voiceName==='string') r.voiceName=q.voiceName;
    return r;
}
export class Scan {
    constructor(){this.reset();}
    reset(){this.index=-1;this.loops=0;this.parked=false;this.brake=false;this.last={};}
    step(n,p){if(!n||this.parked)return;this.index++;if(this.index>=n){this.index=-1;this.loops++;if(p.parking==='auto'&&this.loops>=p.loopsBeforeParking)this.parked=true;}}
    press(key,now,p,n){if(now-(this.last[key]??-Infinity)<p.inputSensitivity)return null;this.last[key]=now;
        if(key==='Space'){if(p.autoScan){if(p.spaceBrake)this.brake=!this.brake;}else this.step(n,p);return null;}
        if(key!=='Enter')return null;
        if(this.parked){this.parked=false;this.loops=0;this.index=-1;return null;}
        if(this.index<0||this.index>=n)return null;
        const i=this.index;if(p.parking==='chosen')this.parked=true;return i;
    }
}
const terrainNames=['Desert','Plains','Grassland','Forest','Hills','Mountains','Tundra','Glacier','Swamp','Jungle','Ocean'];
export function tileLabel(t){return 'Tile '+t.x+', '+t.y+': '+(terrainNames[t.terrain]||'Unexplored')+(t.river?', river':'');}
export const unitCommands = Object.freeze(['North','North-east','East','South-east','South','South-west','West','North-west','Wait for later','Fortify unit','Skip unit turn']);
export function citySummary(c){return c.name+', population '+c.size+', tile '+c.x+', '+c.y+', food stored '+c.food+', shields stored '+c.shields+', trade '+c.trade+', science '+c.science+', tax '+c.tax;}
export function productionLabel(p){return p.name+', '+p.retained+' of '+p.cost+' shields after change';}
export function researchLabel(r){return r.name+(r.current?', current research, '+r.progress+' of '+r.cost+' beakers':'');}
export function productionCommand(city,item){return 1000+city*256+item+100;}
export function battleLabel(b){return b.name+(b.attacking?' attacked':' defended')+' at tile '+b.x+', '+b.y+' and '+(b.won?'won':'lost')+' the battle.';}
export function healthLabel(h){return h.name+', health '+h.hp+' of '+h.maxHp+', movement remaining '+h.moves+' engine points';}
export function dialogSummary(d){return [d.title,...d.text].filter(Boolean).join('. ')||'Game message';}
export function empireReports(e){return [
    e.name+', '+e.government+', '+Math.abs(e.year)+(e.year<0?' BC':' AD'),
    'Cities '+e.cityCount+', population '+e.population*10000,
    'Treasury '+e.gold+' gold, city tax output '+e.tax+', trade '+e.trade,
    'Science output '+e.science+', advances known '+e.advancesCount,
    'Tax rate '+e.taxRate+' percent, science '+e.scienceRate+' percent, luxury '+(100-e.taxRate-e.scienceRate)+' percent',
    'Units '+e.unitsCount+', military units '+e.military+', base attack '+e.attack+', base defence '+e.defense
];}
export function installSwitch() {
    if(new URLSearchParams(location.search).get('switch')!=='1')return;
    const scan=new Scan();let p={...defaults},choices=[],signature='',speaking=false,epoch=0,lastTick=0;
    let speechDeadline=0;
    const panel=document.createElement('aside');panel.id='switch-panel';panel.setAttribute('aria-label','Switch controls');
    panel.innerHTML='<div id="switch-status" role="status"></div><div id="switch-choices"></div>';
    document.body.append(panel);
    const status=panel.firstElementChild, buttons=panel.lastElementChild;
    const style=document.createElement('style');style.textContent='#switch-panel{position:fixed;bottom:0;left:0;right:0;z-index:10;background:#142332;color:white;padding:6px;font:16px system-ui;text-align:center}#switch-choices{display:flex;flex-wrap:wrap;justify-content:center;gap:4px}#switch-panel button{font:inherit;min-width:0;padding:4px 8px;margin:0} .switch-focus{outline:4px solid #e9bd00!important;outline-offset:1px!important}';document.head.append(style);
    function say(label){const id=++epoch;speaking=false;if(!window.speechSynthesis)return;speechSynthesis.cancel();if(!p.ttsEnabled||!label)return;const u=new SpeechSynthesisUtterance(label);u.rate=p.rate;u.pitch=p.pitch;u.volume=p.volume;const v=speechSynthesis.getVoices().find(v=>v.name===p.voiceName);if(v)u.voice=v;speaking=true;speechDeadline=performance.now()+15000;u.onend=u.onerror=()=>{if(epoch===id)speaking=false;};speechSynthesis.speak(u);}
    function exit(){if(parent!==window){try{const origin=new URL(document.referrer).origin;if(origin===location.origin)parent.postMessage({action:'focusBackButton'},origin);else if(origin===parent.location.origin)parent.postMessage({action:'focusBackButton'},origin);}catch{}}else location.href=location.pathname;}
    function visible(e){return e&&!e.disabled&&e.getClientRects().length>0&&!e.closest('[hidden]');}
    let lastBattle=0, lastTurn='', lastDialog=0, dialogPage=0;
    let page=0, menu='orders', unitKey='', cityPage=0, selectedCity=null, cityReturn='orders', economyPage=0, pendingEconomy=null;
    function sendCommand(s,cmd,cityId){if(window.civ2SwitchCommand?.(s.generation,cmd,cityId))say('Order requested');else say('Order unavailable. Try again.');}
    function refresh(){
        const d=document.querySelector('dialog[open]'), start=document.getElementById('start');
        const battles=window.civ2SwitchBattles||[], health=window.civ2SwitchHealth, turn=window.civ2SwitchTurn;
        let announcement='';
        if(turn){const t=turn.turn+':'+turn.human;if(t!==lastTurn){lastTurn=t;announcement=turn.human?'Your turn '+turn.turn:'Other civilizations taking their turns';}}
        if(battles.length&&battles.at(-1).serial>lastBattle){lastBattle=battles.at(-1).serial;announcement=battleLabel(battles.at(-1));}
        const nativeDialog=window.civ2SwitchDialog;
        let list=[],key='';
        if(d){key='dialog:'+d.id;list=[...d.querySelectorAll('button')].filter(visible).map(e=>({label:e.textContent.trim(),run:()=>e.click(),element:e}));}
        else if(nativeDialog){
            key='native-dialog:'+nativeDialog.id;
            if(lastDialog!==nativeDialog.id){lastDialog=nativeDialog.id;dialogPage=0;announcement=dialogSummary(nativeDialog);}
            const pages=Math.max(1,Math.ceil(nativeDialog.choices.length/4));
            dialogPage=Math.min(dialogPage,pages-1);
            list=[{label:'Read message',run:()=>say(dialogSummary(nativeDialog))},
                ...nativeDialog.choices.slice(dialogPage*4,dialogPage*4+4).map(c=>({label:c.label,run:()=>{
                    if(!window.civ2SwitchDialogSelect?.(nativeDialog.id,c.index))say('Choice unavailable');
                }}))];
            if(pages>1)list.push({label:'Next choices',run:()=>{dialogPage=(dialogPage+1)%pages;signature='';refresh();}});
            key+=':'+dialogPage;
        }
        else if(visible(start)){key='start';list=[...start.querySelectorAll('button, label.button')].filter(visible).map(e=>({label:e.textContent.trim(),run:()=>e.click(),element:e}));}
        else {const s=window.civ2SwitchState;const tiles=window.civ2SwitchTiles||[]; const cities=window.civ2SwitchCities||[]; const empire=window.civ2SwitchEmpire; const production=window.civ2SwitchProduction||[], research=window.civ2SwitchResearch||[];key=s?.phase==='unit-input'?'unit:'+s.unit.id+':'+s.unit.x+':'+s.unit.y+':'+tiles.map(t=>tileLabel(t)).join('|'):'waiting';
            if(key.startsWith('unit:')){
                const identity=s.unit.id+':'+s.unit.x+':'+s.unit.y;
                if(identity!==unitKey){unitKey=identity;menu='orders';page=0;}
                if(menu==='orders'){
                    list=[{label:'Move or attack',run:()=>{menu='move';page=0;signature='';refresh();}},
                        ...unitCommands.slice(8).map((label,i)=>({label,run:()=>sendCommand(s,i+9)})),
                        {label:'Inspect tiles',run:()=>{menu='inspect';page=0;signature='';refresh();}}];
                    if(health)list.push({label:healthLabel(health),run:()=>say(healthLabel(health))});
                    if(window.civ2SwitchCanFound)list.push({label:'Found city (uses settler)',run:()=>{menu='confirm-found';signature='';refresh();}});
                    if(cities.length)list.push({label:'Your cities',run:()=>{cityReturn='orders';menu='cities';cityPage=0;signature='';refresh();}});
                    if(research.length)list.push({label:'Research',run:()=>{menu='research';economyPage=0;signature='';refresh();}});
                    if(empire)list.push({label:'Empire advisors',run:()=>{menu='empire';signature='';refresh();}});
                    list.push({label:'Save or load',run:()=>{menu='save-load';signature='';refresh();}});
                }else if(menu==='confirm-found'){
                    list=[{label:'Cancel',run:()=>{menu='orders';signature='';refresh();}},{label:'Found city with default name',run:()=>{menu='orders';sendCommand(s,13);signature='';refresh();}}];
                }else if(['cities','city-detail','production','research','confirm-economy','empire','save-load','confirm-load'].includes(menu)){
                    list=[];
                }else if(menu==='move'){
                    list=unitCommands.slice(page*4,page*4+4).map((label,i)=>({label:'Move or attack '+label,run:()=>sendCommand(s,page*4+i+1)}));
                    list.push({label:'Other directions',run:()=>{page=1-page;signature='';refresh();}},
                        {label:'Back to orders',run:()=>{menu='orders';page=0;signature='';refresh();}});
                }else{
                const pages=Math.max(1,Math.ceil(tiles.length/4));page=Math.min(page,pages-1);
                list=tiles.slice(page*4,page*4+4).map(t=>({label:tileLabel(t),run:()=>say(tileLabel(t))}));
                if(pages>1)list.push({label:'Next tiles',run:()=>{page=(page+1)%pages;signature='';refresh();}});
                list.push({label:'Repeat unit location',run:()=>say('Unit at '+s.unit.x+', '+s.unit.y)},
                    {label:'Back to orders',run:()=>{menu='orders';page=0;signature='';refresh();}});
                }
            }else if(s?.phase==='player-input'){
                key='player:'+s.turn;
                list=[{label:'End turn',run:()=>sendCommand(s,12)}];
                if(cities.length)list.push({label:'Your cities',run:()=>{cityReturn='orders';menu='cities';cityPage=0;signature='';refresh();}});
                    if(research.length)list.push({label:'Research',run:()=>{menu='research';economyPage=0;signature='';refresh();}});
                    if(empire)list.push({label:'Empire advisors',run:()=>{menu='empire';signature='';refresh();}});
                    list.push({label:'Save or load',run:()=>{menu='save-load';signature='';refresh();}});
            }else{unitKey='';menu='orders';page=0;}
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&(menu==='cities'||menu==='city-detail')){
                const city=cities.find(c=>c.id===selectedCity);
                if(menu==='city-detail'&&city){
                    list=[{label:citySummary(city),run:()=>say(citySummary(city))},...production.filter(p=>p.city===city.slot&&p.item===city.building).map(p=>({label:'Current production: '+productionLabel(p),run:()=>say(productionLabel(p))})),{label:'Change production',run:()=>{menu='production';economyPage=0;signature='';refresh();}},{label:'Back to cities',run:()=>{menu='cities';signature='';refresh();}}];
                }else{
                    menu='cities';const count=Math.max(1,Math.ceil(cities.length/4));cityPage=Math.min(cityPage,count-1);
                    list=cities.slice(cityPage*4,cityPage*4+4).map(c=>({label:c.name+', population '+c.size,run:()=>{selectedCity=c.id;menu='city-detail';signature='';refresh();}}));
                    if(count>1)list.push({label:'Next cities',run:()=>{cityPage=(cityPage+1)%count;signature='';refresh();}});
                    list.push({label:'Back to orders',run:()=>{menu=cityReturn;signature='';refresh();}});
                }
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&['save-load','confirm-load'].includes(menu)){
                const back=()=>{menu='orders';signature='';refresh();};
                list=menu==='save-load'?[{label:'Save game',run:()=>{back();sendCommand(s,14);}},
                    {label:'Load saved game',run:()=>{menu='confirm-load';signature='';refresh();}},
                    {label:'Back',run:back}]:[{label:'Cancel',run:back},
                    {label:'Load game and replace current session',run:()=>{back();sendCommand(s,15);}}];
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&menu==='empire'&&empire){
                list=empireReports(empire).map(label=>({label,run:()=>say(label)}));
                list.push({label:'Back to orders',run:()=>{menu='orders';signature='';refresh();}});
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&['production','research','confirm-economy'].includes(menu)){
                const city=cities.find(c=>c.id===selectedCity);
                const back=()=>{menu=city&&menu==='production'?'city-detail':'orders';signature='';refresh();};
                if(menu==='confirm-economy'&&pendingEconomy){
                    const a=pendingEconomy;
                    list=[{label:'Cancel',run:()=>{menu=a.back;signature='';refresh();}},
                        {label:'Confirm '+a.label,run:()=>{menu=a.back;sendCommand(s,a.cmd,a.cityId);signature='';refresh();}}];
                }else{
                    const isResearch=menu==='research';
                    const items=isResearch?research:production.filter(p=>city&&p.city===city.slot);
                    const n=Math.max(1,Math.ceil(items.length/4));economyPage=Math.min(economyPage,n-1);
                    list=items.slice(economyPage*4,economyPage*4+4).map(p=>{
                        const label=isResearch?researchLabel(p):productionLabel(p);
                        return {label,run:()=>{if(isResearch?p.current:p.item===city.building){say(label);return;}
                            pendingEconomy={label,cmd:isResearch?70000+p.advance:productionCommand(city.slot,p.item),cityId:city?.id,back:menu};menu='confirm-economy';signature='';refresh();}};
                    });
                    if(n>1)list.push({label:'Next choices',run:()=>{economyPage=(economyPage+1)%n;signature='';refresh();}});
                    list.push({label:'Back',run:back});
                }
            }
        }
        if(!d&&!nativeDialog&&battles.length)list.push({label:'Repeat last battle',run:()=>say(battleLabel(battles.at(-1)))});
        if(!d&&!nativeDialog)list.push({label:'Exit switch mode',run:exit});
        key+=':'+menu+':'+page+':'+economyPage+':'+list.map(c=>c.label).join('|');
        if(key===signature){choices.forEach((c,i)=>c.run=list[i].run);if(announcement){status.textContent=announcement;say(announcement);}return;}
        signature=key;choices=list;scan.reset();lastTick=performance.now();say('');buttons.replaceChildren();
        choices.forEach(c=>{const b=document.createElement('button');b.textContent=c.label;b.onclick=()=>{c.run();refresh();};buttons.append(b);c.button=b;});paint(false);if(announcement){status.textContent=announcement;say(announcement);}
    }
    function paint(speak){choices.forEach((c,i)=>{c.button.classList.toggle('switch-focus',i===scan.index);});const label=choices[scan.index]?.label;status.textContent=(scan.parked?'Parked — Enter to resume':scan.brake?'Scan paused':label||'Ready — '+(p.autoScan?'automatic scan':'Space to scan'));if(speak)say(label||'');}
    function change(patch){p=preferences(p,patch);scan.reset();lastTick=performance.now();say('');paint(false);}
    function receive(e){if(e.source!==parent||parent===window)return;let origin;try{origin=new URL(document.referrer).origin;}catch{return;}if(e.origin!==origin||!e.data?.settings)return;if(['narbe-scan-settings-changed','narbe-voice-settings-changed'].includes(e.data.type))change(e.data.settings);}
    window.addEventListener('message',receive);
    if(parent!==window){try{const origin=new URL(document.referrer).origin;for(const type of ['narbe-scan-settings-request','narbe-voice-settings-request'])parent.postMessage({type},origin);}catch{}}
    window.addEventListener('keydown',e=>{if(e.code!=='Space'&&e.code!=='Enter')return;e.preventDefault();e.stopImmediatePropagation();if(e.repeat||document.hidden)return;refresh();const i=scan.press(e.code,performance.now(),p,choices.length);if(i!==null){choices[i].run();refresh();paint(false);}else paint(true);},true);
    window.addEventListener('keyup',e=>{if(e.code==='Space'||e.code==='Enter'){e.preventDefault();e.stopImmediatePropagation();}},true);
    document.addEventListener('visibilitychange',()=>{scan.reset();say('');lastTick=performance.now();paint(false);});
    setInterval(()=>{if(document.hidden)return;refresh();const now=performance.now();if(speaking&&now>speechDeadline)speaking=false;if(p.autoScan&&!scan.brake&&!scan.parked&&(!p.waitForSpeech||!speaking)&&now-lastTick>=p.scanInterval){lastTick=now;scan.step(choices.length,p);paint(true);}},100);
    refresh();
}
