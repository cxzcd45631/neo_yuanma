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

async function clearGroundToRemote(page) {
    const w = (await state(page)).world;
    const hk = `${w.player.hex.x},${w.player.hex.y}`;
    const pre = (w.inventory.ground[hk]?.items ?? []).map((i) => i.uid);
    if (pre.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await state(page)).world.inventory.ground['5,5'].containerUid;
    for (const uid of pre) {
        const r = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(r.ok, true, `relocate pre-existing ground item ${uid}`);
    }
}

const conditionIds = (w) => w.state.conditions.map((c) => c.id).sort((a, b) => a - b);
const slotUids = (w, slot) => (w.inventory.slots[String(slot)] ?? []).flat();
const groundDefIds = (w) => {
    const key = `${w.player.hex.x},${w.player.hex.y}`;
    return (w.inventory.ground[key]?.items ?? []).map((i) => i.defId);
};

test('left/right arm Crippled drops held item, sockets 20.1, chains 188 and restores on removal', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        await clearGroundToRemote(page);
        const [cleaver] = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('21.3', 1));
        assert.ok(cleaver);
        const moved = await page.evaluate(([uid, slot]) => window.__neoPort.debugMoveItemToSlot(uid, slot), [cleaver, 20]);
        assert.equal(moved.ok, true, moved.message);
        w = (await state(page)).world;
        assert.ok(slotUids(w, 20).includes(cleaver), 'cleaver starts in slot 20');

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(186));
        w = (await state(page)).world;
        assert.ok(conditionIds(w).includes(186));
        assert.ok(!conditionIds(w).includes(188));
        assert.ok(!conditionIds(w).includes(477));
        assert.ok(!slotUids(w, 20).includes(cleaver), 'held item removed from slot 20');
        const dropped = w.inventory.items.find((i) => i.uid === cleaver);
        assert.ok(dropped, 'cleaver still exists as an independent instance');
        assert.ok(dropped.slotIndex == null);
        const groundUid = w.inventory.ground[`${w.player.hex.x},${w.player.hex.y}`]?.containerUid;
        assert.ok(w.inventory.ground[`${w.player.hex.x},${w.player.hex.y}`].items.some((i) => i.uid === cleaver));
        const slot20 = slotUids(w, 20);
        assert.equal(slot20.length, 1);
        assert.equal(w.inventory.items.find((i) => i.uid === slot20[0]).defId, '20.1');
        void groundUid;

        const [cleaver2] = await page.evaluate(() => window.__neoPort.debugCreateItemForTest('21.3', 1));
        const moved2 = await page.evaluate(([uid, slot]) => window.__neoPort.debugMoveItemToSlot(uid, slot), [cleaver2, 21]);
        assert.equal(moved2.ok, true, moved2.message);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(187));
        w = (await state(page)).world;
        assert.ok(conditionIds(w).includes(188), 'both arms crippled adds 188');
        const slot21 = slotUids(w, 21);
        assert.equal(w.inventory.items.find((i) => i.uid === slot21[0]).defId, '20.1');
        assert.ok(!slot21.includes(cleaver2));

        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(187));
        w = (await state(page)).world;
        assert.ok(!conditionIds(w).includes(188), 'removing one arm cripple removes 188');
        assert.ok(conditionIds(w).includes(186));
        const slot21After = slotUids(w, 21);
        assert.equal(slot21After.length, 1, 'socket-locked 20.1 stays in the slot when DropItem fails');
        assert.equal(w.inventory.items.find((i) => i.uid === slot21After[0]).defId, '20.1');
        assert.equal(groundDefIds(w).includes('20.1'), false, 'locked 20.1 is not dropped to ground');

        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(186));
        w = (await state(page)).world;
        assert.ok(!conditionIds(w).includes(186));
        assert.equal(slotUids(w, 20).length, 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('leg Crippled chains 192/477/143/147 and blocks EndTurn 143 cleanup until recovery', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(190));
        let w = (await state(page)).world;
        let ids = conditionIds(w);
        assert.ok(ids.includes(190));
        assert.ok(ids.includes(477), 'any leg crippled adds 477');
        assert.ok(!ids.includes(192));
        assert.ok(ids.includes(143), 'KnockDown field adds 143');
        assert.ok(ids.includes(147), 'KnockDown field adds 147');

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(191));
        w = (await state(page)).world;
        assert.ok(conditionIds(w).includes(192), 'both legs crippled adds 192');

        await page.evaluate(() => window.__neoPort.debugCreatureStep([]));
        w = (await state(page)).world;
        assert.ok(conditionIds(w).includes(143), 'crippled legs prevent EndTurn 143 cleanup');
        assert.ok(conditionIds(w).includes(192));
        assert.ok(conditionIds(w).includes(477));

        await page.evaluate(() => {
            window.__neoPort.debugWorldRemoveCondition(190);
            window.__neoPort.debugWorldRemoveCondition(191);
        });
        w = (await state(page)).world;
        ids = conditionIds(w);
        assert.ok(!ids.includes(192), 'recovering one leg removes 192');
        assert.ok(!ids.includes(477), 'recovering both legs removes 477');
        await page.evaluate(() => window.__neoPort.debugCreatureStep([]));
        w = (await state(page)).world;
        assert.ok(!conditionIds(w).includes(143), 'recovered legs allow EndTurn 143 cleanup');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Crippled set, chained conditions and 20.1 socket persist through save/load', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(186));
        w = (await state(page)).world;
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(186));
        w = (await state(page)).world;
        assert.ok(!conditionIds(w).includes(186));
        const loaded = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        w = (await state(page)).world;
        assert.ok(conditionIds(w).includes(186), 'condition restored');
        const slot20 = slotUids(w, 20);
        assert.equal(slot20.length, 1);
        assert.equal(w.inventory.items.find((i) => i.uid === slot20[0]).defId, '20.1');

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(187));
        w = (await state(page)).world;
        assert.ok(conditionIds(w).includes(188), 'restored crippled set still chains 188');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
