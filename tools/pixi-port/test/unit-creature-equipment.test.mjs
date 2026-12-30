import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDataHandler } from '../test-fast/unit/xml-rows.mjs';
import { ensureUnitBuild } from '../test-fast/unit/ensure-build.mjs';

ensureUnitBuild();
const { buildGameData } = await import('../test-fast/unit/.build/game-data.mjs');
const { mapCreatureEquipmentReadOnly, previewEquipBestWeaponReadOnly } = await import('../test-fast/unit/.build/creature-equipment.mjs');

const data = buildGameData(fakeDataHandler());

test('mapCreatureEquipmentReadOnly maps real template treasure leaves and attack modes without side effects', () => {
    const mapping = mapCreatureEquipmentReadOnly(data, 2);
    assert.ok(mapping);
    assert.equal(mapping.templateId, 2);
    assert.equal(mapping.resolution, 'known');
    assert.equal(mapping.leafItems.length, 165);
    assert.equal(mapping.itemModes.length, 132);
    assert.deepEqual(mapping.issues, []);
    assert.equal(mapping.templateBase151Chance, 1);
    assert.equal(mapping.requiresCondition151, true);
    assert.equal(mapping.templateGuaranteed151, true);
    assert.equal(mapping.equipmentUnresolved, true);
    assert.equal(mapping.itemsCreated, 0);
    assert.equal(mapping.rollsConsumed, 0);
    assert.ok(mapping.leafItems.every((item) => item.itemId && item.itemName));
    assert.ok(mapping.chargeProfiles.length > 0);

    const dogman = mapCreatureEquipmentReadOnly(data, 1);
    assert.ok(dogman);
    assert.equal(dogman.resolution, 'known');
    assert.equal(dogman.leafItems.length, 1);
    assert.equal(dogman.itemModes.length, 0);
    assert.equal(dogman.templateBase151Chance, null);
    assert.equal(dogman.templateGuaranteed151, false);
    assert.equal(mapCreatureEquipmentReadOnly(data, 99999), null);
});

test('mapCreatureEquipmentReadOnly falls back deterministically when treasure table is missing', () => {
    const template = { ...data.creatures.templates.get(1), treasureId: '999999' };
    const modified = {
        ...data,
        creatures: {
            ...data.creatures,
            templates: new Map(data.creatures.templates).set(1, template),
        },
    };
    const mapping = mapCreatureEquipmentReadOnly(modified, 1);
    assert.ok(mapping);
    assert.equal(mapping.resolution, 'unknown');
    assert.equal(mapping.treasureFallback, true);
    assert.ok(mapping.issues.some((issue) => issue.code === 'treasure-table-missing-fallback'));
    assert.equal(mapping.equipmentUnresolved, true);
    assert.equal(mapping.itemsCreated, 0);
    assert.equal(mapping.rollsConsumed, 0);
});

test('previewEquipBestWeaponReadOnly early-returns without condition 151 and stays read-only', () => {
    const preview = previewEquipBestWeaponReadOnly(data, 1, { pairRange: 3 });
    assert.ok(preview);
    assert.equal(preview.earlyReturn, true);
    assert.deepEqual(preview.condition151, { presentInBase: false, chance: null, satisfied: false });
    assert.deepEqual(preview.candidates, []);
    assert.deepEqual(preview.orderedCandidates, []);
    assert.equal(preview.deterministic, true);
    assert.match(preview.reason, /HasCondition\(151\)/);
    assert.equal(preview.equipmentUnresolved, true);
    assert.equal(preview.itemsCreated, 0);
    assert.equal(preview.rollsConsumed, 0);
    assert.equal(previewEquipBestWeaponReadOnly(data, 99999), null);
});

test('previewEquipBestWeaponReadOnly orders candidates and marks ammo/range uncertainty', () => {
    const preview = previewEquipBestWeaponReadOnly(data, 2, { pairRange: 3 });
    assert.ok(preview);
    assert.equal(preview.earlyReturn, false);
    assert.deepEqual(preview.condition151, { presentInBase: true, chance: 1, satisfied: true });
    assert.equal(preview.candidates.length, 132);
    assert.equal(preview.orderedCandidates.length, 132);
    assert.equal(preview.highestDamageModeId, 42);
    assert.equal(preview.deterministicWinnerModeId, null);
    assert.equal(preview.deterministic, false);
    assert.equal(preview.itemsCreated, 0);
    assert.equal(preview.rollsConsumed, 0);
    for (let i = 1; i < preview.orderedCandidates.length; i++) {
        assert.ok(preview.orderedCandidates[i - 1].totalDamage >= preview.orderedCandidates[i].totalDamage);
    }
    const ranged = preview.candidates.filter((candidate) => candidate.type === 1);
    assert.ok(ranged.length > 0);
    assert.ok(ranged.every((candidate) => candidate.loaded === 'unknown-ammo' && !candidate.selectableIfLoaded));
    const atRangeZero = previewEquipBestWeaponReadOnly(data, 2, { pairRange: 0 });
    assert.ok(atRangeZero);
    assert.ok(atRangeZero.candidates.filter((candidate) => candidate.type === 1).every((candidate) => candidate.rangedZeroRangeSkip));
    assert.ok(atRangeZero.candidates.filter((candidate) => candidate.type === 0).every((candidate) => !candidate.rangedZeroRangeSkip));
    const loaded = previewEquipBestWeaponReadOnly(data, 2, { pairRange: 3, assumeAmmoLoaded: true });
    assert.ok(loaded);
    assert.ok(loaded.candidates.filter((candidate) => candidate.type === 1).every((candidate) => candidate.loaded === 'assumed-loaded'));
    assert.ok(loaded.candidates.filter((candidate) => candidate.type === 0).every((candidate) => candidate.loaded === 'no-charge-profiles'));
});
