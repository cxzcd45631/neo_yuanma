import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';
import { worldCheckpoint } from './r4-helpers.mjs';
import { openItemsAndDoubleClick, closeInventoryPanel, groundItems } from './victory-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const rolls = (fill = 0.5, count = 300) => new Array(count).fill(fill);

async function naturalContact(page, seed, templateId = 2) {
    const w0 = await openWorldSeeded(env, page, seed);
    const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile, 'passable adjacent tile available');
    const creature = await page.evaluate(([t, id]) => window.__neoPort.debugCreatureSpawn(id, t.col, t.row, []),
        [tile, templateId]);
    assert.ok(creature, 'natural AI spawned without equipment fixtures');
    await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
    await page.waitForFunction(() => window.__neoPort.getState().world?.battle != null);
    const w = (await state(page)).world;
    assert.equal(w.lastMove.result, 'moved', 'real map click entered the occupied tile');
    assert.equal(w.blocked?.kind, 'combat');
    assert.ok(w.battleEntry);
    return { tile, creature, w };
}

const unplacedOnlyScavengeTokens = (w) => {
    for (const uid of w.inventory.unplaced) {
        const item = w.inventory.items.find((i) => i.uid === uid);
        assert.ok(item && (item.defId.startsWith('103.') || item.defId === '101.28'),
            `unplaced uid ${uid} is a scavenge site token or StartGame shop-stock inner overflow, not AI loot`);
        assert.ok(uid < 1001000000, 'no AI private-inventory uid left unplaced');
    }
};

test('stage 70 natural seed 9 template 2 contact uses generated equipment: panel mode/ammo/armor/weight and initial DropItem', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, w: contacted } = await naturalContact(page, 9);
        let w = contacted;
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.equal(ai.equipment.templateId, 2);
        assert.equal(ai.equipmentUnresolved, false);
        assert.equal(ai.startingTreasureUnresolved, false);
        assert.equal(ai.equipment.inventory.items.length, 30);
        assert.equal(ai.equipment.inventory.items.every((i) => i.uid >= 1001000000 && i.uid < 1001000100), true,
            'natural equipment lives only in the AI private inventory UID range');
        const mode = ai.equipment.equippedAttackMode;
        assert.equal(mode.modeId, 2);
        assert.equal(mode.name, '.308 步枪 金属被甲弹');
        assert.equal(mode.type, 1);
        assert.equal(mode.range, 80);
        assert.equal(mode.source, 'item');
        assert.equal(mode.itemUid, 1001000020);
        assert.deepEqual(mode.chargeProfileIds, [4]);
        const weapon = ai.equipment.inventory.items.find((i) => i.uid === mode.itemUid);
        assert.ok(weapon);
        assert.equal(weapon.defId, '60.4');
        assert.equal(weapon.slotIndex, 20);
        assert.ok(Math.abs(weapon.durability - 0.3814910901710391) < 1e-12);
        assert.deepEqual(weapon.contents.map((u) => ai.equipment.inventory.items.find((i) => i.uid === u).defId),
            ['10.0', '10.0', '10.0', '10.0']);
        assert.deepEqual({
            condition151: ai.equipment.equipBestWeapon.condition151,
            selectedModeId: ai.equipment.equipBestWeapon.selectedModeId,
            selectedItemUid: ai.equipment.equipBestWeapon.selectedItemUid,
            pairRange: ai.equipment.equipBestWeapon.pairRange,
            displacedUids: ai.equipment.equipBestWeapon.displacedUids,
        }, { condition151: true, selectedModeId: 2, selectedItemUid: 1001000020, pairRange: null,
            displacedUids: [1001000025] });
        const actor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.equal(actor.modeId, 2);
        assert.equal(actor.modeType, 1);
        assert.equal(actor.modeRange, 80);
        assert.equal(actor.modeItemUid, 1001000020);
        assert.equal(actor.equipped, true);
        assert.equal(actor.chargesLeft, 4);
        assert.equal(actor.modeChargeProfiles, 1);
        assert.ok(Math.abs(actor.armorCut - 0.36) < 1e-9);
        assert.ok(Math.abs(actor.armorBlunt - 0.18) < 1e-9);
        assert.equal(actor.armorResolution, 'known');
        assert.ok(Math.abs(actor.encumberance - 6.24) < 1e-9);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === 1001000025), true,
            'displaced AI starting weapon drops onto the occupied tile ground');
        const dropped = w.inventory.items.find((i) => i.uid === 1001000025);
        assert.equal(dropped.defId, '21.3');
        assert.equal(dropped.location.kind, 'container');
        assert.equal(dropped.location.hexKey, groundKey);
        const audit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(audit.ok, true);
        assert.deepEqual(audit.inventory.invariants, []);
        assert.deepEqual(audit.inventory.duplicateUids, []);
        assert.deepEqual(audit.inventory.danglingParents, []);
        assert.deepEqual(audit.inventory.danglingChildren, []);
        assert.deepEqual(audit.lastAIDeath, null);
        unplacedOnlyScavengeTokens(w);

        const beforePanel = worldCheckpoint(w);
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.deepEqual(worldCheckpoint(w), beforePanel, 'opening the real battle panel changes no world state');
        const side = w.battlePanel.sides.find((s) => s.actorId === `ai:${creature.id}`);
        assert.equal(side.mode, '.308 步枪 金属被甲弹(2/1/80)');
        assert.equal(side.ammo, '充能配置1/4 物品1001000020');
        assert.ok(Math.abs(side.armorCut - 0.36) < 1e-9);
        assert.ok(Math.abs(side.armorBlunt - 0.18) < 1e-9);
        assert.equal(side.armorResolution, 'known');
        assert.ok(Math.abs(side.encumberance - 6.24) < 1e-9);
        assert.match(w.battlePanel.text, /模式与弹药：.*ai:1 \.308 步枪 金属被甲弹\(2\/1\/80\) 弹药\/充能充能配置1\/4 物品1001000020/);
        assert.match(w.battlePanel.text, /护甲\/负重：.*ai:1 护甲切0\.36\/钝0\.18 负重6\.240kg/);
        await clickWorldButton(page, 'mainMap');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, false);

        const refusedSave = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(refusedSave.record.status, 'refused');
        assert.match(refusedSave.record.reason, /战斗进行中/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 70 natural seed 9 AI ranged attack consumes generated ammo and durability, rolls back faults, updates panel ammo', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, w: contacted } = await naturalContact(page, 9);
        let w = contacted;
        const before = worldCheckpoint(w);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([id, r, f]) =>
                window.__neoPort.debugCombatTransactionAIAttack(id, '90.41', r, { fault: f }),
                [creature.id, rolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.exchange, null, fault);
            assert.deepEqual(worldCheckpoint((await state(page)).world), before, `${fault} restores world/RNG`);
        }
        const hit = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.41', r),
            [creature.id, rolls()]);
        assert.equal(hit.record.kind, 'battle-ai-attack');
        assert.equal(hit.record.status, 'committed', hit.record.reason);
        assert.equal(hit.record.applied, true);
        assert.equal(hit.record.rngDraws, hit.exchange.draws);
        assert.equal(hit.record.rngCommitted, hit.record.rngDraws);
        assert.equal(hit.record.rngCursor, hit.record.rngDraws);
        assert.equal(hit.record.stateUnchanged, false);
        const ex = hit.exchange;
        assert.equal(ex.modeId, 2);
        assert.equal(ex.modeType, 1);
        assert.equal(ex.modeRange, 80);
        assert.equal(ex.modeSource, 'item');
        assert.equal(ex.modeItemUid, 1001000020);
        assert.equal(ex.success, true);
        assert.equal(ex.branch, 'unspotted');
        assert.equal(ex.attack.multiplier, 2);
        assert.equal(ex.attack.multiplierReason, 'unspotted');
        assert.deepEqual({ slotId: ex.attack.wound.slotId, cut: ex.attack.wound.cut, blunt: ex.attack.wound.blunt },
            { slotId: 115, cut: 1, blunt: 0.5 });
        assert.equal(ex.discharge.weaponItemUid, 1001000020);
        assert.ok(Math.abs(ex.discharge.weaponDurabilityBefore - 0.3814910901710391) < 1e-12);
        assert.ok(Math.abs(ex.discharge.weaponDurabilityAfter - 0.3614910901710391) < 1e-12);
        assert.equal(ex.discharge.degradeCalls, 2);
        assert.equal(ex.discharge.extraDegrade, true);
        assert.deepEqual(ex.discharge.chargesRemoved, [{ uid: 1001000021, defId: '10.0' }]);
        assert.deepEqual(ex.discharge.chargeProfiles,
            [{ profileId: 4, itemId: '10.0', required: 1, removed: [1001000021] }]);
        w = (await state(page)).world;
        assert.deepEqual(w.battleLastAIAttack, ex);
        const ai = w.creatures.find((c) => c.id === creature.id);
        const weapon = ai.equipment.inventory.items.find((i) => i.uid === 1001000020);
        assert.ok(Math.abs(weapon.durability - 0.3614910901710391) < 1e-12);
        assert.equal(weapon.contents.length, 3);
        assert.deepEqual(weapon.contents.map((u) => ai.equipment.inventory.items.find((i) => i.uid === u).defId),
            ['10.0', '10.0', '10.0']);
        assert.equal(w.battle.combatants.find((a) => a.id === `ai:${creature.id}`).chargesLeft, 3);
        const wound = w.wounds.find((x) => x.id === 115);
        assert.equal(wound.cut, 1);
        assert.equal(wound.blunt, 0.5);
        const audit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(audit.ok, true);
        assert.deepEqual(audit.inventory.invariants, []);
        unplacedOnlyScavengeTokens(w);

        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        const side = w.battlePanel.sides.find((s) => s.actorId === `ai:${creature.id}`);
        assert.equal(side.mode, '.308 步枪 金属被甲弹(2/1/80)');
        assert.equal(side.ammo, '充能配置1/3 物品1001000020');
        assert.match(w.battlePanel.text, /ai:1 \.308 步枪 金属被甲弹\(2\/1\/80\) 弹药\/充能充能配置1\/3 物品1001000020/);
        await clickWorldButton(page, 'mainMap');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 70 natural seed 2026 melee bottle refuses durability exhaustion before drawing RNG and keeps world unchanged', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, w: contacted } = await naturalContact(page, 2026);
        let w = contacted;
        const ai = w.creatures.find((c) => c.id === creature.id);
        assert.equal(ai.equipment.inventory.items.length, 17);
        const mode = ai.equipment.equippedAttackMode;
        assert.equal(mode.modeId, 19);
        assert.equal(mode.name, '玻璃瓶');
        assert.equal(mode.type, 0);
        assert.equal(mode.range, 1);
        assert.equal(mode.itemUid, 1001000004);
        const bottle = ai.equipment.inventory.items.find((i) => i.uid === 1001000004);
        assert.equal(bottle.defId, '11.2');
        assert.equal(bottle.durability, 1);
        const actor = w.battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.equal(actor.chargesLeft, null);
        assert.equal(actor.modeChargeProfiles, 0);
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.sides.find((s) => s.actorId === `ai:${creature.id}`).ammo,
            '充能配置0 物品1001000004');
        await clickWorldButton(page, 'mainMap');
        w = (await state(page)).world;
        const before = worldCheckpoint(w);
        const refused = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r),
            [creature.id, rolls()]);
        assert.equal(refused.record.status, 'refused');
        assert.match(refused.record.reason, /AI 武器或部件攻击后耐久耗尽，损坏替换分支尚未结算/);
        assert.equal(refused.record.rngDraws, 0);
        assert.equal(refused.record.stateUnchanged, true);
        assert.equal(refused.exchange, null);
        assert.deepEqual(worldCheckpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 70 natural seed 9 AI death drops generated equipment, real pickup and save/load/refresh preserve ownership', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature, w: contacted } = await naturalContact(page, 9);
        let w = contacted;
        const ai = w.creatures.find((c) => c.id === creature.id);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [creature.id, [...ai.conditions, 197]]);
        const death = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls());
        assert.equal(death.record.status, 'committed', death.record.reason);
        const settle = death.settlement;
        assert.equal(settle.templateId, 2);
        assert.equal(settle.corpseId, 402);
        assert.equal(settle.deathState.fatalConditions.includes(197), true);
        assert.deepEqual(settle.drops.map((d) => [d.defId, d.source, d.placedIn]), [
            ['16.2', 'corpse-treasure', 'ground'],
            ['50.5', 'ai-item', 'ground'],
            ['95.0', 'ai-item', 'ground'],
            ['78.11', 'ai-item', 'ground'],
            ['60.4', 'ai-item', 'ground'],
            ['11.4', 'ai-item', 'ground'],
            ['100.2', 'ai-item', 'ground'],
        ]);
        const aiDrops = settle.drops.filter((d) => d.source === 'ai-item');
        assert.deepEqual(settle.aiItems.rootUids, aiDrops.map((d) => d.uid));
        assert.equal(settle.corpseTreasure.generatedUids.length, 1);
        assert.equal(settle.corpseTreasure.generatedUids[0], settle.drops[0].uid);
        assert.equal(new Set(settle.drops.map((d) => d.uid)).size, 7);
        const weaponDrop = settle.drops.find((d) => d.defId === '60.4');
        assert.ok(weaponDrop);
        assert.equal(weaponDrop.uid, 1001000020);
        w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.creatures.length, 0);
        assert.equal(w.battleLastAIDeath.creatureId, creature.id);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        for (const drop of settle.drops) {
            assert.equal(groundItems(w, groundKey).some((i) => i.uid === drop.uid), true,
                `drop ${drop.defId} placed on tile ground`);
        }
        let audit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(audit.ok, true);
        assert.deepEqual(audit.inventory.invariants, []);
        assert.deepEqual(audit.inventory.duplicateUids, []);
        assert.deepEqual(audit.inventory.danglingParents, []);
        assert.deepEqual(audit.inventory.danglingChildren, []);
        assert.deepEqual(audit.lastAIDeath.invalidDrops, []);
        assert.equal(audit.lastAIDeath.dropCount, 7);
        assert.deepEqual(audit.lastAIDeath.generatedUids, settle.corpseTreasure.generatedUids);
        assert.deepEqual(audit.lastAIDeath.aiRootUids, settle.aiItems.rootUids);
        unplacedOnlyScavengeTokens(w);

        const savedBefore = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(savedBefore.record.status, 'committed', savedBefore.record.reason);
        const rawBefore = savedBefore.save.raw;
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawBefore);
        const parsedBefore = JSON.parse(rawBefore).objSG.snapshot;
        assert.equal(parsedBefore.ai.creatures.length, 0);
        assert.equal(parsedBefore.battle, null);
        assert.ok(parsedBefore.inv.groundContainers.some(([key]) => key === groundKey));
        const beforePickup = worldCheckpoint(w);

        const picked = await openItemsAndDoubleClick(page, weaponDrop.uid);
        w = picked.world;
        assert.equal(picked.meta.source, 'ground');
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === weaponDrop.uid), false,
            'ground container no longer holds the picked AI weapon');
        assert.equal(w.inventory.items.filter((i) => i.uid === weaponDrop.uid).length, 1);
        const pickedItem = w.inventory.items.find((i) => i.uid === weaponDrop.uid);
        assert.notEqual(pickedItem.location.kind, 'none');
        assert.equal(pickedItem.location.kind === 'container' && pickedItem.location.hexKey != null, false);
        await closeInventoryPanel(page);
        w = (await state(page)).world;
        const afterPickup = worldCheckpoint(w);
        const savedAfter = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(savedAfter.record.status, 'committed', savedAfter.record.reason);
        const rawAfter = savedAfter.save.raw;
        assert.notEqual(rawAfter, rawBefore);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawAfter);
        const parsedAfter = JSON.parse(rawAfter).objSG.snapshot;
        assert.equal(parsedAfter.ai.creatures.length, 0);
        assert.equal(parsedAfter.battle, null);
        const afterGround = parsedAfter.inv.groundContainers.find(([key]) => key === groundKey);
        assert.ok(afterGround);
        const afterGroundItem = parsedAfter.inv.items.find(([uid]) => uid === afterGround[1]);
        assert.equal(afterGroundItem[1].contents.includes(weaponDrop.uid), false);
        assert.ok(parsedAfter.inv.items.some(([uid]) => uid === weaponDrop.uid));

        const loadBefore = await page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), rawBefore);
        assert.equal(loadBefore.record.status, 'committed', loadBefore.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), beforePickup, 'loading before-pickup save restores ground drop and exact world');
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === weaponDrop.uid), true);
        assert.equal(w.inventory.items.filter((i) => i.uid === weaponDrop.uid).length, 1);
        assert.equal(w.creatures.length, 0);
        assert.equal(w.battle, null);
        const repick = await openItemsAndDoubleClick(page, weaponDrop.uid);
        w = repick.world;
        assert.equal(repick.meta.source, 'ground');
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === weaponDrop.uid), false);
        assert.equal(w.inventory.items.filter((i) => i.uid === weaponDrop.uid).length, 1);
        await closeInventoryPanel(page);
        w = (await state(page)).world;
        const afterRepick = worldCheckpoint(w);
        const savedRepick = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(savedRepick.record.status, 'committed', savedRepick.record.reason);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), savedRepick.save.raw);

        await page.reload();
        await openWorldSeeded(env, page, 9);
        const loadedAfterRefresh = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadedAfterRefresh.record.status, 'committed', loadedAfterRefresh.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), afterRepick, 'page refresh + load restores exact picked state');
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === weaponDrop.uid), false);
        assert.equal(w.inventory.items.filter((i) => i.uid === weaponDrop.uid).length, 1);
        assert.equal(w.creatures.length, 0);
        assert.equal(w.battle, null);
        audit = await page.evaluate(() => window.__neoPort.debugRewardOwnershipAudit());
        assert.equal(audit.inventory.ok, true);
        assert.deepEqual(audit.inventory.invariants, []);
        assert.deepEqual(audit.inventory.duplicateUids, []);
        unplacedOnlyScavengeTokens(w);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
