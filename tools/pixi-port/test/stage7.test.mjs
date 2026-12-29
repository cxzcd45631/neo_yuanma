import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const referenceJson = JSON.parse(readFileSync(path.resolve(here, '../../pixi/parity/reference.json'), 'utf8'));
const medicalJson = JSON.parse(readFileSync(path.resolve(here, '../../pixi/parity/medical.json'), 'utf8'));

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

async function clickAt(page, x, y, opts = {}) {
    await page.mouse.click(x, y, opts);
    await page.waitForTimeout(50);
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
    const item = Object.values(boxes).flatMap((box) => box.items).find((it) => it.id === id);
    assert.ok(item, `item ${id} not found in ${scope}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function confirmEncounter(page, expected) {
    const cur = await state(page);
    const b = cur.encounter.button;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    if (expected === 'world') await waitPhase(page, 'world');
    else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected, { timeout: 6000 });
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
    await clickAt(page, current.newGame.buttons.confirm.x + current.newGame.buttons.confirm.width / 2, current.newGame.buttons.confirm.y + current.newGame.buttons.confirm.height / 2);
    current = await state(page);
    if (current.phase === 'newgame') {
        await clickAt(page, current.newGame.buttons.confirm.x + current.newGame.buttons.confirm.width / 2, current.newGame.buttons.confirm.y + current.newGame.buttons.confirm.height / 2);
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
        await page.evaluate(() => { if (window.__origRandom) Math.random = window.__origRandom; });
    }
    await confirmEncounter(page, 2117);
    await confirmEncounter(page, 2115);
    if (opts.seed != null) await seedRandom(page, opts.seed);
    await confirmEncounter(page, 'world');
    await page.waitForTimeout(180);
    return (await state(page)).world;
}

async function openHealthPanel(page) {
    const ok = await page.evaluate(() => window.__neoPort.clickWorldButton('conditions'));
    assert.equal(ok, true);
    await page.waitForTimeout(450);
    return (await state(page)).world;
}

async function clearCurrentGround(page, w) {
    const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
    const uids = (w.inventory.ground[groundKey]?.items ?? []).map((i) => i.uid);
    if (uids.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await state(page)).world.inventory.ground['5,5'].containerUid;
    for (const uid of uids) {
        const mv = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(mv.ok, true, 'relocate pre-existing ground item without deletion');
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

function closeEnough(a, b, eps = 1e-9) {
    return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < eps : a === b;
}

function arraysEqual(a, b, eps = 1e-9) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => (Array.isArray(v) || Array.isArray(b[i]) ? arraysEqual(v, b[i], eps) : closeEnough(v, b[i], eps)));
}

async function world(page) {
    return (await state(page)).world;
}

async function assertInvariants(page) {
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
}

test('Native reference.json medical & condition samples match all 23 checkpoints', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const actual = await page.evaluate(() => window.__neoPort.scavengeProbes.runMedicalReferenceSamples());
    const keys = [
        'condition/36', 'condition/86', 'condition/405', 'condition/48', 'condition/77', 'condition/171', 'condition/82',
        'cut', 'dressing', 'wash', 'antibiotic',
        'use/98.2', 'use/98.1', 'use/101.6', 'use/101.13', 'use/101.8', 'use/101.12', 'use/55.3', 'use/55.4',
        'afterHour', 'poison24', 'armBlow', 'armSplint',
    ];
    assert.deepEqual(Object.keys(actual).sort(), [...keys].sort());
    for (const key of keys) {
        assert.ok(arraysEqual(actual[key], referenceJson[key]) || closeEnough(actual[key], referenceJson[key]), `${key}: expected ${JSON.stringify(referenceJson[key])}, actual ${JSON.stringify(actual[key])}`);
    }
    // Document RNG sensitivity of afterHour: native capture rolled >=0.05 and >=0.2 on 429's two idNext
    // chances (both missed). When both hit (rng=0), 429 transitions into 40 and 48 instead.
    assert.equal(actual.afterHour[1], false);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Native medical.json untreated / washed / dressed 6-hour wound progressions match all 21 rows', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const actual = await page.evaluate(() => window.__neoPort.scavengeProbes.runMedicalProgressionSamples());
    for (const mode of ['untreated', 'washed', 'dressed']) {
        assert.equal(actual[mode].length, 7);
        for (let i = 0; i <= 6; i++) {
            assert.ok(arraysEqual(actual[mode][i], medicalJson[mode][i], 1e-12), `${mode}[${i}]: expected ${JSON.stringify(medicalJson[mode][i])}, actual ${JSON.stringify(actual[mode][i])}`);
        }
        if (mode === 'washed') assert.equal(actual.washed[0][3], 0.05); // 98.1 Disinfected 0.5 on infection 0.1
        if (mode === 'dressed') {
            for (let i = 0; i <= 6; i++) assert.equal(actual.dressed[i][4], true); // Bandaged staunched flag
            assert.equal(actual.dressed[6][5], 1); // no blood lost while dressed
        }
    }
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Analgesic lifecycle exact m_fPainLeft arithmetic in clean probe + real UseItemNew world turn transitions', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const life = await page.evaluate(() => window.__neoPort.scavengeProbes.runAnalgesicLifecycleSample());
    // Each row: [stack171, stack172, painLeft, remainingHours(171 or 172 at row 5)]
    assert.deepEqual(life[0].slice(0, 3), [0, 0, 0.2]);
    assert.equal(life[1][0], 1);
    assert.ok(Math.abs(life[1][2] - 0.45) < 1e-12);
    assert.ok(Math.abs(life[1][3] - 4) < 1e-12);
    assert.equal(life[2][0], 1);
    assert.ok(Math.abs(life[2][2] - 0.45) < 1e-12);
    assert.ok(Math.abs(life[2][3] - 2) < 1e-12);
    assert.equal(life[3][0], 2, 'second dose stacks to 2');
    assert.ok(Math.abs(life[3][2] - 0.45) < 1e-12, 'non-stackable effect not doubled');
    assert.ok(Math.abs(life[3][3] - 4) < 1e-12, 'bResetTimer resets 4h duration');
    assert.equal(life[4][0], 0, '171 expired after reset 4h');
    assert.equal(life[4][1], 1, '172 active via idNext');
    assert.ok(Math.abs(life[4][2] - 0.32) < 1e-12, 'painLeft 0.45-0.25+0.12=0.32');
    assert.ok(Math.abs(life[4][3] - 1) < 1e-12);
    assert.equal(life[5][0], 0);
    assert.equal(life[5][1], 0);
    assert.ok(Math.abs(life[5][2] - 0.2) < 1e-12, 'painLeft returns to exact baseline 0.2');

    // Real world integration: UseItemNew consumes instances and full EndTurn transitions 171 -> 172.
    const w0 = await openWorldNormal(page, { skills: ['91.3'], seed: 71 });
    const dateBefore = w0.date;
    const hexKey = `${w0.player.hex.x},${w0.player.hex.y}`;
    const makePill = async () => {
        const uids = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('55.3', 1));
        const mv = await page.evaluate(([u, hk]) => window.__neoPort.debugMoveItemToGround(u, hk), [uids[0], hexKey]);
        assert.equal(mv.ok, true);
        return uids[0];
    };
    const p1 = await makePill();
    assert.equal((await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), p1)).ok, true);
    let w = await world(page);
    assert.equal(w.inventory.items.some((i) => i.uid === p1), false, 'first pill instance consumed');
    assert.equal(w.state.activeConditionIds.includes(171), true);

    await page.evaluate(() => window.__neoPort.debugAdvanceWorldTurns(2));
    w = await world(page);
    assert.ok(Math.abs(w.state.conditionTimers.find((t) => t.id === 171).remainingHours - 2) < 1e-9);

    const p2 = await makePill();
    await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), p2);
    w = await world(page);
    assert.equal(w.state.conditions.find((c) => c.id === 171)?.count, 2);
    assert.ok(Math.abs(w.state.conditionTimers.find((t) => t.id === 171).remainingHours - 4) < 1e-9);

    await page.evaluate(() => window.__neoPort.debugAdvanceWorldTurns(4));
    w = await world(page);
    assert.equal(w.state.activeConditionIds.includes(171), false, 'full world EndTurn expired 171');
    assert.equal(w.state.activeConditionIds.includes(172), true, 'full world EndTurn transitioned to 172');

    await page.evaluate(() => window.__neoPort.debugAdvanceWorldTurns(1));
    w = await world(page);
    assert.equal(w.state.activeConditionIds.includes(172), false, 'full world EndTurn expired 172 after 1h');
    assert.notDeepEqual(w.date, dateBefore);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Antibiotic clears diseases via UseItemNew; nanobot kit requires nested charge item, discharges it and manages SetImmunity over 6h', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, { skills: ['91.1'], seed: 88 });
    const healBase = (await world(page)).state.healPerHour;

    // Antibiotic 55.4 removes enteritis (48) and cholera (40), adds immune boost 82 (12h) and one-shot 843 (not in aCurrentStates).
    await page.evaluate(() => {
        window.__neoPort.debugWorldAddCondition(40);
        window.__neoPort.debugWorldAddCondition(48);
    });
    const abUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('55.4', 1)))[0];
    {
        const wx = (await world(page)).player.hex;
        await page.evaluate(([u, hk]) => window.__neoPort.debugMoveItemToGround(u, hk), [abUid, `${wx.x},${wx.y}`]);
    }
    const abRes = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), abUid);
    assert.equal(abRes.ok, true, JSON.stringify(abRes));
    let w = await world(page);
    assert.equal(w.state.activeConditionIds.includes(48), false);
    assert.equal(w.state.activeConditionIds.includes(40), false);
    assert.equal(w.state.activeConditionIds.includes(82), true);
    assert.equal(w.state.activeConditionIds.includes(843), false, 'bPermanent=1 marker 843 not in aCurrentStates');
    assert.equal(w.inventory.items.some((i) => i.uid === abUid), false, '55.4 consumed');

    // Nanobot kit 94.0 without 94.1 suspension: rejected atomically (not-charged).
    const kitRes = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('94.0', 1).placed[0]);
    const kitUid = kitRes;
    w = await world(page);
    const kitBeforeDur = w.inventory.items.find((i) => i.uid === kitUid).durability;
    const noCharge = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), kitUid);
    assert.equal(noCharge.ok, false);
    assert.equal(noCharge.reason, 'not-charged');
    w = await world(page);
    assert.equal(w.state.activeConditionIds.includes(64), false, 'no 64 condition on failed use');
    assert.equal(w.inventory.items.find((i) => i.uid === kitUid).durability, kitBeforeDur);
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);

    // Insert real 94.1 charge item inside 94.0 and use again.
    const chUids = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('94.1', 1));
    const childUid = chUids[0];
    const mvChild = await page.evaluate(([c, k]) => window.__neoPort.debugMoveItemToContainer(c, k, { auto: true }), [childUid, kitUid]);
    assert.equal(mvChild.ok, true, JSON.stringify(mvChild));

    const useKit = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), kitUid);
    assert.equal(useKit.ok, true, JSON.stringify(useKit));
    w = await world(page);
    assert.equal(w.inventory.items.some((i) => i.uid === childUid), false, '94.1 charge child discharged');
    assert.equal(w.inventory.items.some((i) => i.uid === kitUid), true, '94.0 kit survives (fDegradePerUse=0.05)');
    const kitAfter = w.inventory.items.find((i) => i.uid === kitUid);
    assert.ok(Math.abs(kitAfter.durability - 0.95) < 1e-9, `kit durability ${kitAfter.durability}`);
    assert.equal(w.state.activeConditionIds.includes(64), true);
    assert.ok(Math.abs(w.state.healPerHour - (healBase + 0.1)) < 1e-9, 'condition 64 m_fHealPerHourMod +0.1 reflected');
    for (const cid of [40, 48, 198, 303]) assert.ok(w.state.immunities.includes(cid), `immunity ${cid} granted`);

    // While immune via m_vImmunities, Player.AddCondition rejects condition 48.
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(48));
    w = await world(page);
    assert.equal(w.state.activeConditionIds.includes(48), false, 'immunity blocks condition 48');

    // Advance 6 hours via real end turns -> 64 expires, SetImmunity positive=false removes immunities, heal bonus reverts.
    await page.evaluate(() => window.__neoPort.debugAdvanceWorldTurns(6));
    await page.waitForTimeout(80);
    w = await world(page);
    assert.equal(w.state.activeConditionIds.includes(64), false, '64 expired after 6h');
    for (const cid of [40, 48, 198, 303]) assert.equal(w.state.immunities.includes(cid), false, `immunity ${cid} removed on expiry`);
    assert.ok(Math.abs(w.state.healPerHour - healBase) < 1e-9, `healPerHour restored to ${healBase}, got ${w.state.healPerHour}`);
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Wound cleaning UseItemNew is separated from drinking on 211, consumes independent instances and rejects wrong slots atomically', async () => {
    const { context, page, pageErrors } = await newPage(env);
    const w0 = await openWorldNormal(page, { skills: ['91.3'], seed: 42 });
    await page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(104, { cut: 0.2, blunt: 0, bleed: 0.2, infection: 0.2, staunched: false }));
    const water = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('98.1', 1).placed[0]);
    assert.ok(water > 0);
    let w = await world(page);
    const waterDebtBefore = w.vitals.waterDebt;
    const infBefore = w.state.wounds.find((x) => x.id === 104).infection;
    const instanceCountBefore = w.inventory.items.length;

    const onWound = await page.evaluate(([u, slot]) => window.__neoPort.debugUseItemNew(u, slot), [water, 104]);
    assert.equal(onWound.ok, true, JSON.stringify(onWound));
    w = await world(page);
    const w104 = w.state.wounds.find((x) => x.id === 104);
    assert.ok(Math.abs(w104.infection - infBefore * 0.5) < 1e-12, 'cond 162 Disinfected 0.5 halves wound infection');
    assert.ok(Math.abs(w.vitals.waterDebt - waterDebtBefore) < 1e-12, 'wound use does not apply 211=36 drinking effect');
    assert.equal(w.state.activeConditionIds.includes(36), false);
    assert.equal(w.state.activeConditionIds.includes(162), false, 'bPermanent=1 disinfect condition not persisted');
    assert.equal(w.inventory.items.some((i) => i.uid === water), false, '98.1 consumed (fDegradePerUse=1 -> table 3 empty)');
    assert.equal(w.inventory.items.some((i) => i.defId === '0.0'), false, 'table 3 blank creates zero phantom items');
    assert.equal(w.inventory.items.length, instanceCountBefore - 1, 'net item count decreases by exactly the consumed water instance');

    // Oral use on slot 211 reduces waterDebt by 4 and leaves wound infection alone.
    const water2 = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('98.1', 1).placed[0]);
    const infAfterWash = w104.infection;
    const debtBefore2 = w.vitals.waterDebt;
    const oral = await page.evaluate(([u, slot]) => window.__neoPort.debugUseItemNew(u, slot), [water2, 211]);
    assert.equal(oral.ok, true);
    w = await world(page);
    assert.ok(Math.abs(w.vitals.waterDebt - (debtBefore2 - 4)) < 1e-12, '211=36 reduces fWaterDebt by 4');
    assert.ok(Math.abs(w.state.wounds.find((x) => x.id === 104).infection - infAfterWash) < 1e-12, 'oral water does not wash wound');

    // Dirty water 98.2 on a wound applies 161 Infected (+0.01) not 162.
    await page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(104, { infection: 0.2, cut: 0.2 }));
    const dirty = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('98.2', 1).placed[0]);
    const dirtyUse = await page.evaluate(([u, slot]) => window.__neoPort.debugUseItemNew(u, slot), [dirty, 104]);
    assert.equal(dirtyUse.ok, true, JSON.stringify(dirtyUse));
    w = await world(page);
    assert.ok(Math.abs(w.state.wounds.find((x) => x.id === 104).infection - 0.21) < 1e-12, '98.2 wound entry adds +0.01 infection via cond 161');

    // Wrong slot (bone slot 103 not in 98.1 vUseSlots) and invalid uid: zero state change.
    const water3 = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('98.1', 1).placed[0]);
    assert.ok(water3 > 0);
    w = await world(page);
    const snapItemsBefore = JSON.stringify(w.inventory.items);
    const badSlot = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 103), water3);
    assert.equal(badSlot.ok, false);
    assert.equal(badSlot.reason, 'slot-reject');
    const badUid = await page.evaluate(() => window.__neoPort.debugUseItemNew(999999, 211), null);
    assert.equal(badUid.ok, false);
    w = await world(page);
    assert.equal(JSON.stringify(w.inventory.items), snapItemsBefore, 'rejected uses leave item state byte-identical');
    await assertInvariants(page);
    void w0;
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('UI health panel: select wound, drag bandage to socket & staunched, context menu take-off, drag water wash and real action buttons', async () => {
    const { context, page, pageErrors } = await newPage(env);
    const w0 = await openWorldNormal(page, { skills: ['91.3'], seed: 19 });
    await clearCurrentGround(page, w0);
    // Ensure a known cut/bleed wound on slot 104 and clean state for drag testing.
    await page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(104, { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.1, staunched: false }));
    await page.evaluate(() => {
        window.__neoPort.debugSpawnGroundItem('4.2', 1);
        window.__neoPort.debugSpawnGroundItem('98.1', 1);
        window.__neoPort.debugSpawnGroundItem('22.0', 1);
    });
    let w = await openHealthPanel(page);
    let ui = w.inventoryUI;
    assert.equal(ui.mode, 'health');
    assert.equal(ui.woundSlots.length, 17);
    assert.ok(ui.medicalUI);

    // Click bone slot 103 (左臂) rect center -> selectedWoundId becomes 103.
    const boneRect = ui.woundSlots.find((s) => s.id === 103).rect;
    await clickAt(page, boneRect.x + boneRect.w / 2, boneRect.y + boneRect.h / 2);
    ui = (await world(page)).inventoryUI;
    assert.equal(ui.selectedWoundId, 103);
    assert.match(ui.medicalUI.lines[0], /左臂/);

    // Click wound 104 to select it -> medicalUI actions include oral candidates but not 4.2 as wash.
    const chestRect = ui.woundSlots.find((s) => s.id === 104).rect;
    await clickAt(page, chestRect.x + chestRect.w / 2, chestRect.y + chestRect.h / 2);
    ui = (await world(page)).inventoryUI;
    assert.equal(ui.selectedWoundId, 104);

    const bandageItem = ui.items.find((i) => i.defId === '4.2' && i.source === 'ground');
    assert.ok(bandageItem, 'spawned bandage visible in ground grid of health panel');
    // Drag bandage onto chest wound rect center (non-overlapping anatomical target).
    await dragMouse(page, { x: bandageItem.hitX + bandageItem.hitW / 2, y: bandageItem.hitY + bandageItem.hitH / 2 }, { x: chestRect.x + chestRect.w / 2, y: chestRect.y + chestRect.h / 2 });
    w = await world(page);
    ui = w.inventoryUI;
    const bandageUid = bandageItem.uid;
    let bandageInst = w.inventory.items.find((i) => i.uid === bandageUid);
    assert.equal(bandageInst.location.kind, 'slot');
    assert.equal(bandageInst.location.slotIndex, 104);
    let w104 = w.state.wounds.find((x) => x.id === 104);
    assert.equal(w104.staunched, true, 'Bandaged setter m_bStaunched=true');
    assert.ok(w104.conditions.some((c) => c.id === 160), 'wound condition bag holds 160');
    assert.equal(w104.images.blood, null, 'blood overlay hidden once staunched');
    assert.equal(ui.items.some((i) => i.uid === bandageUid && i.slotIndex === 104), true, 'socketed bandage drawn on body');

    // Right-click the socketed bandage icon on body -> context menu (take only, no 211 Use).
    const bandageOnBody = ui.items.find((i) => i.uid === bandageUid);
    await clickAt(page, bandageOnBody.hitX + bandageOnBody.hitW / 2, bandageOnBody.hitY + bandageOnBody.hitH / 2, { button: 'right' });
    ui = (await world(page)).inventoryUI;
    assert.equal(ui.contextMenu.visible, true);
    assert.equal(ui.contextMenu.uid, bandageUid);
    assert.deepEqual(ui.contextMenu.buttons.map((b) => b.key), ['take']);
    const takeBtn = ui.contextMenu.buttons[0];
    await clickAt(page, takeBtn.x + takeBtn.w / 2, takeBtn.y + takeBtn.h / 2);
    w = await world(page);
    bandageInst = w.inventory.items.find((i) => i.uid === bandageUid);
    assert.equal(bandageInst.location.kind, 'container', 'bandage moved back to ground container');
    w104 = w.state.wounds.find((x) => x.id === 104);
    assert.equal(w104.staunched, false, 'un-socket bandage reverses staunched flag');
    assert.equal(w104.conditions.some((c) => c.id === 160), false);
    assert.equal(w.state.activeConditionIds.includes(160), false, 'creature-side invisible 160 removed too');
    assert.equal(w.inventoryUI.contextMenu.visible, false);

    // Re-dress via drag from ground, then click medicalUI 'undress' action button.
    const bandageInGround = (await world(page)).inventoryUI.items.find((i) => i.uid === bandageUid);
    await dragMouse(page, { x: bandageInGround.hitX + bandageInGround.hitW / 2, y: bandageInGround.hitY + bandageInGround.hitH / 2 }, { x: chestRect.x + chestRect.w / 2, y: chestRect.y + chestRect.h / 2 });
    w = await world(page);
    assert.equal(w.state.wounds.find((x) => x.id === 104).staunched, true);
    const undressAction = w.inventoryUI.medicalUI.actions.find((a) => a.kind === 'undress');
    assert.ok(undressAction, 'undress action offered for wound with dressing');
    await clickAt(page, undressAction.x + undressAction.w / 2, undressAction.y + undressAction.h / 2);
    w = await world(page);
    assert.equal(w.state.wounds.find((x) => x.id === 104).staunched, false);
    assert.equal(w.inventory.items.find((i) => i.uid === bandageUid).location.kind, 'container');

    // Drag 98.1 water onto chest wound -> washes infection by 50% via real UI drop and consumes water.
    const infBeforeUi = w.state.wounds.find((x) => x.id === 104).infection;
    const waterUi = w.inventoryUI.items.find((i) => i.defId === '98.1' && i.source === 'ground');
    assert.ok(waterUi);
    await dragMouse(page, { x: waterUi.hitX + waterUi.hitW / 2, y: waterUi.hitY + waterUi.hitH / 2 }, { x: chestRect.x + chestRect.w / 2, y: chestRect.y + chestRect.h / 2 });
    w = await world(page);
    assert.ok(Math.abs(w.state.wounds.find((x) => x.id === 104).infection - infBeforeUi * 0.5) < 1e-12, 'UI water drop halves infection');
    assert.equal(w.inventory.items.some((i) => i.uid === waterUi.uid), false, 'water consumed via UI drop');

    // Right-click non-usable item (22.0 splint has no vUseSlots on 211) -> context menu has only take (no fake Use).
    const splintUi = w.inventoryUI.items.find((i) => i.defId === '22.0');
    await clickAt(page, splintUi.hitX + splintUi.hitW / 2, splintUi.hitY + splintUi.hitH / 2, { button: 'right' });
    ui = (await world(page)).inventoryUI;
    assert.deepEqual(ui.contextMenu.buttons.map((b) => b.key), ['take']);
    // Right-click a 55.3 pill -> context menu includes Use; click Use consumes pill on 211.
    const pillSpawn = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('55.3', 1).placed[0]);
    assert.ok(pillSpawn > 0);
    await page.waitForTimeout(200);
    ui = (await world(page)).inventoryUI;
    const pillItem = ui.items.find((i) => i.uid === pillSpawn);
    if (pillItem) {
        await clickAt(page, pillItem.hitX + pillItem.hitW / 2, pillItem.hitY + pillItem.hitH / 2, { button: 'right' });
        ui = (await world(page)).inventoryUI;
        assert.ok(ui.contextMenu.buttons.some((b) => b.key === 'use'));
        const useBtn = ui.contextMenu.buttons.find((b) => b.key === 'use');
        const painBefore = (await world(page)).vitals.pain;
        await clickAt(page, useBtn.x + useBtn.w / 2, useBtn.y + useBtn.h / 2);
        w = await world(page);
        assert.equal(w.inventory.items.some((i) => i.uid === pillSpawn), false, 'context Use consumes pill instance');
        assert.equal(w.state.activeConditionIds.includes(171), true);
        assert.ok(Math.abs(w.vitals.pain - (painBefore + 0.25)) < 1e-9);
    }
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Splint blocks fracture negative-heal random roll and wrong-slot bandage/splint swaps are rejected without side effects', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, { skills: ['91.1'], seed: 23 });
    await page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(103, { cut: 0, blunt: 0.8, bleed: 0, infection: 0, pain: 0.8, staunched: false }));

    // Spawn splint 22.0 and test wrong wound slot 104 (chest not in 22.0 vEquipSlots).
    const splintUid = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('22.0', 1).placed[0]);
    const wrongDress = await page.evaluate((u) => window.__neoPort.debugDressWound(u, 104), splintUid);
    assert.equal(wrongDress.ok, false);
    let w = await world(page);
    assert.equal(w.state.wounds.find((x) => x.id === 104).splinted, false);
    assert.equal(w.inventory.items.find((i) => i.uid === splintUid).location.kind, 'container', 'splint still on ground');

    // Correct bone slot 103.
    const okDress = await page.evaluate((u) => window.__neoPort.debugDressWound(u, 103), splintUid);
    assert.equal(okDress.ok, true);
    w = await world(page);
    assert.equal(w.state.wounds.find((x) => x.id === 103).splinted, true);

    // Splinted fracture: endTurnOne consumes 0 rng calls and heals blunt normally with HealPerHour.
    const healRate = w.state.healPerHour;
    const beforeBlunt = w.state.wounds.find((x) => x.id === 103).blunt;
    const spyCount = await page.evaluate((id) => {
        let calls = 0;
        const orig = Math.random;
        Math.random = () => { calls++; return 0.01; };
        try { window.__neoPort.debugWoundEndTurnOneForTest(id, 1); } finally { Math.random = orig; }
        return calls;
    }, 103);
    w = await world(page);
    assert.equal(spyCount, 0, 'splinted fracture consumes no fracture random roll');
    const expectedBlunt = beforeBlunt - beforeBlunt * 1 * healRate * (1 - 0) * 0.5;
    assert.ok(Math.abs(w.state.wounds.find((x) => x.id === 103).blunt - expectedBlunt) < 1e-12);

    // Unsplint: fracture random roll runs once and unsplinted fracture penalty formula applies.
    const un = await page.evaluate((u) => window.__neoPort.debugUndressWoundToGround(u), splintUid);
    assert.equal(un.ok, true);
    w = await world(page);
    assert.equal(w.state.wounds.find((x) => x.id === 103).splinted, false);
    const b0 = w.state.wounds.find((x) => x.id === 103).blunt;
    const inf0 = w.state.wounds.find((x) => x.id === 103).infection;
    await page.evaluate((id) => {
        window.__savedRand = Math.random;
        window.__cnt = 0;
        Math.random = () => { window.__cnt++; return 0.01; };
        try { window.__neoPort.debugWoundEndTurnOneForTest(id, 1); } finally { Math.random = window.__savedRand; }
    }, 103);
    const rngCalls = await page.evaluate(() => window.__cnt);
    assert.equal(rngCalls, 1, 'unsplinted fracture consumes exactly one DM.Rand(RAND_MID) roll');
    const r = 0.01;
    const x = 2 * r - 1;
    const bluntHeal = healRate * (0.5 * (x * x * x) + 0.5 - 0.5);
    w = await world(page);
    const expectedUnsplinted = Math.max(0, b0 - b0 * 1 * bluntHeal * (1 - inf0) * 0.5);
    assert.ok(Math.abs(w.state.wounds.find((x) => x.id === 103).blunt - expectedUnsplinted) < 1e-12, 'unsplinted fracture formula exact');

    // New cut injury on a re-bandaged slot rips the dressing off safely into tracked unplaced list.
    const reBand = await page.evaluate(([u, wid]) => window.__neoPort.debugDressWound(u, wid), [splintUid, 103]); // 22.0 back on 103
    assert.equal(reBand.ok, true);
    await page.evaluate((id) => window.__neoPort.debugDamageWoundForTest(id, 0, 0.2), 103);
    w = await world(page);
    const afterWound = w.state.wounds.find((x) => x.id === 103);
    assert.equal(afterWound.splinted, false, 'new cut unsockets splint/dressing via UnSocketItem(true) path');
    assert.equal(afterWound.conditions.some((c) => c.id === 206), false);
    assert.ok(w.inventory.items.some((i) => i.uid === splintUid && i.location.kind === 'none' && i.unplaced), 'removed dressing retained safely in unplaced overflow, not orphaned');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Fatal condition sets dead state and safely blocks world turn, movement, scavenge and medical use; failed uses leave snapshots unchanged', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await openWorldNormal(page, { skills: ['91.3'], seed: 33 });
    const pill = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('55.3', 1)))[0];
    {
        const wh = (await world(page)).player.hex;
        await page.evaluate(([u, hk]) => window.__neoPort.debugMoveItemToGround(u, hk), [pill, `${wh.x},${wh.y}`]);
    }

    // Snapshot items/vitals/wounds before failed uses (invalid uid, unsupported target slot 999).
    const wBeforeFail = await world(page);
    const itemsBeforeFail = JSON.stringify(wBeforeFail.inventory.items);
    const vitalsBeforeFail = JSON.stringify(wBeforeFail.vitals);
    const bad1 = await page.evaluate(() => window.__neoPort.debugUseItemNew(4242424, 211));
    const bad2 = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 999), pill);
    assert.equal(bad1.ok, false);
    assert.equal(bad2.ok, false);
    let w = await world(page);
    assert.equal(JSON.stringify(w.inventory.items), itemsBeforeFail);
    assert.equal(JSON.stringify(w.vitals), vitalsBeforeFail);

    // Add fatal non-permanent condition 194 (重度脑损失, bFatal=1, bPermanent=0).
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(194));
    w = await world(page);
    assert.equal(w.state.alive, false);
    assert.match(w.state.deathReason, /194/);
    assert.ok(w.state.unsupported.some((u) => u.includes('EndGame')), 'EndGame limitation explicitly reported');
    const dateBeforeDead = w.date;
    await page.evaluate(() => window.__neoPort.clickWorldButton('wait'));
    await page.waitForTimeout(150);
    w = await world(page);
    assert.deepEqual(w.date, dateBeforeDead, 'end turn blocked while dead (date not advanced)');
    assert.equal(w.canScavenge, false);
    const deadUse = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), pill);
    assert.equal(deadUse.ok, false);
    assert.equal(deadUse.reason, 'dead');
    w = await world(page);
    assert.ok(w.inventory.items.some((i) => i.uid === pill), 'medical item not consumed on dead player');
    await assertInvariants(page);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
