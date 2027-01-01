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
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

function lcgSequence(trial, length = 400) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}
const highRolls = (n = 400) => Array.from({ length: n }, () => 0.9);

async function equipPlayerRifle(page) {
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

async function setupTemplate1(page, opts = {}) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    if (opts.rifle) await equipPlayerRifle(page);
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    assert.ok(creature);
    const patch = { conditions: opts.conditions ?? [25], asleep: false };
    if (opts.faction != null) patch.faction = opts.faction;
    if (opts.factionRep) patch.factionRep = opts.factionRep;
    await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p), [creature.id, patch]);
    if (!opts.skipEquipment) {
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r), [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        assert.equal(eq.equipment.equippedAttackMode.modeId, 7);
    }
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    if (opts.range != null) {
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, opts.range]), true);
    }
    return { creature, created, world: (await state(page)).world };
}

async function selectAI(page, id, rolls, options) {
    return page.evaluate(([cid, r, opt]) => window.__neoPort.debugCombatTransactionAISelection(cid, r, opt), [id, rolls, options]);
}

const coreCheckpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, conditions: w.conditions,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleLastAISelection: w.battleLastAISelection, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, messages: w.messages,
});

test('fixed RNG stream selects the same AI move twice and records every draw and unavailable move', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, world: beforeWorld } = await setupTemplate1(page, {
            rifle: true, conditions: [25, 50, 60, 149],
        });
        const rolls = lcgSequence(42);
        const before = coreCheckpoint((await state(page)).world);
        const first = await selectAI(page, creature.id, rolls);
        assert.equal(first.record.kind, 'battle-ai-selection');
        assert.equal(first.record.status, 'committed', first.record.reason);
        assert.equal(first.record.applied, true);
        assert.equal(first.record.rngDraws, first.record.rngCommitted);
        assert.equal(first.record.rngCursor, first.record.rngDraws);
        const sel = first.selection;
        assert.ok(sel);
        assert.equal(sel.moveId, '90.28');
        assert.equal(sel.group, 'approach');
        assert.equal(sel.moveOrder, 0.5);
        assert.equal(sel.targetId, 'player');
        assert.equal(sel.flags.hold, true);
        assert.equal(sel.flags.forward, false);
        assert.equal(sel.pairRange, 20);
        assert.equal(sel.modeId, 7);
        assert.equal(sel.modeType, 0);
        assert.equal(sel.options.approach.join(','), '90.28,90.30');
        assert.equal(sel.options.all.length, 7);
        assert.equal(sel.draws.length, 10);
        assert.equal(sel.draws[0].label, 'availability:90.31');
        assert.equal(sel.draws.filter((d) => d.label.startsWith('availability:')).length, 7);
        assert.deepEqual(sel.draws.slice(-3).map((d) => d.label),
            ['morale-hidden-mid', 'faction-rep-flat', 'random-move:approach']);
        const drawnLabels = sel.draws.map((d) => d.label);
        for (const unavailable of ['90.33', '90.35', '90.41', '90.22', '90.50']) {
            assert.ok(!sel.options.all.includes(unavailable), `unavailable move ${unavailable} not in vAllMoves`);
            assert.ok(!drawnLabels.includes(`availability:${unavailable}`), `unavailable move ${unavailable} consumed no FLAT draw`);
        }
        const afterFirst = (await state(page)).world;
        assert.deepEqual(afterFirst.date, before.date);
        assert.deepEqual(afterFirst.inventory, before.inventory);
        assert.deepEqual(afterFirst.player, before.player);
        assert.deepEqual(afterFirst.conditions, before.conditions);
        assert.deepEqual(afterFirst.battleLastAISelection, sel);
        const actor = afterFirst.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.equal(actor.moveId, '90.28');
        assert.equal(actor.targetId, 'player');
        assert.equal(actor.order, 0.5);
        assert.equal(afterFirst.creatures.find((c) => c.id === creature.id).activity, '?');
        assert.equal(afterFirst.creatures.find((c) => c.id === creature.id).lastFailTimer, 2);
        assert.equal(afterFirst.battle.roundsResolved, 0);
        assert.equal(beforeWorld.turns, afterFirst.turns);

        const second = await selectAI(page, creature.id, rolls);
        assert.equal(second.record.status, 'committed', second.record.reason);
        assert.deepEqual(second.selection, sel, 'same fixed stream yields identical AI action and draw log');
        assert.deepEqual(coreCheckpoint((await state(page)).world), coreCheckpoint(afterFirst));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('morale and faction reputation change AI action under the same fixed RNG stream', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const rolls = highRolls();
        const high = await setupTemplate1(page, { rifle: true, conditions: [25, 50, 60, 149] });
        const highSel = await selectAI(page, high.creature.id, rolls);
        assert.equal(highSel.record.status, 'committed', highSel.record.reason);
        assert.equal(highSel.selection.moveId, '90.28');
        assert.equal(highSel.selection.group, 'approach');
        assert.equal(highSel.selection.flags.hold, true);
        assert.ok(highSel.selection.moraleSituHidden > 0);

        const low = await setupTemplate1(page, { rifle: true, conditions: [25, 61, 71, 188] });
        const lowSel = await selectAI(page, low.creature.id, rolls);
        assert.equal(lowSel.record.status, 'committed', lowSel.record.reason);
        assert.equal(lowSel.selection.moveId, '90.29');
        assert.equal(lowSel.selection.group, 'fallBack');
        assert.equal(lowSel.selection.flags.forward, true);
        assert.equal(lowSel.selection.flags.retreat, true);
        assert.ok(lowSel.selection.moraleSituHidden < 0);
        assert.notEqual(lowSel.selection.moveId, highSel.selection.moveId);
        assert.ok(lowSel.selection.options.all.includes('90.43') === false, 'fChance=0.75 move failed 0.9 FLAT and left the pool');
        const failed = lowSel.selection.unavailable.find((u) => u.moveId === '90.43');
        assert.ok(failed && failed.reason === 'chance' && failed.chanceRoll === 0.9);

        const repHigh = await setupTemplate1(page, {
            conditions: [25, 190], factionRep: { 0: 10 },
        });
        const repHighSel = await selectAI(page, repHigh.creature.id, rolls);
        assert.equal(repHighSel.record.status, 'committed', repHighSel.record.reason);
        assert.equal(repHighSel.selection.moveId, '90.10');
        assert.equal(repHighSel.selection.group, 'retreat');
        assert.equal(repHighSel.selection.flags.passiveLeaderRetreat, true);
        assert.equal(repHighSel.selection.opponents, 0);
        assert.equal(repHighSel.selection.factionRepSkip, true);
        assert.equal(repHighSel.selection.factionRepRoll, 0.9);

        const repLow = await setupTemplate1(page, { conditions: [25, 190] });
        const repLowSel = await selectAI(page, repLow.creature.id, rolls);
        assert.equal(repLowSel.record.status, 'committed', repLowSel.record.reason);
        assert.equal(repLowSel.selection.moveId, '90.28');
        assert.equal(repLowSel.selection.group, 'approach');
        assert.equal(repLowSel.selection.flags.hold, true);
        assert.equal(repLowSel.selection.opponents, 1);
        assert.equal(repLowSel.selection.factionRepSkip, false);
        assert.notEqual(repHighSel.selection.moveId, repLowSel.selection.moveId);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('zero priority and all-unavailable pools block atomically; equal or unequal weights select by cumulative RAND_HIGH', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupTemplate1(page, { rifle: true, conditions: [25, 50, 60, 149] });
        const rolls = lcgSequence(42);
        const before = coreCheckpoint((await state(page)).world);
        const allMoves = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        assert.equal(allMoves.length, 63);
        const zeroPriorities = Object.fromEntries(allMoves.map((o) => [o.move.id, 0]));
        const zero = await selectAI(page, creature.id, rolls, { overrides: { movePriorities: zeroPriorities } });
        assert.equal(zero.record.status, 'rolled-back');
        assert.equal(zero.record.applied, false);
        assert.equal(zero.selection, null);
        assert.ok(zero.record.rngDraws > 0);
        assert.equal(zero.record.rngCommitted, 0);
        assert.equal(zero.record.rngCursor, 0);
        assert.match(zero.record.reason, /总优先级为零/);
        assert.deepEqual(coreCheckpoint((await state(page)).world), before, 'zero weight restores world and RNG');

        const equalWeights = { '90.28': 0.5, '90.30': 0.5 };
        const allUnavailable = await selectAI(page, creature.id, rolls, { overrides: { disableAllMoves: true } });
        assert.equal(allUnavailable.record.status, 'refused');
        assert.equal(allUnavailable.record.applied, false);
        assert.equal(allUnavailable.selection, null);
        assert.equal(allUnavailable.record.rngDraws, 0);
        assert.equal(allUnavailable.record.rngCursor, 0);
        assert.match(allUnavailable.record.reason, /全部 BattleMove 不可用/);
        assert.deepEqual(coreCheckpoint((await state(page)).world), before, 'all unavailable leaves world untouched');

        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await selectAI(page, creature.id, rolls, { fault });
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.selection, null);
            assert.ok(failed.record.rngDraws > 0);
            assert.equal(failed.record.rngCommitted, 0);
            assert.equal(failed.record.rngCursor, 0);
            assert.deepEqual(coreCheckpoint((await state(page)).world), before, `fault ${fault} restores full snapshot`);
        }
        const ok = await selectAI(page, creature.id, rolls);
        assert.equal(ok.record.status, 'committed', ok.record.reason);
        assert.equal(ok.selection.moveId, '90.28');
        const lowTicket = await selectAI(page, creature.id, highRolls(), {
            overrides: { movePriorities: equalWeights },
        });
        assert.equal(lowTicket.record.status, 'committed', lowTicket.record.reason);
        assert.equal(lowTicket.selection.moveId, '90.28');
        assert.equal(lowTicket.selection.group, 'approach');
        const highTicket = await selectAI(page, creature.id, Array(400).fill(0.1), {
            overrides: { movePriorities: equalWeights },
        });
        assert.equal(highTicket.record.status, 'committed', highTicket.record.reason);
        assert.equal(highTicket.selection.moveId, '90.30');
        assert.equal(highTicket.selection.group, 'approach');
        const unequalWeights = { '90.28': 0.8, '90.30': 0.2 };
        const lowerInterval = await selectAI(page, creature.id, highRolls(), {
            overrides: { movePriorities: unequalWeights },
        });
        assert.equal(lowerInterval.record.status, 'committed', lowerInterval.record.reason);
        assert.equal(lowerInterval.selection.moveId, '90.30');
        const higherInterval = await selectAI(page, creature.id, Array(400).fill(0.5), {
            overrides: { movePriorities: unequalWeights },
        });
        assert.equal(higherInterval.record.status, 'committed', higherInterval.record.reason);
        assert.equal(higherInterval.selection.moveId, '90.28');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('unresolved equipment, same faction and branch conditions refuse before drawing RNG; condition 151 selections recompute EquipBestWeapon at actual pair range', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const unresolved = await setupTemplate1(page, { conditions: [25], skipEquipment: true });
        let before = coreCheckpoint((await state(page)).world);
        let tx = await selectAI(page, unresolved.creature.id, lcgSequence(42));
        assert.equal(tx.record.status, 'refused');
        assert.equal(tx.record.rngDraws, 0);
        assert.equal(tx.record.rngCursor, 0);
        assert.equal(tx.selection, null);
        assert.match(tx.record.reason, /尚未可靠实例化/);
        assert.deepEqual(coreCheckpoint((await state(page)).world), before);

        const sameFaction = await setupTemplate1(page, { conditions: [25], faction: 0 });
        before = coreCheckpoint((await state(page)).world);
        tx = await selectAI(page, sameFaction.creature.id, lcgSequence(42));
        assert.equal(tx.record.status, 'refused');
        assert.equal(tx.record.rngDraws, 0);
        assert.match(tx.record.reason, /同阵营/);
        assert.deepEqual(coreCheckpoint((await state(page)).world), before);

        const blocked367 = await setupTemplate1(page, { conditions: [25, 50, 60, 149, 367] });
        before = coreCheckpoint((await state(page)).world);
        tx = await selectAI(page, blocked367.creature.id, lcgSequence(42));
        assert.equal(tx.record.status, 'refused');
        assert.equal(tx.record.rngDraws, 0);
        assert.match(tx.record.reason, /条件 367/);
        assert.deepEqual(coreCheckpoint((await state(page)).world), before);

        let w = await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        w = (await state(page)).world;
        const { x, y } = w.player.hex;
        const ranged = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(2, col, row, []), [x, y]);
        assert.ok(ranged);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 151, 535], asleep: false }), ranged.id);
        const rangedEq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r), [ranged.id, lcgSequence(137)]);
        assert.equal(rangedEq.record.status, 'committed', rangedEq.record.reason);
        assert.equal(rangedEq.equipment.equippedAttackMode.modeId, 3);
        const rangedBattle = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(rangedBattle.record.status, 'committed', rangedBattle.record.reason);
        tx = await selectAI(page, ranged.id, lcgSequence(42));
        assert.equal(tx.record.status, 'committed', tx.record.reason);
        assert.ok(tx.record.rngDraws > 0, 'condition 151 selection draws RNG after successful re-equip');
        assert.equal(tx.selection.moveId, '90.41', 'ranged AI selects the supported 90.41 attack move');
        assert.equal(tx.selection.modeId, 3);
        assert.equal(tx.selection.pairRange, 20);
        w = (await state(page)).world;
        let rangedAfter = w.creatures.find((c) => c.id === ranged.id);
        assert.equal(rangedAfter.equipment.equipBestWeapon.pairRange, 20,
            'selection re-equips with the actual battle pair range');
        assert.equal(rangedAfter.equipment.equipBestWeapon.selectedModeId, 3);
        assert.equal(rangedAfter.equipment.equippedAttackMode.modeId, 3);
        assert.equal(w.battle.combatants.find((a) => a.id === `ai:${ranged.id}`).modeId, 3,
            'BattleActor mode stays synchronized after re-equip');

        w = await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        w = (await state(page)).world;
        const p2 = w.player.hex;
        const meleeZero = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(2, col, row, []), [p2.x, p2.y]);
        assert.ok(meleeZero);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 151, 535], asleep: false }), meleeZero.id);
        const zeroEq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r, { pairRange: 0 }),
            [meleeZero.id, lcgSequence(137)]);
        assert.equal(zeroEq.record.status, 'committed', zeroEq.record.reason);
        assert.equal(zeroEq.equipment.equippedAttackMode.modeId, 6);
        const zeroBattle = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(zeroBattle.record.status, 'committed', zeroBattle.record.reason);
        tx = await selectAI(page, meleeZero.id, lcgSequence(42));
        assert.equal(tx.record.status, 'committed', tx.record.reason);
        assert.ok(tx.record.rngDraws > 0, 'condition 151 selection draws RNG after successful re-equip');
        assert.equal(tx.selection.moveId, '90.41');
        assert.equal(tx.selection.modeId, 3);
        assert.equal(tx.selection.pairRange, 20);
        w = (await state(page)).world;
        const meleeAfter = w.creatures.find((c) => c.id === meleeZero.id);
        assert.equal(meleeAfter.equipment.equipBestWeapon.pairRange, 20,
            'condition 151 re-equip overrides the stale pairRange 0 fixture at battle range 20');
        assert.equal(meleeAfter.equipment.equipBestWeapon.selectedModeId, 3);
        assert.equal(meleeAfter.equipment.equippedAttackMode.modeId, 3);
        assert.equal(w.battle.combatants.find((a) => a.id === `ai:${meleeZero.id}`).modeId, 3);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
