import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { clickBattlePanelButton, openWorldSeeded } from './r3-helpers.mjs';
import { prepareSeed9Battle, clickMoveConfirm, worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function prepareSeed9AtRound3(page) {
    const { main } = await prepareSeed9Battle(env, page);
    for (const id of ['90.70', '90.32', '90.34']) {
        const w = await clickMoveConfirm(page, id);
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', `${id}: ${w.battleDebug.lastTransaction.reason}`);
    }
    const w = (await state(page)).world;
    assert.equal(w.turns, 3);
    return { main, world: w };
}

async function clickRetreatAndWait(page) {
    const before = (await state(page)).world;
    const prevSeq = before.battleDebug.lastTransaction?.sequence ?? 0;
    await clickBattlePanelButton(page, 'move:90.50');
    await clickBattlePanelButton(page, 'confirm');
    await page.waitForFunction((prev) => {
        const st = window.__neoPort.getState();
        if (!st.world) return true;
        return (st.world.battleDebug.lastTransaction?.sequence ?? 0) > prev;
    }, prevSeq, { timeout: 3000 });
    return (await state(page)).world;
}

async function runClockScenario(offset, faults, { immediate = false, loadClock = false } = {}) {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { main } = await prepareSeed9AtRound3(page);
        assert.deepEqual(await page.evaluate((off) => {
            window.__neoPort.debugSetMonotonicNowForTest(100000);
            window.__neoPort.debugSetMonotonicNowForTest(100000 + off);
            return window.__neoPort.debugTensionClockState();
        }, offset), { nowMs: 100000 + offset, lastTensionMs: 100000, elapsedMs: offset });
        const before = worldCheckpoint((await state(page)).world);
        await page.evaluate(() => localStorage.setItem('nsSGv1', JSON.stringify({ objSG: { marker: 'r6-03-before-retreat' } })));
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const callsBefore = await page.evaluate(() => window.__seedCalls);
        const failures = [];
        for (const fault of faults) {
            const failed = await page.evaluate((f) =>
                window.__neoPort.debugCombatTransactionResponse('90.50', undefined, { fault: f }), fault);
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.ok(failed.record.rngDraws > 0, fault);
            assert.equal(failed.response, null, fault);
            assert.match(failed.record.reason, /审计校验失败/, fault);
            failures.push({ fault, draws: failed.record.rngDraws, reason: failed.record.reason });
            const afterFailure = (await state(page)).world;
            assert.deepEqual(worldCheckpoint(afterFailure), before, `${fault}: restores pre-retreat world`);
            assert.equal(afterFailure.creatures.length, 1, `${fault}: generated creature rolled back`);
            assert.equal(afterFailure.creatures[0].id, main.id, fault);
            assert.deepEqual(afterFailure.player.hex, { x: 20, y: 161 }, fault);
            assert.equal(afterFailure.battle.roundsResolved, 3, fault);
            const clock = await page.evaluate(() => window.__neoPort.debugTensionClockState());
            assert.deepEqual(clock, { nowMs: 100000 + offset, lastTensionMs: 100000, elapsedMs: offset }, fault);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore, `${fault}: save bytes untouched`);
        }
        const callsAfterFail = await page.evaluate(() => window.__seedCalls);
        if (faults.length) assert.ok(callsAfterFail > callsBefore, 'fault attempts consumed production draws before rollback');
        const w = await clickRetreatAndWait(page);
        assert.ok(w, 'retreat response keeps world');
        const tx = w.battleDebug.lastTransaction;
        assert.equal(tx.status, 'committed', tx.reason);
        const expectedCreatures = offset > 60000 ? 2 : 1;
        const expectedDraws = offset > 60000 ? 62 : 41;
        assert.equal(tx.rngDraws, expectedDraws);
        assert.deepEqual(w.player.hex, { x: 21, y: 162 });
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.turns, 4);
        assert.ok(w.state.activeConditionIds.includes(376));
        assert.deepEqual(w.pendingEncounters, []);
        assert.deepEqual(w.consumedTriggers, before.consumedTriggers);
        assert.equal(w.remainingTriggerCount, before.remainingTriggerCount);
        assert.equal(w.creatures.length, expectedCreatures);
        const oldAi = w.creatures.find((c) => c.id === main.id);
        assert.ok(oldAi);
        assert.deepEqual([oldAi.col, oldAi.row], [20, 161]);
        assert.ok(oldAi.conditions.includes(98));
        assert.ok(oldAi.conditions.includes(376));
        if (offset > 60000) {
            const spawned = w.creatures.find((c) => c.id !== main.id);
            assert.ok(spawned);
            assert.equal(spawned.id, 2);
            assert.equal(spawned.templateId, 26);
            assert.deepEqual([spawned.col, spawned.row], [21, 160]);
            assert.deepEqual(w.battleLastMovement.exitBattle.landingEncounter, {
                contactFailure: false, battleCreated: false, encounterId: 0,
                blockedKind: null, battleActorIds: [],
            });
        }
        const clockAfter = await page.evaluate(() => window.__neoPort.debugTensionClockState());
        assert.deepEqual(clockAfter, offset > 60000
            ? { nowMs: 100000 + offset, lastTensionMs: 100000 + offset, elapsedMs: 0 }
            : { nowMs: 100000 + offset, lastTensionMs: 100000, elapsedMs: offset });
        const callsAfterRetreat = await page.evaluate(() => window.__seedCalls);
        assert.equal(callsAfterRetreat - callsBefore, expectedDraws, 'production calls match direct transaction draws');
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const snapshot = JSON.stringify(saved.save.payload.snapshot);
        const saveRaw = saved.save.raw;
        assert.equal(Object.hasOwn(saved.save.payload.snapshot, 'lastTensionMs'), false,
            'save snapshot does not persist browser-relative lastTensionMs');
        assert.equal(saveRaw.includes('"lastTensionMs"'), false);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), saveRaw);
        const afterSuccess = worldCheckpoint(w);
        let immediateStep = null;
        if (immediate) {
            assert.equal(await page.evaluate(() => window.__neoPort.debugTeleportPlayerForTest(20, 170)), true);
            await page.evaluate(() => window.__neoPort.debugCreatureStep(Array(64).fill(0.99)));
            const afterStep = (await state(page)).world;
            assert.equal(afterStep.turns, 5);
            assert.equal(afterStep.creatures.length, expectedCreatures, 'immediate recheck does not spawn another tension creature');
            assert.deepEqual(afterStep.creatures.map((c) => [c.id, c.templateId]).sort((a, b) => a[0] - b[0]),
                w.creatures.map((c) => [c.id, c.templateId]).sort((a, b) => a[0] - b[0]));
            const clockAfterStep = await page.evaluate(() => window.__neoPort.debugTensionClockState());
            assert.deepEqual(clockAfterStep, clockAfter);
            immediateStep = worldCheckpoint(afterStep);
        }
        let loadedClock = null;
        if (loadClock) {
            await page.evaluate(() => window.__neoPort.debugSetMonotonicNowForTest(500000));
            const loaded = await page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), saveRaw);
            assert.equal(loaded.record.status, 'committed', loaded.record.reason);
            loadedClock = await page.evaluate(() => window.__neoPort.debugTensionClockState());
            assert.deepEqual(loadedClock, { nowMs: 500000, lastTensionMs: 500000, elapsedMs: 0 },
                'loading restores clock relative to current monotonic time, not persisted old time');
            const wLoaded = (await state(page)).world;
            assert.equal(wLoaded.creatures.length, expectedCreatures);
        }
        assert.deepEqual(pageErrors, []);
        return { failures, afterSuccess, snapshot, saveRaw, immediateStep, clockAfter, loadedClock,
            callsDelta: callsAfterRetreat - callsBefore, draws: tx.rngDraws, expectedCreatures };
    } finally { await context.close(); }
}

test('R6-03 strict >60s boundary: 59999/60000ms do not spawn tension; 60001ms spawns once and updates timer', async () => {
    const before60 = await runClockScenario(59999, []);
    const at60 = await runClockScenario(60000, []);
    const over60 = await runClockScenario(60001, []);
    for (const result of [before60, at60]) {
        assert.equal(result.draws, 41);
        assert.equal(result.expectedCreatures, 1);
        assert.equal(result.failures.length, 0);
        assert.deepEqual(result.clockAfter, { nowMs: result.clockAfter.nowMs, lastTensionMs: 100000, elapsedMs: result.clockAfter.elapsedMs });
    }
    assert.equal(before60.snapshot, at60.snapshot, '59999ms and exactly 60000ms produce the same world');
    assert.equal(over60.draws, 62);
    assert.equal(over60.expectedCreatures, 2);
    assert.equal(over60.failures.length, 0);
});

test('R6-03 long-clock retreat validate-fail once/twice retry matches direct success and immediate recheck', async () => {
    const direct = await runClockScenario(60001, [], { immediate: true, loadClock: true });
    assert.equal(direct.failures.length, 0);
    for (const [label, faults] of [['one', ['validate-fail']], ['two', ['validate-fail', 'validate-fail']]]) {
        const result = await runClockScenario(60001, faults, { immediate: true, loadClock: true });
        assert.equal(result.failures.length, faults.length, label);
        assert.ok(result.failures.every((f) => f.draws === 62 && /审计校验失败/.test(f.reason)), label);
        assert.equal(result.draws, direct.draws, label);
        assert.equal(result.callsDelta, direct.callsDelta, label);
        assert.equal(result.snapshot, direct.snapshot, `${label}: saved snapshot matches direct`);
        assert.equal(result.saveRaw, direct.saveRaw, `${label}: saved raw bytes match direct`);
        assert.deepEqual(result.afterSuccess, direct.afterSuccess, `${label}: world/creatures/ground/inventory/messages/triggers match direct`);
        assert.deepEqual(result.immediateStep, direct.immediateStep, `${label}: immediate recheck matches direct`);
        assert.deepEqual(result.clockAfter, direct.clockAfter, label);
        assert.deepEqual(result.loadedClock, direct.loadedClock, label);
    }
});

test('R6-03 elapsed >60s but createTension returns 0 keeps lastTensionMs unchanged', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        let spawned = 0;
        for (let i = 0; i < 66; i++) {
            if (await page.evaluate(() => window.__neoPort.debugCreatureSpawn(1, 40, 170, []))) spawned++;
        }
        assert.equal(spawned, 66);
        const beforeIds = (await state(page)).world.creatures.map((c) => c.id).sort((a, b) => a - b);
        const clock = await page.evaluate(() => {
            window.__neoPort.debugSetMonotonicNowForTest(100000);
            window.__neoPort.debugSetMonotonicNowForTest(160001);
            return window.__neoPort.debugTensionClockState();
        });
        assert.deepEqual(clock, { nowMs: 160001, lastTensionMs: 100000, elapsedMs: 60001 });
        await page.evaluate(() => window.__neoPort.debugCreatureStep(Array(400).fill(0.99)));
        const w = (await state(page)).world;
        assert.equal(w.turns, 1);
        assert.equal(w.creatures.length, 66, 'no tension creature generated at cap');
        assert.deepEqual(w.creatures.map((c) => c.id).sort((a, b) => a - b), beforeIds);
        const after = await page.evaluate(() => window.__neoPort.debugTensionClockState());
        assert.deepEqual(after, { nowMs: 160001, lastTensionMs: 100000, elapsedMs: 60001 },
            'failed generation does not refresh lastTensionMs');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
