import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
    launch, newPage, state, stateFields, query, queryWithSync, compareStateFields,
    waitForStateFields, waitPhase,
} from '../helpers.mjs';
import { openWorldSeeded } from '../r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const lcgSequence = (trial, length = 16) => {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
};

test('V2-03 read-only queries match full state fields and keep 100 reads side-effect free', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const full = await state(page);
        const fields = await stateFields(page, [
            'phase', 'world.turns', 'world.date', 'world.player.hex', 'world.player.ap.left',
            'world.state.activeConditionIds', 'world.inventory.items.length', 'world.messages.length',
            'world.buttons.wait',
        ]);
        assert.equal(fields['world.turns'], full.world.turns);
        assert.deepEqual(fields['world.date'], full.world.date);
        assert.deepEqual(fields['world.player.hex'], full.world.player.hex);
        assert.deepEqual(fields['world.buttons.wait'], full.world.buttons.wait);

        const summary = await query(page, 'worldSummary');
        assert.equal(summary.phase, 'world');
        assert.equal(summary.turns, full.world.turns);
        assert.deepEqual(summary.date, full.world.date);
        assert.deepEqual(summary.hex, full.world.player.hex);
        assert.equal(summary.ap.left, full.world.player.ap.left);
        assert.deepEqual(summary.conditions, full.world.state.activeConditionIds);
        assert.equal(summary.messages.length, full.world.messages.length);
        assert.equal(summary.battlePanelOpen, full.world.battlePanel.open);

        const buttons = await query(page, 'buttons');
        assert.deepEqual(buttons.wait, full.world.buttons.wait);
        const inventory = await query(page, 'inventory');
        assert.equal(inventory.items, full.world.inventory.items.length);
        assert.equal(typeof inventory.money, 'number');
        assert.equal(inventory.money, 0);
        const nonEmptyGroundKeys = Object.keys(full.world.inventory.ground ?? {})
            .filter((k) => (full.world.inventory.ground[k]?.items ?? []).length > 0);
        for (const key of nonEmptyGroundKeys) assert.ok(inventory.groundKeys.includes(key));
        const groundItemCount = Object.values(full.world.inventory.ground ?? {})
            .reduce((sum, g) => sum + (g.items?.length ?? 0), 0);
        assert.equal(inventory.groundItems, groundItemCount);
        const tx = await query(page, 'transaction');
        assert.equal(tx.turns, full.world.turns);
        assert.deepEqual(tx.date, full.world.date);
        assert.equal(tx.battle, !!full.world.battle);
        assert.equal(tx.battlePanelOpen, full.world.battlePanel.open);
        assert.equal(tx.gameOverActive, false);

        const compared = await compareStateFields(page, {
            phase: 'world', 'world.turns': full.world.turns,
            'world.player.hex': full.world.player.hex,
            'world.state.activeConditionIds': full.world.state.activeConditionIds,
        });
        assert.deepEqual(compared.mismatches, []);
        const mismatch = await compareStateFields(page, { 'world.turns': -999, 'world.date.year': -1 });
        assert.equal(mismatch.ok, false);
        assert.deepEqual(mismatch.mismatches.map((m) => m.path), ['world.turns', 'world.date.year']);
        assert.equal(mismatch.mismatches[0].actual, full.world.turns);

        const before = await page.evaluate(() => {
            const s = window.__neoPort.getState();
            return {
                rng: window.__seedCalls ?? null, phase: s.phase, turns: s.world?.turns,
                date: s.world?.date, inventory: JSON.stringify(s.world?.inventory?.items),
                messages: s.world?.messages?.length, pending: s.world?.pendingEncounters,
                encounter: s.encounter?.encounterId ?? null,
                transactions: window.__neoPort.debugCombatTransactions().length,
                creatures: JSON.stringify(s.world?.creatures?.map((c) => [c.id, c.col, c.row])),
            };
        });
        const selectors = ['phase', 'buttons', 'battlePanel', 'worldSummary', 'transaction', 'inventory', 'panel', 'encounter', 'menu', 'newGame', 'flags'];
        for (let i = 0; i < 100; i++) {
            const value = await query(page, selectors[i % selectors.length]);
            assert.notEqual(value, undefined);
        }
        const after = await page.evaluate(() => {
            const s = window.__neoPort.getState();
            return {
                rng: window.__seedCalls ?? null, phase: s.phase, turns: s.world?.turns,
                date: s.world?.date, inventory: JSON.stringify(s.world?.inventory?.items),
                messages: s.world?.messages?.length, pending: s.world?.pendingEncounters,
                encounter: s.encounter?.encounterId ?? null,
                transactions: window.__neoPort.debugCombatTransactions().length,
                creatures: JSON.stringify(s.world?.creatures?.map((c) => [c.id, c.col, c.row])),
            };
        });
        assert.deepEqual(after, before, '100 read-only queries must not mutate RNG, transactions, turns, messages, inventory, encounters or creatures');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('V2-04 button cross-frame and merged field read use real click plus state wait', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const before = await state(page);
        const waitButton = before.world.buttons.wait;
        assert.ok(waitButton?.visible, 'wait button visible');
        await page.mouse.click(waitButton.x + waitButton.width / 2, waitButton.y + waitButton.height / 2);
        const waited = await waitForStateFields(page, { 'world.turns': before.world.turns + 1 }, 12000);
        assert.equal(waited.ok, true, `turn did not advance: ${JSON.stringify(waited.mismatches)}`);
        const tx = await queryWithSync(page, 'transaction');
        assert.ok(tx.turns >= before.world.turns + 1);
        assert.ok(tx.date && typeof tx.date.hour === 'number');
        const full = await state(page);
        const compared = await compareStateFields(page, {
            'world.turns': full.world.turns, 'world.date': full.world.date,
            'world.player.hex': full.world.player.hex,
        });
        assert.deepEqual(compared.mismatches, []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('V2-03 encounter switch keeps query/sync separation', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await page.goto(env.baseUrl);
        await waitPhase(page, 'menu');
        await page.evaluate(() => window.__neoPort.clickButton('play'));
        await waitPhase(page, 'newgame');
        const click = async (x, y) => page.mouse.click(x, y);
        let s = await state(page);
        let b = s.newGame.buttons.confirm;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        s = await state(page);
        if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
        await waitPhase(page, 'encounter');
        s = await state(page);
        const beforeQuery = await query(page, 'encounter');
        const beforePhase = await query(page, 'phase');
        assert.equal(beforeQuery.encounterId, s.encounter.encounterId);
        assert.equal(beforePhase.phase, 'encounter');
        for (let i = 0; i < 20; i++) assert.equal((await query(page, 'encounter')).encounterId, s.encounter.encounterId);
        const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
        assert.ok(skill);
        await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
        const synced = await queryWithSync(page, 'encounter');
        const full = await state(page);
        assert.equal(synced.encounterId, full.encounter.encounterId);
        const compared = await compareStateFields(page, {
            'encounter.encounterId': full.encounter.encounterId,
            'encounter.button.on': full.encounter.button.on,
        });
        assert.deepEqual(compared.mismatches, []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('V2-03 death frame does not open GameOver from a read-only query until explicit sync', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const sameTick = await page.evaluate((r) => {
            const res = window.__neoPort.debugCombatTransactionPlayerDeath(r);
            return { status: res.record.status, reason: res.record.reason, phase: window.__neoPort.debugQuery('phase') };
        }, lcgSequence(304));
        assert.equal(sameTick.status, 'committed', sameTick.reason);
        assert.equal(sameTick.phase.phase, 'world', 'read-only query in the death task must not open GameOver itself');
        assert.equal(sameTick.phase.gameOverActive, true);
        const synced = await page.evaluate(() => window.__neoPort.debugSyncUi());
        assert.equal(synced.phase, 'gameover');
        const phaseAfterSync = await query(page, 'phase');
        assert.equal(phaseAfterSync.phase, 'gameover');
        const compared = await compareStateFields(page, { phase: 'gameover' });
        assert.deepEqual(compared.mismatches, []);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
