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

const SHOPS = [
    { x: 57, y: 194, buys: true, treasureId: 23 },
    { x: 58, y: 192, buys: false, treasureId: 3 },
    { x: 26, y: 102, buys: true, treasureId: 558 },
];
const key = (s) => `${s.x},${s.y}`;

test('RestockShops clears shop ground, restocks all three barter hexes and leaves other tiles untouched', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        const startKey = key(w0.player.hex);
        const marker = await page.evaluate(([k]) => window.__neoPort.debugSpawnGroundItem('22.0', 1, k).placed[0], [key(SHOPS[0])]);
        const other = await page.evaluate(([k]) => window.__neoPort.debugSpawnGroundItem('22.0', 1, k).placed[0], [startKey]);
        const tilesBefore = await page.evaluate((shops) => shops.map((s) => window.__neoPort.debugCreatureTile(s.x, s.y).barter), SHOPS);
        assert.deepEqual(tilesBefore, [1, 2, 1]);

        const res = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
        assert.equal(res.ok, true, res.reason);
        assert.equal(res.rolledBack, false);
        assert.equal(res.shops.length, 3);
        for (const shop of res.shops) {
            if (shop.treasureId === 3) assert.equal(shop.spawned, 0, 'treasure 3 (空白) restocks an empty shop');
            else assert.ok(shop.spawned > 0, `shop ${shop.id} generated goods`);
            assert.equal(shop.unplaced, 0);
            assert.equal(shop.placed, shop.spawned);
            assert.equal(shop.barterTile, shop.buys ? 1 : 2);
        }
        const w = (await state(page)).world;
        for (const s of SHOPS) {
            const items = w.groundByHex[key(s)] ?? [];
            const shop = res.shops.find((r) => r.x === s.x && r.y === s.y);
            assert.equal(items.length, shop.spawned, `ground items for ${key(s)}`);
            if (s.treasureId !== 3) assert.ok(items.length > 0, `shop ${key(s)} has restocked stock`);
            assert.equal(items.some((i) => i.uid === marker), false, 'old shop marker cleared');
            assert.equal(items.some((i) => i.uid === other), false);
            const tile = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureTile(x, y), [s.x, s.y]);
            assert.equal(tile.barter, s.buys ? 1 : 2);
        }
        assert.ok((w.groundByHex[startKey] ?? []).some((i) => i.uid === other), 'non-shop tile ground untouched');
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('restock failure paths roll back ground items, UIDs and barter tiles atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const shopKey = key(SHOPS[0]);
        const marker = await page.evaluate(([k]) => window.__neoPort.debugSpawnGroundItem('22.0', 1, k).placed[0], [shopKey]);
        const w0 = (await state(page)).world;
        const before = JSON.stringify({ ground: w0.groundByHex, inv: w0.inventory });
        const beforeShopUids = (w0.groundByHex[shopKey] ?? []).map((i) => i.uid);
        assert.ok(beforeShopUids.includes(marker), 'marker present alongside initial StartGame shop stock');
        for (const fault of ['apply-throw', 'validate-fail', 'capacity-fail']) {
            const res = await page.evaluate((f) => window.__neoPort.debugRestockShops([], { fault: f }), fault);
            assert.equal(res.ok, false, fault);
            assert.equal(res.rolledBack, true, fault);
            const w = (await state(page)).world;
            assert.equal(JSON.stringify({ ground: w.groundByHex, inv: w.inventory }), before, `${fault} restores inventory and ground`);
            assert.deepEqual((w.groundByHex[shopKey] ?? []).map((i) => i.uid), beforeShopUids, `${fault} restores pre-restock shop ground and marker`);
            assert.equal((await page.evaluate(([x, y]) => window.__neoPort.debugCreatureTile(x, y).barter, [SHOPS[0].x, SHOPS[0].y])), 1);
            assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('cross-day EndDMTurn restocks once, sets condition 807, and save/load does not duplicate or lose shop items', async () => {
    const first = await newPage(env);
    const second = await newPage(env);
    try {
        const w0 = await openWorld(first.page);
        const marker = await first.page.evaluate(([k]) => window.__neoPort.debugSpawnGroundItem('22.0', 1, k).placed[0], [key(SHOPS[0])]);
        await first.page.evaluate(() => window.__neoPort.debugAdvanceDateHours(17));
        await first.page.evaluate(() => window.__neoPort.clickWorldButton('wait'));
        let w = (await state(first.page)).world;
        assert.equal(w.date.day, 15);
        assert.equal(w.date.hour, 0);
        assert.ok(w.state.activeConditionIds.includes(807), 'condition 807 set');
        for (const s of SHOPS) {
            const items = w.groundByHex[key(s)] ?? [];
            if (s.treasureId !== 3) assert.ok(items.length > 0, `shop ${key(s)} restocked on day change`);
            assert.equal(items.some((i) => i.uid === marker), false);
            const tile = await first.page.evaluate(([x, y]) => window.__neoPort.debugCreatureTile(x, y), [s.x, s.y]);
            assert.equal(tile.barter, s.buys ? 1 : 2);
        }
        const shopGround = (world) => JSON.stringify(Object.fromEntries(SHOPS.map((s) => [key(s), world.groundByHex[key(s)] ?? []])));
        const restockedSnapshot = shopGround(w);

        // Same-day turn does not regenerate shop stock.
        await first.page.evaluate(() => window.__neoPort.clickWorldButton('wait'));
        w = (await state(first.page)).world;
        assert.equal(w.date.day, 15);
        assert.equal(shopGround(w), restockedSnapshot);

        const saved = await first.page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;

        await openWorld(second.page);
        const loaded = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        let w2 = (await state(second.page)).world;
        assert.equal(shopGround(w2), restockedSnapshot, 'save/load keeps exact shop UIDs');
        assert.ok(w2.state.activeConditionIds.includes(807), 'condition 807 restored');
        const reloaded = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(reloaded.record.status, 'committed', reloaded.record.reason);
        w2 = (await state(second.page)).world;
        assert.equal(shopGround(w2), restockedSnapshot, 'repeated load does not duplicate shop stock');

        // Next day restocks again after condition 807 expires.
        const oldUids = SHOPS.flatMap((s) => (w2.groundByHex[key(s)] ?? []).map((i) => i.uid));
        await second.page.evaluate(() => window.__neoPort.debugAdvanceDateHours(46));
        await second.page.evaluate(() => window.__neoPort.clickWorldButton('wait'));
        w2 = (await state(second.page)).world;
        assert.equal(w2.date.day, 17);
        const newUids = SHOPS.flatMap((s) => (w2.groundByHex[key(s)] ?? []).map((i) => i.uid));
        assert.ok(newUids.length > 0, 'next day shop stock regenerated');
        assert.equal(newUids.some((uid) => oldUids.includes(uid)), false, 'old shop stock cleared on next restock');
        assert.deepEqual(await second.page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(first.pageErrors, []);
        assert.deepEqual(second.pageErrors, []);
    } finally {
        await first.context.close();
        await second.context.close();
    }
});
