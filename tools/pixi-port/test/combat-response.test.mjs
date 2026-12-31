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

async function setupExchange(page, opts = {}) {
    let w = await openWorld(page);
    await page.evaluate((ids) => {
        for (const id of [25, ...ids]) window.__neoPort.debugWorldAddCondition(id);
    }, opts.playerConditions ?? []);
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) =>
        window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    assert.ok(creature);
    await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p),
        [creature.id, { conditions: [25, 50, 60, 149, 151, 498, 157], asleep: false }]);
    const eq = await page.evaluate(([id, r]) =>
        window.__neoPort.debugCombatTransactionAIEquipment(id, r), [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    assert.equal(eq.equipment.equippedAttackMode.modeId, 7);
    const created = await page.evaluate(() =>
        window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    if (opts.range != null) {
        assert.equal(await page.evaluate(([id, r]) =>
            window.__neoPort.debugBattleSetRange(id, r), [creature.id, opts.range]), true);
    }
    if (opts.leaders !== false) {
        const [playerLeader, aiLeader] = opts.leaders ?? [0.9, 0.5];
        assert.equal(await page.evaluate(([pl, al]) =>
            window.__neoPort.debugBattleSetLeader(pl, al), [playerLeader, aiLeader]), true);
    }
    return { creature, world: (await state(page)).world };
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, battleLastAISelection: w.battleLastAISelection,
    battleLastExchangeOrder: w.battleLastExchangeOrder, battleLastResponse: w.battleLastResponse,
    battleRoundLog: w.battleRoundLog, combatEncounterQueue: w.combatEncounterQueue,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages,
    playerFactionRep: w.playerFactionRep,
});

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

test('real battle panel selection and confirm commits response exchange + EndDMTurn without preview RNG/state changes', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupExchange(page, { playerConditions: [143], range: 1, leaders: [0.9, 0.5] });
        let w = (await state(page)).world;
        const txBefore = w.battleDebug.transactionCount;
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.match(w.battlePanel.text, /战斗入口（只读；未结算）/);
        assert.match(w.battlePanel.text, /战斗响应：/);
        assert.match(w.battlePanel.text, /距离 1；掩体/);
        assert.match(w.battlePanel.text, /可用动作：/);
        assert.match(w.battlePanel.text, /阻断：/);
        assert.equal(w.battlePanel.selectedMoveId, null);
        assert.ok(w.battlePanel.buttons.some((b) => b.key === 'move:90.107' && b.enabled));
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, false);

        const beforePreview = checkpoint(w);
        await page.evaluate(() => {
            window.__randCalls = 0;
            window.__origRandom2 = Math.random;
            Math.random = () => { window.__randCalls += 1; return window.__origRandom2(); };
        });
        await clickBattlePanelButton(page, 'move:90.107');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.107');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.match(w.battlePanel.text, /已选动作 90\.107/);
        assert.match(w.battlePanel.text, /检查\[/);
        assert.equal(await page.evaluate(() => window.__randCalls), 0, 'panel selection/preview consumes no RNG');
        assert.deepEqual(checkpoint(w), beforePreview, 'panel preview changes no world state');
        assert.equal(w.battleDebug.transactionCount, txBefore);

        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), highRolls());
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.transactionCount, txBefore + 1);
        const rec = w.battleDebug.lastTransaction;
        assert.equal(rec.kind, 'battle-response');
        assert.equal(rec.status, 'committed', rec.reason);
        assert.equal(rec.applied, true);
        assert.ok(rec.rngDraws > 0);
        assert.equal(rec.rngCommitted, rec.rngDraws);
        assert.ok(w.battleLastResponse);
        const resp = w.battleLastResponse;
        assert.equal(resp.moveId, '90.107');
        assert.deepEqual(resp.encounter, { id: 236, type: 2, name: '战斗' });
        assert.equal(resp.appendedEncounterId, 236);
        assert.deepEqual(resp.encounterApplied, { id: 236, type: 2, name: '战斗' });
        assert.deepEqual(resp.combatEncounterQueueAfter, []);
        assert.equal(resp.exchange.playerMoveId, '90.107');
        assert.equal(resp.exchange.aiMoveId, '90.33');
        assert.equal(resp.exchange.actions.length, 2);
        assert.equal(resp.endDmTurn.hours, 0.01);
        assert.equal(resp.draws, resp.exchangeDraws + resp.endTurnDraws);
        assert.equal(resp.rolls.length, resp.draws);
        assert.equal(resp.battleClosed, false);
        assert.equal(w.battleRoundLog.length, 1);
        const round = w.battleRoundLog[0];
        assert.equal(round.round, 1);
        assert.equal(round.moveId, '90.107');
        assert.equal(round.aiMoveId, '90.33');
        assert.equal(round.draws, resp.draws);
        assert.equal(round.encounterId, 236);
        assert.equal(round.battleClosed, false);
        assert.equal(round.turnsBefore, 0);
        assert.equal(round.turnsAfter, 1);
        assert.equal(round.roundsBefore, 0);
        assert.equal(round.roundsAfter, 1);
        assert.ok(w.battle);
        assert.equal(w.battle.roundsResolved, 1);
        assert.equal(w.turns, 1);
        assert.notDeepEqual(w.date, beforePreview.date);
        assert.equal(w.battlePanel.open, true);
        assert.match(w.battlePanel.text, /最近响应 90\.107：遭遇 236→236；应用236；EndDMTurn 0\.01h/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('battle response unavailable move and apply/validate faults keep panel, battle and world snapshot consistent', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupExchange(page, { playerConditions: [143], range: 1, leaders: [0.9, 0.5] });
        let w = (await state(page)).world;
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        assert.ok(w.battlePanel.buttons.some((b) => b.key === 'move:90.41' && !b.enabled));
        const before = checkpoint(w);
        const txBefore = w.battleDebug.transactionCount;
        const seqBefore = w.battleDebug.lastTransaction?.sequence ?? 0;
        await clickBattlePanelButton(page, 'move:90.41');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, null, 'unavailable move is not selectable');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, false);
        assert.equal(w.battleDebug.transactionCount, txBefore);
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.transactionCount, txBefore, 'disabled confirm creates no transaction');
        assert.equal(w.battleDebug.lastTransaction?.sequence ?? 0, seqBefore);
        assert.equal(w.battlePanel.selectedMoveId, null);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, false);
        assert.deepEqual(checkpoint(w), before, 'disabled confirm keeps world/battle snapshot');

        const refusedResult = await page.evaluate(() =>
            window.__neoPort.debugCombatTransactionResponse('90.41', undefined));
        const refused = refusedResult.record;
        assert.equal(refused.kind, 'battle-response');
        assert.equal(refused.status, 'refused');
        assert.equal(refused.applied, false);
        assert.equal(refused.rngDraws, 0);
        assert.equal(refused.rngCursor, 0);
        assert.equal(refused.stateUnchanged, true);
        assert.match(refused.reason, /玩家行动不可用/);
        assert.equal(refusedResult.response, null);
        w = (await state(page)).world;
        assert.equal(w.battleLastResponse, null);
        assert.equal(w.battleRoundLog.length, 0);
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.battlePanel.selectedMoveId, null);
        assert.match(w.battlePanel.text, /最近事务阻断\/回滚：refused/);
        assert.deepEqual(checkpoint(w), before, 'refused response keeps world/battle/panel snapshot');

        await clickBattlePanelButton(page, 'move:90.107');
        const beforeFault = checkpoint((await state(page)).world);
        const rolls = highRolls();
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) =>
                window.__neoPort.debugCombatTransactionResponse('90.107', r, { fault: f }), [rolls, fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.ok(failed.record.rngDraws > 0, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.response, null, fault);
            const after = (await state(page)).world;
            assert.deepEqual(checkpoint(after), beforeFault, fault + ' restores full snapshot/messages/round log');
            assert.equal(after.battlePanel.open, true);
            assert.match(after.battlePanel.text, /最近事务阻断\/回滚：rolled-back/);
        }

        const itemsRefused = await page.evaluate(() =>
            window.__neoPort.debugCombatTransactionResponse('90.107', [], { items: [{}] }));
        assert.equal(itemsRefused.record.status, 'refused');
        assert.match(itemsRefused.record.reason, /复杂战斗响应物品/);
        assert.equal(itemsRefused.record.rngDraws, 0);
        assert.equal(itemsRefused.record.stateUnchanged, true);
        assert.deepEqual(checkpoint((await state(page)).world), beforeFault);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('90.104 response closes battle, appends empty encounter and still advances EndDMTurn 0.01h', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupExchange(page, { playerConditions: [151], range: 0, leaders: [0.5, 0.9] });
        const res = await page.evaluate((r) =>
            window.__neoPort.debugCombatTransactionResponse('90.104', r), highRolls());
        assert.equal(res.record.kind, 'battle-response');
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.ok(res.response);
        const resp = res.response;
        assert.equal(resp.moveId, '90.104');
        assert.deepEqual(resp.encounter, { id: 0, type: 0, name: '' });
        assert.equal(resp.appendedEncounterId, 0);
        assert.equal(resp.encounterApplied, null);
        assert.equal(resp.battleClosed, true);
        assert.equal(resp.exchange.removalQueue.battleClosed, true);
        assert.equal(resp.endDmTurn.hours, 0.01);
        assert.equal(resp.endDmTurn.roundsBefore, null);
        assert.equal(resp.endDmTurn.roundsAfter, null);
        assert.equal(resp.endDmTurn.turnsAfter, 1);
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.turns, 1);
        assert.equal(w.battleRoundLog.length, 1);
        assert.equal(w.battleRoundLog[0].battleClosed, true);
        assert.equal(w.battleRoundLog[0].roundsAfter, null);
        assert.deepEqual(w.battleLastResponse, resp);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
