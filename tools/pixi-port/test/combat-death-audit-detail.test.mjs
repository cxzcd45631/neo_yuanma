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
    assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(0.9, 0.5)), true);
    return { world: (await state(page)).world, battle: created.battle, creature };
}

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
    battle: w.battle, battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, blocked: w.blocked, pendingEncounters: w.pendingEncounters,
    messages: w.messages });

const expectedSteps = {
    player: [
        ['player-alive-setter', 'Creature.Alive setter', 'src/Creature.as:2279', 'player-killcreature-endgame-unresolved'],
        ['player-killcreature', 'Player.KillCreature', 'src/Player.as:147', 'player-killcreature-endgame-unresolved'],
        ['player-creature-killcreature', 'Creature.KillCreature', 'src/Creature.as:761', 'player-killcreature-endgame-unresolved'],
        ['player-check-death', 'CheckPlayerDeath', 'src/PlayState.as:1373', 'player-killcreature-endgame-unresolved'],
        ['player-end-game', 'PlayState.EndGame', 'src/PlayState.as:1302', 'player-killcreature-endgame-unresolved'],
        ['player-log-stats', 'PlayState.LogPlayerStats', 'src/PlayState.as:1340', 'player-killcreature-endgame-unresolved'],
        ['player-delete-save', 'DataHandler.DeleteSave', 'src/PlayState.as:1329; src/DataHandler.as:3265', 'player-killcreature-endgame-unresolved'],
        ['player-game-over-state', 'GameOverState.create', 'src/GameOverState.as:35', 'player-killcreature-endgame-unresolved'],
        ['player-post-death-conditions', 'Creature.ProcessConditionQueue / EndTurn post-death condition cleanup', 'src/Creature.as:1259', 'post-death-condition-cleanup-unresolved'],
    ],
    ai: [
        ['ai-alive-setter', 'Creature.Alive setter', 'src/Creature.as:2279', 'ai-killcreature-corpse-loot-unresolved'],
        ['ai-killcreature', 'AICreature.KillCreature', 'src/AICreature.as:1498', 'ai-killcreature-corpse-loot-unresolved'],
        ['ai-creature-killcreature', 'Creature.KillCreature', 'src/Creature.as:761', 'ai-killcreature-corpse-loot-unresolved'],
        ['ai-corpse-treasure', 'GetTreasure(nCorpseID).GenerateTreasure', 'src/AICreature.as:1503; src/DataHandler.as:2767; src/TreasureGroup.as:28', 'corpse-treasure-drop-unresolved'],
        ['ai-drop-item', 'Creature.DropItem -> GUIInventory.AddItemToCapBox', 'src/Creature.as:1937; src/GUIInventory.as:2031', 'corpse-treasure-drop-unresolved'],
        ['ai-ground-camp-socketed-transfer', 'Creature.KillCreature ground/camp socketed transfer', 'src/Creature.as:784', 'ai-killcreature-corpse-loot-unresolved'],
        ['ai-process-remove-queue', 'Battle.RemoveCreature / ProcessRemoveQueue', 'src/Battle.as:77,200', 'battle-remove-queue-close-unresolved'],
        ['ai-close-battle', 'Battle.CloseBattle', 'src/Battle.as:322', 'battle-remove-queue-close-unresolved'],
        ['ai-post-death-conditions', 'Creature.ProcessConditionQueue / EndTurn post-death cleanup', 'src/Creature.as:1259,1142,1223', 'post-death-condition-cleanup-unresolved'],
    ],
    corpseLoot: [
        ['corpse-id', 'AICreature.m_nCorpseID', 'src/AICreature.as:15,47,1503; src/DataHandler.as:1631', 'corpse-treasure-drop-unresolved'],
        ['corpse-treasure-generate', 'DataHandler.GetTreasure(nCorpseID).GenerateTreasure', 'src/AICreature.as:1503; src/DataHandler.as:2767; src/TreasureGroup.as:28', 'corpse-treasure-drop-unresolved'],
        ['corpse-ai-items', 'Creature.GetItems(true,true,false,true)', 'src/AICreature.as:1502', 'corpse-treasure-drop-unresolved'],
        ['corpse-drop-item', 'Creature.DropItem', 'src/Creature.as:1937; src/GUIInventory.as:2031', 'corpse-treasure-drop-unresolved'],
        ['corpse-ground-camp-socketed-transfer', 'Creature.KillCreature ground/camp socketed transfer', 'src/Creature.as:784', 'corpse-treasure-drop-unresolved'],
        ['corpse-loot-hex', 'AICreature.LootHex', 'src/AICreature.as:1285', 'corpse-treasure-drop-unresolved'],
        ['corpse-deposit-loot', 'AICreature.DepositLoot', 'src/AICreature.as:1262', 'corpse-treasure-drop-unresolved'],
        ['corpse-capacity-overflow', 'AddItemToCapBox ground/camp overflow', 'src/GUIInventory.as:2031; src/AICreature.as:1505', 'corpse-treasure-drop-unresolved'],
    ],
    battleClose: [
        ['battle-remove-creature', 'Battle.RemoveCreature', 'src/Battle.as:77', 'battle-remove-queue-close-unresolved'],
        ['battle-process-remove-queue', 'Battle.ProcessRemoveQueue', 'src/Battle.as:200', 'battle-remove-queue-close-unresolved'],
        ['battle-close-battle', 'Battle.CloseBattle', 'src/Battle.as:322', 'battle-remove-queue-close-unresolved'],
        ['battle-pair-cleanup', 'CombatPair removal / condition 137 cleanup', 'src/CombatPair.as:482; src/Battle.as:200', 'battle-remove-queue-close-unresolved'],
        ['battle-post-death-conditions', 'Post-death condition cleanup', 'src/Creature.as:1259; src/Creature.as:1142', 'post-death-condition-cleanup-unresolved'],
        ['battle-world-update', 'PlayState.UpdatePlayer -> CheckPlayerDeath', 'src/PlayState.as:1366,1373', 'player-killcreature-endgame-unresolved'],
    ],
};

function assertDetailedSteps(audit) {
    for (const [group, rows] of Object.entries(expectedSteps)) {
        const steps = audit.steps[group];
        assert.ok(Array.isArray(steps), `${group} steps present`);
        assert.deepEqual(steps.map((step) => [step.id, step.method, step.as3, step.blocker]), rows, `${group} step order/refs`);
        for (const step of steps) {
            assert.equal(step.implemented, false, `${step.id} unimplemented`);
            assert.equal(step.status, 'unresolved', `${step.id} unresolved`);
            assert.equal(step.rollback, 'full-world-snapshot', `${step.id} rollback`);
            assert.ok(step.requiredForMinimalDeath === true || step.id === 'corpse-loot-hex' || step.id === 'corpse-deposit-loot',
                `${step.id} required flag`);
            assert.equal(typeof step.detail, 'string');
            assert.ok(step.detail.length > 10, `${step.id} detail`);
            assert.ok(step.state && typeof step.state === 'object', `${step.id} state`);
        }
    }
}

test('detailed death audit reports every AS3 step, state snapshot and blocker snapshot without drawing RNG or changing world', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const before = checkpoint((await state(page)).world);
        const first = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.equal(first.record.kind, 'battle-death-audit');
        assert.equal(first.record.status, 'read-only');
        assert.equal(first.record.applied, false);
        assert.equal(first.record.rngDraws, 0);
        assert.equal(first.record.rngCommitted, 0);
        assert.equal(first.record.stateUnchanged, true);
        const a = first.audit;
        assert.equal(a.auditVersion, 2);
        assert.equal(a.readOnly, true);
        assert.equal(a.settlementBlocked, true);
        assert.equal(a.deathSettlementEnabled, false);
        assertDetailedSteps(a);
        assert.deepEqual(a.steps.corpseLoot.filter((s) => !s.requiredForMinimalDeath).map((s) => s.id),
            ['corpse-loot-hex', 'corpse-deposit-loot']);
        assert.equal(a.stateSnapshot.battle.present, true);
        assert.equal(a.stateSnapshot.battle.tile.x, (await state(page)).world.player.hex.x);
        assert.equal(a.stateSnapshot.battle.tile.y, (await state(page)).world.player.hex.y);
        assert.deepEqual(a.stateSnapshot.battle.combatantIds, ['player', `ai:${creature.id}`]);
        assert.equal(a.stateSnapshot.battle.pairCount, 2);
        assert.equal(a.stateSnapshot.player.aliveFlag, true);
        assert.equal(a.stateSnapshot.player.wouldDie, false);
        assert.deepEqual(a.stateSnapshot.player.conditions, a.player.conditions);
        assert.equal(a.stateSnapshot.ai.id, `ai:${creature.id}`);
        assert.equal(a.stateSnapshot.ai.creatureId, creature.id);
        assert.equal(a.stateSnapshot.ai.templateId, 1);
        assert.equal(a.stateSnapshot.ai.corpseId, 396);
        assert.equal(a.stateSnapshot.ai.corpseTreasureTableExists, true);
        assert.ok(a.stateSnapshot.ai.corpseTreasureGroups > 0);
        assert.ok(a.stateSnapshot.ai.corpseTreasureEntries > 0);
        assert.equal(a.stateSnapshot.ai.wouldDie, false);
        assert.deepEqual(a.stateSnapshot.ai.conditions, a.ai.conditions);
        assert.equal(a.stateSnapshot.groundAndCamps.groundItemCount, a.stateSnapshot.groundAndCamps.groundItemIds.length);
        assert.equal(a.stateSnapshot.groundAndCamps.groundUids.length, a.stateSnapshot.groundAndCamps.groundItemCount);
        assert.equal(a.stateSnapshot.groundAndCamps.campItemCount, a.stateSnapshot.groundAndCamps.camps.length);
        assert.equal(a.stateSnapshot.groundAndCamps.campContentsCount,
            a.stateSnapshot.groundAndCamps.camps.reduce((n, camp) => n + camp.contents, 0));
        assert.equal(a.stateSnapshot.guards.deathSettlementEnabled, false);
        assert.deepEqual({
            playerFatalTransactionsRefuse: a.stateSnapshot.guards.playerFatalTransactionsRefuse,
            aiFatalTransactionsRefuse: a.stateSnapshot.guards.aiFatalTransactionsRefuse,
            bloodNonPositiveTransactionsRefuse: a.stateSnapshot.guards.bloodNonPositiveTransactionsRefuse,
        }, a.existingGuards);
        assert.deepEqual(a.blockerSnapshots.map((s) => s.id), a.blockers);
        assert.ok(a.blockerSnapshots.every((s) => s.active === true && s.snapshot && typeof s.snapshot === 'object'));
        assert.equal(a.blockerSnapshots.find((s) => s.id === 'death-settlement-disabled').status, 'disabled');
        assert.equal(a.blockerSnapshots.find((s) => s.id === 'player-killcreature-endgame-unresolved').snapshot.unresolvedStepCount, 8);
        assert.equal(a.blockerSnapshots.find((s) => s.id === 'ai-killcreature-corpse-loot-unresolved').snapshot.unresolvedStepCount, 4);
        assert.equal(a.blockerSnapshots.find((s) => s.id === 'corpse-treasure-drop-unresolved').snapshot.unresolvedStepCount, 6);
        assert.equal(a.blockerSnapshots.find((s) => s.id === 'battle-remove-queue-close-unresolved').snapshot.unresolvedStepCount, 4);
        assert.equal(a.blockerSnapshots.find((s) => s.id === 'post-death-condition-cleanup-unresolved').snapshot.unresolvedStepCount, 3);

        const second = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.deepEqual(second.audit, a, 'repeated death audit is deterministic');
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('detailed death audit snapshots fatal player/AI conditions plus ground/camp/treasure state and consumes zero Math.random draws', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const camp = await page.evaluate(() => window.__neoPort.debugCampDiscover('12.3'));
        assert.ok(camp && camp.uid != null);
        assert.equal(camp.added, true);
        const ground = await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 1));
        assert.ok(ground.placed.length >= 1);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 9] }), creature.id);
        const before = checkpoint((await state(page)).world);
        const spy = await page.evaluate(() => {
            const orig = Math.random;
            const seq = [0.1, 0.2, 0.3, 0.4];
            let calls = 0;
            Math.random = () => { calls++; return seq[(calls - 1) % seq.length]; };
            try {
                const res = window.__neoPort.debugCombatTransactionDeathAudit();
                return { calls, record: res.record, audit: res.audit };
            } finally { Math.random = orig; }
        });
        assert.equal(spy.calls, 0, 'death audit never touches Math.random');
        assert.equal(spy.record.status, 'read-only');
        assert.equal(spy.record.rngDraws, 0);
        assert.equal(spy.record.applied, false);
        const a = spy.audit;
        assertDetailedSteps(a);
        assert.equal(a.player.wouldDie, true);
        assert.deepEqual(a.player.fatalConditions, [9]);
        assert.equal(a.ai.wouldDie, true);
        assert.deepEqual(a.ai.fatalConditions, [9]);
        assert.deepEqual(a.stateSnapshot.player.fatalConditions, [9]);
        assert.deepEqual(a.stateSnapshot.ai.fatalConditions, [9]);
        assert.equal(a.stateSnapshot.player.wouldDie, true);
        assert.equal(a.stateSnapshot.ai.wouldDie, true);
        assert.ok(a.stateSnapshot.player.triggers.includes('fatal-condition:9'));
        assert.ok(a.stateSnapshot.ai.triggers.includes('fatal-condition:9'));
        assert.equal(a.stateSnapshot.ai.corpseId, 396);
        assert.equal(a.stateSnapshot.ai.corpseTreasureTableExists, true);
        assert.ok(a.stateSnapshot.groundAndCamps.groundItemCount >= 1);
        assert.ok(a.stateSnapshot.groundAndCamps.groundItemIds.includes('1.0'));
        assert.ok(a.stateSnapshot.groundAndCamps.groundUids.includes(ground.placed[0]));
        assert.ok(a.stateSnapshot.groundAndCamps.campCount >= 1);
        assert.ok(a.stateSnapshot.groundAndCamps.campItemsMax >= 1);
        assert.ok(a.stateSnapshot.groundAndCamps.campItemCount >= 1);
        assert.ok(a.stateSnapshot.groundAndCamps.camps.some((c) => c.uid === camp.uid && c.defId === '12.3'));
        const playerBlocker = a.blockerSnapshots.find((s) => s.id === 'player-killcreature-endgame-unresolved');
        assert.equal(playerBlocker.active, true);
        assert.equal(playerBlocker.snapshot.playerWouldDie, true);
        assert.deepEqual(playerBlocker.snapshot.fatalConditions, [9]);
        const aiBlocker = a.blockerSnapshots.find((s) => s.id === 'ai-killcreature-corpse-loot-unresolved');
        assert.equal(aiBlocker.snapshot.aiWouldDie, true);
        assert.equal(aiBlocker.snapshot.corpseId, 396);
        const corpseBlocker = a.blockerSnapshots.find((s) => s.id === 'corpse-treasure-drop-unresolved');
        assert.equal(corpseBlocker.snapshot.corpseId, 396);
        assert.equal(corpseBlocker.snapshot.corpseTreasureTableExists, true);
        assert.ok(corpseBlocker.snapshot.groundItemIds.includes('1.0'));
        assert.ok(corpseBlocker.snapshot.campCount >= 1);
        assert.ok(corpseBlocker.snapshot.campItemsMax >= 1);
        assert.ok(corpseBlocker.snapshot.corpseTreasureIds.length > 0);
        assert.deepEqual(checkpoint((await state(page)).world), before, 'fatal audit leaves world untouched');
        assert.equal((await state(page)).world.state.alive, false);
        assert.ok((await state(page)).world.creatures.some((c) => c.id === creature.id));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('death audit validate fault rolls back completely and keeps the previous audit result', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        const beforeWorld = await state(page);
        const before = checkpoint(beforeWorld.world);
        assert.equal(beforeWorld.world.battleLastDeathAudit, null);
        const failed = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit({ fault: 'validate-fail' }));
        assert.equal(failed.record.kind, 'battle-death-audit');
        assert.equal(failed.record.status, 'rolled-back');
        assert.equal(failed.record.applied, false);
        assert.equal(failed.record.rngDraws, 0);
        assert.equal(failed.record.rngCommitted, 0);
        assert.equal(failed.record.stateUnchanged, true);
        assert.match(failed.record.reason, /死亡审计校验失败/);
        assert.equal(failed.audit, null);
        let w = (await state(page)).world;
        assert.equal(w.battleLastDeathAudit, null, 'failed audit does not overwrite last audit');
        assert.deepEqual(checkpoint(w), before);
        assert.equal(w.creatures.some((c) => c.id === creature.id), true);

        const ok = await page.evaluate(() => window.__neoPort.debugCombatTransactionDeathAudit());
        assert.equal(ok.record.status, 'read-only');
        assert.equal(ok.audit.auditVersion, 2);
        w = (await state(page)).world;
        assert.equal(w.battleLastDeathAudit.auditVersion, 2);
        assert.equal(w.battleLastDeathAudit.targetId, `ai:${creature.id}`);
        assert.deepEqual(checkpoint(w), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
