import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function clickAt(page, x, y) { await page.mouse.click(x, y); }
const worldState = (page) => state(page).then((s) => s.world);
const audit = (page) => page.evaluate(() => window.__neoPort.debugMapAudit());

async function openWorld(page, seed = 2026) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    let s = await state(page);
    let b = s.newGame.buttons.confirm;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') {
        b = s.newGame.buttons.confirm;
        await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    assert.ok(skill, 'newgame skill 90.1 present');
    await clickAt(page, skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page);
        b = s.encounter.button;
        await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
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
    return worldState(page);
}

async function walkNeighbor(page, col, row) {
    let w = await worldState(page);
    if (w.player.hex.x === col && w.player.hex.y === row) return w;
    const tile = w.ring1.find((t) => t.col === col && t.row === row);
    assert.ok(tile, `(${col},${row}) is adjacent to ${JSON.stringify(w.player.hex)}`);
    await clickAt(page, tile.screenX + 50, tile.screenY + 38);
    await waitWorld(page, ([x, y]) => {
        const p = window.__neoPort.getState().world?.player?.hex;
        return p?.x === x && p?.y === y;
    }, [col, row], 'walk to target hex');
    return worldState(page);
}

async function walkTo(page, col, row) {
    for (let step = 0; step < 8; step++) {
        let w = await worldState(page);
        if (w.player.hex.x === col && w.player.hex.y === row) return w;
        const cur = w.player.hex;
        const candidates = w.ring1.filter((t) => t.passable && t.barterTile === 0 &&
            Math.abs(t.col - col) + Math.abs(t.row - row) < Math.abs(cur.x - col) + Math.abs(cur.y - row));
        assert.ok(candidates.length > 0, `path toward (${col},${row}) from ${JSON.stringify(cur)}`);
        const tile = candidates[0];
        await clickAt(page, tile.screenX + 50, tile.screenY + 38);
        await waitWorld(page, ([x, y]) => {
            const p = window.__neoPort.getState().world?.player?.hex;
            return p?.x === x && p?.y === y;
        }, [tile.col, tile.row], `walk step to ${tile.col},${tile.row}`);
    }
    throw Error(`could not walk to (${col},${row})`);
}

async function saveRaw(page) {
    const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(saved.record.status, 'committed', saved.record.reason);
    return page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
}

async function waitWorld(page, predicate, arg, label, timeout = 4000) {
    try {
        await page.waitForFunction(predicate, arg, { timeout });
    } catch (error) {
        const st = await state(page);
        const w = st.world;
        throw new Error(`${label}: timed out after ${timeout}ms; scene=${JSON.stringify({
            phase: st.phase,
            world: w ? {
                hex: w.player.hex,
                scavengeUI: w.scavengeUI ? {
                    open: w.scavengeUI.open, id: w.scavengeUI.id, type: w.scavengeUI.type,
                    selected: w.scavengeUI.selectedItems?.length,
                    sites: w.scavengeUI.siteItemUids?.length,
                } : null,
                messages: w.messages.slice(-4),
            } : null,
        })}`);
    }
}

async function clickScavConfirm(page) {
    const w = await worldState(page);
    const b = w.scavengeUI.buttons.confirm;
    assert.ok(w.scavengeUI.open, 'scavenge panel must be open');
    await clickAt(page, b.x + 20, b.y + 15);
}

async function clickScavItem(page, boxKind, predicate) {
    const ui = (await worldState(page)).scavengeUI;
    const item = ui.boxes[boxKind].items.find(predicate);
    assert.ok(item, `panel ${boxKind} item not found in ${JSON.stringify(ui.boxes[boxKind].items.map((i) => i.id))}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
    return item;
}

async function openScavengePanel(page) {
    let w = await worldState(page);
    if (w.scavengeUI.open) return w;
    assert.equal(w.canScavenge, true, 'map scavenge action should be available');
    assert.equal(w.buttons.scavenge.visible, true);
    await clickAt(page, w.buttons.scavenge.x + w.buttons.scavenge.width / 2,
        w.buttons.scavenge.y + w.buttons.scavenge.height / 2);
    await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null, 'scavenge panel open');
    return worldState(page);
}

async function enterSite(page, sitePredicate = (i) => i.id.startsWith('103.') && i.id !== '103.10') {
    let w = await openScavengePanel(page);
    assert.equal(w.scavengeUI.id, 42);
    await clickScavItem(page, 'available', sitePredicate);
    await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.selectedItems?.length === 1,
        null, 'site selected');
    await clickScavConfirm(page);
    await waitWorld(page, () => {
        const ui = window.__neoPort.getState().world?.scavengeUI;
        return ui?.open === true && ui.type === 1;
    }, null, 'site scavenge entered');
    return worldState(page);
}

async function closeScavengePanel(page) {
    await page.keyboard.press('Escape');
    await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === false,
        null, 'scavenge panel closed');
    return worldState(page);
}

async function searchOnceGuaranteed(page) {
    let w = await enterSite(page);
    const sitesBefore = [...w.scavengeUI.siteItemUids];
    const apBefore = w.player.ap.left;
    await page.evaluate((ms) => window.__neoPort.debugScavengeSetNow(ms), w.scavengeUI.lastRewardMs + 100000000);
    await clickScavConfirm(page);
    await waitWorld(page, (expected) => {
        const ui = window.__neoPort.getState().world?.scavengeUI;
        return ui?.open === true && ui.siteItemUids.length === expected &&
            ui.lastScavengeEvent?.siteRemovedUid != null;
    }, sitesBefore.length - 1, 'scavenge outcome');
    w = await worldState(page);
    assert.equal(w.player.ap.left, apBefore - 1, 'condition 99 deducts exactly one AP');
    assert.equal(w.scavengeUI.lastScavengeEvent.apAfter, apBefore - 1);
    assert.equal(w.scavengeUI.siteItemUids.length, sitesBefore.length - 1);
    assert.equal(w.scavengeUI.lastScavengeEvent.siteRemovedUid !== null, true);
    await clickScavConfirm(page);
    await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === false,
        null, 'scavenge outcome closed');
    return worldState(page);
}

test('stage 63 repeated scavenging exhausts sites, refreshes across a day, and save/load keeps tutorial and scavenge state', async () => {
    const first = await newPage(env);
    const second = await newPage(env);
    try {
        const { page, context, pageErrors } = first;
        let w = await openWorld(page, 2026);
        const key = '20,165';
        w = await walkTo(page, 20, 165);
        assert.equal(w.current.terrain, '平原');
        // Force the visibility gate once with deterministic rolls so this tile's
        // initial site pool is generated before the cross-day refresh check.
        await page.evaluate(() => {
            window.__s63orig = Math.random;
            Math.random = () => 0;
            window.__neoPort.debugAdvanceDateHours(6);
            window.__neoPort.debugAdvanceWorldTurns(0);
            Math.random = window.__s63orig;
        });
        await page.waitForTimeout(120);
        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(5));
        await page.waitForTimeout(60);
        w = await worldState(page);
        const initialSites = w.tileScavenge[key].siteUids.length;
        assert.ok(initialSites >= 1 && initialSites <= 5, `initial site pool ${initialSites}`);
        assert.equal(w.canScavenge, true);
        assert.equal(w.tileScavenge[key].bScavenged, true);
        const firstHour = w.tileScavenge[key].lastUpdateHour;
        assert.notEqual(firstHour, null);

        // First search is the tutorial encounter 42 clone with encounter 69 image/desc.
        await openScavengePanel(page);
        w = await worldState(page);
        assert.equal(w.scavengeUI.image, 'EncTutScav02.png');
        assert.ok(w.scavengeUI.desc.startsWith('搜刮区域之前，你要先选中一个搜刮点'));
        await closeScavengePanel(page);

        // Real searches consume every initial site one by one.
        for (let i = 0; i < initialSites; i++) {
            w = await searchOnceGuaranteed(page);
            assert.equal(w.tileScavenge[key].siteUids.length, initialSites - i - 1);
            assert.equal(w.canScavenge, i < initialSites - 1);
            assert.equal(w.buttons.scavenge.visible, i < initialSites - 1);
        }
        assert.equal(w.canScavenge, false, 'exhausted site pool hides scavenge action');
        const afterExhaustAudit = await audit(page);
        assert.equal(afterExhaustAudit.tileScavenge[key].bScavenged, true);
        assert.deepEqual(afterExhaustAudit.tileScavenge[key].siteUids, []);
        assert.equal(afterExhaustAudit.tileScavenge[key].site.items.length, 0);

        // Cross a full day in two steps that change the time-of-day sheet, so
        // UpdateDate/UpdateVisibility runs UpdateScavengeItems hourly rolls.
        const beforeDay = w.tileScavenge[key].lastUpdateHour;
        const dayBefore = w.date.day;
        await page.evaluate(() => {
            window.__s63orig = Math.random;
            Math.random = () => 0;
            window.__neoPort.debugAdvanceDateHours(15);
            window.__neoPort.debugAdvanceWorldTurns(3);
            Math.random = window.__s63orig;
        });
        await page.waitForTimeout(150);
        w = await worldState(page);
        assert.notEqual(w.date.day, dayBefore, 'clock crossed into the next day');
        assert.ok(w.tileScavenge[key].lastUpdateHour > beforeDay, 'cross-day refresh updates lastUpdateHour');
        assert.ok(w.tileScavenge[key].siteUids.length > 1, 'hourly scavenge table refilled multiple sites');
        assert.ok(w.tileScavenge[key].siteUids.length <= 5 || w.tileScavenge[key].siteUids.length < 20,
            'refilled pool stays bounded by hourly batches');
        const refilled = [...w.tileScavenge[key].siteUids];
        const afterDayAudit = await audit(page);
        assert.deepEqual(afterDayAudit.tileScavenge[key].siteUids, refilled);
        assert.ok(afterDayAudit.tileScavenge[key].site.items.every((i) => refilled.includes(i.uid)));

        // AP was spent by the earlier searches; restore map AP to perform repeated post-refresh searches.
        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(5));
        await page.waitForTimeout(80);
        w = await worldState(page);
        assert.equal(w.canScavenge, true, 'refilled sites can be searched again on a later day');
        const repeatCount = Math.max(2, refilled.length - 1);
        let expectedSites = refilled.length;
        for (let i = 0; i < repeatCount && expectedSites > 1; i++) {
            w = await searchOnceGuaranteed(page);
            expectedSites -= 1;
            assert.equal(w.tileScavenge[key].siteUids.length, expectedSites, `repeated search ${i + 1}`);
        }
        assert.ok(expectedSites >= 1, 'repeated searches leave a site for save/load verification');
        assert.equal(w.canScavenge, true);
        const savedAudit = await audit(page);
        const savedWorld = await worldState(page);
        const savedInventory = {
            items: savedWorld.inventory.items, slots: savedWorld.inventory.slots,
            ground: savedWorld.inventory.ground, unplaced: savedWorld.inventory.unplaced,
        };
        const raw = await saveRaw(page);
        const parsed = JSON.parse(raw);
        assert.equal(parsed.objSG.snapshot.scavTutorialSeen, true, 'bScavTut persisted in save snapshot');

        // Fresh page load proves tutorial preference and scavenge markers are restored.
        await openWorld(second.page, 777);
        const load = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        const loaded = await worldState(second.page);
        assert.deepEqual(loaded.tileScavenge[key], savedWorld.tileScavenge[key]);
        assert.deepEqual(await audit(second.page), savedAudit);
        const loadedInventory = {
            items: loaded.inventory.items, slots: loaded.inventory.slots,
            ground: loaded.inventory.ground, unplaced: loaded.inventory.unplaced,
        };
        assert.deepEqual(loadedInventory, savedInventory);
        await openScavengePanel(second.page);
        const loadedUI = (await worldState(second.page)).scavengeUI;
        assert.notEqual(loadedUI.image, 'EncTutScav02.png', 'tutorial is not shown again after loading save');
        assert.equal(loadedUI.desc.startsWith('搜刮区域之前，你要先选中一个搜刮点'), false);
        assert.deepEqual(loadedUI.siteItemUids, savedWorld.tileScavenge[key].siteUids);
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(second.pageErrors, []);
        await context.close();
        await second.context.close();
    } finally {
        // contexts are closed in the success path; ensure failures do not leak browsers.
        await first.context.close().catch(() => {});
        await second.context.close().catch(() => {});
    }
});

test('stage 63 scavenge pool includes active camp items and light/time scaling changes preview bars', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page, 2026);
        const key = '20,164';
        w = await walkNeighbor(page, 20, 164);
        const campUid = w.camp.active?.uid;
        assert.ok(campUid, 'current tile has an active camp');
        const spawned = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('23.0', 1));
        assert.equal(spawned.placed.length, 1);
        const crowbarUid = spawned.placed[0];
        const moved = await page.evaluate(([uid, camp]) => window.__neoPort.debugMoveItemToContainer(uid, camp, { auto: true }),
            [crowbarUid, campUid]);
        assert.equal(moved.ok, true, JSON.stringify(moved));
        w = await worldState(page);
        const crowbar = w.inventory.items.find((i) => i.uid === crowbarUid);
        assert.equal(crowbar.location.containerUid, campUid, 'crowbar is inside the active camp, not inventory/ground');

        assert.equal(await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51)), true);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null, 'row 51 open');
        let ui = (await worldState(page)).scavengeUI;
        assert.equal(ui.id, 51);
        assert.equal(ui.type, 1);
        const dayPreview = { ...ui.preview };
        const dmc = ui.dmcCoeff;
        const baseDay = dayPreview.lootChance;
        assert.ok(ui.availItems.some((i) => i.id === '23.0' && i.uid === crowbarUid), 'camp crowbar is in scavenge pool');
        await clickScavItem(page, 'available', (i) => i.uid === crowbarUid);
        await waitWorld(page, (uid) => {
            const u = window.__neoPort.getState().world?.scavengeUI;
            return u?.open === true && u.selectedItems.some((i) => i.uid === uid);
        }, crowbarUid, 'camp crowbar selected');
        ui = (await worldState(page)).scavengeUI;
        assert.ok(Math.abs(ui.preview.lootChance - (baseDay + 0.2 * dmc)) < 1e-9,
            `camp tool preview bonus ${ui.preview.lootChance} vs ${baseDay}`);
        await closeScavengePanel(page);

        // Shift the clock to night and refresh visibility/time-of-day without spending time debt.
        const dayLight = await page.evaluate(() => window.__neoPort.debugCreatureCurrentLight());
        await page.evaluate(() => {
            window.__neoPort.debugAdvanceDateHours(17);
            window.__neoPort.debugAdvanceWorldTurns(0);
        });
        await page.waitForTimeout(120);
        w = await worldState(page);
        assert.equal(w.timeOfDay, 5, 'clock moved into night time-of-day bucket');
        const nightLight = await page.evaluate(() => window.__neoPort.debugCreatureCurrentLight());
        assert.ok(nightLight < dayLight, `night light ${nightLight} should be below day light ${dayLight}`);
        assert.equal(await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51)), true);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null, 'row 51 night open');
        ui = (await worldState(page)).scavengeUI;
        const nightPreview = { ...ui.preview };
        const minLight = w.player.minLightLevel;
        const dayScale = Math.min(1, dayLight / minLight);
        const nightScale = Math.min(1, nightLight / minLight);
        assert.ok(Math.abs(nightPreview.lootChance - baseDay * (nightScale / dayScale)) < 1e-9,
            `night loot preview ${nightPreview.lootChance} scales by light ${nightScale}/${dayScale}`);
        assert.ok(nightPreview.lootChance < baseDay);
        assert.ok(nightPreview.accidentChance > dayPreview.accidentChance, 'low light raises accident chance');
        assert.ok(nightPreview.creatureChance > dayPreview.creatureChance, 'low light raises creature chance');
        await closeScavengePanel(page);
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
        await context.close();
    } finally { await context.close().catch(() => {}); }
});

test('stage 63 scavenge ground capacity overflow keeps generated rewards tracked and reported', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page, 7);
        const key = '20,164';
        w = await walkNeighbor(page, 20, 164);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        assert.equal(groundKey, key);

        // Relocate pre-existing ground loot so capacity starts from an empty ground box.
        const preExisting = (w.inventory.ground[groundKey]?.items ?? []).map((i) => i.uid);
        if (preExisting.length > 0) {
            await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
            const destUid = (await worldState(page)).inventory.ground['5,5'].containerUid;
            assert.ok(destUid);
            for (const uid of preExisting) {
                const moved = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, destUid]);
                assert.equal(moved.ok, true, JSON.stringify(moved));
            }
        }
        // Four 280x120 corpses occupy most of the 400x580 ground grid; 120x40 sticks
        // and 20x20 batteries fill the remaining strips until placement overflows.
        const filled = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('16.1', 4));
        assert.equal(filled.placed.length, 4);
        assert.deepEqual(filled.unplaced, []);
        await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('13.0', 20));
        const small = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('10.3', 50));
        assert.ok(small.unplaced.length > 0, 'ground container is full before scavenging');

        // Enter a real type-1 site encounter and force the guaranteed loot branch with
        // a deterministic roll that generates loot but misses accident/creature rolls.
        let ui = (await enterSite(page)).scavengeUI;
        w = await worldState(page);
        const unplacedBefore = w.inventory.unplaced.length;
        const unplacedBeforeSet = new Set(w.inventory.unplaced);
        const sitesBefore = [...ui.siteItemUids];
        const apBefore = (await worldState(page)).player.ap.left;
        await page.evaluate((ms) => {
            window.__s63orig = Math.random;
            Math.random = () => 0.99;
            window.__neoPort.debugScavengeSetNow(ms);
        }, ui.lastRewardMs + 100000000);
        await clickScavConfirm(page);
        await waitWorld(page, (expected) => {
            const u = window.__neoPort.getState().world?.scavengeUI;
            return u?.open === true && u.siteItemUids.length === expected && u.lastScavengeEvent?.siteRemovedUid != null;
        }, sitesBefore.length - 1, 'overflow scavenge outcome');
        await page.evaluate(() => { Math.random = window.__s63orig; });
        w = await worldState(page);
        const ev = w.scavengeUI.lastScavengeEvent;
        assert.equal(ev.outcomeSource, '搜寻保底掉落');
        assert.equal(ev.rewards.length, 0, 'no reward fits the full ground container');
        assert.deepEqual(ev.placedRewardUids, []);
        const newUnplaced = w.inventory.unplaced.filter((uid) => !unplacedBeforeSet.has(uid));
        assert.ok(newUnplaced.length > 0, 'overflow rewards remain tracked as unplaced');
        const overflowItem = w.inventory.items.find((i) => i.uid === newUnplaced[0]);
        assert.equal(overflowItem.defId, '26.4');
        assert.equal(overflowItem.unplaced, true);
        assert.deepEqual(overflowItem.location, { kind: 'none' });
        assert.ok(w.messages.some((m) => m.text.includes('地面没有足够空间放置')), 'overflow message reported');
        assert.ok(w.unsupported.some((u) => u.includes('搜寻奖励') && u.includes('地面容量不足')));
        assert.equal(w.player.ap.left, apBefore - 1);
        assert.equal(w.scavengeUI.siteItemUids.length, sitesBefore.length - 1);
        for (const uid of w.inventory.unplaced) {
            const item = w.inventory.items.find((i) => i.uid === uid);
            assert.equal(item.unplaced, true);
            assert.deepEqual(item.location, { kind: 'none' });
        }
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
        await context.close();
    } finally { await context.close().catch(() => {}); }
});

test('stage 63 scavenge creature alert redirects nearby AI home, otherwise CreateTension spawns and penalizes reward clock', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page, 2026);
        const key = '20,164';
        w = await walkNeighbor(page, 20, 164);
        const neighbor = w.ring1.find((t) => t.passable && (t.col !== 20 || t.row !== 164));
        assert.ok(neighbor, 'passable adjacent tile for AI spawn');
        const spawn = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(1, x, y, []),
            [neighbor.col, neighbor.row]);
        assert.ok(spawn, 'adjacent creature spawned');
        const creatureId = spawn.id;
        w = await worldState(page);
        let creature = w.creatures.find((c) => c.id === creatureId);
        assert.deepEqual(creature.home, { x: neighbor.col, y: neighbor.row });

        // Branch 1: eligible nearby AI (moraleHidden >= 0) gets m_tilHome redirected.
        assert.equal(await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51)), true);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null, 'row 51 alert open');
        let ui = (await worldState(page)).scavengeUI;
        const rewardBefore = ui.lastRewardMs;
        const creatureCountBefore = w.creatures.length;
        await page.evaluate(() => {
            window.__s63orig = Math.random;
            const q = [0.99, 0.99, 0.0]; // accident miss, loot miss, creature alert hit
            Math.random = () => (q.length ? q.shift() : 0.5);
        });
        await clickScavConfirm(page);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true &&
            window.__neoPort.getState().world.scavengeUI.id !== 51, null, 'row 51 alert outcome');
        await page.evaluate(() => { Math.random = window.__s63orig; });
        w = await worldState(page);
        assert.ok(w.scavengeUI.desc.includes('你的行动可能警醒了附近的生物！'), w.scavengeUI.desc);
        creature = w.creatures.find((c) => c.id === creatureId);
        assert.deepEqual(creature.home, { x: 20, y: 164 }, 'nearby AI home redirected to player hex');
        assert.equal(w.creatures.length, creatureCountBefore, 'redirect branch does not spawn new creatures');
        assert.equal(rewardBefore - w.scavengeUI.lastRewardMs, 30000, 'no-loot search subtracts 30s; redirect adds no spawn penalty');
        assert.equal(w.unsupported.some((u) => u.includes('CreateTension')), false, 'CreateTension not called when AI redirected');
        await page.evaluate(() => window.__neoPort.debugScavengeClose());
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === false, null, 'row 51 closed');

        // Branch 2: nearby AI with negative m_fMoraleHidden (condition 150) is skipped,
        // so CreateTension runs, spawns creatures, and subtracts 30s per spawned creature.
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [150] }), creatureId);
        w = await worldState(page);
        assert.deepEqual(w.creatures.find((c) => c.id === creatureId).conditions, [150]);
        assert.equal(await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51)), true);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null, 'row 51 tension open');
        ui = (await worldState(page)).scavengeUI;
        const rewardBeforeTension = ui.lastRewardMs;
        const countBeforeTension = w.creatures.length;
        await page.evaluate(() => {
            window.__s63orig = Math.random;
            const q = [0.99, 0.99, 0.0, 0.99, 0.5]; // alert hit, candidate tile last, source roll
            Math.random = () => (q.length ? q.shift() : 0.5);
        });
        await clickScavConfirm(page);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true &&
            window.__neoPort.getState().world.scavengeUI.id !== 51, null, 'row 51 tension outcome');
        await page.evaluate(() => { Math.random = window.__s63orig; });
        w = await worldState(page);
        assert.ok(w.scavengeUI.desc.includes('你的行动可能警醒了附近的生物！'), w.scavengeUI.desc);
        const createdCount = w.creatures.length - countBeforeTension;
        assert.ok(createdCount > 0, 'CreateTension spawned real creature(s)');
        const rewardDelta = rewardBeforeTension - w.scavengeUI.lastRewardMs;
        assert.equal(rewardDelta, 30000 * (1 + createdCount), 'no-loot 30s plus DM.CreateTension 0.5min per spawned creature');
        assert.ok(w.unsupported.some((u) => u.includes('CreateTension')));
        assert.ok(w.creatures.some((c) => c.id !== creatureId && c.home.x === c.col && c.home.y === c.row));
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
        await context.close();
    } finally { await context.close().catch(() => {}); }
});
