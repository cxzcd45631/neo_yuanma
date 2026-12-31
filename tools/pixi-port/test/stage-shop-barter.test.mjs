import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

async function dragMouse(page, from, to) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.waitForTimeout(60);
    await page.mouse.up();
    await page.waitForTimeout(170);
}
const hitCenter = (item) => ({ x: item.hitX + item.hitW / 2, y: item.hitY + item.hitH / 2 });
const center = (rect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
const SHOP1 = { x: 57, y: 194 };
const SHOP2 = { x: 58, y: 192 };

test('shop barter sells and buys carried items with exact pricing, ownership and save/load identity', async () => {
    const first = await newPage(env);
    const second = await newPage(env);
    try {
        await openWorld(first.page);
        await first.page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y), [SHOP1.x, SHOP1.y]);
        const restock = await first.page.evaluate(() => window.__neoPort.debugRestockShops([]));
        assert.equal(restock.ok, true, restock.reason);
        assert.equal(await first.page.evaluate(() => window.__neoPort.debugBarterMode()), 1);

        let w = (await state(first.page)).world;
        const carried = w.inventory.items.filter((i) => i.location.kind === 'slot');
        let item = null, price = 0;
        for (const c of carried) {
            const p = await first.page.evaluate((u) => window.__neoPort.debugBarterPrice(u), c.uid);
            if (p > 0) { item = c; price = p; break; }
        }
        assert.ok(item, 'a carried item with positive barter value exists');
        const slotIndex = item.location.slotIndex;
        const moneyBefore = w.texts.money;
        const sell = await first.page.evaluate((u) => window.__neoPort.debugBarterSell(u), item.uid);
        assert.equal(sell.ok, true, sell.message);
        assert.equal(sell.price, price);
        w = (await state(first.page)).world;
        assert.equal(w.inventory.items.find((i) => i.uid === item.uid).location.kind, 'container');
        assert.equal(w.inventory.items.find((i) => i.uid === item.uid).location.hexKey, `${SHOP1.x},${SHOP1.y}`);
        assert.equal(w.texts.money, `$${price.toFixed(2)}`);
        assert.ok((w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? []).some((i) => i.uid === item.uid));
        assert.notEqual(w.texts.money, moneyBefore);

        // Insufficient money leaves item on shop ground and money unchanged.
        await first.page.evaluate(() => window.__neoPort.debugSetMoney(0));
        const poor = await first.page.evaluate((u) => window.__neoPort.debugBarterBuy(u), item.uid);
        assert.equal(poor.ok, false);
        assert.equal(poor.reason, 'insufficient-money');
        w = (await state(first.page)).world;
        assert.equal(w.inventory.items.find((i) => i.uid === item.uid).location.hexKey, `${SHOP1.x},${SHOP1.y}`);

        // Buying back to the original slot deducts exact price and keeps UID.
        await first.page.evaluate((v) => window.__neoPort.debugSetMoney(v), price);
        const buy = await first.page.evaluate(([u, s]) => window.__neoPort.debugBarterBuy(u, { type: 'slot', slotIndex: s }), [item.uid, slotIndex]);
        assert.equal(buy.ok, true, buy.message);
        assert.equal(buy.price, price);
        w = (await state(first.page)).world;
        assert.equal(w.inventory.items.find((i) => i.uid === item.uid).location.kind, 'slot');
        assert.equal(w.inventory.items.find((i) => i.uid === item.uid).location.slotIndex, slotIndex);
        assert.equal(w.texts.money, '$0.00');
        assert.equal((w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? []).some((i) => i.uid === item.uid), false);

        // Save/load preserves money and item ownership without duplication.
        await first.page.evaluate((v) => window.__neoPort.debugSetMoney(v), 12.5);
        const saved = await first.page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const snapshot = { ground: JSON.stringify(w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? []) };
        await openWorld(second.page);
        const loaded = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), saved.save.raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        let w2 = (await state(second.page)).world;
        const afterLoad = { money: w2.texts.money, item: w2.inventory.items.find((i) => i.uid === item.uid), ground: JSON.stringify(w2.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? []) };
        assert.equal(afterLoad.money, '$12.50');
        assert.equal(afterLoad.item.location.kind, 'slot');
        assert.equal(afterLoad.ground.includes(`"uid":${item.uid},`), false);
        assert.equal(afterLoad.ground, snapshot.ground);
        assert.deepEqual(await second.page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(first.pageErrors, []);
        assert.deepEqual(second.pageErrors, []);
    } finally {
        await first.context.close();
        await second.context.close();
    }
});

test('shop barter rejects illegal items, wrong barter mode, capacity failure and rolls back faults', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y), [SHOP1.x, SHOP1.y]);
        const restock = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
        assert.equal(restock.ok, true, restock.reason);
        let w = (await state(page)).world;
        const carried = w.inventory.items.find((i) => i.location.kind === 'slot');
        const stockUid = (w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [])[0].uid;
        const stockPrice = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), stockUid);

        // Selling shop stock itself or buying carried items is illegal.
        const sellGround = await page.evaluate((u) => window.__neoPort.debugBarterSell(u), stockUid);
        assert.equal(sellGround.ok, false);
        assert.equal(sellGround.reason, 'already-ground');
        const buyCarried = await page.evaluate((u) => window.__neoPort.debugBarterBuy(u), carried.uid);
        assert.equal(buyCarried.ok, false);
        assert.equal(buyCarried.reason, 'not-shop-stock');

        // Wrong destination capacity on sell rolls back.
        const before = JSON.stringify({ inv: w.inventory, ground: w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [], money: w.texts.money });
        const occupied = (w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [])[0];
        const sellNoSpace = await page.evaluate(([u, pos]) => window.__neoPort.debugBarterSell(u, pos), [carried.uid, { x: occupied.x, y: occupied.y }]);
        assert.equal(sellNoSpace.ok, false);
        w = (await state(page)).world;
        assert.equal(JSON.stringify({ inv: w.inventory, ground: w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [], money: w.texts.money }), before);

        // Buy with insufficient capacity (occupied container target) rolls back.
        await page.evaluate((v) => window.__neoPort.debugSetMoney(v), stockPrice + 5);
        w = (await state(page)).world;
        const beforeBuy = JSON.stringify({ inv: w.inventory, ground: w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [], money: w.texts.money });
        const firstSlot = w.inventory.slots ? Object.keys(w.inventory.slots)[0] : null;
        const buyNoSpace = await page.evaluate(([u, c]) => window.__neoPort.debugBarterBuy(u, { type: 'container', containerUid: c, x: 0, y: 0, auto: false }), [stockUid, Number(firstSlot)]);
        assert.equal(buyNoSpace.ok, false);
        w = (await state(page)).world;
        assert.equal(JSON.stringify({ inv: w.inventory, ground: w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [], money: w.texts.money }), beforeBuy);

        // Fault injection rolls back sell/buy completely.
        for (const fault of ['apply-throw', 'validate-fail', 'capacity-fail']) {
            const s = await page.evaluate(([u, f]) => window.__neoPort.debugBarterSell(u, undefined, { fault: f }), [carried.uid, fault]);
            assert.equal(s.ok, false, `sell ${fault}`);
            w = (await state(page)).world;
            assert.equal(JSON.stringify({ inv: w.inventory, ground: w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [], money: w.texts.money }), beforeBuy, `sell rollback ${fault}`);
            const b = await page.evaluate(([u, f]) => window.__neoPort.debugBarterBuy(u, undefined, { fault: f }), [stockUid, fault]);
            assert.equal(b.ok, false, `buy ${fault}`);
            w = (await state(page)).world;
            assert.equal(JSON.stringify({ inv: w.inventory, ground: w.groundByHex[`${SHOP1.x},${SHOP1.y}`] ?? [], money: w.texts.money }), beforeBuy, `buy rollback ${fault}`);
        }

        // Mode 2 (BARTER_SELL) refuses selling but still sells goods to the player.
        await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y), [SHOP2.x, SHOP2.y]);
        const mode2 = await page.evaluate(() => window.__neoPort.debugBarterMode());
        assert.equal(mode2, 2);
        const soldMode2 = await page.evaluate((u) => window.__neoPort.debugBarterSell(u), carried.uid);
        assert.equal(soldMode2.ok, false);
        assert.equal(soldMode2.reason, 'shop-not-buying');
        const stock2 = await page.evaluate(([x, y]) => window.__neoPort.debugSpawnGroundItem('22.0', 1, `${x},${y}`).placed[0], [SHOP2.x, SHOP2.y]);
        const price2 = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), stock2);
        await page.evaluate((v) => window.__neoPort.debugSetMoney(v), price2);
        const buy2 = await page.evaluate((u) => window.__neoPort.debugBarterBuy(u), stock2);
        assert.equal(buy2.ok, true, buy2.message);
        assert.equal(buy2.price, price2);
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('inventory panel on a barter hex sells via drag and buys via drag without advancing time or triggering combat', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y), [SHOP1.x, SHOP1.y]);
        const restock = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
        assert.equal(restock.ok, true, restock.reason);
        let w = (await state(page)).world;
        const item = w.inventory.items.find((i) => i.location.kind === 'slot');
        const price = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), item.uid);
        const dateBefore = JSON.stringify(w.date);
        const turnsBefore = w.turns;
        const apBefore = w.player.ap.left;
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('items')), true);
        await page.waitForTimeout(500);
        w = (await state(page)).world;
        let ui = w.inventoryUI;
        assert.equal(ui.mode, 'items');
        const meta = ui.items.find((i) => i.uid === item.uid);
        assert.ok(meta && meta.hitW > 0);
        const gb = ui.groundBox;
        await dragMouse(page, hitCenter(meta), { x: gb.x + 100, y: gb.y + 520 });
        w = (await state(page)).world;
        const sold = w.inventory.items.find((i) => i.uid === item.uid);
        assert.equal(sold.location.kind, 'container', 'dragged carried item sold to shop ground');
        assert.equal(sold.location.hexKey, `${SHOP1.x},${SHOP1.y}`);
        assert.equal(w.texts.money, `$${price.toFixed(2)}`);

        // Drag the purchased item back from shop ground to the original slot.
        ui = w.inventoryUI;
        const groundMeta = ui.items.find((i) => i.uid === item.uid);
        const slotHit = ui.slotHits.find((s) => s.slotIndex === item.location.slotIndex) ?? ui.slotHits.find((s) => s.items.length === 0);
        assert.ok(groundMeta && slotHit);
        await dragMouse(page, hitCenter(groundMeta), center(slotHit));
        w = (await state(page)).world;
        const bought = w.inventory.items.find((i) => i.uid === item.uid);
        assert.equal(bought.location.kind, 'slot', 'dragged shop item bought into inventory slot');
        assert.equal(w.texts.money, '$0.00');
        assert.equal(JSON.stringify(w.date), dateBefore);
        assert.equal(w.turns, turnsBefore);
        assert.equal(w.player.ap.left, apBefore);
        assert.equal(w.battle, null);
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
