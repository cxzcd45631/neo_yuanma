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
    }
    return (await state(page)).world;
}

function lcgSequence(trial, length = 240) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

async function spawnTemplate2(page) {
    const spot = await page.evaluate(() => {
        for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
            if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
        }
        return null;
    });
    assert.ok(spot);
    const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), spot);
    assert.ok(c);
    return c;
}

const AI_INV_ORDER = [2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 17, 20, 21, 22, 23];
const AI_WOUND_ORDER = [100, 111, 101, 102, 112, 103, 113, 104, 105, 106, 107, 108, 114, 109, 115, 110, 116];

function getItemsOrder(inv) {
    const items = new Map(inv.items.map((it) => [it.uid, it]));
    const out = [];
    const collect = (uid) => {
        const item = items.get(uid);
        if (!item) return;
        out.push(item);
        for (const childUid of item.contents) collect(childUid);
    };
    const slots = new Map(inv.slots);
    for (const slot of [...AI_INV_ORDER, ...AI_WOUND_ORDER]) {
        for (const level of slots.get(String(slot)) ?? slots.get(slot) ?? []) {
            for (const uid of level) collect(uid);
        }
    }
    return out;
}

function assertAISnapshotInvariants(equipment) {
    const items = equipment.inventory.items;
    const byUid = new Map(items.map((it) => [it.uid, it]));
    assert.equal(byUid.size, items.length, 'AI inventory uids are unique');
    for (const it of items) {
        assert.ok(it.uid >= 1_000_000_000, 'AI uid uses private namespace');
        assert.ok(byUid.has(it.uid));
        for (const childUid of it.contents) {
            const child = byUid.get(childUid);
            assert.ok(child, 'container content exists');
            assert.equal(child.parentUid, it.uid, 'container content parentUid matches');
        }
        if (it.parentUid != null) {
            assert.ok(byUid.get(it.parentUid)?.contents.includes(it.uid), 'parent container lists child');
        }
        if (it.componentOf != null) {
            assert.ok(byUid.get(it.componentOf)?.components.includes(it.uid), 'component owner lists component');
        }
        assert.ok(it.parentUid != null || it.slotIndex != null || it.componentOf != null, 'no orphan AI item');
        assert.equal(equipment.inventory.unplaced.length, 0, 'no unplaced AI items');
    }
    assert.equal(equipment.inventory.slots.length > 0, true);
    assert.equal(equipment.attackModes[equipment.currentAttackModeIndex].modeId, equipment.equippedAttackMode.modeId);
}

function coreWorld(w) {
    return {
        inventory: w.inventory, date: w.date, conditions: w.conditions, creatures: w.creatures,
        player: w.player, playerFactionRep: w.playerFactionRep, blocked: w.blocked,
        pendingEncounters: w.pendingEncounters, turns: w.turns, current: w.current,
    };
}

test('template 2 treasure instantiates real private AI inventory, containers, charge items and EquipBestWeapon order', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const c = await spawnTemplate2(page);
        const playerBefore = structuredClone((await state(page)).world);
        const rolls = lcgSequence(137);
        const tx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r), [c.id, rolls]);
        assert.equal(tx.record.status, 'committed');
        assert.equal(tx.record.applied, true);
        assert.equal(tx.record.kind, 'battle-equipment');
        assert.equal(tx.record.rngDraws, tx.record.rngCommitted);
        assert.equal(tx.record.rngCursor, tx.record.rngDraws);
        assert.ok(tx.record.rngDraws > 100);
        const equipment = tx.equipment;
        assert.ok(equipment);
        assert.equal(equipment.templateId, 2);
        assert.equal(equipment.treasureId, 70);
        assert.equal(equipment.treasureCondition535, true);
        assert.equal(equipment.unresolved.conditionEffects, true);
        assert.equal(equipment.unresolved.stacking, true);
        assert.equal(equipment.unresolved.armor, true);
        assert.equal(equipment.unresolved.battleSettlement, true);
        assertAISnapshotInvariants(equipment);
        const items = equipment.inventory.items;
        const byDef = new Map();
        for (const it of items) {
            if (!byDef.has(it.defId)) byDef.set(it.defId, []);
            byDef.get(it.defId).push(it);
        }
        for (const id of ['78.9', '95.1', '50.3', '60.1', '60.4', '5.5', '10.1']) {
            assert.ok(byDef.has(id), `generated real item ${id}`);
        }
        const rifle = byDef.get('60.4')[0];
        const ammo = byDef.get('10.1');
        assert.equal(ammo.length, 2);
        assert.deepEqual(ammo.map((a) => a.parentUid), [rifle.uid, rifle.uid]);
        assert.deepEqual(rifle.contents, ammo.map((a) => a.uid));
        assert.equal(rifle.slotIndex, 20);
        assert.equal(rifle.equipped, true);
        assert.ok(rifle.durability > 0 && rifle.durability <= 1, 'wear randomized durability preserved');
        const nested = byDef.get('95.1')[0];
        assert.ok(nested.contents.length >= 2);
        assert.ok(byDef.get('5.3')[0].parentUid === nested.uid, 'nested backpack stays inside pants container');
        const eq = equipment.equipBestWeapon;
        assert.equal(eq.condition151, true);
        assert.equal(eq.earlyReturn, false);
        assert.equal(eq.selectedModeId, 3);
        assert.equal(eq.consideredModes, 12);
        assert.equal(equipment.equippedAttackMode.modeId, 3);
        assert.equal(equipment.equippedAttackMode.itemUid, eq.selectedItemUid);
        assert.equal(equipment.equippedAttackMode.totalDamage, 2);
        const order = getItemsOrder(equipment.inventory);
        const firstRifleMode3 = order.find((it) => ['60.1', '60.4'].includes(it.defId));
        assert.ok(firstRifleMode3);
        assert.equal(eq.selectedItemUid, firstRifleMode3.uid, 'strictly higher damage keeps first equal-damage rifle in GetItems order');
        const after = (await state(page)).world;
        assert.deepEqual(after.inventory, playerBefore.inventory, 'player inventory untouched');
        assert.deepEqual(after.date, playerBefore.date, 'date untouched');
        assert.deepEqual(after.player, playerBefore.player, 'player state untouched');
        const snap = after.creatures.find((v) => v.id === c.id);
        assert.equal(snap.equipmentUnresolved, false);
        assert.equal(snap.startingTreasureUnresolved, false);
        assert.ok(snap.equipment);
        const playerUids = new Set(after.inventory.items.map((it) => it.uid));
        assert.ok(items.every((it) => !playerUids.has(it.uid)), 'AI and player inventory uids do not overlap');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('medical tool nested charge items and ammo transfer keep charge ownership inside AI inventory', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const cMed = await spawnTemplate2(page);
        const med = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [cMed.id, lcgSequence(1974)]);
        assert.equal(med.record.status, 'committed');
        const medState = med.equipment;
        assertAISnapshotInvariants(medState);
        const tool = medState.inventory.items.find((it) => it.defId === '94.0');
        assert.ok(tool, 'medical tool generated');
        const filters = medState.inventory.items.filter((it) => it.defId === '94.1');
        assert.equal(filters.length, 2);
        assert.deepEqual(filters.map((f) => f.parentUid), [tool.uid, tool.uid]);
        assert.deepEqual(tool.contents, filters.map((f) => f.uid));
        assert.equal(tool.defId, '94.0');
        assert.equal(medState.equippedAttackMode.modeId, 1, 'no weapon beats base fist in this sequence');
        assert.equal(medState.equipBestWeapon.reason.includes('保持当前模式'), true);

        const cGun = await spawnTemplate2(page);
        const gun = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [cGun.id, lcgSequence(7045)]);
        assert.equal(gun.record.status, 'committed');
        const gunState = gun.equipment;
        assertAISnapshotInvariants(gunState);
        const transfer = gunState.equipBestWeapon.ammoTransfers.find((t) => t.ok);
        assert.ok(transfer, 'EquipBestWeapon transferred ammo from inventory to weapon container');
        assert.equal(transfer.weaponUid, gunState.equipBestWeapon.selectedItemUid);
        const weapon = gunState.inventory.items.find((it) => it.uid === transfer.weaponUid);
        const ammo = gunState.inventory.items.find((it) => it.uid === transfer.ammoUid);
        assert.ok(weapon && ammo);
        assert.equal(weapon.defId, '30.1');
        assert.equal(ammo.defId, '10.10');
        assert.equal(ammo.parentUid, weapon.uid, 'transferred ammo now belongs to weapon container');
        assert.ok(weapon.contents.includes(ammo.uid));
        assert.equal(gunState.equippedAttackMode.modeId, 41);
        assert.equal(gunState.equippedAttackMode.itemUid, weapon.uid);
        assert.equal(transfer.fromSlot != null, true, 'records original ammo slot for audit');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('missing config and transfer projectile branches block atomically; faults restore full world and RNG', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const c = await spawnTemplate2(page);
        const before = structuredClone(coreWorld((await state(page)).world));
        const rolls = lcgSequence(137);
        const attempts = [
            [{ overrides: { removeTreasures: ['70'] } }, 'refused', 'treasure-table'],
            [{ overrides: { removeItem: '60.1' } }, 'refused', 'item-missing'],
            [{ overrides: { removeMode: 2 } }, 'refused', 'attack-mode-missing'],
            [{ overrides: { removeProfile: 4 } }, 'refused', 'charge-profile-missing'],
        ];
        for (const [options, status, pattern] of attempts) {
            const tx = await page.evaluate(([id, r, opt]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r, opt),
                [c.id, rolls, options]);
            assert.equal(tx.record.status, status, `${pattern} refusal status`);
            assert.equal(tx.record.applied, false);
            assert.equal(tx.record.rngDraws, 0, `${pattern} consumes no RNG in preflight`);
            assert.equal(tx.record.rngCursor, 0);
            assert.equal(tx.equipment, null);
            assert.match(tx.record.reason, new RegExp(pattern));
            const now = (await state(page)).world;
            assert.deepEqual(coreWorld(now), before, `${pattern} leaves world unchanged`);
            const cSnap = now.creatures.find((v) => v.id === c.id);
            assert.equal(cSnap.equipment, null);
            assert.equal(cSnap.equipmentUnresolved, true);
            assert.equal(cSnap.startingTreasureUnresolved, true);
        }
        const transferTx = await page.evaluate(([id, r, opt]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r, opt),
            [c.id, rolls, { overrides: { markTransferMode: 2 } }]);
        assert.equal(transferTx.record.status, 'rolled-back');
        assert.equal(transferTx.record.applied, false);
        assert.ok(transferTx.record.rngDraws > 0);
        assert.equal(transferTx.record.rngCommitted, 0);
        assert.equal(transferTx.record.rngCursor, 0);
        assert.match(transferTx.record.reason, /transfer|转移/);
        assert.equal(transferTx.equipment, null);
        assert.deepEqual(coreWorld((await state(page)).world), before, 'transfer block restores full snapshot');

        for (const fault of ['apply-throw', 'validate-fail']) {
            const tx = await page.evaluate(([id, r, f]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r, { fault: f }),
                [c.id, rolls, fault]);
            assert.equal(tx.record.status, 'rolled-back');
            assert.equal(tx.record.applied, false);
            assert.ok(tx.record.rngDraws > 0);
            assert.equal(tx.record.rngCommitted, 0);
            assert.equal(tx.record.rngCursor, 0);
            assert.equal(tx.equipment, null);
            assert.deepEqual(coreWorld((await state(page)).world), before, `fault ${fault} restores full snapshot`);
        }
        const ok = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r), [c.id, rolls]);
        assert.equal(ok.record.status, 'committed');
        assert.equal(ok.record.rngDraws, ok.record.rngCommitted);
        assert.equal(ok.record.rngCursor, ok.record.rngDraws);
        assert.ok(ok.equipment);
        const repeat = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r), [c.id, rolls]);
        assert.equal(repeat.record.status, 'refused');
        assert.match(repeat.record.reason, /已实例化/);
        assert.equal(repeat.record.rngDraws, 0);
        const after = (await state(page)).world;
        assert.deepEqual(after.inventory, before.inventory, 'player inventory never changed by AI transaction');
        assert.deepEqual(after.date, before.date);
        assert.deepEqual(after.conditions, before.conditions);
        assert.deepEqual(after.player, before.player);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('EquipBestWeapon early-returns without condition 151 and skips ranged modes at pairRange 0', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const c1 = await spawnTemplate2(page);
        const w0 = (await state(page)).world;
        const c1Snap = w0.creatures.find((v) => v.id === c1.id);
        const without151 = c1Snap.conditions.filter((id) => id !== 151);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }), [c1.id, without151]);
        const early = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [c1.id, lcgSequence(137)]);
        assert.equal(early.record.status, 'committed');
        assert.equal(early.equipment.equipBestWeapon.condition151, false);
        assert.equal(early.equipment.equipBestWeapon.earlyReturn, true);
        assert.equal(early.equipment.equippedAttackMode.modeId, 1);
        assert.match(early.equipment.equipBestWeapon.reason, /HasCondition\(151\)/);
        assert.ok(early.equipment.inventory.items.some((it) => it.defId === '60.4'), 'treasure still instantiated');

        const c2 = await spawnTemplate2(page);
        const zeroRange = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r, { pairRange: 0 }),
            [c2.id, lcgSequence(137)]);
        assert.equal(zeroRange.record.status, 'committed');
        assert.equal(zeroRange.equipment.equipBestWeapon.pairRange, 0);
        assert.equal(zeroRange.equipment.equippedAttackMode.type, 0, 'ranged rifles skipped at range 0');
        assert.equal(zeroRange.equipment.equippedAttackMode.modeId, 6, 'rifle butt melee mode selected first at equal 0.8 damage');
        assert.equal(zeroRange.equipment.equippedAttackMode.name, '枪托');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
