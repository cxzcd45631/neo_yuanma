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
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

async function setupBattle(page) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(null, null)), false);
    return { world: (await state(page)).world, battle: created.battle, creature };
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
    battle: w.battle, battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, blocked: w.blocked, pendingEncounters: w.pendingEncounters,
    messages: w.messages });

test('order audit sorts BattleMove fOrder ascending, reports ties and unverified leaders, and never mutates state', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const before = checkpoint((await state(page)).world);
        const aiId = `ai:${creature.id}`;

        const tied = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('90.33', '90.41'));
        assert.equal(tied.record.kind, 'battle-order');
        assert.equal(tied.record.status, 'read-only');
        assert.equal(tied.record.applied, false);
        assert.equal(tied.record.rngDraws, 0);
        assert.equal(tied.record.rngCommitted, 0);
        assert.equal(tied.record.rngCursor, 0);
        assert.equal(tied.record.stateUnchanged, true);
        const a = tied.audit;
        assert.equal(a.playerMoveId, '90.33');
        assert.equal(a.aiMoveId, '90.41');
        assert.equal(a.playerOrder, 0.75);
        assert.equal(a.aiOrder, 0.75);
        assert.equal(a.tie, true);
        assert.deepEqual(a.tieActors, ['player', aiId]);
        assert.equal(a.nextActor, null);
        assert.equal(a.exchangeAllowed, false);
        assert.equal(a.leaderVerified, false);
        assert.equal(a.orderVerified, false);
        assert.equal(a.playerLeader, null);
        assert.equal(a.aiSelectionAssumed, true);
        assert.deepEqual(a.sorted.map((e) => [e.actorId, e.moveId, e.order, e.tie]), [
            ['player', '90.33', 0.75, true], [aiId, '90.41', 0.75, true],
        ]);
        assert.deepEqual(a.originalCombatantOrder, ['player', aiId]);
        assert.deepEqual(a.blockers, ['order-tie-unresolved', 'leader-unverified', 'ai-move-selection-unresolved']);
        assert.equal(a.readOnly, true);

        const playerFirst = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('90.52', '90.41'));
        assert.equal(playerFirst.record.status, 'read-only');
        assert.equal(playerFirst.audit.playerOrder, 0.15);
        assert.equal(playerFirst.audit.aiOrder, 0.75);
        assert.equal(playerFirst.audit.tie, false);
        assert.deepEqual(playerFirst.audit.tieActors, []);
        assert.equal(playerFirst.audit.nextActor, 'player');
        assert.deepEqual(playerFirst.audit.sorted.map((e) => [e.actorId, e.moveId, e.order, e.tie]), [
            ['player', '90.52', 0.15, false], [aiId, '90.41', 0.75, false],
        ]);
        assert.deepEqual(playerFirst.audit.blockers, ['leader-unverified', 'ai-move-selection-unresolved']);
        assert.equal(playerFirst.audit.exchangeAllowed, false);

        const aiFirst = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('90.33', '90.52'));
        assert.equal(aiFirst.audit.tie, false);
        assert.equal(aiFirst.audit.nextActor, aiId);
        assert.deepEqual(aiFirst.audit.sorted.map((e) => [e.actorId, e.moveId, e.order, e.tie]), [
            [aiId, '90.52', 0.15, false], ['player', '90.33', 0.75, false],
        ]);
        assert.equal(aiFirst.audit.exchangeAllowed, false);

        const badPlayer = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('99.99', '90.41'));
        assert.equal(badPlayer.record.status, 'refused');
        assert.match(badPlayer.record.reason, /玩家行动 99.99/);
        assert.equal(badPlayer.record.rngDraws, 0);
        assert.equal(badPlayer.audit, null);
        const badAi = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('90.33', '99.99'));
        assert.equal(badAi.record.status, 'refused');
        assert.match(badAi.record.reason, /AI 行动 99.99/);
        assert.equal(badAi.record.rngDraws, 0);

        assert.deepEqual(checkpoint((await state(page)).world), before, 'all order audits leave world state untouched');
        const log = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        const orderLog = log.filter((r) => r.kind === 'battle-order');
        assert.ok(orderLog.length >= 5);
        assert.ok(orderLog.every((r) => r.rngDraws === 0 && r.rngCommitted === 0 && r.rngCursor === 0));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('order audit refuses without a battle and leaves world unchanged', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const before = checkpoint((await state(page)).world);
        const refused = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('90.33', '90.41'));
        assert.equal(refused.record.kind, 'battle-order');
        assert.equal(refused.record.status, 'refused');
        assert.match(refused.record.reason, /战场尚未创建/);
        assert.equal(refused.record.rngDraws, 0);
        assert.equal(refused.audit, null);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
