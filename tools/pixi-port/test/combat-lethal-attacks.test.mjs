import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page, seed = 2026) {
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
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, seed);
        }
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
const rolls = (head, fill = 0.5, count = 320) => {
    const arr = new Array(count).fill(fill);
    head.forEach((v, i) => { arr[i] = v; });
    return arr;
};
// Fatal head wound from an alive target/attacker: hit, force-awake, spotted, cut, blunt,
// wound location draws select head (101), then damage/infection and later conditions.
const lethalRolls = () => rolls([0, 0.5, 0.5, 0.99, 0.99, 0.5, 0.5, 0.5, 0.05, 0.5]);
const aiLethalRolls = () => rolls([0, 0, 0.99, 0.99, 0.5, 0.5, 0.5, 0.05, 0.5]);
const responseLethalRolls = () => {
    const arr = new Array(320).fill(0.5);
    [0, 0.5, 0.5, 0.99, 0.99, 0.5, 0.5, 0.5, 0.05, 0.5]
        .forEach((v, i) => { arr[12 + i] = v; });
    return arr;
};

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, battleLastAIDeath: w.battleLastAIDeath,
    battleLastPlayerDeath: w.battleLastPlayerDeath, battleLastAISelection: w.battleLastAISelection,
    battleLastExchangeOrder: w.battleLastExchangeOrder, battleLastResponse: w.battleLastResponse,
    battleRoundLog: w.battleRoundLog, combatEncounterQueue: w.combatEncounterQueue,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages,
    unsupported: w.unsupported, playerFactionRep: w.playerFactionRep,
});

async function setupPlayerRifleBattle(page) {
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
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [1, x, y]);
    await page.evaluate(([id]) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }),
        [creature.id]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    return { creature, rifleUid, ammoUid, world: (await state(page)).world };
}

async function setupAiAttackBattle(page) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [1, x, y]);
    await page.evaluate(([id]) => window.__neoPort.debugCreaturePatch(id, {
        conditions: [25, 50, 60], asleep: false,
    }), [creature.id]);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 1]), true);
    return { creature, world: (await state(page)).world };
}

async function seedSave(page) {
    await page.evaluate(() => {
        localStorage.setItem('nsSGv1', JSON.stringify({ objSG: { m_fHours: 3.25, m_bAlive: true, m_strCharname: 'tester' } }));
        localStorage.setItem('otherSave', JSON.stringify({ keep: true }));
    });
}

test('lethal player attack settles AI death/drops once, rollback faults restore everything, and save/load does not duplicate drops or ammo', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, rifleUid, ammoUid } = await setupPlayerRifleBattle(page);
        await seedSave(page);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const before = checkpoint((await state(page)).world);
        for (const fault of ['drop-fail', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) =>
                window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r, { fault: f }),
            [lethalRolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.aiDeath, null, fault);
            if (fault === 'drop-fail') assert.match(failed.record.reason, /AI 死亡掉落失败/);
            else assert.match(failed.record.reason, /校验失败/);
            assert.deepEqual(checkpoint((await state(page)).world), before, `${fault} restores world/battle/messages`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore, `${fault} keeps save bytes`);
        }
        const hit = await page.evaluate((r) =>
            window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r), lethalRolls());
        assert.equal(hit.record.kind, 'battle-attack');
        assert.equal(hit.record.status, 'committed', hit.record.reason);
        assert.equal(hit.record.applied, true);
        assert.equal(hit.record.rngCommitted, hit.record.rngDraws);
        const death = hit.aiDeath;
        assert.ok(death, 'lethal attack returns AI death settlement');
        assert.equal(death.creatureId, creature.id);
        assert.equal(death.templateId, 1);
        assert.deepEqual(death.steps.map((s) => s.step), [
            'death-state', 'remove-ai', 'generate-treasure', 'drop-items',
            'capacity', 'cleanup-battle', 'update-world',
        ]);
        assert.deepEqual(death.deathState.fatalConditions, [194]);
        assert.equal(death.battleAfter.closed, true);
        assert.ok(death.drops.length > 0);
        const dropUids = death.drops.map((d) => d.uid);
        assert.equal(new Set(dropUids).size, dropUids.length, 'drop UIDs unique');
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.state.alive, true);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        assert.equal(w.state.activeConditionIds.includes(194), false);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        const groundUids = (w.inventory.ground[groundKey]?.items ?? []).map((i) => i.uid);
        for (const uid of dropUids) {
            assert.ok(w.inventory.items.some((i) => i.uid === uid), `drop ${uid} in inventory snapshot`);
            assert.ok(groundUids.includes(uid), `drop ${uid} on current hex ground`);
        }
        const dropDefs = death.drops.map((d) => d.defId).sort();
        const groundDropDefs = w.inventory.ground[groundKey].items
            .filter((i) => dropUids.includes(i.uid)).map((i) => i.defId).sort();
        assert.deepEqual(groundDropDefs, dropDefs);
        assert.equal(w.inventory.items.some((i) => i.uid === ammoUid), false, 'ammo consumed once');
        assert.equal(w.inventory.items.find((i) => i.uid === rifleUid).durability, 0.98);
        assert.equal(w.turns, before.turns);
        assert.deepEqual(w.date, before.date);
        assert.deepEqual(w.wounds, before.wounds);
        const { sleepDebt: sleepBefore, ...vitalsBefore } = before.vitals;
        const { sleepDebt: sleepAfter, ...vitalsAfter } = w.vitals;
        assert.deepEqual(vitalsAfter, vitalsBefore);
        assert.equal(sleepAfter, sleepBefore + 1);

        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        const afterDeath = checkpoint(w);
        const load1 = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load1.record.status, 'committed', load1.record.reason);
        assert.deepEqual(checkpoint((await state(page)).world), afterDeath, 'save/load after death keeps exact state');
        const load2 = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load2.record.status, 'committed', load2.record.reason);
        const after2 = (await state(page)).world;
        assert.deepEqual(checkpoint(after2), afterDeath, 'second load does not duplicate drops or consume ammo again');
        assert.equal(after2.inventory.items.filter((i) => dropUids.includes(i.uid)).length, dropUids.length);
        assert.equal(after2.inventory.items.some((i) => i.uid === ammoUid), false);
        assert.equal(after2.inventory.items.find((i) => i.uid === rifleUid).durability, 0.98);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('lethal AI attack triggers GameOver once, rollback faults preserve world and save bytes, and death stops further play', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupAiAttackBattle(page);
        await seedSave(page);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const before = checkpoint((await state(page)).world);
        for (const fault of ['save-delete-fail', 'validate-fail']) {
            const failed = await page.evaluate(([id, r, f]) =>
                window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r, { fault: f }),
            [creature.id, aiLethalRolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.playerDeath, null, fault);
            if (fault === 'save-delete-fail') assert.match(failed.record.reason, /删除存档失败/);
            else assert.match(failed.record.reason, /校验失败/);
            assert.deepEqual(checkpoint((await state(page)).world), before, `${fault} restores world/battle/messages`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore, `${fault} keeps save bytes`);
            assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        }
        const hit = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, aiLethalRolls()]);
        assert.equal(hit.record.status, 'committed', hit.record.reason);
        assert.equal(hit.record.applied, true);
        const death = hit.playerDeath;
        assert.ok(death, 'lethal AI attack returns player death settlement');
        assert.deepEqual(death.steps.map((s) => s.step), [
            'alive-setter', 'player-killcreature', 'creature-killcreature', 'remove-battle',
            'post-death-conditions', 'update-player', 'check-player-death', 'end-game',
            'log-stats', 'delete-save', 'game-over', 'update-world',
        ]);
        assert.equal(death.deathState.alive, false);
        assert.ok(death.deathState.fatalConditions.includes(194));
        assert.equal(death.gameOver.active, true);
        assert.equal(death.gameOver.saveDeleted, true);
        assert.equal(death.save.deleted, true);
        const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        assert.equal(aftermath.alive, false);
        assert.equal(aftermath.gameOver.active, true);
        assert.equal(aftermath.battlePresent, false);
        assert.equal(aftermath.battleEntry, null);
        assert.equal(aftermath.blocked, null);
        assert.equal(aftermath.creatures.some((c) => c.id === creature.id), true);
        assert.equal(aftermath.creatures.find((c) => c.id === creature.id).conditions.includes(376), true);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        const stats = JSON.stringify(aftermath.gameStats);
        assert.ok(stats.includes('重度脑损失') || stats.includes('脑损伤'));
        assert.deepEqual(aftermath.date, before.date);
        assert.equal(aftermath.turns, before.turns);
        assert.deepEqual(aftermath.inventory, before.inventory);
        const headWound = aftermath.wounds.find((w) => w.id === 101);
        assert.ok(headWound && headWound.cut > 0, 'lethal attack wound is preserved in GameOver aftermath');
        await waitPhase(page, 'gameover');
        const snap = await state(page);
        assert.equal(snap.phase, 'gameover');
        assert.equal(snap.world, null);
        // Further world turn / death attempts do not mutate GameOver or log stats twice.
        await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        const afterStep = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        assert.deepEqual(afterStep.gameStats, aftermath.gameStats);
        assert.deepEqual(afterStep.date, aftermath.date);
        assert.equal(afterStep.turns, aftermath.turns);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('combat response lethal player attack closes battle without encounter 236 or duplicate drops', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupPlayerRifleBattle(page);
        const before = checkpoint((await state(page)).world);
        const res = await page.evaluate((r) =>
            window.__neoPort.debugCombatTransactionResponse('90.41', r), responseLethalRolls());
        assert.equal(res.record.kind, 'battle-response');
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.applied, true);
        const response = res.response;
        assert.ok(response);
        assert.equal(response.playerDied, undefined);
        assert.equal(response.battleClosed, true);
        assert.equal(response.encounter.id, 0);
        assert.equal(response.appendedEncounterId, 0);
        assert.equal(response.encounterApplied, null);
        assert.deepEqual(response.combatEncounterQueueAfter, []);
        assert.equal(response.endDmTurn.hours, 0.01);
        assert.equal(response.endDmTurn.roundsBefore, null);
        assert.equal(response.endDmTurn.roundsAfter, null);
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.turns, before.turns + 1);
        assert.equal(w.battleRoundLog.length, before.battleRoundLog.length + 1);
        const round = w.battleRoundLog[w.battleRoundLog.length - 1];
        assert.equal(round.encounterId, 0);
        assert.equal(round.battleClosed, true);
        assert.equal(round.roundsBefore, 0);
        assert.equal(round.roundsAfter, null);
        const death = w.battleLastAIDeath;
        assert.ok(death);
        assert.equal(death.creatureId, creature.id);
        assert.ok(death.drops.length > 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
