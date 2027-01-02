import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { clickWorldButton, clickBattlePanelButton } from './r3-helpers.mjs';
import { prepareSeed9Battle, clickMoveConfirm, worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const NEXT_PRIORITY = ['90.33', '90.36', '90.34', '90.70', '90.50'];

async function runScenario(fault) {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { main } = await prepareSeed9Battle(env, page);
        await page.evaluate(() => window.__neoPort.debugSetMonotonicNowForTest(performance.now()));
        for (const id of ['90.70', '90.32', '90.34']) {
            const w = await clickMoveConfirm(page, id);
            assert.equal(w.battleDebug.lastTransaction.status, 'committed', `${id}: ${w.battleDebug.lastTransaction.reason}`);
        }
        let w = (await state(page)).world;
        const before = worldCheckpoint(w);
        const callsBefore = await page.evaluate(() => window.__seedCalls);
        await page.evaluate(() => localStorage.setItem('nsSGv1', JSON.stringify({ objSG: { marker: 'r4-04-save-before-retreat' } })));
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const failures = [];
        if (fault) {
            const failed = await page.evaluate((f) =>
                window.__neoPort.debugCombatTransactionResponse('90.50', undefined, { fault: f }), fault);
            failures.push({ fault, status: failed.record.status, reason: failed.record.reason,
                rngDraws: failed.record.rngDraws, rngCommitted: failed.record.rngCommitted, rngCursor: failed.record.rngCursor });
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.ok(failed.record.rngDraws > 0, fault);
            assert.equal(failed.response, null, fault);
            const expected = fault === 'validate-fail' ? /审计校验失败/ :
                fault === 'apply-throw' ? /审计 apply 异常/ : /EndDMTurn apply 异常/;
            assert.match(failed.record.reason, expected, fault);
            const afterFailure = (await state(page)).world;
            assert.deepEqual(worldCheckpoint(afterFailure), before, `${fault} restores old battle/world/messages`);
            assert.equal(afterFailure.battlePanel.open, true, fault);
            assert.equal(afterFailure.battle.combatants.some((a) => a.id === 'ai:1'), true, fault);
            assert.deepEqual(afterFailure.player.hex, { x: 20, y: 161 }, fault);
            assert.equal(afterFailure.turns, 3, fault);
            assert.equal(afterFailure.state.activeConditionIds.includes(376), false, fault);
            assert.deepEqual(afterFailure.battle.combatants.map((a) => a.id).sort().join(','), 'ai:1,player', fault);
            assert.equal(afterFailure.battle.roundsResolved, 3, fault);
            assert.deepEqual(afterFailure.pendingEncounters, [], fault);
            assert.deepEqual(afterFailure.consumedTriggers, before.consumedTriggers, fault);
            assert.equal(afterFailure.remainingTriggerCount, before.remainingTriggerCount, fault);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore, `${fault} preserves save bytes`);
            const callsAfterFailure = await page.evaluate(() => window.__seedCalls);
            assert.ok(callsAfterFailure > callsBefore, `${fault} consumed production draws before rollback`);
            const failedRow = failures[0];
            assert.ok(failedRow.rngDraws > 0);
        }
        await clickBattlePanelButton(page, 'move:90.50');
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        const retreatTx = w.battleDebug.lastTransaction;
        assert.equal(retreatTx.status, 'committed', retreatTx.reason);
        assert.deepEqual(w.player.hex, { x: 21, y: 162 });
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.turns, 4);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        assert.deepEqual(w.pendingEncounters, []);
        assert.deepEqual(w.consumedTriggers, before.consumedTriggers);
        assert.equal(w.remainingTriggerCount, before.remainingTriggerCount);
        const oldAi = w.creatures.find((c) => c.id === main.id);
        assert.ok(oldAi.conditions.includes(98));
        assert.ok(oldAi.conditions.includes(376));
        assert.deepEqual([oldAi.col, oldAi.row], [20, 161]);
        assert.deepEqual(w.battleLastMovement.exitBattle.landingEncounter, {
            contactFailure: false, battleCreated: false, encounterId: 0, blockedKind: null, battleActorIds: [],
        });
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const snapshot = JSON.stringify(saved.save.payload.snapshot);
        const saveRaw = saved.save.raw;
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), saveRaw);
        const callsAfterRetreat = await page.evaluate(() => window.__seedCalls);
        if (w.battlePanel.open) await clickWorldButton(page, 'mainMap');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, false);

        const nextTile = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === 20 && t.row === 161) && !(t.col === w.player.hex.x && t.row === w.player.hex.y) &&
            !w.creatures.some((c) => c.col === t.col && c.row === t.row));
        assert.ok(nextTile, 'next passable non-barter non-old-battle neighbor');
        await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [nextTile]);
        await page.mouse.click(nextTile.screenX + 50, nextTile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.ok(w.battle);
        assert.deepEqual(w.player.hex, { x: nextTile.col, y: nextTile.row });
        const nextInfo = {
            hex: w.player.hex,
            battleIds: w.battle.combatants.map((a) => a.id),
            rounds: w.battle.roundsResolved,
            range: w.battle.pairs.find((p) => p.us === 'player')?.range ?? null,
            cover: w.battle.cover,
            ground: w.battle.ground,
            actors: w.battle.combatants.map((a) => ({
                id: a.id, modeId: a.modeId, modeRange: a.modeRange, equipped: a.equipped,
                conditions: a.conditions, sleepDebt: a.sleepDebt,
            })),
            world: worldCheckpoint(w),
        };
        const enabled = w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:'))
            .map((b) => b.key.slice(5));
        const ordered = [...NEXT_PRIORITY.filter((id) => enabled.includes(id)),
            ...enabled.filter((id) => !NEXT_PRIORITY.includes(id))];
        assert.ok(ordered.length > 0, 'next battle has a legal action');
        let committedMove = null;
        for (const id of ordered) {
            await clickBattlePanelButton(page, `move:${id}`);
            await clickBattlePanelButton(page, 'confirm');
            const st = await state(page);
            assert.ok(st.world, 'next battle first action keeps world');
            const tx = st.world.battleDebug.lastTransaction;
            if (tx.status === 'committed') { committedMove = id; break; }
        }
        assert.ok(committedMove, 'next battle first round committed');
        w = (await state(page)).world;
        const afterInfo = {
            move: committedMove,
            turns: w.turns,
            hex: w.player.hex,
            range: w.battle?.pairs.find((p) => p.us === 'player')?.range ?? null,
            rounds: w.battle?.roundsResolved ?? null,
            world: worldCheckpoint(w),
        };
        const result = {
            snapshot, saveRaw, nextInfo, afterInfo,
            callsBefore, callsAfterRetreat,
            callsAfterNext: await page.evaluate(() => window.__seedCalls),
            failures,
        };
        assert.deepEqual(pageErrors, [], `${fault ?? 'direct'} page errors`);
        return result;
    } finally { await context.close(); }
}

test('R4-04 retreat faults after production draws roll back cleanly and retry matches direct success field by field', async () => {
    const direct = await runScenario(null);
    assert.equal(direct.failures.length, 0);
    for (const fault of ['end-turn-fail', 'apply-throw', 'validate-fail']) {
        const result = await runScenario(fault);
        assert.equal(result.failures.length, 1, fault);
        assert.equal(result.failures[0].status, 'rolled-back', fault);
        assert.ok(result.failures[0].rngDraws > 0, fault);
        assert.equal(result.snapshot, direct.snapshot, `${fault}: saved world snapshot matches direct success`);
        assert.equal(result.saveRaw, direct.saveRaw, `${fault}: saved raw bytes match direct success`);
        assert.deepEqual(result.nextInfo, direct.nextInfo, `${fault}: next battle world/field comparison`);
        assert.deepEqual(result.afterInfo, direct.afterInfo, `${fault}: next battle first round matches`);
        assert.equal(result.callsBefore, direct.callsBefore, `${fault}: pre-retreat random calls`);
        assert.equal(result.callsAfterRetreat, direct.callsAfterRetreat, `${fault}: production cursor after retry`);
        assert.equal(result.callsAfterNext, direct.callsAfterNext, `${fault}: production cursor after next round`);
    }
});
