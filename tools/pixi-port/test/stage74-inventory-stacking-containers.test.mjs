import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

async function clickAt(page, x, y, options = {}) {
    await page.mouse.click(x, y, options);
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
    const item = Object.values(boxes)
        .flatMap((box) => box.items)
        .find((it) => it.id === id);
    assert.ok(item, `item ${id} not found in ${scope}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function confirmEncounter(page, expected) {
    const current = await state(page);
    const b = current.encounter.button;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    if (expected === 'world') await waitPhase(page, 'world');
    else await page.waitForFunction((eventId) => window.__neoPort.getState().encounter?.encounterId === eventId, expected, { timeout: 5000 });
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

async function openWorldNormal(page, opts = {}) {
    await gotoNewGame(page, opts.skills ?? []);
    await clickBoxItem(page, 'encounter', '90.1');
    if (opts.randomQueue) {
        await page.evaluate((queue) => {
            window.__origRandom = window.__origRandom || Math.random;
            window.__rolls = queue.slice();
            Math.random = () => (window.__rolls.length ? window.__rolls.shift() : 0.99);
        }, opts.randomQueue);
    }
    await confirmEncounter(page, 12);
    if (opts.randomQueue) {
        await page.evaluate(() => {
            if (window.__origRandom) Math.random = window.__origRandom;
        });
    }
    await confirmEncounter(page, 2117);
    await confirmEncounter(page, 2115);
    if (opts.seed != null) await seedRandom(page, opts.seed);
    await confirmEncounter(page, 'world');
    return state(page);
}

async function openPanel(page, mode = 'items') {
    const key = mode === 'items' ? 'items' : 'conditions';
    const ok = await page.evaluate((k) => window.__neoPort.clickWorldButton(k), key);
    assert.equal(ok, true, `world button ${key} clickable`);
    await page.waitForTimeout(500);
    return state(page);
}

async function waitForPanelItem(page, uid) {
    await page.waitForFunction(
        (u) => window.__neoPort.getState().world?.inventoryUI?.items?.some((i) => i.uid === u),
        uid,
        { timeout: 5000 },
    );
}

async function dragMouse(page, from, to, opts = {}) {
    if (opts.shift) await page.keyboard.down('Shift');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: opts.button ?? 'left' });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    if (opts.beforeUp) await opts.beforeUp();
    await page.waitForTimeout(70);
    await page.mouse.up({ button: opts.button ?? 'left' });
    if (opts.shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(200);
}

function invItem(w, uid) {
    return w.inventory.items.find((i) => i.uid === uid);
}

function panelItem(ui, uid) {
    return ui.items.find((i) => i.uid === uid);
}

function panelSlot(ui, slotIndex) {
    return ui.slotHits.find((s) => s.slotIndex === slotIndex);
}

function center(rect) {
    return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
}

function hitCenter(item) {
    return { x: item.hitX + item.hitW / 2, y: item.hitY + item.hitH / 2 };
}

async function clearGround(page) {
    const w = (await state(page)).world;
    const hexKey = `${w.player.hex.x},${w.player.hex.y}`;
    const preExisting = (w.inventory.ground[hexKey]?.items ?? []).map((i) => i.uid);
    if (preExisting.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await state(page)).world.inventory.ground['5,5'].containerUid;
    for (const uid of preExisting) {
        const moved = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(moved.ok, true, JSON.stringify(moved));
    }
}

async function assertInvariants(page) {
    const errors = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
    assert.deepEqual(errors, []);
}

function inventoryCheckpoint(w) {
    return JSON.parse(JSON.stringify({
        items: w.inventory.items,
        slots: w.inventory.slots,
        ground: w.inventory.ground,
        unplaced: w.inventory.unplaced,
        encumberance: w.player.encumberance,
    }));
}

test('stage 74 real inventory panel: drag merge, Shift split, whole-stack drag, rotation, container in/out and save refresh', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        let current = await openWorldNormal(page, { seed: 99 });
        await clearGround(page);
        current = await openPanel(page, 'items');
        let w = current.world;
        let ui = w.inventoryUI;

        const twigSpawn = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('13.2', 6));
        assert.equal(twigSpawn.placed.length, 6);
        const twigUids = twigSpawn.uids;
        const [twigA, twigB] = twigUids;
        for (const uid of twigUids) await waitForPanelItem(page, uid);
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        assert.notDeepEqual(
            [invItem(w, twigA).location.x, invItem(w, twigA).location.y],
            [invItem(w, twigB).location.x, invItem(w, twigB).location.y],
        );

        // Drag the second twig onto the first: default drag merges the whole stack.
        await dragMouse(page, hitCenter(panelItem(ui, twigB)), hitCenter(panelItem(ui, twigA)));
        current = await state(page);
        w = current.world;
        const mergedA = invItem(w, twigA);
        const mergedB = invItem(w, twigB);
        assert.equal(mergedA.location.containerUid, mergedB.location.containerUid);
        assert.equal(mergedA.location.x, mergedB.location.x);
        assert.equal(mergedA.location.y, mergedB.location.y);
        assert.equal(mergedA.stackCount, 2);
        assert.equal(mergedB.stackCount, 2);
        assert.equal(mergedA.weight, mergedB.weight);
        assert.ok(Math.abs(mergedA.weightWithContents - mergedB.weightWithContents) < 1e-12);
        const stackInfo = await page.evaluate((u) => window.__neoPort.debugStackGroup(u), twigA);
        assert.equal(stackInfo.count, 2);
        assert.deepEqual([...stackInfo.uids].sort((a, b) => a - b), [twigA, twigB].sort((a, b) => a - b));

        // Shift drag moves exactly one unit out of the stack (split).
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        const oldOffset = { x: invItem(w, twigA).location.x, y: invItem(w, twigA).location.y };
        const stackMeta = panelItem(ui, twigB);
        const stackClick = hitCenter(stackMeta);
        const stackGrab = { x: stackClick.x - stackMeta.x, y: stackClick.y - stackMeta.y };
        const gb = ui.groundBox;
        await dragMouse(page, stackClick, { x: gb.x + 300 + stackGrab.x, y: gb.y + 400 + stackGrab.y }, { shift: true });
        current = await state(page);
        w = current.world;
        assert.deepEqual(
            [invItem(w, twigB).location.x, invItem(w, twigB).location.y],
            [300, 400],
        );
        assert.deepEqual(
            [invItem(w, twigA).location.x, invItem(w, twigA).location.y],
            [oldOffset.x, oldOffset.y],
        );
        assert.equal(invItem(w, twigA).stackCount, 1);
        assert.equal(invItem(w, twigB).stackCount, 1);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), twigA), 1);

        // Drag the split unit back onto the remaining unit -> merge again.
        ui = w.inventoryUI;
        await dragMouse(page, hitCenter(panelItem(ui, twigB)), hitCenter(panelItem(ui, twigA)));
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, twigA).stackCount, 2);
        assert.equal(invItem(w, twigA).location.x, invItem(w, twigB).location.x);

        // Wear a real hoodie (capacity 2x3 cells = 40x60 px) and drag the whole
        // twig stack into its cap box at local (0,0); twigs are 40x40 and accepted.
        const hoodieSpawn = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('78.7', 1));
        const hoodieUid = hoodieSpawn.placed[0];
        await waitForPanelItem(page, hoodieUid);
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        const encumbranceBeforeHoodie = w.player.encumberance;
        await dragMouse(page, hitCenter(panelItem(ui, hoodieUid)), center(panelSlot(ui, 11)));
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        assert.deepEqual(invItem(w, hoodieUid).location, { kind: 'slot', slotIndex: 11, depth: 1 });
        const hoodieCap = panelSlot(ui, 11).capBox;
        assert.ok(hoodieCap);
        const encumbranceWithHoodie = w.player.encumberance;
        const twigWeight = invItem(w, twigA).weight / 2;
        const hoodieWeight = invItem(w, hoodieUid).weight;
        assert.ok(Math.abs((encumbranceWithHoodie - encumbranceBeforeHoodie) - hoodieWeight) < 1e-9);

        ui = w.inventoryUI;
        const stackClick2 = hitCenter(panelItem(ui, twigA));
        const stackMeta2 = panelItem(ui, twigA);
        const stackGrab2 = { x: stackClick2.x - stackMeta2.x, y: stackClick2.y - stackMeta2.y };
        await dragMouse(page, stackClick2, {
            x: hoodieCap.x + stackGrab2.x,
            y: hoodieCap.y + stackGrab2.y,
        });
        current = await state(page);
        w = current.world;
        for (const uid of [twigA, twigB]) {
            assert.deepEqual(invItem(w, uid).location, {
                kind: 'container',
                containerUid: hoodieUid,
                hexKey: undefined,
                x: 0,
                y: 0,
            });
            assert.equal(invItem(w, hoodieUid).contents.includes(uid), true);
        }
        assert.equal(invItem(w, hoodieUid).contents.length, 2);
        assert.equal(invItem(w, twigA).stackCount, 2);
        const hoodieSnap = invItem(w, hoodieUid);
        assert.ok(Math.abs(hoodieSnap.weightWithContents - (hoodieWeight + 2 * twigWeight)) < 1e-9);
        assert.ok(Math.abs(w.player.encumberance - (encumbranceWithHoodie + 2 * twigWeight)) < 1e-9);

        // Drag three more twigs into the same hoodie cell: stack grows to stackLimit=5.
        for (const extraUid of twigUids.slice(2, 5)) {
            current = await state(page);
            w = current.world;
            ui = w.inventoryUI;
            const extraMeta = panelItem(ui, extraUid);
            const extraClick = hitCenter(extraMeta);
            const extraGrab = { x: extraClick.x - extraMeta.x, y: extraClick.y - extraMeta.y };
            await dragMouse(page, extraClick, {
                x: hoodieCap.x + extraGrab.x,
                y: hoodieCap.y + extraGrab.y,
            });
        }
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, hoodieUid).contents.length, 5);
        assert.equal(invItem(w, twigA).stackCount, 5);
        assert.equal(invItem(w, twigA).stackLeaderUid, twigA);
        assert.ok(Math.abs(w.player.encumberance - (encumbranceWithHoodie + 5 * twigWeight)) < 1e-9);
        assert.ok(Math.abs(invItem(w, hoodieUid).weightWithContents - (hoodieWeight + 5 * twigWeight)) < 1e-9);

        // A sixth twig cannot enter the 40x60 hoodie: full stack + no space reject atomically.
        const sixthUid = twigUids[5];
        ui = w.inventoryUI;
        const sixthMeta = panelItem(ui, sixthUid);
        const sixthClick = hitCenter(sixthMeta);
        const sixthGrab = { x: sixthClick.x - sixthMeta.x, y: sixthClick.y - sixthMeta.y };
        const sixthBefore = invItem(w, sixthUid).location;
        await dragMouse(page, sixthClick, { x: hoodieCap.x + sixthGrab.x, y: hoodieCap.y + sixthGrab.y });
        current = await state(page);
        w = current.world;
        assert.equal(w.state.lastInventoryFailure.reason, 'no-space');
        assert.equal(w.state.lastInventoryFailure.operation, 'moveToContainer');
        assert.deepEqual(invItem(w, sixthUid).location, sixthBefore);
        assert.equal(invItem(w, hoodieUid).contents.length, 5);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), twigA), 5);

        // Drag the whole 5-unit stack back out of the hoodie to ground local (100,300).
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        const inHoodieMeta = ui.items.find((i) => i.uid === twigA && i.source === 'container');
        assert.ok(inHoodieMeta);
        const outClick = hitCenter(inHoodieMeta);
        const outGrab = { x: outClick.x - inHoodieMeta.x, y: outClick.y - inHoodieMeta.y };
        const groundBox = ui.groundBox;
        await dragMouse(page, outClick, {
            x: groundBox.x + 100 + outGrab.x,
            y: groundBox.y + 300 + outGrab.y,
        });
        current = await state(page);
        w = current.world;
        for (const uid of twigUids.slice(0, 5)) {
            assert.deepEqual(invItem(w, uid).location, {
                kind: 'container',
                containerUid: groundBox.containerUid,
                hexKey: `${w.player.hex.x},${w.player.hex.y}`,
                x: 100,
                y: 300,
            });
            assert.equal(invItem(w, hoodieUid).contents.includes(uid), false);
        }
        assert.equal(invItem(w, hoodieUid).contents.length, 0);
        assert.ok(Math.abs(w.player.encumberance - encumbranceWithHoodie) < 1e-9);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), twigA), 5);

        // Drag-rotate a memstick with D (+90) and wheel-up (-90) through the real panel.
        const stickSpawn = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1));
        const stickUid = stickSpawn.placed[0];
        await waitForPanelItem(page, stickUid);
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        const stickMeta = panelItem(ui, stickUid);
        assert.equal(invItem(w, stickUid).width, 20);
        assert.equal(invItem(w, stickUid).height, 40);
        const stickClick = hitCenter(stickMeta);
        const stickGrab = { x: stickClick.x - stickMeta.x, y: stickClick.y - stickMeta.y };
        const stickTarget = { x: ui.groundBox.x + 200 + stickGrab.x, y: ui.groundBox.y + 300 + stickGrab.y };
        await dragMouse(page, stickClick, stickTarget, {
            beforeUp: async () => { await page.keyboard.press('d'); await page.waitForTimeout(80); },
        });
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, stickUid).rotations, 90);
        assert.equal(invItem(w, stickUid).width, 40);
        assert.equal(invItem(w, stickUid).height, 20);
        assert.equal(invItem(w, stickUid).storedWidth, 40);
        assert.equal(invItem(w, stickUid).storedHeight, 20);

        ui = w.inventoryUI;
        const rotatedMeta = panelItem(ui, stickUid);
        const rotatedClick = hitCenter(rotatedMeta);
        const rotatedGrab = { x: rotatedClick.x - rotatedMeta.x, y: rotatedClick.y - rotatedMeta.y };
        await dragMouse(page, rotatedClick, {
            x: ui.groundBox.x + 260 + rotatedGrab.x,
            y: ui.groundBox.y + 300 + rotatedGrab.y,
        }, {
            beforeUp: async () => { await page.mouse.wheel(0, -100); await page.waitForTimeout(80); },
        });
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, stickUid).rotations, 0);
        assert.equal(invItem(w, stickUid).width, 20);
        assert.equal(invItem(w, stickUid).height, 40);
        assert.deepEqual([invItem(w, stickUid).location.x, invItem(w, stickUid).location.y], [260, 300]);
        await assertInvariants(page);

        // Save, reload the page, load the save and verify stack/rotation/parent refs.
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const beforeReload = inventoryCheckpoint(w);
        await page.reload();
        await openWorldNormal(page, { seed: 99 });
        const loaded = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        current = await state(page);
        w = current.world;
        assert.deepEqual(inventoryCheckpoint(w), beforeReload);
        assert.equal(invItem(w, twigA).stackCount, 5);
        assert.equal(invItem(w, twigB).stackCount, 5);
        assert.deepEqual([invItem(w, twigA).location.x, invItem(w, twigA).location.y], [100, 300]);
        assert.equal(invItem(w, stickUid).rotations, 0);
        assert.equal(invItem(w, hoodieUid).location.kind, 'slot');
        await assertInvariants(page);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 74 nested containers, rotation fit rejection, XML stack rules and save field validation', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        let current = await openWorldNormal(page, { seed: 101 });
        await clearGround(page);
        current = await openPanel(page, 'items');
        let w = current.world;
        let ui = w.inventoryUI;

        // Nested containers through the real panel: backpack 5.5 worn in slot 22,
        // bag 5.0 inside it, memstick 1.0 dropped onto the bag -> nested into bag.
        const spawn = await page.evaluate(() => ({
            backpack: window.__neoPort.debugSpawnGroundItem('5.5', 1).placed[0],
            bag: window.__neoPort.debugSpawnGroundItem('5.0', 1).placed[0],
            stick: window.__neoPort.debugSpawnGroundItem('1.0', 1).placed[0],
            hoodie: window.__neoPort.debugSpawnGroundItem('78.7', 1).placed[0],
            stickA: window.__neoPort.debugSpawnGroundItem('1.0', 1).placed[0],
            stickB: window.__neoPort.debugSpawnGroundItem('1.0', 1).placed[0],
        }));
        for (const uid of Object.values(spawn)) await waitForPanelItem(page, uid);
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        await dragMouse(page, hitCenter(panelItem(ui, spawn.backpack)), center(panelSlot(ui, 22)));
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        assert.deepEqual(invItem(w, spawn.backpack).location, { kind: 'slot', slotIndex: 22, depth: 0 });
        const packCap = panelSlot(ui, 22).capBox;
        assert.ok(packCap);
        const bagClick = hitCenter(panelItem(ui, spawn.bag));
        const bagMeta = panelItem(ui, spawn.bag);
        const bagGrab = { x: bagClick.x - bagMeta.x, y: bagClick.y - bagMeta.y };
        await dragMouse(page, bagClick, { x: packCap.x + bagGrab.x, y: packCap.y + bagGrab.y });
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        assert.deepEqual(invItem(w, spawn.bag).location, {
            kind: 'container', containerUid: spawn.backpack, hexKey: undefined, x: 0, y: 0,
        });
        assert.equal(invItem(w, spawn.backpack).contents.includes(spawn.bag), true);
        // Drop memstick onto the bag rendered inside the backpack cap box.
        const bagInPack = panelItem(ui, spawn.bag);
        assert.ok(bagInPack && bagInPack.source === 'container');
        const stickClick = hitCenter(panelItem(ui, spawn.stick));
        const stickMeta = panelItem(ui, spawn.stick);
        const stickGrab = { x: stickClick.x - stickMeta.x, y: stickClick.y - stickMeta.y };
        const bagDrop = { x: bagInPack.x + 10 + stickGrab.x, y: bagInPack.y + 10 + stickGrab.y };
        await dragMouse(page, stickClick, bagDrop);
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, spawn.stick).location.containerUid, spawn.bag);
        assert.deepEqual(invItem(w, spawn.bag).contents, [spawn.stick]);
        assert.equal(invItem(w, spawn.backpack).contents.includes(spawn.bag), true);
        const packWeight = invItem(w, spawn.backpack).weightWithContents;
        assert.ok(Math.abs(packWeight - (invItem(w, spawn.backpack).weight + invItem(w, spawn.bag).weight + invItem(w, spawn.stick).weight)) < 1e-9);
        await assertInvariants(page);

        // Take the bag out of the backpack through the real panel; nested stick follows its parent.
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        const bagOutMeta = panelItem(ui, spawn.bag);
        const bagOutClick = hitCenter(bagOutMeta);
        const bagOutGrab = { x: bagOutClick.x - bagOutMeta.x, y: bagOutClick.y - bagOutMeta.y };
        const gb = ui.groundBox;
        await dragMouse(page, bagOutClick, {
            x: gb.x + 300 + bagOutGrab.x,
            y: gb.y + 300 + bagOutGrab.y,
        });
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, spawn.bag).location.containerUid, gb.containerUid);
        assert.equal(invItem(w, spawn.backpack).contents.length, 0);
        assert.equal(invItem(w, spawn.stick).location.containerUid, spawn.bag);
        assert.deepEqual(invItem(w, spawn.bag).contents, [spawn.stick]);
        await assertInvariants(page);

        // Rotation fit rejection inside the 40x60 hoodie: two memsticks occupy
        // (0,0) 20x40 and (20,0) 20x40; rotating the first to 40x20 overlaps.
        const hoodieUid = spawn.hoodie;
        const memA = spawn.stickA;
        const memB = spawn.stickB;
        ui = w.inventoryUI;
        await dragMouse(page, hitCenter(panelItem(ui, hoodieUid)), center(panelSlot(ui, 11)));
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        const hoodieCap = panelSlot(ui, 11).capBox;
        assert.ok(hoodieCap);
        for (const [uid, localX] of [[memA, 0], [memB, 20]]) {
            const meta = panelItem(ui, uid);
            const click = hitCenter(meta);
            const grab = { x: click.x - meta.x, y: click.y - meta.y };
            await dragMouse(page, click, { x: hoodieCap.x + localX + grab.x, y: hoodieCap.y + grab.y });
            current = await state(page);
            w = current.world;
            ui = w.inventoryUI;
            assert.deepEqual(invItem(w, uid).location, {
                kind: 'container', containerUid: hoodieUid, hexKey: undefined, x: localX, y: 0,
            });
        }
        const beforeRotate = inventoryCheckpoint(w);
        const rejected = await page.evaluate((u) => window.__neoPort.debugRotateItem(u, 90), memA);
        assert.equal(rejected.ok, false);
        assert.equal(rejected.reason, 'no-space');
        current = await state(page);
        w = current.world;
        assert.equal(w.state.lastInventoryFailure.operation, 'rotateItem');
        assert.equal(invItem(w, memA).rotations, 0);
        assert.deepEqual(inventoryCheckpoint(w), beforeRotate);
        await assertInvariants(page);

        // Move the second stick out, then rotation fits (40x20 inside 40x60).
        const movedOut = await page.evaluate(([u, hk]) => window.__neoPort.debugMoveItemToGround(u, hk), [memB, `${w.player.hex.x},${w.player.hex.y}`]);
        assert.equal(movedOut.ok, true, JSON.stringify(movedOut));
        const rotated = await page.evaluate((u) => window.__neoPort.debugRotateItem(u, 90), memA);
        assert.equal(rotated.ok, true, JSON.stringify(rotated));
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, memA).rotations, 90);
        assert.equal(invItem(w, memA).width, 40);
        assert.equal(invItem(w, memA).height, 20);
        assert.deepEqual([invItem(w, memA).location.x, invItem(w, memA).location.y], [0, 0]);
        await assertInvariants(page);

        // XML stack rules: same group/subgroup water stacks; different subgroup
        // without ignoreSubGroupWhenStacking rejects; ignoreSubGroup files stack.
        const ruleSpawn = await page.evaluate(() => ({
            water: window.__neoPort.debugSpawnGroundItem('98.1', 1).placed[0],
            dirty: window.__neoPort.debugSpawnGroundItem('98.2', 1).placed[0],
            fileA: window.__neoPort.debugSpawnGroundItem('99.0', 1).placed[0],
            fileB: window.__neoPort.debugSpawnGroundItem('99.1', 1).placed[0],
            fileC: window.__neoPort.debugSpawnGroundItem('99.2', 1).placed[0],
            sticks: window.__neoPort.debugSpawnGroundItem('13.0', 6).placed,
        }));
        current = await state(page);
        w = current.world;
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugCanStackOnItem(a, b), [ruleSpawn.dirty, ruleSpawn.water]), 0);
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugCanStackOnItem(a, b), [ruleSpawn.water, ruleSpawn.dirty]), 0);
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugCanStackOnItem(a, b), [ruleSpawn.fileB, ruleSpawn.fileA]), 19);
        const mergedFiles = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [ruleSpawn.fileB, ruleSpawn.fileA]);
        assert.equal(mergedFiles.ok, true, JSON.stringify(mergedFiles));
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), ruleSpawn.fileA), 2);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackGroup(u).remainingCapacity, ruleSpawn.fileA), 18);
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugCanStackOnItem(a, b), [ruleSpawn.fileC, ruleSpawn.fileA]), 18);

        // 13.0 stackLimit=5: merge five sticks, sixth is rejected atomically.
        let target = ruleSpawn.sticks[0];
        for (let i = 1; i < 5; i++) {
            const merged = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [ruleSpawn.sticks[i], target]);
            assert.equal(merged.ok, true, `merge stick ${i}: ${JSON.stringify(merged)}`);
        }
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), target), 5);
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugCanStackOnItem(a, b), [ruleSpawn.sticks[5], target]), 0);
        const overflow = await page.evaluate(([a, b]) => window.__neoPort.debugMergeStack(a, b), [ruleSpawn.sticks[5], target]);
        assert.equal(overflow.ok, false);
        assert.equal(overflow.reason, 'stack-reject');
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), target), 5);
        await assertInvariants(page);

        // Explicit split/merge API keeps one independent unit per uid.
        const groundUid = (await state(page)).world.inventory.ground[`${w.player.hex.x},${w.player.hex.y}`].containerUid;
        const split = await page.evaluate(([u, c, dest]) => window.__neoPort.debugSplitStack(u, c, dest), [target, 2, { containerUid: groundUid, x: 200, y: 400 }]);
        assert.equal(split.ok, true, JSON.stringify(split));
        assert.equal(split.movedUids.length, 2);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), split.movedUids[0]), 2);
        const remainingUid = ruleSpawn.sticks.slice(0, 5).find((u) => !split.movedUids.includes(u));
        assert.ok(remainingUid);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), remainingUid), 3);
        const mergedBack = await page.evaluate(([u, t]) => window.__neoPort.debugMergeStack(u, t), [split.movedUids[0], remainingUid]);
        assert.equal(mergedBack.ok, true, JSON.stringify(mergedBack));
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), remainingUid), 5);
        await assertInvariants(page);

        // Save validation rejects corrupt rotations/offsets atomically, then valid save restores.
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const parsed = JSON.parse(raw);
        const parentedEntry = parsed.objSG.snapshot.inv.items.find(([, st]) => st.parentUid != null);
        assert.ok(parentedEntry);
        const rotatedEntry = parsed.objSG.snapshot.inv.items.find(([, st]) => st.rotations === 90);
        assert.ok(rotatedEntry);
        const badRotation = JSON.parse(raw);
        badRotation.objSG.snapshot.inv.items.find(([u]) => u === rotatedEntry[0])[1].rotations = 45;
        const refusedRotation = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(badRotation));
        assert.equal(refusedRotation.record.status, 'refused');
        assert.match(refusedRotation.record.reason, /rotations 非法/);
        const badOffset = JSON.parse(raw);
        badOffset.objSG.snapshot.inv.items.find(([u]) => u === parentedEntry[0])[1].offsetX = 5;
        const refusedOffset = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(badOffset));
        assert.equal(refusedOffset.record.status, 'refused');
        assert.match(refusedOffset.record.reason, /offset 非法/);
        const validLoad = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(validLoad.record.status, 'committed', validLoad.record.reason);
        current = await state(page);
        w = current.world;
        assert.equal(invItem(w, memA).rotations, 90);
        assert.equal(await page.evaluate((u) => window.__neoPort.debugStackCount(u), target), 5);
        await assertInvariants(page);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});
