import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { clickWorldButton } from './r3-helpers.mjs';
import { worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const SKILLS = ['91.3', '91.8', '91.9', '91.5'];
const START = [
    { defId: '78.4', slot: 11, uid: 1, condition: 19 },
    { defId: '88.0', slot: 23, uid: 2, condition: 136 },
    { defId: '89.0', slot: 5, uid: 3, condition: 681 },
];

async function openWorldWithSkills(page, seed) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    for (const id of SKILLS) {
        const s = await state(page);
        const it = s.newGame.boxes.availSkills.items.find((i) => i.id === id);
        assert.ok(it, `newgame skill ${id} available`);
        await click(it.x + it.width / 2, it.y + it.height / 2);
    }
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, seed);
        }
    }
    return (await state(page)).world;
}

function assertStartItems(audit, label) {
    assert.equal(audit.source, 'DM.StartGame', label);
    assert.equal(audit.ok, true, `${label}: ${audit.reason}`);
    assert.deepEqual(audit.definitions.map((d) => [d.defId, d.slot, d.exists, d.durability, d.resolution]), [
        ['78.4', 11, true, 1, 'known'], ['88.0', 23, true, 1, 'known'], ['89.0', 5, true, 1, 'known'],
    ], label);
    assert.deepEqual(audit.items.map((i) => [i.defId, i.slot, i.uid, i.durability, i.parentUid, i.componentOf, i.resolution]), [
        ['78.4', 11, 1, 1, null, null, 'known'],
        ['88.0', 23, 2, 1, null, null, 'known'],
        ['89.0', 5, 3, 1, null, null, 'known'],
    ], label);
    for (const item of audit.items) {
        assert.equal(item.source, 'DM.StartGame');
        assert.deepEqual(item.contents, []);
        assert.deepEqual(item.components, []);
        assert.deepEqual(item.issues, []);
    }
    assert.deepEqual(audit.issues, []);
    assert.equal(new Set(audit.items.map((i) => i.uid)).size, 3);
}

function coreWorld(w) {
    return {
        inventory: w.inventory, date: w.date, conditions: w.conditions, creatures: w.creatures,
        player: w.player, playerFactionRep: w.playerFactionRep, blocked: w.blocked,
        pendingEncounters: w.pendingEncounters, turns: w.turns, current: w.current,
    };
}

test('stage 51 natural new game starting equipment: real ItemInstances, 6 RNG draws, save/load/refresh restore and audit', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldWithSkills(page, 2026);
        assert.deepEqual(w.inventory.items.filter((i) => i.location.kind === 'slot' && (i.location.slotIndex ?? 0) < 100)
            .map((i) => [i.defId, i.uid, i.location.slotIndex, i.durability]).sort((a, b) => a[1] - b[1]), [
            ['78.4', 1, 11, 1], ['88.0', 2, 23, 1], ['89.0', 3, 5, 1],
        ], 'natural new game carried slots contain only DM.StartGame items');
        for (const item of START) {
            assert.ok(w.state.activeConditionIds.includes(item.condition), `equip condition ${item.condition}`);
            assert.ok(w.inventory.items.some((i) => i.uid === item.uid && i.defId === item.defId &&
                i.location.kind === 'slot' && i.location.slotIndex === item.slot));
        }
        const audit = await page.evaluate(() => window.__neoPort.debugStartingEquipmentAudit());
        assertStartItems(audit, 'new game');
        assert.equal(audit.rollsConsumed, 6, 'DM.StartGame GetItem component + contents rolls recorded');

        const checkpoint = worldCheckpoint(w);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const loaded = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), checkpoint, 'load restores exact natural start equipment and conditions');
        assertStartItems(await page.evaluate(() => window.__neoPort.debugStartingEquipmentAudit()), 'after load');
        const loadedAgain = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadedAgain.record.status, 'committed', loadedAgain.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), checkpoint, 'repeated load is idempotent');
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), raw);

        await page.reload();
        w = await openWorldWithSkills(page, 2026);
        const loadedAfterRefresh = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadedAfterRefresh.record.status, 'committed', loadedAfterRefresh.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), checkpoint, 'page refresh + load restores exact natural start equipment');
        assertStartItems(await page.evaluate(() => window.__neoPort.debugStartingEquipmentAudit()), 'after refresh/load');

        const txFault = await page.evaluate(() => window.__neoPort.debugStartingEquipmentTransactionForTest({
            fault: 'apply-throw', rolls: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
        }));
        assert.equal(txFault.result.ok, false);
        assert.equal(txFault.result.rolledBack, true);
        assert.equal(txFault.result.rollsConsumed, 2);
        assert.deepEqual(txFault.inventory.items, []);
        assert.deepEqual(txFault.inventory.unplaced, []);
        assert.deepEqual(txFault.conditions, []);
        const txOk = await page.evaluate(() => window.__neoPort.debugStartingEquipmentTransactionForTest({
            rolls: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
        }));
        assert.equal(txOk.result.ok, true, txOk.result.reason);
        assert.equal(txOk.result.rollsConsumed, 6);
        assert.equal(txOk.rollsRemaining, 0);
        assert.deepEqual(txOk.inventory.items.map((i) => [i.defId, i.uid, i.slotIndex]), [
            ['78.4', 1, 11], ['88.0', 2, 23], ['89.0', 3, 5],
        ]);
        assert.deepEqual(txOk.conditions, [[19, 1], [136, 1], [681, 1]]);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 51 natural dogman equipment instantiates without debug gear and unsupported template 3 blocks atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldWithSkills(page, 2026);
        const tiles = w.ring1.filter((t) => t.passable && !t.barterTile);
        assert.ok(tiles.length >= 2, 'two passable adjacent tiles for template 3 and dogman');
        const unsupported = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(3, t.col, t.row, []), [tiles[0]]);
        assert.ok(unsupported);
        const before = structuredClone(coreWorld((await state(page)).world));
        const refused = await page.evaluate(([id]) => window.__neoPort.debugCombatTransactionAIEquipment(id, []), [unsupported.id]);
        assert.equal(refused.record.status, 'refused');
        assert.equal(refused.record.applied, false);
        assert.equal(refused.record.rngDraws, 0);
        assert.equal(refused.equipment, null);
        assert.match(refused.record.reason, /模板 3|template/i);
        const afterRefusal = (await state(page)).world;
        assert.deepEqual(coreWorld(afterRefusal), before, 'unsupported template transaction leaves world unchanged');
        const unsupportedSnap = afterRefusal.creatures.find((c) => c.id === unsupported.id);
        assert.equal(unsupportedSnap.equipment, null);
        assert.equal(unsupportedSnap.equipmentUnresolved, true);
        assert.equal(unsupportedSnap.startingTreasureUnresolved, true);

        const dogTile = tiles.find((t) => !(t.col === tiles[0].col && t.row === tiles[0].row));
        const dogman = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [dogTile]);
        assert.ok(dogman);
        const mapping = await page.evaluate(([id]) => window.__neoPort.debugCreatureEquipment(id), [dogman.id]);
        assert.equal(mapping.templateId, 1);
        assert.equal(mapping.treasureIdResolved, 3);
        assert.equal(mapping.itemsCreated, 0);
        assert.equal(mapping.rollsConsumed, 0);
        await page.mouse.click(dogTile.screenX + 50, dogTile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().world?.buttons?.encounter?.visible === true);
        await clickWorldButton(page, 'encounter');
        await page.waitForFunction(() => window.__neoPort.getState().world?.battlePanel?.open === true);
        w = (await state(page)).world;
        const aiEq = await page.evaluate(([id]) => window.__neoPort.debugCreatureEquipmentState(id), [dogman.id]);
        assert.ok(aiEq);
        assert.equal(aiEq.templateId, 1);
        assert.equal(aiEq.treasureId, 3);
        assert.equal(aiEq.inventory.items.length, 0, 'template 1 treasure 3 generates no equipment items');
        assert.equal(aiEq.inventory.unplaced.length, 0);
        assert.equal(aiEq.attackModes.length, 1);
        assert.equal(aiEq.attackModes[0].modeId, 7);
        assert.equal(aiEq.attackModes[0].source, 'base');
        assert.equal(aiEq.attackModes[0].itemUid, null);
        assert.equal(aiEq.equippedAttackMode.modeId, 7);
        assert.equal(aiEq.equippedAttackMode.itemUid, null);
        assert.equal(aiEq.equipBestWeapon.earlyReturn, true);
        const dogSnap = w.creatures.find((c) => c.id === dogman.id);
        assert.equal(dogSnap.equipmentUnresolved, false);
        assert.equal(dogSnap.startingTreasureUnresolved, false);
        const carried = w.inventory.items.filter((i) => i.location.kind === 'slot' && (i.location.slotIndex ?? 0) < 100);
        assert.equal(carried.length, 3, 'player natural start items unchanged by AI natural equipment');
        assert.deepEqual(carried.map((i) => [i.defId, i.uid, i.location.slotIndex]).sort((a, b) => a[1] - b[1]), [
            ['78.4', 1, 11], ['88.0', 2, 23], ['89.0', 3, 5],
        ]);
        const playerUids = new Set(w.inventory.items.map((i) => i.uid));
        assert.ok(aiEq.inventory.items.every((i) => !playerUids.has(i.uid)));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
