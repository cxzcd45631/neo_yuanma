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
    const click = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(50); };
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

const checkpoint = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    conditions: w.state.conditions, inventory: w.inventory, wounds: w.wounds,
    creatures: w.creatures, battle: w.battle, battleLastAttempt: w.battleLastAttempt,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters });

test('BattleMove availability records exact check order, option ranges and read-only chance audits', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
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
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25] }), creature.id);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed');
        const battle = created.battle;
        assert.ok(battle);
        const playerPair = battle.pairs.find((p) => p.us === 'player');
        assert.ok(playerPair);
        assert.equal(playerPair.them, `ai:${creature.id}`);
        assert.equal(playerPair.themSpotted, true);
        assert.equal(playerPair.range, Math.trunc(battle.tile.minRange));
        const playerActor = battle.combatants.find((a) => a.id === 'player');
        assert.equal(playerActor.modeId, 2);
        assert.equal(playerActor.modeType, 1);
        assert.equal(playerActor.chargesLeft, 1);

        const rangesPlayer = await page.evaluate(() => window.__neoPort.debugBattleOptionRanges('player'));
        assert.equal(rangesPlayer.actorId, 'player');
        assert.equal(rangesPlayer.opposingCount, 1);
        assert.equal(rangesPlayer.shortestRange, playerPair.range);
        assert.equal(rangesPlayer.longestRange, playerPair.range);
        assert.equal(rangesPlayer.longestAttackRange, -1, 'AI modeRange is unresolved');
        assert.equal(rangesPlayer.unknownAttackRange, true);
        const rangesAi = await page.evaluate((id) => window.__neoPort.debugBattleOptionRanges(id), creature.id);
        assert.equal(rangesAi.actorId, `ai:${creature.id}`);
        assert.equal(rangesAi.shortestRange, playerPair.range);
        assert.equal(rangesAi.longestRange, playerPair.range);
        assert.equal(rangesAi.longestAttackRange, 80, 'player rifle range');
        assert.equal(rangesAi.unknownAttackRange, false);

        const expectedOrder = ['actor-state', 'us-preconditions', 'them-preconditions', 'see-them', 'see-us',
            'all-out-of-range', 'in-attack-range', 'min-charges', 'min-range', 'max-range',
            'attack-mode-type', 'hex-type', 'chance'];
        const check41 = await page.evaluate((id) => window.__neoPort.debugBattleMoveCheck('player', '90.41'), creature.id);
        assert.ok(check41);
        assert.equal(check41.pairUs, 'player');
        assert.equal(check41.pairThem, `ai:${creature.id}`);
        assert.equal(check41.filter.status, 'available');
        assert.equal(check41.filter.reason, '');
        assert.deepEqual(check41.filter.checks.map((c) => c.check), expectedOrder);
        assert.equal(check41.filter.checks.every((c) => c.status === 'pass'), true);
        assert.equal(check41.filter.chanceRoll, null);
        assert.equal(check41.filter.rngDraws, 0);
        assert.equal(check41.filter.wouldDraw, 1);
        const sampled41 = await page.evaluate(() => window.__neoPort.debugBattleMoveCheck('player', '90.41', 0.99));
        assert.equal(sampled41.filter.status, 'available');
        assert.equal(sampled41.filter.chanceRoll, 0.99);
        assert.equal(sampled41.filter.rngDraws, 1);
        assert.equal(sampled41.filter.wouldDraw, 1);

        const wrongType = await page.evaluate(() => window.__neoPort.debugBattleMoveCheck('player', '90.33'));
        assert.equal(wrongType.filter.status, 'unavailable');
        assert.equal(wrongType.filter.reason, 'attack-type');
        assert.equal(wrongType.filter.checks[wrongType.filter.checks.length - 1].check, 'attack-mode-type');
        assert.equal(wrongType.filter.checks[wrongType.filter.checks.length - 1].status, 'fail');
        assert.equal(wrongType.filter.rngDraws, 0);
        assert.equal(wrongType.filter.wouldDraw, 0);

        const retreatCheck = await page.evaluate(() => window.__neoPort.debugBattleMoveCheck('player', '90.10'));
        assert.equal(retreatCheck.filter.status, 'unknown');
        assert.equal(retreatCheck.filter.reason, 'opponent-range-unresolved');
        assert.equal(retreatCheck.filter.checks.find((c) => c.check === 'all-out-of-range').status, 'unknown');
        assert.equal(retreatCheck.filter.rngDraws, 0);
        assert.equal(retreatCheck.filter.wouldDraw, 0);

        const previewChance = await page.evaluate(() => window.__neoPort.debugBattleMoveCheck('player', '90.43'));
        assert.equal(previewChance.filter.status, 'unknown');
        assert.equal(previewChance.filter.reason, 'chance-not-committed');
        assert.equal(previewChance.filter.checks.find((c) => c.check === 'chance').status, 'unknown');
        assert.equal(previewChance.filter.rngDraws, 0);
        assert.equal(previewChance.filter.wouldDraw, 1);
        const passChance = await page.evaluate(() => window.__neoPort.debugBattleMoveCheck('player', '90.43', 0.5));
        assert.equal(passChance.filter.status, 'available');
        assert.equal(passChance.filter.chanceRoll, 0.5);
        assert.equal(passChance.filter.rngDraws, 1);
        const boundaryChance = await page.evaluate(() => window.__neoPort.debugBattleMoveCheck('player', '90.43', 0.75));
        assert.equal(boundaryChance.filter.status, 'available', 'AS3 fails only when roll > fChance');
        const failChance = await page.evaluate(() => window.__neoPort.debugBattleMoveCheck('player', '90.43', 0.7500001));
        assert.equal(failChance.filter.status, 'unavailable');
        assert.equal(failChance.filter.reason, 'chance');
        assert.equal(failChance.filter.checks.find((c) => c.check === 'chance').status, 'fail');
        assert.equal(failChance.filter.rngDraws, 1);

        const aiCheck = await page.evaluate((id) => window.__neoPort.debugBattleMoveCheck(id, '90.33'), creature.id);
        assert.equal(aiCheck.pairUs, `ai:${creature.id}`);
        assert.equal(aiCheck.filter.status, 'unknown');
        assert.equal(aiCheck.filter.reason, 'attack-mode-unresolved');
        assert.equal(aiCheck.filter.checks.find((c) => c.check === 'attack-mode-type').status, 'unknown');
        assert.equal(aiCheck.filter.rngDraws, 0);
        assert.equal(aiCheck.filter.wouldDraw, 0);

        const optionsA = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        const optionsB = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        assert.deepEqual(optionsA, optionsB, 'preview options never draw FLAT');
        const opt41 = optionsA.find((o) => o.move.id === '90.41');
        assert.equal(opt41.status, 'available');
        assert.equal(opt41.rngDraws, 0);
        assert.equal(opt41.wouldDraw, 1);
        assert.equal(opt41.chanceRoll, null);
        const opt43 = optionsA.find((o) => o.move.id === '90.43');
        assert.equal(opt43.status, 'unknown');
        assert.equal(opt43.reason, 'chance-not-committed');
        assert.equal(opt43.rngDraws, 0);

        const beforeTx = checkpoint((await state(page)).world);
        const txFail = await page.evaluate(() => window.__neoPort.debugCombatTransactionMoveAudit('player', '90.43', 0.8));
        assert.equal(txFail.record.kind, 'battle-move-audit');
        assert.equal(txFail.record.status, 'read-only');
        assert.equal(txFail.record.applied, false);
        assert.equal(txFail.record.rngDraws, 0);
        assert.equal(txFail.record.rngCommitted, 0);
        assert.equal(txFail.record.rngCursor, 0);
        assert.equal(txFail.record.stateUnchanged, true);
        assert.equal(txFail.filter.status, 'unavailable');
        assert.equal(txFail.filter.reason, 'chance');
        assert.equal(txFail.record.detail.filter.chanceRoll, 0.8);
        assert.equal(txFail.record.detail.battleUnchanged, true);
        const txPass = await page.evaluate(() => window.__neoPort.debugCombatTransactionMoveAudit('player', '90.43', 0.5));
        assert.equal(txPass.record.status, 'read-only');
        assert.equal(txPass.record.stateUnchanged, true);
        assert.equal(txPass.filter.status, 'available');
        const txInvalid = await page.evaluate(() => window.__neoPort.debugCombatTransactionMoveAudit('player', '90.43', 1));
        assert.equal(txInvalid.record.status, 'refused');
        assert.equal(txInvalid.filter, null);
        assert.equal(txInvalid.record.stateUnchanged, true);
        assert.deepEqual(checkpoint((await state(page)).world), beforeTx, 'all availability audits are read-only');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
