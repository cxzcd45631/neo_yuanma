import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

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

async function setRandomQueue(page, value = 0.5) {
    await page.evaluate((v) => {
        window.__q = Array(400).fill(v);
        Math.random = () => window.__q.shift() ?? v;
    }, value);
}

async function teleport(page, x, y) {
    assert.equal(await page.evaluate(([px, py]) => window.__neoPort.debugTeleportPlayerForTest(px, py), [x, y]), true);
}

async function clickEncounterConfirm(page) {
    const st = await state(page);
    const b = st.encounter.button;
    assert.ok(b, 'encounter confirm button');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function waitEncounter(page, id) {
    await page.waitForFunction((target) => window.__neoPort.getState().encounter?.encounterId === target, id);
}

async function waitWorld(page) {
    await page.waitForFunction(() => {
        const s = window.__neoPort.getState();
        return s.phase === 'world' && s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
    });
}

async function waitTurn(page, expectedTurns) {
    await page.waitForFunction((t) => window.__neoPort.getState().world?.turns === t, expectedTurns);
}

async function audits(page) {
    return page.evaluate(() => ({
        screening: window.__neoPort.debugLastTriggerScreening(),
        queue: window.__neoPort.debugLastEncounterQueueAudit(),
    }));
}

const RUIN_CODES = new Set([7, 9, 11, 15]);

test('stage 64 records screening/preconditions, parses bUnique=2, and blocks unsupported trigger 6 atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 64);
        let w = (await state(page)).world;
        const initialAudits = await audits(page);
        assert.ok(initialAudits.screening, 'constructor EncounterCheck records screening');
        assert.ok(initialAudits.queue, 'constructor EncounterCheck records queue audit');
        assert.equal(initialAudits.screening.entries.length, w.remainingTriggerCount);
        assert.equal(initialAudits.screening.entries.find((e) => e.triggerId === 2), undefined,
            'opening unique trigger 2 was consumed before world screening');
        assert.equal(w.lastTriggerScreening.entryCount, w.remainingTriggerCount,
            'world state carries compact screening summary');

        // Facility exit tile: trigger 7 passes location/chance but fails preconditions.
        await teleport(page, 20, 164);
        await setRandomQueue(page, 0.5);
        let before = (await state(page)).world;
        const consumedBefore = [...before.consumedTriggers];
        const remainingBefore = before.remainingTriggerCount;
        await clickWorldButton(page, 'wait');
        await waitTurn(page, before.turns + 1);
        w = (await state(page)).world;
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(w.consumedTriggers, consumedBefore);
        assert.equal(w.remainingTriggerCount, remainingBefore);
        const preAudits = await audits(page);
        const preScreen = preAudits.screening;
        const entry7 = preScreen.entries.find((e) => e.triggerId === 7);
        assert.ok(entry7, 'trigger 7 was screened');
        assert.deepEqual(entry7.checks, {
            hex: null, date: null, location: true, chance: true, preconditions: false,
        });
        assert.equal(entry7.roll, 0.5);
        assert.equal(entry7.triggered, false);
        assert.equal(entry7.reason, 'preconditions-failed');
        assert.equal(preAudits.queue.outcome, 'empty');
        assert.equal(preAudits.queue.tension.checked, true);
        assert.equal(preAudits.queue.tension.created, false);

        // Trigger 6 has XML bUnique=2; AS3 StrToBoolean treats non-"0" as true.
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(633));
        await teleport(page, 43, 118);
        before = (await state(page)).world;
        const consumedBefore6 = [...before.consumedTriggers];
        const remainingBefore6 = before.remainingTriggerCount;
        const remainingIdsBefore6 = before.lastTriggerScreening.remainingTriggerIds;
        assert.equal(remainingIdsBefore6.length, remainingBefore6);
        await clickWorldButton(page, 'wait');
        await page.waitForFunction(() => window.__neoPort.getState().world?.blocked?.encounterId === 1737);
        const st = await state(page);
        w = st.world;
        assert.equal(st.encounter, null, 'unsupported encounter opens no panel');
        assert.equal(w.pendingWorldEncounter, null);
        assert.deepEqual(w.pendingEncounters, [1737]);
        assert.equal(w.blocked.kind, undefined);
        assert.equal(w.blocked.encounterId, 1737);
        assert.equal(w.blocked.name, '靠近剔骨谷');
        assert.deepEqual(w.blocked.triggerIds, [6]);
        assert.deepEqual(w.blocked.triggerNames, ['到达剔骸之谷']);
        assert.deepEqual(w.consumedTriggers, consumedBefore6, 'unique trigger 6 is not consumed on blocked batch');
        assert.equal(w.remainingTriggerCount, remainingBefore6);
        const trigger6Audits = await audits(page);
        const screen = trigger6Audits.screening;
        const entry6 = screen.entries.find((e) => e.triggerId === 6);
        assert.ok(entry6);
        assert.equal(entry6.unique, true, 'bUnique=2 parsed as unique');
        assert.equal(entry6.checks.location, true);
        assert.equal(entry6.checks.chance, true);
        assert.equal(entry6.checks.preconditions, true);
        assert.equal(entry6.triggered, true);
        assert.equal(entry6.queued, false);
        assert.equal(entry6.uniqueConsumed, false);
        assert.equal(entry6.reason, 'triggered');
        assert.equal(screen.entries.find((e) => e.triggerId === 12).reason, 'hex-mismatch');
        assert.equal(screen.entries.find((e) => e.triggerId === 12).roll, null);
        assert.equal(screen.entries.find((e) => e.triggerId === 3).reason, 'date-out-of-range');
        assert.equal(screen.entries.find((e) => e.triggerId === 3).roll, null);
        assert.equal(screen.entries.find((e) => e.triggerId === 11).reason, 'location-out-of-range');
        assert.equal(screen.entries.find((e) => e.triggerId === 11).roll, null);
        const entry113 = screen.entries.find((e) => e.triggerId === 113);
        assert.equal(entry113.checks.date, true);
        assert.equal(entry113.checks.hex, true);
        assert.equal(entry113.checks.chance, false);
        assert.equal(entry113.roll, 0.5);
        assert.equal(entry113.reason, 'chance-failed');
        const qa = trigger6Audits.queue;
        assert.equal(qa.outcome, 'blocked');
        assert.deepEqual(qa.triggerIds, [6]);
        assert.deepEqual(qa.encounterIds, [1737]);
        assert.deepEqual(qa.uniqueMatchedTriggerIds, [6]);
        assert.deepEqual(qa.uniqueConsumedTriggerIds, []);
        assert.deepEqual(qa.queueKinds.map((k) => [k.encounterId, k.kind, k.supported]), [[1737, 'unsupported', false]]);
        assert.equal(qa.rollback.restoredRemainingTriggerIds.includes(6), true);
        assert.deepEqual(qa.rollback.restoredConsumedTriggers, consumedBefore6);
        assert.equal(qa.rollback.uniqueForbiddenRemoved, false);
        assert.ok(qa.rollback.screeningRollsConsumed > 0);
        assert.deepEqual(qa.rollback.restoredRemainingTriggerIds, remainingIdsBefore6);
        assert.deepEqual(qa.after.remainingTriggerIds, remainingIdsBefore6);
        assert.deepEqual(qa.after.consumedTriggers, consumedBefore6);
        assert.deepEqual(qa.after.pendingEncounters, [1737]);
        assert.ok(qa.after.blocked);
        assert.equal(qa.tension.checked, false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 64 queues three same-hex supported unique triggers in XML order with separate screening and queue audits, then does not retrigger', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 64);
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const tile = audit.tiles.find((t) => t.passable && !t.barterTile && RUIN_CODES.has(t.code) &&
            hexDistance([t.col, t.row], [20, 148]) <= 2);
        assert.ok(tile, 'found ruin tile inside trigger 17 area');
        await teleport(page, tile.col, tile.row);
        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16)); // 06 -> 22; wait advances to 23
        await setRandomQueue(page, 0.5);
        let before = (await state(page)).world;
        assert.equal(before.date.hour, 22);
        const remainingBefore = before.remainingTriggerCount;
        const consumedBefore = [...before.consumedTriggers];
        await clickWorldButton(page, 'wait');
        await waitEncounter(page, 134);
        let st = await state(page);
        let w = st.world;
        assert.equal(st.encounter.encounterName, '听到噪声');
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [23, 67, 134],
            triggerIds: [3, 12, 17],
            triggerNames: ['首次黄昏', '第一次抵达废墟，搜索教程', '听闻僵僵镇'],
            name: '听到噪声',
            currentId: 134,
        });
        assert.equal(w.remainingTriggerCount, remainingBefore - 3);
        assert.deepEqual(w.consumedTriggers, [...consumedBefore, 3, 12, 17]);
        const firstAudits = await audits(page);
        const screen = firstAudits.screening;
        assert.deepEqual(screen.hex, { col: tile.col, row: tile.row, code: tile.code, hexTypeId: tile.code + 1, name: screen.hex.name });
        assert.equal(screen.date.dateCheckHour, 23);
        assert.equal(screen.remainingTriggerIds.length, remainingBefore);
        for (const id of [3, 12, 17]) {
            const entry = screen.entries.find((e) => e.triggerId === id);
            assert.ok(entry);
            assert.equal(entry.triggered, true);
            assert.equal(entry.queued, true);
            assert.equal(entry.uniqueConsumed, true);
            assert.equal(entry.checks.chance, true);
            assert.equal(entry.checks.preconditions, true);
            assert.equal(entry.roll, 0.5);
        }
        assert.equal(screen.entries.find((e) => e.triggerId === 3).checks.date, true);
        assert.equal(screen.entries.find((e) => e.triggerId === 12).checks.hex, true);
        assert.equal(screen.entries.find((e) => e.triggerId === 17).checks.location, true);
        const entry111 = screen.entries.find((e) => e.triggerId === 111);
        assert.equal(entry111.checks.hex, true);
        assert.equal(entry111.checks.date, true);
        assert.equal(entry111.checks.chance, false);
        assert.equal(entry111.checks.preconditions, null);
        assert.equal(entry111.reason, 'chance-failed');
        assert.equal(entry111.roll, 0.5);
        assert.equal(screen.entries.find((e) => e.triggerId === 112).reason, 'date-out-of-range');
        assert.equal(screen.entries.find((e) => e.triggerId === 113).reason, 'date-out-of-range');
        assert.equal(screen.entries.find((e) => e.triggerId === 11).reason, 'location-out-of-range');
        const qa = firstAudits.queue;
        assert.equal(qa.outcome, 'queued');
        assert.equal(qa.reason, null);
        assert.deepEqual(qa.triggerIds, [3, 12, 17]);
        assert.deepEqual(qa.encounterIds, [23, 67, 134]);
        assert.deepEqual(qa.uniqueMatchedTriggerIds, [3, 12, 17]);
        assert.deepEqual(qa.uniqueConsumedTriggerIds, [3, 12, 17]);
        assert.deepEqual(qa.queueKinds.map((k) => [k.encounterId, k.kind, k.supported]),
            [[23, 'story', true], [67, 'story', true], [134, 'story', true]]);
        assert.equal(qa.before.pendingWorldEncounter, null);
        assert.deepEqual(qa.after.pendingWorldEncounter, w.pendingWorldEncounter);
        assert.deepEqual(qa.before.remainingTriggerIds, screen.remainingTriggerIds);
        assert.equal(qa.after.remainingTriggerIds.length, remainingBefore - 3);
        assert.deepEqual(qa.after.consumedTriggers, [...consumedBefore, 3, 12, 17]);
        assert.equal(qa.rollback, null);
        assert.equal(qa.tension.checked, false);
        assert.equal(qa.tension.created, false);

        await clickEncounterConfirm(page);
        await waitEncounter(page, 67);
        st = await state(page);
        assert.equal(st.world.pendingWorldEncounter.currentId, 67);
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [23, 67]);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 23);
        st = await state(page);
        assert.equal(st.world.pendingWorldEncounter.currentId, 23);
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [23]);
        await clickEncounterConfirm(page);
        await waitWorld(page);
        w = (await state(page)).world;
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.remainingTriggerCount, remainingBefore - 3);
        assert.deepEqual(w.consumedTriggers, [...consumedBefore, 3, 12, 17]);

        // Move away from midnight, then wait again: consumed unique triggers do not
        // retrigger and the tension spacing audit records the elapsed monotonic gate.
        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(-11)); // 23 -> 12 same day
        const clock = await page.evaluate(() => window.__neoPort.debugTensionClockState());
        await page.evaluate((ms) => {
            window.__neoPort.debugSetMonotonicNowForTest(ms);
            window.__neoPort.debugSetMonotonicNowForTest(ms + 1000);
        }, clock.lastTensionMs);
        const turnsBefore = w.turns;
        await clickWorldButton(page, 'wait');
        await waitTurn(page, turnsBefore + 1);
        w = (await state(page)).world;
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.remainingTriggerCount, remainingBefore - 3);
        assert.deepEqual(w.consumedTriggers, [...consumedBefore, 3, 12, 17]);
        const secondAudits = await audits(page);
        const qa2 = secondAudits.queue;
        assert.equal(qa2.outcome, 'empty');
        assert.equal(qa2.triggerIds.length, 0);
        assert.equal(qa2.encounterIds.length, 0);
        assert.equal(qa2.tension.checked, true);
        assert.equal(qa2.tension.elapsedMs, 1000);
        assert.equal(qa2.tension.created, false);
        assert.equal(secondAudits.screening.entries.find((e) => e.triggerId === 113).reason, 'chance-failed');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 64 mixed same-hex triggers with unsupported entry block atomically and record separate rollback audit', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 64);
        await teleport(page, 57, 192);
        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16)); // 06 -> 22; wait advances to 23
        await setRandomQueue(page, 0.5);
        const before = (await state(page)).world;
        const remainingBefore = before.remainingTriggerCount;
        const remainingIdsBefore = before.lastTriggerScreening.remainingTriggerIds;
        assert.equal(remainingIdsBefore.length, remainingBefore);
        const consumedBefore = [...before.consumedTriggers];
        await clickWorldButton(page, 'wait');
        await page.waitForFunction(() => window.__neoPort.getState().world?.blocked?.encounterId === 70);
        const st = await state(page);
        const w = st.world;
        assert.equal(st.encounter, null, 'unsupported mixed batch opens no encounter panel');
        assert.equal(w.pendingWorldEncounter, null);
        assert.deepEqual(w.pendingEncounters, [23, 26, 70]);
        assert.equal(w.blocked.encounterId, 70);
        assert.deepEqual(w.blocked.encounterIds, [23, 26, 70]);
        assert.deepEqual(w.blocked.triggerIds, [3, 13]);
        assert.deepEqual(w.blocked.triggerNames, ['首次黄昏', '发现底特律大都市']);
        assert.equal(w.blocked.name, '接近底特律大都市');
        assert.match(w.blocked.reason, /#26/);
        assert.equal(w.remainingTriggerCount, remainingBefore);
        assert.deepEqual(w.consumedTriggers, consumedBefore);
        const mixAudits = await audits(page);
        const screen = mixAudits.screening;
        assert.equal(screen.date.dateCheckHour, 23);
        for (const id of [3, 4, 13]) {
            const entry = screen.entries.find((e) => e.triggerId === id);
            assert.ok(entry, `same-hex trigger ${id} screened`);
            assert.equal(entry.triggered, true);
            assert.equal(entry.queued, false);
            assert.equal(entry.uniqueConsumed, false);
            assert.equal(entry.checks.chance, true);
            assert.equal(entry.checks.preconditions, true);
            assert.equal(entry.reason, 'triggered');
        }
        const entry14 = screen.entries.find((e) => e.triggerId === 14);
        assert.equal(entry14.reason, 'preconditions-failed');
        assert.equal(entry14.checks.preconditions, false);
        assert.equal(entry14.checks.location, true);
        assert.equal(screen.entries.find((e) => e.triggerId === 12).reason, 'hex-mismatch');
        const qa = mixAudits.queue;
        assert.equal(qa.outcome, 'blocked');
        assert.match(qa.reason, /#26/);
        assert.deepEqual(qa.triggerIds, [3, 13]);
        assert.deepEqual(qa.encounterIds, [23, 26, 70]);
        assert.deepEqual(qa.uniqueMatchedTriggerIds, [3, 13]);
        assert.deepEqual(qa.uniqueConsumedTriggerIds, []);
        assert.deepEqual(qa.queueKinds.map((k) => [k.encounterId, k.kind, k.supported]),
            [[23, 'story', true], [26, 'unsupported', false], [70, 'story', true]]);
        assert.match(qa.queueKinds.find((k) => k.encounterId === 26).issue, /#26|尚未|未移植/);
        assert.deepEqual(qa.before.remainingTriggerIds, screen.remainingTriggerIds);
        assert.deepEqual(qa.before.consumedTriggers, consumedBefore);
        assert.equal(qa.before.pendingWorldEncounter, null);
        assert.deepEqual(qa.after.pendingEncounters, [23, 26, 70]);
        assert.ok(qa.after.blocked);
        assert.equal(qa.after.pendingWorldEncounter, null);
        assert.deepEqual(qa.rollback.restoredRemainingTriggerIds, remainingIdsBefore);
        assert.deepEqual(qa.after.remainingTriggerIds, remainingIdsBefore);
        assert.deepEqual(qa.after.consumedTriggers, consumedBefore);
        assert.equal(qa.rollback.restoredRemainingTriggerIds.includes(3), true);
        assert.equal(qa.rollback.restoredRemainingTriggerIds.includes(13), true);
        assert.deepEqual(qa.rollback.restoredConsumedTriggers, consumedBefore);
        assert.equal(qa.rollback.uniqueForbiddenRemoved, false);
        assert.ok(qa.rollback.screeningRollsConsumed >= 3);
        assert.equal(qa.tension.checked, false);
        assert.equal(qa.tension.created, false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 64 creatures-only EncounterCheck skips world triggers like DM.EncounterCheck param2', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 64);
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const tile = audit.tiles.find((t) => t.passable && !t.barterTile && RUIN_CODES.has(t.code) &&
            hexDistance([t.col, t.row], [20, 148]) <= 2);
        assert.ok(tile);
        await teleport(page, tile.col, tile.row);
        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(16)); // 22
        await setRandomQueue(page, 0.5);
        const before = (await state(page)).world;
        const consumedBefore = [...before.consumedTriggers];
        const remainingBefore = before.remainingTriggerCount;
        const step = await page.evaluate(() => window.__neoPort.debugStepAutoTurnWithRolls(Array(80).fill(0.5)));
        assert.equal(step.advanced, false);
        assert.equal(step.reason, 'natural-stop');
        const st = await state(page);
        const w = st.world;
        assert.equal(st.encounter, null, 'creatures-only check opens no world encounter');
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.blocked, null);
        assert.equal(w.remainingTriggerCount, remainingBefore);
        assert.deepEqual(w.consumedTriggers, consumedBefore);
        assert.equal(w.lastTriggerScreening, null);
        const skipAudits = await audits(page);
        assert.equal(skipAudits.screening, null);
        const qa = skipAudits.queue;
        assert.equal(qa.outcome, 'skipped');
        assert.equal(qa.reason, 'creatures-only');
        assert.deepEqual(qa.triggerIds, []);
        assert.deepEqual(qa.encounterIds, []);
        assert.deepEqual(qa.before.remainingTriggerIds, qa.after.remainingTriggerIds);
        assert.equal(qa.tension.checked, false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
