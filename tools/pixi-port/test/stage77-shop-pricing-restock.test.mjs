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

const SHOP1 = { x: 57, y: 194 };
const SHOP2 = { x: 58, y: 192 };
const shopKey = (s) => `${s.x},${s.y}`;

async function world(page) {
    return (await state(page)).world;
}

async function assertInvariants(page) {
    const errs = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    assert.deepEqual(errs, [], `inventory invariants broken: ${errs.join('; ')}`);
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
    if (opts.beforeUp) await opts.beforeUp();
    await page.waitForTimeout(70);
    await page.mouse.up();
    if (opts.shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(200);
}

async function openItemsPanel(page) {
    await clickWorldButton(page, 'items');
    await page.waitForFunction(() => window.__neoPort.getState().world?.inventoryUI?.mode === 'items', null, { timeout: 5000 });
    await page.waitForTimeout(350);
    return world(page);
}

async function teleportToShop(page, shop) {
    assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }), [shop.x, shop.y]), true);
    const restock = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
    assert.equal(restock.ok, true, restock.reason);
    const w = await world(page);
    assert.equal(w.player.hex.x, shop.x);
    assert.equal(w.player.hex.y, shop.y);
    return w;
}

async function spawnGround(page, defId, count = 1) {
    const res = await page.evaluate(([id, n]) => window.__neoPort.debugSpawnGroundItem(id, n), [defId, count]);
    assert.ok(res && res.placed.length === count, `spawn ${count}x ${defId}: ${JSON.stringify(res)}`);
    return res.placed;
}

async function createCarriedStack(page, defId, count, slotIndex) {
    const uids = await page.evaluate(([id, n]) => window.__neoPort.debugCreateItemForTest(id, n), [defId, count]);
    assert.equal(uids.length, count);
    for (const uid of uids) {
        const mv = await page.evaluate(([u, s]) => window.__neoPort.debugMoveItemToSlot(u, s), [uid, slotIndex]);
        assert.equal(mv.ok, true, `move ${uid} to slot ${slotIndex}: ${JSON.stringify(mv)}`);
    }
    const info = await page.evaluate((u) => window.__neoPort.debugStackGroup(u), uids[0]);
    assert.equal(info.count, count, `slot ${slotIndex} holds ${count}x ${defId} stack`);
    return { uids, leaderUid: info.leaderUid, info };
}

// 1. ItemInstance.GetTotalValue parity: durability, identified alt value,
// recursive container contents, stack leader m_vStack and tooltip value display.
test('stage 77 GetTotalValue parity: durability, identified alt value, container contents, stack and tooltip', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldSeeded(env, page, 801);

    // 89.1 bracelet: base 500, alt 3000 when identified, descAlt non-empty.
    const braceletUid = (await spawnGround(page, '89.1', 1))[0];
    assert.equal(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), braceletUid), 500);
    assert.equal(await page.evaluate(([u, d]) => window.__neoPort.debugSetItemDurabilityForTest(u, d), [braceletUid, 0.5]), true);
    assert.equal(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), braceletUid), 250);
    assert.equal(await page.evaluate(([u, v]) => window.__neoPort.debugSetItemIdentifiedForTest(u, v), [braceletUid, true]), true);
    assert.equal(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), braceletUid), 1500);
    assert.equal(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u, false), braceletUid), 1500, 'GetTotalValue(false) base only');
    assert.equal(await page.evaluate(([u, v]) => window.__neoPort.debugSetItemIdentifiedForTest(u, v), [braceletUid, false]), true);
    assert.equal(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u, false), braceletUid), 250);

    // Container 27.0 base 0.5 with identified 89.1 dur 0.5 (1500) + unidentified 89.1 (500).
    const boxUid = (await spawnGround(page, '27.0', 1))[0];
    const childBracelet = (await spawnGround(page, '89.1', 1))[0];
    const childBracelet2 = (await spawnGround(page, '89.1', 1))[0];
    await page.evaluate(([u]) => window.__neoPort.debugSetItemDurabilityForTest(u, 0.5), [childBracelet]);
    await page.evaluate(([u]) => window.__neoPort.debugSetItemIdentifiedForTest(u, true), [childBracelet]);
    for (const child of [childBracelet, childBracelet2]) {
        const mv = await page.evaluate(([c, b]) => window.__neoPort.debugMoveItemToContainer(c, b, { auto: true }), [child, boxUid]);
        assert.equal(mv.ok, true, `move ${child} into box: ${JSON.stringify(mv)}`);
    }
    let w = await world(page);
    const boxInst = w.inventory.items.find((i) => i.uid === boxUid);
    assert.equal(boxInst.contents.length, 2, 'box contains two child units');
    assert.ok(Math.abs(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), boxUid) - 2000.5) < 1e-9,
        'container total = 0.5 + 1500 + 500');
    assert.equal(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u, false), boxUid), 0.5, 'container base only');

    // Stack of 3x 86.1 (0.01 each): leader GetTotalValue includes m_vStack members.
    const twigUids = await spawnGround(page, '86.1', 3);
    for (const u of twigUids.slice(1)) {
        const merged = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [u, twigUids[0]]);
        assert.equal(merged.ok, true, `merge ${u} into stack: ${JSON.stringify(merged)}`);
    }
    const group = await page.evaluate((u) => window.__neoPort.debugStackGroup(u), twigUids[0]);
    assert.equal(group.count, 3);
    const leaderUid = group.leaderUid;
    assert.ok(Math.abs(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), leaderUid) - 0.03) < 1e-12,
        'stack leader GetTotalValue = 3 * 0.01');
    assert.ok(Math.abs(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u, { count: 1 }), leaderUid) - 0.01) < 1e-12,
        'single selected stack unit price');
    assert.ok(Math.abs(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u, { wholeStack: true }), leaderUid) - 0.03) < 1e-12,
        'whole stack price');

    // Tooltip uses GetTotalValue (durability + identified alt value).
    w = await openItemsPanel(page);
    const ui = w.inventoryUI;
    const meta = ui.items.find((i) => i.uid === braceletUid);
    assert.ok(meta, 'bracelet visible in real inventory panel');
    await page.mouse.move(meta.hitX + meta.hitW / 2, meta.hitY + meta.hitH / 2);
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(w.inventoryUI.tooltip.visible, true);
    assert.match(w.inventoryUI.tooltip.text, /价值: \$250\.00/);
    assert.match(w.inventoryUI.tooltip.text, /耐久: 50\.0%/);

    // NaN durability normalizes to 1 in GetTotalValue (AS3 mutates fDurability = 1).
    await page.evaluate(([u]) => window.__neoPort.debugSetItemDurabilityForTest(u, NaN), [braceletUid]);
    const normalized = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), braceletUid);
    assert.equal(normalized, 500);
    w = await world(page);
    assert.equal(w.inventory.items.find((i) => i.uid === braceletUid).durability, 1, 'NaN durability normalized to 1');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 2. Real inventory panel whole-stack sell/buy, partial API buy, mode 2 buy-only
// and stack stock purchased into a carried container.
test('stage 77 real inventory panel: whole-stack shop sell/buy, partial stack, mode 2 and shop stock stack', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldSeeded(env, page, 802);
    await teleportToShop(page, SHOP1);

    const stack = await createCarriedStack(page, '86.1', 3, 20);
    assert.equal((await world(page)).texts.money, '$0.00');
    let w = await openItemsPanel(page);
    let ui = w.inventoryUI;
    const stackMeta = ui.items.find((i) => i.uid === stack.leaderUid);
    assert.ok(stackMeta, 'slot 20 stack rendered in inventory panel');
    const grab = { x: hitCenter(stackMeta).x - stackMeta.x, y: hitCenter(stackMeta).y - stackMeta.y };
    const gb = ui.groundBox;
    const drop = { x: gb.x + 100 + grab.x, y: gb.y + 520 + grab.y };
    await dragMouse(page, hitCenter(stackMeta), drop);
    w = await world(page);
    assert.equal(w.texts.money, '$0.03', 'selling whole 3x86.1 stack pays 0.03');
    for (const u of stack.uids) {
        const it = w.inventory.items.find((i) => i.uid === u);
        assert.equal(it.location.kind, 'container');
        assert.equal(it.location.hexKey, shopKey(SHOP1));
    }
    let groundGroup = await page.evaluate((u) => window.__neoPort.debugStackGroup(u), stack.leaderUid);
    assert.equal(groundGroup.count, 3, 'sold stack remains grouped on shop ground');
    assert.ok(w.groundByHex[shopKey(SHOP1)].some((i) => i.uid === stack.leaderUid));

    // Partial purchase (count=1) moves exactly one unit and charges one unit price.
    await page.evaluate(() => window.__neoPort.debugSetMoney(1));
    const singleBuy = await page.evaluate((u) => window.__neoPort.debugBarterBuy(u, { type: 'slot', slotIndex: 20 }, { count: 1 }), stack.leaderUid);
    assert.equal(singleBuy.ok, true, singleBuy.message);
    assert.ok(Math.abs(singleBuy.price - 0.01) < 1e-12, `single unit price 0.01, got ${singleBuy.price}`);
    assert.equal(singleBuy.count, 1);
    w = await world(page);
    assert.equal(w.texts.money, '$0.99');
    assert.equal(w.inventory.items.find((i) => i.uid === singleBuy.uids[0]).location.slotIndex, 20);
    const remaining = stack.uids.filter((u) => u !== singleBuy.uids[0]);
    for (const u of remaining) assert.equal(w.inventory.items.find((i) => i.uid === u).location.hexKey, shopKey(SHOP1));

    // Buy remaining 2-unit stack via real drag back to slot 20: price 0.02.
    await page.waitForTimeout(250);
    w = await world(page);
    ui = w.inventoryUI;
    const groundLeader = await page.evaluate((u) => window.__neoPort.debugStackGroup(u).leaderUid, remaining[0]);
    const groundMeta = ui.items.find((i) => i.uid === groundLeader);
    assert.ok(groundMeta, 'remaining ground stack rendered');
    const slot20 = ui.slotHits.find((s) => s.slotIndex === 20);
    assert.ok(slot20);
    await dragMouse(page, hitCenter(groundMeta), center(slot20));
    w = await world(page);
    assert.equal(w.texts.money, '$0.97', 'buying remaining 2 units charges 0.02');
    const finalGroup = await page.evaluate((u) => window.__neoPort.debugStackGroup(u), stack.leaderUid);
    assert.equal(finalGroup.count, 3, 'all 3 units stacked back in slot 20');
    for (const u of stack.uids) {
        const it = w.inventory.items.find((i) => i.uid === u);
        assert.equal(it.location.kind, 'slot');
        assert.equal(it.location.slotIndex, 20);
    }
    assert.equal((w.groundByHex[shopKey(SHOP1)] ?? []).some((i) => stack.uids.includes(i.uid)), false);

    // Shop stock stack 2x86.1 (0.01 each) bought as whole stack into a carried box.
    const boxUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('27.0', 1)))[0];
    const boxMv = await page.evaluate(([u]) => window.__neoPort.debugMoveItemToSlot(u, 21), [boxUid]);
    assert.equal(boxMv.ok, true, JSON.stringify(boxMv));
    const stockStackUids = await spawnGround(page, '86.1', 2);
    const mergeStock = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [stockStackUids[1], stockStackUids[0]]);
    assert.equal(mergeStock.ok, true, JSON.stringify(mergeStock));
    await page.evaluate(() => window.__neoPort.debugSetMoney(1));
    const buyStock = await page.evaluate(([u, box]) => window.__neoPort.debugBarterBuy(u, {
        type: 'container', containerUid: box, auto: true,
    }, { wholeStack: true }), [stockStackUids[0], boxUid]);
    assert.equal(buyStock.ok, true, buyStock.message);
    assert.ok(Math.abs(buyStock.price - 0.02) < 1e-12, `whole 2x86.1 price 0.02, got ${buyStock.price}`);
    w = await world(page);
    assert.equal(w.texts.money, '$0.98');
    const boxAfter = w.inventory.items.find((i) => i.uid === boxUid);
    assert.ok(stockStackUids.every((u) => boxAfter.contents.includes(u)), 'both 86.1 units inside box');
    assert.ok(Math.abs(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), boxUid) - 0.52) < 1e-12,
        'box 0.5 + 2x86.1 0.02 = 0.52');
    await assertInvariants(page);

    // Mode 2 (BARTER_SELL): shop refuses selling whole stack but still sells stock.
    await teleportToShop(page, SHOP2);
    assert.equal(await page.evaluate(() => window.__neoPort.debugBarterMode()), 2);
    const moneyBeforeMode2 = (await world(page)).texts.money;
    const refused = await page.evaluate((u) => window.__neoPort.debugBarterSell(u, undefined, { wholeStack: true }), stack.leaderUid);
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, 'shop-not-buying');
    w = await world(page);
    assert.equal(w.texts.money, moneyBeforeMode2, 'refused mode 2 sale keeps money');
    assert.equal(w.inventory.items.find((i) => i.uid === stack.leaderUid).location.slotIndex, 20, 'mode 2 keeps carried stack');
    const stock2 = await spawnGround(page, '86.1', 2);
    const merge2 = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [stock2[1], stock2[0]]);
    assert.equal(merge2.ok, true, JSON.stringify(merge2));
    await page.evaluate(() => window.__neoPort.debugSetMoney(1));
    const buyMode2 = await page.evaluate(([u, box]) => window.__neoPort.debugBarterBuy(u, {
        type: 'container', containerUid: box, auto: true,
    }, { wholeStack: true }), [stock2[0], boxUid]);
    assert.equal(buyMode2.ok, true, buyMode2.message);
    assert.ok(Math.abs(buyMode2.price - 0.02) < 1e-12);
    w = await world(page);
    assert.equal(w.texts.money, '$0.98');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

// 3. Container contents/durability/identified transaction price and save/load fields.
test('stage 77 shop transactions and save fields: container contents value, durability, identified state', { timeout: 120000 }, async () => {
    const first = await newPage(env);
    const second = await newPage(env);
    try {
        const { page, pageErrors } = first;
        await openWorldSeeded(env, page, 803);
        await teleportToShop(page, SHOP1);
        const boxUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('27.0', 1)))[0];
        const mvBox = await page.evaluate(([u]) => window.__neoPort.debugMoveItemToSlot(u, 20), [boxUid]);
        assert.equal(mvBox.ok, true, JSON.stringify(mvBox));
        const braceletUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('89.1', 1)))[0];
        const bracelet2Uid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('89.1', 1)))[0];
        for (const child of [braceletUid, bracelet2Uid]) {
            const mv = await page.evaluate(([c, b]) => window.__neoPort.debugMoveItemToContainer(c, b, { auto: true }), [child, boxUid]);
            assert.equal(mv.ok, true, JSON.stringify(mv));
        }
        await page.evaluate(([u]) => window.__neoPort.debugSetItemDurabilityForTest(u, 0.5), [braceletUid]);
        await page.evaluate(([u]) => window.__neoPort.debugSetItemIdentifiedForTest(u, true), [braceletUid]);
        const fullPrice = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), boxUid);
        assert.ok(Math.abs(fullPrice - 2000.5) < 1e-9, `box 0.5 + bracelet 1500 + bracelet 500 = ${fullPrice}`);

        const sell = await page.evaluate((u) => window.__neoPort.debugBarterSell(u), boxUid);
        assert.equal(sell.ok, true, sell.message);
        assert.ok(Math.abs(sell.price - 2000.5) < 1e-9, `sale includes contents value ${sell.price}`);
        let w = await world(page);
        assert.equal(w.texts.money, '$2000.50');
        assert.equal(w.inventory.items.find((i) => i.uid === boxUid).location.hexKey, shopKey(SHOP1));
        assert.equal(w.inventory.items.find((i) => i.uid === braceletUid).parentUid, boxUid, 'sold container keeps child parent');
        assert.equal(w.inventory.items.find((i) => i.uid === bracelet2Uid).parentUid, boxUid);
        assert.equal(w.inventory.items.find((i) => i.uid === braceletUid).identified, true);
        assert.equal(w.inventory.items.find((i) => i.uid === braceletUid).durability, 0.5);

        // Durability change lowers container value: 0.25 + 1500 + 500 = 2000.25.
        await page.evaluate(([u]) => window.__neoPort.debugSetItemDurabilityForTest(u, 0.5), [boxUid]);
        const reducedPrice = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), boxUid);
        assert.ok(Math.abs(reducedPrice - 2000.25) < 1e-9, `reduced price ${reducedPrice}`);
        await page.evaluate(() => window.__neoPort.debugSetMoney(3000));
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const parsed = JSON.parse(raw).objSG.snapshot;
        assert.equal(parsed.money, 3000);
        const boxRaw = parsed.inv.items.find(([u]) => u === boxUid)[1];
        assert.equal(boxRaw.defId, '27.0');
        assert.equal(boxRaw.durability, 0.5);
        assert.deepEqual([...boxRaw.contents].sort((a, b) => a - b), [braceletUid, bracelet2Uid].sort((a, b) => a - b));
        const braceletRaw = parsed.inv.items.find(([u]) => u === braceletUid)[1];
        assert.equal(braceletRaw.identified, true);
        assert.equal(braceletRaw.durability, 0.5);
        assert.equal(parsed.inv.items.find(([u]) => u === bracelet2Uid)[1].identified, false);
        assert.ok(parsed.inv.groundContainers.some(([k, uid]) => k === shopKey(SHOP1) &&
            parsed.inv.items.find(([u]) => u === uid)[1].contents.includes(boxUid)));

        await openWorldSeeded(env, second.page, 804);
        const loaded = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        let w2 = await world(second.page);
        assert.equal(w2.texts.money, '$3000.00');
        assert.equal(w2.player.hex.x, SHOP1.x);
        assert.equal(w2.player.hex.y, SHOP1.y);
        assert.equal(await second.page.evaluate(() => window.__neoPort.debugBarterMode()), 1, 'shop barter mode restored on shop hex');
        const box2 = w2.inventory.items.find((i) => i.uid === boxUid);
        assert.equal(box2.location.hexKey, shopKey(SHOP1));
        assert.equal(box2.durability, 0.5);
        assert.equal(w2.inventory.items.find((i) => i.uid === braceletUid).identified, true);
        assert.equal(w2.inventory.items.find((i) => i.uid === bracelet2Uid).identified, false);
        const loadedPrice = await second.page.evaluate((u) => window.__neoPort.debugBarterPrice(u), boxUid);
        assert.ok(Math.abs(loadedPrice - 2000.25) < 1e-9, `loaded price ${loadedPrice}`);

        // Buy box back at reduced durability price; contents and identity preserved.
        const buy = await second.page.evaluate((u) => window.__neoPort.debugBarterBuy(u, { type: 'slot', slotIndex: 20 }), boxUid);
        assert.equal(buy.ok, true, buy.message);
        assert.ok(Math.abs(buy.price - 2000.25) < 1e-9, `buy price includes contents/durability ${buy.price}`);
        w2 = await world(second.page);
        assert.ok(Math.abs(parseFloat(w2.texts.money.replace('$', '')) - (3000 - 2000.25)) < 1e-9, `money 3000 - 2000.25, got ${w2.texts.money}`);
        assert.equal(w2.inventory.items.find((i) => i.uid === boxUid).location.slotIndex, 20);
        assert.equal(w2.inventory.items.find((i) => i.uid === braceletUid).parentUid, boxUid);
        assert.equal(w2.inventory.items.find((i) => i.uid === braceletUid).identified, true);
        await assertInvariants(page);
        await assertInvariants(second.page);
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(second.pageErrors, []);
    } finally {
        await first.context.close();
        await second.context.close();
    }
});

// 4. Time-degrade price change while on shop ground, cross-day restock/condition 807
// and shop hex crafting refusal with original status text.
test('stage 77 time degrade price, cross-day restock condition and shop crafting block', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldSeeded(env, page, 805);
    await teleportToShop(page, SHOP1);
    const foodUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('101.6', 1)))[0];
    const mvFood = await page.evaluate(([u]) => window.__neoPort.debugMoveItemToSlot(u, 20), [foodUid]);
    assert.equal(mvFood.ok, true, JSON.stringify(mvFood));
    const sell = await page.evaluate((u) => window.__neoPort.debugBarterSell(u), foodUid);
    assert.equal(sell.ok, true, sell.message);
    assert.ok(Math.abs(sell.price - 48) < 1e-12, `101.6 base value 48, got ${sell.price}`);
    let w = await world(page);
    assert.equal(w.texts.money, '$48.00');
    const dateBefore = { ...w.date };
    assert.equal(dateBefore.day, 14);
    assert.equal(dateBefore.hour, 6);
    const startHex = { ...w.player.hex };

    // 1h elapsed visible-ground TimeDegrade lowers durability 0.05/h and shop price.
    await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(1));
    await page.evaluate(() => window.__neoPort.debugTimeDegradeWorld());
    w = await world(page);
    const degraded = w.inventory.items.find((i) => i.uid === foodUid);
    assert.ok(Math.abs(degraded.durability - 0.95) < 1e-9, `101.6 durability after 1h = 0.95, got ${degraded.durability}`);
    assert.ok(Math.abs(await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), foodUid) - 45.6) < 1e-9,
        'degraded shop ground price = 48 * 0.95 = 45.6');
    assert.equal(w.texts.money, '$48.00', 'TimeDegrade does not adjust player money');

    // Buy back at degraded price; exact money delta and durability preserved.
    const buy = await page.evaluate((u) => window.__neoPort.debugBarterBuy(u, { type: 'slot', slotIndex: 20 }), foodUid);
    assert.equal(buy.ok, true, buy.message);
    assert.ok(Math.abs(buy.price - 45.6) < 1e-9, `buy back price 45.6, got ${buy.price}`);
    w = await world(page);
    assert.ok(Math.abs(parseFloat(w.texts.money.replace('$', '')) - 2.4) < 1e-9, `money 48 - 45.6 = 2.4, got ${w.texts.money}`);
    assert.ok(Math.abs(w.inventory.items.find((i) => i.uid === foodUid).durability - 0.95) < 1e-9);

    // Real craft panel on shop hex shows original refusal and cannot mutate.
    await page.keyboard.press('KeyX');
    await page.waitForTimeout(200);
    w = await world(page);
    assert.equal(w.craftUI.open, true, 'craft panel opens via X at shop hex');
    assert.equal(w.craftUI.buttons.movesText, '商店中不能制造.\n');
    assert.equal(w.craftUI.buttons.movesVisible, true);
    assert.equal(w.craftUI.buttons.confirmAlive, false);
    const before = JSON.stringify({ inv: w.inventory.items, money: w.texts.money, ap: w.player.ap.left, date: w.date });
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    w = await world(page);
    assert.equal(JSON.stringify({ inv: w.inventory.items, money: w.texts.money, ap: w.player.ap.left, date: w.date }), before,
        'Space at shop hex craft panel mutates nothing');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    w = await world(page);
    assert.equal(w.craftUI.open, false, 'craft panel closes');

    // Leave a marker on shop ground, wait from the start hex across day change: restock clears
    // all old shop stock, adds condition 807 and keeps shop barter mode.
    const markerUid = await page.evaluate(([k]) => window.__neoPort.debugSpawnGroundItem('22.0', 1, k).placed[0], [shopKey(SHOP1)]);
    w = await world(page);
    const oldShopUids = (w.groundByHex[shopKey(SHOP1)] ?? []).map((i) => i.uid);
    assert.ok(oldShopUids.includes(markerUid));
    assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y), [startHex.x, startHex.y]), true);
    await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16));
    await clickWorldButton(page, 'wait');
    await page.waitForTimeout(250);
    w = await world(page);
    assert.equal(w.date.day, 15);
    assert.equal(w.date.hour, 0);
    assert.ok(w.state.activeConditionIds.includes(807), 'restock condition 807 added');
    const newShopUids = (w.groundByHex[shopKey(SHOP1)] ?? []).map((i) => i.uid);
    assert.ok(newShopUids.length > 0, 'shop restocked on day change');
    assert.equal(newShopUids.some((u) => oldShopUids.includes(u)), false, 'old stock and marker cleared');
    assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugCreatureTile(x, y).barter, [SHOP1.x, SHOP1.y]), 1);
    const restocked = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), newShopUids[0]);
    assert.ok(restocked >= 0, 'new shop stock price computed');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
