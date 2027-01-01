import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { clickWorldButton } from './r3-helpers.mjs';
import {
    openNaturalNewGameWorld, playPriorityVictoryBattle, verifyVictoryLootSaveContinuation,
    openItemsAndDoubleClick, closeInventoryPanel, groundItems,
    NATURAL_VICTORY_SKILLS, NATURAL_VICTORY_FLAWS, NATURAL_VICTORY_PRIORITY,
} from './victory-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const SKILLS = NATURAL_VICTORY_SKILLS;
const FLAWS = NATURAL_VICTORY_FLAWS;
const PRIORITY = NATURAL_VICTORY_PRIORITY;
const NATURAL_AI_CONDITIONS = [38, 50, 51, 52, 57, 60, 72, 81, 124, 149, 473, 492, 493, 577];
const tilePos = (w, col, row) => ({
    screenX: col * 160 + (row % 2 !== 0 ? 80 : 0) - w.camera.scrollX,
    screenY: row * 20 - w.camera.scrollY,
});
function hexDistance(a, b) {
    const ax = a[0] * 2 + (a[1] % 2 === 0 ? 0 : 1);
    const ay = a[1];
    const bx = b[0] * 2 + (b[1] % 2 === 0 ? 0 : 1);
    const by = b[1];
    let dx = Math.abs(ax - bx);
    let dy = Math.abs(ay - by);
    dy -= dy > dx ? dx : dy;
    dy /= 2;
    return dx + dy;
}

test('natural-condition player victory: natural newgame skills/flaw + natural starting gear + natural dogman AI, real panel/item UI/pickup saves/refresh/map move', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const seed = 2026;
        let w = await openNaturalNewGameWorld(env, page, { seed });
        const meta = await page.evaluate(() => window.__neoPort.debugCharacterMetadata());
        assert.deepEqual(meta.skills, SKILLS, 'skills chosen through real newgame UI');
        assert.deepEqual(meta.traits, FLAWS, 'natural flaw chosen through real newgame UI');
        assert.ok(meta.activeConditionIds.includes(50) && meta.activeConditionIds.includes(60) &&
            meta.activeConditionIds.includes(72) && meta.activeConditionIds.includes(52) &&
            meta.activeConditionIds.includes(58),
            'natural skill/flaw conditions present');
        assert.equal(meta.activeConditionIds.includes(25), false, 'condition 25 not injected');
        const initialPlayerWounds = JSON.stringify(w.wounds);
        assert.equal(w.vitals.blood, 1);
        assert.equal(w.state.alive, true);

        assert.deepEqual(w.player.equipment.map((e) => e.id).sort(), ['78.4', '88.0', '89.0']);
        assert.equal(w.inventory.items.some((i) => i.defId === '21.3'), false, 'no weapon fixture in natural inventory');
        assert.equal(w.player.attackMode.id, 1, 'natural unarmed attack mode');
        assert.equal(w.player.attackMode.name, '拳头');
        assert.equal(w.player.attackMode.itemUid, null);
        assert.equal(w.player.attackMode.range, 1);
        assert.equal(w.player.attackMode.damageCut, 0);
        assert.equal(w.player.attackMode.damageBlunt, 0.6);

        // Real map click into a naturally spawned template 1 dogman; no condition/health/wound/AI condition patching.
        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        const creature = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
        assert.ok(creature);
        const spawned = (await state(page)).world.creatures.find((c) => c.id === creature.id);
        assert.deepEqual([...spawned.conditions].sort((a, b) => a - b), NATURAL_AI_CONDITIONS,
            'AI keeps its natural template conditions');
        assert.equal(spawned.vitals.blood, 1);
        assert.equal(JSON.stringify((await state(page)).world.wounds), initialPlayerWounds,
            'player wounds unchanged before battle');
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await page.waitForFunction(() => window.__neoPort.getState().world?.buttons?.encounter?.visible === true);
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.ok(w.battle);
        assert.equal(w.creatures.find((c) => c.id === creature.id).equipment.equippedAttackMode.modeId, 7);
        assert.equal(w.battle.combatants.find((a) => a.id === 'player').modeId, 1);

        const { rounds, finalResponse } = await playPriorityVictoryBattle(page, {
            creatureId: creature.id, priority: PRIORITY, maxRounds: 45,
        });
        assert.equal(rounds.length, 17, 'seed 2026 natural unarmed victory path takes 17 committed rounds after AS3 pain shock and SetImmunity');
        assert.equal(rounds.some((r) => r.attempts.some(([, status]) => status === 'rolled-back')), false,
            'no rolled-back battle blockers on the winning path');
        const death = (await state(page)).world.battleLastAIDeath;
        assert.ok(death);
        assert.ok(death.deathState.fatalConditions.includes(194), 'AI died from natural fatal condition 194');
        assert.deepEqual(pageErrors, []);

        const result = await verifyVictoryLootSaveContinuation(env, page, {
            seed, creatureId: creature.id, rounds, finalResponse,
            expectedEncounterId: 0, skipWait: true,
        });
        assert.ok(result.finalRound.aiDeath || result.finalRound.playerAttack?.wound);
        assert.equal(result.death.deathState.fatalConditions.includes(194), true);

        // Drop the heavy dogman corpse via real item UI double-click, then
        // perform a real map move after page refresh + load.
        w = (await state(page)).world;
        assert.equal(w.state.alive, true);
        assert.equal(w.battle, null);
        const dropUid = result.corpseDrop.uid;
        const dropDefId = result.corpseDrop.defId;
        const droppedUi = await openItemsAndDoubleClick(page, dropUid);
        assert.equal(droppedUi.world.inventoryUI.mode, 'items');
        w = droppedUi.world;
        const dropped = w.inventory.items.find((i) => i.uid === dropUid);
        assert.equal(dropped.location.kind, 'container');
        assert.equal(dropped.location.hexKey, `${w.player.hex.x},${w.player.hex.y}`);
        assert.equal(w.state.activeConditionIds.includes(56), false, 'dropping corpse clears overweight condition');
        await closeInventoryPanel(page);
        w = (await state(page)).world;
        const mapAudit = await page.evaluate(() => window.__neoPort.debugMapAudit());
        const moveTarget = mapAudit.tiles.find((t) => t.passable && !t.barterTile &&
            [3, 7, 36].includes(t.code) &&
            hexDistance([t.col, t.row], [w.player.hex.x, w.player.hex.y]) === 1);
        assert.ok(moveTarget, 'passable adjacent neighbor available after refresh/load');
        const beforeMoveHex = { ...w.player.hex };
        const pos = tilePos(w, moveTarget.col, moveTarget.row);
        await page.mouse.click(pos.screenX + 50, pos.screenY + 38);
        await page.waitForFunction(([x, y]) => {
            const p = window.__neoPort.getState().world?.player.hex;
            return p && p.x === x && p.y === y;
        }, [moveTarget.col, moveTarget.row], { timeout: 5000 });
        const moved = (await state(page)).world;
        assert.notDeepEqual(moved.player.hex, beforeMoveHex, 'real map move continues after refresh/load');
        assert.equal(moved.state.alive, true);
        assert.equal(moved.battle, null);
        assert.equal(moved.creatures.length, 0);
        assert.equal(groundItems(moved, result.groundKey).some((i) => i.uid === dropUid && i.defId === dropDefId), true,
            'dropped corpse remains on original ground hex after map movement');
        assert.equal(moved.inventory.items.filter((i) => i.defId === dropDefId).length, 1,
            'corpse instance remains unique after drop and movement');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
