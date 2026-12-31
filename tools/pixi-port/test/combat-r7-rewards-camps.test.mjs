import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const clickAt = (page, x, y) => page.mouse.click(x, y);
const worldState = (page) => state(page).then((s) => s.world);
const audit = (page) => page.evaluate(() => window.__neoPort.debugMapAudit());
const inventoryCheckpoint = (w) => ({
    items: w.inventory.items, slots: w.inventory.slots,
    ground: w.inventory.ground, unplaced: w.inventory.unplaced,
});
const campCheckpoint = (w) => ({
    tileCampUids: w.camp.tileCampUids,
    availCampUids: w.camp.availCampUids,
    activeUid: w.camp.active?.uid ?? null,
    rememberedIndices: w.camp.rememberedIndices,
    currentHexMarked: w.camp.currentHexMarked,
});
const conditionIds = (w) => w.state.conditions.map((c) => c.id).sort((a, b) => a - b);
const tilePos = (w, col, row) => ({
    screenX: col * 160 + (row % 2 !== 0 ? 80 : 0) - w.camera.scrollX,
    screenY: row * 20 - w.camera.scrollY,
});

async function openWorld(page, seed = 2026) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    let s = await state(page), b = s.newGame.buttons.confirm;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await clickAt(page, b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await clickAt(page, skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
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
    return (await state(page)).world;
}

async function waitWorld(page, predicate, arg, label, timeout = 3000) {
    try {
        await page.waitForFunction(predicate, arg, { timeout });
    } catch (error) {
        const st = await state(page);
        throw new Error(`${label}: timed out after ${timeout}ms; ${JSON.stringify({
            hex: st.world?.player.hex,
            messages: st.world?.messages.slice(-4),
            scav: st.world?.scavengeUI,
        })}`);
    }
}

async function saveRaw(page) {
    const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(saved.record.status, 'committed', saved.record.reason);
    return page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
}

async function worldCheckpoint(page) {
    const st = await state(page);
    const w = st.world;
    const a = await audit(page);
    return {
        hex: w.player.hex,
        date: w.date,
        conditions: w.state.conditions,
        money: w.texts.money,
        inventory: inventoryCheckpoint(w),
        camp: campCheckpoint(w),
        campUids: a.campUids,
        campItemsMax: a.campItemsMax,
        campHomeHex: a.campHomeHex,
        tileScavenge: a.tileScavenge,
        consumedTriggers: w.consumedTriggers,
        remainingTriggerCount: w.remainingTriggerCount,
    };
}

async function walkTo(page, col, row) {
    let w = await worldState(page);
    if (w.player.hex.x === col && w.player.hex.y === row) return w;
    const tile = w.ring1.find((t) => t.col === col && t.row === row);
    assert.ok(tile, `(${col},${row}) is adjacent`);
    await clickAt(page, tile.screenX + 50, tile.screenY + 38);
    await page.waitForFunction(([x, y]) => {
        const p = window.__neoPort.getState().world?.player.hex;
        return p && p.x === x && p.y === y;
    }, [col, row]);
    return worldState(page);
}

async function clickScavengeConfirm(page) {
    const cur = await worldState(page);
    assert.ok(cur.scavengeUI.open);
    const b = cur.scavengeUI.buttons.confirm;
    await clickAt(page, b.x + 20, b.y + 15);
}

test('encounter 2215 places group 12 camp reward and ground reward, respects nCampItems, and survives save/reload', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const audit0 = await audit(page);
        assert.deepEqual(audit0.campUids, []);
        assert.ok(audit0.campItemsMax >= 1);
        const baseConditions = conditionIds(w);
        const baseMoney = w.texts.money;
        assert.equal(await page.evaluate(() => window.__neoPort.debugWorldEncounterIssue(2215)), '遭遇 #2215 价格 20 超出当前金钱');
        await page.evaluate(() => window.__neoPort.debugSetMoney(25));
        const begin = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
        assert.deepEqual(begin, { ok: true });
        let st = await state(page);
        w = st.world;
        assert.equal(w.texts.money, '$5.00', 'encounter price 20 deducted');
        const addedConditions = conditionIds(w).filter((id) => !baseConditions.includes(id));
        for (const id of [817, 824, 827, 866]) assert.ok(addedConditions.includes(id), `condition ${id} added`);
        const audit1 = await audit(page);
        assert.equal(audit1.campUids.length, 1);
        assert.ok(audit1.campUids.length <= audit1.campItemsMax, 'camp count stays within nCampItems');
        const campUid = audit1.campUids[0];
        assert.deepEqual(audit1.campHomeHex.filter(([uid]) => uid === campUid), [[campUid, audit1.currentHex.index]]);
        assert.deepEqual(w.camp.tileCampUids, [campUid]);
        assert.ok(w.camp.availCampUids.includes(campUid));
        const campInst = w.inventory.items.find((i) => i.uid === campUid);
        assert.equal(campInst?.defId, '12.11');
        assert.equal(campInst?.location.kind, 'container');
        const key = `${w.player.hex.x},${w.player.hex.y}`;
        const groundReward = w.inventory.ground[key].items.find((i) => i.defId === '26.16');
        assert.ok(groundReward, 'ground reward 26.16 placed on current hex ground');
        assert.ok(w.inventory.items.some((i) => i.uid === groundReward.uid && i.location.containerUid === w.inventory.ground[key].containerUid));
        assert.ok(st.history.visited.includes(2215));
        const confirm = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([]));
        assert.equal(confirm.ok, true, confirm.reason);
        assert.equal(confirm.nextEvent, 1);
        st = await state(page);
        assert.equal(st.history.transitions.at(-1).targetId, 1);
        assert.equal(st.world.texts.money, '$5.00');

        const saved = await worldCheckpoint(page);
        const raw = await saveRaw(page);
        // Mutate the live world, then load the saved state twice.
        const away = (await worldState(page)).ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(away);
        await clickAt(page, away.screenX + 50, away.screenY + 38);
        assert.notDeepEqual((await worldState(page)).player.hex, saved.hex);
        const load1 = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load1.record.status, 'committed', load1.record.reason);
        assert.deepEqual(await worldCheckpoint(page), saved, 'load restores camp/ground rewards, money, conditions and scavenge state');
        const load2 = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load2.record.status, 'committed', load2.record.reason);
        assert.deepEqual(await worldCheckpoint(page), saved, 'repeated load is idempotent and does not duplicate rewards');
        const restored = await worldState(page);
        const itemUids = restored.inventory.items.map((i) => i.uid);
        assert.equal(new Set(itemUids).size, itemUids.length, 'no duplicate item UIDs');
        assert.equal(restored.inventory.items.filter((i) => i.defId === '12.11').length, 1);
        assert.equal(restored.inventory.items.filter((i) => i.defId === '26.16').length, 1);

        // Refresh into a new page with a different seed, then load the same save.
        const second = await newPage(env);
        try {
            await openWorld(second.page, 777);
            const loadRefresh = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(loadRefresh.record.status, 'committed', loadRefresh.record.reason);
            assert.deepEqual(await worldCheckpoint(second.page), saved, 'page refresh load restores camp/ground rewards exactly');
            const loadRefreshAgain = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(loadRefreshAgain.record.status, 'committed', loadRefreshAgain.record.reason);
            assert.deepEqual(await worldCheckpoint(second.page), saved, 'repeated refresh load is idempotent');
            assert.deepEqual(second.pageErrors, []);
        } finally { await second.context.close(); }
        assert.notEqual(baseMoney, '$5.00');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('encounter reward capacity overflow rolls back camp/ground/price/conditions atomically and retries cleanly', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugSetMoney(25));
        w = await worldState(page);
        const key = `${w.player.hex.x},${w.player.hex.y}`;
        const fillGround = () => page.evaluate((hk) => {
            const api = window.__neoPort;
            const placed = [];
            for (let i = 0; i < 2000; i++) {
                const cur = api.getState().world;
                const targetUid = cur.inventory.ground[hk].containerUid;
                const dummy = api.debugCreateItemForTest('100.4', 1)[0];
                const r = api.debugMoveItemToContainer(dummy, targetUid, { auto: true });
                if (!r || !r.ok) { api.debugConsumeInstance(dummy); return { placed, lastOk: false }; }
                placed.push(dummy);
            }
            return { placed, lastOk: true };
        }, key);
        const filled = await fillGround();
        assert.equal(filled.lastOk, false, 'ground filled until a 100.4 no longer fits');
        assert.ok(filled.placed.length > 0);

        const beforeGroundFail = await worldCheckpoint(page);
        const historyBefore = await page.evaluate(() => window.__neoPort.getState().history);
        const groundFail = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
        assert.equal(groundFail.ok, false);
        assert.match(groundFail.reason, /地面容量不足.*已完整回滚/);
        assert.deepEqual(await worldCheckpoint(page), beforeGroundFail, 'ground overflow rollback restores camp, inventory, money, conditions and scavenge');
        assert.deepEqual(await page.evaluate(() => window.__neoPort.getState().history), historyBefore);
        const afterGroundFail = await worldState(page);
        assert.equal(afterGroundFail.camp.tileCampUids.length, 0, 'rollback removes camp placed before ground failure');
        assert.equal(afterGroundFail.inventory.items.some((i) => i.defId === '12.11'), false);
        assert.deepEqual(afterGroundFail.inventory.unplaced, beforeGroundFail.inventory.unplaced);

        for (const uid of filled.placed) {
            const res = await page.evaluate((u) => window.__neoPort.debugConsumeInstance(u), uid);
            assert.equal(res.ok, true);
        }
        const retry = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
        assert.deepEqual(retry, { ok: true }, 'retry after freeing space succeeds');
        w = await worldState(page);
        assert.equal(w.texts.money, '$5.00');
        assert.equal(w.camp.tileCampUids.length, 1);
        assert.ok(w.inventory.items.some((i) => i.defId === '12.11'));
        assert.ok(w.inventory.items.some((i) => i.defId === '26.16'));
        const confirm = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([]));
        assert.equal(confirm.ok, true, confirm.reason);

        // Camp capacity rollback: remove current camp (AS3 refills default 12.1 when list empties),
        // fill to nCampItems, then remove the default 12.1 while other camps remain so no refill happens.
        const max = (await audit(page)).campItemsMax;
        assert.equal(await page.evaluate(() => window.__neoPort.debugCampRemoveByDef('12.11')), true);
        const fillIds = ['12.3', '12.4', '12.5', '12.6', '12.7'];
        let fillIdx = 0;
        const fillToMax = async () => {
            for (;;) {
                const cur = await audit(page);
                if (cur.campUids.length >= max) return;
                const r = await page.evaluate((id) => window.__neoPort.debugCampDiscover(id), fillIds[fillIdx++ % fillIds.length]);
                assert.equal(r.added, true, `camp ${cur.campUids.length + 1}/${max} added`);
            }
        };
        await fillToMax();
        assert.equal(await page.evaluate(() => window.__neoPort.debugCampRemoveByDef('12.1')), true);
        assert.equal((await audit(page)).campUids.length, max - 1, 'removing 12.1 keeps other camps and skips empty-list refill');
        await fillToMax();
        const fullCampAudit = await audit(page);
        assert.equal(fullCampAudit.campUids.length, max);
        const fullCampW = await worldState(page);
        assert.equal(fullCampW.inventory.items.some((i) => fullCampAudit.campUids.includes(i.uid) && i.defId === '12.1'), false,
            'no default 12.1 camp remains to be removed by encounter 2215');
        await page.evaluate(() => window.__neoPort.debugSetMoney(25));
        const beforeCampFail = await worldCheckpoint(page);
        const historyBeforeCamp = await page.evaluate(() => window.__neoPort.getState().history);
        const campFail = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
        assert.equal(campFail.ok, false);
        assert.match(campFail.reason, /nCampItems 已达上限.*已完整回滚/);
        assert.deepEqual(await worldCheckpoint(page), beforeCampFail, 'camp overflow rollback restores camp list, ground, money, conditions');
        assert.deepEqual(await page.evaluate(() => window.__neoPort.getState().history), historyBeforeCamp);
        const afterCampFail = await worldState(page);
        assert.equal(afterCampFail.camp.tileCampUids.length, max);
        assert.equal(afterCampFail.inventory.items.some((i) => i.defId === '12.11'), false, 'failed camp reward not left in inventory');
        assert.equal(afterCampFail.inventory.items.filter((i) => i.defId === '26.16').length, 1, 'no extra ground reward from failed attempt');

        // Free one camp slot, then the same encounter succeeds.
        assert.equal(await page.evaluate(() => window.__neoPort.debugCampRemoveByDef('12.3')), true);
        const retryCamp = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
        assert.deepEqual(retryCamp, { ok: true }, 'retry after freeing camp slot succeeds');
        w = await worldState(page);
        const finalAudit = await audit(page);
        assert.equal(finalAudit.campUids.length, max);
        assert.ok(finalAudit.campUids.length <= finalAudit.campItemsMax);
        assert.equal(w.camp.tileCampUids.length, max);
        assert.equal(w.inventory.items.filter((i) => i.defId === '12.11').length, 1);
        assert.equal(w.inventory.items.filter((i) => i.defId === '26.16').length, 2);
        assert.equal(w.texts.money, '$5.00');
        const finalConfirm = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([]));
        assert.equal(finalConfirm.ok, true, finalConfirm.reason);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('scavenge and camp/encounter rewards persist across save, refresh and repeat load, and re-scavenging does not duplicate or lose items', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page, 2026);
        let w = await walkTo(page, 20, 164);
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
        }, null, 'site selected');
        await clickScavengeConfirm(page);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.type === 1, null, 'type1');
        w = await worldState(page);
        const sitesBefore = [...w.scavengeUI.siteItemUids];
        assert.ok(sitesBefore.length > 0);
        await page.evaluate((ms) => window.__neoPort.debugScavengeSetNow(ms), w.scavengeUI.lastRewardMs + 100000000);
        await clickScavengeConfirm(page);
        await waitWorld(page, (expected) => {
            const ui = window.__neoPort.getState().world?.scavengeUI;
            return ui?.open === true && ui.siteItemUids.length === expected;
        }, sitesBefore.length - 1, 'scavenge outcome');
        w = await worldState(page);
        const scavEvent = w.scavengeUI.lastScavengeEvent;
        assert.equal(scavEvent.outcomeSource, '搜寻保底掉落');
        assert.equal(scavEvent.rewards.length, 1);
        const scavReward = scavEvent.rewards[0];
        assert.equal(scavReward.id, '26.4');
        await clickScavengeConfirm(page);
        await waitWorld(page, () => window.__neoPort.getState().world?.scavengeUI?.open === false, null, 'scavenge close');
        const key = '20,164';
        const auditScav = await audit(page);
        assert.equal(auditScav.tileScavenge[key].bScavenged, true);
        assert.notEqual(auditScav.tileScavenge[key].lastUpdateHour, null);
        assert.deepEqual(auditScav.tileScavenge[key].siteUids, []);
        assert.ok(auditScav.tileScavenge[key].ground.items.some((i) => i.uid === scavReward.uid && i.defId === '26.4'));

        // Camp + ground encounter reward on the same scavenged hex (default 12.1 camp replaced by 12.11).
        const campBefore = auditScav.campUids;
        assert.equal(campBefore.length, 1, 'cryo hex has default camp from scavenge/camp update');
        assert.equal(auditScav.campItemsMax >= 2, true);
        await page.evaluate(() => window.__neoPort.debugSetMoney(25));
        const begin = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2215));
        assert.deepEqual(begin, { ok: true });
        w = await worldState(page);
        const auditReward = await audit(page);
        assert.equal(auditReward.campUids.length, 2, 'default camp removed, AS3 empty-list refill adds default camp, then found camp added');
        assert.equal(auditReward.campUids.length <= auditReward.campItemsMax, true);
        assert.ok(auditReward.campUids.every((uid) => uid !== campBefore[0]), 'old default camp UID replaced');
        const campUid = auditReward.campUids.find((uid) => w.inventory.items.find((i) => i.uid === uid)?.defId === '12.11');
        assert.ok(campUid, 'found camp 12.11 placed');
        assert.equal(w.inventory.items.filter((i) => auditReward.campUids.includes(i.uid) && i.defId === '12.1').length, 1, 'default camp refilled once');
        assert.equal(w.inventory.items.find((i) => i.uid === campBefore[0]), undefined, 'replaced default camp removed');
        assert.deepEqual(auditReward.campHomeHex.filter(([uid]) => uid === campUid), [[campUid, auditReward.currentHex.index]]);
        assert.ok(w.inventory.ground[key].items.some((i) => i.defId === '26.16'));
        assert.ok(auditReward.tileScavenge[key].ground.items.some((i) => i.uid === scavReward.uid), 'scavenge reward kept on ground');
        const confirm = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([]));
        assert.equal(confirm.ok, true, confirm.reason);
        assert.equal((await state(page)).history.visited.includes(2215), true);

        const saved = await worldCheckpoint(page);
        const raw = await saveRaw(page);
        const allUids = (await worldState(page)).inventory.items.map((i) => i.uid);
        assert.equal(new Set(allUids).size, allUids.length);

        // Refresh into a new page with another seed, then load twice.
        const second = await newPage(env);
        try {
            await openWorld(second.page, 777);
            const load1 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(load1.record.status, 'committed', load1.record.reason);
            assert.deepEqual(await worldCheckpoint(second.page), saved, 'refresh load restores bScavenged, lastUpdateHour, site/ground/camp UIDs and nCampItems state');
            const load2 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
            assert.equal(load2.record.status, 'committed', load2.record.reason);
            assert.deepEqual(await worldCheckpoint(second.page), saved, 'repeat load does not duplicate rewards or lose camp items');

            // Re-scavenge: after the pool is exhausted, scavenging is unavailable and cannot duplicate the reward.
            const loadedW = await worldState(second.page);
            assert.equal(loadedW.player.hex.x, 20);
            assert.equal(loadedW.player.hex.y, 164);
            assert.equal(loadedW.canScavenge, false);
            assert.equal(loadedW.buttons.scavenge.visible, false);
            const triggersBefore = loadedW.consumedTriggers;

            // Move to the adjacent forest hex (type 5, guaranteed initial scavenge site 103.6) and scavenge there.
            await second.page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(10));
            const forestPos = tilePos(loadedW, 19, 163);
            await second.page.evaluate(() => { window.__origRandom = Math.random; Math.random = () => 0.05; });
            await clickAt(second.page, forestPos.screenX + 50, forestPos.screenY + 38);
            await second.page.waitForFunction(() => {
                const p = window.__neoPort.getState().world?.player.hex;
                return p && p.x === 19 && p.y === 163;
            });
            await second.page.evaluate(() => { Math.random = window.__origRandom; });
            const plainW = await worldState(second.page);
            assert.equal(plainW.canScavenge, true, 'fresh forest neighbor has a scavenge site');
            const triggersBeforeScav = plainW.consumedTriggers;
            await clickAt(second.page, plainW.buttons.scavenge.x + plainW.buttons.scavenge.width / 2,
                plainW.buttons.scavenge.y + plainW.buttons.scavenge.height / 2);
            await waitWorld(second.page, () => window.__neoPort.getState().world?.scavengeUI?.open === true, null, 'rescavenge open');
            let rw = await worldState(second.page);
            const site2 = rw.scavengeUI.boxes.available.items.find((i) => i.id.startsWith('103.'));
            assert.ok(site2);
            await clickAt(second.page, site2.x + site2.width / 2, site2.y + site2.height / 2);
            await waitWorld(second.page, () => {
                const ui = window.__neoPort.getState().world?.scavengeUI;
                return ui?.open === true && ui.selectedItems.length === 1;
            }, null, 'rescavenge site selected');
            await clickScavengeConfirm(second.page);
            await waitWorld(second.page, () => window.__neoPort.getState().world?.scavengeUI?.type === 1, null, 'rescavenge type1');
            rw = await worldState(second.page);
            const sites2 = [...rw.scavengeUI.siteItemUids];
            await second.page.evaluate((ms) => window.__neoPort.debugScavengeSetNow(ms), rw.scavengeUI.lastRewardMs + 100000000);
            await second.page.evaluate(() => { window.__origRandom = Math.random; Math.random = () => 0.0; });
            await clickScavengeConfirm(second.page);
            await waitWorld(second.page, (expected) => {
                const ui = window.__neoPort.getState().world?.scavengeUI;
                return ui?.open === true && ui.siteItemUids.length === expected;
            }, sites2.length - 1, 'rescavenge outcome');
            await second.page.evaluate(() => { Math.random = window.__origRandom; });
            rw = await worldState(second.page);
            const secondEvent = rw.scavengeUI.lastScavengeEvent;
            assert.ok(secondEvent.rewards.length > 0, 'second scavenge generated a reward');
            for (const reward of secondEvent.rewards) {
                assert.notEqual(reward.uid, scavReward.uid, 're-scavenge creates new reward UIDs, not duplicates');
                assert.notEqual(reward.uid, campUid);
            }
            await clickScavengeConfirm(second.page);
            await waitWorld(second.page, () => window.__neoPort.getState().world?.scavengeUI?.open === false, null, 'rescavenge close');
            const afterSecondW = await worldState(second.page);
            assert.deepEqual(afterSecondW.consumedTriggers, triggersBeforeScav, 'scavenging consumes no world triggers');
            assert.equal(afterSecondW.inventory.items.filter((i) => i.uid === campUid).length, 1, 'camp item not lost or duplicated');
            assert.equal(afterSecondW.inventory.items.filter((i) => i.defId === '12.11').length, 1);

            // Return to the original hex: saved camp UIDs, ground rewards and scavenge marks remain intact.
            await second.page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(10));
            const backPos = tilePos(afterSecondW, 20, 164);
            await clickAt(second.page, backPos.screenX + 50, backPos.screenY + 38);
            await second.page.waitForFunction(() => {
                const p = window.__neoPort.getState().world?.player.hex;
                return p && p.x === 20 && p.y === 164;
            }, null, { timeout: 4000 });
            const finalW = await worldState(second.page);
            const finalAudit = await audit(second.page);
            assert.deepEqual(finalAudit.campUids, saved.campUids, 'existing camp UIDs preserved');
            assert.deepEqual(finalAudit.campUids.length <= finalAudit.campItemsMax, true);
            assert.equal(finalW.inventory.items.filter((i) => i.uid === campUid).length, 1, 'camp item not lost or duplicated');
            assert.equal(finalW.inventory.items.filter((i) => i.defId === '12.11').length, 1);
            assert.equal(finalW.inventory.items.filter((i) => i.uid === scavReward.uid).length, 1, 'original scavenge reward kept');
            assert.equal(finalW.inventory.items.filter((i) => i.defId === '26.16').length, 1);
            for (const reward of secondEvent.rewards) {
                assert.equal(finalW.inventory.items.filter((i) => i.uid === reward.uid).length, 1, `second reward ${reward.uid} exists once`);
            }
            const finalUids = finalW.inventory.items.map((i) => i.uid);
            assert.equal(new Set(finalUids).size, finalUids.length, 'no duplicate item UIDs after re-scavenging');
            assert.deepEqual(finalW.consumedTriggers, triggersBefore, 're-scavenging consumed no world triggers');
            assert.equal(finalAudit.tileScavenge[key].bScavenged, true);
            assert.deepEqual(finalAudit.tileScavenge[key].siteUids, []);
            assert.ok(finalAudit.tileScavenge[key].ground.items.some((i) => i.uid === scavReward.uid));
            assert.deepEqual(second.pageErrors, []);
        } finally { await second.context.close(); }
    } finally { await context.close(); }
});
