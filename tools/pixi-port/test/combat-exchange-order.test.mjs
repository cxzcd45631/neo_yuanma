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

const coreCheckpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, battleLastAISelection: w.battleLastAISelection,
    battleLastExchangeOrder: w.battleLastExchangeOrder, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, messages: w.messages,
    playerFactionRep: w.playerFactionRep,
});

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

const runExchange = (page, moveId, rolls, options) => page.evaluate(([m, r, o]) =>
    window.__neoPort.debugCombatTransactionExchange(m, r, o), [moveId, rolls, options ?? {}]);

test('player-first exchange runs player movement then AI attack in one transaction without duplicate time or resource commit', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupExchange(page, {
            playerConditions: [143], range: 1, leaders: [0.9, 0.5],
        });
        const before = (await state(page)).world;
        const txBefore = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        const rolls = highRolls();
        const res = await runExchange(page, '90.107', rolls);
        const rec = res.record;
        const result = res.result;
        assert.equal(rec.kind, 'battle-exchange');
        assert.equal(rec.status, 'committed', rec.reason);
        assert.equal(rec.applied, true);
        assert.equal(rec.rngDraws, 32);
        assert.equal(rec.rngCommitted, 32);
        assert.equal(rec.rngCursor, 32);
        assert.match(rec.reason, /Battle\.HandleCombatResponse/);
        assert.ok(result);
        assert.equal(result.playerMoveId, '90.107');
        assert.equal(result.playerOrder, 0.5);
        assert.equal(result.aiMoveId, '90.33');
        assert.equal(result.aiOrder, 0.75);
        assert.equal(result.firstActorId, 'player');
        assert.equal(result.secondActorId, `ai:${creature.id}`);
        assert.deepEqual(result.leader, { player: 0.9, ai: 0.5, verified: true });
        assert.equal(result.aiSelection.moveId, '90.33');
        assert.equal(result.aiSelection.moveOrder, 0.75);
        assert.equal(result.aiSelection.targetId, 'player');
        assert.equal(result.aiSelection.draws.length, 13);
        assert.equal(result.actions.length, 2);
        const [playerAction, aiAction] = result.actions;
        assert.equal(playerAction.actorId, 'player');
        assert.equal(playerAction.moveId, '90.107');
        assert.equal(playerAction.order, 0.5);
        assert.equal(playerAction.orderIndex, 0);
        assert.equal(playerAction.kind, 'battle-movement');
        assert.equal(playerAction.status, 'committed');
        assert.equal(playerAction.rngDraws, 0);
        assert.equal(playerAction.rngCursor, 0);
        assert.equal(playerAction.aiAttack, null);
        assert.equal(playerAction.exit, null);
        assert.ok(playerAction.movement);
        assert.equal(playerAction.movement.moveId, '90.107');
        assert.equal(playerAction.movement.draws, 0);
        assert.equal(playerAction.movement.success, true);
        assert.equal(playerAction.movement.rangeBefore, 1);
        assert.equal(playerAction.movement.rangeAfter, 0);
        assert.equal(playerAction.movement.fatigue.applied, 1);
        assert.deepEqual(playerAction.movement.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
            [98, 'add', [98]], [340, 'add', [340]],
        ]);
        assert.deepEqual(playerAction.movement.pairConditions.map((p) => [p.id, p.effect, p.applied]), [
            [138, 'approach', true],
        ]);
        assert.equal(aiAction.actorId, `ai:${creature.id}`);
        assert.equal(aiAction.moveId, '90.33');
        assert.equal(aiAction.order, 0.75);
        assert.equal(aiAction.orderIndex, 1);
        assert.equal(aiAction.kind, 'battle-ai-attack');
        assert.equal(aiAction.status, 'committed');
        assert.equal(aiAction.rngDraws, 19);
        assert.equal(aiAction.rngCursor, 19);
        assert.equal(aiAction.movement, null);
        assert.equal(aiAction.exit, null);
        assert.ok(aiAction.aiAttack);
        assert.equal(aiAction.aiAttack.success, true);
        assert.equal(aiAction.aiAttack.branch, 'normal');
        assert.deepEqual(aiAction.aiAttack.checkRolls, [0.9]);
        assert.equal(aiAction.aiAttack.chance, 0.9675);
        assert.equal(aiAction.aiAttack.draws, 19);
        assert.equal(aiAction.aiAttack.fatigue.applied, 3);
        assert.ok(aiAction.aiAttack.attack);
        assert.ok(aiAction.aiAttack.attack.wound);
        assert.equal(aiAction.aiAttack.forceAwake.wasAsleep, false);
        assert.equal(aiAction.aiAttack.forceAwake.clearedAsleep, false);
        assert.equal(aiAction.aiAttack.forceAwake.removedCondition18, false);
        assert.equal(aiAction.aiAttack.forceAwake.movesLeftBefore, 5);
        assert.equal(aiAction.aiAttack.forceAwake.movesLeftAfter, 5);
        assert.deepEqual(aiAction.aiAttack.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
            [155, 'just-moved', [98]], [737, 'add', [737]],
        ]);
        assert.equal(result.draws, 32);
        assert.equal(result.rolls.length, 32);
        assert.ok(result.rolls.every((v) => v === 0.9));
        assert.equal(result.aiSelection.draws.length + playerAction.rngDraws + aiAction.rngDraws, result.draws);
        assert.deepEqual(result.time.dateBefore, result.time.dateAfter);
        assert.equal(result.time.turnsBefore, 0);
        assert.equal(result.time.turnsAfter, 0);
        assert.equal(result.time.movesLeftBefore, 5);
        assert.equal(result.time.movesLeftAfter, 5);
        assert.equal(result.time.roundsBefore, 0);
        assert.equal(result.time.roundsAfter, 0);
        assert.deepEqual(result.removalQueue, {
            battleClosed: false, combatantsAfter: ['player', `ai:${creature.id}`], exitTriggered: false,
        });
        assert.deepEqual(result.unsupported, []);

        const after = (await state(page)).world;
        assert.deepEqual(after.date, before.date);
        assert.equal(after.turns, 0);
        assert.equal(after.player.ap.left, 5);
        assert.equal(after.player.sleepDebt, before.player.sleepDebt + 1);
        const aiBefore = before.creatures.find((c) => c.id === creature.id);
        const aiAfter = after.creatures.find((c) => c.id === creature.id);
        assert.equal(aiAfter.sleepDebt, aiBefore.sleepDebt + 3);
        assert.deepEqual(after.inventory, before.inventory);
        assert.ok(after.battle);
        assert.equal(after.battle.roundsResolved, 0);
        assert.equal(after.battle.combatants.length, 2);
        assert.ok(after.battle.pairs.every((p) => p.range === 0));
        assert.deepEqual(after.battleLastExchangeOrder, result);
        assert.deepEqual(after.battleLastAISelection, result.aiSelection);
        assert.deepEqual(after.battleLastMovement, playerAction.movement);
        assert.deepEqual(after.battleLastAIAttack, aiAction.aiAttack);
        assert.equal(after.battleLastExit, null);
        const playerActor = after.battle.combatants.find((a) => a.id === 'player');
        const aiActor = after.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.equal(playerActor.moveId, '90.107');
        assert.equal(playerActor.targetId, `ai:${creature.id}`);
        assert.equal(playerActor.order, 0.5);
        assert.equal(playerActor.moveLastId, '90.107');
        assert.equal(playerActor.targetLastId, `ai:${creature.id}`);
        assert.equal(aiActor.moveId, '90.33');
        assert.equal(aiActor.targetId, 'player');
        assert.equal(aiActor.order, 0.75);
        assert.equal(aiActor.moveLastId, '90.33');
        assert.equal(aiActor.targetLastId, 'player');
        assert.ok(playerActor.conditions.includes(98));
        assert.ok(playerActor.conditions.includes(340));
        assert.ok(playerActor.conditions.includes(145));
        assert.equal(aiAfter.conditions.filter((id) => id === 98).length, 1);
        assert.equal(aiAfter.conditions.filter((id) => id === 737).length, 1);

        const txAfter = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        assert.equal(txAfter.length, txBefore.length + 1, 'only the outer exchange transaction is recorded');
        assert.equal(txAfter.at(-1).kind, 'battle-exchange');
        assert.equal(txAfter.at(-1).status, 'committed');
        assert.equal(txAfter.filter((r) => ['battle-movement', 'battle-attack', 'battle-ai-attack', 'battle-exit']
            .includes(r.kind)).length,
            txBefore.filter((r) => ['battle-movement', 'battle-attack', 'battle-ai-attack', 'battle-exit']
                .includes(r.kind)).length, 'nested actions leave no duplicate transaction records');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI-first exchange runs AI attack then player exit and closes battle without resetting AP on awake ForceAwake', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupExchange(page, {
            playerConditions: [151], range: 0, leaders: [0.5, 0.9],
        });
        const before = (await state(page)).world;
        const txBefore = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        const res = await runExchange(page, '90.104', highRolls());
        const rec = res.record;
        const result = res.result;
        assert.equal(rec.kind, 'battle-exchange');
        assert.equal(rec.status, 'committed', rec.reason);
        assert.equal(rec.rngDraws, 30);
        assert.equal(rec.rngCommitted, 30);
        assert.equal(rec.rngCursor, 30);
        assert.ok(result);
        assert.equal(result.firstActorId, `ai:${creature.id}`);
        assert.equal(result.secondActorId, 'player');
        assert.equal(result.aiSelection.draws.length, 11);
        assert.equal(result.actions.length, 2);
        const [aiAction, playerAction] = result.actions;
        assert.equal(aiAction.actorId, `ai:${creature.id}`);
        assert.equal(aiAction.moveId, '90.33');
        assert.equal(aiAction.order, 0.75);
        assert.equal(aiAction.orderIndex, 0);
        assert.equal(aiAction.kind, 'battle-ai-attack');
        assert.equal(aiAction.rngDraws, 19);
        assert.ok(aiAction.aiAttack);
        assert.equal(aiAction.aiAttack.success, true);
        assert.ok(aiAction.aiAttack.attack);
        assert.ok(aiAction.aiAttack.attack.wound);
        assert.equal(aiAction.aiAttack.forceAwake.wasAsleep, false);
        assert.equal(aiAction.aiAttack.forceAwake.clearedAsleep, false);
        assert.equal(aiAction.aiAttack.forceAwake.removedCondition18, false);
        assert.equal(aiAction.aiAttack.forceAwake.movesLeftBefore, 5);
        assert.equal(aiAction.aiAttack.forceAwake.movesLeftAfter, 5);
        assert.ok(aiAction.aiAttack.finalTarget.conditions.includes(145),
            'AI hit applies condition 145 to the player before the second action');
        assert.equal(playerAction.actorId, 'player');
        assert.equal(playerAction.moveId, '90.104');
        assert.equal(playerAction.order, 0.8);
        assert.equal(playerAction.orderIndex, 1);
        assert.equal(playerAction.kind, 'battle-exit');
        assert.equal(playerAction.rngDraws, 0);
        assert.equal(playerAction.aiAttack, null);
        assert.equal(playerAction.movement, null);
        assert.ok(playerAction.exit);
        assert.equal(playerAction.exit.exitTriggered, true);
        assert.equal(playerAction.exit.battleClosed, true);
        assert.ok(playerAction.exit.conditionsAfter.player.includes(500));
        assert.ok(playerAction.exit.conditionsAfter.ai.includes(500));
        assert.equal(result.draws, 30);
        assert.equal(result.rolls.length, 30);
        assert.deepEqual(result.time.dateBefore, result.time.dateAfter);
        assert.equal(result.time.turnsBefore, 0);
        assert.equal(result.time.turnsAfter, 0);
        assert.equal(result.time.movesLeftBefore, 5);
        assert.equal(result.time.movesLeftAfter, 5);
        assert.equal(result.time.roundsBefore, 0);
        assert.equal(result.time.roundsAfter, null);
        assert.deepEqual(result.removalQueue, {
            battleClosed: true, combatantsAfter: [], exitTriggered: true,
        });

        const after = (await state(page)).world;
        assert.equal(after.battle, null);
        assert.equal(after.battleEntry, null);
        assert.equal(after.turns, 0);
        assert.deepEqual(after.date, before.date);
        assert.equal(after.player.ap.left, 5);
        assert.equal(after.player.sleepDebt, before.player.sleepDebt);
        const aiBefore = before.creatures.find((c) => c.id === creature.id);
        const aiAfter = after.creatures.find((c) => c.id === creature.id);
        assert.equal(aiAfter.sleepDebt, aiBefore.sleepDebt + 3);
        assert.deepEqual(after.battleLastExchangeOrder, result);
        assert.deepEqual(after.battleLastAISelection, result.aiSelection);
        assert.deepEqual(after.battleLastAIAttack, aiAction.aiAttack);
        assert.deepEqual(after.battleLastExit, playerAction.exit);
        const txAfter = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        assert.equal(txAfter.length, txBefore.length + 1);
        assert.equal(txAfter.at(-1).kind, 'battle-exchange');
        assert.equal(txAfter.at(-1).status, 'committed');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI-first miss still applies fail conditions and lets the second action execute', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupExchange(page, {
            playerConditions: [151, 98], range: 1, leaders: [0.5, 0.9],
        });
        const before = (await state(page)).world;
        const rolls = highRolls();
        rolls[14] = 0.99;
        const res = await runExchange(page, '90.104', rolls);
        const rec = res.record;
        const result = res.result;
        assert.equal(rec.status, 'committed', rec.reason);
        assert.equal(rec.rngDraws, 15);
        assert.equal(rec.rngCursor, 15);
        assert.ok(result);
        assert.equal(result.firstActorId, `ai:${creature.id}`);
        assert.equal(result.secondActorId, 'player');
        assert.equal(result.aiSelection.draws.length, 13);
        const [aiAction, playerAction] = result.actions;
        assert.equal(aiAction.kind, 'battle-ai-attack');
        assert.equal(aiAction.rngDraws, 2);
        assert.ok(aiAction.aiAttack);
        assert.equal(aiAction.aiAttack.success, false);
        assert.equal(aiAction.aiAttack.branch, 'normal');
        assert.deepEqual(aiAction.aiAttack.checkRolls, [0.99]);
        assert.equal(aiAction.aiAttack.chance, 0.9675);
        assert.equal(aiAction.aiAttack.draws, 2);
        assert.equal(aiAction.aiAttack.attack, null);
        assert.equal(aiAction.aiAttack.fatigue.applied, 3);
        assert.deepEqual(aiAction.aiAttack.usConditionsApplied.map((c) => [c.id, c.effect, c.applied]), [
            [147, 'add', true], [155, 'just-moved', true], [737, 'add', true],
        ]);
        assert.deepEqual(aiAction.aiAttack.pairConditions.map((p) => p.id), [156, 491, 491]);
        assert.ok(aiAction.aiAttack.pairConditions.every((p) => p.applied));
        assert.equal(aiAction.aiAttack.finalTarget.conditions.includes(145), false);
        assert.equal(playerAction.kind, 'battle-exit');
        assert.equal(playerAction.rngDraws, 0);
        assert.ok(playerAction.exit);
        assert.equal(playerAction.exit.battleClosed, true);
        assert.ok(playerAction.exit.conditionsAfter.player.includes(500));
        assert.ok(playerAction.exit.conditionsAfter.ai.includes(500));
        assert.equal(result.draws, 15);
        assert.equal(result.rolls.length, 15);
        assert.equal(result.rolls[14], 0.99);
        assert.equal(result.time.roundsBefore, 0);
        assert.equal(result.time.roundsAfter, null);
        assert.equal(result.time.movesLeftBefore, 5);
        assert.equal(result.time.movesLeftAfter, 5);
        const after = (await state(page)).world;
        assert.equal(after.battle, null);
        assert.equal(after.battleEntry, null);
        assert.equal(after.player.ap.left, 5);
        assert.equal(after.player.sleepDebt, before.player.sleepDebt);
        const aiBefore = before.creatures.find((c) => c.id === creature.id);
        const aiAfter = after.creatures.find((c) => c.id === creature.id);
        assert.equal(aiAfter.sleepDebt, aiBefore.sleepDebt + 3);
        assert.deepEqual(after.battleLastExchangeOrder, result);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('same order tie rolls back atomically and unverified leader refuses before drawing RNG', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await setupExchange(page, { playerConditions: [], range: 0, leaders: [0.9, 0.5] });
            const before = (await state(page)).world;
            const txBefore = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
            const res = await runExchange(page, '90.33', highRolls());
            const rec = res.record;
            assert.equal(rec.kind, 'battle-exchange');
            assert.equal(rec.status, 'rolled-back');
            assert.equal(rec.applied, false);
            assert.equal(rec.rngDraws, 11);
            assert.equal(rec.rngCommitted, 0);
            assert.equal(rec.rngCursor, 0);
            assert.match(rec.reason, /同 order 平手顺序未解决: player=0\.75, ai=0\.75/);
            assert.equal(res.result, null);
            const after = (await state(page)).world;
            assert.deepEqual(coreCheckpoint(after), coreCheckpoint(before),
                'order tie restores full world snapshot including exchange/selection records');
            assert.ok(after.battle);
            assert.equal(after.battle.orderVerified, true);
            assert.equal(after.battleLastExchangeOrder, null);
            assert.equal(after.battleLastAISelection, null);
            const txAfter = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
            assert.equal(txAfter.length, txBefore.length + 1);
            assert.equal(txAfter.at(-1).kind, 'battle-exchange');
            assert.equal(txAfter.at(-1).status, 'rolled-back');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await setupExchange(page, { playerConditions: [143], range: 1, leaders: false });
            assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(null, 0.5)), false);
            const before = (await state(page)).world;
            assert.equal(before.battle.orderVerified, false);
            const res = await runExchange(page, '90.107', highRolls());
            const rec = res.record;
            assert.equal(rec.status, 'refused');
            assert.equal(rec.applied, false);
            assert.equal(rec.rngDraws, 0);
            assert.equal(rec.rngCursor, 0);
            assert.match(rec.reason, /leader 未确认（leader-unverified）/);
            assert.equal(res.result, null);
            const after = (await state(page)).world;
            assert.deepEqual(coreCheckpoint(after), coreCheckpoint(before));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('unresolved or unsupported AI selection rolls back before any action or resource commit', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupExchange(page, {
            playerConditions: [143], range: 1, leaders: [0.9, 0.5],
        });
        const before = (await state(page)).world;
        const txBefore = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        const disabled = await runExchange(page, '90.107', highRolls(), { overrides: { disableAllMoves: true } });
        assert.ok(['refused', 'rolled-back'].includes(disabled.record.status));
        assert.equal(disabled.record.applied, false);
        assert.equal(disabled.record.rngCommitted, 0);
        assert.equal(disabled.record.rngCursor, 0);
        assert.equal(disabled.result, null);
        assert.match(disabled.record.reason, /全部 BattleMove 不可用|不可用/);
        assert.deepEqual(coreCheckpoint((await state(page)).world), coreCheckpoint(before));

        const allMoves = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id).map((o) => o.move.id), creature.id);
        assert.equal(allMoves.length, 63);
        const unsupported = await runExchange(page, '90.107', highRolls(), {
            overrides: { removeMoves: allMoves.filter((id) => id !== '90.29') },
        });
        assert.equal(unsupported.record.status, 'rolled-back', unsupported.record.reason);
        assert.equal(unsupported.record.applied, false);
        assert.equal(unsupported.record.rngCommitted, 0);
        assert.equal(unsupported.record.rngCursor, 0);
        assert.equal(unsupported.result, null);
        assert.match(unsupported.record.reason, /AI 选招 90\.29 在阶段二十四交换中尚未结算/);
        assert.deepEqual(coreCheckpoint((await state(page)).world), coreCheckpoint(before),
            'unsupported AI action rolls back both actions and all RNG draws');
        const txAfter = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        assert.equal(txAfter.length, txBefore.length + 2, 'only the two outer exchange records are added');
        assert.ok(txAfter.slice(txBefore.length).every((r) => r.kind === 'battle-exchange'));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('exchange faults restore full world snapshot and RNG, including exit battle closure', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupExchange(page, {
                playerConditions: [143], range: 1, leaders: [0.9, 0.5],
            });
            const before = (await state(page)).world;
            const txBefore = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
            let expectedTxCount = txBefore.length;
            for (const fault of ['apply-throw', 'validate-fail']) {
                const failed = await runExchange(page, '90.107', highRolls(), { fault });
                const rec = failed.record;
                assert.equal(rec.kind, 'battle-exchange');
                assert.equal(rec.status, 'rolled-back', fault);
                assert.equal(rec.applied, false);
                assert.equal(rec.rngDraws, 32);
                assert.equal(rec.rngCommitted, 0);
                assert.equal(rec.rngCursor, 0);
                assert.match(rec.reason, /审计|异常|校验/);
                assert.equal(failed.result, null);
                assert.deepEqual(coreCheckpoint((await state(page)).world), coreCheckpoint(before),
                    `fault ${fault} restores battle, actors, conditions, wounds, resources, messages and records`);
                expectedTxCount += 1;
                const txAfter = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
                assert.equal(txAfter.length, expectedTxCount);
                assert.equal(txAfter.at(-1).kind, 'battle-exchange');
                assert.equal(txAfter.at(-1).status, 'rolled-back');
            }
            const ok = await runExchange(page, '90.107', highRolls());
            assert.equal(ok.record.status, 'committed', ok.record.reason);
            assert.equal(ok.record.rngDraws, 32);
            assert.equal(ok.record.rngCursor, 32);
            const after = (await state(page)).world;
            assert.equal(after.player.sleepDebt, before.player.sleepDebt + 1);
            const aiBefore = before.creatures.find((c) => c.id === creature.id);
            const aiAfter = after.creatures.find((c) => c.id === creature.id);
            assert.equal(aiAfter.sleepDebt, aiBefore.sleepDebt + 3);
            assert.equal(after.player.ap.left, before.player.ap.left);
            assert.deepEqual(after.date, before.date);
            assert.equal(after.turns, before.turns);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await setupExchange(page, { playerConditions: [151], range: 0, leaders: [0.5, 0.9] });
            const before = (await state(page)).world;
            const failed = await runExchange(page, '90.104', highRolls(), { fault: 'apply-throw' });
            assert.equal(failed.record.status, 'rolled-back');
            assert.equal(failed.record.rngDraws, 30);
            assert.equal(failed.record.rngCommitted, 0);
            assert.equal(failed.record.rngCursor, 0);
            assert.equal(failed.result, null);
            const after = (await state(page)).world;
            assert.ok(after.battle, 'failed exit exchange restores the closed battle');
            assert.ok(after.battleEntry, 'failed exit exchange restores battleEntry');
            assert.deepEqual(coreCheckpoint(after), coreCheckpoint(before));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
