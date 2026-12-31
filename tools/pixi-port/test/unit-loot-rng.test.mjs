import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDataHandler } from '../test-fast/unit/xml-rows.mjs';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
globalThis.__GUI_VALUES__ ??= {};
globalThis.__IMAGE_SIZES__ ??= {};
globalThis.location ??= { href: 'http://localhost/tools/pixi-port/' };
const { buildGameData } = await import('../test-fast/unit/.build/game-data.mjs');
const { InventorySystem } = await import('../test-fast/unit/.build/inventory.mjs');
const { applyPlayerStartingEquipment } = await import('../test-fast/unit/.build/starting-equipment.mjs');
const { spawnFullItem, generateTreasureLoot } = await import('../test-fast/unit/.build/loot.mjs');
const { DM_RAND, dmRand } = await import('../test-fast/unit/.build/rng.mjs');

const data = buildGameData(fakeDataHandler());

function lcg(seed) {
    let value = seed >>> 0;
    return () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
    };
}

function lcgValues(seed, length) {
    const roll = lcg(seed);
    return Array.from({ length }, () => roll());
}

function makeInventory(source = data) {
    const conditions = new Map();
    const inv = new InventorySystem((id) => source.items.get(id), {
        addCondition: (id) => { conditions.set(id, (conditions.get(id) ?? 0) + 1); },
        removeCondition: (id) => {
            const current = conditions.get(id) ?? 0;
            if (current <= 1) conditions.delete(id);
            else conditions.set(id, current - 1);
        },
        message: () => {},
        noteUnsupported: () => {},
        onInventoryChanged: () => {},
    });
    return { inv, conditions };
}

function runStartingEquipment(seed, options = {}) {
    const { inv, conditions } = makeInventory();
    const roll = lcg(seed);
    const result = applyPlayerStartingEquipment(data, inv, {
        roll,
        fault: options.fault,
        captureConditions: () => new Map(conditions),
        restoreConditions: (snapshot) => {
            conditions.clear();
            for (const [key, value] of snapshot) conditions.set(key, value);
        },
    });
    return {
        result,
        inventory: JSON.stringify(inv.capturePlainState()),
        conditions: [...conditions.entries()].sort((a, b) => a[0] - b[0]),
    };
}

test('DM.Rand FLAT/LOW/MID/HIGH formulas match src/DM.as:730-746', () => {
    for (const raw of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
        assert.equal(dmRand(DM_RAND.FLAT, raw), raw);
        assert.equal(dmRand(DM_RAND.LOW, raw), raw * raw);
        assert.equal(dmRand(DM_RAND.HIGH, raw), 1 - raw * raw);
        const centered = 2 * raw - 1;
        assert.equal(dmRand(DM_RAND.MID, raw), 0.5 * centered * centered * centered + 0.5);
    }
    assert.equal(dmRand(DM_RAND.LOW, 0.25), 0.0625);
    assert.equal(dmRand(DM_RAND.HIGH, 0.25), 0.9375);
    assert.equal(dmRand(DM_RAND.MID, 0.25), 0.4375);
});

test('starting equipment trace records six GetItem component/contents draws in fixed XML order', () => {
    const originalRandom = Math.random;
    let globalRandomCalls = 0;
    Math.random = () => { globalRandomCalls += 1; return 0.5; };
    let run;
    try {
        run = runStartingEquipment(2026);
    } finally {
        Math.random = originalRandom;
    }
    assert.equal(globalRandomCalls, 0, 'explicit starting-equipment roll never touches global Math.random');
    assert.equal(run.result.ok, true, run.result.reason);
    assert.equal(run.result.rollsConsumed, 6);
    const raws = lcgValues(2026, 6);
    const expected = raws.map((raw, seq) => ({
        seq,
        site: 'treasure.ticket',
        kind: DM_RAND.FLAT,
        raw,
        value: raw,
        tableId: seq % 2 === 0 ? '3' : '0',
        groupIndex: 0,
        depth: 1,
        detail: `${seq % 2 === 0 ? 'item.component' : 'item.contents'}:${['78.4', '78.4', '88.0', '88.0', '89.0', '89.0'][seq]}`,
    }));
    assert.deepEqual(run.result.rollTrace, expected);
    assert.deepEqual(run.result.items.map((item) => [item.defId, item.uid, item.slot]), [
        ['78.4', 1, 11], ['88.0', 2, 23], ['89.0', 3, 5],
    ]);
    assert.equal(JSON.parse(run.inventory).unplaced.length, 0);
});

test('treasure trace preserves XML group/entry order, nested recursion and durability rolls', () => {
    const originalRandom = Math.random;
    let globalRandomCalls = 0;
    Math.random = () => { globalRandomCalls += 1; return 0.5; };
    try {
        const { inv } = makeInventory();
        const trace = [];
        const rolls = [0.05, 0.5, 0.01, 0.5, 0.05, 0.5, 0.05, 0.5];
        let index = 0;
        const loot = generateTreasureLoot(data, inv, '454', {
            roll: () => rolls[index++] ?? 0.5,
            onRoll: (draw) => trace.push(draw),
        });
        assert.equal(index, rolls.length);
        assert.deepEqual(loot.allTopIds, ['1.1']);
        assert.deepEqual(trace.map((draw) => [draw.seq, draw.site, draw.tableId, draw.groupIndex, draw.entryId ?? null]), [
            [0, 'treasure.ticket', '454', 0, null],
            [1, 'treasure.amount', '454', 0, '1.1'],
            [2, 'treasure.ticket', '3', 0, null],
            [3, 'treasure.ticket', '3', 0, null],
            [4, 'treasure.ticket', '454', 1, null],
            [5, 'treasure.amount', '454', 1, '35.1'],
            [6, 'treasure.ticket', '3', 0, null],
            [7, 'treasure.ticket', '3', 0, null],
        ]);
        assert.deepEqual(trace.map((draw) => draw.raw), rolls);
        assert.deepEqual(trace.filter((draw) => draw.site === 'treasure.ticket').map((draw) => draw.detail),
            ['treasure', 'item.component:1.1', 'item.contents:1.1', 'treasure', 'item.component:35.1', 'item.contents:35.1']);

        const realContents = makeInventory();
        const realTrace = [];
        let realIndex = 0;
        const realRolls = [0.2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
        const realLoot = generateTreasureLoot(data, realContents.inv, '13', {
            roll: () => realRolls[realIndex++] ?? 0.5,
            onRoll: (draw) => realTrace.push(draw),
        });
        assert.deepEqual(realLoot.allTopIds, ['11.3']);
        assert.equal(realContents.inv.items.get(1).contents.length, 1);
        assert.equal(realContents.inv.items.get(2).defId, '87.1');
        assert.equal(realContents.inv.items.get(2).parentUid, 1);
        assert.ok(realTrace.some((draw) => draw.tableId === '12' && draw.detail === 'item.contents:11.3'));
        assert.ok(realTrace.some((draw) => draw.entryId === '87.1' && draw.site === 'treasure.amount'));

        const modified = {
            ...data,
            items: new Map(data.items),
            treasures: new Map(data.treasures),
        };
        modified.items.set('87.1', { ...modified.items.get('87.1'), durability: 100, degrades: true });
        modified.treasures.set('13', {
            ...modified.treasures.get('13'),
            groups: [[{ id: '87.1', chance: 1, amountMin: 1, amountMax: 1 }]],
        });
        modified.treasures.set('9000', {
            id: '9000', name: 'nested-test', aTreasures: '13x1x1-1',
            groups: [[{ id: '13', chance: 1, amountMin: 1, amountMax: 1 }]],
            bNested: false, bSuppress: false, bIdentify: false,
        });
        const nested = makeInventory(modified);
        const nestedTrace = [];
        const nestedRolls = [0.2, 0.5, 0.2, 0.5, 0.2, 0.5, 0.25];
        let nestedIndex = 0;
        const nestedLoot = generateTreasureLoot(modified, nested.inv, '9000', {
            param1: true,
            roll: () => nestedRolls[nestedIndex++] ?? 0.5,
            onRoll: (draw) => nestedTrace.push(draw),
        });
        assert.equal(nestedIndex, nestedRolls.length);
        assert.deepEqual(nestedLoot.allTopIds, ['87.1']);
        assert.deepEqual(nestedTrace.map((draw) => [draw.seq, draw.site, draw.tableId, draw.groupIndex, draw.depth, draw.detail, draw.entryId ?? null]), [
            [0, 'treasure.ticket', '9000', 0, 0, 'treasure', null],
            [1, 'treasure.amount', '9000', 0, 0, 'treasure', '13'],
            [2, 'treasure.ticket', '13', 0, 1, 'treasure.nested', null],
            [3, 'treasure.amount', '13', 0, 1, 'treasure.nested', '87.1'],
            [4, 'treasure.ticket', '3', 0, 3, 'item.component:87.1', null],
            [5, 'treasure.ticket', '0', 0, 3, 'item.contents:87.1', null],
            [6, 'item.durability', undefined, undefined, undefined, 'wear', '87.1'],
        ]);
        assert.equal(nestedTrace[6].raw, 0.25);
        assert.equal(nested.inv.items.get(1).durability, 25, 'wear uses raw * definition durability');
    } finally {
        Math.random = originalRandom;
    }
    assert.equal(globalRandomCalls, 0, 'explicit loot roll never touches global Math.random');
});

test('starting equipment faults roll back and retry reproduces the same trace; item draw sites are traced', () => {
    const direct = runStartingEquipment(4242);
    assert.equal(direct.result.ok, true, direct.result.reason);
    assert.equal(direct.result.rollTrace.length, 6);
    const expectedRaws = lcgValues(4242, 6);
    assert.deepEqual(direct.result.rollTrace.map((draw) => draw.raw), expectedRaws);

    const applyFault = runStartingEquipment(4242, { fault: 'apply-throw' });
    assert.equal(applyFault.result.ok, false);
    assert.equal(applyFault.result.rolledBack, true);
    assert.equal(applyFault.result.rollsConsumed, 2);
    assert.deepEqual(applyFault.result.rollTrace, direct.result.rollTrace.slice(0, 2));
    assert.equal(JSON.parse(applyFault.inventory).items.length, 0);
    assert.deepEqual(applyFault.conditions, []);

    const validateFault = runStartingEquipment(4242, { fault: 'validate-fail' });
    assert.equal(validateFault.result.rolledBack, true);
    assert.equal(validateFault.result.rollsConsumed, 6);
    assert.deepEqual(validateFault.result.rollTrace, direct.result.rollTrace);
    assert.equal(JSON.parse(validateFault.inventory).items.length, 0);
    assert.deepEqual(validateFault.conditions, []);

    const retryAfterApply = runStartingEquipment(4242);
    const retryAfterValidate = runStartingEquipment(4242);
    assert.equal(retryAfterApply.result.ok, true);
    assert.equal(retryAfterValidate.result.ok, true);
    assert.deepEqual(retryAfterApply.result.rollTrace, direct.result.rollTrace);
    assert.deepEqual(retryAfterValidate.result.rollTrace, direct.result.rollTrace);
    assert.equal(retryAfterApply.inventory, direct.inventory);
    assert.equal(retryAfterValidate.inventory, direct.inventory);
    assert.deepEqual(retryAfterApply.conditions, direct.conditions);
    assert.deepEqual(retryAfterValidate.conditions, direct.conditions);

    const { inv } = makeInventory();
    const headlineTrace = [];
    let headlineIndex = 0;
    const headlineRolls = [0.1, 0.5, 0.5];
    const headline = spawnFullItem(data, inv, '7.0', {
        roll: () => headlineRolls[headlineIndex++] ?? 0.5,
        onRoll: (draw) => headlineTrace.push(draw),
    });
    assert.equal(headline.def.id, '7.5');
    assert.deepEqual(headlineTrace.map((draw) => draw.site), ['item.headline', 'treasure.ticket', 'treasure.ticket']);

    const camp = makeInventory();
    const campTrace = [];
    let campIndex = 0;
    const campRolls = [0.5, 0.5, 0.5, 0.1, 0.2, 0.3, 0.4];
    const campItem = spawnFullItem(data, camp.inv, '12.1', {
        roll: () => campRolls[campIndex++] ?? 0.5,
        onRoll: (draw) => campTrace.push(draw),
    });
    assert.ok(campItem.uid);
    assert.deepEqual(campTrace.map((draw) => draw.site), [
        'treasure.ticket', 'treasure.ticket',
        'camp.modifier', 'camp.modifier', 'camp.modifier', 'camp.modifier', 'camp.modifier',
    ]);
    assert.deepEqual(campTrace.filter((draw) => draw.site === 'camp.modifier').map((draw) => draw.detail), [
        'modifier-0', 'modifier-1', 'modifier-2', 'modifier-3', 'modifier-4',
    ]);

    const missingRecipes = { ...data, recipeIds: new Set(), recipes: new Map() };
    const hint = makeInventory(missingRecipes);
    const hintTrace = [];
    let hintIndex = 0;
    const hintRolls = [0.5, ...Array(12).fill(0.5)];
    const hintItem = spawnFullItem(missingRecipes, hint.inv, '9.0', {
        roll: () => hintRolls[hintIndex++] ?? 0.5,
        onRoll: (draw) => hintTrace.push(draw),
    });
    assert.ok(hintItem.uid);
    assert.deepEqual(hintTrace.map((draw) => draw.site), [
        'item.recipeSubgroup', 'treasure.ticket', 'treasure.ticket',
        ...Array(10).fill('item.recipeHint'),
    ]);
    assert.deepEqual(hintTrace.filter((draw) => draw.site === 'item.recipeHint').map((draw) => draw.detail),
        ['try-10', 'try-9', 'try-8', 'try-7', 'try-6', 'try-5', 'try-4', 'try-3', 'try-2', 'try-1']);
    assert.equal(hint.inv.items.get(hintItem.uid).hintRecipeId, 52);
});
