import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';
import { worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const rolls = () => Array(300).fill(0.5);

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

test('stage 69 single AI six-direction path and terrain cost follow fixed stream', async () => {
    const { page, context, pageErrors } = await openDayWorld();
    try {
        const center = await page.evaluate(() => {
            const w = window.__neoPort;
            const audit = w.debugMapAudit();
            const offsets = [[0, -2], [1, -1], [1, 1], [0, 2], [0, 1], [0, -1]];
            for (const t of audit.tiles) {
                if (t.row % 2 !== 1 || !t.passable || t.barterTile) continue;
                if (offsets.every(([dx, dy]) => w.debugCreatureCanEnter(t.col + dx, t.row + dy))) {
                    return { x: t.col, y: t.row,
                        neighbors: offsets.map(([dx, dy]) => ({ x: t.col + dx, y: t.row + dy })) };
                }
            }
            return null;
        });
        assert.ok(center);
        const directions = ['heading north', 'heading northeast', 'heading southeast',
            'heading south', 'heading southwest', 'heading northwest'];
        const ids = [];
        for (let i = 0; i < 6; i++) {
            const c = await spawn(page, 1, center.x, center.y);
            assert.ok(c);
            await patch(page, c.id, {
                leader: 0.1 * (i + 1), movesLeft: 1, conditions: [], sleepDebt: 0,
                detectionLevel: 999, home: { x: center.x, y: center.y },
                waypoints: [{ ...center.neighbors[i], encounterId: 0 }],
            });
            ids.push(c.id);
        }
        const six = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(six.blocked, null);
        assert.equal(six.rngCursor, 24);
        let w = (await state(page)).world;
        for (let i = 0; i < 6; i++) {
            const snap = creature(w, ids[i]);
            assert.deepEqual([snap.col, snap.row], [center.neighbors[i].x, center.neighbors[i].y], directions[i]);
            assert.equal(snap.activity, directions[i]);
        }

        for (const c of w.creatures) await patch(page, c.id, { movesLeft: 0 });
        const costAI = await spawn(page, 1, 2, 22);
        assert.ok(costAI);
        await patch(page, costAI.id, {
            leader: -1, movesLeft: 2, conditions: [], sleepDebt: 0, detectionLevel: 999,
            home: { x: 2, y: 22 }, waypoints: [{ x: 2, y: 18, encounterId: 0 }],
        });
        const terrain = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(terrain.blocked, null);
        assert.equal(terrain.rngCursor, 14);
        w = (await state(page)).world;
        const costSnap = creature(w, costAI.id);
        assert.deepEqual([costSnap.col, costSnap.row], [2, 20],
            'terrain cost 2 consumes both AP so the two-step waypoint stops after one step');
        assert.equal(costSnap.activity, 'heading north');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 69 dynamic forbidden and shop tiles gate AI paths while consumed trigger tile is open', async () => {
    const { page, context, pageErrors } = await openDayWorld();
    try {
        const forbiddenAI = await spawn(page, 1, 26, 99);
        const shopAI = await spawn(page, 1, 26, 101);
        const openAI = await spawn(page, 1, 20, 165);
        assert.ok(forbiddenAI && shopAI && openAI);
        const configs = [
            [forbiddenAI.id, 0.9, { x: 26, y: 99 }, { x: 26, y: 100 }],
            [shopAI.id, 0.6, { x: 26, y: 101 }, { x: 26, y: 102 }],
            [openAI.id, 0.3, { x: 20, y: 165 }, { x: 20, y: 164 }],
        ];
        for (const [id, leader, home, target] of configs) {
            await patch(page, id, {
                leader, movesLeft: 1, conditions: [], sleepDebt: 0, detectionLevel: 999,
                home, waypoints: [{ ...target, encounterId: 0 }],
            });
        }
        const gates = await page.evaluate(([a, b, c]) => {
            const w = window.__neoPort;
            return {
                forbiddenTile: w.debugCreatureTile(26, 100),
                shopTile: w.debugCreatureTile(26, 102),
                consumedTile: w.debugCreatureTile(20, 164),
                forbiddenCan: w.debugCreatureCanEnterFor(a, 26, 100),
                shopCan: w.debugCreatureCanEnterFor(b, 26, 102),
                consumedCan: w.debugCreatureCanEnterFor(c, 20, 164),
            };
        }, [forbiddenAI.id, shopAI.id, openAI.id]);
        assert.ok(gates.forbiddenTile.forbidden > 0);
        assert.ok(gates.shopTile.barter > 0);
        assert.equal(gates.consumedTile.forbidden, 0);
        assert.equal(gates.forbiddenCan, false);
        assert.equal(gates.shopCan, false);
        assert.equal(gates.consumedCan, true);
        const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(step.blocked, null);
        assert.equal(step.rngCursor, 18);
        const w = (await state(page)).world;
        const forbiddenSnap = creature(w, forbiddenAI.id);
        const shopSnap = creature(w, shopAI.id);
        const openSnap = creature(w, openAI.id);
        assert.deepEqual([forbiddenSnap.col, forbiddenSnap.row], [26, 99]);
        assert.equal(forbiddenSnap.activity, 'staying put');
        assert.deepEqual([shopSnap.col, shopSnap.row], [26, 101]);
        assert.equal(shopSnap.activity, 'staying put');
        assert.deepEqual([openSnap.col, openSnap.row], [20, 164],
            'consumed trigger 2 tile is no longer forbidden and can be entered');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 69 multiple AI planned occupancy updates between actors and bystander rules stay atomic', async () => {
    {
        const { page, context, pageErrors } = await openDayWorld();
        try {
            const mover = await spawn(page, 2, 2, 24);
            const follower = await spawn(page, 2, 2, 22);
            assert.ok(mover && follower);
            await patch(page, mover.id, {
                leader: 0.9, movesLeft: 5, conditions: [34], sleepDebt: 0, detectionLevel: 999,
                home: { x: 2, y: 24 }, waypoints: [{ x: 2, y: 30, encounterId: 0 }],
            });
            await patch(page, follower.id, {
                leader: 0.2, movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: 999,
                home: { x: 2, y: 22 },
            });
            const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(step.blocked, null);
            assert.equal(step.rngCursor, 21);
            let w = (await state(page)).world;
            const moverSnap = creature(w, mover.id);
            const followerSnap = creature(w, follower.id);
            assert.deepEqual([moverSnap.col, moverSnap.row], [2, 30]);
            assert.deepEqual([followerSnap.col, followerSnap.row], [2, 24]);
            assert.ok(!followerSnap.activity.startsWith('following') && !followerSnap.activity.startsWith('waiting'),
                'follower must not see the stale pre-move visible leader: ' + followerSnap.activity);
            assert.deepEqual(followerSnap.home, { x: 2, y: 22 });

            for (const c of w.creatures) await patch(page, c.id, { movesLeft: 0 });
            const bystander = await spawn(page, 2, 2, 22);
            assert.ok(bystander);
            await patch(page, bystander.id, {
                leader: -1, movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: 999,
                home: { x: 2, y: 22 }, waypoints: [{ x: 2, y: 24, encounterId: 0 }],
            });
            const overlap = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(overlap.blocked, null);
            assert.equal(overlap.rngCursor, 14);
            w = (await state(page)).world;
            const bystanderSnap = creature(w, bystander.id);
            assert.deepEqual([bystanderSnap.col, bystanderSnap.row], [2, 24],
                'same-faction occupant tile can be entered');
            assert.deepEqual([creature(w, follower.id).col, creature(w, follower.id).row], [2, 24]);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await openDayWorld();
        try {
            const mover = await spawn(page, 1, 2, 22);
            const other = await spawn(page, 2, 2, 24);
            assert.ok(mover && other);
            await patch(page, mover.id, {
                leader: -1, movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: 999,
                home: { x: 2, y: 22 }, waypoints: [{ x: 2, y: 24, encounterId: 0 }],
            });
            await patch(page, other.id, {
                leader: -1, movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: 999,
                home: { x: 2, y: 24 },
            });
            const before = structuredClone((await state(page)).world);
            const step = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
            assert.equal(step.blocked.kind, 'combat');
            assert.match(step.blocked.reason, /进入其他阵营生物所在格/);
            assert.equal(step.rngCursor, 0);
            const w = (await state(page)).world;
            assert.deepEqual(w.creatures, before.creatures, 'blocked move leaves mover and bystander unchanged');
            assert.deepEqual(w.date, before.date);
            assert.equal(w.turns, before.turns);
            assert.deepEqual(w.inventory, before.inventory);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('stage 69 lastFail timer gates path and retries after countdown', async () => {
    const { page, context, pageErrors } = await openDayWorld();
    try {
        const c = await spawn(page, 1, 2, 22);
        assert.ok(c);
        await patch(page, c.id, {
            movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: 999, leader: -1,
            home: { x: 2, y: 22 }, lastFail: { x: 2, y: 24 }, lastFailTimer: 2,
        });
        const first = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(first.blocked, null);
        assert.equal(first.rngCursor, 15);
        let w = (await state(page)).world;
        let snap = creature(w, c.id);
        assert.deepEqual([snap.col, snap.row], [2, 20]);
        assert.equal(snap.lastFailTimer, 1);
        assert.deepEqual(snap.lastFail, { x: 2, y: 24 });

        await patch(page, c.id, {
            movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: 999, home: { x: 2, y: 22 },
            waypoints: [{ x: 2, y: 24, encounterId: 0 }],
        });
        const second = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(second.blocked, null);
        assert.equal(second.rngCursor, 14);
        w = (await state(page)).world;
        snap = creature(w, c.id);
        assert.deepEqual([snap.col, snap.row], [2, 22]);
        assert.equal(snap.lastFailTimer, 0);
        assert.deepEqual(snap.lastFail, { x: 2, y: 24 });

        await patch(page, c.id, {
            movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: 999, home: { x: 2, y: 22 },
            waypoints: [{ x: 2, y: 24, encounterId: 0 }],
        });
        const third = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(third.blocked, null);
        assert.equal(third.rngCursor, 193);
        w = (await state(page)).world;
        snap = creature(w, c.id);
        assert.deepEqual([snap.col, snap.row], [2, 22], 'timer 0 still excludes the failed tile');
        assert.equal(snap.lastFailTimer, -1);
        assert.deepEqual(snap.lastFail, { x: 2, y: 24 });
        assert.equal(snap.activity, 'staying put');

        await patch(page, c.id, {
            movesLeft: 1, conditions: [34], sleepDebt: 0, detectionLevel: 999, home: { x: 2, y: 22 },
            waypoints: [{ x: 2, y: 24, encounterId: 0 }],
        });
        const fourth = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls());
        assert.equal(fourth.blocked, null);
        assert.equal(fourth.rngCursor, 14);
        w = (await state(page)).world;
        snap = creature(w, c.id);
        assert.deepEqual([snap.col, snap.row], [2, 24], 'negative timer allows retry into the failed tile');
        assert.equal(snap.lastFail, null, 'applyPlan clears lastFail once the timer is negative');
        assert.equal(snap.lastFailTimer, -2);
        assert.equal(snap.activity, 'heading south');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 69 multiple AI contact with bystander rolls back map state atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 42);
        const hex = w0.player.hex;
        for (let i = 0; i < 2; i++) {
            assert.ok(await spawn(page, 1, hex.x, hex.y));
        }
        const adjacent = w0.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === hex.x && t.row === hex.y));
        assert.ok(adjacent);
        const bystander = await spawn(page, 2, adjacent.col, adjacent.row);
        assert.ok(bystander);
        await patch(page, bystander.id, {
            movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: 999, leader: -1,
        });
        const before = (await state(page)).world;
        const beforeStable = worldCheckpoint(before);
        delete beforeStable.messages;
        delete beforeStable.unsupported;
        const beforeMessages = before.messages.length;
        const beforeSave = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        await clickWorldButton(page, 'wait');
        await page.waitForFunction((count) => {
            const w = window.__neoPort.getState().world;
            return w && w.messages.length > count;
        }, beforeMessages, { timeout: 2000 });
        const w = (await state(page)).world;
        const afterStable = worldCheckpoint(w);
        delete afterStable.messages;
        delete afterStable.unsupported;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(w.player.hex, hex);
        assert.equal(w.turns, before.turns);
        assert.deepEqual(w.date, before.date);
        assert.deepEqual(afterStable, beforeStable, 'map state and bystander remain unchanged after rollback');
        assert.equal(w.messages.length, beforeMessages + 1);
        assert.match(w.messages.at(-1).text,
            new RegExp(`同格接触无法由当前正式战斗响应处理：目标格 \\(${hex.x},${hex.y}\\) 参与者 \\[ai:1, ai:2, player\\]`));
        assert.match(w.messages.at(-1).text, /阶段二十一仅支持单一 AI 与单一玩家的行动交换/);
        assert.match(w.messages.at(-1).text, /完整回滚/);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), beforeSave);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
