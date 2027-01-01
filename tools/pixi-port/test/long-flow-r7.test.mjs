import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';
import { playPriorityVictoryBattle, openItemsAndDoubleClick, closeInventoryPanel } from './victory-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const clickAt = (page, x, y, opts) => page.mouse.click(x, y, opts);
const worldState = (page) => state(page).then((s) => s.world);
const audit = (page) => page.evaluate(() => window.__neoPort.debugMapAudit());
const tilePos = (w, col, row) => ({
    screenX: col * 160 + (row % 2 !== 0 ? 80 : 0) - w.camera.scrollX,
    screenY: row * 20 - w.camera.scrollY,
});

function hexDistance(a, b) {
    const ax = a[0] * 2 + (a[1] % 2 === 0 ? 0 : 1);
    const ay = a[1];
    const bx = b[0] * 2 + (b[1] % 2 === 0 ? 0 : 1);
    const by = b[1];
    let dx = Math.abs(ax - bx);
    let dy = Math.abs(ay - by);
    dy -= dy > dx ? dx : dy;
    dy /= 2;
    return dx + dy;
}

function neighbors(x, y) {
    const out = [];
    for (let dx = -2; dx <= 2; dx++) {
        for (let dy = -3; dy <= 3; dy++) {
            if (dx === 0 && dy === 0) continue;
            if (hexDistance([x, y], [x + dx, y + dy]) === 1) out.push([x + dx, y + dy]);
        }
    }
    return out;
}

const RUIN_CODES = new Set([7, 9, 11, 15]);
async function findRuinApproach(page) {
    const a = await audit(page);
    const byPos = new Map(a.tiles.map((t) => [`${t.col},${t.row}`, t]));
    for (const ruin of a.tiles) {
        if (!ruin.passable || !RUIN_CODES.has(ruin.code)) continue;
        for (const [nx, ny] of neighbors(ruin.col, ruin.row)) {
            const approach = byPos.get(`${nx},${ny}`);
            if (approach && approach.passable && !approach.barterTile && !RUIN_CODES.has(approach.code)) {
                return { ruin, approach };
            }
        }
    }
    return null;
}

async function clickTile(page, col, row) {
    const w = await worldState(page);
    const pos = tilePos(w, col, row);
    await clickAt(page, pos.screenX + 80, pos.screenY + 38);
}

async function waitWorld(page, predicate, arg, label, timeout = 15000) {
    try {
        await page.waitForFunction(predicate, arg, { timeout });
    } catch {
        const st = await state(page);
        throw new Error(`${label}: timeout; ${JSON.stringify({
            phase: st.phase, hex: st.world?.player.hex,
            encounter: st.encounter?.encounterId ?? null,
            scav: st.world?.scavengeUI?.open ?? false,
            messages: st.world?.messages?.slice(-3),
        })}`);
    }
}

async function dragMouse(page, from, to) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.waitForTimeout(70);
    await page.mouse.up();
    await page.waitForTimeout(180);
}

async function clickScavengeConfirm(page) {
    const cur = await worldState(page);
    assert.ok(cur.scavengeUI.open);
    const b = cur.scavengeUI.buttons.confirm;
    await clickAt(page, b.x + 20, b.y + 15);
}

async function walkAdjacent(page, label) {
    let w = await worldState(page);
    if (w.player.ap.left <= 0) {
        const waitBtn = w.buttons.wait;
        assert.ok(waitBtn && waitBtn.visible !== false, `${label}: wait button available`);
        await clickAt(page, waitBtn.x + waitBtn.width / 2, waitBtn.y + waitBtn.height / 2);
        await page.waitForTimeout(200);
        w = await worldState(page);
    }
    const mapAudit = await audit(page);
    const target = mapAudit.tiles.find((t) => t.passable && !t.barterTile &&
        hexDistance([t.col, t.row], [w.player.hex.x, w.player.hex.y]) === 1);
    assert.ok(target, `${label}: adjacent passable tile available`);
    const pos = tilePos(w, target.col, target.row);
    const before = { ...w.player.hex };
    await clickAt(page, pos.screenX + 50, pos.screenY + 38);
    await waitWorld(page, ([x, y]) => {
        const p = window.__neoPort.getState().world?.player.hex;
        return p && p.x === x && p.y === y;
    }, [target.col, target.row], `${label}: move to (${target.col},${target.row})`);
    const moved = await worldState(page);
    assert.notDeepEqual(moved.player.hex, before, `${label}: real map move changes hex`);
    return { moved, target, before };
}

const flowCheckpoint = (w) => JSON.parse(JSON.stringify({
    eventQueue: {
        pendingWorldEncounter: w.pendingWorldEncounter,
        pendingEncounters: w.pendingEncounters,
        combatEncounterQueue: w.combatEncounterQueue,
    },
    conditions: w.state.conditions,
    wounds: w.wounds,
    itemUids: w.inventory.items.map((i) => [i.uid, i.defId]).sort((a, b) => a[0] - b[0]),
    inventory: w.inventory,
    camp: {
        tileCampUids: w.camp.tileCampUids,
        availCampUids: w.camp.availCampUids,
        activeUid: w.camp.active?.uid ?? null,
        markers: w.camp.markers,
        rememberedIndices: w.camp.rememberedIndices,
        currentHexMarked: w.camp.currentHexMarked,
    },
    triggers: {
        consumedTriggers: w.consumedTriggers,
        remainingTriggerCount: w.remainingTriggerCount,
        randTriggerAreas: w.randTriggerAreas,
    },
    time: {
        date: w.date,
        turns: w.turns,
        movesLeft: w.player.ap.left,
        tileScavenge: w.tileScavenge,
    },
    history: {
        visited: w.state.visited,
        transitions: w.state.transitions,
        visits: w.state.visits,
        leftFacility: w.state.leftFacility,
        immunities: w.state.immunities,
    },
    messages: w.messages,
    lastMove: w.lastMove,
    groundByHex: w.groundByHex,
    creatures: w.creatures,
    battle: w.battle,
    battleLastAIDeath: w.battleLastAIDeath,
    battleLastExit: w.battleLastExit,
    battleRoundLog: w.battleRoundLog,
    battleLastResponse: w.battleLastResponse,
    money: w.texts.money,
    knownRecipes: w.state.knownRecipes,
}));

async function saveFaultCompare(page, label) {
    const before = flowCheckpoint(await worldState(page));
    const storageBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
    const faulted = await page.evaluate(() => window.__neoPort.debugSaveGame({ fault: 'write-fail' }));
    assert.equal(faulted.record.status, 'rolled-back', `${label}: faulted save rolls back`);
    assert.deepEqual(flowCheckpoint(await worldState(page)), before, `${label}: faulted save leaves world unchanged`);
    assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), storageBefore,
        `${label}: faulted save restores previous save bytes`);
    const retry = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(retry.record.status, 'committed', retry.record.reason);
    const direct = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(direct.record.status, 'committed', direct.record.reason);
    assert.equal(retry.save.raw, direct.save.raw, `${label}: failed retry equals direct save success`);
    assert.deepEqual(flowCheckpoint(await worldState(page)), before, `${label}: successful save leaves world unchanged`);
    return { raw: retry.save.raw, before };
}

async function loadRefreshCompare(env, page, seed, raw, before, label) {
    const second = await newPage(env);
    try {
        await openWorldSeeded(env, second.page, seed);
        const load = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        assert.deepEqual(flowCheckpoint(await worldState(second.page)), before, `${label}: refresh load restores full flow checkpoint`);
        const resave = await second.page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(resave.record.status, 'committed', resave.record.reason);
        assert.equal(resave.save.raw, raw, `${label}: resave after load equals saved bytes`);
        const again = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(again.record.status, 'committed', again.record.reason);
        assert.deepEqual(flowCheckpoint(await worldState(second.page)), before, `${label}: repeated load is idempotent`);
        assert.deepEqual(second.pageErrors, []);
        return second;
    } catch (error) {
        await second.context.close();
        throw error;
    }
}

test('R7-06 long flow 1: move -> world story response -> real scavenge + camp reward -> faulted save/retry -> refresh/load -> continue move', async () => {
    const { page, context, pageErrors } = await newPage(env);
    let second = null;
    try {
        await openWorldSeeded(env, page, 2026);
        // Real map move before the story encounter.
        const firstMove = await walkAdjacent(page, 'initial move');
        assert.equal(firstMove.moved.lastMove.result, 'moved');

        // World story encounter 67 via real map click and real response UI.
        const spot = await findRuinApproach(page);
        assert.ok(spot);
        await page.evaluate(([tx, ty]) => window.__neoPort.debugTeleportPlayerForTest(tx, ty),
            [spot.approach.col, spot.approach.row]);
        await clickTile(page, spot.ruin.col, spot.ruin.row);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 67);
        let st = await state(page);
        const storyQueue = {
            currentId: st.world.pendingWorldEncounter.currentId,
            encounterIds: st.world.pendingWorldEncounter.encounterIds,
            triggerIds: st.world.pendingWorldEncounter.triggerIds,
            triggerNames: st.world.pendingWorldEncounter.triggerNames,
        };
        assert.deepEqual(storyQueue.encounterIds, [67]);
        assert.deepEqual(storyQueue.triggerIds, [12]);
        const beforeConfirmFault = flowCheckpoint(await worldState(page));
        const confirmFault = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([], { fault: 'apply-throw' }));
        assert.equal(confirmFault.ok, false);
        assert.match(confirmFault.reason, /apply 异常（故障注入）/);
        assert.deepEqual(flowCheckpoint(await worldState(page)), beforeConfirmFault,
            'faulted encounter response keeps pending 67 and all world state intact');
        assert.equal((await state(page)).encounter.encounterId, 67);
        const btn = st.encounter.button;
        await clickAt(page, btn.x + btn.width / 2, btn.y + btn.height / 2);
        await waitWorld(page, () => {
            const s = window.__neoPort.getState();
            return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
        }, null, 'story 67 confirm');
        let w = await worldState(page);
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.consumedTriggers.includes(12), true);
        assert.ok(w.state.visited.includes(67));
        assert.equal(w.state.transitions.at(-1).targetId, 1);

        // Real scavenge UI flow at the cryo hex with a counted Math.random draw cursor.
        await page.evaluate(() => window.__neoPort.debugTeleportPlayerForTest(20, 164));
        w = await worldState(page);
        assert.equal(w.canScavenge, true);
        await clickAt(page, w.buttons.scavenge.x + w.buttons.scavenge.width / 2,
            w.buttons.scavenge.y + w.buttons.scavenge.height / 2);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null, 'scavenge open');
        w = await worldState(page);
        const siteEntry = w.scavengeUI.boxes.available.items.find((i) => i.id.startsWith('103.'));
        assert.ok(siteEntry);
        await clickAt(page, siteEntry.x + siteEntry.width / 2, siteEntry.y + siteEntry.height / 2);
        await waitWorld(page, () => {
            const ui = window.__neoPort.getState().world?.scavengeUI;
            return ui?.open === true && ui.selectedItems.length === 1;
        }, null, 'scavenge select');
        await page.evaluate(() => {
            window.__scavOrigRandom = Math.random;
            window.__scavDraws = 0;
            Math.random = () => { window.__scavDraws += 1; return window.__scavOrigRandom(); };
        });
        await clickScavengeConfirm(page);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.type === 1, null, 'scavenge first confirm');
        w = await worldState(page);
        const sitesBefore = [...w.scavengeUI.siteItemUids];
        await page.evaluate((ms) => window.__neoPort.debugScavengeSetNow(ms), w.scavengeUI.lastRewardMs + 100000000);
        await clickScavengeConfirm(page);
        await waitWorld(page, (expected) => {
            const ui = window.__neoPort.getState().world?.scavengeUI;
            return ui?.open === true && ui.siteItemUids.length === expected;
        }, sitesBefore.length - 1, 'scavenge site consumed');
        await clickScavengeConfirm(page);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === false, null, 'scavenge closed');
        const scavengeDraws = await page.evaluate(() => {
            Math.random = window.__scavOrigRandom;
            return window.__scavDraws;
        });
        assert.ok(scavengeDraws > 0, 'scavenge RNG cursor recorded');
        w = await worldState(page);
        const scavKey = '20,164';
        const tileScav = w.tileScavenge[scavKey];
        assert.equal(tileScav.bScavenged, true);
        assert.notEqual(tileScav.lastUpdateHour, null);
        assert.deepEqual(tileScav.siteUids, w.scavengeUI.siteItemUids);

        // Camp + ground reward via encounter 2215 (debug world encounter setup; save/load remains real).
        await page.evaluate(() => window.__neoPort.debugSetMoney(25));
        const begin2215 = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
        assert.deepEqual(begin2215, { ok: true });
        const confirm2215 = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([]));
        assert.equal(confirm2215.ok, true, confirm2215.reason);
        w = await worldState(page);
        // Scavenge's Creature.GetCamp().GetItems() lazily creates the tile default camp
        // (12.1) during teleport fixture; encounter 2215 adds its own camp reward (12.11).
        assert.equal(w.camp.tileCampUids.length, 2, 'lazy default camp plus encounter 2215 camp reward');
        const campUid = w.camp.tileCampUids.find((uid) =>
            w.inventory.items.find((i) => i.uid === uid)?.defId === '12.11');
        const defaultCampUid = w.camp.tileCampUids.find((uid) => uid !== campUid);
        const groundReward = w.inventory.ground[scavKey].items.find((i) => i.defId === '26.16');
        assert.ok(campUid && defaultCampUid && groundReward);
        assert.ok(w.inventory.items.some((i) => i.uid === campUid && i.defId === '12.11'));
        assert.ok(w.inventory.items.some((i) => i.uid === defaultCampUid && i.defId === '12.1'));
        assert.equal(w.texts.money, '$5.00');

        // Faulted save vs direct success, then refresh/load and continue with a real map move.
        const { raw, before } = await saveFaultCompare(page, 'flow 1 save');
        const savedEvidence = {
            storyQueue,
            rngCursor: { scavengeDraws, saveLoadCursor: 0 },
            conditions: before.conditions,
            wounds: before.wounds,
            itemUids: before.itemUids,
            camp: before.camp,
            triggers: before.triggers,
            time: before.time,
            scavengeRewardMs: w.scavengeUI.lastRewardMs,
        };
        assert.equal(savedEvidence.triggers.consumedTriggers.includes(12), true);
        assert.equal(savedEvidence.camp.tileCampUids.length, 2);
        assert.ok(savedEvidence.camp.tileCampUids.includes(campUid));
        assert.ok(savedEvidence.camp.tileCampUids.includes(defaultCampUid));
        assert.ok(savedEvidence.itemUids.some(([uid]) => uid === campUid));
        assert.ok(savedEvidence.itemUids.some(([uid]) => uid === groundReward.uid));
        assert.ok(savedEvidence.time.tileScavenge[scavKey].lastUpdateHour !== null);

        second = await loadRefreshCompare(env, page, 777, raw, before, 'flow 1');
        const afterLoad = await worldState(second.page);
        assert.equal(afterLoad.pendingWorldEncounter, null);
        assert.deepEqual(afterLoad.pendingEncounters, []);
        assert.deepEqual(afterLoad.combatEncounterQueue, []);
        assert.equal(afterLoad.consumedTriggers.includes(12), true);
        assert.ok(afterLoad.state.visited.includes(67));
        assert.deepEqual(afterLoad.tileScavenge[scavKey].siteUids, w.tileScavenge[scavKey].siteUids);
        assert.equal(afterLoad.camp.tileCampUids.includes(campUid), true);
        assert.ok(afterLoad.inventory.items.some((i) => i.uid === groundReward.uid && i.defId === '26.16'));
        const homeBefore = (await audit(second.page)).campHomeHex.find(([uid]) => uid === campUid);
        assert.ok(homeBefore, 'camp home hex recorded before continuing move');
        const moved = await walkAdjacent(second.page, 'flow 1 continue');
        assert.equal(moved.moved.lastMove.result, 'moved');
        assert.equal(moved.moved.state.alive, true);
        const movedAudit = await audit(second.page);
        assert.deepEqual(movedAudit.campHomeHex.find(([uid]) => uid === campUid), homeBefore,
            'camp reward remains bound to its original hex after moving away');
        assert.ok(moved.moved.inventory.items.some((i) => i.uid === campUid && i.defId === '12.11'));
        assert.ok(moved.moved.inventory.items.some((i) => i.uid === groundReward.uid && i.defId === '26.16'));
        assert.equal(moved.moved.consumedTriggers.includes(12), true);
        assert.equal(moved.moved.pendingWorldEncounter, null);
        assert.deepEqual(pageErrors, []);
    } finally {
        if (second) await second.context.close();
        await context.close();
    }
});

test('R7-06 long flow 2: contact battle -> AI death/corpse drop -> pickup -> real medical UI -> real shop sale -> faulted save/load refresh -> continue', async () => {
    const { page, context, pageErrors } = await newPage(env);
    let second = null;
    try {
        let w = await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => {
            let v = 2026 >>> 0;
            Math.random = () => {
                v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
                return v / 4294967296;
            };
        });
        // R4-06 weapon+condition fixture battle (normal-condition victory is covered by R7-04).
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        const weaponUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('21.3')))[0];
        assert.equal((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), weaponUid)).ok, true);
        for (let i = 0; i < 8; i++) {
            w = await worldState(page);
            if (w.player.attackMode.id === 8) break;
            await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
        }
        w = await worldState(page);
        assert.equal(w.player.attackMode.id, 8);
        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
        await page.evaluate(([id]) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), [creature.id]);
        await clickAt(page, tile.screenX + 50, tile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().world?.buttons?.encounter?.visible === true, null, { timeout: 4000 });
        await clickWorldButton(page, 'encounter');
        await waitWorld(page, () => window.__neoPort.getState().world?.battlePanel?.open === true, null, 'battle panel open');
        const PRIORITY = ['90.33', '90.36', '90.40', '90.32', '90.34', '90.70', '90.50'];
        const { rounds, finalResponse } = await playPriorityVictoryBattle(page, {
            creatureId: creature.id, priority: PRIORITY, maxRounds: 45,
        });
        assert.ok(rounds.length > 0);
        w = await worldState(page);
        const battleRng = w.battleDebug.lastTransaction
            ? { rngDraws: w.battleDebug.lastTransaction.rngDraws,
                rngCommitted: w.battleDebug.lastTransaction.rngCommitted,
                rngCursor: w.battleDebug.lastTransaction.rngCursor,
                action: w.battleDebug.lastTransaction.action }
            : null;
        assert.ok(battleRng && battleRng.rngCursor > 0, 'battle transaction RNG cursor recorded');
        const death = w.battleLastAIDeath;
        assert.ok(death && death.battleAfter.closed === true);
        assert.ok(finalResponse);
        const corpseDrop = death.drops.find((d) => d.defId === '16.1');
        assert.ok(corpseDrop);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        assert.ok((w.inventory.ground[groundKey]?.items ?? []).some((i) => i.uid === corpseDrop.uid));
        if (w.battlePanel.open) {
            await clickWorldButton(page, 'mainMap');
            await waitWorld(page, () => window.__neoPort.getState().world?.battlePanel?.open === false, null,
                'battle panel closed before item pickup', 20000);
        }
        w = await worldState(page);
        assert.equal(w.battlePanel.open, false);
        assert.equal(w.inventoryUI.mode, 'none');

        // Pickup corpse through real item UI double-click.
        const picked = await openItemsAndDoubleClick(page, corpseDrop.uid);
        w = picked.world;
        const corpseInst = w.inventory.items.find((i) => i.uid === corpseDrop.uid);
        assert.notEqual(corpseInst.location.kind, 'container');
        assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
        await closeInventoryPanel(page);

        // Real medical UI: set a wound fixture, spawn bandage on ground, select wound 104, drag bandage to socket.
        await page.evaluate(() => {
            window.__neoPort.debugSetWoundFieldsForTest(104,
                { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.1, pain: 0.2, staunched: false });
        });
        const bandageUid = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('4.2', 1).placed[0]);
        await clickWorldButton(page, 'conditions');
        await page.waitForFunction((uid) => {
            const ui = window.__neoPort.getState().world?.inventoryUI;
            return ui?.mode === 'health' && ui.items.some((i) => i.uid === uid);
        }, bandageUid, { timeout: 20000 });
        await page.waitForTimeout(450);
        w = await worldState(page);
        let ui = w.inventoryUI;
        const woundRect = ui.woundSlots.find((s) => s.id === 104).rect;
        await clickAt(page, woundRect.x + woundRect.w / 2, woundRect.y + woundRect.h / 2);
        ui = (await worldState(page)).inventoryUI;
        assert.equal(ui.selectedWoundId, 104);
        const bandageMeta = ui.items.find((i) => i.uid === bandageUid && i.source === 'ground');
        assert.ok(bandageMeta, 'ground bandage visible in real health UI');
        await dragMouse(page, { x: bandageMeta.hitX + bandageMeta.hitW / 2, y: bandageMeta.hitY + bandageMeta.hitH / 2 },
            { x: woundRect.x + woundRect.w / 2, y: woundRect.y + woundRect.h / 2 });
        w = await worldState(page);
        const bandageInst = w.inventory.items.find((i) => i.uid === bandageUid);
        assert.equal(bandageInst.location.kind, 'slot');
        assert.equal(bandageInst.location.slotIndex, 104);
        assert.equal(w.wounds.find((x) => x.id === 104).staunched, true);
        await clickWorldButton(page, 'mainMap');
        await waitWorld(page, () => window.__neoPort.getState().world?.inventoryUI?.mode === 'none', null, 'health panel closed');

        // Real shop sale: faulted barter rollback then real item UI double-click sale of the picked corpse.
        await page.evaluate(([tx, ty]) => window.__neoPort.debugTeleportPlayerForTest(tx, ty), [57, 194]);
        const restock = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
        assert.equal(restock.ok, true, restock.reason);
        w = await worldState(page);
        const shopKey = `${w.player.hex.x},${w.player.hex.y}`;
        const price = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), corpseDrop.uid);
        assert.ok(price > 0, 'corpse has positive shop price');
        const moneyBefore = w.texts.money;
        const beforeSellFault = flowCheckpoint(w);
        const sellFault = await page.evaluate((u) => window.__neoPort.debugBarterSell(u, undefined, { fault: 'apply-throw' }), corpseDrop.uid);
        assert.equal(sellFault.ok, false);
        assert.match(sellFault.message, /apply 异常（故障注入）/);
        assert.deepEqual(flowCheckpoint(await worldState(page)), beforeSellFault, 'faulted sale leaves world, money and item ownership unchanged');
        await clickWorldButton(page, 'items');
        await page.waitForFunction((uid) => {
            const ui = window.__neoPort.getState().world?.inventoryUI;
            return ui?.mode === 'items' && ui.items.some((i) => i.uid === uid);
        }, corpseDrop.uid, { timeout: 20000 });
        await page.waitForTimeout(450);
        w = await worldState(page);
        const corpseMeta = w.inventoryUI.items.find((i) => i.uid === corpseDrop.uid);
        assert.ok(corpseMeta);
        await page.mouse.dblclick(corpseMeta.hitX + corpseMeta.hitW / 2, corpseMeta.hitY + corpseMeta.hitH / 2);
        await page.waitForTimeout(300);
        w = await worldState(page);
        const sold = w.inventory.items.find((i) => i.uid === corpseDrop.uid);
        assert.equal(sold.location.kind, 'container');
        assert.equal(sold.location.hexKey, shopKey);
        assert.equal(w.texts.money, `$${(price).toFixed(2)}`, 'retry after faulted sale matches direct sale result');
        assert.equal(moneyBefore, '$0.00');
        assert.ok((w.groundByHex[shopKey] ?? []).some((i) => i.uid === corpseDrop.uid));
        await closeInventoryPanel(page);

        // Faulted save/retry equality, then refresh/load and continue with a real map move.
        const { raw, before } = await saveFaultCompare(page, 'flow 2 save');
        const savedEvidence = {
            battleRng,
            battleRounds: rounds.length,
            aiDeath: { creatureId: death.creatureId, templateId: death.templateId, corpseId: death.corpseId,
                fatalConditions: death.deathState.fatalConditions, steps: death.steps.map((s) => s.step) },
            corpseDropUid: corpseDrop.uid,
            bandageUid,
            eventQueue: before.eventQueue,
            conditions: before.conditions,
            wounds: before.wounds,
            itemUids: before.itemUids,
            camp: before.camp,
            triggers: before.triggers,
            time: before.time,
            money: before.money,
            shopGroundUids: (w.groundByHex[shopKey] ?? []).map((i) => i.uid),
        };
        assert.equal(savedEvidence.aiDeath.creatureId, creature.id);
        assert.ok(savedEvidence.shopGroundUids.includes(corpseDrop.uid));
        assert.ok(savedEvidence.wounds.find((x) => x.id === 104).staunched === true);
        assert.equal(savedEvidence.eventQueue.pendingEncounters.length, 0);
        assert.equal(savedEvidence.eventQueue.combatEncounterQueue.length, 0);
        assert.equal(savedEvidence.eventQueue.pendingWorldEncounter, null);

        second = await loadRefreshCompare(env, page, 777, raw, before, 'flow 2');
        const afterLoad = await worldState(second.page);
        assert.equal(afterLoad.battle, null);
        assert.equal(afterLoad.creatures.length, 0);
        assert.equal(afterLoad.inventory.items.find((i) => i.uid === corpseDrop.uid).location.hexKey, shopKey);
        assert.equal(afterLoad.inventory.items.find((i) => i.uid === bandageUid).location.slotIndex, 104);
        assert.equal(afterLoad.wounds.find((x) => x.id === 104).staunched, true);
        assert.equal(afterLoad.battleLastAIDeath.deathState.fatalConditions.length > 0, true);
        assert.equal(afterLoad.texts.money, `$${(price).toFixed(2)}`);
        const moved = await walkAdjacent(second.page, 'flow 2 continue');
        assert.equal(moved.moved.lastMove.result, 'moved');
        assert.equal(moved.moved.state.alive, true);
        assert.equal(moved.moved.battle, null);
        assert.equal(moved.moved.inventory.items.find((i) => i.uid === bandageUid).location.slotIndex, 104);
        assert.equal(moved.moved.wounds.find((x) => x.id === 104).staunched, true);
        assert.equal(moved.moved.inventory.items.find((i) => i.uid === corpseDrop.uid).location.hexKey, shopKey);
        assert.equal(moved.moved.texts.money, `$${(price).toFixed(2)}`);
        assert.deepEqual(pageErrors, []);
    } finally {
        if (second) await second.context.close();
        await context.close();
    }
});
