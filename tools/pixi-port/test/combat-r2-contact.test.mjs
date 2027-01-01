import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorldSeeded(page, seed = 2026) {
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
                window.__seedCalls = 0;
                Math.random = () => {
                    window.__seedCalls += 1;
                    v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
                    return v / 4294967296;
                };
            }, seed);
        }
    }
    return (await state(page)).world;
}

const dateHours = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;
const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, state: w.state, inventory: w.inventory,
    creatures: w.creatures, battle: w.battle, battleEntry: w.battleEntry, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, battleLastResponse: w.battleLastResponse,
    battleRoundLog: w.battleRoundLog, wounds: w.wounds,
});

async function clickWorldButton(page, key) {
    const w = (await state(page)).world;
    const b = w.buttons[key];
    assert.ok(b, `world button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function clickBattlePanelButton(page, key) {
    const w = (await state(page)).world;
    const b = w.battlePanel.buttons.find((v) => v.key === key);
    assert.ok(b, `battle panel button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function spawnOnNeighbor(page, w, templateId, patch = {}) {
    const tile = w.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile);
    const creature = await page.evaluate(([t, id]) => window.__neoPort.debugCreatureSpawn(id, t.col, t.row, []),
        [tile, templateId]);
    assert.ok(creature);
    if (Object.keys(patch).length) {
        await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p), [creature.id, patch]);
    }
    return { tile, creature };
}

test('default wait: adjacent template 1 AI detects the player, moves onto the tile and opens an operable battle', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(page, 2026);
        const { tile, creature } = await spawnOnNeighbor(page, w0, 1);
        const before = (await state(page)).world;
        assert.equal(before.turns, 0);
        await clickWorldButton(page, 'wait');
        let w = (await state(page)).world;
        assert.equal(w.turns, before.turns + 1, 'turn advances exactly once');
        assert.equal(dateHours(w.date) - dateHours(before.date), 1, 'time advances one hour');
        assert.equal(w.blocked?.kind, 'combat');
        assert.ok(w.battle, 'AI moving onto the player hex creates a real battle');
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.deepEqual([ai.col, ai.row], [w.player.hex.x, w.player.hex.y]);
        assert.equal(ai.activity, 'following 你');
        assert.ok(ai.equipment);
        assert.equal(ai.equipmentUnresolved, false);
        assert.deepEqual(ai.conditions, [
            ...before.creatures.find((c) => c.id === creature.id).conditions,
            103, 104, 105, 63, 173, 177, 181, 861,
        ], 'EndTurn UpdateStatus adds default AI status pointers before battle creation');
        await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
        const callsBeforePanel = await page.evaluate(() => window.__seedCalls);
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.equal(await page.evaluate(() => window.__seedCalls), callsBeforePanel, 'opening panel is read-only');
        const available = w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:'))
            .map((b) => b.key);
        for (const id of ['90.70', '90.50', '90.34', '90.32']) {
            assert.ok(available.includes(`move:${id}`), `panel action ${id} remains operable after natural discovery`);
        }
        await clickBattlePanelButton(page, 'move:90.70');
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.turns, before.turns + 2);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('negative discovery: undetected and player-ignoring AI do not chase or create battle on default wait', async () => {
    for (const variant of ['undetected', 'ignores']) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const w0 = await openWorldSeeded(page, 2026);
            const { creature } = await spawnOnNeighbor(page, w0, 1);
            let w = (await state(page)).world;
            const base = w.creatures.find((c) => c.id === creature.id).conditions;
            const noTracking = base.filter((id) => id !== 493);
            const patch = variant === 'undetected'
                ? { detectionLevel: 999, movesLeft: 1, conditions: noTracking }
                : { conditions: [...noTracking, 464], movesLeft: 1 };
            await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p), [creature.id, patch]);
            const before = (await state(page)).world;
            await clickWorldButton(page, 'wait');
            w = (await state(page)).world;
            assert.equal(w.turns, before.turns + 1, variant);
            assert.equal(dateHours(w.date) - dateHours(before.date), 1, variant);
            assert.equal(w.blocked, null, variant);
            assert.equal(w.battle, null, variant);
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.ok(ai, variant);
            assert.notDeepEqual([ai.col, ai.row], [w.player.hex.x, w.player.hex.y],
                `${variant} does not chase onto the player hex`);
            assert.notEqual(ai.activity, 'following 你', variant);
            assert.equal(ai.equipment, null, variant);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('negative passability: clicking an impassable neighbor next to a hostile AI rejects without contact or time changes', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(page, 2026);
        const audit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const byPos = new Map(audit.tiles.map((t) => [`${t.col},${t.row}`, t]));
        const neighbors = (x, y) => y % 2 === 1
            ? [[x, y - 2], [x + 1, y - 1], [x + 1, y + 1], [x, y + 2], [x, y + 1], [x, y - 1]]
            : [[x, y - 2], [x, y + 2], [x - 1, y - 1], [x - 1, y + 1], [x + 1, y - 1], [x + 1, y + 1]];
        let spot = null;
        let blockedPos = null;
        let aiPos = null;
        for (const tile of audit.tiles) {
            if (!tile.passable || tile.barterTile) continue;
            const ns = neighbors(tile.col, tile.row).map(([x, y]) => byPos.get(`${x},${y}`)).filter(Boolean);
            const imp = ns.find((t) => !t.passable);
            const free = ns.find((t) => t.passable && !t.barterTile && !(t.col === tile.col && t.row === tile.row));
            if (imp && free) { spot = tile; blockedPos = imp; aiPos = free; break; }
        }
        assert.ok(spot && blockedPos && aiPos, 'found passable tile next to both impassable and free neighbors');
        assert.equal(await page.evaluate(([x, y]) => window.__neoPort.debugTeleportPlayerForTest(x, y),
            [spot.col, spot.row]), true);
        let w = (await state(page)).world;
        const ai = await page.evaluate(([x, y]) => window.__neoPort.debugCreatureSpawn(1, x, y, []),
            [aiPos.col, aiPos.row]);
        assert.ok(ai);
        w = (await state(page)).world;
        const before = checkpoint(w);
        const blockedTile = w.ring1.find((t) => t.col === blockedPos.col && t.row === blockedPos.row);
        assert.ok(blockedTile && !blockedTile.passable);
        await page.mouse.click(blockedTile.screenX + 50, blockedTile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'impassable');
        assert.deepEqual(checkpoint(w), before);
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R2-03: equipment generation followed by battle creation failure rolls back all occupants and keeps the map playable', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(page, 2026);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        for (let i = 0; i < 3; i++) {
            const c = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
            assert.ok(c);
        }
        const before = (await state(page)).world;
        assert.equal(before.creatures.length, 3);
        assert.ok(before.creatures.every((c) => c.equipment === null && c.equipmentUnresolved === true));
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        const w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'unsupported-contact');
        assert.match(w.lastMove.message, /Battle 初始化失败/);
        assert.match(w.lastMove.message, /完整回滚/);
        assert.deepEqual(checkpoint(w), checkpoint(before), 'movement, AP, scent, equipment and battle state roll back');
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.ok(w.creatures.every((c) => c.equipment === null && c.equipmentUnresolved === true));
        const other = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === tile.col && t.row === tile.row));
        assert.ok(other);
        await page.mouse.click(other.screenX + 50, other.screenY + 38);
        const moved = (await state(page)).world;
        assert.equal(moved.lastMove.result, 'moved');
        assert.deepEqual(moved.player.hex, { x: other.col, y: other.row });
        assert.equal(moved.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R2-03: AI active move into the player with unsupported equipment rolls back the whole turn and preserves RNG cursor', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(page, 2026);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        const c = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(3, t.col, t.row, []), [tile]);
        assert.ok(c);
        await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p),
            [c.id, { conditions: [25, 464], home: { ...w0.player.hex }, sleepDebt: 200, movesLeft: 3,
                detectionLevel: -999, asleep: false }]);
        const before = (await state(page)).world;
        const beforeCk = checkpoint(before);
        const step = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.equal(step.blocked, null);
        assert.equal(step.rngCursor, 0, 'failed contact restores the turn RNG snapshot');
        const w = (await state(page)).world;
        assert.deepEqual(checkpoint(w), beforeCk, 'turn, date, AP, AI position/equipment and battle roll back');
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        const ai = w.creatures.find((v) => v.id === c.id);
        assert.deepEqual([ai.col, ai.row], [c.col, c.row]);
        assert.equal(ai.equipment, null);
        assert.equal(ai.equipmentUnresolved, true);
        assert.match(w.messages[w.messages.length - 1].text, /模板 3.*完整回滚/);
        const replay = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.equal(replay.rngCursor, 0);
        const replayed = (await state(page)).world;
        assert.deepEqual(checkpoint(replayed), beforeCk, 'replaying the same rolls yields the same rolled-back state');
        assert.match(replayed.messages[replayed.messages.length - 1].text, /模板 3.*完整回滚/);
        const other = replayed.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === tile.col && t.row === tile.row));
        assert.ok(other);
        await page.mouse.click(other.screenX + 50, other.screenY + 38);
        const moved = (await state(page)).world;
        assert.equal(moved.lastMove.result, 'moved');
        assert.deepEqual(moved.player.hex, { x: other.col, y: other.row });
        assert.equal(moved.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});


test('R2-03: seeded production RNG replay yields identical equipment and battle distance draws', async () => {
    const runs = [];
    try {
        for (let i = 0; i < 2; i++) {
            const { page, context, pageErrors } = await newPage(env);
            try {
                const w0 = await openWorldSeeded(page, 2026);
                const { creature } = await spawnOnNeighbor(page, w0, 1);
                await clickWorldButton(page, 'wait');
                const w = (await state(page)).world;
                assert.ok(w.battle, `run ${i} creates battle`);
                runs.push({
                    equipment: w.creatures.find((c) => c.id === creature.id).equipment,
                    cover: w.battle.cover,
                    ground: w.battle.ground,
                    pairs: w.battle.pairs,
                    tile: w.battle.tile,
                    activity: w.creatures.find((c) => c.id === creature.id).activity,
                    playerHex: w.player.hex,
                    date: w.date,
                    turns: w.turns,
                    seedCalls: await page.evaluate(() => window.__seedCalls),
                });
                assert.deepEqual(pageErrors, []);
            } finally { await context.close(); }
        }
        assert.deepEqual(runs[1], runs[0], 'same seed reproduces equipment, cover, ground and pair range');
        assert.ok(runs[0].equipment && runs[0].equipment.attackModes.length > 0);
        assert.ok(Number.isFinite(runs[0].cover) && Number.isFinite(runs[0].ground));
        assert.ok(runs[0].pairs.every((p) => Number.isInteger(p.range)));
    } finally { /* pages closed above */ }
});
