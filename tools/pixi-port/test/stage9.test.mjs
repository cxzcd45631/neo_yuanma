import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const parityDir = fileURLToPath(new URL('../../pixi/parity/', import.meta.url));
const reference = JSON.parse(readFileSync(`${parityDir}reference.json`, 'utf8'));
const campsSamples = JSON.parse(readFileSync(`${parityDir}camps.json`, 'utf8'));
const survivalSamples = JSON.parse(readFileSync(`${parityDir}survival.json`, 'utf8'));
const dynamicSamples = JSON.parse(readFileSync(`${parityDir}dynamic.json`, 'utf8'));
const longrunSamples = JSON.parse(readFileSync(`${parityDir}longrun.json`, 'utf8'));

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

function assertCloseArray(actual, expected, tol, label) {
    assert.equal(actual.length, expected.length, `${label} length`);
    for (let i = 0; i < expected.length; i++) {
        const err = Math.abs(actual[i] - expected[i]);
        assert.ok(err <= tol, `${label}[${i}] actual=${actual[i]} expected=${expected[i]} err=${err}`);
    }
}

function assertCloseMatrix(actual, expected, tol, label) {
    assert.equal(actual.length, expected.length, `${label} rows`);
    for (let i = 0; i < expected.length; i++) {
        const cols = Array.isArray(expected[i]) ? expected[i].length : 0;
        for (let j = 0; j < cols; j++) {
            const err = Math.abs(actual[i][j] - expected[i][j]);
            assert.ok(err <= tol, `${label}[${i}][${j}] actual=${actual[i][j]} expected=${expected[i][j]} err=${err}`);
        }
    }
}

async function rightClickTake(page, itemEntry) {
    await clickAt(page, itemEntry.hitX + itemEntry.hitW / 2, itemEntry.hitY + itemEntry.hitH / 2, 'right');
    const cur = await world(page);
    const cm = cur.inventoryUI.contextMenu;
    assert.equal(cm.visible, true, 'context menu visible');
    const btn = cm.buttons.find((b) => b.key === 'take');
    assert.ok(btn, 'context menu has take button');
    await clickAt(page, btn.x + btn.w / 2, btn.y + btn.h / 2);
}

// 1. camps.json parity: 7 default camp tables produce exact subtype sequences, and 5 gear stacking deltas exact.
test('Camp reference samples: camps.json 7 tables and ItemCamp stacking gear deltas exact', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const out = await page.evaluate((samples) => ({
        rows: window.__neoPort.scavengeProbes.runCampReferenceSamples(samples),
        kit: window.__neoPort.scavengeProbes.runCampKitRemoveCheck(['14.0', '2.1', '2.1', '15.0']),
    }), campsSamples);
    assert.equal(out.rows.length, 7);
    for (const r of out.rows) {
        assert.deepEqual(r.ids, r.expectedIds, `table ${r.table} generated camp types`);
        for (let i = 0; i < r.changes.length; i++) {
            assertCloseArray(r.changes[i], r.expectedChanges[i], 1e-12, `table ${r.table} change ${i}`);
        }
    }
    assert.equal(out.kit.equal, true, `kit add/remove symmetric, maxErr=${out.kit.maxErr}`);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 2. Time/degradation/sleep parity: decay 5 items, survival 9 rows, dynamic 100 rows, longrun 100 rows.
test('Sleep/time reference samples: decay, survival, dynamic 100 turns and longrun 100 hours match original', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, { skills: ['91.1'] });
    const before = await world(page);
    const t = await page.evaluate(() => window.__neoPort.scavengeProbes.runSleepAndTimeSamples());
    assert.deepEqual(t.limits, survivalSamples.limits);
    for (const [k, v] of Object.entries(t.decay)) {
        assert.ok(Math.abs(v - reference[k]) < 1e-12, `${k} ${v} vs ${reference[k]}`);
    }
    assertCloseMatrix(t.history.map((r) => r.slice(0, 4)), survivalSamples.history.map((r) => r.slice(0, 4)), 1e-7, 'survival');
    assertCloseMatrix(t.dynamic, dynamicSamples.series, 1e-7, 'dynamic');
    assertCloseMatrix(t.longrun, longrunSamples.series, 1e-7, 'longrun');

    // Probe restores live world state completely.
    const after = await world(page);
    assert.deepEqual(after.date, before.date, 'probe restores date');
    assert.equal(after.player.sleepDebt, before.player.sleepDebt, 'probe restores sleepDebt');
    assert.equal(after.player.asleep, false);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 3. Camp UI layout, GUIValues positions, bar visibility rules and panel mutual exclusion (R / btnCamp / X).
test('Camp panel opens via R/btnCamp with GUIValues layout, stat bar visibility and mutual exclusion', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, { skills: ['91.1'] }); // 91.1 grants condition 53 精通医学
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(250);
    let w = await world(page);
    assert.equal(w.inventoryUI.mode, 'camp');
    assert.ok(w.camp.active, 'active camp socketed after opening camp panel');
    assert.equal(w.state.activeConditionIds.includes(394), true, 'HasCondition(394) camp condition active');
    const cui = w.inventoryUI.campUI;
    assert.equal(w.inventoryUI.groundBox.x, 65);
    assert.equal(w.inventoryUI.groundBox.y, 39);
    assert.equal(cui.campBox.x, 487);
    assert.equal(cui.campBox.y, 102);
    assert.ok(cui.campBox.w > 0 && cui.campBox.h > 0);
    assert.equal(cui.availBox.x, 1225);
    assert.equal(cui.availBox.y, 102);
    assert.equal(cui.campSlotRect.x, 487);
    assert.equal(cui.campSlotRect.y, 36);
    const barKeys = cui.bars.map((b) => b.key);
    assert.ok(barKeys.includes('shelter') && barKeys.includes('sleepQuality'));
    assert.ok(barKeys.includes('healRate'), 'condition 53 shows heal rate bar');
    assert.ok(!barKeys.includes('concealment') && !barKeys.includes('alertness'), 'concealment/alertness bars hidden without 122/207');
    assert.equal(w.buttons.wait.visible, false, 'btnWait killed in inventory camp mode');
    assert.equal(w.buttons.camp.on, true, 'btnCamp on in camp panel');
    assert.equal(w.buttons.rest.visible, w.camp.bRestHint);
    assert.equal(w.buttons.sleep.visible, w.camp.bSleepHint);

    // X from camp switches to craft panel; R from craft switches to camp; Esc closes camp.
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(w.inventoryUI.mode, 'none');
    assert.equal(w.craftUI.open, true);
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(w.craftUI.open, false);
    assert.equal(w.inventoryUI.mode, 'camp');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
    assert.equal((await world(page)).inventoryUI.mode, 'none');

    // btnCamp HUD click toggles camp open/close.
    const campBtn = w.buttons.camp;
    await clickAt(page, campBtn.x + campBtn.width / 2, campBtn.y + campBtn.height / 2);
    assert.equal((await world(page)).inventoryUI.mode, 'camp');
    const campBtn2 = (await world(page)).buttons.camp;
    await clickAt(page, campBtn2.x + campBtn2.width / 2, campBtn2.y + campBtn2.height / 2);
    assert.equal((await world(page)).inventoryUI.mode, 'none');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 4. Camp discovery cap, switching camps by clicking 209 icon, item ground<->camp transfers and context menu Empty/Craft.
test('Camp discovery, active camp switching, item transfers with possess conditions and context actions', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCampOpen());
    await page.waitForTimeout(150);
    let w = await world(page);
    const initialActive = w.camp.active.uid;
    assert.equal(w.camp.tileCampUids.length, 1); // default plain camp 517 -> single 12.1

    // Discover additional camp types via real camp-reward path up to hex nCampItems.
    const d1 = await page.evaluate(() => window.__neoPort.debugCampDiscover('12.3'));
    const d2 = await page.evaluate(() => window.__neoPort.debugCampDiscover('12.4'));
    assert.equal(d1.added, true);
    assert.equal(d2.added, true);
    w = await world(page);
    assert.equal(w.camp.active.uid, initialActive, 'discovering camps does not switch active camp');
    assert.ok(w.camp.availCampUids.includes(d1.uid) && w.camp.availCampUids.includes(d2.uid));
    assert.equal(w.camp.tileCampUids.length, 3);

    // Click available camp icon in 209 list -> switches active camp and marks IsCampTile.
    const availItem = w.inventoryUI.items.find((i) => w.camp.availCampUids.includes(i.uid));
    assert.ok(availItem, 'available camp icon rendered');
    await clickAt(page, availItem.hitX + availItem.hitW / 2, availItem.hitY + availItem.hitH / 2);
    w = await world(page);
    assert.notEqual(w.camp.active.uid, initialActive, 'clicking available camp switches active camp');
    assert.equal(w.camp.currentHexMarked, true, 'SetCamp sets IsCampTile on current hex');
    await assertInvariants(page);

    // Ground possess conditions vs camp possess conditions: sleeping bag on ground gives 107, tarp on ground does NOT give 108.
    const bagUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('14.0', 1))).placed[0];
    const tarpUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('15.0', 1))).placed[0];
    await page.evaluate(() => window.__neoPort.debugCampUpdate());
    w = await world(page);
    assert.ok(w.state.activeConditionIds.includes(107), 'sleeping bag 14.0 on ground slot 200 gives condition 107');
    assert.ok(!w.state.activeConditionIds.includes(108), 'tarp 15.0 on ground does not give 108 (only 208=108)');

    const activeUid = w.camp.active.uid;
    const wetBefore = w.camp.active.stats.wetTempAdjust;
    const sleepQBefore = w.camp.active.stats.sleepQuality;
    // Move bag first -> +0.1 sleepQuality (cond 107).
    assert.ok((await page.evaluate(([u, c]) => window.__neoPort.debugMoveItemToContainer(u, c, { auto: true }), [bagUid, activeUid])).ok);
    w = await world(page);
    assert.ok(Math.abs(w.camp.active.stats.sleepQuality - (sleepQBefore + 0.1)) < 1e-12, 'bag increments camp sleepQuality by 0.1');
    // Move tarp -> additional +0.03 fSleepQuality (cond 108) and -7 WetTempAdjustMod.
    assert.ok((await page.evaluate(([u, c]) => window.__neoPort.debugMoveItemToContainer(u, c, { auto: true }), [tarpUid, activeUid])).ok);
    await page.evaluate(() => window.__neoPort.debugCampUpdate());
    w = await world(page);
    assert.ok(w.state.activeConditionIds.includes(108), 'tarp inside active camp gives 108 to player');
    assert.ok(Math.abs(w.camp.active.stats.sleepQuality - (sleepQBefore + 0.13)) < 1e-12, 'bag+tarp increment camp sleepQuality by 0.13');
    assert.ok(Math.abs(w.camp.active.stats.wetTempAdjust - (wetBefore - 7)) < 1e-12, 'tarp increments camp WetTempAdjustMod by -7');
    assert.ok(w.camp.active && w.inventory.items.find((i) => i.uid === bagUid).location.containerUid === activeUid, 'bag uid preserved inside camp');

    // Context Take on bag in active camp moves it back to ground and removes its camp possess 107 contribution (still 107? no other bag on ground -> removed).
    await page.waitForTimeout(200);
    w = await world(page);
    const bagEntry = w.inventoryUI.items.find((i) => i.uid === bagUid);
    assert.ok(bagEntry, 'bag icon rendered in camp box');
    await rightClickTake(page, bagEntry);
    w = await world(page);
    const bagAfter = w.inventory.items.find((i) => i.uid === bagUid);
    assert.equal(bagAfter.location.containerUid, w.inventoryUI.groundBox.containerUid, 'context Take from camp moves bag to ground');
    assert.ok(w.state.activeConditionIds.includes(107), 'bag back on ground gives 200=107 on ground');
    assert.ok(w.state.activeConditionIds.includes(108), 'tarp still in camp gives 108');

    // Context Empty on ground container with contents moves children to ground safely.
    const pouchUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('5.1', 1))).placed[0]; // 5.1 accepts format 3 (4.2); 5.0 does not
    const ragUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('4.2', 1))).placed[0];
    const mIn = await page.evaluate(([u, c]) => window.__neoPort.debugMoveItemToContainer(u, c, { auto: true }), [ragUid, pouchUid]);
    assert.equal(mIn.ok, true, 'rag inside pouch');
    await page.waitForFunction(uid => window.__neoPort.getState().world.inventoryUI.items.some(i => i.uid === uid), pouchUid);
    w = await world(page);
    const pouchEntry = w.inventoryUI.items.find((i) => i.uid === pouchUid);
    assert.ok(pouchEntry);
    await clickAt(page, pouchEntry.hitX + pouchEntry.hitW / 2, pouchEntry.hitY + pouchEntry.hitH / 2, 'right');
    w = await world(page);
    const emptyBtn = w.inventoryUI.contextMenu.buttons.find((b) => b.key === 'empty');
    assert.ok(emptyBtn, 'Empty button shown for non-empty ground container');
    await clickAt(page, emptyBtn.x + emptyBtn.w / 2, emptyBtn.y + emptyBtn.h / 2);
    w = await world(page);
    assert.equal(w.inventory.items.find((i) => i.uid === ragUid).location.containerUid, w.inventoryUI.groundBox.containerUid, 'rag moved to ground by ContextEmpty');
    assert.equal(w.inventory.items.find((i) => i.uid === pouchUid).contents.length, 0);

    // Camp context Craft opens craft panel and stages item reference without losing it.
    const craftMatUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('86.6', 1))).placed[0];
    await page.waitForTimeout(200);
    w = await world(page);
    const matEntry = w.inventoryUI.items.find((i) => i.uid === craftMatUid);
    assert.ok(matEntry);
    await clickAt(page, matEntry.hitX + matEntry.hitW / 2, matEntry.hitY + matEntry.hitH / 2, 'right');
    w = await world(page);
    const craftBtn = w.inventoryUI.contextMenu.buttons.find((b) => b.key === 'craft');
    assert.ok(craftBtn, 'Craft context button shown for craftable item');
    await clickAt(page, craftBtn.x + craftBtn.w / 2, craftBtn.y + craftBtn.h / 2);
    w = await world(page);
    assert.equal(w.craftUI.open, true, 'ContextCraft opens craft panel');
    assert.ok(w.craftUI.staged.some((s) => s.uid === craftMatUid), 'material staged by original uid reference');
    assert.ok(w.inventory.items.some((i) => i.uid === craftMatUid), 'material instance still exists, not duplicated/lost');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 5. Camp nCampItems cap, camp materials in crafting, ground->camp yield overflow and double-full space block.
test('Camp nCampItems cap, camp material crafting, yield camp overflow and ground+camp full space gate', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCampOpen());
    await page.waitForTimeout(150);
    let w = await world(page);

    // Fill camp sites to nCampItems (5 on plain) and verify limit.
    for (const id of ['12.3', '12.4', '12.1', '12.3']) await page.evaluate((d) => window.__neoPort.debugCampDiscover(d), id);
    w = await world(page);
    assert.equal(w.camp.tileCampUids.length, 5);
    const extra = await page.evaluate(() => window.__neoPort.debugCampDiscover('12.3'));
    assert.equal(extra.added, false, 'nCampItems cap rejects 6th camp');
    assert.equal(extra.after, 5);
    await assertInvariants(page);

    // Use reference-backed recipe 39 (86.2 + 100.1 -> 100.4 stackLimit=1, no tools):
    // non-stackable yield cannot merge into any pre-existing stack on ground/camp.
    const campMat = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('100.1', 1))).placed[0];
    const groundMat = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('86.2', 1))).placed[0];
    const activeUid = w.camp.active.uid;
    assert.ok((await page.evaluate(([u, c]) => window.__neoPort.debugMoveItemToContainer(u, c, { auto: true }), [campMat, activeUid])).ok);
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    await page.waitForTimeout(120);
    const st1 = await page.evaluate((u) => window.__neoPort.debugCraftAddKey(`uid:${u}`), campMat);
    assert.equal(st1.ok, true, 'camp-contained material 100.1 can be staged into 205');
    assert.equal((await page.evaluate((u) => window.__neoPort.debugCraftAddKey(`uid:${u}`), groundMat)).ok, true);
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 39, 'recipe 39 matched with material inside camp');
    assert.equal(w.craftUI.campSourceIncluded, true);
    assert.equal(w.craftUI.buttons.confirmAlive, true);

    // Fill ground direct box with 100.4-sized dummy instances until another 100.4 cannot fit
    // (stackLimit=1 so no stacking), deleting only the failed loose dummy probe.
    const fillUntilYieldNoSpace = (containerGetterExpr) => page.evaluate((expr) => {
        const fn = new Function('w', 'api', `return (${expr});`);
        const api = window.__neoPort;
        for (let i = 0; i < 2000; i++) {
            const w = api.getState().world;
            const targetUid = fn(w, api);
            const dummy = api.debugCreateItemForTest('100.4', 1)[0];
            const r = api.debugMoveItemToContainer(dummy, targetUid, { auto: true });
            if (!r || !r.ok) {
                api.debugConsumeInstance(dummy);
                return { placedCount: i, lastOk: false };
            }
        }
        return { placedCount: 2000, lastOk: true };
    }, containerGetterExpr);
    const fillGroundUntilYieldBlocked = () => fillUntilYieldNoSpace("(() => { const hk = `${w.player.hex.x},${w.player.hex.y}`; return w.inventory.ground[hk].containerUid; })()");
    const fillCampUntilYieldBlocked = () => fillUntilYieldNoSpace("w.camp.active.uid");

    // Ground full but camp has room -> no space warning; yield overflows into active camp container.
    await fillGroundUntilYieldBlocked();
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 39, 'recipe 39 still matched with ground full');
    assert.equal(w.craftUI.spaceWarning, '', 'space warning absent because active camp has room');
    const conf = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(conf.ok, true, JSON.stringify(conf));
    w = await world(page);
    assert.ok(!w.inventory.items.some((i) => i.uid === campMat), 'camp material 100.1 consumed');
    assert.ok(!w.inventory.items.some((i) => i.uid === groundMat), 'ground material 86.2 consumed');
    const scopeOut = w.inventory.items.find((i) => i.uid === conf.outputUids[0]);
    assert.ok(scopeOut && scopeOut.defId === '100.4', '100.4 output instance exists');
    assert.equal(scopeOut.location.containerUid, activeUid, '100.4 placed inside active camp when ground full (slot 208 fallback)');
    assert.ok(Math.abs(w.player.ap.left - (5 - 0.01)) < 1e-9, `recipe 39 AP 5 - 0.01 = ${w.player.ap.left}`);
    await assertInvariants(page);

    // Fill camp container too -> both direct boxes full; stage materials via carried hand slots 20/21.
    await page.evaluate(() => window.__neoPort.debugCampOpen());
    await page.waitForTimeout(150);
    await fillCampUntilYieldBlocked();
    await page.evaluate(() => window.__neoPort.debugCampClose());
    await page.evaluate(() => window.__neoPort.debugCraftOpen());
    const m1 = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('86.2', 1)))[0];
    const m2 = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('100.1', 1)))[0];
    assert.ok((await page.evaluate(([u, s]) => window.__neoPort.debugMoveItemToSlot(u, s), [m1, 20])).ok);
    assert.ok((await page.evaluate(([u, s]) => window.__neoPort.debugMoveItemToSlot(u, s), [m2, 21])).ok);
    assert.ok((await page.evaluate((u) => window.__neoPort.debugCraftAddKey(`uid:${u}`), m1)).ok);
    assert.ok((await page.evaluate((u) => window.__neoPort.debugCraftAddKey(`uid:${u}`), m2)).ok);
    await page.evaluate(() => window.__neoPort.debugCraftRefresh());
    w = await world(page);
    assert.equal(w.craftUI.currentRecipeId, 39);
    assert.equal(w.craftUI.spaceWarning, '地面/营地空间不足，无法摆放.');
    assert.equal(w.craftUI.buttons.movesText, '地面/营地空间不足，无法摆放.');
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    const beforeItems = JSON.stringify(w.inventory.items);
    const blockedConf = await page.evaluate(() => window.__neoPort.debugCraftConfirm());
    assert.equal(blockedConf.ok, false);
    assert.equal(JSON.stringify((await world(page)).inventory.items), beforeItems, 'space-blocked craft atomic');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 6. Camp removal by encounter remove-treasure branch: active camp removed, contents preserved, empty tile list refilled from default table.
test('Camp removal via remove-treasure ItemCamp branch refills empty camp list and keeps contents safe', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCampOpen());
    await page.waitForTimeout(150);
    let w = await world(page);
    const oldUid = w.camp.active.uid;
    const oldDef = w.camp.active.desc ? w.inventory.items.find((i) => i.uid === oldUid).defId : '12.1';
    // Place an item inside camp to verify contents survive camp removal.
    const bagUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('14.0', 1))).placed[0];
    await page.evaluate(([u, c]) => window.__neoPort.debugMoveItemToContainer(u, c, { auto: true }), [bagUid, oldUid]);
    assert.equal(w.camp.tileCampUids.length, 1);

    const ok = await page.evaluate((d) => window.__neoPort.debugCampRemoveByDef(d), oldDef);
    assert.equal(ok, true, 'camp removed by defId');
    w = await world(page);
    assert.ok(!w.inventory.items.some((i) => i.uid === oldUid), 'removed camp instance no longer exists');
    assert.equal(w.camp.tileCampUids.length >= 1, true, 'empty m_vCampItems refilled from default camp table');
    assert.ok(!w.camp.tileCampUids.includes(oldUid));
    assert.ok(w.camp.active, 'active camp refreshed after removal');
    const bagAfter = w.inventory.items.find((i) => i.uid === bagUid);
    assert.ok(bagAfter, 'item inside removed camp preserved (never deleted with camp)');
    assert.notEqual(bagAfter.location.kind, undefined);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 7. Sleep model: map first click opens camp, wake chance 0 while very tired & sq=1, exact fatigue curve, wake restores AP and removes 18/143.
test('Sleep model follows Creature.Asleep setter and EndTurn sleep branch fatigue arithmetic', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    const date0 = (await world(page)).date;

    const first = await page.evaluate(() => window.__neoPort.debugPlayerSleep(false));
    assert.equal(first.openedCamp, true, 'first sleep click on map opens camp without sleeping');
    let w = await world(page);
    assert.equal(w.player.asleep, false);
    assert.equal(w.inventoryUI.mode, 'camp');
    assert.deepEqual(w.date, date0);

    await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ sleepDebt: 20, foodDebt: 0, waterDebt: 0 }));
    // Set manual sleepQuality=1 AFTER camp panel opened (camp condition 394 already socketed).
    await page.evaluate(() => window.__neoPort.debugSetSleepQuality(1));
    const sleeping = await page.evaluate(() => window.__neoPort.debugSetAsleepForTest(true));
    assert.equal(sleeping, true);
    w = await world(page);
    assert.ok(Math.abs(w.player.sleepQuality - 1) < 1e-12, `sleepQuality is 1 before sleep hours, got ${w.player.sleepQuality}`);
    assert.ok(w.state.activeConditionIds.includes(18), 'asleep adds condition 18');
    assert.ok(w.state.activeConditionIds.includes(143), 'KnockDown adds condition 143 while asleep');

    // With sleepDebt 20 (> 15) and sleepQuality = 1 wake chance is 0 -> fails wake and advances 1 hour.
    let prevDebt = 20;
    for (let h = 1; h <= 2; h++) {
        const step = await page.evaluate(() => window.__neoPort.debugStepAutoTurnWithRolls([0.999]));
        assert.equal(step.advanced, true);
        assert.equal(step.asleep, true, `still asleep after failed wake roll hour ${h}`);
        assert.equal(step.hoursSlept, h, `hoursSlept accumulates to ${h}`);
        if (h === 1) assert.ok(Math.abs(step.sleepQualityUsed - 1) < 1e-9, `hour 1 sleepQuality is 1: ${step.sleepQualityUsed}`);
        const expectedDebt = prevDebt * (7 - h * step.sleepQualityUsed) / 7;
        assert.ok(Math.abs(step.sleepDebt - expectedDebt) < 1e-12, `sleepDebt ${step.sleepDebt} expected ${expectedDebt}`);
        assert.ok(Math.abs(step.foodDebt - h * 0.5) < 1e-9, `sleeping halves food consumption rate (0.5/h): ${step.foodDebt}`);
        assert.ok(Math.abs(step.ap - 0) < 1e-9, `sleeping fMovesPerTurnModifier -100 drops movesLeft < -50 -> resets to 0 (Creature.EndTurn line 1116): ${step.ap}`);
        prevDebt = expectedDebt;
    }

    // Force near-full rest debt to 2 so wake chance > 1, next roll succeeds -> wakes, restores AP and removes 18 & 143.
    await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ sleepDebt: 2 }));
    const woke = await page.evaluate(() => window.__neoPort.debugStepAutoTurnWithRolls([0.5]));
    assert.equal(woke.asleep, false, 'successful wake roll sets asleep=false');
    assert.equal(woke.advanced, false, 'waking tick in DMRUNNING does not advance an extra hour');
    w = await world(page);
    assert.ok(!w.state.activeConditionIds.includes(18), 'condition 18 removed on wake');
    // Original DMRUNNING auto-wake tick (PlayState.as:408) returns to map without EndTurn(0);
    // EndTurn's 143 removal (line 1140) runs on the next EndTurn / UpdatePlayer.
    await page.evaluate(() => window.__neoPort.debugProbeEndTurnWithWeather(0, 90, false));
    w = await world(page);
    assert.ok(!w.state.activeConditionIds.includes(143), 'condition 143 cleared on subsequent EndTurn(0)');
    assert.ok(Math.abs(w.player.ap.left - w.player.ap.total) < 1e-9, `AP restored to full on wake: ${w.player.ap.left}/${w.player.ap.total}`);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 8. Resting model: 185 condition effects, pointer threshold change stops Resting, endTurn stops Resting without date advance, death blocks.
test('Resting model condition 185, threshold-change stop and death safety boundary', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});

    // First rest click on map opens camp panel without resting.
    const mapBtn = (await world(page)).buttons.rest;
    assert.equal(mapBtn.visible, true, 'btnRest visible on map when injured');
    await clickAt(page, mapBtn.x + mapBtn.width / 2, mapBtn.y + mapBtn.height / 2);
    let w = await world(page);
    assert.equal(w.inventoryUI.mode, 'camp');
    assert.equal(w.player.resting, false);

    // Clean wound fields and use comfortable 90F weather so no pointer threshold changes during the hour.
    for (const wid of [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116]) {
        await page.evaluate((id) => window.__neoPort.debugSetWoundFieldsForTest(id, { cut: 0, blunt: 0, bleed: 0, infection: 0, pain: 0, staunched: true }), wid);
    }
    await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ sleepDebt: 10, foodDebt: 5, waterDebt: 5, coreTemp: 98.6, blood: 1, immune: 1, pain: 1 }));
    // Enable resting via setter -> condition 185 added (heal mod +0.025, consumption -25%).
    await page.evaluate(() => window.__neoPort.debugSetRestingForTest(true));
    w = await world(page);
    assert.equal(w.player.resting, true);
    assert.ok(w.state.activeConditionIds.includes(185), 'Resting=true adds condition 185');
    const step = await page.evaluate(() => window.__neoPort.debugProbeEndTurnWithWeather(1, 90, false));
    assert.equal(step.resting, true, `rest continues across hour when no pointer threshold changes: ${JSON.stringify(step)}`);
    assert.ok(Math.abs(step.sleepDebt - 11) < 1e-9, 'resting (awake) adds +1 sleepDebt per hour');

    // Pointer core temperature threshold change stops resting and removes 185.
    await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ coreTemp: 88 }));
    w = await world(page);
    assert.equal(w.player.resting, false, 'UpdateStatus pointer change stops Resting');
    assert.ok(!w.state.activeConditionIds.includes(185), 'condition 185 removed when Resting stops');

    // Resting via playerRest(inCampPanel=true) auto-runs and stops cleanly (or on unimplemented encounter block).
    await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ coreTemp: 98.6, blood: 0.85 }));
    const r = await page.evaluate(() => window.__neoPort.debugPlayerRest(true));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(r.hoursAdvanced >= 1, `rest advanced hours: ${r.hoursAdvanced}`);
    w = await world(page);
    assert.equal(w.player.resting, false, 'auto rest loop returned with resting stopped');
    await assertInvariants(page);

    // Fatal condition blocks sleep/rest without mutating sleep debt or items.
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(194));
    const beforeDebt = (await world(page)).player.sleepDebt;
    const sDead = await page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
    assert.equal(sDead.ok, false);
    assert.equal(sDead.reason, 'dead');
    assert.equal((await world(page)).player.sleepDebt, beforeDebt);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 9. Fire TimeDegrade over real EndDMTurn: durability 1 -> 0.6 after 1h, burns out to table 89 items and loses 200=25 campfire condition.
test('Campfire ground TimeDegrade in EndDMTurn reduces durability and burns out into degrade treasure safely', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    const fireUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('97.0', 1))).placed[0];
    let w = await world(page);
    assert.ok(w.state.activeConditionIds.includes(25), 'lit campfire 97.0 on ground grants condition 25');

    // Real endTurn -> EndDMTurn -> visible hex TimeDegrade (0.4/h).
    await page.evaluate(() => window.__neoPort.clickWorldButton('wait'));
    w = await world(page);
    const f1 = w.inventory.items.find((i) => i.uid === fireUid);
    if (!w.blocked) {
        assert.ok(f1, 'fire still present after 1h');
        assert.ok(Math.abs(f1.durability - 0.6) < 1e-9, `97.0 durability after 1h = 0.6, got ${f1.durability}`);
    }

    // Burn remaining ~1.6h until fire burns out (max 6 turns, stop early on world block).
    for (let i = 0; i < 6; i++) {
        const cur = await world(page);
        if (cur.blocked || !cur.inventory.items.some((it) => it.uid === fireUid)) break;
        await page.evaluate(() => window.__neoPort.clickWorldButton('wait'));
    }
    w = await world(page);
    if (!w.blocked) {
        assert.ok(!w.inventory.items.some((it) => it.uid === fireUid), 'burned-out campfire original instance replaced');
        assert.ok(!w.state.activeConditionIds.includes(25), 'condition 25 removed once burning campfire gone');
        // Table 89 yields small fire 97.1 and/or ash 87.0 on ground (or camp overflow) — never orphans.
        assert.ok(w.inventory.items.some((it) => it.defId === '97.1' || it.defId === '87.0'), 'table 89 replacement items present');
    }
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 10. Cross-hex state continuity: camp items persist per hex, active camp updates on AlignPlayerToHex, marker persists, right-click toggles marker.
test('Camp state continuity across hex moves and right-click camp marker toggle', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, {});
    await page.evaluate(() => window.__neoPort.debugCampOpen());
    await page.waitForTimeout(150);
    let w = await world(page);
    const hexA = { ...w.player.hex };
    const campAUid = w.camp.active.uid;
    const bagUid = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('14.0', 1))).placed[0];
    await page.evaluate(([u, c]) => window.__neoPort.debugMoveItemToContainer(u, c, { auto: true }), [bagUid, campAUid]);

    // Mark current hex via right-click on map? Close panel first then right-click on player hex center.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
    // Putting an item into active camp sets IsCampTile via ItemCamp.IncrementStackingStats (line 123).
    w = await world(page);
    assert.equal(w.camp.currentHexMarked, true, 'adding item to active camp marks IsCampTile');
    const toggledOff = await page.evaluate(([x, y]) => window.__neoPort.debugCampToggleMarkerAt(x, y), [hexA.x, hexA.y]);
    assert.equal(toggledOff, false, 'ToggleCampIcon flips existing marker off');
    const marked = await page.evaluate(([x, y]) => window.__neoPort.debugCampToggleMarkerAt(x, y), [hexA.x, hexA.y]);
    assert.equal(marked, true, 'second toggle flips marker back on');

    // Find adjacent passable hex within AP away from HUD strips and click via screenX/screenY.
    w = await world(page);
    const pickSafeAdj = (pool, target) => pool.find((t) => t.passable && t.cost <= 5 && (!target || (t.col === target.x && t.row === target.row)) && t.screenX + 50 > 80 && t.screenX + 50 < 1250 && t.screenY + 38 > 50 && t.screenY + 38 < 600);
    const adj = pickSafeAdj(w.ring1, null);
    assert.ok(adj, 'adjacent hex available');
    await clickAt(page, adj.screenX + 50, adj.screenY + 38);
    w = await world(page);
    assert.ok(w.player.hex.x !== hexA.x || w.player.hex.y !== hexA.y, `moved to adjacent hex: ${JSON.stringify(w.player.hex)}`);
    const campBUid = w.camp.active.uid;
    assert.notEqual(campBUid, campAUid, 'AlignPlayerToHex updates active camp to new hex');
    assert.ok(w.camp.tileCampUids.includes(campBUid), 'active camp belongs to current hex camp list');
    assert.equal(w.inventory.items.find((i) => i.uid === bagUid).location.containerUid, campAUid, 'bag stays inside camp A container on hex A');

    // Move back to hex A -> camp A active again (GetCamp remembered) and bag still inside.
    w = await world(page);
    const back = w.ring1.find((t) => t.col === hexA.x && t.row === hexA.y);
    assert.ok(back, 'hex A in ring1');
    await clickAt(page, back.screenX + 50, back.screenY + 38);
    w = await world(page);
    assert.deepEqual(w.player.hex, hexA, 'returned to hex A');
    assert.equal(w.camp.active.uid, campAUid, 'camp A still active on return');
    assert.equal(w.inventory.items.find((i) => i.uid === bagUid).location.containerUid, campAUid);
    assert.equal(w.camp.currentHexMarked, true, 'camp marker persists on hex A');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
