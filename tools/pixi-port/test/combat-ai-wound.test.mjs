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

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, battle: w.battle, battleLastCheck: w.battleLastCheck,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters });

test('AI wound transaction uses WoundSystem semantics on AI only and restores every failure path', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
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
        w = (await state(page)).world;
        const playerWoundsBefore = structuredClone(w.wounds);
        const playerVitalsBefore = structuredClone(w.vitals);
        const playerSleepBefore = w.player.sleepDebt;
        const playerInventoryBefore = structuredClone(w.inventory);
        const aiSleepBefore = w.creatures.find((c) => c.id === creature.id).sleepDebt;
        const rolls = new Array(40).fill(0.5);

        const tx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r), [creature.id, rolls]);
        assert.equal(tx.record.status, 'committed');
        assert.equal(tx.record.applied, true);
        assert.equal(tx.record.kind, 'battle-check');
        assert.equal(tx.record.rngDraws, tx.record.rngCommitted);
        assert.ok(tx.record.rngDraws >= 3, 'two MID rolls plus wound location/damage draws');
        assert.equal(tx.record.rngCursor, tx.record.rngDraws);
        assert.equal(tx.record.stateUnchanged, false);
        assert.ok(tx.hit);
        assert.equal(tx.hit.slotId >= 100 && tx.hit.slotId <= 116, true);
        assert.equal(tx.hit.cut > 0, true);
        assert.equal(tx.hit.blunt > 0, true);
        assert.equal(tx.hit.bleed > 0, true);
        assert.equal(tx.hit.pain > 0, true);
        assert.equal(tx.hit.conditions.includes(145), true, 'damage >= 0.5 adds condition 145');
        assert.ok(tx.state);
        assert.equal(tx.state.version, 1);
        assert.equal(tx.state.slots.length, 17);
        const slot = tx.state.slots.find((s) => s.id === tx.hit.slotId);
        assert.ok(slot);
        assert.equal(slot.cut, tx.hit.cut);
        assert.equal(slot.blunt, tx.hit.blunt);
        assert.equal(tx.record.detail.level.cut > 0, true);
        assert.equal(tx.record.detail.level.blunt > 0, true);
        assert.equal(tx.record.detail.cutRoll, 0.5);
        assert.equal(tx.record.detail.bluntRoll, 0.5);

        w = (await state(page)).world;
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.equal(ai.wounds.version, 1);
        assert.equal(ai.wounds.slots.length, 17);
        assert.equal(ai.wounds.slots.find((s) => s.id === tx.hit.slotId).cut, tx.hit.cut);
        assert.equal(ai.conditions.includes(145), true);
        assert.ok(ai.vitals.pain < 1, 'AI pain vital updated by WoundSystem');
        assert.deepEqual(w.wounds, playerWoundsBefore, 'player WoundSystem untouched');
        assert.deepEqual(w.vitals, playerVitalsBefore, 'player vitals untouched');
        assert.deepEqual(w.inventory, playerInventoryBefore, 'player inventory untouched');
        assert.equal(w.player.sleepDebt, playerSleepBefore, 'player fatigue untouched');
        assert.equal(ai.sleepDebt, aiSleepBefore, 'AI fatigue untouched');
        const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.deepEqual(aiActor.conditions, ai.conditions);
        assert.equal(aiActor.asleep, ai.asleep);

        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: true }), creature.id);
        const sleepDebt = (await state(page)).world.creatures.find((c) => c.id === creature.id).sleepDebt;
        const wakeTx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r), [creature.id, rolls]);
        assert.equal(wakeTx.record.status, 'committed');
        w = (await state(page)).world;
        const awakeAi = w.creatures.find((c) => c.id === creature.id);
        assert.equal(awakeAi.asleep, false, 'CauseWound ForceAwake clears Asleep');
        assert.equal(awakeAi.sleepDebt, sleepDebt, 'ForceAwake preserves sleepDebt');
        assert.equal(w.battle.combatants.find((a) => a.id === `ai:${creature.id}`).asleep, false);

        const beforeFault = checkpoint((await state(page)).world);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([id, r, f]) => window.__neoPort.debugCombatTransactionAIWound(id, r, { fault: f }),
                [creature.id, rolls, fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false);
            assert.ok(failed.record.rngDraws >= 3, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.hit, null);
            if (fault === 'apply-throw') assert.match(failed.record.reason, /审计 apply 异常/);
            else assert.match(failed.record.reason, /校验失败/);
            assert.deepEqual(checkpoint((await state(page)).world), beforeFault, fault + ' restores AI wounds/battle/RNG');
        }

        const beforeRefuse = checkpoint((await state(page)).world);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { initialWoundUnresolved: true }), creature.id);
        const refusedInitial = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r), [creature.id, rolls]);
        assert.equal(refusedInitial.record.status, 'refused');
        assert.match(refusedInitial.record.reason, /初始伤口/);
        assert.equal(refusedInitial.record.rngDraws, 0);
        assert.equal(refusedInitial.record.rngCursor, 0);
        assert.equal(refusedInitial.record.stateUnchanged, true);
        assert.equal(refusedInitial.hit, null);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { initialWoundUnresolved: false }), creature.id);
        const refusedMode = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r, { modeId: 999 }),
            [creature.id, rolls]);
        assert.equal(refusedMode.record.status, 'refused');
        assert.match(refusedMode.record.reason, /攻击模式/);
        assert.equal(refusedMode.record.rngDraws, 0);
        assert.equal(refusedMode.record.stateUnchanged, true);
        assert.deepEqual(checkpoint((await state(page)).world), beforeRefuse, 'refusals leave world unchanged');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
