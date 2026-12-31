import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton, clickBattlePanelButton } from './r3-helpers.mjs';
import { lcgSequence, setupBattleFixture, prepareSeed42Battle, prepareSeed9Battle, clickMoveConfirm, worldCheckpoint } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const hoursOf = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;
const AI_ID = 'ai:1';

async function playThreeRounds(page) {
    for (const id of ['90.70', '90.32', '90.34']) {
        const w = await clickMoveConfirm(page, id);
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', `${id}: ${w.battleDebug.lastTransaction.reason}`);
    }
}

const assertRollbackTransaction = (tx, label) => {
    assert.equal(tx.status, 'rolled-back', `${label}: ${tx.reason}`);
    assert.equal(tx.applied, false, label);
    assert.equal(tx.stateUnchanged, true, label);
    assert.equal(tx.rngCommitted, 0, label);
    assert.equal(tx.rngCursor, 0, label);
    assert.ok(tx.rngDraws > 0, `${label}: draws were attempted before rollback`);
};

test('R5-02 seed 42 group A retreat to trigger 12 encounter 67 rolls back atomically and keeps the old battle operable', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { main } = await prepareSeed42Battle(env, page);
        await playThreeRounds(page);
        let w = (await state(page)).world;
        const before = worldCheckpoint(w);
        const oldHex = { ...w.player.hex };
        assert.deepEqual(oldHex, { x: 20, y: 161 });
        assert.deepEqual(w.consumedTriggers, [2]);
        assert.equal(w.remainingTriggerCount, 132);
        const landingTileBefore = await page.evaluate(() => window.__neoPort.debugCreatureTile(20, 159));
        assert.equal(landingTileBefore.code, 11);
        assert.equal(landingTileBefore.forbidden, 0);

        w = await clickMoveConfirm(page, '90.50');
        const tx = w.battleDebug.lastTransaction;
        assertRollbackTransaction(tx, 'seed 42 A world trigger');
        for (const fragment of ['撤退落点触发未结算阻断', '落点 (20,159)', '触发器 #12', '遭遇 #67', '第一片废墟']) {
            assert.ok(tx.reason.includes(fragment), `reason missing ${fragment}: ${tx.reason}`);
        }
        assert.deepEqual(worldCheckpoint(w), before, 'A restores exact pre-retreat world and triggers');
        assert.deepEqual(w.player.hex, oldHex);
        assert.equal(w.turns, 3);
        assert.equal(w.battle.combatants.map((a) => a.id).join(','), `${AI_ID},player`);
        assert.equal(w.battle.roundsResolved, 3);
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.blocked.creatureId, main.id);
        assert.deepEqual(w.pendingEncounters, []);
        assert.deepEqual(w.consumedTriggers, [2]);
        assert.equal(w.remainingTriggerCount, 132);
        const landingTileAfter = await page.evaluate(() => window.__neoPort.debugCreatureTile(20, 159));
        assert.equal(landingTileAfter.forbidden, 0, 'unique trigger does not leave a dynamic forbidden ring');
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.battlePanel.selectedMoveId, '90.50', 'old battle selection survives rollback');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.equal(w.state.activeConditionIds.includes(376), false);
        const oldAi = w.creatures.find((c) => c.id === main.id);
        assert.equal(oldAi.conditions.includes(376), false);

        const beforeRetry = worldCheckpoint((await state(page)).world);
        w = await clickMoveConfirm(page, '90.50');
        const retryTx = w.battleDebug.lastTransaction;
        assertRollbackTransaction(retryTx, 'seed 42 A retry');
        for (const fragment of ['撤退落点触发未结算阻断', '落点 (20,159)', '触发器 #12', '遭遇 #67', '第一片废墟']) {
            assert.ok(retryTx.reason.includes(fragment), `retry reason missing ${fragment}: ${retryTx.reason}`);
        }
        assert.deepEqual(worldCheckpoint(w), beforeRetry, 'retrying the same retreat is consistent and side-effect free');
        assert.deepEqual(w.player.hex, oldHex);
        assert.equal(w.turns, 3);
        assert.equal(w.battle.combatants.map((a) => a.id).join(','), `${AI_ID},player`);
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.battlePanel.open, true);
        assert.deepEqual(w.pendingEncounters, []);

        const dateBefore = { ...w.date };
        w = await clickMoveConfirm(page, '90.70');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.turns, 4);
        assert.equal(w.battle.roundsResolved, 4);
        assert.ok(Math.abs(hoursOf(w.date) - hoursOf(dateBefore) - 0.01) < 1e-6);
        assert.deepEqual(w.player.hex, oldHex);
        assert.equal(w.battle.combatants.map((a) => a.id).join(','), `${AI_ID},player`);
        assert.equal(w.battle.pairs.some((p) => p.us === 'player' && p.them === AI_ID), true);
        assert.equal(w.battle.pairs.some((p) => p.us === AI_ID && p.them === 'player'), true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R5-01/R5-03 seed 42 group B retreat onto another creature creates a fresh battle, clears selection and completes its first response by real panel clicks', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { main, landing } = await prepareSeed42Battle(env, page, [{ templateId: 1, col: 20, row: 159 }]);
        const second = landing[0];
        await playThreeRounds(page);
        let w = (await state(page)).world;
        const oldBattle = w.battle;
        assert.deepEqual(oldBattle.combatants.map((a) => a.id), [AI_ID, 'player']);
        assert.deepEqual([second.col, second.row], [20, 159]);
        assert.equal(second.equipment ?? null, null);
        const beforeRetreat = worldCheckpoint(w);

        w = await clickMoveConfirm(page, '90.50');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        const movement = w.battleLastResponse.exchange.actions.find((a) => a.actorId === 'player').movement;
        assert.equal(movement.success, true);
        assert.equal(movement.exitBattle.battleClosed, true);
        assert.deepEqual(movement.exitBattle.landingEncounter, {
            contactFailure: false, battleCreated: true, encounterId: 0,
            blockedKind: 'combat', battleActorIds: [`ai:${second.id}`, 'player'],
        });
        assert.deepEqual(w.player.hex, { x: 20, y: 159 });
        assert.ok(w.battle);
        assert.notEqual(w.battle, oldBattle);
        assert.deepEqual(w.battle.combatants.map((a) => a.id), [`ai:${second.id}`, 'player']);
        assert.equal(w.battle.combatants.some((a) => a.id === AI_ID), false);
        assert.deepEqual(w.battle.pairs.map((p) => [p.us, p.them]).sort(), [
            [`ai:${second.id}`, 'player'], ['player', `ai:${second.id}`],
        ]);
        assert.equal(w.battle.roundsResolved, 1, 'landing response EndDMTurn resolves the new battle first round');
        assert.equal(w.turns, 4);
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.blocked.creatureId, second.id);
        assert.equal(w.battleEntry.creatureId, second.id);

        // R5-03: first render of the replacement battle must not inherit the old
        // battlefield's selected move (90.50 was selected on the old panel).
        assert.equal(w.battlePanel.selectedMoveId, null);
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        const newConfirm = w.battlePanel.buttons.find((b) => b.key === 'confirm');
        assert.ok(newConfirm);
        assert.equal(newConfirm.enabled, false);
        assert.match(newConfirm.label, /未选择/);
        const newMoves = w.battlePanel.buttons.filter((b) => b.key.startsWith('move:'));
        const enabledNewMoves = newMoves.filter((b) => b.enabled).map((b) => b.key.slice(5));
        assert.ok(enabledNewMoves.includes('90.70'));
        assert.ok(enabledNewMoves.includes('90.32'));
        assert.equal(enabledNewMoves.includes('90.50'), false, 'old retreat action is unavailable in the new battle');
        assert.ok(newMoves.some((b) => b.key === 'move:90.50' && !b.enabled));

        const txSeqBeforeDisabled = w.battleDebug.lastTransaction.sequence;
        const txCountBeforeDisabled = w.battleDebug.transactionCount;
        const callsBeforeDisabled = await page.evaluate(() => window.__seedCalls);
        const turnsBeforeDisabled = w.turns;
        const dateBeforeDisabled = { ...w.date };
        const disabledCheckpoint = worldCheckpoint(w);
        await clickBattlePanelButton(page, 'confirm');
        await page.waitForTimeout(80);
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.sequence, txSeqBeforeDisabled, 'disabled confirm creates no transaction');
        assert.equal(w.battleDebug.transactionCount, txCountBeforeDisabled);
        assert.equal(await page.evaluate(() => window.__seedCalls), callsBeforeDisabled, 'disabled confirm consumes no RNG');
        assert.equal(w.turns, turnsBeforeDisabled);
        assert.deepEqual(w.date, dateBeforeDisabled);
        assert.equal(w.battlePanel.selectedMoveId, null);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, false);
        assert.deepEqual(worldCheckpoint(w), disabledCheckpoint);

        const oldAi = w.creatures.find((c) => c.id === main.id);
        assert.deepEqual([oldAi.col, oldAi.row], [20, 161]);
        assert.ok(oldAi.conditions.includes(98));
        assert.ok(oldAi.conditions.includes(376));
        assert.equal(oldAi.conditions.includes(506), false);
        assert.equal(w.creatures.some((c) => c.id === second.id && c.conditions.includes(376)), false);
        const newAi = w.creatures.find((c) => c.id === second.id);
        assert.ok(newAi.equipment);
        assert.equal(newAi.equipmentUnresolved, false);
        assert.equal(newAi.startingTreasureUnresolved, false);
        assert.equal(newAi.equipment.equippedAttackMode.modeId, 7);
        assert.equal(newAi.equipment.equippedAttackMode.range, 1);
        const newAiEquipmentBefore = JSON.stringify(newAi.equipment);
        for (const id of second.conditions) assert.ok(newAi.conditions.includes(id), `new enemy keeps template condition ${id}`);
        assert.equal(newAi.conditions.includes(152), false);
        assert.equal(newAi.conditions.includes(143), false);
        assert.equal(newAi.conditions.includes(147), false);
        assert.equal(newAi.conditions.includes(504), false);

        const duplicateEquip = await page.evaluate(([id, r]) =>
            window.__neoPort.debugCombatTransactionAIEquipment(id, r), [second.id, lcgSequence(137)]);
        assert.equal(duplicateEquip.record.status, 'refused');
        assert.equal(duplicateEquip.record.rngDraws, 0);
        assert.match(duplicateEquip.record.reason, /已实例化装备/);

        w = (await state(page)).world;
        const turnsBefore = w.turns;
        const dateBefore = { ...w.date };
        const roundsBefore = w.battle.roundsResolved;
        const logBefore = w.battleRoundLog.length;
        const seqBeforeAction = w.battleDebug.lastTransaction.sequence;
        const countBeforeAction = w.battleDebug.transactionCount;
        const callsBeforeAction = await page.evaluate(() => window.__seedCalls);
        await clickBattlePanelButton(page, 'move:90.70');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.70');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.equal(w.battleDebug.transactionCount, countBeforeAction, 'selecting a move is read-only');
        assert.equal(await page.evaluate(() => window.__seedCalls), callsBeforeAction);
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        const responseTx = w.battleDebug.lastTransaction;
        assert.equal(responseTx.kind, 'battle-response');
        assert.equal(responseTx.status, 'committed', responseTx.reason);
        assert.ok(responseTx.sequence > seqBeforeAction, 'real confirm creates a new transaction');
        assert.equal(w.battleDebug.transactionCount, countBeforeAction + 1);
        const response = w.battleLastResponse;
        assert.ok(response);
        assert.equal(response.moveId, '90.70');
        assert.equal(response.exchange.playerMoveId, '90.70');
        assert.equal(response.exchange.actions.some((a) => a.actorId === AI_ID), false,
            'old battle target/action does not leak into the new exchange');
        assert.ok(response.exchange.actions.every((a) =>
            a.actorId === 'player' || a.actorId === `ai:${second.id}`));
        const playerAction = response.exchange.actions.find((a) => a.actorId === 'player');
        assert.ok(playerAction);
        assert.equal(playerAction.moveId, '90.70');
        assert.equal(playerAction.status, 'committed');
        assert.equal(response.exchange.aiSelection.actorId, `ai:${second.id}`);
        assert.equal(w.turns, turnsBefore + 1);
        assert.ok(Math.abs(hoursOf(w.date) - hoursOf(dateBefore) - 0.01) < 1e-6);
        assert.equal(w.battle.roundsResolved, roundsBefore + 1);
        assert.equal(w.battle.combatants.some((a) => a.id === AI_ID), false);
        assert.equal(w.battle.combatants.some((a) => a.id === `ai:${second.id}`), true);
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        assert.equal(w.battleRoundLog.length, logBefore + 1);
        const logEntry = w.battleRoundLog.at(-1);
        assert.equal(logEntry.moveId, '90.70');
        assert.equal(logEntry.round, logBefore + 1);
        assert.equal(logEntry.roundsAfter, roundsBefore + 1);
        assert.equal(logEntry.turnsBefore, turnsBefore);
        assert.equal(logEntry.turnsAfter, turnsBefore + 1);
        assert.equal(logEntry.draws, responseTx.rngDraws);
        assert.equal(logEntry.encounterId, 236);
        const newAiAfter = w.creatures.find((c) => c.id === second.id);
        assert.equal(JSON.stringify(newAiAfter.equipment), newAiEquipmentBefore,
            'new enemy equipment is initialized exactly once and not rebuilt on first action');
        assert.equal(newAiAfter.conditions.includes(376), false);
        const oldAiAfter = w.creatures.find((c) => c.id === main.id);
        assert.deepEqual(oldAiAfter.conditions, oldAi.conditions, 'old enemy keeps its post-combat state');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R5-01 seed 42 group C double-AI landing rolls back atomically and the old battle continues by real click', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const extras = Array.from({ length: 2 }, () => ({ templateId: 1, col: 20, row: 159 }));
        const { main, landing } = await prepareSeed42Battle(env, page, extras);
        await playThreeRounds(page);
        let w = (await state(page)).world;
        const before = worldCheckpoint(w);
        const oldHex = { ...w.player.hex };
        assert.deepEqual(oldHex, { x: 20, y: 161 });
        const oldAiBefore = w.creatures.find((c) => c.id === main.id);
        const landingBefore = landing.map((extra) => {
            const c = w.creatures.find((v) => v.id === extra.id);
            assert.ok(c);
            assert.deepEqual([c.col, c.row], [20, 159]);
            assert.equal(c.equipment, null);
            assert.deepEqual(c.conditions, extra.conditions);
            assert.equal(c.conditions.includes(376), false);
            return { id: c.id, conditions: [...c.conditions] };
        });

        w = await clickMoveConfirm(page, '90.50');
        const tx = w.battleDebug.lastTransaction;
        assertRollbackTransaction(tx, 'seed 42 C double-AI landing');
        for (const fragment of [
            '撤退落点 (20,159)',
            `参与者 [${landing.map((c) => `ai:${c.id}`).join(', ')}, player]`,
            '阶段二十一仅支持单一 AI 与单一玩家的行动交换',
        ]) {
            assert.ok(tx.reason.includes(fragment), `reason missing ${fragment}: ${tx.reason}`);
        }
        assert.deepEqual(worldCheckpoint(w), before, 'C restores exact pre-retreat world, creatures and equipment');
        assert.deepEqual(w.player.hex, oldHex);
        assert.equal(w.turns, 3);
        assert.equal(w.battle.combatants.map((a) => a.id).join(','), `${AI_ID},player`);
        assert.equal(w.battle.roundsResolved, 3);
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.blocked.creatureId, main.id);
        assert.deepEqual(w.pendingEncounters, []);
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.battlePanel.selectedMoveId, '90.50');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.equal(w.state.activeConditionIds.includes(376), false);
        const oldAiAfterRollback = w.creatures.find((c) => c.id === main.id);
        assert.deepEqual(oldAiAfterRollback.conditions, oldAiBefore.conditions);
        assert.equal(oldAiAfterRollback.conditions.includes(376), false);
        for (const item of landingBefore) {
            const c = w.creatures.find((v) => v.id === item.id);
            assert.ok(c, `landing creature ${item.id} remains on map`);
            assert.deepEqual([c.col, c.row], [20, 159]);
            assert.equal(c.equipment, null, `landing creature ${item.id} has no equipment`);
            assert.deepEqual(c.conditions, item.conditions, `landing creature ${item.id} keeps base conditions`);
            assert.equal(c.conditions.includes(376), false);
        }

        const dateBefore = { ...w.date };
        w = await clickMoveConfirm(page, '90.70');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.turns, 4);
        assert.equal(w.battle.roundsResolved, 4);
        assert.ok(Math.abs(hoursOf(w.date) - hoursOf(dateBefore) - 0.01) < 1e-6);
        assert.deepEqual(w.player.hex, oldHex);
        assert.equal(w.battle.combatants.map((a) => a.id).join(','), `${AI_ID},player`);
        assert.equal(w.battle.combatants.some((a) => a.id === AI_ID), true);
        assert.equal(w.battle.combatants.some((a) => a.id === 'ai:2' || a.id === 'ai:3'), false);
        const playerPair = w.battle.pairs.find((p) => p.us === 'player' && p.them === AI_ID);
        const aiPair = w.battle.pairs.find((p) => p.us === AI_ID && p.them === 'player');
        assert.ok(playerPair && aiPair);
        assert.equal(playerPair.range, aiPair.range);
        assert.equal(playerPair.usSpotted, aiPair.themSpotted);
        assert.equal(playerPair.themSpotted, aiPair.usSpotted);
        for (const item of landingBefore) {
            const c = w.creatures.find((v) => v.id === item.id);
            assert.ok(c);
            assert.equal(c.equipment, null);
            assert.equal(c.conditions.includes(376), false);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R5-02 seed 9 group E retreat to plain landing commits and allows map move and end turn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { main } = await prepareSeed9Battle(env, page);
        await playThreeRounds(page);
        let w = (await state(page)).world;
        const oldHex = { ...w.player.hex };
        assert.deepEqual(oldHex, { x: 20, y: 161 });
        const consumedBefore = [...w.consumedTriggers];
        const remainingBefore = w.remainingTriggerCount;
        const landingTile = await page.evaluate(() => window.__neoPort.debugCreatureTile(21, 162));
        assert.equal(landingTile.code, 3);
        assert.equal(landingTile.passable, true);
        assert.equal([8, 10, 12, 16].includes(landingTile.code + 1), false,
            'trigger 12 hexTypes do not match the chosen landing terrain');

        w = await clickMoveConfirm(page, '90.50');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        const movement = w.battleLastResponse.exchange.actions.find((a) => a.actorId === 'player').movement;
        assert.equal(movement.success, true);
        assert.equal(movement.exitBattle.battleClosed, true);
        assert.deepEqual(movement.exitBattle.landingEncounter, {
            contactFailure: false, battleCreated: false, encounterId: 0,
            blockedKind: null, battleActorIds: [],
        });
        assert.deepEqual(w.player.hex, { x: 21, y: 162 });
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(w.pendingEncounters, []);
        assert.equal(w.turns, 4);
        assert.deepEqual(w.consumedTriggers, consumedBefore);
        assert.equal(w.remainingTriggerCount, remainingBefore);
        assert.equal(w.state.activeConditionIds.includes(376), true);
        const oldAi = w.creatures.find((c) => c.id === main.id);
        assert.ok(oldAi.conditions.includes(98));
        assert.ok(oldAi.conditions.includes(376));
        assert.deepEqual([oldAi.col, oldAi.row], [20, 161]);
        for (let i = 0; i < 3 && w.battlePanel.open; i++) {
            await clickWorldButton(page, 'mainMap');
            await page.waitForTimeout(80);
            w = (await state(page)).world;
        }
        assert.equal(w.battlePanel.open, false);
        const moveTile = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === w.player.hex.x && t.row === w.player.hex.y) &&
            !w.creatures.some((c) => c.col === t.col && c.row === t.row));
        assert.ok(moveTile, 'a free passable neighbor remains after plain landing');
        await page.mouse.click(moveTile.screenX + 50, moveTile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: moveTile.col, y: moveTile.row });
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        const turnsBefore = w.turns;
        const wait = w.buttons.wait;
        assert.ok(wait);
        const dateBefore = { ...w.date };
        await page.mouse.click(wait.x + wait.width / 2, wait.y + wait.height / 2);
        w = (await state(page)).world;
        assert.equal(w.turns, turnsBefore + 1);
        assert.ok(hoursOf(w.date) > hoursOf(dateBefore));
        assert.equal(w.state.alive, true);
        if (w.battle) {
            assert.equal(w.blocked?.kind, 'combat');
            assert.deepEqual(w.battle.combatants.map((a) => a.id).sort(), [AI_ID, 'player'].sort());
            assert.deepEqual(w.player.hex, { x: moveTile.col, y: moveTile.row });
        } else {
            assert.equal(w.blocked, null);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R5-03 same-battle action becoming unavailable clears selection and disables confirm without a transaction', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleFixture(env, page, {
            seed: 2026, playerConditions: [25], aiConditions: [25], range: 0,
        });
        let w = (await state(page)).world;
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        const attackButton = w.battlePanel.buttons.find((b) => b.key === 'move:90.33');
        assert.ok(attackButton && attackButton.enabled, 'close attack is available at range 0');
        await clickBattlePanelButton(page, 'move:90.33');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.33');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);

        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
            [creature.id, 4]), true);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, null, 'selected action is cleared once out of range');
        const confirm = w.battlePanel.buttons.find((b) => b.key === 'confirm');
        assert.equal(confirm.enabled, false);
        assert.equal(w.battlePanel.buttons.some((b) => b.key === 'move:90.33' && !b.enabled), true);
        const txCountBefore = w.battleDebug.transactionCount;
        const seqBefore = w.battleDebug.lastTransaction?.sequence ?? 0;
        const turnsBefore = w.turns;
        const dateBefore = { ...w.date };
        const callsBefore = await page.evaluate(() => window.__seedCalls);
        const afterRangeCheckpoint = worldCheckpoint(w);
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.transactionCount, txCountBefore);
        assert.equal(w.battleDebug.lastTransaction?.sequence ?? 0, seqBefore);
        assert.equal(await page.evaluate(() => window.__seedCalls), callsBefore);
        assert.equal(w.turns, turnsBefore);
        assert.deepEqual(w.date, dateBefore);
        assert.deepEqual(worldCheckpoint(w), afterRangeCheckpoint);

        // A rollback that keeps the same battle must not be mistaken for a battle switch:
        // a still-available selection remains selected and confirm still works.
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
            [creature.id, 0]), true);
        w = (await state(page)).world;
        await clickBattlePanelButton(page, 'move:90.70');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.70');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        const failed = await page.evaluate(() =>
            window.__neoPort.debugCombatTransactionResponse('90.70', undefined, { fault: 'validate-fail' }));
        assert.equal(failed.record.status, 'rolled-back', failed.record.reason);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.battlePanel.selectedMoveId, '90.70', 'rollback keeps same-battle selection');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.battleLastResponse.moveId, '90.70');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R5-03 switching target in the same battle clears selection and refreshes confirm availability', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        w = (await state(page)).world;
        const { x, y } = w.player.hex;
        const creatures = [];
        for (const faction of [1, 2]) {
            const c = await page.evaluate(([t, col, row]) =>
                window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
            assert.ok(c);
            await page.evaluate(([id, f]) => window.__neoPort.debugCreaturePatch(id, {
                conditions: [25, 50, 60, 149, 151, 498, 157], faction: f, asleep: false,
            }), [c.id, faction]);
            const eq = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionAIEquipment(id, r), [c.id, lcgSequence(137 + c.id)]);
            assert.equal(eq.record.status, 'committed', eq.record.reason);
            creatures.push(c);
        }
        const created = await page.evaluate(() =>
            window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.4, 0.5, 0.6]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        const [first, second] = creatures;
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 3, ['ai:' + a]: 2, ['ai:' + b]: 1,
        }), [first.id, second.id]), true);
        w = (await state(page)).world;
        await clickWorldButton(page, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        await clickBattlePanelButton(page, `target:${first.id}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, first.id);
        const available = w.battlePanel.buttons.filter((b) => b.key.startsWith('move:') && b.enabled);
        assert.ok(available.length > 0, 'first target has an available action');
        const moveId = available[0].key.slice(5);
        await clickBattlePanelButton(page, `move:${moveId}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, moveId);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);

        const beforeSwitch = worldCheckpoint(w);
        const txCountBefore = w.battleDebug.transactionCount;
        const callsBefore = await page.evaluate(() => window.__seedCalls);
        await clickBattlePanelButton(page, `target:${second.id}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        assert.equal(w.battlePanel.selectedMoveId, null, 'target switch clears previous selection');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, false);
        assert.equal(w.battleDebug.transactionCount, txCountBefore);
        assert.equal(await page.evaluate(() => window.__seedCalls), callsBefore);
        assert.deepEqual(worldCheckpoint(w), beforeSwitch, 'target switch is read-only');
        const secondAvailable = w.battlePanel.buttons.filter((b) => b.key.startsWith('move:') && b.enabled);
        assert.ok(secondAvailable.length > 0, 'second target has an available action');
        await clickBattlePanelButton(page, secondAvailable[0].key);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, secondAvailable[0].key.slice(5));
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R5-03 replacement battle clears old selection even when the same move is available in the new battle', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { landing } = await prepareSeed42Battle(env, page, [{ templateId: 1, col: 20, row: 159 }]);
        const second = landing[0];
        await playThreeRounds(page);
        let w = (await state(page)).world;
        await clickBattlePanelButton(page, 'move:90.70');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.70');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        // Execute the retreat transaction independently of the current panel
        // selection so the old selection is a move that exists in both battles.
        const retreat = await page.evaluate(() =>
            window.__neoPort.debugCombatTransactionResponse('90.50', undefined));
        assert.equal(retreat.record.status, 'committed', retreat.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(w.player.hex, { x: 20, y: 159 });
        assert.deepEqual(w.battle.combatants.map((a) => a.id), [`ai:${second.id}`, 'player']);
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        assert.equal(w.battlePanel.buttons.some((b) => b.key === 'move:90.70' && b.enabled), true,
            '90.70 is available in the new battle too');
        assert.equal(w.battlePanel.selectedMoveId, null, 'identity change clears even an available old move');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, false);
        const txCount = w.battleDebug.transactionCount;
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.transactionCount, txCount, 'disabled confirm after switch creates no transaction');
        await clickBattlePanelButton(page, 'move:90.70');
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.battleLastResponse.moveId, '90.70');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R4-03 unsupported landing branches roll back atomically and keep the old battle operable', async () => {
    const cases = [
        {
            label: 'exclusive encounter 1328',
            extras: [{ templateId: 2, col: 20, row: 159, conditions: [25] }],
            beforeRetreat: async (page) => {
                await page.evaluate(() => window.__neoPort.debugWorldAddCondition(499));
            },
            expected: ['撤退落点遭遇未结算', '生物专属遭遇 #1328'],
        },
        {
            label: 'template 3 equipment failure',
            extras: [{ templateId: 3, col: 20, row: 159 }],
            expected: ['撤退落点遭遇未结算', '模板 3 尚未验证'],
        },
        {
            label: 'unsupported three-creature landing',
            extras: [
                { templateId: 1, col: 20, row: 159 },
                { templateId: 1, col: 20, row: 159 },
                { templateId: 1, col: 20, row: 159 },
            ],
            expected: ['撤退落点遭遇未结算', 'Battle 初始化失败'],
        },
    ];
    for (const scenario of cases) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { main, landing } = await prepareSeed42Battle(env, page, scenario.extras);
            await playThreeRounds(page);
            if (scenario.beforeRetreat) await scenario.beforeRetreat(page);
            let w = (await state(page)).world;
            const before = worldCheckpoint(w);
            const oldHex = { ...w.player.hex };
            await clickBattlePanelButton(page, 'move:90.50');
            await clickBattlePanelButton(page, 'confirm');
            w = (await state(page)).world;
            const tx = w.battleDebug.lastTransaction;
            assertRollbackTransaction(tx, scenario.label);
            for (const fragment of scenario.expected) {
                assert.ok(tx.reason.includes(fragment), `${scenario.label} reason missing ${fragment}: ${tx.reason}`);
            }
            assert.deepEqual(worldCheckpoint(w), before, `${scenario.label} restores exact pre-retreat world`);
            assert.deepEqual(w.player.hex, oldHex);
            assert.deepEqual(w.player.hex, { x: 20, y: 161 });
            assert.equal(w.turns, 3);
            assert.equal(w.battle.combatants.map((a) => a.id).sort().join(','), `${AI_ID},player`);
            assert.equal(w.battle.roundsResolved, 3);
            assert.equal(w.blocked.kind, 'combat');
            assert.equal(w.blocked.creatureId, main.id);
            assert.equal(w.battlePanel.open, true);
            assert.equal(w.state.activeConditionIds.includes(376), false);
            const oldAi = w.creatures.find((c) => c.id === main.id);
            assert.equal(oldAi.conditions.includes(376), false);
            for (const extra of landing) {
                const c = w.creatures.find((v) => v.id === extra.id);
                assert.ok(c, `${scenario.label}: landing creature ${extra.id} remains on map`);
                assert.deepEqual([c.col, c.row], [20, 159]);
                assert.equal(c.conditions.includes(376), false);
                assert.equal(c.equipment, null);
            }
            const retry = await clickMoveConfirm(page, '90.70');
            assert.equal(retry.battleDebug.lastTransaction.status, 'committed',
                `${scenario.label} old battle remains operable: ${retry.battleDebug.lastTransaction.reason}`);
            assert.equal(retry.turns, 4);
            assert.equal(retry.battle.roundsResolved, 4);
            assert.deepEqual(retry.player.hex, oldHex);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
