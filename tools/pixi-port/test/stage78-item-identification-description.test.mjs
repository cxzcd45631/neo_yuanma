import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { clickWorldButton } from './r3-helpers.mjs';

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

const SHOP1 = { x: 57, y: 194 };
const shopKey = (s) => `${s.x},${s.y}`;

async function clickAt(page, x, y) {
    await page.mouse.click(x, y);
}

async function seedRandom(page, seed) {
    await page.evaluate((s) => {
        let stateValue = s >>> 0;
        Math.random = () => {
            stateValue = (Math.imul(stateValue, 1664525) + 1013904223) >>> 0;
            return stateValue / 4294967296;
        };
    }, seed);
}

async function clickBoxItem(page, scope, id) {
    const current = await state(page);
    const boxes = scope === 'newGame' ? current.newGame.boxes : current.encounter.boxes;
    const item = Object.values(boxes).flatMap((box) => box.items).find((it) => it.id === id);
    assert.ok(item, `item ${id} not found in ${scope}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function confirmEncounter(page, expected) {
    const current = await state(page);
    const b = current.encounter.button;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    if (expected === 'world') await waitPhase(page, 'world');
    else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected, { timeout: 6000 });
    return state(page);
}

async function gotoNewGame(page, skills = []) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    let current = await state(page);
    const play = current.menu.buttons.find((b) => b.key === 'play');
    await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
    await waitPhase(page, 'newgame');
    for (const id of skills) await clickBoxItem(page, 'newGame', id);
    current = await state(page);
    let confirm = current.newGame.buttons.confirm;
    await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    current = await state(page);
    if (current.phase === 'newgame') {
        confirm = current.newGame.buttons.confirm;
        await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    }
    await waitPhase(page, 'encounter');
    return state(page);
}

async function openWorldWithSkills(page, skills, seed = 2026) {
    await gotoNewGame(page, skills);
    await clickBoxItem(page, 'encounter', '90.1');
    await confirmEncounter(page, 12);
    await confirmEncounter(page, 2117);
    await confirmEncounter(page, 2115);
    await seedRandom(page, seed);
    await confirmEncounter(page, 'world');
    return (await state(page)).world;
}

async function world(page) {
    return (await state(page)).world;
}

async function assertInvariants(page) {
    const errs = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    assert.deepEqual(errs, [], `inventory invariants broken: ${errs.join('; ')}`);
}

function invItem(w, uid) {
    return w.inventory.items.find((i) => i.uid === uid);
}

function hitCenter(item) {
    return { x: item.hitX + item.hitW / 2, y: item.hitY + item.hitH / 2 };
}

function center(rect) {
    return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

async function dragMouse(page, from, to, opts = {}) {
    if (opts.shift) await page.keyboard.down('Shift');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.waitForTimeout(70);
    await page.mouse.up();
    if (opts.shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(220);
}

async function openItemsPanel(page) {
    await clickWorldButton(page, 'items');
    await page.waitForFunction(() => window.__neoPort.getState().world?.inventoryUI?.mode === 'items', null, { timeout: 15000 });
    await page.waitForTimeout(350);
    return world(page);
}

async function spawnGround(page, defId, count = 1) {
    const res = await page.evaluate(([id, n]) => window.__neoPort.debugSpawnGroundItem(id, n), [defId, count]);
    assert.ok(res && res.placed.length === count, `spawn ${count}x ${defId}: ${JSON.stringify(res)}`);
    return res.placed;
}

async function hoverItem(page, uid) {
    let w = await world(page);
    let meta = w.inventoryUI.items.find((i) => i.uid === uid);
    assert.ok(meta, `item ${uid} rendered in inventory panel`);
    await page.mouse.move(hitCenter(meta).x, hitCenter(meta).y);
    await page.waitForTimeout(180);
    w = await world(page);
    return { w, meta: w.inventoryUI.items.find((i) => i.uid === uid) ?? meta };
}

async function price(page, uid, options) {
    return page.evaluate(([u, o]) => window.__neoPort.debugBarterPrice(u, o), [uid, options]);
}

async function clearGround(page) {
    const w = await world(page);
    const hexKey = `${w.player.hex.x},${w.player.hex.y}`;
    const preExisting = (w.inventory.ground[hexKey]?.items ?? []).map((i) => i.uid);
    if (preExisting.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await world(page)).inventory.ground['5,5'].containerUid;
    for (const uid of preExisting) {
        const moved = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(moved.ok, true, JSON.stringify(moved));
    }
}

function freeGroundSpot(ui) {
    const gb = ui.groundBox;
    const occupied = ui.items.filter((i) => i.source === 'ground' && i.uid !== ui.hoverItem);
    for (let y = gb.y; y + 20 <= gb.y + gb.h; y += 20) {
        for (let x = gb.x; x + 20 <= gb.x + gb.w; x += 20) {
            if (!occupied.some((o) => x < o.x + o.w && x + 20 > o.x && y < o.y + o.h && y + 20 > o.y)) return { x, y };
        }
    }
    return null;
}

async function teleportToShop(page, shop) {
    assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }), [shop.x, shop.y]), true);
    const restock = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
    assert.equal(restock.ok, true, restock.reason);
    return world(page);
}

// 1. Unknown items, medical skill identification success/failure, price change,
// stack propagation and refresh of rendered metadata.
test('stage 78 unknown items, skill identify success/failure and price change', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        let w = await openWorldWithSkills(page, ['91.1'], 781);
        assert.ok(w.state.activeConditionIds.includes(53), 'medical skill grants condition 53');
        assert.equal(w.state.activeConditionIds.includes(87), false);
        assert.equal(w.state.activeConditionIds.includes(393), false);

        const pill = (await spawnGround(page, '55.4', 1))[0];
        const rifle = (await spawnGround(page, '60.1', 1))[0];
        const mushroom = (await spawnGround(page, '101.5', 1))[0];
        w = await world(page);
        assert.deepEqual([invItem(w, pill).desc, invItem(w, pill).identified], ['白色药片', false]);
        assert.deepEqual([invItem(w, rifle).desc, invItem(w, rifle).identified], ['狩猎步枪', false]);
        assert.deepEqual([invItem(w, mushroom).desc, invItem(w, mushroom).identified], ['蘑菇', false]);
        assert.equal(await price(page, pill), 0.25);
        assert.equal(await price(page, rifle), 500);
        assert.equal(await price(page, mushroom), 0.25);

        w = await openItemsPanel(page);
        let ui = w.inventoryUI;
        assert.equal(ui.items.find((i) => i.uid === pill).desc, '白色药片');
        assert.equal(ui.items.find((i) => i.uid === rifle).desc, '狩猎步枪');
        assert.equal(ui.items.find((i) => i.uid === mushroom).desc, '蘑菇');

        // Medical skill 53 satisfies 55.4 nCondID=53: Description() identifies and updates price 0.25 -> 50.
        let h = await hoverItem(page, pill);
        w = h.w;
        assert.equal(w.inventoryUI.tooltip.visible, true);
        assert.ok(w.inventoryUI.tooltip.text.includes('阿莫西林(抗生素)'), w.inventoryUI.tooltip.text);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $50.00'), w.inventoryUI.tooltip.text);
        assert.equal(invItem(w, pill).identified, true);
        assert.equal(invItem(w, pill).desc, '阿莫西林(抗生素)');
        assert.equal(await price(page, pill), 50);
        await page.waitForTimeout(180);
        w = await world(page);
        assert.equal(w.inventoryUI.items.find((i) => i.uid === pill).desc, '阿莫西林(抗生素)', 'rendered metadata refreshes to alt description');

        // Missing shooting skill 87: 60.1 remains unknown (identification failure) and price stays base.
        h = await hoverItem(page, rifle);
        w = h.w;
        assert.ok(w.inventoryUI.tooltip.text.includes('狩猎步枪'), w.inventoryUI.tooltip.text);
        assert.equal(w.inventoryUI.tooltip.text.includes('Cathcart'), false);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $500.00'), w.inventoryUI.tooltip.text);
        assert.equal(invItem(w, rifle).identified, false);
        assert.equal(invItem(w, rifle).desc, '狩猎步枪');
        assert.equal(await price(page, rifle), 500);

        // Missing botany skill 393: 101.5 remains unknown and base price 0.25.
        h = await hoverItem(page, mushroom);
        w = h.w;
        assert.ok(w.inventoryUI.tooltip.text.includes('蘑菇'), w.inventoryUI.tooltip.text);
        assert.equal(w.inventoryUI.tooltip.text.includes('agaricus'), false);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $0.25'), w.inventoryUI.tooltip.text);
        assert.equal(invItem(w, mushroom).identified, false);
        assert.equal(invItem(w, mushroom).desc, '蘑菇');
        assert.equal(await price(page, mushroom), 0.25);

        // Stack member identification propagates through Identified setter; leader price covers both units.
        const stackUids = await spawnGround(page, '55.4', 2);
        const merge = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [stackUids[1], stackUids[0]]);
        assert.equal(merge.ok, true, JSON.stringify(merge));
        const group = await page.evaluate((u) => window.__neoPort.debugStackGroup(u), stackUids[0]);
        assert.equal(group.count, 2);
        await page.waitForTimeout(200);
        h = await hoverItem(page, group.leaderUid);
        w = h.w;
        assert.ok(w.inventoryUI.tooltip.text.includes('阿莫西林(抗生素)'), w.inventoryUI.tooltip.text);
        for (const uid of group.uids) {
            assert.equal(invItem(w, uid).identified, true, `stack uid ${uid} identified`);
            assert.equal(invItem(w, uid).desc, '阿莫西林(抗生素)');
        }
        assert.equal(await price(page, group.leaderUid), 100);

        await assertInvariants(page);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

// 2. Multiple skill conditions identify their matching items; missing medical skill
// leaves 55.4 unknown.
test('stage 78 botany, electrician and shooting skills identify matching items', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        let w = await openWorldWithSkills(page, ['91.0', '91.12', '91.14', '91.16'], 782);
        await clearGround(page);
        for (const cid of [425, 393, 216, 87]) assert.ok(w.state.activeConditionIds.includes(cid), `condition ${cid} active`);
        assert.equal(w.state.activeConditionIds.includes(53), false);

        const cases = [
            { uid: (await spawnGround(page, '101.5', 1))[0], base: '蘑菇', alt: 'mushrooms (agaricus bisporus, edible)', basePrice: 0.25, altPrice: 3.5 },
            { uid: (await spawnGround(page, '33.0', 1))[0], base: '电池', alt: 'military micro cell', basePrice: 0.5, altPrice: 3 },
            { uid: (await spawnGround(page, '60.1', 1))[0], base: '狩猎步枪', alt: 'Cathcart North "Buckmaster" .308 hunting rifle', basePrice: 500, altPrice: 500 },
        ];
        const medical = (await spawnGround(page, '55.4', 1))[0];
        w = await openItemsPanel(page);

        for (const entry of cases) {
            assert.equal(invItem(w, entry.uid).identified, false);
            assert.equal(invItem(w, entry.uid).desc, entry.base);
            assert.ok(Math.abs(await price(page, entry.uid) - entry.basePrice) < 1e-12);
            const h = await hoverItem(page, entry.uid);
            w = h.w;
            assert.equal(invItem(w, entry.uid).identified, true, `${entry.uid} identified`);
            assert.equal(invItem(w, entry.uid).desc, entry.alt);
            assert.ok(w.inventoryUI.tooltip.text.includes(entry.alt), w.inventoryUI.tooltip.text);
            assert.ok(w.inventoryUI.tooltip.text.includes(`价值: $${entry.altPrice.toFixed(2)}`), w.inventoryUI.tooltip.text);
            assert.ok(Math.abs(await price(page, entry.uid) - entry.altPrice) < 1e-12);
        }

        const h = await hoverItem(page, medical);
        w = h.w;
        assert.equal(invItem(w, medical).identified, false);
        assert.equal(invItem(w, medical).desc, '白色药片');
        assert.ok(w.inventoryUI.tooltip.text.includes('白色药片'), w.inventoryUI.tooltip.text);
        assert.equal(w.inventoryUI.tooltip.text.includes('阿莫西林'), false);
        assert.equal(await price(page, medical), 0.25);

        await assertInvariants(page);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

// 3. Equip condition 28 identifies 89.1 on description; removing the condition keeps
// the identified state; missing skill still fails to identify 55.4 stack.
test('stage 78 equip condition 28 identifies tracking bracelet and persists after unequip', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldWithSkills(page, [], 783);
        await clearGround(page);
        const bracelet = (await spawnGround(page, '89.1', 1))[0];
        const pills = await spawnGround(page, '55.4', 2);
        const merge = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [pills[1], pills[0]]);
        assert.equal(merge.ok, true, JSON.stringify(merge));
        const group = await page.evaluate((u) => window.__neoPort.debugStackGroup(u), pills[0]);
        assert.equal(group.count, 2);

        let w = await openItemsPanel(page);
        assert.equal(w.state.activeConditionIds.includes(28), false);
        assert.equal(invItem(w, bracelet).identified, false);
        assert.equal(invItem(w, bracelet).desc, '底特律大都市追踪手环');
        assert.equal(await price(page, bracelet), 500);

        // No medical skill: 55.4 remains unknown even when Description() runs.
        let h = await hoverItem(page, group.leaderUid);
        w = h.w;
        assert.equal(invItem(w, group.leaderUid).identified, false);
        assert.ok(w.inventoryUI.tooltip.text.includes('白色药片'), w.inventoryUI.tooltip.text);
        assert.equal(w.inventoryUI.tooltip.text.includes('阿莫西林'), false);
        assert.equal(await price(page, group.leaderUid), 0.5);

        // Real drag equip 89.1 to left wrist slot 5 adds condition 28.
        let meta = w.inventoryUI.items.find((i) => i.uid === bracelet);
        const slot5 = w.inventoryUI.slotHits.find((s) => s.slotIndex === 5);
        assert.ok(slot5, 'left wrist slot hit');
        await dragMouse(page, hitCenter(meta), center(slot5));
        w = await world(page);
        assert.ok(w.state.activeConditionIds.includes(28), 'equipping 89.1 adds condition 28');
        assert.equal(invItem(w, bracelet).location.slotIndex, 5);
        assert.equal(invItem(w, bracelet).identified, false, 'equip alone does not call Description()');
        assert.equal(await price(page, bracelet), 500);

        // Description() now sees condition 28 and identifies 89.1; price changes 500 -> 3000.
        h = await hoverItem(page, bracelet);
        w = h.w;
        assert.equal(invItem(w, bracelet).identified, true);
        assert.equal(invItem(w, bracelet).desc, 'Detroit Megacity tracking bracelet');
        assert.ok(w.inventoryUI.tooltip.text.includes('Detroit Megacity tracking bracelet'), w.inventoryUI.tooltip.text);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $3000.00'), w.inventoryUI.tooltip.text);
        assert.equal(await price(page, bracelet), 3000);

        // Real drag unequip to an empty ground cell removes condition 28 but keeps identified state.
        meta = w.inventoryUI.items.find((i) => i.uid === bracelet);
        const spot = freeGroundSpot(w.inventoryUI);
        assert.ok(spot, 'free ground cell for unequip');
        const grab = { x: hitCenter(meta).x - meta.x, y: hitCenter(meta).y - meta.y };
        await dragMouse(page, hitCenter(meta), { x: spot.x + grab.x, y: spot.y + grab.y });
        w = await world(page);
        assert.equal(invItem(w, bracelet).location.kind, 'container');
        assert.equal(w.state.activeConditionIds.includes(28), false, 'unequip removes condition 28');
        assert.equal(invItem(w, bracelet).identified, true, 'identified state persists after condition removal');
        assert.equal(invItem(w, bracelet).desc, 'Detroit Megacity tracking bracelet');
        assert.equal(await price(page, bracelet), 3000);

        h = await hoverItem(page, bracelet);
        w = h.w;
        assert.ok(w.inventoryUI.tooltip.text.includes('Detroit Megacity tracking bracelet'), w.inventoryUI.tooltip.text);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $3000.00'), w.inventoryUI.tooltip.text);
        assert.ok(Math.abs(await price(page, group.leaderUid) - 0.5) < 1e-12, 'unknown stack remains base price');

        await assertInvariants(page);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

// 4. UI description/trade/save use the same identified state; refresh, repeated load
// and corrupted identification/description saves are validated.
test('stage 78 trade, save fields, page refresh, repeated load and save validation', { timeout: 180000 }, async () => {
    const first = await newPage(env);
    const second = await newPage(env);
    try {
        const page = first.page;
        await openWorldWithSkills(page, ['91.1'], 784);
        await teleportToShop(page, SHOP1);
        const pill = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('55.4', 1)))[0];
        const mvPill = await page.evaluate(([u]) => window.__neoPort.debugMoveItemToSlot(u, 20), [pill]);
        assert.equal(mvPill.ok, true, JSON.stringify(mvPill));
        const rifle = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1', 1)))[0];
        const mvRifle = await page.evaluate(([u]) => window.__neoPort.debugMoveItemToSlot(u, 21), [rifle]);
        assert.equal(mvRifle.ok, true, JSON.stringify(mvRifle));

        let w = await openItemsPanel(page);
        assert.equal(w.texts.money, '$0.00');
        let h = await hoverItem(page, pill);
        w = h.w;
        assert.ok(w.inventoryUI.tooltip.text.includes('阿莫西林(抗生素)'), w.inventoryUI.tooltip.text);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $50.00'), w.inventoryUI.tooltip.text);
        assert.equal(invItem(w, pill).identified, true);
        assert.equal(invItem(w, pill).desc, '阿莫西林(抗生素)');
        assert.equal(await price(page, pill), 50);

        // Real drag sells the identified pill at alt price 50 (base would be 0.25).
        let meta = w.inventoryUI.items.find((i) => i.uid === pill);
        const spot = freeGroundSpot(w.inventoryUI);
        assert.ok(spot, 'free shop ground cell');
        const grab = { x: hitCenter(meta).x - meta.x, y: hitCenter(meta).y - meta.y };
        await dragMouse(page, hitCenter(meta), { x: spot.x + grab.x, y: spot.y + grab.y });
        w = await world(page);
        assert.equal(w.texts.money, '$50.00', 'sale price uses identified alt value');
        assert.equal(invItem(w, pill).location.hexKey, shopKey(SHOP1));
        assert.equal(invItem(w, pill).identified, true);
        assert.equal(invItem(w, pill).desc, '阿莫西林(抗生素)');
        assert.equal(invItem(w, rifle).identified, false);
        assert.equal(invItem(w, rifle).desc, '狩猎步枪');

        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const parsed = JSON.parse(raw).objSG.snapshot;
        assert.equal(parsed.money, 50);
        const pillRaw = parsed.inv.items.find(([u]) => u === pill)[1];
        assert.equal(pillRaw.identified, true);
        assert.equal(pillRaw.desc, '阿莫西林(抗生素)');
        const rifleRaw = parsed.inv.items.find(([u]) => u === rifle)[1];
        assert.equal(rifleRaw.identified, false);
        assert.equal(rifleRaw.desc, '狩猎步枪');

        // Second page loads the save; description, price and condition all restore.
        await openWorldWithSkills(second.page, [], 785);
        const loaded = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        w = await world(second.page);
        assert.equal(w.texts.money, '$50.00');
        assert.ok(w.state.activeConditionIds.includes(53), 'loaded medical skill condition active');
        assert.equal(invItem(w, pill).identified, true);
        assert.equal(invItem(w, pill).desc, '阿莫西林(抗生素)');
        assert.equal(invItem(w, rifle).identified, false);
        assert.equal(invItem(w, rifle).desc, '狩猎步枪');
        assert.equal(await price(second.page, pill), 50);

        w = await openItemsPanel(second.page);
        h = await hoverItem(second.page, pill);
        w = h.w;
        assert.ok(w.inventoryUI.tooltip.text.includes('阿莫西林(抗生素)'), w.inventoryUI.tooltip.text);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $50.00'), w.inventoryUI.tooltip.text);
        h = await hoverItem(second.page, rifle);
        w = h.w;
        assert.ok(w.inventoryUI.tooltip.text.includes('狩猎步枪'), w.inventoryUI.tooltip.text);
        assert.equal(w.inventoryUI.tooltip.text.includes('Cathcart'), false);
        assert.ok(w.inventoryUI.tooltip.text.includes('价值: $500.00'), w.inventoryUI.tooltip.text);

        // Real drag buys the identified pill back at price 50.
        meta = w.inventoryUI.items.find((i) => i.uid === pill);
        const slot20 = w.inventoryUI.slotHits.find((s) => s.slotIndex === 20);
        assert.ok(slot20);
        await dragMouse(second.page, hitCenter(meta), center(slot20));
        w = await world(second.page);
        assert.equal(w.texts.money, '$0.00', 'buy price uses identified alt value');
        assert.equal(invItem(w, pill).location.slotIndex, 20);
        assert.equal(invItem(w, pill).identified, true);
        assert.equal(invItem(w, pill).desc, '阿莫西林(抗生素)');

        // Resave the bought-back state, then repeated load and page refresh + load
        // keep the same item state, description and price.
        const resaved = await second.page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(resaved.record.status, 'committed', resaved.record.reason);
        const resavedPill = JSON.parse(resaved.save.raw).objSG.snapshot.inv.items.find(([u]) => u === pill)[1];
        assert.equal(resavedPill.identified, true);
        assert.equal(resavedPill.desc, '阿莫西林(抗生素)');
        const again = await second.page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(again.record.status, 'committed', again.record.reason);
        w = await world(second.page);
        assert.equal(invItem(w, pill).identified, true);
        assert.equal(invItem(w, pill).desc, '阿莫西林(抗生素)');
        assert.equal(invItem(w, rifle).identified, false);
        assert.equal(invItem(w, rifle).desc, '狩猎步枪');
        assert.equal(await price(second.page, pill), 50);

        await second.page.reload();
        w = await openWorldWithSkills(second.page, [], 786);
        const reloaded = await second.page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(reloaded.record.status, 'committed', reloaded.record.reason);
        w = await world(second.page);
        assert.equal(invItem(w, pill).identified, true);
        assert.equal(invItem(w, pill).desc, '阿莫西林(抗生素)');
        assert.equal(invItem(w, rifle).identified, false);
        assert.equal(invItem(w, rifle).desc, '狩猎步枪');
        assert.equal(await price(second.page, pill), 50);
        w = await openItemsPanel(second.page);
        h = await hoverItem(second.page, pill);
        assert.ok(h.w.inventoryUI.tooltip.text.includes('阿莫西林(抗生素)'), h.w.inventoryUI.tooltip.text);
        assert.ok(h.w.inventoryUI.tooltip.text.includes('价值: $50.00'), h.w.inventoryUI.tooltip.text);

        // Corrupted identified/desc combinations are refused atomically.
        const beforeCorrupt = await state(second.page);
        const mutate = (fn) => {
            const copy = JSON.parse(raw);
            fn(copy.objSG.snapshot.inv.items);
            return JSON.stringify(copy);
        };
        const badDesc = mutate((items) => {
            const it = items.find(([u]) => u === pill)[1];
            it.identified = true;
            it.desc = '白色药片';
        });
        const refusedDesc = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), badDesc);
        assert.equal(refusedDesc.record.status, 'refused');
        assert.equal(refusedDesc.record.applied, false);
        assert.match(refusedDesc.record.reason, /物品描述与识别状态不一致/);
        const badType = mutate((items) => {
            const it = items.find(([u]) => u === pill)[1];
            it.identified = 'true';
        });
        const refusedType = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), badType);
        assert.equal(refusedType.record.status, 'refused');
        assert.equal(refusedType.record.applied, false);
        assert.match(refusedType.record.reason, /识别状态非法/);
        const badString = mutate((items) => {
            const it = items.find(([u]) => u === rifle)[1];
            it.desc = 123;
        });
        const refusedString = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), badString);
        assert.equal(refusedString.record.status, 'refused');
        assert.equal(refusedString.record.applied, false);
        assert.match(refusedString.record.reason, /物品描述非法/);
        const badAlt = mutate((items) => {
            const it = items.find(([u]) => u === rifle)[1];
            it.identified = false;
            it.desc = 'Cathcart North "Buckmaster" .308 hunting rifle';
        });
        const refusedAlt = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), badAlt);
        assert.equal(refusedAlt.record.status, 'refused');
        assert.equal(refusedAlt.record.applied, false);
        assert.match(refusedAlt.record.reason, /物品描述与识别状态不一致/);
        const afterCorrupt = await state(second.page);
        assert.deepEqual(afterCorrupt.world.inventory.items.map((i) => [i.uid, i.identified, i.desc, i.location]),
            beforeCorrupt.world.inventory.items.map((i) => [i.uid, i.identified, i.desc, i.location]));
        assert.equal(afterCorrupt.world.texts.money, beforeCorrupt.world.texts.money);

        await assertInvariants(second.page);
        assert.deepEqual(first.pageErrors, []);
        assert.deepEqual(second.pageErrors, []);
    } finally {
        await first.context.close();
        await second.context.close();
    }
});
