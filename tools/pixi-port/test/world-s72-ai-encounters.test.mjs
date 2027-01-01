import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

function lcgSequence(trial, length = 160) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

async function clickEncounterConfirm(page) {
    const st = await state(page);
    const b = st.encounter.button;
    assert.ok(b, 'encounter confirm button');
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function clickEncounterOption(page, predicate) {
    const st = await state(page);
    const item = st.encounter.boxes.available.items.find(predicate);
    assert.ok(item, 'encounter option');
    await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
    return item;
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

async function farSpawnTile(page) {
    const tile = await page.evaluate(() => {
        for (let y = 20; y < 120; y++) for (let x = 5; x < 40; x++)
            if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
        return null;
    });
    assert.ok(tile);
    return tile;
}

const conditionIds = (w) => w.state.conditions.map((c) => c.id);

test('sleeping AI template 2 contact queues 1399 as a non-combat encounter without creating a battle', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 2026);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile && t.col !== w0.player.hex.x);
        assert.ok(tile);
        const creature = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(2, x, y, []),
            [tile.col, tile.row]);
        assert.ok(creature);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: true }), creature.id);
        await page.evaluate(() => {
            window.__neoPort.debugWorldAddCondition(376);
            window.__neoPort.debugWorldAddCondition(506);
            window.__neoPort.debugWorldAddCondition(522);
        });
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await waitEncounter(page, 1399);
        let st = await state(page);
        let w = st.world;
        assert.equal(st.encounter.encounterId, 1399);
        assert.equal(w.battle, null, 'sleeping AI contact must not create a battle');
        assert.equal(w.blocked, null);
        assert.deepEqual(w.pendingEncounters, []);
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [1399], triggerIds: [], triggerNames: [], name: '对话', currentId: 1399,
        });
        assert.equal(conditionIds(w).includes(506), false, '1399 ApplyEncounter removes 506 before the response panel');

        await clickEncounterConfirm(page);
        await waitWorld(page);
        st = await state(page);
        w = st.world;
        assert.equal(st.phase, 'world');
        assert.equal(w.battle, null, '1399 response does not create a battle');
        assert.equal(w.blocked, null);
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(conditionIds(w).includes(506), false, '1399 removes player condition 506');
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(1399));
        assert.equal(history.transitions[history.transitions.length - 1].targetId, 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('supported AI-exclusive 1328 opens its real response panel with response items and chains to 1329 before battle 236', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 2026);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile && t.col !== w0.player.hex.x);
        assert.ok(tile);
        const creature = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(2, x, y, []),
            [tile.col, tile.row]);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: false }), creature.id);
        const eq = await page.evaluate(([id, rolls]) => window.__neoPort.debugCombatTransactionAIEquipment(id, rolls),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(499));
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await waitEncounter(page, 1328);
        let st = await state(page);
        let w = st.world;
        assert.equal(st.encounter.encounterId, 1328);
        assert.ok(w.battle, 'active AI still creates battle 236');
        assert.deepEqual(w.pendingWorldEncounter, {
            encounterIds: [236, 1328], triggerIds: [], triggerNames: [], name: '对话', currentId: 1328,
        });
        const availableIds = st.encounter.boxes.available.items.map((it) => it.id).sort();
        assert.deepEqual(availableIds, ['90.10', '90.20', '90.23']);
        assert.equal(availableIds.includes('25.1'), false, '25.1 -> 1331 is hidden because target precondition 471 is inactive');
        assert.ok(st.encounter.boxes.available.items.every((it) => it.key.startsWith('treasure:')),
            '1328 response options come from its nItemsID 538 treasure proxies');

        const chosen = await clickEncounterOption(page, (it) => it.id === '90.23');
        assert.equal(chosen.desc, st.encounter.boxes.available.items.find((it) => it.id === '90.23').desc);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 1329);
        st = await state(page);
        w = st.world;
        assert.equal(st.encounter.encounterId, 1329);
        assert.deepEqual(w.pendingWorldEncounter.encounterIds, [236, 1329]);
        assert.equal(conditionIds(w).includes(499), false, '1329 removes 499');
        assert.equal(conditionIds(w).includes(512), true, '1329 adds 512');

        await clickEncounterConfirm(page);
        await waitWorld(page);
        st = await state(page);
        w = st.world;
        assert.ok(w.battle, 'battle 236 remains after the exclusive chain');
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.combatEncounterQueue.length, 0);
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(1328) && history.visited.includes(1329));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('template 10 exclusive chain 1334->1352->1355->1357->1359 covers material 94, ChangeFactionRep 507, bRemoveUsed and reward treasure 530', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 2026);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile && t.col !== w0.player.hex.x);
        assert.ok(tile);
        const creature = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(10, x, y, []),
            [tile.col, tile.row]);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: true }), creature.id);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(499));
        const materialUid = (await page.evaluate((hexKey) =>
            window.__neoPort.debugSpawnFullItem('50.0', true, hexKey), `${tile.col},${tile.row}`))[0];
        assert.ok(materialUid != null, 'spawned property-75 material item on destination ground');
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await waitEncounter(page, 1334);
        let st = await state(page);
        assert.equal(st.world.battle, null);
        assert.deepEqual(st.world.pendingWorldEncounter.encounterIds, [1334]);
        assert.deepEqual(st.encounter.boxes.available.items.map((it) => it.id).sort(),
            ['90.20', '90.28', '90.29']);

        await clickEncounterOption(page, (it) => it.id === '90.29');
        await clickEncounterConfirm(page);
        await waitEncounter(page, 1352);
        st = await state(page);
        assert.ok(conditionIds(st.world).includes(514), '1352 adds condition 514');
        assert.equal(conditionIds(st.world).includes(499), false, '1352 removes condition 499');
        assert.ok(st.encounter.boxes.available.items.some((it) => it.id === '90.20'));

        await clickEncounterOption(page, (it) => it.id === '90.20');
        await clickEncounterConfirm(page);
        await waitEncounter(page, 1355);
        st = await state(page);
        assert.ok(st.encounter.boxes.available.items.some((it) => it.id === '90.6'));

        const repBefore = st.world.playerFactionRep[2] ??
            (conditionIds(st.world).includes(151) ? 0 : -100);
        await clickEncounterOption(page, (it) => it.id === '90.6');
        await clickEncounterConfirm(page);
        await waitEncounter(page, 1357);
        st = await state(page);
        const repAt1357 = st.world.playerFactionRep[2] ??
            (conditionIds(st.world).includes(151) ? 0 : -100);
        assert.equal(repAt1357, repBefore - 1,
            '1357 permanent condition 507 ChangeFactionRep=2,-1 applies immediately to player rep');
        assert.ok(st.encounter.boxes.available.items.some((it) => it.id === '90.24'));

        const material = await clickEncounterOption(page,
            (it) => it.key.startsWith('ground:') && it.uid === materialUid);
        assert.equal(material.id, '50.0');
        assert.ok(material.desc.length > 0);
        await clickEncounterConfirm(page);
        await waitEncounter(page, 1359);
        st = await state(page);
        let w = st.world;
        assert.equal(st.encounter.encounterId, 1359);
        assert.equal(w.pendingWorldEncounter.currentId, 1359);
        const repAfter = w.playerFactionRep[2] ?? (conditionIds(w).includes(151) ? 0 : -100);
        assert.equal(repAfter, repBefore - 1, 'condition 507 rep change persists through 1359');
        assert.equal(w.inventory.items.some((it) => it.uid === materialUid), false,
            '1359 bRemoveUsed consumes the selected material item');
        const ground = w.inventory.ground[`${tile.col},${tile.row}`];
        assert.ok(ground, 'reward treasure placed on current hex ground');
        assert.ok(ground.items.some((it) => it.defId === '8.14'),
            'treasure 530 guaranteed item 8.14 is on the ground');
        const visit1359 = w.state.visits.find((v) => v.eventId === 1359);
        assert.deepEqual(visit1359.removedItems, [{ id: '50.0', count: 1 }]);
        assert.deepEqual(visit1359.rewards, [{ id: '8.14', count: 1 }]);
        const history = await page.evaluate(() => window.__neoPort.getState().history);
        assert.ok(history.visited.includes(1334) && history.visited.includes(1352) &&
            history.visited.includes(1355) && history.visited.includes(1357) && history.visited.includes(1359));

        await clickEncounterConfirm(page);
        await waitWorld(page);
        st = await state(page);
        w = st.world;
        assert.equal(w.pendingWorldEncounter, null);
        assert.equal(w.battle, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('template 21 SetWaypoint base condition 629 queues 1738 and applies 638 new waypoint 1739 in a real endTurn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const spawned = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(21, 50, 150, []));
        assert.ok(spawned);
        let w = (await state(page)).world;
        let c = w.creatures.find((v) => v.id === spawned.id);
        assert.equal(c.conditions.includes(629), true);
        assert.equal(c.conditions.includes(632), true);
        assert.deepEqual(c.home, { x: 50, y: 150 });
        assert.deepEqual(c.waypoints, [{ x: 50, y: 150, encounterId: 1738 }]);
        assert.deepEqual(c.encounterQueue, []);

        const turnsBefore = w.turns;
        const r = await page.evaluate(() => window.__neoPort.debugCreatureStep(
            Array.from({ length: 200 }, () => 0.1)));
        assert.equal(r.blocked, null, JSON.stringify(r.blocked));
        w = (await state(page)).world;
        c = w.creatures.find((v) => v.id === spawned.id);
        assert.equal(w.turns, turnsBefore + 1);
        assert.equal(c.conditions.includes(638), true, '1738 applied condition 638 to the AI');
        assert.deepEqual(c.home, { x: 56, y: 189 }, '638 SetWaypoint sets home');
        assert.deepEqual(c.waypoints, [{ x: 56, y: 189, encounterId: 1739 }]);
        assert.deepEqual(c.encounterQueue, []);
        assert.equal(w.battle, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('unsupported waypoint encounter 1739 blocks atomically before date, turns, AP or creature state change', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const spot = await farSpawnTile(page);
        const spawned = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(21, x, y, []),
            [spot.x, spot.y]);
        assert.ok(spawned);
        await page.evaluate(([id, x, y]) => window.__neoPort.debugCreaturePatch(id, {
            movesLeft: 1, sleepDebt: 0,
            waypoints: [{ x, y, encounterId: 1739 }],
        }), [spawned.id, spot.x, spot.y]);
        const before = structuredClone((await state(page)).world);
        const r = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(r.blocked.kind, 'encounter');
        assert.deepEqual(r.blocked.encounterIds, [1739]);
        assert.equal(r.rngCursor, 0);
        const after = (await state(page)).world;
        assert.deepEqual(after.date, before.date);
        assert.equal(after.turns, before.turns);
        assert.equal(after.player.ap.left, before.player.ap.left);
        assert.deepEqual(after.creatures, before.creatures);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI TriggerEncounter condition 445 queues 1184, settles condition 449 and clears the queue in a real endTurn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const spot = await farSpawnTile(page);
        const spawned = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(1, x, y, []),
            [spot.x, spot.y]);
        assert.ok(spawned);
        await page.evaluate((id) => window.__neoPort.debugCreatureAddCondition(id, 412), spawned.id);
        await page.evaluate((id) => window.__neoPort.debugCreatureAddCondition(id, 445), spawned.id);
        let w = (await state(page)).world;
        let c = w.creatures.find((v) => v.id === spawned.id);
        assert.equal(c.conditions.includes(412), true);
        assert.equal(c.conditions.includes(445), true);
        assert.deepEqual(c.encounterQueue, [1184], 'TriggerEncounter field checks target preconditions and queues 1184');

        const turnsBefore = w.turns;
        const r = await page.evaluate(() => window.__neoPort.debugCreatureStep(
            Array.from({ length: 200 }, () => 0.1)));
        assert.equal(r.blocked, null, JSON.stringify(r.blocked));
        w = (await state(page)).world;
        c = w.creatures.find((v) => v.id === spawned.id);
        assert.equal(w.turns, turnsBefore + 1);
        assert.equal(c.conditions.includes(449), true, '1184 applies condition 449 to the AI');
        assert.deepEqual(c.encounterQueue, []);
        assert.equal(w.battle, null);
        assert.equal(w.pendingWorldEncounter, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('encounterQueue persists through save/load, rejects invalid entries and defaults missing legacy field to empty', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const spot = await farSpawnTile(page);
        const spawned = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(1, x, y, []),
            [spot.x, spot.y]);
        assert.ok(spawned);
        await page.evaluate((id) => window.__neoPort.debugCreatureAddCondition(id, 412), spawned.id);
        await page.evaluate((id) => window.__neoPort.debugCreatureAddCondition(id, 445), spawned.id);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        const parsed = JSON.parse(raw);
        const aiCreature = parsed.objSG.snapshot.ai.creatures.find((v) => v.id === spawned.id);
        assert.ok(aiCreature);
        assert.deepEqual(aiCreature.encounterQueue, [1184]);

        const invalid = JSON.parse(raw);
        invalid.objSG.snapshot.ai.creatures.find((v) => v.id === spawned.id).encounterQueue = [999999];
        const refused = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(invalid));
        assert.equal(refused.record.status, 'refused');
        assert.match(refused.record.reason, /遭遇队列非法/);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), raw);

        const legacy = JSON.parse(raw);
        delete legacy.objSG.snapshot.ai.creatures.find((v) => v.id === spawned.id).encounterQueue;
        const legacyLoad = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(legacy));
        assert.equal(legacyLoad.record.status, 'committed', legacyLoad.record.reason);
        let w = (await state(page)).world;
        let c = w.creatures.find((v) => v.id === spawned.id);
        assert.deepEqual(c.encounterQueue, [], 'missing encounterQueue deserializes to []');

        const restored = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(restored.record.status, 'committed', restored.record.reason);
        w = (await state(page)).world;
        c = w.creatures.find((v) => v.id === spawned.id);
        assert.deepEqual(c.encounterQueue, [1184], 'saved queue restored exactly');

        const r = await page.evaluate(() => window.__neoPort.debugCreatureStep(
            Array.from({ length: 200 }, () => 0.1)));
        assert.equal(r.blocked, null, JSON.stringify(r.blocked));
        w = (await state(page)).world;
        c = w.creatures.find((v) => v.id === spawned.id);
        assert.equal(c.conditions.includes(449), true);
        assert.deepEqual(c.encounterQueue, []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
