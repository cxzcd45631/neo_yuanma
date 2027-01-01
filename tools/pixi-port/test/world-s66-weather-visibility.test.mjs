import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';
import { setupBattleFixture, lcgSequence, rolls } from './r4-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const GAMEVARS = readFileSync(new URL('../../../data/gamevars.xml', import.meta.url), 'utf8');
function gameVar(name) {
    const m = new RegExp(`<column name="strName">${name}</column>[\\s\\S]*?<column name="strValue">([^<]*)</column>`).exec(GAMEVARS);
    assert.ok(m, `gamevars ${name}`);
    return Number(m[1]);
}
const TEMPS = [gameVar('nTempJulyHigh'), gameVar('nTempJulyLow'), gameVar('nTempJulyVar'),
    gameVar('nTempJanHigh'), gameVar('nTempJanLow'), gameVar('nTempJanVar')];
const PRECIPS = [gameVar('fPrecipChanceJuly'), gameVar('fPrecipChanceJan'), gameVar('fPrecipChanceVar')];
const OVERCAST = [gameVar('fCloudChanceJuly'), gameVar('fCloudChanceJan'), gameVar('fCloudChanceVar')];
const WARM_PRECIP = ['下雨', '下毛毛细雨', '下倾盆大雨'];
const COLD_PRECIP = ['下冰雹', '下雪', '下雨夹雪'];
const TEMP_TYPES = ['极寒', '上冻', '寒冷', '凉爽', '温暖', '炎热', '炙热'];
const TEMP_TYPE_MAXES = [-40, 5, 32, 60, 75, 85, 95, 105];
const OVERCAST_TYPES = ['阴天', '多云', '大部多云'];
const NON_OVERCAST_TYPES = ['晴朗', '少部多云'];

function timeOfDayHour(hour) {
    const h = Math.floor(hour);
    if (h <= 4) return 5;
    if (h <= 8) return 0;
    if (h <= 12) return 1;
    if (h <= 16) return 2;
    if (h <= 18) return 3;
    if (h <= 21) return 4;
    return 5;
}

function expectedWeather(date, inputRolls, last, rawHour = false) {
    let index = 0;
    const rng = () => inputRolls[index++];
    const jsMonth = date.month - 1;
    const l2 = TEMPS[0] - TEMPS[3];
    const l3 = TEMPS[1] - TEMPS[4];
    const l4 = TEMPS[2] - TEMPS[5];
    const l5 = Math.cos((2 * Math.PI * jsMonth) / 12);
    const l6 = (-l2 * l5 + Math.abs(l2)) / 2 + Math.min(TEMPS[0], TEMPS[3]);
    const l7 = (-l3 * l5 + Math.abs(l3)) / 2 + Math.min(TEMPS[1], TEMPS[4]);
    const l8 = (-l4 * l5 + Math.abs(l4)) / 2 + Math.min(TEMPS[2], TEMPS[5]);
    const l9 = l6 - l7;
    const hour = rawHour ? date.hour : Math.floor(date.hour);
    const l10 = (-l9 * Math.cos((2 * Math.PI * hour) / 24) + Math.abs(l9)) / 2 + Math.min(l6, l7);
    let temp = l10 + (2 * rng() - 1) * l8;
    const p2 = PRECIPS[0] - PRECIPS[1];
    let precipChance = ((-p2 * Math.cos((2 * Math.PI * jsMonth) / 12) + Math.abs(p2)) / 2 +
        Math.min(PRECIPS[0], PRECIPS[1])) + (2 * rng() - 1) * PRECIPS[2];
    const o2 = OVERCAST[0] - OVERCAST[1];
    let overcastChance = ((-o2 * Math.cos((2 * Math.PI * jsMonth) / 12) + Math.abs(o2)) / 2 +
        Math.min(OVERCAST[0], OVERCAST[1])) + (2 * rng() - 1) * OVERCAST[2];
    let precip = 100 * rng() < precipChance;
    let overcast = 100 * rng() < overcastChance;
    if (last) {
        temp = 0.15 * temp + 0.85 * last.fTemp;
        precipChance = 0.15 * precipChance + 0.85 * last.fPrecipChance;
        overcastChance = 0.15 * overcastChance + 0.85 * last.fOvercastChance;
        if (precip !== last.bPrecip) precip = 100 * rng() < precipChance;
        if (overcast !== last.bOvercast) overcast = 100 * rng() < overcastChance;
    }
    let strWeather = NON_OVERCAST_TYPES[Math.floor(rng() * NON_OVERCAST_TYPES.length)] ?? NON_OVERCAST_TYPES[0];
    let skyCloud = false;
    let skyRain = false;
    let skySnow = false;
    if (precip || overcast) {
        overcast = true;
        strWeather = OVERCAST_TYPES[Math.floor(rng() * OVERCAST_TYPES.length)] ?? OVERCAST_TYPES[0];
        skyCloud = true;
        if (precip) {
            if (temp <= 32) strWeather += ', ' + (COLD_PRECIP[Math.floor(rng() * COLD_PRECIP.length)] ?? COLD_PRECIP[0]);
            else strWeather += ', ' + (WARM_PRECIP[Math.floor(rng() * WARM_PRECIP.length)] ?? WARM_PRECIP[0]);
        }
    }
    let prefix = '';
    for (let i = 0; i < TEMP_TYPES.length; i++) {
        if (temp <= TEMP_TYPE_MAXES[i]) break;
        prefix = TEMP_TYPES[i] + ', ';
    }
    strWeather = prefix + strWeather;
    const partly = strWeather.indexOf('Partly') !== -1;
    let skyDay = false;
    let skyNight = false;
    if (!overcast || partly) {
        if (partly) skyCloud = true;
        if (timeOfDayHour(date.hour) !== 5) skyDay = true;
        else skyNight = true;
    }
    if (precip) {
        if (strWeather.indexOf('Snow') !== -1) skySnow = true;
        else skyRain = true;
    }
    return {
        draws: index,
        state: {
            fTemp: temp, fPrecipChance: precipChance, fOvercastChance: overcastChance,
            bPrecip: precip, bOvercast: overcast, strWeather, popup: strWeather,
            skyDay, skyNight, skyCloud, skyRain, skySnow,
        },
    };
}

function assertWeatherEqual(actual, expected, label = '') {
    for (const key of ['fTemp', 'fPrecipChance', 'fOvercastChance']) {
        assert.ok(Math.abs(actual[key] - expected[key]) < 1e-9,
            `${label}${key}: actual=${actual[key]} expected=${expected[key]}`);
    }
    for (const key of ['bPrecip', 'bOvercast', 'skyDay', 'skyNight', 'skyCloud', 'skyRain', 'skySnow']) {
        assert.equal(actual[key], expected[key], `${label}${key}`);
    }
    assert.equal(actual.strWeather, expected.strWeather, `${label}strWeather`);
    assert.equal(actual.popup, expected.popup, `${label}popup`);
}

const rollSequence = (seed = 0) => Array.from({ length: 600 }, (_, i) => ((i * 37 + seed) % 100) / 100 + 0.004);

const mapAuditSummary = (page) => page.evaluate(() => {
    const a = window.__neoPort.debugMapAudit();
    return {
        visible: a.visible,
        scav: Object.fromEntries(Object.entries(a.tileScavenge).map(([key, st]) => [key,
            { bScavenged: st.bScavenged, lastUpdateHour: st.lastUpdateHour, siteUids: st.siteUids }])),
    };
});

test('stage 66 fractional clock buckets and weather formula stream match AS3', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupBattleFixture(env, page, { seed: 2026 });
        const clock = await page.evaluate(() => {
            const hours = [4, 4.99, 5, 5.5, 8, 8.99, 9, 12, 12.99, 13, 16.99, 17, 18.99, 19, 21.99, 22];
            return hours.map((h) => window.__neoPort.worldCore.getTimeOfDayHour(h));
        });
        assert.deepEqual(clock, [5, 5, 0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5]);
        const initial = (await state(page)).world;
        await page.evaluate((delta) => window.__neoPort.debugAdvanceDateHours(delta), 8.02 - initial.date.hour);
        const before = (await state(page)).world;
        assert.ok(Math.abs(before.date.hour - 8.02) < 1e-9, `date hour ${before.date.hour}`);
        const inputRolls = rollSequence(11);
        const dateAfter = { ...before.date, hour: before.date.hour + 0.01 };
        const expected = expectedWeather(dateAfter, inputRolls, before.weather);
        const rawExpected = expectedWeather(dateAfter, inputRolls, before.weather, true);
        assert.ok(Math.abs(expected.state.fTemp - rawExpected.state.fTemp) > 1e-6,
            'fractional hour fixture distinguishes floor(Date.getHours()) from raw date.hour');
        const tx = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), inputRolls);
        assert.equal(tx.record.status, 'committed', tx.record.reason);
        const w = (await state(page)).world;
        assert.equal(w.timeOfDay, 0, '8.03h stays in the morning bucket');
        assert.equal(w.sheet, before.sheet);
        assertWeatherEqual(w.weather, expected.state, 'weather ');
        assert.deepEqual(tx.summary.rolls.slice(0, expected.draws), inputRolls.slice(0, expected.draws));
        assert.equal(tx.record.rngDraws, tx.summary.rolls.length);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 66 time-of-day sheet change includes visibility draws in the transaction log and rolls back atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupBattleFixture(env, page, { seed: 2026 });
        const initial = (await state(page)).world;
        await page.evaluate((delta) => window.__neoPort.debugAdvanceDateHours(delta), 8.995 - initial.date.hour);
        const before = (await state(page)).world;
        assert.ok(Math.abs(before.date.hour - 8.995) < 1e-9, `date hour ${before.date.hour}`);
        assert.equal(before.timeOfDay, 0);
        const auditBefore = await mapAuditSummary(page);
        const inputRolls = rollSequence(23);
        const expected = expectedWeather({ ...before.date, hour: before.date.hour + 0.01 }, inputRolls, before.weather);
        const failed = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r, { fault: 'validate-fail' }), inputRolls);
        assert.equal(failed.record.status, 'rolled-back', failed.record.reason);
        assert.equal(failed.record.rngCommitted, 0);
        let w = (await state(page)).world;
        assert.deepEqual(w.date, before.date);
        assert.equal(w.timeOfDay, 0);
        assert.equal(w.sheet, before.sheet);
        assert.deepEqual(w.weather, before.weather);
        assert.deepEqual(await mapAuditSummary(page), auditBefore);

        const committed = await page.evaluate((r) => window.__neoPort.debugCombatTransactionEndDMTurn(r), inputRolls);
        assert.equal(committed.record.status, 'committed', committed.record.reason);
        w = (await state(page)).world;
        assert.ok(Math.abs(w.date.hour - 9.005) < 1e-9, `date after ${w.date.hour}`);
        assert.equal(w.timeOfDay, 1);
        assert.equal(w.sheet, 'HexSheetSummerDay.png');
        assertWeatherEqual(w.weather, expected.state, 'boundary weather ');
        assert.deepEqual(committed.summary.rolls.slice(0, expected.draws), inputRolls.slice(0, expected.draws));
        assert.ok(committed.summary.rolls.length > expected.draws, 'visibility scavenge draws follow weather draws');
        assert.equal(committed.record.rngDraws, committed.summary.rolls.length);
        const auditAfter = await mapAuditSummary(page);
        assert.ok(auditAfter.visible.length > 0);
        assert.ok(Object.keys(auditAfter.scav).length >= auditAfter.visible.length,
            'visible tiles received scavenge updates during UpdateVisibility');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 66 day/night light, blur, stealth, AI detection and battle panel previews follow time and weather', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 2026);
        const neighbor = w.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(neighbor);
        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 5));
        w = (await state(page)).world;
        await page.mouse.click(neighbor.screenX + 50, neighbor.screenY + 38);
        await page.waitForTimeout(120);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved', w.lastMove?.message ?? JSON.stringify(w.lastMove));
        assert.equal(w.timeOfDay, 5);
        assert.equal(w.state.activeConditionIds.includes(109), true, 'night dark tile applies blur 109');
        assert.ok(w.player.ap.left <= 1 + neighbor.cost + 1e-9, 'blur caps remaining AP to 1 + terrain cost');
        const nightLight = await page.evaluate(() => window.__neoPort.debugCreatureCurrentLight());
        assert.ok(nightLight < w.player.minLightLevel);

        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 2));
        w = (await state(page)).world;
        const next = w.ring1.find((t) => t.passable && t.col !== w.player.hex.x || t.row !== w.player.hex.y);
        assert.ok(next);
        await page.mouse.click(next.screenX + 50, next.screenY + 38);
        await page.waitForTimeout(120);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.equal(w.state.activeConditionIds.includes(109), false, 'daylight removes blur 109');
        assert.ok(w.messages.some((m) => m.text.includes('你又能看到了')));
        const dayLight = await page.evaluate(() => window.__neoPort.debugCreatureCurrentLight());
        assert.ok(dayLight > nightLight);

        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []),
            [w.player.hex.x, w.player.hex.y]);
        assert.ok(creature);
        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 2));
        const dayVisible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), creature.id);
        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 5));
        const nightVisible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), creature.id);
        assert.ok(dayVisible.length >= nightVisible.length);
        assert.ok(dayVisible.length > nightVisible.length, 'night light reduces AI visible tiles');
        assert.ok(nightVisible.some((t) => t.x === w.player.hex.x && t.y === w.player.hex.y));

        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 2));
        const dayDetect = await page.evaluate(() => window.__neoPort.debugCreatureDetectionFormula(0.6, 0.5, 0, 0.5, false));
        const dayFormula = await page.evaluate(() => {
            const light = window.__neoPort.debugCreatureCurrentLight();
            return 0.6 < 0.5 + 0 + light - 0.5;
        });
        assert.equal(dayDetect, dayFormula);
        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 5));
        const nightDetect = await page.evaluate(() => window.__neoPort.debugCreatureDetectionFormula(0.6, 0.5, 0, 0.5, false));
        const nightFormula = await page.evaluate(() => {
            const light = window.__neoPort.debugCreatureCurrentLight();
            return 0.6 < 0.5 + 0 + light - 0.5;
        });
        assert.equal(nightDetect, nightFormula);
        assert.notEqual(dayDetect, nightDetect, 'day/night tile light changes AI detection');

        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 2));
        w = (await state(page)).world;
        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(4));
        const visBefore = w.player.stats.m_fVisibility;
        await clickWorldButton(page, 'hide');
        w = (await state(page)).world;
        assert.equal(w.state.activeConditionIds.includes(120), true);
        assert.ok(Math.abs(w.player.stats.m_fVisibility - (visBefore - 0.25)) < 1e-9, 'hide 120 lowers visibility by 0.25');
        await clickWorldButton(page, 'hide');
        w = (await state(page)).world;
        assert.equal(w.state.activeConditionIds.includes(120), false);
        assert.ok(Math.abs(w.player.stats.m_fVisibility - visBefore) < 1e-9);

        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        await clickWorldButton(page, 'encounter');
        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 2));
        let panel = (await state(page)).world;
        assert.equal(panel.battlePanel.open, true);
        assert.ok(panel.battlePanel.text.includes('命中预览'));
        const dayPreview = panel.battlePanel.hitPreview?.chance;
        assert.ok(Number.isFinite(dayPreview));
        await page.evaluate(() => window.__neoPort.debugSetSunlightEnv(false, 5));
        panel = (await state(page)).world;
        const nightPreview = panel.battlePanel.hitPreview?.chance;
        assert.ok(Number.isFinite(nightPreview));
        assert.notEqual(dayPreview, nightPreview, 'battle panel hit preview follows tile light');
        assert.ok(panel.battlePanel.text.includes(`命中率${nightPreview.toFixed(3)}`));
        assert.ok(panel.battlePanel.text.includes(`地面${panel.battle.ground.toFixed(2)}`));
        assert.equal(panel.weather.bOvercast, false);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 66 weather/time/visibility save fields persist and corrupt weather saves are refused', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugAdvanceDateHours(15.5));
        await page.evaluate(() => { window.__origRandom66 = Math.random; Math.random = () => 0.5; });
        await clickWorldButton(page, 'wait');
        await page.waitForTimeout(220);
        await page.evaluate(() => { Math.random = window.__origRandom66; });
        let st = await state(page);
        assert.equal(st.encounter?.encounterId, 23, 'night wait opens the real first-dusk story encounter');
        const encounterButton = st.encounter.button;
        await page.mouse.click(encounterButton.x + encounterButton.width / 2, encounterButton.y + encounterButton.height / 2);
        await page.waitForFunction(() => {
            const s = window.__neoPort.getState();
            return s.encounter === null && s.world && s.world.pendingWorldEncounter === null;
        });
        w = (await state(page)).world;
        assert.ok(Math.abs(w.date.hour - 22.5) < 1e-9, `date hour ${w.date.hour}`);
        assert.equal(w.timeOfDay, 5);
        assert.equal(w.sheet, 'HexSheetSummerNight.png');
        assert.equal(w.weather !== null, true);
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed', saved.record.reason);
        const raw = saved.save.raw;
        const payload = JSON.parse(raw).objSG;
        assert.equal(payload.snapshot.timeOfDay, w.timeOfDay);
        assert.deepEqual(payload.snapshot.weather, w.weather);
        assert.deepEqual(payload.snapshot.weatherLast, w.weather);
        for (const key of ['sheetIndex', 'prevTimeOfDay']) assert.equal(Number.isInteger(payload.snapshot[key]), true);

        await page.reload();
        await openWorldSeeded(env, page, 2026);
        const loaded = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        const after = (await state(page)).world;
        assert.equal(after.timeOfDay, w.timeOfDay);
        assert.equal(after.sheet, w.sheet);
        assert.deepEqual(after.date, w.date);
        assert.deepEqual(after.weather, w.weather);
        assert.deepEqual(after.map.visibleTiles, w.map.visibleTiles);
        assert.deepEqual(after.state.activeConditionIds, w.state.activeConditionIds);

        const corrupted = JSON.parse(raw);
        corrupted.objSG.snapshot.weather.fTemp = 'hot';
        const refused = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(corrupted));
        assert.equal(refused.record.status, 'refused');
        assert.match(refused.record.reason, /天气/);
        const unchanged = (await state(page)).world;
        assert.deepEqual(unchanged.weather, after.weather);
        assert.deepEqual(unchanged.date, after.date);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
