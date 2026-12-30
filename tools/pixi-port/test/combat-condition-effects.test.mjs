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
    const click = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(50); };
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

async function setupRifleBattle(page) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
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
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    return { world: (await state(page)).world, battle: created.battle, creature };
}

async function setupMeleeBattle(page, range = 1) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, range]), true);
    return { world: (await state(page)).world, battle: created.battle, creature };
}

const rolls = (head = [], fill = 0.5, count = 240) => {
    const arr = new Array(count).fill(fill);
    head.forEach((v, i) => { arr[i] = v; });
    return arr;
};

const checkpoint = (w) => ({
    state: w.state, player: w.player, vitals: w.vitals, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, playerFactionRep: w.playerFactionRep,
    battle: w.battle, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    blocked: w.blocked, messages: w.messages,
});

test('player attack 90.41 applies attacker condition 211 with Threat morale, pair 491 faction rep, and rolls back atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { battle, creature } = await setupRifleBattle(page);
        const aiId = `ai:${creature.id}`;
        const pair = battle.pairs.find((p) => p.us === 'player');
        assert.equal(pair.usSpotted, true);
        let w = (await state(page)).world;
        const before = checkpoint(w);
        const beforeCondIds = w.state.conditions.map((c) => c.id);
        const moraleBefore = w.state.morale;
        assert.equal(w.player.attackMode.morale, 0.4);

        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate((r, f) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r, { fault: f }),
                [rolls([0, 0]), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.deepEqual(checkpoint((await state(page)).world), before, fault + ' restores conditions/morale/faction rep');
        }

        const hit = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r), rolls([0, 0]));
        assert.equal(hit.record.status, 'committed', hit.record.reason);
        const ex = hit.exchange;
        assert.deepEqual(ex.attackerConditionsApplied.map((c) => [c.id, c.chance, c.success, c.applied, c.effect, c.added]), [
            [211, 1, true, true, 'add', [211]],
        ]);
        assert.deepEqual(ex.attackerConditionsDeferred, []);
        assert.deepEqual(ex.usConditionsApplied, []);
        assert.deepEqual(ex.themConditionsApplied, []);
        const rep = ex.pairConditions.filter((p) => p.effect === 'faction-rep');
        assert.equal(rep.length, 2);
        assert.equal(rep[0].detail.targetId, aiId);
        assert.equal(rep[0].detail.delta, -5);
        assert.equal(rep[0].detail.after, rep[0].detail.before - 5);
        assert.equal(rep[1].detail.before, rep[0].detail.after);
        assert.equal(rep[1].detail.after, rep[1].detail.before - 5);

        w = (await state(page)).world;
        const added = w.state.conditions.map((c) => c.id).filter((id) => !beforeCondIds.includes(id));
        assert.deepEqual(added, [211], 'attacker condition 211 applied to player');
        assert.ok(Math.abs((w.state.morale - moraleBefore) - 0.4) < 1e-9, 'Threat 1 * attack mode morale 0.4');
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.equal(ai.factionRep[String(rep[1].detail.actorFaction)], rep[1].detail.after);
        const playerActor = w.battle.combatants.find((a) => a.id === 'player');
        assert.ok(playerActor.conditions.includes(211));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI attack 90.33 applies 155->98/737, pair 491 faction rep and condition 504 to the spotted attacker', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { battle, creature } = await setupMeleeBattle(page);
        const aiId = `ai:${creature.id}`;
        const pair = battle.pairs.find((p) => p.us === aiId);
        assert.equal(pair.usSpotted, true);
        let w = (await state(page)).world;
        const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));
        const playerCondIdsBefore = w.state.conditions.map((c) => c.id);

        const hit = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, rolls([0, 0])]);
        assert.equal(hit.record.status, 'committed', hit.record.reason);
        const ex = hit.exchange;
        assert.deepEqual(ex.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
            [155, 'just-moved', [98]],
            [737, 'add', [737]],
        ]);
        const rep = ex.pairConditions.filter((p) => p.effect === 'faction-rep');
        assert.equal(rep.length, 2);
        assert.equal(rep[0].detail.condition504Added, true);
        assert.equal(rep[1].detail.condition504Added, false);
        assert.equal(rep[1].detail.targetId, 'player');
        assert.equal(rep[0].detail.after, rep[0].detail.before - 5);
        assert.equal(rep[1].detail.before, rep[0].detail.after);
        assert.equal(rep[1].detail.after, rep[1].detail.before - 5);

        w = (await state(page)).world;
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.deepEqual(ai.conditions, [...aiBefore.conditions, 98, 737, 504]);
        assert.equal(w.playerFactionRep[String(rep[1].detail.actorFaction)], rep[1].detail.after);
        assert.deepEqual(w.state.conditions.map((c) => c.id), playerCondIdsBefore, 'target player conditions unchanged');
        const aiActor = w.battle.combatants.find((a) => a.id === aiId);
        assert.deepEqual(aiActor.conditions, ai.conditions);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('movement 90.88 removes player condition 137 and applies 147/98/339/737 without touching AI conditions', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupMeleeBattle(page, 2);
        const aiId = `ai:${creature.id}`;
        await page.evaluate(() => {
            window.__neoPort.debugWorldAddCondition(137);
            window.__neoPort.debugWorldAddCondition(390);
        });
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 137] }), creature.id);
        let w = (await state(page)).world;
        assert.ok(w.state.conditions.some((c) => c.id === 137 && c.count > 0));
        const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));

        const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.88', [0.99], { opponentMoveId: '90.33' }));
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.rngDraws, 1);
        const m = res.movement;
        assert.deepEqual(m.usConditionsApplied.map((c) => [c.id, c.effect, c.added, c.removed]), [
            [137, 'remove', [], [137]],
            [147, 'add', [147], []],
            [155, 'just-moved', [98], []],
            [339, 'add', [339], []],
            [737, 'add', [737], []],
        ]);
        assert.deepEqual(m.usConditionsDeferred, []);
        assert.deepEqual(m.themConditionsApplied, []);
        assert.deepEqual(m.pairConditions.map((p) => [p.id, p.effect, p.success, p.rangeBefore, p.rangeAfter]), [
            [209, 'change-range-all', true, 2, 3],
            [209, 'change-range-all', true, 3, 4],
            [139, 'retreat', false, 4, 4],
        ]);

        w = (await state(page)).world;
        const playerCondIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
        assert.ok(!playerCondIds.includes(137), 'player 137 removed');
        for (const id of [147, 98, 339, 737]) assert.ok(playerCondIds.includes(id), `player condition ${id}`);
        assert.deepEqual(w.creatures.find((c) => c.id === creature.id).conditions, aiBefore.conditions);
        assert.equal(w.battle.pairs.find((p) => p.us === 'player').range, 4);
        assert.equal(w.battle.pairs.find((p) => p.us === aiId).range, 4);
        const pa = w.battle.combatants.find((a) => a.id === 'player');
        for (const id of [147, 98, 339, 737]) assert.ok(pa.conditions.includes(id));
        assert.ok(!pa.conditions.includes(137));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
