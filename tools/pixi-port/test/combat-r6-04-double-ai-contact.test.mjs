import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton, clickBattlePanelButton } from './r3-helpers.mjs';
import { worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const stableWorld = (w) => {
    const cp = worldCheckpoint(w);
    delete cp.messages;
    delete cp.unsupported;
    return cp;
};

async function waitLastMove(page, result, timeout = 2000) {
    try {
        await page.waitForFunction((expected) => {
            const w = window.__neoPort.getState().world;
            return w?.lastMove?.result === expected;
        }, result, { timeout });
    } catch (error) {
        const st = await state(page);
        const w = st.world;
        throw new Error(`lastMove ${result} timeout; scene=${JSON.stringify({
            phase: st.phase,
            lastMove: w?.lastMove, hex: w?.player?.hex, battle: w?.battle,
            blocked: w?.blocked, battleEntry: w?.battleEntry,
            messages: w?.messages?.slice(-5),
        })}`);
    }
}

async function clickTileAndWait(page, tile, result = 'moved') {
    await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
    await waitLastMove(page, result);
    return (await state(page)).world;
}

async function runDoubleAIContactScenario(failCount) {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 42);
        const tiles = w0.ring1.filter((t) => t.passable && !t.barterTile).slice(0, 2);
        assert.equal(tiles.length, 2);
        const [A, B] = tiles;
        for (let i = 0; i < 2; i++) {
            assert.ok(await page.evaluate(([t]) =>
                window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [A]));
        }
        const cb = await page.evaluate(([t]) =>
            window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [B]);
        const before = (await state(page)).world;
        const beforeStable = stableWorld(before);
        const beforeSave = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const beforeMessages = before.messages.length;
        const callsBefore = await page.evaluate(() => window.__seedCalls);
        const failures = [];
        for (let i = 0; i < failCount; i++) {
            const w = await clickTileAndWait(page, A, 'rejected');
            assert.equal(w.lastMove.reason, 'unsupported-contact');
            assert.match(w.lastMove.message, /同格接触无法由当前正式战斗响应处理：目标格 \(20,161\) 参与者 \[ai:1, ai:2, player\]/);
            assert.match(w.lastMove.message, /阶段二十一仅支持单一 AI 与单一玩家的行动交换/);
            assert.match(w.lastMove.message, /完整回滚/);
            assert.equal(w.battle, null);
            assert.equal(w.battleEntry, null);
            assert.equal(w.blocked, null);
            assert.deepEqual(w.pendingEncounters, []);
            assert.deepEqual(w.player.hex, before.player.hex);
            assert.deepEqual(stableWorld(w), beforeStable, `failure ${i + 1} leaves world/creatures/equipment/items unchanged`);
            assert.equal(w.messages.length, beforeMessages + i + 1, 'only the rejection diagnostic is appended');
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), beforeSave);
            failures.push({ result: w.lastMove.result, reason: w.lastMove.reason });
        }
        const afterFailsCalls = await page.evaluate(() => window.__seedCalls);
        const wB = await clickTileAndWait(page, B, 'moved');
        assert.ok(wB.battle);
        assert.deepEqual(wB.battle.combatants.map((a) => a.id).sort(), [`ai:${cb.id}`, 'player']);
        assert.equal(wB.battle.pairs.length, 2);
        assert.deepEqual(wB.player.hex, { x: B.col, y: B.row });
        assert.equal(wB.blocked?.kind, 'combat');
        const base = {
            hex: wB.player.hex,
            turns: wB.turns,
            date: wB.date,
            cover: wB.battle.cover,
            ground: wB.battle.ground,
            ranges: wB.battle.pairs.map((p) => p.range),
            playerConditions: [...wB.state.activeConditionIds].sort((a, b) => a - b),
            creatures: wB.creatures.map((c) => ({
                id: c.id, col: c.col, row: c.row,
                conditions: [...c.conditions].sort((a, b) => a - b),
                modes: c.equipment?.attackModes?.map((m) => [m.modeId, m.type, m.range, m.damageCut, m.damageBlunt]) ?? null,
                equipped: c.equipment?.equippedAttackMode?.modeId ?? null,
                itemUids: c.equipment?.inventory?.items?.map((item) => item.uid) ?? null,
            })),
            playerInventory: wB.inventory,
            ground: wB.inventory.ground,
        };
        assert.ok(await page.evaluate(() => window.__seedCalls) >= callsBefore);
        const eb = wB.buttons.encounter;
        assert.ok(eb && eb.visible);
        await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
        await page.waitForFunction(() => window.__neoPort.getState().world?.battlePanel?.open === true,
            null, { timeout: 2000 });
        const wPanel = (await state(page)).world;
        const prevSeq = wPanel.battleDebug.lastTransaction?.sequence ?? 0;
        await clickBattlePanelButton(page, 'move:90.70');
        await clickBattlePanelButton(page, 'confirm');
        await page.waitForFunction((prev) => {
            const st = window.__neoPort.getState();
            return !st.world || st.phase === 'gameover' ||
                (st.world.battleDebug.lastTransaction?.sequence ?? 0) > prev;
        }, prevSeq, { timeout: 2000 });
        const wRound = (await state(page)).world;
        const round = {
            status: wRound.battleDebug.lastTransaction.status,
            turns: wRound.turns,
            rounds: wRound.battle.roundsResolved,
            range: wRound.battle.pairs.find((p) => p.us === 'player')?.range ?? null,
            aiMove: wRound.battleLastResponse?.exchange?.aiSelection?.moveId ?? null,
            actions: wRound.battleLastResponse?.exchange?.actions?.map((a) => [a.actorId, a.moveId, a.kind]) ?? [],
        };
        assert.equal(round.status, 'committed');
        assert.equal(round.turns, 1);
        assert.equal(round.rounds, 1);
        assert.deepEqual(pageErrors, []);
        return { base, round, failures, afterFailsCalls, callsBefore };
    } finally { await context.close(); }
}

test('R6-04 double-AI normal map contact rejects and rolls back; 0/1/2 failed attempts keep B battle and first round identical', async () => {
    const baseline = await runDoubleAIContactScenario(0);
    const one = await runDoubleAIContactScenario(1);
    const two = await runDoubleAIContactScenario(2);
    assert.equal(baseline.failures.length, 0);
    assert.equal(one.failures.length, 1);
    assert.equal(two.failures.length, 2);
    assert.deepEqual(one.base, baseline.base, 'one rejected contact keeps subsequent B battle identical');
    assert.deepEqual(two.base, baseline.base, 'two rejected contacts keep subsequent B battle identical');
    assert.deepEqual(one.round, baseline.round, 'one rejected contact keeps B first round identical');
    assert.deepEqual(two.round, baseline.round, 'two rejected contacts keep B first round identical');
    assert.ok(one.afterFailsCalls >= one.callsBefore);
    assert.ok(two.afterFailsCalls >= two.callsBefore);
});

test('R6-04 end turn with two AI on player tile rolls back without blocked/battle and map stays playable', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 42);
        const hex = w0.player.hex;
        for (let i = 0; i < 2; i++) {
            assert.ok(await page.evaluate(([c, r]) =>
                window.__neoPort.debugCreatureSpawn(1, c, r, []), [hex.x, hex.y]));
        }
        const before = (await state(page)).world;
        const beforeStable = stableWorld(before);
        const beforeMessages = before.messages.length;
        await clickWorldButton(page, 'wait');
        await page.waitForFunction((count) => {
            const w = window.__neoPort.getState().world;
            return w && w.messages.length > count;
        }, beforeMessages, { timeout: 2000 });
        const w = (await state(page)).world;
        assert.equal(w.battle, null, 'no unsupported three-actor battle committed');
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null, 'end turn rolls back without leaving world blocked');
        assert.deepEqual(w.player.hex, hex);
        assert.equal(w.turns, before.turns);
        assert.deepEqual(w.date, before.date);
        assert.deepEqual(stableWorld(w), beforeStable);
        assert.equal(w.messages.length, beforeMessages + 1);
        assert.match(w.messages.at(-1).text,
            /同格接触无法由当前正式战斗响应处理：目标格 \(20,163\) 参与者 \[ai:1, ai:2, player\]/);
        assert.match(w.messages.at(-1).text, /阶段二十一仅支持单一 AI 与单一玩家的行动交换/);
        assert.match(w.messages.at(-1).text, /完整回滚/);
        const other = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === hex.x && t.row === hex.y) && !w.creatures.some((c) => c.col === t.col && c.row === t.row));
        assert.ok(other, 'another legal tile remains');
        const moved = await clickTileAndWait(page, other, 'moved');
        assert.deepEqual(moved.player.hex, { x: other.col, y: other.row });
        assert.equal(moved.blocked, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R6-04 single contact works; three AI, exclusive encounter and equipment failure still reject atomically', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const w0 = await openWorldSeeded(env, page, 42);
            const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
            const c = await page.evaluate(([t]) =>
                window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
            const w = await clickTileAndWait(page, tile, 'moved');
            assert.ok(w.battle);
            assert.deepEqual(w.battle.combatants.map((a) => a.id).sort(), [`ai:${c.id}`, 'player']);
            assert.equal(w.buttons.encounter.visible, true);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    for (const [label, spawn, check] of [
        ['three-ai', { count: 3, template: 1, seed: 42, condition: null }, /unsupported-contact|同格/],
        ['exclusive', { count: 1, template: 9, seed: 2026, condition: [18, 461] }, /专属遭遇 #1189/],
        ['equipment', { count: 1, template: 3, seed: 2026, condition: null }, /AI 初始 treasure、装备与 EquipBestWeapon 未能实例化/],
    ]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const w0 = await openWorldSeeded(env, page, spawn.seed);
            if (spawn.condition != null) {
                for (const id of Array.isArray(spawn.condition) ? spawn.condition : [spawn.condition]) {
                    await page.evaluate((cid) => window.__neoPort.debugWorldAddCondition(cid), id);
                }
            }
            const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
            for (let i = 0; i < spawn.count; i++) {
                assert.ok(await page.evaluate(([tid, t]) =>
                    window.__neoPort.debugCreatureSpawn(tid, t.col, t.row, []), [spawn.template, tile]));
            }
            const before = (await state(page)).world;
            const w = await clickTileAndWait(page, tile, 'rejected');
            assert.equal(w.lastMove.reason, 'unsupported-contact', label);
            assert.match(w.lastMove.message, check, label);
            assert.equal(w.battle, null, label);
            assert.equal(w.battleEntry, null, label);
            assert.equal(w.blocked, null, label);
            assert.deepEqual(w.player.hex, before.player.hex, label);
            assert.deepEqual(w.date, before.date, label);
            assert.equal(w.turns, before.turns, label);
            assert.equal(w.messages.at(-1).text.includes('完整回滚'), true, label);
            const other = w.ring1.find((t) => t.passable && !t.barterTile &&
                !(t.col === tile.col && t.row === tile.row) &&
                !w.creatures.some((c) => c.col === t.col && c.row === t.row));
            if (other) {
                const moved = await clickTileAndWait(page, other, 'moved');
                assert.deepEqual(moved.player.hex, { x: other.col, y: other.row }, label);
                assert.equal(moved.blocked, null, label);
            }
            assert.deepEqual(pageErrors, [], label);
        } finally { await context.close(); }
    }
});
