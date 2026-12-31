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

function lcgSequence(trial, length = 240) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, battleLastAIDeath: w.battleLastAIDeath,
    battleLastAISelection: w.battleLastAISelection, battleLastExchangeOrder: w.battleLastExchangeOrder,
    battleLastResponse: w.battleLastResponse, battleRoundLog: w.battleRoundLog,
    combatEncounterQueue: w.combatEncounterQueue, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, messages: w.messages, unsupported: w.unsupported,
    playerFactionRep: w.playerFactionRep,
});

async function clearGroundToRemote(page) {
    const w = (await state(page)).world;
    const hk = `${w.player.hex.x},${w.player.hex.y}`;
    const pre = (w.inventory.ground[hk]?.items ?? []).map((i) => i.uid);
    if (pre.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await state(page)).world.inventory.ground['5,5'].containerUid;
    for (const uid of pre) {
        const r = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(r.ok, true, `relocate pre-existing ground item ${uid}`);
    }
}

async function setupDeathBattle(page, templateId = 1) {
    let w = await openWorld(page);
    await clearGroundToRemote(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [templateId, x, y]);
    assert.ok(creature);
    await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, {
        conditions, asleep: false,
    }), [creature.id, [25, 50, 60, 149, 151, 498, 157, ...(templateId === 2 ? [535] : [])]]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(0.9, 0.1)), true);
    const ai = (await state(page)).world.creatures.find((c) => c.id === creature.id);
    assert.ok(ai);
    await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions }),
        [creature.id, [...ai.conditions, 9]]);
    return { creature, x, y, world: (await state(page)).world };
}

async function fillContainerUntilBlocked(page, targetUid) {
    return page.evaluate((target) => {
        const api = window.__neoPort;
        for (let i = 0; i < 200; i++) {
            const dummy = api.debugCreateItemForTest('16.1', 1)[0];
            const r = api.debugMoveItemToContainer(dummy, target, { auto: true });
            if (!r || !r.ok) {
                api.debugConsumeInstance(dummy);
                return { placed: i, blocked: true, targetUid: target };
            }
        }
        return { placed: 200, blocked: false, targetUid: target };
    }, targetUid);
}

test('single AI death settles nCorpseID corpse treasure onto ground, removes AI from battle/map and preserves player state', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, x, y } = await setupDeathBattle(page, 1);
        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(260, 160);
        const spy = await page.evaluate((r) => {
            const orig = Math.random;
            let calls = 0;
            Math.random = () => { calls++; return 0.42; };
            try {
                return { calls, res: window.__neoPort.debugCombatTransactionAIDeath(r) };
            } finally { Math.random = orig; }
        }, rolls);
        assert.equal(spy.calls, 0, 'AI death settlement consumes only transaction RNG');
        const res = spy.res;
        assert.equal(res.record.kind, 'battle-ai-death');
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.applied, true);
        assert.equal(res.record.rngDraws, res.record.rngCommitted);
        assert.equal(res.record.rngCursor, res.record.rngDraws);
        const s = res.settlement;
        assert.ok(s);
        assert.equal(s.creatureId, creature.id);
        assert.equal(s.templateId, 1);
        assert.equal(s.corpseId, 396);
        assert.deepEqual(s.steps.map((step) => step.step), [
            'death-state', 'remove-ai', 'generate-treasure', 'drop-items',
            'capacity', 'cleanup-battle', 'update-world',
        ]);
        assert.equal(s.deathState.alive, false);
        assert.equal(s.deathState.removedFromBattle, true);
        assert.equal(s.deathState.removedFromMap, true);
        assert.deepEqual(s.deathState.fatalConditions, [9]);
        assert.deepEqual(s.battleBefore.combatants, ['player', `ai:${creature.id}`]);
        assert.deepEqual(s.battleAfter, { closed: true, combatants: [], pairCount: 0 });
        assert.equal(s.corpseTreasure.tableId, 396);
        assert.deepEqual(s.corpseTreasure.generated.map((item) => item.defId), ['16.1']);
        assert.equal(s.corpseTreasure.generatedUids.length, 1);
        assert.equal(s.drops.length, 1);
        const drop = s.drops[0];
        assert.equal(drop.uid, s.corpseTreasure.generatedUids[0]);
        assert.equal(drop.defId, '16.1');
        assert.equal(drop.source, 'corpse-treasure');
        assert.equal(drop.placedIn, 'ground');
        assert.equal(drop.containerDefId, '93.4');
        assert.equal(s.capacity.groundBefore, 0);
        assert.equal(s.capacity.groundAfter, 1);
        assert.equal(s.draws, s.rolls.length);
        assert.deepEqual(s.rolls, rolls.slice(0, s.draws));
        assert.equal(s.rolls.length > 0, true);
        assert.equal(s.postCombat.condition376Added, true);
        assert.ok(s.postCombat.playerConditionsAfter.includes(376));

        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.state.alive, true);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        assert.deepEqual(w.wounds, before.wounds);
        assert.deepEqual(w.vitals, before.vitals);
        assert.deepEqual(w.date, before.date);
        assert.equal(w.turns, before.turns);
        assert.equal(w.player.ap.left, before.player.ap.left);
        assert.deepEqual(w.battleLastAIDeath, s);
        assert.equal(w.battleDebug.lastAIDeath.creatureId, creature.id);
        assert.equal(w.battleDebug.lastAIDeath.dropCount, 1);
        const ground = w.inventory.ground[`${x},${y}`];
        assert.ok(ground);
        assert.ok(ground.items.some((item) => item.uid === drop.uid && item.defId === '16.1'));
        const droppedItem = w.inventory.items.find((item) => item.uid === drop.uid);
        assert.ok(droppedItem);
        assert.equal(droppedItem.location.containerUid, ground.containerUid);
        assert.equal(droppedItem.defId, '16.1');
        assert.ok(w.messages.some((m) => m.text.includes('死亡')));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('ground full overflows corpse loot into camp with capacity record and world cleanup', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, x, y } = await setupDeathBattle(page, 1);
        await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1));
        const groundUid = (await state(page)).world.inventory.ground[`${x},${y}`].containerUid;
        const groundFill = await fillContainerUntilBlocked(page, groundUid);
        assert.equal(groundFill.blocked, true, `ground filled after ${groundFill.placed} corpses`);
        assert.ok(groundFill.placed >= 3);
        const camp = await page.evaluate(() => window.__neoPort.debugCampDiscover('12.3'));
        assert.ok(camp && camp.added === true);
        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(261, 160);
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const s = res.settlement;
        assert.equal(s.drops.length, 1);
        assert.equal(s.drops[0].defId, '16.1');
        assert.equal(s.drops[0].placedIn, 'camp');
        assert.equal(s.drops[0].containerUid, camp.uid);
        assert.equal(s.drops[0].containerDefId, '12.3');
        assert.equal(s.capacity.groundBefore, groundFill.placed + 1);
        assert.equal(s.capacity.groundAfter, s.capacity.groundBefore, 'ground unchanged when full');
        assert.equal(s.capacity.campBefore, 0);
        assert.equal(s.capacity.campAfter, 1);
        assert.equal(s.capacity.campContentsBefore, 0);
        assert.equal(s.capacity.campContentsAfter, 1);
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        assert.deepEqual(w.wounds, before.wounds);
        assert.deepEqual(w.vitals, before.vitals);
        assert.deepEqual(w.date, before.date);
        assert.equal(w.turns, before.turns);
        assert.ok(w.inventory.ground[`${x},${y}`].items.some((item) => item.uid === s.drops[0].uid) === false,
            'corpse not in full ground');
        const campItem = w.inventory.items.find((item) => item.uid === s.drops[0].uid);
        assert.ok(campItem);
        assert.equal(campItem.location.containerUid, camp.uid);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('ground and camp full overflow fails atomically with full rollback, then a freed ground accepts the drop', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, x, y } = await setupDeathBattle(page, 1);
        await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1));
        const groundUid = (await state(page)).world.inventory.ground[`${x},${y}`].containerUid;
        const groundFill = await fillContainerUntilBlocked(page, groundUid);
        assert.equal(groundFill.blocked, true);
        const camp = await page.evaluate(() => window.__neoPort.debugCampDiscover('12.3'));
        assert.ok(camp && camp.added === true);
        const campFill = await fillContainerUntilBlocked(page, camp.uid);
        assert.equal(campFill.blocked, true, `camp filled after ${campFill.placed} corpses`);
        assert.ok(campFill.placed >= 3);
        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(261, 160);
        const full = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(full.record.kind, 'battle-ai-death');
        assert.equal(full.record.status, 'rolled-back', JSON.stringify(full.settlement?.drops ?? full.record.reason));
        assert.equal(full.record.applied, false);
        assert.match(full.record.reason, /地面与营地空间不足/);
        assert.ok(full.record.rngDraws > 0);
        assert.equal(full.record.rngCommitted, 0);
        assert.equal(full.record.rngCursor, 0);
        assert.equal(full.record.stateUnchanged, true);
        assert.equal(full.settlement, null);
        const afterFail = (await state(page)).world;
        assert.deepEqual(checkpoint(afterFail), before, 'capacity failure restores world, AI, battle and inventory');
        assert.equal(afterFail.creatures.some((c) => c.id === creature.id), true);
        assert.ok(afterFail.battle);
        assert.equal(afterFail.battleLastAIDeath, null);

        const groundBefore = (await state(page)).world.inventory.ground[`${x},${y}`];
        const fillerUid = groundBefore.items.find((item) => item.defId === '16.1').uid;
        const moved = await page.evaluate(([uid]) => window.__neoPort.debugMoveItemToGround(uid, '5,5'), [fillerUid]);
        assert.equal(moved.ok, true, 'free one ground corpse slot');
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.settlement.drops.length, 1);
        assert.equal(res.settlement.drops[0].placedIn, 'ground');
        assert.equal(res.settlement.drops[0].defId, '16.1');
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.ok(w.inventory.ground[`${x},${y}`].items.some((item) => item.uid === res.settlement.drops[0].uid));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI carried container and its contents drop together through the death transaction', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, x, y } = await setupDeathBattle(page, 2);
        // Ensure enough room for template 2's carried items across ground and camps.
        await page.evaluate(() => window.__neoPort.debugCampOpen());
        await page.waitForTimeout(150);
        for (const def of ['12.3', '12.4', '12.1', '12.3']) {
            await page.evaluate((d) => window.__neoPort.debugCampDiscover(d), def);
        }
        await page.evaluate(() => window.__neoPort.debugCampClose());
        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(262, 240);
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        if (res.record.status !== 'committed') {
            assert.fail(`template 2 death settlement failed: ${res.record.reason}; ground=${JSON.stringify(before.inventory.ground[`${x},${y}`]?.items?.length)}`);
        }
        const s = res.settlement;
        assert.equal(s.templateId, 2);
        assert.equal(s.corpseId, 402);
        assert.ok(s.corpseTreasure.generated.some((item) => item.defId === '16.2'));
        assert.ok(s.aiItems.rootUids.length > 0, 'template 2 AI carried items collected');
        const containerItem = s.aiItems.items.find((item) => item.contents > 0);
        assert.ok(containerItem, 'AI carried container with contents exists');
        const w = (await state(page)).world;
        const itemByUid = new Map(w.inventory.items.map((item) => [item.uid, item]));
        const droppedContainer = itemByUid.get(containerItem.uid);
        assert.ok(droppedContainer, 'container dropped into world inventory');
        assert.ok(droppedContainer.contents.length > 0, 'container contents preserved');
        for (const childUid of droppedContainer.contents) {
            const child = itemByUid.get(childUid);
            assert.ok(child, `container child ${childUid} present`);
            assert.equal(child.location.containerUid, containerItem.uid, 'child remains inside container');
            assert.equal(s.drops.some((drop) => drop.uid === childUid), false, 'child is not separately dropped');
        }
        assert.ok(s.drops.some((drop) => drop.uid === containerItem.uid), 'container root is dropped');
        const containerDrop = s.drops.find((drop) => drop.uid === containerItem.uid);
        assert.ok(containerDrop);
        const containerWorld = itemByUid.get(containerDrop.containerUid);
        assert.ok(containerWorld && containerWorld.contents.includes(containerItem.uid));
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.battle, null);
        assert.equal(w.state.alive, true);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        assert.deepEqual(w.wounds, before.wounds);
        assert.deepEqual(w.vitals, before.vitals);
        assert.deepEqual(w.date, before.date);
        assert.equal(w.turns, before.turns);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI death preflight refusals and apply/validate faults roll back completely with fixed RNG', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, world } = await setupDeathBattle(page, 1);
        const healthyBefore = await page.evaluate((id) => {
            window.__neoPort.debugCreaturePatch(id, { conditions: [25] });
            const w = window.__neoPort.getState().world;
            return JSON.stringify({ creatures: w.creatures, battle: w.battle, inventory: w.inventory, conditions: w.state.conditions });
        }, creature.id);
        const refused = await page.evaluate(() => window.__neoPort.debugCombatTransactionAIDeath([0.5, 0.5, 0.5]));
        assert.equal(refused.record.status, 'refused');
        assert.match(refused.record.reason, /AI 尚未处于死亡状态/);
        assert.equal(refused.record.rngDraws, 0);
        assert.equal(refused.record.rngCursor, 0);
        assert.equal(refused.settlement, null);
        const healthyAfter = await page.evaluate(() => {
            const w = window.__neoPort.getState().world;
            return JSON.stringify({ creatures: w.creatures, battle: w.battle, inventory: w.inventory, conditions: w.state.conditions });
        });
        assert.equal(healthyAfter, healthyBefore);
        await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions }),
            [creature.id, [...world.creatures.find((c) => c.id === creature.id).conditions, 9]]);

        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(263, 200);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const res = await page.evaluate(([r, f]) => window.__neoPort.debugCombatTransactionAIDeath(r, { fault: f }),
                [rolls, fault]);
            assert.equal(res.record.kind, 'battle-ai-death');
            assert.equal(res.record.status, 'rolled-back');
            assert.equal(res.record.applied, false);
            assert.ok(res.record.rngDraws > 0, `${fault} draws before rollback`);
            assert.equal(res.record.rngCommitted, 0);
            assert.equal(res.record.rngCursor, 0);
            assert.equal(res.record.stateUnchanged, true);
            assert.equal(res.settlement, null);
            assert.deepEqual(checkpoint((await state(page)).world), before, `${fault} restores complete world`);
        }
        const committed = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(committed.record.status, 'committed', committed.record.reason);
        assert.deepEqual(committed.settlement.rolls, rolls.slice(0, committed.settlement.draws));
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
