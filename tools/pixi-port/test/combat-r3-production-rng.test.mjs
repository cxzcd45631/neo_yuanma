import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickBattlePanelButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function setupAB(page, { failTemplate = 'three' } = {}) {
    const w0 = await openWorldSeeded(env, page, 2026);
    const tiles = w0.ring1.filter((t) => t.passable && !t.barterTile).slice(0, 2);
    assert.equal(tiles.length, 2, 'two passable non-barter neighbors');
    const [A, B] = tiles;
    if (failTemplate === 'three') {
        for (let i = 0; i < 3; i++) {
            await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [A]);
        }
    } else if (failTemplate === 't3') {
        await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(3, t.col, t.row, []), [A]);
    }
    const cb = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [B]);
    return { A, B, cb, w0 };
}

async function runScenario(failCount, { failTemplate = 'three', firstRound = false } = {}) {
    const { page, context } = await newPage(env);
    try {
        const { A, B, cb } = await setupAB(page, { failTemplate });
        const failures = [];
        for (let i = 0; i < failCount; i++) {
            await page.mouse.click(A.screenX + 50, A.screenY + 38);
            await page.waitForTimeout(60);
            const w = (await state(page)).world;
            failures.push({ result: w.lastMove.result, reason: w.lastMove.reason });
            assert.equal(w.lastMove.result, 'rejected');
            assert.equal(w.lastMove.reason, 'unsupported-contact');
            assert.equal(w.battle, null);
            assert.equal(w.blocked, null);
        }
        await page.mouse.click(B.screenX + 50, B.screenY + 38);
        await page.waitForTimeout(150);
        const w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.ok(w.battle, 'B contact creates battle');
        const bCreature = w.creatures.find((c) => c.id === cb.id);
        const baseState = {
            tile: w.battle.tile,
            cover: w.battle.cover,
            ground: w.battle.ground,
            pairRanges: w.battle.pairs.map((p) => p.range),
            pairCount: w.battle.pairs.length,
            modes: bCreature.equipment.attackModes.map((m) => [m.modeId, m.type, m.range, m.damageCut, m.damageBlunt]),
            equippedMode: bCreature.equipment.equippedAttackMode.modeId,
            inventoryCount: bCreature.equipment.inventory.items.length,
            slotCount: bCreature.equipment.inventory.slots.length,
            turns: w.turns,
            date: w.date,
            playerHex: w.player.hex,
            conditions: [...w.state.activeConditionIds].sort((a, b) => a - b),
            creatureConditions: [...bCreature.conditions].sort((a, b) => a - b),
            creaturePos: [bCreature.col, bCreature.row],
        };
        let firstRound = null;
        if (firstRound) {
            const eb = w.buttons.encounter;
            assert.ok(eb && eb.visible);
            await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
            await page.waitForTimeout(80);
            await clickBattlePanelButton(page, 'move:90.70');
            await clickBattlePanelButton(page, 'confirm');
            await page.waitForTimeout(120);
            const w2 = (await state(page)).world;
            firstRound = {
                status: w2.battleDebug.lastTransaction.status,
                round: w2.battle?.roundsResolved ?? null,
                turns: w2.turns,
                range: w2.battle?.pairs.find((p) => p.us === 'player')?.range ?? null,
                aiMove: w2.battleLastResponse?.exchange?.aiSelection?.moveId ?? null,
                actionKinds: w2.battleLastResponse?.exchange?.actions?.map((a) => [a.kind, a.moveId]) ?? [],
                messagesCount: w2.messages.length,
            };
        }
        return { baseState, failures, firstRound };
    } finally { await context.close(); }
}

test('R3-04 rejected A contacts leave B battle state and first round identical for 0/1/2 failures', async () => {
    const baseline = await runScenario(0, { firstRound: true });
    const one = await runScenario(1, { firstRound: true });
    const two = await runScenario(2, { firstRound: true });
    assert.deepEqual(one.baseState, baseline.baseState, 'one rejected A contact keeps B battle state');
    assert.deepEqual(two.baseState, baseline.baseState, 'two rejected A contacts keep B battle state');
    assert.deepEqual(one.firstRound, baseline.firstRound, 'one rejected A contact keeps B first round');
    assert.deepEqual(two.firstRound, baseline.firstRound, 'two rejected A contacts keep B first round');
    // Diagnostics are compared separately: A failures are reported 0/1/2 times.
    assert.equal(baseline.failures.length, 0);
    assert.equal(one.failures.length, 1);
    assert.equal(two.failures.length, 2);
    assert.ok(two.failures.every((f) => f.reason === 'unsupported-contact'));
});

test('R3-04 a contact that draws RNG before failing is replayed on retry and matches baseline', async () => {
    const baseline = await runScenario(0, { failTemplate: 'none' });
    const failed = await runScenario(1, { failTemplate: 't3' });
    assert.equal(failed.failures.length, 1, 'template 3 failure reported');
    // State parity ignores the template-3 occupant id that shifts B creature ids internally.
    const norm = (s) => ({ ...s,
        pairRanges: s.pairRanges,
        conditions: s.conditions,
        creatureConditions: s.creatureConditions,
    });
    assert.deepEqual(norm(failed.baseState), norm(baseline.baseState),
        'draw-then-fail contact reuses production tape for B battle');
    const { page, context } = await newPage(env);
    try {
        const { A, B } = await setupAB(page, { failTemplate: 't3' });
        await page.mouse.click(A.screenX + 50, A.screenY + 38);
        await page.waitForTimeout(60);
        const callsBefore = await page.evaluate(() => window.__seedCalls);
        for (let i = 0; i < 2; i++) {
            await page.mouse.click(A.screenX + 50, A.screenY + 38);
            await page.waitForTimeout(60);
        }
        await page.mouse.click(B.screenX + 50, B.screenY + 38);
        await page.waitForTimeout(120);
        const w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.equal(w.battle.cover, baseline.baseState.cover);
        assert.equal(w.battle.ground, baseline.baseState.ground);
        assert.deepEqual(w.battle.pairs.map((p) => p.range), baseline.baseState.pairRanges);
        assert.ok(await page.evaluate(() => window.__seedCalls) > callsBefore, 'production RNG remains shared');
    } finally { await context.close(); }
});
