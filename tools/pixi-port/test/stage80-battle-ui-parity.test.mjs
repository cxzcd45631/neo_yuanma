import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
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
    }
    return (await state(page)).world;
}

function lcgSequence(trial, length = 400) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}
const highRolls = (n = 400) => Array.from({ length: n }, () => 0.9);

async function setupBattle(page, opts = {}) {
    let w = await openWorld(page);
    await page.evaluate((ids) => {
        for (const id of [25, ...ids]) window.__neoPort.debugWorldAddCondition(id);
    }, opts.playerConditions ?? []);
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const defs = opts.creatures ?? [{ templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] }];
    const creatures = [];
    for (const d of defs) {
        const c = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [d.templateId, x, y]);
        assert.ok(c);
        await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p),
            [c.id, { conditions: d.conditions, faction: d.faction, asleep: false }]);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [c.id, lcgSequence(137 + c.id)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        creatures.push(c);
    }
    const createRolls = opts.createRolls ?? (defs.length === 1 ? [0.2, 0.3, 0.0] : [0.2, 0.3, 0.4, 0.5, 0.6]);
    const created = await page.evaluate((r) => window.__neoPort.debugCombatTransactionCreate(r), createRolls);
    assert.equal(created.record.status, 'committed', created.record.reason);
    if (opts.range != null && creatures.length === 1) {
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
            [creatures[0].id, opts.range]), true);
    }
    if (opts.leaders) {
        const map = { player: opts.leaders[0] };
        creatures.forEach((c, i) => { map[`ai:${c.id}`] = opts.leaders[i + 1] ?? 0.1; });
        assert.equal(await page.evaluate((m) => window.__neoPort.debugBattleSetAllLeaders(m), map), true);
    }
    return { creatures, created, world: (await state(page)).world };
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastAttempt: w.battleLastAttempt,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, battleLastAISelection: w.battleLastAISelection,
    battleLastExchangeOrder: w.battleLastExchangeOrder, battleLastResponse: w.battleLastResponse,
    battleRoundLog: w.battleRoundLog, combatEncounterQueue: w.combatEncounterQueue,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages,
    playerFactionRep: w.playerFactionRep,
});

async function clickButton(page, w, key) {
    const b = w.buttons[key];
    assert.ok(b, `button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function clickBattlePanelButton(page, key) {
    const w = (await state(page)).world;
    const b = w.battlePanel.buttons.find((v) => v.key === key);
    assert.ok(b, `battle panel button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function startRandSpy(page) {
    await page.evaluate(() => {
        window.__uiRandCalls = 0;
        window.__uiOrigRandom = Math.random;
        Math.random = () => { window.__uiRandCalls += 1; return window.__uiOrigRandom(); };
    });
}
const randCalls = (page) => page.evaluate(() => window.__uiRandCalls);

const descriptor = (value) => value < 0.05 ? '无' : value < 0.33 ? '低' : value > 0.95 ? '完全' : value > 0.66 ? '高' : '中';
const terrain = (value) => value > 0.8 ? '险恶' : value > 0.4 ? '艰难' : value > 0.15 ? '不平' : '平坦';

test('battle screen exposes GUIBattleScreen fields, descriptors, status split, layout, order, hit preview, wounds and conditions read-only', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupBattle(page, {
            playerConditions: [163, 167, 202, 203, 204, 308],
            creatures: [{ templateId: 1, faction: 1, conditions: [25, 163, 167, 202, 203, 204, 308] }],
            range: 1, leaders: [0.9, 0.5], createRolls: [0.2, 0.9, 0.0],
        });
        const creature = creatures[0];
        const woundTx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r),
            [creature.id, new Array(40).fill(0.5)]);
        assert.equal(woundTx.record.status, 'committed', woundTx.record.reason);
        let w = (await state(page)).world;
        const before = checkpoint(w);
        const txBefore = w.battleDebug.transactionCount;
        await startRandSpy(page);
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.battlePanel.mapInputActive, false);
        assert.equal(w.battlePanel.battleEnded, false);
        const panel = w.battlePanel;
        assert.ok(panel.screen && panel.screenLayout);
        assert.equal(panel.screen.numLines, 5);
        assert.equal(panel.screen.hexFields, '距离:\n\n隐蔽:\n地形:\n');
        assert.equal(panel.screen.player.fields, '行动:\n\n\n遮挡:\n可见:\n武器:\n');
        assert.equal(panel.screen.enemy.fields, '行动:\n\n\n遮挡:\n可见:\n武器:\n');
        assert.equal(panel.screen.player.vsText, 'vs.');
        assert.equal(panel.screen.enemy.vsText, 'vs.');
        assert.equal(panel.screen.range, 1);
        assert.equal(panel.screen.rangeText, '1');
        assert.equal(panel.screen.cover, w.battle.cover);
        assert.equal(panel.screen.coverDescriptor, descriptor(w.battle.cover));
        assert.equal(panel.screen.ground, w.battle.ground);
        assert.equal(w.battle.ground, 1);
        assert.equal(panel.screen.groundDescriptor, terrain(w.battle.ground));
        assert.equal(panel.screen.groundDescriptor, '险恶');
        assert.equal(panel.screen.hexVals, '1\n\n' + descriptor(w.battle.cover) + '\n险恶\n');
        assert.equal(panel.screen.player.name, '你');
        assert.equal(panel.screen.player.weapon, '拳头');
        assert.equal(panel.screen.player.coverDescriptor, descriptor(w.battle.combatants.find((a) => a.id === 'player').cover));
        assert.equal(panel.screen.player.spottedText, '是');
        assert.equal(panel.screen.player.vals,
            '\n\n\n' + descriptor(w.battle.combatants.find((a) => a.id === 'player').cover) + '\n是\n拳头');
        assert.equal(panel.screen.player.vsVisible, false);
        assert.equal(panel.screen.enemy.weapon, '爪子');
        assert.equal(panel.screen.enemy.vsVisible, false);
        assert.equal(panel.screen.enemy.name, '狗人');
        assert.equal(panel.screen.enemy.coverDescriptor, descriptor(w.battle.combatants.find((a) => a.id.startsWith('ai:')).cover));
        assert.equal(panel.screen.enemy.spottedText, '是');
        assert.equal(panel.screen.enemy.image, 'CreDogman.png');
        assert.equal(panel.screen.enemy.vals, '\n\n\n' + descriptor(w.battle.combatants.find((a) => a.id.startsWith('ai:')).cover) + '\n是\n' + panel.screen.enemy.weapon);
        assert.ok(panel.screen.player.statusLines.length > 5, 'player status has more than NumLines');
        assert.equal(panel.screen.player.fields2,
            '状态:\n' + panel.screen.player.statusLines.slice(0, 5).map((line) => line + '\n').join(''));
        assert.equal(panel.screen.player.vals3,
            panel.screen.player.statusLines.slice(5).map((line) => line + '\n').join(''));
        assert.ok(panel.screen.enemy.statusLines.length > 5, 'enemy status has more than NumLines');
        assert.equal(panel.screen.enemy.fields2,
            '状态:\n' + panel.screen.enemy.statusLines.slice(0, 5).map((line) => line + '\n').join(''));
        assert.equal(panel.screen.enemy.vals3,
            panel.screen.enemy.statusLines.slice(5).map((line) => line + '\n').join(''));
        assert.equal(panel.screen.prevEnemy.visible, false);
        assert.equal(panel.screen.nextEnemy.visible, false);
        assert.equal(panel.hitPreview.readOnly, true);
        assert.equal(panel.hitPreview.targetId, `ai:${creature.id}`);
        assert.equal(typeof panel.hitPreview.chance, 'number');
        assert.ok(panel.sides[1].wounds !== '无');
        assert.ok(panel.conditions.player.includes(163));
        assert.ok(panel.conditions.ai[0].conditions.includes(163));
        assert.equal(panel.order.verified, true);
        assert.deepEqual(panel.order.actors.map((a) => [a.order, a.actorId, a.leader, a.isPlayer, a.isTarget]),
            [[1, 'player', 0.9, true, false], [2, `ai:${creature.id}`, 0.5, false, true]]);
        assert.equal(panel.order.actors[0].coverDescriptor, descriptor(panel.order.actors[0].cover));
        assert.deepEqual(panel.screenLayout, {
            panelImage: 'GUIBattlePanel_1360.png', zoom: 2, numLines: 5,
            weatherNode: { x: 807, y: 0 },
            playerPanel: { x: 63, y: 0, image: 'GUIBattlePanel_1360.png' },
            enemyPanel: { x: 889, y: 0, image: 'GUIBattlePanel_1360.png' },
            hex: { x: 635, y: 6 },
            playerName: { x: 67, y: 120, width: 108 },
            playerFields: { x: 171, y: 6, width: 116 },
            playerVals: { x: 301, y: 6, width: 244 },
            playerFields2: { x: 81, y: 204, width: 244 },
            playerVals2: { x: 203, y: 204, width: 244 },
            playerVals3: { x: 327, y: 204, width: 244 },
            playerVs: { x: 387, y: 6, width: 244 },
            enemyName: { x: 879, y: 120, width: 156 },
            enemyFields: { x: 1043, y: 6, width: 116 },
            enemyVals: { x: 1163, y: 6, width: 196 },
            enemyFields2: { x: 907, y: 204, width: 224 },
            enemyVals2: { x: 1027, y: 204, width: 224 },
            enemyVals3: { x: 1133, y: 204, width: 224 },
            enemyVs: { x: 1224, y: 6, width: 224 },
            hexFields: { x: 595, y: 174, width: 166 },
            hexVals: { x: 713, y: 174, width: 118 },
            prevEnemy: { x: 933, y: 156 },
            nextEnemy: { x: 963, y: 156 },
            playerImg: { x: 25, y: 0 },
            playerTargetImg: { x: 390, y: 0 },
            playerMoveImg: { x: 297, y: 6 },
            enemy: { x: 867, y: 0 },
            enemyTarget: { x: 1242, y: 0 },
            enemyMove: { x: 1159, y: 6 },
            enemyPrev: { x: 824, y: -20 },
            enemyNext: { x: 913, y: -20 },
        });
        for (const pattern of [/原版战斗面板：距离 1；隐蔽/, /原版玩家：/, /原版敌方：狗人/, /原版状态分栏：/,
            /行动顺序：1\.player/, /键盘操作：/]) {
            assert.match(panel.text, pattern);
        }
        assert.equal(panel.buttons.find((b) => b.key === 'confirm').disabledReason, '未选择动作');
        assert.equal(panel.buttonState.focusedKey, panel.buttons.find((b) => b.enabled && b.key.startsWith('move:'))?.key);
        assert.equal(panel.buttons.find((b) => b.key === panel.buttonState.focusedKey).status, 'focused');
        assert.equal(panel.textLayout.buttonsY >= panel.textLayout.height + 10, true,
            `buttons overlap text: ${JSON.stringify(panel.textLayout)}`);
        assert.equal(await randCalls(page), 0, 'opening/refreshing UI consumes no RNG');
        assert.deepEqual(checkpoint(w), before, 'opening/refreshing UI changes no world state');
        assert.equal(w.battleDebug.transactionCount, txBefore);

        // Spotted=false uses GUIBattleScreen unknown placeholders without RNG or world mutation.
        assert.equal(await page.evaluate((id) => window.__neoPort.debugBattleSetPairSight('player', id, false, false),
            creature.id), true);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.screen.range, null);
        assert.equal(w.battlePanel.screen.rangeText, '?');
        assert.equal(w.battlePanel.screen.enemy.name, '?');
        assert.equal(w.battlePanel.screen.enemy.coverDescriptor, '?');
        assert.equal(w.battlePanel.screen.enemy.spottedText, '否');
        assert.equal(w.battlePanel.screen.enemy.weapon, '?');
        assert.equal(w.battlePanel.screen.enemy.vals, '\n\n\n?\n否\n?');
        assert.equal(w.battlePanel.screen.enemy.fields2, '状态: ?\n');
        assert.equal(w.battlePanel.screen.enemy.vals3, '');
        assert.equal(w.battlePanel.screen.enemy.image, 'CreUnknown.png');
        assert.equal(w.battlePanel.screen.player.spottedText, '?');
        assert.equal(w.battlePanel.screen.hexVals, '?\n\n' + descriptor(w.battle.cover) + '\n险恶\n');
        assert.equal(await randCalls(page), 0, 'UI refresh consumes no RNG');
        const afterSight = checkpoint(w);
        await clickBattlePanelButton(page, `target:${creature.id}`);
        w = (await state(page)).world;
        assert.equal(await randCalls(page), 0, 'read-only target click consumes no RNG');
        assert.deepEqual(checkpoint(w), afterSight, 'read-only target click changes no world state');
        assert.equal(w.battleDebug.transactionCount, txBefore);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('real pointer press is visible across frames, cancel keeps state, keyboard activates and unavailable actions are rejected without RNG or transactions', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupBattle(page, { playerConditions: [143], range: 1, leaders: [0.9, 0.5] });
        const creature = creatures[0];
        let w = (await state(page)).world;
        const txBefore = w.battleDebug.transactionCount;
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        const before = checkpoint(w);
        await startRandSpy(page);
        const enabledMove = w.battlePanel.buttons.find((b) => b.key.startsWith('move:') && b.enabled);
        const disabledMove = w.battlePanel.buttons.find((b) => b.key.startsWith('move:') && !b.enabled);
        assert.ok(enabledMove && disabledMove);
        assert.equal(w.battlePanel.selectedMoveId, null);

        // Pointer down shows pressed state on the next frame without selecting/committing.
        const cx = enabledMove.x + enabledMove.width / 2;
        const cy = enabledMove.y + enabledMove.height / 2;
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        await page.waitForFunction((key) => {
            const p = window.__neoPort.getState().world?.battlePanel;
            return p?.buttonState?.pressedKey === key && p.buttons.find((b) => b.key === key)?.pressed === true;
        }, enabledMove.key);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.buttons.find((b) => b.key === enabledMove.key).status, 'pressed');
        assert.equal(w.battlePanel.selectedMoveId, null);
        assert.deepEqual(checkpoint(w), before);
        assert.equal(await randCalls(page), 0);
        assert.equal(w.battleDebug.transactionCount, txBefore);

        // Releasing away from the pressed button cancels and keeps selection unchanged.
        await page.mouse.move(enabledMove.x - 20, enabledMove.y - 20);
        await page.mouse.up();
        await page.waitForFunction(() => window.__neoPort.getState().world?.battlePanel?.buttonState?.pressedKey === null);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'cancel');
        assert.equal(w.battlePanel.selectedMoveId, null);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === enabledMove.key).pressed, false);
        assert.deepEqual(checkpoint(w), before);
        assert.equal(await randCalls(page), 0);
        assert.equal(w.battleDebug.transactionCount, txBefore);

        // Real click selects the move; disabled click is rejected with no mutation.
        await clickBattlePanelButton(page, enabledMove.key);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, enabledMove.key.slice(5));
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        const selectedBefore = w.battlePanel.selectedMoveId;
        await clickBattlePanelButton(page, disabledMove.key);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'reject');
        assert.equal(w.battlePanel.buttonState.lastAction.key, disabledMove.key);
        assert.match(w.battlePanel.buttonState.lastAction.reason, /unavailable|unknown|不可用|未选择/);
        assert.equal(w.battlePanel.selectedMoveId, selectedBefore, 'disabled click does not change selection');
        assert.deepEqual(checkpoint(w), before, 'disabled click changes no world state');
        assert.equal(await randCalls(page), 0);
        assert.equal(w.battleDebug.transactionCount, txBefore);

        // Keyboard focus moves onto the disabled button and Enter rejects it without mutation.
        for (let i = 0; i < 80; i++) {
            w = (await state(page)).world;
            if (w.battlePanel.buttonState.focusedKey === disabledMove.key) break;
            await page.keyboard.press('ArrowDown');
        }
        w = (await state(page)).world;
        assert.equal(w.battlePanel.buttonState.focusedKey, disabledMove.key);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === disabledMove.key).focused, true);
        assert.equal(w.battlePanel.buttons.find((b) => b.key === disabledMove.key).status, 'disabled');
        await page.keyboard.press('Enter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'reject');
        assert.equal(w.battlePanel.buttonState.lastAction.key, disabledMove.key);
        assert.equal(w.battlePanel.selectedMoveId, selectedBefore);
        assert.deepEqual(checkpoint(w), before);
        assert.equal(await randCalls(page), 0);
        assert.equal(w.battleDebug.transactionCount, txBefore);

        // Keyboard activation selects an enabled move and confirms through the transaction API.
        for (let i = 0; i < 80; i++) {
            w = (await state(page)).world;
            if (w.battlePanel.buttonState.focusedKey === enabledMove.key) break;
            await page.keyboard.press('ArrowDown');
        }
        w = (await state(page)).world;
        assert.equal(w.battlePanel.buttonState.focusedKey, enabledMove.key);
        await page.keyboard.press('Enter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, enabledMove.key.slice(5));
        for (let i = 0; i < 80; i++) {
            w = (await state(page)).world;
            if (w.battlePanel.buttonState.focusedKey === 'confirm') break;
            await page.keyboard.press('ArrowDown');
        }
        w = (await state(page)).world;
        assert.equal(w.battlePanel.buttonState.focusedKey, 'confirm');
        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), highRolls());
        await page.keyboard.press('Space');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.transactionCount, txBefore + 1);
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-response');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'confirm');
        assert.equal(w.battlePanel.buttonState.lastAction.transactionStatus, 'committed');
        assert.equal(w.turns, before.turns + 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('multi-target order, prev/next enemy buttons and keyboard arrows switch targets without RNG or world mutation', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupBattle(page, {
            creatures: [
                { templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] },
                { templateId: 1, faction: 2, conditions: [25, 50, 60, 149, 151, 498, 157] },
            ],
            leaders: [0.9, 0.5, 0.4],
        });
        const [first, second] = creatures;
        let w = (await state(page)).world;
        const txBefore = w.battleDebug.transactionCount;
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        const before = checkpoint(w);
        await startRandSpy(page);
        assert.equal(w.battlePanel.order.verified, true);
        assert.deepEqual(w.battlePanel.order.actors.map((a) => a.actorId), ['player', `ai:${first.id}`, `ai:${second.id}`]);
        await clickBattlePanelButton(page, `target:${first.id}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, first.id);
        assert.equal(w.battlePanel.screen.nextEnemy.visible, true);
        assert.equal(w.battlePanel.screen.nextEnemy.creatureId, second.id);
        assert.equal(w.battlePanel.screen.prevEnemy.visible, false);
        assert.ok(w.battlePanel.buttons.some((b) => b.key === 'nextEnemy' && b.enabled));
        assert.equal(w.battlePanel.buttons.some((b) => b.key === 'prevEnemy'), false);
        await clickBattlePanelButton(page, 'nextEnemy');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        assert.equal(w.battlePanel.hitPreview.targetId, `ai:${second.id}`);
        assert.equal(w.battlePanel.screen.prevEnemy.visible, true);
        assert.equal(w.battlePanel.screen.prevEnemy.creatureId, first.id);
        assert.equal(w.battlePanel.screen.nextEnemy.visible, false);
        assert.ok(w.battlePanel.buttons.some((b) => b.key === 'prevEnemy' && b.enabled));
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'next-enemy');
        assert.equal(await randCalls(page), 0);
        assert.deepEqual(checkpoint(w), before);
        assert.equal(w.battleDebug.transactionCount, txBefore);

        await page.keyboard.press('ArrowLeft');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, first.id);
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'prev-enemy');
        await page.keyboard.press('ArrowRight');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'next-enemy');
        // No next target beyond the last combatant: rejected, no selection change.
        await page.keyboard.press('ArrowRight');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'reject');
        assert.equal(w.battlePanel.buttonState.lastAction.key, 'nextEnemy');
        assert.equal(await randCalls(page), 0);
        assert.deepEqual(checkpoint(w), before);
        assert.equal(w.battleDebug.transactionCount, txBefore);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Escape closes and reopens the battle panel, battle end keeps the result, and close returns to a usable map', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupBattle(page, {
            playerConditions: [25, 151, 137, 143, 147],
            creatures: [{ templateId: 1, faction: 1, conditions: [25, 151, 498, 137, 143, 147, 506] }],
            range: 0, leaders: [0.5, 0.9],
        });
        const creature = creatures[0];
        let w = (await state(page)).world;
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        await page.keyboard.press('Escape');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, false);
        assert.equal(w.battlePanel.mapInputActive, true);
        assert.ok(w.battle, 'closing the panel does not close the battle');
        assert.equal(w.battlePanel.buttonState.lastAction.kind, 'close');
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);

        await clickBattlePanelButton(page, 'move:90.104');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.104');
        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), highRolls());
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.battlePanel.open, true, 'panel remains open to show the final result');
        assert.equal(w.battlePanel.battleEnded, true);
        assert.equal(w.battlePanel.mapInputActive, false);
        assert.match(w.battlePanel.text, /战斗结束：面板保留最后结算信息/);
        assert.ok(w.battlePanel.buttons.some((b) => b.key === 'close' && b.enabled && b.label.includes('返回地图')));
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'close').focused, true);
        await clickBattlePanelButton(page, 'close');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, false);
        assert.equal(w.battlePanel.mapInputActive, true);
        assert.equal(w.battlePanel.buttonState.focusedKey, null);
        const moveTile = w.ring1.find((t) => t.passable && !t.barterTile &&
            !(t.col === w.player.hex.x && t.row === w.player.hex.y) &&
            !w.creatures.some((c) => c.col === t.col && c.row === t.row));
        assert.ok(moveTile);
        await page.mouse.click(moveTile.screenX + 50, moveTile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: moveTile.col, y: moveTile.row });
        assert.equal(w.battle, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
