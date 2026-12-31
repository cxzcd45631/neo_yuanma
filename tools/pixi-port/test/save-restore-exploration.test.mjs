import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page, seed = 2026) {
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
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, seed);
        }
    }
    return (await state(page)).world;
}

const audit = (page) => page.evaluate(() => window.__neoPort.debugMapAudit());
const worldState = (page) => state(page).then((s) => s.world);
const inventoryCheckpoint = (w) => ({
    items: w.inventory.items, slots: w.inventory.slots,
    ground: w.inventory.ground, unplaced: w.inventory.unplaced,
});

async function saveRaw(page) {
    const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(saved.record.status, 'committed', saved.record.reason);
    return page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
}

async function clickAt(page, x, y) { await page.mouse.click(x, y); }

async function waitWorld(page, predicate, arg, label, timeout = 2000) {
    try {
        await page.waitForFunction(predicate, arg, { timeout });
    } catch (error) {
        const st = await state(page);
        const w = st.world;
        throw new Error(`${label}: timed out after ${timeout}ms; scene=${JSON.stringify({
            phase: st.phase,
            world: w ? {
                hex: w.player.hex, lastMove: w.lastMove,
                scavengeUI: w.scavengeUI ? {
                    open: w.scavengeUI.open, type: w.scavengeUI.type,
                    selected: w.scavengeUI.selectedItems?.length,
                    sites: w.scavengeUI.siteItemUids?.length,
                } : null,
                messages: w.messages.slice(-6),
            } : null,
        })}`);
    }
}

async function walkNeighbor(page, col, row) {
    const w = await worldState(page);
    if (w.player.hex.x === col && w.player.hex.y === row) return w;
    const tile = w.ring1.find((t) => t.col === col && t.row === row);
    assert.ok(tile, `(${col},${row}) is adjacent`);
    await clickAt(page, tile.screenX + 50, tile.screenY + 38);
    const after = await worldState(page);
    assert.deepEqual(after.player.hex, { x: col, y: row });
    return after;
}

test('same-page load restores moved exploration, visibility, scavenge and inventory exactly', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page, 2026);
        const startAudit = await audit(page);
        const startWorld = await worldState(page);
        const startInv = inventoryCheckpoint(startWorld);
        const rawStart = await saveRaw(page);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        await clickAt(page, tile.screenX + 50, tile.screenY + 38);
        const moved = await worldState(page);
        assert.deepEqual(moved.player.hex, { x: tile.col, y: tile.row });
        const movedAudit = await audit(page);
        assert.notDeepEqual(movedAudit.tiles, startAudit.tiles, 'movement changes explored/visited tile state');
        assert.notDeepEqual([movedAudit.currentHex.x, movedAudit.currentHex.y],
            [startAudit.currentHex.x, startAudit.currentHex.y]);
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawStart);
        assert.equal(load.record.status, 'committed', load.record.reason);
        const restored = await worldState(page);
        const restoredAudit = await audit(page);
        assert.deepEqual(restored.player.hex, { x: startAudit.currentHex.x, y: startAudit.currentHex.y });
        assert.deepEqual(restoredAudit, startAudit, 'per-tile explored/visited/visible/scavenge restored from independent audit');
        assert.deepEqual(inventoryCheckpoint(restored), startInv);
        assert.deepEqual(restored.visible.map((t) => [t.col, t.row]), startWorld.visible.map((t) => [t.col, t.row]));
        assert.equal((await state(page)).world.map.exploredTiles,
            startAudit.tiles.filter((t) => t.exploredState < 2).length);
        assert.equal((await state(page)).world.map.visibleTiles,
            startAudit.tiles.filter((t) => t.exploredState === 0).length);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('reloading the page into a differently randomized world restores saved terrain, exploration and scavenge; repeated load is idempotent', async () => {
    const first = await newPage(env);
    const second = await newPage(env);
    try {
        await openWorld(first.page, 2026);
        const startAudit = await audit(first.page);
        const raw = await saveRaw(first.page);
        // Change first page state before saving is reloaded elsewhere.
        const w = await worldState(first.page);
        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        await clickAt(first.page, tile.screenX + 50, tile.screenY + 38);

        // Second page uses a different seed, so its freshly generated terrain differs.
        await openWorld(second.page, 777);
        const freshAudit = await audit(second.page);
        assert.notDeepEqual(freshAudit.tiles.map((t) => t.code), startAudit.tiles.map((t) => t.code),
            'new world map randomization differs from saved terrain');
        const load1 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load1.record.status, 'committed', load1.record.reason);
        const loadedAudit = await audit(second.page);
        assert.equal(loadedAudit.mapName, startAudit.mapName);
        assert.deepEqual(loadedAudit.tiles, startAudit.tiles, 'saved terrain + per-tile explored/visited restored');
        assert.deepEqual(loadedAudit.visible, startAudit.visible);
        assert.deepEqual(loadedAudit.currentHex, startAudit.currentHex);
        assert.deepEqual(loadedAudit.tileScavenge, startAudit.tileScavenge);
        const loadedWorld = await worldState(second.page);
        assert.equal(loadedWorld.map.exploredTiles, startAudit.tiles.filter((t) => t.exploredState < 2).length);
        assert.equal(loadedWorld.map.visibleTiles, startAudit.tiles.filter((t) => t.exploredState === 0).length);

        const load2 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load2.record.status, 'committed', load2.record.reason);
        const loadedAgain = await audit(second.page);
        assert.deepEqual(loadedAgain, loadedAudit, 'second load does not reroll or duplicate anything');
        assert.deepEqual(pageErrorsOf(first), []);
        assert.deepEqual(pageErrorsOf(second), []);
    } finally {
        await first.context.close();
        await second.context.close();
    }
});

function pageErrorsOf(pair) { return pair.pageErrors; }

test('scavenging before/after saves restores bScavenged, lastUpdateHour, siteUids, site/ground item ownership and rewards', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page, 2026);
        const startAudit = await audit(page);
        const startInv = inventoryCheckpoint(await worldState(page));
        const rawBeforeScavenge = await saveRaw(page);

        // Move onto the cryo hex with a scavenge site pool.
        let w = await walkNeighbor(page, 20, 164);
        assert.equal(w.canScavenge, true);
        await clickAt(page, w.buttons.scavenge.x + w.buttons.scavenge.width / 2,
            w.buttons.scavenge.y + w.buttons.scavenge.height / 2);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null,
            'scavenge panel open');
        w = await worldState(page);
        assert.equal(w.scavengeUI.open, true);
        const siteEntry = w.scavengeUI.boxes.available.items.find((i) => i.id.startsWith('103.'));
        assert.ok(siteEntry);
        await clickAt(page, siteEntry.x + siteEntry.width / 2, siteEntry.y + siteEntry.height / 2);
        await waitWorld(page, () => {
            const ui = window.__neoPort.getState().world?.scavengeUI;
            return ui?.open === true && ui.selectedItems.length === 1;
        }, null, 'scavenge item selected');
        w = await worldState(page);
        assert.equal(w.scavengeUI.selectedItems.length, 1);
        const clickScav = async () => {
            const cur = await worldState(page);
            const b = cur.scavengeUI.buttons.confirm;
            assert.ok(cur.scavengeUI.open);
            await clickAt(page, b.x + 20, b.y + 15);
        };
        await clickScav();
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.type === 1, null,
            'scavenge first confirm');
        w = await worldState(page);
        assert.equal(w.scavengeUI.type, 1);
        const sitesBefore = [...w.scavengeUI.siteItemUids];
        await page.evaluate((ms) => window.__neoPort.debugScavengeSetNow(ms), w.scavengeUI.lastRewardMs + 100000000);
        await clickScav();
        await waitWorld(page, (expected) => {
            const ui = window.__neoPort.getState().world?.scavengeUI;
            return ui?.open === true && ui.siteItemUids.length === expected;
        }, sitesBefore.length - 1, 'scavenge site consumed');
        w = await worldState(page);
        assert.equal(w.scavengeUI.siteItemUids.length, sitesBefore.length - 1, 'one site consumed');
        await clickScav();
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === false, null,
            'scavenge panel closed');
        w = await worldState(page);
        assert.equal(w.scavengeUI.open, false);
        const afterScavengeAudit = await audit(page);
        const afterScavengeWorld = await worldState(page);
        const afterScavengeInv = inventoryCheckpoint(afterScavengeWorld);
        const key = '20,164';
        assert.equal(afterScavengeAudit.tileScavenge[key].bScavenged, true);
        assert.notEqual(afterScavengeAudit.tileScavenge[key].lastUpdateHour, null);
        assert.deepEqual(afterScavengeAudit.tileScavenge[key].siteUids, w.scavengeUI.siteItemUids);
        assert.ok(afterScavengeAudit.tileScavenge[key].site.items.every((item) =>
            afterScavengeAudit.tileScavenge[key].siteUids.includes(item.uid)));
        for (const uid of afterScavengeAudit.tileScavenge[key].siteUids) {
            assert.ok(afterScavengeInv.items.some((i) => i.uid === uid), `site uid ${uid} in inventory`);
        }
        assert.equal(afterScavengeAudit.tileScavenge[key].ground.container.defId, '93.4');
        const rawAfterScavenge = await saveRaw(page);

        // Mutate the live world by walking away, then restore before/after scavenge saves.
        const away = (await worldState(page)).ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(away);
        await clickAt(page, away.screenX + 50, away.screenY + 38);

        const loadBefore = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawBeforeScavenge);
        assert.equal(loadBefore.record.status, 'committed', loadBefore.record.reason);
        assert.deepEqual(await audit(page), startAudit, 'pre-scavenge save restores start exploration/scavenge');
        assert.deepEqual(inventoryCheckpoint(await worldState(page)), startInv);

        const loadAfter = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawAfterScavenge);
        assert.equal(loadAfter.record.status, 'committed', loadAfter.record.reason);
        assert.deepEqual(await audit(page), afterScavengeAudit, 'post-scavenge save restores scavenge marks/site/ground');
        assert.deepEqual(inventoryCheckpoint(await worldState(page)), afterScavengeInv);

        const loadAfterAgain = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawAfterScavenge);
        assert.equal(loadAfterAgain.record.status, 'committed', loadAfterAgain.record.reason);
        assert.deepEqual(await audit(page), afterScavengeAudit, 'repeat load does not refresh or duplicate scavenge items');
        assert.deepEqual(inventoryCheckpoint(await worldState(page)), afterScavengeInv);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
