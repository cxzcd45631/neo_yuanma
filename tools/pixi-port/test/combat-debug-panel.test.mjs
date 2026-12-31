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

async function setupBattle(page, { rifle = false, range = null } = {}) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    if (rifle) {
        const rifleUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1')))[0];
        assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), rifleUid)).ok);
        const ammoUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
        assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammoUid, rifleUid])).ok);
        for (let i = 0; i < 5; i++) {
            w = (await state(page)).world;
            if (w.player.attackMode.id === 2) break;
            await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
        }
        w = (await state(page)).world;
        assert.equal(w.player.attackMode.id, 2);
    }
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(null, null)), false);
    if (range != null) assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, range]), true);
    return { world: (await state(page)).world, battle: created.battle, creature };
}

const rolls = (head = [], fill = 0.5, count = 240) => {
    const arr = new Array(count).fill(fill);
    head.forEach((v, i) => { arr[i] = v; });
    return arr;
};

test('battle panel exposes transaction summaries, audits, movement and player attack condition applications', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, { rifle: true, range: 2 });
        const aiId = `ai:${creature.id}`;
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('encounter')), true);
        let w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.match(w.battlePanel.text, /战斗入口（只读；未结算）/);
        assert.match(w.battlePanel.text, /事务 #\d+ battle-create/);
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-create');
        assert.equal(w.battleDebug.conditionApplications.length, 0);

        const order = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('90.33', '90.41'));
        assert.equal(order.record.status, 'read-only');
        w = (await state(page)).world;
        assert.equal(w.battleLastOrderAudit.tie, true);
        assert.equal(w.battleLastOrderAudit.exchangeAllowed, false);
        assert.equal(w.battleDebug.lastOrderAudit.playerMoveId, '90.33');
        assert.equal(w.battleDebug.lastOrderAudit.nextActor, null);
        assert.deepEqual(w.battleDebug.lastOrderAudit.blockers, ['order-tie-unresolved', 'leader-unverified', 'ai-move-selection-unresolved']);
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-order');
        assert.equal(w.battleDebug.lastTransaction.status, 'read-only');
        assert.match(w.battlePanel.text, /顺序审计 90\.33\/90\.41：先手 平手；允许交换 否；阻断 order-tie-unresolved,leader-unverified,ai-move-selection-unresolved/);

        const death = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.equal(death.record.status, 'read-only');
        w = (await state(page)).world;
        assert.equal(w.battleLastDeathAudit.settlementBlocked, true);
        assert.equal(w.battleDebug.lastDeathAudit.playerWouldDie, false);
        assert.equal(w.battleDebug.lastDeathAudit.aiWouldDie, false);
        assert.equal(w.battleDebug.lastDeathAudit.settlementBlocked, true);
        assert.equal(w.battleDebug.lastDeathAudit.deathSettlementEnabled, false);
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-death-audit');
        assert.match(w.battlePanel.text, /死亡审计 玩家正常\/AI正常；结算阻断；阻断 6 项/);

        const hit = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', r), rolls([0, 0]));
        assert.equal(hit.record.status, 'committed', hit.record.reason);
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-attack');
        assert.equal(w.battleDebug.lastTransaction.status, 'committed');
        assert.equal(w.battleDebug.lastTransaction.applied, true);
        const playerApps = w.battleDebug.conditionApplications.find((c) => c.source === 'player-attack');
        assert.ok(playerApps);
        assert.equal(playerApps.moveId, '90.41');
        assert.equal(playerApps.actorId, 'player');
        assert.equal(playerApps.targetId, aiId);
        assert.deepEqual(playerApps.attacker.map((c) => [c.id, c.applied, c.effect]), [[211, true, 'add']]);
        assert.deepEqual(playerApps.pair.map((p) => [p.id, p.effect, p.applied]), [
            [140, 'attack', true], [491, 'faction-rep', true], [491, 'faction-rep', true],
        ]);
        assert.match(w.battlePanel.text, /玩家攻击 90\.41 命中：自身\[无\] 对方\[无\] 攻击者\[211\] 配对\[140,491,491\]/);

        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(143));
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 143, 145] }), creature.id);
        const move = await page.evaluate(() => window.__neoPort.debugCombatTransactionMovement('player', '90.107', []));
        assert.equal(move.record.status, 'committed', move.record.reason);
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastMovement.moveId, '90.107');
        assert.equal(w.battleDebug.lastMovement.rangeBefore, 2);
        assert.equal(w.battleDebug.lastMovement.rangeAfter, 1);
        assert.deepEqual(w.battleDebug.lastMovement.usApplied.map((c) => [c.id, c.effect]), [[98, 'add'], [340, 'add']]);
        assert.deepEqual(w.battleDebug.lastMovement.pair.map((p) => [p.id, p.effect, p.applied]), [[138, 'approach', true]]);
        const moveApps = w.battleDebug.conditionApplications.find((c) => c.source === 'movement');
        assert.ok(moveApps);
        assert.equal(moveApps.moveId, '90.107');
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-movement');
        assert.match(w.battlePanel.text, /移动 90\.107 成功：距离 2→1；自身\[98,340\] 对方\[无\] 配对\[138\]/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('battle panel exposes AI attack condition applications and 504/491 summary', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, { range: 1 });
        const aiId = `ai:${creature.id}`;
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('encounter')), true);
        const hit = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r), [creature.id, rolls([0, 0])]);
        assert.equal(hit.record.status, 'committed', hit.record.reason);
        let w = (await state(page)).world;
        const apps = w.battleDebug.conditionApplications.find((c) => c.source === 'ai-attack');
        assert.ok(apps);
        assert.equal(apps.actorId, aiId);
        assert.equal(apps.targetId, 'player');
        assert.deepEqual(apps.us.map((c) => [c.id, c.effect, c.applied]), [[155, 'just-moved', true], [737, 'add', true]]);
        assert.deepEqual(apps.pair.map((p) => [p.id, p.effect, p.applied]), [
            [140, 'attack', true], [491, 'faction-rep', true], [491, 'faction-rep', true],
        ]);
        assert.equal(w.battleLastAIAttack.pairConditions.filter((p) => p.effect === 'faction-rep')[0].detail.condition504Added, true);
        assert.match(w.battlePanel.text, /AI攻击 90\.33 命中：自身\[155,737\] 对方\[无\] 攻击者\[无\] 配对\[140,491,491\]/);
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-ai-attack');
        assert.equal(w.battleDebug.lastTransaction.applied, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('battle panel stays visible after non-lethal exit and exposes exit condition applications', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const aiId = `ai:${creature.id}`;
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('encounter')), true);
        await page.evaluate(() => {
            for (const id of [151, 137, 143, 147]) window.__neoPort.debugWorldAddCondition(id);
        });
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { conditions: [25, 151, 498, 137, 143, 147, 506], asleep: false }), creature.id);
        const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', []));
        assert.equal(res.record.status, 'committed', res.record.reason);
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.battlePanel.open, true, 'panel remains open to show last exit');
        assert.equal(w.battleDebug.lastExit.moveId, '90.104');
        assert.equal(w.battleDebug.lastExit.actorId, 'player');
        assert.equal(w.battleDebug.lastExit.targetId, aiId);
        assert.equal(w.battleDebug.lastExit.exitReason, 'all-condition-500');
        assert.equal(w.battleDebug.lastExit.battleClosed, true);
        assert.deepEqual(w.battleDebug.lastExit.usApplied.map((c) => [c.id, c.effect]), [
            [137, 'remove'], [155, 'just-moved'], [500, 'add'],
        ]);
        assert.deepEqual(w.battleDebug.lastExit.themApplied.map((c) => [c.id, c.effect]), [[500, 'add']]);
        assert.equal(w.battleDebug.lastExit.pairApplied.length, 1);
        assert.equal(w.battleDebug.lastExit.pairApplied[0].id, 496);
        assert.equal(w.battleDebug.lastExit.pairApplied[0].detail.delta, 1);
        const apps = w.battleDebug.conditionApplications.find((c) => c.source === 'battle-exit');
        assert.ok(apps);
        assert.equal(apps.moveId, '90.104');
        assert.deepEqual(apps.pair.map((p) => p.id), [496]);
        assert.equal(w.battleDebug.lastTransaction.kind, 'battle-exit');
        assert.equal(w.battleDebug.lastTransaction.applied, true);
        assert.match(w.battlePanel.text, /退出 90\.104：all-condition-500；自身\[137,155,500\] 对方\[500\] 配对\[496\]；战场已关闭/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
