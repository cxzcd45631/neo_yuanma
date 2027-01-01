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

function lcgSequence(trial, length = 64) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, blocked: w.blocked, pendingEncounters: w.pendingEncounters,
    messages: w.messages, unsupported: w.unsupported,
    battleLastPlayerDeath: w.battleLastPlayerDeath,
});

async function setupBattle(page) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    assert.ok(creature);
    await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, {
        conditions, asleep: false,
    }), [creature.id, [25, 50, 60, 149, 151, 498, 157, 506]]);
    const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
        [creature.id, lcgSequence(137)]);
    assert.equal(eq.record.status, 'committed', eq.record.reason);
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed', created.record.reason);
    return { world: (await state(page)).world, creature };
}

async function seedSave(page, value = { objSG: { m_fHours: 3.25, m_bAlive: true, m_strCharname: 'tester' } }) {
    await page.evaluate((raw) => {
        localStorage.setItem('nsSGv1', raw);
        localStorage.setItem('otherSave', JSON.stringify({ keep: true }));
    }, JSON.stringify(value));
}

async function callDeath(page, rolls, options = {}) {
    return page.evaluate(([r, o]) => {
        const orig = Math.random;
        let calls = 0;
        Math.random = () => { calls++; return 0.42; };
        try {
            return { calls, res: window.__neoPort.debugCombatTransactionPlayerDeath(r, o) };
        } finally { Math.random = orig; }
    }, [rolls, options]);
}

const expectedSteps = [
    'alive-setter', 'player-killcreature', 'creature-killcreature', 'remove-battle',
    'post-death-conditions', 'update-player', 'check-player-death', 'end-game',
    'log-stats', 'delete-save', 'game-over', 'update-world',
];

test('nonfatal player boundary is refused with zero RNG draws and leaves battle/save/world unchanged', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        await seedSave(page);
        const before = checkpoint((await state(page)).world);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const { calls, res } = await callDeath(page, lcgSequence(271, 24));
        assert.equal(calls, 0);
        assert.equal(res.record.kind, 'battle-player-death');
        assert.equal(res.record.status, 'refused');
        assert.equal(res.record.applied, false);
        assert.equal(res.record.rngDraws, 0);
        assert.equal(res.record.rngCommitted, 0);
        assert.equal(res.record.rngCursor, 0);
        assert.equal(res.record.stateUnchanged, true);
        assert.match(res.record.reason, /未处于致命条件或生命体征归零/);
        assert.equal(res.settlement, null);
        const after = checkpoint((await state(page)).world);
        assert.deepEqual(after, before, 'nonfatal refusal leaves world untouched');
        const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        assert.equal(aftermath.alive, true);
        assert.equal(aftermath.gameOver, null);
        assert.equal(aftermath.gameStats, null);
        assert.equal(aftermath.battlePresent, true);
        assert.equal(aftermath.battleLastPlayerDeath, null);
        assert.ok(aftermath.creatures.some((c) => c.id === creature.id));
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        assert.equal((await state(page)).phase, 'world');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('fatal player condition commits GameOver, logs stats, deletes save and cleans battle/AI with real UI actions', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        await seedSave(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const beforeWorld = (await state(page)).world;
        assert.equal(beforeWorld.state.alive, false);
        assert.match(beforeWorld.state.deathReason, /9/);
        const before = checkpoint(beforeWorld);
        const rolls = lcgSequence(272, 32);
        const { calls, res } = await callDeath(page, rolls);
        assert.equal(calls, 0, 'player death settlement consumes only transaction RNG');
        assert.equal(res.record.kind, 'battle-player-death');
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.applied, true);
        assert.equal(res.record.rngDraws, 0);
        assert.equal(res.record.rngCommitted, 0);
        assert.equal(res.record.rngCursor, 0);
        const s = res.settlement;
        assert.ok(s);
        assert.deepEqual(s.steps.map((step) => step.step), expectedSteps);
        assert.deepEqual(s.rollsSupplied, rolls);
        assert.deepEqual(s.rolls, []);
        assert.equal(s.draws, 0);
        assert.equal(s.rngCursor, 0);
        assert.equal(s.deathState.alive, false);
        assert.equal(s.deathState.aliveBefore, false);
        assert.deepEqual(s.deathState.fatalConditions, [9]);
        assert.ok(s.deathState.fatalDescriptionText.length > 0);
        assert.equal(s.deathState.bloodNonPositive, false);
        assert.equal(s.deathState.removedFromBattle, true);
        assert.equal(s.deathState.removedFromHex, true);
        assert.equal(s.deathState.socketedTransferred, 0);
        assert.equal(s.battleBefore.present, true);
        assert.ok(s.battleBefore.combatants.includes('player'));
        assert.ok(s.battleBefore.combatants.includes(`ai:${creature.id}`));
        assert.deepEqual(s.battleAfter, { closed: true, combatants: [], pairCount: 0 });
        assert.ok(s.aiCleanup);
        assert.equal(s.aiCleanup.aiId, `ai:${creature.id}`);
        assert.equal(s.aiCleanup.condition376Added, true);
        assert.equal(s.aiCleanup.removed506, true);
        assert.ok(s.aiCleanup.conditionsAfter.includes(376));
        assert.ok(!s.aiCleanup.conditionsAfter.includes(506));
        for (const cid of s.aiCleanup.removedPostCombat) {
            assert.ok(!s.aiCleanup.conditionsAfter.includes(cid));
        }
        assert.deepEqual(s.postCombat.fatalConditionsPreserved, [9]);
        assert.equal(s.gameStats.fatalConditions.includes(9), true);
        assert.equal(s.gameStats.causeOfDeath.includes(s.gameStats.fatalDescriptionText), true);
        assert.match(s.gameStats.causeOfDeath, /最后行动:/);
        assert.ok(s.gameStats.conditions.includes('你'), 'displayGameOver condition replaces <us>');
        assert.ok(!s.gameStats.conditions.includes('<us>'));
        assert.ok(s.gameStats.log.endsWith('\n'));
        assert.ok(s.gameStats.log.includes('死亡'));
        assert.equal(s.gameStats.playerImage, 'unresolved');
        assert.equal(s.gameOver.active, true);
        assert.equal(s.gameOver.playerAlive, false);
        assert.equal(s.gameOver.battleClosed, true);
        assert.equal(s.gameOver.saveDeleted, true);
        assert.match(s.gameOver.statsText, /^生存时间: /);
        assert.ok(s.gameOver.statsText.includes(s.gameStats.causeOfDeath));
        assert.equal(s.gameOver.clipboardText,
            s.gameOver.statsText + '\n\n' + s.gameOver.logText + '\n\n' + s.gameOver.conditionsText);
        assert.equal(s.save.key, 'nsSGv1');
        assert.equal(s.save.rawBeforePresent, true);
        assert.equal(s.save.existedBefore, true);
        assert.equal(s.save.deleted, true);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));

        const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        assert.equal(aftermath.alive, false);
        assert.ok(aftermath.deathReason.length > 0);
        assert.equal(aftermath.gameOver.active, true);
        assert.equal(aftermath.gameStats.fatalConditions[0], 9);
        assert.equal(aftermath.battlePresent, false);
        assert.equal(aftermath.battleEntry, null);
        assert.equal(aftermath.creatures.length, 1);
        const ai = aftermath.creatures.find((c) => c.id === creature.id);
        assert.ok(ai);
        assert.ok(ai.conditions.includes(376));
        assert.ok(!ai.conditions.includes(506));
        for (const cid of s.aiCleanup.removedPostCombat) assert.ok(!ai.conditions.includes(cid));
        assert.deepEqual(aftermath.date, before.date);
        assert.equal(aftermath.turns, before.turns);
        assert.equal(aftermath.movesLeft, before.player.ap.left);
        assert.deepEqual(aftermath.inventory, before.inventory);
        assert.deepEqual(aftermath.wounds, before.wounds);
        assert.deepEqual(aftermath.conditions, s.deathState.conditionsAfter);
        assert.equal(aftermath.battleLastPlayerDeath.steps.length, expectedSteps.length);

        await waitPhase(page, 'gameover');
        let snap = await state(page);
        assert.equal(snap.phase, 'gameover');
        assert.equal(snap.world, null);
        assert.equal(snap.gameOver.screen, 'gameover');
        assert.equal(snap.gameOver.texts.stats.text, s.gameOver.statsText);
        assert.equal(snap.gameOver.texts.log.text, s.gameOver.logText);
        assert.equal(snap.gameOver.texts.conditions.text, s.gameOver.conditionsText);
        assert.ok(snap.gameOver.images.some((img) => img.key === 'x2_GameOver.png'));
        assert.equal(snap.gameOver.save.deleted, true);
        assert.equal(snap.gameOver.battleClosed, true);
        const copy = snap.gameOver.buttons.copyClipboard;
        await page.mouse.click(copy.x + copy.width / 2, copy.y + copy.height / 2);
        snap = await state(page);
        assert.equal(snap.gameOver.clipboard.copied, true);
        assert.equal(snap.gameOver.clipboard.lastText, s.gameOver.clipboardText);
        assert.equal(snap.gameOver.clipboard.lastText, snap.gameOver.clipboard.expectedText);
        const play = snap.gameOver.buttons.playAgain;
        await page.mouse.click(play.x + play.width / 2, play.y + play.height / 2);
        await waitPhase(page, 'menu');
        snap = await state(page);
        assert.equal(snap.phase, 'menu');
        assert.equal(snap.gameOver, null);
        assert.equal(snap.gameOverPending, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('nonpositive blood commits GameOver without a fatal condition and cleans the single-AI battle', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ blood: 0 }));
        const beforeWorld = (await state(page)).world;
        const before = checkpoint(beforeWorld);
        const { calls, res } = await callDeath(page, lcgSequence(273, 24));
        assert.equal(calls, 0);
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.rngDraws, 0);
        const s = res.settlement;
        assert.equal(s.deathState.blood, 0);
        assert.equal(s.deathState.bloodNonPositive, true);
        assert.equal(s.deathState.aliveBefore, false, 'UpdateStatus adds fatal 176 and Alive setter marks dead before settlement');
        assert.deepEqual(s.deathState.fatalConditions, [176]);
        assert.ok(s.deathState.fatalDescriptionText.length > 0);
        assert.ok(s.gameStats.causeOfDeath.includes(s.gameStats.fatalDescriptionText));
        assert.match(s.gameStats.causeOfDeath, /最后行动:/);
        assert.equal(s.gameOver.floatyText, s.deathState.fatalDescriptionText);
        assert.equal(s.gameStats.hoursSurvived, 0);
        assert.match(s.gameOver.statsText, /^生存时间: 0\.00 小时\.\n/);
        assert.equal(s.aiCleanup.aiId, `ai:${creature.id}`);
        assert.ok(s.aiCleanup.conditionsAfter.includes(376));
        assert.equal(s.save.rawBeforePresent, false);
        assert.equal(s.save.deleted, false);
        const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        assert.equal(aftermath.alive, false);
        assert.ok(aftermath.deathReason.includes('失血'));
        assert.equal(aftermath.battlePresent, false);
        assert.equal(aftermath.gameOver.active, true);
        assert.deepEqual(aftermath.date, before.date);
        assert.deepEqual(aftermath.inventory, before.inventory);
        assert.deepEqual(aftermath.wounds, before.wounds);
        await waitPhase(page, 'gameover');
        const snap = await state(page);
        assert.equal(snap.phase, 'gameover');
        assert.equal(snap.gameOver.texts.stats.text, s.gameOver.statsText);
        assert.ok(snap.gameOver.texts.conditions.text.length > 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('apply, validate and save-delete failures roll back world, battle, GameOver and save before a fixed-RNG retry succeeds', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattle(page);
        await seedSave(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const before = checkpoint((await state(page)).world);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const rolls = lcgSequence(274, 32);
        for (const [fault, pattern] of [
            ['apply-throw', /apply 异常/],
            ['validate-fail', /校验失败/],
            ['save-delete-fail', /删除存档失败（故障注入）/],
        ]) {
            const { calls, res } = await callDeath(page, rolls, { fault });
            assert.equal(calls, 0, `${fault} consumes no Math.random`);
            assert.equal(res.record.status, 'rolled-back', `${fault}: ${res.record.reason}`);
            assert.match(res.record.reason, pattern);
            assert.equal(res.record.applied, false);
            assert.equal(res.record.rngDraws, 0);
            assert.equal(res.record.rngCommitted, 0);
            assert.equal(res.record.rngCursor, 0);
            assert.equal(res.record.stateUnchanged, true);
            assert.equal(res.settlement, null);
            const after = checkpoint((await state(page)).world);
            assert.deepEqual(after, before, `${fault} restores full world snapshot`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore,
                `${fault} restores the save slot`);
            assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
            const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
            assert.equal(aftermath.gameOver, null);
            assert.equal(aftermath.gameStats, null);
            assert.equal(aftermath.battlePresent, true);
            assert.equal(aftermath.battleLastPlayerDeath, null);
            assert.equal(aftermath.alive, false);
            assert.ok(aftermath.creatures.some((c) => c.id === creature.id && !c.conditions.includes(376)));
            assert.equal((await state(page)).phase, 'world');
        }
        const { res } = await callDeath(page, rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.rngDraws, 0);
        assert.deepEqual(res.settlement.rollsSupplied, rolls);
        assert.equal(res.settlement.save.deleted, true);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        await waitPhase(page, 'gameover');
        const snap = await state(page);
        assert.equal(snap.phase, 'gameover');
        assert.equal(snap.gameOver.save.deleted, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('world-only fatal death commits GameOver without battle cleanup and keeps a save lacking objSG intact', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        await seedSave(page, { notSave: { value: 1 } });
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const beforeWorld = (await state(page)).world;
        const before = checkpoint(beforeWorld);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const rolls = lcgSequence(275, 24);
        const { calls, res } = await callDeath(page, rolls);
        assert.equal(calls, 0);
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.rngDraws, 0);
        const s = res.settlement;
        assert.equal(s.battleBefore.present, false);
        assert.deepEqual(s.battleBefore.combatants, []);
        assert.equal(s.aiCleanup, null);
        assert.equal(s.deathState.removedFromBattle, false);
        assert.equal(s.deathState.removedFromHex, true);
        assert.deepEqual(s.postCombat.fatalConditionsPreserved, [9]);
        assert.equal(s.save.rawBeforePresent, true);
        assert.equal(s.save.existedBefore, false);
        assert.equal(s.save.deleted, false);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        assert.equal(aftermath.alive, false);
        assert.equal(aftermath.battlePresent, false);
        assert.equal(aftermath.battleEntry, null);
        assert.equal(aftermath.gameOver.active, true);
        assert.equal(aftermath.battleLastPlayerDeath.battleBefore.present, false);
        assert.deepEqual(aftermath.date, before.date);
        assert.deepEqual(aftermath.inventory, before.inventory);
        assert.deepEqual(aftermath.wounds, before.wounds);
        await waitPhase(page, 'gameover');
        const snap = await state(page);
        assert.equal(snap.phase, 'gameover');
        assert.equal(snap.gameOver.save.existed, false);
        assert.equal(snap.gameOver.save.deleted, false);
        assert.equal(snap.gameOver.texts.stats.text, s.gameOver.statsText);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
