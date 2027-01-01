import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const dateHours = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;
const worldOf = async (page) => (await state(page)).world;

async function fixedRandom(page, value = 0.5) {
    await page.evaluate((v) => {
        if (!window.__origRandomSleep) window.__origRandomSleep = Math.random;
        Math.random = () => v;
    }, value);
}
async function restoreRandom(page) {
    await page.evaluate(() => { if (window.__origRandomSleep) Math.random = window.__origRandomSleep; });
}

test('stage 59 sleep advances fixed clock, settles sleep debt, hunger/thirst, fatigue and wakes with restored AP', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => {
            window.__neoPort.debugSetVitalsForTest({ sleepDebt: 20, foodDebt: 2, waterDebt: 1 });
            window.__neoPort.debugSetSleepQuality(1);
        });
        await fixedRandom(page, 0.5);
        const before = await worldOf(page);
        const beforeDate = dateHours(before.date);
        const sleep = await page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
        await restoreRandom(page);
        assert.equal(sleep.ok, true);
        assert.equal(sleep.reason, 'natural-stop');
        assert.equal(sleep.asleep, false);
        assert.ok(sleep.hoursAdvanced >= 1, 'sleep advanced hours');
        const w = await worldOf(page);
        assert.equal(w.player.asleep, false);
        assert.ok(w.player.sleepDebt < 20 && w.player.sleepDebt > 0, 'sleep debt decays while sleeping');
        assert.equal(sleep.hoursAdvanced, 3, 'sleep lasts until auto-wake roll succeeds');
        assert.equal(w.state.activeConditionIds.includes(18), false, 'condition 18 cleared on wake');
        assert.equal(dateHours(w.date) - beforeDate, sleep.hoursAdvanced, 'fixed clock advanced exactly hoursAdvanced');
        assert.equal(w.turns, before.turns + sleep.hoursAdvanced);
        assert.ok(w.player.foodDebt > before.player.foodDebt, 'hunger debt grows while sleeping');
        assert.ok(w.player.waterDebt > before.player.waterDebt, 'thirst debt grows while sleeping');
        assert.equal(w.player.ap.left, w.player.ap.movesPerTurn + w.player.ap.modifier, 'AP restored after waking');

        // Fixed clock boundary: cross midnight from 23:00 and advance exactly by slept hours.
        const curHour = (await worldOf(page)).date.hour;
        const to23 = (23 - curHour + 24) % 24;
        await page.evaluate((delta) => {
            window.__neoPort.debugAdvanceDateHours(delta);
            window.__neoPort.debugSetVitalsForTest({ sleepDebt: 20 });
            window.__neoPort.debugSetSleepQuality(1);
        }, to23);
        await fixedRandom(page, 0.5);
        const midnightBefore = await worldOf(page);
        assert.equal(midnightBefore.date.hour, 23);
        const dayBefore = midnightBefore.date.day;
        const sleep2 = await page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
        await restoreRandom(page);
        const after2 = await worldOf(page);
        assert.equal(sleep2.asleep, false);
        assert.ok(sleep2.hoursAdvanced >= 1);
        assert.equal(dateHours(after2.date) - dateHours(midnightBefore.date), sleep2.hoursAdvanced);
        assert.notEqual(after2.date.day, dayBefore, 'crossing midnight increments the calendar day');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 59 sleep quality changes debt decay and sleep state survives save/load', async () => {
    const low = await newPage(env);
    const high = await newPage(env);
    try {
        const measure = async (page, quality) => {
            await openWorldSeeded(env, page, 2026);
            await page.evaluate((q) => {
                window.__neoPort.debugSetVitalsForTest({ sleepDebt: 20 });
                window.__neoPort.debugSetSleepQuality(q);
                window.__neoPort.debugSetAsleepForTest(true);
            }, quality);
            const step = await page.evaluate(() => window.__neoPort.debugStepAutoTurnWithRolls(Array(80).fill(0.5)));
            return step;
        };
        const lowStep = await measure(low.page, 0.5);
        const highStep = await measure(high.page, 1);
        assert.equal(lowStep.asleep, true);
        assert.equal(highStep.asleep, true);
        assert.equal(lowStep.sleepQualityUsed, 0.5);
        assert.equal(highStep.sleepQualityUsed, 1);
        const expectedLow = 20 * (7 - 1 * 0.5) / 7;
        const expectedHigh = 20 * (7 - 1 * 1) / 7;
        assert.ok(Math.abs(lowStep.sleepDebt - expectedLow) < 1e-9, `low quality debt ${lowStep.sleepDebt} != ${expectedLow}`);
        assert.ok(Math.abs(highStep.sleepDebt - expectedHigh) < 1e-9, `high quality debt ${highStep.sleepDebt} != ${expectedHigh}`);
        assert.ok(lowStep.sleepDebt > highStep.sleepDebt, 'higher sleep quality rests debt faster');

        await openWorldSeeded(env, low.page, 2026);
        await low.page.evaluate(() => {
            window.__neoPort.debugSetVitalsForTest({ sleepDebt: 12, foodDebt: 3, waterDebt: 2 });
            window.__neoPort.debugSetSleepQuality(1);
            window.__neoPort.debugSetAsleepForTest(true);
        });
        const step = await low.page.evaluate(() => window.__neoPort.debugStepAutoTurnWithRolls(Array(80).fill(0.5)));
        assert.equal(step.asleep, true, 'still sleeping after one hour');
        const checkpoint = async () => {
            const w = await worldOf(low.page);
            return {
                asleep: w.player.asleep, hoursSlept: w.player.hoursSlept, sleepDebt: w.player.sleepDebt,
                foodDebt: w.player.foodDebt, waterDebt: w.player.waterDebt, date: w.date, turns: w.turns,
                activeConditions: w.state.activeConditionIds, ap: w.player.ap.left,
            };
        };
        const saved = await checkpoint();
        const save = await low.page.evaluate(() => {
            const r = window.__neoPort.debugSaveGame();
            return { r, raw: window.__neoPort.debugReadSaveGameRaw() };
        });
        assert.equal(save.r.record.status, 'committed', save.r.record.reason);
        // Mutate live state away from saved sleep state, then restore.
        await low.page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ sleepDebt: 0, foodDebt: 0, waterDebt: 0 }));
        await low.page.evaluate(() => window.__neoPort.debugSetSleepQuality(0.2));
        const load = await low.page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), save.raw);
        assert.equal(load.record.status, 'committed', load.record.reason);
        assert.deepEqual(await checkpoint(), saved, 'load restores sleep state, debt, hunger/thirst, date and conditions');
        const load2 = await low.page.evaluate((raw) => window.__neoPort.debugLoadGameRaw(raw), save.raw);
        assert.equal(load2.record.status, 'committed', load2.record.reason);
        assert.deepEqual(await checkpoint(), saved, 'repeated load is idempotent');
        // Continue sleeping from restored state to natural wake.
        await fixedRandom(low.page, 0.5);
        const finish = await low.page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
        await restoreRandom(low.page);
        assert.equal(finish.asleep, false);
        assert.ok(finish.hoursAdvanced >= 0);
        assert.deepEqual(low.pageErrors, []);
        assert.deepEqual(high.pageErrors, []);
    } finally { await low.context.close(); await high.context.close(); }
});

test('stage 59 sleep is blocked by same-tile combat while AI sleep settles EndTurn debt and stays asleep', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        const w0 = await worldOf(page);
        const { x, y } = w0.player.hex;
        const combatAi = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        assert.ok(combatAi);
        const before = await worldOf(page);
        const blockedSleep = await page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
        assert.equal(blockedSleep.ok, false);
        assert.ok(['blocked', 'unsupported-contact'].includes(blockedSleep.reason), blockedSleep.reason);
        const after = await worldOf(page);
        assert.equal(after.player.asleep, false);
        assert.equal(after.date.hour, before.date.hour);
        assert.equal(after.turns, before.turns);
        assert.ok(after.blocked, 'combat/sleep block recorded');

        // AI asleep is distinguished from player sleep and stays atomically unresolved.
        await page.evaluate(() => window.__neoPort.debugDeleteSaveGame());
        await page.reload();
        await openWorldSeeded(env, page, 2026);
        const far = await page.evaluate(() => {
            for (let yy = 30; yy < 150; yy++) for (let xx = 2; xx < 45; xx++) {
                const api = window.__neoPort;
                if (api.debugCreatureCanEnter(xx, yy) && api.debugCreatureCanEnter(xx + 1, yy)) return { x: xx, y: yy };
            }
            return null;
        });
        assert.ok(far);
        const ai = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), far);
        assert.ok(ai);
        const spawned = (await worldOf(page)).creatures.find((c) => c.id === ai.id);
        await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, {
            asleep: true, movesLeft: 1, sleepDebt: 5, conditions,
        }), [ai.id, [...spawned.conditions, 18]]);
        const aiBefore = await worldOf(page);
        const aiStep = await page.evaluate(() => window.__neoPort.debugCreatureStep(Array(80).fill(0.5)));
        assert.equal(aiStep.blocked, null, 'stage 71 world-map EndTurn settles sleeping AI instead of blocking');
        assert.equal(aiStep.rngCursor, 14, 'EndTurn transaction draws weather/visibility/encounter rolls');
        const aiAfter = await worldOf(page);
        assert.ok(dateHours(aiAfter.date) - dateHours(aiBefore.date) === 1);
        assert.equal(aiAfter.turns, aiBefore.turns + 1);
        const aiAfterState = aiAfter.creatures.find((c) => c.id === ai.id);
        const aiBeforeState = aiBefore.creatures.find((c) => c.id === ai.id);
        assert.equal(aiAfterState.asleep, true, 'sleepDebt remains positive so AI stays asleep');
        assert.equal(aiAfterState.hoursSlept, 1);
        assert.ok(aiAfterState.sleepDebt < aiBeforeState.sleepDebt && aiAfterState.sleepDebt > 0,
            'sleep debt decays while asleep');
        assert.equal(aiAfterState.movesLeft, 0, 'condition 18 -100 modifier clamps AP to 0 in EndTurn');
        assert.equal(aiAfterState.conditions.includes(18), true);
        for (const id of [103, 104, 105, 63, 173, 177, 181, 861]) {
            assert.equal(aiAfterState.conditions.includes(id), true, `UpdateStatus pointer ${id}`);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
