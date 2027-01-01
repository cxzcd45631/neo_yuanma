import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded, clickBattlePanelButton, clickWorldButton } from './r3-helpers.mjs';
import { lcgSequence, prepareSeed42Battle, clickMoveConfirm } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const RUIN_CODES = new Set([7, 9, 11, 15]);
function hexDistance(a, b) {
    const ax = a[0] * 2 + (a[1] % 2 === 0 ? 0 : 1);
    const ay = a[1];
    const bx = b[0] * 2 + (b[1] % 2 === 0 ? 0 : 1);
    const by = b[1];
    let dx = Math.abs(ax - bx);
    let dy = Math.abs(ay - by);
    dy -= dy > dx ? dx : dy;
    dy /= 2;
    return dx + dy;
}
const highRolls = (n = 500) => Array.from({ length: n }, () => 0.9);
const rollsWithHead = (head, fill = 0.5, n = 500) => {
    const out = new Array(n).fill(fill);
    head.forEach((v, i) => { out[i] = v; });
    return out;
};

async function setupBattleAt(page, opts = {}) {
    await openWorldSeeded(env, page, opts.seed ?? 2026);
    if (opts.col == null) {
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const ruin = audit.tiles.find((t) => t.passable && !t.barterTile && RUIN_CODES.has(t.code));
        assert.ok(ruin, 'found a passable ruin tile');
        opts.col = ruin.col;
        opts.row = ruin.row;
    }
    assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y),
        [opts.col, opts.row]), true);
    if (opts.date22) await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16));
    for (const id of opts.playerConditions ?? [25]) {
        await page.evaluate((cid) => window.__neoPort.debugWorldAddCondition(cid), id);
    }
    let w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [1, x, y]);
    assert.ok(creature, 'spawn battle creature');
    await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions, asleep: false }),
        [creature.id, opts.aiConditions ?? [25, 50, 60, 149, 151, 498, 157]]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate((r) => window.__neoPort.debugCombatTransactionCreate(r),
        [0.2, 0.3, 0.0]);
    assert.equal(created.record.status, 'committed', created.record.reason);
    assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
        [creature.id, opts.range ?? 1]), true);
    if (opts.leaders !== false) {
        assert.equal(await page.evaluate(([pl, al]) => window.__neoPort.debugBattleSetLeader(pl, al),
            [opts.playerLeader ?? 0.9, opts.aiLeader ?? 0.5]), true);
    }
    w = (await state(page)).world;
    return { creature, world: w };
}

async function makeAiTurnEndFatal(page, creatureId) {
    const wt = await page.evaluate(([cid, r]) => window.__neoPort.debugCombatTransactionAIWound(cid, r),
        [creatureId, Array(40).fill(0.5)]);
    assert.equal(wt.record.status, 'committed', wt.record.reason);
    let w = (await state(page)).world;
    const ai = w.creatures.find((c) => c.id === creatureId);
    const wounds = JSON.parse(JSON.stringify(ai.wounds));
    Object.assign(wounds.slots[0], {
        cut: 0.9, blunt: 0, bleed: 0.9, infection: 0, pain: 0.1, staunched: false, healed: false,
    });
    await page.evaluate(([cid, p]) => window.__neoPort.debugCreaturePatch(cid, p),
        [creatureId, { vitals: { blood: 0.0001 }, wounds }]);
    w = (await state(page)).world;
    assert.equal(w.creatures.find((c) => c.id === creatureId).vitals.blood, 0.0001);
    return w;
}

async function confirmPanelMove(page, moveId, rolls) {
    let w = (await state(page)).world;
    if (!w.battlePanel?.open) await clickWorldButton(page, 'encounter');
    await clickBattlePanelButton(page, `move:${moveId}`);
    await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), rolls);
    await clickBattlePanelButton(page, 'confirm');
    return (await state(page)).world;
}

async function clickEncounter(page) {
    const st = await state(page);
    assert.ok(st.encounter, 'real encounter screen open');
    const b = st.encounter.button;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForFunction(() => {
        const s = window.__neoPort.getState();
        return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
    });
    return state(page);
}

test('stage 55 classifies story/scavenge/combat/AI-exclusive/unsupported queue kinds', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const kinds = await page.evaluate(() => ({
            story: window.__neoPort.debugEncounterQueueKind(67),
            scavenge: window.__neoPort.debugEncounterQueueKind(45),
            combat: window.__neoPort.debugEncounterQueueKind(236),
            aiExclusive: window.__neoPort.debugEncounterQueueKind(1399),
            unsupported: window.__neoPort.debugEncounterQueueKind(1081),
            missing: window.__neoPort.debugEncounterQueueKind(999999),
        }));
        assert.deepEqual(kinds, {
            story: 'story', scavenge: 'scavenge', combat: 'combat',
            aiExclusive: 'ai-exclusive', unsupported: 'unsupported', missing: 'unsupported',
        });
        assert.equal(await page.evaluate(() => window.__neoPort.debugEncounterKind(1399)), 'story',
            'legacy XML type classification remains stable');
        assert.equal(await page.evaluate(() => window.__neoPort.debugEncounterKind(236)), 'combat');
        assert.equal(await page.evaluate(() => window.__neoPort.debugEncounterKind(45)), 'scavenge');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 55 battle victory AI death at ruins routes story 67 once through real encounter panel and unique trigger 12 is consumed once', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleAt(page, { playerConditions: [25, 143] });
        let w = await makeAiTurnEndFatal(page, creature.id);
        const remainingBefore = w.remainingTriggerCount;
        const consumedBefore = [...w.consumedTriggers];
        assert.equal(consumedBefore.includes(12), false);

        w = await confirmPanelMove(page, '90.107', highRolls());
        const resp = w.battleLastResponse;
        assert.ok(resp, 'battle response recorded');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(resp.battleClosed, true);
        assert.ok(resp.endDmTurn.aiDeath, 'AI died during EndDMTurn');
        assert.deepEqual(resp.encounter, { id: 236, type: 2, name: '战斗' });
        assert.equal(resp.appendedEncounterId, 236);
        assert.equal(resp.encounterApplied, null);
        assert.deepEqual(resp.combatEncounterQueueAfter, []);
        assert.equal(w.battle, null);
        assert.equal(w.combatEncounterQueue.length, 0);
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [67], triggerIds: [12], triggerNames: ['第一次抵达废墟，搜索教程'],
            name: '第一片废墟', currentId: 67,
        });
        assert.deepEqual(w.consumedTriggers, [...consumedBefore, 12]);
        assert.equal(w.remainingTriggerCount, remainingBefore - 1);

        let st = await state(page);
        assert.equal(st.phase, 'world');
        assert.equal(st.encounter?.encounterId, 67);
        assert.equal(st.encounter?.encounterName, '第一片废墟');
        st = await clickEncounter(page);
        assert.equal(st.encounter, null);
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.deepEqual(st.world.consumedTriggers, [...consumedBefore, 12], 'unique trigger 12 consumed once');
        assert.equal(st.world.remainingTriggerCount, remainingBefore - 1);

        // A later turn on the same ruin tile must not reopen 67 or duplicate the queue.
        await page.evaluate(() => window.__neoPort.debugCreatureStep(Array(500).fill(0.99)));
        st = await state(page);
        assert.equal(st.encounter, null);
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.deepEqual(st.world.consumedTriggers, [...consumedBefore, 12]);
        assert.equal(st.world.remainingTriggerCount, remainingBefore - 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 55 post-combat multiple supported triggers queue in XML order, open 134 then 23 and consume unique triggers once', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const tile = audit.tiles.find((t) => t.passable && !t.barterTile && !RUIN_CODES.has(t.code) &&
            hexDistance([t.col, t.row], [20, 148]) <= 2);
        assert.ok(tile, 'found passable tile inside trigger 17 area');
        const { creature } = await setupBattleAt(page, {
            col: tile.col, row: tile.row, date22: true, playerConditions: [25, 143],
        });
        let w = await makeAiTurnEndFatal(page, creature.id);
        const remainingBefore = w.remainingTriggerCount;
        const consumedBefore = [...w.consumedTriggers];
        assert.equal(w.date.hour, 22);

        w = await confirmPanelMove(page, '90.107', highRolls());
        const resp = w.battleLastResponse;
        assert.ok(resp);
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(resp.battleClosed, true);
        assert.equal(resp.encounterApplied, null);
        assert.deepEqual(resp.combatEncounterQueueAfter, []);
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [23, 134], triggerIds: [3, 17], triggerNames: ['首次黄昏', '听闻僵僵镇'],
            name: '听到噪声', currentId: 134,
        });
        assert.deepEqual(w.consumedTriggers, [...consumedBefore, 3, 17]);
        assert.equal(w.remainingTriggerCount, remainingBefore - 2);

        let st = await state(page);
        assert.equal(st.encounter?.encounterId, 134);
        assert.equal(st.encounter?.encounterName, '听到噪声');
        const b134 = st.encounter.button;
        await page.mouse.click(b134.x + b134.width / 2, b134.y + b134.height / 2);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 23);
        st = await state(page);
        assert.equal(st.encounter?.encounterId, 23);
        assert.equal(st.encounter?.encounterName, '来自东方的光辉');
        assert.deepEqual(st.world.pendingWorldEncounter, {
            encounterIds: [23], triggerIds: [3, 17], triggerNames: ['首次黄昏', '听闻僵僵镇'],
            name: '来自东方的光辉', currentId: 23,
        });
        assert.deepEqual(st.world.consumedTriggers, [...consumedBefore, 3, 17]);
        await clickEncounter(page);
        st = await state(page);
        assert.equal(st.encounter, null);
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.deepEqual(st.world.consumedTriggers, [...consumedBefore, 3, 17], 'unique triggers consumed once');
        assert.equal(st.world.remainingTriggerCount, remainingBefore - 2);
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(134) && history.visited.includes(23));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 55 player wounded but alive keeps battle 236 applied once without running world triggers at ruins', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleAt(page, { playerConditions: [25, 143] });
        let w = (await state(page)).world;
        const remainingBefore = w.remainingTriggerCount;
        const consumedBefore = [...w.consumedTriggers];
        const woundsBefore = JSON.stringify(w.wounds);
        assert.equal(consumedBefore.includes(12), false);

        w = await confirmPanelMove(page, '90.107', rollsWithHead([0, 0], 0.5, 500));
        const resp = w.battleLastResponse;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.state.alive, true);
        assert.equal(resp.playerDied, undefined);
        assert.equal(resp.battleClosed, false);
        assert.deepEqual(resp.encounter, { id: 236, type: 2, name: '战斗' });
        assert.equal(resp.appendedEncounterId, 236);
        assert.deepEqual(resp.encounterApplied, { id: 236, type: 2, name: '战斗' });
        assert.deepEqual(resp.combatEncounterQueueAfter, []);
        assert.equal(w.battle !== null, true);
        assert.equal(w.combatEncounterQueue.length, 0);
        assert.equal(w.pendingWorldEncounter, null);
        assert.notEqual(JSON.stringify(w.wounds), woundsBefore, 'AI attack wounded the player');
        const wounded = w.wounds.find((x) => x.cut > 0.5 && x.bleed > 0.5);
        assert.ok(wounded, 'player has a real wound from the AI attack');
        const aiAttack = resp.exchange.actions.find((a) => a.aiAttack)?.aiAttack;
        assert.ok(aiAttack && aiAttack.success && aiAttack.attack?.wound?.slotId === wounded.id);
        assert.equal(w.creatures.some((c) => c.id === creature.id), true);
        assert.equal(w.consumedTriggers.includes(12), false, 'active battle does not consume ruin trigger 12');
        assert.equal(w.remainingTriggerCount, remainingBefore);

        const st = await state(page);
        assert.equal(st.phase, 'world');
        assert.equal(st.encounter, null, 'no story panel while battle remains active');
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.equal(st.world.battlePanel.open, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 55 player death during EndDMTurn skips encounter routing and keeps ruin trigger unconsumed', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupBattleAt(page, { playerConditions: [25, 143] });
        let w = (await state(page)).world;
        const remainingBefore = w.remainingTriggerCount;
        const consumedBefore = [...w.consumedTriggers];
        await page.evaluate((p) => window.__neoPort.debugSetWoundFieldsForTest(103, p), {
            cut: 0.9, blunt: 0, bleed: 0.9, infection: 0, pain: 0.1, staunched: false,
        });
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ blood: 0.100001 }));
        w = (await state(page)).world;
        assert.equal(w.state.gameOver, null);
        assert.equal(w.state.alive, true);
        assert.equal(consumedBefore.includes(12), false);

        await clickWorldButton(page, 'encounter');
        await clickBattlePanelButton(page, 'move:90.107');
        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), highRolls());
        await clickBattlePanelButton(page, 'confirm');

        const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        assert.equal(aftermath.alive, false);
        assert.ok(aftermath.gameOver && aftermath.gameOver.active);
        assert.equal(aftermath.battlePresent, false);
        assert.equal(aftermath.pendingWorldEncounter, null);
        assert.deepEqual(aftermath.pendingEncounters, []);
        assert.deepEqual(aftermath.combatEncounterQueue, []);
        assert.equal(aftermath.consumedTriggers.includes(12), false, 'death does not consume ruin trigger 12');
        assert.equal(aftermath.remainingTriggerCount, remainingBefore);
        const resp = aftermath.battleLastResponse;
        assert.ok(resp);
        assert.equal(resp.playerDied, true);
        assert.equal(resp.battleClosed, true);
        assert.ok(resp.endDmTurn.playerDeath);
        assert.deepEqual(resp.encounter, { id: 236, type: 2, name: '战斗' });
        assert.equal(resp.appendedEncounterId, 236);
        assert.equal(resp.encounterApplied, null);
        assert.deepEqual(resp.combatEncounterQueueAfter, []);
        assert.equal(resp.endDmTurn.playerDeath.steps.some((s) => s.step === 'game-over'), true);

        const st = await state(page);
        assert.equal(st.encounter, null, 'death never opens the queued ruin encounter');
        assert.equal(st.phase, 'gameover');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 55 direct AI death routes story 67 once and appends the encounter RNG draw to settlement trace', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleAt(page);
        let w = (await state(page)).world;
        const remainingBefore = w.remainingTriggerCount;
        const consumedBefore = [...w.consumedTriggers];
        const ai = w.creatures.find((c) => c.id === creature.id);
        await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions }),
            [creature.id, [...ai.conditions, 9]]);
        const rolls = lcgSequence(260, 240);
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const s = res.settlement;
        assert.ok(s);
        assert.equal(s.corpseTreasure.trace.length, 4);
        assert.equal(s.draws, s.rolls.length);
        assert.ok(s.draws > s.corpseTreasure.trace.length, 'encounterCheck draw recorded after corpse loot draws');
        assert.deepEqual(s.rolls, rolls.slice(0, s.draws));
        assert.equal(w.combatEncounterQueue.length, 0);

        let st = await state(page);
        w = st.world;
        assert.equal(st.encounter?.encounterId, 67);
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [67], triggerIds: [12], triggerNames: ['第一次抵达废墟，搜索教程'],
            name: '第一片废墟', currentId: 67,
        });
        assert.deepEqual(w.consumedTriggers, [...consumedBefore, 12]);
        assert.equal(w.remainingTriggerCount, remainingBefore - 1);
        assert.equal(w.battle, null);
        assert.equal(w.combatEncounterQueue.length, 0);

        st = await clickEncounter(page);
        assert.equal(st.encounter, null);
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.deepEqual(st.world.consumedTriggers, [...consumedBefore, 12]);
        assert.equal(st.world.remainingTriggerCount, remainingBefore - 1);
        await page.evaluate(() => window.__neoPort.debugCreatureStep(Array(500).fill(0.99)));
        st = await state(page);
        assert.equal(st.encounter, null);
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.deepEqual(st.world.consumedTriggers, [...consumedBefore, 12]);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 55 retreat landing keeps one queued story 67 and consumes unique trigger 12 once through the real panel', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { main } = await prepareSeed42Battle(env, page);
        for (const id of ['90.70', '90.32', '90.34']) {
            const w = await clickMoveConfirm(page, id);
            assert.equal(w.battleDebug.lastTransaction.status, 'committed', `${id}: ${w.battleDebug.lastTransaction.reason}`);
        }
        let w = (await state(page)).world;
        assert.deepEqual(w.player.hex, { x: 20, y: 161 });
        assert.deepEqual(w.consumedTriggers, [2]);
        const remainingBefore = w.remainingTriggerCount;
        assert.equal(remainingBefore, 132);

        w = await clickMoveConfirm(page, '90.50');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.deepEqual(w.player.hex, { x: 20, y: 159 });
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.equal(w.combatEncounterQueue.length, 0);
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [67], triggerIds: [12], triggerNames: ['第一次抵达废墟，搜索教程'],
            name: '第一片废墟', currentId: 67,
        });
        assert.deepEqual(w.consumedTriggers, [2, 12]);
        assert.equal(w.remainingTriggerCount, remainingBefore - 1);
        const resp = w.battleLastResponse;
        assert.equal(resp.battleClosed, true);
        assert.deepEqual(resp.encounter, { id: 0, type: 0, name: '' });
        assert.equal(resp.appendedEncounterId, 0);
        assert.equal(resp.encounterApplied, null);
        const playerAction = resp.exchange.actions.find((a) => a.actorId === 'player');
        assert.ok(playerAction?.movement?.exitBattle?.landingEncounter);
        assert.equal(playerAction.movement.exitBattle.landingEncounter.contactFailure, false);

        let st = await state(page);
        assert.equal(st.encounter?.encounterId, 67);
        assert.ok(st.world.creatures.find((c) => c.id === main.id)?.conditions.includes(376));
        st = await clickEncounter(page);
        assert.equal(st.encounter, null);
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.deepEqual(st.world.consumedTriggers, [2, 12], 'retreat landing queue consumed once');
        assert.equal(st.world.remainingTriggerCount, remainingBefore - 1);
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(67));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 55 post-combat mixed supported/unsupported triggers block without consuming unique triggers or opening a panel', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const mixedTile = audit.tiles.find((t) => t.col === 43 && t.row === 118);
        assert.ok(mixedTile && mixedTile.passable && !mixedTile.barterTile && !RUIN_CODES.has(mixedTile.code),
            'Bone Valley tile has supported trigger 3 plus unique unsupported trigger 6');
        const { creature } = await setupBattleAt(page, { col: mixedTile.col, row: mixedTile.row, date22: true });
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(633));
        let w = (await state(page)).world;
        const remainingBefore = w.remainingTriggerCount;
        const consumedBefore = [...w.consumedTriggers];
        const ai = w.creatures.find((c) => c.id === creature.id);
        await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions }),
            [creature.id, [...ai.conditions, 9]]);
        const rolls = lcgSequence(260, 240);
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const st = await state(page);
        w = st.world;
        assert.equal(st.encounter, null, 'unsupported batch opens no real encounter panel');
        assert.ok(w.blocked, 'mixed post-combat batch blocks world settlement');
        assert.equal(w.pendingWorldEncounter, null);
        assert.ok(w.pendingEncounters.includes(23));
        assert.ok(w.pendingEncounters.some((id) => id !== 23));
        assert.equal(w.combatEncounterQueue.length, 0);
        assert.deepEqual(w.consumedTriggers, consumedBefore, 'unique triggers not consumed on blocked batch');
        assert.equal(w.remainingTriggerCount, remainingBefore);
        assert.equal(w.battle, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
