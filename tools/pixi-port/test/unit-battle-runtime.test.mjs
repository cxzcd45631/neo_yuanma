import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXmlTables, fakeDataHandler } from '../test-fast/unit/xml-rows.mjs';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
const { buildGameData } = await import('../test-fast/unit/.build/game-data.mjs');
const runtime = await import('../test-fast/unit/.build/battle-runtime.mjs');
const {
    attackHitChance, retreatChance, previewAttackCheck, previewTripCheck,
    effectiveRange, makeBattle, battleMoveForId, previewBattleMoves, checkBattleMoveAvailability,
} = runtime;

const data = buildGameData(fakeDataHandler());

function actor(overrides = {}) {
    return {
        id: 'a', creatureId: null, templateId: 1, faction: 0, leader: null, conditions: [],
        asleep: false, modeId: 1, modeType: 0, modeRange: 2, chargesLeft: 3, equipped: true,
        modeItemUid: 1, visibility: 1, light: 0, minLight: 0, detection: 1, defense: 0,
        sleepAwareness: 0.5, morale: 1, attDmgMult: 1, defDmgMult: 1, fatigueModifier: 0,
        movesPerTurn: 3, movesLeft: 3, cover: 0, order: 0, alive: true, exitBattle: 0,
        moveId: null, targetId: null, moveLastId: null, targetLastId: null, ...overrides,
    };
}

function tile(overrides = {}) {
    return {
        col: 4, row: 7, code: 0,
        type: { minRange: 1, maxRange: 5, vizLimiter: 0.5, terrainCost: 1 },
        ...overrides,
    };
}

test('attackHitChance implements melee, ranged and minimum-clamp formulas', () => {
    assert.equal(attackHitChance({ defense: 0.2, light: 0, type: 0, range: 1, modeRange: 2, precip: false, cover: 0, modifier: 1 }), 0.8);
    assert.equal(attackHitChance({ defense: 2, light: 0, type: 0, range: 1, modeRange: 1, precip: false, cover: 0, modifier: 1 }), 0.05);
    assert.ok(Math.abs(attackHitChance({ defense: 0.2, light: 0.5, type: 1, range: 2, modeRange: 3, precip: true, cover: 0.25, modifier: 2 }) - 0.73125) < 1e-12);
    assert.ok(Math.abs(attackHitChance({ defense: 0, light: 0, type: 1, range: 1, modeRange: 0, precip: false, cover: 0, modifier: 1 }) - 2 / 3) < 1e-12);
});

test('retreatChance covers blockers, automatic retreat, range/moves and condition modifiers', () => {
    const base = {
        range: 5, min: 1, max: 9, actorMoves: 3, opponentMoves: 2, opponentEngages: true,
        opponentSpottedActor: true, opponentConditions: new Set(), actorConditions: new Set(),
    };
    assert.equal(retreatChance({ ...base, actorConditions: new Set([144]) }), 0);
    assert.equal(retreatChance({ ...base, actorConditions: new Set([145]) }), 0);
    assert.equal(retreatChance({ ...base, opponentEngages: false }), 1);
    assert.equal(retreatChance({ ...base, opponentSpottedActor: false }), 1);
    assert.equal(retreatChance(base), 0.6);
    assert.ok(Math.abs(retreatChance({ ...base, opponentConditions: new Set([143, 144, 145, 146, 477]), actorConditions: new Set([477]) }) - 1.4) < 1e-12);
    assert.ok(Math.abs(retreatChance({ ...base, range: 0 }) - 0.1) < 1e-12);
});

test('previewAttackCheck handles sleeping awareness, unspotted auto-hit and normal rolls', () => {
    const base = {
        defense: 0.2, light: 0, type: 0, range: 1, modeRange: 2, precip: false, cover: 0,
        modifier: 1, targetAsleep: true, targetSleepAwareness: 0.5, usSpotted: true,
        awarenessRoll: 0.6, hitRoll: 0.1,
    };
    assert.deepEqual(previewAttackCheck(base), { hit: true, branch: 'sleep-awake', chance: null, awarenessRoll: 0.6, hitRoll: null, draws: 1 });
    const awake = previewAttackCheck({ ...base, awarenessRoll: 0.5 });
    assert.equal(awake.branch, 'normal');
    assert.equal(awake.chance, 0.8);
    assert.equal(awake.hit, true);
    assert.equal(awake.draws, 2);
    assert.equal(previewAttackCheck({ ...base, targetAsleep: false, usSpotted: false, hitRoll: 0.99 }).branch, 'unspotted');
    assert.equal(previewAttackCheck({ ...base, targetAsleep: false, usSpotted: true, hitRoll: 0.8 }).hit, true);
    assert.equal(previewAttackCheck({ ...base, targetAsleep: false, usSpotted: true, hitRoll: 0.81 }).hit, false);
});

test('previewTripCheck uses ground/16, condition 52/370 multipliers and strict less-than', () => {
    assert.deepEqual(previewTripCheck({ ground: 8, multiplier: 1, actorConditions: [], roll: 0.49 }), { chance: 0.5, roll: 0.49, trip: true });
    assert.equal(previewTripCheck({ ground: 8, multiplier: 1, actorConditions: [], roll: 0.5 }).trip, false);
    assert.equal(previewTripCheck({ ground: 8, multiplier: 2, actorConditions: new Set([52]), roll: 0.49 }).trip, true);
    assert.equal(previewTripCheck({ ground: 8, multiplier: 2, actorConditions: new Set([52]), roll: 0.5 }).trip, false);
    assert.equal(previewTripCheck({ ground: 8, multiplier: 1, actorConditions: [370], roll: 0 }).trip, false);
});

test('effectiveRange doubles ranged mode unless condition 87 is present', () => {
    const pair = { us: 'a', them: 'b', range: 3, usSpotted: true, themSpotted: true };
    assert.equal(effectiveRange(pair, actor({ modeType: 0 })), 3);
    assert.equal(effectiveRange(pair, actor({ modeType: 1, conditions: [] })), 6);
    assert.equal(effectiveRange(pair, actor({ modeType: 1, conditions: [87] })), 3);
});

test('makeBattle validates occupants and consumes cover, ground then pair range RNG', () => {
    const rolls = [0.5, 0.25, 0.4];
    let index = 0;
    const rng = () => rolls[index++];
    const a = actor({ id: 'a', leader: 2, faction: 0 });
    const b = actor({ id: 'b', leader: 5, faction: 1 });
    const battle = makeBattle(tile(), [a, b], true, rng, (us) => us.id === 'a' ? true : false);
    assert.equal(index, 3);
    assert.equal(battle.orderVerified, true);
    assert.deepEqual(battle.combatants.map((c) => c.id), ['b', 'a']);
    assert.ok(Math.abs(battle.cover - Math.min(1, 0.5 * 0.33 * 1.5)) < 1e-12);
    assert.equal(battle.ground, Math.min(1, 0.25 + 0.25));
    assert.equal(battle.pairs.length, 2);
    assert.deepEqual(battle.pairs.find((p) => p.us === 'a'), { us: 'a', them: 'b', range: 2, usSpotted: false, themSpotted: true });
    assert.deepEqual(battle.pairs.find((p) => p.us === 'b'), { us: 'b', them: 'a', range: 2, usSpotted: true, themSpotted: false });
    assert.equal(battle.settlement, 'blocked-unresolved-equipment');
    assert.throws(() => makeBattle(tile(), [a], false, () => 0.5, () => true), /unresolved battle occupants\/range/);
    assert.throws(() => makeBattle(tile({ type: { minRange: 3, maxRange: 1, vizLimiter: 0, terrainCost: 0 } }), [a, b], false, () => 0.5, () => true), /unresolved battle occupants\/range/);
    assert.throws(() => makeBattle(tile(), [a, b], false, () => 1, () => true), /invalid battle RNG draw/);
    assert.throws(() => makeBattle(tile(), [a, b], false, undefined, () => true), /battle RNG is required/);
});

test('move availability and previews use real BattleMove definitions without drawing RNG', () => {
    const a = actor({ id: 'a', leader: 1, faction: 0, modeType: 0, modeRange: 2, chargesLeft: 2 });
    const b = actor({ id: 'b', leader: 2, faction: 1, modeType: 0, modeRange: 2, chargesLeft: 2 });
    const battle = makeBattle(tile(), [a, b], false, () => 0.2, () => true);
    const pair = battle.pairs.find((p) => p.us === 'a');
    const closeAttack = battleMoveForId(data, '90.33');
    const retreat = battleMoveForId(data, '90.38');
    assert.ok(closeAttack && retreat);
    const preview = previewBattleMoves(battle, pair, [closeAttack, retreat]);
    assert.equal(preview.length, 2);
    const attackPreview = preview.find((entry) => entry.move.id === '90.33');
    assert.equal(attackPreview.status, 'available');
    assert.equal(attackPreview.wouldDraw, 1);
    assert.equal(attackPreview.chanceRoll, null);
    assert.ok(attackPreview.checks.some((check) => check.check === 'chance' && check.status === 'pass'));
    const retreatPreview = preview.find((entry) => entry.move.id === '90.38');
    assert.equal(retreatPreview.status, 'unavailable');
    assert.equal(retreatPreview.reason, 'sight');
    assert.equal(checkBattleMoveAvailability(battle, pair, closeAttack, { roll: 0.99 }).status, 'available');
    assert.throws(() => checkBattleMoveAvailability(battle, pair, closeAttack, { roll: 1 }), /invalid hypothetical FLAT roll/);
    assert.equal(battleMoveForId(data, 'missing.move'), undefined);
});
