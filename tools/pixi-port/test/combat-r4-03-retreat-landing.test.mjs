import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { clickWorldButton, clickBattlePanelButton } from './r3-helpers.mjs';
import { lcgSequence, prepareSeed42Battle, clickMoveConfirm, worldCheckpoint } from './r4-helpers.mjs';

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

test('R4-03 seed 42 group A retreat to empty landing records encounter and allows map move and end turn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { main } = await prepareSeed42Battle(env, page);
        await playThreeRounds(page);
        let w = (await state(page)).world;
        const oldHex = { ...w.player.hex };
        assert.deepEqual(oldHex, { x: 20, y: 161 });
        w = await clickMoveConfirm(page, '90.50');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        const movement = w.battleLastResponse.exchange.actions.find((a) => a.actorId === 'player').movement;
        assert.equal(movement.success, true);
        assert.equal(movement.exitBattle.battleClosed, true);
        assert.deepEqual(movement.exitBattle.landingEncounter, {
            contactFailure: false, battleCreated: false, encounterId: 0,
            blockedKind: null, battleActorIds: [],
        });
        assert.deepEqual(w.player.hex, { x: 20, y: 159 });
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.equal(w.turns, 4);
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
        assert.ok(moveTile, 'a free passable neighbor remains after empty landing');
        await page.mouse.click(moveTile.screenX + 50, moveTile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: moveTile.col, y: moveTile.row });
        assert.equal(w.battle, null);
        assert.equal(w.blocked, null);
        const turnsBefore = w.turns;
        const wait = w.buttons.wait;
        assert.ok(wait);
        await page.mouse.click(wait.x + wait.width / 2, wait.y + wait.height / 2);
        w = (await state(page)).world;
        assert.equal(w.turns, turnsBefore + 1);
        assert.equal(w.battle, null);
        assert.equal(w.state.alive, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R4-03 seed 42 group B retreat onto another creature immediately creates a fresh battle with one-time equipment and a legal first action', async () => {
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

        const turnsBefore = w.turns;
        const dateBefore = w.date;
        const roundsBefore = w.battle.roundsResolved;
        const response = await page.evaluate(() =>
            window.__neoPort.debugCombatTransactionResponse('90.70', undefined));
        assert.equal(response.record.status, 'committed', response.record.reason);
        assert.equal(response.response.exchange.actions.some((a) => a.actorId === AI_ID), false,
            'old battle target/action does not leak into the new exchange');
        assert.ok(response.response.exchange.actions.every((a) =>
            a.actorId === 'player' || a.actorId === `ai:${second.id}`));
        w = (await state(page)).world;
        assert.equal(w.turns, turnsBefore + 1);
        assert.ok(Math.abs(hoursOf(w.date) - hoursOf(dateBefore) - 0.01) < 1e-6);
        assert.equal(w.battle.roundsResolved, roundsBefore + 1);
        assert.equal(w.battle.combatants.some((a) => a.id === AI_ID), false);
        assert.equal(w.battle.combatants.some((a) => a.id === `ai:${second.id}`), true);
        assert.equal(w.battleLastResponse.exchange.aiSelection.actorId, `ai:${second.id}`);
        const newAiAfter = w.creatures.find((c) => c.id === second.id);
        assert.equal(JSON.stringify(newAiAfter.equipment), newAiEquipmentBefore,
            'new enemy equipment is initialized exactly once and not rebuilt on first action');
        assert.equal(newAiAfter.conditions.includes(376), false);
        const oldAiAfter = w.creatures.find((c) => c.id === main.id);
        assert.deepEqual(oldAiAfter.conditions, oldAi.conditions, 'old enemy keeps its post-combat state');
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
            assert.equal(tx.status, 'rolled-back', `${scenario.label}: ${tx.reason}`);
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
