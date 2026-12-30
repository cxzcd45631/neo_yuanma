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
    }
    return (await state(page)).world;
}

function lcgSequence(seed, length = 400) {
    let s = (seed * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    });
}
const roundRolls = (seed) => lcgSequence(seed).map((v) => 0.9 + 0.09 * v);

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, battleLastAIDeath: w.battleLastAIDeath,
    battleLastAISelection: w.battleLastAISelection, battleLastExchangeOrder: w.battleLastExchangeOrder,
    battleLastResponse: w.battleLastResponse, battleRoundLog: w.battleRoundLog,
    combatEncounterQueue: w.combatEncounterQueue, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, messages: w.messages,
    playerFactionRep: w.playerFactionRep, unsupported: w.unsupported,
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
    return { rifleUid, durability: w.inventory.items.find((i) => i.uid === rifleUid).durability };
}

async function setupRoundBattle(page, opts = {}) {
    let w = await openWorld(page);
    if (opts.clearGround) await clearGroundToRemote(page);
    await page.evaluate((ids) => {
        for (const id of ids) window.__neoPort.debugWorldAddCondition(id);
    }, opts.playerConditions ?? [25, 143, 390, 561]);
    const rifle = await equipPlayerRifle(page);
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [1, x, y]);
    assert.ok(creature);
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
        [creature.id, opts.aiConditions ?? [25, 50, 60, 149, 151, 498, 157, 858]]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    if (!opts.preBattle) {
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
            [creature.id, opts.range ?? 2]), true);
        assert.equal(await page.evaluate(([pl, al]) => window.__neoPort.debugBattleSetLeader(pl, al),
            [0.9, 0.5]), true);
    }
    return { creature, rifle, world: (await state(page)).world };
}

async function closeBattleByAI(page, creatureId, rolls) {
    const w = (await state(page)).world;
    const ai = w.creatures.find((c) => c.id === creatureId);
    assert.ok(ai);
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
        [creatureId, [...ai.conditions, 9]]);
    const death = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
    assert.equal(death.record.status, 'committed', death.record.reason);
    return death;
}

test('in-battle save is atomically blocked without partial save; post-exit save persists non-battle state and faults restore previous save', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const initial = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(initial.record.kind, 'save-game');
        assert.equal(initial.record.status, 'committed', initial.record.reason);
        assert.equal(initial.record.rngDraws, 0);
        assert.equal(initial.record.applied, true);
        const rawInitial = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        assert.equal(rawInitial, initial.save.raw);
        const parsedInitial = JSON.parse(rawInitial);
        assert.equal(parsedInitial.objSG.portSaveVersion, 1);
        assert.equal(parsedInitial.objSG.snapshot.battle, null);
        assert.equal(parsedInitial.objSG.snapshot.battleEntry, null);

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        w = (await state(page)).world;
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [1, x, y]);
        assert.ok(creature);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
            [creature.id, [25, 50, 60, 149, 151, 498, 157]]);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        assert.equal(await page.evaluate(([id]) => window.__neoPort.debugBattleSetRange(id, 0), [creature.id]), true);
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 0.5, ['ai:' + a]: 0.9,
        }), [creature.id]), true);
        const beforeBlocked = checkpoint((await state(page)).world);
        const blocked = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(blocked.record.kind, 'save-game');
        assert.equal(blocked.record.status, 'refused');
        assert.equal(blocked.record.applied, false);
        assert.equal(blocked.record.rngDraws, 0);
        assert.equal(blocked.record.rngCursor, 0);
        assert.equal(blocked.save, null);
        assert.match(blocked.record.reason, /战斗进行中/);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawInitial,
            'blocked save leaves previous save intact and writes no partial save');
        assert.deepEqual(checkpoint((await state(page)).world), beforeBlocked);

        await page.evaluate(() => {
            for (const id of [151, 137, 143, 147]) window.__neoPort.debugWorldAddCondition(id);
        });
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
            [creature.id, [25, 50, 60, 149, 151, 498, 157, 137, 143, 147, 506]]);
        const exit = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', []));
        assert.equal(exit.record.status, 'committed', exit.record.reason);
        w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        const afterExit = checkpoint(w);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        assert.equal(saved.record.rngDraws, 0);
        assert.equal(saved.record.applied, true);
        assert.equal(saved.record.stateUnchanged, true);
        const rawSaved = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        assert.equal(rawSaved, saved.save.raw);
        const parsed = JSON.parse(rawSaved);
        const obj = parsed.objSG;
        assert.equal(obj.portSaveVersion, 1);
        assert.equal(obj.snapshot.battle, null);
        assert.equal(obj.snapshot.battleEntry, null);
        assert.equal(obj.snapshot.blocked, null);
        assert.equal(obj.snapshot.ai.creatures.length, 1);
        const savedAi = obj.snapshot.ai.creatures[0];
        assert.equal(savedAi.id, creature.id);
        assert.ok(Array.isArray(savedAi.factionRep));
        assert.ok(savedAi.factionRep.length > 0);
        assert.ok(savedAi.conditions.includes(376));
        assert.ok(savedAi.equipment && savedAi.equipment.equippedAttackMode);
        assert.equal(obj.snapshot.inv.items.length > 0, true);
        assert.equal(obj.snapshot.wounds.length > 0, true);
        assert.deepEqual(checkpoint((await state(page)).world), afterExit, 'save transaction does not mutate world');

        for (const fault of ['write-fail', 'apply-throw', 'validate-fail']) {
            const failed = await page.evaluate((f) => window.__neoPort.debugSaveGame({ fault: f }), fault);
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.record.rngDraws, 0);
            assert.equal(failed.record.rngCursor, 0);
            assert.equal(failed.save, null);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawSaved,
                `${fault} restores previous save and removes partial data`);
            assert.deepEqual(checkpoint((await state(page)).world), afterExit, `${fault} leaves world unchanged`);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('save after battle actions and AI death restores exact state without double ammo/wound/drop/time effects', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, rifle } = await setupRoundBattle(page, { clearGround: true });
        const rolls = roundRolls(42);
        const r1 = await page.evaluate(([m, r]) => window.__neoPort.debugCombatTransactionResponse(m, r), ['90.41', rolls]);
        assert.equal(r1.record.status, 'committed', r1.record.reason);
        const death = await closeBattleByAI(page, creature.id, lcgSequence(260, 240));
        assert.equal(death.settlement.battleAfter.closed, true);
        let w = (await state(page)).world;
        const savePoint = checkpoint(w);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        const groundDrops = w.inventory.ground[groundKey].items.length;
        assert.ok(groundDrops > 0, 'corpse/AI drops exist at save point');
        const rifleAtSave = w.inventory.items.find((i) => i.uid === rifle.rifleUid);
        assert.ok(rifleAtSave);
        const ammoAtSave = w.player.attackMode.chargesLeft;
        const durabilityAtSave = rifleAtSave.durability;
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const rawSaved = saved.save.raw;
        const parsed = JSON.parse(rawSaved);
        assert.equal(parsed.objSG.snapshot.ai.creatures.length, 0, 'dead AI is not persisted');
        const savedGround = parsed.objSG.snapshot.inv.groundContainers
            .find((entry) => entry[0] === groundKey);
        assert.ok(savedGround, 'ground drop container persisted');
        const savedGroundItem = parsed.objSG.snapshot.inv.items.find((entry) => entry[0] === savedGround[1]);
        assert.ok(savedGroundItem && savedGroundItem[1].contents.length > 0, 'ground drops persisted');
        assert.equal(parsed.objSG.snapshot.date.year, w.date.year);

        await page.evaluate(() => {
            window.__neoPort.debugAdvanceDateHours(5);
            window.__neoPort.debugCreateItemForTest('1.0');
            window.__neoPort.debugWorldAddCondition(25);
        });
        w = (await state(page)).world;
        const mutated = checkpoint(w);
        assert.notDeepEqual(mutated, savePoint);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate((f) => window.__neoPort.debugLoadGame({ fault: f }), fault);
            assert.equal(failed.record.kind, 'load-game');
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.record.rngDraws, 0);
            assert.equal(failed.record.rngCursor, 0);
            assert.equal(failed.load, null);
            assert.deepEqual(checkpoint((await state(page)).world), mutated, `${fault} restores pre-load world`);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawSaved);
        }
        const loaded = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        assert.equal(loaded.record.rngDraws, 0);
        assert.equal(loaded.record.applied, true);
        assert.equal(loaded.load.key, 'nsSGv1');
        assert.equal(loaded.load.restored.battlePresent, false);
        w = (await state(page)).world;
        assert.deepEqual(checkpoint(w), savePoint, 'load restores exact saved world state');
        assert.equal(w.inventory.items.find((i) => i.uid === rifle.rifleUid).durability, durabilityAtSave,
            'load does not re-degrade weapon durability');
        assert.equal(w.player.attackMode.chargesLeft, ammoAtSave, 'load does not re-consume ammo');
        assert.equal(w.inventory.ground[groundKey].items.length, groundDrops,
            'load does not regenerate drops');
        assert.equal(w.creatures.length, 0, 'dead AI remains removed');
        const loadedAgain = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadedAgain.record.status, 'committed', loadedAgain.record.reason);
        assert.deepEqual(checkpoint((await state(page)).world), savePoint,
            'repeated load is idempotent and does not double-apply effects');
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawSaved,
            'load never rewrites the save slot');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('same fixed seed save/restore produces identical battle and drop results', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupRoundBattle(page, { clearGround: true, preBattle: true });
        const initial = checkpoint((await state(page)).world);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const rawSaved = saved.save.raw;
        const rolls = roundRolls(42);
        const runSequence = async (creatureId) => {
            const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
            assert.equal(created.record.status, 'committed', created.record.reason);
            assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
                [creatureId, 2]), true);
            assert.equal(await page.evaluate(([pl, al]) => window.__neoPort.debugBattleSetLeader(pl, al),
                [0.9, 0.5]), true);
            const r1 = await page.evaluate(([m, r]) => window.__neoPort.debugCombatTransactionResponse(m, r),
                ['90.41', rolls]);
            assert.equal(r1.record.status, 'committed', r1.record.reason);
            await closeBattleByAI(page, creatureId, lcgSequence(260, 240));
            return checkpoint((await state(page)).world);
        };
        const first = await runSequence(creature.id);
        assert.equal(first.battle, null);
        assert.equal(first.creatures.length, 0);
        const loaded = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        assert.equal((await state(page)).world.creatures.length, 1);
        const second = await runSequence(creature.id);
        assert.deepEqual(second, first, 'save/restore + same fixed seed yields identical world result');
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawSaved);
        await page.reload();
        const reloadedWorld = await openWorld(page);
        assert.ok(reloadedWorld);
        const loadedAfterReload = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadedAfterReload.record.status, 'committed', loadedAfterReload.record.reason);
        const afterReload = checkpoint((await state(page)).world);
        assert.deepEqual(afterReload, initial, 'page reload + load restores identical saved world');
        const reloadedCreature = afterReload.creatures.find((c) => c.templateId === 1);
        assert.ok(reloadedCreature);
        const third = await runSequence(reloadedCreature.id);
        assert.deepEqual(third, first, 'page reload + load + same fixed seed yields identical result');
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawSaved);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('load refuses missing/corrupt/version/active-battle saves atomically and GameOver deletes the port save', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        await page.evaluate(() => localStorage.setItem('otherSave', JSON.stringify({ keep: true })));
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const rawSaved = saved.save.raw;
        const before = checkpoint((await state(page)).world);
        for (const [raw, pattern] of [
            ['not-json', /损坏/],
            [JSON.stringify({ objSG: { portSaveVersion: 2, snapshot: {} } }), /版本/],
            [JSON.stringify({ objSG: { portSaveVersion: 1, snapshot: { battle: { combatants: [] }, battleEntry: null } } }), /Battle/],
            [JSON.stringify({ objSG: { portSaveVersion: 1, snapshot: { battle: null, battleEntry: null, alive: false } } }), /死亡|GameOver/],
        ]) {
            const refused = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(refused.record.status, 'refused', `${raw}: ${refused.record.reason}`);
            assert.equal(refused.record.rngDraws, 0);
            assert.equal(refused.record.applied, false);
            assert.equal(refused.load, null);
            assert.match(refused.record.reason, pattern);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawSaved);
        }
        await page.evaluate(() => localStorage.removeItem('nsSGv1'));
        const missing = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(missing.record.status, 'refused');
        assert.match(missing.record.reason, /未找到/);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        await page.evaluate((raw) => localStorage.setItem('nsSGv1', raw), rawSaved);

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        w = (await state(page)).world;
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [1, x, y]);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
            [creature.id, [25, 50, 60, 149, 151, 498, 157, 506]]);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        const beforeLoadBattle = checkpoint((await state(page)).world);
        const loadInBattle = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadInBattle.record.status, 'refused');
        assert.match(loadInBattle.record.reason, /战斗进行中/);
        assert.deepEqual(checkpoint((await state(page)).world), beforeLoadBattle);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawSaved);

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const death = await page.evaluate(() => window.__neoPort.debugCombatTransactionPlayerDeath([]));
        assert.equal(death.record.status, 'committed', death.record.reason);
        assert.equal(death.settlement.save.deleted, true);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), null,
            'GameOver DeleteSave removes the port nsSGv1 save containing objSG');
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        const loadAfterDeath = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadAfterDeath.record.status, 'refused');
        assert.match(loadAfterDeath.record.reason, /未找到/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
