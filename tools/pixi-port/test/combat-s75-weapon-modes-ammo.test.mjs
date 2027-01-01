import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded, clickBattlePanelButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openPanel(page, mode = 'items') {
    const key = mode === 'items' ? 'items' : 'conditions';
    const ok = await page.evaluate((k) => window.__neoPort.clickWorldButton(k), key);
    assert.equal(ok, true, `world button ${key} clickable`);
    await page.waitForTimeout(450);
    return state(page);
}

async function waitForPanelItem(page, uid) {
    await page.waitForFunction(
        (u) => window.__neoPort.getState().world?.inventoryUI?.items?.some((i) => i.uid === u),
        uid, { timeout: 5000 });
}

async function dragMouse(page, from, to, opts = {}) {
    if (opts.shift) await page.keyboard.down('Shift');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down({ button: opts.button ?? 'left' });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    if (opts.beforeUp) await opts.beforeUp();
    await page.waitForTimeout(70);
    await page.mouse.up({ button: opts.button ?? 'left' });
    if (opts.shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(220);
}

function invItem(w, uid) { return w.inventory.items.find((i) => i.uid === uid); }
function panelItem(ui, uid) { return ui.items.find((i) => i.uid === uid); }
function panelSlot(ui, slotIndex) { return ui.slotHits.find((s) => s.slotIndex === slotIndex); }
function center(rect) { return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }; }
function hitCenter(item) { return { x: item.hitX + item.hitW / 2, y: item.hitY + item.hitH / 2 }; }

async function clearGround(page) {
    const w = (await state(page)).world;
    const hexKey = `${w.player.hex.x},${w.player.hex.y}`;
    const preExisting = (w.inventory.ground[hexKey]?.items ?? []).map((i) => i.uid);
    if (preExisting.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await state(page)).world.inventory.ground['5,5'].containerUid;
    for (const uid of preExisting) {
        const moved = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(moved.ok, true, JSON.stringify(moved));
    }
}

async function assertInvariants(page) {
    assert.deepEqual(await page.evaluate(() => window.__neoPort.debugInventoryInvariants()), []);
}

async function contactAdjacentCreature(page) {
    const w = (await state(page)).world;
    const tile = w.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile, 'passable adjacent tile available');
    const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
    assert.ok(creature, 'spawn template 1 creature');
    await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id,
        { conditions: conds, asleep: false, sleepDebt: 0, vitals: { blood: 1, immune: 1, pain: 0, coreTemp: 98.6 } }),
        [creature.id, [25, 50, 60, 149, 151, 498, 157, 858]]);
    await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
    await page.waitForFunction(() => window.__neoPort.getState().world?.battle != null);
    const w2 = (await state(page)).world;
    assert.equal(w2.lastMove.result, 'moved', 'real map click entered the occupied tile');
    assert.equal(w2.blocked?.kind, 'combat');
    assert.ok(w2.battleEntry);
    return { creature, tile, w: w2 };
}

const flatRolls = (value = 0.5, count = 700) => new Array(count).fill(value);
const seededRolls = (seed, count = 4000) => {
    let s = seed >>> 0;
    return Array.from({ length: count }, () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    });
};

test('stage 75 real inventory and battle panel: cleaver and rifle, reload/unload, mode switch, range, ammo consumption and wear', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 75);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        await clearGround(page);
        let current = await openPanel(page, 'items');
        w = current.world;
        let ui = w.inventoryUI;
        const spawn = await page.evaluate(() => ({
            cleaver: window.__neoPort.debugSpawnGroundItem('21.3', 1).placed[0],
            rifle: window.__neoPort.debugSpawnGroundItem('60.1', 1).placed[0],
            ammo: window.__neoPort.debugSpawnGroundItem('10.0', 3).uids,
        }));
        for (const uid of [spawn.cleaver, spawn.rifle, ...spawn.ammo]) await waitForPanelItem(page, uid);
        current = await state(page); w = current.world; ui = w.inventoryUI;

        await dragMouse(page, hitCenter(panelItem(ui, spawn.cleaver)), center(panelSlot(ui, 20)));
        current = await state(page); w = current.world; ui = w.inventoryUI;
        assert.deepEqual(invItem(w, spawn.cleaver).location, { kind: 'slot', slotIndex: 20, depth: 0 });
        await dragMouse(page, hitCenter(panelItem(ui, spawn.rifle)), center(panelSlot(ui, 21)));
        current = await state(page); w = current.world; ui = w.inventoryUI;
        assert.deepEqual(invItem(w, spawn.rifle).location, { kind: 'slot', slotIndex: 21, depth: 0 });

        const modes = w.player.attackModes;
        assert.deepEqual(modes.map((m) => m.id), [1, 8, 2, 3, 6]);
        assert.equal(w.player.attackMode.id, 8, 'cleaver (mode 8) auto-selected as strongest loaded weapon');
        const melee = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(8));
        assert.equal(melee.loaded, true);
        assert.equal(melee.chargesLeft, 0);
        assert.equal(melee.durability.degradeCount, 2);
        assert.equal(melee.durability.afterAttack, 0.98);
        assert.equal(melee.canAttack, true);
        const unloaded = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(unloaded.loaded, false);
        assert.equal(unloaded.chargesLeft, 0);
        assert.equal(unloaded.canAttack, false);

        // Reload through the real inventory panel: drag ammo into the rifle's cap box.
        let rifleCap = panelSlot(ui, 21).capBox;
        assert.ok(rifleCap, 'rifle cap box shown in hold slot');
        await dragMouse(page, hitCenter(panelItem(ui, spawn.ammo[0])), { x: rifleCap.x + 10, y: rifleCap.y + 10 });
        current = await state(page); w = current.world; ui = w.inventoryUI;
        assert.equal(invItem(w, spawn.ammo[0]).location.containerUid, spawn.rifle);
        assert.equal(invItem(w, spawn.rifle).contents.includes(spawn.ammo[0]), true);
        let loaded = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(loaded.chargesLeft, 1);
        assert.equal(loaded.loaded, true);
        assert.equal(loaded.canAttack, true);
        assert.equal(w.player.attackMode.id, 8, 'loading ammo does not re-add an already known mode');

        rifleCap = panelSlot(ui, 21).capBox;
        await dragMouse(page, hitCenter(panelItem(ui, spawn.ammo[1])), { x: rifleCap.x + 10, y: rifleCap.y + 10 });
        current = await state(page); w = current.world; ui = w.inventoryUI;
        loaded = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(loaded.chargesLeft, 2);
        assert.equal(invItem(w, spawn.rifle).contents.length, 2);

        // Unload the whole ammo stack from the rifle cap box back to the ground.
        const capItem = ui.items.find((i) => i.uid === spawn.ammo[0] && i.source === 'container');
        assert.ok(capItem);
        const gb = ui.groundBox;
        const capClick = hitCenter(capItem);
        const capGrab = { x: capClick.x - capItem.x, y: capClick.y - capItem.y };
        await dragMouse(page, capClick, { x: gb.x + 300 + capGrab.x, y: gb.y + 300 + capGrab.y });
        current = await state(page); w = current.world; ui = w.inventoryUI;
        assert.equal(invItem(w, spawn.rifle).contents.length, 0);
        for (const uid of spawn.ammo.slice(0, 2)) {
            assert.equal(invItem(w, uid).location.containerUid, gb.containerUid);
            assert.deepEqual([invItem(w, uid).location.x, invItem(w, uid).location.y], [300, 300]);
        }
        loaded = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(loaded.chargesLeft, 0);
        assert.equal(loaded.loaded, false);
        assert.equal(w.player.attackMode.id, 8);
        assert.equal(w.player.attackMode.chargesLeft, null, 'cleaver has no charge profile');

        // Reload both rounds again through the real panel.
        for (const uid of spawn.ammo.slice(0, 2)) {
            current = await state(page); w = current.world; ui = w.inventoryUI;
            const cap = panelSlot(ui, 21).capBox;
            await dragMouse(page, hitCenter(panelItem(ui, uid)), { x: cap.x + 10, y: cap.y + 10 });
        }
        current = await state(page); w = current.world; ui = w.inventoryUI;
        loaded = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(loaded.chargesLeft, 2);
        assert.equal(w.player.attackMode.id, 8);
        assert.equal(w.player.attackMode.chargesLeft, null);
        await assertInvariants(page);

        // Close inventory, select the loaded rifle through the real attack panel button,
        // make real map contact, and open the real battle panel.
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('mainMap')), true);
        await page.waitForTimeout(250);
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp')), true);
        await page.waitForTimeout(200);
        current = await state(page); w = current.world;
        assert.equal(w.player.attackMode.id, 2);
        assert.equal(w.player.attackMode.chargesLeft, 2);
        assert.equal(w.state.conditions.some((c) => c.id === 157), false, 'mode switch outside battle does not add condition 157');
        const { creature } = await contactAdjacentCreature(page);
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 1]), true);
        assert.equal(await page.evaluate(([pl, al]) => window.__neoPort.debugBattleSetLeader(pl, al), [0.9, 0.5]), true);
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('encounter')), true);
        await page.waitForTimeout(250);
        current = await state(page); w = current.world;
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.buttons.amodeUp.visible, true, 'mode buttons stay visible during battle');
        assert.equal(w.buttons.amodeDown.visible, true);
        let side = w.battlePanel.sides.find((s) => s.actorId === 'player');
        assert.equal(side.mode, '.308 步枪 金属被甲弹(2/1/80)');
        assert.equal(side.ammo, '2/1配置');
        assert.equal(side.weaponDurability, 1);
        assert.equal(side.loaded, true);
        assert.equal(side.chargeProfiles, 1);
        assert.match(w.battlePanel.text, /模式与弹药：player \.308 步枪 金属被甲弹\(2\/1\/80\) 弹药\/充能2\/1配置/);
        assert.match(w.battlePanel.text, /武器状态：player 耐久1\.000 弹药已装填 配置1/);
        assert.match(w.battlePanel.text, /近战距离：配对 1；玩家有效 2；玩家模式射程 80/);

        // Range rule through the real panel: pair range 100 exceeds mode range 80.
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 100]), true);
        current = await state(page); w = current.world;
        const outRange = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        assert.equal(outRange.find((o) => o.move.id === '90.41').status, 'unavailable');
        assert.equal(outRange.find((o) => o.move.id === '90.41').reason, 'out-of-range');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'move:90.41').enabled, false);
        assert.match(w.battlePanel.text, /90\.41:unavailable:out-of-range/);
        const beforeRangeRefusal = JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state });
        const rangeRefused = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r),
            flatRolls(0.5));
        assert.equal(rangeRefused.record.status, 'refused');
        assert.match(rangeRefused.record.reason, /out-of-range|行动不可用/);
        assert.equal(rangeRefused.record.rngDraws, 0);
        assert.equal(rangeRefused.record.stateUnchanged, true);
        assert.equal(JSON.stringify({ inv: (await state(page)).world.inventory, battle: (await state(page)).world.battle,
            state: (await state(page)).world.state }), beforeRangeRefusal);

        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 2]), true);
        current = await state(page); w = current.world;
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'move:90.41').enabled, true);

        // Ranged attack through the real battle panel: consumes one round and wears the rifle.
        const rifleBefore = invItem(w, spawn.rifle).durability;
        const ammoBefore = invItem(w, spawn.rifle).contents.slice();
        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), flatRolls(0.5));
        await clickBattlePanelButton(page, 'move:90.41');
        await clickBattlePanelButton(page, 'confirm');
        await page.waitForTimeout(300);
        current = await state(page); w = current.world;
        assert.equal(w.battleRoundLog.length, 1);
        const rangedDischarge = w.battleLastExchange?.discharge;
        assert.equal(rangedDischarge?.degradeCalls, 2, 'ranged wear uses two UseDegrade calls');
        assert.ok(Math.abs(rangedDischarge.weaponDurabilityAfter - (rifleBefore - 0.02)) < 1e-9);
        const rifleAfterRanged = invItem(w, spawn.rifle).durability;
        assert.ok(Math.abs(rifleAfterRanged - (rifleBefore - 0.02 - 0.000001)) < 1e-5,
            'ranged attack wear plus one EndTurn equip degrade tick');
        assert.equal(invItem(w, spawn.rifle).contents.length, ammoBefore.length - 1, 'ranged attack consumes one ammo');
        assert.equal(invItem(w, spawn.rifle).contents.includes(ammoBefore[0]), false);
        assert.equal(w.player.attackMode.id, 2);
        assert.equal(w.player.attackMode.chargesLeft, 1);
        side = w.battlePanel.sides.find((s) => s.actorId === 'player');
        assert.ok(Math.abs(side.weaponDurability - rifleAfterRanged) < 1e-5);
        assert.equal(side.ammo, '1/1配置');
        assert.equal(side.loaded, true);
        assert.match(w.battlePanel.text, /武器状态：player 耐久0\.980 弹药已装填 配置1/);
        assert.equal(w.state.conditions.some((c) => c.id === 157), false);
        assert.equal(w.battle != null, true, 'non-lethal exchange keeps battle open');

        // Switch to cleaver through the real attack-panel button during battle.
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('amodeDown')), true);
        await page.waitForTimeout(200);
        current = await state(page); w = current.world;
        assert.equal(w.player.attackMode.id, 8);
        assert.equal(w.state.conditions.some((c) => c.id === 157), true, 'ChangeAttackMode in battle adds condition 157');
        assert.equal(w.battle.combatants.find((a) => a.id === 'player').conditions.includes(157), true);
        side = w.battlePanel.sides.find((s) => s.actorId === 'player');
        assert.equal(side.mode, '菜刀(8/0/1)');
        assert.ok(Math.abs(side.weaponDurability - 0.999999) < 1e-9, 'one EndTurn equip degrade tick on the equipped cleaver');
        assert.equal(side.ammo, '无充能');
        assert.equal(side.loaded, true);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'move:90.33').enabled, true);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'move:90.41').enabled, false,
            'ranged attack unavailable while melee mode selected');
        const cleaverBefore = invItem(w, spawn.cleaver).durability;

        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), seededRolls(75));
        await clickBattlePanelButton(page, 'move:90.33');
        await page.waitForTimeout(150);
        await clickBattlePanelButton(page, 'confirm');
        await page.waitForTimeout(300);
        current = await state(page); w = current.world;
        assert.ok(w.battleLastResponse);
        assert.equal(w.battleRoundLog.length, 2);
        const cleaverAfter = invItem(w, spawn.cleaver).durability;
        const meleeDischarge = w.battleLastExchange?.discharge;
        assert.equal(meleeDischarge?.degradeCalls, 2, 'melee wear uses two UseDegrade calls');
        assert.equal(meleeDischarge?.extraDegrade, true);
        assert.ok(Math.abs(meleeDischarge.weaponDurabilityAfter - (cleaverBefore - 0.02)) < 1e-6);
        assert.ok(Math.abs(cleaverAfter - (cleaverBefore - 0.02 - 0.000001)) < 1e-5,
            JSON.stringify({ cleaverBefore, cleaverAfter }));
        assert.equal(invItem(w, spawn.rifle).contents.length, 1, 'melee attack does not consume rifle ammo');
        assert.equal(w.player.attackMode.id, 8);
        assert.equal(w.state.conditions.some((c) => c.id === 157), false, 'condition 157 expires in EndDMTurn');
        assert.equal(w.battlePanel.open, true);
        assert.match(w.battlePanel.text, /武器状态：player 耐久0\.980 弹药已装填 配置0/);

        // Switch back to rifle: the panel refreshes mode, ammo and wear while condition 157 is active.
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp')), true);
        await page.waitForTimeout(200);
        current = await state(page); w = current.world;
        assert.equal(w.player.attackMode.id, 2);
        assert.equal(w.player.attackMode.chargesLeft, 1);
        assert.equal(w.state.conditions.some((c) => c.id === 157), true);
        side = w.battlePanel.sides.find((s) => s.actorId === 'player');
        assert.equal(side.mode, '.308 步枪 金属被甲弹(2/1/80)');
        assert.ok(Math.abs(side.weaponDurability - (rifleAfterRanged - 0.000001)) < 1e-5,
            'one more EndTurn equip degrade tick after the melee turn');
        assert.equal(side.ammo, '1/1配置');
        assert.equal(side.loaded, true);
        assert.match(w.battlePanel.text, /模式与弹药：player \.308 步枪 金属被甲弹\(2\/1\/80\) 弹药\/充能1\/1配置/);
        await assertInvariants(page);
        await assertInvariants(page);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('stage 75 validation, range and ammo shortage refusals, weapon break replacement and failure retry RNG', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 75);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        await clearGround(page);
        const created = await page.evaluate(() => ({
            cleaver: window.__neoPort.debugCreateItemForTest('21.3'),
            rifle: window.__neoPort.debugCreateItemForTest('60.1'),
            ammo: window.__neoPort.debugCreateItemForTest('10.0', 3),
        }));
        const cleaverUid = created.cleaver[0];
        const rifleUid = created.rifle[0];
        const ammoUids = created.ammo;
        assert.equal(ammoUids.length, 3);
        assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), cleaverUid)).ok);
        assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 21), rifleUid)).ok);
        for (const uid of ammoUids.slice(0, 2)) {
            assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }),
                [uid, rifleUid])).ok);
        }
        assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToGround(u), ammoUids[2])).ok);
        w = (await state(page)).world;
        assert.equal(w.buttons.amodeUp.visible, true);
        for (let i = 0; i < 5; i++) {
            w = (await state(page)).world;
            if (w.player.attackMode.id === 2) break;
            assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp')), true);
            await page.waitForTimeout(150);
        }
        w = (await state(page)).world;
        assert.equal(w.player.attackMode.id, 2);

        const melee = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(8));
        assert.equal(melee.source, 'item');
        assert.equal(melee.itemDefId, '21.3');
        assert.equal(melee.durability.degradeCount, 2);
        assert.equal(melee.durability.afterAttack, 0.98);
        assert.equal(melee.charges.length, 0);
        assert.equal(melee.chargesLeft, 0);
        assert.equal(melee.loaded, true);
        assert.equal(melee.canAttack, true);
        assert.deepEqual(melee.issues, []);

        const ranged = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(ranged.itemDefId, '60.1');
        assert.equal(ranged.durability.degradeCount, 2);
        assert.equal(ranged.durability.afterAttack, 0.98);
        assert.equal(ranged.charges[0].profileId, 4);
        assert.equal(ranged.charges[0].itemId, '10.0');
        assert.equal(ranged.charges[0].required, 1);
        assert.equal(ranged.charges[0].available, 2);
        assert.equal(ranged.chargesLeft, 2);
        assert.equal(ranged.loaded, true);
        assert.equal(ranged.canAttack, true);
        assert.deepEqual(ranged.issues, []);

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(87));
        let trained = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(trained.durability.degradeCount, 1);
        assert.equal(trained.durability.afterAttack, 0.99);
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(87));
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(50));
        const trainedMelee = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(8));
        assert.equal(trainedMelee.durability.degradeCount, 1);
        assert.equal(trainedMelee.durability.afterAttack, 0.99);
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(50));

        const { creature } = await (async () => {
            w = (await state(page)).world;
            const { x, y } = w.player.hex;
            const c = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
                [1, x, y]);
            await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id,
                { conditions: conds, asleep: false, sleepDebt: 0, vitals: { blood: 1, immune: 1, pain: 0, coreTemp: 98.6 } }),
                [c.id, [25, 50, 60, 149, 151, 498, 157, 858]]);
            return { creature: c };
        })();
        const battleCreated = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(battleCreated.record.status, 'committed', battleCreated.record.reason);
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 2]), true);
        w = (await state(page)).world;
        const hitPreview = w.battlePanel.hitPreview;
        assert.ok(hitPreview && hitPreview.chance != null);
        const missRoll = Math.min(0.999999, hitPreview.chance + 0.01);
        const missRolls = new Array(700).fill(0.5);
        missRolls[0] = 0.5;
        missRolls[1] = missRoll;

        // Out-of-range refusal with zero RNG draws and full state restoration.
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 100]), true);
        w = (await state(page)).world;
        const outBefore = JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state, turns: w.turns });
        const outRefused = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r),
            [flatRolls(0.5)]);
        assert.equal(outRefused.record.status, 'refused');
        assert.match(outRefused.record.reason, /out-of-range|行动不可用/);
        assert.equal(outRefused.record.rngDraws, 0);
        assert.equal(outRefused.record.stateUnchanged, true);
        assert.equal(outRefused.exchange, null);
        w = (await state(page)).world;
        assert.equal(JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state, turns: w.turns }), outBefore);
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, 2]), true);

        // Failure retry random stream: two faults roll back, retry consumes the same draws.
        w = (await state(page)).world;
        const beforeFault = { inv: w.inventory, battle: w.battle, state: w.state, creatures: w.creatures,
            battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange };
        let faultDraws = 0;
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r, { fault: f }),
                [missRolls, fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.rngCommitted, 0, fault);
            assert.equal(failed.record.rngCursor, 0, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.check, null, fault);
            assert.equal(failed.exchange, null, fault);
            faultDraws = failed.record.rngDraws;
            w = (await state(page)).world;
            const afterFault = { inv: w.inventory, battle: w.battle, state: w.state, creatures: w.creatures,
                battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange };
            for (const key of Object.keys(beforeFault)) {
                assert.equal(JSON.stringify(afterFault[key]), JSON.stringify(beforeFault[key]), `${fault}:${key}`);
            }
        }
        const retry = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r),
            [missRolls]);
        assert.equal(retry.record.status, 'committed', retry.record.reason);
        assert.equal(retry.record.rngDraws, faultDraws, 'retry consumes the same random stream as the failed attempts');
        assert.equal(retry.record.rngCommitted, retry.record.rngDraws);
        assert.equal(retry.exchange.rolls.length, retry.exchange.draws);
        assert.equal(retry.check.success, false, 'miss attack fails without wounding target');
        assert.equal(retry.exchange.attack, null);
        assert.equal(retry.exchange.discharge.weaponDurabilityAfter, 0.98);
        assert.equal(retry.exchange.discharge.chargesRemoved.length, 1);
        w = (await state(page)).world;
        assert.equal(invItem(w, rifleUid).durability, 0.98);
        assert.equal(invItem(w, rifleUid).contents.length, 1);
        assert.equal(w.player.attackMode.chargesLeft, 1);

        // Ammo shortage refuses with zero draws; unloading via real inventory API restores.
        const remainingAmmo = invItem(w, rifleUid).contents[0];
        assert.ok((await page.evaluate(([u]) => window.__neoPort.debugMoveItemToGround(u), [remainingAmmo])).ok);
        w = (await state(page)).world;
        assert.equal(w.player.attackMode.chargesLeft, 0);
        const shortageBefore = JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state });
        const shortage = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r),
            [flatRolls(0.5)]);
        assert.equal(shortage.record.status, 'refused');
        assert.match(shortage.record.reason, /charges|弹药/);
        assert.equal(shortage.record.rngDraws, 0);
        assert.equal(shortage.record.stateUnchanged, true);
        w = (await state(page)).world;
        assert.equal(JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state }), shortageBefore);
        assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }),
            [remainingAmmo, rifleUid])).ok);

        // Weapon break: attack may reduce durability to 0; EndTurn replaces it, faults roll back.
        assert.equal(await page.evaluate((u) => window.__neoPort.debugSetItemDurabilityForTest(u, 0.01), rifleUid), true);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(87));
        const breakValid = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(breakValid.durability.current, 0.01);
        assert.equal(breakValid.durability.afterAttack, 0);
        assert.equal(breakValid.durability.wouldBreak, true);
        assert.equal(breakValid.resolution, 'known');
        assert.equal(breakValid.canAttack, true);
        assert.equal(breakValid.issues.some((i) => i.code === 'weapon-break-pending'), true);
        assert.match(breakValid.reason, /EndTurn 执行损坏替换/);

        const breakBefore = JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state });
        const breakAttack = await page.evaluate(([r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r),
            [missRolls]);
        assert.equal(breakAttack.record.status, 'committed', breakAttack.record.reason);
        assert.equal(breakAttack.check.success, false, 'break attack misses so the target stays alive for EndTurn');
        assert.equal(breakAttack.exchange.discharge.weaponDurabilityAfter, 0);
        assert.equal(breakAttack.exchange.discharge.degradeCalls, 1);
        w = (await state(page)).world;
        assert.equal(invItem(w, rifleUid).durability, 0);
        assert.ok(invItem(w, rifleUid), 'weapon remains at 0 until EndTurn replacement');
        assert.equal(invItem(w, rifleUid).contents.length, 0, 'attack consumed the reloaded round');
        assert.notEqual(JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state }), breakBefore);
        await assertInvariants(page);

        // Fault during EndDMTurn restores the 0-durability weapon; retry replaces it.
        const endTurnBefore = JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state, date: w.date, turns: w.turns });
        const endTurnFault = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r, { fault: 'apply-throw' }),
            flatRolls(0.5));
        assert.equal(endTurnFault.record.status, 'rolled-back');
        assert.equal(endTurnFault.record.rngCommitted, 0);
        w = (await state(page)).world;
        assert.equal(JSON.stringify({ inv: w.inventory, battle: w.battle, state: w.state, date: w.date, turns: w.turns }), endTurnBefore);
        assert.equal(invItem(w, rifleUid).durability, 0);

        const endTurn = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), flatRolls(0.5));
        assert.equal(endTurn.record.status, 'committed', endTurn.record.reason);
        w = (await state(page)).world;
        assert.equal(invItem(w, rifleUid), undefined, 'broken rifle replaced by empty degrade table 3');
        assert.ok(invItem(w, cleaverUid));
        assert.equal(w.player.attackModes.some((m) => m.id === 2), false);
        assert.equal(w.player.attackMode.id, 8, 'remaining cleaver becomes the fallback attack mode');
        const missingMode = await page.evaluate(() => window.__neoPort.debugValidatePlayerAttackMode(2));
        assert.equal(missingMode.source, 'missing');
        assert.equal(missingMode.canAttack, false);
        await assertInvariants(page);
        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});
