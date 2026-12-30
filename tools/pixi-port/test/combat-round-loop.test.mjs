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

function lcgSequence(seed, length = 400) {
    let s = (seed * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    });
}
const roundRolls = (seed) => lcgSequence(seed).map((v) => 0.9 + 0.09 * v);

async function setupRoundBattle(page) {
    let w = await openWorld(page);
    await page.evaluate(() => {
        for (const id of [25, 143, 390, 561]) window.__neoPort.debugWorldAddCondition(id);
    });
    const rifleUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1')))[0];
    assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), rifleUid)).ok);
    const ammoUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
    assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammoUid, rifleUid])).ok);
    for (let i = 0; i < 5; i++) {
        w = (await state(page)).world;
        if (w.player.attackMode.id === 2) break;
        await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
    }
    w = (await state(page)).world;
    assert.equal(w.player.attackMode.id, 2);
    assert.equal(w.player.attackMode.chargesLeft, 1);
    const rifleDurability = w.inventory.items.find((i) => i.uid === rifleUid).durability;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
        [creature.id, [25, 50, 60, 149, 151, 498, 157, 858]]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 2]), true);
    assert.equal(await page.evaluate(([pl, al]) => window.__neoPort.debugBattleSetLeader(pl, al), [0.9, 0.5]), true);
    return { creature, rifleUid, rifleDurability, world: (await state(page)).world };
}

async function reloadRifle(page, rifleUid) {
    const ammo = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
    const moved = await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammo, rifleUid]);
    assert.ok(moved.ok, 'reload ammo into rifle');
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
    playerFactionRep: w.playerFactionRep, unsupported: w.unsupported,
});

async function runThreeRounds(page, seed, rifleUid) {
    const rolls = roundRolls(seed);
    const results = [];
    for (const [idx, move] of ['90.41', '90.88', '90.41'].entries()) {
        if (idx === 2) await reloadRifle(page, rifleUid);
        const res = await page.evaluate(([m, r]) => window.__neoPort.debugCombatTransactionResponse(m, r), [move, rolls]);
        results.push(res);
        assert.equal(res.record.status, 'committed', `seed ${seed} round ${idx + 1} ${move}: ${res.record.reason}`);
        assert.ok(res.response);
    }
    return results;
}

test('ten fixed seeds complete a three-round non-lethal loop with AI movement/attack, player shots, wounds, conditions, ammo, durability, fatigue and round log', async () => {
    const summaries = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature, rifleUid, rifleDurability } = await setupRoundBattle(page);
            const results = await runThreeRounds(page, seed, rifleUid);
            const w = (await state(page)).world;
            assert.equal(w.battleRoundLog.length, 3);
            assert.equal(w.battle.roundsResolved, 3);
            assert.equal(w.turns, 3);
            assert.equal(w.combatEncounterQueue.length, 0);
            assert.equal(w.battleRoundLog[0].aiMoveId, '90.28');
            assert.equal(w.battleRoundLog[1].aiMoveId, '90.33');
            assert.equal(w.battleRoundLog[2].aiMoveId, '90.28');
            assert.equal(w.battleRoundLog[0].firstActorId, `ai:${creature.id}`);
            assert.equal(w.battleRoundLog[1].firstActorId, 'player');
            assert.equal(w.battleRoundLog[2].firstActorId, `ai:${creature.id}`);
            assert.deepEqual(w.battleRoundLog.map((r) => r.turnsAfter), [1, 2, 3]);
            assert.deepEqual(w.battleRoundLog.map((r) => r.roundsAfter), [1, 2, 3]);
            assert.equal(w.battleRoundLog.reduce((sum, r) => sum + r.draws, 0),
                results.reduce((sum, r) => sum + r.response.draws, 0));
            assert.ok(w.battleRoundLog.every((r) => r.draws === r.exchangeDraws + r.endTurnDraws && r.draws > 0));
            assert.equal(w.battleRoundLog[0].aiWounds, 0);
            assert.equal(w.battleRoundLog[2].aiWounds, 1, 'final shot wounds the AI');
            assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(145), true);
            assert.equal(w.player.attackMode.chargesLeft, 0);
            const rifle = w.inventory.items.find((i) => i.uid === rifleUid);
            assert.ok(rifle.durability < rifleDurability, 'rifle durability degraded by shots');
            const p1 = results[0].response.exchange.actions.find((a) => a.actorId === 'player');
            const p3 = results[2].response.exchange.actions.find((a) => a.actorId === 'player');
            assert.equal(p1.exchange.success, false, 'first shot misses');
            assert.equal(p1.exchange.attack, null);
            assert.deepEqual(p1.exchange.pairConditions.map((p) => p.id), [156, 423, 491, 491]);
            assert.equal(p1.exchange.discharge.chargesRemoved.length, 1);
            assert.equal(p3.exchange.success, true, 'final shot hits');
            assert.ok(p3.exchange.attack.wound);
            assert.equal(p3.exchange.discharge.chargesRemoved.length, 1);
            const ai = w.creatures.find((c) => c.id === creature.id);
            const playerActor = w.battle.combatants.find((a) => a.id === 'player');
            const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
            assert.deepEqual(aiActor.conditions, ai.conditions);
            assert.equal(aiActor.asleep, ai.asleep);
            assert.ok(playerActor.conditions.length > 0);
            assert.ok(w.player.sleepDebt > 0);
            assert.ok(ai.sleepDebt > 0);
            const tx = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
            assert.equal(tx.filter((r) => r.kind === 'battle-response' && r.status === 'committed').length, 3);
            assert.equal(tx.filter((r) => ['battle-exchange', 'battle-movement', 'battle-attack', 'battle-ai-attack', 'battle-turn'].includes(r.kind)).length, 0,
                'nested response actions leave no duplicate transaction records');
            summaries.push({ seed, draws: w.battleRoundLog.reduce((s, r) => s + r.draws, 0),
                date: w.date, turns: w.turns, aiWounds: w.battleRoundLog[2].aiWounds,
                rifleDurability: rifle.durability });
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    assert.equal(summaries.length, 10);
    assert.equal(new Set(summaries.map((s) => s.seed)).size, 10);
});

test('two pages with the same fixed seed finish the multi-round script in identical world state', async () => {
    const sameSeedInit = () => {
        let s = 0x12345678;
        Math.random = () => {
            s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
            return s / 4294967296;
        };
    };
    const run = async () => {
        const { page, context, pageErrors } = await newPage(env, sameSeedInit);
        try {
            const { creature, rifleUid } = await setupRoundBattle(page);
            const results = await runThreeRounds(page, 42, rifleUid);
            const w = (await state(page)).world;
            assert.deepEqual(pageErrors, []);
            return { checkpoint: checkpoint(w), draws: results.map((r) => r.response.draws),
                rolls: results.map((r) => r.response.rolls), creatureId: creature.id };
        } finally { await context.close(); }
    };
    const [a, b] = await Promise.all([run(), run()]);
    assert.deepEqual(a.draws, b.draws);
    assert.deepEqual(a.rolls, b.rolls);
    assert.deepEqual(a.checkpoint, b.checkpoint, 'same seed produces identical final state across pages');
});

test('each multi-round step fault rolls back, ammo shortage and unknown conditions block atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, rifleUid } = await setupRoundBattle(page);
        const rolls = roundRolls(42);
        const r1 = await page.evaluate(([m, r]) => window.__neoPort.debugCombatTransactionResponse(m, r), ['90.41', rolls]);
        assert.equal(r1.record.status, 'committed', r1.record.reason);
        let w = (await state(page)).world;
        const beforeRound2 = checkpoint(w);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) => window.__neoPort.debugCombatTransactionResponse('90.88', r, { fault: f }), [rolls, fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.ok(failed.record.rngDraws > 0, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.response, null, fault);
            const after = (await state(page)).world;
            assert.deepEqual(checkpoint(after), beforeRound2, fault + ' restores full snapshot/RNG/round log');
            assert.equal(after.battleRoundLog.length, 1);
        }
        const r2 = await page.evaluate(([m, r]) => window.__neoPort.debugCombatTransactionResponse(m, r), ['90.88', rolls]);
        assert.equal(r2.record.status, 'committed', r2.record.reason);
        w = (await state(page)).world;
        assert.equal(w.battleRoundLog.length, 2);
        const beforeShortage = checkpoint(w);
        const shortage = await page.evaluate(([m, r]) => window.__neoPort.debugCombatTransactionResponse(m, r), ['90.41', rolls]);
        assert.equal(shortage.record.status, 'refused');
        assert.match(shortage.record.reason, /charges/);
        assert.equal(shortage.record.rngDraws, 0);
        assert.equal(shortage.record.rngCursor, 0);
        assert.equal(shortage.record.stateUnchanged, true);
        assert.equal(shortage.response, null);
        assert.deepEqual(checkpoint((await state(page)).world), beforeShortage);

        await reloadRifle(page, rifleUid);
        const beforeRound3 = checkpoint((await state(page)).world);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) => window.__neoPort.debugCombatTransactionResponse('90.41', r, { fault: f }), [rolls, fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.deepEqual(checkpoint((await state(page)).world), beforeRound3, fault + ' restores final round');
        }
        const r3 = await page.evaluate(([m, r]) => window.__neoPort.debugCombatTransactionResponse(m, r), ['90.41', rolls]);
        assert.equal(r3.record.status, 'committed', r3.record.reason);
        w = (await state(page)).world;
        assert.equal(w.battleRoundLog.length, 3);

        const aiNow = w.creatures.find((c) => c.id === creature.id);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }), [creature.id, [...aiNow.conditions, 9999]]);
        const beforeUnknown = checkpoint((await state(page)).world);
        const unknown = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionResponse('90.41', r), [rolls]);
        assert.equal(unknown.record.status, 'refused');
        assert.match(unknown.record.reason, /未定义条件 9999/);
        assert.equal(unknown.record.rngDraws, 0);
        assert.equal(unknown.record.stateUnchanged, true);
        assert.deepEqual(checkpoint((await state(page)).world), beforeUnknown);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
