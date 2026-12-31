import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { enterDefaultBattle, clickBattlePanelButton } from './r3-helpers.mjs';
import { setupBattleFixture, rolls, clickMoveConfirm, worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const AI_CONDITIONS = [38, 50, 51, 52, 57, 60, 72, 81, 124, 149, 473, 492, 493, 577, 504, 143];

async function open90_46Fixture(page, opts = {}) {
    const { creature } = await setupBattleFixture(env, page, {
        seed: 2026,
        playerConditions: opts.playerConditions ?? [],
        aiConditions: opts.aiConditions ?? AI_CONDITIONS,
        range: opts.range ?? 0,
        leaders: [0.5, 0.9],
    });
    if (opts.sight !== false) {
        assert.equal(await page.evaluate(([id, u, t]) =>
            window.__neoPort.debugBattleSetPairSight(id, 'player', u, t), [creature.id, true, true]), true);
    }
    return { creature };
}

async function direct90_46(page, creatureId, hitRoll = 0.5, options = {}) {
    return page.evaluate(([id, r, o]) =>
        window.__neoPort.debugCombatTransactionAIAttack(id, '90.46', r, o),
    [creatureId, rolls([], hitRoll, 400), { skipAvailabilityCheck: true, ...options }]);
}

async function noGlobalRandomDuring(page, fn) {
    await page.evaluate(() => {
        window.__r6RandomCalls = 0;
        window.__r6OrigRandom = Math.random;
        Math.random = () => { window.__r6RandomCalls += 1; return window.__r6OrigRandom(); };
    });
    try {
        const result = await fn();
        const calls = await page.evaluate(() => window.__r6RandomCalls);
        return { result, calls };
    } finally {
        await page.evaluate(() => { Math.random = window.__r6OrigRandom; });
    }
}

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

async function seed14AtRound10(envRef, page) {
    const { creature } = await enterDefaultBattle(envRef, page, 14);
    for (const id of ['90.32', '90.34', '90.34', ...Array(7).fill('90.36')]) {
        const w = await clickMoveConfirm(page, id);
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', `${id}: ${w.battleDebug.lastTransaction.reason}`);
    }
    const w = (await state(page)).world;
    assert.equal(w.turns, 10);
    assert.equal(w.battleDebug.lastTransaction.status, 'committed');
    return { creature, world: w };
}

test('R6-01 90.46 success/failure/sight/range/existing wound and unrelated-wound rejection', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await open90_46Fixture(page);
            const before = worldCheckpoint((await state(page)).world);
            const { result: res, calls } = await noGlobalRandomDuring(page, () => direct90_46(page, creature.id, 0.5));
            assert.equal(calls, 0, 'explicit rolls never fall back to global Math.random');
            assert.equal(res.record.status, 'committed', res.record.reason);
            const atk = res.exchange;
            assert.equal(atk.success, true);
            assert.equal(atk.branch, 'normal');
            assert.ok(Math.abs(atk.chance - 1.1175) < 1e-9);
            assert.deepEqual(atk.checkRolls, [0.5]);
            assert.deepEqual(atk.usConditionsApplied.map((c) => [c.id, c.effect, c.targetId, c.added]), [
                [155, 'just-moved', `ai:${creature.id}`, [98]],
                [737, 'add', `ai:${creature.id}`, [737]],
            ]);
            const c68 = atk.themConditionsApplied.find((c) => c.id === 68);
            assert.ok(c68, 'condition 68 applied');
            assert.equal(c68.targetId, 'player');
            assert.equal(c68.effect, 'add');
            assert.deepEqual(c68.added, [68]);
            assert.equal(c68.woundEffects.length, 1);
            const effect = c68.woundEffects[0];
            assert.ok(effect.slotId > 0);
            assert.equal(effect.before.healed, true);
            assert.equal(effect.before.blunt, 0);
            assert.equal(effect.after.blunt, 0.1);
            assert.equal(effect.after.pain, 0.1);
            assert.equal(effect.after.healed, false);
            const c152 = atk.themConditionsApplied.find((c) => c.id === 152);
            assert.ok(c152);
            assert.equal(c152.effect, 'knockdown');
            assert.deepEqual(c152.added, [143, 147]);
            assert.equal(c152.targetId, 'player');
            const rep = atk.pairConditions.find((p) => p.id === 491);
            assert.equal(rep.effect, 'faction-rep');
            assert.equal(rep.detail.targetId, 'player');
            assert.equal(rep.detail.delta, -5);
            assert.equal(atk.fatigue.applied, atk.fatigue.base * atk.fatigue.modifier);
            assert.equal(atk.fatigue.sleepDebtAfter, atk.fatigue.sleepDebtBefore + atk.fatigue.applied);
            const w = (await state(page)).world;
            const wound = w.wounds.find((x) => x.id === effect.slotId);
            assert.equal(wound.blunt, 0.1);
            assert.equal(wound.pain, 0.1);
            assert.equal(wound.healed, false);
            assert.ok(w.state.activeConditionIds.includes(143));
            assert.ok(w.state.activeConditionIds.includes(147));
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.ok(ai.conditions.includes(737));
            assert.ok(ai.conditions.includes(98));
            assert.notDeepEqual(worldCheckpoint(w), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await open90_46Fixture(page, { playerConditions: [153] });
            const before = worldCheckpoint((await state(page)).world);
            const res = await direct90_46(page, creature.id, 0.99);
            assert.equal(res.record.status, 'committed', res.record.reason);
            const atk = res.exchange;
            assert.equal(atk.success, false);
            assert.equal(atk.branch, 'normal');
            assert.ok(Math.abs(atk.chance - 0.6175) < 1e-9);
            assert.deepEqual(atk.checkRolls, [0.99]);
            assert.deepEqual(atk.themConditionsApplied, [], 'failed 90.46 applies no target success conditions');
            const w = (await state(page)).world;
            assert.equal(w.state.activeConditionIds.includes(68), false);
            assert.equal(w.state.activeConditionIds.includes(143), false);
            assert.equal(w.state.activeConditionIds.includes(147), false);
            assert.deepEqual(w.wounds, before.wounds, 'miss leaves player wounds unchanged');
            assert.equal(w.battleLastAIAttack.success, false);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await open90_46Fixture(page, { sight: false });
            assert.equal(await page.evaluate(([id]) =>
                window.__neoPort.debugBattleSetPairSight(id, 'player', false, true), [creature.id]), true);
            const explicitRolls = rolls([], 0.5, 400);
            const blockedSight = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.33', r), [explicitRolls]);
            assert.equal(blockedSight.record.status, 'refused');
            assert.match(blockedSight.record.reason, /玩家行动不可用: sight/);
            assert.equal(blockedSight.record.rngDraws, 0);
            const res = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r), [explicitRolls]);
            assert.equal(res.record.status, 'committed', res.record.reason);
            const ex = res.response.exchange;
            assert.equal(ex.aiSelection.moveId, '90.46');
            const atk = ex.actions.find((a) => a.kind === 'battle-ai-attack').aiAttack;
            assert.equal(atk.success, true);
            assert.equal(atk.branch, 'unspotted');
            assert.equal(atk.chance, null);
            assert.deepEqual(atk.checkRolls, []);
            const c68 = atk.themConditionsApplied.find((c) => c.id === 68);
            assert.equal(c68.targetId, 'player');
            assert.equal(c68.woundEffects.length, 1);
            assert.equal(c68.woundEffects[0].after.blunt, 0.1);
            assert.deepEqual(atk.themConditionsApplied.find((c) => c.id === 152).added, [143, 147]);
            const w = (await state(page)).world;
            assert.ok(w.state.activeConditionIds.includes(143));
            assert.ok(w.state.activeConditionIds.includes(147));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await open90_46Fixture(page, { range: 2 });
            const before = worldCheckpoint((await state(page)).world);
            const refused = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAIAttack(id, '90.46', r),
            [creature.id, rolls([], 0.5, 400)]);
            assert.equal(refused.record.status, 'refused');
            assert.match(refused.record.reason, /AI 行动不可用: pair-range/);
            assert.equal(refused.record.rngDraws, 0);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before);
            const res = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r), [rolls([], 0.5, 400)]);
            assert.equal(res.record.status, 'committed', res.record.reason);
            const ex = res.response.exchange;
            assert.equal(ex.aiSelection.moveId, '90.40');
            assert.deepEqual(ex.aiSelection.unavailable.find((u) => u.moveId === '90.46'), {
                moveId: '90.46', reason: 'pair-range',
            });
            const w = (await state(page)).world;
            assert.equal(w.state.activeConditionIds.includes(143), false);
            assert.equal(w.state.activeConditionIds.includes(147), false);
            assert.equal(w.battleLastResponse.exchange.actions.some((a) => a.kind === 'battle-ai-attack'), false);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await open90_46Fixture(page);
            assert.equal(await page.evaluate(() =>
                window.__neoPort.debugSetWoundFieldsForTest(116, { blunt: 0.05, cut: 0.02, bleed: 0.01, healed: false })), true);
            const before = (await state(page)).world;
            assert.equal(before.wounds.find((x) => x.id === 116).blunt, 0.05);
            const res = await direct90_46(page, creature.id, 0.5);
            assert.equal(res.record.status, 'committed', res.record.reason);
            const c68 = res.exchange.themConditionsApplied.find((c) => c.id === 68);
            const effect = c68.woundEffects[0];
            assert.equal(effect.slotId, 116);
            assert.equal(effect.before.blunt, 0.05);
            assert.equal(effect.before.cut, 0.02);
            assert.ok(Math.abs(effect.after.blunt - 0.15) < 1e-9);
            assert.ok(Math.abs(effect.after.cut - 0.02) < 1e-9);
            assert.ok(Math.abs(effect.after.bleed - 0.01) < 1e-9);
            assert.equal(effect.after.healed, false);
            const w = (await state(page)).world;
            const after = w.wounds.find((x) => x.id === 116);
            assert.ok(Math.abs(after.blunt - 0.15) < 1e-9);
            assert.equal(after.cut, 0.02);
            assert.equal(after.bleed, 0.01);
            assert.equal(after.healed, false);
            assert.ok(w.state.activeConditionIds.includes(143));
            assert.ok(w.state.activeConditionIds.includes(147));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await open90_46Fixture(page);
            const before = worldCheckpoint((await state(page)).world);
            const res = await direct90_46(page, creature.id, 0.5, { fault: 'unrelated-wound' });
            assert.equal(res.record.status, 'rolled-back');
            assert.match(res.record.reason, /玩家伤口出现无来源变更: 100/);
            assert.equal(res.record.stateUnchanged, true);
            assert.equal(res.record.rngCommitted, 0);
            assert.equal(res.record.rngCursor, 0);
            assert.equal(res.record.rngDraws, 20);
            assert.equal(res.exchange, null);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('R6-01 apply-throw after wound selection: direct vs one/two failures retry match field by field and next round', async () => {
    async function run(faults) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await open90_46Fixture(page);
            const arr = rolls([], 0.5, 400);
            const before = worldCheckpoint((await state(page)).world);
            const failures = [];
            for (const fault of faults) {
                const { result: failed, calls } = await noGlobalRandomDuring(page, () => page.evaluate(([r, f]) =>
                    window.__neoPort.debugCombatTransactionResponse('90.33', r, { fault: f }), [arr, fault]));
                assert.equal(calls, 0, 'faulted explicit-roll transaction never calls global Math.random');
                assert.equal(failed.record.status, 'rolled-back');
                assert.match(failed.record.reason, /审计 apply 异常/);
                assert.equal(failed.record.applied, false);
                assert.equal(failed.record.rngCommitted, 0);
                assert.equal(failed.record.rngCursor, 0);
                assert.equal(failed.record.rngDraws, 57);
                assert.equal(failed.response, null);
                failures.push({ fault, draws: failed.record.rngDraws, reason: failed.record.reason });
                assert.deepEqual(worldCheckpoint((await state(page)).world), before,
                    `${fault}: failure restores exact pre-transaction state`);
                const wf = (await state(page)).world;
                assert.equal(wf.creatures.find((c) => c.id === creature.id).conditions.includes(68), false);
                assert.equal(wf.state.activeConditionIds.includes(143), false);
            }
            const { result: committed, calls } = await noGlobalRandomDuring(page, () => page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.33', r), [arr]));
            assert.equal(calls, 0, 'successful explicit-roll transaction never calls global Math.random');
            assert.equal(committed.record.status, 'committed', committed.record.reason);
            assert.equal(committed.record.rngDraws, 57);
            const ex = committed.response.exchange;
            assert.equal(ex.aiSelection.moveId, '90.46');
            const atk = ex.actions.find((a) => a.kind === 'battle-ai-attack').aiAttack;
            assert.equal(atk.success, true);
            assert.deepEqual(atk.themConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
                [68, 'add', [68]], [152, 'knockdown', [143, 147]],
            ]);
            assert.equal(atk.themConditionsApplied[0].woundEffects.length, 1);
            const w = (await state(page)).world;
            const after = worldCheckpoint(w);
            const nextRolls = rolls([], 0.5, 400);
            const { result: next, calls: nextCalls } = await noGlobalRandomDuring(page, () => page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', r), [nextRolls]));
            assert.equal(nextCalls, 0, 'next round explicit rolls never call global Math.random');
            assert.equal(next.record.status, 'committed', next.record.reason);
            const wNext = (await state(page)).world;
            assert.deepEqual(pageErrors, []);
            return {
                failures,
                after,
                next: {
                    status: next.record.status,
                    draws: next.record.rngDraws,
                    aiMove: next.response.exchange.aiSelection.moveId,
                    actions: next.response.exchange.actions.map((a) => [a.actorId, a.moveId, a.kind]),
                    world: worldCheckpoint(wNext),
                },
            };
        } finally { await context.close(); }
    }
    const direct = await run([]);
    assert.equal(direct.failures.length, 0);
    for (const [label, faults] of [['one', ['apply-throw']], ['two', ['apply-throw', 'apply-throw']]]) {
        const result = await run(faults);
        assert.equal(result.failures.length, faults.length, label);
        assert.ok(result.failures.every((f) => f.draws === 57 && /审计 apply 异常/.test(f.reason)), label);
        assert.deepEqual(result.after, direct.after, `${label}: wounds/conditions/round log/resources equal direct`);
        assert.deepEqual(result.next, direct.next, `${label}: next round result equal direct`);
    }
});

test('R6-01 seed 14 round 11 90.46 succeeds for all candidate actions and reaches verified legal terminal', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await seed14AtRound10(env, page);
            const before = (await state(page)).world;
            const callsBefore = await page.evaluate(() => window.__seedCalls);
            const w = await clickMoveAndWait(page, '90.33');
            assert.ok(w, 'round 11 world exists');
            const tx = w.battleDebug.lastTransaction;
            assert.equal(tx.status, 'committed', tx.reason);
            assert.doesNotMatch(tx.reason, /AI 未命中却修改了玩家伤口/);
            assert.equal(w.turns, 11);
            const ex = w.battleLastResponse.exchange;
            assert.equal(ex.aiSelection.moveId, '90.46');
            assert.deepEqual(ex.actions.map((a) => [a.actorId, a.moveId, a.kind]), [
                ['player', '90.33', 'battle-attack'],
                [`ai:${creature.id}`, '90.46', 'battle-ai-attack'],
            ]);
            const atk = ex.actions.find((a) => a.kind === 'battle-ai-attack').aiAttack;
            assert.equal(atk.success, true);
            assert.equal(atk.branch, 'normal');
            assert.ok(atk.chance > 0);
            const c68 = atk.themConditionsApplied.find((c) => c.id === 68);
            assert.ok(c68);
            assert.equal(c68.targetId, 'player');
            assert.equal(c68.woundEffects.length, 1);
            const eff = c68.woundEffects[0];
            assert.ok(eff.after.blunt > eff.before.blunt);
            assert.ok(eff.after.pain > eff.before.pain);
            const c152 = atk.themConditionsApplied.find((c) => c.id === 152);
            assert.equal(c152.effect, 'knockdown');
            assert.ok(c152.added.includes(143));
            assert.deepEqual(atk.usConditionsApplied.map((c) => [c.id, c.effect, c.targetId, c.added]), [
                [155, 'just-moved', `ai:${creature.id}`, [98]],
                [737, 'add', `ai:${creature.id}`, [737]],
            ]);
            assert.equal(atk.fatigue.applied, atk.fatigue.base * atk.fatigue.modifier);
            assert.equal(atk.fatigue.sleepDebtAfter, atk.fatigue.sleepDebtBefore + atk.fatigue.applied);
            assert.ok(atk.pairConditions.some((p) => p.id === 491 && p.effect === 'faction-rep' && p.applied));
            assert.ok(w.state.activeConditionIds.includes(143));
            assert.ok(w.state.activeConditionIds.includes(147));
            const wound = w.wounds.find((x) => x.id === eff.slotId);
            assert.ok(wound);
            assert.ok(wound.blunt > eff.before.blunt, 'final wound keeps 90.46 condition-68 damage');
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.conditions.includes(98), false, 'condition 98 expires during EndDMTurn 0.01h');
            assert.equal(ai.conditions.includes(737), false, 'condition 737 expires during EndDMTurn 0.01h');
            assert.equal(ai.sleepDebt, before.creatures.find((c) => c.id === creature.id).sleepDebt + atk.fatigue.applied + 0.01);
            const callsAfter = await page.evaluate(() => window.__seedCalls);
            assert.equal(callsAfter - callsBefore, tx.rngDraws,
                'production random calls equal recorded transaction draws, no global Math.random leak');

            const r12 = await clickMoveAndWait(page, '90.40');
            assert.ok(r12, 'round 12 world exists');
            assert.equal(r12.battleDebug.lastTransaction.status, 'committed', r12.battleDebug.lastTransaction.reason);
            assert.equal(r12.turns, 12);
            assert.equal(r12.battleLastResponse.exchange.aiSelection.moveId, '90.42');
            const r13 = await clickMoveAndWait(page, '90.33');
            assert.ok(r13, 'round 13 world exists');
            assert.equal(r13.battleDebug.lastTransaction.status, 'committed', r13.battleDebug.lastTransaction.reason);
            assert.equal(r13.turns, 13);
            const r14 = await clickMoveAndWait(page, '90.33');
            assert.equal(r14, null, 'round 14 fatal condition switches to GameOver');
            const st = await state(page);
            assert.equal(st.phase, 'gameover');
            assert.equal(st.world, null);
            const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
            assert.equal(aftermath.alive, false);
            assert.equal(aftermath.gameOver.active, true);
            assert.equal(aftermath.battlePresent, false);
            assert.equal(aftermath.battleEntry, null);
            assert.equal(aftermath.blocked, null);
            assert.ok(aftermath.battleLastPlayerDeath);
            assert.equal(aftermath.battleLastPlayerDeath.deathState.alive, false);
            assert.ok(aftermath.battleLastPlayerDeath.deathState.fatalConditions.includes(196));
            assert.equal(aftermath.battleLastPlayerDeath.battleAfter.closed, true);
            assert.equal(aftermath.battleLastPlayerDeath.aiCleanup.condition376Added, true);
            assert.ok(aftermath.battleLastPlayerDeath.steps.some((s) => s.step === 'end-game' && s.ok));
            assert.ok(aftermath.gameOver.stats.causeOfDeath.includes('心脏'));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    for (const candidate of ['90.36', '90.70']) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await seed14AtRound10(env, page);
            const callsBefore = await page.evaluate(() => window.__seedCalls);
            const w = await clickMoveAndWait(page, candidate);
            assert.ok(w, `${candidate}: round 11 world exists`);
            const tx = w.battleDebug.lastTransaction;
            assert.equal(tx.status, 'committed', `${candidate}: ${tx.reason}`);
            assert.equal(w.turns, 11);
            const atk = w.battleLastResponse.exchange.actions.find((a) => a.kind === 'battle-ai-attack').aiAttack;
            assert.equal(w.battleLastResponse.exchange.aiSelection.moveId, '90.46');
            assert.equal(atk.success, true);
            assert.deepEqual(atk.themConditionsApplied.map((c) => c.id), [68, 152]);
            assert.equal(atk.themConditionsApplied[0].targetId, 'player');
            assert.equal(atk.themConditionsApplied[0].woundEffects.length, 1);
            assert.ok(atk.themConditionsApplied[1].added.includes(143));
            assert.ok(w.state.activeConditionIds.includes(143));
            assert.ok(w.state.activeConditionIds.includes(147));
            assert.equal((await page.evaluate(() => window.__seedCalls)) - callsBefore, tx.rngDraws,
                `${candidate}: production draw delta matches recorded draws`);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
