import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const teleport = async (page, x, y) => {
    assert.equal(await page.evaluate(([cx, cy]) => window.__neoPort.debugTeleportPlayerForTest(cx, cy), [x, y]), true);
    await page.waitForTimeout(80);
};
const tileAt = (page, x, y) => page.evaluate(([cx, cy]) => window.__neoPort.debugCreatureTile(cx, cy), [x, y]);
const routeTo = (page, x, y) => page.evaluate(([cx, cy]) => window.__neoPort.debugPlayerRoute(cx, cy), [x, y]);
const addCondition = async (page, id) => {
    assert.equal(await page.evaluate((cid) => window.__neoPort.debugWorldAddCondition(cid), id), true);
    await page.waitForTimeout(50);
};
const removeCondition = async (page, id) => {
    assert.equal(await page.evaluate((cid) => window.__neoPort.debugWorldRemoveCondition(cid), id), true);
    await page.waitForTimeout(50);
};
const setMovesLeft = async (page, v) => {
    assert.equal(await page.evaluate((n) => window.__neoPort.debugWorldSetMovesLeft(n), v), true);
    await page.waitForTimeout(50);
};
const clickMapTile = async (page, col, row, { shift = false } = {}) => {
    const w = (await state(page)).world;
    const x = col * 160 + (row % 2 !== 0 ? 80 : 0) - w.camera.scrollX;
    const y = row * 20 - w.camera.scrollY;
    assert.ok(x >= 63 && x + 100 <= w.camera.width && y >= 0 && y + 76 <= w.camera.height,
        `tile ${col},${row} is on screen (x=${x}, y=${y})`);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(x + 50, y + 38);
    if (shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(180);
    return (await state(page)).world;
};
const worldSummary = (w) => JSON.stringify({
    hex: w.player.hex, ap: w.player.ap, date: w.date, turns: w.turns,
    sleepDebt: w.player.sleepDebt, creatures: w.creatures,
});

test('stage 67 terrain costs, load and injury modifiers follow XML and AS3 move arithmetic', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 2));
        await teleport(page, 51, 68);
        const evenNeighbors = await page.evaluate(() => window.__neoPort.debugPlayerNeighbors());
        assert.equal(evenNeighbors.length, 6, 'even-row interior tile has six distinct neighbours');
        const evenByKey = new Map(evenNeighbors.map((n) => [`${n.col},${n.row}`, n]));
        assert.deepEqual(evenByKey.get('50,69'), { col: 50, row: 69, cost: 2, passable: true });
        assert.deepEqual(evenByKey.get('51,70'), { col: 51, row: 70, cost: 11, passable: false });
        await teleport(page, 50, 69);
        const neighbors = await page.evaluate(() => window.__neoPort.debugPlayerNeighbors());
        assert.equal(neighbors.length, 6, 'odd-r interior tile has six distinct neighbours');
        const byKey = new Map(neighbors.map((n) => [`${n.col},${n.row}`, n]));
        assert.deepEqual(byKey.get('50,67'), { col: 50, row: 67, cost: 1, passable: true });
        assert.deepEqual(byKey.get('51,68'), { col: 51, row: 68, cost: 1, passable: true });
        assert.deepEqual(byKey.get('50,71'), { col: 50, row: 71, cost: 2, passable: true });
        assert.deepEqual(byKey.get('51,70'), { col: 51, row: 70, cost: 11, passable: false });
        assert.equal((await tileAt(page, 50, 71)).cost, 2);
        assert.equal((await tileAt(page, 50, 71)).passable, true);
        assert.equal((await tileAt(page, 51, 70)).passable, false);

        let w = await clickMapTile(page, 50, 71);
        assert.equal(w.lastMove.result, 'moved', w.lastMove.message);
        assert.equal(w.lastMove.cost, 2, 'forest/rough terrain cost comes from hextypes XML');
        assert.deepEqual(w.lastMove.from, { x: 50, y: 69 });
        assert.deepEqual(w.lastMove.to, { x: 50, y: 71 });
        assert.deepEqual(w.player.hex, { x: 50, y: 71 });
        assert.equal(w.player.ap.left, 3, '5 - 2 * 1 base move cost');
        assert.equal(w.player.sleepDebt, 2, '2 * 1 base fatigue modifier');

        // Heavy load condition 54: -1 moves/turn, +0.5 fatigue modifier, base move cost unchanged.
        await addCondition(page, 54);
        w = (await state(page)).world;
        assert.equal(w.player.ap.total, 3, '5 base - 1 barefoot(210) - 1 heavy load(54)');
        assert.equal(w.player.stats.m_fMoveCost, 1);
        assert.ok(Math.abs(w.player.stats.m_fFatigueModifier - 1.5) < 1e-9);
        w = await clickMapTile(page, 50, 69);
        assert.equal(w.lastMove.result, 'moved');
        assert.equal(w.lastMove.cost, 2);
        assert.equal(w.player.ap.left, 1, '3 - 2 * 1');
        assert.ok(Math.abs(w.player.sleepDebt - 5) < 1e-9, '2 + 2 * 1.5 = 5');

        // Severe pain condition 179: -2 moves/turn, movement/fatigue multipliers unchanged.
        await removeCondition(page, 54);
        await addCondition(page, 179);
        await setMovesLeft(page, 2);
        w = (await state(page)).world;
        assert.equal(w.player.ap.total, 2, '5 base - 1 barefoot(210) - 2 severe pain(179)');
        assert.equal(w.player.stats.m_fMoveCost, 1);
        assert.equal(w.player.stats.m_fFatigueModifier, 1);
        w = await clickMapTile(page, 50, 71);
        assert.equal(w.lastMove.result, 'moved');
        assert.equal(w.lastMove.cost, 2);
        assert.equal(w.player.ap.left, 0, '2 - 2 * 1');
        assert.ok(Math.abs(w.player.sleepDebt - 7) < 1e-9, '5 + 2 * 1 = 7');

        // Overweight 56 blocks route execution before any step or RNG/state change.
        await addCondition(page, 56);
        const before = worldSummary((await state(page)).world);
        w = await clickMapTile(page, 50, 69, { shift: true });
        assert.equal(w.lastRoute.result, 'rejected');
        assert.equal(w.lastRoute.reason, 'overweight');
        assert.equal(w.lastRoute.steps, 0);
        assert.deepEqual(w.lastRoute.completed, []);
        assert.equal(w.lastMove.reason, 'overweight');
        assert.equal(w.messages.at(-1).text, '负重过高不能移动.');
        assert.equal(worldSummary(w), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 67 weighted route and Shift+click auto-walk execute every step while plain far click stays ignored', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await teleport(page, 50, 69);
        const plan = await routeTo(page, 51, 69);
        assert.deepEqual(plan, {
            ok: true,
            totalCost: 3,
            steps: [{ x: 51, y: 68, cost: 1 }, { x: 51, y: 69, cost: 2 }],
        });
        for (const step of plan.steps) {
            const tile = await tileAt(page, step.x, step.y);
            assert.equal(tile.cost, step.cost);
            assert.equal(tile.passable, true);
        }
        assert.equal((await routeTo(page, 50, 69)).ok, true);
        assert.deepEqual((await routeTo(page, 50, 69)).steps, []);

        // Plain click on a non-adjacent tile keeps AS3 MovePlayer's silent ignore.
        let w = await clickMapTile(page, 51, 69);
        assert.equal(w.lastMove.result, 'ignored');
        assert.equal(w.lastMove.reason, 'not-adjacent');
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });
        assert.equal(w.lastRoute, null);
        assert.equal(w.player.ap.left, 5);

        // Shift+click runs the route through the same per-step MovePlayer path.
        w = await clickMapTile(page, 51, 69, { shift: true });
        assert.equal(w.lastRoute.result, 'moved', w.lastRoute.reason);
        assert.equal(w.lastRoute.reason, undefined);
        assert.equal(w.lastRoute.steps, 2);
        assert.deepEqual(w.lastRoute.planned, plan.steps);
        assert.deepEqual(w.lastRoute.completed, plan.steps);
        assert.equal(w.lastRoute.plannedCost, 3);
        assert.equal(w.lastRoute.totalCost, 3);
        assert.deepEqual(w.lastRoute.final, { x: 51, y: 69 });
        assert.deepEqual(w.player.hex, { x: 51, y: 69 });
        assert.equal(w.player.ap.left, 2, '5 - 1 - 2');
        assert.equal(w.player.sleepDebt, 3, '1 + 2 fatigue from terrain costs');
        assert.deepEqual(w.lastMove, { result: 'moved', from: { x: 51, y: 68 }, to: { x: 51, y: 69 }, cost: 2 });
        assert.equal(w.state.activeConditionIds.includes(98), true, 'last step still aligns JustMoved 98');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 67 trigger on a route step interrupts auto-walk at the queued encounter', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await teleport(page, 56, 193);
        const plan = await routeTo(page, 57, 194);
        assert.deepEqual(plan, { ok: true, totalCost: 1, steps: [{ x: 57, y: 194, cost: 1 }] });
        let w = await clickMapTile(page, 57, 194, { shift: true });
        assert.equal(w.lastRoute.result, 'interrupted');
        assert.equal(w.lastRoute.reason, 'encounter');
        assert.equal(w.lastRoute.steps, 1);
        assert.deepEqual(w.lastRoute.completed, plan.steps);
        assert.deepEqual(w.player.hex, { x: 57, y: 194 });
        assert.equal(w.player.ap.left, 4);
        assert.equal(w.player.sleepDebt, 1);
        assert.ok(w.pendingWorldEncounter);
        assert.deepEqual(w.pendingWorldEncounter.triggerIds.slice().sort((a, b) => a - b), [11, 13]);
        assert.deepEqual(w.pendingWorldEncounter.encounterIds.slice().sort((a, b) => a - b), [65, 70]);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 70);
        const st = await state(page);
        assert.equal(st.encounter?.encounterName, '接近底特律大都市');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 67 AP exhaustion, impassable and same-tile route edges stop without extra steps', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await teleport(page, 50, 69);
        const plan = await routeTo(page, 51, 69);
        assert.equal(plan.totalCost, 3);

        await setMovesLeft(page, 0);
        let w = await clickMapTile(page, 51, 69, { shift: true });
        assert.equal(w.lastRoute.result, 'rejected');
        assert.equal(w.lastRoute.reason, 'no-ap');
        assert.equal(w.lastRoute.steps, 0);
        assert.equal(w.lastMove.reason, 'no-ap');
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });
        assert.equal(w.player.ap.left, 0);

        await setMovesLeft(page, 1);
        w = await clickMapTile(page, 51, 69, { shift: true });
        assert.equal(w.lastRoute.result, 'interrupted');
        assert.equal(w.lastRoute.reason, 'no-ap');
        assert.equal(w.lastRoute.steps, 1);
        assert.deepEqual(w.lastRoute.completed, [{ x: 51, y: 68, cost: 1 }]);
        assert.deepEqual(w.player.hex, { x: 51, y: 68 });
        assert.equal(w.player.ap.left, 0);
        assert.equal(w.lastMove.reason, 'no-ap');
        assert.equal(w.messages.at(-1).text, '本回合没有行动点数了.');

        await teleport(page, 50, 69);
        await setMovesLeft(page, 4);
        w = await clickMapTile(page, 51, 70, { shift: true });
        assert.equal(w.lastRoute.result, 'rejected');
        assert.equal(w.lastRoute.reason, 'impassable');
        assert.equal(w.lastRoute.steps, 0);
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });
        assert.equal(w.lastMove.message, '这块区域不能通行.');
        assert.equal(w.player.ap.left, 4);
        assert.equal((await routeTo(page, 51, 70)).reason, 'impassable');

        // Same-tile Shift+click keeps MovePlayer's ShowItems result.
        w = await clickMapTile(page, 50, 69, { shift: true });
        assert.equal(w.lastRoute.result, 'show-items');
        assert.equal(w.lastMove.result, 'show-items');
        assert.equal(w.lastRoute.steps, 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 67 failed route step rolls back atomically and retry reaches combat interruption', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await teleport(page, 50, 69);
        for (const id of [25, 143, 151, 137, 147]) await addCondition(page, id);
        const exclusiveCreature = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(9, 51, 68, []));
        assert.ok(exclusiveCreature);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { conditions: [25], asleep: true, faction: 1 }), exclusiveCreature.id);
        const spawned = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(2, 51, 69, []));
        assert.ok(spawned);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { conditions: [25], asleep: false, faction: 1 }), spawned.id);
        await addCondition(page, 18);
        await addCondition(page, 461);
        let w = (await state(page)).world;
        const before = worldSummary(w);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });

        // Exclusive encounter 1189 rejects the first step; route rolls that step back.
        w = await clickMapTile(page, 51, 69, { shift: true });
        assert.equal(w.lastRoute.result, 'rejected');
        assert.equal(w.lastRoute.reason, 'unsupported-contact');
        assert.equal(w.lastRoute.steps, 0);
        assert.deepEqual(w.lastRoute.completed, []);
        assert.deepEqual(w.lastRoute.planned, [{ x: 51, y: 68, cost: 1 }, { x: 51, y: 69, cost: 2 }]);
        assert.equal(w.lastRoute.final && w.lastRoute.final.x, 50);
        assert.equal(w.lastRoute.final.y, 69);
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'unsupported-contact');
        assert.match(w.lastMove.message, /专属遭遇 #1189/);
        assert.match(w.lastMove.message, /完整回滚/);
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.equal(worldSummary(w), before, 'failed step restores world, AP, date, turns and creatures');
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore);

        // Clear the exclusive preconditions and retry the same route; the sleeping template 9
        // tile is passed and the second hostile step opens battle.
        await removeCondition(page, 18);
        await removeCondition(page, 461);
        w = await clickMapTile(page, 51, 69, { shift: true });
        assert.equal(w.lastRoute.result, 'interrupted');
        assert.equal(w.lastRoute.reason, 'combat');
        assert.equal(w.lastRoute.steps, 2);
        assert.deepEqual(w.lastRoute.completed, [{ x: 51, y: 68, cost: 1 }, { x: 51, y: 69, cost: 2 }]);
        assert.deepEqual(w.player.hex, { x: 51, y: 69 });
        assert.equal(w.player.ap.left, 2);
        assert.ok(w.battle, 'real battle model exists after contact');
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.blocked.creatureId, spawned.id);
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
