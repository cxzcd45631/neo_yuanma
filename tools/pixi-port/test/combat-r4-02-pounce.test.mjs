import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { enterDefaultBattle } from './r3-helpers.mjs';
import { setupBattleFixture, rolls, worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const pounceRolls = (hitRoll = 0) => {
    const arr = rolls([], 0.5, 400);
    arr[12] = 0.7;
    arr[13] = 0;
    arr[14] = hitRoll;
    return arr;
};

test('R4-02 AI 90.39 success settles knockdown, range floor, reputation, fatigue and next-turn recovery', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleFixture(env, page, { range: 1 });
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(137));
        const before = (await state(page)).world;
        const res = await page.evaluate(([r]) =>
            window.__neoPort.debugCombatTransactionResponse('90.70', r), [pounceRolls(0)]);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const ex = res.response.exchange;
        assert.equal(ex.aiSelection.moveId, '90.39');
        assert.equal(ex.aiSelection.moveOrder, 0.75);
        assert.deepEqual(ex.aiSelection.moveChanceType, [0, 2, 1]);
        assert.deepEqual(ex.actions.map((a) => [a.actorId, a.moveId, a.kind]), [
            ['player', '90.70', 'battle-movement'],
            [`ai:${creature.id}`, '90.39', 'battle-ai-attack'],
        ]);
        const atk = ex.actions[1].aiAttack;
        assert.ok(atk);
        assert.equal(atk.success, true);
        assert.equal(atk.branch, 'normal');
        assert.equal(atk.chance, 0.670145);
        assert.deepEqual(atk.checkRolls, [0]);
        assert.deepEqual(atk.usConditionsApplied.map((c) => [c.id, c.rawId, c.effect, c.added, c.removed]), [
            [152, 152, 'knockdown', [152, 143, 147], []],
            [137, -137, 'remove-noop', [], []],
            [155, 155, 'just-moved', [98], []],
            [737, 737, 'add', [737], []],
        ]);
        assert.deepEqual(atk.themConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
            [152, 'knockdown', [143, 147]],
            [144, 'add', [144]],
        ]);
        assert.deepEqual(atk.pairConditions.map((p) => [p.id, p.effect]), [
            [138, 'change-range'], [491, 'faction-rep'],
        ]);
        assert.deepEqual(atk.pairConditions[0].detail, {
            rangeBefore: 1, rangeAfter: 0, removed137: ['player'],
        });
        assert.equal(atk.pairConditions[1].detail.delta, -5);
        assert.equal(atk.pairConditions[1].detail.after, -5);
        assert.equal(atk.pairConditions[1].detail.condition504Added, true);
        assert.deepEqual([atk.fatigue.base, atk.fatigue.modifier, atk.fatigue.applied], [3, 1, 3]);
        let w = (await state(page)).world;
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai.conditions.includes(152));
        assert.ok(ai.conditions.includes(143));
        assert.ok(ai.conditions.includes(147));
        assert.ok(ai.conditions.includes(504));
        assert.equal(ai.conditions.includes(137), false);
        const aiSleepBefore = before.creatures.find((c) => c.id === creature.id).sleepDebt;
        assert.equal(atk.fatigue.sleepDebtBefore, aiSleepBefore);
        assert.equal(atk.fatigue.sleepDebtAfter, aiSleepBefore + 3);
        assert.ok(Math.abs(ai.sleepDebt - (aiSleepBefore + 3 + 0.01)) < 1e-6,
            'action fatigue 3 plus EndDMTurn 0.01h');
        for (const id of [143, 144, 147]) assert.ok(w.state.activeConditionIds.includes(id), `player condition ${id}`);
        assert.equal(w.state.activeConditionIds.includes(137), false);
        for (const p of w.battle.pairs) assert.equal(p.range, 0, 'both CombatPair directions share range 0');
        assert.equal(w.playerFactionRep['1'], -5);
        assert.equal(w.battle.roundsResolved, 1);
        assert.equal(w.turns, before.turns + 1);

        const nextSelection = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAISelection(id, r), [creature.id, rolls()]);
        assert.equal(nextSelection.record.status, 'committed', nextSelection.record.reason);
        assert.equal(nextSelection.selection.moveId, '90.40');
        assert.ok(nextSelection.selection.options.all.includes('90.40'));
        assert.equal(nextSelection.selection.unavailable.find((u) => u.moveId === '90.33').reason, 'condition');

        const playerOpts1 = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id)
            .filter((o) => ['90.40', '90.70', '90.33'].includes(o.move.id))
            .map((o) => [o.move.id, o.status, o.reason]), creature.id);
        assert.deepEqual(playerOpts1.find((o) => o[0] === '90.40').slice(1), ['unavailable', 'condition'],
            'player still has 144 during the first recovery turn');
        assert.equal(playerOpts1.find((o) => o[0] === '90.70')[1], 'available');

        const turn2 = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(turn2.record.status, 'committed', turn2.record.reason);
        assert.equal(turn2.response.exchange.aiMoveId, '90.40');
        assert.equal(turn2.response.exchange.actions.find((a) => a.actorId === `ai:${creature.id}`).movement.success, true);
        w = (await state(page)).world;
        assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(143), false, 'AI stands up');
        assert.ok(w.state.activeConditionIds.includes(143), 'player 143 remains during battle');
        assert.equal(w.state.activeConditionIds.includes(144), false, 'player 144 expires after 0.02h');
        assert.equal(w.battle.roundsResolved, 2);

        const playerOpts2 = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id)
            .filter((o) => ['90.40', '90.70', '90.33'].includes(o.move.id))
            .map((o) => [o.move.id, o.status, o.reason]), creature.id);
        assert.equal(playerOpts2.find((o) => o[0] === '90.40')[1], 'available',
            'player can stand up with 90.40 after 144 expiry');
        const turn3 = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.40', undefined));
        assert.equal(turn3.record.status, 'committed', turn3.record.reason);
        assert.equal(turn3.response.exchange.actions[0].actorId, 'player');
        assert.equal(turn3.response.exchange.actions[0].moveId, '90.40');
        assert.equal(turn3.response.exchange.actions[0].movement.success, true);
        assert.equal(turn3.response.exchange.actions[0].movement.usConditionsApplied.some((c) =>
            c.id === 143 && c.effect === 'remove' && c.removed.includes(143)), true);
        w = (await state(page)).world;
        const turn3Ai = turn3.response.exchange.actions.find((a) => a.actorId.startsWith('ai:'));
        const aiReapplied143 = turn3Ai?.aiAttack?.themConditionsApplied?.some((c) => c.added.includes(143)) ?? false;
        assert.equal(w.state.activeConditionIds.includes(143), aiReapplied143,
            `player 143 after AI turn3: ${JSON.stringify(turn3Ai?.aiAttack?.moveId ?? turn3Ai?.moveId ?? null)}`);
        assert.equal(w.turns, before.turns + 3);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R4-02 AI 90.39 failure still applies actor and pair consequences without knockdown on target', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleFixture(env, page, { range: 1 });
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(137));
        const before = (await state(page)).world;
        const res = await page.evaluate(([r]) =>
            window.__neoPort.debugCombatTransactionResponse('90.70', r), [pounceRolls(0.99)]);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const atk = res.response.exchange.actions[1].aiAttack;
        assert.equal(atk.success, false);
        assert.equal(atk.branch, 'normal');
        assert.deepEqual(atk.checkRolls, [0.99]);
        assert.equal(atk.attack, null);
        assert.deepEqual(atk.usConditionsApplied.map((c) => [c.id, c.rawId, c.effect, c.added]), [
            [152, 152, 'knockdown', [152, 143, 147]],
            [137, -137, 'remove-noop', []],
            [155, 155, 'just-moved', [98]],
            [737, 737, 'add', [737]],
        ]);
        assert.deepEqual(atk.themConditionsApplied, []);
        assert.deepEqual(atk.pairConditions.map((p) => [p.id, p.effect, p.applied]), [
            [138, 'change-range', true], [491, 'faction-rep', true],
        ]);
        assert.deepEqual(atk.pairConditions[0].detail, { rangeBefore: 1, rangeAfter: 0, removed137: ['player'] });
        assert.deepEqual([atk.fatigue.base, atk.fatigue.modifier, atk.fatigue.applied], [3, 1, 3]);
        let w = (await state(page)).world;
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai.conditions.includes(152));
        assert.ok(ai.conditions.includes(143));
        assert.ok(ai.conditions.includes(147));
        assert.ok(ai.conditions.includes(504));
        for (const id of [143, 144, 147]) assert.equal(w.state.activeConditionIds.includes(id), false,
            `player must not receive ${id} on miss`);
        assert.equal(w.state.activeConditionIds.includes(137), false);
        assert.equal(w.playerFactionRep['1'], -5);
        assert.equal(w.battle.roundsResolved, 1);
        const nextSelection = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAISelection(id, r), [creature.id, rolls()]);
        assert.equal(nextSelection.record.status, 'committed', nextSelection.record.reason);
        assert.equal(nextSelection.selection.moveId, '90.40');
        assert.equal(w.turns, before.turns + 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R4-02 range floor 0 removes both 137 conditions on cross-faction pairs and keeps inverse pair synced', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleFixture(env, page, { range: 0, aiConditions: [25, 137] });
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(137));
        let w = (await state(page)).world;
        assert.equal(w.state.activeConditionIds.includes(137), true);
        assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(137), true);
        const res = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAIAttack(id, '90.39', r, { skipAvailabilityCheck: true }),
        [creature.id, rolls([0, 0])]);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const atk = res.exchange;
        assert.equal(atk.success, true);
        assert.deepEqual(atk.usConditionsApplied.map((c) => [c.id, c.rawId, c.effect, c.added, c.removed]), [
            [152, 152, 'knockdown', [152, 143, 147], []],
            [137, -137, 'remove', [], [137]],
            [155, 155, 'just-moved', [98], []],
            [737, 737, 'add', [737], []],
        ]);
        assert.deepEqual(atk.pairConditions[0].detail, {
            rangeBefore: 0, rangeAfter: 0, removed137: ['player'],
        });
        w = (await state(page)).world;
        assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(137), false);
        assert.equal(w.state.activeConditionIds.includes(137), false);
        for (const p of w.battle.pairs) assert.equal(p.range, 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R4-02 refuses unseen target and out-of-range pounce, rolls back second-action failure and orders equal fOrder deterministically', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const info = await enterDefaultBattle(env, page, 6);
            // Stage 65 applies JustMoved(98) on the move into battle; clear it and
            // recompute cached sight so the seed 6 unseen-target fixture holds.
            await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(98));
            await page.evaluate(() => window.__neoPort.debugResetUsSpotted('player'));
            assert.equal(await page.evaluate((id) => window.__neoPort.debugBattleSetRange(id, 1), info.creature.id), true);
            const before = worldCheckpoint((await state(page)).world);
            const atk = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAIAttack(id, '90.39', r), [info.creature.id, rolls()]);
            assert.equal(atk.record.status, 'refused');
            assert.equal(atk.record.rngDraws, 0);
            assert.match(atk.record.reason, /AI 行动不可用: sight/);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before);
            const sel = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAISelection(id, r), [info.creature.id, rolls()]);
            assert.equal(sel.record.status, 'committed', sel.record.reason);
            assert.equal(sel.selection.unavailable.find((u) => u.moveId === '90.39').reason, 'sight');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattleFixture(env, page, { range: 4 });
            const before = worldCheckpoint((await state(page)).world);
            const atk = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAIAttack(id, '90.39', r), [creature.id, rolls()]);
            assert.equal(atk.record.status, 'refused');
            assert.equal(atk.record.rngDraws, 0);
            assert.match(atk.record.reason, /AI 行动不可用: pair-range/);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before);
            const sel = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAISelection(id, r), [creature.id, rolls()]);
            assert.equal(sel.record.status, 'committed', sel.record.reason);
            assert.equal(sel.selection.unavailable.find((u) => u.moveId === '90.39').reason, 'pair-range');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattleFixture(env, page, { range: 1 });
            await page.evaluate(() => window.__neoPort.debugWorldAddCondition(137));
            const before = worldCheckpoint((await state(page)).world);
            const failed = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r, { fault: 'second-action-fail' }),
            [pounceRolls(0)]);
            assert.equal(failed.record.status, 'rolled-back');
            assert.equal(failed.record.applied, false);
            assert.equal(failed.record.rngCommitted, 0);
            assert.equal(failed.record.rngCursor, 0);
            assert.equal(failed.record.stateUnchanged, true);
            assert.equal(failed.response, null);
            assert.match(failed.record.reason, /第二动作 apply 异常/);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before,
                'second action failure restores player action, AI selection, conditions and RNG');
            const retry = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r), [pounceRolls(0)]);
            assert.equal(retry.record.status, 'committed', retry.record.reason);
            assert.equal(retry.response.exchange.actions.length, 2);
            assert.equal(retry.response.exchange.aiSelection.moveId, '90.39');
            const w = (await state(page)).world;
            assert.equal(w.turns, before.turns + 1);
            assert.equal(w.battle.roundsResolved, before.battle.roundsResolved + 1);
            assert.ok(w.creatures.find((c) => c.id === creature.id).conditions.includes(143));
            assert.ok(w.state.activeConditionIds.includes(143));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattleFixture(env, page, { range: 1 });
            const tie = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionExchange('90.33', r), [pounceRolls(0)]);
            assert.equal(tie.record.status, 'committed', tie.record.reason);
            assert.ok(tie.result.orderTie);
            assert.equal(tie.result.orderTie.resolvedBy, 'combatant-order');
            assert.deepEqual(tie.result.orderTie.actors, ['player', `ai:${creature.id}`]);
            assert.equal(tie.result.firstActorId, 'player');
            assert.equal(tie.result.secondActorId, `ai:${creature.id}`);
            assert.deepEqual(tie.result.actions.map((a) => [a.actorId, a.moveId, a.order]), [
                ['player', '90.33', 0.75],
                [`ai:${creature.id}`, '90.39', 0.75],
            ]);
            assert.ok(tie.result.actions.every((a) => a.status === 'committed'));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
