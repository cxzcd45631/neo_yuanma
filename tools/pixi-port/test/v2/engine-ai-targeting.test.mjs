import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    createEngine, spawnCreature, patchCreature, creatureStep, visibleFor, setSunlightEnv,
    spawnGroundItem, creatureName, coreWorld,
} from '../../test-infra/v2/engine-harness.mjs';

const rolls = () => Array(64).fill(0.5);

async function openDayWorld(seed = 2026) {
    const ctx = await createEngine({ seed });
    setSunlightEnv(ctx, false, 2);
    return ctx;
}

const creature = (world, id) => world.ai.creatures.find((c) => c.id === id);

test('V2 stage 68 hostile target scoring replaces lower candidates and keeps equal-score scan order', async () => {
    {
        const ctx = await openDayWorld();
        const obs = spawnCreature(ctx, 1, 2, 22, []);
        const first = spawnCreature(ctx, 2, 2, 26, []);
        const second = spawnCreature(ctx, 5, 2, 26, []);
        patchCreature(ctx, obs.id, { movesLeft: 1, conditions: [34, 392, 50, 60, 72], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        patchCreature(ctx, first.id, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        patchCreature(ctx, second.id, { movesLeft: 0, conditions: [50], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        const visible = visibleFor(ctx, obs.id);
        assert.ok(visible.some((t) => t.x === 2 && t.y === 26));
        const step = creatureStep(ctx, rolls());
        assert.equal(step.blocked, null);
        assert.equal(step.rngCursor, 14);
        const w = ctx.world;
        const observer = creature(w, obs.id);
        const firstSnap = creature(w, first.id);
        const secondSnap = creature(w, second.id);
        assert.ok(creatureName(ctx, firstSnap) !== creatureName(ctx, secondSnap));
        assert.deepEqual([observer.col, observer.row], [2, 24]);
        assert.equal(observer.activity, `following ${creatureName(ctx, secondSnap)}`,
            'higher-morale second occupant replaces the first candidate');
        assert.deepEqual([firstSnap.col, firstSnap.row], [2, 26]);
        assert.deepEqual([secondSnap.col, secondSnap.row], [2, 26]);
    }
    {
        const ctx = await openDayWorld();
        const obs = spawnCreature(ctx, 1, 2, 22, []);
        const first = spawnCreature(ctx, 2, 2, 26, []);
        const second = spawnCreature(ctx, 5, 2, 26, []);
        patchCreature(ctx, obs.id, { movesLeft: 1, conditions: [34, 392], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        patchCreature(ctx, first.id, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        patchCreature(ctx, second.id, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        const step = creatureStep(ctx, rolls());
        assert.equal(step.blocked, null);
        assert.equal(step.rngCursor, 14);
        const w = ctx.world;
        const observer = creature(w, obs.id);
        const firstSnap = creature(w, first.id);
        const secondSnap = creature(w, second.id);
        assert.deepEqual([observer.col, observer.row], [2, 24]);
        assert.equal(observer.activity, `following ${creatureName(ctx, firstSnap)}`,
            'equal score keeps the first occupant in scan order');
        assert.ok(creatureName(ctx, firstSnap) !== creatureName(ctx, secondSnap));
    }
});

test('V2 stage 68 fleeing targets and dark visibility follow AS3 fixed stream', async () => {
    {
        const ctx = await openDayWorld();
        const obs = spawnCreature(ctx, 1, 2, 22, []);
        const target = spawnCreature(ctx, 2, 2, 26, []);
        patchCreature(ctx, obs.id, { movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        patchCreature(ctx, target.id, { movesLeft: 0, conditions: [50], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        const step = creatureStep(ctx, rolls());
        assert.equal(step.blocked, null);
        assert.equal(step.rngCursor, 14);
        const w = ctx.world;
        const observer = creature(w, obs.id);
        const targetSnap = creature(w, target.id);
        assert.deepEqual([observer.col, observer.row], [2, 20]);
        assert.equal(observer.activity, `fleeing ${creatureName(ctx, targetSnap)}`);
        assert.deepEqual([targetSnap.col, targetSnap.row], [2, 26]);
    }
    {
        const ctx = await openDayWorld();
        setSunlightEnv(ctx, false, 4);
        const obs = spawnCreature(ctx, 1, 2, 20, []);
        const target = spawnCreature(ctx, 2, 2, 26, []);
        patchCreature(ctx, obs.id, { movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        patchCreature(ctx, target.id, { movesLeft: 0, conditions: [50], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        const visible = visibleFor(ctx, obs.id);
        assert.ok(visible.some((t) => t.x === 2 && t.y === 20));
        assert.ok(!visible.some((t) => t.x === 2 && t.y === 26), 'darkness removes the distant target tile');
        const step = creatureStep(ctx, rolls());
        assert.equal(step.blocked, null);
        assert.equal(step.rngCursor, 15);
        const w = ctx.world;
        const observer = creature(w, obs.id);
        assert.deepEqual([observer.col, observer.row], [2, 22]);
        assert.ok(observer.conditions.includes(109), 'dark tile adds blur condition 109');
        assert.ok(!observer.activity.startsWith('fleeing') && !observer.activity.startsWith('following'),
            'unseen dark target cannot drive flee/follow selection: ' + observer.activity);
    }
});

test('V2 stage 68 leader priority inherits the highest visible leader and condition 495 suppresses adoption', async () => {
    const ctx = await openDayWorld();
    const follower = spawnCreature(ctx, 2, 2, 22, []);
    const low = spawnCreature(ctx, 2, 2, 20, []);
    const high = spawnCreature(ctx, 2, 2, 24, []);
    patchCreature(ctx, follower.id, {
        movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: 0.2, home: { x: 2, y: 22 },
    });
    patchCreature(ctx, low.id, {
        movesLeft: 0, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: 0.6, home: { x: 2, y: 26 },
    });
    patchCreature(ctx, high.id, {
        movesLeft: 0, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: 0.9, home: { x: 2, y: 20 },
    });
    const visible = visibleFor(ctx, follower.id);
    assert.ok(visible.some((t) => t.x === 2 && t.y === 20));
    assert.ok(visible.some((t) => t.x === 2 && t.y === 24));
    const first = creatureStep(ctx, rolls());
    assert.equal(first.blocked, null);
    assert.equal(first.rngCursor, 14);
    let w = ctx.world;
    let followerSnap = creature(w, follower.id);
    const highSnap = creature(w, high.id);
    assert.deepEqual([followerSnap.col, followerSnap.row], [2, 24]);
    assert.equal(followerSnap.activity, `following ${creatureName(ctx, highSnap)}.`);
    assert.deepEqual(followerSnap.home, { x: 2, y: 20 },
        'home comes from the record-high visible leader, not the lower leader');

    for (const c of w.ai.creatures) patchCreature(ctx, c.id, { movesLeft: 0 });
    const lone = spawnCreature(ctx, 2, 2, 22, []);
    patchCreature(ctx, lone.id, {
        movesLeft: 1, conditions: [34, 495], sleepDebt: 0, detectionLevel: -999, leader: 0.2, home: { x: 2, y: 22 },
    });
    const second = creatureStep(ctx, rolls());
    assert.equal(second.blocked, null);
    assert.equal(second.rngCursor, 15);
    w = ctx.world;
    const loneSnap = creature(w, lone.id);
    assert.deepEqual(loneSnap.home, { x: 2, y: 22 }, 'condition 495 keeps its own home');
    assert.ok(!loneSnap.activity.startsWith('following') && !loneSnap.activity.startsWith('waiting'),
        'condition 495 suppresses leader adoption: ' + loneSnap.activity);
});

test('V2 stage 68 scent tracking keeps the last qualifying visible tile in scan order', async () => {
    const ctx = await openDayWorld();
    const first = spawnCreature(ctx, 1, 2, 22, []);
    patchCreature(ctx, first.id, { movesLeft: 1, conditions: [493, 34], sleepDebt: 0, detectionLevel: 999, leader: -1 });
    ctx.world.grid.getTile(2, 20).scent = 4; ctx.world.grid.getTile(2, 20).scentOwner = 'player';
    ctx.world.grid.getTile(2, 26).scent = 4; ctx.world.grid.getTile(2, 26).scentOwner = 'player';
    const step1 = creatureStep(ctx, [0.5, 0.5, 0.1, 0.9, ...Array(60).fill(0.5)]);
    assert.equal(step1.blocked, null);
    assert.equal(step1.rngCursor, 16);
    let w = ctx.world;
    const firstSnap = creature(w, first.id);
    assert.deepEqual([firstSnap.col, firstSnap.row], [2, 20]);
    assert.equal(firstSnap.activity, 'following tracks of 你',
        'first tile qualifies and later tile fails, so the first tile remains');

    patchCreature(ctx, first.id, { movesLeft: 0 });
    ctx.world.grid.getTile(2, 20).scent = 4; ctx.world.grid.getTile(2, 20).scentOwner = 'player';
    ctx.world.grid.getTile(2, 26).scent = 4; ctx.world.grid.getTile(2, 26).scentOwner = 'player';
    const second = spawnCreature(ctx, 1, 2, 22, []);
    patchCreature(ctx, second.id, { movesLeft: 1, conditions: [493, 34], sleepDebt: 0, detectionLevel: 999, leader: -1 });
    const step2 = creatureStep(ctx, [0.5, 0.5, 0.9, 0.1, ...Array(60).fill(0.5)]);
    assert.equal(step2.blocked, null);
    assert.equal(step2.rngCursor, 16);
    w = ctx.world;
    const secondSnap = creature(w, second.id);
    assert.deepEqual([secondSnap.col, secondSnap.row], [2, 24]);
    assert.equal(secondSnap.activity, 'following tracks of 你',
        'later qualifying tile replaces the first trail candidate');
    assert.deepEqual([creature(w, first.id).col, creature(w, first.id).row], [2, 20]);
});

test('V2 stage 68 condition 494 loot target approaches ground value and blocks atomically on loot tile', async () => {
    const ctx = await openDayWorld();
    const obs = spawnCreature(ctx, 1, 2, 22, []);
    const placed = spawnGroundItem(ctx, '1.0', 1, '2,26');
    assert.equal(placed.placed.length, 1);
    patchCreature(ctx, obs.id, {
        movesLeft: 1, conditions: [34, 494], sleepDebt: 0, detectionLevel: 999, leader: -1, home: { x: 2, y: 22 },
    });
    const approach = creatureStep(ctx, rolls());
    assert.equal(approach.blocked, null);
    assert.equal(approach.rngCursor, 14);
    let w = ctx.world;
    let snap = creature(w, obs.id);
    assert.deepEqual([snap.col, snap.row], [2, 24]);
    assert.equal(snap.activity, 'heading south');

    patchCreature(ctx, obs.id, { movesLeft: 0 });
    spawnGroundItem(ctx, '1.0', 1, '2,24');
    const blocked = spawnCreature(ctx, 1, 2, 22, []);
    patchCreature(ctx, blocked.id, {
        movesLeft: 1, conditions: [34, 494], sleepDebt: 0, detectionLevel: 999, leader: -1, home: { x: 2, y: 22 },
    });
    const before = structuredClone(coreWorld(ctx));
    const stop = creatureStep(ctx, rolls());
    assert.equal(stop.blocked.kind, 'unresolved');
    assert.match(stop.blocked.reason, /搜刮地面/);
    assert.equal(stop.rngCursor, 0);
    const after = coreWorld(ctx);
    assert.deepEqual(after.creatures, before.creatures);
    assert.deepEqual(after.date, before.date);
    assert.equal(after.turns, before.turns);
});
