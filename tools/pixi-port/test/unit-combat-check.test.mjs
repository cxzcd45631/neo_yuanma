import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXmlTables, fakeDataHandler } from '../test-fast/unit/xml-rows.mjs';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
const { buildGameData } = await import('../test-fast/unit/.build/game-data.mjs');
const { evaluateBattleMoveSuccess } = await import('../test-fast/unit/.build/combat-check.mjs');
const { attackHitChance, retreatChance } = await import('../test-fast/unit/.build/battle-runtime.mjs');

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

function battle(overrides = {}) {
    return {
        tile: { x: 0, y: 0, code: 0, minRange: 1, maxRange: 9 },
        cover: 0, ground: 0.5, combatants: [], orderVerified: false, pairs: [],
        hoursPerTurn: 0.01, roundsResolved: 0, settlement: 'blocked-unresolved-equipment', ...overrides,
    };
}

function moveById(id, chanceType) {
    const found = data.battleMoves.find((move) => move.id === id);
    assert.ok(found, `missing move ${id}`);
    return chanceType ? { ...found, chanceType } : found;
}

function evaluate(overrides = {}) {
    const pair = { us: 'a', them: 'b', range: 3, usSpotted: true, themSpotted: true, ...overrides.pair };
    return evaluateBattleMoveSuccess({
        move: overrides.move ?? moveById('90.33'),
        pair,
        us: actor(overrides.us),
        them: actor({ id: 'b', ...overrides.them }),
        battle: battle(overrides.battle),
        tileLight: overrides.tileLight ?? 0,
        precip: overrides.precip ?? false,
        rng: overrides.rng ?? (() => 0.5),
        opponentEngages: overrides.opponentEngages,
    });
}

test('CheckAttack normal branch computes formula, uses <= and records one hit roll', () => {
    const chance = attackHitChance({ defense: 0, light: 0, type: 0, range: 3, modeRange: 2, precip: false, cover: 0, modifier: 1 });
    const hit = evaluate({ rng: () => 0.5 });
    assert.equal(hit.supported, true);
    assert.equal(hit.branch, 'normal');
    assert.equal(hit.chance, chance);
    assert.equal(hit.success, true);
    assert.equal(hit.attackType, 0);
    assert.deepEqual(hit.rolls, [0.5]);
    assert.equal(hit.draws, 1);
    assert.equal(hit.formula.range, 3);
    assert.equal(hit.formula.modeRange, 2);
    const miss = evaluate({ rng: () => 0.99, them: { defense: 0.5 } });
    assert.equal(miss.success, false);
    assert.equal(miss.chance, 0.5);
    assert.deepEqual(miss.rolls, [0.99]);
    const boundary = evaluate({ rng: () => 0.5, them: { defense: 0.5 } });
    assert.equal(boundary.success, true);
});

test('CheckAttack sleeping, unspotted and unresolved branches follow CombatPair rules', () => {
    const awake = evaluate({ us: { asleep: true }, them: { asleep: true, sleepAwareness: 0.5 }, rng: () => 0.6 });
    assert.equal(awake.branch, 'sleep-awake');
    assert.equal(awake.success, true);
    assert.equal(awake.chance, null);
    assert.deepEqual(awake.rolls, [0.6]);
    assert.equal(awake.draws, 1);
    const sleepDetected = evaluate({ them: { asleep: true, sleepAwareness: 0.5 }, rng: () => 0.5 });
    assert.equal(sleepDetected.branch, 'normal');
    assert.equal(sleepDetected.draws, 2);
    const unspotted = evaluate({ pair: { usSpotted: false } });
    assert.equal(unspotted.branch, 'unspotted');
    assert.equal(unspotted.success, true);
    assert.equal(unspotted.chance, null);
    assert.equal(unspotted.draws, 0);
    const unresolved = evaluate({ pair: { usSpotted: null } });
    assert.equal(unresolved.supported, false);
    assert.equal(unresolved.draws, 0);
    assert.match(unresolved.reason, /UsSpotted/);
    const noRange = evaluate({ us: { modeRange: null } });
    assert.equal(noRange.supported, false);
    assert.match(noRange.reason, /m_nRange/);
});

test('CheckTrip normal/custom branches apply multipliers and strict roll comparison', () => {
    const normal = evaluate({ move: moveById('90.35', [0, 3, 0]), battle: { ground: 0.5 }, rng: () => 0.5 });
    assert.equal(normal.branch, 'trip-normal');
    assert.equal(normal.chance, 0.5 / 16);
    assert.equal(normal.success, false);
    assert.equal(normal.draws, 1);
    const normalTrip = evaluate({ move: moveById('90.35', [0, 3, 0]), battle: { ground: 0.5 }, rng: () => 0.03 });
    assert.equal(normalTrip.success, true);
    const custom = evaluate({ move: moveById('90.35', [0, 4, 2]), battle: { ground: 0.5 }, rng: () => 0.06 });
    assert.equal(custom.branch, 'trip-custom');
    assert.equal(custom.chance, 0.5 / 16 * 2);
    assert.equal(custom.success, true);
    const halved = evaluate({ move: moveById('90.35', [0, 3, 0]), us: { conditions: [52] }, battle: { ground: 0.5 }, rng: () => 0.01 });
    assert.equal(halved.chance, 0.5 / 16 * 0.5);
    assert.equal(halved.success, true);
    const zeroed = evaluate({ move: moveById('90.35', [0, 3, 0]), us: { conditions: [370] }, battle: { ground: 1 }, rng: () => 0 });
    assert.equal(zeroed.chance, 0);
    assert.equal(zeroed.success, false);
});

test('retreat, flat, morale, always and default branches match BattleMove.Succeeds', () => {
    const retreatMove = moveById('90.38');
    const chance = retreatChance({
        range: 3, min: 1, max: 9, actorMoves: 3, opponentMoves: 2, opponentEngages: true,
        opponentSpottedActor: true, opponentConditions: new Set(), actorConditions: new Set(),
    });
    const retreatSuccess = evaluate({ move: retreatMove, them: { movesPerTurn: 2 }, rng: () => 0.34, opponentEngages: true });
    assert.equal(retreatSuccess.branch, 'retreat');
    assert.equal(retreatSuccess.chance, chance);
    assert.equal(retreatSuccess.success, true);
    const retreatFail = evaluate({ move: retreatMove, them: { movesPerTurn: 2 }, rng: () => 0.35, opponentEngages: true });
    assert.equal(retreatFail.success, false);
    const retreatBlocked = evaluate({ move: retreatMove, us: { conditions: [144] }, rng: () => 0 });
    assert.equal(retreatBlocked.chance, 0);
    assert.equal(retreatBlocked.success, false);
    const flat = evaluate({ move: moveById('90.35', [0, 6, 0.5]), rng: () => 0.5 });
    assert.equal(flat.branch, 'flat');
    assert.equal(flat.chance, 0.5);
    assert.equal(flat.success, true);
    const flatFail = evaluate({ move: moveById('90.35', [0, 6, 0.5]), rng: () => 0.51 });
    assert.equal(flatFail.success, false);
    const always = evaluate({ move: moveById('90.35', [0, 0, 0]), rng: () => { throw Error('must not draw'); } });
    assert.equal(always.branch, 'always');
    assert.equal(always.success, true);
    assert.equal(always.draws, 0);
    const morale = evaluate({ move: moveById('90.35', [0, 5, 0]), rng: () => { throw Error('must not draw'); } });
    assert.equal(morale.branch, 'morale');
    assert.equal(morale.success, true);
    assert.equal(morale.draws, 0);
    const fallback = evaluate({ move: moveById('90.35', [0, 9, 0]), rng: () => { throw Error('must not draw'); } });
    assert.equal(fallback.branch, 'default');
    assert.equal(fallback.success, true);
    assert.equal(fallback.draws, 0);
});

test('invalid RNG draws throw instead of being recorded as combat checks', () => {
    for (const bad of [1, 1.5, Number.NaN, -0.1]) {
        assert.throws(() => evaluate({ rng: () => bad }), /invalid combat check RNG draw/);
    }
});
