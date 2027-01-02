import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';
import { clickMoveConfirm, lcgSequence, rolls } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const tileAt = (page, x, y) => page.evaluate(([cx, cy]) => window.__neoPort.debugCreatureTile(cx, cy), [x, y]);
const teleport = async (page, x, y) => {
    assert.equal(await page.evaluate(([cx, cy]) => window.__neoPort.debugTeleportPlayerForTest(cx, cy), [x, y]), true);
    await page.waitForTimeout(60);
};
const waitEncounter = (page, id) =>
    page.waitForFunction((target) => window.__neoPort.getState().encounter?.encounterId === target, id);
const clickEncounterConfirm = async (page) => {
    const st = await state(page);
    const b = st.encounter.button;
    assert.ok(b, 'encounter confirm button');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
};
const clickEncounterOption = async (page, id) => {
    const st = await state(page);
    const item = st.encounter.boxes.available.items.find((it) => it.id === id);
    assert.ok(item, `encounter option ${id}`);
    await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
};
const waitWorld = (page) => page.waitForFunction(() => {
    const s = window.__neoPort.getState();
    return s.phase === 'world' && s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
});
const clickTile = async (page, col, row) => {
    const w = (await state(page)).world;
    const x = col * 160 + (row % 2 !== 0 ? 80 : 0) - w.camera.scrollX;
    const y = row * 20 - w.camera.scrollY;
    assert.ok(x >= 0 && x + 100 <= w.camera.width && y >= 0 && y + 76 <= w.camera.height,
        `tile ${col},${row} is on screen (x=${x}, y=${y})`);
    await page.mouse.click(x + (x < 63 ? 85 : 50), y + 38);
    await page.waitForTimeout(120);
    return (await state(page)).world;
};

test('stage 65 forbidden/shop tiles block AI but remain enterable by the player per AS3', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 2026);
        // (26,102) is both forbiddenhexes.xml and barterhexes.xml (BUYSELL), passable.
        const mixed = await tileAt(page, 26, 102);
        assert.equal(mixed.passable, true);
        assert.equal(mixed.barter, 1);
        assert.ok(mixed.forbidden >= 1);
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureCanEnter(26, 102)), false,
            'AICreature.CanEnterHex rejects forbidden shop tile');
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureCanEnter(57, 194)), false,
            'AICreature.CanEnterHex rejects barter tile');
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureCanEnter(0, 201)), true,
            'passable special terrain remains AI-enterable');
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureCanEnter(0, 188)), false,
            'impassable ocean tile is rejected');
        const c = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(1, 0, 199, []));
        assert.ok(c);
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureCanEnterFor(id, 26, 102), c.id), false,
            'CanEnterHex(forbidden+barter) false');
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureCanEnterFor(id, 57, 194), c.id), false,
            'CanEnterHex(barter) false');
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureCanEnterFor(id, 0, 188), c.id), false,
            'CanEnterHex(impassable) false');

        await teleport(page, 26, 101);
        w = await clickTile(page, 26, 102);
        assert.equal(w.lastMove.result, 'moved', w.lastMove.message);
        assert.deepEqual(w.player.hex, { x: 26, y: 102 });
        assert.equal(w.state.activeConditionIds.includes(98), true, 'player JustMoved(98) on real move');
        assert.equal(w.pendingWorldEncounter, null, 'no trigger on this mixed tile');
        assert.equal((await tileAt(page, 26, 102)).barter, 1);
        w = await clickTile(page, 26, 101);
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: 26, y: 101 });
        assert.equal(w.state.activeConditionIds.includes(98), true, 'second move resets JustMoved(98)');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 65 player move rejection covers non-adjacent, impassable, overweight, no AP and asleep', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 2026);
        const far = w.ring2.find((t) => t.passable && !w.ring1.some((r) => r.col === t.col && r.row === t.row));
        assert.ok(far, 'ring2 passable non-adjacent tile');
        const before = { ...w.player.hex };
        await page.mouse.click(far.screenX + 50, far.screenY + 38);
        await page.waitForTimeout(100);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'ignored');
        assert.equal(w.lastMove.reason, 'not-adjacent');
        assert.deepEqual(w.player.hex, before);

        // Interior fixture: passable (50,69), passable neighbor (50,68), impassable (51,70).
        await teleport(page, 50, 69);
        assert.equal((await tileAt(page, 50, 68)).passable, true);
        assert.equal((await tileAt(page, 51, 70)).passable, false);
        w = await clickTile(page, 51, 70);
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'impassable');
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(56));
        w = await clickTile(page, 50, 68);
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'overweight');
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(56));

        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(0));
        w = await clickTile(page, 50, 68);
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'no-ap');
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });
        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(4));

        assert.equal(await page.evaluate(() => window.__neoPort.debugSetAsleepForTest(true)), true);
        const lastMoveBeforeAsleepClick = w.lastMove;
        w = await clickTile(page, 50, 68);
        assert.equal(w.player.asleep, true);
        assert.deepEqual(w.player.hex, { x: 50, y: 69 });
        assert.deepEqual(w.lastMove, lastMoveBeforeAsleepClick, 'map click is ignored while asleep');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 65 special terrain condIds and camp condition follow moves and survive save/load', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await teleport(page, 56, 193);
        let w = await clickTile(page, 57, 194);
        assert.equal(w.lastMove.result, 'moved', w.lastMove.message);
        assert.deepEqual(w.player.hex, { x: 57, y: 194 });
        assert.equal(w.state.activeConditionIds.includes(457), true, 'hextype 15 shantytown market adds condition 457');
        assert.equal(w.state.activeConditionIds.includes(98), true, 'JustMoved 98 added on terrain entry');
        assert.equal(w.state.activeConditionIds.includes(394), true, 'camp condition 394 active on arrival');
        assert.equal((await tileAt(page, 57, 194)).barter, 1, 'shop barter tile remains active for player');
        assert.ok(w.pendingWorldEncounter, 'Detroit triggers still queue on the shop tile');
        assert.ok(w.pendingWorldEncounter.triggerIds.includes(13));
        assert.ok(w.pendingWorldEncounter.triggerIds.includes(11));

        await waitEncounter(page, 70);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 2250);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 65);
        await clickEncounterOption(page, '90.119');
        await clickEncounterConfirm(page);
        await waitEncounter(page, 2263);
        await clickEncounterConfirm(page);
        await waitWorld(page);
        w = (await state(page)).world;
        assert.equal(w.pendingWorldEncounter, null);
        assert.ok(w.consumedTriggers.includes(11));
        assert.ok(w.consumedTriggers.includes(13));
        assert.equal(w.state.activeConditionIds.includes(457), true);

        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        assert.ok(raw && raw.includes('"portSaveVersion":2'));

        await page.reload();
        await openWorldSeeded(env, page, 2026);
        const loaded = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(w.player.hex, { x: 57, y: 194 });
        assert.equal(w.state.activeConditionIds.includes(457), true, 'load restores terrain condition 457');
        assert.equal(w.state.activeConditionIds.includes(98), true, 'load restores JustMoved 98');
        assert.equal(w.state.activeConditionIds.includes(394), true, 'load restores camp condition 394');
        assert.equal((await tileAt(page, 57, 194)).barter, 1, 'load restores shop barter mode');
        assert.ok(w.consumedTriggers.includes(11));
        assert.ok(w.consumedTriggers.includes(13));

        w = await clickTile(page, 56, 193);
        assert.equal(w.lastMove.result, 'moved', w.lastMove?.message ?? JSON.stringify(w.lastMove));
        assert.deepEqual(w.player.hex, { x: 56, y: 193 });
        assert.equal(w.state.activeConditionIds.includes(457), false, 'leaving hextype 15 removes 457');
        assert.equal(w.state.activeConditionIds.includes(98), true);
        assert.equal((await tileAt(page, 57, 194)).barter, 1);
        assert.ok(w.pendingWorldEncounter?.triggerIds.includes(118), 'hextype 14 first-visit trigger 118 fires');
        await waitEncounter(page, 2251);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 2252);
        await clickEncounterConfirm(page);
        await waitWorld(page);
        w = (await state(page)).world;
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.blocked, null);

        await teleport(page, 0, 200);
        w = await clickTile(page, 0, 201);
        assert.equal(w.lastMove.result, 'moved', w.lastMove?.message ?? JSON.stringify(w.lastMove));
        assert.deepEqual(w.player.hex, { x: 0, y: 201 });
        assert.equal(w.state.activeConditionIds.includes(618), true, 'hextype 29 adds condition 618');
        assert.equal(w.state.activeConditionIds.includes(98), true, 'JustMoved 98 added on terrain entry');
        assert.equal(w.state.activeConditionIds.includes(394), true, 'camp condition 394 active on arrival');
        assert.equal(w.blocked?.encounterId, 1190, 'unsupported swamp encounter blocks safely');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 65 AI auto turn aligns to special terrain and load restores AI/forbidden/barter state', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const c = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(1, 0, 199, []));
        assert.ok(c);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
            conditions: [493], detectionLevel: -999, sleepDebt: 0, movesLeft: 2,
        }), c.id);
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureScent(0, 201, 5, 'player')), true);
        let w = (await state(page)).world;
        await page.evaluate(() => { window.__origRandom65 = Math.random; Math.random = () => 0.5; });
        const wait = w.buttons.wait;
        assert.ok(wait && wait.visible !== false);
        await page.mouse.click(wait.x + wait.width / 2, wait.y + wait.height / 2);
        await page.waitForTimeout(220);
        await page.evaluate(() => { Math.random = window.__origRandom65; });
        w = (await state(page)).world;
        const ai = w.creatures.find((v) => v.id === c.id);
        assert.ok(ai);
        assert.deepEqual([ai.col, ai.row], [0, 201], 'AI followed scent trail onto special terrain');
        assert.equal(ai.conditions.includes(618), false,
            'AI AlignCreatureToHex added timed 618 which expires in the same 1h EndTurn');
        assert.equal(ai.conditions.includes(98), false, 'timed JustMoved 98 expires in the same EndTurn');
        assert.equal(w.unsupported.some((m) => m.includes('生物 EndTurn 阻断')), false,
            'supported timed condition 618/609/SetImmunity chain settles without refusal');
        for (const id of [103, 104, 105, 63, 173, 177, 181, 861]) {
            assert.equal(ai.conditions.includes(id), true, `UpdateStatus pointer ${id}`);
        }
        assert.equal(w.turns, 1);

        const raw = await page.evaluate(() => window.__neoPort.debugSaveGame().save.raw);
        const forbiddenBefore = await tileAt(page, 26, 102);
        const barterBefore = await tileAt(page, 57, 194);
        await page.reload();
        await openWorldSeeded(env, page, 2026);
        const loaded = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        w = (await state(page)).world;
        const loadedAi = w.creatures.find((v) => v.id === c.id);
        assert.ok(loadedAi);
        assert.deepEqual([loadedAi.col, loadedAi.row], [0, 201]);
        assert.deepEqual(loadedAi.conditions, ai.conditions, 'load restores AI conditions exactly');
        assert.equal((await tileAt(page, 26, 102)).forbidden, forbiddenBefore.forbidden, 'forbidden map restored');
        assert.equal((await tileAt(page, 57, 194)).barter, barterBefore.barter, 'barter mode restored');
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureCanEnter(26, 102)), false);
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureCanEnter(57, 194)), false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 65 boundary battle retreat landing draws over the full GetHexRing including null slots', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await teleport(page, 0, 192);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        const creature = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(1, 0, 192, []));
        assert.ok(creature);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 556], asleep: false, detectionLevel: 999 }), creature.id);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        await clickWorldButton(page, 'encounter');
        let w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), rolls([], 0.2, 400));
        w = await clickMoveConfirm(page, '90.50');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        // AS3 DM.TeleportRange draws floor(0.2 * 6) = 1 over [0,188], null, null, [0,194], null, null,
        // skips the nulls and lands on (0,194); filtering nulls first would have selected (0,190).
        assert.deepEqual(w.player.hex, { x: 0, y: 194 });
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
