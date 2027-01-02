import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { rewindInitialRestockRng } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function clientOf(page, lx, ly) {
    return page.evaluate(([x, y]) => {
        const c = document.getElementById('game');
        const r = c.getBoundingClientRect();
        return { x: r.left + (x * r.width) / 1360, y: r.top + (y * r.height) / 768 };
    }, [lx, ly]);
}

async function clickLogical(page, lx, ly, opts) {
    const p = await clientOf(page, lx, ly);
    await page.mouse.click(p.x, p.y, opts);
}

async function openWorldAt(env, page, seed = 831, tap = false) {
    const press = async (lx, ly) => {
        if (tap) await tapLogical(page, lx, ly);
        else await clickLogical(page, lx, ly);
    };
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    let s = await state(page), b = s.newGame.buttons.confirm;
    await press(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await press(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    assert.ok(skill, 'opening skill exists');
    await press(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page);
        b = s.encounter.button;
        await press(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                window.__seedCalls = 0;
                Math.random = () => {
                    window.__seedCalls += 1;
                    v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
                    return v / 4294967296;
                };
            }, seed);
        }
    }
    await rewindInitialRestockRng(page, seed);
    return (await state(page)).world;
}

async function tapLogical(page, lx, ly) {
    const p = await clientOf(page, lx, ly);
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(60);
}

async function mouseDragLogical(page, from, to, opts = {}) {
    const a = await clientOf(page, from.x, from.y);
    const b = await clientOf(page, to.x, to.y);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    if (opts.beforeUp) await opts.beforeUp();
    await page.waitForTimeout(70);
    await page.mouse.up();
    await page.waitForTimeout(180);
}

function passableTiles(w, count = 3) {
    const tiles = [];
    for (const ring of [w.ring1, w.ring2]) {
        for (const t of ring ?? []) {
            if (!t.passable || t.barterTile) continue;
            if (tiles.some((o) => o.col === t.col && o.row === t.row)) continue;
            tiles.push(t);
            if (tiles.length >= count) return tiles;
        }
    }
    return tiles;
}

function slotItem(ui) {
    return ui.items.find((i) => i.source === 'slot' && i.hitW > 0 && i.hitH > 0);
}

const hitCenter = (item) => ({ x: item.hitX + item.hitW / 2, y: item.hitY + item.hitH / 2 });
const invItem = (w, uid) => w.inventory.items.find((i) => i.uid === uid);

test('stage 83 fixed 1360x768 viewport: DPR 1 metrics, tile click and inventory drag use logical coordinates', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldAt(env, page, 831);
        let st = await state(page);
        let input = st.input;
        assert.equal(input.metrics.logicalWidth, 1360);
        assert.equal(input.metrics.logicalHeight, 768);
        assert.equal(input.metrics.windowWidth, 1360);
        assert.equal(input.metrics.windowHeight, 768);
        assert.equal(input.metrics.devicePixelRatio, 1);
        assert.equal(input.metrics.renderResolution, 1);
        assert.equal(input.metrics.canvasWidth, 1360);
        assert.equal(input.metrics.canvasHeight, 768);
        assert.equal(input.metrics.cssWidth, 1360);
        assert.equal(input.metrics.cssHeight, 768);
        assert.equal(input.metrics.scaleX, 1);
        assert.equal(input.metrics.scaleY, 1);
        assert.equal(input.metrics.letterboxX, 0);
        assert.equal(input.metrics.letterboxY, 0);
        assert.equal(input.metrics.orientation, 'landscape');
        assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('game')).touchAction), 'none');

        const [tile] = passableTiles(st.world, 1);
        await clickLogical(page, tile.screenX + 50, tile.screenY + 38);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: tile.col, y: tile.row });
        assert.equal(st.input.lastPointerType, 'mouse');
        assert.equal(st.input.activePointerId, null);
        assert.ok(st.input.events.pointerdown >= 1 && st.input.events.pointerup >= 1);

        const beforeDragCalls = await page.evaluate(() => window.__seedCalls);
        await page.evaluate(() => window.__neoPort.clickWorldButton('items'));
        await page.waitForTimeout(450);
        st = await state(page);
        const item = slotItem(st.world.inventoryUI);
        assert.ok(item, 'carried slot item exists');
        const gb = st.world.inventoryUI.groundBox;
        await mouseDragLogical(page, hitCenter(item), { x: gb.x + 70, y: gb.y + 70 });
        st = await state(page);
        const loc = invItem(st.world, item.uid).location;
        assert.equal(loc.kind, 'container');
        assert.equal(loc.containerUid, gb.containerUid);
        assert.equal(await page.evaluate(() => window.__seedCalls), beforeDragCalls, 'UI drag consumes no game RNG');
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 83 resized and letterboxed windows keep map tile and inventory drag targets unchanged', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldAt(env, page, 832);
        let st = await state(page);
        const [tile1, tile2, tile3] = passableTiles(st.world, 3);
        assert.ok(tile1 && tile2 && tile3);

        await page.setViewportSize({ width: 800, height: 600 });
        await page.waitForTimeout(150);
        st = await state(page);
        let m = st.input.metrics;
        assert.equal(m.windowWidth, 800);
        assert.equal(m.windowHeight, 600);
        assert.equal(m.cssWidth, 800);
        assert.equal(m.cssHeight, 451);
        assert.equal(m.canvasWidth, 1360);
        assert.equal(m.canvasHeight, 768);
        assert.equal(m.rect.left, 0);
        assert.equal(m.rect.top, 74.5);
        assert.ok(Math.abs(m.scaleX - 800 / 1360) < 1e-9);
        assert.ok(Math.abs(m.scaleY - 451 / 768) < 1e-9);
        assert.equal(m.letterboxX, 0);
        assert.equal(m.letterboxY, 74.5);
        assert.equal(m.orientation, 'landscape');
        assert.equal(await page.evaluate(() => document.getElementById('game').dataset.cssWidth), '800');

        await clickLogical(page, tile1.screenX + 50, tile1.screenY + 38);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: tile1.col, y: tile1.row });

        const hexBefore = JSON.stringify(st.world.player.hex);
        await page.mouse.click(400, 20);
        await page.waitForTimeout(60);
        st = await state(page);
        assert.equal(JSON.stringify(st.world.player.hex), hexBefore, 'click in letterbox does not select a map tile');

        await page.setViewportSize({ width: 480, height: 820 });
        await page.waitForTimeout(150);
        st = await state(page);
        m = st.input.metrics;
        assert.equal(m.cssWidth, 480);
        assert.equal(m.cssHeight, 271);
        assert.equal(m.rect.top, 274.5);
        assert.equal(m.orientation, 'portrait');
        await clickLogical(page, tile2.screenX + 50, tile2.screenY + 38);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: tile2.col, y: tile2.row });

        await page.setViewportSize({ width: 800, height: 600 });
        await page.waitForTimeout(150);
        await page.evaluate(() => window.__neoPort.clickWorldButton('items'));
        await page.waitForTimeout(450);
        st = await state(page);
        const item = slotItem(st.world.inventoryUI);
        assert.ok(item, 'carried slot item exists at scaled viewport');
        const gb = st.world.inventoryUI.groundBox;
        const calls = await page.evaluate(() => window.__seedCalls);
        await mouseDragLogical(page, hitCenter(item), { x: gb.x + 90, y: gb.y + 90 });
        st = await state(page);
        const loc = invItem(st.world, item.uid).location;
        assert.equal(loc.kind, 'container');
        assert.equal(loc.containerUid, gb.containerUid);
        assert.equal(await page.evaluate(() => window.__seedCalls), calls);

        await page.setViewportSize({ width: 640, height: 400 });
        await page.waitForTimeout(150);
        st = await state(page);
        assert.equal(st.input.metrics.cssWidth, 640);
        assert.equal(st.input.metrics.cssHeight, 361);
        assert.equal(st.input.events.resize >= 4, true);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 83 high DPI (deviceScaleFactor 2) renders at 2x backing store while input stays logical', { timeout: 120000 }, async () => {
    const context = await env.browser.newContext({ viewport: { width: 1360, height: 768 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.addInitScript(() => {
        HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    });
    try {
        await openWorldAt(env, page, 833);
        let st = await state(page);
        let m = st.input.metrics;
        assert.equal(m.devicePixelRatio, 2);
        assert.equal(m.renderResolution, 2);
        assert.equal(m.canvasWidth, 2720);
        assert.equal(m.canvasHeight, 1536);
        assert.equal(m.cssWidth, 1360);
        assert.equal(m.cssHeight, 768);
        assert.equal(m.scaleX, 1);
        assert.equal(m.scaleY, 1);
        const pixels = await page.evaluate(() => document.getElementById('game').toDataURL().length);
        assert.ok(pixels > 20000, 'high-DPI canvas has rendered pixels');

        const [tile1, tile2] = passableTiles(st.world, 2);
        await clickLogical(page, tile1.screenX + 50, tile1.screenY + 38);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: tile1.col, y: tile1.row });

        await page.evaluate(() => window.__neoPort.clickWorldButton('items'));
        await page.waitForTimeout(450);
        st = await state(page);
        const item = slotItem(st.world.inventoryUI);
        assert.ok(item);
        const gb = st.world.inventoryUI.groundBox;
        await mouseDragLogical(page, hitCenter(item), { x: gb.x + 70, y: gb.y + 70 });
        st = await state(page);
        const loc = invItem(st.world, item.uid).location;
        assert.equal(loc.kind, 'container');
        assert.equal(loc.containerUid, gb.containerUid);
        assert.equal(st.input.metrics.canvasWidth, 2720, 'CSS resize does not change backing store');

        await page.keyboard.press('Escape');
        await page.waitForTimeout(120);
        await page.setViewportSize({ width: 900, height: 600 });
        await page.waitForFunction(() => document.getElementById('game').dataset.cssWidth === '900', null, { timeout: 15000 });
        st = await state(page);
        m = st.input.metrics;
        assert.equal(m.devicePixelRatio, 2);
        assert.equal(m.renderResolution, 2);
        assert.equal(m.canvasWidth, 2720);
        assert.equal(m.cssWidth, 900);
        assert.equal(m.cssHeight, 508);
        await clickLogical(page, tile2.screenX + 50, tile2.screenY + 38);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: tile2.col, y: tile2.row });
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 83 touch emulation: taps, touch drag and secondary touch pointer rejection', { timeout: 120000 }, async () => {
    const context = await env.browser.newContext({
        viewport: { width: 820, height: 520 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.addInitScript(() => {
        HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    });
    try {
        await openWorldAt(env, page, 834, true);
        let st = await state(page);
        assert.equal(st.phase, 'world');
        const m = st.input.metrics;
        assert.equal(m.devicePixelRatio, 2);
        assert.equal(m.canvasWidth, 2720);
        assert.equal(m.cssWidth, 820);
        assert.equal(m.cssHeight, 463);
        assert.equal(st.input.lastPointerType, 'touch');
        assert.ok(st.input.events.pointerdown >= 4);

        const [tile] = passableTiles(st.world, 1);
        await tapLogical(page, tile.screenX + 50, tile.screenY + 38);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: tile.col, y: tile.row });

        const itemsBtn = st.world.buttons.items;
        await tapLogical(page, itemsBtn.x + itemsBtn.width / 2, itemsBtn.y + itemsBtn.height / 2);
        await page.waitForTimeout(450);
        st = await state(page);
        assert.equal(st.panel.active, 'items');
        const item = slotItem(st.world.inventoryUI);
        assert.ok(item);
        const gb = st.world.inventoryUI.groundBox;
        const from = await clientOf(page, hitCenter(item).x, hitCenter(item).y);
        const to = await clientOf(page, gb.x + 80, gb.y + 80);
        const cdp = await context.newCDPSession(page);
        const callsBefore = await page.evaluate(() => window.__seedCalls);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }],
        });
        for (let i = 1; i <= 5; i++) {
            await cdp.send('Input.dispatchTouchEvent', {
                type: 'touchMove',
                touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5, id: 1, radiusX: 4, radiusY: 4, force: 1 }],
            });
            await page.waitForTimeout(20);
        }
        await page.waitForTimeout(50);
        st = await state(page);
        assert.ok(st.world.inventoryUI.drag, 'touch drag ghost is active');
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(200);
        st = await state(page);
        const loc = invItem(st.world, item.uid).location;
        assert.equal(loc.kind, 'container');
        assert.equal(loc.containerUid, gb.containerUid);
        assert.equal(st.world.inventoryUI.drag, null);
        assert.equal(await page.evaluate(() => window.__seedCalls), callsBefore);
        assert.equal(st.input.lastPointerType, 'touch');

        const ignoredBefore = st.input.events.ignoredPointers;
        const b1 = st.world.buttons.conditions;
        const b2 = st.world.buttons.craft;
        const p1 = await clientOf(page, b1.x + b1.width / 2, b1.y + b1.height / 2);
        const p2 = await clientOf(page, b2.x + b2.width / 2, b2.y + b2.height / 2);
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [
                { x: p1.x, y: p1.y, id: 11, radiusX: 4, radiusY: 4, force: 1 },
                { x: p2.x, y: p2.y, id: 12, radiusX: 4, radiusY: 4, force: 1 },
            ],
        });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(200);
        st = await state(page);
        assert.ok(st.input.events.ignoredPointers > ignoredBefore, 'secondary touch pointer is rejected');
        assert.equal(st.input.activePointerId, null);
        assert.notEqual(st.panel.active, 'craft', 'secondary finger must not activate the craft panel');
        assert.equal(pageErrors.length, 0, pageErrors.join('\n'));
    } finally {
        await context.close();
    }
});

test('stage 83 input interruption (blur/pointercancel) cancels drags and presses without changing world state', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldAt(env, page, 835);
        await page.setViewportSize({ width: 900, height: 600 });
        await page.waitForTimeout(150);
        let st = await state(page);
        const [tile1, tile2] = passableTiles(st.world, 2);
        const turnsBefore = st.world.turns;
        const hexBefore = JSON.stringify(st.world.player.hex);
        const tileClient = await clientOf(page, tile1.screenX + 50, tile1.screenY + 38);
        await page.mouse.move(tileClient.x, tileClient.y);
        await page.mouse.down();
        st = await state(page);
        await page.evaluate(() => {
            const c = document.getElementById('game');
            c.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0 }));
        });
        await page.mouse.up();
        await page.waitForTimeout(120);
        st = await state(page);
        assert.equal(JSON.stringify(st.world.player.hex), hexBefore, 'cancelled press keeps player hex');
        assert.equal(st.world.turns, turnsBefore);
        assert.equal(st.world.lastMove, null, 'cancelled map press does not move');
        assert.ok(st.input.events.pointercancel >= 1);
        assert.ok(st.input.interruptions.some((i) => i.kind === 'pointercancel'));

        await clickLogical(page, tile1.screenX + 50, tile1.screenY + 38);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: tile1.col, y: tile1.row });

        await page.evaluate(() => window.__neoPort.clickWorldButton('items'));
        await page.waitForTimeout(450);
        st = await state(page);
        const item = slotItem(st.world.inventoryUI);
        assert.ok(item);
        const beforeLoc = JSON.stringify(invItem(st.world, item.uid).location);
        const gb = st.world.inventoryUI.groundBox;
        const a = await clientOf(page, hitCenter(item).x, hitCenter(item).y);
        const b = await clientOf(page, gb.x + 100, gb.y + 100);
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move(b.x, b.y, { steps: 5 });
        st = await state(page);
        assert.ok(st.world.inventoryUI.drag, 'drag active before interruption');
        await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
        st = await state(page);
        assert.equal(st.world.inventoryUI.drag, null, 'blur cancels inventory drag');
        assert.equal(JSON.stringify(invItem(st.world, item.uid).location), beforeLoc, 'cancelled drag does not drop item');
        await page.mouse.up();
        await page.waitForTimeout(120);
        st = await state(page);
        assert.equal(JSON.stringify(invItem(st.world, item.uid).location), beforeLoc);
        assert.ok(st.input.interruptions.some((i) => i.kind === 'blur'));

        await mouseDragLogical(page, hitCenter(item), { x: gb.x + 70, y: gb.y + 70 });
        st = await state(page);
        assert.equal(invItem(st.world, item.uid).location.containerUid, gb.containerUid, 'drag works after interruption recovery');

        await page.keyboard.press('Escape');
        await page.waitForTimeout(120);
        await page.keyboard.press('c');
        await page.waitForTimeout(150);
        st = await state(page);
        assert.equal(st.panel.active, 'health', 'keyboard still works after interruption');
        assert.ok(st.input.events.keydown >= 2);
        assert.ok(tile2);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});
