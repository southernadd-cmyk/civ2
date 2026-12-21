// Small deterministic tests for switch preferences and scanner transitions.
import assert from 'node:assert/strict';
import {Scan, choiceCapacity, defaults, preferences, cycleSetting, mapBrowseDestinations, pageChoices, compassTiles, resultLabel, compassGroups} from '../switch.js';

assert.equal(choiceCapacity(439), 3);
assert.equal(choiceCapacity(440), 5);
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
assert.deepEqual(preferences(defaults, {scanInterval: 3000, autoScan: false, volume: 9}), {
  ...defaults, scanInterval: 3000, autoScan: false
});

const scan = new Scan();
const manual = {...defaults, autoScan: false};
scan.step(3, manual);
assert.equal(scan.index, 0, 'manual scan starts at the first choice');
assert.equal(scan.press('Enter', 1000, manual, 3), 0, 'Enter selects the highlighted item');
assert.equal(scan.press('Enter', 1010, manual, 3), null, 'repeat filter blocks a rapid duplicate');
scan.reset();
assert.equal(scan.press('Space', 2000, manual, 3), null);
assert.equal(scan.index, 0, 'Space advances one-switch manual scanning');
assert.equal(scan.press('Enter', 2100, manual, 3), 0);

const automatic = {...defaults, autoScan: true, parking: 'chosen'};
scan.reset();
scan.step(2, automatic);
assert.equal(scan.index, 0);
assert.equal(scan.press('Enter', 3000, automatic, 2), 0);
assert.equal(scan.parked, true, 'chosen-item parking holds the scan');
assert.equal(scan.press('Enter', 3200, automatic, 2), null);
assert.equal(scan.parked, false, 'Enter resumes a parked scan');

const autoPark = {...defaults, autoScan: true, parking: 'auto', loopsBeforeParking: 1};
scan.reset();
scan.step(1, autoPark);
scan.step(1, autoPark);
assert.equal(scan.parked, true, 'automatic parking activates after configured loops');
console.log('Switch scanner unit tests passed');
