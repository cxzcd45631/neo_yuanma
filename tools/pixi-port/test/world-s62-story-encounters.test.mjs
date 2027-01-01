import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const ENCOUNTER_XML = readFileSync(new URL('../../../data/encounters.xml', import.meta.url), 'utf8').split(/\r?\n/);
function encounterXmlLine(id) {
    const idIdx = ENCOUNTER_XML.findIndex((line) => line.includes(`<column name="id">${id}</column>`));
    assert.ok(idIdx >= 0, `encounters.xml has id ${id}`);
    for (let i = idIdx; i >= 0; i--) {
        if (ENCOUNTER_XML[i].includes('<table name="encounters">')) return i + 1;
    }
    throw Error(`encounters.xml table start missing for ${id}`);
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

async function mapTiles(page) {
    const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
    return audit.tiles;
}

async function teleport(page, x, y) {
    assert.equal(await page.evaluate(([px, py]) => window.__neoPort.debugTeleportPlayerForTest(px, py), [x, y]), true,
        `teleport ${x},${y}`);
}

async function setRandomQueue(page, values) {
    await page.evaluate((vals) => {
        window.__q = [...vals];
        window.__origRandom = Math.random;
        Math.random = () => window.__q.shift() ?? 0.5;
    }, values);
}

async function waitEncounter(page, id) {
    await page.waitForFunction((target) => window.__neoPort.getState().encounter?.encounterId === target, id);
}

async function clickEncounterConfirm(page) {
    const st = await state(page);
    const b = st.encounter.button;
    assert.ok(b, 'encounter confirm button');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function clickEncounterOption(page, id) {
    const st = await state(page);
    const item = st.encounter.boxes.available.items.find((it) => it.id === id);
    assert.ok(item, `encounter option ${id}`);
    await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
}

async function waitWorld(page) {
    await page.waitForFunction(() => {
        const s = window.__neoPort.getState();
        return s.phase === 'world' && s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
    });
}

async function saveAndLoad(page) {
    const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(saved.record.status, 'committed', saved.record.reason);
    const loaded = await page.evaluate(() => window.__neoPort.debugLoadGame());
    assert.equal(loaded.record.status, 'committed', loaded.record.reason);
    return (await state(page)).world;
}

const visitedAndTransitions = async (page) => page.evaluate(() => {
    const s = window.__neoPort.getState();
    return {
        visited: s.history.visited,
        transitions: s.history.transitions.map((t) => ({ fromEvent: t.fromEvent, targetId: t.targetId })),
    };
});

test('stage 62 encounter 70 (XML L2036) -> 2250 (XML L66927) opens from real trigger 13, follows chain, and persists after save/load', async () => {
    assert.equal(encounterXmlLine(70), 2036);
    assert.equal(encounterXmlLine(2250), 66927);
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 62);
        const tiles = await mapTiles(page);
        const dogmanHexTypes = new Set([4, 5, 6, 8, 9, 10, 11, 12, 16, 26, 27, 28, 29]);
        const ruinCodes = new Set([7, 9, 11, 15]);
        const tile = tiles.find((t) => t.passable && !t.barterTile &&
            hexDistance([t.col, t.row], [57, 191]) <= 10 &&
            !(t.col === 57 && (t.row === 192 || t.row === 194)) &&
            !ruinCodes.has(t.code) && !dogmanHexTypes.has(t.code + 1));
        assert.ok(tile, 'found a quiet tile inside trigger 13 area');
        await teleport(page, tile.col, tile.row);
        const remainingBefore = (await state(page)).world.remainingTriggerCount;
        await setRandomQueue(page, Array(400).fill(0.5));
        await clickWorldButton(page, 'wait');
        await waitEncounter(page, 70);
        let st = await state(page);
        assert.equal(st.encounter.encounterName, '接近底特律大都市');
        assert.equal(st.encounter.resolved.targetId, 2250);
        assert.deepEqual(st.world.pendingWorldEncounter.triggerIds, [13]);
        assert.ok(st.world.pendingWorldEncounter.triggerNames.includes('发现底特律大都市'));
        assert.ok((await state(page)).world.consumedTriggers.includes(13));
        await clickEncounterConfirm(page);
        await waitEncounter(page, 2250);
        st = await state(page);
        assert.equal(st.encounter.encounterName, '前往城市，续');
        assert.equal(st.world.pendingWorldEncounter.currentId, 2250);
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [2250], 'chained target replaces the popped top entry');
        await clickEncounterConfirm(page);
        await waitWorld(page);
        const w = (await state(page)).world;
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.remainingTriggerCount, remainingBefore - 1);
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-2), [70, 2250]);
        assert.deepEqual((await visitedAndTransitions(page)).transitions.slice(-2),
            [{ fromEvent: 70, targetId: 2250 }, { fromEvent: 2250, targetId: 1 }]);
        const loaded = await saveAndLoad(page);
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-2), [70, 2250]);
        assert.deepEqual((await visitedAndTransitions(page)).transitions.slice(-2),
            [{ fromEvent: 70, targetId: 2250 }, { fromEvent: 2250, targetId: 1 }]);
        assert.ok(loaded.consumedTriggers.includes(13));
        assert.equal(loaded.remainingTriggerCount, remainingBefore - 1);
        assert.equal(loaded.pendingWorldEncounter, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 62 encounter 65 (XML L1876) opens from real trigger 11, branches to 2262 (XML L67304) and 2263 (XML L67330), and persists after save/load', async () => {
    assert.equal(encounterXmlLine(65), 1876);
    assert.equal(encounterXmlLine(2262), 67304);
    assert.equal(encounterXmlLine(2263), 67330);
    for (const [optionId, targetId, targetName] of [['90.12', 2262, '开始购物'], ['90.119', 2263, '存储策略']]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            await openWorldSeeded(env, page, 63);
            await teleport(page, 57, 194);
            const remainingBefore = (await state(page)).world.remainingTriggerCount;
            await setRandomQueue(page, Array(400).fill(0.5));
            await clickWorldButton(page, 'wait');
            // Trigger 13 (70) is in the same Detroit area and precedes trigger 11 in XML order;
            // the queue opens 70 first, then pops to 65.
            await waitEncounter(page, 70);
            await clickEncounterConfirm(page);
            await waitEncounter(page, 2250);
            await clickEncounterConfirm(page);
            await waitEncounter(page, 65);
            let st = await state(page);
            assert.equal(st.encounter.encounterName, '底特律垃圾市场');
            assert.deepEqual(st.world.pendingWorldEncounter.triggerIds, [11, 13]);
            assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [65]);
            assert.ok(st.encounter.boxes.available.items.some((it) => it.id === '90.12'));
            assert.ok(st.encounter.boxes.available.items.some((it) => it.id === '90.119'));
            await clickEncounterOption(page, optionId);
            st = await state(page);
            assert.equal(st.encounter.resolved.targetId, targetId);
            assert.equal(st.encounter.responseText.includes(targetName), true);
            await clickEncounterConfirm(page);
            await waitEncounter(page, targetId);
            st = await state(page);
            assert.equal(st.encounter.encounterName, targetName);
            assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [targetId]);
            await clickEncounterConfirm(page);
            await waitWorld(page);
            const w = (await state(page)).world;
            assert.equal(w.remainingTriggerCount, remainingBefore - 2);
            assert.ok(w.consumedTriggers.includes(11));
            assert.ok(w.consumedTriggers.includes(13));
            assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-4), [70, 2250, 65, targetId]);
            assert.deepEqual((await visitedAndTransitions(page)).transitions.slice(-4), [
                { fromEvent: 70, targetId: 2250 },
                { fromEvent: 2250, targetId: 1 },
                { fromEvent: 65, targetId },
                { fromEvent: targetId, targetId: 1 },
            ]);
            const loaded = await saveAndLoad(page);
            assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-4), [70, 2250, 65, targetId]);
            assert.ok(loaded.consumedTriggers.includes(11));
            assert.ok(loaded.consumedTriggers.includes(13));
            assert.equal(loaded.remainingTriggerCount, remainingBefore - 2);
            assert.equal(loaded.pendingWorldEncounter, null);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('stage 62 encounter 2251 (XML L66955) -> 2252 (XML L66989) opens from real trigger 118 and persists after save/load', async () => {
    assert.equal(encounterXmlLine(2251), 66955);
    assert.equal(encounterXmlLine(2252), 66989);
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 64);
        const tiles = await mapTiles(page);
        const tile = tiles.find((t) => t.passable && !t.barterTile && t.code + 1 === 14);
        assert.ok(tile, 'found a passable hextype 14 tile for trigger 118');
        await teleport(page, tile.col, tile.row);
        const remainingBefore = (await state(page)).world.remainingTriggerCount;
        await setRandomQueue(page, Array(400).fill(0.5));
        await clickWorldButton(page, 'wait');
        await waitEncounter(page, 2251);
        let st = await state(page);
        assert.equal(st.encounter.encounterName, '首次造访难民营');
        assert.equal(st.encounter.resolved.targetId, 2252);
        const triggerIds = st.world.pendingWorldEncounter.triggerIds;
        assert.ok(triggerIds.includes(118));
        const withDetroitQueue = triggerIds.includes(13);
        assert.ok(st.world.consumedTriggers.includes(118));
        await clickEncounterConfirm(page);
        await waitEncounter(page, 2252);
        st = await state(page);
        assert.equal(st.encounter.encounterName, '底特律难民营');
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, withDetroitQueue ? [70, 2252] : [2252]);
        await clickEncounterConfirm(page);
        if (withDetroitQueue) {
            await waitEncounter(page, 70);
            await clickEncounterConfirm(page);
            await waitEncounter(page, 2250);
            await clickEncounterConfirm(page);
        }
        await waitWorld(page);
        const w = (await state(page)).world;
        assert.equal(w.remainingTriggerCount, remainingBefore - (withDetroitQueue ? 2 : 1));
        const tailVisited = withDetroitQueue ? [2251, 2252, 70, 2250] : [2251, 2252];
        const tailTransitions = withDetroitQueue
            ? [
                { fromEvent: 2251, targetId: 2252 }, { fromEvent: 2252, targetId: 1 },
                { fromEvent: 70, targetId: 2250 }, { fromEvent: 2250, targetId: 1 },
            ]
            : [{ fromEvent: 2251, targetId: 2252 }, { fromEvent: 2252, targetId: 1 }];
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-tailVisited.length), tailVisited);
        assert.deepEqual((await visitedAndTransitions(page)).transitions.slice(-tailTransitions.length), tailTransitions);
        const loaded = await saveAndLoad(page);
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-tailVisited.length), tailVisited);
        assert.ok(loaded.consumedTriggers.includes(118));
        assert.equal(loaded.pendingWorldEncounter, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 62 encounter 840 (XML L25169) opens from real trigger 112, branches to 841 (XML L25195) and 869 (XML L25989), and persists after save/load', async () => {
    assert.equal(encounterXmlLine(840), 25169);
    assert.equal(encounterXmlLine(841), 25195);
    assert.equal(encounterXmlLine(869), 25989);
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 65);
        const tiles = await mapTiles(page);
        const dogmanHexTypes = new Set([4, 5, 6, 9, 11, 26, 27, 28, 29]);
        const tile = tiles.find((t) => t.passable && !t.barterTile &&
            dogmanHexTypes.has(t.code + 1) &&
            hexDistance([t.col, t.row], [57, 191]) > 10 &&
            hexDistance([t.col, t.row], [20, 148]) > 2 &&
            !(t.col === 20 && t.row === 164));
        assert.ok(tile, 'found a quiet dogman-bait hex tile');
        await teleport(page, tile.col, tile.row);
        await page.evaluate(() => {
            window.__neoPort.debugAdvanceDateHours(18);
            window.__neoPort.debugWorldAddCondition(342);
        });
        let st = await state(page);
        assert.ok(st.world.state.activeConditionIds.includes(342));
        assert.equal(st.world.date.hour, 0);
        await setRandomQueue(page, Array(500).fill(0));
        await clickWorldButton(page, 'wait');
        await waitEncounter(page, 840);
        st = await state(page);
        assert.equal(st.encounter.encounterName, '被吸引的犬人(夜晚)');
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [840]);
        assert.deepEqual(st.world.pendingWorldEncounter.triggerIds, []);
        await setRandomQueue(page, [0.25]);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 841);
        st = await state(page);
        assert.equal(st.encounter.encounterName, '被吸引的犬人');
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [841]);
        await clickEncounterConfirm(page);
        await waitWorld(page);
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-2), [840, 841]);
        assert.deepEqual((await visitedAndTransitions(page)).transitions.slice(-2),
            [{ fromEvent: 840, targetId: 841 }, { fromEvent: 841, targetId: 1 }]);
        const loaded = await saveAndLoad(page);
        assert.ok(loaded.state.activeConditionIds.includes(342));
        assert.equal(loaded.consumedTriggers.includes(112), false, 'nonunique trigger 112 remains available');
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-2), [840, 841]);

        // Same nonunique trigger fires again at the next hour; choose the other 0.5 branch.
        await setRandomQueue(page, Array(500).fill(0));
        await clickWorldButton(page, 'wait');
        await waitEncounter(page, 840);
        await setRandomQueue(page, [0.75]);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 869);
        st = await state(page);
        assert.equal(st.encounter.encounterName, '这什么都没有');
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [869]);
        await clickEncounterConfirm(page);
        await waitWorld(page);
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-3), [841, 840, 869]);
        assert.deepEqual((await visitedAndTransitions(page)).transitions.slice(-1), [{ fromEvent: 869, targetId: 1 }]);
        const loaded2 = await saveAndLoad(page);
        assert.deepEqual((await visitedAndTransitions(page)).visited.slice(-3), [841, 840, 869]);
        assert.equal(loaded2.pendingWorldEncounter, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
