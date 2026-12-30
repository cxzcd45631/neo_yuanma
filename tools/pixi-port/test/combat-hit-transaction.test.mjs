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

async function setupRifleBattle(page, { playerLight = true, aiAsleep = false, aiConditions = [25] } = {}) {
    let w = await openWorld(page);
    if (playerLight) await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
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
    const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
    await page.evaluate(([id, conds, asleep]) => window.__neoPort.debugCreaturePatch(id,
        { conditions: conds, asleep }), [creature.id, aiConditions, aiAsleep]);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    return { world: (await state(page)).world, battle: created.battle, creature, rifleUid, ammoUid };
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, battle: w.battle, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, blocked: w.blocked, pendingEncounters: w.pendingEncounters });

test('hit/miss transaction commits only success roll, fatigue and move bookkeeping and rolls back faults', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const setup = await setupRifleBattle(page);
        const { battle, creature, rifleUid, ammoUid } = setup;
        let w = (await state(page)).world;
        const pair = battle.pairs.find((p) => p.us === 'player');
        assert.equal(pair.usSpotted, true);
        assert.equal(pair.themSpotted, true);
        const playerActor = battle.combatants.find((a) => a.id === 'player');
        assert.equal(playerActor.modeItemUid, rifleUid);
        const sleepBefore = w.player.sleepDebt;
        const ammoBefore = structuredClone(w.inventory.items.find((i) => i.uid === ammoUid));
        const rifleBefore = structuredClone(w.inventory.items.find((i) => i.uid === rifleUid));
        const woundsBefore = structuredClone(w.wounds);
        const creatureBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));

        const hit = await page.evaluate(() => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', [0.0]));
        assert.equal(hit.record.kind, 'battle-check');
        assert.equal(hit.record.status, 'committed');
        assert.equal(hit.record.applied, true);
        assert.equal(hit.record.rngDraws, 1);
        assert.equal(hit.record.rngCommitted, 1);
        assert.equal(hit.record.rngCursor, 1);
        assert.equal(hit.record.stateUnchanged, false, 'fatigue sleep debt commits');
        assert.ok(hit.check);
        assert.equal(hit.check.success, true);
        assert.equal(hit.check.branch, 'normal');
        assert.equal(hit.check.attackType, 1);
        assert.equal(hit.check.modifier, 1);
        assert.equal(hit.check.chance > 0, true);
        assert.equal(hit.check.chance <= 1, true);
        assert.deepEqual(hit.check.rolls, [0]);
        assert.equal(hit.check.draws, 1);
        assert.equal(hit.check.fatigue, 1);
        assert.equal(hit.check.fatigueModifier, 1);
        assert.equal(hit.check.fatigueApplied, 1);
        assert.equal(hit.check.sleepDebtBefore, sleepBefore);
        assert.equal(hit.check.sleepDebtAfter, sleepBefore + 1);
        assert.equal(hit.check.actorModeId, 2);
        assert.equal(hit.check.actorModeItemUid, rifleUid);
        assert.equal(hit.check.pairRange, pair.range);
        assert.equal(hit.check.formula.type, 1);
        assert.equal(hit.check.formula.defense, 0);
        assert.equal(hit.check.formula.range, pair.range * 2, 'ranged without condition 87 doubles effective range');
        w = (await state(page)).world;
        assert.deepEqual(w.battleLastCheck, hit.check);
        assert.equal(w.player.sleepDebt, sleepBefore + 1);
        const actorAfter = w.battle.combatants.find((a) => a.id === 'player');
        assert.equal(actorAfter.moveLastId, '90.41');
        assert.equal(actorAfter.targetLastId, `ai:${creature.id}`);
        assert.equal(w.battle.roundsResolved, 0, 'no battle round is settled yet');
        assert.deepEqual(w.inventory.items.find((i) => i.uid === ammoUid), ammoBefore, 'ammo is not discharged yet');
        assert.deepEqual(w.inventory.items.find((i) => i.uid === rifleUid), rifleBefore, 'weapon durability unchanged');
        assert.deepEqual(w.wounds, woundsBefore, 'no target wound applied yet');
        assert.deepEqual(w.creatures.find((c) => c.id === creature.id), creatureBefore, 'no creature wound/condition applied');
        assert.equal(w.battle.cover, battle.cover);
        assert.equal(w.battle.ground, battle.ground);
        assert.deepEqual(w.battle.pairs, battle.pairs);

        const chance = hit.check.chance;
        const missRoll = Math.min(0.999999, chance + 0.01);
        assert.ok(missRoll > chance);
        const miss = await page.evaluate((roll) => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', [roll]), missRoll);
        assert.equal(miss.record.status, 'committed');
        assert.equal(miss.check.success, false);
        assert.equal(miss.check.branch, 'normal');
        assert.equal(miss.check.chance, chance);
        assert.equal(miss.record.rngDraws, 1);
        assert.equal(miss.record.rngCommitted, 1);
        assert.equal(miss.check.sleepDebtAfter, sleepBefore + 2);
        const boundary = await page.evaluate((roll) => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', [roll]), chance);
        assert.equal(boundary.record.status, 'committed');
        assert.equal(boundary.check.success, true, 'CheckAttack succeeds when roll <= chance');
        assert.equal(boundary.check.sleepDebtAfter, sleepBefore + 3);

        const beforeFault = checkpoint((await state(page)).world);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate((f) => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', [0.0], f), fault);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.record.rngDraws, 1, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.check, null);
            if (fault === 'apply-throw') assert.match(failed.record.reason, /审计 apply 异常/);
            else assert.match(failed.record.reason, /校验失败/);
            assert.deepEqual(checkpoint((await state(page)).world), beforeFault, fault + ' restores full snapshot and RNG');
        }

        const refusedAi = await page.evaluate((id) => window.__neoPort.debugCombatTransactionAttackCheck(id, '90.33', [0.5]), creature.id);
        assert.equal(refusedAi.record.status, 'refused');
        assert.equal(refusedAi.record.rngDraws, 0);
        assert.equal(refusedAi.record.rngCursor, 0);
        assert.equal(refusedAi.record.stateUnchanged, true);
        assert.match(refusedAi.record.reason, /AI 命中/);
        assert.equal(refusedAi.check, null);
        const refusedRetreat = await page.evaluate(() => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.10', [0.5]));
        assert.equal(refusedRetreat.record.status, 'refused');
        assert.match(refusedRetreat.record.reason, /行动不可用/);
        assert.equal(refusedRetreat.record.rngDraws, 0);
        assert.equal(refusedRetreat.record.stateUnchanged, true);
        const refusedChance = await page.evaluate(() => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.43', [0.5]));
        assert.equal(refusedChance.record.status, 'refused');
        assert.match(refusedChance.record.reason, /chance-not-committed/);
        assert.equal(refusedChance.record.rngDraws, 0);
        assert.deepEqual(checkpoint((await state(page)).world), beforeFault);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('hit/miss transaction resolves sleeping awareness and unspotted auto-hit branches', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { battle, creature } = await setupRifleBattle(page, { playerLight: true, aiAsleep: true });
            const pair = battle.pairs.find((p) => p.us === 'player');
            assert.equal(pair.usSpotted, false, 'sleeping observer cannot see');
            const sleepHit = await page.evaluate(() => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', [0.99]));
            assert.equal(sleepHit.record.status, 'committed');
            assert.equal(sleepHit.check.success, true);
            assert.equal(sleepHit.check.branch, 'sleep-awake');
            assert.equal(sleepHit.check.chance, null);
            assert.deepEqual(sleepHit.check.rolls, [0.99]);
            assert.equal(sleepHit.check.draws, 1);
            assert.equal(sleepHit.record.rngDraws, 1);
            assert.equal(sleepHit.record.rngCommitted, 1);
            const wakeThenHit = await page.evaluate(() => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', [0.05, 0.0]));
            assert.equal(wakeThenHit.record.status, 'committed');
            assert.equal(wakeThenHit.check.branch, 'unspotted', 'awareness <= threshold then unspotted auto-hit');
            assert.deepEqual(wakeThenHit.check.rolls, [0.05]);
            assert.equal(wakeThenHit.check.draws, 1);
            assert.equal(wakeThenHit.check.success, true);
            assert.equal(wakeThenHit.check.chance, null);
            assert.equal(wakeThenHit.record.rngDraws, 1);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { battle } = await setupRifleBattle(page, { playerLight: false, aiAsleep: false });
            const pair = battle.pairs.find((p) => p.us === 'player');
            assert.equal(pair.usSpotted, false, 'AI cannot detect unlit player in this setup');
            const unspotted = await page.evaluate(() => window.__neoPort.debugCombatTransactionAttackCheck('player', '90.41', []));
            assert.equal(unspotted.record.status, 'committed');
            assert.equal(unspotted.check.success, true);
            assert.equal(unspotted.check.branch, 'unspotted');
            assert.equal(unspotted.check.chance, null);
            assert.deepEqual(unspotted.check.rolls, []);
            assert.equal(unspotted.check.draws, 0);
            assert.equal(unspotted.record.rngDraws, 0);
            assert.equal(unspotted.record.rngCommitted, 0);
            assert.equal(unspotted.record.rngCursor, 0);
            assert.equal(unspotted.check.sleepDebtAfter, unspotted.check.sleepDebtBefore + 1);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
