import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDataHandler } from '../test-fast/unit/xml-rows.mjs';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
globalThis.__GUI_VALUES__ ??= {};
globalThis.location ??= { href: 'http://localhost/tools/pixi-port/' };
const { buildGameData } = await import('../test-fast/unit/.build/game-data.mjs');
const { InventorySystem } = await import('../test-fast/unit/.build/inventory.mjs');
const {
    applyPlayerStartingEquipment, auditPlayerStartingEquipment, PLAYER_STARTING_EQUIPMENT,
} = await import('../test-fast/unit/.build/starting-equipment.mjs');

const data = buildGameData(fakeDataHandler());

function makeInventory() {
    const conditions = new Map();
    const inv = new InventorySystem((id) => data.items.get(id), {
        addCondition: (id) => { conditions.set(id, (conditions.get(id) ?? 0) + 1); },
        removeCondition: (id) => {
            const cur = conditions.get(id) ?? 0;
            if (cur <= 1) conditions.delete(id);
            else conditions.set(id, cur - 1);
        },
        message: () => {},
        noteUnsupported: () => {},
        onInventoryChanged: () => {},
    });
    return { inv, conditions };
}

test('player starting equipment creates real ItemInstances with exact slots, durability, UID links and 6 treasure rolls', () => {
    const { inv, conditions } = makeInventory();
    const rolls = [];
    const roll = () => { const value = 0.25 + rolls.length * 0.05; rolls.push(value); return value; };
    const result = applyPlayerStartingEquipment(data, inv, {
        roll,
        captureConditions: () => new Map(conditions),
        restoreConditions: (snap) => { conditions.clear(); for (const [k, v] of snap) conditions.set(k, v); },
    });
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.rolledBack, false);
    assert.equal(result.rollsConsumed, 6);
    assert.equal(rolls.length, 6, 'DataHandler.GetItem component + contents treasure tables each draw one ticket per item');
    assert.equal(result.source, 'DM.StartGame');
    assert.deepEqual(result.items.map((i) => [i.defId, i.slot, i.uid]), [
        ['78.4', 11, 1], ['88.0', 23, 2], ['89.0', 5, 3],
    ]);
    assert.equal(new Set(result.items.map((i) => i.uid)).size, 3);
    for (const item of result.items) {
        const inst = inv.items.get(item.uid);
        assert.ok(inst, `item ${item.defId} exists`);
        assert.equal(inst.slotIndex, item.slot);
        assert.equal(inst.parentUid, null);
        assert.equal(inst.componentOf, null);
        assert.deepEqual(inst.contents, []);
        assert.deepEqual(inst.components, []);
        assert.equal(inst.durability, data.items.get(item.defId).durability);
        assert.equal(inst.durability, 1);
        assert.equal(inst.unplaced, false);
        assert.equal(item.resolution, 'known');
        assert.deepEqual(item.equipConditions, data.items.get(item.defId).equipConditions);
    }
    assert.deepEqual([...conditions.entries()].sort((a, b) => a[0] - b[0]), [[19, 1], [136, 1], [681, 1]]);
    assert.equal(inv.unplaced.length, 0);
    assert.equal(inv.items.size, 3);
    const audit = auditPlayerStartingEquipment(data, inv);
    assert.equal(audit.ok, true, audit.reason);
    assert.deepEqual(audit.items.map((i) => [i.defId, i.slot, i.uid, i.durability]), [
        ['78.4', 11, 1, 1], ['88.0', 23, 2, 1], ['89.0', 5, 3, 1],
    ]);
    assert.equal(PLAYER_STARTING_EQUIPMENT.length, 3);
});

test('starting equipment preflight refuses unsupported definitions/slots atomically and apply/validate faults roll back inventory, UID cursor and conditions', () => {
    const { inv, conditions } = makeInventory();
    const before = JSON.stringify(inv.capturePlainState());
    for (const [options, code] of [
        [{ overrides: { removeItem: '78.4' } }, 'item-missing'],
        [{ overrides: { removeSlot: 23 } }, 'slot-missing'],
        [{ items: [{ defId: '78.4', slot: 2 }] }, 'slot-reject'],
        [{ items: [{ defId: '999.999', slot: 11 }] }, 'item-missing'],
    ]) {
        let draws = 0;
        const result = applyPlayerStartingEquipment(data, inv, { ...options, roll: () => { draws++; return 0.5; } });
        assert.equal(result.ok, false);
        assert.equal(result.rolledBack, false, `${code} preflight makes no mutation`);
        assert.equal(result.rollsConsumed, 0);
        assert.equal(draws, 0, `${code} preflight consumes no rolls`);
        assert.ok(result.issues.some((issue) => issue.code === code), `${code} reported`);
        assert.equal(JSON.stringify(inv.capturePlainState()), before);
        assert.equal(conditions.size, 0);
    }
    for (const [fault, code, drawsExpected] of [
        ['apply-throw', 'audit-apply-throw', 2],
        ['validate-fail', 'audit-validate-fail', 6],
    ]) {
        let draws = 0;
        const result = applyPlayerStartingEquipment(data, inv, {
            fault,
            roll: () => { draws++; return 0.5; },
            captureConditions: () => new Map(conditions),
            restoreConditions: (snap) => { conditions.clear(); for (const [k, v] of snap) conditions.set(k, v); },
        });
        assert.equal(result.ok, false);
        assert.equal(result.rolledBack, true);
        assert.equal(result.rollsConsumed, drawsExpected);
        assert.equal(draws, drawsExpected);
        assert.ok(result.issues.some((issue) => issue.code === code));
        assert.equal(JSON.stringify(inv.capturePlainState()), before, `${fault} restores inventory and nextUid`);
        assert.equal(conditions.size, 0, `${fault} restores equip conditions`);
    }
    const retryRolls = [];
    const retry = applyPlayerStartingEquipment(data, inv, {
        roll: () => { const v = 0.5; retryRolls.push(v); return v; },
        captureConditions: () => new Map(conditions),
        restoreConditions: (snap) => { conditions.clear(); for (const [k, v] of snap) conditions.set(k, v); },
    });
    assert.equal(retry.ok, true, retry.reason);
    assert.equal(retry.rollsConsumed, 6);
    assert.equal(retryRolls.length, 6);
    assert.deepEqual(retry.items.map((i) => i.uid), [1, 2, 3], 'UID cursor rolls back before retry');
    assert.deepEqual([...conditions.entries()].sort((a, b) => a[0] - b[0]), [[19, 1], [136, 1], [681, 1]]);
});
