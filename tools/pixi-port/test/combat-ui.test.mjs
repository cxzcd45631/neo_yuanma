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

test('battle panel exposes both sides, distance/cover/ground, modes/ammo, AI selection, hit preview, wounds, conditions and transactions without RNG or mutation', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupBattle(page, { range: 1, leaders: [0.9, 0.5] });
        const creature = creatures[0];
        const woundTx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIWound(id, r),
            [creature.id, new Array(40).fill(0.5)]);
        assert.equal(woundTx.record.status, 'committed', woundTx.record.reason);
        const selTx = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAISelection(id, r),
            [creature.id, lcgSequence(42)]);
        assert.equal(selTx.record.status, 'committed', selTx.record.reason);
        let w = (await state(page)).world;
        const before = checkpoint(w);
        const txBefore = w.battleDebug.transactionCount;
        await startRandSpy(page);
        await clickButton(page, w, 'encounter');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        const text = w.battlePanel.text;
        for (const pattern of [/战斗者列表：/, /模式与弹药：/, /配对距离：/, /距离 1；掩体/, /地面/,
            /可用动作：/, /阻断：/, /AI 选招：/, /命中预览：/, /最近伤口：/, /最近条件：/,
            /事务 #\d+/, /退出战斗\/非致死交谈：90\.104/, /本面板不是原版 SWF 像素复刻/]) {
            assert.match(text, pattern);
        }
        assert.equal(w.battlePanel.sides.length, 2);
        assert.equal(w.battlePanel.sides[0].actorId, 'player');
        assert.equal(w.battlePanel.sides[1].actorId, `ai:${creature.id}`);
        assert.ok(w.battlePanel.sides[1].wounds !== '无', 'AI wound is shown');
        assert.equal(w.battlePanel.hitPreview.readOnly, true);
        assert.equal(w.battlePanel.hitPreview.targetId, `ai:${creature.id}`);
        assert.equal(typeof w.battlePanel.hitPreview.chance, 'number');
        assert.ok(w.battlePanel.aiSelection);
        assert.equal(w.battlePanel.aiSelection.actorId, `ai:${creature.id}`);
        assert.ok(w.battlePanel.wounds.ai[0].summary !== '无');
        assert.ok(w.battlePanel.conditions.player.includes(25));
        assert.ok(w.battlePanel.lastTransactions.length >= 3);
        assert.equal(await randCalls(page), 0, 'opening/refreshing UI consumes no RNG');
        assert.deepEqual(checkpoint(w), before, 'opening/refreshing UI changes no world state');
        assert.equal(w.battleDebug.transactionCount, txBefore);
        await clickBattlePanelButton(page, `target:${creature.id}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, creature.id);
        assert.equal(await randCalls(page), 0);
        assert.deepEqual(checkpoint(w), before);
        assert.equal(w.battleDebug.transactionCount, txBefore);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('real click move selection and confirm calls the WorldSession battle-response transaction API', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupBattle(page, { playerConditions: [143], range: 1, leaders: [0.9, 0.5] });
        const creature = creatures[0];
        let w = (await state(page)).world;
        const txBefore = w.battleDebug.transactionCount;
        await clickButton(page, w, 'encounter');
        await startRandSpy(page);
        const beforePreview = checkpoint((await state(page)).world);
        await clickBattlePanelButton(page, 'move:90.107');
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, '90.107');
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        assert.match(w.battlePanel.text, /已选动作 90\.107/);
        assert.match(w.battlePanel.text, /检查\[/);
        assert.equal(await randCalls(page), 0);
        assert.deepEqual(checkpoint(w), beforePreview);
        assert.equal(w.battleDebug.transactionCount, txBefore);
        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), highRolls());
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.transactionCount, txBefore + 1);
        const rec = w.battleDebug.lastTransaction;
        assert.equal(rec.kind, 'battle-response');
        assert.equal(rec.status, 'committed', rec.reason);
        assert.match(w.battlePanel.text, /最近响应 90\.107：遭遇 236→236；应用236；EndDMTurn 0\.01h/);
        assert.match(w.battlePanel.text, /最近事务历史：/);
        assert.ok(w.battlePanel.lastTransactions.some((t) => t.kind === 'battle-response' && t.status === 'committed'));
        assert.ok(w.battlePanel.aiSelection, 'AI selection state exposed after response');
        assert.equal(w.turns, beforePreview.turns + 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('multi-AI panel lists all combatants and switches target by real click without RNG or world mutation', async () => {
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
        assert.equal(w.battlePanel.open, true);
        assert.equal(w.battlePanel.sides.length, 3);
        assert.ok(w.battlePanel.buttons.some((b) => b.key === `target:${first.id}`));
        assert.ok(w.battlePanel.buttons.some((b) => b.key === `target:${second.id}`));
        const before = checkpoint(w);
        await startRandSpy(page);
        await clickBattlePanelButton(page, `target:${second.id}`);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedTargetId, second.id);
        assert.equal(w.battlePanel.hitPreview.targetId, `ai:${second.id}`);
        assert.match(w.battlePanel.text, new RegExp(`target:${second.id}|AI#${second.id}|#${second.id}`));
        assert.equal(await randCalls(page), 0, 'target switch consumes no RNG');
        assert.deepEqual(checkpoint(w), before, 'target switch changes no world state');
        assert.equal(w.battleDebug.transactionCount, txBefore);
        const enabledMove = w.battlePanel.buttons.find((b) => b.key.startsWith('move:') && b.enabled);
        assert.ok(enabledMove, 'target has an available move');
        await clickBattlePanelButton(page, enabledMove.key);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.selectedMoveId, enabledMove.key.slice(5));
        assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
        await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), highRolls());
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.transactionCount, txBefore + 1);
        assert.equal(w.battleDebug.lastTransaction.status, 'refused');
        assert.match(w.battlePanel.text, /最近事务阻断\/回滚：refused/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('real click exit battle 90.104 and non-lethal talk 90.7 are offered by the panel and commit through battle-response', async () => {
    for (const [moveId, aiConds, playerConds] of [
        ['90.104', [25, 151, 498, 137, 143, 147, 506], [25, 151, 137, 143, 147]],
        ['90.7', [25, 151, 506, 137, 143, 147], [25, 151, 137, 143, 147]],
    ]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creatures } = await setupBattle(page, {
                playerConditions: playerConds,
                creatures: [{ templateId: 1, faction: 1, conditions: aiConds }],
                range: 0, leaders: [0.5, 0.9],
            });
            const creature = creatures[0];
            let w = (await state(page)).world;
            await clickButton(page, w, 'encounter');
            w = (await state(page)).world;
            const btn = w.battlePanel.buttons.find((b) => b.key === `move:${moveId}`);
            assert.ok(btn, `${moveId} button offered`);
            assert.match(btn.label, moveId === '90.104' ? /退出战斗/ : /非致死交谈/);
            assert.match(w.battlePanel.text, /退出战斗\/非致死交谈：90\.104/);
            const before = checkpoint(w);
            await clickBattlePanelButton(page, `move:${moveId}`);
            w = (await state(page)).world;
            assert.equal(w.battlePanel.selectedMoveId, moveId);
            assert.equal(w.battlePanel.buttons.find((b) => b.key === 'confirm').enabled, true);
            assert.deepEqual(checkpoint(w), before, 'selecting exit move changes no world state');
            await page.evaluate((r) => window.__neoPort.debugSetCombatUiRolls(r), highRolls());
            await clickBattlePanelButton(page, 'confirm');
            w = (await state(page)).world;
            const rec = w.battleDebug.lastTransaction;
            assert.equal(rec.kind, 'battle-response');
            assert.equal(rec.status, 'committed', rec.reason);
            assert.equal(w.battle, null);
            assert.match(w.battlePanel.text, new RegExp(`退出 ${moveId.replace('.', '\\.')}：`));
            assert.equal(w.battlePanel.open, true);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});
