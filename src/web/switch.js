// Experimental scanner for real browser controls and read-only terrain.
import {profile, getSetting, setSetting} from './profile.js';
export const defaults = Object.freeze({autoScan:true,scanInterval:2000,inputSensitivity:50,spaceBrake:true,waitForSpeech:false,parking:'off',loopsBeforeParking:2,ttsEnabled:true,rate:1,pitch:1,volume:1,voiceName:''});
export function preferences(p, patch) {
    const q={...p,...patch}, r={...defaults};
    for(const k of ['autoScan','spaceBrake','waitForSpeech','ttsEnabled']) if(typeof q[k]==='boolean') r[k]=q[k];
    for(const [k,values] of Object.entries({scanInterval:[1000,2000,3000,4000,5000],inputSensitivity:[50,100,200,300],parking:['off','chosen','auto'],loopsBeforeParking:[1,2,3],rate:[.5,.75,1,1.25,1.5,2],pitch:[.5,.75,1,1.25,1.5],volume:[.25,.5,.75,1]})) if(values.includes(q[k])) r[k]=q[k];
    if(typeof q.voiceName==='string') r.voiceName=q.voiceName;
    return r;
}
export function choiceCapacity(height){return height<440?3:5;}
// The name picker's denser page: its five letter groups, Done, Delete and More on one page
export function pickerCapacity(height){return height<440?6:9;}
// A dialog's heading: the game's options dialog is titled with the game's version
export function dialogHeading(d){
    if(/^OpenCiv2 \d/.test(d.title||'')&&d.choices?.some(c=>c.checked!==undefined))return 'Game options';
    return d.title||'Decision';
}
export function cycleSetting(value,values){return values[(values.indexOf(value)+1)%values.length];}
export const switchGuidance=(auto,pause=false)=>auto?(pause?'Wait for the highlight. The Pause switch pauses or resumes scanning. The Select switch chooses.':'Wait for the highlight. Press your switch to choose.'):'The Next switch moves the highlight. The Select switch chooses. Hold Next to go back.';

// An embedded game receives the Hub's resolved roles: either physical key is
// translated to Enter in one-switch mode; raw Space is the Next / Pause role.
// Standalone retains its explicit one-switch setting with both keys selecting.
// A temporarily unavailable brake must never turn a Pause press into Select.
export function switchKeyRole(key,{autoScan,spaceBrake},embedded=false){
    if(key==='Enter'||key==='NumpadEnter')return 'select';
    if(key!=='Space')return null;
    return !autoScan?'next':embedded||spaceBrake?'pause':'select';
}
export function createSwitchInput({scanner,settings,scanInterval,embedded=false,refresh=()=>{},hidden=()=>false,
    setTimer=setTimeout,clearTimer=clearTimeout}){
    let held=null,holdTimer=0;
    function cancel(){
        clearTimer(holdTimer);holdTimer=0;held=null;scanner.cancelInput();
    }
    function down(key,repeat=false){
        if((key!=='Space'&&key!=='Enter'&&key!=='NumpadEnter')||repeat||held||hidden())return false;
        refresh();
        const press={key,role:switchKeyRole(key,settings(),embedded),reverse:false};held=press;
        if(press.role==='pause'){scanner.brakePress();return true;}
        scanner.setInputHeld(true);
        if(press.role==='next'){
            const backwards=()=>{
                if(held!==press)return;
                press.reverse=true;scanner.step(-1);
                holdTimer=setTimer(backwards,scanInterval());
            };
            holdTimer=setTimer(backwards,500);
        }
        return true;
    }
    function up(key){
        if(held?.key!==key)return false;
        const press=held;held=null;clearTimer(holdTimer);holdTimer=0;
        // The role is captured at press, not reinterpreted at release.
        // Even if brakePress() was rejected or the scanner changed context,
        // its release is consumed and does not confirm a different action.
        if(press.role==='pause'){scanner.brakeRelease();return true;}
        scanner.setInputHeld(false);
        if(!press.reverse){
            if(press.role==='next')scanner.step(1);else scanner.select();
        }
        return true;
    }
    return {down,up,cancel};
}
export const tutorialLessons=Object.freeze([
    {title:'Your civilization',text:'Build cities, explore the world, discover technologies and guide your people through history. The game waits for your decisions during your turn.',tip:'Begin with a small world and the easiest difficulty.'},
    {title:'Practice scanning',practice:'choice',text:'Wait for the highlight and press your switch to choose.',tip:'Select the practice choice to complete this exercise.'},
    {title:'Confirm or cancel',practice:'confirm',text:'A choice that cannot be undone asks first. "Cancel" is always the first answer, so a slip changes nothing.',tip:'Disband the practice unit, and confirm it.'},
    {title:'Pick a place on the map',practice:'target',text:'To send a unit far away, choose "Move or attack", then "Go to a farther tile". Tiles are named by their direction from your unit. When there are many, you pick a row first, then a tile in it.',tip:'Send the practice unit to the Hills, 1 north-west.'},
    {title:'Raise and lower',practice:'stepper',text:'Tax rates change one step at a time. Each choice says what the rate is now and what it will become. In the game, open "Empire management", then "Kingdom", then "Tax Rate".',tip:'Raise the practice tax rate from 40% to 60%.'},
    {title:'Found your first city',text:'Your starting settler can build a city on suitable land. Choose "Inspect nearby terrain" to hear about the land. To build, choose "Unit orders", then "Found city", then "Found city with default name".',tip:'"Found city" only appears where a city can be built.'},
    {title:'Explore and defend',text:'Choose "Move or attack", then a direction. Each one names the terrain. Unknown tiles may contain surprises. "Unit orders" lists what the unit can do here, such as "Fortify" to defend, or "Wait" to come back to it later.',tip:'The original game decides which moves are legal.'},
    {title:'Manage your cities',text:'Open "Empire management", then "Your cities", then a city. "Change production" picks what it builds next. "Worked tiles" moves its citizens to other land.',tip:'Food supports growth. Shields contribute to production.'},
    {title:'Discover technology',text:'Open "Empire management", then "Research". Select an available advance and confirm it. Science output contributes to discoveries.',tip:'"Civilopedia", in "Empire management", explains every advance.'},
    {title:'Read your reports',text:'"Empire management" holds "Advisors" and "World reports". "Read whole report" reads everything, or step through it a line at a time. "Close" returns to the game.',tip:'City Status, in Advisors, lists every city and what it is building.'},
    {title:'Finish a turn',text:'After your units finish their orders, "End turn" becomes available. To end it sooner, choose "End turn now" and confirm. Other civilizations take their turns before you act again.',tip:'Use "Save or load" in "Empire management" to keep your progress.'}
]);
// The lessons' exercises, one for each pattern of the panel: from a state,
// what is said and the choices, each with the state it leads to ('done' ends
// it). Nothing reaches the game.
export function practiceStep(kind,state='start'){
    if(state==='done')return {say:{choice:'Success! You selected a choice.',confirm:'Success! The unit is disbanded.',target:'Success! The unit is on its way to the Hills.',stepper:'Success! The tax rate is 60%.'}[kind],choices:[]};
    if(kind==='choice')return {say:'',choices:[['Practice: select me','done']]};
    if(kind==='confirm')return state==='ask'
        ?{say:'Disband this unit?',choices:[['Cancel','cancelled'],['Confirm: Disband','done']]}
        :{say:state==='cancelled'?'Cancelled. Nothing changed; try again.':'',choices:[['Practice: Disband','ask']]};
    if(kind==='target'){
        if(state==='north')return {say:'Row 1 north',choices:[['1 north-west — Hills','done'],['1 north-east — Grassland','missed'],['Back to rows','start']]};
        if(state==='south')return {say:'Row 1 south',choices:[['1 south-west — Plains','missed'],['1 south-east — Forest','missed'],['Back to rows','start']]};
        return {say:state==='missed'?'That is not the Hills. Try again.':'',choices:[['Row 1 north — 2 tiles','north'],['Row 1 south — 2 tiles','south']]};
    }
    const rate=state==='start'?4:+state, at=r=>r===6?'done':String(r);
    return {say:state==='start'?'':'The practice tax rate is '+rate*10+'%.',choices:[['Tax '+rate*10+'% — raise to '+(rate+1)*10+'%',at(rate+1)],
        ...(rate>0?[['Tax '+rate*10+'% — lower to '+(rate-1)*10+'%',at(rate-1)]]:[])]};
}
// One of the game's text files (bytes) in the switch edition's words:
// [[as the file has it, as the panel says it]]; a file worded otherwise
// (the player's own) is left as it is
export function switchText(bytes,phrases){
    let text='';
    for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
    const eol=text.includes('\r\n')?'\r\n':'\n';
    for(const [from,to] of phrases)text=text.split(from.replace(/\n/g,eol)).join(to.replace(/\n/g,eol));
    return Uint8Array.from(text,c=>c.charCodeAt(0));
}
// The hub's shared scanner (src/web/shared, UPSTREAM.md), loaded in the
// switch edition only, in this order
export const SHARED_MODULES=Object.freeze(['platform','scan-status-badge','choice-scan','choice-scan-adapter','scan-manager','voice-manager']);
// (index.html starts them as the page loads: civ2SharedReady; otherwise
// here, all at once, in parallel, run in order)
function loadShared(){
    if(window.civ2SharedReady)return window.civ2SharedReady;
    return Promise.all(SHARED_MODULES.map(name=>new Promise((ok,fail)=>{
        const e=document.createElement('script');e.src='shared/'+name+'.js';e.async=false;e.fetchPriority='high';
        e.onload=ok;e.onerror=()=>fail(Error('shared/'+name+'.js'));document.head.append(e);
    })));
}
export const SCAN_SPEEDS=Object.freeze([1000,2000,3000,4000,5000]), SENSITIVITIES=Object.freeze([50,100,200,300]);
// The panel's settings as patches for the shared managers -> {scan, voice}
export function splitSettings(patch){
    const scan={},voice={};
    for(const [k,v] of Object.entries(patch||{})){
        if(k==='scanInterval')scan.scanSpeedIndex=SCAN_SPEEDS.indexOf(v);
        else if(k==='inputSensitivity')scan.inputSensitivityIndex=SENSITIVITIES.indexOf(v);
        else if(['autoScan','parking','loopsBeforeParking','spaceBrake','waitForSpeech'].includes(k))scan[k]=v;
        else if(['ttsEnabled','rate','pitch','volume','voiceName'].includes(k))voice[k]=v;
    }
    return {scan,voice};
}
const terrainNames=['Desert','Plains','Grassland','Forest','Hills','Mountains','Tundra','Glacier','Swamp','Jungle','Ocean'];
export function tileLabel(t){return 'Tile '+t.x+', '+t.y+': '+(terrainNames[t.terrain]||'Unexplored')+(t.river?', river':'');}
// The active unit's square is the most useful terrain reading. Keep every
// existing tile, with only the current square relabelled and moved first.
export function inspectTileItems(tiles,unit){
    const items=tiles.map(t=>({tile:t,label:tileLabel(t)}));
    const at=items.findIndex(({tile})=>tile.x===unit?.x&&tile.y===unit?.y);
    if(at>=0){const [here]=items.splice(at,1);here.label=here.label.replace(/^Tile /,'Current tile ');items.unshift(here);}
    return items;
}

export const compassOffsets=Object.freeze([[0,-2],[1,-1],[2,0],[1,1],[0,2],[-1,1],[-2,0],[-1,-1]]);
// (x wraps round a round world as the engine publishes it: map {width, flat})
export function compassTiles(unit,tiles,map={}){const wrap=x=>!map.flat&&map.width>0?((x%map.width)+map.width)%map.width:x;
    return compassOffsets.map(([dx,dy],i)=>({command:i+1,tile:tiles.find(t=>t.x===wrap(unit.x+dx)&&t.y===unit.y+dy)||null}));}
// One pager for every list: the choices marked fixed (Back, Menu) on every
// page after the page's own, with 'Next page' before them when needed ->
// {items, pages, page, fixed}
export function pageChoices(list,capacity,page){
    const fixed=list.filter(c=>c.fixed),own=list.filter(c=>!c.fixed);
    let size=Math.max(1,capacity-fixed.length);
    let pages=Math.max(1,Math.ceil(own.length/size));
    if(pages>1){size=Math.max(1,size-1);pages=Math.max(1,Math.ceil(own.length/size));}
    page=Math.min(Math.max(0,page),pages-1);
    return {items:own.slice(page*size,(page+1)*size),pages,page,fixed};
}
// The moves offered as Merlin offers its targets: up to `limit` listed
// directly; more, grouped by the row they lead to (no group larger than
// three) -> [{label, commands}] (one group each when direct)
export const compassRows=Object.freeze([['Northward',[8,1,2]],['East or west',[7,3]],['Southward',[6,5,4]]]);
export function compassGroups(commands,limit=4){
    if(commands.length<=limit)return commands.map(c=>({label:null,commands:[c]}));
    return compassRows.map(([label,row])=>({label,commands:row.filter(c=>commands.includes(c))})).filter(g=>g.commands.length);
}
// What the panel says when the game reports an order's outcome
export function resultLabel(r){if(!r)return '';if(r.done)return 'Done';
    return ['That order is not possible now','No moves left','Not possible there','The game moved on. Choose again.'][r.reason]||'That order is not possible now';}
export function mapBrowseDestinations(focus,tiles,map={}){
    return compassOffsets.map(([dx,dy],i)=>{
        let x=focus.x+dx;
        if(!map.flat&&map.width>0){x=((x%map.width)+map.width)%map.width;}
        return {command:16+i,tile:tiles.find(t=>t.x===x&&t.y===focus.y+dy&&t.terrain>=0)||null};
    }).filter(d=>d.tile);
}
const terrainColors=['#bca56b','#9a9950','#56834e','#305e3d','#827b48','#888a85','#a5b4a3','#e0eaf0','#52766d','#245b43','#376a91'];
export const unitCommands = Object.freeze(['North','North-east','East','South-east','South','South-west','West','North-west','Wait for later','Fortify unit','Skip unit turn']);
// The menu mirror (civ2SwitchMenu: the game's own menu items, labels and
// states). A menu item is sent as command 100000 + its id.
export const MENU_COMMAND=100000, MENU_END_TURN=0x490;
// (irreversible orders: confirmed first)
export const MENU_CONFIRM=Object.freeze([0x460,0x421]);
// Orders most used first: fortify and sleep, the settlers' work, then the rest
const ORDER_RANK=[0x450,0x451,0x410,0x411,0x412,0x413,0x470,0x480,0x445,0x430,0x41b,0x420,0x417,0x418,0x421,0x460];
export function menuOrders(items){
    const rank=i=>{const r=ORDER_RANK.indexOf(i.command);return r<0?ORDER_RANK.length:r;};
    return items.filter(i=>i.menu===4&&i.enabled&&i.command!==MENU_END_TURN).sort((a,b)=>rank(a)-rank(b));
}
export function menuViews(items){return items.filter(i=>i.menu===3&&i.enabled);}
export function menuOptions(items){return items.filter(i=>i.menu===1&&i.enabled);}
// (the game's Go To from the menu picks a city; the panel's map target picks a tile)
export function menuItemLabel(i){return (i.command===0x440?'Go to a city':i.label)+(i.checked?' — on':'');}
// Kingdom (2), Advisors (5) and World (6): their items the game enables
export const REPORT_MENUS=Object.freeze([[2,'Kingdom'],[5,'Advisors'],[6,'World reports'],[9,'Civilopedia']]);
export function menuReports(items,menu){return items.filter(i=>i.menu===menu&&i.enabled);}
// The window mirror (P6): a report's text as drawn, in reading order. A
// string drawn twice close by (its shadow) once; strings on one line (within
// a few pixels) joined left to right
export function reportLines(texts){
    const kept=[];
    for(const t of texts||[]){
        const s=String(t.text||'').replace(/\s+/g,' ').trim();
        if(!s||kept.some(k=>k.text===s&&Math.abs(k.x-t.x)<=3&&Math.abs(k.y-t.y)<=3))continue;
        kept.push({x:t.x,y:t.y,text:s});
    }
    kept.sort((a,b)=>a.y-b.y||a.x-b.x);
    const lines=[];
    for(const t of kept){
        const last=lines.at(-1);
        if(last&&Math.abs(t.y-last.y)<=4)last.parts.push(t);else lines.push({y:t.y,parts:[t]});
    }
    // (a - alone beside other words: the order on a unit's shield)
    // (a number alone, drawn on a city's picture beside its line: that city's size)
    const out=[];
    for(const l of lines.map(l=>l.parts.sort((a,b)=>a.x-b.x).map(p=>p.text)).map(p=>(p.length>1?p.filter(t=>t!=='-'):p).join(', '))){
        if(/^\d+$/.test(l)&&out.length)out[out.length-1]+=(/^\d+\. .*\)$/.test(out.at(-1))?', size ':', ')+l;
        else out.push(l);
    }
    return out;
}
// The words of a scene (a film, the city view, the end of the game)
export function sceneText(w){
    const lines=w.texts.map(t=>String(t.text).replace(/\s+/g,' ').trim()).filter(Boolean);
    return lines.map((l,i)=>i<lines.length-1&&!/[.!?:,]$/.test(l)?l+'.':l).join(' ')||'A scene from the game. Continue when you are ready.';
}
const rateNames=['Tax','Science','Luxuries'];
// The tax rates (P4): each rate up or down a tenth, within the government's
// maximum; the game balances the others
export function rateChoices(r){
    const rates=[r.tax,r.science,r.lux], out=[];
    rates.forEach((v,i)=>{
        const name=rateNames[i]+' '+v*10+'%'+(r.locks[i]?' (locked)':'');
        if(v<r.max)out.push({label:name+' — raise to '+(v+1)*10+'%',choice:10000+i*100+v+1});
        if(v>0)out.push({label:name+' — lower to '+(v-1)*10+'%',choice:10000+i*100+v-1});
    });
    rates.forEach((v,i)=>out.push({label:(r.locks[i]?'Unlock ':'Lock ')+rateNames[i].toLowerCase(),choice:20000+i}));
    return out;
}
export function ratesSummary(r){
    return 'Tax '+r.tax*10+'%, science '+r.science*10+'%, luxuries '+r.lux*10+'% (most '+r.max*10+'%). Income '+r.totalTax+' gold, upkeep '+r.upkeep+' gold, science '+r.totalScience+' a turn';
}
export function menuEnabled(items,command){return items.some(i=>i.command===command&&i.enabled);}
// Map targets (P3): a tile's offset from the unit (the map's staggered
// coordinates, wrapped round the world), its distance in moves and its
// direction; the legal targets of each kind; rows north to south
export function tileOffset(unit,tile,map={}){
    let dx=tile.x-unit.x;
    if(!map.flat&&map.width>0){dx=((dx%map.width)+map.width)%map.width;if(dx>map.width/2)dx-=map.width;}
    return {dx,dy:tile.y-unit.y};
}
// (as steps: straight ones, then diagonal ones, so that no two tiles share
// a name: 2 north, 1 north-east, or 1 north, 1 north-east beside it)
// The throne room (P6): its message, as GAME.TXT wraps it, read as one
// paragraph; its stage as the heading's line when it has none
export const THRONE_STAGES=['Your people honour you: an improvement for your throne room','Choose a section of your throne room to improve','Your throne room, rebuilt','Your throne room'];
// The Civilopedia (P6): its list, an entry's page or its description, by
// the report number the engine gives (category * 10 + page); a long
// paragraph shortened as a choice, read whole when chosen
export const PEDIA_PAGES=['Choose an entry','Entry','Description'];
export function pediaLabel(text,max=120){
    const t=text.replace(/\s+/g,' ').trim();
    return t.length>max?t.slice(0,max-1).replace(/\s+\S*$/,'')+'…':t;
}
// The longest preview of a label that fits, whole words and an ellipsis
export function fitLabel(label,fits){
    let t=label;
    for(let max=label.length;!fits(t)&&max>16;)t=pediaLabel(label.replace(/…$/,''),max-=4);
    return t;
}
export function throneMessage(texts){
    return [...texts].sort((a,b)=>a.y-b.y||a.x-b.x).map(t=>t.text.trim()).filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
}
export function targetDirection(dx,dy){
    if(!dx&&!dy)return 'Here';
    const ax=Math.abs(dx),ay=Math.abs(dy),diag=Math.min(ax,ay);
    const ns=dy<0?'north':'south',ew=dx>0?'east':'west',parts=[];
    if(ay>ax)parts.push((ay-ax)/2+' '+ns);
    if(ax>ay)parts.push((ax-ay)/2+' '+ew);
    if(diag)parts.push(diag+' '+ns+'-'+ew);
    return parts.join(', ');
}
const OCEAN=10;
export function tileContents(t,owner){
    const imp=t.improvements||0,parts=[];
    if(t.city)parts.push('city '+t.city);
    if(t.unit)parts.push((t.unitOwner===owner?'your ':'foreign ')+t.unit);
    if(imp&0x20)parts.push('railroad');else if(imp&0x10)parts.push('road');
    if((imp&0x0c)===0x0c)parts.push('farmland');else if(imp&0x04)parts.push('irrigation');else if(imp&0x08)parts.push('mine');
    if((imp&0x42)===0x42&&!t.city)parts.push('airbase');else if(imp&0x40)parts.push('fortress');
    if(imp&0x80)parts.push('pollution');
    if(t.river)parts.push('river');
    return parts;
}
export function targetLabel(t,unit,map={}){
    const {dx,dy}=tileOffset(unit,t,map);
    return [targetDirection(dx,dy)+' — '+(terrainNames[t.terrain]||'Unknown'),...tileContents(t,unit.owner)].join(', ');
}
// kind: 'goto' (a known tile the unit's kind can stand on), 'paradrop'
// (known land in range, no foreign unit), 'browse' (any known tile)
export function legalTargets(kind,targets,unit,map={}){
    const tiles=(targets?.tiles||[]).filter(t=>t.terrain>=0);
    const away=t=>t.x!==unit.x||t.y!==unit.y;
    if(kind==='browse')return tiles;
    if(kind==='paradrop')return tiles.filter(t=>{const {dx,dy}=tileOffset(unit,t,map);
        return away(t)&&t.terrain!==OCEAN&&(Math.abs(dx)+Math.abs(dy))/2<=targets.paradropRange&&!(t.unitOwner>=0&&t.unitOwner!==unit.owner);});
    // (domain: 0 land, 1 air, 2 sea)
    return tiles.filter(t=>away(t)&&(targets.domain===1||(targets.domain===2?t.terrain===OCEAN||!!t.city:t.terrain!==OCEAN)));
}
export function targetRows(tiles,unit,map={}){
    const rows=new Map();
    for(const t of tiles){if(!rows.has(t.y))rows.set(t.y,[]);rows.get(t.y).push(t);}
    return [...rows.entries()].sort((a,b)=>a[0]-b[0]).map(([y,list])=>{
        const dy=y-unit.y;
        list.sort((a,b)=>tileOffset(unit,a,map).dx-tileOffset(unit,b,map).dx);
        const named=list.filter(t=>t.city).map(t=>t.city);
        return {y,tiles:list,label:(dy?'Row '+Math.abs(dy)+(dy<0?' north':' south'):'Your row')+' — '+list.length+(list.length>1?' tiles':' tile')+(named.length?', '+named.join(', '):'')};
    });
}
// The city window (Phase 5): its citizens, tiles, specialists and units in words
export const CITY_COMMAND=5000000;
export const CITY_MENUS=['city-detail','city-tiles','city-people','city-buildings','city-units','production','confirm-economy'];
const specialistNames=['','Entertainer','Tax collector','Scientist'];
export function specialistName(type){return specialistNames[type]||'Specialist';}
export function specialistLabel(type,i,size){
    const next=size<5?null:specialistNames[type%3+1];
    return specialistName(type)+' '+(i+1)+(next?' — change to '+next.toLowerCase():size<5&&type!==1?' — change to entertainer':' — entertainers only below size 5');
}
export function cityPeople(w,size){
    const content=Math.max(0,size-w.happy-w.unhappy-w.angry-w.specialists);
    const parts=[w.happy+' happy',content+' content',w.unhappy+' unhappy'];
    if(w.angry)parts.push(w.angry+' angry');
    if(w.specialists)parts.push(w.specialists+(w.specialists>1?' specialists':' specialist'));
    return parts.join(', ')+(w.disorder?' — civil disorder':'');
}
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
export function cityTileLabel(t,city,map={}){
    if(t.index===20)return 'City centre — '+(terrainNames[t.terrain]||'Unknown')+': '+t.food+' food, '+plural(t.shields,'shield')+', '+t.trade+' trade';
    const {dx,dy}=tileOffset(city,t,map);
    if(t.terrain<0)return targetDirection(dx,dy)+' — unexplored';
    return targetDirection(dx,dy)+' — '+terrainNames[t.terrain]+': '+t.food+' food, '+plural(t.shields,'shield')+', '+t.trade+' trade — '+(t.worked?'worked':t.blocked?'not available':'not worked');
}
const orderNames={1:'fortifying',2:'fortified',3:'sleeping',4:'building a fortress',5:'building a road',6:'irrigating',7:'mining',8:'transforming',9:'cleaning pollution',10:'building an airbase',11:'going to a tile'};
export function cityUnitLabel(u){
    const o=orderNames[u.orders&15]||(u.orders<0?'ready':'busy');
    return (u.veteran?'Veteran ':'')+u.name+' — '+o+(u.health<100?', health '+u.health+'%':'');
}
export function cityResources(c){return [['Population',c.size],['Food stored',c.food],['Shields stored',c.shields],['Trade',c.trade],['Science',c.science],['Tax',c.tax]];}
export function citySummary(c){return c.name+', population '+c.size+', tile '+c.x+', '+c.y+', food stored '+c.food+', shields stored '+c.shields+', trade '+c.trade+', science '+c.science+', tax '+c.tax;}
export function productionLabel(p){return p.name+', '+p.retained+' of '+p.cost+' shields after change';}
export function researchProgress(r){return r&&r.cost>0?Math.max(0,Math.min(100,Math.round(100*r.progress/r.cost))):0;}
export function researchLabel(r){return r.name+(r.current?', current research, '+r.progress+' of '+r.cost+' beakers':'');}
export function productionCommand(city,item){return 1000+city*256+item+100;}
// Achievements for the Switch Game Hub (switch/docs/game-achievements.md; hub.config.json
// lists them): what the empire, the turn and the battles so far have earned.
export function achievementsEarned(empire,turn,battles=[]){
    const won={'first-city':empire?.cityCount>=1,'five-cities':empire?.cityCount>=5,'ten-cities':empire?.cityCount>=10,
        'ten-advances':empire?.advancesCount>=10,'forty-advances':empire?.advancesCount>=40,
        'hundred-turns':!!empire&&turn?.turn>=100,'first-victory':battles.some(b=>b.won)};
    return Object.keys(won).filter(id=>won[id]);
}
// Told to the hub for a hub player's own games only, each once a visit.
const achievementsTold=new Set();
function tellAchievements(ids){
    if(profile.mode!=='profile')return;
    for(const id of ids)if(!achievementsTold.has(id)){achievementsTold.add(id);
        try{window.parent.postMessage({type:'hub-achievement-unlocked',achievementId:id},window.location.origin);}catch{}}
}
export function battleLabel(b){return b.name+(b.attacking?' attacked':' defended')+' at tile '+b.x+', '+b.y+' and '+(b.won?'won':'lost')+' the battle.';}
export function unitCondition(h){return h.maxHp>0?Math.max(0,Math.min(100,Math.round(h.hp/h.maxHp*100))):0;}
export function healthLabel(h){return h.name+', health '+h.hp+' of '+h.maxHp+', movement remaining '+h.moves+' engine points';}
// The name picker (P5): letters in groups of six, the first letter of each
// word a capital; plain letters, spaces, - and ' (the game's code page)
export const LETTER_GROUPS=Object.freeze(['ABCDEF','GHIJKL','MNOPQR','STUVWX',"YZ -'"]);
// (a number's digits, for the fields that have one: a world's width and height)
export const DIGIT_GROUPS=Object.freeze(['01234','56789']);
export function numberField(field){return /^\d+$/.test(field?.initial||'');}
export function typeLetter(text,ch,max=255){
    if(text.length>=max)return text;
    const capital=!text||/[ -]$/.test(text);
    return text+(/[A-Za-z]/.test(ch)?(capital?ch.toUpperCase():ch.toLowerCase()):ch);
}
export function letterName(ch){return ch===' '?'Space':ch==='-'?'Hyphen':ch==="'"?'Apostrophe':ch;}
export function letterGroupLabel(group){return [...group].map(letterName).join(' ');}
// A dialog choice's label: a checkbox's state; an edit dialog's Accept with the names given
export function dialogChoiceLabel(c,edits=[],names=null){
    if(c.checked!==undefined)return c.label+': '+(c.checked?'On':'Off');
    if(c.index===10002&&names&&edits.some((e,i)=>names[i]!==e.initial))return 'Accept: '+names.join(', ');
    return c.label;
}
// What the start screen says when a start failed (main.js, startFailed)
export const START_FAILED={download:'Part of the game could not be downloaded. Check the internet connection, then choose Try again. Saved games are safe.',
    other:'Something went wrong while the game was starting. Choose Try again. Saved games are safe.'};
// A message's paragraphs: the game's lines run on, "\n" between the ones that stand alone
export function messageParagraphs(lines){return (lines||[]).map(l=>l==='\n'?l:l.trim()).join(' ').split('\n').map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);}
// Said aloud, a full stop only where a part ends without a mark of its own
export function spokenParts(parts){return parts.filter(Boolean).map((s,i,all)=>i<all.length-1&&!/[.!?:;,\u2026]["')]?$/.test(s)?s+'.':s).join(' ');}
export function dialogText(d){return messageParagraphs(d.text).join('\n');}
export function dialogSummary(d){return spokenParts([d.title?dialogHeading(d):'',...messageParagraphs(d.text)])||'Game message';}
// Quick Play: the game's own new-game questions, in the order it asks them,
// each with the answer given (the tribe's: quickPlayTribe). Any other question,
// or one without that answer, is left for the player.
export const QUICK_PLAY=Object.freeze([
    ['OpenCiv2','Start a New Game'],
    ['Choose Size of World','Small (40x50 squares, short game)'],
    ['Choose Difficulty Level','Chieftain (easiest)'],
    ['Choose Number of Rivals','3 Civilizations'],
    ['Choose How Active Barbarians Are','Villages Only'],
    ['Choose Game Rules','Standard Rules'],
    ['Choose Gender','Male'],
    ['Choose Your Tribe',null],
    ['Type In Your Name','Accept default values'],
    ['Choose Your City Style','Classical Forum']
]);
export const QUICK_PLAY_LABEL='Quick Play — start small world (easiest)';
// The game saves by itself from the first turn, in a file named from its
// leader's first two letters, over any there: so Quick Play leads the first of
// these tribes with no such file (paths: the game's files), null when all have
export const QUICK_PLAY_TRIBES=Object.freeze([['Romans','Caesar'],['Greeks','Alexander'],['Egyptians','Ramesses'],
    ['English','Henry VIII'],['French','Louis XIV'],['Zulus','Shaka'],['Japanese','Tokugawa']]);
export function quickPlayTribe(paths){
    const saved=new Set([...paths].map(p=>/(?:^|\/)(..)_auto\.sav$/i.exec(p)?.[1].toLowerCase()));
    return QUICK_PLAY_TRIBES.find(([,leader])=>!saved.has(leader.slice(0,2).toLowerCase()))||null;
}
export function quickPlayText(tribe){return 'Starting a small world at the easiest level, with 3 rivals. '+(tribe?'Automatic civilization choice: '+tribe[0]+' (first leader without an autosave).':'You will choose your tribe. All Quick Play leaders already have autosaves.');}
// Actual setup answers the engine has accepted, rather than a time estimate.
// World generation has no measured percentage; it can take longer on a slow device.
const QUICK_PLAY_STAGES=Object.freeze(['Starting new game','Choosing world size','Choosing difficulty','Choosing rivals',
    'Choosing barbarians','Choosing rules','Choosing gender','Choosing civilization','Choosing leader name','Choosing city style']);
export function quickPlayProgress(step,stop=false){
    if(step>=QUICK_PLAY.length)return 'Generating world…';
    if(stop)return 'Handing the remaining setup back to you…';
    return step+' of '+QUICK_PLAY.length+' setup choices set. '+QUICK_PLAY_STAGES[step]+'…';
}
// The answer to a question at a step: {index, values} (values: an edit
// dialog's own suggestions), or null when it is not the one expected
export function quickPlayAnswer(d,step,tribe=null){
    const [title,answer]=QUICK_PLAY[step]||[], label=answer??tribe?.[0], plain=t=>String(t||'').replace(/\s+/g,' ').trim();
    if(!d||!title||!label||plain(d.title)!==title)return null;
    const named=title==='Type In Your Name', edits=d.edits||[];
    if(edits.length!==(named?1:0)||named&&edits[0].initial!==tribe?.[1])return null;
    const found=(d.choices||[]).filter(c=>plain(c.label)===label&&c.checked===undefined);
    return found.length===1?{index:found[0].index,values:named?[edits[0].initial]:undefined}:null;
}
// The part of a long message from a character on that fits, ending between words
export function messagePart(text,from,fits){
    const ends=[...text.slice(from).matchAll(/\s+|$/g)].map(m=>from+m.index).filter(e=>e>from);
    let lo=0,hi=ends.length-1;
    while(lo<hi){const mid=(lo+hi+1)>>1;if(fits(text.slice(from,ends[mid])))lo=mid;else hi=mid-1;}
    return ends[lo]??text.length;
}
export function empireMetrics(e){return [['Treasury',e.gold],['Cities',e.cityCount],['Population',e.population*10000],['Military units',e.military],['Science',e.science],['Trade',e.trade]];}
export function empireRates(e){return [['Tax',e.taxRate],['Science',e.scienceRate],['Luxury',100-e.taxRate-e.scienceRate]];}
export function empireReports(e){return [
    e.name+', '+e.government+', '+Math.abs(e.year)+(e.year<0?' BC':' AD'),
    'Cities '+e.cityCount+', population '+e.population*10000,
    'Treasury '+e.gold+' gold, city tax output '+e.tax+', trade '+e.trade,
    'Science output '+e.science+', advances known '+e.advancesCount,
    'Tax rate '+e.taxRate+' percent, science '+e.scienceRate+' percent, luxury '+(100-e.taxRate-e.scienceRate)+' percent',
    'Units '+e.unitsCount+', military units '+e.military+', base attack '+e.attack+', base defence '+e.defense
];}
// Known, current player-owned state only. Empty food storage is a fact,
// not a forecast of starvation. No actions are issued by building this list.
export function turnBriefing(cities,empire,health,research=[]){
    const rows=[];
    for(const city of cities.filter(c=>c.disorder===true))
        rows.push({kind:'city',id:city.id,slot:city.slot,label:city.name+' — civil disorder'});
    if(health&&health.maxHp>0&&health.hp<health.maxHp)
        rows.push({kind:'unit',label:'Active '+health.name+' — health '+unitCondition(health)+'%'});
    if(empire&&Number.isInteger(empire.damagedUnits)&&empire.damagedUnits>0)
        rows.push({kind:'military',label:'Military advisor — '+plural(empire.damagedUnits,'damaged unit')});
    if(empire&&empire.gold<=0)rows.push({kind:'empire',label:'Treasury empty — review economy'});
    for(const city of cities.filter(c=>c.disorder!==true&&c.size>1&&c.food===0))
        rows.push({kind:'city',id:city.id,slot:city.slot,label:city.name+' — no food stored'});
    if(research.length&&!research.some(r=>r.current))rows.push({kind:'research',label:'Review current research'});
    if(health&&health.maxHp>0&&health.hp>=health.maxHp)
        rows.push({kind:'unit',label:'Active '+health.name+' — movement '+health.moves});
    if(cities.length&&!rows.some(r=>r.kind==='city'))rows.push({kind:'cities',label:'Review your cities'});
    return rows;
}
export function turnBriefingSummary(empire,turn){
    if(!empire)return 'Current turn. Review known priorities; no orders are given.';
    return 'Turn '+turn+' · '+empire.name+', '+Math.abs(empire.year)+(empire.year<0?' BC':' AD')+
        ' · '+empire.cityCount+(empire.cityCount===1?' city':' cities')+' · '+empire.gold+' gold. Review only.';
}
export async function installSwitch() {
    if(new URLSearchParams(location.search).get('switch')!=='1')return;
    document.documentElement.classList.add('switch-edition');
    try{await loadShared();}catch(e){console.error('Switch edition: the shared scanner did not load',e);return;}
    const manager=window.NarbeScanManager, voice=window.NarbeVoiceManager;
    const standalone=parent===window;
    // (the panel's own settings from before the shared scanner, kept once
    // where the hub keeps its own, unless the hub's are there already)
    try{const old=profile.mode==='standalone'?localStorage.getItem('civ2-switch-settings'):null;
        if(old!==null){const q=splitSettings(preferences(defaults,JSON.parse(old)));
            if(localStorage.getItem('narbe-scan-settings')===null)manager.updateSettings(q.scan);
            if(localStorage.getItem('narbe-voice-settings')===null)voice.updateSettings(q.voice);
            localStorage.removeItem('civ2-switch-settings');}}catch{}
    // Standalone first run: one switch auto-scans. Saved scan settings (hub or
    // standalone, including a saved two-switch choice) are left untouched.
    try{if(standalone&&localStorage.getItem('narbe-scan-settings')===null)manager.updateSettings({autoScan:true});}catch{}
    const currentPrefs=()=>({...defaults,...manager.getSettings(),...voice.getSettings()});
    let p=currentPrefs(),choices=[],signature='',hl={index:-1,parked:false,braked:false};
    manager.subscribe(()=>{p=currentPrefs();});voice.onSettingsChange(()=>{p=currentPrefs();});
    const offlineSpeechNote=()=>!voice.isOffline()?'':voice.getOfflineVoice()?'Offline: device voice. Saved voice unchanged.':'Offline speech unavailable. Text remains available.';
    const voiceName=()=>voice.isOffline()?(voice.getOfflineVoice()?voice.getVoiceDisplayName(voice.getOfflineVoice()):'Unavailable offline'):voice.getVoiceDisplayName(voice.getCurrentVoice());
    let settingsPage='',settingsReturn='orders',helpPage=-1,helpReturn='orders',practiceState='start';
    document.documentElement.classList.add('switch-edition');
    const panel=document.createElement('aside');panel.id='switch-panel';panel.setAttribute('aria-label','Switch controls');
    panel.innerHTML='<header class="sw-brand"><span>CIVILIZATION II</span><small>SWITCH EDITION</small></header><section class="sw-context"><h1 id="sw-heading">Welcome</h1><p id="sw-detail"></p></section><div id="switch-status" role="status" aria-live="polite" aria-atomic="true"></div><div id="sw-scan-badge"></div><div id="switch-choices" role="group" aria-labelledby="sw-heading"></div><footer id="sw-footer"></footer>';
    document.body.append(panel);
    const hero=document.createElement('section');
    hero.id='sw-title-art';
    hero.innerHTML='<div class="sw-title-mark"><span>OPEN CIV II</span><h1>CIVILIZATION<br>II</h1><p>SWITCH EDITION</p><div class="sw-title-rule"></div><p>Build. Discover. Lead.</p></div>';
    document.body.append(hero);
    const cityView=document.createElement('section');
    cityView.id='sw-city-view';
    cityView.setAttribute('aria-label','City council');
    document.body.append(cityView);
    const settingsView=document.createElement('section');settingsView.id='sw-settings-view';
    document.body.append(settingsView);
    const helpView=document.createElement('section');helpView.id='sw-help-view';
    document.body.append(helpView);
    let helpKey='';
    function openHelp(){helpReturn=menu;helpPage=0;practiceState='start';signature='';refresh();say(tutorialLessons[0].text);}
    const lessonText=lesson=>lesson.practice==='choice'?switchGuidance(p.autoScan,p.spaceBrake):lesson.text;
    function helpChoices(){
        const lesson=tutorialLessons[helpPage];
        const go=i=>{helpPage=i;practiceState='start';signature='';refresh();say(tutorialLessons[i].title+'. '+lessonText(tutorialLessons[i]));};
        const result=[{label:'Read lesson',run:()=>say(lesson.title+'. '+lessonText(lesson)+' '+lesson.tip)}];
        // (an exercise's choices first; the next lesson stays open to anyone who skips it)
        if(lesson.practice)for(const [label,next] of practiceStep(lesson.practice,practiceState).choices)result.push({label,run:()=>{
            practiceState=next;signature='';refresh();
            const heard=practiceStep(lesson.practice,next).say;if(heard)say(heard);}});
        if(helpPage<tutorialLessons.length-1)result.push({label:'Next lesson',run:()=>go(helpPage+1)});
        if(helpPage>0)result.push({label:'Previous lesson',run:()=>go(helpPage-1)});
        result.push({label:helpPage===tutorialLessons.length-1?'Finish tutorial':'Exit tutorial',run:()=>{helpPage=-1;menu=helpReturn;signature='';refresh();}});
        return result;
    }
    function renderHelp(){
        const key=helpPage+':'+practiceState+':'+p.autoScan;if(key===helpKey)return;helpKey=key;helpView.replaceChildren();
        const lesson=tutorialLessons[helpPage];
        const add=(tag,value,cls='')=>{const n=document.createElement(tag);n.textContent=value;n.className=cls;helpView.append(n);return n;};
        add('header','FIELD GUIDE · '+(helpPage+1)+' / '+tutorialLessons.length);
        add('h2',lesson.title);
        add('p',lessonText(lesson));
        add('p',lesson.practice&&practiceStep(lesson.practice,practiceState).say||lesson.tip,'sw-help-tip');
        add('footer','Practice does not change your game.');
    }
    let settingsViewKey='';
    function renderSettingsView(active,save,confirm){
        const k=JSON.stringify([active,save,confirm,p,standalone,offlineSpeechNote(),voiceName()]);if(k===settingsViewKey)return;settingsViewKey=k;
        settingsView.replaceChildren();
        const add=(tag,t,par=settingsView,cls='')=>{const n=document.createElement(tag);n.textContent=t;n.className=cls;par.append(n);return n;};
        add('header',save?'ROYAL ARCHIVE':'ACCESSIBILITY');
        add('h2',save?(confirm?'Replace current game?':'Save and continue'):'Your controls');
        if(save){
            add('p',confirm?'Unsaved progress may be lost. Choose Cancel to return.':'Save your progress or load an existing game using the original game file format.');
            const g=add('div','',settingsView,'sw-settings-grid');
            for(const [title,desc] of [['Save','Keep your current empire'],['Load','Resume a saved world']]){const item=add('div','',g,'sw-setting-card');add('strong',title,item);add('small',desc,item);}
            add('footer','Saved games are stored in this browser. Use the launch screen to export backups.');
        }else{
            add('p',[standalone?'Settings are saved on this device.':'Settings are inherited from your game hub.',offlineSpeechNote()].filter(Boolean).join(' '));
            const g=add('div','',settingsView,'sw-settings-grid');
            for(const [label,value] of [['Scanning',p.autoScan?'Automatic':'Manual'],['Interval',secondsLabel(p.scanInterval)],['Speech',p.ttsEnabled?'On':'Off'],['Speech wait',p.waitForSpeech?'On':'Off'],['Parking',p.parking],['Scan pause (optional second switch)',p.spaceBrake?'On':'Off'],['Voice',voiceName()],['Pitch',String(p.pitch)]]){
                const item=add('div','',g,'sw-setting-card');add('strong',value,item);add('small',label,item);
            }
            add('footer',switchGuidance(p.autoScan,p.spaceBrake));
        }
    }
    function secondsLabel(ms){return ms/1000+(ms===1000?' second':' seconds');}
    function settingsChoices(){
        const back=()=>{settingsPage='';menu=settingsReturn;signature='';refresh();};
        if(!standalone)return [{label:'Read inherited settings',run:()=>say((p.autoScan?'Automatic':'Manual')+' scanning, '+secondsLabel(p.scanInterval)+', speech '+(p.ttsEnabled?'on':'off')+', voice '+voiceName()+', pitch '+p.pitch)},{label:'Back',run:back}];
        const option=(label,key,values,format=v=>String(v))=>({label:label+': '+format(p[key]),run:()=>{change({[key]:cycleSetting(p[key],values)});signature='';refresh();say(label+': '+format(p[key]));}});
        const toggle=(label,key)=>option(label,key,[false,true],v=>v?'On':'Off');
        const next=page=>({label:page==='main'?'Scan settings':'Speech settings',run:()=>{settingsPage=page==='main'?'scan':'speech';signature='';refresh();}});
        if(settingsPage==='scan')return [option('Scanning','autoScan',[false,true],v=>v?'Automatic':'Manual'),option('Scan interval','scanInterval',[1000,2000,3000,4000,5000],secondsLabel),toggle('Scan pause (optional second switch)','spaceBrake'),option('Parking','parking',['off','chosen','auto']),option('Input sensitivity','inputSensitivity',[50,100,200,300],v=>v+' ms'),option('Loops before parking','loopsBeforeParking',[1,2,3]),{label:'Back to settings',run:()=>{settingsPage='main';signature='';refresh();}}];
        if(settingsPage==='speech')return [toggle('Speech','ttsEnabled'),toggle('Wait for speech','waitForSpeech'),{label:'Voice: '+voiceName(),run:()=>{voice.cycleVoice();p=currentPrefs();signature='';refresh();say('Voice: '+voiceName());}},option('Pitch','pitch',[.5,.75,1,1.25,1.5]),option('Speech rate','rate',[.5,.75,1,1.25,1.5,2]),option('Voice volume','volume',[.25,.5,.75,1]),{label:'Preview voice',run:()=>say('Welcome to Civilization Two Switch Edition')},{label:'Back to settings',run:()=>{settingsPage='main';signature='';refresh();}}];
        return [next('main'),next('speech'),{label:'Restore defaults',run:()=>{change(defaults);signature='';refresh();}},{label:'Back',run:back}];
    }
    const empireView=document.createElement('section');
    empireView.id='sw-empire-view';empireView.setAttribute('aria-label','Empire council');
    document.body.append(empireView);
    let empireViewKey='';
    function renderEmpireView(e){
        const key=JSON.stringify(e);
        if(key===empireViewKey)return;
        empireViewKey=key;empireView.replaceChildren();
        const add=(tag,label,parent=empireView,cls='')=>{const n=document.createElement(tag);n.textContent=label;n.className=cls;parent.append(n);return n;};
        add('header','EMPIRE COUNCIL');
        add('h2',e.name);
        add('p',e.government+' · '+Math.abs(e.year)+(e.year<0?' BC':' AD'));
        const grid=add('div','',empireView,'sw-city-resources');
        for(const [label,value] of empireMetrics(e)){
            const card=add('div','',grid,'sw-city-stat');
            add('strong',Number(value).toLocaleString('en-GB'),card);add('small',label,card);
        }
        const rates=add('div','',empireView,'sw-empire-rates');
        for(const [label,value] of empireRates(e)){
            const item=add('div','',rates,'sw-empire-rate');
            add('small',label+' '+value+'%',item);
            const track=add('div','',item,'sw-production-track');
            const fill=add('div','',track,'sw-production-fill');fill.style.width=Math.max(0,Math.min(100,value))+'%';
        }
        add('footer','Read detailed reports using the command panel. Allocations are read-only.');
    }
    const researchView=document.createElement('section');
    researchView.id='sw-research-view';
    researchView.setAttribute('aria-label','Technology and research');
    document.body.append(researchView);
    let researchViewKey='';
    function renderResearchView(research,empire,options,selected){
        const current=research.find(r=>r.current);
        const key=JSON.stringify([current,empire?.science,empire?.advancesCount,options,selected]);
        if(key===researchViewKey)return;
        researchViewKey=key;
        researchView.replaceChildren();
        const add=(tag,label,parent=researchView,cls='')=>{
            const node=document.createElement(tag);node.textContent=label;node.className=cls;parent.append(node);return node;
        };
        add('header','SCIENCE COUNCIL');
        const project=add('div','',researchView,'sw-research-project');
        add('small','CURRENT RESEARCH',project);
        add('h2',current?.name||'No current research',project);
        if(current){
            const track=add('div','',project,'sw-production-track');
            const fill=add('div','',track,'sw-production-fill');
            fill.style.width=researchProgress(current)+'%';
            add('small',current.progress+' / '+current.cost+' beakers · '+researchProgress(current)+'%',project);
        }
        const stats=add('div','',researchView,'sw-research-stats');
        for(const [label,value] of [['Science output',empire?.science],['Known advances',empire?.advancesCount],['New choices',research.filter(r=>!r.current).length]]){
            const card=add('div','',stats,'sw-city-stat');add('strong',String(value??'—'),card);add('small',label,card);
        }
        const available=add('div','',researchView,'sw-research-options');
        if(selected){
            add('small','PROPOSED RESEARCH',available);
            add('strong',selected,available);
            add('p','Confirm or cancel using the command panel.',available);
        }else{
            add('small','AVAILABLE ADVANCES · THIS PAGE',available);
            const grid=add('div','',available,'sw-research-grid');
            for(const r of options){
                const card=add('div',r.name,grid,'sw-research-option'+(r.current?' is-current':''));
                card.dataset.advance=String(r.advance);
                if(r.current)add('small','Current',card);
            }
            if(!options.length)add('p','No choices on this page.',available);
        }
        add('footer','Select an advance to change research. Current progress is shown above.');
    }
    let cityViewKey='';
    function renderCityView(city,cities,production,empire){
        const current=city&&production.find(p=>p.city===city.slot&&p.item===city.building);
        const w=city&&window.civ2SwitchCityWindow?.slot===city.slot?window.civ2SwitchCityWindow:null;
        const dataKey=JSON.stringify([city,current,city?null:cities,empire?.name,w]);
        if(dataKey===cityViewKey)return;
        cityViewKey=dataKey;
        cityView.replaceChildren();
        const add=(tag,label,parent=cityView,cls='')=>{
            const node=document.createElement(tag);node.textContent=label;node.className=cls;parent.append(node);return node;
        };
        add('header',empire?.name||'YOUR CIVILIZATION');
        if(!city){
            const sum=cities.reduce((a,c)=>a+c.size,0);
            add('h2','Your cities');
            add('p',cities.length+' settlements · '+sum+' total city size');
            const grid=add('div','',cityView,'sw-city-resources');
            const stats=[['Cities',cities.length],['Total city size',sum],['Trade',cities.reduce((a,c)=>a+c.trade,0)],['Science',cities.reduce((a,c)=>a+c.science,0)],['Tax',cities.reduce((a,c)=>a+c.tax,0)],['Shields stored',cities.reduce((a,c)=>a+c.shields,0)]];
            for(const [label,value] of stats){const card=add('div','',grid,'sw-city-stat');add('strong',String(value),card);add('small',label,card);}
            add('footer','Choose a city in the command panel to inspect its resources.');
            return;
        }
        add('h2',city.name);
        add('p',w?cityPeople(w,city.size):'Location '+city.x+', '+city.y);
        const grid=add('div','',cityView,'sw-city-resources');
        for(const [label,value] of cityResources(city)){const card=add('div','',grid,'sw-city-stat');add('strong',String(value),card);add('small',label,card);}
        const prod=add('div','',cityView,'sw-city-production');
        add('small','CURRENT PRODUCTION',prod);
        add('strong',current?.name||'Production details unavailable',prod);
        if(current&&current.cost>0){
            const track=add('div','',prod,'sw-production-track');
            const fill=add('div','',track,'sw-production-fill');
            fill.style.width=Math.max(0,Math.min(100,100*city.shields/current.cost))+'%';
            add('small',city.shields+' / '+current.cost+' shields (base cost)',prod);
        }
    }
    const unitCard=document.createElement('section');
    unitCard.id='sw-unit-card';
    unitCard.innerHTML='<strong id="sw-unit-name"></strong><div class="sw-unit-stats"><span id="sw-unit-hp"></span><span id="sw-unit-moves"></span></div><div class="sw-health-track"><div id="sw-health-fill"></div></div>';
    panel.querySelector('.sw-context').append(unitCard);
    const unitName=unitCard.querySelector('#sw-unit-name'), unitHp=unitCard.querySelector('#sw-unit-hp'), unitMoves=unitCard.querySelector('#sw-unit-moves'), unitFill=unitCard.querySelector('#sw-health-fill');
    const status=panel.querySelector('#switch-status'), buttons=panel.querySelector('#switch-choices');
    const heading=panel.querySelector('#sw-heading'), detail=panel.querySelector('#sw-detail'), footer=panel.querySelector('#sw-footer');
    let displayPage=0, displayKey='';
    const style=document.createElement('style');style.textContent=`
.switch-edition{--sw-side: min(47vw, 680px);--sw-gold:#f5ce7c;background:#151c22;}
.switch-edition body{overflow:hidden;overscroll-behavior:none;}
.switch-edition #game,.switch-edition #front{right:var(--sw-side);}
/* (#screen: placed and sized by host.js, switchCrop: the main map alone fills the area) */
.switch-edition #loading{right:var(--sw-side);z-index:5;}
#switch-panel{position:fixed;inset:0 0 0 auto;width:var(--sw-side);box-sizing:border-box;z-index:10;
background:linear-gradient(145deg,#28353c,#111a22 75%);color:#fff9e9;border-left:3px solid #a48b56;
padding:clamp(10px,1.5vw,24px);display:grid;grid-template-rows:auto auto auto minmax(0,1fr) auto;
gap:clamp(6px,1.1vh,14px);font:clamp(16px,1.7vw,26px)/1.2 system-ui,sans-serif;overflow:hidden;}
.sw-brand{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;border-bottom:1px solid #9b8557;padding-bottom:8px;color:var(--sw-gold);}
.sw-brand span{font:bold 1.22em Georgia,serif;letter-spacing:.055em}.sw-brand small{font-size:.56em;letter-spacing:.13em;}
.sw-context h1{font:bold 1.45em Georgia,serif;margin:0 0 6px;color:#fff2cb;}
.sw-context p{font-size:.86em;line-height:1.3;margin:0;color:#e0e8e9;overflow-wrap:anywhere;max-height:3.9em;overflow:hidden;}
#switch-status{background:#0b1118;border:1px solid #71818a;border-radius:4px;padding:.45em .6em;min-height:1.25em;font-size:.9em;overflow-wrap:anywhere;}
#switch-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:8px;min-height:0;}
#switch-panel button{box-sizing:border-box;font:600 clamp(16px,1.65vw,25px)/1.18 system-ui,sans-serif;min-width:0;min-height:0;width:100%;padding:.4em .55em;margin:0;border:2px solid #73858c;border-radius:5px;background:#283842;color:#fff9e9;box-shadow:none;overflow-wrap:anywhere;overflow:hidden;text-align:left;}
#switch-panel button.switch-focus,.switch-edition dialog button.switch-focus{background:#ffe19b!important;color:#101820!important;border-color:#fff!important;outline:3px solid #fff!important;outline-offset:0!important;box-shadow:inset 0 0 0 3px #9a6820!important;}
#switch-panel button.switch-focus:before{content:'▶ ';font-weight:bold;}
#switch-panel [data-narbe-scan-paused]{outline:4px dotted #fff;outline-offset:3px;}
#sw-scan-badge:empty{display:none;}
.narbe-scan-status-badge{display:inline-block;margin:.3em 0;padding:.2em .7em;border-radius:999px;background:#ffdf86;color:#111820;font-weight:800;}
#sw-title-art{display:none;position:fixed;inset:0 var(--sw-side) 0 0;z-index:4;background:linear-gradient(0deg,#101820e8,#10182020),url('hd/title.webp') center/cover no-repeat;background-color:#29363c;color:#ffe6a5;align-items:flex-end;justify-content:center;padding:clamp(18px,4vw,64px);box-sizing:border-box;text-align:center;pointer-events:none;}
.switch-edition.sw-launch #sw-title-art,.switch-edition.sw-setup #sw-title-art{display:flex;}
.switch-edition.sw-launch #front{opacity:0;pointer-events:none;}
.sw-title-mark{width:100%;text-shadow:0 2px 8px #000;}
.sw-title-mark h1{font:bold clamp(36px,7vw,104px)/.95 Georgia,serif;letter-spacing:.035em;margin:.2em 0;}
.sw-title-mark span,.sw-title-mark p{font:600 clamp(12px,1.7vw,22px)/1.2 system-ui;letter-spacing:.16em;margin:.55em 0;}
.sw-title-rule{height:2px;background:linear-gradient(90deg,transparent,#f5ce7c,transparent);margin:1em auto;width:75%;}
@media(max-width:760px) and (orientation:portrait){#sw-title-art{inset:0 0 63dvh;padding:8px;}.sw-title-mark h1{font-size:clamp(25px,9vw,60px);}.sw-title-mark p,.sw-title-mark span{font-size:12px;}}
@media(max-height:440px){.sw-title-mark h1{font-size:clamp(28px,6vw,64px);}.sw-title-mark p{margin:.25em 0;}.sw-title-rule{margin:.35em auto;}}
.sw-tile{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;border:1px solid #a9b3a5;border-radius:4px;min-width:0;overflow:hidden;text-shadow:0 1px 3px #000,0 0 4px #000;font-size:clamp(10px,1.25vw,18px);overflow-wrap:anywhere;}
.sw-tile small{font-size:.72em;}.sw-current{border:3px solid #fff1b1;box-shadow:inset 0 0 0 2px #18252a;}
.sw-tile.sw-target{outline:3px solid white;outline-offset:-3px;box-shadow:inset 0 0 0 5px #ffcb55;}
#sw-unit-card{display:none;margin-top:6px;padding:7px 9px;border:1px solid #a48b56;background:#17242c;border-radius:5px;}
#sw-unit-card.is-active{display:block;}
#sw-unit-name{font:600 1em Georgia,serif;color:#ffe5a4;display:block;}
.sw-unit-stats{display:flex;justify-content:space-between;gap:6px;font-size:.72em;margin:.3em 0;}
.sw-health-track{height:7px;background:#0b1118;border:1px solid #78878a;border-radius:3px;overflow:hidden;}
#sw-health-fill{height:100%;background:#a6d49a;}
@media(max-height:440px){#sw-unit-card{padding:4px;margin-top:2px;}.sw-health-track{height:4px;}#sw-unit-name{font-size:.85em;}}
#sw-city-view{display:none;position:fixed;inset:0 var(--sw-side) 0 0;z-index:6;box-sizing:border-box;padding:clamp(12px,2.4vw,32px);gap:clamp(5px,1.2vh,14px);grid-template-rows:auto auto auto minmax(0,1fr) auto;overflow:hidden;background:radial-gradient(ellipse at top,#414b46,#1c2b32 65%);color:#fff7df;font:600 clamp(14px,1.6vw,24px)/1.2 system-ui;}
.sw-city-active #sw-city-view{display:grid;}
#sw-city-view header{color:#f5ce7c;letter-spacing:.11em;font-size:.8em;text-transform:uppercase;}
#sw-city-view h2{font:bold clamp(24px,4vw,54px)/1 Georgia,serif;margin:0;overflow-wrap:anywhere;}
#sw-city-view p{font-size:.8em;color:#e4dfc9;margin:0;}
.sw-city-resources{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:6px;min-height:0;}
.sw-city-stat{background:#142229;border:1px solid #a48b56;border-radius:5px;padding:4px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;min-width:0;overflow:hidden;}
.sw-city-stat strong{font:bold clamp(20px,4vw,50px)/1 Georgia,serif;color:#ffe5a4;}
.sw-city-stat small{font-size:.7em;margin-top:4px;overflow-wrap:anywhere;}
.sw-city-production{border-top:1px solid #a48b56;padding-top:5px;display:grid;gap:4px;}
.sw-city-production strong{font-family:Georgia,serif;}
.sw-city-production small,#sw-city-view footer{font-size:.72em;}
.sw-production-track{background:#111a20;border:1px solid #a48b56;height:9px;border-radius:3px;overflow:hidden;}
.sw-production-fill{background:#f5ce7c;height:100%;}
@media(max-width:760px) and (orientation:portrait){#sw-city-view{inset:0 0 63dvh;padding:6px;gap:3px;font-size:12px;}#sw-city-view h2{font-size:22px;}.sw-city-stat strong{font-size:20px;}.sw-city-stat small{margin-top:0;}.sw-city-production{gap:2px;}.sw-production-track{height:4px;}}
@media(max-height:440px) and (orientation:landscape){#sw-city-view{padding:8px;gap:4px;font-size:14px;}#sw-city-view h2{font-size:26px;}.sw-city-stat strong{font-size:24px;}}
#sw-research-view{display:none;position:fixed;inset:0 var(--sw-side) 0 0;z-index:6;box-sizing:border-box;padding:clamp(12px,2.4vw,32px);gap:clamp(5px,1.2vh,14px);grid-template-rows:auto auto minmax(0,.7fr) minmax(0,1.3fr) auto;overflow:hidden;background:radial-gradient(ellipse at top,#43515c,#192831 70%);color:#fff7df;font:600 clamp(14px,1.6vw,24px)/1.2 system-ui;}
.sw-research-active #sw-research-view{display:grid;}
#sw-research-view header{color:#f5ce7c;letter-spacing:.11em;font-size:.8em;}
.sw-research-project{display:grid;gap:5px;border:1px solid #a48b56;background:#16252d;padding:8px;border-radius:5px;}
.sw-research-project h2{font:bold clamp(22px,3.5vw,46px)/1.1 Georgia,serif;margin:0;overflow-wrap:anywhere;}
.sw-research-project small,.sw-research-options small,#sw-research-view footer{font-size:.7em;color:#e7dfc8;}
.sw-research-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;min-height:0;}
.sw-research-options{display:grid;grid-template-rows:auto minmax(0,1fr);gap:5px;min-height:0;}
.sw-research-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:6px;min-height:0;}
.sw-research-option{display:flex;flex-direction:column;justify-content:center;text-align:center;overflow:hidden;overflow-wrap:anywhere;min-width:0;background:#243741;border:1px solid #819299;border-radius:5px;padding:4px;}
.sw-research-option.is-current{border-color:#f5ce7c;}
.sw-research-option.sw-target{outline:3px solid white;outline-offset:-3px;background:#ffe19b;color:#15232b;}
.sw-research-option.sw-target small{color:#15232b;}
.sw-research-options p{margin:0;font-size:.8em;}
@media(max-width:760px) and (orientation:portrait){#sw-research-view{inset:0 0 63dvh;padding:5px;gap:3px;font-size:12px;grid-template-rows:auto auto minmax(0,.65fr) minmax(0,1fr);}.sw-research-project{padding:3px;gap:2px;}.sw-research-project h2{font-size:18px;}#sw-research-view footer{display:none;}.sw-research-grid{gap:3px;}.sw-research-option{padding:2px;}}
@media(max-height:440px) and (orientation:landscape){#sw-research-view{padding:7px;gap:3px;font-size:14px;}.sw-research-project{padding:4px;gap:2px;}.sw-research-project h2{font-size:22px;}.sw-research-stats .sw-city-stat strong{font-size:22px;}}
#sw-empire-view{display:none;position:fixed;inset:0 var(--sw-side) 0 0;z-index:6;box-sizing:border-box;padding:clamp(12px,2.4vw,32px);gap:clamp(5px,1.2vh,14px);grid-template-rows:auto auto auto minmax(0,1fr) auto auto;overflow:hidden;background:radial-gradient(ellipse at top,#4c5142,#192831 70%);color:#fff7df;font:600 clamp(14px,1.6vw,24px)/1.2 system-ui;}
.sw-empire-active #sw-empire-view{display:grid;}
#sw-empire-view header{color:#f5ce7c;letter-spacing:.1em;font-size:.8em;}
#sw-empire-view h2{font:bold clamp(22px,3.5vw,46px)/1.1 Georgia,serif;margin:0;overflow-wrap:anywhere;}
#sw-empire-view p{margin:0;font-size:.8em;}
#sw-empire-view .sw-city-stat strong{font-size:clamp(14px,2.7vw,36px);overflow-wrap:anywhere;}
.sw-empire-rates{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}
.sw-empire-rate{display:grid;gap:4px;font-size:.8em;}
#sw-empire-view footer{font-size:.7em;}
@media(max-width:760px) and (orientation:portrait){#sw-empire-view{inset:0 0 63dvh;padding:5px;gap:3px;font-size:12px;}#sw-empire-view h2{font-size:19px;}#sw-empire-view footer{display:none;}#sw-empire-view .sw-city-stat strong{font-size:15px;}}
@media(max-height:440px) and (orientation:landscape){#sw-empire-view{padding:7px;gap:3px;font-size:14px;}#sw-empire-view h2{font-size:22px;}}
#sw-settings-view{display:none;position:fixed;inset:0 var(--sw-side) 0 0;z-index:7;box-sizing:border-box;padding:clamp(12px,2.4vw,32px);gap:clamp(5px,1.2vh,14px);grid-template-rows:auto auto auto minmax(0,1fr) auto;overflow:hidden;background:radial-gradient(ellipse at top,#4c5142,#192831 70%);color:#fff7df;font:600 clamp(14px,1.6vw,24px)/1.2 system-ui;}
.sw-settings-active #sw-settings-view{display:grid;}
#sw-settings-view header{color:#f5ce7c;letter-spacing:.1em;font-size:.8em;}
#sw-settings-view h2{font:bold clamp(22px,3.5vw,46px)/1.1 Georgia,serif;margin:0;}
#sw-settings-view p,#sw-settings-view footer{font-size:.75em;margin:0;}
.sw-settings-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(0,1fr);gap:6px;min-height:0;}
.sw-setting-card{display:flex;flex-direction:column;justify-content:center;text-align:center;background:#142229;border:1px solid #a48b56;border-radius:5px;padding:4px;overflow:hidden;}
.sw-setting-card strong{color:#ffe5a4;}.sw-setting-card small{font-size:.7em;}
@media(max-width:760px) and (orientation:portrait){#sw-settings-view{inset:0 0 63dvh;padding:5px;gap:3px;font-size:12px;}#sw-settings-view h2{font-size:19px;}#sw-settings-view footer{display:none;}.sw-settings-grid{gap:3px;}}
@media(max-height:440px) and (orientation:landscape){#sw-settings-view{padding:7px;gap:3px;font-size:14px;}#sw-settings-view h2{font-size:22px;}}
#sw-help-view{display:none;position:fixed;inset:0 var(--sw-side) 0 0;z-index:8;box-sizing:border-box;padding:clamp(12px,3vw,40px);gap:clamp(6px,2vh,20px);grid-template-rows:auto auto minmax(0,1fr) auto auto;overflow:hidden;background:radial-gradient(ellipse at top,#4c5142,#192831 70%);color:#fff7df;font:600 clamp(16px,1.8vw,26px)/1.35 system-ui;}
.sw-help-active #sw-help-view{display:grid;}
#sw-help-view header{color:#f5ce7c;letter-spacing:.1em;font-size:.72em;}
#sw-help-view h2{font:bold clamp(22px,3.5vw,46px)/1.1 Georgia,serif;margin:0;}
#sw-help-view p{margin:0;overflow-wrap:anywhere;}
#sw-help-view .sw-help-tip{font-size:.8em;padding:8px;border-left:3px solid #f5ce7c;background:#142229;}
#sw-help-view footer{font-size:.65em;}
@media(max-width:760px) and (orientation:portrait){#sw-help-view{inset:0 0 63dvh;padding:6px;gap:3px;font-size:12px;line-height:1.2;}#sw-help-view h2{font-size:19px;}#sw-help-view footer{display:none;}#sw-help-view .sw-help-tip{padding:3px;}}
@media(max-height:440px) and (orientation:landscape){#sw-help-view{padding:8px;gap:4px;font-size:14px;}#sw-help-view h2{font-size:22px;}}
/* Keep the scanner visible and readable even when long reports are spoken. */
#switch-status{max-height:2.6em;overflow:hidden;}
#switch-panel button.sw-tight{padding-top:0;padding-bottom:0;line-height:1;}
#switch-panel button{line-height:1.12;}
@media(max-height:440px){.sw-context p{display:none;}#switch-status{max-height:2.4em;}#switch-panel button{font-size:clamp(13px,2.8vh,16px);}.sw-brand{padding-bottom:3px;}.sw-context h1{margin-bottom:2px;}}
@media(max-height:340px){#sw-unit-card .sw-health-track{display:none;}#sw-unit-card{margin-top:0;}#sw-footer{font-size:10px;}}
#sw-footer{color:#e5dbbd;font-size:.66em;line-height:1.2;}
.switch-edition dialog button{font:600 20px system-ui;min-height:48px;}
@media(max-width:760px) and (orientation:portrait){
.switch-edition #game,.switch-edition #front{right:0;bottom:63dvh;}
.switch-edition #loading{right:0;top:12vh;}
#switch-panel{inset:auto 0 0;width:100%;height:63dvh;border-left:0;border-top:2px solid #a48b56;gap:5px;padding:8px;font-size:16px;}
#switch-panel button{font-size:16px;}.sw-context h1{font-size:1.2em;}.sw-context p{max-height:2.6em;}
}
@media(max-height:440px) and (orientation:landscape){#switch-panel{padding:7px;gap:4px;font-size:15px;}#switch-panel button{font-size:15px;padding:3px;}.sw-context p{max-height:2.6em;}}
`;
    // Switch-first gameplay hierarchy: keep the focused action, scan state, and
    // instructions visually distinct; a single column makes scan order legible.
    style.textContent += `
.switch-edition{--sw-side:min(43vw,620px);--sw-gold:#f4c96b;background:#0b1118;color:#f2f5f7;color-scheme:dark;}
#switch-panel{background:#111a23;border:0;border-left:1px solid #344350;padding:clamp(14px,1.8vw,28px);gap:clamp(8px,1.3vh,16px);grid-template-rows:auto auto auto minmax(0,1fr) auto;}
.sw-brand{border:0;padding:0 0 .7em;color:#f4c96b;}
.sw-brand span{font:750 1.05em/1.1 system-ui,sans-serif;letter-spacing:.09em;}
.sw-brand small{color:#b8c4ce;font-weight:700;}
.sw-context{padding:.2em 0;}
.sw-context h1{font:750 clamp(25px,2.7vw,42px)/1.08 system-ui,sans-serif;color:#fff;margin:0 0 .25em;}
.sw-context p{color:#bdc9d2;max-height:2.7em;}
#switch-status{background:#1b2935;border:1px solid #62788a;border-radius:8px;padding:.65em .8em;min-height:1.35em;font-weight:700;}
#switch-choices{grid-template-columns:minmax(0,1fr);grid-auto-rows:minmax(0,1fr);gap:clamp(7px,1vh,12px);}
#switch-panel button{font-size:clamp(19px,1.9vw,29px);line-height:1.16;padding:.46em .7em;border:2px solid #526779;border-radius:9px;background:#202d39;color:#f4f7f9;}
#switch-panel button.switch-focus,.switch-edition dialog button.switch-focus{background:#ffdf86!important;color:#111820!important;border:3px solid #fff!important;outline:3px solid #ffdf86!important;outline-offset:2px!important;box-shadow:inset 7px 0 0 #bb781c!important;}
#switch-panel button.switch-focus:before{content:'CURRENT  ·  ';content:'CURRENT  ·  ' / '';font-size:.68em;letter-spacing:.04em;}
#sw-footer{color:#c5d0d8;font-size:.8em;font-weight:650;line-height:1.35;}
#sw-city-view,#sw-research-view,#sw-empire-view{background:#0d1720;color:#f2f5f7;}
/* Keep the engine's own rendered map visible; this panel must not replace it. */
#sw-city-view header,#sw-research-view header{color:#f4c96b;font-weight:800;}
.sw-city-stat,.sw-research-project{background:#17232d;border-color:#526779;border-radius:9px;}
@media(max-width:760px){.switch-edition{--sw-side:min(52vw,620px);}#switch-panel{padding:10px;gap:7px;}#switch-panel button{font-size:clamp(17px,2.2vw,24px);}}
/* CVUX02: the start screen and the panel on short and narrow pages */
.sw-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;}
#switch-status{font-weight:600;color:#bdc9d2;}
.sw-scene .sw-context p{display:block;max-height:none;font-size:1em;}
.sw-scene #switch-status{white-space:nowrap;text-overflow:ellipsis;}
#switch-panel button{display:flex;align-items:center;font-size:clamp(16px,min(1.9vw,3.3vh),29px);padding:.2em .7em;line-height:1.12;}
#switch-panel button.switch-focus:before{flex:none;margin-right:.35em;}
#switch-choices{display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:minmax(48px,1fr);align-content:start;min-height:0;}
#switch-choices>button{min-height:48px;}
/* Reserve space for readable actions rather than repeated unit information. */
#switch-panel{padding:clamp(8px,1.3vw,18px);gap:clamp(4px,.8vh,9px);}
.sw-brand{padding-bottom:0;}
.sw-context h1{font-size:clamp(19px,2.1vw,32px);margin-bottom:4px;}
#switch-status{padding:.25em .5em;min-height:0;font-size:.78em;}
.sw-map-active .sw-context:has(#sw-unit-card.is-active) p{display:none;}
#switch-choices>button.switch-focus:before{content:'▶';font-size:.8em;}
@media(max-height:800px){#switch-choices{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}}
@media(max-height:440px){#switch-choices{grid-auto-rows:minmax(44px,1fr);}.sw-brand small{display:none;}#switch-choices>button{min-height:44px;}}

#sw-title-art{container-type:size;}
.sw-title-mark h1{font-size:clamp(26px,min(9cqw,15cqh),104px);letter-spacing:.02em;overflow-wrap:normal;}
.sw-title-mark span,.sw-title-mark p{font-size:clamp(11px,min(2.6cqw,3.4cqh),22px);}
@media(max-height:520px){#switch-panel{padding:8px;gap:5px;}.sw-brand{padding-bottom:4px;}.sw-context h1{font-size:1.1em;}#switch-panel button{padding:.25em .5em;}}
/* a small phone upright: the room goes to the choices, not to what is said twice */
@media(max-width:760px) and (max-height:760px) and (orientation:portrait){
#switch-panel{padding:8px;gap:5px;}.sw-brand{display:none;}#switch-panel{grid-template-rows:auto auto minmax(0,1fr) auto;}
.sw-context{padding:0;}.sw-context h1{font-size:19px;margin:0;}.sw-map-active .sw-context p{display:none;}.sw-context p{font-size:14px;}
#sw-unit-card{margin-top:3px;padding:2px 8px;}#sw-unit-name{display:inline;font-size:13px;}.sw-health-track{display:none;}
#switch-status{padding:3px 8px;min-height:0;white-space:nowrap;text-overflow:ellipsis;font-size:13px;}
#switch-choices{gap:4px;}#switch-panel button{padding:0 .5em;}#sw-footer{font-size:12px;line-height:1.1;}}
/* the map target outlined on the real map */
#sw-targets{position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:4;}
#sw-targets polygon{fill:rgba(244,201,107,.28);stroke:#f4c96b;stroke-width:3;}
/* a start that failed: all of why */
.sw-failed .sw-context p{display:block;max-height:none;color:#e4eaee;}
/* a game message: once, in all the room its choices leave */
.sw-message #switch-panel{grid-template-rows:auto minmax(0,1fr) auto auto auto;}
.sw-message .sw-context{display:flex;flex-direction:column;min-height:0;}
.sw-message .sw-context p{display:block;flex:1 1 0;min-height:0;max-height:none;overflow:hidden;white-space:pre-line;color:#e4eaee;font-size:clamp(15px,min(1.7vw,3vh),26px);line-height:1.35;}
.sw-message #switch-choices{grid-auto-rows:minmax(clamp(44px,9vh,76px),auto);}
/* (an upright phone, tall ones too: two to a row, or they leave the message no room) */
@media(max-width:760px) and (orientation:portrait){.sw-message #switch-choices{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}}
@media(max-width:760px) and (max-height:760px) and (orientation:portrait){.sw-message #switch-panel{grid-template-rows:minmax(0,1fr) auto auto auto;}}
/* lines to read as choices: all the room below the status line is theirs (the
   scan badge, even empty, would take the panel's flexible row from them) */
.sw-lines #switch-panel{display:flex;flex-direction:column;}
.sw-lines #switch-panel>*{flex:none;}
.sw-lines #switch-choices{flex:1 1 0;}
/* (the room stays as the lines were fitted to it: the status on one line, the
   scan badge at its end) */
.sw-lines #switch-status{white-space:nowrap;text-overflow:ellipsis;}
.sw-lines #sw-scan-badge{position:relative;height:0;}
.sw-lines .narbe-scan-status-badge:not([hidden]){position:absolute;right:.3em;bottom:calc(100% + clamp(4px,.8vh,9px));margin:0;padding:0 .6em;}
/* the name picker: its choices, more on a page, two to a row, so each keeps its size */
.sw-dense #switch-choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(48px,72px);}
.sw-dense #switch-choices>button{font-size:clamp(15px,min(1.7vw,2.9vh),24px);}
/* Let normal command labels wrap and grow at enlarged text sizes. Keep the
   existing description-preview layout separate. Only the
   command panel can scroll when its contents exceed the available height; the
   game canvas stays independently panned. */
.switch-edition:not(.sw-lines) #switch-panel{display:flex;flex-direction:column;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scroll-behavior:auto;}
.switch-edition:not(.sw-lines) #switch-panel>*{flex:none;}
.switch-edition:not(.sw-lines) #switch-choices{flex:1 0 auto;grid-auto-rows:auto;min-height:min-content;align-content:stretch;}
.sw-message:not(.sw-lines) #switch-panel>.sw-context{flex:1 1 0;min-height:min-content;}
.sw-message:not(.sw-lines) #switch-panel>.sw-context:has(#sw-detail:empty){flex:none;}
.sw-message:not(.sw-lines) .sw-context p{min-height:1.35em;}
.sw-message:not(.sw-lines) #switch-choices{flex:none;grid-auto-rows:minmax(clamp(44px,9vh,76px),auto);align-content:start;}
.sw-message:not(.sw-lines) #switch-panel:has(#sw-detail:empty) #switch-choices{flex:1 0 auto;align-content:stretch;}
.sw-quick .sw-context p{display:block;max-height:none;overflow:visible;}
.switch-edition:not(.sw-lines) #switch-choices.sw-wide-choices{grid-template-columns:minmax(0,1fr);}
.switch-edition:not(.sw-lines) #switch-choices>button::before{content:'▶︎';visibility:hidden;font-size:.8em;flex:none;margin-right:.35em;}
.switch-edition:not(.sw-lines) #switch-choices>button.switch-focus::before{visibility:visible;}
@media(prefers-reduced-motion:reduce){.switch-edition *, .switch-edition *::before,.switch-edition *::after{scroll-behavior:auto!important;animation-duration:.01ms!important;transition-duration:.01ms!important;}}
`;
    document.head.append(style);
    // (the hub's voice: its chosen voice, pitch and rate, and the hub's own speaker inside it)
    function say(label){if(!label){voice.cancel();return null;}return voice.speak(label);}
    // Leave: in the hub, back to it; on its own, the page again without ?switch=1
    async function leave(){globalMenu=null;if(parent!==window){
        // (the last save written before the hub takes the page away)
        try{await Promise.race([window.civ2Flush?.(),new Promise(ok=>setTimeout(ok,3000))]);}catch{}
        try{const origin=new URL(document.referrer).origin;if(/^https?:/.test(origin))parent.postMessage({action:'focusBackButton'},origin);}catch{}return;}
        const u=new URL(location.href);u.searchParams.delete('switch');location.href=u.href;}
    function visible(e){return e&&!e.disabled&&e.getClientRects().length>0&&!e.closest('[hidden]');}
    let lastBattle=0, lastTurn='', lastDialog=0, dialogPage=0, lastResult=window.civ2SwitchResult?.serial||0;
    // The global menu (on every screen: 'Menu…'): null, 'menu' or 'confirm-exit'
    let globalMenu=null;
    // (before the game runs, the choice kept where the game reads it when it starts)
    function musicOn(){if(window.civ2SwitchMusic)return window.civ2SwitchMusic.on;return getSetting('music')!=='off';}
    function setMusic(on){if(window.civ2SwitchMusic)return window.civ2SwitchMusic.set(on);setSetting('music',on?'on':'off');return on;}
    function globalChoices(s){
        const back=()=>{globalMenu=null;signature='';refresh();};
        if(globalMenu==='game-options')return [...menuOptions(window.civ2SwitchMenu||[]).map(i=>({label:menuItemLabel(i),
            run:()=>{globalMenu=null;sendCommand(s,MENU_COMMAND+i.command);signature='';refresh();}})),
            {label:'Back',fixed:true,run:()=>{globalMenu='menu';signature='';refresh();}}];
        if(globalMenu==='confirm-exit')return [{label:'Cancel',run:()=>{globalMenu='menu';signature='';refresh();}},
            {label:(parent!==window?'Return to hub':'Leave switch mode')+(s&&s.phase!=='busy'?' — unsaved progress is lost':''),run:leave}];
        const list=[{label:'Music: '+(musicOn()?'On':'Off'),run:()=>{const on=setMusic(!musicOn());say('Music '+(on?'on':'off'));signature='';refresh();}}];
        list.push({label:'Accessibility settings',run:()=>{globalMenu=null;settingsReturn=menu;settingsPage='main';signature='';refresh();}},
            {label:'Tutorial and help',run:()=>{globalMenu=null;openHelp();}});
        if(s&&(s.phase==='unit-input'||s.phase==='player-input')){
            list.push({label:'Save game',run:()=>{globalMenu=null;sendCommand(s,14);}});
            // (the game's own options: Game, Graphic and City Report options)
            if(menuOptions(window.civ2SwitchMenu||[]).length)list.push({label:'Game options',run:()=>{globalMenu='game-options';signature='';refresh();}});
        }
        list.push({label:parent!==window?'Exit game':'Exit switch mode',run:()=>{globalMenu='confirm-exit';signature='';refresh();}},{label:'Back',fixed:true,run:back});
        return list;
    }
    // (the name picker: {field, text, group}; the edit dialog's names)
    // (Quick Play under way: the step to answer next, the dialog last answered,
    // whether the player asked for the rest; and what to say when it hands over)
    let quick=null, quickNote='';
    const quickDetails=()=>quick?quickPlayText(quick.tribe)+' '+quickPlayProgress(quick.step,quick.stop):'';
    // Answers the game's next question; hands over to the player at any other
    function quickPlay(asked,launch){
        if(launch||settingsPage||helpPage>=0||(!asked&&['unit-input','player-input'].includes(window.civ2SwitchState?.phase))){quick=null;return;}
        if(!asked||asked.id===quick.id)return;
        if(quick.step>=QUICK_PLAY.length){quick=null;return;}
        const answer=quick.stop?null:quickPlayAnswer(asked,quick.step,quick.tribe);
        if(answer&&window.civ2SwitchDialogSelect?.(asked.id,answer.index,answer.values)){quick.step++;quick.id=asked.id;return;}
        quickNote=quick.stop?'Quick Play stopped.':!quick.tribe&&QUICK_PLAY[quick.step][1]===null?'Every tribe Quick Play uses has an automatic save. A new game with the same leader replaces it.'
            :'Quick Play stopped. This question is yours to answer.';quick=null;
    }
    let picker=null, names=[], shownScreen='', message={from:0,to:0,more:false}, heldAnnouncement='', failureTold=false;
    // (the map target selector: its kind, the menu to go back to, the row chosen)
    let targetKind='goto', targetReturn='orders', targetRow=null;
    function openTargets(kind,back){targetKind=kind;targetReturn=back;targetRow=null;menu='target';signature='';refresh();}
    // (the city's tile row chosen; when the game's city window was last asked to close)
    let cityTileRow=null, cityCloseAsked=0;
    // (the Kingdom, Advisors or World menu shown; the game window last announced)
    let reportMenu=2, lastWindow=0, confirmLaunch=false;
    let pendingOrder=null, page=0, menu='orders', unitKey='', cityPage=0, selectedCity=null, cityReturn='orders', economyPage=0, pendingEconomy=null;
    // The game republishes its state thousands of times a second, so a choice
    // made after a scan delay is sent against the current state when that is
    // still the same phase, turn, unit and tile as the choice was made for.
    function sameMoment(a,b){const u=a?.unit,v=b?.unit;return !!a&&!!b&&a.phase===b.phase&&a.turn===b.turn&&
        (!u&&!v||!!u&&!!v&&u.id===v.id&&u.slot===v.slot&&u.x===v.x&&u.y===v.y&&u.movesUsed===v.movesUsed);}
    function sendCommand(s,cmd,cityId){const now=window.civ2SwitchState,at=sameMoment(s,now)?now:s;
        if(!window.civ2SwitchCommand?.(at.generation,cmd,cityId))say('That order is not possible now');}
    function refresh(){
        const d=document.querySelector('dialog[open]'), start=document.getElementById('start');
        const launch=visible(start);
        document.documentElement.classList.toggle('sw-launch',launch);
        document.documentElement.classList.toggle('sw-failed',launch&&!!window.civ2StartFailed);
        // (before the game has a map, e.g. while setting up a game: the title art, not the game's bare desktop)
        document.documentElement.classList.toggle('sw-setup',!launch&&!window.civ2SwitchView);
        const battles=window.civ2SwitchBattles||[], health=window.civ2SwitchHealth, turn=window.civ2SwitchTurn;
        tellAchievements(achievementsEarned(window.civ2SwitchEmpire,turn,battles));
        let announcement=heldAnnouncement;heldAnnouncement='';
        if(turn){const t=turn.turn+':'+turn.human;if(t!==lastTurn){lastTurn=t;announcement=turn.human?'Your turn '+turn.turn:'Other civilizations taking their turns';}}
        if(battles.length&&battles.at(-1).serial>lastBattle){lastBattle=battles.at(-1).serial;announcement=battleLabel(battles.at(-1));}
        // (held while the page's own message or the Menu is open)
        if(quick&&!d&&!globalMenu)quickPlay(window.civ2SwitchDialog,launch);
        const nativeDialog=quick?null:window.civ2SwitchDialog, gameWindow=quick||nativeDialog?null:window.civ2SwitchWindow;
        document.documentElement.classList.toggle('sw-quick',!!quick&&!d&&!globalMenu);
        let list=[],key='';
        if(d){key='dialog:'+d.id;list=[...d.querySelectorAll('button')].filter(visible).map(e=>({label:e.textContent.trim(),run:()=>e.click(),element:e}));}
        else if(quick){
            key='quick-play:'+!!quick.stop;
            list=[{label:'Repeat details',run:()=>say(quickDetails())},
                ...(quick.stop?[]:[{label:'Stop — answer the rest myself',run:()=>{if(quick)quick.stop=true;signature='';refresh();}}])];
        }
        else if(nativeDialog){
            key='native-dialog:'+nativeDialog.id;
            if(lastDialog!==nativeDialog.id){lastDialog=nativeDialog.id;dialogPage=0;announcement=spokenParts([quickNote,dialogSummary(nativeDialog)]);quickNote='';picker=null;message={from:0,to:0,more:false};
                names=(nativeDialog.edits||[]).map(e=>e.initial);}
            const edits=nativeDialog.edits||[], again=()=>{signature='';refresh();};
            if(picker){
                // P5: the letters of one field, a group at a time
                // (the five groups, Done and Delete on one page; the picker opens
                // empty, the suggested name kept under More)
                const field=edits[picker.field], number=numberField(field), groups=number?DIGIT_GROUPS:LETTER_GROUPS, typed=ch=>{picker.text=typeLetter(picker.text,ch,field?.maxLength);picker.group=-1;say(letterName(ch)+'. '+(picker.text||'empty'));again();};
                key+=':picker';
                if(picker.group>=0)list=[...groups[picker.group]].map(ch=>({label:letterName(typeLetter(picker.text,ch).slice(-1)),run:()=>typed(ch)}))
                    .concat({label:number?'Back to numbers':'Back to letter groups',fixed:true,run:()=>{picker.group=-1;again();}});
                else if(picker.more)list=[{label:'Clear',run:()=>{picker.text='';picker.more=false;say('Cleared');again();}},
                    {label:'Use the suggested '+(number?'number':'name')+': '+(field?.initial||'empty'),run:()=>{picker.text=field?.initial||'';picker.more=false;say(picker.text);again();}},
                    {label:'Stop typing — keep '+(names[picker.field]||'empty'),run:()=>{picker=null;again();}},
                    {label:number?'Back to numbers':'Back to letters',fixed:true,run:()=>{picker.more=false;again();}}];
                else list=[...groups.map((g,i)=>({label:letterGroupLabel(g),run:()=>{picker.group=i;again();}})),
                    {label:'Done — '+(picker.text||'empty'),run:()=>{names[picker.field]=picker.text;say((field?.label||'Name')+' '+picker.text);picker=null;again();}},
                    {label:number?'Delete last number':'Delete last letter',run:()=>{picker.text=picker.text.slice(0,-1);say(picker.text||'empty');again();}},
                    {label:'More…',run:()=>{picker.more=true;again();}}];
            }else list=[{label:'Read message',run:()=>say(dialogSummary(nativeDialog))},
                // (a message longer than the panel has room for: its next part, then its start again)
                ...(message.more?[{label:'More of the message',run:()=>{const all=dialogText(nativeDialog);message.from=message.to<all.length?message.to:0;fitMessage(all);say(detail.textContent);}}]:[]),
                // (the advisor's advice the game showed beside this decision)
                ...(nativeDialog.note?[{label:"Read advisor's advice",run:()=>say(spokenParts([nativeDialog.note.title,...messageParagraphs(nativeDialog.note.text)]))}]:[]),
                // (each edit field: its text, changed with the name picker)
                ...edits.map((e,i)=>({label:'Change '+(e.label.replace(/:$/,'')||'name')+': '+(names[i]||'empty'),run:()=>{picker={field:i,text:'',group:-1,more:false};again();}})),
                // (the usual questions answered for the player, beside asking them)
                ...(quickPlayAnswer(nativeDialog,0)?[{label:QUICK_PLAY_LABEL,run:()=>{quick={step:0,id:0,stop:false,tribe:quickPlayTribe(window.civ2Fs?.files.keys()||[])};settingsPage='';helpPage=-1;
                    say(quickPlayText(quick.tribe));signature='';refresh();}}]:[]),
                ...nativeDialog.choices.map(c=>({label:dialogChoiceLabel(c,edits,names),run:()=>{
                    if(!window.civ2SwitchDialogSelect?.(nativeDialog.id,c.index,edits.length?names:undefined))say('Choice unavailable');
                }}))];
        }
        else if(gameWindow){
            // P6: the report read line by line; its buttons and scroll bars as choices
            key='game-window:'+gameWindow.serial;
            const pick=choice=>()=>{if(!window.civ2SwitchWindowSelect?.(gameWindow.serial,choice))say('Choice unavailable');};
            const buttons=gameWindow.controls.filter(c=>c.kind===6&&c.label&&c.enabled).map(c=>({label:c.label.replace(/&/g,''),fixed:/^(close|ok|done)$/i.test(c.label.replace(/&/g,'')),run:pick(c.index)}));
            const bars=gameWindow.controls.filter(c=>c.kind===8).flatMap(c=>[
                ...(c.pos<c.hi?[{label:'Scroll down',run:pick(100000+c.index*1000+c.pos+1)}]:[]),
                ...(c.pos>c.lo?[{label:'Scroll up',run:pick(100000+c.index*1000+c.pos-1)}]:[])]);
            if(gameWindow.kind===4){
                // (the Civilopedia: its entries, or an entry's page or description)
                const mode=gameWindow.report%10;
                const items=gameWindow.controls.filter(c=>c.kind===9).map(c=>({label:c.label,run:pick(c.index)}));
                const lines=mode===2?gameWindow.texts.map(t=>t.text.trim()).filter(Boolean):reportLines(gameWindow.texts);
                if(lastWindow!==gameWindow.serial){lastWindow=gameWindow.serial;announcement=mode===0?PEDIA_PAGES[0]:lines[0]||PEDIA_PAGES[mode];}
                list=mode===0?[...items,...buttons]:[{label:mode===2?'Read description':'Read whole entry',run:()=>say(lines.join('. '))},
                    ...buttons.filter(b=>!b.fixed),...lines.map(l=>({label:pediaLabel(l),preview:true,run:()=>say(l)})),...buttons.filter(b=>b.fixed)];
            }else if(gameWindow.kind===3){
                // (the throne room: its message, its pieces, Continue)
                const message=throneMessage(gameWindow.texts)||THRONE_STAGES[gameWindow.report]||'Your throne room';
                if(lastWindow!==gameWindow.serial){lastWindow=gameWindow.serial;announcement=THRONE_STAGES[gameWindow.report]||message;}
                list=[{label:'Read message',run:()=>say(message)},...buttons.filter(b=>!/^continue$/i.test(b.label)),
                    ...buttons.filter(b=>/^continue$/i.test(b.label)).map(b=>({...b,fixed:true}))];
            }else if(gameWindow.kind===5){
                // (the spaceship: its statistics; Launch asked again first)
                const lines=gameWindow.texts.map(t=>t.text.trim()).filter(Boolean);
                if(lastWindow!==gameWindow.serial){lastWindow=gameWindow.serial;confirmLaunch=false;announcement='Spaceship. '+(lines.at(-1)||'');}
                const ask=on=>()=>{confirmLaunch=on;signature='';refresh();};
                key+=':'+confirmLaunch;
                list=confirmLaunch?[{label:'Cancel',run:ask(false)},{label:'Confirm: Launch the spaceship',run:pick(1)}]
                    :[{label:'Read spaceship status',run:()=>say(lines.join('. '))},
                    ...(buttons.some(b=>!b.fixed)?[{label:'Launch',run:ask(true)}]:[]),
                    ...lines.map(l=>({label:l,preview:true,run:()=>say(l)})),...buttons.filter(b=>b.fixed)];
            }else if(gameWindow.kind===6){
                if(lastWindow!==gameWindow.serial){lastWindow=gameWindow.serial;announcement=sceneText(gameWindow);}
                list=[...(gameWindow.texts.length?[{label:'Read again',run:()=>say(sceneText(gameWindow))}]:[]),...buttons];
            }else if(gameWindow.kind===2&&gameWindow.rates){
                const r=gameWindow.rates;
                if(lastWindow!==gameWindow.serial){lastWindow=gameWindow.serial;announcement=ratesSummary(r);}
                list=[{label:'Read rates',run:()=>say(ratesSummary(r))},...rateChoices(r).map(c=>({label:c.label,run:pick(c.choice)})),...buttons];
            }else{
                const lines=reportLines(gameWindow.texts);
                if(lastWindow!==gameWindow.serial){lastWindow=gameWindow.serial;if(lines.length)announcement=lines[0];}
                list=[{label:'Read whole report',run:()=>say(lines.join('. '))},...buttons.filter(b=>!b.fixed),...bars,
                    ...lines.map(l=>({label:l,preview:true,run:()=>say(l)})),...buttons.filter(b=>b.fixed)];
            }
        }
        else if(helpPage>=0){key='help:'+helpPage+':'+practiceState;list=helpChoices();}
        else if(settingsPage){key='settings:'+settingsPage;list=settingsChoices();}
        else if(launch){
            key='start';
            const failed=window.civ2StartFailed;
            if(failed&&!failureTold)announcement=START_FAILED[failed]||START_FAILED.other;
            failureTold=!!failed;
            const labels={play:failed?'Try again':'Enter game — new or saved world','export-saves':'Export saved games','import-label':'Import saved games'};
            list=[...start.querySelectorAll('button, label.button')].filter(visible).map(e=>({label:labels[e.id]||e.textContent.trim(),run:()=>e.click()}));
            list.push({label:'Accessibility settings',run:()=>{settingsReturn='orders';settingsPage='main';signature='';refresh();}});
            list.push({label:'Interactive tutorial',run:openHelp});
        }
        else {const s=window.civ2SwitchState;const tiles=window.civ2SwitchTiles||[]; const cities=window.civ2SwitchCities||[]; const empire=window.civ2SwitchEmpire; const production=window.civ2SwitchProduction||[], research=window.civ2SwitchResearch||[];key=s?.phase==='unit-input'?'unit:'+s.unit.id+':'+s.unit.x+':'+s.unit.y+':'+tiles.map(t=>tileLabel(t)).join('|'):'waiting';
            if(key.startsWith('unit:')){
                // Neutral entry: a new turn returns to the command council even
                // when the same unit is still active on the same tile.
                const identity=s.turn+':'+s.unit.id+':'+s.unit.x+':'+s.unit.y;
                if(identity!==unitKey){unitKey=identity;menu='orders';page=0;displayKey='';}
                if(menu==='orders'){
                    list=[{label:'Move or attack',run:()=>{menu='move';page=0;signature='';refresh();}},
                        {label:'Unit orders',run:()=>{menu='unit-actions';signature='';refresh();}},
                        {label:'Empire management',run:()=>{menu='management';signature='';refresh();}},
                        {label:'Inspect nearby terrain',run:()=>{menu='inspect';page=0;signature='';refresh();}},
                        {label:'Explore map — browse only',run:()=>{menu='map-browse';signature='';refresh();}}];
                    if(menuEnabled(window.civ2SwitchMenu||[],MENU_END_TURN))list.push({label:'End turn now',run:()=>{menu='confirm-end-turn';signature='';refresh();}});
                }else if(menu==='unit-actions'){
                    const orders=menuOrders(window.civ2SwitchMenu||[]);
                    // (the game's Orders menu as it stands for this unit; before the mirror, the three basic orders)
                    list=orders.length?orders.map(i=>({label:menuItemLabel(i),run:()=>{
                        if(i.command===0x441){openTargets('paradrop','unit-actions');}
                        else if(MENU_CONFIRM.includes(i.command)){pendingOrder={label:i.label,command:i.command};menu='confirm-order';signature='';refresh();}
                        else sendCommand(s,MENU_COMMAND+i.command);}}))
                        :[...unitCommands.slice(8).map((label,i)=>({label,run:()=>sendCommand(s,i+9)}))];
                    if(window.civ2SwitchCanFound)list.unshift({label:'Found city',run:()=>{menu='confirm-found';signature='';refresh();}});
                    if(health)list.push({label:'Read unit status',run:()=>say(healthLabel(health))});
                    list.push({label:'Back to command council',run:()=>{menu='orders';signature='';refresh();}});
                }else if(menu==='confirm-order'&&pendingOrder){
                    const a=pendingOrder;
                    list=[{label:'Cancel',run:()=>{menu='unit-actions';signature='';refresh();}},
                        {label:'Confirm: '+a.label,run:()=>{menu='orders';sendCommand(s,MENU_COMMAND+a.command);signature='';refresh();}}];
                }else if(menu==='confirm-end-turn'){
                    list=[{label:'Cancel',run:()=>{menu='orders';signature='';refresh();}},
                        {label:'End turn now — units with moves left stay where they are',run:()=>{menu='orders';sendCommand(s,MENU_COMMAND+MENU_END_TURN);signature='';refresh();}}];
                }else if(menu==='view'){
                    list=menuViews(window.civ2SwitchMenu||[]).map(i=>({label:menuItemLabel(i),run:()=>sendCommand(s,MENU_COMMAND+i.command)}));
                    list.push({label:'Back to exploring',fixed:true,run:()=>{menu='map-browse';signature='';refresh();}});
                }else if(menu==='confirm-found'){
                    list=[{label:'Cancel',run:()=>{menu='orders';signature='';refresh();}},{label:'Found city with default name',run:()=>{menu='orders';sendCommand(s,13);signature='';refresh();}}];
                }else if(['cities','city-detail','production','research','confirm-economy','empire','save-load','confirm-load','management','reports'].includes(menu)){
                    list=[];
                }else if(menu==='map-browse'){
                    const focus=window.civ2SwitchFocus||s.unit;
                    const known=mapBrowseDestinations(focus,tiles,window.civ2SwitchMap||{});
                    const here=tiles.find(t=>t.x===focus.x&&t.y===focus.y&&t.terrain>=0);
                    list=[];
                    if(here)list.push({label:'Inspect '+tileLabel(here).replace('Tile','tile'),run:()=>say(tileLabel(here)+(focus.x===s.unit.x&&focus.y===s.unit.y?' — active unit location':''))});
                    known.forEach(d=>list.push({label:'Pan '+unitCommands[d.command-16]+' to '+terrainNames[d.tile.terrain]+' at '+d.tile.x+', '+d.tile.y,run:()=>sendCommand(s,d.command)}));
                    list.unshift({label:'Browse tiles on the map',run:()=>openTargets('browse','map-browse')});
                    if(menuViews(window.civ2SwitchMenu||[]).length)list.push({label:'Zoom and map view',run:()=>{menu='view';signature='';refresh();}});
                    list.push({label:'Center map on active unit',run:()=>sendCommand(s,24)},
                        {label:'Back to command council',run:()=>{menu='orders';signature='';refresh();}});
                }else if(menu==='move'){
                    const dests=compassTiles(s.unit,tiles,window.civ2SwitchMap||{}).filter(d=>d.tile);
                    const move=d=>({label:unitCommands[d.command-1]+' — '+(terrainNames[d.tile.terrain]||'Unexplored'),command:d.command,run:()=>sendCommand(s,d.command)});
                    // (page: 0 the directions or their rows; n the nth row's directions)
                    const groups=compassGroups(dests.map(d=>d.command),Math.max(1,choiceCapacity(window.innerHeight)+1-2));
                    if(page>0&&groups[page-1]?.label){
                        list=groups[page-1].commands.map(c=>move(dests.find(d=>d.command===c)));
                        list.push({label:'Other directions',fixed:true,run:()=>{page=0;signature='';refresh();}});
                    }else{
                        list=groups.map((g,i)=>g.label?{label:g.label+': '+g.commands.map(c=>unitCommands[c-1]).join(', '),
                            run:()=>{page=i+1;signature='';refresh();}}:move(dests.find(d=>d.command===g.commands[0])));
                        list.push({label:'Go to a farther tile',run:()=>openTargets('goto','move')});
                        list.push({label:'Back to orders',fixed:true,run:()=>{menu='orders';page=0;signature='';refresh();}});
                    }
                }else if(menu==='target'){
                    // P3: up to 8 targets directly; more, a row first, then its tiles
                    const map=window.civ2SwitchMap||{}, legal=legalTargets(targetKind,window.civ2SwitchTargets,s.unit,map);
                    const act=t=>{
                        const label=targetLabel(t,s.unit,map);
                        if(targetKind==='browse')return say(label);
                        menu='orders';targetRow=null;
                        sendCommand(s,(targetKind==='paradrop'?3000000:2000000)+t.y*4096+t.x);signature='';refresh();
                    };
                    const tile=t=>({label:targetLabel(t,s.unit,map),tiles:[t],run:()=>act(t)});
                    const rows=targetRows(legal,s.unit,map), row=rows.find(r=>r.y===targetRow);
                    if(!legal.length)list=[{label:targetKind==='paradrop'?'No tile in paradrop range on the map':'No tile to choose on the map',run:()=>say('Nothing to choose here; zoom out to see more')}];
                    else if(legal.length<=8)list=legal.map(tile);
                    else if(row)list=row.tiles.map(tile).concat({label:'Back to rows',fixed:true,tiles:legal,run:()=>{targetRow=null;signature='';refresh();}});
                    else list=rows.map(r=>({label:r.label,tiles:r.tiles,run:()=>{targetRow=r.y;signature='';refresh();}}));
                    list.push({label:'Back',fixed:true,run:()=>{menu=targetReturn;targetRow=null;signature='';refresh();}});
                }else{
                list=inspectTileItems(tiles,s.unit).map(({label})=>({label,run:()=>say(label)}));
                list.push({label:'Repeat unit location',run:()=>say('Unit at '+s.unit.x+', '+s.unit.y)},
                    {label:'Back to orders',fixed:true,run:()=>{menu='orders';page=0;signature='';refresh();}});
                }
            }else if(s?.phase==='player-input'){
                key='player:'+s.turn;
                list=[{label:'End turn',run:()=>sendCommand(s,12)},{label:'Empire management',run:()=>{menu='management';signature='';refresh();}}];
            }else if(s?.phase!=='busy'){unitKey='';menu='orders';page=0;}
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&menu==='management'){
                list=[];
                if(cities.length)list.push({label:'Your cities',run:()=>{cityReturn='management';menu='cities';cityPage=0;signature='';refresh();}});
                    if(research.length)list.push({label:'Research',run:()=>{menu='research';economyPage=0;signature='';refresh();}});
                    if(empire)list.push({label:'Empire advisors',run:()=>{menu='empire';signature='';refresh();}},
                        {label:'Turn briefing',run:()=>{menu='briefing';signature='';refresh();}});
                    for(const [id,name] of REPORT_MENUS)if(menuReports(window.civ2SwitchMenu||[],id).length)
                        list.push({label:name,run:()=>{reportMenu=id;menu='reports';signature='';refresh();}});
                    list.push({label:'Save or load',run:()=>{menu='save-load';signature='';refresh();}},{label:'Accessibility settings',run:()=>{settingsReturn='management';settingsPage='main';signature='';refresh();}},{label:'Tutorial and help',run:openHelp},{label:'Back to command council',run:()=>{menu='orders';signature='';refresh();}});
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&menu==='briefing'){
                const summary=turnBriefingSummary(empire,s.turn);
                const rows=turnBriefing(cities,empire,s.phase==='unit-input'?health:null,research);
                const go=m=>{menu=m;signature='';refresh();};
                list=[{label:'Read turn summary',run:()=>say(summary)},...rows.map(row=>({label:row.label,run:()=>{
                    if(row.kind==='city'){
                        const c=cities.find(c=>c.id===row.id&&c.slot===row.slot);
                        if(c){cityReturn='briefing';selectedCity=c.id;menu='city-detail';sendCommand(s,CITY_COMMAND+c.slot,c.id);signature='';refresh();}
                    }else if(row.kind==='cities'){cityReturn='briefing';cityPage=0;go('cities');}
                    else if(row.kind==='unit')go('unit-actions');
                    else if(row.kind==='empire')go('empire');
                    else if(row.kind==='research'){economyPage=0;go('research');}
                    else if(row.kind==='military'){
                        const report=menuReports(window.civ2SwitchMenu||[],5).find(i=>/military/i.test(i.label));
                        if(report)sendCommand(s,MENU_COMMAND+report.command);else{reportMenu=5;go('reports');}
                    }
                }})),{label:'Back to management',fixed:true,run:()=>go('management')}];
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&(menu==='cities'||CITY_MENUS.slice(0,5).includes(menu))){
                const city=cities.find(c=>c.id===selectedCity);
                if(menu==='city-detail'&&city){
                    const w=window.civ2SwitchCityWindow, open=w?.slot===city.slot;
                    const go=m=>()=>{menu=m;signature='';refresh();};
                    const act=cmd=>()=>sendCommand(s,CITY_COMMAND+cmd,city.id);
                    const current=production.find(p=>p.city===city.slot&&p.item===city.building);
                    list=[{label:'Read city resources',run:()=>say(citySummary(city))}];
                    if(current)list.push({label:'Read current production',run:()=>say(current.name+', '+city.shields+' of '+current.cost+' shields, base cost')});
                    list.push({label:'Change production',run:()=>{menu='production';economyPage=0;signature='';refresh();}});
                    if(open){
                        if(current)list.push({label:'Buy '+current.name,run:act(20000)});
                        list.push({label:'Citizens — '+cityPeople(w,city.size),run:go('city-people')},
                            {label:'Worked tiles',run:go('city-tiles')},
                            {label:'Buildings ('+(w.buildings.length+w.wonders.length)+')',run:go('city-buildings')},
                            {label:'Units ('+w.supported.length+' supported, '+w.present.length+' here)',run:go('city-units')},
                            {label:'Rename city',run:act(30000)});
                    }else list.push({label:'Opening the city…',run:()=>sendCommand(s,CITY_COMMAND+city.slot,city.id)});
                    if(cities.length>1){
                        const i=cities.findIndex(c=>c.id===city.id), to=c=>()=>{selectedCity=c.id;sendCommand(s,CITY_COMMAND+c.slot,c.id);signature='';refresh();};
                        list.push({label:'Next city: '+cities[(i+1)%cities.length].name,run:to(cities[(i+1)%cities.length])},
                            {label:'Previous city: '+cities[(i-1+cities.length)%cities.length].name,run:to(cities[(i-1+cities.length)%cities.length])});
                    }
                    list.push({label:cityReturn==='briefing'?'Back to briefing':'Back to cities',fixed:true,run:()=>{if(open)sendCommand(s,CITY_COMMAND+10000);menu=cityReturn==='briefing'?'briefing':'cities';signature='';refresh();}});
                }else if(CITY_MENUS.slice(1,5).includes(menu)&&city&&window.civ2SwitchCityWindow?.slot===city.slot){
                    const w=window.civ2SwitchCityWindow, map=window.civ2SwitchMap||{};
                    const act=cmd=>()=>sendCommand(s,CITY_COMMAND+cmd,city.id);
                    if(menu==='city-people'){
                        list=[{label:'Read citizens',run:()=>say(city.name+': '+cityPeople(w,city.size))},
                            ...w.specialistTypes.map((t,i)=>({label:specialistLabel(t,i,city.size),run:act(60000+i)}))];
                        if(!w.specialistTypes.length)list.push({label:'No specialists — free a worked tile to make one',run:()=>{menu='city-tiles';signature='';refresh();}});
                    }else if(menu==='city-tiles'){
                        // P3 over the city radius: rows first when there are more than 8
                        const tiles=w.tiles.filter(t=>t.terrain>=0&&(t.worked||!t.blocked||t.index===20));
                        const tile=t=>({label:cityTileLabel(t,city,map),run:t.index===20?()=>say(cityTileLabel(t,city,map)):act(50000+t.index)});
                        const rows=targetRows(tiles,city,map), row=rows.find(r=>r.y===cityTileRow);
                        if(row)list=row.tiles.map(tile).concat({label:'Back to rows',fixed:true,run:()=>{cityTileRow=null;signature='';refresh();}});
                        else list=[{label:'Read worked tiles',run:()=>say(tiles.filter(t=>t.worked).map(t=>cityTileLabel(t,city,map)).join('. '))},
                            ...rows.map(r=>({label:r.label,run:()=>{cityTileRow=r.y;signature='';refresh();}})),
                            {label:'Let the governor arrange the workers',run:act(50020)}];
                    }else if(menu==='city-buildings'){
                        list=w.buildings.map(b=>({label:w.sold?b.name+' — one building sold this turn':b.id===1?b.name+' — cannot be sold':'Sell '+b.name+' for '+b.value+' gold',run:w.sold||b.id===1?()=>say(b.name):act(40000+b.id)}));
                        list.push(...w.wonders.map(b=>({label:b.name+' — wonder',run:()=>say(b.name+', a wonder of the world')})));
                        if(!list.length)list=[{label:'No buildings yet',run:()=>say(city.name+' has no buildings yet')}];
                    }else{
                        list=[...w.supported.map(u=>({label:'Supported: '+cityUnitLabel(u),run:()=>say(cityUnitLabel(u))})),
                            ...w.present.filter(u=>!w.supported.some(v=>v.id===u.id)).map(u=>({label:'In the city: '+cityUnitLabel(u),run:()=>say(cityUnitLabel(u))}))];
                        if(!list.length)list=[{label:'No units',run:()=>say(city.name+' supports no units and has none inside')}];
                    }
                    list.push({label:'Back to '+city.name,fixed:true,run:()=>{menu='city-detail';cityTileRow=null;signature='';refresh();}});
                }else if(CITY_MENUS.slice(1,5).includes(menu)){menu='city-detail';signature='';refresh();return;
                }else{
                    menu='cities';
                    list=cities.map(c=>({label:c.name+', population '+c.size,run:()=>{selectedCity=c.id;menu='city-detail';sendCommand(s,CITY_COMMAND+c.slot,c.id);signature='';refresh();}}));
                    list.push({label:cityReturn==='briefing'?'Back to briefing':'Back to orders',fixed:true,run:()=>{menu=cityReturn;signature='';refresh();}});
                }
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&['save-load','confirm-load'].includes(menu)){
                const back=()=>{menu='management';signature='';refresh();};
                list=menu==='save-load'?[{label:'Save game',run:()=>{back();sendCommand(s,14);}},
                    {label:'Load saved game',run:()=>{menu='confirm-load';signature='';refresh();}},
                    {label:'Back',run:back}]:[{label:'Cancel',run:back},
                    {label:'Load game and replace current session',run:()=>{back();sendCommand(s,15);}}];
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&menu==='reports'){
                list=menuReports(window.civ2SwitchMenu||[],reportMenu).map(i=>({label:menuItemLabel(i),run:()=>sendCommand(s,MENU_COMMAND+i.command)}));
                list.push({label:'Back to management',fixed:true,run:()=>{menu='management';signature='';refresh();}});
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&menu==='empire'&&empire){
                list=empireReports(empire).map((report,i)=>({label:['Government and date','Population and cities','Treasury and trade','Science and technology','Economic allocations','Military strength'][i],run:()=>say(report)}));
                list.push({label:'Back to management',run:()=>{menu='management';signature='';refresh();}});
            }
            if((s?.phase==='unit-input'||s?.phase==='player-input')&&['production','research','confirm-economy'].includes(menu)){
                const city=cities.find(c=>c.id===selectedCity);
                const back=()=>{menu=city&&menu==='production'?'city-detail':'management';signature='';refresh();};
                if(menu==='confirm-economy'&&pendingEconomy){
                    const a=pendingEconomy;
                    list=[{label:'Cancel',run:()=>{menu=a.back;signature='';refresh();}},
                        {label:'Confirm '+a.label,run:()=>{menu=a.back;sendCommand(s,a.cmd,a.cityId);signature='';refresh();}}];
                }else{
                    const isResearch=menu==='research';
                    const items=isResearch?research:production.filter(p=>city&&p.city===city.slot);
                    list=items.map(p=>{
                        const label=isResearch?researchLabel(p):productionLabel(p);
                        return {label,advance:isResearch?p.advance:undefined,run:()=>{if(isResearch?p.current:p.item===city.building){say(label);return;}
                            pendingEconomy={label,cmd:isResearch?70000+p.advance:productionCommand(city.slot,p.item),cityId:city?.id,back:menu};menu='confirm-economy';signature='';refresh();}};
                    });
                    list.push({label:'Back',fixed:true,run:back});
                }
            }
        }
        if(d&&hl.index>=0&&choices[hl.index]?.element)choices[hl.index].element.classList.add('switch-focus');
        if(!d&&!nativeDialog&&menu==='unit-actions'&&battles.length)list.push({label:'Repeat last battle',run:()=>say(battleLabel(battles.at(-1)))});
        // The global menu takes the panel while open; elsewhere it is the last choice
        if(!d&&globalMenu){key='global:'+globalMenu+':'+musicOn()+':'+p.ttsEnabled;list=globalChoices(window.civ2SwitchState);}
        else if(!d)list.push({label:'Menu…',fixed:true,run:()=>{globalMenu='menu';signature='';refresh();}});
        // The game's answer to the last order (moves are seen on the map)
        const result=window.civ2SwitchResult;
        // (opening and closing the city window need no word: its screen shows)
        if(result&&result.serial!==lastResult){lastResult=result.serial;if(!result.done||(result.command>8&&!(result.command>=CITY_COMMAND&&result.command<CITY_COMMAND+20000)))announcement=resultLabel(result);}
        // The game's city window stays open only while the panel shows its city
        const cw=window.civ2SwitchCityWindow, now=Date.now();
        if(cw?.slot>=0&&!d&&!nativeDialog&&!CITY_MENUS.includes(menu)&&now-cityCloseAsked>3000&&['unit-input','player-input'].includes(window.civ2SwitchState?.phase)){
            cityCloseAsked=now;window.civ2SwitchCommand?.(window.civ2SwitchState.generation,CITY_COMMAND+10000);
        }
        // Keep every choice reachable without squeezing a long menu onto the screen.
        const contextKey=key+':'+menu+':'+page+':'+economyPage+':'+list.map(c=>c.label).join('|');
        if(contextKey!==displayKey){displayKey=contextKey;displayPage=0;}
        // (a page holds what choiceCapacity says plus its Next page)
        const dense=!d&&!globalMenu&&!!nativeDialog&&!!picker;
        document.documentElement.classList.toggle('sw-dense',dense);
        // (a game message: shown once, whole, above its choices)
        const messageShown=!d&&!!nativeDialog&&!picker;
        document.documentElement.classList.toggle('sw-message',messageShown);if(!messageShown)detail.style.fontSize='';
        const capacity=(dense?pickerCapacity(window.innerHeight):choiceCapacity(window.innerHeight))+1;
        const paged=pageChoices(list,capacity,displayPage),pages=paged.pages;displayPage=paged.page;
        list=paged.items;
        if(pages>1)list.push({label:'Next page ('+(displayPage+1)+' of '+pages+')',run:()=>{displayPage=(displayPage+1)%pages;signature='';refresh();}});
        list.push(...paged.fixed);
        const state=window.civ2SwitchState, empire=window.civ2SwitchEmpire;
        const cityActive=!d&&!nativeDialog&&!launch&&['unit-input','player-input'].includes(state?.phase)&&(['cities',...CITY_MENUS.slice(0,6)].includes(menu)||(menu==='confirm-economy'&&pendingEconomy?.back==='production'));
        document.documentElement.classList.toggle('sw-city-active',cityActive);
        if(cityActive){
            const cities=window.civ2SwitchCities||[], production=window.civ2SwitchProduction||[];
            renderCityView(menu==='cities'?null:cities.find(c=>c.id===selectedCity),cities,production,empire);
        }
        const researchActive=!d&&!nativeDialog&&!launch&&['unit-input','player-input'].includes(state?.phase)&&(menu==='research'||(menu==='confirm-economy'&&pendingEconomy?.back==='research'));
        document.documentElement.classList.toggle('sw-research-active',researchActive);
        if(researchActive){
            const research=window.civ2SwitchResearch||[];
            const shown=list.filter(c=>c.advance!==undefined).map(c=>c.advance);
            renderResearchView(research,empire,research.filter(r=>shown.includes(r.advance)),menu==='confirm-economy'?pendingEconomy.label:null);
        }
        const empireActive=!d&&!nativeDialog&&!launch&&['unit-input','player-input'].includes(state?.phase)&&menu==='empire'&&!!empire;
        document.documentElement.classList.toggle('sw-empire-active',empireActive);
        if(empireActive)renderEmpireView(empire);
        const saveActive=!d&&!nativeDialog&&!launch&&['unit-input','player-input'].includes(state?.phase)&&['save-load','confirm-load'].includes(menu);
        const settingsActive=!d&&!nativeDialog&&(!!settingsPage||saveActive);
        document.documentElement.classList.toggle('sw-settings-active',settingsActive);
        if(settingsActive)renderSettingsView(settingsPage,saveActive,menu==='confirm-load');
        // (a scene's words all shown above, the status then on one line)
        document.documentElement.classList.toggle('sw-scene',!d&&!nativeDialog&&gameWindow?.kind===6);
        const helpActive=!d&&!nativeDialog&&helpPage>=0;
        document.documentElement.classList.toggle('sw-help-active',helpActive);
        if(helpActive)renderHelp();
        const mapActive=!helpActive&&!settingsActive&&!empireActive&&!researchActive&&!cityActive&&!d&&!nativeDialog&&!launch&&state?.phase==='unit-input'&&!!state.unit;
        document.documentElement.classList.toggle('sw-map-active',mapActive);
        unitCard.classList.toggle('is-active',!!(mapActive&&health));
        if(mapActive&&health){
            unitName.textContent=health.name;
            unitHp.textContent='Health '+health.hp+' / '+health.maxHp;
            unitMoves.textContent='Movement '+health.moves;
            unitFill.style.width=unitCondition(health)+'%';
        }
        const titles={orders:'Command council','unit-actions':'Unit orders',management:'Empire management',briefing:'Turn briefing',move:'Choose direction',target:'Choose a tile','confirm-order':'Confirm order','confirm-end-turn':'End turn now',view:'Zoom and map view','map-browse':'Explore map',inspect:'Explore terrain',cities:'Your cities','city-detail':'City council','city-tiles':'Worked tiles','city-people':'Citizens','city-buildings':'Buildings','city-units':'Units',production:'City production',research:'Research',empire:'Empire advisors','save-load':'Save & load','confirm-load':'Confirm load','confirm-found':'Found a city','confirm-economy':'Confirm decision',reports:'Reports'};
        heading.textContent=d?'Message':quick&&!globalMenu?'Quick Play':nativeDialog&&picker?(numberField(nativeDialog.edits?.[picker.field])?'Type a number':'Type a name'):nativeDialog?dialogHeading(nativeDialog):gameWindow?(gameWindow.kind===2?'Tax rates':gameWindow.kind===3?'Throne room':gameWindow.kind===4?'Civilopedia':gameWindow.kind===5?'Spaceship':gameWindow.kind===6?'Scene':'Report'):helpActive?'Field guide':settingsPage?'Accessibility settings':launch?(window.civ2StartFailed?'The game did not start':'Begin your civilisation'):globalMenu?(globalMenu==='menu'?'Menu':globalMenu==='game-options'?'Game options':'Leave switch mode'):!state||state.phase==='busy'?'Please wait':titles[menu]||'Command council';
        detail.textContent=d?(d.querySelector('#dialog-text,.dialog-text')?.textContent||'Choose a response'):quick&&!globalMenu?quickDetails():nativeDialog&&picker?'So far: '+(picker.text||'empty'):nativeDialog?dialogText(nativeDialog):gameWindow?(gameWindow.kind===4?(gameWindow.report%10===0?gameWindow.controls.filter(c=>c.kind===9).length+' entries':PEDIA_PAGES[gameWindow.report%10]):gameWindow.kind===3?(THRONE_STAGES[gameWindow.report]||''):gameWindow.kind===2&&gameWindow.rates?ratesSummary(gameWindow.rates):gameWindow.kind===6?sceneText(gameWindow):reportLines(gameWindow.texts).slice(0,2).join(' · ')):helpActive?'Lesson '+(helpPage+1)+' of '+tutorialLessons.length:settingsPage?(standalone?'Choose a setting to change it':'Preferences are controlled by your hub'):saveActive?'Save or restore your progress':launch?(window.civ2StartFailed?START_FAILED[window.civ2StartFailed]||START_FAILED.other:profile.mode==='invalid'?'This player could not be found, so games will not be kept. Open the game from the hub to keep them.':'Start a new world or continue a saved game. Every choice can be spoken. '):menu==='briefing'&&state?turnBriefingSummary(empire,state.turn):empireActive?'Review your civilization and economic allocations':researchActive?'Discover new technologies and manage research':cityActive?(menu==='cities'?'Choose a settlement':'Manage resources and production'):menu==='map-browse'?'Map focus '+((window.civ2SwitchFocus||state?.unit)?.x??'?')+', '+((window.civ2SwitchFocus||state?.unit)?.y??'?')+'. Pan only; this does not move a unit.':health?healthLabel(health)+(state?.unit?' • Tile '+state.unit.x+', '+state.unit.y:''):globalMenu?'Music, settings, help, saving and leaving':(!state||state.phase==='busy')?(window.civ2SwitchTurn&&!window.civ2SwitchTurn.human?'Other civilizations are taking their turns':'The game is working'):empire?empire.name+' • '+Math.abs(empire.year)+(empire.year<0?' BC':' AD')+' • '+empire.gold+' gold':'Waiting for the game engine';
        if(launch&&!window.civ2StartFailed&&profile.mode!=='invalid'&&voice.isOffline())
            detail.textContent='Start or continue your game. '+offlineSpeechNote();
        footer.textContent=(p.autoScan?(p.spaceBrake?'Pause switch: pause/resume • Select switch: choose':'Wait for highlight • Press your switch to choose'):'Next switch: move • Select switch: choose')+(pages>1?' • Page '+(displayPage+1)+' / '+pages:'');
        key=contextKey+':display:'+displayPage+':'+capacity;
        // (the game's state moved on behind the same screen, for the same unit
        // and turn: its choices renewed in place, the highlight where it is)
        const screen=d||nativeDialog||gameWindow?'':[menu,unitKey,state?.turn,state?.phase,globalMenu,settingsPage,helpPage,launch,displayPage,capacity,...list.map(c=>c.label)].join('|');
        const kept=!!screen&&screen===shownScreen&&!!signature;shownScreen=screen;
        if(kept)signature=key;
        if(key===signature){choices.forEach((c,i)=>{c.run=list[i].run;c.tiles=list[i].tiles;});if(messageShown)fitMessage(dialogText(nativeDialog));if(announcement)announce(announcement);return;}
        signature=key;choices=list;hl={index:-1,parked:false,braked:false};buttons.replaceChildren();panel.scrollTop=0;
        choices.forEach(c=>{const b=document.createElement('button');b.textContent=c.label;b.onclick=()=>{c.run();refresh();};buttons.append(b);c.button=b;});
        document.documentElement.classList.toggle('sw-lines',!messageShown&&choices.some(c=>c.preview));
        fitChoices();
        layoutChoices();
        if(messageShown&&!fitMessage(dialogText(nativeDialog))&&!message.more){message.more=true;signature='';heldAnnouncement=announcement;return refresh();}
        // (the scanner's items: one per choice, its label as its identity)
        const seen=new Map();
        scanner.sync({key:signature,items:choices.map(c=>{const n=(seen.get(c.label)||0)+1;seen.set(c.label,n);return {id:n>1?c.label+' ('+n+')':c.label,label:c.label,element:c.button,choice:c};})});
        paint();if(announcement)announce(announcement);
    }
    function readyText(){return hl.parked?(p.autoScan&&p.spaceBrake?'Parked — Select switch resumes':'Parked — Press your switch to resume'):
        hl.braked?'Scanning paused':!choices.length?'Working — waiting for choices':p.autoScan?'No choice highlighted — wait for scan':'Press Next switch to scan';}
    function scanStatusText(){
        return hl.index>=0&&!hl.parked?(hl.braked?'Paused · ':'')+'Choice '+(hl.index+1)+' of '+choices.length:readyText();
    }
    // The status line: words the panel already shows are said, not shown again.
    // Preserve its visible scan state when the announcement is already visible.
    function announce(text){
        const shown=document.documentElement.classList.contains('sw-message')||(heading.textContent+' '+detail.textContent).includes(text);
        if(shown)status.replaceChildren(Object.assign(document.createElement('span'),{className:'sw-sr',textContent:text}),document.createTextNode(' '),Object.assign(document.createElement('span'),{ariaHidden:'true',textContent:scanStatusText()}));
        else status.textContent=text;
        say(text);
    }
    // A message in the room above its choices: its text made smaller as far as
    // stays readable, then a part at a time. True when all of it shows.
    function fitMessage(text){
        const fits=t=>{detail.textContent=t;return detail.scrollHeight<=detail.clientHeight+1;};
        const key=text+'|'+message.from+'|'+message.more+'|'+panel.clientWidth+'x'+panel.clientHeight+'|'+detail.clientHeight;
        if(message.key===key&&message.shown!==undefined){detail.textContent=message.shown;return message.from===0&&message.to>=text.length;}
        detail.style.fontSize='';
        const least=Math.min(15,parseFloat(getComputedStyle(detail).fontSize));
        if(!message.more)for(let size=parseFloat(getComputedStyle(detail).fontSize);size>least&&!fits(text);)detail.style.fontSize=(size=Math.max(least,size-1))+'px';
        else detail.style.fontSize=least+'px';
        if(!message.from&&fits(text))message.to=text.length;
        else message.to=messagePart(text,message.from,t=>fits(t.trim()));
        detail.textContent=message.shown=text.slice(message.from,message.to).trim();
        message.key=key;
        return message.from===0&&message.to>=text.length;
    }
    // A long choice's text made smaller until all of it shows, with the
    // highlight's own words counted in, so it does not change as it is scanned.
    // A line read whole when chosen (preview) is then shortened to what fits.
    // True when a label changed.
    function fitChoices(){
        let changed=false;
        for(const b of buttons.children){
            const c=choices.find(c=>c.button===b),was=c?.label;
            // Ordinary actions reflow at their chosen font size; only the
            // deliberately shortened description previews use this fitting.
            if(!document.documentElement.classList.contains('sw-lines'))continue;
            if(c?.preview)b.textContent=c.whole??=c.label;
            const focused=b.classList.contains('switch-focus');
            b.style.fontSize='';b.classList.remove('sw-tight');b.classList.add('switch-focus');
            const over=()=>b.scrollHeight>b.clientHeight+1||b.scrollWidth>b.clientWidth+1;
            for(let size=parseFloat(getComputedStyle(b).fontSize);size>16&&over();)b.style.fontSize=(size-=1)+'px';
            // (still too much at the smallest text: its lines closer)
            b.classList.toggle('sw-tight',over());
            if(c?.preview&&over())fitLabel(c.whole,t=>{b.textContent=t;return !over();});
            if(c?.preview){c.label=b.textContent;changed||=c.label!==was;}
            b.classList.toggle('switch-focus',focused);
        }
        return changed;
    }
    window.addEventListener('resize',()=>{if(fitChoices())signature='';if(document.documentElement.classList.contains('sw-message')){message={from:0,to:0,more:false};signature='';}});
    // The highlighted target, outlined on the real map (the game's screen
    // drawn into #screen, scaled: its tile boxes are in the game's pixels)
    const targetLayer=document.createElementNS('http://www.w3.org/2000/svg','svg');
    targetLayer.id='sw-targets';targetLayer.setAttribute('aria-hidden','true');document.body.append(targetLayer);
    function drawTargets(tiles){
        const v=window.civ2SwitchView, canvas=document.getElementById('screen');
        if(!tiles?.length||!v||!canvas){targetLayer.replaceChildren();return;}
        const c=canvas.getBoundingClientRect(), k=c.width/v.screenW;
        targetLayer.replaceChildren(...tiles.map(t=>{
            const [x,y,w,h]=t.box, l=c.left+x*k, top=c.top+y*k, W=w*k, H=h*k;
            const poly=document.createElementNS('http://www.w3.org/2000/svg','polygon');
            poly.setAttribute('points',[[l+W/2,top],[l+W,top+H/2],[l+W/2,top+H],[l,top+H/2]].map(q=>q.join(',')).join(' '));
            return poly;
        }));
    }
    // Reveal the highlighted action without moving the page or panning the
    // real map. Also reveal genuine keyboard focus; no extra switch input is
    // required to reach a wrapped label below the panel fold.
    function revealChoice(button){
        if(!button||panel.scrollHeight<=panel.clientHeight)return;
        const b=button.getBoundingClientRect(),r=panel.getBoundingClientRect(),margin=5;
        if(b.top<r.top+margin)panel.scrollTop+=b.top-r.top-margin;
        else if(b.bottom>r.bottom-margin)panel.scrollTop+=b.bottom-r.bottom+margin;
    }
    panel.addEventListener('focusin',e=>{if(buttons.contains(e.target))revealChoice(e.target);});
    // Keep two columns at the normal compact size, but switch to a single
    // column when enlarged labels would have less than nine ems per cell.
    // This is based on the rendered font (including browser text preferences),
    // not an audit flag or a text-size cap.
    function layoutChoices(){
        const scale=Math.max(0,...[...buttons.children].map(b=>parseFloat(getComputedStyle(b).fontSize)||0));
        const gap=parseFloat(getComputedStyle(buttons).columnGap)||0;
        const single=!document.documentElement.classList.contains('sw-lines')&&scale*18+gap>buttons.clientWidth;
        buttons.classList.toggle('sw-wide-choices',single);
    }
    // A text-only zoom or changed font can alter intrinsic heights without
    // resizing the viewport or changing the scanner's current item.
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{layoutChoices();revealChoice(choices[hl.index]?.button);}).observe(buttons);
    function paint(){drawTargets(menu==='target'&&!globalMenu?choices[hl.index]?.tiles:null);choices.forEach((c,i)=>{const active=i===hl.index;c.button.classList.toggle('switch-focus',active);if(active)c.button.setAttribute('aria-current','step');else c.button.removeAttribute('aria-current');if(c.element)c.element.classList.toggle('switch-focus',active);});researchView.querySelectorAll('[data-advance]').forEach(cell=>cell.classList.toggle('sw-target',Number(cell.dataset.advance)===choices[hl.index]?.advance));const label=choices[hl.index]?.label;if(label&&!hl.parked){status.replaceChildren(Object.assign(document.createElement('span'),{className:'sw-sr',textContent:label}),document.createTextNode(' '),Object.assign(document.createElement('span'),{ariaHidden:'true',textContent:scanStatusText()}));}else status.textContent=readyText();revealChoice(choices[hl.index]?.button);}
    // (settings changed here are the hub's: one set for every hub game on this site)
    function change(patch){const q=splitSettings(patch);manager.updateSettings(q.scan);voice.updateSettings(q.voice);p=currentPrefs();paint();}
    // The hub's shared scanner: scanning, Space brake, parking, wait for speech
    const scanner=window.NarbeChoiceScanAdapter.create({statusHost:panel.querySelector('#sw-scan-badge'),stateHost:panel,holdThreshold:500,
        speak:t=>voice.speak(t),
        onHighlight(item,state){hl={index:item?.choice?choices.indexOf(item.choice):-1,parked:!!state?.parked,braked:!!state?.braked};paint();},
        onSelect(item){if(item?.choice){item.choice.run();refresh();}}});
    // Keys as the hub's games take them (after the shared input guard):
    // Enter selects on release; Space steps (Step mode; held, steps back) or
    // brakes (Auto Scan)
    const input=createSwitchInput({scanner,settings:()=>manager.getSettings(),scanInterval:()=>manager.getScanInterval(),
        embedded:!standalone,refresh,hidden:()=>document.hidden});
    const keyCode=e=>e.code==='NumpadEnter'?'Enter':e.code;
    window.addEventListener('keydown',e=>{const k=keyCode(e);if(k!=='Space'&&k!=='Enter')return;
        e.preventDefault();e.stopImmediatePropagation();input.down(k,e.repeat);},true);
    window.addEventListener('keyup',e=>{const k=keyCode(e);if(k!=='Space'&&k!=='Enter')return;
        e.preventDefault();e.stopImmediatePropagation();input.up(k);},true);
    window.addEventListener('blur',input.cancel);window.addEventListener('narbe-input-cancelled',input.cancel);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)input.cancel();});
    setInterval(()=>{if(!document.hidden)refresh();},100);
    refresh();
}
