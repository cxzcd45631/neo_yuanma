import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const rolls = () => Array(64).fill(0.5);

async function openDayWorld(seed = 2026) {
    const opened = await newPage(env);
    await openWorldSeeded(env, opened.page, seed);
    await opened.page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 2));
    return opened;
}

const patch = (page, id, value) => page.evaluate(([creatureId, p]) =>
    window.__neoPort.debugCreaturePatch(creatureId, p), [id, value]);

const spawn = (page, templateId, x, y) => page.evaluate(([t, cx, cy]) =>
    window.__neoPort.debugCreatureSpawn(t, cx, cy, []), [templateId, x, y]);

const creature = (world, id) => world.creatures.find((c) => c.id === id);

test('stage 68 hostile target scoring replaces lower candidates and keeps equal-score scan order', async () => {
    {
        const { page, context, pageErrors } = await openDayWorld();
        try {
            const obs = await spawn(page, 1, 2, 22);
            const first = await spawn(page, 2, 2, 26);
            const second = await spawn(page, 5, 2, 26);
            await patch(page, obs.id, {
                movesLeft: 1, conditions: [34, 392, 50, 60, 72], sleepDebt: 0, detectionLevel: -999, leader: -1,
            });
            await patch(page, first.id, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999, leader: -1 });
            await patch(page, second.id, { movesLeft: 0, conditions: [50], sleepDebt: 0, detectionLevel: -999, leader: -1 });
            const visible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), obs.id);
            assert.ok(visible.some((t) => t.x === 2 && t.y === 26));
            const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(step.blocked, null);
            assert.equal(step.rngCursor, 14);
            const w = (await state(page)).world;
            const observer = creature(w, obs.id);
            const firstSnap = creature(w, first.id);
            const secondSnap = creature(w, second.id);
            assert.ok(firstSnap.name !== secondSnap.name);
            assert.deepEqual([observer.col, observer.row], [2, 24]);
            assert.equal(observer.activity, `following ${secondSnap.name}`,
                'higher-morale second occupant replaces the first candidate');
            assert.deepEqual([firstSnap.col, firstSnap.row], [2, 26]);
            assert.deepEqual([secondSnap.col, secondSnap.row], [2, 26]);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await openDayWorld();
        try {
            const obs = await spawn(page, 1, 2, 22);
            const first = await spawn(page, 2, 2, 26);
            const second = await spawn(page, 5, 2, 26);
            await patch(page, obs.id, {
                movesLeft: 1, conditions: [34, 392], sleepDebt: 0, detectionLevel: -999, leader: -1,
            });
            await patch(page, first.id, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999, leader: -1 });
            await patch(page, second.id, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999, leader: -1 });
            const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(step.blocked, null);
            assert.equal(step.rngCursor, 14);
            const w = (await state(page)).world;
            const observer = creature(w, obs.id);
            const firstSnap = creature(w, first.id);
            const secondSnap = creature(w, second.id);
            assert.deepEqual([observer.col, observer.row], [2, 24]);
            assert.equal(observer.activity, `following ${firstSnap.name}`,
                'equal score keeps the first occupant in scan order');
            assert.ok(firstSnap.name !== secondSnap.name);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('stage 68 fleeing targets and dark visibility follow AS3 fixed stream', async () => {
    {
        const { page, context, pageErrors } = await openDayWorld();
        try {
            const obs = await spawn(page, 1, 2, 22);
            const target = await spawn(page, 2, 2, 26);
            await patch(page, obs.id, {
                movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: -1,
            });
            await patch(page, target.id, { movesLeft: 0, conditions: [50], sleepDebt: 0, detectionLevel: -999, leader: -1 });
            const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(step.blocked, null);
            assert.equal(step.rngCursor, 14);
            const w = (await state(page)).world;
            const observer = creature(w, obs.id);
            const targetSnap = creature(w, target.id);
            assert.deepEqual([observer.col, observer.row], [2,20]);
            assert.equal(observer.activity, `fleeing ${targetSnap.name}`);
            assert.deepEqual([targetSnap.col, targetSnap.row], [2,26]);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await openDayWorld();
        try {
            await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 4));
            const obs = await spawn(page, 1, 2, 20);
            const target = await spawn(page, 2, 2, 26);
            await patch(page, obs.id, {
                movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: -1,
            });
            await patch(page, target.id, { movesLeft: 0, conditions: [50], sleepDebt: 0, detectionLevel: -999, leader: -1 });
            const visible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), obs.id);
            assert.ok(visible.some((t) => t.x === 2 && t.y === 20));
            assert.ok(!visible.some((t) => t.x === 2 && t.y === 26), 'darkness removes the distant target tile');
            const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(step.blocked, null);
            assert.equal(step.rngCursor, 15);
            const w = (await state(page)).world;
            const observer = creature(w, obs.id);
            assert.deepEqual([observer.col, observer.row], [2, 22]);
            assert.ok(observer.conditions.includes(109), 'dark tile adds blur condition 109');
            assert.ok(!observer.activity.startsWith('fleeing') && !observer.activity.startsWith('following'),
                'unseen dark target cannot drive flee/follow selection: ' + observer.activity);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('stage 68 leader priority inherits the highest visible leader and condition 495 suppresses adoption', async () => {
    const { page, context, pageErrors } = await openDayWorld();
    try {
        const follower = await spawn(page, 2, 2, 22);
        const low = await spawn(page, 2, 2, 20);
        const high = await spawn(page, 2, 2, 24);
        await patch(page, follower.id, {
            movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: 0.2, home: { x: 2, y: 22 },
        });
        await patch(page, low.id, {
            movesLeft: 0, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: 0.6, home: { x: 2, y: 26 },
        });
        await patch(page, high.id, {
            movesLeft: 0, conditions: [34], sleepDebt: 0, detectionLevel: -999, leader: 0.9, home: { x: 2, y: 20 },
        });
        const visible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), follower.id);
        assert.ok(visible.some((t) => t.x === 2 && t.y === 20));
        assert.ok(visible.some((t) => t.x === 2 && t.y === 24));
        const first = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(first.blocked, null);
        assert.equal(first.rngCursor, 14);
        let w = (await state(page)).world;
        let followerSnap = creature(w, follower.id);
        const highSnap = creature(w, high.id);
        assert.deepEqual([followerSnap.col, followerSnap.row], [2, 24]);
        assert.equal(followerSnap.activity, `following ${highSnap.name}.`);
        assert.deepEqual(followerSnap.home, { x: 2, y: 20 },
            'home comes from the record-high visible leader, not the lower leader');

        for (const c of w.creatures) await patch(page, c.id, { movesLeft: 0 });
        const lone = await spawn(page, 2, 2, 22);
        await patch(page, lone.id, {
            movesLeft: 1, conditions: [34, 495], sleepDebt: 0, detectionLevel: -999, leader: 0.2, home: { x: 2, y: 22 },
        });
        const second = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(second.blocked, null);
        assert.equal(second.rngCursor, 15);
        w = (await state(page)).world;
        const loneSnap = creature(w, lone.id);
        assert.deepEqual(loneSnap.home, { x: 2, y: 22 }, 'condition 495 keeps its own home');
        assert.ok(!loneSnap.activity.startsWith('following') && !loneSnap.activity.startsWith('waiting'),
            'condition 495 suppresses leader adoption: ' + loneSnap.activity);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 68 scent tracking keeps the last qualifying visible tile in scan order', async () => {
    const { page, context, pageErrors } = await openDayWorld();
    try {
        const first = await spawn(page, 1, 2, 22);
        await patch(page, first.id, {
            movesLeft: 1, conditions: [493, 34], sleepDebt: 0, detectionLevel: 999, leader: -1,
        });
        await page.evaluate(() => {
            window.__neoPort.debugCreatureScent(2, 20, 4, 'player');
            window.__neoPort.debugCreatureScent(2, 26, 4, 'player');
        });
        const step1 = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r),
            [0.5, 0.5, 0.1, 0.9, ...Array(60).fill(0.5)]);
        assert.equal(step1.blocked, null);
        assert.equal(step1.rngCursor, 16);
        let w = (await state(page)).world;
        const firstSnap = creature(w, first.id);
        assert.deepEqual([firstSnap.col, firstSnap.row], [2, 20]);
        assert.equal(firstSnap.activity, 'following tracks of 你',
            'first tile qualifies and later tile fails, so the first tile remains');

        await patch(page, first.id, { movesLeft: 0 });
        await page.evaluate(() => {
            window.__neoPort.debugCreatureScent(2, 20, 4, 'player');
            window.__neoPort.debugCreatureScent(2, 26, 4, 'player');
        });
        const second = await spawn(page, 1, 2, 22);
        await patch(page, second.id, {
            movesLeft: 1, conditions: [493, 34], sleepDebt: 0, detectionLevel: 999, leader: -1,
        });
        const step2 = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r),
            [0.5, 0.5, 0.9, 0.1, ...Array(60).fill(0.5)]);
        assert.equal(step2.blocked, null);
        assert.equal(step2.rngCursor, 16);
        w = (await state(page)).world;
        const secondSnap = creature(w, second.id);
        assert.deepEqual([secondSnap.col, secondSnap.row], [2, 24]);
        assert.equal(secondSnap.activity, 'following tracks of 你',
            'later qualifying tile replaces the first trail candidate');
        assert.deepEqual([creature(w, first.id).col, creature(w, first.id).row], [2, 20]);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 68 condition 494 loot target approaches ground value and blocks atomically on loot tile', async () => {
    const { page, context, pageErrors } = await openDayWorld();
    try {
        const obs = await spawn(page, 1, 2, 22);
        const placed = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1, '2,26'));
        assert.equal(placed.placed.length, 1);
        await patch(page, obs.id, {
            movesLeft: 1, conditions: [34, 494], sleepDebt: 0, detectionLevel: 999, leader: -1, home: { x: 2, y: 22 },
        });
        const approach = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(approach.blocked, null);
        assert.equal(approach.rngCursor, 14);
        let w = (await state(page)).world;
        let snap = creature(w, obs.id);
        assert.deepEqual([snap.col, snap.row], [2, 24]);
        assert.equal(snap.activity, 'heading south');

        await patch(page, obs.id, { movesLeft: 0 });
        await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1, '2,24'));
        const blocked = await spawn(page, 1, 2, 22);
        await patch(page, blocked.id, {
            movesLeft: 1, conditions: [34, 494], sleepDebt: 0, detectionLevel: 999, leader: -1, home: { x: 2, y: 22 },
        });
        const before = structuredClone((await state(page)).world);
        const stop = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(stop.blocked.kind, 'unresolved');
        assert.match(stop.blocked.reason, /搜刮地面/);
        assert.equal(stop.rngCursor, 0);
        const after = (await state(page)).world;
        assert.deepEqual(after.creatures, before.creatures);
        assert.deepEqual(after.date, before.date);
        assert.equal(after.turns, before.turns);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
