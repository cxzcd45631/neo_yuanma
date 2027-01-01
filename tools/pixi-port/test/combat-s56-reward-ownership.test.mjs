import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

function lcgSequence(trial, length = 240) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

const ownershipCheckpoint = (w) => ({
    inventory: w.inventory,
    battleLastAIDeath: w.battleLastAIDeath,
    camp: { tileCampUids: w.camp.tileCampUids, availCampUids: w.camp.availCampUids },
    groundByHex: w.groundByHex,
});

async function setupDeathBattle(page, templateId = 1) {
    let w = await openWorldSeeded(env, page, 2026);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [templateId, x, y]);
    assert.ok(creature);
    await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, {
        conditions, asleep: false,
    }), [creature.id, [25, 50, 60, 149, 151, 498, 157, ...(templateId === 2 ? [535] : [])]]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(0.9, 0.1)), true);
    const ai = (await state(page)).world.creatures.find((c) => c.id === creature.id);
    await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions }),
        [creature.id, [...ai.conditions, 9]]);
    return { creature, x, y };
}

async function fillContainerUntilBlocked(page, targetUid) {
    return page.evaluate((target) => {
        const api = window.__neoPort;
        for (let i = 0; i < 200; i++) {
            const dummy = api.debugCreateItemForTest('16.1', 1)[0];
            const r = api.debugMoveItemToContainer(dummy, target, { auto: true });
            if (!r || !r.ok) {
                api.debugConsumeInstance(dummy);
                return { placed: i, blocked: true };
            }
        }
        return { placed: 200, blocked: false };
    }, targetUid);
}

test('stage 56 template 2 AI death keeps unique UIDs, nested container ownership, durability and load consistency', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupDeathBattle(page, 2);
        await page.evaluate(() => window.__neoPort.debugCampOpen());
        await page.waitForTimeout(150);
        for (const def of ['12.3', '12.4', '12.1', '12.3']) {
            await page.evaluate((d) => window.__neoPort.debugCampDiscover(d), def);
        }
        await page.evaluate(() => window.__neoPort.debugCampClose());

        const rolls = lcgSequence(262, 240);
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const settlement = res.settlement;
        assert.ok(settlement.drops.length > 0);
        assert.ok(settlement.aiItems.items.some((item) => item.contents > 0), 'template 2 carries a nested container');

        let w = (await state(page)).world;
        const audit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(audit.ok, true, JSON.stringify(audit));
        assert.deepEqual(audit.inventory.invariants, []);
        assert.deepEqual(audit.inventory.duplicateUids, []);
        assert.deepEqual(audit.inventory.danglingParents, []);
        assert.deepEqual(audit.inventory.danglingChildren, []);
        assert.deepEqual(audit.inventory.danglingComponents, []);
        assert.deepEqual(audit.lastAIDeath.invalidDrops, []);
        assert.equal(audit.lastAIDeath.dropCount, settlement.drops.length);
        assert.ok(audit.inventory.nextUid > audit.inventory.maxUid);

        const allRoots = [...settlement.corpseTreasure.generatedUids, ...settlement.aiItems.rootUids];
        assert.equal(new Set(allRoots).size, allRoots.length, 'corpse and AI roots share no UIDs');
        assert.equal(new Set(settlement.drops.map((d) => d.uid)).size, settlement.drops.length);
        const itemByUid = new Map(w.inventory.items.map((item) => [item.uid, item]));
        assert.equal(itemByUid.size, w.inventory.items.length, 'inventory snapshot has no duplicate UIDs');
        for (const drop of settlement.drops) {
            const item = itemByUid.get(drop.uid);
            assert.ok(item, `drop ${drop.uid} present`);
            assert.equal(item.location.containerUid, drop.containerUid);
            assert.ok(itemByUid.get(drop.containerUid).contents.includes(drop.uid));
            assert.ok(Number.isFinite(item.durability) && item.durability >= 0, 'durability is finite');
        }
        const nested = settlement.aiItems.items.find((item) => item.contents > 0);
        const nestedDrop = itemByUid.get(nested.uid);
        assert.ok(nestedDrop && nestedDrop.contents.length === nested.contents);
        for (const childUid of nestedDrop.contents) {
            assert.equal(itemByUid.get(childUid).location.containerUid, nestedDrop.uid);
            assert.equal(settlement.drops.some((drop) => drop.uid === childUid), false);
        }
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.battle, null);

        const saved = ownershipCheckpoint(w);
        const raw = await page.evaluate(() => {
            const savedRes = window.__neoPort.debugSaveGame();
            if (savedRes.record.status !== 'committed') throw new Error(savedRes.record.reason);
            return window.__neoPort.debugReadSaveGameRaw();
        });
        for (let i = 0; i < 2; i++) {
            const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(load.record.status, 'committed', load.record.reason);
            w = (await state(page)).world;
            assert.deepEqual(ownershipCheckpoint(w), saved, `load ${i + 1} restores ownership exactly`);
            const reloadAudit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
            assert.equal(reloadAudit.ok, true, JSON.stringify(reloadAudit));
            assert.deepEqual(reloadAudit.lastAIDeath.invalidDrops, []);
        }

        const second = await newPage(env);
        try {
            await openWorldSeeded(env, second.page, 777);
            const load = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(load.record.status, 'committed', load.record.reason);
            assert.deepEqual(ownershipCheckpoint((await state(second.page)).world), saved,
                'refresh load restores reward ownership exactly');
            assert.equal((await second.page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit())).ok, true);
            assert.deepEqual(second.pageErrors, []);
        } finally { await second.context.close(); }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 56 capacity failure rolls back nextUid and retry reproduces the same drop UIDs without duplicates', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, x, y } = await setupDeathBattle(page, 1);
        await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1));
        const groundUid = (await state(page)).world.inventory.ground[`${x},${y}`].containerUid;
        const groundFill = await fillContainerUntilBlocked(page, groundUid);
        assert.equal(groundFill.blocked, true);
        const camp = await page.evaluate(() => window.__neoPort.debugCampDiscover('12.3'));
        assert.ok(camp && camp.added === true);
        const campFill = await fillContainerUntilBlocked(page, camp.uid);
        assert.equal(campFill.blocked, true);

        const before = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        const beforeState = await page.evaluate(() => {
            const w = window.__neoPort.getState().world;
            return JSON.stringify({ inventory: w.inventory, creatures: w.creatures, battle: w.battle,
                lastDeath: w.battleLastAIDeath });
        });
        const rolls = lcgSequence(261, 160);
        const failed = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(failed.record.status, 'rolled-back');
        assert.match(failed.record.reason, /地面与营地空间不足/);
        const afterFail = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.deepEqual(afterFail, before, 'failed reward settlement leaves ownership and nextUid untouched');
        assert.equal(await page.evaluate(() => {
            const w = window.__neoPort.getState().world;
            return JSON.stringify({ inventory: w.inventory, creatures: w.creatures, battle: w.battle,
                lastDeath: w.battleLastAIDeath });
        }), beforeState);

        const groundBefore = (await state(page)).world.inventory.ground[`${x},${y}`];
        const fillerUid = groundBefore.items.find((item) => item.defId === '16.1').uid;
        const moved = await page.evaluate(([uid]) => window.__neoPort.debugMoveItemToGround(uid, '5,5'), [fillerUid]);
        assert.equal(moved.ok, true);

        const first = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(first.record.status, 'committed', first.record.reason);
        assert.ok(first.settlement.drops.length >= 1);
        const firstDrops = first.settlement.drops.map((d) => d.uid);
        const audit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(audit.ok, true, JSON.stringify(audit));
        assert.deepEqual(audit.lastAIDeath.invalidDrops, []);
        assert.equal(audit.inventory.duplicateUids.length, 0);
        assert.equal(new Set(firstDrops).size, firstDrops.length);
        const w = (await state(page)).world;
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.inventory.items.filter((item) => firstDrops.includes(item.uid)).length, firstDrops.length);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
