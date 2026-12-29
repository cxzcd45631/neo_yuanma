import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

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

async function clickBoxItem(page, scope, id) {
    const current = await state(page);
    const boxes = scope === 'newGame' ? current.newGame.boxes : current.encounter.boxes;
    const item = Object.values(boxes)
        .flatMap((box) => box.items)
        .find((it) => it.id === id);
    assert.ok(item, `item ${id} not found in ${scope}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function confirmEncounter(page, expected) {
    const current = await state(page);
    const b = current.encounter.button;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
    if (expected === 'world') await waitPhase(page, 'world');
    else await page.waitForFunction((eventId) => window.__neoPort.getState().encounter?.encounterId === eventId, expected, { timeout: 5000 });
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

async function openWorld(page, opts = {}) {
    await gotoNewGame(page, opts.skills ?? []);
    await clickBoxItem(page, 'encounter', '90.1');
    if (opts.randomQueue) {
        await page.evaluate((queue) => {
            window.__origRandom = Math.random;
            window.__rolls = queue.slice();
            Math.random = () => (window.__rolls.length ? window.__rolls.shift() : 0.99);
        }, opts.randomQueue);
    }
    await confirmEncounter(page, 12);
    if (opts.randomQueue) {
        await page.evaluate(() => {
            Math.random = window.__origRandom;
        });
    }
    await confirmEncounter(page, 2117);
    await confirmEncounter(page, 2115);
    await confirmEncounter(page, 'world');
    await page.waitForTimeout(120);
    return state(page);
}

const GROUND_Q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];

function invItems(w) {
    return w.inventory.items;
}

test('consume/remove are atomic for nested containers, invalid/stale uids and failures, and never fall back to another instance', async () => {
    const { page, pageErrors } = await newPage(env);
    let w = (await openWorld(page, { randomQueue: GROUND_Q })).world;
    const hexKey = `${w.player.hex.x},${w.player.hex.y}`;
    const invOf = () => w.inventory;

    // Spawn hoodie 78.7 (container, 2x3 slots) + two plain memsticks 1.0 + another hoodie.
    const spawned = await page.evaluate(() => ({
        hoodieA: window.__neoPort.debugSpawnGroundItem('78.7', 1),
        hoodieB: window.__neoPort.debugSpawnGroundItem('78.7', 1),
        stickA: window.__neoPort.debugSpawnGroundItem('1.0', 1),
        stickB: window.__neoPort.debugSpawnGroundItem('1.0', 1),
    }));
    const hoodieA = spawned.hoodieA.placed[0];
    const hoodieB = spawned.hoodieB.placed[0];
    const stickA = spawned.stickA.placed[0];
    const stickB = spawned.stickB.placed[0];
    assert.ok([hoodieA, hoodieB, stickA, stickB].every((u) => u > 0));
    w = (await state(page)).world;

    // Put stickA inside hoodieA (real nesting).
    const moved = await page.evaluate(
        ([s, h]) => window.__neoPort.debugMoveItemToContainer(s, h, { auto: true }),
        [stickA, hoodieA],
    );
    assert.equal(moved.ok, true, JSON.stringify(moved));
    w = (await state(page)).world;
    let items = invItems(w);
    assert.deepEqual(items.find((i) => i.uid === hoodieA).contents, [stickA]);
    assert.equal(items.find((i) => i.uid === stickA).location.containerUid, hoodieA);

    // Snapshot of structural state to ensure rejected operations do not mutate anything.
    const structure = () =>
        page.evaluate(() => {
            const inv = window.__neoPort.getState().world.inventory;
            const sorted = (boxes) => Object.fromEntries(Object.entries(boxes).map(([k, v]) => [k, v.map((b) => [...b])]));
            return {
                items: inv.items.map((i) => [i.uid, i.location, i.contents, i.unplaced]),
                slots: sorted(inv.slots),
                ground: Object.fromEntries(
                    Object.entries(inv.ground).map(([k, g]) => [k, [g.containerUid, g.items.map((i) => [i.uid, i.x, i.y])]]),
                ),
                unplaced: [...inv.unplaced],
            };
        });
    const before = await structure();

    // 1. consumeInstance on a container with contents: atomic rejection.
    let res = await page.evaluate((uid) => window.__neoPort.debugConsumeInstance(uid), hoodieA);
    assert.equal(res.ok, false);
    assert.equal(res.failure.reason, 'contents-unsupported');
    assert.match(res.failure.message, /内容物处理未实现/);
    assert.deepEqual(await structure(), before);
    w = (await state(page)).world;
    assert.ok(w.inventory.items.some((i) => i.uid === stickA && i.location.containerUid === hoodieA));
    assert.ok(w.unsupported.some((m) => m.includes('内容物处理未实现')));

    // 2. removeByDefId by same defId (no uid) must reject atomically and not skip to the plain hoodie.
    res = await page.evaluate((hexKey) => window.__neoPort.debugRemoveByDefId('78.7', { scope: 'ground', hexKey, count: 2 }), hexKey);
    // Ground order: hoodieA (with contents) is before plain hoodieB in container.contents.
    assert.deepEqual(res.removed, []);
    assert.equal(res.blocked.reason, 'contents-unsupported');
    assert.deepEqual(await structure(), before);

    // 3. removeByDefId(uid) rejects without attempting other instances.
    res = await page.evaluate((uid) => window.__neoPort.debugRemoveByDefId('78.7', { uid }), hoodieA);
    assert.deepEqual(res.removed, []);
    assert.equal(res.blocked.reason, 'contents-unsupported');
    assert.deepEqual(await structure(), before);

    // 4. invalid uid must not fall back to another instance of the same defId.
    res = await page.evaluate((hexKey) => window.__neoPort.debugRemoveByDefId('1.0', { uid: 987654, scope: 'ground', hexKey }), hexKey);
    assert.deepEqual(res.removed, []);
    assert.equal(res.blocked.reason, 'missing-item');
    assert.deepEqual(await structure(), before);

    // 5. uid with mismatched defId must not consume it.
    res = await page.evaluate((uid) => window.__neoPort.debugRemoveByDefId('1.0', { uid }), hoodieA);
    assert.deepEqual(res.removed, []);
    assert.equal(res.blocked.reason, 'def-mismatch');
    assert.deepEqual(await structure(), before);

    // 6. consuming the ground container itself is unsafe and rejected atomically.
    const groundContainerUid = w.inventory.ground[hexKey].containerUid;
    res = await page.evaluate((uid) => window.__neoPort.debugConsumeInstance(uid), groundContainerUid);
    assert.equal(res.ok, false);
    assert.equal(res.failure.reason, 'ground-container');
    assert.deepEqual(await structure(), before);

    // 7. removeByDefId(uid) on a plain nested child succeeds for exactly that uid.
    res = await page.evaluate((uid) => window.__neoPort.debugRemoveByDefId('1.0', { uid }), stickA);
    assert.deepEqual(res.removed, [stickA]);
    w = (await state(page)).world;
    items = invItems(w);
    assert.equal(items.find((i) => i.uid === hoodieA).contents.length, 0);
    assert.ok(!items.some((i) => i.uid === stickA));
    assert.ok(items.some((i) => i.uid === stickB));
    // Now the container has no contents, so consuming hoodieA succeeds only for that instance.
    res = await page.evaluate((uid) => window.__neoPort.debugRemoveByDefId('78.7', { uid }), hoodieA);
    assert.deepEqual(res.removed, [hoodieA]);
    w = (await state(page)).world;
    items = invItems(w);
    assert.ok(!items.some((i) => i.uid === hoodieA));
    assert.ok(items.some((i) => i.uid === hoodieB));

    // 8. invalid uid consume fails without changes.
    res = await page.evaluate(() => window.__neoPort.debugConsumeInstance(123456));
    assert.equal(res.ok, false);
    assert.equal(res.failure.reason, 'missing-item');
    assert.equal(pageErrors.length, 0, pageErrors.join('\n'));
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
});

test('player-scope removal rejects when the matching carried container holds contents and leaves ground copy untouched', async () => {
    const { page, pageErrors } = await newPage(env);
    let w = (await openWorld(page, { randomQueue: GROUND_Q })).world;
    const hexKey = `${w.player.hex.x},${w.player.hex.y}`;

    // Build a carried container-with-contents: spawn hoodie + stick on ground,
    // nest stick into hoodie, drop the opening gown 78.4 to ground, equip hoodie.
    const spawned = await page.evaluate(() => ({
        hoodie: window.__neoPort.debugSpawnGroundItem('78.7', 1),
        stick: window.__neoPort.debugSpawnGroundItem('1.0', 1),
    }));
    const hoodie = spawned.hoodie.placed[0];
    const stick = spawned.stick.placed[0];
    let move = await page.evaluate(([s, h]) => window.__neoPort.debugMoveItemToContainer(s, h, { auto: true }), [stick, hoodie]);
    assert.equal(move.ok, true, JSON.stringify(move));
    w = (await state(page)).world;
    const gown = w.inventory.items.find((i) => i.defId === '78.4');
    assert.ok(gown);
    move = await page.evaluate((uid) => window.__neoPort.debugMoveItemToGround(uid), gown.uid);
    assert.equal(move.ok, true, JSON.stringify(move));
    move = await page.evaluate((uid) => window.__neoPort.debugMoveItemToSlot(uid, 11), hoodie);
    assert.equal(move.ok, true, JSON.stringify(move));
    // Ground copy with the same defId: must remain untouched when the carried
    // instance is rejected, even with count >= 2.
    const groundHoodie = (await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('78.7', 1))).placed[0];
    assert.ok(groundHoodie > 0);
    w = (await state(page)).world;
    assert.equal(w.inventory.items.find((i) => i.uid === hoodie).location.kind, 'slot');
    assert.deepEqual(w.inventory.items.find((i) => i.uid === hoodie).contents, [stick]);

    let res = await page.evaluate(() => window.__neoPort.debugRemoveByDefId('78.7', { scope: 'player', count: 2 }));
    assert.deepEqual(res.removed, []);
    assert.equal(res.blocked.reason, 'contents-unsupported');
    res = await page.evaluate((hexKey) => window.__neoPort.debugRemoveByDefId('78.7', { scope: 'ground', hexKey, count: 2 }), hexKey);
    // Ground candidate is the plain hoodieB? Ground copy is plain and is consumed,
    // while the nested stick inside carried hoodie stays intact.
    assert.deepEqual(res.removed, [groundHoodie]);
    w = (await state(page)).world;
    assert.ok(w.inventory.items.some((i) => i.uid === hoodie && i.contents.includes(stick)));
    assert.equal(w.inventory.items.find((i) => i.uid === stick).location.containerUid, hoodie);
    assert.ok(!w.inventory.items.some((i) => i.uid === groundHoodie));
    assert.equal(pageErrors.length, 0, pageErrors.join('\n'));
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
});

test('encounter caller (bRemoveUsed) records failed removal and never falls back to another instance', async () => {
    const { page, pageErrors } = await newPage(env);
    let w = (await openWorld(page, { randomQueue: GROUND_Q })).world;
    const spawned = await page.evaluate(() => ({
        hoodieA: window.__neoPort.debugSpawnGroundItem('78.7', 1),
        hoodieB: window.__neoPort.debugSpawnGroundItem('78.7', 1),
        stick: window.__neoPort.debugSpawnGroundItem('1.0', 1),
    }));
    const hoodieA = spawned.hoodieA.placed[0];
    const hoodieB = spawned.hoodieB.placed[0];
    const stick = spawned.stick.placed[0];
    const mv = await page.evaluate(([s, h]) => window.__neoPort.debugMoveItemToContainer(s, h, { auto: true }), [stick, hoodieA]);
    assert.equal(mv.ok, true);

    // Encounter 1950 has bRemoveUsed = 1. Pass a container holding contents as the selected response item.
    await page.evaluate(([id, uid]) => window.__neoPort.debugEnterEncounter(id, [{ id: '78.7', count: 1, uid }]), [1950, hoodieA]);
    w = (await state(page)).world;
    assert.equal(w.state.currentEvent, 1950);
    const visit1 = w.state.visits[w.state.visits.length - 1];
    assert.equal(visit1.removedItems.length, 0);
    assert.equal(visit1.failedRemovals.length, 1);
    assert.equal(visit1.failedRemovals[0].reason, 'contents-unsupported');
    assert.ok(w.inventory.items.some((i) => i.uid === hoodieA && i.contents.includes(stick)));
    assert.ok(w.inventory.items.some((i) => i.uid === hoodieB));

    // Stale uid for bRemoveUsed must not fall back to hoodieB either.
    await page.evaluate(([id, uid]) => window.__neoPort.debugEnterEncounter(id, [{ id: '78.7', count: 1, uid }]), [1950, 888888]);
    w = (await state(page)).world;
    const visit2 = w.state.visits[w.state.visits.length - 1];
    assert.equal(visit2.removedItems.length, 0);
    assert.equal(visit2.failedRemovals[0].reason, 'missing-item');
    assert.ok(w.inventory.items.some((i) => i.uid === hoodieB));
    assert.ok(w.inventory.items.some((i) => i.uid === hoodieA && i.contents.includes(stick)));
    assert.equal(pageErrors.length, 0, pageErrors.join(' '));
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
});
