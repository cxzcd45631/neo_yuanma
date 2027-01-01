import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';
import { setupBattleFixture, worldCheckpoint } from './r4-helpers.mjs';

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
const rolls = (fill = 0.5, count = 400) => new Array(count).fill(fill);

async function openWorld(page, seed = 2026) {
    return openWorldSeeded(env, page, seed);
}

async function equipRifle(page) {
    const rifleUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1')))[0];
    assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), rifleUid)).ok);
    const ammoUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
    assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammoUid, rifleUid])).ok);
    for (let i = 0; i < 5; i++) {
        const w = (await state(page)).world;
        if (w.player.attackMode.id === 2) break;
        await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
    }
    const w = (await state(page)).world;
    assert.equal(w.player.attackMode.id, 2);
}

test('stage 71 AI wound source persists through exit and world-map EndTurn bleeding/healing/status pointers', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page, 2026);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        await equipRifle(page);
        let w = (await state(page)).world;
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        const wound = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r),
            [creature.id, rolls(0.5, 80)]);
        assert.equal(wound.record.status, 'committed', wound.record.reason);
        assert.ok(wound.hit.cut > 0 && wound.hit.blunt > 0 && wound.hit.bleed > 0 && wound.hit.pain > 0);
        assert.equal(wound.hit.conditions.includes(145), true, 'damage >= 0.5 adds condition 145');
        w = (await state(page)).world;
        let ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai.vitals.pain < 1, 'AI pain vital changes from wound');
        assert.ok(ai.vitals.blood > 0);
        assert.equal(w.battle.combatants.find((a) => a.id === `ai:${creature.id}`).conditions.includes(145), true);

        await page.evaluate(() => { for (const id of [151, 137, 143, 147]) window.__neoPort.debugWorldAddCondition(id); });
        w = (await state(page)).world;
        ai = w.creatures.find((c) => c.id === creature.id);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
            [creature.id, [...ai.conditions, 151, 498, 137, 143, 147, 506]]);
        assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(0.9, 0.1)), true);
        const exit = await page.evaluate((r) => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', r), rolls());
        assert.equal(exit.record.status, 'committed', exit.record.reason);
        w = (await state(page)).world;
        assert.equal(w.battle, null);
        ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai.wounds.version === 1 && ai.wounds.slots.some((s) => s.cut > 0 || s.blunt > 0));
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { movesLeft: 0 }), creature.id);

        w = (await state(page)).world;
        const tile = w.ring1.find((t) => t.passable && !t.barterTile && (t.col !== ai.col || t.row !== ai.row));
        assert.ok(tile, 'adjacent tile to move player away');
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await page.waitForFunction(([cx, cy]) => {
            const p = window.__neoPort.getState().world?.player.hex;
            return p && p.x === cx && p.y === cy;
        }, [tile.col, tile.row], { timeout: 5000 });
        w = (await state(page)).world;
        ai = w.creatures.find((c) => c.id === creature.id);
        const before = structuredClone(ai);
        assert.ok(before.vitals.blood > 0);
        const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(step.blocked, null, 'map AI EndTurn runs with wound state');
        w = (await state(page)).world;
        ai = w.creatures.find((c) => c.id === creature.id);
        const slotBefore = before.wounds.slots.find((s) => s.id === wound.hit.slotId);
        const slotAfter = ai.wounds.slots.find((s) => s.id === wound.hit.slotId);
        assert.ok(slotAfter.cut < slotBefore.cut && slotAfter.blunt < slotBefore.blunt, 'map EndTurn heals AI wound');
        assert.ok(ai.vitals.blood < before.vitals.blood, 'unstaunched AI wound bleeds during map EndTurn');
        const expectedPain = before.vitals.pain + (slotBefore.pain - slotAfter.pain) * 0.33;
        assert.ok(Math.abs(ai.vitals.pain - expectedPain) < 1e-9,
            'pain vital applies AS3 WoundSystem (oldPain - newPain) * 0.33 during map EndTurn');
        assert.ok(ai.vitals.pain < before.vitals.pain && ai.vitals.pain > 0 && ai.vitals.pain < 1);
        assert.equal(ai.conditions.includes(106), true, 'bleeding condition 106 re-added by wound EndTurn');
        assert.equal(ai.conditions.includes(145), false, 'post-combat condition 145 remains removed after exit');
        for (const id of [103, 104, 105, 102, 63, 181, 861]) {
            assert.equal(ai.conditions.includes(id), true, `UpdateStatus pointer ${id} present`);
        }
        assert.equal(ai.conditions.includes(174), true, 'blood 0.628 selects blood pointer 174');
        assert.equal(ai.conditions.includes(178), true, 'pain 0.677 selects pain pointer 178');
        assert.equal(ai.movesLeft >= 1, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 71 combat EndDMTurn AI death from blood threshold has death audit and atomic fault rollback', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page, 2026);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        let w = (await state(page)).world;
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { vitals: { blood: 0.05 } }), creature.id);
        w = (await state(page)).world;
        const before = worldCheckpoint(w);
        const beforeAudit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(beforeAudit.ok, true);
        assert.equal(w.battleLastAIDeath, null);
        for (const fault of ['apply-throw', 'drop-fail', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) => window.__neoPort.debugCombatTransactionEndDMTurn(r, { fault: f }),
                [rolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.summary, null, fault);
            assert.equal(failed.aiDeath, null, fault);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before, `${fault} restores full world/RNG`);
        }
        const tx = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls());
        assert.equal(tx.record.kind, 'battle-turn');
        assert.equal(tx.record.status, 'committed', tx.record.reason);
        assert.equal(tx.record.applied, true);
        assert.equal(tx.record.stateUnchanged, false);
        assert.ok(tx.summary.aiDeath);
        assert.equal(tx.summary.aiDeath.templateId, 1);
        assert.equal(tx.summary.aiDeath.corpseId, 396);
        assert.equal(tx.summary.aiDeath.deathState.fatalConditions.includes(176), true,
            'blood ratio below 0.1 adds fatal condition 176 during EndTurn UpdateStatus');
        assert.deepEqual(tx.summary.aiDeath.steps.map((s) => s.step), [
            'death-state', 'remove-ai', 'generate-treasure', 'drop-items',
            'capacity', 'cleanup-battle', 'update-world',
        ]);
        assert.deepEqual(tx.summary.aiDeath.drops.map((d) => d.defId), ['16.1']);
        assert.equal(tx.summary.aiDeath.drops[0].placedIn, 'ground');
        w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.equal(w.creatures.length, 0);
        assert.ok(w.battleLastAIDeath);
        assert.equal(w.battleLastAIDeath.creatureId, creature.id);
        assert.equal(w.battleLastAIDeath.deathState.fatalConditions.includes(176), true);
        assert.deepEqual(w.battleLastAIDeath, tx.summary.aiDeath);
        const audit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(audit.ok, true);
        assert.deepEqual(audit.inventory.invariants, []);
        assert.deepEqual(audit.inventory.duplicateUids, []);
        assert.deepEqual(audit.lastAIDeath.invalidDrops, []);
        assert.equal(audit.lastAIDeath.corpseId, 396);
        assert.equal(audit.lastAIDeath.dropCount, 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 71 AI pain pointer limits action points and severe pain sets unconscious Asleep with condition chain', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await openWorld(page, 2026);
            const tile = await page.evaluate(() => {
                for (let y = 20; y < 120; y++) for (let x = 5; x < 40; x++)
                    if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
                return null;
            });
            assert.ok(tile);
            const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), tile);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
                movesLeft: 0, sleepDebt: 40, foodDebt: 10, waterDebt: 5,
                vitals: { pain: 0.4 }, conditions: [], asleep: false,
            }), c.id);
            const first = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(first.blocked, null);
            let w = (await state(page)).world;
            let ai = w.creatures.find((v) => v.id === c.id);
            assert.deepEqual(ai.conditions, [103, 104, 105, 63, 173, 179, 181, 861],
                'moderate pain 0.4 selects pain pointer 179 and default status pointers');
            assert.equal(ai.vitals.pain, 0.4);
            assert.equal(ai.movesLeft, 3, 'UpdateStatus runs after this turn move refill');
            assert.ok(Math.abs(ai.sleepDebt - 41) < 1e-9);
            assert.ok(Math.abs(ai.foodDebt - 11) < 1e-9);
            assert.ok(Math.abs(ai.waterDebt - 6) < 1e-9);
            const second = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(second.blocked, null);
            w = (await state(page)).world;
            ai = w.creatures.find((v) => v.id === c.id);
            assert.equal(ai.conditions.includes(179), true);
            assert.equal(ai.movesLeft, 1, 'condition 179 fMovesPerTurnModifier -2 caps 3 AP to 1');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await openWorld(page, 2026);
            const tile = await page.evaluate(() => {
                for (let y = 20; y < 120; y++) for (let x = 5; x < 40; x++)
                    if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
                return null;
            });
            assert.ok(tile);
            const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), tile);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
                movesLeft: 0, sleepDebt: 40, foodDebt: 10, waterDebt: 5,
                vitals: { pain: 0.2 }, conditions: [], asleep: false,
            }), c.id);
            const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(step.blocked, null);
            const w = (await state(page)).world;
            const ai = w.creatures.find((v) => v.id === c.id);
            assert.equal(ai.asleep, true, 'severe pain pointer 180 applies Asleep=true field');
            for (const id of [180, 18, 143, 147, 181, 861]) {
                assert.equal(ai.conditions.includes(id), true, `condition ${id} active after severe pain`);
            }
            assert.equal(ai.hoursSlept, 0);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('stage 71 combat GetBattleMove2 sleeping AI draws Asleep setter wake, returns Unconscious or resumes selection, and rolls back faults', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattleFixture(env, page, { aiConditions: [25, 18, 143, 147] });
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
                asleep: true, sleepDebt: 40, movesLeft: 0,
            }), creature.id);
            const before = worldCheckpoint((await state(page)).world);
            const failed = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAISelection(id, r,
                { fault: 'apply-throw' }), [creature.id, rolls()]);
            assert.equal(failed.record.status, 'rolled-back');
            assert.equal(failed.record.rngCursor, 0);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before, 'failed sleeping selection restores world/RNG');
            const tx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAISelection(id, r),
                [creature.id, rolls()]);
            assert.equal(tx.record.status, 'committed', tx.record.reason);
            assert.equal(tx.rngCursor, 1);
            const sel = tx.selection;
            assert.equal(sel.activity, 'Unconscious');
            assert.equal(sel.moveId, null);
            assert.equal(sel.moveName, '无行动');
            assert.equal(sel.moveOrder, 0.5);
            assert.equal(sel.sleep.wakeAttempted, true);
            assert.equal(sel.sleep.woke, false);
            assert.equal(sel.sleep.wakeRoll, 0.5);
            assert.equal(sel.sleep.wakeChance, 0);
            assert.equal(sel.sleep.removedCondition18, false);
            assert.equal(sel.draws.length, 1);
            assert.equal(sel.draws[0].label, 'sleep-wake');
            assert.match(sel.noAction.reason, /Unconscious/);
            const w = (await state(page)).world;
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.asleep, true);
            assert.equal(ai.movesLeft, 0);
            assert.equal(ai.activity, 'Unconscious');
            assert.equal(ai.conditions.includes(18), true);
            const actor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
            assert.equal(actor.asleep, true);
            assert.equal(actor.moveId, null);
            assert.equal(actor.order, 0.5);
            assert.equal(actor.movesLeft, 0);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattleFixture(env, page, { aiConditions: [25, 18, 143, 147] });
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
                asleep: true, sleepDebt: 0, movesLeft: 0,
            }), creature.id);
            const tx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAISelection(id, r),
                [creature.id, rolls()]);
            assert.equal(tx.record.status, 'committed', tx.record.reason);
            const sel = tx.selection;
            assert.equal(sel.activity, '?');
            assert.equal(sel.sleep.wakeAttempted, true);
            assert.equal(sel.sleep.woke, true);
            assert.equal(sel.sleep.removedCondition18, true);
            assert.equal(sel.sleep.wakeRoll, 0.5);
            assert.ok(sel.sleep.wakeChance > 1);
            assert.equal(sel.sleep.movesLeftBefore, 0);
            assert.equal(sel.sleep.movesLeftAfter, 3);
            assert.equal(sel.draws[0].label, 'sleep-wake');
            assert.equal(sel.draws[0].raw, 0.5);
            assert.equal(tx.rngCursor, sel.draws.length);
            assert.ok(sel.moveId, 'awake AI proceeds to normal GetBattleMove2 selection');
            const w = (await state(page)).world;
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.asleep, false);
            assert.equal(ai.conditions.includes(18), false);
            assert.equal(ai.movesLeft, 3);
            assert.equal(ai.conditionStartMs[18], undefined);
            const actor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
            assert.equal(actor.asleep, false);
            assert.equal(actor.conditions.includes(18), false);
            assert.equal(actor.moveId, sel.moveId);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
