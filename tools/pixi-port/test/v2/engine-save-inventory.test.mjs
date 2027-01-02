import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, makeLcg, installMemoryStorage } from '../../test-infra/v2/engine-harness.mjs';

const snapshot = (engine, world) => ({
    inventory: JSON.stringify(engine.inventorySnapshot()),
    date: { ...engine.date },
    turns: world.turns,
    movesLeft: world.movesLeft,
    conditions: [...engine.conditions.entries()].filter(([, n]) => n > 0).map(([id, n]) => [id, n]).sort((a, b) => a[0] - b[0]),
    wounds: JSON.stringify(engine.woundsSnapshot()),
    money: engine.money,
    creatures: JSON.stringify(world.ai.creatures.map((c) => [c.id, c.templateId, c.col, c.row, c.conditions])),
});

test('V2-06 Node engine representative: ordinary endTurn, inventory change, save and reload restore exact state', async () => {
    const ctx = await createEngine({ seed: 2026 });
    const { engine, world } = ctx;
    const beforeTurn = snapshot(engine, world);
    const rng = makeLcg(2026);
    world.endTurn(rng);
    assert.equal(world.turns, beforeTurn.turns + 1);
    assert.ok(rng.calls() > 0, 'ordinary turn consumes production RNG');
    const afterTurn = snapshot(engine, world);
    assert.notDeepEqual(afterTurn.date, beforeTurn.date, 'ordinary turn advances date');

    const save = world.runCombatTransactionSave();
    assert.equal(save.record.status, 'committed', save.record.reason);
    assert.equal(save.record.kind, 'save-game');
    const raw = globalThis.localStorage.getItem('nsSGv1');
    assert.ok(raw && raw.length > 1000, 'save writes real nsSGv1 payload');
    const saved = snapshot(engine, world);

    const created = engine.debugCreateItemForTest('27.0', 1);
    assert.equal(created.length, 1);
    const mutated = snapshot(engine, world);
    assert.notEqual(mutated.inventory, saved.inventory, 'inventory change visible before load');
    engine.debugConsumeInstance(created[0]);

    const load = world.runCombatTransactionLoad(raw);
    assert.equal(load.record.status, 'committed', load.record.reason);
    assert.equal(load.record.kind, 'load-game');
    assert.deepEqual(snapshot(engine, world), saved, 'load restores inventory/date/turns/wounds/conditions/creatures exactly');
});

test('V2-06 Node engine representative: fresh storage and fresh engine isolate save state', async () => {
    const first = await createEngine({ seed: 2026 });
    first.world.endTurn(makeLcg(7));
    const firstSave = first.world.runCombatTransactionSave();
    assert.equal(firstSave.record.status, 'committed');
    const raw = globalThis.localStorage.getItem('nsSGv1');
    const firstState = snapshot(first.engine, first.world);

    const store = installMemoryStorage();
    const second = await createEngine({ seed: 2026 });
    assert.equal(store.size, 0, 'new engine starts with empty storage');
    assert.equal(globalThis.localStorage.getItem('nsSGv1'), null);
    const secondState = snapshot(second.engine, second.world);
    assert.notDeepEqual(secondState, firstState, 'second engine is an independent world');
    const loaded = second.world.runCombatTransactionLoad(raw);
    assert.equal(loaded.record.status, 'committed', loaded.record.reason);
    assert.deepEqual(snapshot(second.engine, second.world), firstState, 'saved world loads into fresh engine with exact state');
});
