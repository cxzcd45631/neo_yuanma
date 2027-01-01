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
    return { world: (await state(page)).world, battle: created.battle, creature };
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
    battle: w.battle, battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, blocked: w.blocked, pendingEncounters: w.pendingEncounters,
    messages: w.messages });

test('death audit reports healthy combatants as read-only with all settlement blockers', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const before = checkpoint((await state(page)).world);
        const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.equal(res.record.kind, 'battle-death-audit');
        assert.equal(res.record.status, 'read-only');
        assert.equal(res.record.applied, false);
        assert.equal(res.record.rngDraws, 0);
        assert.equal(res.record.rngCommitted, 0);
        assert.equal(res.record.rngCursor, 0);
        assert.equal(res.record.stateUnchanged, true);
        const a = res.audit;
        assert.ok(a);
        assert.equal(a.battlePresent, true);
        assert.equal(a.pairActorId, 'player');
        assert.equal(a.targetId, `ai:${creature.id}`);
        assert.equal(a.player.subject, 'player');
        assert.equal(a.player.aliveFlag, true);
        assert.deepEqual(a.player.fatalConditions, []);
        assert.deepEqual(a.player.fatalConditionNames, []);
        assert.equal(a.player.blood > 0, true);
        assert.equal(a.player.bloodNonPositive, false);
        assert.equal(a.player.wouldDie, false);
        assert.deepEqual(a.player.triggers, []);
        assert.equal(a.player.settlementBlocked, true);
        assert.ok(a.player.unresolvedSteps.some((s) => s.includes('Player.KillCreature')));
        assert.ok(a.player.unresolvedSteps.some((s) => s.includes('CheckPlayerDeath')));
        assert.ok(a.player.unresolvedSteps.some((s) => s.includes('GameOverState')));
        assert.equal(a.ai.subject, 'ai');
        assert.equal(a.ai.id, `ai:${creature.id}`);
        assert.equal(a.ai.creatureId, creature.id);
        assert.equal(a.ai.templateId, 1);
        assert.equal(a.ai.aliveFlag, null);
        assert.deepEqual(a.ai.fatalConditions, []);
        assert.equal(a.ai.bloodNonPositive, false);
        assert.equal(a.ai.wouldDie, false);
        assert.deepEqual(a.ai.triggers, []);
        assert.ok(a.ai.unresolvedSteps.some((s) => s.includes('AICreature.KillCreature')));
        assert.ok(a.ai.unresolvedSteps.some((s) => s.includes('GenerateTreasure')));
        assert.ok(a.ai.unresolvedSteps.some((s) => s.includes('LootHex')));
        assert.equal(a.settlementBlocked, true);
        assert.equal(a.deathSettlementEnabled, false);
        assert.deepEqual(a.blockers, [
            'death-settlement-disabled',
            'player-killcreature-endgame-unresolved',
            'ai-killcreature-corpse-loot-unresolved',
            'corpse-treasure-drop-unresolved',
            'post-death-condition-cleanup-unresolved',
            'battle-remove-queue-close-unresolved',
        ]);
        assert.deepEqual(a.existingGuards, {
            playerFatalTransactionsRefuse: true,
            aiFatalTransactionsRefuse: true,
            bloodNonPositiveTransactionsRefuse: true,
        });
        assert.equal(a.readOnly, true);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('death audit reports player fatal condition, AI fatal condition, and nonpositive blood without settling death', async () => {
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page);
            await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
            let w = (await state(page)).world;
            assert.equal(w.state.alive, false);
            const before = checkpoint(w);
            const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
            assert.equal(res.record.status, 'read-only');
            assert.equal(res.record.stateUnchanged, true);
            assert.equal(res.audit.player.wouldDie, true);
            assert.deepEqual(res.audit.player.fatalConditions, [9]);
            assert.equal(res.audit.player.fatalConditionNames.length, 1);
            assert.ok(res.audit.player.triggers.includes('alive-flag-false'));
            assert.ok(res.audit.player.triggers.includes('fatal-condition:9'));
            assert.equal(res.audit.player.bloodNonPositive, false);
            assert.equal(res.audit.ai.wouldDie, false);
            assert.equal(res.audit.deathSettlementEnabled, false);
            assert.equal(res.audit.settlementBlocked, true);
            assert.equal(w.creatures.some((c) => c.id === creature.id), true);
            assert.deepEqual(checkpoint((await state(page)).world), before, 'audit does not settle player death');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 9] }), creature.id);
            let w = (await state(page)).world;
            const before = checkpoint(w);
            const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
            assert.equal(res.record.status, 'read-only');
            assert.equal(res.audit.ai.wouldDie, true);
            assert.deepEqual(res.audit.ai.fatalConditions, [9]);
            assert.ok(res.audit.ai.triggers.includes('fatal-condition:9'));
            assert.equal(res.audit.player.wouldDie, false);
            assert.equal(res.audit.deathSettlementEnabled, false);
            assert.deepEqual(checkpoint((await state(page)).world), before, 'audit does not kill AI or drop loot');
            assert.equal(w.battle !== null, true);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature } = await setupBattle(page);
            await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { vitals: { blood: 0 } }), creature.id);
            await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ blood: 0 }));
            let w = (await state(page)).world;
            const before = checkpoint(w);
            const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
            assert.equal(res.record.status, 'read-only');
            assert.equal(res.audit.player.bloodNonPositive, true);
            assert.equal(res.audit.player.wouldDie, true);
            assert.ok(res.audit.player.triggers.includes('blood-nonpositive'));
            assert.equal(res.audit.ai.bloodNonPositive, true);
            assert.equal(res.audit.ai.wouldDie, true);
            assert.ok(res.audit.ai.triggers.includes('blood-nonpositive'));
            assert.deepEqual(checkpoint((await state(page)).world), before);
            // AS3 PlayerCondition.ApplyConditionEffects sets Alive=false as soon as
            // UpdateStatus adds fatal condition 176 for blood 0; the audit itself
            // still never settles GameOver.
            assert.equal(w.state.alive, false);
            assert.ok(w.state.activeConditionIds.includes(176), 'blood 0 UpdateStatus adds fatal condition 176');
            assert.equal(w.state.gameOver, null, 'audit does not settle GameOver');
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('death audit refuses without a battle and leaves state unchanged', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const before = checkpoint((await state(page)).world);
        const res = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.equal(res.record.kind, 'battle-death-audit');
        assert.equal(res.record.status, 'refused');
        assert.match(res.record.reason, /战场尚未创建/);
        assert.equal(res.record.rngDraws, 0);
        assert.equal(res.audit, null);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
