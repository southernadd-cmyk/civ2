// Small deterministic tests for switch preferences and scanner transitions.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {turnBriefing,turnBriefingSummary} from '../switch.js';
import {QUICK_PLAY, QUICK_PLAY_LABEL, QUICK_PLAY_TRIBES, quickPlayText, quickPlayProgress, inspectTileItems, quickPlayAnswer, quickPlayTribe, createSwitchInput, switchKeyRole, achievementsEarned, fitLabel, DIGIT_GROUPS, numberField, sceneText, unitCommands, splitSettings, SHARED_MODULES, choiceCapacity, defaults, preferences, cycleSetting, mapBrowseDestinations, pageChoices, compassTiles, resultLabel, compassGroups, menuOrders, menuViews, menuItemLabel, menuEnabled, MENU_END_TURN, typeLetter, letterGroupLabel, dialogChoiceLabel, LETTER_GROUPS, menuOptions, pickerCapacity, dialogHeading, tileOffset, targetDirection, targetLabel, legalTargets, targetRows, specialistLabel, cityPeople, cityTileLabel, cityUnitLabel, CITY_MENUS, reportLines, rateChoices, ratesSummary, menuReports, throneMessage, THRONE_STAGES, pediaLabel, tutorialLessons, practiceStep, switchText, switchGuidance} from '../switch.js';

// Briefing triage consumes already published, player-owned facts only.
{
  const cities=[{id:11,slot:1,name:'Rome',disorder:true,size:3,food:0},
    {id:12,slot:2,name:'Veii',disorder:false,size:2,food:0},
    {id:13,slot:3,name:'Antium',disorder:false,size:1,food:0}];
  const empire={name:'Romans',year:-3600,cityCount:3,gold:0,damagedUnits:2};
  const active={name:'Warrior',hp:6,maxHp:10,moves:3};
  const before=JSON.stringify([cities,empire,active]);
  const rows=turnBriefing(cities,empire,active,[{current:false}]);
  assert.deepEqual(rows.map(r=>r.kind),['city','unit','military','empire','city','research']);
  assert.equal(rows[0].id,11);assert.equal(rows[0].slot,1);
  assert.match(rows[0].label,/civil disorder/);
  assert.match(rows[1].label,/60%/);
  assert.match(rows[2].label,/2 damaged units/);
  assert.match(rows[4].label,/Veii — no food stored/);
  assert.ok(!rows.some(r=>r.label.includes('Antium')));
  assert.doesNotMatch(rows.map(r=>r.label).join(' '),/starv|famine/);
  assert.equal(JSON.stringify([cities,empire,active]),before);
  // An older cached engine may not yet report disorder or damaged units.
  assert.deepEqual(turnBriefing([{id:1,slot:0,name:'New',size:1,food:0}],{gold:2},null).map(x=>x.kind),['cities']);
  assert.match(turnBriefingSummary(empire,2),/Turn 2.*Romans, 3600 BC.*3 cities.*0 gold/);
  assert.match(turnBriefingSummary({...empire,cityCount:1},2),/1 city/);
}
assert.match(switchGuidance(true),/Press your switch/);
assert.doesNotMatch(switchGuidance(true),/Next|Select switch|Space|Enter/);
assert.match(switchGuidance(false),/Next switch/);
assert.match(switchGuidance(false),/Select switch/);
assert.doesNotMatch(switchGuidance(false),/Space|Enter/);
assert.match(switchGuidance(true,true),/Pause switch pauses or resumes/);
assert.match(switchGuidance(true,true),/Select switch chooses/);
assert.doesNotMatch(switchGuidance(true,true),/Space|Enter/);

// Real input controller: a failed or unavailable Brake is still a Pause
// gesture. It cannot select an unrelated action when released. Capture the
// intended role on keydown so a menu/settings transition cannot change it.
{
  let mode={autoScan:true,spaceBrake:true},calls=[],repeat=null;
  const scanner={
    brakePress:()=>{calls.push('brake down');return false;},
    brakeRelease:()=>calls.push('brake up'),
    setInputHeld:on=>calls.push('held '+on),step:n=>calls.push('step '+n),
    select:()=>calls.push('select'),cancelInput:()=>calls.push('cancel')
  };
  const newInput=embedded=>createSwitchInput({scanner,embedded,settings:()=>mode,scanInterval:()=>2000,
    setTimer:fn=>{repeat=fn;return 1;},clearTimer:()=>{repeat=null;}});
  const input=newInput(true);
  assert.equal(switchKeyRole('Space',mode,true),'pause');
  input.down('Space');mode.spaceBrake=false;input.up('Space');
  assert.deepEqual(calls,['brake down','brake up'],'failed brake must not select');
  calls=[];input.down('Space');mode.autoScan=false;input.up('Space');
  assert.deepEqual(calls,['brake down','brake up'],'pause role cannot switch to step or select on release');
  calls=[];input.down('Space');mode.autoScan=true;input.up('Space');
  assert.deepEqual(calls,['held true','held false','step 1'],'manual Next role remains on release');
  calls=[];input.down('Enter');input.up('Enter');
  assert.deepEqual(calls,['held true','held false','select'],'Hub sends Enter for either switch in one-switch mode');
  calls=[];input.down('Space');input.cancel();input.up('Space');
  assert.deepEqual(calls,['brake down','cancel'],'cancelled brake cannot select');
  const single=newInput(false);
  calls=[];single.down('Space');single.up('Space');
  assert.deepEqual(calls,['held true','held false','select'],'explicit standalone one-switch support unchanged');
  mode.autoScan=false;calls=[];single.down('Space');repeat();single.up('Space');
  assert.deepEqual(calls,['held true','step -1','held false'],'manual held Next moves backwards without select');
  calls=[];single.down('Space');single.down('Space',true);single.up('Space');
  assert.deepEqual(calls,['held true','held false','step 1'],'key repeats remain ignored');
}
assert.equal(choiceCapacity(439), 3);
assert.equal(choiceCapacity(440), 5);
// Quick Play answers only the question it expects, once it has the answer it expects
{
  const ask=(title,labels,edits=[])=>({id:1,title,text:[],edits,choices:labels.map((label,i)=>({index:i*10,label}))});
  const size=ask('Choose Size of World',['Normal (50x80 squares)','Small  (40x50 squares, short game)','Cancel']);
  assert.deepEqual(quickPlayAnswer(size,1),{index:10,values:undefined});
  assert.equal(quickPlayAnswer(size,0),null,'Another question');
  assert.equal(quickPlayAnswer(size,2),null,'A question asked again');
  assert.equal(quickPlayAnswer(ask('Choose Size of World',['Normal (50x80 squares)','Cancel']),1),null,'Its answer missing');
  assert.equal(quickPlayAnswer(ask('Choose Gender',['Male','Male']),6),null,'Two answers alike');
  assert.equal(quickPlayAnswer(ask('Choose Gender',['Male'],[{initial:'x'}]),6),null,'An unexpected field');
  assert.equal(quickPlayAnswer(ask('Overwrite this file?',['OK','Cancel']),3),null);
  assert.equal(quickPlayAnswer(null,0),null);
  assert.equal(quickPlayAnswer(size,QUICK_PLAY.length),null,'Finished');
  const name=QUICK_PLAY.findIndex(([t])=>t==='Type In Your Name');
  assert.deepEqual(quickPlayAnswer(ask('Type In Your Name',['Accept default values','Cancel'],[{initial:'Caesar'}]),name,['Romans','Caesar']),{index:0,values:['Caesar']});
  assert.equal(quickPlayAnswer(ask('Type In Your Name',['Accept default values'],[{initial:'Canute'}]),name,['Romans','Caesar']),null,'Another leader');
  const tribe=name-1;
  assert.equal(quickPlayAnswer(ask('Choose Your Tribe',['Romans','Greeks']),tribe,['Greeks','Alexander']).index,10);
  assert.equal(quickPlayAnswer(ask('Choose Your Tribe',['Romans','Greeks']),tribe,null),null,'No tribe free');
  // (an automatic save is never written over)
  assert.equal(quickPlayTribe([])[0],'Romans');
  assert.match(QUICK_PLAY_LABEL,/Quick Play.*start/i);
  assert.match(quickPlayText(['Greeks','Alexander']),/Automatic civilization choice: Greeks.*first leader without an autosave/);
  assert.match(quickPlayText(null),/You will choose your tribe/);
  for(let step=0;step<QUICK_PLAY.length;step++)assert.match(quickPlayProgress(step),new RegExp('^'+step+' of '+QUICK_PLAY.length+' setup choices set\\. '));
  assert.match(quickPlayProgress(3),/Choosing rivals/);
  assert.equal(quickPlayProgress(QUICK_PLAY.length),'Generating world…');
  assert.equal(quickPlayProgress(QUICK_PLAY.length,true),'Generating world…');
  assert.match(quickPlayProgress(3,true),/remaining setup back to you/);
  assert.equal(quickPlayTribe(['/civ2/Ca_Auto.SAV','/civ2/al_auto.sav','/civ2/Ra_A1.SAV'])[0],'Egyptians');
  assert.equal(quickPlayTribe(QUICK_PLAY_TRIBES.map(([,l])=>'/civ2/'+l.slice(0,2)+'_Auto.SAV')),null);
  assert.equal(new Set(QUICK_PLAY_TRIBES.map(([,l])=>l.slice(0,2))).size,QUICK_PLAY_TRIBES.length);
  assert.ok(!QUICK_PLAY.some(([t,l])=>/overwrite|replace|delete/i.test(t+l)));
}
// Terrain inspection keeps every original choice, but starts with the active square.
{
  const tiles=[{x:8,y:8,terrain:0,river:false},{x:10,y:10,terrain:1,river:true},{x:12,y:12,terrain:2,river:false}];
  const original=JSON.stringify(tiles), items=inspectTileItems(tiles,{x:10,y:10});
  assert.equal(items[0].label,'Current tile 10, 10: Plains, river');
  assert.deepEqual(items.map(c=>c.tile),[tiles[1],tiles[0],tiles[2]]);
  assert.equal(JSON.stringify(tiles),original);
  assert.deepEqual(inspectTileItems(tiles,{x:99,y:99}).map(c=>c.tile),tiles);
}
// One pager: fixed choices on every page, Next page room kept, nothing lost
{
  const own=[...Array(11)].map((_,i)=>({label:'c'+i})), fixed=[{label:'Back',fixed:true},{label:'Menu',fixed:true}];
  const all=[...own,...fixed];
  const p0=pageChoices(all,6,0);
  assert.equal(p0.pages,4);
  assert.deepEqual(p0.items.map(c=>c.label),['c0','c1','c2']);
  assert.deepEqual(p0.fixed.map(c=>c.label),['Back','Menu']);
  const seen=[];for(let i=0;i<p0.pages;i++)seen.push(...pageChoices(all,6,i).items.map(c=>c.label));
  assert.deepEqual(seen,own.map(c=>c.label));
  const short=pageChoices([{label:'a'},{label:'b'},...fixed],6,0);
  assert.equal(short.pages,1);assert.deepEqual(short.items.map(c=>c.label),['a','b']);
}
// The compass wraps round a round world as the engine publishes it
{
  const tiles=[{x:1,y:4,terrain:2},{x:9,y:3,terrain:1}];   // (east is two columns on the staggered grid)
  const d=compassTiles({x:9,y:4},tiles,{width:10,flat:false});
  assert.equal(d[2].tile?.x,1,'East of the last columns wraps round');
  assert.equal(compassTiles({x:9,y:4},tiles,{width:10,flat:true})[2].tile,null);
}
// Moves: four or fewer listed directly, more grouped by row (three at most)
assert.deepEqual(compassGroups([1,3,5]).map(g=>g.commands),[[1],[3],[5]]);
{const g=compassGroups([1,2,3,4,5,6,7,8]);
 assert.deepEqual(g.map(x=>x.label),['Northward','East or west','Southward']);
 assert.deepEqual(g.map(x=>x.commands),[[8,1,2],[7,3],[6,5,4]]);
 assert.deepEqual(compassGroups([1,2,3,5,6]).map(x=>x.commands),[[1,2],[3],[6,5]]);}
assert.equal(resultLabel({done:true}),'Done');
assert.equal(resultLabel({done:false,reason:1}),'No moves left');
assert.equal(resultLabel({done:false,reason:3}),'The game moved on. Choose again.');
assert.equal(cycleSetting('a', ['a', 'b']), 'b');
assert.equal(cycleSetting('b', ['a', 'b']), 'a');
const knownTiles=[
  {x:4,y:2,terrain:3}, {x:6,y:4,terrain:2}, {x:2,y:4,terrain:-1}
];
const mapChoices=mapBrowseDestinations({x:4,y:4},knownTiles,{width:10,flat:false});
assert.deepEqual(mapChoices.map(c=>[c.command,c.tile.x,c.tile.y]),[[16,4,2],[18,6,4]]);
assert.ok(mapChoices.every(c=>c.tile.terrain>=0),'map browse never offers hidden terrain');
const wrapped=mapBrowseDestinations({x:0,y:4},[{x:8,y:4,terrain:1}],{width:10,flat:false});
assert.deepEqual(wrapped.map(c=>c.command),[22],'wrapped-world navigation crosses the horizontal seam');
assert.equal(defaults.autoScan,true,'first run defaults to auto scan');
assert.deepEqual(preferences(defaults, {scanInterval: 3000, autoScan: false, volume: 9}), {
  ...defaults, scanInterval: 3000, autoScan: false
});

// The panel's settings as patches for the hub's shared managers
assert.deepEqual(splitSettings({scanInterval:3000,inputSensitivity:100,autoScan:true,parking:'auto',pitch:1.25,voiceName:'x',unknown:1}),
  {scan:{scanSpeedIndex:2,inputSensitivityIndex:1,autoScan:true,parking:'auto'},voice:{pitch:1.25,voiceName:'x'}});
assert.deepEqual(SHARED_MODULES.slice(0,1),['platform']);
assert.equal(SHARED_MODULES.at(-1),'voice-manager');
// The menu mirror: Orders most used first, disabled ones and End turn left out
{
  const items=[{menu:4,command:0x460,label:'Disband',enabled:true},{menu:4,command:0x410,label:'Build Road',enabled:true},
    {menu:4,command:0x490,label:'End Player Turn',enabled:true},{menu:4,command:0x412,label:'Build Mine',enabled:false},
    {menu:4,command:0x450,label:'Fortify',enabled:true},{menu:3,command:0x327,label:'Map Grid',enabled:true,checked:true},
    {menu:3,command:0x310,label:'Zoom In',enabled:false}];
  assert.deepEqual(menuOrders(items).map(i=>i.label),['Fortify','Build Road','Disband']);
  assert.deepEqual(menuViews(items).map(menuItemLabel),['Map Grid — on']);
  assert.equal(menuEnabled(items,MENU_END_TURN),true);
  assert.equal(menuEnabled(items,0x412),false);
}
// The name picker: capitals at the start of each word, the field's length kept
assert.equal([...'ada lovelace-byron'].reduce((t,c)=>typeLetter(t,c),''),'Ada Lovelace-Byron');
assert.equal(typeLetter('Abc','d',3),'Abc');
assert.equal(letterGroupLabel(LETTER_GROUPS.at(-1)),"Y Z Space Hyphen Apostrophe");
assert.equal(LETTER_GROUPS.join('').replace(/[ '-]/g,'').length,26);
// A number is typed with digits, a name with letters
assert.equal(DIGIT_GROUPS.join(''),'0123456789');
assert.equal([...'120'].reduce((t,c)=>typeLetter(t,c,5),''),'120');
assert.equal(numberField({initial:'50'}),true);
for(const initial of ['Caesar','','Louis 14'])assert.equal(numberField({initial}),false);
// Dialog choices: a checkbox's state; Accept with the names typed
assert.equal(dialogChoiceLabel({index:3,label:'Music',checked:false}),'Music: Off');
const edits=[{initial:'Caesar'}];
assert.equal(dialogChoiceLabel({index:10002,label:'Accept default values'},edits,['Caesar']),'Accept default values');
assert.equal(dialogChoiceLabel({index:10002,label:'Accept default values'},edits,['Ada']),'Accept: Ada');
assert.deepEqual(menuOptions([{menu:1,command:0x101,label:'Game Options',enabled:true},{menu:4,command:0x450,enabled:true}]).map(i=>i.command),[0x101]);
// The picker's page holds its five groups, Done, Delete and More; Game Options' heading
assert.ok(pickerCapacity(800)>=8);
assert.ok(pickerCapacity(430)>=5);
assert.equal(dialogHeading({title:'OpenCiv2 5.4.0f Multiplayer',choices:[{label:'Music',checked:true}]}),'Game options');
assert.equal(dialogHeading({title:'Type In Your Name',choices:[]}),'Type In Your Name');
// Map targets: moves and directions in the staggered grid, wrapped round the world
assert.equal(targetDirection(2,0),'1 east');
assert.equal(targetDirection(0,-2),'1 north');
assert.equal(targetDirection(1,-1),'1 north-east');
assert.equal(targetDirection(-3,3),'3 south-west');
assert.equal(targetDirection(0,0),'Here');
// A Civilopedia paragraph as a choice: shortened at a word
assert.equal(pediaLabel('Short  text'),'Short text');
assert.equal(pediaLabel('one two three four',12),'one two…');
// (a preview too long for its button: shorter, by whole words; one that fits, as it is)
{
  const long='The horse was first tamed by peoples of the Eurasian steppes, who used it for travel…';
  assert.equal(fitLabel(long,()=>true),long);
  const cut=fitLabel(long,t=>t.length<=40);
  assert.ok(cut.length<=40&&cut.length>25&&/^The horse was .*[a-z]…$/.test(cut)&&long.startsWith(cut.slice(0,-1)+' '),cut);
  assert.equal(fitLabel('Short line.',()=>false),'Short line.');
}
// The throne room's message: GAME.TXT's wrapped lines as one paragraph
assert.equal(throneMessage([{x:0,y:20,text:'a new piece.'},{x:0,y:0,text:'Your people  have built  '}]),'Your people have built a new piece.');
assert.equal(throneMessage([]),'');
assert.equal(THRONE_STAGES.length,4);
// (beside due north, half a step either way: named apart)
assert.equal(targetDirection(1,-3),'1 north, 1 north-east');
assert.equal(targetDirection(-1,-3),'1 north, 1 north-west');
assert.equal(targetDirection(4,-2),'1 east, 2 north-east');
assert.deepEqual(tileOffset({x:79,y:10},{x:1,y:10},{width:80,flat:false}),{dx:2,dy:0});
{
  const unit={x:10,y:10,owner:1};
  const t=(x,y,terrain,extra={})=>({x,y,terrain,improvements:0,river:false,city:'',unit:'',unitOwner:-1,box:[0,0,64,32],...extra});
  const targets={paradropRange:2,domain:0,tiles:[t(10,10,2),t(12,10,10),t(11,9,1,{city:'Roma'}),t(14,10,2),t(9,11,-1),t(8,10,3,{unit:'Warriors',unitOwner:2})]};
  assert.deepEqual(legalTargets('goto',targets,unit).map(x=>x.x+','+x.y),['11,9','14,10','8,10']);
  assert.deepEqual(legalTargets('paradrop',targets,unit).map(x=>x.x+','+x.y),['11,9','14,10']);
  assert.equal(legalTargets('browse',targets,unit).length,5);
  assert.equal(targetLabel(targets.tiles[5],unit),'1 west — Forest, foreign Warriors');
  assert.equal(targetLabel(targets.tiles[2],unit),'1 north-east — Plains, city Roma');
  const rows=targetRows(legalTargets('browse',targets,unit),unit);
  assert.deepEqual(rows.map(r=>r.label),['Row 1 north — 1 tile, Roma','Your row — 4 tiles']);
  assert.deepEqual(rows[1].tiles.map(x=>x.x),[8,10,12,14]);
}
// The city window in words
assert.equal(specialistLabel(1,0,3),'Entertainer 1 — entertainers only below size 5');
assert.equal(specialistLabel(1,1,6),'Entertainer 2 — change to tax collector');
assert.equal(specialistLabel(3,0,6),'Scientist 1 — change to entertainer');
assert.equal(cityPeople({happy:1,unhappy:1,angry:0,specialists:1,disorder:false},5),'1 happy, 2 content, 1 unhappy, 1 specialist');
assert.equal(cityPeople({happy:0,unhappy:3,angry:1,specialists:0,disorder:true},3),'0 happy, 0 content, 3 unhappy, 1 angry — civil disorder');
assert.equal(cityTileLabel({index:3,x:12,y:10,terrain:2,food:2,shields:1,trade:0,worked:true,blocked:false},{x:10,y:10}),'1 east — Grassland: 2 food, 1 shield, 0 trade — worked');
assert.equal(cityTileLabel({index:20,x:10,y:10,terrain:1,food:2,shields:2,trade:1},{x:10,y:10}),'City centre — Plains: 2 food, 2 shields, 1 trade');
assert.equal(cityUnitLabel({name:'Phalanx',orders:2,veteran:true,health:50}),'Veteran Phalanx — fortified, health 50%');
assert.equal(cityUnitLabel({name:'Settlers',orders:-1,veteran:false,health:100}),'Settlers — ready');
assert.ok(CITY_MENUS.includes('production'));
// The window mirror: a report in reading order, shadows once; the tax rate stepper
assert.deepEqual(reportLines([{x:10,y:40,text:'Rome'},{x:12,y:42,text:'Rome'},{x:200,y:41,text:'Size 3'},{x:10,y:10,text:'CITY STATUS'},{x:10,y:70,text:'  '}]),
  ['CITY STATUS','Rome, Size 3']);
{
  const r={tax:4,science:6,lux:0,max:6,locks:[false,true,false],totalTax:5,totalScience:7,upkeep:1};
  const c=rateChoices(r);
  assert.deepEqual(c.map(x=>x.label).slice(0,4),['Tax 40% — raise to 50%','Tax 40% — lower to 30%','Science 60% (locked) — lower to 50%','Luxuries 0% — raise to 10%']);
  assert.equal(c.find(x=>x.label==='Tax 40% — raise to 50%').choice,10005);
  assert.equal(c.find(x=>x.label==='Unlock science').choice,20001);
  assert.equal(ratesSummary(r),'Tax 40%, science 60%, luxuries 0% (most 60%). Income 5 gold, upkeep 1 gold, science 7 a turn');
  assert.deepEqual(menuReports([{menu:5,command:0x501,enabled:true},{menu:5,command:0x502,enabled:false},{menu:6,command:0x603,enabled:true}],5).map(i=>i.command),[0x501]);
}
// (the size drawn on a city's picture goes with its line)
assert.deepEqual(reportLines([{x:9,y:1,text:'TOP FIVE CITIES'},{x:50,y:20,text:'1. Kyoto (Japanese)'},{x:9,y:30,text:'2'},{x:50,y:60,text:'2. Berlin (German)'},{x:9,y:70,text:'2'}]),
  ['TOP FIVE CITIES','1. Kyoto (Japanese), size 2','2. Berlin (German), size 2']);
// (the order on a unit's shield, "-", is no word of the report)
assert.deepEqual(reportLines([{x:90,y:89,text:'-'},{x:149,y:93,text:'Settlers'},{x:245,y:93,text:'0/1/1'}]),['Settlers, 0/1/1']);
// A scene's words, in their order, or what to do without any
assert.equal(sceneText({texts:[{x:0,y:0,text:'Pyramids'},{x:0,y:20,text:'Acts as a  granary in every city.'}]}),'Pyramids. Acts as a granary in every city.');
assert.match(sceneText({texts:[]}),/Continue when you are ready/);
// Map browsing names all eight directions
assert.deepEqual(mapBrowseDestinations({x:10,y:10},[[0,-2],[1,-1],[2,0],[1,1],[0,2],[-1,1],[-2,0],[-1,-1]].map(([x,y])=>({x:10+x,y:10+y,terrain:1}))).map(d=>unitCommands[d.command-16]),
  ['North','North-east','East','South-east','South','South-west','West','North-west']);
// The tutorial (P7). Every exercise can be finished, from any state it reaches
for(const kind of ['choice','confirm','target','stepper']){
  const seen=new Set(['start']),todo=['start'];
  while(todo.length&&seen.size<40)for(const [label,next] of practiceStep(kind,todo.shift()).choices){assert.ok(label);if(!seen.has(next)&&next!=='done'){seen.add(next);todo.push(next);}else seen.add(next);}
  assert.ok(seen.has('done'),kind+' cannot be finished');
  assert.match(practiceStep(kind,'done').say,/^Success!/);
  assert.ok(tutorialLessons.some(l=>l.practice===kind));
}
assert.equal(practiceStep('confirm','ask').choices[0][0],'Cancel');
assert.deepEqual(practiceStep('stepper','5').choices.map(c=>c[1]),['done','4']);
// The game's hints in the switch edition: the same sections as the original
// tutorial; no key or mouse instruction left; every choice named in quotes
// one the panel has (its own labels, the game's menus and orders)
{
  const dir=new URL('../../../data/native/text/',import.meta.url);
  const read=name=>readFileSync(new URL(name,dir),'latin1').replace(/\r\n/g,'\n');
  const body=t=>t.split('\n').filter(l=>!/^[;@]/.test(l)).join('\n');
  const sections=t=>t.match(/^@[A-Z0-9_]+$/gm);
  const own=read('switch/TUTORIAL.TXT'),phrases=JSON.parse(read('switch/phrases.json'));
  assert.deepEqual(sections(own),sections(read('TUTORIAL.TXT')));
  assert.match(own,/@FIRSTMOVE[^]*?@title=Civ Tutorial: Choose a capital site/);
  assert.match(own,/@BUILDCITY[^]*?@title=Civ Tutorial: Found your capital here/);
  const instruction=/\bpress(ing)? '|\bpress [A-Z]\b|\bpress Shift|\bclick|\bmouse\b|arrow\s+keys|\bSPACE bar|\b[A-Z] key\b|'[A-Z]' key|\b(Orders|Kingdom)\s+menu/i;
  assert.doesNotMatch(body(own),instruction);
  const source=readFileSync(new URL('../switch.js',import.meta.url),'utf8');
  const code=source.slice(source.indexOf('// The hub'));   // (past the lessons)
  const plain=l=>l.replace(/\|.*/,'').replace(/&/g,'').trim().toLowerCase();
  const known=new Set([...[...code.matchAll(/label:'([^']+)'/g),...code.matchAll(/\[\d,'([^']+)'\]/g)].map(m=>m[1].toLowerCase()),
    ...read('MENU.TXT').split('\n').map(plain),...read('LABELS.TXT').split('\n').map(plain),
    ...own.split('\n').filter(l=>l.startsWith('@button=')).map(l=>l.slice(8).toLowerCase()),
    'read whole report','close','transform to','change to']);
  const named=(where,text)=>{for(const m of text.matchAll(/"([^"]+)"/g)){
    const label=m[1].replace(/\s+/g,' ').toLowerCase();
    assert.ok(known.has(label),where+' names a choice the panel does not have: '+m[1]);}};
  for(const part of own.split(/\n(?=@[A-Z0-9_]+\n)/))named(part.split('\n')[0],body(part));
  for(const l of tutorialLessons)named(l.title,l.text+' '+l.tip);
  for(const [file,list] of Object.entries(phrases)){
    const before=read(file);
    for(const [from,to] of list){assert.equal(before.split(from).length,2,file+': not there once: '+from);named(file,to);}
    // (as the page patches it, with either line end)
    for(const eol of ['\n','\r\n']){
      const after=Buffer.from(switchText(Buffer.from(before.replace(/\n/g,eol),'latin1'),list)).toString('latin1').replace(/\r\n/g,'\n');
      for(const [from,to] of list)assert.ok(!after.includes(from)&&after.includes(to),file+': '+from);
      if(/DESCRIBE|PEDIA/.test(file))assert.doesNotMatch(after,/\b(Orders|Kingdom)\s+menu/);
    }
  }
}
// Achievements: every one listed for the hub can be earned, and none before its time
{
  const listed=JSON.parse(readFileSync(new URL('../hub.config.json',import.meta.url),'utf8')).achievements.map(a=>a.id).sort();
  assert.deepEqual(achievementsEarned(null,null),[]);
  assert.deepEqual(achievementsEarned({cityCount:0,advancesCount:3},{turn:1},[{won:false}]),[]);
  assert.deepEqual(achievementsEarned({cityCount:1,advancesCount:3},{turn:2},[{won:true}]),['first-city','first-victory']);
  assert.deepEqual(achievementsEarned({cityCount:5,advancesCount:10},{turn:99}),['first-city','five-cities','ten-advances']);
  assert.deepEqual(achievementsEarned({cityCount:10,advancesCount:40},{turn:100},[{won:true}]).sort(),listed);
}
console.log('Switch scanner unit tests passed');
