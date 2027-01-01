import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';
import { setupBattleFixture, clickMoveConfirm } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function seedSave(page) {
    await page.evaluate(() => {
        localStorage.setItem('nsSGv1', JSON.stringify({ objSG: { m_fHours: 3.25, m_bAlive: true, m_strCharname: 'tester' } }));
        localStorage.setItem('otherSave', JSON.stringify({ keep: true }));
    });
}

async function clickWaitAndDie(page) {
    const before = (await state(page)).world;
    assert.ok(before, 'world exists before wait');
    assert.equal(before.state.alive, true, 'player alive before lethal wait');
    await clickWorldButton(page, 'wait');
    await waitPhase(page, 'gameover');
    const st = await state(page);
    const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
    const gameOver = await page.evaluate(() => window.__neoPort.debugGameOverState());
    return { before, st, aftermath, gameOver };
}

function assertDeathFrame({ before, st, aftermath, gameOver }, fatalId, causePattern, label) {
    assert.equal(st.phase, 'gameover', `${label}: phase gameover`);
    assert.equal(st.world, null, `${label}: map screen removed on death frame`);
    assert.equal(st.gameOver?.screen, 'gameover', `${label}: GameOver UI rendered`);
    assert.equal(st.gameOver?.state?.active, true, `${label}: GameOver state active`);
    assert.equal(st.gameOver?.playerAlive, false, `${label}: player not alive`);
    assert.equal(st.gameOver?.battleClosed, true, `${label}: battle closed flag`);
    assert.equal(st.gameOver?.save?.deleted, true, `${label}: save delete reported in UI`);
    assert.equal(aftermath.alive, false, `${label}: alive false`);
    assert.equal(aftermath.gameOver?.active, true, `${label}: GameOver committed`);
    assert.match(aftermath.deathReason, causePattern, `${label}: death reason`);
    assert.ok(aftermath.gameStats, `${label}: gameStats present`);
    assert.deepEqual(aftermath.gameStats.fatalConditions, [fatalId], `${label}: fatal condition`);
    assert.ok(aftermath.gameStats.causeOfDeath.includes(aftermath.gameStats.fatalDescriptionText),
        `${label}: cause of death contains fatal description`);
    assert.match(aftermath.gameStats.causeOfDeath, /最后行动:/, `${label}: cause footer`);
    assert.ok(aftermath.gameStats.conditions.includes(aftermath.gameStats.fatalDescriptionText.replace(/<us>/gi, '你').trim()) ||
        aftermath.gameStats.conditions.length > 0, `${label}: GameOver condition text present`);
    assert.ok(aftermath.gameStats.log.includes('** 回合结束 ***'), `${label}: end-turn message logged`);
    assert.ok(aftermath.gameStats.log.includes('死亡'), `${label}: death message logged`);
    assert.ok(aftermath.gameStats.log.endsWith('\n'), `${label}: log tail ends with newline`);
    assert.equal(aftermath.gameStats.log, gameOver.state.logText, `${label}: GameStats log equals GameOver log`);
    assert.equal(aftermath.gameStats.conditions, gameOver.state.conditionsText, `${label}: GameStats conditions equals GameOver conditions`);
    assert.equal(gameOver.state.statsText, st.gameOver.texts.stats.text, `${label}: stats UI equals state`);
    assert.equal(gameOver.state.logText, st.gameOver.texts.log.text, `${label}: log UI equals state`);
    assert.equal(gameOver.state.conditionsText, st.gameOver.texts.conditions.text, `${label}: conditions UI equals state`);
    assert.equal(gameOver.state.clipboardText,
        gameOver.state.statsText + '\n\n' + gameOver.state.logText + '\n\n' + gameOver.state.conditionsText,
        `${label}: clipboard text composition`);
    assert.equal(aftermath.battlePresent, false, `${label}: no battle remains`);
    assert.equal(aftermath.battleEntry, null, `${label}: battleEntry cleared`);
    assert.equal(aftermath.pendingWorldEncounter, null, `${label}: no pending world encounter`);
    assert.deepEqual(aftermath.pendingEncounters, [], `${label}: pending encounter queue empty`);
    assert.deepEqual(aftermath.combatEncounterQueue, [], `${label}: combat encounter queue empty`);
    const death = aftermath.battleLastPlayerDeath;
    assert.ok(death, `${label}: player death settlement recorded`);
    assert.equal(death.deathState.alive, false, `${label}: settlement alive false`);
    assert.ok(death.postCombat.conditionQueueModeled, `${label}: condition queue modeled`);
    assert.ok(death.postCombat.killQueueModeled, `${label}: kill queue modeled`);
    assert.equal(death.postCombat.processReturnedEarly, true, `${label}: ProcessConditionQueue early return`);
    assert.deepEqual(death.postCombat.appliedQueuedConditions, [], `${label}: queued conditions not applied after death`);
    assert.deepEqual(death.postCombat.removedConditions, [], `${label}: fatal cleanup did not remove conditions`);
    assert.deepEqual(death.postCombat.fatalConditionsPreserved, [fatalId], `${label}: fatal condition preserved`);
    assert.equal(death.battleBefore.present, false, `${label}: non-combat world death has no battle`);
    assert.equal(death.deathState.removedFromBattle, false, `${label}: no battle removal`);
    assert.equal(death.deathState.removedFromHex, true, `${label}: removed from current hex`);
    assert.ok(Number.isFinite(death.gameStats.hoursSurvived) && death.gameStats.hoursSurvived > 0,
        `${label}: hours survived numeric and positive`);
    assert.equal(death.gameStats.log, gameOver.state.logText, `${label}: settlement log equals UI log`);
    assert.equal(aftermath.turns, before.turns + 1, `${label}: death turn increments turns once`);
    assert.equal(aftermath.date.hour, (before.date.hour + 1) % 24, `${label}: death turn advances 1 hour once`);
}

test('stage 61 hunger death: real wait turn raises food debt to fatal 2, auto settles GameOver, deletes save and matches UI/map/queue/log', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 61);
        await seedSave(page);
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ foodDebt: 167.9 }));
        let w = (await state(page)).world;
        assert.equal(w.state.alive, true, 'hunger below fatal threshold stays alive');
        assert.equal(w.state.activeConditionIds.includes(2), false);
        const frame = await clickWaitAndDie(page);
        assertDeathFrame(frame, 2, /饥饿/, 'hunger');
        assert.equal(frame.aftermath.deathReason.includes('过度饥饿'), true);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null, 'death deletes save slot');
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }),
            'death keeps unrelated save keys');
        const saveAttempt = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saveAttempt.record.status, 'refused', 'post-death save refused');
        assert.match(saveAttempt.record.reason, /玩家已死亡|GameOver/);
        const copy = frame.st.gameOver.buttons.copyClipboard;
        await page.mouse.click(copy.x + copy.width / 2, copy.y + copy.height / 2);
        const copied = await state(page);
        assert.equal(copied.gameOver.clipboard.copied, true);
        assert.equal(copied.gameOver.clipboard.lastText, frame.gameOver.state.clipboardText);
        const play = copied.gameOver.buttons.playAgain;
        await page.mouse.click(play.x + play.width / 2, play.y + play.height / 2);
        await waitPhase(page, 'menu');
        const menu = await state(page);
        assert.equal(menu.phase, 'menu');
        assert.equal(menu.gameOver, null);
        assert.equal(menu.gameOverPending, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 61 thirst death: real wait turn raises water debt to fatal 32, auto settles GameOver with save deletion and consistent frame', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 62);
        await seedSave(page);
        await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ waterDebt: 71.5 }));
        const w = (await state(page)).world;
        assert.equal(w.state.alive, true, 'thirst below fatal threshold stays alive');
        assert.equal(w.state.activeConditionIds.includes(32), false);
        const frame = await clickWaitAndDie(page);
        assertDeathFrame(frame, 32, /脱水/, 'thirst');
        assert.equal(frame.aftermath.deathReason.includes('严重脱水'), true);
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 61 infection death: real wait wound immune loss drives immune below 5% to fatal 184 and auto settles GameOver', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 63);
        await seedSave(page);
        await page.evaluate(() => {
            window.__neoPort.debugSetVitalsForTest({ immune: 0.051 });
            window.__neoPort.debugSetWoundFieldsForTest(104, {
                cut: 0.8, blunt: 0, bleed: 0, infection: 0.8, pain: 0.8, staunched: true,
            });
        });
        let w = (await state(page)).world;
        assert.equal(w.state.alive, true, 'immune above 5% stays alive before wait');
        assert.equal(w.state.activeConditionIds.includes(184), false);
        assert.ok(w.state.activeConditionIds.includes(183), 'immune 5.1% uses nonfatal 183 before turn');
        const frame = await clickWaitAndDie(page);
        assertDeathFrame(frame, 184, /败血症/, 'infection');
        assert.equal(frame.aftermath.conditions.includes(184), true, 'infection pointer 184 active at GameOver');
        assert.ok(frame.aftermath.wounds.some((x) => x.id === 104 && x.infection > 0.8),
            'real wound EndTurn progressed the infection before immune collapse');
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 61 blood-loss death: real wait turn bleeds blood below 10% to fatal 176 and auto settles GameOver', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 64);
        await seedSave(page);
        await page.evaluate(() => {
            window.__neoPort.debugSetVitalsForTest({ blood: 0.12 });
            window.__neoPort.debugSetWoundFieldsForTest(104, {
                cut: 0.2, blunt: 0, bleed: 0.9, infection: 0, pain: 0.2, staunched: false,
            });
        });
        let w = (await state(page)).world;
        assert.equal(w.state.alive, true, 'blood 12% stays alive before wait');
        assert.equal(w.state.activeConditionIds.includes(176), false);
        assert.ok(w.state.activeConditionIds.includes(175), 'blood 12% uses nonfatal 175 before turn');
        const frame = await clickWaitAndDie(page);
        assertDeathFrame(frame, 176, /失血/, 'blood-loss');
        assert.equal(frame.aftermath.conditions.includes(176), true, 'blood pointer 176 active at GameOver');
        assert.equal(frame.aftermath.wounds.some((x) => x.id === 104 && x.cut > 0), true,
            'real bleed wound remains on GameOver frame');
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 61 condition chain death: real wait expires 193 into fatal 196 and auto settles GameOver with consistent frame', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 65);
        await seedSave(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(193));
        let w = (await state(page)).world;
        assert.equal(w.state.alive, true, 'condition 193 itself is nonfatal');
        assert.ok(w.state.activeConditionIds.includes(193));
        const frame = await clickWaitAndDie(page);
        assertDeathFrame(frame, 196, /心脏/, 'condition-chain');
        assert.equal(frame.aftermath.deathReason.includes('心脏'), true);
        assert.equal(frame.aftermath.conditions.includes(193), false, 'expired 193 removed before GameOver');
        assert.equal(frame.aftermath.conditions.includes(196), true, 'chained fatal 196 preserved');
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 61 fatal wound death: real battle panel confirm lets 90.33 cross head 0.9 to fatal 194 and auto settles GameOver with cleanup/save/log consistency', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupBattleFixture(env, page, {
            seed: 61, playerConditions: [25], aiConditions: [25, 50], range: 1,
        });
        await seedSave(page);
        await clickWorldButton(page, 'encounter');
        const before = (await state(page)).world;
        assert.equal(before.battlePanel.open, true, 'real battle panel open');
        assert.equal(before.state.alive, true);
        assert.equal(before.battleLastPlayerDeath, null);
        await page.evaluate(() => {
            const q = new Array(400).fill(0.5);
            const head = [0, 0, 0.99, 0.99, 0.5, 0.5, 0.5, 0.05, 0.5];
            head.forEach((v, i) => { q[13 + i] = v; });
            window.__q = q;
            Math.random = () => window.__q.shift() ?? 0.5;
        });
        await clickMoveConfirm(page, '90.70');
        await waitPhase(page, 'gameover');
        const st = await state(page);
        const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
        const gameOver = await page.evaluate(() => window.__neoPort.debugGameOverState());
        assert.equal(st.phase, 'gameover');
        assert.equal(st.world, null, 'map removed on fatal wound death frame');
        assert.equal(st.gameOver?.screen, 'gameover');
        assert.equal(st.gameOver?.playerAlive, false);
        assert.equal(st.gameOver?.save?.deleted, true);
        assert.equal(aftermath.alive, false);
        assert.match(aftermath.deathReason, /脑损伤/, 'fatal wound condition 194 death reason');
        assert.deepEqual(aftermath.gameStats.fatalConditions, [194]);
        assert.ok(aftermath.gameStats.causeOfDeath.includes(aftermath.gameStats.fatalDescriptionText));
        assert.ok(aftermath.gameStats.log.includes('死亡'));
        assert.equal(aftermath.gameStats.log, gameOver.state.logText);
        assert.equal(gameOver.state.statsText, st.gameOver.texts.stats.text);
        assert.equal(gameOver.state.logText, st.gameOver.texts.log.text);
        assert.equal(gameOver.state.conditionsText, st.gameOver.texts.conditions.text);
        assert.equal(aftermath.battlePresent, false);
        assert.equal(aftermath.battleEntry, null);
        assert.equal(aftermath.blocked, null);
        assert.equal(aftermath.pendingWorldEncounter, null);
        assert.deepEqual(aftermath.pendingEncounters, []);
        assert.deepEqual(aftermath.combatEncounterQueue, []);
        const death = aftermath.battleLastPlayerDeath;
        assert.ok(death, 'player death settlement recorded');
        assert.equal(death.battleBefore.present, true);
        assert.equal(death.deathState.removedFromBattle, true);
        assert.equal(death.deathState.removedFromHex, true);
        assert.deepEqual(death.postCombat.fatalConditionsPreserved, [194]);
        assert.equal(death.battleAfter.closed, true);
        assert.equal(death.aiCleanup.aiId, `ai:${creature.id}`);
        assert.equal(death.aiCleanup.condition376Added, true);
        assert.ok(death.aiCleanup.conditionsAfter.includes(376));
        assert.ok(death.steps.some((x) => x.step === 'end-game' && x.ok));
        assert.ok(death.steps.some((x) => x.step === 'delete-save' && x.ok));
        const ai = aftermath.creatures.find((c) => c.id === creature.id);
        assert.ok(ai, 'battle AI remains on map after player death');
        assert.ok(ai.conditions.includes(376));
        assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), null);
        assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
