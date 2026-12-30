import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(50); };
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

const entriesOf = (table) => table.groups.flatMap((g) => g.entries.flatMap((e) =>
    e.nested ? [e, ...entriesOf(e.nested)] : [e]));

test('AI equipment mapping exposes known/unknown/unsupported classification, durability and selection order', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const before = structuredClone((await state(page)).world);
        const m2 = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentByTemplate(2));
        assert.equal(m2.resolution, 'known');
        assert.deepEqual(m2.issues, []);
        assert.match(m2.priorityRule, /EquipBestWeapon/);
        assert.match(m2.priorityRule, /GetItems/);
        const leaf601 = m2.leafItems.find((i) => i.itemId === '60.1');
        assert.ok(leaf601);
        assert.equal(Number.isInteger(leaf601.orderIndex), true);
        assert.equal(leaf601.resolution, 'known');
        assert.equal(leaf601.durability.base > 0, true);
        assert.equal(typeof leaf601.durability.degradePerUse, 'number');
        assert.equal(typeof leaf601.durability.degradePerHour, 'number');
        assert.equal(typeof leaf601.durability.degradePerEquipHour, 'number');
        assert.equal(Array.isArray(leaf601.durability.properties), true);
        assert.equal(typeof leaf601.durability.socketLocked, 'boolean');
        const mode2 = m2.itemModes.find((m) => m.itemId === '60.1' && m.slotIndex === 20 && m.modeId === 2);
        assert.ok(mode2);
        assert.equal(mode2.resolution, 'known');
        assert.equal(Number.isInteger(mode2.orderIndex), true);
        assert.deepEqual(mode2.durability, leaf601.durability);
        const leafMode2 = leaf601.attackModes.find((m) => m.modeId === 2 && m.slotIndex === 20);
        assert.equal(Number.isInteger(leafMode2.attackModeIndex), true);
        assert.equal(leafMode2.resolution, 'known');
        assert.equal(leafMode2.exists, true);
        const profile4 = m2.chargeProfiles.find((p) => p.id === 4);
        assert.equal(profile4.resolution, 'known');
        assert.deepEqual(profile4.issues, []);
        const entry601 = entriesOf(m2.treasure).find((e) => e.id === '60.1');
        assert.ok(entry601);
        assert.equal(Number.isInteger(entry601.groupIndex), true);
        assert.equal(Number.isInteger(entry601.entryIndex), true);
        assert.equal(Number.isInteger(entry601.orderIndex), true);
        assert.equal(entry601.resolution, 'known');
        assert.deepEqual(entry601.durability, leaf601.durability);

        const spots = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            }
            return null;
        });
        assert.ok(spots);
        const c2 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), spots);
        const beforeMapping = structuredClone((await state(page)).world);
        const preview = await page.evaluate((id) => window.__neoPort.debugEquipBestWeapon(id), c2.id);
        assert.equal(preview.priorityRule, m2.priorityRule);
        const c601 = preview.candidates.find((c) => c.itemId === '60.1' && c.slotIndex === 20 && c.modeId === 2);
        assert.ok(c601);
        assert.equal(c601.orderIndex, mode2.orderIndex);
        assert.equal(c601.treasureOrder, leaf601.orderIndex);
        assert.equal(Number.isInteger(c601.tieBreakOrder), true);
        assert.equal(preview.orderedCandidates.length, preview.candidates.length);
        for (let i = 1; i < preview.orderedCandidates.length; i++) {
            const a = preview.orderedCandidates[i - 1], b = preview.orderedCandidates[i];
            assert.ok(a.totalDamage > b.totalDamage ||
                (a.totalDamage === b.totalDamage && (a.treasureOrder < b.treasureOrder ||
                    (a.treasureOrder === b.treasureOrder && (a.orderIndex < b.orderIndex ||
                        (a.orderIndex === b.orderIndex && a.tieBreakOrder < b.tieBreakOrder))))));
        }

        const fallback = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentWithOverrides(2,
            { removeTreasures: ['70'] }));
        assert.equal(fallback.treasureFallback, true);
        assert.equal(fallback.treasureIdResolved, 3);
        assert.equal(fallback.resolution, 'unknown');
        assert.equal(fallback.treasure.resolution, 'unknown');
        assert.equal(fallback.issues.some((i) => i.code === 'treasure-table-missing-fallback'), true);

        const missingTable = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentWithOverrides(2,
            { removeTreasures: ['70', '3'] }));
        assert.equal(missingTable.treasure.unresolvedReason, 'treasure table missing');
        assert.equal(missingTable.resolution, 'unsupported');
        assert.equal(missingTable.issues.some((i) => i.code === 'treasure-table-missing'), true);
        assert.equal(missingTable.treasure.groups.length, 0);

        const missingWeapon = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentWithOverrides(2,
            { removeItem: '60.1' }));
        assert.equal(missingWeapon.resolution, 'unsupported');
        const missingEntry = entriesOf(missingWeapon.treasure).find((e) => e.id === '60.1');
        assert.ok(missingEntry);
        assert.equal(missingEntry.kind, 'missing');
        assert.equal(missingEntry.resolution, 'unsupported');
        assert.equal(missingEntry.issues.includes('item-missing'), true);
        assert.equal(missingWeapon.issues.some((i) => i.code === 'item-missing'), true);
        assert.equal(missingWeapon.leafItems.some((i) => i.itemId === '60.1'), false);

        const missingMode = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentWithOverrides(2,
            { removeMode: 2 }));
        assert.equal(missingMode.resolution, 'unsupported');
        const modeLeaf = missingMode.leafItems.find((i) => i.itemId === '60.1');
        const missingModeEntry = modeLeaf.attackModes.find((m) => m.modeId === 2 && m.slotIndex === 20);
        assert.equal(missingModeEntry.exists, false);
        assert.equal(missingModeEntry.mode, null);
        assert.equal(missingModeEntry.resolution, 'unsupported');
        assert.equal(missingModeEntry.issues.includes('attack-mode-missing'), true);
        assert.equal(missingMode.issues.some((i) => i.code === 'attack-mode-missing'), true);

        const missingProfile = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentWithOverrides(2,
            { removeProfile: 4 }));
        assert.equal(missingProfile.resolution, 'unsupported');
        const profile = missingProfile.chargeProfiles.find((p) => p.id === 4);
        assert.equal(profile.exists, false);
        assert.equal(profile.resolution, 'unsupported');
        assert.equal(profile.issues.includes('charge-profile-missing'), true);
        const profileMode = missingProfile.itemModes.find((m) => m.itemId === '60.1' && m.slotIndex === 20 && m.modeId === 2);
        assert.equal(profileMode.resolution, 'unsupported');
        assert.equal(profileMode.issues.includes('charge-profile-missing'), true);
        assert.equal(missingProfile.issues.some((i) => i.code === 'charge-profile-missing'), true);

        const unchanged = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentByTemplate(2));
        assert.equal(unchanged.resolution, 'known');
        assert.ok(unchanged.leafItems.some((i) => i.itemId === '60.1'));
        assert.equal(unchanged.chargeProfiles.find((p) => p.id === 4).exists, true);
        const after = (await state(page)).world;
        assert.deepEqual(after.creatures, beforeMapping.creatures);
        assert.deepEqual(after.inventory, beforeMapping.inventory);
        assert.deepEqual(after.date, beforeMapping.date);
        assert.equal(after.turns, beforeMapping.turns);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
