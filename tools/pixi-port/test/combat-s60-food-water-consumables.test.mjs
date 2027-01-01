import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const worldOf = async (page) => (await state(page)).world;
const itemByUid = (w, uid) => w.inventory.items.find((i) => i.uid === uid);
const hasCondition = (w, id) => w.state.conditions.some((c) => c.id === id && c.count > 0);
const dateHours = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

async function spawnGround(page, defId, count = 1) {
    return page.evaluate(([d, c]) => window.__neoPort.debugSpawnGroundItem(d, c).placed, [defId, count]);
}

async function fixedRandom(page, value) {
    await page.evaluate((v) => {
        if (!window.__origRandomConsumable) window.__origRandomConsumable = Math.random;
        Math.random = () => v;
    }, value);
}
async function restoreRandom(page) {
    await page.evaluate(() => { if (window.__origRandomConsumable) Math.random = window.__origRandomConsumable; });
}

test('stage 60 food and water use XML effects at different times, repeated use and keep container state consistent', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ foodDebt: 60, waterDebt: 30 }));
        const waters = await spawnGround(page, '98.1', 2);
        const meats = await spawnGround(page, '101.6', 2);
        assert.equal(waters.length, 2);
        assert.equal(meats.length, 2);
        let w = await worldOf(page);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        const groundUid = w.inventory.ground[groundKey].containerUid;

        const w1 = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), waters[0]);
        assert.equal(w1.ok, true, w1.message);
        w = await worldOf(page);
        assert.ok(Math.abs(w.player.waterDebt - 26) < 1e-9, `water debt ${w.player.waterDebt}`);
        assert.equal(itemByUid(w, waters[0]), undefined, 'first water instance consumed');
        assert.equal(itemByUid(w, groundUid).contents.includes(waters[1]), true, 'second water remains in ground container');
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);

        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16)); // 06 -> 22 different time of day
        const m1 = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), meats[0]);
        assert.equal(m1.ok, true, m1.message);
        w = await worldOf(page);
        assert.ok(Math.abs(w.player.foodDebt - 12) < 1e-9, `food debt ${w.player.foodDebt}`);
        assert.ok(Math.abs(w.player.waterDebt - 20) < 1e-9, `water debt after meat ${w.player.waterDebt}`);
        assert.ok(w.state.activeConditionIds.includes(48), 'raw meat applies XML condition 48 enteritis');
        assert.equal(itemByUid(w, groundUid).contents.includes(meats[1]), true);
        assert.equal(itemByUid(w, groundUid).contents.includes(waters[1]), true);

        const w2 = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), waters[1]);
        const m2 = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), meats[1]);
        assert.equal(w2.ok, true, w2.message);
        assert.equal(m2.ok, true, m2.message);
        w = await worldOf(page);
        assert.ok(Math.abs(w.player.waterDebt - 10) < 1e-9, 'repeated water/meat use applies each XML effect');
        assert.ok(Math.abs(w.player.foodDebt + 36) < 1e-9, 'repeated meat use reduces food debt again');
        assert.equal(itemByUid(w, waters[1]), undefined);
        assert.equal(itemByUid(w, meats[1]), undefined);
        assert.equal(itemByUid(w, groundUid).contents.length, 0, 'ground container remains with freed capacity');
        assert.equal(w.inventory.ground[groundKey].containerUid, groundUid);
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 60 raw meat spoils into XML degraded item over time, spoiled food applies poison chain, dirty water applies timed conditions', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ foodDebt: 20, waterDebt: 20 }));
        const [rawUid] = await spawnGround(page, '101.9', 1);
        assert.ok(rawUid);
        let w = await worldOf(page);
        assert.equal(itemByUid(w, rawUid).defId, '101.9');
        await page.evaluate(() => {
            window.__neoPort.debugAdvanceDateHours(5);
            window.__neoPort.debugTimeDegradeWorld();
        });
        w = await worldOf(page);
        assert.ok(itemByUid(w, rawUid), 'raw meat still exists after 5h');
        assert.equal(itemByUid(w, rawUid).defId, '101.9', 'raw meat not yet spoiled at 5h');
        assert.ok(itemByUid(w, rawUid).durability > 0 && itemByUid(w, rawUid).durability < 1, 'raw meat durability decays per hour');

        await page.evaluate(() => {
            window.__neoPort.debugAdvanceDateHours(16);
            window.__neoPort.debugTimeDegradeWorld();
        });
        w = await worldOf(page);
        assert.equal(itemByUid(w, rawUid), undefined, 'raw meat uid replaced after 21h');
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        const spoiled = w.inventory.ground[groundKey].items.find((i) => i.defId === '101.10');
        assert.ok(spoiled, 'raw meat degraded into XML table 54 item 101.10 (spoiled)');
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);

        // Spoiled food applies XML conditions 48, 84, 77 and only reduces food debt by 1.
        const foodBefore = w.player.foodDebt;
        const eat = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), spoiled.uid);
        assert.equal(eat.ok, true, eat.message);
        w = await worldOf(page);
        assert.ok(Math.abs((foodBefore - w.player.foodDebt) - 1) < 1e-9, 'spoiled meat gives only -1 food debt');
        for (const cid of [48, 77]) assert.equal(hasCondition(w, cid), true, `condition ${cid} active`);
        assert.equal(itemByUid(w, spoiled.uid), undefined, 'spoiled item consumed');

        // Poison 77 duration 24h transitions into 78/65/607 using XML chanceNext.
        // Keep the fixture warm/fed so AS3 fatal condition 9/32 do not kill it during
        // the 24h advancement (this assertion is about poison timing).
        await page.evaluate(() => {
            window.__neoPort.debugWorldAddCondition(25);
            window.__neoPort.debugSetVitalsForTest({ foodDebt: 0, waterDebt: 0 });
        });
        await fixedRandom(page, 0);
        await page.evaluate(() => window.__neoPort.debugAdvanceWorldTurns(24));
        const timed = await page.evaluate(() => window.__neoPort.debugTimedConditionUpdate(0));
        await restoreRandom(page);
        assert.ok(timed);
        w = await worldOf(page);
        for (const cid of [78, 65, 607]) assert.ok(w.state.activeConditionIds.includes(cid), `poison transition ${cid} active`);

        // Dirty water 98.2 applies 36 + timed 429 which can transition to 40/48.
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ waterDebt: 20 }));
        const [dirtyUid] = await spawnGround(page, '98.2', 1);
        const dirty = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), dirtyUid);
        assert.equal(dirty.ok, true, dirty.message);
        w = await worldOf(page);
        assert.ok(Math.abs(w.player.waterDebt - 16) < 1e-9, 'dirty water reduces water debt by 4');
        assert.ok(w.state.activeConditionIds.includes(429));
        await fixedRandom(page, 0.01);
        await page.evaluate(() => window.__neoPort.debugAdvanceWorldTurns(1));
        await page.evaluate(() => window.__neoPort.debugTimedConditionUpdate(0));
        await restoreRandom(page);
        w = await worldOf(page);
        assert.ok(w.state.activeConditionIds.includes(40), 'dirty water 429 chanceNext -> 40');
        assert.ok(w.state.activeConditionIds.includes(48), 'dirty water 429 chanceNext -> 48');
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 60 consumable use fault injection rolls back food/water state and inventory then retries cleanly', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ foodDebt: 60, waterDebt: 20 }));
        const [foodUid] = await spawnGround(page, '101.6', 1);
        const [waterUid] = await spawnGround(page, '98.1', 1);
        const snapshot = async () => {
            const w = await worldOf(page);
            return {
                inventory: w.inventory, conditions: w.state.conditions,
                foodDebt: w.player.foodDebt, waterDebt: w.player.waterDebt,
                vitals: w.vitals, audit: await page.evaluate(() => window.__neoPort.debugWoundAudit()),
            };
        };
        for (const [uid, fault] of [[foodUid, 'apply-throw'], [waterUid, 'validate-fail']]) {
            const before = await snapshot();
            const res = await page.evaluate(([u, f]) => window.__neoPort.debugUseItemNew(u, 211, { fault: f }), [uid, fault]);
            assert.equal(res.ok, false);
            assert.equal(res.reason, 'rolled-back');
            assert.match(res.message, /原子回滚/);
            assert.deepEqual(await snapshot(), before, `${fault} restores food/water and inventory`);
        }
        const ok = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), foodUid);
        assert.equal(ok.ok, true, ok.message);
        let w = await worldOf(page);
        assert.ok(Math.abs(w.player.foodDebt - 12) < 1e-9);
        assert.ok(w.state.activeConditionIds.includes(48));
        assert.equal(itemByUid(w, foodUid), undefined);
        const okWater = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), waterUid);
        assert.equal(okWater.ok, true, okWater.message);
        w = await worldOf(page);
        assert.ok(Math.abs(w.player.waterDebt - 10) < 1e-9, `waterDebt ${w.player.waterDebt}`);
        assert.equal(itemByUid(w, waterUid), undefined);
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
