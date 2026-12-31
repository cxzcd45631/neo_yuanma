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

function lcgSequence(trial, length = 160) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

async function setupBattle(page, aiConditions, aiVitals = undefined) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate(([id, conditions, vitals]) => window.__neoPort.debugCreaturePatch(id, {
        conditions, asleep: false, ...(vitals ? { vitals } : {}),
    }), [creature.id, aiConditions, aiVitals]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    return { creature };
}

test('death audit text matches real settlement capabilities while remaining read-only', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, [25, 50, 60, 149, 151, 498, 157], { blood: 0 });
        const auditRes = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.equal(auditRes.record.status, 'read-only', auditRes.record.reason);
        const a = auditRes.audit;
        assert.equal(a.readOnly, true);
        assert.equal(a.settlementBlocked, true);
        assert.equal(a.deathSettlementEnabled, false);
        assert.equal(a.ai.wouldDie, true);
        assert.equal(a.ai.creatureId, creature.id);
        const byId = Object.fromEntries(a.blockerSnapshots.map((b) => [b.id, b.detail]));
        assert.match(byId['death-settlement-disabled'], /保持只读/);
        assert.match(byId['death-settlement-disabled'], /runCombatTransactionAIDeath/);
        assert.match(byId['death-settlement-disabled'], /runCombatTransactionPlayerDeath/);
        assert.match(byId['player-killcreature-endgame-unresolved'], /真实事务 runCombatTransactionPlayerDeath 已实现/);
        assert.match(byId['ai-killcreature-corpse-loot-unresolved'], /真实事务 runCombatTransactionAIDeath 已实现/);
        assert.match(byId['ai-killcreature-corpse-loot-unresolved'], /LootHex\/DepositLoot/);
        assert.match(byId['corpse-treasure-drop-unresolved'], /真实事务已实现 ground→camp/);
        assert.match(byId['post-death-condition-cleanup-unresolved'], /despawn 队列仍未实现/);
        assert.match(byId['battle-remove-queue-close-unresolved'], /真实 AI\/玩家死亡事务已实现/);
        assert.ok(!Object.values(byId).some((text) => /硬禁用死亡结算|AI 死亡链 AICreature\.KillCreature\/GetItems\/RemoveCreature 尚未实现|nCorpseID treasure 生成与 DropItem\/LootHex\/DepositLoot ground-camp 容量尚未实现/.test(text)));

        const real = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), lcgSequence(401));
        assert.equal(real.record.status, 'committed', real.record.reason);
        assert.equal(real.settlement.creatureId, creature.id);
        assert.equal(real.settlement.deathState.alive, false);
        assert.equal(real.settlement.postCombat.conditionQueueModeled, true);
        assert.equal(real.settlement.postCombat.despawnQueue, false);
        assert.ok(real.settlement.drops.length > 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('death audit remains read-only while real player death settles GameOver and unsupported multi-death still refuses', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page, [25, 50, 60, 149, 151, 498, 157, 506]);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const auditBefore = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.equal(auditBefore.record.status, 'read-only', auditBefore.record.reason);
        assert.equal(auditBefore.audit.player.wouldDie, true);
        const worldAfterAudit = (await state(page)).world;
        assert.ok(worldAfterAudit.battle, 'audit does not close battle');
        assert.equal(worldAfterAudit.state.alive, false);
        assert.equal(worldAfterAudit.battleLastPlayerDeath, null);

        // Both player and AI dead: multi-death order still explicitly refuses.
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 50, 60, 149, 151, 498, 157], vitals: { blood: 0 } }), creature.id);
        const both = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), lcgSequence(402, 32));
        assert.equal(both.record.status, 'refused');
        assert.match(both.record.reason, /玩家已死亡/);
        const bothPlayer = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerDeath(r), lcgSequence(402, 32));
        assert.equal(bothPlayer.record.status, 'refused');
        assert.match(bothPlayer.record.reason, /AI 同时处于死亡状态/);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 50, 60, 149, 151, 498, 157], vitals: { blood: 1 } }), creature.id);
        const real = await page.evaluate((r) => window.__neoPort.debugCombatTransactionPlayerDeath(r), lcgSequence(403, 32));
        assert.equal(real.record.status, 'committed', real.record.reason);
        assert.equal(real.settlement.gameOver.active, true);
        assert.equal(real.settlement.postCombat.despawnQueue, false);
        assert.equal(real.settlement.postCombat.conditionQueueModeled, true);
        assert.equal(real.settlement.battleAfter.closed, true);
        const full = await state(page);
        assert.equal(full.phase, 'gameover');
        assert.equal(full.gameOver?.active ?? full.gameOverPending?.active, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
