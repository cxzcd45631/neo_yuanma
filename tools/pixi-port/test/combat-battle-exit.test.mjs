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
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

async function setupBattle(page) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(0.9, 0.1)), true);
    return { world: (await state(page)).world, battle: created.battle, creature };
}

async function addExitPreconditions(page, creatureId, moveId) {
    await page.evaluate(() => {
        for (const id of [151, 137, 143, 147]) window.__neoPort.debugWorldAddCondition(id);
    });
    const aiConds = moveId === '90.104' ? [25, 151, 498, 137, 143, 147, 506] : [25, 151, 506, 137, 143, 147];
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }), [creatureId, aiConds]);
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
    battle: w.battle, battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, blocked: w.blocked, pendingEncounters: w.pendingEncounters,
    messages: w.messages });

test('90.104 ceasefire applies conditions, ExitBattle cleanup, closes battle non-lethally and blocks immediate re-entry', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const aiId = `ai:${creature.id}`;
        await addExitPreconditions(page, creature.id, '90.104');
        let w = (await state(page)).world;
        const before = checkpoint(w);
        const playerInv = structuredClone(w.inventory);
        const playerWounds = structuredClone(w.wounds);
        const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));

        const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', []));
        assert.equal(res.record.kind, 'battle-exit');
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.applied, true);
        assert.equal(res.record.rngDraws, 0);
        assert.equal(res.record.rngCommitted, 0);
        assert.equal(res.record.rngCursor, 0);
        assert.equal(res.record.stateUnchanged, false);
        const ex = res.exit;
        assert.ok(ex);
        assert.equal(ex.actorId, 'player');
        assert.equal(ex.targetId, aiId);
        assert.equal(ex.moveId, '90.104');
        assert.equal(ex.success, true);
        assert.equal(ex.branch, 'always');
        assert.deepEqual(ex.chanceType, [0, 0, 0]);
        assert.equal(ex.chance, null);
        assert.deepEqual(ex.checkRolls, []);
        assert.deepEqual(ex.rolls, []);
        assert.equal(ex.draws, 0);
        assert.deepEqual(ex.usConditionsApplied, [
            { id: 137, applied: true, effect: 'remove', added: [], removed: [137] },
            { id: 155, applied: true, effect: 'just-moved', added: [98], removed: [] },
            { id: 500, applied: true, effect: 'add', added: [500], removed: [] },
        ]);
        assert.deepEqual(ex.themConditionsApplied, [
            { id: 500, applied: true, effect: 'add', added: [500], removed: [] },
        ]);
        assert.deepEqual(ex.pairConditionsDeferred, []);
        assert.equal(ex.pairConditionsApplied.length, 1);
        assert.equal(ex.pairConditionsApplied[0].id, 496);
        assert.equal(ex.pairConditionsApplied[0].effect, 'faction-rep');
        assert.equal(ex.pairConditionsApplied[0].applied, true);
        assert.equal(ex.pairConditionsApplied[0].detail.targetId, aiId);
        assert.equal(ex.pairConditionsApplied[0].detail.delta, 1);
        assert.equal(ex.pairConditionsApplied[0].detail.after, ex.pairConditionsApplied[0].detail.before + 1);
        assert.equal(ex.exitTriggered, true);
        assert.equal(ex.exitReason, 'all-condition-500');
        assert.deepEqual(ex.combatantsBefore, ['player', aiId]);
        assert.deepEqual(ex.combatantsAfter, []);
        assert.equal(ex.exitActions.length, 2);
        const pAct = ex.exitActions.find((a) => a.actorId === 'player');
        const aAct = ex.exitActions.find((a) => a.actorId === aiId);
        assert.equal(pAct.exitBattleValue, 0);
        assert.equal(pAct.removed, true);
        assert.equal(pAct.condition376Added, true);
        assert.equal(pAct.removed506, false);
        assert.equal(pAct.teleported, false);
        assert.deepEqual(pAct.removedPostCombat, [143, 147]);
        assert.equal(aAct.exitBattleValue, 0);
        assert.equal(aAct.removed, true);
        assert.equal(aAct.condition376Added, true);
        assert.equal(aAct.removed506, true);
        assert.equal(aAct.teleported, false);
        assert.deepEqual(aAct.removedPostCombat, [137, 143, 147, 498]);
        assert.equal(ex.battleClosed, true);

        w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.equal(w.battleEntry, null);
        assert.deepEqual(w.battleLastExit, ex);
        const playerCondIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
        for (const id of [376, 500, 98, 151]) assert.ok(playerCondIds.includes(id), `player condition ${id}`);
        for (const id of [137, 143, 147]) assert.ok(!playerCondIds.includes(id), `player removed ${id}`);
        const ai = w.creatures.find((c) => c.id === creature.id);
        for (const id of [376, 500, 151]) assert.ok(ai.conditions.includes(id), `ai condition ${id}`);
        for (const id of [137, 143, 147, 498, 506]) assert.ok(!ai.conditions.includes(id), `ai removed ${id}`);
        assert.equal(ai.col, aiBefore.col);
        assert.equal(ai.row, aiBefore.row);
        assert.deepEqual(ai.wounds, aiBefore.wounds);
        assert.deepEqual(ai.vitals, aiBefore.vitals);
        const rep496 = ex.pairConditionsApplied[0].detail;
        assert.equal(ai.factionRep[String(rep496.actorFaction)], rep496.after, 'pair 496 increased AI faction rep');
        assert.deepEqual(w.inventory, playerInv);
        assert.deepEqual(w.wounds, playerWounds);
        assert.equal(w.state.alive, true);
        assert.ok(w.messages.length >= before.messages.length);

        const reenter = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(reenter.record.status, 'refused');
        assert.match(reenter.record.reason, /条件 500/);
        assert.equal(reenter.record.rngDraws, 0);
        assert.equal((await state(page)).world.battle, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('90.7 talk exit applies 499/500 both sides and removes AI 506', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const aiId = `ai:${creature.id}`;
        await addExitPreconditions(page, creature.id, '90.7');
        const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.7', []));
        assert.equal(res.record.status, 'committed', res.record.reason);
        const ex = res.exit;
        assert.deepEqual(ex.usConditionsApplied, [
            { id: 137, applied: true, effect: 'remove', added: [], removed: [137] },
            { id: 155, applied: true, effect: 'just-moved', added: [98], removed: [] },
            { id: 499, applied: true, effect: 'add', added: [499], removed: [] },
            { id: 500, applied: true, effect: 'add', added: [500], removed: [] },
        ]);
        assert.deepEqual(ex.themConditionsApplied, [
            { id: 499, applied: true, effect: 'add', added: [499], removed: [] },
            { id: 500, applied: true, effect: 'add', added: [500], removed: [] },
        ]);
        assert.deepEqual(ex.pairConditionsDeferred, []);
        assert.equal(ex.pairConditionsApplied.length, 1);
        assert.equal(ex.pairConditionsApplied[0].id, 496);
        assert.equal(ex.pairConditionsApplied[0].detail.delta, 1);
        const aAct = ex.exitActions.find((a) => a.actorId === aiId);
        assert.equal(aAct.removed506, true);
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        const playerIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
        for (const id of [376, 499, 500, 98]) assert.ok(playerIds.includes(id));
        const ai = w.creatures.find((c) => c.id === creature.id);
        for (const id of [376, 499, 500]) assert.ok(ai.conditions.includes(id));
        for (const id of [137, 143, 147, 506]) assert.ok(!ai.conditions.includes(id));
        const rep496 = ex.pairConditionsApplied[0].detail;
        assert.equal(ai.factionRep[String(rep496.actorFaction)], rep496.after);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('battle exit faults restore full snapshot/RNG, refusals are atomic, and no battle refuses', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page);
            await addExitPreconditions(page, creature.id, '90.104');
            const before = checkpoint((await state(page)).world);
            for (const fault of ['apply-throw', 'validate-fail']) {
                const failed = await page.evaluate(([f]) => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', [], { fault: f }), [fault]);
                assert.equal(failed.record.status, 'rolled-back', fault);
                assert.equal(failed.record.applied, false, fault);
                assert.equal(failed.record.rngDraws, 0, fault);
                assert.equal(failed.record.rngCommitted, 0, fault);
                assert.equal(failed.record.rngCursor, 0, fault);
                assert.equal(failed.record.stateUnchanged, true, fault);
                assert.equal(failed.exit, null, fault);
                assert.deepEqual(checkpoint((await state(page)).world), before, fault + ' restores conditions/battle/blocked/messages');
            }
            const nonPassive = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.33', []));
            assert.equal(nonPassive.record.status, 'refused');
            assert.match(nonPassive.record.reason, /90\.104\/90\.7/);
            const otherTalk = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.103', []));
            assert.equal(otherTalk.record.status, 'refused');
            assert.match(otherTalk.record.reason, /90\.104\/90\.7/);
            assert.equal(nonPassive.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page);
            const before = checkpoint((await state(page)).world);
            const unavailable = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', []));
            assert.equal(unavailable.record.status, 'refused');
            assert.match(unavailable.record.reason, /退出行动不可用/);
            assert.equal(unavailable.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.ok(creature.id > 0);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await openWorld(page);
            const before = checkpoint((await state(page)).world);
            const noBattle = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', []));
            assert.equal(noBattle.record.status, 'refused');
            assert.match(noBattle.record.reason, /战场尚未创建/);
            assert.equal(noBattle.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
