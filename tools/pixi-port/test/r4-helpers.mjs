import assert from 'node:assert/strict';
import { state } from './helpers.mjs';
import { openWorldSeeded, clickBattlePanelButton, clickWorldButton } from './r3-helpers.mjs';

export function lcgSequence(trial, length = 400) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

export function rolls(head = [], fill = 0.5, count = 400) {
    const arr = new Array(count).fill(fill);
    head.forEach((v, i) => { arr[i] = v; });
    return arr;
}

export const worldCheckpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, blocked: w.blocked, pendingEncounters: w.pendingEncounters,
    battleLastResponse: w.battleLastResponse, battleLastMovement: w.battleLastMovement,
    battleLastAIDeath: w.battleLastAIDeath, battleLastPlayerDeath: w.battleLastPlayerDeath,
    battleLastAISelection: w.battleLastAISelection, battleLastExchangeOrder: w.battleLastExchangeOrder,
    battleLastAIAttack: w.battleLastAIAttack, battleRoundLog: w.battleRoundLog,
    combatEncounterQueue: w.combatEncounterQueue, messages: w.messages,
    unsupported: w.unsupported, playerFactionRep: w.playerFactionRep,
    battleLastExit: w.battleLastExit, randTriggerAreas: w.randTriggerAreas,
    remainingTriggerCount: w.remainingTriggerCount, consumedTriggers: w.consumedTriggers,
});

export async function setupBattleFixture(env, page, opts = {}) {
    let w = await openWorldSeeded(env, page, opts.seed ?? 2026);
    for (const id of opts.playerConditions ?? [25]) {
        await page.evaluate((cid) => window.__neoPort.debugWorldAddCondition(cid), id);
    }
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [opts.templateId ?? 1, x, y]);
    assert.ok(creature, 'spawn battle creature');
    await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p),
        [creature.id, { conditions: opts.aiConditions ?? [25], asleep: false }]);
    if (!opts.skipEquipment) {
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
    }
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    if (opts.range != null) {
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
            [creature.id, opts.range]), true);
    }
    if (opts.playerLeader != null || opts.aiLeader != null) {
        assert.equal(await page.evaluate(([pl, al]) => window.__neoPort.debugBattleSetLeader(pl, al),
            [opts.playerLeader ?? null, opts.aiLeader ?? null]), true);
    }
    return { creature, world: (await state(page)).world };
}

export async function clickMoveConfirm(page, moveId) {
    await clickBattlePanelButton(page, `move:${moveId}`);
    await clickBattlePanelButton(page, 'confirm');
    return (await state(page)).world;
}

export async function closePanelIfOpen(page) {
    const w = (await state(page)).world;
    if (w?.battlePanel?.open) await clickWorldButton(page, 'mainMap');
    const w2 = (await state(page)).world;
    if (w2?.inventoryUI?.mode && w2.inventoryUI.mode !== 'none') {
        await page.evaluate(() => window.__neoPort.clickWorldButton('mainMap'));
        await page.waitForTimeout(100);
    }
}

export async function prepareBattle(env, page, seed, extras = []) {
    const w0 = await openWorldSeeded(env, page, seed);
    const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile);
    const main = await page.evaluate(([t]) => window.__neoPort.debugCreatureSpawn(1, t.col, t.row, []), [tile]);
    const landing = [];
    for (const extra of extras) {
        const c = await page.evaluate(([templateId, col, row]) => window.__neoPort.debugCreatureSpawn(templateId, col, row, []),
            [extra.templateId, extra.col, extra.row]);
        if (extra.conditions) {
            await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions, asleep: false }),
                [c.id, extra.conditions]);
        }
        landing.push(c);
    }
    await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
    await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
    await clickWorldButton(page, 'encounter');
    return { w0, tile, main, landing };
}

export async function prepareSeed42Battle(env, page, extras = []) {
    return prepareBattle(env, page, 42, extras);
}

export async function prepareSeed9Battle(env, page, extras = []) {
    return prepareBattle(env, page, 9, extras);
}
