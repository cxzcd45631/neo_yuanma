import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton, clickBattlePanelButton } from './r3-helpers.mjs';
import { worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const PRIORITY = ['90.33', '90.36', '90.40', '90.32', '90.34', '90.70', '90.50'];
const MAX_ROUNDS = 45;
const hoursOf = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

async function openItemsAndDoubleClick(page, uid) {
    await clickWorldButton(page, 'items');
    await page.waitForFunction((target) => {
        const ui = window.__neoPort.getState().world?.inventoryUI;
        return ui?.mode === 'items' && ui.items.some((item) => item.uid === target);
    }, uid, { timeout: 10000 });
    await page.waitForTimeout(500);
    let w = (await state(page)).world;
    const meta = w.inventoryUI.items.find((item) => item.uid === uid);
    assert.ok(meta, `item ${uid} visible in item UI`);
    const x = meta.hitX + meta.hitW / 2;
    const y = meta.hitY + meta.hitH / 2;
    await page.mouse.dblclick(x, y);
    await page.waitForTimeout(300);
    w = (await state(page)).world;
    return { meta, world: w };
}

async function closeInventoryPanel(page) {
    const w = (await state(page)).world;
    if (w.inventoryUI.mode !== 'none') {
        const ok = await page.evaluate(() => window.__neoPort.clickWorldButton('mainMap'));
        assert.equal(ok, true);
        await page.waitForTimeout(150);
    }
    const after = (await state(page)).world;
    assert.equal(after.inventoryUI.mode, 'none');
}

function groundItems(w, hexKey) {
    return w.inventory.ground[hexKey]?.items ?? [];
}

test('R4-06 fixed-seed real panel victory drops carryable corpse once; item UI pickup, before/after saves, reload and page refresh continue play', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        const weaponUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('21.3')))[0];
        const equipped = await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), weaponUid);
        assert.equal(equipped.ok, true);
        for (let i = 0; i < 5; i++) {
            w = (await state(page)).world;
            if (w.player.attackMode.id === 8) break;
            await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
        }
        w = (await state(page)).world;
        assert.equal(w.player.attackMode.id, 8);
        assert.equal(w.player.attackMode.name, '菜刀');
        assert.equal(w.player.attackMode.type, 0);
        assert.equal(w.player.attackMode.range, 1);
        assert.equal(w.player.attackMode.damageCut, 1.2);

        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
        await page.evaluate(([id]) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), [creature.id]);
        const worldBeforeContact = w;
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.ok(w.battle);
        assert.deepEqual(w.battle.combatants.map((a) => a.id).sort(), [`ai:${creature.id}`, 'player']);
        const enemyEquipment = w.creatures.find((c) => c.id === creature.id).equipment;
        assert.ok(enemyEquipment);
        assert.equal(enemyEquipment.equippedAttackMode.modeId, 7);
        assert.equal(w.player.attackMode.itemUid, weaponUid);

        const rounds = [];
        let finalResponse = null;
        let victory = false;
        for (let round = 1; round <= MAX_ROUNDS; round++) {
            const st = await state(page);
            assert.ok(st.world, `round ${round}: world remains alive`);
            assert.equal(st.phase, 'world');
            w = st.world;
            if (!w.battle) {
                victory = !!w.battleLastAIDeath && !w.creatures.some((c) => c.id === creature.id) && w.state.alive === true;
                break;
            }
            if (!w.battlePanel.open) {
                const eb = w.buttons.encounter;
                assert.ok(eb && eb.visible);
                await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
                w = (await state(page)).world;
                assert.equal(w.battlePanel.open, true);
            }
            const enabled = w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:'))
                .map((b) => b.key.slice(5));
            const ordered = [...PRIORITY.filter((id) => enabled.includes(id)),
                ...enabled.filter((id) => !PRIORITY.includes(id))];
            assert.ok(ordered.length > 0, `round ${round}: legal battle action exists`);
            const prevSeq = w.battleDebug.lastTransaction?.sequence ?? 0;
            const turnsBefore = w.turns;
            const dateBefore = w.date;
            let committed = null;
            const attempts = [];
            for (const id of ordered) {
                await clickBattlePanelButton(page, `move:${id}`);
                await clickBattlePanelButton(page, 'confirm');
                const st2 = await state(page);
                assert.ok(st2.world, `round ${round} ${id}: world remains alive`);
                const tx = st2.world.battleDebug.lastTransaction;
                assert.ok(tx && tx.sequence > prevSeq, `round ${round} ${id}: new transaction recorded`);
                attempts.push([id, tx.status, tx.reason]);
                if (tx.status === 'committed') { committed = id; break; }
            }
            assert.ok(committed, `round ${round}: an action commits; attempts=${JSON.stringify(attempts)}`);
            w = (await state(page)).world;
            assert.equal(w.turns, turnsBefore + 1);
            assert.ok(hoursOf(w.date) > hoursOf(dateBefore));
            const resp = w.battleLastResponse;
            finalResponse = resp;
            const ex = resp.exchange;
            const playerAttack = ex.actions.find((a) => a.kind === 'battle-attack');
            const aiAttack = ex.actions.find((a) => a.kind === 'battle-ai-attack');
            const ai = w.creatures.find((c) => c.id === creature.id);
            rounds.push({
                round, move: committed, enabled, attempts,
                actions: ex.actions.map((a) => [a.actorId, a.moveId, a.kind, a.status]),
                aiMove: ex.aiMoveId, aiOrder: ex.aiOrder,
                range: w.battle?.pairs.find((p) => p.us === 'player')?.range ?? null,
                playerAttack: playerAttack ? {
                    moveId: playerAttack.moveId, success: playerAttack.exchange?.success ?? null,
                    wound: playerAttack.exchange?.attack?.wound ? {
                        slotId: playerAttack.exchange.attack.wound.slotId,
                        cut: playerAttack.exchange.attack.wound.cut,
                        blunt: playerAttack.exchange.attack.wound.blunt,
                    } : null,
                } : null,
                aiAttack: aiAttack ? {
                    moveId: aiAttack.moveId, success: aiAttack.aiAttack?.success ?? null,
                    wound: aiAttack.aiAttack?.attack?.wound ? {
                        slotId: aiAttack.aiAttack.attack.wound.slotId,
                        cut: aiAttack.aiAttack.attack.wound.cut,
                        blunt: aiAttack.aiAttack.attack.wound.blunt,
                    } : null,
                } : null,
                playerBlood: w.vitals.blood,
                aiBlood: ai?.vitals?.blood ?? null,
                aiWounds: ai?.wounds?.slots?.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0)
                    .map((s) => [s.slotId, s.cut, s.blunt, s.bleed]) ?? [],
                aiDeath: ex.actions.some((a) => a.aiDeath) || !!resp.endDmTurn.aiDeath,
                turns: w.turns, roundsResolved: w.battle?.roundsResolved ?? null,
                battleClosed: w.battle === null,
            });
            if (!w.battle) {
                victory = !!w.battleLastAIDeath && !w.creatures.some((c) => c.id === creature.id) && w.state.alive === true;
                break;
            }
        }
        assert.equal(victory, true, `player victory reached; rounds=${rounds.length} last=${JSON.stringify(rounds.at(-1))}`);
        w = (await state(page)).world;
        assert.equal(w.state.alive, true);
        assert.ok(w.vitals.blood > 0);
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        const death = w.battleLastAIDeath;
        assert.ok(death);
        assert.equal(death.creatureId, creature.id);
        assert.equal(death.templateId, 1);
        assert.equal(death.corpseId, 396);
        assert.equal(death.battleAfter.closed, true);
        assert.deepEqual(death.steps.map((s) => s.step), [
            'death-state', 'remove-ai', 'generate-treasure', 'drop-items',
            'capacity', 'cleanup-battle', 'update-world',
        ]);
        assert.equal(death.postCombat.condition376Added, true);
        assert.equal(death.corpseTreasure.tableId, 396);
        assert.deepEqual(death.corpseTreasure.generated.map((i) => i.defId), ['16.1']);
        const dropUids = death.drops.map((d) => d.uid);
        assert.equal(new Set(dropUids).size, dropUids.length);
        assert.equal(death.drops.length, 1);
        const corpseDrop = death.drops[0];
        assert.equal(corpseDrop.defId, '16.1');
        assert.equal(corpseDrop.source, 'corpse-treasure');
        assert.equal(corpseDrop.placedIn, 'ground');
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        const groundBeforePickup = groundItems(w, groundKey);
        assert.equal(groundBeforePickup.filter((i) => i.uid === corpseDrop.uid).length, 1);
        assert.equal(groundBeforePickup.filter((i) => i.defId === '16.1').length, 1);
        assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        assert.equal(w.state.activeConditionIds.includes(194), false);
        assert.equal(w.battleRoundLog.length, rounds.length);
        assert.equal(w.battleRoundLog.at(-1).battleClosed, true);
        assert.equal(w.battleRoundLog.at(-1).encounterId, 0);
        assert.equal(w.battleRoundLog.at(-1).roundsAfter, null);
        assert.ok(w.messages.some((m) => m.text.includes('狗人') && m.text.includes('死亡')));
        const finalRound = rounds.at(-1);
        assert.ok(finalRound.aiDeath || finalRound.playerAttack?.wound || finalRound.aiAttack?.wound,
            'final round records actual attack/wound or end-of-turn death');
        const finalResp = finalResponse;
        assert.ok(finalResp);
        assert.ok(finalResp.endDmTurn.aiDeath || finalResp.exchange.actions.some((a) => a.aiDeath));
        const knifeAfter = w.inventory.items.find((i) => i.uid === weaponUid);
        assert.ok(knifeAfter);
        assert.ok(knifeAfter.durability > 0 && knifeAfter.durability <= 1);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);

        if (w.battlePanel.open) {
            await clickWorldButton(page, 'mainMap');
            await page.waitForTimeout(120);
        }
        w = (await state(page)).world;
        const beforePickupCheckpoint = worldCheckpoint(w);
        const savedBefore = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(savedBefore.record.status, 'committed', savedBefore.record.reason);
        const rawBefore = savedBefore.save.raw;
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawBefore);
        const parsedBefore = JSON.parse(rawBefore).objSG.snapshot;
        assert.equal(parsedBefore.ai.creatures.length, 0);
        assert.equal(parsedBefore.battle, null);
        assert.ok(parsedBefore.inv.groundContainers.some(([key]) => key === groundKey));

        const picked = await openItemsAndDoubleClick(page, corpseDrop.uid);
        w = picked.world;
        assert.equal(picked.meta.source, 'ground');
        assert.equal(picked.meta.containerUid, groundBeforePickup.length ? w.inventory.ground[groundKey].containerUid : picked.meta.containerUid);
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === corpseDrop.uid), false,
            'original ground container no longer holds the picked UID');
        assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        const corpseItem = w.inventory.items.find((i) => i.uid === corpseDrop.uid);
        assert.notEqual(corpseItem.location.kind, 'none');
        assert.equal(corpseItem.location.kind === 'container' && corpseItem.location.hexKey != null, false);
        assert.equal(groundItems(w, groundKey).filter((i) => i.defId === '16.1').length, 0);
        await closeInventoryPanel(page);
        w = (await state(page)).world;
        const afterPickupCheckpoint = worldCheckpoint(w);
        const savedAfter = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(savedAfter.record.status, 'committed', savedAfter.record.reason);
        const rawAfter = savedAfter.save.raw;
        assert.notEqual(rawAfter, rawBefore);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawAfter);
        const parsedAfter = JSON.parse(rawAfter).objSG.snapshot;
        assert.equal(parsedAfter.ai.creatures.length, 0);
        assert.equal(parsedAfter.battle, null);
        const afterGroundContainer = parsedAfter.inv.groundContainers.find(([key]) => key === groundKey);
        assert.ok(afterGroundContainer);
        const afterGroundItem = parsedAfter.inv.items.find(([uid]) => uid === afterGroundContainer[1]);
        assert.equal(afterGroundItem[1].contents.includes(corpseDrop.uid), false);
        assert.equal(parsedAfter.inv.items.filter(([uid, inst]) => uid === corpseDrop.uid || inst.defId === '16.1').length >= 1, true);

        const loadBefore = await page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), rawBefore);
        assert.equal(loadBefore.record.status, 'committed', loadBefore.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), beforePickupCheckpoint,
            'loading before-pickup save restores ground corpse and exact world');
        assert.equal(groundItems(w, groundKey).filter((i) => i.uid === corpseDrop.uid).length, 1);
        assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.battle, null);
        const repick = await openItemsAndDoubleClick(page, corpseDrop.uid);
        w = repick.world;
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === corpseDrop.uid), false);
        assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        await closeInventoryPanel(page);

        const loadAfter = await page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), rawAfter);
        assert.equal(loadAfter.record.status, 'committed', loadAfter.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), afterPickupCheckpoint,
            'loading after-pickup save restores exact picked state without duplicating corpse/drop/death');
        assert.equal(w.inventory.items.filter((i) => i.uid === corpseDrop.uid).length, 1);
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        assert.equal(groundItems(w, groundKey).some((i) => i.uid === corpseDrop.uid), false);
        assert.equal(w.creatures.some((c) => c.id === creature.id), false);
        assert.equal(w.battle, null);
        assert.equal(JSON.stringify(w.battleLastAIDeath), JSON.stringify(afterPickupCheckpoint.battleLastAIDeath));
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawAfter);
        const loadAfterAgain = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadAfterAgain.record.status, 'committed', loadAfterAgain.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), afterPickupCheckpoint,
            'repeated load is idempotent: no copied item, duplicate drop, revived enemy or re-settled attack');
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        assert.equal(w.creatures.length, 0);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), rawAfter);

        await page.reload();
        await openWorldSeeded(env, page, 2026);
        const loadedAfterRefresh = await page.evaluate(() => window.__neoPort.debugLoadGame());
        assert.equal(loadedAfterRefresh.record.status, 'committed', loadedAfterRefresh.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(worldCheckpoint(w), afterPickupCheckpoint,
            'page refresh + load restores exact after-pickup state');
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        assert.equal(w.creatures.length, 0);
        assert.equal(w.battle, null);
        const turnsBeforeContinue = w.turns;
        const dateBeforeContinue = { ...w.date };
        const wait = w.buttons.wait;
        assert.ok(wait && wait.visible !== false, 'world wait button available after refresh/load');
        await page.mouse.click(wait.x + wait.width / 2, wait.y + wait.height / 2);
        await page.waitForTimeout(180);
        w = (await state(page)).world;
        assert.equal(w.turns, turnsBeforeContinue + 1);
        assert.ok(hoursOf(w.date) > hoursOf(dateBeforeContinue));
        assert.equal(w.battle, null);
        assert.equal(w.state.alive, true);
        assert.equal(w.inventory.items.filter((i) => i.defId === '16.1').length, 1);
        assert.equal(w.creatures.length, 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
