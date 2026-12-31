import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { enterDefaultBattle, clickBattlePanelButton } from './r3-helpers.mjs';
import { setupBattleFixture, rolls, clickMoveConfirm, worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const AI_CONDITIONS = [38, 50, 51, 52, 57, 60, 72, 81, 124, 149, 473, 492, 493, 577, 504, 143];
const BASE_AI_CONDITIONS = AI_CONDITIONS.filter((id) => id !== 143);

async function clickMoveAndWait(page, id) {
    const before = (await state(page)).world;
    assert.ok(before, `${id}: world exists before click`);
    const prevSeq = before.battleDebug.lastTransaction?.sequence ?? 0;
    await clickBattlePanelButton(page, `move:${id}`);
    await clickBattlePanelButton(page, 'confirm');
    await page.waitForFunction((prev) => {
        const st = window.__neoPort.getState();
        if (!st.world) return true;
        return st.phase === 'gameover' ||
            (st.world.battleDebug.lastTransaction?.sequence ?? 0) > prev;
    }, prevSeq, { timeout: 2000 });
    return (await state(page)).world;
}

async function seed14AtRound11(envRef, page) {
    const { creature } = await enterDefaultBattle(envRef, page, 14);
    for (const id of ['90.32', '90.34', '90.34', ...Array(7).fill('90.36')]) {
        const w = await clickMoveConfirm(page, id);
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', `${id}: ${w.battleDebug.lastTransaction.reason}`);
    }
    const r11 = await clickMoveAndWait(page, '90.33');
    assert.ok(r11);
    assert.equal(r11.battleDebug.lastTransaction.status, 'committed', r11.battleDebug.lastTransaction.reason);
    assert.equal(r11.turns, 11);
    assert.equal(r11.battleLastResponse.exchange.aiSelection.moveId, '90.46');
    return { creature, world: r11 };
}

async function openFixture(page, opts = {}) {
    const { creature } = await setupBattleFixture(env, page, {
        seed: 2026,
        playerConditions: opts.playerConditions ?? [],
        aiConditions: opts.aiConditions ?? AI_CONDITIONS,
        range: opts.range ?? 0,
        leaders: [0.5, 0.9],
    });
    if (opts.sight) {
        assert.equal(await page.evaluate(([id]) =>
            window.__neoPort.debugBattleSetPairSight(id, 'player', true, true), [creature.id]), true);
    }
    if (opts.factionRep) {
        assert.ok(await page.evaluate(([id]) =>
            window.__neoPort.debugCreaturePatch(id, { factionRep: { 0: 5 } }), [creature.id]));
    }
    return { creature };
}

test('R6-02 natural seed 14 round 12 AI 90.42 formal exchange: CheckRetreat fails, self conditions apply, range stays 1', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, world: r11 } = await seed14AtRound11(env, page);
        const beforeAi = r11.creatures.find((c) => c.id === creature.id);
        const beforePlayer = worldCheckpoint(r11);
        const w = await clickMoveAndWait(page, '90.40');
        assert.ok(w);
        const tx = w.battleDebug.lastTransaction;
        assert.equal(tx.status, 'committed', tx.reason);
        assert.equal(w.turns, 12);
        const ex = w.battleLastResponse.exchange;
        assert.equal(ex.aiSelection.moveId, '90.42');
        assert.equal(ex.aiSelection.group, 'all');
        assert.deepEqual(ex.actions.map((a) => [a.actorId, a.moveId, a.kind]), [
            ['player', '90.40', 'battle-movement'],
            [`ai:${creature.id}`, '90.42', 'battle-movement'],
        ]);
        const mv = ex.actions.find((a) => a.kind === 'battle-movement' && a.actorId === `ai:${creature.id}`).movement;
        assert.equal(mv.moveId, '90.42');
        assert.deepEqual(mv.groups, ['fallBack', 'retreat', 'position']);
        assert.equal(mv.success, true);
        assert.equal(mv.branch, 'always');
        assert.equal(mv.chanceType[0], 0);
        assert.equal(mv.pairConditions.length, 1);
        const check = mv.pairConditions[0];
        assert.equal(check.id, 209);
        assert.equal(check.chanceType, 7);
        assert.ok(Math.abs(check.chance - (-0.1)) < 1e-9);
        assert.equal(check.success, false);
        assert.equal(check.applied, false);
        assert.equal(check.effect, 'change-range-all');
        assert.equal(check.rangeBefore, 1);
        assert.equal(check.rangeAfter, 1);
        assert.deepEqual(check.allRangesBefore, [1, 1]);
        assert.deepEqual(check.allRangesAfter, [1, 1]);
        assert.deepEqual(mv.usConditionsApplied.map((c) => [c.id, c.effect, c.targetId, c.added]), [
            [152, 'knockdown', `ai:${creature.id}`, [152, 147]],
            [153, 'add', `ai:${creature.id}`, [153]],
            [155, 'just-moved', `ai:${creature.id}`, [98]],
            [737, 'add', `ai:${creature.id}`, [737]],
        ]);
        assert.deepEqual(mv.themConditionsApplied, []);
        assert.equal(mv.fatigue.base, 3);
        assert.equal(mv.fatigue.modifier, 0.5);
        assert.equal(mv.fatigue.applied, 1.5);
        assert.equal(mv.fatigue.sleepDebtAfter, mv.fatigue.sleepDebtBefore + 1.5);
        assert.equal(w.battle.pairs.every((p) => p.range === 1), true);
        const ai = w.creatures.find((c) => c.id === creature.id);
        for (const id of [152, 147, 153, 143]) assert.ok(ai.conditions.includes(id), `AI condition ${id}`);
        assert.equal(ai.conditions.includes(98), false, '98 expires during EndDMTurn 0.01h');
        assert.equal(ai.conditions.includes(737), false, '737 expires during EndDMTurn 0.01h');
        assert.equal(w.state.activeConditionIds.includes(143), false, 'player stood up with 90.40');
        assert.equal(w.state.activeConditionIds.includes(147), false);
        assert.equal(w.player.hex.x, beforePlayer.player.hex.x);
        assert.ok(ai.sleepDebt > beforeAi.sleepDebt);
        const nextSel = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAISelection(id, r), [creature.id, rolls([], 0.5, 400)]);
        assert.equal(nextSel.record.status, 'committed', nextSel.record.reason);
        assert.ok(nextSel.selection.moveId);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R6-02 90.42 CheckRetreat pass and fail, second-action rollback, precondition failure', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await seed14AtRound11(env, page);
            const arr = rolls([], 0.5, 400);
            arr[7] = 0.9;
            arr[8] = 0.5;
            const res = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r), [arr]);
            assert.equal(res.record.status, 'committed', res.record.reason);
            const ex = res.response.exchange;
            assert.equal(ex.aiSelection.moveId, '90.42');
            const mv = ex.actions.find((a) => a.actorId === `ai:${creature.id}`).movement;
            const check = mv.pairConditions[0];
            assert.equal(check.id, 209);
            assert.equal(check.chanceType, 7);
            assert.equal(check.chance, 1);
            assert.equal(check.roll, 0.5);
            assert.equal(check.success, true);
            assert.equal(check.applied, true);
            assert.equal(check.rangeBefore, 1);
            assert.equal(check.rangeAfter, 2);
            assert.deepEqual(check.allRangesBefore, [1, 1]);
            assert.deepEqual(check.allRangesAfter, [2, 2]);
            assert.deepEqual(mv.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
                [152, 'knockdown', [152, 147]], [153, 'add', [153]],
                [155, 'just-moved', [98]], [737, 'add', [737]],
            ]);
            const w = (await state(page)).world;
            assert.ok(w.state.activeConditionIds.includes(143), '90.70 wait keeps player knocked down');
            assert.equal(w.battle.pairs.every((p) => p.range === 2), true);
            assert.ok(w.creatures.find((c) => c.id === creature.id).conditions.includes(153));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await seed14AtRound11(env, page);
            const before = worldCheckpoint((await state(page)).world);
            const arr = rolls([], 0.5, 400);
            arr[7] = 0.9;
            const res = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.40', r, { fault: 'second-action-fail' }), [arr]);
            assert.equal(res.record.status, 'rolled-back');
            assert.match(res.record.reason, /第二动作 apply 异常/);
            assert.equal(res.record.applied, false);
            assert.equal(res.record.rngCommitted, 0);
            assert.equal(res.record.rngCursor, 0);
            assert.ok(res.record.rngDraws > 0);
            assert.equal(res.response, null);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before,
                '90.42 second-action failure restores whole round');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await openFixture(page, { aiConditions: BASE_AI_CONDITIONS });
            const before = worldCheckpoint((await state(page)).world);
            const refused = await page.evaluate(([id]) =>
                window.__neoPort.debugCombatTransactionMovement(id, '90.42', [0.5], { opponentMoveId: '90.70' }),
            [creature.id]);
            assert.equal(refused.record.status, 'refused');
            assert.match(refused.record.reason, /移动行动不可用: condition/);
            assert.equal(refused.record.rngDraws, 0);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before);
            const sel = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAISelection(id, r), [creature.id, rolls([], 0.5, 400)]);
            assert.equal(sel.record.status, 'committed', sel.record.reason);
            assert.equal(sel.selection.unavailable.find((u) => u.moveId === '90.42')?.reason, 'condition');
            assert.notEqual(sel.selection.moveId, '90.42');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    for (const [label, roll, success, after] of [['pass', 0.01, true, 26], ['fail', 0.99, false, 25]]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await openFixture(page, { range: 25, sight: true });
            const res = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionMovement(id, '90.42', [r],
                    { opponentMoveId: '90.40', skipAvailabilityCheck: true }), [creature.id, roll]);
            assert.equal(res.record.status, 'committed', `${label}: ${res.record.reason}`);
            const mv = res.movement;
            const check = mv.pairConditions[0];
            assert.equal(check.id, 209);
            assert.equal(check.chanceType, 7);
            assert.ok(Math.abs(check.chance - 0.4) < 1e-9);
            assert.equal(check.roll, roll);
            assert.equal(check.success, success, label);
            assert.equal(check.applied, success, label);
            assert.equal(mv.rangeBefore, 25);
            assert.equal(mv.rangeAfter, after);
            const w = (await state(page)).world;
            assert.equal(w.battle.pairs.every((p) => p.range === after), true);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('R6-02 90.108 fallBack formal exchange: self conditions, pair range, fatigue, next selection; second-action rollback and precondition refusal', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await openFixture(page, {
                aiConditions: [...BASE_AI_CONDITIONS, 143, 158], factionRep: true,
            });
            const beforePlayer = (await state(page)).world;
            const res = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r), [rolls([], 0.5, 400)]);
            assert.equal(res.record.status, 'committed', res.record.reason);
            const ex = res.response.exchange;
            assert.equal(ex.aiSelection.moveId, '90.108');
            assert.equal(ex.aiSelection.group, 'fallBack');
            assert.equal(ex.aiSelection.flags.retreat, true);
            assert.deepEqual(ex.actions.map((a) => [a.actorId, a.moveId, a.kind]), [
                ['player', '90.70', 'battle-movement'],
                [`ai:${creature.id}`, '90.108', 'battle-movement'],
            ]);
            const mv = ex.actions.find((a) => a.actorId === `ai:${creature.id}`).movement;
            assert.equal(mv.moveId, '90.108');
            assert.deepEqual(mv.groups, ['fallBack']);
            assert.equal(mv.success, true);
            assert.equal(mv.branch, 'always');
            assert.deepEqual(mv.checkRolls, []);
            assert.equal(mv.draws, 0);
            assert.equal(mv.pairConditions.length, 1);
            const check = mv.pairConditions[0];
            assert.equal(check.id, 209);
            assert.equal(check.chanceType, 0);
            assert.equal(check.effect, 'change-range-all');
            assert.equal(check.rangeBefore, 0);
            assert.equal(check.rangeAfter, 1);
            assert.deepEqual(check.allRangesBefore, [0, 0]);
            assert.deepEqual(check.allRangesAfter, [1, 1]);
            assert.deepEqual(mv.usConditionsApplied.map((c) => [c.id, c.effect, c.targetId, c.added]), [
                [98, 'add', `ai:${creature.id}`, [98]],
                [339, 'add', `ai:${creature.id}`, [339]],
            ]);
            assert.deepEqual(mv.themConditionsApplied, []);
            assert.equal(mv.fatigue.base, 1);
            assert.equal(mv.fatigue.modifier, 0.5);
            assert.equal(mv.fatigue.applied, 0.5);
            assert.equal(mv.fatigue.sleepDebtAfter, mv.fatigue.sleepDebtBefore + 0.5);
            const w = (await state(page)).world;
            assert.equal(w.turns, 1);
            assert.equal(w.battle.pairs.every((p) => p.range === 1), true);
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.ok(ai.conditions.includes(339));
            assert.ok(ai.conditions.includes(143));
            assert.equal(ai.conditions.includes(158), false, 'temporary 158 expires during EndDMTurn');
            assert.equal(ai.conditions.includes(98), false, '98 expires during EndDMTurn 0.01h');
            for (const id of beforePlayer.state.activeConditionIds) {
                assert.ok(w.state.activeConditionIds.includes(id), `player keeps condition ${id}`);
            }
            assert.equal(w.state.activeConditionIds.includes(143), false, '90.108 does not knock player down');
            assert.equal(w.state.activeConditionIds.includes(147), false);
            assert.equal(w.player.hex.x, beforePlayer.player.hex.x);
            assert.equal(w.player.hex.y, beforePlayer.player.hex.y);
            const nextSel = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAISelection(id, r), [creature.id, rolls([], 0.5, 400)]);
            assert.equal(nextSel.record.status, 'committed', nextSel.record.reason);
            assert.ok(nextSel.selection.moveId);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await openFixture(page, {
                aiConditions: [...BASE_AI_CONDITIONS, 143, 158], factionRep: true,
            });
            const before = worldCheckpoint((await state(page)).world);
            const res = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r,
                    { fault: 'second-action-fail' }), [rolls([], 0.5, 400)]);
            assert.equal(res.record.status, 'rolled-back');
            assert.match(res.record.reason, /第二动作 apply 异常/);
            assert.equal(res.record.applied, false);
            assert.equal(res.record.rngCommitted, 0);
            assert.equal(res.record.rngCursor, 0);
            assert.ok(res.record.rngDraws > 0);
            assert.equal(res.response, null);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before,
                '90.108 second-action failure restores whole round');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    for (const [label, aiConditions] of [
        ['missing-143', [...BASE_AI_CONDITIONS, 158]],
        ['with-144', [...BASE_AI_CONDITIONS, 143, 158, 144]],
    ]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await openFixture(page, { aiConditions });
            const before = worldCheckpoint((await state(page)).world);
            const refused = await page.evaluate(([id]) =>
                window.__neoPort.debugCombatTransactionMovement(id, '90.108', [0.5], { opponentMoveId: '90.70' }),
            [creature.id]);
            assert.equal(refused.record.status, 'refused', label);
            assert.match(refused.record.reason, /移动行动不可用: condition/, label);
            assert.equal(refused.record.rngDraws, 0, label);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before, label);
            const sel = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAISelection(id, r), [creature.id, rolls([], 0.5, 400)]);
            assert.equal(sel.selection.unavailable.find((u) => u.moveId === '90.108')?.reason, 'condition', label);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
