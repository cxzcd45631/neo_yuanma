import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
const {
    CURRENT_PORT_SAVE_VERSION, migratePortSaveObject, pickKnownSnapshot, pickKnownMap,
} = await import('../test-fast/unit/.build/save-migration.mjs');

function minimalV1(extra = {}) {
    return {
        portSaveVersion: 1,
        savedAt: { year: 1, month: 2, day: 3, hour: 4 },
        meta: { playerName: 'tester', skills: [], traits: [], knownRecipeIds: [], startHex: { x: 20, y: 163 } },
        map: { name: 'map', width: 2, height: 2, codes: [1, 1, 1, 1] },
        snapshot: {
            date: { year: 1, month: 2, day: 3, hour: 4 },
            alive: true,
            ai: { creatures: [{ id: 1, templateId: 1 }], forbidden: [], nextId: 2 },
            inv: { items: [], slots: [] },
            wounds: [],
        },
        ...extra,
    };
}

test('save-migration v1 → v2 fills defaults, records history and is idempotent', () => {
    const input = minimalV1();
    const frozen = JSON.stringify(input);
    const migrated = migratePortSaveObject(input);
    assert.equal(migrated.ok, true, migrated.reason);
    assert.equal(JSON.stringify(input), frozen, 'input object is not mutated');
    assert.equal(migrated.data.portSaveVersion, 2);
    assert.equal(migrated.report.fromVersion, 1);
    assert.equal(migrated.report.toVersion, CURRENT_PORT_SAVE_VERSION);
    assert.equal(migrated.report.migrated, true);
    assert.deepEqual(migrated.report.steps, [{ from: 1, to: 2, changes: ['portSaveVersion 1 → 2', '补充缺失字段默认值 ' + migrated.report.defaultsApplied.length + ' 项'] }]);
    assert.deepEqual(migrated.data.messages, []);
    assert.deepEqual(migrated.data.unsupportedWorld, []);
    const snap = migrated.data.snapshot;
    assert.deepEqual(snap.crippled, []);
    assert.equal(snap.battle, null);
    assert.equal(snap.battleEntry, null);
    assert.equal(snap.blocked, null);
    assert.equal(snap.pendingWorldEncounter, null);
    assert.deepEqual(snap.pendingEncounters, []);
    assert.deepEqual(snap.combatEncounterQueue, []);
    assert.deepEqual(snap.playerFactionRep, []);
    assert.equal(snap.scavTutorialSeen, false);
    assert.deepEqual(snap.tileScents, []);
    assert.deepEqual(snap.engineUnsupported, []);
    assert.deepEqual(snap.unsupportedWorld, []);
    const ai = snap.ai.creatures[0];
    assert.deepEqual(ai.encounterQueue, []);
    assert.deepEqual(ai.immunities, []);
    assert.deepEqual(ai.factionRep, []);
    assert.equal(ai.spied, false);
    assert.ok(migrated.report.defaultsApplied.includes('messages'));
    assert.ok(migrated.report.defaultsApplied.includes('snapshot.crippled'));
    assert.ok(migrated.report.defaultsApplied.includes('snapshot.ai.creatures[0].spied'));
    assert.equal(migrated.migration.schema, 2);
    assert.equal(migrated.migration.history.length, 1);
    assert.deepEqual(migrated.migration.history[0].from, 1);

    const again = migratePortSaveObject(migrated.data);
    assert.equal(again.ok, true, again.reason);
    assert.equal(again.report.migrated, false);
    assert.equal(again.report.fromVersion, 2);
    assert.deepEqual(again.report.steps, []);
    assert.equal(again.migration.history.length, 1, 're-migration does not duplicate history');
    assert.equal(again.data.portSaveVersion, 2);
});

test('save-migration preserves unknown top-level/meta/map/snapshot fields and reports their paths', () => {
    const input = minimalV1({
        futureMod: { version: 9, flag: true },
        meta: { playerName: 'tester', skills: [], traits: [], knownRecipeIds: [], startHex: { x: 20, y: 163 }, portrait: 'p.png' },
        map: { name: 'map', width: 2, height: 2, codes: [1, 1, 1, 1], seed: 4242 },
        snapshot: {
            date: { year: 1, month: 2, day: 3, hour: 4 },
            alive: true,
            ai: { creatures: [], forbidden: [], nextId: 1 },
            inv: { items: [], slots: [] },
            wounds: [],
            futureSystem: { nested: [1, 2, 3] },
        },
    });
    const migrated = migratePortSaveObject(input);
    assert.equal(migrated.ok, true, migrated.reason);
    assert.deepEqual(migrated.report.unknownKeys.topLevel, ['futureMod']);
    assert.deepEqual(migrated.report.unknownKeys.meta, ['portrait']);
    assert.deepEqual(migrated.report.unknownKeys.map, ['seed']);
    assert.deepEqual(migrated.report.unknownKeys.snapshot, ['futureSystem']);
    assert.deepEqual(migrated.data.futureMod, { version: 9, flag: true });
    assert.equal(migrated.data.meta.portrait, 'p.png');
    assert.equal(migrated.data.map.seed, 4242);
    assert.deepEqual(migrated.data.snapshot.futureSystem, { nested: [1, 2, 3] });
    assert.deepEqual(migrated.preserved.topLevel, { futureMod: { version: 9, flag: true } });
    assert.deepEqual(migrated.preserved.snapshot, { futureSystem: { nested: [1, 2, 3] } });
    assert.deepEqual(migrated.migration.unknownKeys, migrated.report.unknownKeys);

    const known = pickKnownSnapshot(migrated.data.snapshot);
    assert.equal('futureSystem' in known, false);
    assert.equal(known.alive, true);
    assert.deepEqual(pickKnownMap(migrated.data.map), { name: 'map', width: 2, height: 2, codes: [1, 1, 1, 1] });

    const v2Again = migratePortSaveObject(migrated.data);
    assert.equal(v2Again.ok, true, v2Again.reason);
    assert.deepEqual(v2Again.data.futureMod, { version: 9, flag: true });
    assert.deepEqual(v2Again.report.unknownKeys, migrated.report.unknownKeys);
});

test('save-migration rejects unsupported versions, missing snapshot and malformed migration metadata', () => {
    for (const [obj, pattern] of [
        [null, /缺少 objSG/],
        [{}, /版本/],
        [{ portSaveVersion: 0, snapshot: {} }, /版本/],
        [{ portSaveVersion: 3, snapshot: {} }, /版本.*高于/],
        [{ portSaveVersion: '2', snapshot: {} }, /版本/],
        [{ portSaveVersion: 1, snapshot: null }, /缺少世界快照/],
        [minimalV1({ migration: { schema: 1, history: [] } }), /schema/],
        [minimalV1({ migration: { schema: 2, history: 'bad' } }), /迁移历史/],
        [minimalV1({ migration: { schema: 2, history: [{ from: 1, to: 2, changes: [1] }] } }), /迁移历史/],
        [minimalV1({ messages: 'bad' }), /消息记录/],
        [minimalV1({ unsupportedWorld: [1] }), /未支持记录/],
    ]) {
        const result = migratePortSaveObject(obj);
        assert.equal(result.ok, false);
        assert.match(result.reason, pattern);
    }
});
