import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';
import { lcgSequence } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const worldState = (page) => state(page).then((s) => s.world);
const runtimeCheckpoint = (w) => JSON.parse(JSON.stringify({
    date: w.date,
    turns: w.turns,
    player: w.player,
    vitals: w.vitals,
    state: w.state,
    inventory: w.inventory,
    wounds: w.wounds,
    creatures: w.creatures,
    battle: w.battle,
    battleEntry: w.battleEntry,
    battleLastExit: w.battleLastExit,
    battleRoundLog: w.battleRoundLog,
    combatEncounterQueue: w.combatEncounterQueue,
    pendingEncounters: w.pendingEncounters,
    pendingWorldEncounter: w.pendingWorldEncounter,
    blocked: w.blocked,
    consumedTriggers: w.consumedTriggers,
    remainingTriggerCount: w.remainingTriggerCount,
    randTriggerAreas: w.randTriggerAreas,
    playerFactionRep: w.playerFactionRep,
    camp: w.camp,
    groundByHex: w.groundByHex,
    tileScavenge: w.tileScavenge,
    revealedHexes: w.revealedHexes,
    labels: w.labels,
    messages: w.messages,
    unsupported: w.unsupported,
    lastMove: w.lastMove,
}));

async function setupRichWorld(page) {
    const w = await openWorldSeeded(env, page, 840);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(630));
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [2, x, y]);
    assert.ok(creature);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    await page.evaluate(() => {
        for (const id of [25, 151, 137, 143, 147]) window.__neoPort.debugWorldAddCondition(id);
    });
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
        [creature.id, [25, 151, 498, 506, 137, 143, 147]]);
    const exit = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', []));
    assert.equal(exit.record.status, 'committed', exit.record.reason);
    await page.evaluate(() => {
        window.__neoPort.debugSetWoundFieldsForTest(103, { cut: 0, blunt: 0.8, bleed: 0, infection: 0, pain: 0.8, staunched: false });
        window.__neoPort.debugSetWoundFieldsForTest(104, { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.1, pain: 0.2, staunched: false });
    });
    const bandageUid = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('4.2', 1).placed[0]);
    assert.equal((await page.evaluate(([u, wid]) => window.__neoPort.debugDressWound(u, wid), [bandageUid, 104])).ok, true);
    await page.evaluate(() => window.__neoPort.debugSetMoney(25));
    return worldState(page);
}

function stripDefault(target, key, def, stripped, path) {
    if (!(key in target)) return;
    if (JSON.stringify(target[key]) !== JSON.stringify(def)) return;
    delete target[key];
    stripped.push(path);
}

function makeV1Sample(rawV2, options = {}) {
    const data = JSON.parse(rawV2);
    const obj = data.objSG;
    const stripped = [];
    obj.portSaveVersion = 1;
    delete obj.migration;
    const snap = obj.snapshot;
    const defaults = [
        ['conditionStartMs', []], ['crippled', []], ['immunities', []], ['visited', []], ['visits', []],
        ['transitions', []], ['randTriggerAreas', []], ['teleportTrail', []], ['mapLabels', []],
        ['woundAudit', []], ['battleRoundLog', []], ['combatEncounterQueue', []], ['playerFactionRep', []],
        ['pendingEncounters', []], ['consumedTriggers', []], ['knownAttackModeKeys', []], ['tileScavenge', []],
        ['scavTutorialSeen', false], ['tileScents', []], ['engineUnsupported', []], ['unsupportedWorld', []],
        ['lastMove', null], ['gameStats', null], ['gameOver', null], ['sleepQualityManual', null],
        ['battleLastExit', null], ['battleLastResponse', null], ['battleLastCheck', null],
    ];
    for (const [key, def] of defaults) stripDefault(snap, key, def, stripped, 'snapshot.' + key);
    for (let i = 0; i < snap.ai.creatures.length; i++) {
        const c = snap.ai.creatures[i];
        for (const [key, def] of [
            ['conditionStartMs', {}], ['immunities', []], ['factionRep', []], ['waypoints', []],
            ['encounterQueue', []], ['spied', false], ['lastFail', null], ['initialWound', null], ['wounds', null],
        ]) stripDefault(c, key, def, stripped, `snapshot.ai.creatures[${i}].${key}`);
    }
    stripDefault(obj, 'messages', [], stripped, 'messages');
    stripDefault(obj, 'unsupportedWorld', [], stripped, 'unsupportedWorld');
    if (options.unknown) {
        obj.futureMod = { version: 9, flag: true, list: [1, 2, 3] };
        obj.meta.portrait = 'p.png';
        obj.map.seed = 4242;
        snap.futureSystem = { nested: { a: 1 }, tags: ['x', 'y'] };
    }
    return { raw: JSON.stringify(data), stripped };
}

test('stage 84 save writes version 2 with migration metadata and zero RNG draws', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await setupRichWorld(page);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        assert.equal(saved.record.rngDraws, 0);
        assert.equal(saved.record.detail.portSaveVersion, 2);
        assert.deepEqual(saved.record.detail.migrationHistory, []);
        const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        assert.equal(raw, saved.save.raw);
        const obj = JSON.parse(raw).objSG;
        assert.equal(obj.portSaveVersion, 2);
        assert.equal(obj.migration.schema, 2);
        assert.deepEqual(obj.migration.history, []);
        assert.deepEqual(obj.migration.defaultsApplied, []);
        assert.deepEqual(obj.migration.unknownKeys, { topLevel: [], meta: [], map: [], snapshot: [] });
        assert.equal(saved.save.payload.migration.schema, 2);
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        assert.equal(load.load.migration.fromVersion, 2);
        assert.equal(load.load.migration.migrated, false);
        assert.deepEqual(load.load.migration.steps, []);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 84 three v1 historical samples migrate, preserve unknown fields, re-save as v2 and survive refresh', { timeout: 240000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await setupRichWorld(page);
        const baseline = runtimeCheckpoint(await worldState(page));
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const rawV2 = saved.save.raw;

        const sampleBase = makeV1Sample(rawV2, {});
        assert.ok(sampleBase.stripped.length >= 3, 'historical v1 sample strips fields added later: ' + sampleBase.stripped.join(','));
        const sampleUnknown = makeV1Sample(rawV2, { unknown: true });

        // Third historical sample: an earlier, less populated world (fresh save with no combat/AI).
        const fresh = await newPage(env);
        let sampleDefaults;
        let freshCheckpoint;
        try {
            await openWorldSeeded(env, fresh.page, 845);
            freshCheckpoint = runtimeCheckpoint(await worldState(fresh.page));
            const freshSaved = await fresh.page.evaluate(() => window.__neoPort.debugSaveGame());
            assert.equal(freshSaved.record.status, 'committed', freshSaved.record.reason);
            sampleDefaults = makeV1Sample(freshSaved.save.raw, {});
            assert.ok(sampleDefaults.stripped.length >= 3, 'fresh v1 sample strips fields: ' + sampleDefaults.stripped.join(','));
        } finally {
            await fresh.context.close();
        }
        const samples = [
            { name: 'v1 baseline', ...sampleBase, unknown: false, expected: baseline },
            { name: 'v1 with unknown fields', ...sampleUnknown, unknown: true, expected: baseline },
            { name: 'v1 earlier world with defaults', ...sampleDefaults, unknown: false, expected: freshCheckpoint },
        ];

        for (const sample of samples) {
            const before = runtimeCheckpoint(await worldState(page));
            const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), sample.raw);
            assert.equal(load.record.status, 'committed', `${sample.name}: ${load.record.reason}`);
            assert.equal(load.load.migration.fromVersion, 1, sample.name);
            assert.equal(load.load.migration.toVersion, 2, sample.name);
            assert.equal(load.load.migration.migrated, true, sample.name);
            assert.equal(load.load.migration.steps.length, 1, sample.name);
            assert.equal(load.load.migration.steps[0].from, 1, sample.name);
            assert.equal(load.load.migration.steps[0].to, 2, sample.name);
            assert.ok(load.load.migration.defaultsApplied.length > 0, sample.name);
            assert.deepEqual(load.load.migration.unknownKeys, sample.unknown
                ? { topLevel: ['futureMod'], meta: ['portrait'], map: ['seed'], snapshot: ['futureSystem'] }
                : { topLevel: [], meta: [], map: [], snapshot: [] }, sample.name);
            assert.deepEqual(runtimeCheckpoint(await worldState(page)), sample.expected, `${sample.name} restores the saved world state`);
            void before;

            const resaved = await page.evaluate(() => window.__neoPort.debugSaveGame());
            assert.equal(resaved.record.status, 'committed', `${sample.name} resave: ${resaved.record.reason}`);
            const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
            assert.equal(raw, resaved.save.raw, sample.name);
            const obj = JSON.parse(raw).objSG;
            assert.equal(obj.portSaveVersion, 2, sample.name);
            assert.equal(obj.migration.schema, 2, sample.name);
            assert.equal(obj.migration.history.length, 1, sample.name);
            assert.deepEqual(obj.migration.history[0].from, 1, sample.name);
            assert.deepEqual(obj.migration.history[0].to, 2, sample.name);
            assert.equal(obj.migration.defaultsApplied.length, load.load.migration.defaultsApplied.length, sample.name);
            assert.deepEqual(obj.migration.unknownKeys, load.load.migration.unknownKeys, sample.name);
            assert.deepEqual(obj.snapshot.crippled, [], sample.name);
            assert.equal(obj.snapshot.battleEntry, null, sample.name);
            if (sample.unknown) {
                assert.deepEqual(obj.futureMod, { version: 9, flag: true, list: [1, 2, 3] }, sample.name);
                assert.equal(obj.meta.portrait, 'p.png', sample.name);
                assert.equal(obj.map.seed, 4242, sample.name);
                assert.deepEqual(obj.snapshot.futureSystem, { nested: { a: 1 }, tags: ['x', 'y'] }, sample.name);
            }

            const reload = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(reload.record.status, 'committed', `${sample.name} reload: ${reload.record.reason}`);
            assert.equal(reload.load.migration.fromVersion, 2, sample.name);
            assert.equal(reload.load.migration.migrated, false, sample.name);
            assert.deepEqual(runtimeCheckpoint(await worldState(page)), sample.expected, `${sample.name} reload state`);
            if (sample.unknown) {
                const resavedAgain = await page.evaluate(() => window.__neoPort.debugSaveGame());
                assert.equal(resavedAgain.record.status, 'committed');
                const objAgain = JSON.parse(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw())).objSG;
                assert.equal(objAgain.migration.history.length, 1, 'history not duplicated across load/save cycles');
                assert.deepEqual(objAgain.snapshot.futureSystem, { nested: { a: 1 }, tags: ['x', 'y'] });
            }
        }

        // Re-save unknown sample, then reload the whole page and load the migrated save again.
        const loadRichAgain = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), sampleBase.raw);
        assert.equal(loadRichAgain.record.status, 'committed', loadRichAgain.record.reason);
        assert.deepEqual(runtimeCheckpoint(await worldState(page)), baseline);
        const unknownResave = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), sampleUnknown.raw);
        assert.equal(unknownResave.record.status, 'committed');
        const finalSave = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(finalSave.record.status, 'committed');
        const finalRaw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());

        await page.reload();
        await openWorldSeeded(env, page, 999);
        const afterRefresh = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), finalRaw);
        assert.equal(afterRefresh.record.status, 'committed', afterRefresh.record.reason);
        assert.equal(afterRefresh.load.migration.fromVersion, 2);
        assert.deepEqual(runtimeCheckpoint(await worldState(page)), baseline, 'refresh load matches original baseline');
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 84 corruption, illegal parent-child refs and unsettled queues are refused atomically while valid saves recover', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await setupRichWorld(page);
        const before = runtimeCheckpoint(await worldState(page));
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const parsed = JSON.parse(raw);
        const snap = parsed.objSG.snapshot;
        const parentItem = snap.inv.items.find(([, it]) => it.parentUid != null) ?? snap.inv.items[0];
        const contentItem = snap.inv.items.find(([, it]) => it.parentUid == null && Array.isArray(it.contents) && it.contents.length > 0)
            ?? snap.inv.items[0];

        const cases = [
            { name: 'malformed JSON', raw: '{"objSG":', reason: /无法解析 JSON/ },
            { name: 'missing objSG', mutate: (d) => { delete d.objSG; }, reason: /缺少 objSG/ },
            { name: 'future version', mutate: (d) => { d.objSG.portSaveVersion = 3; }, reason: /版本.*高于/ },
            { name: 'old version', mutate: (d) => { d.objSG.portSaveVersion = 0; }, reason: /版本/ },
            { name: 'missing snapshot', mutate: (d) => { delete d.objSG.snapshot; }, reason: /缺少世界快照/ },
            { name: 'bad migration schema', mutate: (d) => { d.objSG.migration.schema = 1; }, reason: /迁移元数据/ },
            { name: 'bad migration history', mutate: (d) => { d.objSG.migration.history = [{ from: 1, to: 2, changes: [1] }]; }, reason: /迁移历史/ },
            { name: 'parentUid dangling', mutate: (d) => {
                const it = d.objSG.snapshot.inv.items.find(([u]) => u === parentItem[0])[1];
                it.parentUid = 987654321;
            }, reason: /parentUid 987654321 不存在/ },
            { name: 'contents dangling', mutate: (d) => {
                const it = d.objSG.snapshot.inv.items.find(([u]) => u === contentItem[0])[1];
                it.contents.push(987654321);
            }, reason: /987654321|contents/ },
            { name: 'active battle', mutate: (d) => { d.objSG.snapshot.battle = { combatants: [] }; }, reason: /Battle/ },
            { name: 'pending encounter list', mutate: (d) => { d.objSG.snapshot.pendingEncounters = [236]; }, reason: /未结算遭遇队列/ },
            { name: 'blocked world event', mutate: (d) => { d.objSG.snapshot.blocked = { kind: 'world', encounterId: 67 }; }, reason: /未结算世界事件/ },
            { name: 'player dead', mutate: (d) => { d.objSG.snapshot.alive = false; }, reason: /死亡|GameOver/ },
        ];
        for (const c of cases) {
            let rawCase;
            if (c.raw) rawCase = c.raw;
            else {
                const data = JSON.parse(raw);
                c.mutate(data);
                rawCase = JSON.stringify(data);
            }
            const res = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawCase);
            assert.equal(res.record.status, 'refused', `${c.name}: ${res.record.reason}`);
            assert.equal(res.record.applied, false, c.name);
            assert.match(res.record.reason, c.reason, c.name);
            assert.deepEqual(runtimeCheckpoint(await worldState(page)), before, `${c.name} leaves current world unchanged`);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), raw, `${c.name} leaves save bytes unchanged`);
        }
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        assert.deepEqual(runtimeCheckpoint(await worldState(page)), before, 'valid save still loads after refusals');
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 84 migration failure and transaction faults roll back world, save bytes and preserved unknown fields', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await setupRichWorld(page);
        const before = runtimeCheckpoint(await worldState(page));
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const sampleUnknown = makeV1Sample(saved.save.raw, { unknown: true });
        const sampleBase = makeV1Sample(saved.save.raw, {});
        assert.ok(sampleBase.stripped.length > 0);

        // Load the unknown-field sample first so preserved fields are active in memory.
        const loadedUnknown = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), sampleUnknown.raw);
        assert.equal(loadedUnknown.record.status, 'committed', loadedUnknown.record.reason);
        const loadedSave = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(loadedSave.record.status, 'committed');
        const saveBytes = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        const worldBefore = runtimeCheckpoint(await worldState(page));

        for (const fault of ['migration-fail', 'apply-throw', 'validate-fail']) {
            const res = await page.evaluate(([r, f]) => window.__neoPort.debugLoadGameRaw(r, { fault: f }), [sampleBase.raw, fault]);
            assert.equal(res.record.status, fault === 'migration-fail' ? 'refused' : 'rolled-back', `${fault}: ${res.record.reason}`);
            assert.equal(res.record.applied, false, fault);
            if (fault === 'migration-fail') assert.match(res.record.reason, /迁移失败/);
            else if (fault === 'validate-fail') assert.match(res.record.reason, /校验失败/);
            else assert.match(res.record.reason, /apply 异常/);
            assert.deepEqual(runtimeCheckpoint(await worldState(page)), worldBefore, `${fault} restores world`);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), saveBytes, `${fault} restores save bytes`);
        }

        // Preserved unknown fields survive the failed migrations on the next save.
        const resaved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(resaved.record.status, 'committed', resaved.record.reason);
        const obj = JSON.parse(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw())).objSG;
        assert.deepEqual(obj.futureMod, { version: 9, flag: true, list: [1, 2, 3] });
        assert.equal(obj.meta.portrait, 'p.png');
        assert.equal(obj.map.seed, 4242);
        assert.deepEqual(obj.snapshot.futureSystem, { nested: { a: 1 }, tags: ['x', 'y'] });
        assert.equal(obj.migration.history.length, 1);
        assert.equal(obj.portSaveVersion, 2);

        const goodLoad = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), sampleUnknown.raw);
        assert.equal(goodLoad.record.status, 'committed', goodLoad.record.reason);
        assert.deepEqual(runtimeCheckpoint(await worldState(page)), before, 'successful migration after failures restores baseline');
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});
