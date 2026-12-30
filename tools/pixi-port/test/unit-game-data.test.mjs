import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXmlTables, fakeDataHandler } from '../test-fast/unit/xml-rows.mjs';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
const { buildGameData } = await import('../test-fast/unit/.build/game-data.mjs');
const { parseBattleMoves } = await import('../test-fast/unit/.build/battle-runtime.mjs');

test('XML rows parse into real GameData tables without browser globals', () => {
    const tables = readXmlTables();
    const data = buildGameData(fakeDataHandler(tables));
    assert.equal(data.battleMoves.length, 63);
    assert.equal(data.items.size, 655);
    assert.equal(data.conditions.size, 872);
    assert.equal(data.creatures.templates.size, 28);
    assert.ok(tables.creatures.length > 0);
    assert.ok(tables.creatures.every((row) => row.id != null && row.nTreasureID != null));
});

test('parseBattleMoves preserves XML field defaults, groups and nested consequences', () => {
    const rows = readXmlTables().battlemoves;
    const moves = parseBattleMoves(rows);
    assert.equal(moves.length, rows.filter((row) => row.strID).length);
    const closeAttack = moves.find((move) => move.id === '90.33');
    assert.deepEqual(closeAttack.chanceType, [0, 1, 1]);
    assert.equal(closeAttack.seeThem, 1);
    assert.equal(closeAttack.seeUs, 2);
    assert.equal(closeAttack.inAttackRange, true);
    assert.equal(closeAttack.minCharges, 1);
    assert.equal(closeAttack.attackModeType, 0);
    assert.deepEqual(closeAttack.groups, ['offense']);
    assert.ok(closeAttack.usPre.includes(-188));
    assert.ok(closeAttack.consequences.vPairConditions.length > 0);
    const retreat = moves.find((move) => move.id === '90.38');
    assert.deepEqual(retreat.chanceType, [0, 7, 0]);
    assert.deepEqual(retreat.groups, ['retreat']);
    assert.equal(retreat.minRange, -1);
    assert.equal(retreat.maxRange, -1);
    assert.equal(retreat.priority, 0.9);
    assert.equal(retreat.detect, 0.25);
    const synthetic = parseBattleMoves([{ strID: 'test.move', vChanceType: '1,2,3', vUsPreConditions: '4,-5,6', vUsConditions: '[1,2,3][4,5,6]', fChance: '', bApproach: '1' }]);
    assert.equal(synthetic.length, 1);
    assert.deepEqual(synthetic[0].chanceType, [1, 2, 3]);
    assert.deepEqual(synthetic[0].usPre, [4, -5, 6]);
    assert.deepEqual(synthetic[0].consequences.vUsConditions, [[1, 2, 3], [4, 5, 6]]);
    assert.equal(synthetic[0].chance, 1);
    assert.equal(synthetic[0].seeThem, 2);
    assert.equal(synthetic[0].minRange, -1);
    assert.deepEqual(synthetic[0].groups, ['approach']);
    assert.equal(parseBattleMoves([{ strName: 'missing id' }]).length, 0);
});
