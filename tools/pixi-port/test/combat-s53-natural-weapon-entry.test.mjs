import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { clickWorldButton, clickBattlePanelButton, rewindInitialRestockRng } from './r3-helpers.mjs';
import { worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const SKILLS = ['91.3', '91.8', '91.9', '91.5'];
const dateHours = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

async function openWorldWithSkills(page, seed = 2026) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    for (const id of SKILLS) {
        const s = await state(page);
        const it = s.newGame.boxes.availSkills.items.find((i) => i.id === id);
        assert.ok(it, `newgame skill ${id} available`);
        await click(it.x + it.width / 2, it.y + it.height / 2);
    }
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') {
        b = s.newGame.buttons.confirm;
        await click(b.x + b.width / 2, b.y + b.height / 2);
    }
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
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                window.__seedCalls = 0;
                Math.random = () => {
                    window.__seedCalls += 1;
                    v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
                    return v / 4294967296;
                };
            }, seed);
        }
    }
    await rewindInitialRestockRng(page, seed);
    return (await state(page)).world;
}

const stableWorld = (w) => {
    const cp = worldCheckpoint(w);
    delete cp.messages;
    delete cp.unsupported;
    return cp;
};

const assertNaturalActors = (w) => {
    const player = w.battle.combatants.find((a) => a.id === 'player');
    const ai = w.battle.combatants.find((a) => a.id.startsWith('ai:'));
    assert.ok(player && ai);
    assert.equal(player.modeId, 1, 'natural player base mode is 拳头');
    assert.equal(player.modeType, 0);
    assert.equal(player.modeRange, 1);
    assert.equal(player.modeItemUid, null, 'natural player has no weapon fixture');
    assert.equal(player.equipped, true);
    assert.equal(player.chargesLeft, null);
    assert.equal(player.modeChargeProfiles, 0);
    assert.equal(player.modeMorale, 0.05);
    assert.equal(ai.modeId, 7, 'natural dogman base mode is 爪子');
    assert.equal(ai.modeType, 0);
    assert.equal(ai.modeRange, 1);
    assert.equal(ai.modeItemUid, null);
    assert.equal(ai.equipped, true);
    assert.equal(ai.chargesLeft, null);
    assert.equal(ai.modeChargeProfiles, 0);
    assert.equal(ai.modeMorale, 0.5);
    assert.ok(Math.abs(player.armorCut - 0.12) < 1e-9, 'shirt condition 19 armor cut total');
    assert.ok(Math.abs(player.armorBlunt - 0.06) < 1e-9, 'shirt condition 19 armor blunt total');
    assert.equal(player.armorResolution, 'known');
    assert.ok(Math.abs(player.encumberance - 0.165) < 1e-9, 'natural starting equipment weight');
    assert.ok(Math.abs(ai.armorCut - 3) < 1e-9, 'natural condition 38 coat armor cut total');
    assert.ok(Math.abs(ai.armorBlunt - 1) < 1e-9, 'natural condition 38 coat armor blunt total');
    assert.equal(ai.armorResolution, 'known');
    assert.equal(ai.encumberance, 0);
    const pair = w.battle.pairs.find((p) => p.us === 'player');
    assert.ok(pair && Number.isFinite(pair.range));
    assert.ok(pair.range >= w.battle.tile.minRange && pair.range <= w.battle.tile.maxRange);
    return { player, ai, pair };
};

test('stage 53 natural contact without weapon fixture establishes natural modes/ammo/range/armor/weight, panel preflight and first round transaction', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldWithSkills(page, 2026);
        assert.equal(w.player.attackMode.id, 1);
        assert.equal(w.player.attackMode.name, '拳头');
        assert.equal(w.player.attackMode.itemUid, null);
        assert.equal(w.inventory.items.some((item) => item.defId === '21.3'), false, 'no weapon fixture in natural inventory');
        assert.deepEqual(w.inventory.items.filter((item) => item.location.kind === 'slot' && (item.location.slotIndex ?? 0) < 100)
            .map((item) => [item.defId, item.uid, item.location.slotIndex]).sort((a, b) => a[1] - b[1]), [
            ['78.4', 1, 11], ['88.0', 2, 23], ['89.0', 3, 5],
        ]);
        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
        assert.ok(creature);
        const naturalConditions = (await state(page)).world.creatures.find((c) => c.id === creature.id).conditions;
        assert.ok(naturalConditions.includes(473) && naturalConditions.includes(492), 'natural dogman conditions untouched');
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().world?.battle != null);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.equal(w.blocked.kind, 'combat');
        const aiCreature = w.creatures.find((c) => c.id === creature.id);
        assert.equal(aiCreature.equipment.templateId, 1);
        assert.equal(aiCreature.equipment.inventory.items.length, 0);
        assert.deepEqual(aiCreature.equipment.attackModes.map((m) => m.modeId), [7]);
        assert.equal(aiCreature.equipmentUnresolved, false);
        assert.equal(aiCreature.startingTreasureUnresolved, false);
        assert.deepEqual([...aiCreature.conditions], naturalConditions);
        const { pair } = assertNaturalActors(w);

        const beforePanel = stableWorld(w);
        await page.evaluate(() => {
            window.__s53OrigRandom = Math.random;
            window.__s53Calls = 0;
            Math.random = () => { window.__s53Calls += 1; return window.__s53OrigRandom(); };
        });
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.equal(await page.evaluate(() => window.__s53Calls), 0, 'opening natural battle panel consumes no RNG');
        await page.evaluate(() => { Math.random = window.__s53OrigRandom; });
        assert.deepEqual(stableWorld(w), beforePanel, 'opening natural battle panel changes no world state');
        const playerSide = w.battlePanel.sides.find((s) => s.actorId === 'player');
        const aiSide = w.battlePanel.sides.find((s) => s.actorId === `ai:${creature.id}`);
        assert.ok(playerSide && aiSide);
        assert.equal(playerSide.mode, '拳头(1/0/1)');
        assert.equal(playerSide.ammo, '无充能');
        assert.ok(Math.abs(playerSide.armorCut - 0.12) < 1e-9);
        assert.ok(Math.abs(playerSide.armorBlunt - 0.06) < 1e-9);
        assert.equal(playerSide.armorResolution, 'known');
        assert.ok(Math.abs(playerSide.encumberance - 0.165) < 1e-9);
        assert.equal(aiSide.mode, '爪子(7/0/1)');
        assert.equal(aiSide.ammo, '充能配置0');
        assert.ok(Math.abs(aiSide.armorCut - 3) < 1e-9);
        assert.ok(Math.abs(aiSide.armorBlunt - 1) < 1e-9);
        assert.equal(aiSide.armorResolution, 'known');
        assert.equal(aiSide.encumberance, 0);
        for (const pattern of [/模式与弹药：/, /近战距离：/, /护甲\/负重：/, /可用动作：/, /阻断：/,
            /player 拳头\(1\/0\/1\)/, /ai:\d+ 爪子\(7\/0\/1\)/, /护甲切0\.12\/钝0\.06/, /负重0\.165kg/,
            /ai:\d+ 护甲切3\.00\/钝1\.00/]) {
            assert.match(w.battlePanel.text, pattern);
        }
        assert.equal(w.battlePanel.hitPreview.readOnly, true);
        assert.equal(w.battlePanel.hitPreview.pairRange, pair.range);
        assert.equal(w.battlePanel.hitPreview.effectiveRange, pair.range);
        assert.equal(w.battlePanel.hitPreview.type, 0);
        assert.equal(typeof w.battlePanel.hitPreview.chance, 'number');
        const button = (key) => w.battlePanel.buttons.find((b) => b.key === key);
        assert.equal(button('move:90.70').enabled, true, 'natural wait action available');
        assert.equal(button('move:90.33').enabled, false, 'melee attack blocked until natural range allows it');
        assert.equal(button('move:90.35'), undefined, 'unsupported battle move is not offered');
        assert.match(w.battlePanel.text, /90\.33:unavailable/);

        const beforeRefused = stableWorld(w);
        const refused = await page.evaluate(() => window.__neoPort.debugCombatTransactionResponse('90.35', []));
        assert.equal(refused.record.kind, 'battle-response');
        assert.equal(refused.record.status, 'refused');
        assert.equal(refused.record.applied, false);
        assert.equal(refused.record.rngDraws, 0);
        assert.equal(refused.record.stateUnchanged, true);
        assert.match(refused.record.reason, /未启用|仅结算/);
        assert.equal(refused.response, null);
        w = (await state(page)).world;
        assert.deepEqual(stableWorld(w), beforeRefused, 'unsupported move refusal leaves map/battle unchanged');

        const beforeRound = w;
        const txBefore = w.battleDebug.transactionCount;
        await clickBattlePanelButton(page, 'move:90.70');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.70');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.equal(w.battleDebug.transactionCount, txBefore, 'panel selection does not create transaction');
        await clickBattlePanelButton(page, 'confirm');
        await page.waitForFunction((prev) => {
            const world = window.__neoPort.getState().world;
            return world?.battleDebug?.lastTransaction?.kind === 'battle-response' &&
                (world.battleDebug.lastTransaction.sequence ?? 0) > prev;
        }, txBefore);
        w = (await state(page)).world;
        const rec = w.battleDebug.lastTransaction;
        assert.equal(rec.kind, 'battle-response');
        assert.equal(rec.status, 'committed', rec.reason);
        assert.equal(rec.applied, true);
        assert.ok(rec.rngDraws > 0);
        assert.equal(rec.rngCommitted, rec.rngDraws);
        assert.equal(w.battleDebug.transactionCount, txBefore + 1);
        assert.equal(w.turns, beforeRound.turns + 1);
        assert.ok(Math.abs(dateHours(w.date) - dateHours(beforeRound.date) - 0.01) < 1e-6);
        assert.equal(w.state.alive, true);
        assert.ok(w.battle, 'non-lethal natural first round keeps battle open');
        assert.equal(w.battle.roundsResolved, 1);
        assert.equal(w.battleRoundLog.length, beforeRound.battleRoundLog.length + 1);
        const round = w.battleRoundLog[w.battleRoundLog.length - 1];
        assert.equal(round.moveId, '90.70');
        assert.equal(round.draws, rec.rngDraws);
        assert.equal(round.encounterId, 236);
        assert.ok(w.battleLastResponse);
        assert.equal(w.battleLastResponse.moveId, '90.70');
        assert.equal(w.battleLastResponse.endDmTurn.hours, 0.01);
        assert.ok(w.battleLastResponse.exchange);
        assert.deepEqual(w.battle.combatants.map((a) => a.id).sort(), ['ai:' + creature.id, 'player']);
        assertNaturalActors(w);
        assert.deepEqual(w.inventory.items.filter((item) => item.location.kind === 'slot' && (item.location.slotIndex ?? 0) < 100)
            .map((item) => item.defId).sort(), ['78.4', '88.0', '89.0']);
        assert.equal(w.inventory.items.some((item) => item.defId === '21.3'), false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 53 failed natural contacts (multi-AI and unsupported template 3) keep map and save unchanged, then a valid contact still works', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldWithSkills(page, 2026);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const savedRaw = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        assert.ok(typeof savedRaw === 'string' && savedRaw.length > 0);
        const tiles = w0.ring1.filter((t) => t.passable && !t.barterTile).slice(0, 3);
        assert.equal(tiles.length, 3, 'three passable adjacent tiles available');
        const [multiTile, badTile, goodTile] = tiles;
        for (let i = 0; i < 2; i++) {
            assert.ok(await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [multiTile]));
        }
        const beforeMulti = (await state(page)).world;
        const beforeMultiStable = stableWorld(beforeMulti);
        await page.mouse.click(multiTile.screenX + 50, multiTile.screenY + 38);
        await page.waitForFunction(() => {
            const world = window.__neoPort.getState().world;
            return world?.lastMove?.result === 'rejected' || world?.battle != null;
        });
        let w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'unsupported-contact');
        assert.match(w.lastMove.message, /同格接触无法由当前正式战斗响应处理/);
        assert.match(w.lastMove.message, /完整回滚/);
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(w.pendingEncounters, []);
        assert.deepEqual(stableWorld(w), beforeMultiStable, 'multi-AI failure leaves map/world unchanged');
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), savedRaw, 'multi-AI failure leaves save unchanged');

        const bad = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(3, t.col, t.row, []), [badTile]);
        assert.ok(bad);
        const beforeBad = (await state(page)).world;
        const beforeBadStable = stableWorld(beforeBad);
        await page.mouse.click(badTile.screenX + 50, badTile.screenY + 38);
        await page.waitForFunction(() => {
            const world = window.__neoPort.getState().world;
            return world?.lastMove?.result === 'rejected';
        });
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'rejected');
        assert.equal(w.lastMove.reason, 'unsupported-contact');
        assert.match(w.lastMove.message, /AI 初始 treasure、装备与 EquipBestWeapon 未能实例化/);
        assert.match(w.lastMove.message, /模板 3/);
        assert.match(w.lastMove.message, /完整回滚/);
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(stableWorld(w), beforeBadStable, 'unsupported template failure leaves map/world unchanged');
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), savedRaw, 'unsupported template failure leaves save unchanged');
        const badCreature = w.creatures.find((c) => c.id === bad.id);
        assert.equal(badCreature.equipment, null);
        assert.equal(badCreature.equipmentUnresolved, true);
        assert.equal(badCreature.startingTreasureUnresolved, true);

        const good = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [goodTile]);
        assert.ok(good);
        await page.mouse.click(goodTile.screenX + 50, goodTile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().world?.battle != null);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.equal(w.blocked.kind, 'combat');
        assert.deepEqual(w.player.hex, { x: goodTile.col, y: goodTile.row });
        assert.deepEqual(w.battle.combatants.map((a) => a.id).sort(), ['ai:' + good.id, 'player']);
        assertNaturalActors(w);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
