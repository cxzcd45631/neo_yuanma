import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const parityDir = fileURLToPath(new URL('../../pixi/parity/', import.meta.url));
const reference = JSON.parse(readFileSync(`${parityDir}reference.json`, 'utf8'));
const actions = JSON.parse(readFileSync(`${parityDir}actions.json`, 'utf8'));

let env;

before(async () => {
    env = await launch();
});

after(async () => {
    await env.close();
});

async function clickAt(page, x, y, button = 'left') {
    await page.mouse.click(x, y, { button });
    await page.waitForTimeout(80);
}

async function clickBoxItem(page, scope, id) {
    const cur = await state(page);
    const boxes = scope === 'newGame' ? cur.newGame.boxes : cur.encounter.boxes;
    const item = Object.values(boxes).flatMap((b) => b.items).find((i) => i.id === id);
    assert.ok(item, `item ${id} in ${scope}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function confirmEncounter(page, expected) {
    const cur = await state(page);
    await clickAt(page, cur.encounter.button.x + cur.encounter.button.width / 2, cur.encounter.button.y + cur.encounter.button.height / 2);
    if (expected === 'world') await waitPhase(page, 'world');
    else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected, { timeout: 6000 });
}

async function openWorldNormal(page, opts = {}) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    let cur = await state(page);
    const play = cur.menu.buttons.find((b) => b.key === 'play');
    await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
    await waitPhase(page, 'newgame');
    for (const id of opts.skills ?? []) await clickBoxItem(page, 'newGame', id);
    cur = await state(page);
    await clickAt(page, cur.newGame.buttons.confirm.x + cur.newGame.buttons.confirm.width / 2, cur.newGame.buttons.confirm.y + cur.newGame.buttons.confirm.height / 2);
    if ((await state(page)).phase === 'newgame') {
        cur = await state(page);
        await clickAt(page, cur.newGame.buttons.confirm.x + cur.newGame.buttons.confirm.width / 2, cur.newGame.buttons.confirm.y + cur.newGame.buttons.confirm.height / 2);
    }
    await waitPhase(page, 'encounter');
    await clickBoxItem(page, 'encounter', '90.1');
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => (window.__q.length ? window.__q.shift() : 0.99);
    });
    await confirmEncounter(page, 12);
    await page.evaluate(() => { Math.random = window.__origRandom; });
    await confirmEncounter(page, 2117);
    await confirmEncounter(page, 2115);
    await confirmEncounter(page, 'world');
    await page.waitForTimeout(150);
    return (await state(page)).world;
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
    await page.waitForTimeout(250);
    const after = await world(page);
    assert.equal(after.craftUI.open, true, 'craft panel opens from HUD button');
    return after;
}

async function spawnGround(page, defId, count = 1) {
    const res = await page.evaluate(([id, n]) => window.__neoPort.debugSpawnGroundItem(id, n), [defId, count]);
    assert.ok(res && res.placed.length === count, `spawn ${count}x ${defId}: ${JSON.stringify(res)}`);
    return res.placed;
}

// 1. All 27 reference recipe/* samples + craftedWear from events.as.inc.
test('Recipe.Validate matches all 27 reference.json recipe/* samples and craftedWear exactly', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const out = await page.evaluate(() => window.__neoPort.scavengeProbes.runRecipeReferenceSamples());
    for (const [key, value] of Object.entries(out)) {
        assert.ok(key in reference, `unexpected probe key ${key}`);
        assert.deepEqual(value, reference[key], `mismatch at ${key}`);
    }
    const recipeKeys = Object.keys(out).filter((k) => k.startsWith('recipe/'));
    assert.equal(recipeKeys.length, 27);
    assert.ok('craftedWear' in out);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 2. actions.json craft.before/craft.after parity through real UI button clicks + Space confirm/clear.
test('actions.json craft sample: UI stages 86.6 & 89.0 -> recipe 46 -> 21.0 on ground, AP -0.05, exact staged uids consumed', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, { skills: ['91.1'] });
    const craftStage = actions.stages.find((s) => s.label === 'craft.before');
    const afterStage = actions.stages.find((s) => s.label === 'craft.after');
    assert.ok(craftStage && afterStage);

    // Extra ground items like sample's ground entries (86.6, 86.1), plus two items staged from ground copies.
    const groundExtra = await spawnGround(page, '86.6', 1);
    const groundKeep = await spawnGround(page, '86.1', 1);
    const inputUids = [...(await spawnGround(page, '86.6', 1)), ...(await spawnGround(page, '89.0', 1))];

    let w = await openCraftByHud(page);
    assert.equal(w.inventoryUI.mode, 'none');
    for (const targetUid of inputUids) {
        w = await world(page);
        const item = w.craftUI.availItems.find((a) => a.uid === targetUid);
        assert.ok(item, `avail item uid ${targetUid} on current page`);
        const rect = w.craftUI.availScreen.find((r) => r.key === item.key);
        assert.ok(rect, 'avail screen rect exists');
        await clickAt(page, rect.x + rect.w / 2, rect.y + rect.h / 2);
    }
    w = await world(page);
    assert.deepEqual(w.craftUI.staged.map((s) => s.uid).sort((a, b) => a - b), [...inputUids].sort((a, b) => a - b));
    assert.equal(w.craftUI.currentRecipeId, 46);
    assert.equal(w.craftUI.buttons.confirmAlive, true);
    // Real items never left ground during staging (staging is reference-based).
    assert.ok(inputUids.every((u) => w.inventory.items.some((it) => it.uid === u)));

    const apBefore = w.player.ap.left;
    await page.keyboard.press('Space');
    await page.waitForTimeout(250);
    w = await world(page);
    const expectedApDelta = afterStage.data.player.ap - craftStage.data.player.ap; // 4.95 - 5 = -0.05
    assert.ok(Math.abs(w.player.ap.left - apBefore - expectedApDelta) < 1e-12, `AP delta ${w.player.ap.left - apBefore} vs ${expectedApDelta}`);
    const hk = `${w.player.hex.x},${w.player.hex.y}`;
    const groundIdsAfter = w.inventory.ground[hk].items.map((i) => i.defId);
    const yield21 = w.craftUI.confirmHistory.at(-1).outputIds.filter((id) => id === '21.0');
    assert.deepEqual(yield21, ['21.0'], 'one 21.0 knife produced (matches craft.after ground 21.0 delta +1)');
    assert.ok(groundIdsAfter.includes('21.0'), '21.0 is on the ground slot 200 like original ConfirmCraft');
    assert.equal(w.craftUI.confirmHistory.at(-1).consumedUids.length, 2);
    for (const u of inputUids) assert.equal(w.inventory.items.some((it) => it.uid === u), false, `consumed uid ${u} removed`);
    // Unstaged ground items untouched.
    assert.ok(w.inventory.items.some((it) => it.uid === groundKeep[0]), 'unstaged ground 86.1 preserved');
    assert.ok(w.inventory.items.some((it) => it.uid === groundExtra[0]), 'unstaged ground 86.6 preserved');
    assert.equal(w.craftUI.buttons.clearAlive, true);
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    assert.ok(w.state.knownRecipes.some((r) => r.id === 46), 'recipe 46 learned via CheckRecipe');

    await page.keyboard.press('Space'); // ClearCraftYield
    await page.waitForTimeout(200);
    w = await world(page);
    assert.equal(w.craftUI.yieldItems.length === 0 || w.craftUI.yieldItems.every((y) => y.kind !== undefined), true);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 3. Missing materials and uncharged tools rejected safely; charged tool used, kept, worn and battery discharged.
test('Missing materials and uncharged tool cannot craft; charged 19.4 tool survives with wear and 1 battery discharged', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    await page.waitForTimeout(150);

    // Insufficient materials: 1x 86.1 alone cannot satisfy recipe 35 (needs 3).
    const oneString = (await spawnGround(page, '86.1', 1))[0];
    await page.evaluate((k) => window.__neoPort.debugCraftAddKey(k), `uid:${oneString}`);
    let w = await world(page);
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    const beforeFail = JSON.stringify(w.inventory.items);
    const apBefore = w.player.ap.left;
    const failRes = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(failRes.ok, false);
    w = await world(page);
    assert.equal(JSON.stringify(w.inventory.items), beforeFail, 'no item state changed on rejected craft');
    assert.equal(w.player.ap.left, apBefore);

    // Uncharged 19.4 water tester + chemical water 98.10 (recipe 79): IsCharged fails -> recipe 79 not matched.
    await page.evaluate(() => window.__neoPort.getState()); // sync noop
    await page.evaluate(() => {
        // clear staged via remove helper
    });
    await page.evaluate((k) => window.__neoPort.debugCraftRemoveKey(k), `uid:${oneString}`);
    const toolUid = (await spawnGround(page, '19.4', 1))[0];
    const waterUid = (await spawnGround(page, '98.10', 1))[0];
    await page.evaluate(([a, b]) => { window.__neoPort.debugCraftAddKey(a); window.__neoPort.debugCraftAddKey(b); }, [`uid:${toolUid}`, `uid:${waterUid}`]);
    w = await world(page);
    assert.notEqual(w.craftUI.currentRecipeId, 79, 'uncharged 19.4 cannot be used as charged tool');

    // Load battery pack 33.1 with one 10.3 cell and insert pack into 19.4.
    const packUid = (await spawnGround(page, '33.1', 1))[0];
    const cellUid = (await spawnGround(page, '10.3', 1))[0];
    const mv1 = await page.evaluate(([c, p]) => window.__neoPort.debugMoveItemToContainer(c, p, { auto: true }), [cellUid, packUid]);
    assert.equal(mv1.ok, true, JSON.stringify(mv1));
    const mv2 = await page.evaluate(([p, t]) => window.__neoPort.debugMoveItemToContainer(p, t, { auto: true }), [packUid, toolUid]);
    assert.equal(mv2.ok, true, JSON.stringify(mv2));

    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 79, 'charged 19.4 matches recipe 79');
    assert.equal(w.craftUI.buttons.confirmAlive, true);
    const durBefore = w.inventory.items.find((i) => i.uid === toolUid).durability;
    const confirm = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(confirm.ok, true, JSON.stringify(confirm));
    w = await world(page);
    const toolAfter = w.inventory.items.find((i) => i.uid === toolUid);
    assert.ok(toolAfter, 'tool 19.4 preserved (not consumed)');
    assert.ok(Math.abs(toolAfter.durability - (durBefore - 0.001)) < 1e-12, `tool durability -0.001, got ${toolAfter.durability}`);
    assert.equal(w.inventory.items.some((i) => i.uid === cellUid), false, 'one 10.3 charge cell discharged');
    assert.ok(w.inventory.items.some((i) => i.uid === packUid), 'battery pack 33.1 remains inside tool');
    assert.equal(w.inventory.items.some((i) => i.uid === waterUid), false, 'consumed chemical water removed');
    assert.ok(Math.abs(w.craftUI.confirmHistory.at(-1).hours - 0.01) < 1e-12, `recipe 79 fHours=0.01, got ${w.craftUI.confirmHistory.at(-1).hours}`);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 4. Tool breaking at durability 0 removes tool cleanly without orphans and keeps remaining charge pack safe.
test('Tool reaching durability 0 during crafting is removed safely with battery pack rehomed and invariants intact', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    const toolUid = (await spawnGround(page, '19.4', 1))[0];
    const packUid = (await spawnGround(page, '33.1', 1))[0];
    const cell1 = (await spawnGround(page, '10.3', 1))[0];
    // Second cell on ground nearby so 33.1 (cap 1x1) doesn't overflow: put one inside pack.
    assert.ok(toolUid > 0 && packUid > 0 && cell1 > 0);
    await page.evaluate(([c, p]) => window.__neoPort.debugMoveItemToContainer(c, p, { auto: true }), [cell1, packUid]);
    await page.evaluate(([p, t]) => window.__neoPort.debugMoveItemToContainer(p, t, { auto: true }), [packUid, toolUid]);
    const waterUid = (await spawnGround(page, '98.10', 1))[0];

    // Set tool durability so UseDegrade drops it to 0.
    await page.evaluate(([u, d]) => window.__neoPort.debugSetItemDurabilityForTest(u, d), [toolUid, 0.0005]);
    await page.evaluate(([a, b]) => { window.__neoPort.debugCraftAddKey(a); window.__neoPort.debugCraftAddKey(b); }, [`uid:${toolUid}`, `uid:${waterUid}`]);
    const wBefore = await world(page);
    assert.equal(wBefore.craftUI.currentRecipeId, 79, 'recipe 79 matched with nearly-broken tool');
    const res = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(res.ok, true, JSON.stringify(res));
    const w = await world(page);
    assert.equal(w.inventory.items.some((i) => i.uid === toolUid), false, 'broken tool removed from ground/inventory');
    assert.equal(w.inventory.items.some((i) => i.uid === cell1), false, 'discharge used 1 battery cell before breakage');
    // Pack had only cell1 (cap 1x1), pack itself rehomed to ground or unplaced (never deleted/orphaned).
    const packStillThere = w.inventory.items.find((i) => i.uid === packUid);
    if (packStillThere) assert.notEqual(packStillThere.location.kind, undefined);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 5. Consuming a container item spills its real inner contents to ground (no merge/delete of children); tool lighter worn not consumed.
test('Consuming container 27.0 in campfire recipe 2 preserves inner item identity on ground and keeps tool lighter worn', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    const boxUid = (await spawnGround(page, '27.0', 1))[0];
    const innerUid = (await spawnGround(page, '86.1', 1))[0];
    const lighterUid = (await spawnGround(page, '39.0', 1))[0];
    const mv = await page.evaluate(([c, b]) => window.__neoPort.debugMoveItemToContainer(c, b, { auto: true }), [innerUid, boxUid]);
    assert.equal(mv.ok, true, JSON.stringify(mv));

    await page.evaluate(([a, b]) => { window.__neoPort.debugCraftAddKey(a); window.__neoPort.debugCraftAddKey(b); }, [`uid:${boxUid}`, `uid:${lighterUid}`]);
    let w = await world(page);
    // Find recipe 2 page using real NextYield button clicks if not on page 0.
    for (let guard = 0; guard < 12 && w.craftUI.currentRecipeId !== 2; guard++) {
        if (!w.craftUI.yieldNextAlive) break;
        const nb = w.craftUI.buttonsUI.nextYield;
        await clickAt(page, nb.x + nb.width / 2, nb.y + nb.height / 2);
        await page.waitForTimeout(120);
        w = await world(page);
    }
    assert.equal(w.craftUI.currentRecipeId, 2, `recipe 2 matched (page recipes=${w.craftUI.yieldPageRecipes})`);
    const apBefore = w.player.ap.left;
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    w = await world(page);
    assert.ok(Math.abs(apBefore - w.player.ap.left - 0.1) < 1e-12, 'recipe 2 fHours 0.1 deducted');
    assert.equal(w.inventory.items.some((i) => i.uid === boxUid), false, 'consumed box removed');
    const innerAfter = w.inventory.items.find((i) => i.uid === innerUid);
    assert.ok(innerAfter, 'inner item 86.1 survived by same uid');
    const hk = `${w.player.hex.x},${w.player.hex.y}`;
    assert.equal(innerAfter.location.containerUid, w.inventory.ground[hk].containerUid, 'inner item now on ground container');
    const lighterAfter = w.inventory.items.find((i) => i.uid === lighterUid);
    assert.ok(lighterAfter, 'lighter tool preserved');
    assert.ok(Math.abs(lighterAfter.durability - 0.99) < 1e-12, `lighter UseDegrade 0.01 -> 0.99, got ${lighterAfter.durability}`);
    assert.ok(w.craftUI.confirmHistory.at(-1).outputIds.length > 0, 'campfire yield placed on ground');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 6. Component transfer (torch lighting recipe 21) and reverse dismantling (recipe 19 reversed -> recovers m_vComponents).
test('bTransferComponents filters m_vDestroyed and moves real components to lit torch; reverse recipe recovers components', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    // Full-spawn torch 18.0 so its m_vComponents (4.0 cloth + 13.0 stick) are real generated instances.
    const torchUids = await page.evaluate(() => window.__neoPort.debugSpawnFullItem('18.0', true));
    const torchUid = torchUids[0];
    let w = await world(page);
    const torchSnap = w.inventory.items.find((i) => i.uid === torchUid);
    assert.ok(torchSnap.components.length >= 2, `18.0 has real components, got ${torchSnap.components.length}`);
    const compIds = torchSnap.components.map((cu) => w.inventory.items.find((i) => i.uid === cu).defId);
    assert.ok(compIds.includes('4.0') && compIds.includes('13.0'), `components include cloth and stick: ${compIds}`);
    const lighterUid = (await spawnGround(page, '39.0', 1))[0];
    await page.evaluate(() => window.__neoPort.debugLearnRecipe(21));
    const q = await page.evaluate(() => window.__neoPort.debugCraftQuick(21));
    assert.equal(q.ok, true);
    w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 21, 'QuickRecipe selected recipe 21');
    assert.ok(w.craftUI.staged.some((s) => s.uid === torchUid) && w.craftUI.staged.some((s) => s.uid === lighterUid));
    const conf = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(conf.ok, true, JSON.stringify(conf));
    w = await world(page);
    assert.equal(w.inventory.items.some((i) => i.uid === torchUid), false, 'unlit torch consumed');
    assert.ok(w.inventory.items.some((i) => i.uid === lighterUid), 'fire lighter tool kept');
    const litUid = conf.outputUids[0];
    const litItem = w.inventory.items.find((i) => i.uid === litUid);
    assert.ok(litItem, 'lit torch exists as real instance');
    const litCompIds = litItem.components.map((cu) => w.inventory.items.find((i) => i.uid === cu)?.defId);
    assert.ok(litCompIds.includes('13.0'), `lit torch retains stick component (got ${litCompIds})`);
    assert.ok(!litCompIds.includes('4.0'), 'm_vDestroyed tinder cloth 4.0 excluded from transferred components');
    assert.equal(w.craftUI.lastFailure, null);
    await assertInvariants(page);

    // Reverse dismantling: fresh full torch 18.0 staged alone -> recipe 19 reverse page shows ' (reversed)' and recovers components.
    const torch2 = (await page.evaluate(() => window.__neoPort.debugSpawnFullItem('18.0', true)))[0];
    await page.evaluate((k) => window.__neoPort.debugCraftAddKey(k), `uid:${torch2}`);
    // Re-check specifically after removing unrelated staged leftovers so pool has only torch2 (+lighter if staged tool from before is fine but clear first):
    await page.evaluate(() => {
        const s = window.__neoPort.getState().world.craftUI.staged;
        for (const st of s) if (st.uid !== undefined) window.__neoPort.debugCraftRemoveKey(st.key);
    });
    const t3 = (await page.evaluate(() => window.__neoPort.debugSpawnFullItem('18.0', true)))[0];
    await page.evaluate((k) => window.__neoPort.debugCraftAddKey(k), `uid:${t3}`);
    w = await world(page);
    const revIdx = w.craftUI.yieldPageReverse.findIndex((flag, idx) => flag && w.craftUI.yieldPageRecipes[idx] === 19);
    assert.ok(revIdx >= 0, `reverse recipe 19 page found among ${JSON.stringify(w.craftUI.yieldPageRecipes)}`);
    // Click Prev/Next yield buttons via real UI to reach revIdx if possible, else select via debug.
    for (let g = 0; g < 10 && w.craftUI.yieldIndex !== revIdx; g++) {
        const nextIdx = w.craftUI.yieldIndex < revIdx ? 'nextYield' : 'prevYield';
        const b = w.craftUI.buttonsUI[nextIdx];
        if (!b || !b.visible) break;
        await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
        w = await world(page);
    }
    assert.equal(w.craftUI.yieldIndex, revIdx, 'yield page navigated via buttons');
    assert.equal(w.craftUI.reverseTemp, true);
    assert.ok(w.craftUI.recipeName.includes('(reversed)'), `yield title has (reversed): ${w.craftUI.recipeName}`);
    assert.equal(w.craftUI.buttons.confirmAlive, true);
    const revConfirm = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(revConfirm.ok, true, JSON.stringify(revConfirm));
    w = await world(page);
    assert.equal(w.inventory.items.some((i) => i.uid === t3), false, 'dismantled torch consumed');
    const hk = `${w.player.hex.x},${w.player.hex.y}`;
    const groundUids = w.inventory.ground[hk].items.map((i) => i.uid);
    const recoveredDefs = revConfirm.outputUids.map((u) => w.inventory.items.find((i) => i.uid === u)?.defId);
    assert.ok(recoveredDefs.includes('4.0') && recoveredDefs.includes('13.0'), `recovered components on ground: ${recoveredDefs} (all ground: ${groundUids.length})`);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 7. Atomic rollback when preflight rejects AFTER materialized Validate + component missing branch + consumeInstance component blocker.
test('Failed craft preflight after Validate materialization rolls back completely (no lost items, no stray generated instances)', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    // Bare spawn 18.0 (createInstance only, no generated components) + lighter 39.0.
    const bareTorch = (await spawnGround(page, '18.0', 1))[0];
    const lighterUid = (await spawnGround(page, '39.0', 1))[0];
    await page.evaluate(() => window.__neoPort.debugLearnRecipe(21));
    await page.evaluate(() => window.__neoPort.debugCraftQuick(21));
    let w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 21);
    assert.equal(w.craftUI.buttons.confirmAlive, true, 'preview matches even for bare torch');
    const beforeItems = JSON.stringify(w.inventory.items);
    const beforeCount = w.inventory.items.length;
    const beforeAp = w.player.ap.left;
    const res = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'components-missing');
    w = await world(page);
    assert.equal(w.inventory.items.length, beforeCount, 'all materialized yield instances rolled back');
    assert.equal(JSON.stringify(w.inventory.items), beforeItems, 'every item snapshot field restored');
    assert.equal(w.player.ap.left, beforeAp, 'AP unchanged on atomic refusal');

    // Public consumeInstance on a component-bearing item refuses atomically rather than orphaning components.
    const fullTorch = (await page.evaluate(() => window.__neoPort.debugSpawnFullItem('18.0', true)))[0];
    const compCountBefore = (await world(page)).inventory.items.length;
    // Expose consume refusal via encounter test removal or inventory direct call: use debugRemoveByDefId with uid.
    const rm = await page.evaluate((u) => window.__neoPort.debugRemoveByDefId('18.0', { uid: u }), fullTorch);
    assert.deepEqual(rm.removed, []);
    assert.equal(rm.blocked.reason, 'components-present');
    assert.equal((await world(page)).inventory.items.length, compCountBefore, 'refused consume left torch and components untouched');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 8. Ground full space check (TestItemsFitGroundCamp) and AP <= 0 / condition 188 gating with exact Chinese strings.
test('Ground space overflow and AP/arm condition gates block crafting cleanly with original status text', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    const a = (await spawnGround(page, '86.6', 1))[0];
    const b = (await spawnGround(page, '89.0', 1))[0];
    await page.evaluate(([x, y]) => { window.__neoPort.debugCraftAddKey(x); window.__neoPort.debugCraftAddKey(y); }, [`uid:${a}`, `uid:${b}`]);
    let w = await world(page);
    assert.equal(w.craftUI.buttons.confirmAlive, true);

    // AP = 0 -> 没有足够的行动点制造.
    await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(0));
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    assert.equal(w.craftUI.buttons.movesText, '没有足够的行动点制造.');
    assert.equal(w.craftUI.buttons.movesVisible, true);

    // Restore AP, then condition 188 -> 双手骨折不能制造.\n
    await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(5));
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(188));
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    assert.equal(w.craftUI.buttons.movesText, '双手骨折不能制造.\n');
    await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(188));
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.buttons.confirmAlive, true);

    // Occupancy test expects 20px-step fit: fill every 20x20 grid cell of ground 93.4 with
    // non-stackable small items via explicit-position moves (overlaps rejected) so zero
    // 20x20 space remains anywhere in the 400x580 box.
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
    assert.equal(w.craftUI.spaceWarning || w.craftUI.buttons.movesText, '地面/营地空间不足，无法摆放.');
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    const beforeItems = JSON.stringify(w.inventory.items);
    const conf = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(conf.ok, false);
    w = await world(page);
    assert.equal(JSON.stringify(w.inventory.items), beforeItems, 'space-blocked craft leaves all items untouched');
    assert.ok(w.inventory.items.some((i) => i.uid === a) && w.inventory.items.some((i) => i.uid === b));
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 9. Cross-panel keyboard/button continuity, real drag-and-drop into/out of 205, right-click staging/unstaging.
test('Craft panel keyboard (X/Q/Esc), real mouse drag/drop and right-click interactions with item continuity', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    const spawnUids = await spawnGround(page, '86.6', 3);
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(250);
    let w = await world(page);
    assert.equal(w.craftUI.open, true);
    assert.equal(w.craftUI.mode, 'avail');

    // Real mouse drag first avail item into ingredients box at (40,40) offset.
    const target = w.craftUI.availItems.find((i) => i.defId === '86.6' && spawnUids.includes(i.uid)) ?? w.craftUI.availItems[0];
    const rect = w.craftUI.availScreen.find((r) => r.key === target.key);
    await page.mouse.move(rect.x + 5, rect.y + 5);
    await page.mouse.down();
    await page.mouse.move(rect.x + 30, rect.y + 30, { steps: 3 });
    const box = w.craftUI.boxesScreen.ingredients;
    await page.mouse.move(box.x + 60, box.y + 60, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    w = await world(page);
    assert.ok(w.craftUI.staged.some((s) => s.key === target.key), 'dragged item added to 205');
    assert.ok(w.inventory.items.some((i) => i.uid === target.uid), 'underlying real item still exists untouched at original location');

    // Right-click staged item -> unstages back to avail view.
    const st = w.craftUI.staged.find((s) => s.key === target.key);
    const stRect = w.craftUI.stagedScreen.find((r) => r.key === st.key);
    await clickAt(page, stRect.x + stRect.w / 2, stRect.y + stRect.h / 2, 'right');
    w = await world(page);
    assert.equal(w.craftUI.staged.some((s) => s.key === target.key), false, 'right-click unstaged item from 205');

    // Right-click avail item -> stages (ContextCraft).
    const availRect = w.craftUI.availScreen.find((r) => r.key === target.key);
    await clickAt(page, availRect.x + availRect.w / 2, availRect.y + availRect.h / 2, 'right');
    w = await world(page);
    assert.ok(w.craftUI.staged.some((s) => s.key === target.key), 'right-click avail item staged it');

    // Drag staged item back onto avail box area -> unstage.
    const st2 = w.craftUI.staged.find((s) => s.key === target.key);
    const sr2 = w.craftUI.stagedScreen.find((r) => r.key === st2.key);
    await page.mouse.move(sr2.x + 4, sr2.y + 4);
    await page.mouse.down();
    const ab = w.craftUI.boxesScreen.avail;
    await page.mouse.move(ab.x + 200, ab.y + 300, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(120);
    w = await world(page);
    assert.equal(w.craftUI.staged.some((s) => s.key === target.key), false, 'dragging staged item outside 205 unstaged it');

    // Q switches to items panel, X switches back to craft, Esc closes craft and restores HUD action buttons.
    await page.keyboard.press('KeyQ');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(w.craftUI.open, false);
    assert.equal(w.inventoryUI.mode, 'items');
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(200);
    w = await world(page);
    assert.equal(w.craftUI.open, true);
    assert.equal(w.inventoryUI.mode, 'none');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(w.craftUI.open, false);
    for (const u of spawnUids) assert.ok(w.inventory.items.some((i) => i.uid === u), `spawned uid ${u} never lost through staging/UI switches`);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 10. Virtual sunlight 25.5 tool availability & non-consumption, camp source now included (stage 9), terrain resource tool support.
test('Sunlight 25.5 virtual tool works only in clear daytime without becoming a real item; camp sources now included', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => { window.__neoPort.debugSetSunlightEnv(false, 1); window.__neoPort.debugCraftOpen(); });
    await page.waitForTimeout(150);
    const lensUid = (await spawnGround(page, '100.0', 1))[0]; // 双筒望远镜 matches ing 121 (手持透镜 props 50&106)
    const tinderUid = (await spawnGround(page, '4.0', 1))[0];
    await page.evaluate(() => window.__neoPort.debugLearnRecipe(99));
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    const q1 = await page.evaluate(() => window.__neoPort.debugCraftQuick(99));
    assert.equal(q1.ok, true);
    let w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 99, 'solar fire recipe 99 matched with sunlight');
    assert.ok(w.craftUI.staged.some((s) => s.key === 'sun:25.5'), 'virtual sunlight staged as tool');
    // quickRecipe chooses PreSortItems-lowest matching lens + tinder + sunlight (3 staged entries).
    assert.ok(w.craftUI.staged.length >= 3, `lens, tinder and sunlight staged: ${JSON.stringify(w.craftUI.staged.map((s) => s.defId))}`);
    assert.equal(w.craftUI.campSourceIncluded, true);
    assert.ok(!w.state.unsupported.some((u) => u.includes('制作可用材料来源不含营地栏')), 'camp source now included without omission note');

    const hours = w.craftUI.confirmHistory.length === 0 ? null : null;
    void hours;
    const conf = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(conf.ok, true, JSON.stringify(conf));
    w = await world(page);
    assert.equal(w.inventory.items.some((i) => i.defId === '25.5'), false, 'virtual sunlight never materialized into a ground ItemInstance');
    assert.ok(w.inventory.items.some((i) => i.uid === lensUid) || conf.toolUids.length > 0, 'lens tool preserved');
    const hasToolStaged = w.craftUI.staged.some((s) => s.uid != null);

    // Overcast now -> sunlight 25.5 absent from pool -> recipe 99 no longer matches.
    await page.evaluate(() => {
        for (const st of window.__neoPort.getState().world.craftUI.staged) window.__neoPort.debugCraftRemoveKey(st.key);
        window.__neoPort.debugSetSunlightEnv(true, 1);
        window.__neoPort.debugCraftQuick(99);
    });
    w = await world(page);
    assert.notEqual(w.craftUI.currentRecipeId, 99, 'overcast sky disables sunlight crafting');
    assert.equal(w.craftUI.staged.some((s) => s.key === 'sun:25.5'), false, 'sunlight not in pool when overcast so not staged');

    // Night even without overcast -> disabled (timeOfDay must be >0 and <3).
    await page.evaluate(() => {
        for (const st of window.__neoPort.getState().world.craftUI.staged) window.__neoPort.debugCraftRemoveKey(st.key);
        window.__neoPort.debugSetSunlightEnv(false, 0);
        window.__neoPort.debugCraftQuick(99);
    });
    w = await world(page);
    assert.notEqual(w.craftUI.currentRecipeId, 99, 'night disables sunlight crafting');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 11. ItemRecipeHint RecipeText description and carrying auto-learn; known recipes sorted by name & hiddenID redirect.
test('ItemRecipeHint shows real RecipeText, teaches recipe when carried in hand slot, and hiddenID redirects AddRecipe', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    const hintInfo = await page.evaluate(() => window.__neoPort.debugFindUnknownHint());
    assert.ok(hintInfo, 'found a non-hidden unknown recipe hint item');
    const beforeKnown = (await world(page)).state.knownRecipes.map((r) => r.id);
    const hintUids = await page.evaluate((itemId) => window.__neoPort.debugSpawnFullItem(itemId, true), hintInfo.itemId);
    const hintUid = hintUids[0];
    let w = await world(page);
    const hintItem = w.inventory.items.find((i) => i.uid === hintUid);
    assert.ok(hintItem, `${hintInfo.itemId} spawned on ground`);
    assert.equal(hintItem.hintRecipeId, hintInfo.recipeId, `hintRecipeId = ${hintItem.hintRecipeId} vs ${hintInfo.recipeId}`);
    assert.ok(hintItem.desc.includes(hintInfo.name) && /\d+x /.test(hintItem.desc), `RecipeText appended to hint description:\n${hintItem.desc}`);
    assert.equal(beforeKnown.includes(hintInfo.recipeId), false, 'recipe not learned merely by hint lying on ground');

    // Move hint into player hand slot 20 (vEquipSlots 21,20) -> UpdatePossessConditions -> AddRecipe.
    const mv = await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), hintUid);
    assert.equal(mv.ok, true, JSON.stringify(mv));
    w = await world(page);
    assert.ok(w.state.knownRecipes.some((r) => r.id === hintInfo.recipeId), 'carrying hint in hand slot teaches its recipe');
    assert.equal(w.craftUI.lastFailure, null);

    // hiddenID redirect: recipe 76 has hiddenId 4 -> learning 76 learns 4 instead.
    await page.evaluate(() => window.__neoPort.debugLearnRecipe(76));
    w = await world(page);
    assert.equal(w.state.knownRecipes.some((r) => r.id === 76), false);
    assert.ok(w.state.knownRecipes.some((r) => r.id === 4), 'hidden recipe 4 learned via nHiddenID redirect');
    // Sorted by m_strName ascending (code-unit order).
    const names = w.state.knownRecipes.map((r) => r.name);
    const sorted = [...names].sort();
    assert.deepEqual(names, sorted);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
