import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { enterDefaultBattle, clickBattlePanelButton, battleSight } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const optionsOf = (page, id) => page.evaluate((cid) => window.__neoPort.debugBattleOptions(cid)
    .map((o) => ({ id: o.move.id, status: o.status, reason: o.reason })), id);
const option = (opts, id) => opts.find((o) => o.id === id);

test('R3-02 default seed 2026: two searches sync real detection and both pair directions; attacks keep real limits', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const info = await enterDefaultBattle(env, page, 2026);
        const cid = info.creature.id;
        let w = (await state(page)).world;
        let sight = battleSight(w, cid);
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), cid), false);
        assert.equal(sight.playerPair.themSpotted, false);
        assert.equal(sight.aiPair.usSpotted, false);
        assert.equal(sight.playerPair.usSpotted, sight.aiPair.themSpotted);
        assert.equal(sight.playerPair.themSpotted, sight.aiPair.usSpotted);
        let opts = await optionsOf(page, cid);
        assert.equal(option(opts, '90.34').status, 'available');
        assert.equal(option(opts, '90.33').status, 'unavailable');
        assert.equal(option(opts, '90.33').reason, 'sight');

        await clickBattlePanelButton(page, 'move:90.34');
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.ok(w.state.activeConditionIds.includes(141));
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), cid), false);

        await clickBattlePanelButton(page, 'move:90.34');
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), cid), true);
        sight = battleSight(w, cid);
        assert.equal(sight.playerPair.themSpotted, true, 'player pair sees AI after two searches');
        assert.equal(sight.aiPair.usSpotted, true, 'inverse AI pair mirrors player sight');
        assert.equal(sight.playerPair.usSpotted, sight.aiPair.themSpotted);
        assert.equal(sight.playerPair.themSpotted, sight.aiPair.usSpotted);

        opts = await optionsOf(page, cid);
        assert.equal(option(opts, '90.34').status, 'unavailable');
        assert.equal(option(opts, '90.34').reason, 'sight');
        assert.equal(option(opts, '90.33').status, 'unavailable');
        assert.equal(option(opts, '90.33').reason, 'out-of-range');
        assert.equal(option(opts, '90.41').status, 'unavailable');
        assert.equal(option(opts, '90.41').reason, 'out-of-range');

        // Isolated range setup: attack availability still follows mode/range rules.
        assert.equal(await page.evaluate((id) => window.__neoPort.debugBattleSetPairRange('player', id, 1), cid), true);
        opts = await optionsOf(page, cid);
        assert.equal(option(opts, '90.33').status, 'available');
        assert.equal(option(opts, '90.41').status, 'unavailable');
        assert.equal(option(opts, '90.41').reason, 'attack-type');
        assert.equal(option(opts, '90.10').status, 'unavailable');
        assert.equal(option(opts, '90.10').reason, 'opponent-range');

        const attack = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.33', r),
            [cid, Array(500).fill(0.5)]);
        assert.equal(attack.record.status, 'committed', attack.record.reason);
        assert.ok(attack.exchange);
        assert.equal(attack.exchange.moveId, '90.33');
        assert.ok(attack.exchange.check || attack.exchange.success === true || attack.exchange.success === false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R3-02 condition 141 stacks, resets timer, expires and resets cached sight; failed search retries cleanly', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const info = await enterDefaultBattle(env, page, 2026);
        const cid = info.creature.id;
        // Stage 65 now applies JustMoved(98) on the real move into battle; clear
        // the transient condition to isolate condition 141's detection delta.
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(98));
        const baseStats = await page.evaluate(() => window.__neoPort.debugCharacterMetadata().stats);
        assert.ok(Math.abs(baseStats.m_fBaseDetectionLevel - 0.5) < 1e-9);
        const rolls = Array(600).fill(0.5);

        const before = (await state(page)).world;
        const checkpoint = (w) => ({
            date: w.date, turns: w.turns, player: w.player, state: w.state, inventory: w.inventory,
            creatures: w.creatures, battle: w.battle, blocked: w.blocked, messages: w.messages,
        });
        const failed = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionMovement('player', '90.34', r, { fault: 'apply-throw' }),
            [cid, rolls]);
        assert.equal(failed.record.status, 'rolled-back', failed.record.reason);
        assert.equal(failed.record.rngCommitted, 0);
        assert.equal(failed.record.rngCursor, 0);
        assert.deepEqual(checkpoint((await state(page)).world), checkpoint(before), 'failed search restores world and RNG');

        const retry = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionMovement('player', '90.34', r),
            [cid, rolls]);
        assert.equal(retry.record.status, 'committed', retry.record.reason);
        let w = (await state(page)).world;
        assert.ok(w.state.activeConditionIds.includes(141));
        assert.ok(Math.abs((await page.evaluate(() => window.__neoPort.debugCharacterMetadata().stats.m_fBaseDetectionLevel)) - 0.375) < 1e-9, 'one 141 layer lowers detection by 0.125');
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), cid), false);

        const second = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionMovement('player', '90.34', r),
            [cid, rolls]);
        assert.equal(second.record.status, 'committed', second.record.reason);
        w = (await state(page)).world;
        assert.ok(Math.abs((await page.evaluate(() => window.__neoPort.debugCharacterMetadata().stats.m_fBaseDetectionLevel)) - 0.25) < 1e-9, 'two 141 layers stack');
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), cid), true);
        let sight = battleSight(w, cid);
        assert.equal(sight.playerPair.themSpotted, true);
        assert.equal(sight.aiPair.usSpotted, true);

        // Timer was refreshed by the second search: 0.03h remains active, 0.05h expires all layers.
        const mid = await page.evaluate(() => window.__neoPort.debugTimedConditionUpdate(0.03));
        assert.equal(mid.expired.includes(141), false);
        w = (await state(page)).world;
        assert.ok(w.state.activeConditionIds.includes(141));
        const expired = await page.evaluate(() => window.__neoPort.debugTimedConditionUpdate(0.05));
        assert.ok(expired.expired.includes(141));
        w = (await state(page)).world;
        assert.equal(w.state.activeConditionIds.includes(141), false);
        assert.ok(Math.abs((await page.evaluate(() => window.__neoPort.debugCharacterMetadata().stats.m_fBaseDetectionLevel)) - 0.5) < 1e-9, 'detection restored after expiry');

        // Cached true flags remain until explicit ResetUsSpotted recomputes from current visibility.
        assert.equal(battleSight(w, cid).playerPair.themSpotted, true);
        assert.equal(battleSight(w, cid).aiPair.usSpotted, true);
        await page.evaluate((id) => window.__neoPort.debugResetUsSpotted(`ai:${id}`), cid);
        w = (await state(page)).world;
        sight = battleSight(w, cid);
        assert.equal(sight.playerPair.themSpotted, false, 'reset recomputes player sight');
        assert.equal(sight.aiPair.usSpotted, false, 'reset mirrors inverse pair');
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), cid), false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('R3-02 seed 6 AI search applies stackable 141 without blocking the turn and expires after 0.05h', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const info = await enterDefaultBattle(env, page, 6);
        const cid = info.creature.id;
        // Stage 65 applies JustMoved(98) on the move into battle; clear it and
        // recompute cached sight so seed 6's original unseen-player fixture holds.
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(98));
        await page.evaluate(() => window.__neoPort.debugResetUsSpotted('player'));
        let w = (await state(page)).world;
        assert.equal(battleSight(w, cid).aiPair.themSpotted, false, 'seed 6 AI starts unable to see the player');
        await clickBattlePanelButton(page, 'move:90.34');
        await clickBattlePanelButton(page, 'confirm');
        w = (await state(page)).world;
        assert.equal(w.battleDebug.lastTransaction.status, 'committed', w.battleDebug.lastTransaction.reason);
        let ai = w.creatures.find((c) => c.id === cid);
        assert.equal(ai.conditions.filter((x) => x === 141).length, 1, 'AI first-turn search applies one 141 layer');
        assert.ok(Number.isFinite(ai.conditionStartMs[141]), 'AI 141 has a start timestamp');

        // Isolated fixture: raise AI detection and clear the cached sight so a second AI search is legal.
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { detectionLevel: 2 }), cid);
        await page.evaluate(() => window.__neoPort.debugResetUsSpotted('player'));
        const rolls = Array(800).fill(0.5);
        const search = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionMovement(id, '90.34', r),
            [cid, rolls]);
        assert.equal(search.record.status, 'committed', search.record.reason);
        w = (await state(page)).world;
        ai = w.creatures.find((c) => c.id === cid);
        assert.equal(ai.conditions.filter((x) => x === 141).length, 2, 'AI 141 stacks duplicate entries');
        assert.ok(Number.isFinite(ai.conditionStartMs[141]));

        for (let i = 0; i < 5; i++) {
            const end = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), rolls);
            assert.equal(end.record.status, 'committed', end.record.reason);
        }
        w = (await state(page)).world;
        ai = w.creatures.find((c) => c.id === cid);
        assert.equal(ai.conditions.includes(141), false, 'all AI 141 layers expire after 0.05h');
        assert.equal(ai.conditionStartMs[141], undefined);
        assert.equal(w.state.activeConditionIds.includes(141), false, 'player 141 also expires');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
