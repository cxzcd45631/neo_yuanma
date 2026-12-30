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

async function setupBattle(page, { templateId = 1, setRange = 1 } = {}) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [templateId, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    if (setRange != null) {
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, setRange]), true);
    }
    return { world: (await state(page)).world, battle: created.battle, creature };
}

const rolls = (head = [], fill = 0.5, count = 240) => {
    const arr = new Array(count).fill(fill);
    head.forEach((v, i) => { arr[i] = v; });
    return arr;
};

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, battle: w.battle, battleLastCheck: w.battleLastCheck,
    battleLastExchange: w.battleLastExchange, battleLastAIAttack: w.battleLastAIAttack,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages });

test('AI base-mode melee attack wounds the player, applies AI fatigue and rolls back faults; refuses unresolved paths', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page);
            let w = (await state(page)).world;
            const pair = w.battle.pairs.find((p) => p.us === `ai:${creature.id}`);
            assert.equal(pair.range, 1);
            assert.equal(pair.usSpotted, true);
            assert.equal(pair.themSpotted, true);
            const before = checkpoint(w);
            const playerWoundsBefore = structuredClone(w.wounds);
            const playerVitalsBefore = { blood: w.vitals.blood, immune: w.vitals.immune, pain: w.vitals.pain, coreTemp: w.vitals.coreTemp };
            const aiBefore = structuredClone(w.creatures.find((c) => c.id === creature.id));
            const playerSleepBefore = w.player.sleepDebt;

            for (const fault of ['apply-throw', 'validate-fail']) {
                const failed = await page.evaluate(([id, r, f]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r, { fault: f }),
                    [creature.id, rolls([0, 0]), fault]);
                assert.equal(failed.record.status, 'rolled-back', fault);
                assert.equal(failed.record.applied, false, fault);
                assert.ok(failed.record.rngDraws >= 4, fault);
                assert.equal(failed.record.rngCommitted, 0, fault);
                assert.equal(failed.record.rngCursor, 0, fault);
                assert.equal(failed.record.stateUnchanged, true, fault);
                assert.equal(failed.exchange, null, fault);
                if (fault === 'apply-throw') assert.match(failed.record.reason, /审计 apply 异常/);
                else assert.match(failed.record.reason, /校验失败/);
                assert.deepEqual(checkpoint((await state(page)).world), before, fault + ' restores full snapshot/messages/RNG');
            }

            const refusedWrongMove = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.41', r), [creature.id, rolls([0.5])]);
            assert.equal(refusedWrongMove.record.status, 'refused');
            assert.match(refusedWrongMove.record.reason, /仅结算标准攻击/);
            assert.equal(refusedWrongMove.record.rngDraws, 0);
            assert.equal(refusedWrongMove.record.stateUnchanged, true);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: true }), creature.id);
            const refusedAsleep = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, rolls([0.5])]);
            assert.equal(refusedAsleep.record.status, 'refused');
            assert.match(refusedAsleep.record.reason, /AI 睡眠/);
            assert.equal(refusedAsleep.record.rngDraws, 0);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: false }), creature.id);
            assert.deepEqual(checkpoint((await state(page)).world), before, 'refusals leave world unchanged');

            const hit = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, rolls([0, 0])]);
            assert.equal(hit.record.kind, 'battle-ai-attack');
            assert.equal(hit.record.status, 'committed');
            assert.equal(hit.record.applied, true);
            assert.equal(hit.record.rngDraws, hit.exchange.draws);
            assert.equal(hit.record.rngCommitted, hit.record.rngDraws);
            assert.equal(hit.record.rngCursor, hit.record.rngDraws);
            assert.equal(hit.record.stateUnchanged, false);
            const ex = hit.exchange;
            assert.ok(ex);
            assert.equal(ex.modeId, 7);
            assert.equal(ex.modeType, 0);
            assert.equal(ex.modeRange, 1);
            assert.equal(ex.modeSource, 'base');
            assert.ok(ex.forceAwake);
            assert.equal(ex.forceAwake.roll, 0);
            assert.equal(ex.forceAwake.wasAsleep, false);
            assert.equal(ex.forceAwake.sleepDebtAfter, playerSleepBefore);
            assert.equal(ex.success, true);
            assert.equal(ex.branch, 'normal');
            assert.ok(ex.attack);
            assert.equal(ex.attack.multiplier, 1);
            assert.equal(ex.attack.multiplierReason, 'normal');
            assert.ok(ex.attack.wound);
            assert.equal(ex.attack.wound.slotId >= 100 && ex.attack.wound.slotId <= 116, true);
            assert.equal(ex.attack.wound.cut > 0, true);
            assert.equal(ex.attack.wound.blunt > 0, true);
            assert.deepEqual(ex.attackerConditionsDeferred, []);
            assert.deepEqual(ex.attackerConditionsApplied, []);
            assert.deepEqual(ex.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
                [155, 'just-moved', [98]], [737, 'add', [737]],
            ]);
            assert.deepEqual(ex.pairConditions.map((p) => [p.id, p.effect, p.applied]), [
                [140, 'attack', true], [491, 'faction-rep', true], [491, 'faction-rep', true],
            ]);
            const repHits = ex.pairConditions.filter((p) => p.effect === 'faction-rep');
            assert.equal(repHits[0].detail.delta, -5);
            assert.equal(repHits[0].detail.after, repHits[0].detail.before - 5);
            assert.equal(repHits[1].detail.before, repHits[0].detail.after);
            assert.equal(repHits[1].detail.after, repHits[1].detail.before - 5);
            assert.equal(repHits[1].detail.condition504Added, false);
            assert.equal(ex.discharge.weaponItemUid, null);
            assert.equal(ex.discharge.degradeCalls, 0);
            assert.equal(ex.discharge.chargesRemoved.length, 0);
            assert.equal(ex.fatigue.sleepDebtBefore, aiBefore.sleepDebt);
            assert.equal(ex.fatigue.applied, 3);
            assert.equal(ex.fatigue.sleepDebtAfter, aiBefore.sleepDebt + 3);
            assert.equal(ex.postCheck.usSpottedAfter, true);
            assert.equal(ex.postCheck.flatRoll, null);
            assert.deepEqual(ex.finalTarget.fatalConditions, []);

            w = (await state(page)).world;
            assert.ok(w.messages.length > before.messages.length, 'wound message recorded in world messages');
            assert.deepEqual(w.battleLastAIAttack, ex);
            assert.equal(w.player.sleepDebt, playerSleepBefore, 'player fatigue unchanged');
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.equal(ai.sleepDebt, aiBefore.sleepDebt + 3, 'AI attacker fatigue applied');
            assert.deepEqual(ai.conditions, [...aiBefore.conditions, 98, 737, 504], 'AI us conditions and 504 applied');
            const finalRep = repHits[repHits.length - 1].detail;
            assert.equal(w.playerFactionRep[String(finalRep.actorFaction)], finalRep.after, 'pair 491 changed player faction rep');
            assert.deepEqual(ai.wounds, aiBefore.wounds, 'AI wounds untouched');
            const playerWound = w.wounds.find((x) => x.id === ex.attack.wound.slotId);
            assert.ok(playerWound);
            assert.equal(playerWound.cut, ex.attack.wound.cut);
            assert.equal(playerWound.blunt, ex.attack.wound.blunt);
            assert.notDeepEqual(w.wounds, playerWoundsBefore, 'player wound system changed');
            assert.deepEqual({ blood: w.vitals.blood, immune: w.vitals.immune, pain: w.vitals.pain, coreTemp: w.vitals.coreTemp }, { ...playerVitalsBefore, pain: w.vitals.pain });
            const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
            assert.deepEqual(aiActor.conditions, ai.conditions);
            assert.equal(aiActor.modeId, 7);
            assert.equal(aiActor.modeType, 0);
            assert.equal(aiActor.modeRange, 1);
            assert.equal(aiActor.moveLastId, '90.33');
            assert.equal(aiActor.targetLastId, 'player');
            const playerActor = w.battle.combatants.find((a) => a.id === 'player');
            assert.deepEqual(playerActor.conditions, ex.finalTarget.conditions);
            assert.equal(playerActor.asleep, false);

            await page.evaluate(() => window.__neoPort.debugWorldAddCondition(561));
            w = (await state(page)).world;
            const beforeMiss = checkpoint(w);
            const aiBeforeMiss = structuredClone(w.creatures.find((c) => c.id === creature.id));
            const miss = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, rolls([0.5, 0.99])]);
            assert.equal(miss.record.status, 'committed');
            assert.equal(miss.exchange.success, false);
            assert.equal(miss.exchange.attack, null);
            assert.equal(miss.exchange.discharge.weaponItemUid, null);
            assert.deepEqual(miss.exchange.usConditionsApplied.map((c) => [c.id, c.effect, c.added]), [
                [147, 'add', [147]], [155, 'just-moved', [98]], [737, 'add', [737]],
            ]);
            assert.deepEqual(miss.exchange.pairConditions.map((p) => [p.id, p.effect, p.applied]), [
                [156, 'discharge', true], [491, 'faction-rep', true], [491, 'faction-rep', true],
            ]);
            assert.equal(miss.exchange.fatigue.sleepDebtAfter, aiBeforeMiss.sleepDebt + 3);
            w = (await state(page)).world;
            assert.deepEqual(w.wounds, beforeMiss.wounds, 'miss does not wound player');
            const aiAfterMiss = w.creatures.find((c) => c.id === creature.id);
            assert.deepEqual(aiAfterMiss.conditions, [...aiBeforeMiss.conditions, 147], 'AI fail us conditions applied');
            assert.equal(aiAfterMiss.sleepDebt, aiBeforeMiss.sleepDebt + 3);
            const missRep = miss.exchange.pairConditions.filter((p) => p.effect === 'faction-rep');
            assert.equal(w.playerFactionRep[String(missRep[1].detail.actorFaction)], missRep[1].detail.after);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, { setRange: null });
            const before = checkpoint((await state(page)).world);
            const outOfRange = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, rolls([0.5])]);
            assert.equal(outOfRange.record.status, 'refused');
            assert.match(outOfRange.record.reason, /AI 行动不可用/);
            assert.equal(outOfRange.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page, { templateId: 2 });
            const before = checkpoint((await state(page)).world);
            const refusedEquip = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, rolls([0.5])]);
            assert.equal(refusedEquip.record.status, 'refused');
            assert.match(refusedEquip.record.reason, /初始宝物表|装备映射|初始装备/);
            assert.equal(refusedEquip.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
