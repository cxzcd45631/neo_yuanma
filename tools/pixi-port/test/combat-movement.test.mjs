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

async function setupBattle(page, range = 2) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    if (range != null) {
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, range]), true);
    }
    return { world: (await state(page)).world, battle: created.battle, creature };
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
    battle: w.battle, battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages });

test('approach/fallback movement applies ChangeRange pair conditions, fatigue and actor sync; faults roll back', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, 2);
        const aiId = `ai:${creature.id}`;
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(143));
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 143] }), creature.id);
        let w = (await state(page)).world;
        const before = checkpoint(w);
        const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));
        const sleepBefore = w.player.sleepDebt;

        const approach = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.107', []));
        assert.equal(approach.record.kind, 'battle-movement');
        assert.equal(approach.record.status, 'committed', approach.record.reason);
        assert.equal(approach.record.applied, true);
        assert.equal(approach.record.rngDraws, 0);
        assert.equal(approach.record.rngCommitted, 0);
        assert.equal(approach.record.rngCursor, 0);
        assert.equal(approach.record.stateUnchanged, false);
        const m = approach.movement;
        assert.ok(m);
        assert.equal(m.actorId, 'player');
        assert.equal(m.targetId, aiId);
        assert.equal(m.moveId, '90.107');
        assert.equal(m.creatureId, null);
        assert.deepEqual(m.groups, ['approach']);
        assert.equal(m.success, true);
        assert.equal(m.branch, 'always');
        assert.deepEqual(m.chanceType, [0, 0, 0]);
        assert.equal(m.chance, null);
        assert.deepEqual(m.checkRolls, []);
        assert.deepEqual(m.rolls, []);
        assert.equal(m.draws, 0);
        assert.equal(m.opponentMoveId, null);
        assert.equal(m.opponentMoveAssumed, false);
        assert.equal(m.opponentEngages, false);
        assert.deepEqual(m.pairConditions, [{
            id: 138, chanceType: 0, chance: null, roll: null, success: true, applied: true,
            effect: 'approach', rangeBefore: 2, rangeAfter: 1,
            allRangesBefore: [2, 2], allRangesAfter: [1, 1],
        }]);
        assert.deepEqual(m.usConditionsDeferred, []);
        assert.deepEqual(m.themConditionsDeferred, []);
        assert.deepEqual(m.usConditionsApplied.map((c) => [c.id, c.applied, c.effect, c.added]), [
            [98, true, 'add', [98]], [340, true, 'add', [340]],
        ]);
        assert.deepEqual(m.themConditionsApplied, []);
        assert.equal(m.fatigue.base, 1);
        assert.equal(m.fatigue.applied, 1);
        assert.equal(m.fatigue.sleepDebtBefore, sleepBefore);
        assert.equal(m.fatigue.sleepDebtAfter, sleepBefore + 1);
        assert.equal(m.rangeBefore, 2);
        assert.equal(m.rangeAfter, 1);
        assert.deepEqual(m.pairRangesBefore, [2, 2]);
        assert.deepEqual(m.pairRangesAfter, [1, 1]);
        assert.deepEqual(m.removedCondition137, []);

        w = (await state(page)).world;
        assert.deepEqual(w.battleLastMovement, m);
        assert.equal(w.player.sleepDebt, sleepBefore + 1);
        const beforeCondIds = before.conditions.map((c) => c.id);
        const addedCondIds = w.state.conditions.map((c) => c.id).filter((id) => !beforeCondIds.includes(id));
        assert.deepEqual(addedCondIds.sort((a, b) => a - b), [98, 340], 'us conditions applied');
        assert.deepEqual(w.creatures.find((c) => c.id === creature.id).conditions, aiBefore.conditions);
        assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 1);
        assert.equal(w.battle.pairs.find((p) => p.us === aiId).range, 1);
        const pa = w.battle.combatants.find((a) => a.id === 'player');
        assert.equal(pa.moveLastId, '90.107');
        assert.equal(pa.targetLastId, aiId);
        assert.deepEqual(w.messages, before.messages);

        const fallback = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.108', []));
        assert.equal(fallback.record.status, 'committed');
        assert.equal(fallback.movement.moveId, '90.108');
        assert.deepEqual(fallback.movement.groups, ['fallBack']);
        assert.equal(fallback.movement.rangeBefore, 1);
        assert.equal(fallback.movement.rangeAfter, 2);
        assert.deepEqual(fallback.movement.pairConditions.map((p) => [p.id, p.effect, p.rangeBefore, p.rangeAfter]), [
            [209, 'change-range-all', 1, 2],
        ]);
        assert.deepEqual(fallback.movement.usConditionsDeferred, []);
        assert.deepEqual(fallback.movement.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
            [98, 'add', [98]], [339, 'add', [339]],
        ]);
        assert.equal(fallback.movement.fatigue.applied, 1);
        w = (await state(page)).world;
        assert.equal(w.player.sleepDebt, sleepBefore + 2);
        assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 2);
        assert.equal(w.battle.pairs.find((p) => p.us === aiId).range, 2);

        const beforeFault = checkpoint(w);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([f]) => window.__neoPort.debugCombatTransactionMovement('player', '90.107', [], { fault: f }), [fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngDraws, 0, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.movement, null, fault);
            assert.deepEqual(checkpoint((await state(page)).world), beforeFault, fault + ' restores full snapshot/messages');
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('approach to range 0 removes condition 137 from both cross-faction actors', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, 1);
        const aiId = `ai:${creature.id}`;
        await page.evaluate(() => { window.__neoPort.debugWorldAddCondition(137); window.__neoPort.debugWorldAddCondition(143); });
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 137, 143] }), creature.id);
        let w = (await state(page)).world;
        assert.ok(w.state.conditions.some((c) => c.id === 137 && c.count > 0));
        assert.ok(w.creatures.find((c) => c.id === creature.id).conditions.includes(137));
        const moved = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.107', []));
        assert.equal(moved.record.status, 'committed');
        assert.equal(moved.movement.rangeBefore, 1);
        assert.equal(moved.movement.rangeAfter, 0);
        assert.deepEqual(moved.movement.removedCondition137, ['player', aiId]);
        w = (await state(page)).world;
        assert.ok(!w.state.conditions.some((c) => c.id === 137 && c.count > 0));
        assert.ok(!w.creatures.find((c) => c.id === creature.id).conditions.includes(137));
        assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 0);
        assert.equal(w.battle.pairs.find((p) => p.us === aiId).range, 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('fallback 90.88 CheckRetreat pair condition draws once and applies range only on success; AI movement also works', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, 2);
            const aiId = `ai:${creature.id}`;
            await page.evaluate(() => window.__neoPort.debugWorldAddCondition(390));
            let w = (await state(page)).world;
            const playerSleepBefore = w.player.sleepDebt;
            const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));
            const success = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.88', [0.99], { opponentMoveId: '90.33' }));
            assert.equal(success.record.status, 'committed');
            assert.equal(success.record.rngDraws, 1);
            assert.equal(success.record.rngCommitted, 1);
            assert.equal(success.record.rngCursor, 1);
            const m = success.movement;
            assert.equal(m.draws, 1);
            assert.deepEqual(m.rolls, [0.99]);
            assert.equal(m.opponentMoveId, '90.33');
            assert.equal(m.opponentMoveAssumed, true);
            assert.equal(m.opponentEngages, true);
            assert.deepEqual(m.pairConditions.map((p) => [p.id, p.chanceType, p.success, p.applied, p.rangeBefore, p.rangeAfter]), [
                [209, 0, true, true, 2, 3],
                [209, 0, true, true, 3, 4],
                [139, 7, false, false, 4, 4],
            ]);
            assert.equal(m.pairConditions[2].roll, 0.99);
            assert.equal(m.rangeAfter, 4);
            assert.deepEqual(m.pairRangesAfter, [4, 4]);
            assert.deepEqual(m.usConditionsDeferred, []);
            assert.deepEqual(m.usConditionsApplied.map((c) => [c.id, c.effect, c.added, c.removed]), [
                [137, 'remove-noop', [], []],
                [147, 'add', [147], []],
                [155, 'just-moved', [98], []],
                [339, 'add', [339], []],
                [737, 'add', [737], []],
            ]);
            assert.equal(m.fatigue.applied, 3);
            w = (await state(page)).world;
            assert.equal(w.player.sleepDebt, playerSleepBefore + 3);
            assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 4);
            assert.equal(w.battle.pairs.find((p) => p.us === aiId).range, 4);
            assert.deepEqual(w.creatures.find((c) => c.id === creature.id).conditions, aiBefore.conditions);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, 2);
            const aiId = `ai:${creature.id}`;
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 143] }), creature.id);
            let w = (await state(page)).world;
            const playerSleep = w.player.sleepDebt;
            const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));
            const moved = await page.evaluate((id) => window.__neoPort.debugCombatTransactionMovement(id, '90.108', []), creature.id);
            assert.equal(moved.record.status, 'committed');
            assert.equal(moved.movement.actorId, aiId);
            assert.equal(moved.movement.targetId, 'player');
            assert.equal(moved.movement.creatureId, creature.id);
            assert.deepEqual(moved.movement.groups, ['fallBack']);
            assert.equal(moved.movement.rangeBefore, 2);
            assert.equal(moved.movement.rangeAfter, 3);
            assert.deepEqual(moved.movement.pairConditions.map((p) => [p.id, p.effect, p.rangeBefore, p.rangeAfter]), [
                [209, 'change-range-all', 2, 3],
            ]);
            assert.deepEqual(moved.movement.usConditionsDeferred, []);
            assert.deepEqual(moved.movement.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
                [98, 'add', [98]], [339, 'add', [339]],
            ]);
            assert.equal(moved.movement.fatigue.sleepDebtBefore, aiBefore.sleepDebt);
            assert.equal(moved.movement.fatigue.sleepDebtAfter, aiBefore.sleepDebt + 1);
            w = (await state(page)).world;
            assert.equal(w.player.sleepDebt, playerSleep);
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.sleepDebt, aiBefore.sleepDebt + 1);
            assert.deepEqual(ai.conditions, [...aiBefore.conditions, 98, 339]);
            assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 3);
            assert.equal(w.battle.pairs.find((p) => p.us === aiId).range, 3);
            const aa = w.battle.combatants.find((a) => a.id === aiId);
            assert.equal(aa.moveLastId, '90.108');
            assert.equal(aa.targetLastId, 'player');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('movement refuses unresolved moves/conditions, faults with draws roll back RNG and state, and requires a battle', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, 2);
            await page.evaluate(() => window.__neoPort.debugWorldAddCondition(390));
            const before = checkpoint((await state(page)).world);
            const attack = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.33', []));
            assert.equal(attack.record.status, 'refused');
            assert.match(attack.record.reason, /阶段十二移动行动 90\.33 未启用/);
            assert.equal(attack.record.rngDraws, 0);
            const tripUnavailable = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.22', []));
            assert.equal(tripUnavailable.record.status, 'refused');
            assert.match(tripUnavailable.record.reason, /移动行动不可用: condition/);
            assert.equal(tripUnavailable.record.rngDraws, 0);
            const exitBattle = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.38', []));
            assert.equal(exitBattle.record.status, 'refused');
            assert.match(exitBattle.record.reason, /移动行动不可用: condition/);
            assert.equal(exitBattle.record.rngDraws, 0);
            const unsupportedMove = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.109', []));
            assert.equal(unsupportedMove.record.status, 'refused');
            assert.match(unsupportedMove.record.reason, /阶段十二移动行动 90\.109 未启用/);
            const unknown = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '99.99', []));
            assert.equal(unknown.record.status, 'refused');
            assert.match(unknown.record.reason, /XML 未定义/);
            assert.deepEqual(checkpoint((await state(page)).world), before, 'refusals leave state untouched');

            for (const fault of ['apply-throw', 'validate-fail']) {
                const failed = await page.evaluate(([f]) => window.__neoPort.debugCombatTransactionMovement('player', '90.88', [0.25], { fault: f }), [fault]);
                assert.equal(failed.record.status, 'rolled-back', fault);
                assert.equal(failed.record.rngDraws, 1, fault);
                assert.equal(failed.record.rngCommitted, 0, fault);
                assert.equal(failed.record.rngCursor, 0, fault);
                assert.equal(failed.record.stateUnchanged, true, fault);
                assert.equal(failed.movement, null, fault);
                assert.deepEqual(checkpoint((await state(page)).world), before, fault + ' restores snapshot/messages/RNG');
            }
            assert.ok((await state(page)).world.creatures.some((c) => c.id === creature.id));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await openWorld(page);
            const before = checkpoint((await state(page)).world);
            const refused = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.107', []));
            assert.equal(refused.record.status, 'refused');
            assert.match(refused.record.reason, /战场尚未创建/);
            assert.equal(refused.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
