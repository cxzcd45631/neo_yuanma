import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { setupBattleFixture, rolls, worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const hoursOf = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

test('R4-01 condition 144 produces explicit no-action selection, advances one turn per response and resumes AI after expiry', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleFixture(env, page, { aiConditions: [25, 144] });
        const before = (await state(page)).world;
        const aiBefore = structuredClone(before.creatures.find((c) => c.id === creature.id));
        const selection = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAISelection(id, r),
        [creature.id, rolls()]);
        assert.equal(selection.record.status, 'committed', selection.record.reason);
        assert.ok(selection.selection);
        assert.equal(selection.selection.moveId, null);
        assert.equal(selection.selection.moveName, '无行动');
        assert.equal(selection.selection.moveOrder, 0.5);
        assert.equal(selection.selection.movePriority, 0);
        assert.deepEqual(selection.selection.moveChanceType, [0, 0, 0]);
        assert.ok(selection.selection.noAction);
        assert.match(selection.selection.noAction.reason, /m_objMove=null/);
        assert.deepEqual(selection.selection.noAction.conditions, [25, 144]);
        assert.deepEqual(selection.selection.noAction.availableMoves, []);
        assert.equal(selection.selection.noAction.unavailable.length, 63);
        assert.ok(selection.selection.noAction.unavailable.every((u) => u.reason === 'condition'));
        assert.ok(selection.selection.draws.some((d) => d.label === 'random-move:all:empty'));
        let w = (await state(page)).world;
        assert.deepEqual(w.creatures.find((c) => c.id === creature.id).conditions, [25, 144]);
        assert.equal(w.turns, before.turns);
        assert.deepEqual(w.date, before.date);

        const first = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(first.record.status, 'committed', first.record.reason);
        assert.ok(first.response);
        assert.equal(first.response.exchange.aiMoveId, null);
        assert.equal(first.response.exchange.aiSelection.moveId, null);
        assert.equal(first.response.exchange.actions.length, 1);
        assert.deepEqual(first.response.exchange.actions.map((a) => [a.actorId, a.moveId, a.kind]),
            [['player', '90.70', 'battle-movement']]);
        assert.equal(first.response.exchange.skipped.length, 1);
        assert.equal(first.response.exchange.skipped[0].actorId, `ai:${creature.id}`);
        assert.equal(first.response.exchange.skipped[0].moveId, null);
        assert.equal(first.response.exchange.skipped[0].noAction, true);
        assert.deepEqual(first.response.exchange.skipped[0].conditions, [25, 144]);
        assert.equal(first.response.endDmTurn.hours, 0.01);
        assert.equal(first.response.endDmTurn.turnsAfter, before.turns + 1);
        assert.equal(first.response.endDmTurn.roundsAfter, before.battle.roundsResolved + 1);
        w = (await state(page)).world;
        assert.equal(w.turns, before.turns + 1);
        assert.ok(Math.abs(hoursOf(w.date) - hoursOf(before.date) - 0.01) < 1e-6);
        assert.equal(w.battle.roundsResolved, before.battle.roundsResolved + 1);
        assert.equal(w.battleRoundLog.length, before.battleRoundLog.length + 1);
        assert.equal(w.battleRoundLog.at(-1).aiMoveId, null);
        assert.equal(w.battleRoundLog.at(-1).actions ?? w.battleRoundLog.at(-1).aiMoveId, null);
        const aiAfterFirst = w.creatures.find((c) => c.id === creature.id);
        assert.deepEqual(aiAfterFirst.conditions,
            [25, 144, 103, 104, 105, 102, 63, 173, 177, 181, 861],
            'EndDMTurn UpdateStatus adds default status pointers plus load 102 for equipped fixture AI');
        assert.equal(aiAfterFirst.wounds.version, 1);
        assert.ok(aiAfterFirst.wounds.slots.every((x) => x.cut === 0 && x.blunt === 0));
        assert.ok(Math.abs(aiAfterFirst.sleepDebt - aiBefore.sleepDebt - 0.01) < 1e-6,
            'no-action AI only accrues EndDMTurn hour, not fabricated action fatigue');
        assert.equal(w.wounds.some((x) => x.cut > 0 || x.blunt > 0), before.wounds.some((x) => x.cut > 0 || x.blunt > 0));
        assert.deepEqual(w.inventory.items.map((i) => [i.uid, i.defId, i.equipped, i.contents.length]),
            before.inventory.items.map((i) => [i.uid, i.defId, i.equipped, i.contents.length]));
        assert.equal(w.inventory.items.find((i) => i.uid === 1).durability <
            before.inventory.items.find((i) => i.uid === 1).durability, true, 'EndDMTurn time degradation only');

        const second = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(second.record.status, 'committed', second.record.reason);
        assert.equal(second.response.exchange.aiMoveId, null);
        assert.equal(second.response.endDmTurn.aiConditionUpdate.removed.includes(144), true);
        w = (await state(page)).world;
        assert.equal(w.turns, before.turns + 2);
        assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(144), false);
        assert.equal(w.creatures.find((c) => c.id === creature.id).conditionStartMs[144], undefined);

        const third = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(third.record.status, 'committed', third.record.reason);
        assert.ok(third.response.exchange.aiMoveId);
        assert.equal(third.response.exchange.actions.length, 2);
        assert.ok(third.response.exchange.actions.some((a) => a.actorId === `ai:${creature.id}`));
        assert.equal(third.response.exchange.skipped ?? null, null);
        w = (await state(page)).world;
        assert.equal(w.turns, before.turns + 3);
        assert.equal(w.battle.roundsResolved, before.battle.roundsResolved + 3);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R4-01 both sides restricted can wait, failed no-action retries do not double-consume resources', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupBattleFixture(env, page, { aiConditions: [25, 144] });
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(144));
        let w = (await state(page)).world;
        const before = worldCheckpoint(w);
        const beforeSleep = w.player.sleepDebt;
        const beforeAiSleep = w.creatures.find((c) => c.conditions.includes(144)).sleepDebt;
        await page.evaluate(() => localStorage.setItem('nsSGv1', JSON.stringify({ objSG: { marker: 'r4-01' } })));
        const saveRaw = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate((f) =>
                window.__neoPort.debugCombatTransactionResponse('90.70', undefined, { fault: f }), fault);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.ok(failed.record.rngDraws > 0, fault);
            assert.equal(failed.response, null, fault);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before, `${fault} restores world`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveRaw, `${fault} keeps save bytes`);
        }
        const first = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(first.record.status, 'committed', first.record.reason);
        assert.equal(first.response.exchange.actions.length, 1);
        assert.equal(first.response.exchange.skipped.length, 1);
        assert.equal(first.response.exchange.skipped[0].noAction, true);
        w = (await state(page)).world;
        assert.equal(w.turns, before.turns + 1);
        assert.ok(Math.abs(hoursOf(w.date) - hoursOf(before.date) - 0.01) < 1e-6);
        assert.equal(w.state.activeConditionIds.includes(144), true);
        assert.equal(w.creatures.find((c) => c.conditions.includes(144)).conditions.includes(144), true);
        assert.ok(Math.abs(w.player.sleepDebt - beforeSleep - 0.01) < 1e-6, 'wait + one EndDMTurn applied once');
        const aiNow = w.creatures.find((c) => c.conditions.includes(144));
        assert.ok(Math.abs(aiNow.sleepDebt - beforeAiSleep - 0.01) < 1e-6, 'AI no-action fatigue applied once');

        const second = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(second.record.status, 'committed', second.record.reason);
        assert.equal(second.response.exchange.skipped[0].noAction, true);
        w = (await state(page)).world;
        assert.equal(w.turns, before.turns + 2);
        assert.equal(w.state.activeConditionIds.includes(144), false);
        assert.equal(w.creatures.find((c) => c.id === aiNow.id).conditions.includes(144), false);
        const third = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(third.record.status, 'committed', third.record.reason);
        assert.ok(third.response.exchange.aiMoveId);
        w = (await state(page)).world;
        assert.equal(w.turns, before.turns + 3);
        assert.equal(w.battleRoundLog.length, before.battleRoundLog.length + 3);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R4-01 invalid configuration, missing actor and fault injections remain refused or rolled back', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleFixture(env, page, { aiConditions: [25, 144] });
        const before = worldCheckpoint((await state(page)).world);
        const disabled = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAISelection(id, r, { overrides: { disableAllMoves: true } }),
        [creature.id, rolls()]);
        assert.equal(disabled.record.status, 'refused');
        assert.equal(disabled.record.rngDraws, 0);
        assert.equal(disabled.selection, null);
        assert.match(disabled.record.reason, /全部 BattleMove 不可用/);
        assert.deepEqual(worldCheckpoint((await state(page)).world), before);

        const missing = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAISelection(9999, r), rolls());
        assert.equal(missing.record.status, 'refused');
        assert.equal(missing.record.rngDraws, 0);
        assert.match(missing.record.reason, /目标 AI 不存在/);
        assert.deepEqual(worldCheckpoint((await state(page)).world), before);

        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([id, r, f]) =>
                window.__neoPort.debugCombatTransactionAISelection(id, r, { fault: f }),
            [creature.id, rolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.selection, null, fault);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before, `${fault} restores world`);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattleFixture(env, page, {
                aiConditions: [25, 144], skipEquipment: true,
            });
            const before = worldCheckpoint((await state(page)).world);
            const refused = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAISelection(id, r),
            [creature.id, rolls()]);
            assert.equal(refused.record.status, 'refused');
            assert.equal(refused.record.rngDraws, 0);
            assert.match(refused.record.reason, /尚未可靠实例化/);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
