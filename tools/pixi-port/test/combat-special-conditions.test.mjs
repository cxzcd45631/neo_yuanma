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

async function setupBattle(page, range = 2, aiConditions = [25], opts = {}) {
    let w = await openWorld(page);
    if (opts.playerLight !== false) await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    if (opts.rifle) await equipPlayerRifle(page);
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }), [creature.id, aiConditions]);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    if (range != null) {
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, range]), true);
    }
    return { world: (await state(page)).world, battle: created.battle, creature };
}

async function equipPlayerRifle(page) {
    const rifleUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1')))[0];
    assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), rifleUid)).ok);
    const ammoUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
    assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammoUid, rifleUid])).ok);
    for (let i = 0; i < 5; i++) {
        const w = (await state(page)).world;
        if (w.player.attackMode.id === 2) break;
        await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
    }
    const w = (await state(page)).world;
    assert.equal(w.player.attackMode.id, 2);
    return { rifleUid, ammoUid };
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
    battle: w.battle, battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastAttempt: w.battleLastAttempt, blocked: w.blocked, pendingEncounters: w.pendingEncounters,
    messages: w.messages });

test('90.22 Trip applies KnockDown 143/147 on success, fails without knockdown, and timed 147 expires over EndDMTurn while in-battle 143 persists', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, 2, [25], { playerLight: false });
            const aiId = `ai:${creature.id}`;
            const sleepBefore = (await state(page)).world.player.sleepDebt;
            const defenseBefore = (await state(page)).world.player.stats.m_fDefense;
            const moved = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.22', [0.0]));
            assert.equal(moved.record.kind, 'battle-movement');
            assert.equal(moved.record.status, 'committed', moved.record.reason);
            assert.equal(moved.record.applied, true);
            assert.equal(moved.record.rngDraws, 1);
            assert.equal(moved.record.rngCommitted, 1);
            assert.equal(moved.record.rngCursor, 1);
            const m = moved.movement;
            assert.equal(m.moveId, '90.22');
            assert.equal(m.success, true);
            assert.deepEqual(m.groups, ['approach']);
            assert.equal(m.draws, 1);
            assert.deepEqual(m.rolls, [0.0]);
            assert.deepEqual(m.pairConditions.map((p) => [p.id, p.chanceType, p.success, p.applied, p.effect]), [
                [138, 0, true, true, 'approach'],
                [159, 4, true, true, 'trip'],
            ]);
            const trip = m.pairConditions[1];
            assert.equal(trip.rangeBefore, 1);
            assert.equal(trip.rangeAfter, 1);
            assert.equal(trip.detail.knockedDown, 'player');
            assert.deepEqual(trip.detail.added.sort((a, b) => a - b), [143, 147]);
            assert.match(trip.detail.message, /被绊倒了/);
            assert.equal(m.rangeBefore, 2);
            assert.equal(m.rangeAfter, 1);
            assert.deepEqual(m.usConditionsApplied.map((c) => c.id), [98, 739]);
            assert.equal(m.fatigue.applied, 2);
            assert.ok(m.messages.some((msg) => String(msg.text ?? msg).includes('被绊倒了')));
            assert.ok(m.messages.some((msg) => msg.text && msg.color));

            let w = (await state(page)).world;
            assert.deepEqual(w.battleLastMovement, m);
            assert.equal(w.player.sleepDebt, sleepBefore + 2);
            const playerCondIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
            for (const id of [98, 739, 143, 147]) assert.ok(playerCondIds.includes(id), `player condition ${id}`);
            const playerActor = w.battle.combatants.find((a) => a.id === 'player');
            assert.ok(playerActor.conditions.includes(143));
            assert.ok(playerActor.conditions.includes(147));
            assert.equal(playerActor.cover, 0);
            assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(143), false);
            assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 1);
            assert.equal(w.battle.pairs.find((p) => p.us === aiId).range, 1);

            const rolls = Array.from({ length: 300 }, () => 0.5);
            const turn1 = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls);
            assert.equal(turn1.record.status, 'committed', turn1.record.reason);
            w = (await state(page)).world;
            let idsAfter1 = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
            assert.ok(idsAfter1.includes(143), 'in-battle 143 persists until stand-up or battle exit');
            assert.ok(idsAfter1.includes(147), '147 duration .011h survives one 0.01h turn');
            assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(143), false);

            const turn2 = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls);
            assert.equal(turn2.record.status, 'committed', turn2.record.reason);
            w = (await state(page)).world;
            idsAfter1 = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
            assert.ok(idsAfter1.includes(143), 'in-battle 143 still present after two 0.01h turns');
            assert.ok(!idsAfter1.includes(147), '147 expires after two 0.01h turns');
            assert.ok(!w.battle.combatants.find((a) => a.id === 'player').conditions.includes(147));
            assert.ok(Math.abs(w.player.stats.m_fDefense - defenseBefore) < 1e-9, '147 defense modifier removed');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, 2, [25], { playerLight: false });
            const moved = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.22', [0.99]));
            assert.equal(moved.record.status, 'committed', moved.record.reason);
            assert.equal(moved.record.rngDraws, 1);
            const trip = moved.movement.pairConditions.find((p) => p.id === 159);
            assert.equal(trip.chanceType, 4);
            assert.equal(trip.roll, 0.99);
            assert.equal(trip.success, false);
            assert.equal(trip.applied, false);
            assert.equal(trip.effect, 'trip');
            assert.equal(trip.detail, undefined);
            assert.equal(moved.movement.rangeAfter, 1);
            assert.equal(moved.movement.messages.length, 0);
            const w = (await state(page)).world;
            const ids = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
            assert.ok(!ids.includes(143), 'failed trip does not knock down');
            assert.ok(!ids.includes(147), 'failed trip does not apply 147');
            assert.equal(w.creatures.find((c) => c.id === creature.id).conditions.includes(143), false);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('90.36 Trip/497 negative faction rep, cover sync and full fault rollback; unavailable 90.38 stays refused', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, 2, [25, 151]);
        const aiId = `ai:${creature.id}`;
        await page.evaluate(() => { window.__neoPort.debugWorldRemoveCondition(390); window.__neoPort.debugWorldAddCondition(137); window.__neoPort.debugWorldAddCondition(151); });
        let w = (await state(page)).world;
        const cover = w.battle.cover;
        assert.ok(cover > 0);
        const aiRepBefore = w.creatures.find((c) => c.id === creature.id).factionRep;
        const playerRepBefore = structuredClone(w.playerFactionRep);
        const before = checkpoint(w);

        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate((f) => window.__neoPort.debugCombatTransactionMovement('player', '90.36', [0.0], { fault: f }), fault);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngDraws, 1, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.movement, null, fault);
            assert.deepEqual(checkpoint((await state(page)).world), before, fault + ' restores conditions/rep/cover/messages/RNG');
        }

        const moved = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.36', [0.99]));
        assert.equal(moved.record.status, 'committed', moved.record.reason);
        assert.equal(moved.record.rngDraws, 1);
        assert.equal(moved.record.rngCursor, 1);
        const m = moved.movement;
        assert.equal(m.moveId, '90.36');
        assert.equal(m.success, true);
        assert.deepEqual(m.pairConditions.map((p) => [p.id, p.effect, p.applied]), [
            [138, 'approach', true], [159, 'trip', false], [497, 'faction-rep', true],
        ]);
        const rep = m.pairConditions[2];
        assert.equal(rep.chanceType, 0);
        assert.equal(rep.detail.targetId, aiId);
        assert.equal(rep.detail.actorFaction, 0);
        assert.equal(rep.detail.delta, -1);
        assert.equal(rep.detail.before, aiRepBefore['0'] ?? 0);
        assert.equal(rep.detail.after, rep.detail.before - 1);
        assert.equal(m.rangeBefore, 2);
        assert.equal(m.rangeAfter, 1);

        w = (await state(page)).world;
        assert.deepEqual(w.battleLastMovement, m);
        const aiAfter = w.creatures.find((c) => c.id === creature.id);
        assert.equal(aiAfter.factionRep['0'], rep.detail.after, '497 lowered AI faction rep');
        assert.deepEqual(w.playerFactionRep, playerRepBefore);
        const playerActor = w.battle.combatants.find((a) => a.id === 'player');
        assert.ok(playerActor.conditions.includes(137));
        assert.equal(playerActor.cover, cover, 'actor cover synced from battle cover while holding 137');
        assert.equal(m.removedCondition137.length, 0);
        const playerCondIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
        assert.ok(!playerCondIds.includes(143), 'failed trip did not add 143');
        assert.ok(!playerCondIds.includes(147), 'failed trip did not add 147');

        const exitBattle = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.38', []));
        assert.equal(exitBattle.record.status, 'refused');
        assert.match(exitBattle.record.reason, /移动行动不可用: sight/);
        assert.equal(exitBattle.record.rngDraws, 0);
        assert.equal(exitBattle.record.stateUnchanged, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('range 0 removal clears 137 and actor cover; ranged 90.41 hit formula uses target actor cover', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, 1, [25, 137, 143]);
            const aiId = `ai:${creature.id}`;
            await page.evaluate(() => { window.__neoPort.debugWorldAddCondition(137); window.__neoPort.debugWorldAddCondition(143); });
            const moved = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.107', []));
            assert.equal(moved.record.status, 'committed', moved.record.reason);
            assert.equal(moved.movement.rangeAfter, 0);
            assert.deepEqual(moved.movement.removedCondition137, ['player', aiId]);
            const w = (await state(page)).world;
            assert.equal(w.battle.combatants.find((a) => a.id === 'player').cover, 0);
            assert.equal(w.battle.combatants.find((a) => a.id === aiId).cover, 0);
            assert.ok(!w.battle.combatants.find((a) => a.id === 'player').conditions.includes(137));
            assert.ok(!w.battle.combatants.find((a) => a.id === aiId).conditions.includes(137));
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, 2, [25, 137, 143], { rifle: true });
            const aiId = `ai:${creature.id}`;
            let w = (await state(page)).world;
            const cover = w.battle.cover;
            assert.ok(cover > 0);
            const aiMoved = await page.evaluate((id) => window.__neoPort.debugCombatTransactionMovement(id, '90.108', []), creature.id);
            assert.equal(aiMoved.record.status, 'committed', aiMoved.record.reason);
            w = (await state(page)).world;
            assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 3);
            const aiActor = w.battle.combatants.find((a) => a.id === aiId);
            assert.ok(aiActor.conditions.includes(137));
            assert.equal(aiActor.cover, cover, 'AI actor cover synced after fallback while holding 137');

            const hit = await page.evaluate(() => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', [0.99]));
            assert.equal(hit.record.status, 'committed', hit.record.reason);
            assert.equal(hit.check.formula.cover, cover);
            const noCover = await page.evaluate((formula) => window.__neoPort.debugBattleFormula('hit', { ...formula, cover: 0 }), hit.check.formula);
            assert.ok(hit.check.chance < noCover, 'target cover lowers ranged hit chance');
            assert.ok(Math.abs(hit.check.chance - Math.max(0.05, noCover * (1 - cover))) < 1e-9);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
