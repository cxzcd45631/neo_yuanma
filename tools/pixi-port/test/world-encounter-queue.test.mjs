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

async function clickEncounterButton(page) {
    const st = await state(page);
    const b = st.encounter.button;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function clickWorldButton(page, key) {
    const w = (await state(page)).world;
    const b = w.buttons[key];
    assert.ok(b, `world button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

const tileScreen = (w, tile) => ({ x: tile.screenX + 50, y: tile.screenY + 38 });
const conditionIds = (w) => w.state.conditions.map((c) => c.id).sort((a, b) => a - b);
function lcgSequence(trial, length = 160) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}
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

test('AI exclusive encounter 1399 is queued before combat 236, opens through the real encounter panel and resolves before the battle', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile && t.col !== w0.player.hex.x);
        assert.ok(tile, 'found adjacent passable tile');
        const creature = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(2, x, y, []),
            [tile.col, tile.row]);
        assert.ok(creature);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: false }), creature.id);
        const eq = await page.evaluate(([id, rolls]) => window.__neoPort.debugCombatTransactionAIEquipment(id, rolls),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        await page.evaluate(() => {
            window.__neoPort.debugWorldAddCondition(376);
            window.__neoPort.debugWorldAddCondition(506);
            window.__neoPort.debugWorldAddCondition(522);
        });
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 1399);
        let st = await state(page);
        let w = st.world;
        assert.equal(st.encounter.encounterId, 1399);
        assert.equal(st.encounter.encounterName, '对话');
        assert.ok(w.battle, 'battle created for the same-hex AI');
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [236, 1399], triggerIds: [], triggerNames: [],
            name: '对话', currentId: 1399,
        });
        assert.equal(w.blocked?.kind, 'combat');
        assert.deepEqual(w.pendingEncounters, []);
        assert.equal(await page.evaluate(() => window.__neoPort.debugEncounterKind(1399)), 'story');
        assert.equal(await page.evaluate(() => window.__neoPort.debugEncounterKind(236)), 'combat');
        assert.equal(await page.evaluate(() => window.__neoPort.debugEncounterKind(45)), 'scavenge');
        assert.equal(await page.evaluate(() => window.__neoPort.debugEncounterKind(1081)), 'other');
        assert.ok(conditionIds(w).includes(376), 'precondition condition 376 active');
        assert.ok(conditionIds(w).includes(522), 'precondition condition 522 active');
        assert.equal(conditionIds(w).includes(506), false, 'encounter 1399 removes condition 506');

        await clickEncounterButton(page);
        await page.waitForFunction(() => {
            const s = window.__neoPort.getState();
            return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
        });
        st = await state(page);
        w = st.world;
        assert.equal(st.phase, 'world');
        assert.equal(w.pendingWorldEncounter, null, 'exclusive and queued combat entries consumed');
        assert.equal(w.combatEncounterQueue.length, 0, 'combat entry not duplicated into combatEncounterQueue');
        assert.ok(w.battle, 'battle remains after exclusive encounter response');
        assert.equal(w.blocked?.kind, 'combat');
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(1399));
        assert.equal(history.transitions[history.transitions.length - 1].targetId, 1);
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true, 'real battle panel opens after the queued combat entry');
        assert.equal(w.state.activeConditionIds.includes(376), true, 'precondition post-battle condition 376 stays active during battle');
        assert.equal(w.state.activeConditionIds.includes(506), false, 'encounter 1399 response clears condition 506');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI exclusive encounter preconditions keep XML order: matching unsupported template 9 encounter 1189 blocks atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile && t.col !== w0.player.hex.x);
        assert.ok(tile);
        const creature = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(9, x, y, []),
            [tile.col, tile.row]);
        assert.ok(creature);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: false }), creature.id);
        await page.evaluate(() => {
            window.__neoPort.debugWorldAddCondition(18);
            window.__neoPort.debugWorldAddCondition(461);
        });
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        let w = (await state(page)).world;
        // Template 9 encounter 1189 matches preconditions 18,461 but applies condition 465 with unsupported fields;
        // the movement transaction rolls back atomically and keeps the original hex.
        assert.equal(w.pendingWorldEncounter, null);
        assert.deepEqual(w.pendingEncounters, []);
        assert.equal(w.blocked, null);
        assert.equal(w.battle, null, 'unsupported exclusive encounter is not treated as combat 236');
        assert.equal(w.combatEncounterQueue.length, 0);
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'unsupported-contact');
        assert.match(w.lastMove.message, /#1189/);
        assert.deepEqual(w.player.hex, w0.player.hex, 'unsupported encounter rolls back movement');
        const st = await state(page);
        assert.equal(st.encounter, null, 'unsupported encounter does not open a real panel');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('multiple world triggers queue in XML order, consume unique triggers and resolve through real encounter panels', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const ruins = new Set([7, 9, 11, 15]);
        const tile = audit.tiles.find((t) => t.passable && !t.barterTile && !ruins.has(t.code) &&
            hexDistance([t.col, t.row], [20, 148]) <= 2);
        assert.ok(tile, 'found non-ruin passable tile inside trigger 17 area (20,148) r2');
        await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y), [tile.col, tile.row]);
        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16)); // 06 -> 22
        let w = (await state(page)).world;
        assert.equal(w.date.hour, 22);
        const remainingBefore = w.remainingTriggerCount;
        await clickWorldButton(page, 'wait');
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 134);
        let st = await state(page);
        w = st.world;
        assert.equal(st.encounter.encounterId, 134);
        assert.equal(st.encounter.encounterName, '听到噪声');
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [23, 134], triggerIds: [3, 17], triggerNames: ['首次黄昏', '听闻僵僵镇'],
            name: '听到噪声', currentId: 134,
        }, 'queue preserves XML order (3 then 17) and NextEncounter pops tail first');
        assert.ok(w.consumedTriggers.includes(3) && w.consumedTriggers.includes(17));
        assert.equal(w.remainingTriggerCount, remainingBefore - 2);

        await clickEncounterButton(page);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 23);
        st = await state(page);
        assert.equal(st.encounter.encounterId, 23);
        assert.equal(st.encounter.encounterName, '来自东方的光辉');
        assert.equal(st.world.pendingWorldEncounter.currentId, 23);
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [23]);

        await clickEncounterButton(page);
        await page.waitForFunction(() => {
            const s = window.__neoPort.getState();
            return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
        });
        st = await state(page);
        assert.equal(st.phase, 'world');
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.equal(st.world.remainingTriggerCount, remainingBefore - 2, 'unique triggers are not consumed twice');
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(134) && history.visited.includes(23));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('mixed supported and unsupported world triggers block atomically without consuming unique triggers or treating them as 236', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugTeleportPlayerForTest(57, 192));
        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16)); // 06 -> 22
        const before = (await state(page)).world;
        const consumedBefore = [...before.consumedTriggers];
        const remainingBefore = before.remainingTriggerCount;
        await clickWorldButton(page, 'wait');
        const w = (await state(page)).world;
        assert.ok(w.blocked, 'mixed batch blocks');
        assert.equal(w.blocked.kind, undefined, 'not classified as combat');
        assert.equal(w.pendingWorldEncounter, null);
        assert.ok(w.pendingEncounters.includes(23), 'supported 23 in blocked batch');
        assert.ok(w.pendingEncounters.includes(26) || w.pendingEncounters.includes(70), 'unsupported entry included');
        assert.equal(w.combatEncounterQueue.length, 0, 'unsupported batch is not pushed to combat queue');
        assert.equal(w.battle, null, 'unsupported batch does not create a battle/236');
        assert.deepEqual(w.consumedTriggers, consumedBefore, 'unique triggers 3/13 not consumed on blocked batch');
        assert.equal(w.remainingTriggerCount, remainingBefore, 'remaining trigger list unchanged');
        const st = await state(page);
        assert.equal(st.encounter, null, 'no real encounter panel opened for unsupported batch');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
