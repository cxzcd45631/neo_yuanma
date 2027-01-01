import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';
import { playPriorityVictoryBattle, verifyVictoryLootSaveContinuation } from './victory-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const PRIORITY = ['90.33', '90.36', '90.40', '90.32', '90.34', '90.70', '90.50'];
const MAX_ROUNDS = 45;

test('R4-06 weapon+conditions fixture: fixed-seed real panel victory drops carryable corpse once; item UI pickup, before/after saves, reload and page refresh continue play', async () => {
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

        const { rounds, finalResponse } = await playPriorityVictoryBattle(page, {
            creatureId: creature.id, priority: PRIORITY, maxRounds: MAX_ROUNDS,
        });
        // AS3 wound bleeding would legitimately kill this wounded fixture during
        // the post-reload wait; stabilize wounds/vitals before the continuation check.
        w = (await state(page)).world;
        for (const wound of w.wounds) {
            if (wound.bleed > 0 || !wound.staunched) {
                const patched = await page.evaluate((id) => window.__neoPort.debugSetWoundFieldsForTest(id, { bleed: 0, staunched: true }), wound.id);
                assert.equal(patched, true, `wound ${wound.id} stabilized`);
            }
        }
        const base = w.state.vitalsBase;
        await page.evaluate((b) => window.__neoPort.debugSetVitalsForTest({
            blood: b.blood, immune: b.immune, foodDebt: 0, waterDebt: 0,
        }), base);
        await verifyVictoryLootSaveContinuation(env, page, {
            seed: 2026, creatureId: creature.id, rounds, finalResponse, weaponUid,
        });
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
