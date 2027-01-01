import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page, seed = 2026) {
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

const carriedSlots = (inv) => Object.fromEntries(Object.entries(inv.slots)
    .filter(([slot]) => !['200', '208', '209'].includes(slot)));

const highRolls = (n = 400) => Array.from({ length: n }, () => 0.9);

async function spawnAdjacent(page, w, templateId, conditions, patch = {}) {
    const tile = w.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile);
    const c = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [templateId, tile.col, tile.row]);
    assert.ok(c);
    await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p),
        [c.id, { conditions, asleep: false, ...patch }]);
    return { tile, creature: c };
}

test('natural player click contact creates battle with random player leader and instantiated AI equipment, then save/load keeps them', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page, 2026);
        await page.evaluate(() => {
            for (const id of [25, 143, 151, 137, 147]) window.__neoPort.debugWorldAddCondition(id);
        });
        const { tile, creature } = await spawnAdjacent(page, w0, 1,
            [25, 151, 498, 137, 143, 147, 506], { faction: 1 });
        const before = (await state(page)).world;
        assert.ok(Number.isFinite(before.playerLeader));
        assert.ok(before.playerLeader >= 0 && before.playerLeader <= 1);
        assert.equal(before.creatures.find((c) => c.id === creature.id).equipment, null);
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        const w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: tile.col, y: tile.row });
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.blocked.creatureId, creature.id);
        assert.ok(w.battle);
        assert.equal(w.battle.orderVerified, true);
        const playerActor = w.battle.combatants.find((a) => a.id === 'player');
        const aiActor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.ok(playerActor && aiActor);
        assert.equal(playerActor.leader, w.playerLeader);
        assert.equal(aiActor.leader, w.creatures.find((c) => c.id === creature.id).leader);
        assert.ok(playerActor.leader != null && aiActor.leader != null);
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai.equipment);
        assert.equal(ai.equipmentUnresolved, false);
        assert.equal(ai.startingTreasureUnresolved, false);
        assert.ok(ai.equipment.attackModes.length > 0);
        const duplicate = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, new Array(32).fill(0.5)]);
        assert.equal(duplicate.record.status, 'refused');
        assert.match(duplicate.record.reason, /已实例化装备/);
        assert.ok(w.player.ap.left < before.player.ap.left);
        assert.deepEqual(w.date, before.date);
        assert.deepEqual(w.wounds, before.wounds);
        assert.equal(w.player.asleep, before.player.asleep);
        assert.deepEqual(carriedSlots(w.inventory), carriedSlots(before.inventory));

        // Exit with a supported non-lethal response, then save and reload.
        const exit = await page.evaluate((r) => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', r),
            highRolls());
        assert.equal(exit.record.status, 'committed', exit.record.reason);
        let afterExit = (await state(page)).world;
        assert.equal(afterExit.battle, null);
        assert.equal(afterExit.battleEntry, null);
        assert.equal(afterExit.blocked, null);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        const savedLeader = afterExit.playerLeader;
        const savedAi = afterExit.creatures.find((c) => c.id === creature.id);
        const savedEquipment = JSON.stringify(savedAi.equipment);
        const savedAiLeader = savedAi.leader;
        // Change live state before reloading to prove restoration from save.
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        const load = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        const loaded = (await state(page)).world;
        assert.equal(loaded.playerLeader, savedLeader);
        const loadedAi = loaded.creatures.find((c) => c.id === creature.id);
        assert.ok(loadedAi);
        assert.equal(loadedAi.leader, savedAiLeader);
        assert.equal(JSON.stringify(loadedAi.equipment), savedEquipment);
        assert.equal(loadedAi.equipmentUnresolved, false);
        assert.equal(loadedAi.startingTreasureUnresolved, false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('player leader is generated per world lifecycle instead of a fixed constant', async () => {
    const leaders = [];
    for (const seed of [1, 777]) {
        const { page, context } = await newPage(env);
        try {
            const w = await openWorld(page, seed);
            leaders.push(w.playerLeader);
            assert.ok(Number.isFinite(w.playerLeader) && w.playerLeader >= 0 && w.playerLeader <= 1);
        } finally { await context.close(); }
    }
    assert.notEqual(leaders[0], leaders[1]);
});

test('exclusive creature encounter rejects contact atomically and rolls back movement without battle or equipment', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page, 2026);
        await page.evaluate(() => {
            window.__neoPort.debugWorldAddCondition(18);
            window.__neoPort.debugWorldAddCondition(461);
        });
        const { tile, creature } = await spawnAdjacent(page, w0, 9, [25]);
        const before = (await state(page)).world;
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        const w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'unsupported-contact');
        assert.match(w.lastMove.message, /专属遭遇 #1189/);
        assert.match(w.lastMove.message, /完整回滚/);
        assert.deepEqual(w.player.hex, before.player.hex);
        assert.deepEqual(w.player.ap, before.player.ap);
        assert.deepEqual(w.date, before.date);
        assert.equal(w.turns, before.turns);
        assert.equal(w.blocked, null);
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.deepEqual(w.pendingEncounters, []);
        assert.deepEqual(w.creatures, before.creatures);
        assert.deepEqual(carriedSlots(w.inventory), carriedSlots(before.inventory));
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.equal(ai.equipment, null);
        assert.equal(ai.equipmentUnresolved, true);
        assert.equal(ai.startingTreasureUnresolved, true);
        assert.match(w.messages[w.messages.length - 1].text, /完整回滚/);
        const other = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === tile.col && t.row === tile.row));
        assert.ok(other, 'another passable neighbor remains available');
        await page.mouse.click(other.screenX + 50, other.screenY + 38);
        const moved = (await state(page)).world;
        assert.equal(moved.lastMove.result, 'moved');
        assert.deepEqual(moved.player.hex, { x: other.col, y: other.row });
        assert.equal(moved.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('unsupported AI equipment template rejects natural contact, restores unresolved flags and leaves map playable', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page, 2026);
        const { tile, creature } = await spawnAdjacent(page, w0, 3, [25]);
        const before = (await state(page)).world;
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        const w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'unsupported-contact');
        assert.match(w.lastMove.message, /AI 初始 treasure、装备与 EquipBestWeapon 未能实例化/);
        assert.match(w.lastMove.message, /模板 3/);
        assert.match(w.lastMove.message, /完整回滚/);
        assert.deepEqual(w.player.hex, before.player.hex);
        assert.deepEqual(w.player.ap, before.player.ap);
        assert.deepEqual(w.date, before.date);
        assert.equal(w.turns, before.turns);
        assert.equal(w.blocked, null);
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.deepEqual(w.pendingEncounters, []);
        assert.deepEqual(w.creatures, before.creatures);
        assert.deepEqual(carriedSlots(w.inventory), carriedSlots(before.inventory));
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai);
        assert.equal(ai.equipment, null);
        assert.equal(ai.equipmentUnresolved, true);
        assert.equal(ai.startingTreasureUnresolved, true);
        assert.match(w.messages[w.messages.length - 1].text, /完整回滚/);
        const other = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === tile.col && t.row === tile.row));
        assert.ok(other, 'another passable neighbor remains available');
        await page.mouse.click(other.screenX + 50, other.screenY + 38);
        const moved = (await state(page)).world;
        assert.equal(moved.lastMove.result, 'moved');
        assert.deepEqual(moved.player.hex, { x: other.col, y: other.row });
        assert.equal(moved.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('impassable adjacent hex rejects movement without contact, battle or time changes', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page, 2026);
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const byPos = new Map(audit.tiles.map((t) => [`${t.col},${t.row}`, t]));
        const neighbors = (x, y) => y % 2 === 1
            ? [[x, y - 2], [x + 1, y - 1], [x + 1, y + 1], [x, y + 2], [x, y + 1], [x, y - 1]]
            : [[x, y - 2], [x, y + 2]];
        let spot = null;
        let blockedPos = null;
        for (const tile of audit.tiles) {
            if (!tile.passable || tile.barterTile) continue;
            const imp = neighbors(tile.col, tile.row).find(([x, y]) => {
                const t = byPos.get(`${x},${y}`);
                return t && !t.passable;
            });
            if (imp) { spot = tile; blockedPos = imp; break; }
        }
        assert.ok(spot && blockedPos, 'found a passable tile adjacent to an impassable tile');
        assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y),
            [spot.col, spot.row]), true);
        let w = (await state(page)).world;
        assert.deepEqual(w.player.hex, { x: spot.col, y: spot.row });
        const blockedTile = w.ring1.find((t) => t.col === blockedPos[0] && t.row === blockedPos[1]);
        assert.ok(blockedTile && !blockedTile.passable, 'reached a tile adjacent to impassable');
        const before = (await state(page)).world;
        await page.mouse.click(blockedTile.screenX + 50, blockedTile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'impassable');
        assert.deepEqual(w.player.hex, before.player.hex);
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(w.date, before.date);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI active contact moving onto the player hex creates a real battle through endTurn encounter check', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page, 2026);
        const { tile, creature } = await spawnAdjacent(page, w0, 1, [25, 464], {
            home: { ...w0.player.hex }, sleepDebt: 200, movesLeft: 3, detectionLevel: -999,
        });
        await page.evaluate(() => {
            let v = 2026 >>> 0;
            Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
        });
        const step = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        const w = (await state(page)).world;
        assert.equal(step.blocked.kind, 'combat');
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.blocked.creatureId, creature.id);
        assert.ok(w.battle);
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.ok(ai);
        assert.deepEqual([ai.col, ai.row], [w.player.hex.x, w.player.hex.y]);
        assert.ok(ai.equipment);
        assert.equal(ai.equipmentUnresolved, false);
        const playerActor = w.battle.combatants.find((a) => a.id === 'player');
        assert.equal(playerActor.leader, w.playerLeader);
        assert.equal(w.battle.orderVerified, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
