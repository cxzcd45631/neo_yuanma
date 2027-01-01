import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

const core = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds, creatures: w.creatures });

test('player attack mode validation audits equip linkage, ammo charges and durability without side effects', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const beforeBase = core(w);
        const base = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode());
        assert.equal(base.source, 'base');
        assert.equal(base.resolution, 'known');
        assert.equal(base.canAttack, true);
        assert.equal(base.loaded, true);
        assert.equal(base.chargesLeft, 0);
        assert.deepEqual(base.charges, []);
        assert.equal(base.durability, null);
        assert.equal(base.issues.length, 0);
        assert.equal(base.modeId, w.player.attackMode.id);
        assert.deepEqual(core((await state(page)).world), beforeBase, 'base validation is read-only');

        const rifleUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1')))[0];
        assert.ok(rifleUid);
        assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), rifleUid)).ok);
        const ammoUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
        assert.ok(ammoUid);
        const unloaded = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(unloaded.source, 'item');
        assert.equal(unloaded.itemUid, rifleUid);
        assert.equal(unloaded.itemDefId, '60.1');
        assert.equal(unloaded.itemSlot, 20);
        assert.equal(unloaded.expectedSlots.includes(20), true);
        assert.equal(unloaded.durability.degradeCount, 2, 'ranged without condition 87 degrades twice');
        assert.equal(unloaded.durability.afterAttack, unloaded.durability.current - unloaded.durability.degradePerUse * 2);
        assert.equal(unloaded.durability.wouldBreak, false);
        assert.equal(unloaded.charges.length, 1);
        assert.equal(unloaded.charges[0].profileId, 4);
        assert.equal(unloaded.charges[0].itemId, '10.0');
        assert.equal(unloaded.charges[0].required, 1);
        assert.equal(unloaded.charges[0].available, 0);
        assert.equal(unloaded.charges[0].loaded, false);
        assert.equal(unloaded.chargesLeft, 0);
        assert.equal(unloaded.loaded, false);
        assert.equal(unloaded.resolution, 'known');
        assert.equal(unloaded.canAttack, false);
        assert.equal(unloaded.issues.some((i) => i.code === 'insufficient-charges'), true);
        assert.deepEqual(unloaded.attackerConditions, [[211, 1]]);

        assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammoUid, rifleUid])).ok);
        const loaded = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(loaded.charges[0].available, 1);
        assert.equal(loaded.charges[0].afterUse, 0);
        assert.equal(loaded.charges[0].loaded, true);
        assert.equal(loaded.chargesLeft, 1);
        assert.equal(loaded.loaded, true);
        assert.equal(loaded.resolution, 'known');
        assert.equal(loaded.canAttack, true);
        assert.deepEqual(loaded.issues, []);

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(87));
        const trained = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(trained.durability.degradeCount, 1, 'ranged with condition 87 degrades once');
        assert.equal(trained.durability.afterAttack, trained.durability.current - trained.durability.degradePerUse);
        assert.equal(trained.canAttack, true);

        assert.equal(await page.evaluate((u) => window.__neoPort.debugSetItemDurabilityForTest(u, 0), rifleUid), true);
        const broken = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(broken.durability.current, 0);
        assert.equal(broken.durability.wouldBreak, true);
        assert.equal(broken.resolution, 'known');
        assert.equal(broken.canAttack, true, 'stage 75 allows wear to zero and replaces at EndTurn');
        assert.equal(broken.issues.some((i) => i.code === 'weapon-break-pending'), true);
        assert.match(broken.reason, /EndTurn 执行损坏替换/);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugSetItemDurabilityForTest(u, 1), rifleUid), true);
        w = (await state(page)).world;
        const beforeOverrides = core(w);

        const missingProfile = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2,
            { removeChargeProfile: 4 }));
        assert.equal(missingProfile.resolution, 'unsupported');
        assert.equal(missingProfile.canAttack, false);
        assert.equal(missingProfile.loaded, null);
        assert.equal(missingProfile.chargesLeft, null);
        assert.equal(missingProfile.issues.some((i) => i.code === 'charge-profile-missing'), true);
        assert.equal(missingProfile.charges[0].resolution, 'unsupported');
        assert.equal(missingProfile.charges[0].issues.includes('charge-profile-missing'), true);

        const missingAmmoDef = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2,
            { removeChargeItem: '10.0' }));
        assert.equal(missingAmmoDef.resolution, 'unsupported');
        assert.equal(missingAmmoDef.issues.some((i) => i.code === 'charge-item-missing'), true);
        assert.equal(missingAmmoDef.charges[0].itemExists, false);

        const missingMode = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2,
            { removeAttackMode: 2 }));
        assert.equal(missingMode.resolution, 'unsupported');
        assert.equal(missingMode.canAttack, false);
        assert.equal(missingMode.issues.some((i) => i.code === 'attack-mode-missing'), true);

        assert.deepEqual(core((await state(page)).world), beforeOverrides, 'override validations do not mutate real world/data');
        const stillValid = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(stillValid.resolution, 'known');
        assert.equal(stillValid.canAttack, true);

        assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToGround(u), rifleUid)).ok);
        const unequipped = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(unequipped.source, 'missing');
        assert.equal(unequipped.modeId, null);
        assert.equal(unequipped.resolution, 'unsupported');
        assert.equal(unequipped.canAttack, false);
        assert.equal(unequipped.issues.some((i) => i.code === 'mode-missing'), true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
