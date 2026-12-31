import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page, seed = 2026) {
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
        if (expected === 2115) await installSeed(page, seed);
    }
    return (await state(page)).world;
}

function lcgSequence(trial, length = 240) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

async function installSeed(page, seed) {
    await page.evaluate((sd) => {
        let v = sd >>> 0;
        window.__seedCalls = 0;
        Math.random = () => {
            window.__seedCalls += 1;
            v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
            return v / 4294967296;
        };
    }, seed);
}

async function setupBattle(page, seed = 2026) {
    let w = await openWorld(page, seed);
    await page.evaluate(() => {
        for (const id of [25, 143]) window.__neoPort.debugWorldAddCondition(id);
    });
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [1, x, y]);
    assert.ok(creature);
    await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, {
        conditions, asleep: false, faction: 1,
    }), [creature.id, [25, 50, 60, 149, 151, 498, 157]]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137 + creature.id)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
        [creature.id, 1]), true);
    const leaders = { player: 0.9, [`ai:${creature.id}`]: 0.5 };
    assert.equal(await page.evaluate((m) => window.__neoPort.debugBattleSetAllLeaders(m), leaders), true);
    return { creature, world: (await state(page)).world };
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, battleLastAIDeath: w.battleLastAIDeath,
    battleLastPlayerDeath: w.battleLastPlayerDeath, battleLastAISelection: w.battleLastAISelection,
    battleLastExchangeOrder: w.battleLastExchangeOrder, battleLastResponse: w.battleLastResponse,
    battleRoundLog: w.battleRoundLog, combatEncounterQueue: w.combatEncounterQueue,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages,
    unsupported: w.unsupported, playerFactionRep: w.playerFactionRep,
});

const dateHours = (d) => ((d.day * 24 + d.hour) + d.month * 31 * 24 + d.year * 372 * 24);

async function clickButton(page, w, key) {
    const b = w.buttons[key];
    assert.ok(b, `button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function clickBattlePanelButton(page, key) {
    const w = (await state(page)).world;
    const b = w.battlePanel.buttons.find((v) => v.key === key);
    assert.ok(b, `battle panel button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

test('real click confirm without injected rolls uses production RNG, advances 0.01h and consumes RNG only on confirm', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        await installSeed(page, 4242);
        let w = (await state(page)).world;
        const before = checkpoint(w);
        const txBefore = w.battleDebug.transactionCount;
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.equal(await page.evaluate(() => window.__seedCalls), 0, 'opening panel consumes no RNG');
        assert.deepEqual(checkpoint(w), before);
        await clickBattlePanelButton(page, `target:${creature.id}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, creature.id);
        assert.equal(await page.evaluate(() => window.__seedCalls), 0, 'target switch consumes no RNG');
        assert.deepEqual(checkpoint(w), before);
        await clickBattlePanelButton(page, 'move:90.107');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.107');
        assert.equal(await page.evaluate(() => window.__seedCalls), 0, 'preview/selection consumes no RNG');
        assert.deepEqual(checkpoint(w), before);
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        const rec = w.battleDebug.lastTransaction;
        assert.equal(rec.kind, 'battle-response');
        assert.equal(rec.status, 'committed', rec.reason);
        assert.ok(rec.rngDraws > 0);
        assert.equal(rec.rngCommitted, rec.rngDraws);
        assert.equal(rec.rngCursor, rec.rngDraws);
        assert.equal(w.battleDebug.transactionCount, txBefore + 1);
        const calls = await page.evaluate(() => window.__seedCalls);
        assert.equal(calls, rec.rngDraws, 'production source draws match committed draw count');
        assert.equal(w.turns, before.turns + 1);
        assert.ok(Math.abs(dateHours(w.date) - dateHours(before.date) - 0.01) < 1e-6);
        assert.equal(w.battleRoundLog.length, before.battleRoundLog.length + 1);
        const round = w.battleRoundLog[w.battleRoundLog.length - 1];
        assert.equal(round.draws, rec.rngDraws);
        assert.equal(round.endTurnDraws > 0, true);
        assert.equal(round.dateAfter.hour, w.date.hour);
        assert.equal(w.battleLastResponse.draws, rec.rngDraws);
        assert.equal(w.battleLastResponse.rolls.length, rec.rngDraws);
        assert.equal(w.battleLastResponse.endDmTurn.hours, 0.01);
        assert.equal(w.battleLastResponse.endDmTurn.turnsAfter, w.turns);
        assert.match(w.battlePanel.text, /最近响应 90\.107：遭遇 236→236；应用236；EndDMTurn 0\.01h/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('explicit short roll sequence throws strict exhaustion and rolls back without hidden 0.5 fallback', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupBattle(page);
        const before = checkpoint((await state(page)).world);
        const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.107', [0.9]));
        assert.equal(res.record.status, 'rolled-back');
        assert.match(res.record.reason, /测试随机序列耗尽: 需要第 \d+ 个抽签，仅提供 1 个/);
        assert.equal(res.record.applied, false);
        assert.equal(res.record.rngCommitted, 0);
        assert.equal(res.record.rngCursor, 0);
        assert.equal(res.record.stateUnchanged, true);
        assert.ok(res.record.rngDraws >= 1);
        assert.equal(res.response, null);
        const after = (await state(page)).world;
        assert.deepEqual(checkpoint(after), before, 'exhaustion restores full world/battle/messages/RNG');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('fixed-seed second-action and EndDMTurn failures roll back and retry matches direct success including next draw', async () => {
    for (const fault of ['second-action-fail', 'end-turn-fail']) {
        const first = await newPage(env);
        const control = await newPage(env);
        try {
            await setupBattle(first.page);
            await setupBattle(control.page);
            const beforeFirst = checkpoint((await state(first.page)).world);
            const beforeControl = checkpoint((await state(control.page)).world);
            assert.deepEqual(beforeFirst, beforeControl, 'identical fixture/seed start');

            await installSeed(first.page, 9001);
            await installSeed(control.page, 9001);

            const failed = await first.page.evaluate((f) =>
                window.__neoPort.debugCombatTransactionResponse('90.107', undefined, { fault: f }), fault);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.ok(failed.record.rngDraws > 0, fault);
            assert.equal(failed.response, null, fault);
            const afterFailure = checkpoint((await state(first.page)).world);
            assert.deepEqual(afterFailure, beforeFirst, `${fault} restores state before retry`);
            const callsAfterFailure = await first.page.evaluate(() => window.__seedCalls);
            assert.ok(callsAfterFailure > 0, 'failed attempt drew from source into replay tape');

            const retried = await first.page.evaluate(() =>
                window.__neoPort.debugCombatTransactionResponse('90.107', undefined, {}));
            assert.equal(retried.record.status, 'committed', `${fault} retry commits: ${retried.record.reason}`);
            assert.equal(retried.record.rngCommitted, retried.record.rngDraws, fault);
            const direct = await control.page.evaluate(() =>
                window.__neoPort.debugCombatTransactionResponse('90.107', undefined, {}));
            assert.equal(direct.record.status, 'committed', direct.record.reason);

            const retryState = checkpoint((await state(first.page)).world);
            const directState = checkpoint((await state(control.page)).world);
            assert.deepEqual(retryState, directState, `${fault} retry equals direct success state`);
            assert.equal(retryState.turns, beforeFirst.turns + 1);
            assert.ok(Math.abs(dateHours(retryState.date) - dateHours(beforeFirst.date) - 0.01) < 1e-6);
            assert.equal(retryState.battleRoundLog[retryState.battleRoundLog.length - 1].draws,
                retried.record.rngDraws);

            const callsRetry = await first.page.evaluate(() => window.__seedCalls);
            const callsDirect = await control.page.evaluate(() => window.__seedCalls);
            assert.equal(callsRetry, callsDirect, `${fault} retry reuses tape without extra source draws`);
            const nextRetry = await first.page.evaluate(() => Math.random());
            const nextDirect = await control.page.evaluate(() => Math.random());
            assert.equal(nextRetry, nextDirect, `${fault} next random draw matches control`);
            assert.deepEqual(first.pageErrors, []);
            assert.deepEqual(control.pageErrors, []);
        } finally {
            await first.context.close();
            await control.context.close();
        }
    }
});
