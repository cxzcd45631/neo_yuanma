import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickBattlePanelButton, spawnOnTile } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function setupWithBystanders(page, count) {
    const w0 = await openWorldSeeded(env, page, 30);
    const tiles = w0.ring1.filter((t) => t.passable && !t.barterTile);
    assert.ok(tiles.length >= count + 1, 'enough passable neighbor tiles');
    const mainTile = tiles[0];
    const main = await spawnOnTile(page, mainTile, 1);
    const bystanders = [];
    for (let i = 0; i < count; i++) {
        const tile = tiles[i + 1];
        const c = await spawnOnTile(page, tile, 1);
        bystanders.push({ id: c.id, tile, col: c.col, row: c.row, conditions: [...c.conditions] });
    }
    await page.mouse.click(mainTile.screenX + 50, mainTile.screenY + 38);
    let w = (await state(page)).world;
    assert.equal(w.lastMove.result, 'moved');
    assert.ok(w.battle);
    assert.equal(w.battle.combatants.length, 2, 'only player and contacted AI join battle');
    const battleIds = w.battle.combatants.map((a) => a.id);
    for (const b of bystanders) assert.equal(battleIds.includes(`ai:${b.id}`), false, `bystander ${b.id} not in battle`);
    await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
    w = (await state(page)).world;
    const eb = w.buttons.encounter;
    await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
    w = (await state(page)).world;
    assert.equal(w.battlePanel.open, true);
    return { w, main, mainTile, bystanders };
}

const assertBystandersUntouched = (w, bystanders, label) => {
    for (const b of bystanders) {
        const c = w.creatures.find((v) => v.id === b.id);
        assert.ok(c, `${label}: bystander ${b.id} exists`);
        assert.deepEqual([c.col, c.row], [b.col, b.row], `${label}: bystander ${b.id} position unchanged`);
        assert.deepEqual(c.conditions, b.conditions, `${label}: bystander ${b.id} conditions unchanged`);
        assert.equal(c.conditions.includes(376), false, `${label}: bystander ${b.id} has no 376`);
        assert.equal(c.conditions.includes(506), false, `${label}: bystander ${b.id} has no 506`);
    }
};

test('R3-03 real-click retreat succeeds with zero, one and multiple non-combatant bystanders', async () => {
    for (const count of [0, 1, 2]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { w: start, bystanders } = await setupWithBystanders(page, count);
            const battleHex = { ...start.player.hex };
            for (const id of ['90.70', '90.32', '90.34']) {
                await clickBattlePanelButton(page, `move:${id}`);
                await clickBattlePanelButton(page, 'confirm');
                const w = (await state(page)).world;
                assert.equal(w.battleDebug.lastTransaction.status, 'committed',
                    `bystanders=${count} ${id}: ${w.battleDebug.lastTransaction.reason}`);
            }
            await clickBattlePanelButton(page, 'move:90.50');
            await clickBattlePanelButton(page, 'confirm');
            let w = (await state(page)).world;
            const rec = w.battleDebug.lastTransaction;
            assert.equal(rec.status, 'committed', `bystanders=${count} retreat: ${rec.reason}`);
            const retreat = w.battleLastResponse.exchange.actions.find((a) => a.actorId === 'player')?.movement;
            assert.ok(retreat && retreat.moveId === '90.50' && retreat.success === true);
            assert.equal(retreat.exitBattle.battleClosed, true);
            assert.equal(w.battle, null, 'battle closes');
            assert.equal(w.battleEntry, null);
            assert.equal(w.blocked, null);
            if (w.battlePanel.open) {
                const mapButton = w.buttons.mainMap;
                await page.mouse.click(mapButton.x + mapButton.width / 2, mapButton.y + mapButton.height / 2);
                w = (await state(page)).world;
            }
            assert.equal(w.battlePanel.open, false, 'battle panel closes back to map');
            assert.notDeepEqual(w.player.hex, battleHex, 'player teleports away');
            assert.ok(w.state.activeConditionIds.includes(376), 'player receives exit condition 376');
            assertBystandersUntouched(w, bystanders, `real retreat bystanders=${count}`);

            // Next legal map move and end turn after exit.
            const moveTile = w.ring1.find((t) => t.passable && !t.barterTile &&
                !(t.col === w.player.hex.x && t.row === w.player.hex.y) &&
                !w.creatures.some((c) => c.col === t.col && c.row === t.row));
            assert.ok(moveTile);
            await page.mouse.click(moveTile.screenX + 50, moveTile.screenY + 38);
            w = (await state(page)).world;
            assert.equal(w.lastMove.result, 'moved');
            assert.deepEqual(w.player.hex, { x: moveTile.col, y: moveTile.row });
            assert.equal(w.battle, null);
            const turnsBefore = w.turns;
            const dateBefore = w.date;
            const waitButton = w.buttons.wait;
            await page.mouse.click(waitButton.x + waitButton.width / 2, waitButton.y + waitButton.height / 2);
            w = (await state(page)).world;
            if (count === 1) {
                assert.equal(w.turns, turnsBefore, 'multi-AI contact rolls back the turn');
                assert.deepEqual(w.date, dateBefore);
                assert.equal(w.battle, null);
                assert.equal(w.blocked, null);
                assert.match(w.messages.at(-1).text,
                    new RegExp(`同格接触无法由当前正式战斗响应处理：目标格 \\(${moveTile.col},${moveTile.row}\\) 参与者 \\[player, ai:1, ai:2\\]`));
                assert.match(w.messages.at(-1).text, /本次回合已完整回滚/);
            } else {
                assert.equal(w.turns, turnsBefore + 1);
                if (w.battle) {
                    assert.equal(w.blocked?.kind, 'combat');
                    const ids = w.battle.combatants.map((a) => a.id);
                    assert.ok(ids.includes('player'));
                    assert.ok(ids.includes('ai:1'));
                    assert.ok(ids.length >= 2 && ids.length <= 3);
                } else {
                    assert.equal(w.blocked, null);
                }
            }
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('R3-03 fixed-roll retreat failure keeps battle and never cleans bystanders', async () => {
    for (const count of [0, 1, 2]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { w: start, main, bystanders } = await setupWithBystanders(page, count);
            const battleHex = { ...start.player.hex };
            const res = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionMovement('player', '90.50', r, { opponentMoveId: '90.22' }),
            [[0.999, 0.1, 0.1, 0.9, 0.9, 0.9]]);
            assert.equal(res.record.status, 'committed', res.record.reason);
            const mv = res.movement;
            assert.ok(mv);
            assert.equal(mv.moveId, '90.50');
            assert.equal(mv.success, false);
            assert.equal(mv.exitBattle ?? null, null);
            assert.equal(mv.usConditionsApplied.some((a) => a.id === 142), false);
            for (const id of [147, 737]) {
                assert.ok(mv.usConditionsApplied.some((a) => a.id === id && a.applied && a.added.includes(id)),
                    `failure adds ${id}`);
            }
            let w = (await state(page)).world;
            assert.ok(w.battle, 'failed retreat keeps battle open');
            assert.deepEqual(w.player.hex, battleHex);
            assert.equal(w.battle.combatants.length, 2);
            assert.equal(w.state.activeConditionIds.includes(376), false);
            assert.ok(w.state.activeConditionIds.includes(147));
            assert.ok(w.state.activeConditionIds.includes(737));
            assertBystandersUntouched(w, bystanders, `fixed failure bystanders=${count}`);
            assert.equal(w.creatures.find((c) => c.id === main.id).conditions.includes(376), false);
            // A later successful fixed-roll retreat still closes cleanly and leaves bystanders alone.
            const successRolls = Array(400).fill(0);
            successRolls[1] = 0.5;
            const success = await page.evaluate(([r]) =>
                window.__neoPort.debugCombatTransactionMovement('player', '90.50', r, { opponentMoveId: '90.22' }),
            [successRolls]);
            assert.equal(success.record.status, 'committed', success.record.reason);
            assert.equal(success.movement.success, true);
            assert.equal(success.movement.exitBattle.battleClosed, true);
            w = (await state(page)).world;
            assert.equal(w.battle, null);
            assert.equal(w.blocked, null);
            assert.ok(w.state.activeConditionIds.includes(376));
            assertBystandersUntouched(w, bystanders, `fixed success bystanders=${count}`);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
