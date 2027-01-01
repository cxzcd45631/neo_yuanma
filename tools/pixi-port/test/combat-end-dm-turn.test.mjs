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
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    return { world: (await state(page)).world, battle: created.battle, creature, rifleUid };
}

const rolls = (head = [], fill = 0.5, count = 160) => {
    const arr = new Array(count).fill(fill);
    head.forEach((v, i) => { arr[i] = v; });
    return arr;
};

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, battle: w.battle, battleLastCheck: w.battleLastCheck,
    battleLastExchange: w.battleLastExchange, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, messages: w.messages, groundByHex: w.groundByHex });

test('post-combat EndDMTurn subset advances clock, player/AI turns, AI timed conditions, wounds and ground decay atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const hit = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r), rolls([0, 0]));
        assert.equal(hit.record.status, 'committed');
        const woundSlot = hit.exchange.attack.wound.slotId;
        let w = (await state(page)).world;
        const aiAfterHit = w.creatures.find((c) => c.id === creature.id);
        assert.equal(aiAfterHit.conditions.includes(145), true);
        assert.equal(Number.isFinite(aiAfterHit.conditionStartMs[145]), true);
        assert.equal(w.battle.roundsResolved, 0);
        const groundUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('97.1')))[0];
        const dropped = await page.evaluate((u) => window.__neoPort.debugMoveItemToGround(u), groundUid);
        assert.ok(dropped && dropped.ok !== false, 'ground item placed');
        w = (await state(page)).world;
        const hexKey = `${w.player.hex.x},${w.player.hex.y}`;
        assert.ok(w.inventory.ground[hexKey].items.find((i) => i.uid === groundUid));
        const groundItemBefore = w.inventory.items.find((i) => i.uid === groundUid);
        assert.ok(groundItemBefore);
        assert.equal(groundItemBefore.durability, 1);
        const before = checkpoint(w);
        const playerSleepBefore = w.player.sleepDebt;
        const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));
        const playerFoodBefore = w.vitals.foodDebt;
        const playerWaterBefore = w.vitals.waterDebt;
        const playerMovesBefore = w.player.movesLeft;
        const reserveBefore = w.player.reserve.remaining;

        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) => window.__neoPort.debugCombatTransactionEndDMTurn(r, { fault: f }),
                [rolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.summary, null, fault);
            if (fault === 'apply-throw') assert.match(failed.record.reason, /审计 apply 异常/);
            else assert.match(failed.record.reason, /校验失败/);
            assert.deepEqual(checkpoint((await state(page)).world), before, fault + ' restores full snapshot/messages/RNG');
        }

        const turn = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls());
        assert.equal(turn.record.kind, 'battle-turn');
        assert.equal(turn.record.status, 'committed');
        assert.equal(turn.record.applied, true);
        assert.equal(turn.record.stateUnchanged, false);
        assert.equal(turn.record.rngDraws, turn.summary.rolls.length);
        assert.equal(turn.record.rngCommitted, turn.record.rngDraws);
        assert.equal(turn.summary.hours, 0.01);
        assert.equal(turn.summary.turnsBefore + 1, turn.summary.turnsAfter);
        assert.equal(turn.summary.roundsBefore + 1, turn.summary.roundsAfter);
        assert.ok(Math.abs((turn.summary.dateAfter.hour - turn.summary.dateBefore.hour) - 0.01) < 1e-9);
        assert.ok(Math.abs((turn.summary.playerSleepDebtAfter - turn.summary.playerSleepDebtBefore) - 0.01) < 1e-9);
        assert.deepEqual(turn.summary.aiConditionUpdate.removed, [], '145 duration 0.011h not expired after 0.01h');
        assert.ok(turn.summary.aiWounds);

        w = (await state(page)).world;
        assert.ok(Math.abs((w.date.hour - before.date.hour) - 0.01) < 1e-9);
        assert.equal(w.turns, before.turns + 1);
        assert.equal(w.battle.roundsResolved, 1);
        assert.ok(Math.abs((w.player.sleepDebt - playerSleepBefore) - 0.01) < 1e-9);
        assert.ok(w.vitals.foodDebt >= playerFoodBefore);
        assert.ok(w.vitals.waterDebt >= playerWaterBefore);
        assert.equal(w.player.movesLeft, playerMovesBefore, 'in-battle EndTurn skips move refill');
        assert.equal(w.player.reserve.remaining, reserveBefore, 'in-battle EndTurn skips reserve update');
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(Math.abs((ai.sleepDebt - aiBefore.sleepDebt) - 0.01) < 1e-9);
        assert.equal(ai.movesLeft, aiBefore.movesLeft, 'in-battle AI EndTurn skips move refill');
        const slotBefore = aiBefore.wounds.slots.find((s) => s.id === woundSlot);
        const slotAfter = ai.wounds.slots.find((s) => s.id === woundSlot);
        assert.ok(slotAfter.cut < slotBefore.cut || slotAfter.blunt < slotBefore.blunt, 'AI wound EndTurn heals/bleeds');
        assert.ok(ai.vitals.blood < aiBefore.vitals.blood, 'unstaunched bleeding loses blood');
        assert.equal(ai.conditions.includes(145), true, 'condition 145 still active before 0.011h');
        assert.equal(ai.conditions.includes(106), true, 'bleeding condition re-added by wound EndTurn');
        assert.equal(Number.isFinite(ai.conditionStartMs[145]), true);
        const playerActor = w.battle.combatants.find((a) => a.id === 'player');
        assert.equal(playerActor.conditions.includes(25), true);
        assert.equal(playerActor.asleep, false);
        const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.deepEqual(aiActor.conditions, ai.conditions);
        assert.equal(aiActor.asleep, ai.asleep);
        assert.equal(aiActor.movesLeft, ai.movesLeft);
        const groundAfter = w.inventory.items.find((i) => i.uid === groundUid);
        assert.ok(groundAfter.durability < 1, 'visible ground item TimeDegrade applied');

        const second = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls());
        assert.equal(second.record.status, 'committed');
        assert.equal(second.summary.aiConditionUpdate.removed.includes(145), true);
        w = (await state(page)).world;
        const aiAfter = w.creatures.find((c) => c.id === creature.id);
        assert.equal(aiAfter.conditions.includes(145), false, '145 expires after cumulative 0.02h');
        assert.equal(aiAfter.conditionStartMs[145], undefined);
        assert.equal(w.battle.roundsResolved, 2);
        const groundAfterSecond = w.inventory.items.find((i) => i.uid === groundUid);
        assert.ok(groundAfterSecond.durability < groundAfter.durability, 'second EndDMTurn TimeDegrade reduces visible ground item durability');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('post-combat EndDMTurn refuses missing battle and fatal targets without RNG; sleeping AI settles EndTurn debt', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await openWorld(page);
            const before = checkpoint((await state(page)).world);
            const refused = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls());
            assert.equal(refused.record.status, 'refused');
            assert.match(refused.record.reason, /战场尚未创建/);
            assert.equal(refused.record.rngDraws, 0);
            assert.equal(refused.record.stateUnchanged, true);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
                asleep: true, conditions: [25, 18], sleepDebt: 20, movesLeft: 0,
            }), creature.id);
            const sleepTurn = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls());
            assert.equal(sleepTurn.record.status, 'committed', sleepTurn.record.reason);
            assert.equal(sleepTurn.summary.hours, 0.01);
            let w = (await state(page)).world;
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.asleep, true, 'sleepDebt remains positive after 0.01h');
            assert.ok(ai.sleepDebt < 20 && ai.sleepDebt > 19.9, 'sleep debt decays while asleep in combat');
            assert.ok(Math.abs(ai.hoursSlept - 0.01) < 1e-9);
            assert.equal(ai.movesLeft, 0, 'condition 18 -100 modifier clamps AP to 0');
            assert.equal(ai.conditions.includes(18), true);
            for (const id of [103, 104, 105, 63, 173, 177, 181, 861]) {
                assert.equal(ai.conditions.includes(id), true, `UpdateStatus pointer ${id}`);
            }
            const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
            assert.equal(aiActor.asleep, true);
            assert.equal(aiActor.movesLeft, 0);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: false, conditions: [25, 2] }), creature.id);
            const beforeFatal = checkpoint((await state(page)).world);
            const refusedFatal = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls());
            assert.equal(refusedFatal.record.status, 'refused');
            assert.match(refusedFatal.record.reason, /致命状态/);
            assert.equal(refusedFatal.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), beforeFatal);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
