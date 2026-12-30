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

async function setupRifleBattle(page, { templateId = 1, aiConditions = [25], aiAsleep = false, playerLight = true } = {}) {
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
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [templateId, x, y]);
    await page.evaluate(([id, conds, asleep]) => window.__neoPort.debugCreaturePatch(id,
        { conditions: conds, asleep }), [creature.id, aiConditions, aiAsleep]);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    return { world: (await state(page)).world, battle: created.battle, creature, rifleUid, ammoUid };
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, battle: w.battle, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters });

const rolls = (head, fill = 0.5, count = 240) => {
    const arr = new Array(count).fill(fill);
    head.forEach((v, i) => { arr[i] = v; });
    return arr;
};

test('player attack commits wound, discharge, weapon degrade and fatigue; refuses unsupported branches and rolls back faults', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { battle, creature, rifleUid, ammoUid } = await setupRifleBattle(page);
            let w = (await state(page)).world;
            const pair = battle.pairs.find((p) => p.us === 'player');
            assert.equal(pair.usSpotted, true);
            const playerWoundsBefore = structuredClone(w.wounds);
            const playerVitalsBefore = { blood: w.vitals.blood, immune: w.vitals.immune, pain: w.vitals.pain, coreTemp: w.vitals.coreTemp };
            const playerConditionsBefore = structuredClone(w.state.conditions);
            const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));
            const sleepBefore = w.player.sleepDebt;
            const beforeFault = checkpoint(w);

            for (const fault of ['apply-throw', 'validate-fail']) {
                const failed = await page.evaluate(([id, r, f]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r, { fault: f }),
                    [creature.id, rolls([0, 0]), fault]);
                assert.equal(failed.record.status, 'rolled-back', fault);
                assert.equal(failed.record.applied, false, fault);
                assert.ok(failed.record.rngDraws >= 4, fault);
                assert.equal(failed.record.rngCommitted, 0, fault);
                assert.equal(failed.record.rngCursor, 0, fault);
                assert.equal(failed.record.stateUnchanged, true, fault);
                assert.equal(failed.check, null, fault);
                assert.equal(failed.exchange, null, fault);
                if (fault === 'apply-throw') assert.match(failed.record.reason, /审计 apply 异常/);
                else assert.match(failed.record.reason, /校验失败/);
                assert.deepEqual(checkpoint((await state(page)).world), beforeFault, fault + ' restores full snapshot and RNG');
            }

            const refusedAi = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionPlayerAttack(id, '90.33', r), [creature.id, rolls([0.5])]);
            assert.equal(refusedAi.record.status, 'refused');
            assert.match(refusedAi.record.reason, /AI 攻击/);
            assert.equal(refusedAi.record.rngDraws, 0);
            assert.equal(refusedAi.record.stateUnchanged, true);
            const refusedMove = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.43', r), rolls([0.5]));
            assert.equal(refusedMove.record.status, 'refused');
            assert.match(refusedMove.record.reason, /阶段八仅结算/);
            assert.equal(refusedMove.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), beforeFault, 'refusals leave world unchanged');

            const hit = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r), [rolls([0, 0])]);
            assert.equal(hit.record.kind, 'battle-attack');
            assert.equal(hit.record.status, 'committed');
            assert.equal(hit.record.applied, true);
            assert.equal(hit.record.rngDraws, hit.exchange.draws);
            assert.equal(hit.record.rngCommitted, hit.record.rngDraws);
            assert.equal(hit.record.rngCursor, hit.record.rngDraws);
            assert.equal(hit.record.stateUnchanged, false);
            assert.ok(hit.check);
            assert.equal(hit.check.success, true);
            assert.equal(hit.check.branch, 'normal');
            assert.equal(hit.check.attackType, 1);
            assert.equal(hit.check.fatigueApplied, 1);
            const ex = hit.exchange;
            assert.ok(ex);
            assert.ok(ex.forceAwake);
            assert.equal(ex.forceAwake.roll, 0);
            assert.equal(ex.forceAwake.wasAsleep, false);
            assert.equal(ex.forceAwake.sleepDebtBefore, aiBefore.sleepDebt);
            assert.equal(ex.forceAwake.sleepDebtAfter, aiBefore.sleepDebt);
            assert.equal(ex.success, true);
            assert.ok(ex.attack);
            assert.equal(ex.attack.oldUsSpotted, true);
            assert.equal(ex.attack.spottedRoll, 0.5);
            assert.equal(ex.attack.newUsSpotted, false);
            assert.equal(ex.attack.multiplier, 1);
            assert.equal(ex.attack.multiplierReason, 'normal');
            assert.ok(ex.attack.wound);
            assert.equal(ex.attack.wound.slotId >= 100 && ex.attack.wound.slotId <= 116, true);
            assert.deepEqual(ex.attackerConditionsDeferred, []);
            assert.deepEqual(ex.attackerConditionsApplied.map((c) => [c.id, c.chance, c.roll, c.success, c.applied, c.effect, c.added]), [
                [211, 1, 0.5, true, true, 'add', [211]],
            ]);
            assert.deepEqual(ex.usConditionsDeferred, []);
            assert.deepEqual(ex.themConditionsDeferred, []);
            assert.deepEqual(ex.pairConditions.map((p) => [p.id, p.effect, p.applied]), [
                [140, 'attack', true], [491, 'faction-rep', true], [491, 'faction-rep', true],
            ]);
            const repHits = ex.pairConditions.filter((p) => p.effect === 'faction-rep');
            assert.equal(repHits[0].detail.delta, -5);
            assert.equal(repHits[0].detail.after, repHits[0].detail.before - 5);
            assert.equal(repHits[1].detail.before, repHits[0].detail.after);
            assert.equal(repHits[1].detail.after, repHits[1].detail.before - 5);
            assert.equal(repHits[1].detail.targetId, `ai:${creature.id}`);
            assert.ok(ex.discharge);
            assert.equal(ex.discharge.weaponItemUid, rifleUid);
            assert.equal(ex.discharge.weaponDurabilityBefore, 1);
            assert.equal(ex.discharge.weaponDurabilityAfter, 0.98);
            assert.equal(ex.discharge.degradeCalls, 2);
            assert.equal(ex.discharge.extraDegrade, true);
            assert.equal(ex.discharge.chargesRemoved.length, 1);
            assert.equal(ex.discharge.chargesRemoved[0].defId, '10.0');
            assert.equal(ex.discharge.chargesRemoved[0].uid, ammoUid);
            assert.equal(ex.fatigue.sleepDebtBefore, sleepBefore);
            assert.equal(ex.fatigue.sleepDebtAfter, sleepBefore + 1);
            assert.equal(ex.postCheck.usSpottedAfter, true, 'post check recomputes AI sight and sees lit player');
            assert.equal(ex.postCheck.recomputed, true);
            assert.equal(ex.postCheck.flatRoll, null);
            assert.equal(ex.finalTarget.woundsVersion, 1);
            assert.deepEqual(ex.finalTarget.fatalConditions, []);

            w = (await state(page)).world;
            assert.deepEqual(w.battleLastCheck, hit.check);
            assert.deepEqual(w.battleLastExchange, ex);
            assert.equal(w.player.sleepDebt, sleepBefore + 1);
            assert.deepEqual(w.wounds, playerWoundsBefore, 'player wound system untouched');
            assert.deepEqual({ blood: w.vitals.blood, immune: w.vitals.immune, pain: w.vitals.pain, coreTemp: w.vitals.coreTemp }, playerVitalsBefore, 'player vitals untouched');
            const beforeCondIds = playerConditionsBefore.map((c) => c.id);
            const addedCondIds = w.state.conditions.map((c) => c.id).filter((id) => !beforeCondIds.includes(id));
            assert.deepEqual(addedCondIds, [211], 'attackerConditions applied condition 211 to player');
            const rifle = w.inventory.items.find((i) => i.uid === rifleUid);
            assert.equal(rifle.durability, 0.98);
            assert.equal(w.inventory.items.some((i) => i.uid === ammoUid), false, 'ammo consumed');
            assert.equal(rifle.contents.includes(ammoUid), false);
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.wounds.version, 1);
            assert.equal(ai.wounds.slots.find((s) => s.id === ex.attack.wound.slotId).cut, ex.attack.wound.cut);
            assert.equal(ai.conditions.includes(145), true);
            assert.equal(ai.asleep, false);
            assert.equal(ai.sleepDebt, aiBefore.sleepDebt, 'AI fatigue not changed by player attack');
            const finalRep = repHits[repHits.length - 1].detail;
            assert.equal(ai.factionRep[String(finalRep.actorFaction)], finalRep.after, 'pair 491 changed target AI faction rep');
            const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
            assert.deepEqual(aiActor.conditions, ai.conditions);
            assert.equal(aiActor.asleep, ai.asleep);
            const playerActor = w.battle.combatants.find((a) => a.id === 'player');
            assert.ok(playerActor.conditions.includes(211));
            assert.equal(playerActor.moveLastId, '90.41');
            assert.equal(playerActor.targetLastId, `ai:${creature.id}`);
            assert.equal(playerActor.chargesLeft, 0);
            assert.equal(w.battle.roundsResolved, 0, 'no battle turn/time settlement in Stage 8');

            const ammo2 = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
            assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammo2, rifleUid])).ok);
            const beforeMiss = (await state(page)).world;
            const aiBeforeMiss = structuredClone(beforeMiss.creatures.find((c) => c.id === creature.id));
            const sleepBeforeMiss = beforeMiss.player.sleepDebt;
            const chance = hit.check.chance;
            const missRoll = Math.min(0.999999, chance + 0.01);
            assert.ok(missRoll > chance);
            const miss = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r),
                [rolls([0.5, missRoll])]);
            assert.equal(miss.record.status, 'committed');
            assert.equal(miss.check.success, false);
            assert.equal(miss.exchange.attack, null);
            assert.equal(miss.exchange.discharge.degradeCalls, 2);
            assert.equal(miss.exchange.discharge.chargesRemoved[0].uid, ammo2);
            assert.deepEqual(miss.exchange.attackerConditionsApplied, [], 'miss skips AttackMode.ApplyConditions');
            assert.deepEqual(miss.exchange.pairConditions.map((p) => [p.id, p.effect, p.applied]), [
                [156, 'discharge', true], [423, 'scatter-missile', true],
                [491, 'faction-rep', true], [491, 'faction-rep', true],
            ]);
            assert.equal(miss.exchange.fatigue.sleepDebtAfter, sleepBeforeMiss + 1);
            w = (await state(page)).world;
            assert.equal(w.inventory.items.find((i) => i.uid === rifleUid).durability, 0.96);
            assert.equal(w.inventory.items.some((i) => i.uid === ammo2), false);
            const missRep = miss.exchange.pairConditions.filter((p) => p.effect === 'faction-rep');
            const stripRep = ({ factionRep, ...rest }) => rest;
            const aiAfterMiss = w.creatures.find((c) => c.id === creature.id);
            assert.deepEqual(stripRep(aiAfterMiss), stripRep(aiBeforeMiss), 'miss does not wound target');
            assert.equal(aiAfterMiss.factionRep[String(missRep[1].detail.actorFaction)], missRep[1].detail.after);
            assert.deepEqual(w.wounds, playerWoundsBefore);
            const ammo3 = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
            assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammo3, rifleUid])).ok);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 2] }), creature.id);
            const beforeFatal = checkpoint((await state(page)).world);
            const refusedFatal = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r), rolls([0, 0]));
            assert.equal(refusedFatal.record.status, 'refused');
            assert.match(refusedFatal.record.reason, /致命状态/);
            assert.equal(refusedFatal.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), beforeFatal);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { battle, creature } = await setupRifleBattle(page, { aiConditions: [25, 18], aiAsleep: true, playerLight: false });
            let w = (await state(page)).world;
            const pair = battle.pairs.find((p) => p.us === 'player');
            assert.equal(pair.usSpotted, false);
            const sleepDebtBefore = w.creatures.find((c) => c.id === creature.id).sleepDebt;
            const playerSleep = w.player.sleepDebt;
            const hit = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r),
                [rolls([0.5, 0.5, 0.5])]);
            assert.equal(hit.record.status, 'committed');
            const ex = hit.exchange;
            assert.equal(hit.check.branch, 'unspotted');
            assert.equal(ex.forceAwake.wasAsleep, true);
            assert.equal(ex.forceAwake.clearedAsleep, true);
            assert.equal(ex.forceAwake.removedCondition18, true);
            assert.equal(ex.forceAwake.sleepDebtAfter, sleepDebtBefore, 'ForceAwake preserves AI sleep debt');
            assert.equal(ex.attack.oldUsSpotted, false);
            assert.equal(ex.attack.multiplier, 2);
            assert.equal(ex.attack.multiplierReason, 'unspotted');
            assert.equal(ex.attack.wound.cut > 0, true);
            w = (await state(page)).world;
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.asleep, false);
            assert.equal(ai.conditions.includes(18), false);
            assert.equal(ai.sleepDebt, sleepDebtBefore);
            assert.equal(ai.movesLeft, 3, 'Asleep setter restores moves from template movesPerTurn');
            const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
            assert.equal(aiActor.asleep, false);
            assert.equal(aiActor.conditions.includes(18), false);
            assert.equal(w.player.sleepDebt, playerSleep + 1);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupRifleBattle(page, { templateId: 2 });
            const before = checkpoint((await state(page)).world);
            const refused = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r), rolls([0, 0]));
            assert.equal(refused.record.status, 'refused');
            assert.match(refused.record.reason, /初始宝物表|装备映射|初始装备/);
            assert.equal(refused.record.rngDraws, 0);
            assert.equal(refused.record.stateUnchanged, true);
            assert.equal(refused.check, null);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
