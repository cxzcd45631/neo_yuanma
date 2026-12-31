import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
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
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

const conditionIds = (w) => w.state.conditions.map((c) => c.id).sort((a, b) => a - b);
const slotUids = (w, slot) => (w.inventory.slots[String(slot)] ?? []).flat();
const wound = (w, id) => w.state.wounds.find((x) => x.id === id);

test('CleanAndDress condition 552 cleans all wounds, removes dressings and auto-splints fractures', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        await page.evaluate(() => {
            window.__neoPort.debugSetWoundFieldsForTest(104, { cut: 0.2, blunt: 0.05, bleed: 0.2, infection: 0.3, pain: 0.2, staunched: false });
            window.__neoPort.debugSetWoundFieldsForTest(103, { cut: 0, blunt: 0.8, bleed: 0, infection: 0, pain: 0.8, staunched: false });
        });
        const [bandage] = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('4.2', 1));
        const dressed = await page.evaluate(([u, wid]) => window.__neoPort.debugDressWound(u, wid), [bandage, 104]);
        assert.equal(dressed.ok, true, dressed.message);
        let w = (await state(page)).world;
        assert.equal(wound(w, 104).staunched, true);
        assert.equal(conditionIds(w).includes(206), false);

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(552));
        w = (await state(page)).world;
        const w104 = wound(w, 104);
        assert.ok(Math.abs(w104.cut - 0.2) < 1e-12, 'cut severity preserved by CleanAndDress');
        assert.equal(w104.bleed, 0, 'bleed cleared');
        assert.equal(w104.infection, 0, 'infection cleared');
        assert.equal(w104.staunched, false, 'dressing removed');
        assert.equal(w104.splinted, false);
        const w103 = wound(w, 103);
        assert.equal(w103.splinted, true, 'fracture auto-splinted');
        assert.ok(conditionIds(w).includes(206), 'condition 206 applied via equip conditions');
        assert.ok(!conditionIds(w).includes(552), 'permanent 552 is not stored in active conditions');
        const slot103 = slotUids(w, 103);
        assert.equal(slot103.length, 1);
        assert.equal(w.inventory.items.find((i) => i.uid === slot103[0]).defId, '22.0');
        const bandageInst = w.inventory.items.find((i) => i.uid === bandage);
        assert.equal(bandageInst.unplaced, true, 'removed dressing retained in unplaced list');
        assert.equal(bandageInst.location.kind, 'none');
        const invariants = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
        assert.deepEqual(invariants, []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('splint and bandage UID binding persists through save, load, repeated load and page refresh', async () => {
    const first = await newPage(env);
    const second = await newPage(env);
    try {
        await openWorld(first.page);
        await first.page.evaluate(() => window.__neoPort.debugSetWoundFieldsForTest(103,
            { cut: 0, blunt: 0.8, bleed: 0, infection: 0, pain: 0.8, staunched: false }));
        const splintUid = await first.page.evaluate(() => window.__neoPort.debugSpawnGroundItem('22.0', 1).placed[0]);
        const okDress = await first.page.evaluate((u) => window.__neoPort.debugDressWound(u, 103), splintUid);
        assert.equal(okDress.ok, true, okDress.message);
        const [bandageUid] = await first.page.evaluate(() => window.__neoPort.debugCreateItemForTest('4.2', 1));
        const okBandage = await first.page.evaluate(([u, wid]) => window.__neoPort.debugDressWound(u, wid), [bandageUid, 104]);
        assert.equal(okBandage.ok, true, okBandage.message);
        let w = (await state(first.page)).world;
        assert.equal(wound(w, 103).splinted, true);
        assert.equal(wound(w, 104).staunched, true);
        assert.deepEqual(slotUids(w, 103), [splintUid]);
        assert.deepEqual(slotUids(w, 104), [bandageUid]);
        assert.ok(conditionIds(w).includes(206));

        const saved = await first.page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        assert.ok(raw.includes('"objSG"'));

        // Mutate after saving so restoration is observable.
        const undressed = await first.page.evaluate((u) => window.__neoPort.debugUndressWoundToGround(u), splintUid);
        assert.equal(undressed.ok, true);
        w = (await state(first.page)).world;
        assert.equal(wound(w, 103).splinted, false);

        await openWorld(second.page);
        const load1 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load1.record.status, 'committed', load1.record.reason);
        w = (await state(second.page)).world;
        assert.equal(wound(w, 103).splinted, true, 'splinted flag restored');
        assert.equal(wound(w, 104).staunched, true, 'staunched flag restored');
        assert.ok(conditionIds(w).includes(206), 'condition 206 restored');
        assert.deepEqual(slotUids(w, 103), [splintUid], 'splint UID bound to slot 103');
        assert.deepEqual(slotUids(w, 104), [bandageUid], 'bandage UID bound to slot 104');
        assert.equal(w.inventory.items.find((i) => i.uid === splintUid).location.slotIndex, 103);
        const snap1 = JSON.stringify({ wounds: w.state.wounds, slots103: slotUids(w, 103), slots104: slotUids(w, 104), inv: w.inventory });

        const load2 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load2.record.status, 'committed', load2.record.reason);
        w = (await state(second.page)).world;
        assert.equal(JSON.stringify({ wounds: w.state.wounds, slots103: slotUids(w, 103), slots104: slotUids(w, 104), inv: w.inventory }), snap1,
            'repeated load is idempotent and does not duplicate or rebind UIDs');

        await second.page.reload();
        await openWorld(second.page);
        const load3 = await second.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load3.record.status, 'committed', load3.record.reason);
        w = (await state(second.page)).world;
        assert.equal(wound(w, 103).splinted, true);
        assert.deepEqual(slotUids(w, 103), [splintUid]);
        assert.deepEqual(slotUids(w, 104), [bandageUid]);
        assert.ok(conditionIds(w).includes(206));
        assert.deepEqual(second.pageErrors, []);
        assert.deepEqual(first.pageErrors, []);
    } finally {
        await first.context.close();
        await second.context.close();
    }
});
