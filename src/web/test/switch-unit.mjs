// Small deterministic tests for switch preferences and scanner transitions.
import assert from 'node:assert/strict';
import {Scan, choiceCapacity, defaults, preferences, cycleSetting, mapBrowseDestinations} from '../switch.js';

assert.equal(choiceCapacity(439), 3);
assert.equal(choiceCapacity(440), 5);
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
