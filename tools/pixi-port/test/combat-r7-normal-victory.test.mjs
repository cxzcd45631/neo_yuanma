import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { clickWorldButton } from './r3-helpers.mjs';
import { playPriorityVictoryBattle, verifyVictoryLootSaveContinuation, openItemsAndDoubleClick, closeInventoryPanel, groundItems } from './victory-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const PRIORITY = ['90.33', '90.36', '90.40', '90.32', '90.34', '90.70', '90.50'];
const SKILLS = ['91.3', '91.8', '91.9', '91.5'];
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

async function openWorldWithSkills(page, seed, skills) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    for (const id of skills) {
        const s = await state(page);
        const it = s.newGame.boxes.availSkills.items.find((i) => i.id === id);
        assert.ok(it, `newgame skill ${id} available`);
        await click(it.x + it.width / 2, it.y + it.height / 2);
    }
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
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, seed);
        }
    }
    return (await state(page)).world;
}

test('normal-condition player victory: normal newgame skills + natural dogman AI + weapon-only fixture, real panel/item UI/pickup saves/refresh/map move', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const seed = 2026;
        let w = await openWorldWithSkills(page, seed, SKILLS);
        const meta = await page.evaluate(() => window.__neoPort.debugCharacterMetadata());
        assert.deepEqual(meta.skills, SKILLS, 'skills chosen through real newgame UI');
        assert.deepEqual(meta.traits, [], 'no trait/condition injection');
        assert.ok(meta.activeConditionIds.includes(50) && meta.activeConditionIds.includes(60) &&
            meta.activeConditionIds.includes(72) && meta.activeConditionIds.includes(51),
            'normal skill conditions present');
        assert.equal(meta.activeConditionIds.includes(25), false, 'condition 25 not injected');
        const initialPlayerWounds = JSON.stringify(w.wounds);
        assert.equal(w.vitals.blood, 1);
        assert.equal(w.state.alive, true);

        // Weapon-only fixture (cleaver 21.3 / mode 8); acquisition chain is not ported.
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
        assert.equal(w.player.attackMode.itemUid, weaponUid);
        assert.equal(w.player.attackMode.damageCut, 1.2);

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

        const { rounds, finalResponse } = await playPriorityVictoryBattle(page, {
            creatureId: creature.id, priority: PRIORITY, maxRounds: 45,
        });
        assert.equal(rounds.length, 20, 'seed 2026 normal-condition victory path takes 20 committed rounds');
        assert.equal(rounds.some((r) => r.attempts.some(([, status]) => status === 'rolled-back')), false,
            'no rolled-back battle blockers on the winning path');
        const death = (await state(page)).world.battleLastAIDeath;
        assert.ok(death);
        assert.ok(death.deathState.fatalConditions.includes(196), 'AI died from timed condition 193 -> fatal 196 transition');
        assert.deepEqual(pageErrors, []);

        const result = await verifyVictoryLootSaveContinuation(env, page, {
            seed, creatureId: creature.id, rounds, finalResponse, weaponUid,
            expectedEncounterId: 236, skipWait: true,
        });
        assert.ok(result.finalRound.aiDeath || result.finalRound.playerAttack?.wound);
        assert.equal(result.death.deathState.fatalConditions.includes(196), true);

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
