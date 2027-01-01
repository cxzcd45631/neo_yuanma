import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton, enterDefaultBattle, clickBattlePanelButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const SHOP1 = { x: 57, y: 194 };
const shopKey = (s) => `${s.x},${s.y}`;
const worldOf = async (page) => (await state(page)).world;
const panelOf = async (page) => (await state(page)).panel;

async function clearCurrentGround(page, w) {
    const key = `${w.player.hex.x},${w.player.hex.y}`;
    const uids = (w.inventory.ground[key]?.items ?? []).map((i) => i.uid);
    if (uids.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await worldOf(page)).inventory.ground['5,5'].containerUid;
    for (const uid of uids) {
        const mv = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(mv.ok, true, `relocate ground item ${uid}`);
    }
}

async function teleportToShop(page, shop) {
    assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y, { updateVisibility: true }), [shop.x, shop.y]), true);
    const restock = await page.evaluate(() => window.__neoPort.debugRestockShops([]));
    assert.equal(restock.ok, true, restock.reason);
}

async function openEncounter2(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    for (let i = 0; i < 2; i++) {
        const s = await state(page);
        if (s.phase !== 'newgame') break;
        const b = s.newGame.buttons.confirm;
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    }
    await waitPhase(page, 'encounter');
    return state(page);
}

function stateFingerprint(w) {
    return JSON.stringify({
        date: w.date,
        ap: w.player.ap.left,
        turns: w.turns,
        money: w.texts.money,
        hex: w.player.hex,
        items: w.inventory.items.map((i) => [i.uid, i.defId, i.location, i.durability, i.count]),
    });
}

function coreFingerprint(w) {
    return JSON.stringify({
        date: w.date,
        ap: w.player.ap.left,
        turns: w.turns,
        money: w.texts.money,
        hex: w.player.hex,
        items: w.inventory.items.map((i) => [i.uid, i.defId, i.durability, i.count]),
    });
}

function coreHead(w) {
    return JSON.stringify({ date: w.date, ap: w.player.ap.left, turns: w.turns, money: w.texts.money, hex: w.player.hex });
}

test('stage 81 unified panel state: HUD/keyboard switching, input blocking, wheel routing and stable camp/shop stock', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 811);
        let st = await state(page);
        let w = st.world;
        assert.equal(st.panel.active, 'none');
        assert.equal(st.panel.inputBlocked, false);
        assert.equal(st.panel.hudBlocked, false);
        assert.equal(w.panel.active, 'none');

        await page.evaluate(() => {
            window.__origRand = Math.random;
            window.__randCalls = 0;
            Math.random = () => { window.__randCalls += 1; return window.__origRand(); };
        });
        const before = stateFingerprint(w);
        const headBefore = coreHead(w);
        const turnsBefore = w.turns;

        await clickWorldButton(page, 'items');
        await page.waitForTimeout(80);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'items');
        assert.equal(w.panel.active, 'items');
        assert.equal(w.panel.inputBlocked, true);
        assert.equal(w.panel.hudBlocked, true);
        assert.equal(w.panel.lastAction.kind, 'open');
        assert.equal(w.panel.lastAction.reason, 'hud:items');
        assert.deepEqual(w.panel.transitions.at(-1), { from: 'none', to: 'items', reason: 'hud:items', at: w.panel.lastAction.at });

        // Input blocking: message buttons/window, map clicks and message wheel are all suppressed.
        const msgBefore = { collapsed: w.messageWindow.collapsed, fontBig: w.messageWindow.fontBig, scroll: w.messageWindow.scrollOffset };
        const itemsBefore = JSON.stringify(w.inventory.items.map((i) => [i.uid, i.location]));
        const hexBefore = { ...w.player.hex };
        const fontBtn = w.buttons.msgFont;
        assert.ok(fontBtn);
        await page.mouse.click(fontBtn.x + fontBtn.width / 2, fontBtn.y + fontBtn.height / 2);
        await page.waitForTimeout(60);
        w = await worldOf(page);
        assert.equal(w.messageWindow.fontBig, msgBefore.fontBig, 'msg font button blocked while panel open');
        const mw = w.messageWindow;
        await page.mouse.click(mw.x + mw.width / 2, mw.y + mw.height / 2);
        await page.waitForTimeout(60);
        w = await worldOf(page);
        assert.equal(w.messageWindow.collapsed, msgBefore.collapsed, 'message window click blocked while panel open');
        const tile = w.ring1.find((t) => t.passable);
        assert.ok(tile);
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await page.waitForTimeout(80);
        w = await worldOf(page);
        assert.deepEqual(w.player.hex, hexBefore, 'map click blocked while panel open');
        assert.equal(w.turns, turnsBefore);
        assert.equal(JSON.stringify(w.inventory.items.map((i) => [i.uid, i.location])), itemsBefore);

        const scrollBefore = w.messageWindow.scrollOffset;
        const scrollEvents = w.panel.scroll.events;
        await page.mouse.move(680, 384);
        await page.mouse.wheel(0, 240);
        await page.waitForTimeout(80);
        w = await worldOf(page);
        assert.ok(w.panel.scroll.events > scrollEvents, 'wheel consumed by active panel');
        assert.equal(w.panel.scroll.last.panel, 'items');
        assert.equal(w.panel.scroll.last.handled, true);
        assert.equal(w.messageWindow.scrollOffset, scrollBefore, 'message window did not scroll while panel open');
        assert.equal(w.inventoryUI.scroll.events, 1);

        // HUD switch items -> health -> camp.
        await clickWorldButton(page, 'conditions');
        await page.waitForTimeout(80);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'health');
        assert.equal(w.inventoryUI.mode, 'health');
        assert.equal(w.panel.lastAction.kind, 'switch');
        assert.equal(w.panel.lastAction.from, 'items');
        assert.equal(w.panel.lastAction.to, 'health');
        assert.equal(w.panel.lastAction.reason, 'hud:conditions');
        assert.equal(await page.evaluate(() => window.__randCalls), 0, 'items/health panel open and switch consume zero RNG');
        assert.equal(stateFingerprint(w), before, 'items/health panel switches change no world/inventory state');

        await clickWorldButton(page, 'camp');
        await page.waitForTimeout(120);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'camp');
        assert.equal(w.inventoryUI.mode, 'camp');
        const campBefore = {
            active: w.camp.active?.uid ?? null,
            avail: [...w.camp.availCampUids],
            tiles: [...w.camp.tileCampUids],
        };
        // First camp open lazily generates the hex camp per original FlxHexTile.GetCampObject;
        // subsequent panel switches/reopens must consume zero RNG and create no duplicate items.
        const coreAfterCampOpen = coreFingerprint(w);
        await page.evaluate(() => { window.__randCalls = 0; });
        await page.keyboard.press('KeyR');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'none');
        await page.keyboard.press('KeyR');
        await page.waitForTimeout(100);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'camp');
        assert.equal(st.panel.lastAction.reason, 'key:KeyR');
        assert.deepEqual({
            active: w.camp.active?.uid ?? null,
            avail: [...w.camp.availCampUids],
            tiles: [...w.camp.tileCampUids],
        }, campBefore, 'camp open/close does not duplicate camp stock');
        assert.equal(coreFingerprint(w), coreAfterCampOpen, 'camp close/reopen creates no duplicate items');

        // Camp -> craft via X, craft wheel pagination/consumption, craft -> items via Q.
        await page.keyboard.press('KeyX');
        await page.waitForTimeout(80);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'craft');
        assert.equal(w.craftUI.open, true);
        assert.equal(w.panel.lastAction.from, 'camp');
        assert.equal(w.panel.lastAction.to, 'craft');
        const craftScrollBefore = w.craftUI.scroll.events;
        const craftMsgBefore = w.messageWindow.scrollOffset;
        await page.mouse.move(680, 384);
        await page.mouse.wheel(0, 240);
        await page.waitForTimeout(80);
        w = await worldOf(page);
        assert.ok(w.craftUI.scroll.events > craftScrollBefore, 'craft wheel handled');
        assert.equal(w.craftUI.scroll.last.handled, true);
        assert.equal(w.messageWindow.scrollOffset, craftMsgBefore);

        await page.keyboard.press('KeyQ');
        await page.waitForTimeout(80);
        st = await state(page);
        assert.equal(st.panel.active, 'items');
        assert.equal(st.world.craftUI.open, false);
        await page.keyboard.press('KeyC');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'health');
        await page.keyboard.press('KeyI');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'items');
        await page.keyboard.press('KeyX');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'craft');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'none');

        // Panel switching across items/health/camp/craft consumed no RNG or world state.
        assert.equal(await page.evaluate(() => window.__randCalls), 0, 'panel switching consumes zero RNG');
        w = await worldOf(page);
        assert.equal(coreFingerprint(w), coreAfterCampOpen, 'panel switching after camp init changes no items');
        assert.equal(coreHead(w), headBefore, 'panel switching changes no date/AP/turn/money/hex');


        // Shop: HUD items on a barter tile is exposed as shop; switches preserve stock and money.
        await page.evaluate(() => { Math.random = window.__origRand; });
        await teleportToShop(page, SHOP1);
        await clickWorldButton(page, 'items');
        await page.waitForTimeout(120);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'shop');
        assert.equal(w.inventoryUI.mode, 'items');
        assert.equal(await page.evaluate(() => window.__neoPort.debugBarterMode()), 1);
        const stockBefore = (w.groundByHex[shopKey(SHOP1)] ?? []).map((i) => i.uid).sort((a, b) => a - b);
        const moneyBefore = w.texts.money;
        await page.keyboard.press('KeyC');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'health');
        await page.keyboard.press('KeyR');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'camp');
        await page.keyboard.press('KeyQ');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'shop');
        await page.keyboard.press('KeyQ');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'none');
        await clickWorldButton(page, 'items');
        await page.waitForTimeout(100);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'shop');
        assert.deepEqual((w.groundByHex[shopKey(SHOP1)] ?? []).map((i) => i.uid).sort((a, b) => a - b), stockBefore,
            'shop stock unchanged across panel switches/open-close');
        assert.equal(w.texts.money, moneyBefore, 'shop money unchanged across panel switches');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);
        assert.equal((await panelOf(page)).active, 'none');

        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 81 encounter panel: input blocking, wheel, Escape rejection and double-click confirms exactly once', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        let st = await openEncounter2(page);
        assert.equal(st.phase, 'encounter');
        assert.equal(st.encounter.encounterId, 2);
        assert.equal(st.panel.active, 'encounter');
        assert.equal(st.panel.inputBlocked, true);
        assert.equal(st.panel.lastAction.kind, 'open');
        assert.equal(st.panel.scroll.events, 0);
        assert.equal(st.world, null);

        await page.evaluate(() => {
            window.__encOrigRand = Math.random;
            window.__encRandCalls = 0;
            Math.random = () => { window.__encRandCalls += 1; return window.__encOrigRand(); };
        });
        const visitedBefore = [...st.encounter.state.visited];

        // Wheel is consumed by the encounter panel and changes no encounter state.
        await page.mouse.move(680, 384);
        await page.mouse.wheel(0, 240);
        await page.waitForTimeout(80);
        st = await state(page);
        assert.ok(st.panel.scroll.events > 0, 'encounter wheel counted');
        assert.equal(st.panel.scroll.last.handled, true);
        assert.equal(st.panel.lastAction.kind, 'scroll');
        assert.equal(st.encounter.encounterId, 2);
        assert.deepEqual(st.encounter.state.visited, visitedBefore);

        // Escape is rejected; opening encounter requires an explicit response.
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);
        st = await state(page);
        assert.equal(st.phase, 'encounter');
        assert.equal(st.encounter.encounterId, 2);
        assert.equal(st.panel.active, 'encounter');
        assert.equal(st.panel.lastAction.kind, 'reject');
        assert.equal(st.panel.lastAction.key, 'escape');
        assert.deepEqual(st.encounter.state.visited, visitedBefore);
        assert.equal(await page.evaluate(() => window.__encRandCalls), 0, 'wheel/Escape consume no RNG');

        // Select the real response and double-click confirm: only one transition is committed.
        const item = Object.values(st.encounter.boxes).flatMap((b) => b.items).find((i) => i.id === '90.1');
        assert.ok(item);
        await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
        st = await state(page);
        const b = st.encounter.button;
        await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 12, null, { timeout: 6000 });
        await page.waitForTimeout(80);
        st = await state(page);
        assert.equal(st.encounter.encounterId, 12, 'double-click advances only one encounter');
        assert.deepEqual(st.encounter.state.visited, [2, 12]);
        assert.equal(st.history.transitions.length, 1);
        assert.equal(st.panel.active, 'encounter');
        assert.equal(st.panel.lastAction.kind, 'reject');
        assert.equal(st.panel.lastAction.reason, 'duplicate-click');
        await page.evaluate(() => { Math.random = window.__encOrigRand; });

        // Continue to world with single real clicks and verify the unified panel returns to none.
        for (const expected of [2117, 2115, 'world']) {
            st = await state(page);
            const btn = st.encounter.button;
            await page.mouse.click(btn.x + btn.width / 2, btn.y + btn.height / 2);
            if (expected === 'world') await waitPhase(page, 'world');
            else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected, { timeout: 6000 });
        }
        st = await state(page);
        assert.equal(st.phase, 'world');
        assert.equal(st.panel.active, 'none');
        assert.equal(st.panel.inputBlocked, false);
        assert.equal(st.world.panel.active, 'none');
        assert.deepEqual(st.encounter, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 81 repeated clicks commit one transaction: battle confirm, medical action, craft confirm and shop double-click', { timeout: 240000 }, async () => {
    // 1. Battle confirm double-click: one battle-response transaction, selection cleared and confirm disabled.
    {
        const { context, page, pageErrors } = await newPage(env);
        try {
            const { w: w0 } = await enterDefaultBattle(env, page, 813);
            const txBefore = w0.battleDebug.transactionCount;
            const move = w0.battlePanel.buttons.find((b) => b.key.startsWith('move:') && b.enabled);
            assert.ok(move, 'enabled battle move available');
            await clickBattlePanelButton(page, move.key);
            let w = await worldOf(page);
            assert.equal(w.battlePanel.selectedMoveId, move.key.slice(5));
            const confirm = w.battlePanel.buttons.find((b) => b.key === 'confirm');
            assert.equal(confirm.enabled, true);
            await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), Array.from({ length: 400 }, () => 0.9));
            await page.mouse.dblclick(confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
            await page.waitForTimeout(150);
            w = await worldOf(page);
            assert.equal(w.battleDebug.transactionCount, txBefore + 1, 'double-click commits one battle transaction');
            assert.equal(w.battleDebug.lastTransaction.kind, 'battle-response');
            assert.equal(w.battlePanel.selectedMoveId, null, 'successful confirm clears selection');
            const after = w.battlePanel.buttons.find((b) => b.key === 'confirm');
            if (after) assert.equal(after.enabled, false, 'confirm disabled after success');
            assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }

    // 2. Medical action double-click: same action within 180ms is rejected without a second failure/mutation.
    {
        const { context, page, pageErrors } = await newPage(env);
        try {
            const w0 = await openWorldSeeded(env, page, 814);
            await clearCurrentGround(page, w0);
            const hk = `${w0.player.hex.x},${w0.player.hex.y}`;
            await page.evaluate(() => {
                window.__neoPort.debugSetWoundFieldsForTest(104,
                    { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.2, pain: 0.25, staunched: false });
                window.__neoPort.debugWorldAddCondition(82);
                window.__neoPort.debugSpawnGroundItem('4.2', 1);
            });
            const bandageUid = (await worldOf(page)).inventory.ground[hk].items.find((i) => i.defId === '4.2')?.uid;
            assert.ok(bandageUid, 'bandage on ground');
            await clickWorldButton(page, 'conditions');
            await page.waitForTimeout(120);
            let w = await worldOf(page);
            assert.equal(w.inventoryUI.mode, 'health');
            const chest = w.inventoryUI.woundSlots.find((s) => s.id === 104).rect;
            await page.mouse.click(chest.x + chest.w / 2, chest.y + chest.h / 2);
            await page.waitForTimeout(80);
            w = await worldOf(page);
            assert.equal(w.inventoryUI.selectedWoundId, 104);
            const dressed = await page.evaluate((u) => window.__neoPort.debugDressWound(u, 104), bandageUid);
            assert.equal(dressed.ok, true, JSON.stringify(dressed));
            // Fill the current ground completely so undress fails and leaves the same medical action available.
            const fill = await page.evaluate((hexKey) => {
                const groundUid = window.__neoPort.getState().world.inventory.ground[hexKey].containerUid;
                const placed = window.__neoPort.debugCreateItemForTest('1.0', 29 * 20);
                const unused = [];
                let idx = 0;
                for (let y = 0; y <= 560; y += 20) {
                    for (let x = 0; x <= 380; x += 20) {
                        if (idx >= placed.length) break;
                        const r = window.__neoPort.debugMoveItemToContainer(placed[idx], groundUid, { x, y });
                        if (!r || !r.ok) unused.push(placed[idx]);
                        idx++;
                    }
                }
                while (idx < placed.length) unused.push(placed[idx++]);
                for (const u of unused) window.__neoPort.debugRemoveByDefId('1.0', { uid: u });
                return { moved: idx - unused.length, unused: unused.length };
            }, hk);
            assert.ok(fill.moved >= 280, `ground fill placed ${fill.moved} items`);
            await page.waitForTimeout(80);
            w = await worldOf(page);
            assert.equal(w.inventoryUI.selectedWoundId, 104);
            const undress = w.inventoryUI.medicalUI.actions.find((a) => a.kind === 'undress' && a.uid === bandageUid);
            assert.ok(undress, 'undress action offered for dressed wound');
            const msgCount = w.messages.length;
            await page.mouse.dblclick(undress.x + undress.w / 2, undress.y + undress.h / 2);
            await page.waitForTimeout(120);
            w = await worldOf(page);
            assert.equal(w.inventoryUI.panelAction.kind, 'reject');
            assert.equal(w.inventoryUI.panelAction.reason, 'repeat-medical-action');
            assert.equal(w.messages.length, msgCount + 1, 'failed undress emits one failure message only');
            assert.equal(w.inventory.items.find((i) => i.uid === bandageUid).location.slotIndex, 104, 'bandage remains on wound');
            assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }

    // 3. Craft confirm double-click: one crafted output/AP charge and the repeat click is rejected.
    {
        const { context, page, pageErrors } = await newPage(env);
        try {
            await openWorldSeeded(env, page, 815);
            await page.evaluate(() => {
                window.__neoPort.debugSpawnFullItem('18.0', true);
                window.__neoPort.debugSpawnGroundItem('39.0', 1);
                window.__neoPort.debugLearnRecipe(21);
            });
            await clickWorldButton(page, 'craft');
            await page.waitForTimeout(150);
            const q = await page.evaluate(() => window.__neoPort.debugCraftQuick(21));
            assert.equal(q.ok, true, JSON.stringify(q));
            await page.waitForTimeout(80);
            let w = await worldOf(page);
            assert.equal(w.panel.active, 'craft');
            assert.equal(w.craftUI.buttons.confirmAlive, true);
            const historyBefore = w.craftUI.confirmHistory.length;
            const apBefore = w.player.ap.left;
            const confirmBtn = w.craftUI.buttonsUI.confirm;
            assert.equal(confirmBtn.visible, true);
            await page.mouse.dblclick(confirmBtn.x + confirmBtn.w / 2, confirmBtn.y + confirmBtn.h / 2);
            await page.waitForTimeout(150);
            w = await worldOf(page);
            assert.equal(w.craftUI.confirmHistory.length, historyBefore + 1, 'double-click confirms one craft');
            assert.ok(Math.abs(apBefore - w.player.ap.left - w.craftUI.confirmHistory.at(-1).hours) < 1e-12,
                'AP deducted once');
            assert.equal(w.craftUI.panelAction.kind, 'reject');
            assert.equal(w.craftUI.panelAction.reason, 'repeat-confirm');
            assert.equal(w.inventory.items.some((i) => i.defId === '18.0'), false, 'unlit torch consumed once');
            assert.equal(w.inventory.items.some((i) => i.defId === '39.0'), true, 'lighter tool retained');
            assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }

    // 4. Shop ground-item double-click buys exactly one item once.
    {
        const { context, page, pageErrors } = await newPage(env);
        try {
            await openWorldSeeded(env, page, 816);
            await teleportToShop(page, SHOP1);
            await page.evaluate(() => window.__neoPort.debugSetMoney(10000));
            await clickWorldButton(page, 'items');
            await page.waitForTimeout(150);
            let w = await worldOf(page);
            assert.equal(w.panel.active, 'shop');
            const groundMeta = w.inventoryUI.items.find((i) => i.source === 'ground' && i.uid > 0);
            assert.ok(groundMeta, 'shop ground item rendered in panel');
            const price = await page.evaluate((u) => window.__neoPort.debugBarterPrice(u), groundMeta.uid);
            assert.ok(price > 0, `shop price ${price}`);
            const moneyBefore = w.texts.money;
            const msgCount = w.messages.length;
            await page.mouse.dblclick(groundMeta.hitX + groundMeta.hitW / 2, groundMeta.hitY + groundMeta.hitH / 2);
            await page.waitForTimeout(180);
            w = await worldOf(page);
            assert.equal(w.messages.length, msgCount + 1, 'one shop transaction message for double-click');
            const moneyAfter = parseFloat(w.texts.money.replace('$', ''));
            const moneyBeforeNum = parseFloat(moneyBefore.replace('$', ''));
            assert.ok(Math.abs(moneyBeforeNum - moneyAfter - price) < 1e-9,
                `money charged once: before=${moneyBeforeNum} after=${moneyAfter} price=${price}`);
            assert.equal((w.groundByHex[shopKey(SHOP1)] ?? []).some((i) => i.uid === groundMeta.uid), false, 'bought item left shop stock');
            assert.ok(w.inventory.items.some((i) => i.uid === groundMeta.uid), 'bought item exists once in inventory');
            assert.equal(w.inventory.items.filter((i) => i.uid === groundMeta.uid).length, 1);
            assert.equal(w.panel.active, 'shop');
            assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('stage 81 battle panel-open effects: opening inventory-side panels during battle adds 157/158 and trims player options', { timeout: 120000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        const { w: w0, creature } = await enterDefaultBattle(env, page, 819);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);
        let w = await worldOf(page);
        assert.equal(w.battlePanel.open, false);
        assert.ok(w.battle, 'battle remains active after closing its panel');
        const optionsBefore = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        const availableBefore = optionsBefore.filter((o) => o.status === 'available').length;
        assert.ok(availableBefore > 0, 'battle options available before opening panel');
        assert.equal(w.state.activeConditionIds.includes(157), false);
        assert.equal(w.state.activeConditionIds.includes(158), false);

        await clickWorldButton(page, 'items');
        await page.waitForTimeout(100);
        w = await worldOf(page);
        assert.equal(w.panel.active, 'items');
        assert.equal(w.state.activeConditionIds.includes(157), true, 'opening items in battle adds 157');
        assert.equal(w.state.activeConditionIds.includes(158), true, 'opening items in battle adds 158');
        const actorItems = w.battle.combatants.find((a) => a.id === 'player');
        assert.ok(actorItems.conditions.includes(157) && actorItems.conditions.includes(158),
            'battle player actor conditions synchronized');
        const optionsAfter = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        const availableAfter = optionsAfter.filter((o) => o.status === 'available').length;
        assert.ok(availableAfter < availableBefore, `battle options trimmed: ${availableBefore} -> ${availableAfter}`);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);

        await page.keyboard.press('KeyC');
        await page.waitForTimeout(100);
        w = await worldOf(page);
        assert.equal(w.panel.active, 'health');
        assert.equal(w.state.activeConditionIds.includes(157), true);
        assert.equal(w.state.activeConditionIds.includes(158), true);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);

        await page.keyboard.press('KeyX');
        await page.waitForTimeout(100);
        w = await worldOf(page);
        assert.equal(w.panel.active, 'craft');
        assert.equal(w.state.activeConditionIds.includes(157), true);
        assert.equal(w.state.activeConditionIds.includes(158), true);
        const actorCraft = w.battle.combatants.find((a) => a.id === 'player');
        assert.ok(actorCraft.conditions.includes(157) && actorCraft.conditions.includes(158));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);

        await clickWorldButton(page, 'camp');
        await page.waitForTimeout(100);
        w = await worldOf(page);
        assert.equal(w.panel.active, 'camp');
        assert.equal(w.state.activeConditionIds.includes(157), true);
        assert.equal(w.state.activeConditionIds.includes(158), true);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);

        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 81 refresh and save-load: panels reset closed and world, inventory, shop, camp and medical state restore consistently', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 817);
        const hk = `${w0.player.hex.x},${w0.player.hex.y}`;
        await teleportToShop(page, SHOP1);
        await page.evaluate((hexKey) => {
            window.__neoPort.debugSetMoney(123.45);
            window.__neoPort.debugSetWoundFieldsForTest(104,
                { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.2, pain: 0.25, staunched: false });
            window.__neoPort.debugWorldAddCondition(82);
            window.__neoPort.debugSpawnGroundItem('98.1', 1, hexKey);
        }, shopKey(SHOP1));
        await clickWorldButton(page, 'conditions');
        await page.waitForTimeout(120);
        let w = await worldOf(page);
        const chest = w.inventoryUI.woundSlots.find((s) => s.id === 104).rect;
        await page.mouse.click(chest.x + chest.w / 2, chest.y + chest.h / 2);
        await page.waitForTimeout(80);
        w = await worldOf(page);
        assert.equal(w.panel.active, 'health');
        assert.equal(w.inventoryUI.selectedWoundId, 104);
        const medicalBefore = {
            selectedWoundId: w.inventoryUI.selectedWoundId,
            lines: [...(w.inventoryUI.medicalUI?.lines ?? [])],
            actions: (w.inventoryUI.medicalUI?.actions ?? []).map((a) => [a.key, a.kind, a.uid]),
        };
        assert.ok(medicalBefore.actions.length > 0, 'medical actions present before save');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);

        await clickWorldButton(page, 'camp');
        await page.waitForTimeout(120);
        w = await worldOf(page);
        assert.equal(w.panel.active, 'camp');
        const campBefore = {
            activeUid: w.camp.active?.uid ?? null,
            campUI: {
                activeCampUid: w.inventoryUI.campUI?.activeCampUid ?? null,
                campUids: [...(w.inventoryUI.campUI?.campBox?.items ?? [])].sort((a, b) => a - b),
                availUids: [...(w.inventoryUI.campUI?.availBox?.items ?? [])].sort((a, b) => a - b),
                bars: (w.inventoryUI.campUI?.bars ?? []).map((b) => [b.key, b.label, b.visible]),
            },
            availCampUids: [...w.camp.availCampUids].sort((a, b) => a - b),
            tileCampUids: [...w.camp.tileCampUids].sort((a, b) => a - b),
            markers: [...w.camp.markers].sort((a, b) => a - b),
        };
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);

        await clickWorldButton(page, 'items');
        await page.waitForTimeout(150);
        w = await worldOf(page);
        assert.equal(w.panel.active, 'shop');
        const before = {
            hex: { ...w.player.hex },
            date: { ...w.date },
            turns: w.turns,
            ap: w.player.ap.left,
            money: w.texts.money,
            items: w.inventory.items.map((i) => [i.uid, i.defId, i.location.kind, i.location.slotIndex ?? null,
                i.location.hexKey ?? null, i.durability]),
            groundShop: (w.groundByHex[shopKey(SHOP1)] ?? []).map((i) => i.uid).sort((a, b) => a - b),
            groundHere: (w.groundByHex[hk] ?? []).map((i) => i.uid).sort((a, b) => a - b),
            wounds: JSON.parse(JSON.stringify(w.state.wounds)),
            conditions: [...w.state.activeConditionIds].sort((a, b) => a - b),
        };
        const shopUIUids = w.inventoryUI.items.filter((i) => i.source === 'ground').map((i) => i.uid).sort((a, b) => a - b);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        assert.ok(raw && raw.length > 100);

        // Simulate a fresh page refresh, then load the save into a new session.
        await page.reload();
        await waitPhase(page, 'menu');
        await openWorldSeeded(env, page, 818);
        const loaded = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        await page.waitForTimeout(120);
        let st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'none', 'panel snapshot closed after refresh+load');
        assert.equal(w.panel.active, 'none');
        assert.equal(w.inventoryUI.mode, 'none');
        assert.equal(w.craftUI.open, false);
        assert.equal(w.scavengeUI.open, false);
        assert.equal(w.panel.inputBlocked, false);

        assert.deepEqual(w.player.hex, before.hex);
        assert.deepEqual(w.date, before.date);
        assert.equal(w.turns, before.turns);
        assert.equal(w.player.ap.left, before.ap);
        assert.equal(w.texts.money, before.money);
        assert.deepEqual(w.inventory.items.map((i) => [i.uid, i.defId, i.location.kind, i.location.slotIndex ?? null,
            i.location.hexKey ?? null, i.durability]), before.items, 'inventory restored consistently');
        assert.deepEqual((w.groundByHex[shopKey(SHOP1)] ?? []).map((i) => i.uid).sort((a, b) => a - b), before.groundShop,
            'shop stock restored consistently');
        assert.deepEqual((w.groundByHex[hk] ?? []).map((i) => i.uid).sort((a, b) => a - b), before.groundHere,
            'ground items restored consistently');
        assert.deepEqual(JSON.parse(JSON.stringify(w.state.wounds)), before.wounds, 'wound/medical state restored');
        assert.deepEqual([...w.state.activeConditionIds].sort((a, b) => a - b), before.conditions);

        // Reopen shop panel after load and verify it matches the saved display/state.
        await clickWorldButton(page, 'items');
        await page.waitForTimeout(150);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'shop');
        assert.equal(w.inventoryUI.mode, 'items');
        assert.equal(w.texts.money, before.money);
        assert.deepEqual(w.inventoryUI.items.filter((i) => i.source === 'ground').map((i) => i.uid).sort((a, b) => a - b),
            shopUIUids, 'reopened shop panel renders the restored stock');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);

        // Reopen health panel after load and verify medical display/actions match pre-save.
        await clickWorldButton(page, 'conditions');
        await page.waitForTimeout(120);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'health');
        const chestAfter = w.inventoryUI.woundSlots.find((s) => s.id === 104).rect;
        await page.mouse.click(chestAfter.x + chestAfter.w / 2, chestAfter.y + chestAfter.h / 2);
        await page.waitForTimeout(80);
        w = await worldOf(page);
        assert.equal(w.inventoryUI.selectedWoundId, 104);
        assert.deepEqual([...(w.inventoryUI.medicalUI?.lines ?? [])], medicalBefore.lines, 'medical lines restored');
        assert.deepEqual((w.inventoryUI.medicalUI?.actions ?? []).map((a) => [a.key, a.kind, a.uid]),
            medicalBefore.actions, 'medical actions restored');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(80);

        // Reopen camp panel after load and verify camp display/state matches pre-save.
        await clickWorldButton(page, 'camp');
        await page.waitForTimeout(120);
        st = await state(page);
        w = st.world;
        assert.equal(st.panel.active, 'camp');
        assert.equal(w.camp.active?.uid ?? null, campBefore.activeUid);
        assert.deepEqual({
            activeCampUid: w.inventoryUI.campUI?.activeCampUid ?? null,
            campUids: [...(w.inventoryUI.campUI?.campBox?.items ?? [])].sort((a, b) => a - b),
            availUids: [...(w.inventoryUI.campUI?.availBox?.items ?? [])].sort((a, b) => a - b),
            bars: (w.inventoryUI.campUI?.bars ?? []).map((b) => [b.key, b.label, b.visible]),
        }, campBefore.campUI, 'camp panel display restored');
        assert.deepEqual([...w.camp.availCampUids].sort((a, b) => a - b), campBefore.availCampUids);
        assert.deepEqual([...w.camp.tileCampUids].sort((a, b) => a - b), campBefore.tileCampUids);
        assert.deepEqual([...w.camp.markers].sort((a, b) => a - b), campBefore.markers);

        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
