import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';

let env;

before(async () => {
    env = await launch();
});

after(async () => {
    await env.close();
});

async function clickAt(page, x, y, button = 'left') {
    await page.mouse.click(x, y, { button });
}

async function world(page) {
    return (await state(page)).world;
}

async function assertInvariants(page) {
    const errs = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    assert.deepEqual(errs, [], `inventory invariants broken: ${errs.join('; ')}`);
}

async function openCraftByHud(page) {
    const w = await world(page);
    const b = w.buttons.craft;
    assert.ok(b && b.visible !== false, 'craft HUD button exists');
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(200);
    const afterOpen = await world(page);
    assert.equal(afterOpen.craftUI.open, true, 'craft panel opens from HUD button');
    return afterOpen;
}

async function clickCraftUiButton(page, key) {
    const w = await world(page);
    const b = w.craftUI.buttonsUI[key];
    assert.ok(b && b.visible, `craft button ${key} visible: ${JSON.stringify(b)}`);
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.w) && Number.isFinite(b.h), `craft button ${key} coords: ${JSON.stringify(b)}`);
    await clickAt(page, b.x + b.w / 2, b.y + b.h / 2);
    await page.waitForTimeout(120);
}

async function gotoFirstAvailPage(page) {
    for (let guard = 0; guard < 20; guard++) {
        const w = await world(page);
        if (!w.craftUI.prevAlive) return w;
        await clickCraftUiButton(page, 'prevCraft');
    }
    assert.fail('could not return to first avail page');
}

async function stageAvailUidByClick(page, uid) {
    await gotoFirstAvailPage(page);
    for (let guard = 0; guard < 40; guard++) {
        const w = await world(page);
        const item = w.craftUI.availItems.find((a) => a.uid === uid);
        if (item) {
            const rect = w.craftUI.availScreen.find((r) => r.key === item.key);
            assert.ok(rect, `avail rect for uid ${uid}`);
            await clickAt(page, rect.x + rect.w / 2, rect.y + rect.h / 2);
            await page.waitForTimeout(120);
            const afterStage = await world(page);
            assert.ok(afterStage.craftUI.staged.some((s) => s.uid === uid), `uid ${uid} staged via real avail click`);
            return;
        }
        if (!w.craftUI.nextAlive) break;
        await clickCraftUiButton(page, 'nextCraft');
    }
    assert.fail(`avail item uid ${uid} not reachable via real page buttons (pages=${JSON.stringify((await world(page)).craftUI.availPageCount)})`);
}

async function unstageUidByClick(page, uid) {
    const w = await world(page);
    const st = w.craftUI.staged.find((s) => s.uid === uid);
    assert.ok(st, `uid ${uid} is staged`);
    const rect = w.craftUI.stagedScreen.find((r) => r.key === st.key);
    assert.ok(rect, `staged rect for uid ${uid}`);
    await clickAt(page, rect.x + rect.w / 2, rect.y + rect.h / 2);
    await page.waitForTimeout(120);
    const afterUnstage = await world(page);
    assert.equal(afterUnstage.craftUI.staged.some((s) => s.uid === uid), false, `uid ${uid} unstaged via real click`);
}

async function selectRecipeByYieldButtons(page, recipeId) {
    let w = await world(page);
    for (let guard = 0; guard < 12 && w.craftUI.currentRecipeId !== recipeId; guard++) {
        if (!w.craftUI.yieldNextAlive) break;
        await clickCraftUiButton(page, 'nextYield');
        w = await world(page);
    }
    assert.equal(w.craftUI.currentRecipeId, recipeId, `recipe ${recipeId} selected via yield buttons (pages=${JSON.stringify(w.craftUI.yieldPageRecipes)})`);
    return w;
}

async function spawnGround(page, defId, count = 1) {
    const res = await page.evaluate(([id, n]) => window.__neoPort.debugSpawnGroundItem(id, n), [defId, count]);
    assert.ok(res && res.placed.length === count, `spawn ${count}x ${defId}: ${JSON.stringify(res)}`);
    return res.placed;
}

async function spawnFull(page, defId) {
    const uids = await page.evaluate((id) => window.__neoPort.debugSpawnFullItem(id, true), defId);
    assert.ok(Array.isArray(uids) && uids.length === 1, `spawn full ${defId}: ${JSON.stringify(uids)}`);
    return uids[0];
}

function stateFingerprint(w) {
    return JSON.stringify({
        items: w.inventory.items,
        ground: w.inventory.ground,
        ap: w.player.ap.left,
        date: w.date,
        turns: w.turns,
        craft: {
            staged: w.craftUI.staged,
            yieldItems: w.craftUI.yieldItems,
            currentRecipeId: w.craftUI.currentRecipeId,
            yieldPageRecipes: w.craftUI.yieldPageRecipes,
            yieldPageReverse: w.craftUI.yieldPageReverse,
            yieldIndex: w.craftUI.yieldIndex,
            reverseTemp: w.craftUI.reverseTemp,
            spaceWarning: w.craftUI.spaceWarning,
            confirmHistory: w.craftUI.confirmHistory,
        },
    });
}

// 1. Real craft panel success: recipe 47 consumes 1x86.2 (prop16+19/no28) + 1x28.1,
// emits nested 28.2 with real bow contents (treasure 98), AP -0.01, no date advance.
test('stage 76 real craft panel: recipe 47 nested bow output, AP/time cost, live staged refresh and invariants', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldSeeded(env, page, 76);

    const stringUid = await spawnFull(page, '86.2');
    // Deterministic rolls for the full 28.1 bow: table 3 empty component ticket,
    // then treasure 98 group 1 hits once (10.4 arrow) while groups 2/3 miss.
    const bowUid = await page.evaluate(() => {
        const orig = Math.random;
        const queue = [0.5, 0.05, 0.05, 0.5, 0.5, 0.9, 0.9];
        Math.random = () => (queue.length ? queue.shift() : 0.99);
        try {
            return window.__neoPort.debugSpawnFullItem('28.1', true);
        } finally {
            Math.random = orig;
        }
    }).then((uids) => {
        assert.ok(Array.isArray(uids) && uids.length === 1, `spawn full 28.1: ${JSON.stringify(uids)}`);
        return uids[0];
    });
    let w = await world(page);
    assert.ok(w.inventory.items.find((i) => i.uid === stringUid)?.defId === '86.2', 'full 86.2 material exists');
    assert.ok(w.inventory.items.find((i) => i.uid === bowUid)?.defId === '28.1', 'full 28.1 material exists');

    const torchUid = await spawnFull(page, '18.0');
    const lighterUid = (await spawnGround(page, '39.0', 1))[0];
    const inputBowContents = w.inventory.items.find((i) => i.uid === bowUid).contents.slice();
    const inputBowContentDefs = inputBowContents.map((u) => w.inventory.items.find((i) => i.uid === u)?.defId);
    assert.ok(inputBowContents.length > 0, `full input bow 28.1 has real nested contents (got ${inputBowContents.length})`);
    assert.ok(inputBowContentDefs.every((d) => ['10.4', '10.5', '10.6'].includes(d)), `input bow contents from treasure 98, got ${inputBowContentDefs}`);
    w = await openCraftByHud(page);
    await stageAvailUidByClick(page, stringUid);
    await stageAvailUidByClick(page, bowUid);
    w = await selectRecipeByYieldButtons(page, 47);
    assert.equal(w.craftUI.buttons.confirmAlive, true, 'recipe 47 confirm alive');
    const yield28 = w.craftUI.yieldItems.find((y) => y.defId === '28.2');
    assert.ok(yield28, `recipe 47 yield preview includes 28.2 (got ${JSON.stringify(w.craftUI.yieldItems.map((y) => y.defId))})`);
    assert.ok(yield28.w > 0 && yield28.h > 0, 'filled bow yield has positive footprint');
    assert.equal(w.craftUI.spaceWarning, '', 'preview reports enough ground space');

    const dateBefore = JSON.stringify(w.date);
    const turnsBefore = w.turns;
    const apBefore = w.player.ap.left;
    const uidBefore = Math.max(...w.inventory.items.map((i) => i.uid));

    await clickCraftUiButton(page, 'confirm');
    await page.waitForTimeout(200);
    w = await world(page);
    const last = w.craftUI.confirmHistory.at(-1);
    assert.ok(last, 'confirm history recorded');
    assert.equal(last.recipeId, 47);
    assert.equal(last.hours, 0.01);
    assert.ok(Math.abs(apBefore - w.player.ap.left - 0.01) < 1e-12, `AP -0.01, got delta ${w.player.ap.left - apBefore}`);
    assert.equal(JSON.stringify(w.date), dateBefore, 'crafting does not advance world date/time');
    assert.equal(w.turns, turnsBefore, 'crafting does not end turn');
    assert.equal(w.inventory.items.some((i) => i.uid === stringUid), false, '86.2 consumed');
    assert.equal(w.inventory.items.some((i) => i.uid === bowUid), false, '28.1 consumed');
    assert.deepEqual(last.outputIds, ['28.2'], 'exactly one 28.2 output');
    const outputUid = last.outputUids[0];
    assert.ok(outputUid > uidBefore, 'output is a fresh real instance');
    const output = w.inventory.items.find((i) => i.uid === outputUid);
    assert.ok(output, 'output 28.2 exists');
    assert.equal(output.defId, '28.2');
    const hk = `${w.player.hex.x},${w.player.hex.y}`;
    assert.equal(output.location.containerUid, w.inventory.ground[hk].containerUid, 'output placed on ground slot 200');
    // Treasure table 377 has bSuppress=1, so original TreasureGroup clears direct output vItems.
    assert.equal(output.contents.length, 0, 'recipe output bow has no contents per bSuppress=1');
    // Consumed input bow's real nested contents survive with identical uids on the ground.
    for (let i = 0; i < inputBowContents.length; i++) {
        const child = w.inventory.items.find((it) => it.uid === inputBowContents[i]);
        assert.ok(child, `spilled input bow content uid ${inputBowContents[i]} preserved`);
        assert.equal(child.defId, inputBowContentDefs[i], 'spilled content keeps defId');
        assert.notEqual(child.parentUid, bowUid, 'spilled content detached from consumed bow');
        assert.equal(child.parentUid, w.inventory.ground[hk].containerUid, 'spilled content attached to ground container');
        assert.equal(child.location.containerUid, w.inventory.ground[hk].containerUid, 'spilled content on ground container');
    }
    assert.equal(w.craftUI.buttons.confirmAlive, false, 'after confirm no ghosted confirm');
    assert.equal(w.craftUI.buttons.clearAlive, true, 'crafted yield can be cleared');
    assert.equal(w.craftUI.yieldItems[0].defId, '28.2', 'yield display switched to non-ghosted output');
    await assertInvariants(page);

    // Live staged refresh: stage a fresh 18.0 torch and 39.0 lighter, change torch durability
    // in place, then trigger CheckRecipe without unstaging; snapshot uses live durability.
    await page.keyboard.press('Space'); // ClearCraftYield -> resets yield display / checkRecipe
    await page.waitForTimeout(150);
    await stageAvailUidByClick(page, torchUid);
    await stageAvailUidByClick(page, lighterUid);
    w = await selectRecipeByYieldButtons(page, 21);
    assert.equal(w.craftUI.buttons.confirmAlive, true, 'recipe 21 matched with full torch + lighter');
    assert.equal(w.craftUI.staged.find((s) => s.uid === torchUid).durability, 1);
    const setDur = await page.evaluate(([u]) => window.__neoPort.debugSetItemDurabilityForTest(u, 0.375), [torchUid]);
    assert.equal(setDur, true);
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.staged.find((s) => s.uid === torchUid).durability, 0.375, 'staged snapshot refreshed live durability');
    w = await selectRecipeByYieldButtons(page, 21);
    assert.equal(w.craftUI.buttons.confirmAlive, true, 'recipe 21 remains matched after live durability refresh');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 2. Real craft panel failures and material quantity filtering: 1x86.1 insufficient for recipe 35
// (needs 3), 3x86.1 succeeds consuming all 3; uncharged 19.4 cannot match recipe 79; full ground
// blocks recipe 47 with original space warning and zero mutation.
test('stage 76 real craft panel: missing materials, tool shortage, capacity shortage and exact 3x string consumption', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldSeeded(env, page, 77);

    // Spawn all fixtures before opening the panel so the real avail pool contains them.
    const s1 = (await spawnGround(page, '86.1', 1))[0];
    const s2 = (await spawnGround(page, '86.1', 2));
    const toolUid = (await spawnGround(page, '19.4', 1))[0];
    const waterUid = (await spawnGround(page, '98.10', 1))[0];
    const stringUid = await spawnFull(page, '86.2');
    const bowUid = await spawnFull(page, '28.1');
    await openCraftByHud(page);

    // Missing material: 1x 86.1 alone cannot satisfy recipe 35 (needs 3).
    await stageAvailUidByClick(page, s1);
    let w = await world(page);
    assert.notEqual(w.craftUI.currentRecipeId, 35, 'recipe 35 not matched with only 1x 86.1');
    assert.equal(w.craftUI.buttons.confirmAlive, false, 'confirm disabled when material count insufficient');
    const beforeMissing = stateFingerprint(w);
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(stateFingerprint(w), beforeMissing, 'Space on insufficient material mutates nothing');

    // Stage the remaining 2x 86.1 via real clicks -> recipe 35 matches and consumes exactly 3 units.
    await stageAvailUidByClick(page, s2[0]);
    await stageAvailUidByClick(page, s2[1]);
    w = await selectRecipeByYieldButtons(page, 35);
    assert.equal(w.craftUI.buttons.confirmAlive, true, 'recipe 35 matched with 3x 86.1');
    assert.equal(w.craftUI.staged.length, 3);
    const apBefore35 = w.player.ap.left;
    const dateBefore35 = JSON.stringify(w.date);
    await clickCraftUiButton(page, 'confirm');
    await page.waitForTimeout(180);
    w = await world(page);
    const h35 = w.craftUI.confirmHistory.at(-1);
    assert.equal(h35.recipeId, 35);
    assert.equal(h35.consumedUids.length, 3, 'exactly 3 string uids consumed');
    for (const u of [s1, ...s2]) assert.equal(w.inventory.items.some((i) => i.uid === u), false, `string uid ${u} consumed`);
    assert.ok(Math.abs(apBefore35 - w.player.ap.left - 0.01) < 1e-12, 'recipe 35 AP -0.01');
    assert.equal(JSON.stringify(w.date), dateBefore35, 'recipe 35 does not advance date');
    assert.deepEqual(h35.outputIds, ['86.2'], 'recipe 35 output treasure 100 yields medium string 86.2');
    await assertInvariants(page);

    // Tool shortage: uncharged 19.4 + 98.10 cannot match recipe 79; Space mutates nothing.
    await page.keyboard.press('Space'); // ClearCraftYield
    await page.waitForTimeout(120);
    await stageAvailUidByClick(page, toolUid);
    await stageAvailUidByClick(page, waterUid);
    w = await world(page);
    assert.notEqual(w.craftUI.currentRecipeId, 79, 'uncharged 19.4 does not match recipe 79');
    assert.equal(w.craftUI.buttons.confirmAlive, false, 'tool shortage disables confirm');
    const beforeToolShortage = stateFingerprint(w);
    await page.keyboard.press('Space');
    await page.waitForTimeout(120);
    w = await world(page);
    assert.equal(stateFingerprint(w), beforeToolShortage, 'Space with uncharged tool mutates nothing');
    await unstageUidByClick(page, toolUid);
    await unstageUidByClick(page, waterUid);

    // Capacity shortage: stage recipe 47 inputs, fill every 20px ground cell, verify refusal.
    await stageAvailUidByClick(page, stringUid);
    await stageAvailUidByClick(page, bowUid);
    w = await selectRecipeByYieldButtons(page, 47);
    assert.equal(w.craftUI.buttons.confirmAlive, true, 'recipe 47 ready before filling ground');
    await page.evaluate(() => {
        const w = window.__neoPort.getState().world;
        const hk = `${w.player.hex.x},${w.player.hex.y}`;
        const groundUid = w.inventory.ground[hk].containerUid;
        const placed = window.__neoPort.debugCreateItemForTest('1.0', 29 * 20);
        const unused = [];
        let idx = 0;
        for (let y = 0; y <= 560; y += 20) {
            for (let x = 0; x <= 380; x += 20) {
                if (idx >= placed.length) break;
                const r = window.__neoPort.debugMoveItemToContainer(placed[idx], groundUid, { x, y });
                if (!r || !r.ok) unused.push(placed[idx]);
                idx++;
            }
        }
        while (idx < placed.length) { unused.push(placed[idx]); idx++; }
        for (const u of unused) window.__neoPort.debugRemoveByDefId('1.0', { uid: u });
    });
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.spaceWarning, '地面/营地空间不足，无法摆放.', 'full ground sets original space warning');
    assert.equal(w.craftUI.buttons.confirmAlive, false, 'confirm disabled on full ground');
    assert.equal(w.craftUI.buttons.movesVisible, true, 'space warning visible');
    const beforeSpace = stateFingerprint(w);
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(stateFingerprint(w), beforeSpace, 'Space on full ground mutates nothing');
    assert.ok(w.inventory.items.some((i) => i.uid === stringUid) && w.inventory.items.some((i) => i.uid === bowUid), 'staged inputs preserved');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 3. Tool durability + live charge refresh + fault rollback: stage 19.4/98.10 via real panel,
// load battery into already-staged tool, CheckRecipe sees live charge/durability; injected
// apply-throw and validate-fail faults restore inventory, AP, staged, yield pages and history;
// real confirm keeps tool (durability -0.001), discharges one cell and consumes water.
test('stage 76 real craft panel: charged tool recipe 79 success, live refresh and full fault rollback/retry', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldSeeded(env, page, 78);

    const toolUid = (await spawnGround(page, '19.4', 1))[0];
    const waterUid = (await spawnGround(page, '98.10', 1))[0];
    const packUid = (await spawnGround(page, '33.1', 1))[0];
    const cellUid = (await spawnGround(page, '10.3', 1))[0];
    await openCraftByHud(page);
    await stageAvailUidByClick(page, toolUid);
    await stageAvailUidByClick(page, waterUid);
    let w = await world(page);
    assert.notEqual(w.craftUI.currentRecipeId, 79, 'uncharged staged tool not matched yet');

    const mv1 = await page.evaluate(([c, p]) => window.__neoPort.debugMoveItemToContainer(c, p, { auto: true }), [cellUid, packUid]);
    assert.equal(mv1.ok, true, JSON.stringify(mv1));
    const mv2 = await page.evaluate(([p, t]) => window.__neoPort.debugMoveItemToContainer(p, t, { auto: true }), [packUid, toolUid]);
    assert.equal(mv2.ok, true, JSON.stringify(mv2));
    // Live refresh must see the newly charged staged tool without unstaging/re-adding.
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 79, 'recipe 79 matched after live staged tool charge');
    assert.equal(w.craftUI.buttons.confirmAlive, true, 'recipe 79 confirm alive');
    assert.deepEqual(w.craftUI.staged.map((s) => s.uid).sort((a, b) => a - b), [toolUid, waterUid].sort((a, b) => a - b), 'staged references preserved across live refresh');
    const durBefore = w.inventory.items.find((i) => i.uid === toolUid).durability;
    assert.equal(durBefore, 1);

    // Fault injection: apply-throw and validate-fail both roll back every inventory/session field.
    for (const fault of ['apply-throw', 'validate-fail']) {
        const beforeFault = stateFingerprint(await world(page));
        const histLen = (await world(page)).craftUI.confirmHistory.length;
        const res = await page.evaluate((f) => window.__neoPort.debugCraftConfirm({ fault: f }), fault);
        assert.equal(res.ok, false, `${fault} returns failure`);
        assert.equal(res.reason, 'exception-rolled-back', `${fault} reason`);
        assert.match(res.message, /已完整回滚/);
        w = await world(page);
        assert.equal(stateFingerprint(w), beforeFault, `${fault} restores full inventory/AP/date/craft session state`);
        assert.equal(w.craftUI.confirmHistory.length, histLen, `${fault} does not append confirm history`);
        assert.equal(w.craftUI.lastFailure?.reason, 'exception-rolled-back');
        assert.equal(w.craftUI.currentRecipeId, 79, `${fault} keeps recipe selected`);
        assert.equal(w.craftUI.buttons.confirmAlive, true, `${fault} keeps confirm available for retry`);
        assert.equal(w.inventory.items.some((i) => i.uid === toolUid), true, `${fault} keeps tool`);
        assert.equal(w.inventory.items.some((i) => i.uid === waterUid), true, `${fault} keeps water`);
        assert.equal(w.inventory.items.some((i) => i.uid === cellUid), true, `${fault} restores discharged cell`);
        assert.equal(w.inventory.items.some((i) => i.uid === packUid), true, `${fault} restores pack`);
        await assertInvariants(page);
    }

    // Real confirm after rollback: tool worn and kept, pack remains, one cell discharged, water consumed.
    const apBefore = (await world(page)).player.ap.left;
    const dateBefore = JSON.stringify((await world(page)).date);
    await clickCraftUiButton(page, 'confirm');
    await page.waitForTimeout(200);
    w = await world(page);
    const last = w.craftUI.confirmHistory.at(-1);
    assert.equal(last.recipeId, 79);
    assert.equal(last.hours, 0.01);
    assert.ok(Math.abs(apBefore - w.player.ap.left - 0.01) < 1e-12, 'recipe 79 AP -0.01');
    assert.equal(JSON.stringify(w.date), dateBefore, 'recipe 79 does not advance date');
    const toolAfter = w.inventory.items.find((i) => i.uid === toolUid);
    assert.ok(toolAfter, 'tool 19.4 preserved (tool durability)');
    assert.ok(Math.abs(toolAfter.durability - (durBefore - 0.001)) < 1e-12, `tool durability -0.001, got ${toolAfter.durability}`);
    assert.equal(w.inventory.items.some((i) => i.uid === cellUid), false, 'one 10.3 cell discharged');
    assert.ok(w.inventory.items.some((i) => i.uid === packUid), 'battery pack 33.1 remains inside tool');
    assert.equal(w.inventory.items.some((i) => i.uid === waterUid), false, 'consumed chemical water removed');
    assert.deepEqual(last.outputIds, ['98.11'], 'recipe 79 yields toxic water 98.11');
    assert.deepEqual(last.toolUids, [toolUid], 'tool uid recorded');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 4. Real battle on current hex blocks crafting with original status text (isBattleOnHex).
test('stage 76 real battle hex: craft panel shows 对战中不能制造. and Space cannot mutate', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    const w0 = await openWorldSeeded(env, page, 79);
    const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile, 'passable adjacent tile available');
    const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
    assert.ok(creature, 'spawn adjacent creature');
    await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
    await page.waitForFunction(() => window.__neoPort.getState().world?.battle != null);
    let w = await world(page);
    assert.equal(w.lastMove.result, 'moved', 'real map click entered occupied tile');
    assert.equal(w.blocked?.kind, 'combat');
    assert.ok(w.battleEntry && w.battle, 'battle entry and battle active');

    // Open craft through the real keyboard shortcut (X) while battle is active on hex.
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(200);
    w = await world(page);
    assert.equal(w.craftUI.open, true, 'craft panel opens via X during battle');
    assert.equal(w.craftUI.buttons.movesText, '对战中不能制造.\n', 'original battle crafting refusal text');
    assert.equal(w.craftUI.buttons.movesVisible, true);
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    const before = stateFingerprint(w);
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(stateFingerprint(w), before, 'Space during battle mutates nothing');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
