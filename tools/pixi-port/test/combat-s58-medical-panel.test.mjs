import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const clickAt = (page, x, y, opts = {}) => page.mouse.click(x, y, opts);
const worldOf = async (page) => (await state(page)).world;

async function dragMouse(page, from, to) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.waitForTimeout(70);
    await page.mouse.up();
    await page.waitForTimeout(180);
}

async function openHealthPanel(page) {
    const ok = await page.evaluate(() => window.__neoPort.clickWorldButton('conditions'));
    assert.equal(ok, true);
    await page.waitForTimeout(450);
    return worldOf(page);
}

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

test('stage 58 real medical panel succeeds, rejects invalid target and missing material, and consumes no time/AP', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 2026);
        await clearCurrentGround(page, w0);
        await page.evaluate(() => {
            window.__neoPort.debugSetWoundFieldsForTest(104,
                { cut: 0.25, blunt: 0, bleed: 0.25, infection: 0.2, pain: 0.25, staunched: false });
            window.__neoPort.debugSetWoundFieldsForTest(103,
                { cut: 0, blunt: 0.8, bleed: 0, infection: 0, pain: 0.8, staunched: false });
            window.__neoPort.debugSpawnGroundItem('4.2', 1);
            window.__neoPort.debugSpawnGroundItem('98.1', 1);
            window.__neoPort.debugSpawnGroundItem('94.0', 1);
        });
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(82));
        let w = await openHealthPanel(page);
        assert.equal(w.inventoryUI.mode, 'health');
        assert.ok(w.inventoryUI.medicalUI);
        const chest = w.inventoryUI.woundSlots.find((s) => s.id === 104).rect;
        const bone = w.inventoryUI.woundSlots.find((s) => s.id === 103).rect;
        await clickAt(page, chest.x + chest.w / 2, chest.y + chest.h / 2);
        w = await worldOf(page);
        assert.equal(w.inventoryUI.selectedWoundId, 104);
        const bandage = w.inventoryUI.items.find((i) => i.defId === '4.2' && i.source === 'ground');
        assert.ok(bandage);
        const beforeBandage = { date: w.date, turns: w.turns, ap: w.player.ap.left, movesLeft: w.state.movesLeft ?? null };
        await dragMouse(page,
            { x: bandage.hitX + bandage.hitW / 2, y: bandage.hitY + bandage.hitH / 2 },
            { x: chest.x + chest.w / 2, y: chest.y + chest.h / 2 });
        w = await worldOf(page);
        const w104 = w.state.wounds.find((x) => x.id === 104);
        assert.equal(w104.staunched, true, 'bandage applied through real panel drop');
        assert.ok(w104.conditions.some((c) => c.id === 160));
        assert.equal(w.inventory.items.find((i) => i.uid === bandage.uid).location.slotIndex, 104);
        assert.deepEqual({ date: w.date, turns: w.turns, ap: w.player.ap.left, movesLeft: w.state.movesLeft ?? null },
            beforeBandage, 'AS3 GUIInventoryWound.UseItem has no time or AP cost');

        // Invalid target: water 98.1 cannot be socketed/used on bone slot 103.
        const water = w.inventoryUI.items.find((i) => i.defId === '98.1' && i.source === 'ground');
        assert.ok(water);
        const waterBefore = w.inventory.items.find((i) => i.uid === water.uid);
        const w103Before = w.state.wounds.find((x) => x.id === 103);
        const msgCount = w.messages.length;
        await dragMouse(page,
            { x: water.hitX + water.hitW / 2, y: water.hitY + water.hitH / 2 },
            { x: bone.x + bone.w / 2, y: bone.y + bone.h / 2 });
        w = await worldOf(page);
        assert.equal(w.inventory.items.some((i) => i.uid === water.uid), true, 'water not consumed on invalid target');
        assert.deepEqual(w.state.wounds.find((x) => x.id === 103), w103Before);
        assert.equal(w.messages.length > msgCount, true, 'failure message shown');
        assert.equal(w.inventory.items.find((i) => i.uid === water.uid).location.containerUid,
            waterBefore.location.containerUid);

        // Insufficient material: 94.0 nanobot kit without nested 94.1 is not offered and cannot be used.
        const kit = w.inventoryUI.items.find((i) => i.defId === '94.0' && i.source === 'ground');
        assert.ok(kit);
        assert.equal(w.inventoryUI.medicalUI.actions.some((a) => a.uid === kit.uid), false,
            'missing charge material is not offered as usable medical action');
        const kitBefore = w.inventory.items.find((i) => i.uid === kit.uid).durability;
        const kitDrop = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211), kit.uid);
        assert.equal(kitDrop.ok, false);
        assert.equal(kitDrop.reason, 'not-charged');
        w = await worldOf(page);
        assert.equal(w.inventory.items.find((i) => i.uid === kit.uid).durability, kitBefore);
        assert.equal(w.state.activeConditionIds.includes(64), false);

        // Time boundary: 0 AP still allows wound use (no time cost) and timed condition duration is untouched.
        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(0));
        w = await worldOf(page);
        const chestPoint = (() => {
            const items = w.inventoryUI.items;
            for (let dy = 4; dy < chest.h - 4; dy += 8) {
                for (let dx = 4; dx < chest.w - 4; dx += 8) {
                    const x = chest.x + dx, y = chest.y + dy;
                    if (!items.some((it) => x >= it.hitX && x < it.hitX + it.hitW && y >= it.hitY && y < it.hitY + it.hitH)) return { x, y };
                }
            }
            return { x: chest.x + 4, y: chest.y + 4 };
        })();
        await clickAt(page, chestPoint.x, chestPoint.y);
        w = await worldOf(page);
        assert.equal(w.inventoryUI.selectedWoundId, 104);
        const timedBefore = w.state.conditionTimers.find((t) => t.id === 82);
        assert.ok(timedBefore && timedBefore.remainingHours > 0);
        const waterAction = w.inventoryUI.medicalUI.actions.find((a) => a.kind === 'use-wound' && a.uid === water.uid);
        assert.ok(waterAction, 'water offered as wound use action: ' + JSON.stringify(w.inventoryUI.medicalUI.actions));
        const beforeUse = { date: w.date, turns: w.turns, ap: w.player.ap.left, infection: w.state.wounds.find((x) => x.id === 104).infection };
        await clickAt(page, waterAction.x + waterAction.w / 2, waterAction.y + waterAction.h / 2);
        w = await worldOf(page);
        assert.equal(w.inventory.items.some((i) => i.uid === water.uid), false, 'water consumed by real medical action');
        assert.ok(Math.abs(w.state.wounds.find((x) => x.id === 104).infection - beforeUse.infection * 0.5) < 1e-12);
        assert.deepEqual({ date: w.date, turns: w.turns, ap: w.player.ap.left }, 
            { date: beforeUse.date, turns: beforeUse.turns, ap: beforeUse.ap }, '0 AP medical action consumes no time');
        const timedAfter = w.state.conditionTimers.find((t) => t.id === 82);
        assert.ok(timedAfter && Math.abs(timedAfter.remainingHours - timedBefore.remainingHours) < 1e-9,
            'timed condition duration unchanged by medical use');
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 58 failed medical use fault injection rolls back inventory, wounds, conditions and audit, then retries cleanly', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 2026);
        await clearCurrentGround(page, w0);
        await page.evaluate(() => {
            window.__neoPort.debugSetWoundFieldsForTest(104,
                { cut: 0.3, blunt: 0, bleed: 0.3, infection: 0.3, pain: 0.3, staunched: false });
            window.__neoPort.debugSpawnGroundItem('98.1', 1);
            window.__neoPort.debugSpawnGroundItem('94.0', 1);
        });
        let w = await worldOf(page);
        const waterUid = w.inventory.items.find((i) => i.defId === '98.1' && i.location.kind === 'container').uid;
        const kitUid = w.inventory.items.find((i) => i.defId === '94.0' && i.location.kind === 'container').uid;
        const snapshot = async () => {
            const cur = await worldOf(page);
            return {
                wounds: cur.state.wounds,
                conditions: cur.state.conditions,
                inventory: cur.inventory,
                audit: await page.evaluate(() => window.__neoPort.debugWoundAudit()),
                date: cur.date,
                movesLeft: cur.state.movesLeft ?? null,
                vitals: cur.vitals,
            };
        };
        const before = await snapshot();
        for (const fault of ['apply-throw', 'validate-fail']) {
            const res = await page.evaluate(([u, f]) => window.__neoPort.debugUseItemNew(u, 104, { fault: f }),
                [waterUid, fault]);
            assert.equal(res.ok, false, `${fault} fails`);
            assert.equal(res.reason, 'rolled-back');
            assert.match(res.message, /原子回滚/);
            assert.deepEqual(await snapshot(), before, `${fault} restores all medical state and audit`);
        }
        // Missing charge material fault path also stays atomic.
        const kitFail = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 211, { fault: 'apply-throw' }), kitUid);
        assert.equal(kitFail.ok, false);
        assert.equal(kitFail.reason, 'not-charged');
        assert.deepEqual(await snapshot(), before);

        const ok = await page.evaluate((u) => window.__neoPort.debugUseItemNew(u, 104), waterUid);
        assert.equal(ok.ok, true, ok.message);
        assert.equal(ok.consumedUids.includes(waterUid), true);
        w = await worldOf(page);
        assert.equal(w.inventory.items.some((i) => i.uid === waterUid), false);
        assert.ok(Math.abs(w.state.wounds.find((x) => x.id === 104).infection - 0.15) < 1e-12);
        const audit = await page.evaluate(() => window.__neoPort.debugWoundAudit());
        assert.ok(audit.some((e) => e.woundId === 104 && e.action === 'use-item'));
        assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
