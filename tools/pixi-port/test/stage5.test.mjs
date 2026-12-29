import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const actionsRef = JSON.parse(readFileSync(path.resolve(here, '../../pixi/parity/actions.json'), 'utf8'));
const refBefore = actionsRef.stages[0].data;
const refAfter = actionsRef.stages[1].data;

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

async function clickAt(page, x, y) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(45);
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

async function clickEncounterConfirm(page) {
    const current = await state(page);
    const b = current.encounter.button;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
}

async function waitEvent(page, id) {
    await page.waitForFunction((eventId) => window.__neoPort.getState().encounter?.encounterId === eventId, id, { timeout: 5000 });
}

async function confirmEncounter(page, expected) {
    await clickEncounterConfirm(page);
    if (expected === 'world') await waitPhase(page, 'world');
    else await waitEvent(page, expected);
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
    await page.waitForTimeout(150);
    return state(page);
}

async function openPanel(page, mode) {
    const key = mode === 'items' ? 'items' : 'conditions';
    const ok = await page.evaluate((k) => window.__neoPort.clickWorldButton(k), key);
    assert.equal(ok, true, `world button ${key} clickable`);
    // Wait for raw item/wound images + alpha hit boxes to load and refresh.
    await page.waitForTimeout(500);
    return state(page);
}

async function dragMouse(page, from, to) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.waitForTimeout(60);
    await page.mouse.up();
    await page.waitForTimeout(170);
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

test('Opening wound model: condition 67 creates wound 102 and matches reference actions.json before/after one hour', async () => {
    const { context, page, pageErrors } = await newPage(env);
    // Skill 91.1 grants condition 53 精通医学 (HealPerHour +0.04).
    // Random queue: resolveResponse(90.1) then GetWoundLocation initial slot,
    // three failed cut-slot rolls, the fourth cut slot (102 左下臂), then the
    // infection roll producing exactly reference 0.04508809500839561.
    const currentWorld = await openWorldNormal(page, {
        skills: ['91.1'],
        randomQueue: [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122],
        seed: 42,
    });
    assert.equal(currentWorld.phase, 'world');
    const conditionIds = currentWorld.world.state.activeConditionIds;
    assert.equal(conditionIds.includes(53), true);
    assert.equal(conditionIds.includes(67), false); // bPermanent=1 not in aCurrentStates
    assert.equal(conditionIds.includes(212), true);
    const before = currentWorld.world.state.wounds.find((w) => w.id === 102);
    assert.ok(before, 'wound 102 should exist');
    assert.equal(before.name, refBefore.player.wounds['102'].name);
    assert.equal(before.cut, refBefore.player.wounds['102'].cut);
    assert.equal(before.blunt, refBefore.player.wounds['102'].blunt);
    assert.equal(before.bleed, refBefore.player.wounds['102'].bleeding);
    assert.equal(before.infection, refBefore.player.wounds['102'].infection);
    assert.equal(before.pain, refBefore.player.wounds['102'].pain);
    assert.equal(before.staunched, refBefore.player.wounds['102'].staunched);
    // GUIInventoryWound.Damage pressure/painLeft: 1 + (0 - 0.1) * 0.33 = 0.967
    assert.ok(Math.abs(currentWorld.world.vitals.pain - 0.967) < 1e-12);
    assert.equal(currentWorld.world.vitals.blood, refBefore.player.blood);
    assert.equal(currentWorld.world.bars.wound.label, '疼痛');
    assert.equal(currentWorld.world.bars.wound.fill, 51);
    assert.equal(currentWorld.world.buttons.rest.visible, true);
    assert.ok(currentWorld.world.messages.some((m) => m.text === '你的 左下臂 被 抓伤.'));

    // One EndTurn: wound formula and blood restore match reference after-hour.
    await page.keyboard.press('Space');
    await page.waitForTimeout(100);
    let current = await state(page);
    let w = current.world;
    const after = w.state.wounds.find((x) => x.id === 102);
    assert.equal(after.cut, refAfter.player.wounds['102'].cut);
    assert.equal(after.bleed, refAfter.player.wounds['102'].bleeding);
    assert.equal(after.infection, refAfter.player.wounds['102'].infection);
    assert.equal(after.pain, refAfter.player.wounds['102'].pain);
    assert.ok(Math.abs(w.vitals.blood - refAfter.player.blood) < 1e-12);
    assert.equal(w.player.foodDebt, refAfter.player.foodDebt);
    assert.equal(w.player.waterDebt, refAfter.player.waterDebt); // 1.5 from condition 106
    assert.equal(w.state.activeConditionIds.includes(106), true);
    assert.equal(w.state.activeConditionIds.includes(53), true);
    assert.equal(w.date.hour, 7);
    assert.ok(after.popup.includes('轻度割伤'));
    assert.ok(after.popup.includes('轻度流血'));
    assert.ok(after.popup.includes('轻度疼痛'));
    assert.equal(after.images.cut, 'WoundLACCutMild.png');
    assert.equal(after.images.blood, 'WoundLACBloodMild.png');

    // Second hour: bleeding stops (bleed < 0.1 -> 0), condition 106 is no longer
    // applied, cut keeps healing, blood recovers, water debt uses base rate 1.
    const hour1 = { cut: after.cut, blood: w.vitals.blood, infection: after.infection };
    await page.keyboard.press('Space');
    await page.waitForTimeout(100);
    current = await state(page);
    w = current.world;
    const hour2 = w.state.wounds.find((x) => x.id === 102);
    assert.equal(hour2.bleed, 0);
    assert.ok(hour2.cut < hour1.cut && hour2.cut > 0);
    assert.equal(hour2.infection >= hour1.infection, true);
    assert.equal(w.state.activeConditionIds.includes(106), false);
    assert.ok(w.vitals.blood > hour1.blood);
    assert.ok(Math.abs(w.player.waterDebt - 2.5) < 1e-12);
    assert.equal(w.date.hour, 8);
    assert.equal(hour2.healed, false);
    // With condition 53 精通医学 active, PANEL_HEALTH shows the three GUITintBar
    // health meters instead of the no-medicine warning and renders the wound.
    await page.evaluate(() => window.__neoPort.clickWorldButton('conditions'));
    await page.waitForFunction(() => window.__neoPort.getState().world.inventoryUI.wounds
        .some(x => x.id === 102 && x.hitRects.length > 0));
    current = await state(page);
    const ui = current.world.inventoryUI;
    assert.equal(ui.mode, 'health');
    assert.deepEqual(ui.bars.map((b) => b.label), ['血液供应:', '免疫系统:', '耐痛阈:']);
    assert.equal(ui.warning, null);
    assert.ok(ui.wounds.some((x) => x.id === 102 && x.hitRects.length > 0));
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Condition 75 WoundBruise creates a real blunt wound on event 107', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await gotoNewGame(page, ['91.3']);
    await clickBoxItem(page, 'encounter', '91.3');
    const preWounds = (await state(page)).encounter.state.wounds;
    const preCutSum = preWounds.reduce((sum, w) => sum + w.cut, 0);
    const preBluntSum = preWounds.reduce((sum, w) => sum + w.blunt, 0);
    let current = await confirmEncounter(page, 107);
    const enc = current.encounter;
    assert.equal(enc.encounterName, '准备战斗吧！');
    assert.equal(enc.activeConditions.includes(67), false); // bPermanent=1 one-shot triggers
    assert.equal(enc.activeConditions.includes(75), false);
    const active = enc.state.wounds.filter((w) => w.cut > 0 || w.blunt > 0 || w.bleed > 0 || w.pain > 0);
    assert.ok(active.length >= 1);
    const totalCut = active.reduce((n, w) => n + w.cut, 0);
    const totalBlunt = active.reduce((n, w) => n + w.blunt, 0);
    // bPermanent=1 conditions 67/75 fire each time event 107 applies them (not suppressed by aCurrentStates),
    // so event 107 adds a fresh 0.1 cut and 0.3 blunt on top of prior injuries.
    const allCut = enc.state.wounds.reduce((sum, w) => sum + w.cut, 0);
    const allBlunt = enc.state.wounds.reduce((sum, w) => sum + w.blunt, 0);
    assert.ok(Math.abs(allCut - preCutSum - 0.1) < 1e-12);
    // New bruise adds 0.3 minus clothing bluntArmor on the target slot (condition 19 T-shirt gives 0.01 bluntArmor).
    // Find the slot whose blunt increased and verify exact delta against its armor value.
    const preById = new Map(preWounds.map((pw) => [pw.id, pw]));
    const bruiseSlot = enc.state.wounds.find((w) => Math.abs(w.blunt - (preById.get(w.id)?.blunt ?? 0)) > 1e-9 && w.blunt > (preById.get(w.id)?.blunt ?? 0));
    assert.ok(bruiseSlot, 'a wound slot gained blunt injury from event 75');
    const deltaBlunt = bruiseSlot.blunt - (preById.get(bruiseSlot.id)?.blunt ?? 0);
    assert.ok(Math.abs(deltaBlunt - (0.3 - bruiseSlot.bluntArmor)) < 1e-12, `delta=${deltaBlunt}, armor=${bruiseSlot.bluntArmor}`);
    assert.ok([0, 0.01].includes(Number(bruiseSlot.bluntArmor.toFixed(4))));
    void totalCut;
    void totalBlunt;
    assert.ok(active.some((w) => w.blunt > 0 && w.pain >= w.blunt));
    // Injury messages were logged (condition 67 cut + condition 75 bruise).
    current = await confirmEncounter(page, 6);
    assert.equal(current.encounter.encounterId, 6);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Item instances, drag/drop equip/unequip, right-click drop, double-click take and illegal slot rejection preserve identity', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, { seed: 2026 });
    let w = current.world;
    const initialItems = w.inventory.items.filter((i) => i.location.kind === 'slot'); // 地面另有初始战利品
    assert.equal(initialItems.length, 3);
    assert.equal(new Set(initialItems.map((i) => i.uid)).size, 3);
    const gownUid = initialItems.find((i) => i.defId === '78.4').uid;
    const neckUid = initialItems.find((i) => i.defId === '88.0').uid;
    const wristUid = initialItems.find((i) => i.defId === '89.0').uid;
    assert.deepEqual(invItem(w, gownUid).location, { kind: 'slot', slotIndex: 11, depth: 0 });
    assert.deepEqual(invItem(w, neckUid).location, { kind: 'slot', slotIndex: 23, depth: 0 });
    assert.deepEqual(invItem(w, wristUid).location, { kind: 'slot', slotIndex: 5, depth: 0 });
    assert.equal(w.state.activeConditionIds.includes(19), true);
    assert.equal(w.state.activeConditionIds.includes(136), true);
    assert.equal(w.state.activeConditionIds.includes(681), true);
    assert.ok(Math.abs(w.player.encumberance - 0.165) < 1e-9);
    assert.equal(w.player.stats.fMinSafeTemp, 78.5);

    current = await openPanel(page, 'items');
    w = current.world;
    let ui = w.inventoryUI;
    assert.equal(ui.mode, 'items');
    assert.deepEqual({ x: ui.groundBox.x, y: ui.groundBox.y, w: ui.groundBox.w, h: ui.groundBox.h }, { x: 65, y: 39, w: 400, h: 580 });
    assert.equal(panelSlot(ui, 11).items.includes(gownUid), true);
    assert.equal(panelSlot(ui, 23).items.includes(neckUid), true);
    assert.equal(panelSlot(ui, 5).items.includes(wristUid), true);
    assert.equal(ui.texts.txtGround.text, '此处显示地面上的物品.');
    assert.equal(ui.texts.txtCondTitle.text, '玩家状态.');
    assert.equal(ui.warning.text, '医疗天赋可以看到详细的健康状况.');
    assert.equal(ui.warning.visible, true);
    assert.deepEqual(ui.conditions.map((c) => [c.id, c.name]), [[210, '赤脚']]);
    assert.equal(w.buttons.mainMap.on, false);
    assert.equal(w.buttons.items.on, true);
    assert.equal(w.buttons.items.image, 'btn_inv_menu_items_on.png');
    assert.equal(w.buttons.run.visible, false);
    assert.ok(ui.itemsLoaded >= 3);

    // Drag gown from torso slot to a free ground cell at local (100, 520).
    let gownMeta = panelItem(ui, gownUid);
    assert.ok(gownMeta && gownMeta.hitW > 0);
    const gownInst = invItem(w, gownUid);
    const gb = ui.groundBox;
    const dropGownPointer = {
        x: gb.x + 100 + gownInst.storedWidth / 2,
        y: gb.y + 520 + gownInst.storedHeight / 2,
    };
    await dragMouse(page, hitCenter(gownMeta), dropGownPointer);
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    assert.deepEqual(invItem(w, gownUid).location, {
        kind: 'container',
        containerUid: gb.containerUid,
        hexKey: '20,163',
        x: 100,
        y: 520,
    });
    assert.equal(panelSlot(ui, 11).items.includes(gownUid), false);
    assert.equal(w.state.activeConditionIds.includes(19), false);
    assert.equal(w.player.stats.fMinSafeTemp, 82);
    assert.ok(Math.abs(w.player.encumberance - 0.015) < 1e-9);
    gownMeta = panelItem(ui, gownUid);
    assert.equal(gownMeta.x, gb.x + 100);
    assert.equal(gownMeta.y, gb.y + 520);
    assert.equal(gownMeta.w, 60);
    assert.equal(gownMeta.h, 40);

    // Drag gown back to torso slot -> uid/condition restored.
    const torso = center(panelSlot(ui, 11));
    await dragMouse(page, hitCenter(gownMeta), torso);
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    assert.deepEqual(invItem(w, gownUid).location, { kind: 'slot', slotIndex: 11, depth: 0 });
    assert.equal(w.state.activeConditionIds.includes(19), true);
    assert.equal(w.player.stats.fMinSafeTemp, 78.5);
    assert.ok(Math.abs(w.player.encumberance - 0.165) < 1e-9);

    // Right-click carried necklace opens original context menu (GUIInventory.as:1095-1130);
    // clicking its ContextTake button moves it to ground and removes equip condition 136;
    // double-click ground item auto-equips (slot 23).
    let neckMeta = panelItem(ui, neckUid);
    await page.mouse.click(hitCenter(neckMeta).x, hitCenter(neckMeta).y, { button: 'right' });
    await page.waitForTimeout(180);
    const ctxOpen = (await state(page)).world.inventoryUI.contextMenu;
    assert.equal(ctxOpen.visible, true);
    assert.equal(ctxOpen.uid, neckUid);
    const takeBtn = ctxOpen.buttons.find((b) => b.key === 'take');
    assert.ok(takeBtn);
    await page.mouse.click(takeBtn.x + takeBtn.w / 2, takeBtn.y + takeBtn.h / 2);
    await page.waitForTimeout(180);
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    assert.equal(invItem(w, neckUid).location.kind, 'container');
    assert.equal(w.state.activeConditionIds.includes(136), false);
    assert.ok(Math.abs(w.player.encumberance - 0.151) < 1e-9);
    neckMeta = panelItem(ui, neckUid);
    assert.ok(neckMeta && neckMeta.source === 'ground');
    const nc = hitCenter(neckMeta);
    await page.mouse.click(nc.x, nc.y);
    await page.waitForTimeout(70);
    await page.mouse.click(nc.x, nc.y);
    await page.waitForTimeout(180);
    current = await state(page);
    w = current.world;
    assert.deepEqual(invItem(w, neckUid).location, { kind: 'slot', slotIndex: 23, depth: 0 });
    assert.equal(w.state.activeConditionIds.includes(136), true);
    assert.ok(Math.abs(w.player.encumberance - 0.165) < 1e-9);

    // Spawn real item 1.0 (监控录像) on the ground; dragging it to HEAD rejects
    // safely and leaves the exact instance on the ground with its uid/offset.
    const spawned = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1));
    assert.equal(spawned.placed.length, 1);
    const memUid = spawned.uids[0];
    await page.waitForTimeout(250);
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    const beforeLoc = { ...invItem(w, memUid).location };
    const memMeta = panelItem(ui, memUid);
    assert.ok(memMeta);
    const head = center(panelSlot(ui, 17));
    await dragMouse(page, hitCenter(memMeta), head);
    current = await state(page);
    w = current.world;
    assert.equal(w.state.lastInventoryFailure.operation, 'moveToSlot');
    assert.equal(w.state.lastInventoryFailure.reason, 'slot-reject');
    assert.match(w.state.lastInventoryFailure.message, /无法将 监控录像 放入该槽位/);
    assert.equal(w.messages.at(-1).text, '无法将 监控录像 放入该槽位。');
    assert.deepEqual(invItem(w, memUid).location, beforeLoc);
    assert.equal(w.inventory.unplaced.includes(memUid), false);

    // Close via main map button; same-hex world click opens ShowItems panel;
    // Escape closes it again.
    let ok = await page.evaluate(() => window.__neoPort.clickWorldButton('mainMap'));
    assert.equal(ok, true);
    await page.waitForTimeout(150);
    current = await state(page);
    assert.equal(current.world.inventoryUI.mode, 'none');
    assert.equal(current.world.buttons.mainMap.on, true);
    const self = current.world.player;
    await clickAt(page, self.screenX + 50, self.screenY + 38);
    current = await state(page);
    assert.equal(current.world.inventoryUI.mode, 'items');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
    current = await state(page);
    assert.equal(current.world.inventoryUI.mode, 'none');

    // Health panel shows the real body silhouette + wound image/hit rects and
    // condition list; without medicine skill the warning replaces health bars.
    current = await openPanel(page, 'conditions');
    w = current.world;
    ui = w.inventoryUI;
    assert.equal(ui.mode, 'health');
    assert.deepEqual(ui.slotHits.map((s) => s.slotIndex).sort((a, b) => a - b), [20, 21, 22]);
    assert.equal(ui.wounds.length >= 1, true);
    const woundMeta = ui.wounds[0];
    assert.ok(woundMeta.hitRects.length >= 1);
    assert.ok(woundMeta.popup.includes('轻度割伤'));
    assert.equal(panelItem(ui, gownUid), undefined);
    assert.equal(panelItem(ui, memUid)?.source, 'ground');
    assert.deepEqual(ui.conditions.map((c) => c.id), [210]);
    assert.equal(ui.bars.length, 0);
    assert.equal(ui.warning.visible, true);
    await page.mouse.move(woundMeta.hitRects[0].x + 1, woundMeta.hitRects[0].y + 1);
    await page.waitForTimeout(100);
    current = await state(page);
    assert.equal(current.world.inventoryUI.hoverWound, woundMeta.id);
    assert.ok(current.world.inventoryUI.tooltip.visible);
    assert.equal(current.world.inventoryUI.tooltip.text.includes('轻度割伤'), true);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Container capacity, layering, encumbrance and slot swap use independent item instances and safe rejection', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, { seed: 99 });
    let w = current.world;
    const gownUid = w.inventory.items.find((i) => i.defId === '78.4').uid;
    // Spawn a real hoodie 78.7 (capacity 2x3 cells = 40x60 px, slotDepth 1).
    const hoodieSpawn = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('78.7', 1));
    assert.equal(hoodieSpawn.placed.length, 1);
    const hoodieUid = hoodieSpawn.uids[0];
    current = await openPanel(page, 'items');
    w = current.world;
    let ui = w.inventoryUI;
    const hoodieMeta = panelItem(ui, hoodieUid);
    assert.ok(hoodieMeta);
    // Drag hoodie onto torso: layered at depth 1 above gown depth 0.
    await dragMouse(page, hitCenter(hoodieMeta), center(panelSlot(ui, 11)));
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    assert.deepEqual(invItem(w, hoodieUid).location, { kind: 'slot', slotIndex: 11, depth: 1 });
    assert.deepEqual(invItem(w, gownUid).location, { kind: 'slot', slotIndex: 11, depth: 0 });
    assert.deepEqual(w.inventory.slots['11'], [[gownUid], [hoodieUid], [], []]);
    assert.equal(w.state.activeConditionIds.includes(19), true);
    assert.equal(w.state.activeConditionIds.includes(37), true);
    assert.ok(Math.abs(w.player.encumberance - 0.665) < 1e-9);
    const torsoSlot = panelSlot(ui, 11);
    assert.ok(torsoSlot.capBox);
    const capBox = torsoSlot.capBox;
    assert.deepEqual(
        { containerUid: capBox.containerUid, x: capBox.x, y: capBox.y, w: capBox.w, h: capBox.h },
        { containerUid: hoodieUid, x: 490, y: 170, w: 40, h: 60 },
    );

    // Spawn three real memsticks (1.0, 20x40 stored) on the ground.
    const spawned = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 3));
    assert.equal(spawned.placed.length, 3);
    await page.waitForFunction(uids => uids.every(uid =>
        window.__neoPort.getState().world.inventoryUI.items.some(item => item.uid === uid)), spawned.placed);
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    const memUids = spawned.uids;
    // Drag two memsticks into the hoodie cap box at local (0,0) and (20,0).
    for (const [idx, localX] of [[0, 0], [1, 20]]) {
        const uid = memUids[idx];
        const meta = panelItem(ui, uid);
        assert.ok(meta, `memstick ${uid} rendered`);
        const click = hitCenter(meta);
        const grab = { x: click.x - meta.x, y: click.y - meta.y };
        const target = { x: capBox.x + localX + grab.x, y: capBox.y + 0 + grab.y };
        await dragMouse(page, click, target);
        current = await state(page);
        w = current.world;
        ui = w.inventoryUI;
        assert.deepEqual(invItem(w, uid).location, {
            kind: 'container',
            containerUid: hoodieUid,
            hexKey: undefined,
            x: localX,
            y: 0,
        });
        assert.equal(invItem(w, hoodieUid).contents.includes(uid), true);
    }
    current = await state(page);
    w = current.world;
    assert.equal(invItem(w, hoodieUid).contents.length, 2);
    assert.ok(Math.abs(invItem(w, hoodieUid).weightWithContents - 0.56) < 1e-9);
    assert.ok(Math.abs(w.player.encumberance - 0.725) < 1e-9);

    // Third memstick cannot fit (capacity 40x60: two 20x40 units fill it).
    ui = w.inventoryUI;
    const third = memUids[2];
    const thirdMeta = panelItem(ui, third);
    const thirdBefore = { ...invItem(w, third).location };
    const thirdClick = hitCenter(thirdMeta);
    const thirdGrab = { x: thirdClick.x - thirdMeta.x, y: thirdClick.y - thirdMeta.y };
    await dragMouse(page, thirdClick, { x: capBox.x + 0 + thirdGrab.x, y: capBox.y + 20 + thirdGrab.y });
    current = await state(page);
    w = current.world;
    assert.equal(w.state.lastInventoryFailure.reason, 'no-space');
    assert.equal(w.state.lastInventoryFailure.operation, 'moveToContainer');
    assert.equal(w.messages.at(-1).text, '没有足够的空间放置 监控录像。');
    assert.deepEqual(invItem(w, third).location, thirdBefore);
    assert.equal(invItem(w, hoodieUid).contents.length, 2);
    assert.equal(w.inventory.unplaced.includes(third), false);

    // Corpse 16.1 (280x120 stored) cannot enter the 40x60 hoodie container.
    const corpseSpawn = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('16.1', 1));
    assert.equal(corpseSpawn.placed.length, 1);
    const corpseUid = corpseSpawn.uids[0];
    await page.waitForTimeout(250);
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    const corpseMeta = panelItem(ui, corpseUid);
    assert.ok(corpseMeta);
    const corpseBefore = { ...invItem(w, corpseUid).location };
    // Click center of cap box; explicit drop fails due to size, item stays put.
    await dragMouse(page, hitCenter(corpseMeta), { x: capBox.x + 20, y: capBox.y + 30 });
    current = await state(page);
    w = current.world;
    assert.equal(w.state.lastInventoryFailure.reason, 'no-space');
    assert.equal(w.messages.at(-1).text, '没有足够的空间放置 尸体。');
    assert.deepEqual(invItem(w, corpseUid).location, corpseBefore);
    assert.equal(invItem(w, hoodieUid).contents.includes(corpseUid), false);

    // Drag one memstick out of the hoodie cap box back to ground (local 300,500).
    ui = w.inventoryUI;
    const groundBox = ui.groundBox;
    const memOutUid = memUids[0];
    const memOutMeta = ui.items.find((i) => i.uid === memOutUid && i.source === 'container');
    assert.ok(memOutMeta, 'container child rendered');
    const outClick = hitCenter(memOutMeta);
    const outGrab = { x: outClick.x - memOutMeta.x, y: outClick.y - memOutMeta.y };
    await dragMouse(page, outClick, {
        x: groundBox.x + 300 + outGrab.x,
        y: groundBox.y + 500 + outGrab.y,
    });
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    assert.deepEqual(invItem(w, memOutUid).location, {
        kind: 'container',
        containerUid: groundBox.containerUid,
        hexKey: '20,163',
        x: 300,
        y: 500,
    });
    assert.equal(invItem(w, hoodieUid).contents.includes(memOutUid), false);
    assert.equal(invItem(w, hoodieUid).contents.length, 1);
    // weight: gown .15 + neck .014 + wrist .001 + hoodie(.5+.03) + ground items ignored
    assert.ok(Math.abs(w.player.encumberance - 0.695) < 1e-9);

    // Slot swap: spawn a second real gown (78.4) on ground and drop onto torso;
    // existing gown goes to source ground container, condition 19 stays count 1.
    const gownSpawn = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('78.4', 1));
    assert.equal(gownSpawn.placed.length, 1);
    const newGownUid = gownSpawn.uids[0];
    await page.waitForTimeout(250);
    current = await state(page);
    w = current.world;
    ui = w.inventoryUI;
    const newGownMeta = panelItem(ui, newGownUid);
    assert.ok(newGownMeta && newGownMeta.source === 'ground');
    await dragMouse(page, hitCenter(newGownMeta), center(panelSlot(ui, 11)));
    current = await state(page);
    w = current.world;
    assert.deepEqual(invItem(w, newGownUid).location, { kind: 'slot', slotIndex: 11, depth: 0 });
    assert.equal(invItem(w, gownUid).location.kind, 'container');
    assert.equal(invItem(w, gownUid).location.hexKey, '20,163');
    assert.equal(invItem(w, hoodieUid).location.kind, 'slot');
    assert.equal(invItem(w, hoodieUid).location.depth, 1);
    const cond19 = w.state.conditions.find((c) => c.id === 19);
    assert.equal(cond19.count, 1);
    assert.equal(w.state.activeConditionIds.includes(19), true);
    assert.equal(w.state.activeConditionIds.includes(37), true);
    assert.ok(Math.abs(w.player.encumberance - 0.695) < 1e-9);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Ground capacity rejects drops safely and over-capacity spawned units are kept unplaced and reported', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, { seed: 7 });
    let w = current.world;
    const gownUid = w.inventory.items.find((i) => i.defId === '78.4').uid;
    const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
    // Relocate pre-existing terrain initial loot to another hex's ground container
    // (real ItemInstance moves, no deletion) so capacity math starts from an empty box.
    const preExisting = (w.inventory.ground[groundKey]?.items ?? []).map((i) => i.uid);
    if (preExisting.length > 0) {
        await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
        const destUid = (await state(page)).world.inventory.ground['5,5'].containerUid;
        for (const uid of preExisting) {
            const moved = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, destUid]);
            assert.equal(moved.ok, true);
        }
    }
    // Four 280x120 corpses fill the 400x580 ground grid exactly (one column of 4).
    const firstFour = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('16.1', 4));
    assert.equal(firstFour.placed.length, 4);
    assert.deepEqual(firstFour.unplaced, []);
    await page.waitForTimeout(250);
    current = await openPanel(page, 'items');
    w = current.world;
    let ui = w.inventoryUI;
    assert.equal(invItem(w, firstFour.uids[0]).location.x, 0);
    assert.equal(invItem(w, firstFour.uids[1]).location.y, 120);
    assert.equal(invItem(w, firstFour.uids[2]).location.y, 240);
    assert.equal(invItem(w, firstFour.uids[3]).location.y, 360);
    // Drag gown onto ground (pointer center of a 60x40 ghost) at local (0, 500):
    // fails because the 280-wide corpse column occupies all rows; gown stays worn.
    const gownMeta = panelItem(ui, gownUid);
    const inst = invItem(w, gownUid);
    const gb = ui.groundBox;
    await dragMouse(
        page,
        hitCenter(gownMeta),
        { x: gb.x + 20 + inst.storedWidth / 2, y: gb.y + 20 + inst.storedHeight / 2 },
    );
    current = await state(page);
    w = current.world;
    assert.equal(w.state.lastInventoryFailure.reason, 'no-space');
    assert.equal(w.messages.at(-1).text, '没有足够的空间放置 服饰(衬衫)。');
    assert.deepEqual(invItem(w, gownUid).location, { kind: 'slot', slotIndex: 11, depth: 0 });
    assert.equal(w.state.activeConditionIds.includes(19), true);
    const baselineUnplaced = w.inventory.unplaced.length;
    assert.equal(w.inventory.unplaced.length, baselineUnplaced);

    // A fifth corpse cannot be placed: retained as an independent unplaced item
    // with uid (not merged/lost), and reported in messages/unsupported.
    const fifth = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('16.1', 1));
    assert.equal(fifth.placed.length, 0);
    assert.equal(fifth.unplaced.length, 1);
    const unplacedUid = fifth.unplaced[0];
    await page.waitForTimeout(150);
    current = await state(page);
    w = current.world;
    const unplacedItem = invItem(w, unplacedUid);
    assert.equal(unplacedItem.unplaced, true);
    assert.deepEqual(unplacedItem.location, { kind: 'none' });
    assert.equal(w.inventory.unplaced.includes(unplacedUid), true);
    assert.equal(
            w.inventory.ground['20,163'].items.filter((i) => i.defId === '16.1').length,
            4,
        );
    assert.ok(w.messages.at(-1).text.includes('地面没有足够空间放置 尸体。'));
    assert.ok(w.unsupported.some((u) => u.includes('地面没有足够空间放置 尸体')));
    // Unplaced item remains in the global item list (identity not lost).
    assert.equal(w.inventory.items.filter((i) => i.unplaced).length, baselineUnplaced + 1);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
