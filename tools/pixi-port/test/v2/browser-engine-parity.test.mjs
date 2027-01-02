import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from '../helpers.mjs';
import { openWorldSeeded } from '../r3-helpers.mjs';
import {
    createParityEngine, compactWorld, deterministicPageSeed, creatureStep,
} from '../../test-infra/v2/engine-harness.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

test('V2 engine/browser parity: opening world, inventory, date, AP, conditions and one endTurn match production Node engine', async () => {
    const seed = 2026;
    const fileLabel = 'combat-r3-default-seed-sweep.test.mjs';
    const pageIndex = 1;
    const node = await createParityEngine({ seed, fileLabel, pageIndex });
    const nodeBefore = compactWorld(node.world, node.engine);
    const nodeInventory = node.engine.inv.snapshot();

    const { page, context, pageErrors } = await newPage(env, { seed: deterministicPageSeed(fileLabel, pageIndex) });
    try {
        await openWorldSeeded(env, page, seed);
        const st = await state(page);
        assert.equal(st.phase, 'world');
        const w = st.world;
        assert.deepEqual({ x: w.player.hex.x, y: w.player.hex.y }, nodeBefore.hex);
        assert.equal(w.turns, nodeBefore.turns);
        assert.deepEqual(w.date, nodeBefore.date);
        assert.equal(w.player.ap.left, nodeBefore.movesLeft);
        assert.equal(w.texts.money, '$' + nodeBefore.money.toFixed(2));
        assert.deepEqual(w.state.activeConditionIds, nodeBefore.conditions);
        assert.equal(w.inventory.items.length, nodeBefore.inventoryItems);
        assert.deepEqual(w.inventory, nodeInventory, 'full inventory snapshot matches');
        assert.equal(w.creatures.length, 0);
        assert.equal(w.messages.length, nodeBefore.messages);
        assert.deepEqual(pageErrors, []);

        const rolls = Array(64).fill(0.5);
        const browserStep = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), rolls);
        const nodeStep = creatureStep(node, rolls);
        assert.equal(nodeStep.blocked, browserStep.blocked);
        assert.equal(nodeStep.rngCursor, browserStep.rngCursor);
        const after = (await state(page)).world;
        assert.equal(after.turns, node.world.turns);
        assert.deepEqual(after.date, node.engine.date);
        assert.equal(after.player.ap.left, node.world.movesLeft);
        assert.deepEqual(after.state.activeConditionIds, compactWorld(node.world, node.engine).conditions);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});
