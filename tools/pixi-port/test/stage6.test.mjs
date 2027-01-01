import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const parityDir = path.resolve(here, '../../pixi/parity');
const searchRefresh = JSON.parse(readFileSync(path.join(parityDir, 'search-refresh.json'), 'utf8'));
const searchPreview = JSON.parse(readFileSync(path.join(parityDir, 'search-preview.json'), 'utf8'));
const searchDrops = JSON.parse(readFileSync(path.join(parityDir, 'search-drops.json'), 'utf8'));
const reference = JSON.parse(readFileSync(path.join(parityDir, 'reference.json'), 'utf8'));

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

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
    else await page.waitForFunction((eventId) => window.__neoPort.getState().encounter?.encounterId === eventId, expected, { timeout: 8000 });
    return state(page);
}

async function openWorldNormal(page, opts = {}) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    let current = await state(page);
    const play = current.menu.buttons.find((b) => b.key === 'play');
    await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
    await waitPhase(page, 'newgame');
    for (const id of opts.skills ?? []) await clickBoxItem(page, 'newGame', id);
    current = await state(page);
    let confirm = current.newGame.buttons.confirm;
    await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    current = await state(page);
    if (current.phase === 'newgame') {
        confirm = current.newGame.buttons.confirm;
        await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    }
    await waitPhase(page, 'encounter');
    await clickBoxItem(page, 'encounter', '90.1');
    const queue = opts.randomQueue ?? [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
    await page.evaluate((q) => {
        window.__origRandom = window.__origRandom || Math.random;
        window.__rolls = q.slice();
        Math.random = () => (window.__rolls.length ? window.__rolls.shift() : 0.99);
    }, queue);
    await confirmEncounter(page, 12);
    await page.evaluate(() => {
        if (window.__origRandom) Math.random = window.__origRandom;
    });
    await confirmEncounter(page, 2117);
    await confirmEncounter(page, 2115);
    await seedRandom(page, opts.seed ?? 42);
    await confirmEncounter(page, 'world');
    return state(page);
}

async function clickScavengeButton(page) {
    const w = (await state(page)).world;
    const b = w.scavengeUI.buttons.confirm;
    assert.ok(w.scavengeUI.open, 'scavenge panel should be open');
    await clickAt(page, b.x + 20, b.y + 15);
}

async function clickPanelItem(page, boxKind, predicate) {
    const ui = (await state(page)).world.scavengeUI;
    const items = ui.boxes[boxKind].items;
    const item = items.find(predicate);
    assert.ok(item, `panel ${boxKind} item not found in ${JSON.stringify(items.map((i) => i.id))}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
    return item;
}

async function walkNeighbor(page, col, row) {
    const w = (await state(page)).world;
    if (w.player.hex.x === col && w.player.hex.y === row) return w;
    const tile = w.ring1.find((t) => t.col === col && t.row === row);
    assert.ok(tile, `(${col},${row}) is not an adjacent ring1 hex of ${JSON.stringify(w.player.hex)}`);
    await clickAt(page, tile.screenX + 50, tile.screenY + 38);
    const after = (await state(page)).world;
    assert.deepEqual(after.player.hex, { x: col, y: row }, 'adjacent walk should succeed');
    return after;
}

// ---------------------------------------------------------------------------

test('Scavenge site refresh matches search-refresh.json (13 steps) plus gate-roll and 300h-cap rules', async () => {
    const { page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const res = await page.evaluate((steps) => ({
        timeline: window.__neoPort.scavengeProbes.runRefreshTimeline(steps),
        custom: window.__neoPort.scavengeProbes.runCustomRefreshChecks(),
    }), searchRefresh.map((s) => s.step));

    for (let i = 0; i < searchRefresh.length; i++) {
        assert.deepEqual(res.timeline[i], { sites: searchRefresh[i].sites, updated: searchRefresh[i].updated }, `refresh step ${i}`);
    }
    assert.deepEqual(res.custom.gateFail, { sites: [], updated: null, rolls: 1, genCalls: 0 });
    assert.deepEqual(res.custom.innerFail, { sites: ['103.3'], updated: 2, rolls: 2, genCalls: 0 });
    assert.deepEqual(res.custom.cap300, { sitesLen: 5, updated: 401, rolls: 301, genCalls: 300 });
    assert.deepEqual(pageErrors, []);
});

test('Scavenge tool/skill/light probability preview matches 420 search-preview samples and 32 reference.json samples', async () => {
    const { page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const refSamples = Object.entries(reference)
        .filter(([k]) => k.startsWith('search/'))
        .map(([key, expected]) => ({ key, expected }));
    assert.equal(refSamples.length, 32);
    const res = await page.evaluate(({ rows, refs }) => ({
        preview: window.__neoPort.scavengeProbes.runSearchPreview(rows),
        ref: window.__neoPort.scavengeProbes.runReferenceSearchSamples(refs),
    }), { rows: searchPreview, refs: refSamples });

    const percent = (n) => Math.min(100, Math.max(0, Math.round(n * 100)));
    assert.equal(res.preview.length, 420);
    for (let i = 0; i < searchPreview.length; i++) {
        const row = searchPreview[i];
        const act = res.preview[i];
        assert.deepEqual([act.loot, act.safe, act.quiet], [row.loot, 1 - row.accident, 1 - row.creature].map(percent), `preview bars row ${i}`);
        assert.ok(Math.abs(act.lootChance - row.loot) < 1e-12, `lootChance row ${i}`);
        assert.ok(Math.abs(act.accidentChance - row.accident) < 1e-12, `accidentChance row ${i}`);
        assert.ok(Math.abs(act.creatureChance - row.creature) < 1e-12, `creatureChance row ${i}`);
        assert.deepEqual(act.bonusLoot, row.bonusLoot, `bonusLoot row ${i}`);
        assert.deepEqual(act.bonusAccidents, row.bonusAccidents, `bonusAccidents row ${i}`);
    }
    for (const r of res.ref) {
        assert.equal(r.actual.length, 3);
        for (let k = 0; k < 3; k++) {
            assert.ok(Math.abs(r.actual[k] - r.expectedProb[k]) < 1e-12, `${r.key} probability ${k}`);
        }
    }
    assert.deepEqual(pageErrors, []);
});

test('TreasureGroup.GenerateTreasure with contents/suppress/wear/bNested matches 25 search-drops samples with independent units', async () => {
    const { page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const inputs = searchDrops.map((row, idx) => ({
        table: row.table,
        mode: idx >= 6 && idx < 18 ? 'wear412' : 'half',
        targetId: row.items[0]?.id,
        condition: row.items[0]?.condition,
    }));
    const out = await page.evaluate((list) => window.__neoPort.scavengeProbes.runDropSamples(list), inputs);

    const contents = (items) => items.map((a) => [a.id, a.n, contents(a.inside ?? [])]);
    const firstInsideDesc = (items) => items.flatMap((a) => (a.inside ?? []).map((b) => b.description));
    assert.equal(out.length, 25);
    for (let i = 0; i < 6; i++) {
        assert.deepEqual(contents(out[i].items), contents(searchDrops[i].items), `drops contents table ${searchDrops[i].table}`);
        assert.deepEqual(firstInsideDesc(out[i].items), firstInsideDesc(searchDrops[i].items), `inside descriptions table ${searchDrops[i].table}`);
        assert.equal(out[i].instanceCount, out[i].unitSum, `every unit is a separate instance table ${searchDrops[i].table}`);
    }
    // Pill bottle 506 holds 20 independent pill instances grouped into two stacks of 10.
    const bottle = out.find((r) => r.table === '506');
    assert.equal(bottle.unitSum, 21);
    assert.equal(bottle.instanceCount, 21);

    for (let i = 6; i < 18; i++) {
        const orig = searchDrops[i].items[0];
        const first = out[i].items[0];
        assert.ok(first, `wear sample ${i} exists`);
        assert.equal(first.id, orig.id, `wear item id ${i}`);
        assert.equal(first.wears, orig.wears, `wears flag ${i}`);
        assert.equal(first.condition, orig.condition, `worn durability ${i}`);
        assert.equal(out[i].instanceCount, out[i].unitSum);
    }
    for (let i = 18; i < 25; i++) {
        const act = out[i].items;
        const exp = searchDrops[i].items;
        assert.deepEqual(act.map((a) => [a.id, a.identified, a.description]), exp.map((a) => [a.id, a.identified, a.description]), `identify table ${searchDrops[i].table}`);
    }
    assert.deepEqual(pageErrors, []);
});

test('Terrain initial ground loot and site pools generate on visible hexes without re-rolling on revisit or panel open', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let cur = await openWorldNormal(page, { seed: 2026 });
    let w = cur.world;
    const startHexKey = `${w.player.hex.x},${w.player.hex.y}`;

    // Initial ground loot exists on visible tiles and all instances live in ground containers.
    const groundEntries = Object.entries(w.inventory.ground).filter(([, g]) => g.items.length > 0);
    assert.ok(groundEntries.length > 0, 'visible terrain generated initial ground loot');
    assert.ok(Object.values(w.tileScavenge).some((t) => t.bScavenged));
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);

    // Walk to a visible loot-bearing adjacent hex if not already on one, then verify revisiting does not re-generate loot.
    let targetEntry = groundEntries.find(([k]) => k !== startHexKey && w.ring1.some((t) => `${t.col},${t.row}` === k && t.passable));
    if (targetEntry) {
        const [col, row] = targetEntry[0].split(',').map(Number);
        const targetKey = `${col},${row}`;
        w = await walkNeighbor(page, col, row);
        const firstVisitUids = (w.inventory.ground[targetKey]?.items ?? []).map((i) => i.uid).sort((a, b) => a - b);
        assert.ok(firstVisitUids.length > 0);
        // Walk back and forth (or updateVisibility via neighbor) to confirm bScavenged prevents regeneration.
        const home = w.ring1.find((t) => `${t.col},${t.row}` !== targetKey && t.passable);
        if (home) {
            await walkNeighbor(page, home.col, home.row);
            w = await walkNeighbor(page, col, row);
            const revisitUids = (w.inventory.ground[targetKey]?.items ?? []).map((i) => i.uid).sort((a, b) => a - b);
            assert.deepEqual(revisitUids, firstVisitUids, 'initial terrain ground loot is not regenerated on revisit');
        }
        assert.equal(w.tileScavenge[targetKey].bScavenged, true);
    }

    // Site pool exists at cryo hex (20,164) from initial scavenge table 575; opening/closing panel does not reroll it.
    w = await walkNeighbor(page, 20, 164);
    assert.equal(w.canScavenge, true);
    assert.equal(w.buttons.scavenge.visible, true);
    const siteIdsBefore = [...w.tileScavenge['20,164'].siteUids];
    assert.ok(siteIdsBefore.length > 0 && siteIdsBefore.length <= 5);

    // E opens tutorial encounter 42 (enc42 clone with enc69 image/desc).
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(150);
    cur = await state(page);
    let ui = cur.world.scavengeUI;
    assert.equal(ui.open, true);
    assert.equal(ui.id, 42);
    assert.equal(ui.image, 'EncTutScav02.png');
    assert.ok(ui.desc.startsWith('搜刮区域之前，你要先选中一个搜刮点'));
    assert.ok(ui.availItems.some((i) => i.id === '90.10'));
    assert.ok(ui.availItems.some((i) => i.id.startsWith('103.')));
    // Screen action buttons hidden while encounter panel is open.
    assert.equal(cur.world.buttons.wait.visible, false);

    // Esc closes safely without rerolling sites, spending AP or producing loot.
    const apBeforeEsc = cur.world.player.ap.left;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    cur = await state(page);
    assert.equal(cur.world.scavengeUI.open, false);
    assert.deepEqual(cur.world.siteItemUids ?? cur.world.scavengeUI.siteItemUids, ui.siteItemUids);
    assert.deepEqual(cur.world.tileScavenge['20,164'].siteUids, siteIdsBefore);
    assert.equal(cur.world.player.ap.left, apBeforeEsc);

    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Full world scavenge flow via real clicks: site selection, bars, guaranteed loot, site removal, AP cost and exit to map', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let cur = await openWorldNormal(page, { seed: 2026 });
    let w = await walkNeighbor(page, 20, 164);
    assert.equal(w.canScavenge, true);

    // Click scavenge HUD button -> encounter 42 with site items.
    await clickAt(page, w.buttons.scavenge.x + w.buttons.scavenge.width / 2, w.buttons.scavenge.y + w.buttons.scavenge.height / 2);
    w = (await state(page)).world;
    assert.equal(w.scavengeUI.open, true);
    assert.equal(w.scavengeUI.id, 42);

    // Select site item 103.11 (or any 103.x) via real pointer click on its icon.
    const siteEntry = w.scavengeUI.boxes.available.items.find((i) => i.id.startsWith('103.'));
    assert.ok(siteEntry);
    await clickAt(page, siteEntry.x + siteEntry.width / 2, siteEntry.y + siteEntry.height / 2);
    w = (await state(page)).world;
    assert.equal(w.scavengeUI.selectedItems.length, 1);
    assert.equal(w.scavengeUI.selectedItems[0].id, siteEntry.id);

    // Confirm site selection -> enters the site-specific TYPE_SCAVENGE encounter.
    await clickScavengeButton(page);
    w = (await state(page)).world;
    const siteEncId = w.scavengeUI.id;
    assert.notEqual(siteEncId, 42);
    assert.equal(w.scavengeUI.type, 1);
    assert.equal(w.scavengeUI.showScavengeBars, true);
    assert.ok(w.scavengeUI.preview && Number.isFinite(w.scavengeUI.preview.lootChance));

    // Force guaranteed reward clock branch (HandleScavengeResponse _loc14_ = true).
    await page.evaluate((ms) => window.__neoPort.debugScavengeSetNow(ms), w.scavengeUI.lastRewardMs + 100000000);
    const apBefore = w.player.ap.left;
    const sitesBefore = w.scavengeUI.siteItemUids;
    assert.ok(sitesBefore.length > 0);

    await clickScavengeButton(page);
    w = (await state(page)).world;
    assert.equal(w.scavengeUI.open, true, 'scavenge outcome encounter shown');
    const lastEv = w.scavengeUI.lastScavengeEvent;
    assert.equal(lastEv.outcomeSource, '搜寻保底掉落');
    assert.equal(w.player.ap.left, apBefore - 1, 'condition 99 m_fMovesLeft modifier deducts 1 AP');
    assert.equal(w.state.activeConditionIds.includes(99), false, 'bPermanent=1 condition 99 is not placed in aCurrentStates');
    assert.equal(w.scavengeUI.siteItemUids.length, sitesBefore.length - 1, 'one site removed from hex m_vScavengeItems');
    if (lastEv.rewards.length > 0) {
        assert.ok(w.scavengeUI.desc.startsWith('你发现了一些东西！'));
        const groundUids = w.inventory.ground[`${w.player.hex.x},${w.player.hex.y}`].items.map((i) => i.uid);
        for (const r of lastEv.rewards) assert.ok(groundUids.includes(r.uid), `reward uid ${r.uid} placed on ground`);
    } else {
        assert.ok(w.scavengeUI.desc.includes('这次什么也没找到。'));
    }

    // Outcome confirm returns to map (HandleResponse -> NullEnc 1 -> DM.NextEncounter queue empty).
    await clickScavengeButton(page);
    w = (await state(page)).world;
    assert.equal(w.scavengeUI.open, false);
    assert.equal((await state(page)).phase, 'world');

    // Site pool exhausted -> search button hidden and canScavenge false when no sites left.
    if (w.scavengeUI.siteItemUids.length === 0) {
        assert.equal(w.canScavenge, false);
        assert.equal(w.buttons.scavenge.visible, false);
    }
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
    assert.deepEqual(pageErrors, []);
    await context.close();
});


test('Search tools: ingredient property matching, preview bonus, IsCharged gating and m_dictUsedItems discharge/degrade', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let w = (await openWorldNormal(page, { seed: 77 })).world;
    w = await walkNeighbor(page, 20, 164);

    // Spawn crowbar 23.0 and flashlight 34.1, with battery refill 10.3 nested inside
    // battery pack 33.1 (format 10 in 33.1, format 23 pack in 34.1's contentIds).
    const ids = await page.evaluate(() => ({
        crowbar: window.__neoPort.debugSpawnGroundItem('23.0', 1).placed[0],
        flash: window.__neoPort.debugSpawnGroundItem('34.1', 1).placed[0],
        pack: window.__neoPort.debugSpawnGroundItem('33.1', 1).placed[0],
        battery: window.__neoPort.debugSpawnGroundItem('10.3', 1).placed[0],
    }));
    assert.ok(ids.crowbar > 0 && ids.flash > 0 && ids.pack > 0 && ids.battery > 0);
    const putBat = await page.evaluate(([b, pk]) => window.__neoPort.debugMoveItemToContainer(b, pk, { auto: true }), [ids.battery, ids.pack]);
    assert.equal(putBat.ok, true, JSON.stringify(putBat));
    const putPack = await page.evaluate(([pk, f]) => window.__neoPort.debugMoveItemToContainer(pk, f, { auto: true }), [ids.pack, ids.flash]);
    assert.equal(putPack.ok, true, JSON.stringify(putPack));

    // Enter house scavenge encounter 51 (same mechanics as site 103.0 -> 51).
    assert.equal(await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51)), true);
    await page.waitForTimeout(120);
    w = (await state(page)).world;
    let ui = w.scavengeUI;
    assert.equal(ui.type, 1);
    assert.ok(ui.availItems.some((i) => i.id === '23.0'), 'crowbar 23.0 matches ingredient 52 property rules');
    assert.ok(ui.availItems.some((i) => i.uid === ids.flash), 'charged flashlight 34.1 passes IsCharged for ingredient 49 rule');

    const baseLootChance = ui.preview.lootChance;
    const dmcCoeff = ui.dmcCoeff;
    // Move crowbar into selected box via UI click and verify +0.2*coeff loot bonus from enc 49.
    await clickPanelItem(page, 'available', (i) => i.id === '23.0');
    ui = (await state(page)).world.scavengeUI;
    assert.ok(ui.selectedItems.some((i) => i.id === '23.0'));
    assert.ok(Math.abs(ui.preview.lootChance - (baseLootChance + 0.2 * dmcCoeff)) < 1e-9, `crowbar preview bonus ${ui.preview.lootChance} vs ${baseLootChance}`);

    // Move crowbar back to available, select flashlight only.
    await clickPanelItem(page, 'selected', (i) => i.id === '23.0');
    await clickPanelItem(page, 'available', (i) => i.uid === ids.flash);
    ui = (await state(page)).world.scavengeUI;
    assert.deepEqual(ui.selectedItems.map((i) => i.uid), [ids.flash]);

    // Count 10.3 units inside the flashlight before searching.
    const countCharge = async () => {
        const inv = (await state(page)).world.inventory;
        const byUid = new Map(inv.items.map((i) => [i.uid, i]));
        let count = 0;
        const visit = (u) => {
            const it = byUid.get(u);
            if (!it) return;
            for (const c of it.contents) {
                const child = byUid.get(c);
                if (child?.defId === '10.3') count++;
                visit(c);
            }
        };
        visit(ids.flash);
        return count;
    };
    const chargeBefore = await countCharge();
    assert.ok(chargeBefore >= 1);
    const durBefore = w.inventory.items.find((i) => i.uid === ids.flash).durability;

    // Guaranteed loot clock -> deterministic discharge/degrade of m_dictUsedItems tool.
    await page.evaluate((ms) => window.__neoPort.debugScavengeSetNow(ms), ui.lastRewardMs + 100000000);
    const apBefore = w.player.ap.left;
    await clickScavengeButton(page);
    w = (await state(page)).world;
    const lastEv = w.scavengeUI.lastScavengeEvent;
    assert.ok(lastEv.dischargeToolUids.includes(ids.flash), 'used flashlight recorded in m_dictUsedItems');
    const chargeAfter = await countCharge();
    assert.equal(chargeAfter, chargeBefore - 1, 'Discharge(uses=1, hours=1) removed one 10.3 charge unit from contents');
    const durAfter = w.inventory.items.find((i) => i.uid === ids.flash)?.durability;
    assert.ok(durAfter !== undefined && Math.abs(durBefore - durAfter - 0.0001) < 1e-9, `EquipDegrade 0.0001/h applied: before ${durBefore}, after ${durAfter}`);
    assert.equal(w.player.ap.left, apBefore - 1);

    // Durability reaching 0 triggers ReplaceDegradedItem(1) without orphaning instances.
    const crow2 = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('23.0', 1).placed[0]);
    const broke = await page.evaluate((u) => window.__neoPort.debugToolWearForTest(u, 0.0005, 1, 0), crow2);
    assert.equal(broke, true);
    w = (await state(page)).world;
    assert.equal(w.inventory.items.some((i) => i.uid === crow2), false, 'broken crowbar replaced at durability 0');
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);

    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Accident conditions (67+68) cause real cut/bruise wounds; creature alert is explicit; 1327 crowbar branch & 90.10 exit work', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let w = (await openWorldNormal(page, { seed: 99 })).world;
    w = await walkNeighbor(page, 20, 164);

    // 1. Accident branch on encounter 51 (accidents = [100,102,103,104,1724], index 2 -> event 103 conditions 67,68).
    await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51));
    await page.evaluate(() => {
        window.__neoPort.debugScavengeSetNow(null);
        const q = [0.0, 0.42, 0.99]; // accident hit, index floor(0.42*5)=2 -> event 103, creature roll miss
        Math.random = () => (q.length ? q.shift() : 0.5);
    });
    await clickScavengeButton(page);
    w = (await state(page)).world;
    let ui = w.scavengeUI;
    assert.ok(ui.lastScavengeEvent.outcomeSource.includes('搜寻事故#103'), `expected accident 103, got ${ui.lastScavengeEvent.outcomeSource}`);
    assert.equal(ui.id, 103);
    assert.ok(ui.lastScavengeEvent.conditionsAdded.includes(67) && ui.lastScavengeEvent.conditionsAdded.includes(68));
    const woundSum = w.state.wounds.reduce((s, x) => ({ cut: s.cut + x.cut, blunt: s.blunt + x.blunt }), { cut: 0, blunt: 0 });
    assert.ok(woundSum.cut > 0, 'condition 67 WoundCut produced a real cut');
    assert.ok(woundSum.blunt > 0, 'condition 68 WoundBruise produced a real blunt bruise');
    assert.ok(w.scavengeUI.open);

    // Leave accident result via UI confirm button (panel must be visible/open).
    await page.evaluate(() => window.__neoPort.debugScavengeConfirm());
    w = (await state(page)).world;
    assert.equal(w.scavengeUI.open, false);

    // 2. Creature alert branch: desc warns and CreateTension spawns a real nearby creature.
    await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51));
    const creaturesBeforeAlert = (await state(page)).world.creatures.length;
    await page.evaluate(() => {
        const q = [0.99, 0.99, 0.0]; // no accident, no loot, creature chance roll hits
        Math.random = () => (q.length ? q.shift() : 0.5);
        window.__neoPort.debugScavengeConfirm();
    });
    w = (await state(page)).world;
    assert.ok(w.scavengeUI.desc.includes('你的行动可能警醒了附近的生物！'), w.scavengeUI.desc);
    assert.ok(w.creatures.length > creaturesBeforeAlert, 'CreateTension spawned real map creature(s)');
    assert.ok(w.creatures.some((c) => c.home.x === c.col && c.home.y === c.row), 'new creature home is its spawn tile');
    assert.ok(w.unsupported.some((u) => u.includes('CreateTension')));
    assert.equal(w.messages.some((m) => m.text.includes('生物警觉/CreateTension 未模拟')), false);
    await page.evaluate(() => window.__neoPort.debugScavengeClose());

    // 3. Locked garage intermediate event 1327: type 0 (no bars), crowbar ingredient opens 63, 90.10 returns to 42 without AP/site cost.
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('23.0', 1));
    assert.equal(await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(1327)), true);
    await page.waitForTimeout(120);
    ui = (await state(page)).world.scavengeUI;
    assert.equal(ui.type, 0);
    assert.equal(ui.showScavengeBars, false);
    assert.ok(ui.availItems.some((i) => i.id === '23.0'));

    const apBeforeGarage = (await state(page)).world.player.ap.left;
    await clickPanelItem(page, 'available', (i) => i.id === '23.0');
    await page.evaluate(() => window.__neoPort.debugScavengeConfirm());
    ui = (await state(page)).world.scavengeUI;
    assert.equal(ui.id, 63, 'crowbar 52 matches 1327 -> 63');
    assert.equal(ui.type, 1);

    // 63 has nItemsID=3 so it has no 90.10 token (data-driven pool check).
    assert.equal(ui.availItems.some((i) => i.id === '90.10'), false, '63 nItemsID=3 does not spawn 90.10 token');
    // Enter 51 (nItemsID=92 spawns 90.10) to test 90.10 leave path back to 42.
    await page.evaluate(() => window.__neoPort.debugScavengeEnterRow(51));
    await page.waitForTimeout(120);
    ui = (await state(page)).world.scavengeUI;
    const token = ui.availItems.find((i) => i.id === '90.10');
    assert.ok(token, '90.10 token available in 51 (itemsId 92)');
    await page.evaluate((key) => window.__neoPort.debugScavengeToggle(key), token.key);
    const sitesBeforeCancel = (await state(page)).world.scavengeUI.siteItemUids;
    await page.evaluate(() => window.__neoPort.debugScavengeConfirm());
    w = (await state(page)).world;
    assert.equal(w.scavengeUI.id, 42);
    assert.equal(w.scavengeUI.type, 0);
    assert.equal(w.player.ap.left, apBeforeGarage, '90.10 leave does not spend search AP');
    assert.deepEqual(w.scavengeUI.siteItemUids, sitesBeforeCancel, 'cancel does not remove sites');

    // 4. Gating by crippled arm (condition 186) and zero AP on map.
    await page.evaluate(() => window.__neoPort.debugScavengeClose());
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(186));
    await page.waitForTimeout(120);
    w = (await state(page)).world;
    assert.equal(w.canScavenge, false);
    assert.equal(w.buttons.scavenge.visible, false);
    await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(186));
    await page.waitForTimeout(120);
    w = (await state(page)).world;
    assert.equal(w.canScavenge, true, 'sites remain and arms restored so canScavenge true before AP=0 test');
    await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(0));
    await page.waitForTimeout(120);
    w = (await state(page)).world;
    assert.equal(w.canScavenge, false);
    assert.equal(w.buttons.scavenge.visible, false);
    await page.keyboard.press('KeyE');
    await page.waitForTimeout(80);
    assert.equal((await state(page)).world.scavengeUI.open, false);
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
