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

function tileScreen(w, col, row) {
    const x = col * 160 + (row % 2 !== 0 ? 80 : 0);
    const y = row * 20;
    return { screenX: x - w.camera.scrollX, screenY: y - w.camera.scrollY };
}

async function clickTile(page, col, row) {
    const w = (await state(page)).world;
    const pos = tileScreen(w, col, row);
    await page.mouse.click(pos.screenX + 80, pos.screenY + 38);
}

const RUIN_CODES = new Set([7, 9, 11, 15]); // hexTypes 8,10,12,16 -> hex.code + 1

async function findRuinApproach(page) {
    const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
    const byPos = new Map(audit.tiles.map((t) => [`${t.col},${t.row}`, t]));
    for (const ruin of audit.tiles) {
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

test('trigger 12 opens real encounter 67 panel over the world, blocks map input, confirms once and consumes the unique trigger', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        const spot = await findRuinApproach(page);
        assert.ok(spot, 'found a passable approach tile adjacent to a ruin tile');
        assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y),
            [spot.approach.col, spot.approach.row]), true);
        const before = (await state(page)).world;
        assert.deepEqual(before.player.hex, { x: spot.approach.col, y: spot.approach.row });
        assert.equal(before.pendingWorldEncounter, null);
        const remainingBefore = before.remainingTriggerCount;
        void w0;

        await clickTile(page, spot.ruin.col, spot.ruin.row);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 67);
        let st = await state(page);
        assert.equal(st.phase, 'world');
        assert.equal(st.encounter.encounterId, 67);
        assert.equal(st.encounter.encounterName, '第一片废墟');
        assert.ok(st.encounter.encounterDesc.includes('废墟'));
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: spot.ruin.col, y: spot.ruin.row });
        assert.equal(st.world.blocked, null);
        assert.equal(st.world.pendingWorldEncounter.currentId, 67);
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [67]);
        assert.deepEqual(st.world.pendingWorldEncounter.triggerIds, [12]);
        assert.ok(st.world.pendingWorldEncounter.triggerNames.some((n) => n.includes('第一次抵达废墟')),
            JSON.stringify(st.world.pendingWorldEncounter));
        const consumed = await page.evaluate(() => window.__neoPort.getState().world.consumedTriggers);
        assert.ok(consumed.includes(12), 'unique trigger 12 consumed');
        assert.equal(st.world.remainingTriggerCount, remainingBefore - 1, 'trigger 12 removed from remaining triggers');

        // World input is blocked while the story encounter is open.
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const byPos = new Map(audit.tiles.map((t) => [`${t.col},${t.row}`, t]));
        const otherPos = neighbors(spot.ruin.col, spot.ruin.row).find(([x, y]) => {
            const t = byPos.get(`${x},${y}`);
            return t && t.passable && !t.barterTile && !(x === spot.approach.col && y === spot.approach.row);
        });
        assert.ok(otherPos, 'another passable neighbor exists');
        await clickTile(page, otherPos[0], otherPos[1]);
        st = await state(page);
        assert.deepEqual(st.world.player.hex, { x: spot.ruin.col, y: spot.ruin.row }, 'blocked input cannot move the player');
        assert.equal(st.encounter.encounterId, 67, 'encounter remains open');

        // Faulted confirm and begin both roll back completely, keeping pending 67.
        const checkpoint = JSON.stringify({
            hex: st.world.player.hex, date: st.world.date, ap: st.world.player.ap,
            inventory: st.world.inventory, conditions: st.world.state.conditions,
            messages: st.world.messages, consumed: st.world.consumedTriggers,
            pending: st.world.pendingWorldEncounter, remaining: st.world.remainingTriggerCount,
        });
        const badConfirm = await page.evaluate(() => window.__neoPort.debugWorldEncounterConfirm([], { fault: 'apply-throw' }));
        assert.equal(badConfirm.ok, false);
        assert.match(badConfirm.reason, /apply 异常（故障注入）/);
        const badBegin = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(67, { fault: 'validate-fail' }));
        assert.equal(badBegin.ok, false);
        assert.match(badBegin.reason, /校验失败（故障注入）/);
        st = await state(page);
        assert.equal(st.encounter.encounterId, 67, 'faults keep the real encounter panel open');
        const afterFault = JSON.stringify({
            hex: st.world.player.hex, date: st.world.date, ap: st.world.player.ap,
            inventory: st.world.inventory, conditions: st.world.state.conditions,
            messages: st.world.messages, consumed: st.world.consumedTriggers,
            pending: st.world.pendingWorldEncounter, remaining: st.world.remainingTriggerCount,
        });
        assert.equal(afterFault, checkpoint, 'fault rollback restores world and encounter state field by field');

        const unsupported = await page.evaluate(() => window.__neoPort.debugWorldEncounterBegin(2));
        assert.equal(unsupported.ok, false);
        assert.match(unsupported.reason, /尚未移植/);

        // Real confirm returns to the world map.
        const btn = st.encounter.button;
        await page.mouse.click(btn.x + btn.width / 2, btn.y + btn.height / 2);
        await page.waitForFunction(() => {
            const s = window.__neoPort.getState();
            return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
        });
        st = await state(page);
        assert.equal(st.phase, 'world');
        assert.equal(st.world.blocked, null);
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.deepEqual(st.world.player.hex, { x: spot.ruin.col, y: spot.ruin.row });
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(67));
        assert.equal(history.transitions[history.transitions.length - 1].targetId, 1);

        // Trigger 12 is unique: leaving and returning does not open it again.
        await clickTile(page, spot.approach.col, spot.approach.row);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(st.world.player.hex, { x: spot.approach.col, y: spot.approach.row });
        await clickTile(page, spot.ruin.col, spot.ruin.row);
        st = await state(page);
        assert.equal(st.encounter, null, 'unique trigger 12 does not retrigger');
        assert.equal(st.world.pendingWorldEncounter, null);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('world encounter save is blocked while pending and save/load after confirm keeps trigger consumption', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spot = await findRuinApproach(page);
        assert.ok(spot);
        await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y),
            [spot.approach.col, spot.approach.row]);
        const remainingBefore = (await state(page)).world.remainingTriggerCount;
        await clickTile(page, spot.ruin.col, spot.ruin.row);
        await page.waitForFunction(() => window.__neoPort.getState().encounter?.encounterId === 67);
        const pendingSave = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(pendingSave.record.status, 'refused');
        assert.match(pendingSave.record.reason, /未结算世界遭遇/);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        const st = await state(page);
        const btn = st.encounter.button;
        await page.mouse.click(btn.x + btn.width / 2, btn.y + btn.height / 2);
        await page.waitForFunction(() => {
            const s = window.__neoPort.getState();
            return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
        });
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const loaded = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        const w = (await state(page)).world;
        assert.deepEqual(w.player.hex, { x: spot.ruin.col, y: spot.ruin.row });
        const consumed = await page.evaluate(() => window.__neoPort.getState().world.consumedTriggers);
        assert.ok(consumed.includes(12));
        assert.equal(w.remainingTriggerCount, remainingBefore - 1);
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
