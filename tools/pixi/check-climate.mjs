// Run with node --experimental-strip-types check-climate.mjs (Node 22.6+).
import assert from 'node:assert/strict';
import { initLayers, exposure, sky, weatherTick } from './climate.ts';

// Standalone Node has no DOM loader. Use the thermal fields of XML rules 19, 37 and 528.
const layers = [['4','19','-3.5,-3,-0.5'], ['7','37','-12,-9,-1.5'], ['2','528','-42,-15,-2.5']];
initLayers(
    layers.map(([nSubgroupID,id]) => ({nGroupID:'78', nSubgroupID, vEquipSlots:'11=0=0,21,20', aEquipConditions:'11='+id})),
    layers.map(([,id,aModifiers]) => ({id, aFieldNames:'MinSafeTemp,MaxSafeTemp,BodyInsulation', aModifiers})),
);
const world = () => ({
    turn: 1, front: 70, precipChance: 40, cloudChance: 40, cloud: 1, core: 98.6,
    gear: { 上衣: '78.4' }, fires: {}, health: 100, energy: 90, water: 80,
});
const phase = turn => sky({ ...world(), turn }).phase;
assert.deepEqual([1, 4, 12, 17, 25].map(phase), ['Morning', 'Day', 'Dusk', 'Night', 'Morning']);
const cold = { ...world(), cloud: 2, front: 25 };
assert.equal(sky(cold).weather, '雪');
assert.equal(sky({ ...cold, front: 70 }).weather, '雨');
function after(overrides, cover = 0) {
    const state = structuredClone({ ...cold, ...overrides });
    exposure(state, cover, 'here', []);
    return state;
}
const outside = after({});
assert.ok(outside.core < after({}, -15).core);
assert.ok(outside.core < after({ gear: { ...cold.gear, 外套: '78.7' } }).core);
assert.equal(outside.core, after({ fires: { elsewhere: 2 } }).core);
const warm = after({ fires: { here: 1 }, core: 95, front: 70 });
assert.equal(warm.core, 97.16);
assert.deepEqual(warm.fires, {});
assert.ok(after({ core: 83 }).health < 100);
const hot = after({ turn: 10, front: 120, cloud: 0, gear: { 护甲: '78.2' } });
// Exposure changes temperature. The next metabolism tick applies sweat (parity/survival.js).
assert.ok(hot.core > 100);
assert.equal(hot.water, 80);
const next = world();
const rolls = [0.25,0.5,0.5,0,0,0];
weatherTick(next, () => rolls.shift());
assert.ok(next.front < 70 && next.front > 50);
assert.equal(next.cloud,2);
