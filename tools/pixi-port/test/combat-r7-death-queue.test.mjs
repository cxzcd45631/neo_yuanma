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

function lcgSequence(trial, length = 160) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAIDeath: w.battleLastAIDeath,
    battleLastPlayerDeath: w.battleLastPlayerDeath, messages: w.messages,
});

async function setupBattle(page, aiConditions, aiVitals = undefined) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    assert.ok(creature);
    await page.evaluate(([id, conditions, vitals]) => window.__neoPort.debugCreaturePatch(id, {
        conditions, asleep: false, ...(vitals ? { vitals } : {}),
    }), [creature.id, aiConditions, aiVitals]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    return { world: (await state(page)).world, creature };
}

test('AI nonpositive blood settles death without a fatal condition and repeated death is refused without duplicate drops', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, [25, 50, 60, 149, 151, 498, 157], { blood: 0 });
        const rolls = lcgSequence(301, 160);
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const s = res.settlement;
        assert.deepEqual(s.deathState.fatalConditions, []);
        assert.equal(s.deathState.blood, 0);
        assert.equal(s.deathState.alive, false);
        assert.equal(s.deathState.removedFromBattle, true);
        assert.equal(s.deathState.removedFromMap, true);
        assert.equal(s.postCombat.conditionQueueModeled, true);
        assert.equal(s.postCombat.killQueueModeled, true);
        assert.equal(s.postCombat.despawnQueue, false);
        const after = checkpoint((await state(page)).world);
        assert.equal(after.battle, null);
        assert.equal(after.creatures.some((c) => c.id === creature.id), false);
        assert.ok(s.drops.length > 0, 'corpse loot dropped once');

        const again = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), lcgSequence(302, 80));
        assert.equal(again.record.status, 'refused');
        assert.equal(again.record.applied, false);
        assert.equal(again.record.rngDraws, 0);
        assert.equal(again.settlement, null);
        assert.deepEqual(checkpoint((await state(page)).world), after, 'repeated death adds no drops and changes nothing');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('player death queues condition removals, ProcessConditionQueue returns early and repeated settlement is refused', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupBattle(page, [25, 50, 60, 149, 151, 498, 157, 506]);
        await page.evaluate(() => {
            window.__neoPort.debugWorldAddCondition(143);
            window.__neoPort.debugWorldAddCondition(106);
            window.__neoPort.debugWorldAddCondition(9);
        });
        const before = checkpoint((await state(page)).world);
        const beforeIds = before.state.conditions.map((c) => c.id);
        assert.ok(beforeIds.includes(143), `conditions=${JSON.stringify(beforeIds)}`);
        assert.ok(beforeIds.includes(106), `conditions=${JSON.stringify(beforeIds)}`);
        assert.equal(before.state.alive, false);
        const rolls = lcgSequence(303, 32);
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const s = res.settlement;
        assert.equal(s.postCombat.conditionQueueModeled, true);
        assert.equal(s.postCombat.killQueueModeled, true);
        assert.equal(s.postCombat.processReturnedEarly, true);
        assert.deepEqual(s.postCombat.appliedQueuedConditions, []);
        assert.deepEqual(s.postCombat.removedConditions, []);
        assert.equal(s.postCombat.killQueue.deferred, false);
        assert.equal(s.postCombat.killQueue.clearedAtEndTurn, true);
        assert.ok(s.postCombat.conditionQueue.some((q) => q.id === 143 && q.delta === -1),
            '143 removal queued instead of applied');
        assert.deepEqual(s.postCombat.conditionQueue,
            [...s.postCombat.conditionQueue].sort((a, b) => a.id - b.id));
        assert.deepEqual(s.deathState.conditionsAfter, s.deathState.conditionsBefore);
        assert.ok(s.deathState.conditionsAfter.includes(143));
        assert.ok(s.deathState.conditionsAfter.includes(106));
        assert.ok(s.deathState.conditionsAfter.includes(9));
        const after = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        const again = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerDeath(r), rolls);
        assert.equal(again.record.status, 'refused');
        assert.match(again.record.reason, /GameOver 已结算/);
        assert.equal(again.record.rngDraws, 0);
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugGameOverAftermath()), after);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('world-only fatal death records deferred m_bKillQueue without a battle', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerDeath(r), lcgSequence(304, 16));
        assert.equal(res.record.status, 'committed', res.record.reason);
        const s = res.settlement;
        assert.equal(s.battleBefore.present, false);
        assert.equal(s.postCombat.killQueue.deferred, true);
        assert.equal(s.postCombat.killQueue.clearedAtEndTurn, true);
        assert.equal(s.postCombat.despawnQueue, false);
        assert.deepEqual(s.postCombat.removedConditions, []);
        assert.deepEqual(s.deathState.conditionsAfter, s.deathState.conditionsBefore);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
