import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const reference = JSON.parse(readFileSync(path.resolve(here, '../../pixi/parity/reference.json'), 'utf8'));

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

async function clickAt(page, x, y) {
    await page.mouse.click(x, y);
}

async function seedRandom(page, seed) {
    await page.evaluate((s) => {
        let stateValue = s >>> 0;
        Math.random = () => {
            stateValue = (Math.imul(stateValue, 1664525) + 1013904223) >>> 0;
            return stateValue / 4294967296;
        };
    }, seed);
}

async function clickBoxItem(page, scope, id) {
    const current = await state(page);
    const boxes = scope === 'newGame' ? current.newGame.boxes : current.encounter.boxes;
    const item = Object.values(boxes)
        .flatMap((box) => box.items)
        .find((it) => it.id === id);
    assert.ok(item, `item ${id} not found in ${scope}`);
    await clickAt(page, item.x + item.width / 2, item.y + item.height / 2);
}

async function clickEncounterConfirm(page) {
    const current = await state(page);
    const b = current.encounter.button;
    await clickAt(page, b.x + b.width / 2, b.y + b.height / 2);
}

async function waitEvent(page, id) {
    await page.waitForFunction((eventId) => window.__neoPort.getState().encounter?.encounterId === eventId, id, {
        timeout: 5000,
    });
}

async function confirmEncounter(page, expected) {
    await clickEncounterConfirm(page);
    if (expected === 'world') await waitPhase(page, 'world');
    else await waitEvent(page, expected);
    return state(page);
}

async function clickWorldButton(page, key, times = 1) {
    for (let i = 0; i < times; i++) {
        const ok = await page.evaluate((k) => window.__neoPort.clickWorldButton(k), key);
        assert.equal(ok, true, `world button not clickable: ${key}`);
        await page.waitForTimeout(50);
    }
}

async function clickTile(page, tile) {
    await clickAt(page, tile.screenX + 50, tile.screenY + 38);
}

async function pressSpace(page) {
    await page.keyboard.press('Space');
    await page.waitForTimeout(60);
}

async function openSkillScreen(page, opts = {}) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    let current = await state(page);
    const play = current.menu.buttons.find((b) => b.key === 'play');
    await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
    await waitPhase(page, 'newgame');
    for (const id of opts.skills ?? []) await clickBoxItem(page, 'newGame', id);
    for (const id of opts.traits ?? []) await clickBoxItem(page, 'newGame', id);
    current = await state(page);
    const confirm = current.newGame.buttons.confirm;
    await clickAt(page, confirm.x + confirm.width / 2, confirm.y + confirm.height / 2);
    current = await state(page);
    if (current.phase === 'newgame') {
        const confirm2 = current.newGame.buttons.confirm;
        await clickAt(page, confirm2.x + confirm2.width / 2, confirm2.y + confirm2.height / 2);
    }
    await waitPhase(page, 'encounter');
}

async function openWorldNormal(page, seed, opts = {}) {
    await openSkillScreen(page, opts);
    await clickBoxItem(page, 'encounter', '90.1');
    await confirmEncounter(page, 12);
    await confirmEncounter(page, 2117);
    await confirmEncounter(page, 2115);
    if (seed != null) await seedRandom(page, seed);
    await confirmEncounter(page, 'world');
    return state(page);
}

async function openWorldCombatReward(page, seed) {
    await openSkillScreen(page, { skills: ['91.8', '91.3'] });
    await clickBoxItem(page, 'encounter', '91.8');
    await clickBoxItem(page, 'encounter', '91.3');
    await confirmEncounter(page, 22);
    await confirmEncounter(page, 17);
    await confirmEncounter(page, 16);
    await clickBoxItem(page, 'encounter', '90.1');
    await confirmEncounter(page, 19);
    await confirmEncounter(page, 2116);
    await confirmEncounter(page, 2115);
    await seedRandom(page, seed);
    await confirmEncounter(page, 'world');
    return state(page);
}

test('World map loads the real MapMiniMichigan terrain, preserves opening state and matches the original HUD/map reference layout', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, 42);
    assert.equal(current.phase, 'world');
    const w = current.world;
    assert.equal(w.screen, 'world');

    // Map definition + RandomizeTerrain (maps.xml id 2: 212 rows x 60 cols).
    assert.equal(w.map.name, 'MapMiniMichigan.png');
    assert.equal(w.map.width, 60);
    assert.equal(w.map.height, 212);
    assert.equal(w.map.totalTiles, 12720);
    const codeSum = Object.values(w.map.terrainCounts).reduce((a, b) => a + b, 0);
    assert.equal(codeSum, 12720);
    // Ocean/wall codes are not 3, so their counts are preserved exactly.
    assert.equal(w.map.terrainCounts['0'], 1371);
    assert.equal(w.map.terrainCounts['8'], 1);
    assert.equal(w.map.terrainCounts['36'], 3);
    // Original fixed cells around the start; cells originally 3 are replaced
    // from the weight pool [3,4,5,7,9,10,11,15,25,26,27].
    assert.equal(w.current.col, 20);
    assert.equal(w.current.row, 163);
    assert.equal(w.current.code, 36);
    assert.equal(w.current.terrain, '平原');
    assert.equal(w.current.cost, 1);
    assert.equal(w.current.passable, true);
    const ring = new Map(w.ring1.map((t) => [`${t.col},${t.row}`, t]));
    assert.equal(ring.get('20,162').code, 36);
    assert.equal(ring.get('20,165').code, 36);
    assert.equal(ring.get('20,164').code, 8);
    assert.equal(ring.get('20,164').terrain, '冷冻机构');
    const pool = new Set([3, 4, 5, 7, 9, 10, 11, 15, 25, 26, 27]);
    for (const key of ['20,161', '21,162', '21,164']) {
        assert.ok(pool.has(ring.get(key).code), `${key} should be randomized, got ${ring.get(key).code}`);
    }

    // Start hex / teleport target, camera matches original map2 capture
    // (scroll 2570,3006 because CenterCamera ran at gamevars start (20,164)
    // before event 12 teleported the player to (20,163)).
    assert.deepEqual(w.player.hex, { x: 20, y: 163 });
    assert.equal(w.player.worldX, 3280);
    assert.equal(w.player.worldY, 3260);
    assert.equal(w.player.screenX, 710);
    assert.equal(w.player.screenY, 254);
    assert.deepEqual(
        { scrollX: w.camera.scrollX, scrollY: w.camera.scrollY, sprX: w.camera.sprX, sprY: w.camera.sprY },
        { scrollX: 2570, scrollY: 3006, sprX: 3250, sprY: 3389.5 },
    );
    assert.deepEqual(w.state.visited, [2, 12, 2117, 2115]);
    assert.deepEqual(w.state.hex, { x: 20, y: 163 });
    assert.deepEqual(w.state.date, { year: 2064, month: 9, day: 14, hour: 6 });
    assert.deepEqual(w.state.inventory.map((i) => i.id), ['78.4', '88.0', '89.0']);
    // 地面可能含地块初始宝物；摘要与当前地面容器物品数一致
    assert.equal(w.state.ground.length, (w.inventory.ground['20,163']?.items.length ?? 0));
    // 67 is bPermanent=1: wound applied once, not in aCurrentStates (HasCondition 67 = false).
    assert.equal(w.state.activeConditionIds.includes(67), false);
    assert.ok(w.state.wounds.some((wd) => wd.cut > 0));
    assert.equal(w.state.activeConditionIds.includes(212), true);
    assert.equal(w.state.activeConditionIds.includes(412), true);
    assert.equal(w.state.activeConditionIds.includes(210), true);
    const nonAddRecipe = w.state.unsupported.filter((u) => /bHexBased/.test(u));
    assert.equal(w.state.unsupported.length, 1);
    assert.equal(nonAddRecipe.length, 1);
    assert.match(nonAddRecipe[0], /bHexBased/);

    // RevealHex from encounter 2 (aMinimapHexes=20x164=盖吉斯人体冷冻机构=1).
    assert.deepEqual(w.labels, [{ key: '20,164', label: '盖吉斯人体冷冻机构' }]);
    assert.equal(w.revealedHexes.includes('20,164'), true);
    assert.equal(w.current.visited, true);
    assert.equal(w.visible.some((t) => t.col === 20 && t.row === 163), true);
    assert.equal(w.visible.every((t) => Number.isFinite(t.screenX) && Number.isFinite(t.screenY)), true);
    assert.equal(w.map.exploredTiles >= w.visible.length, true);

    // Weather/time-of-day per WeatherNode + PlayState.UpdateDate.
    assert.equal(w.timeOfDay, 0);
    assert.equal(w.timeLabel, '黎明');
    assert.equal(w.sheet, 'HexSheetSummerMorning.png');
    assert.ok(w.weather && Number.isFinite(w.weather.fTemp));
    assert.equal(typeof w.weather.bPrecip, 'boolean');
    assert.equal(typeof w.weather.bOvercast, 'boolean');
    assert.equal(typeof w.weather.strWeather, 'string');

    // Player AP/stats per Creature.Initialize + base condition 210 (-1 AP).
    assert.deepEqual(w.player.ap, { left: 5, total: 4, movesPerTurn: 5, modifier: -1 });
    assert.deepEqual(w.player.reserve, { remaining: 1, reserve: 1 });
    assert.equal(w.player.moveCost, 1);
    assert.equal(w.player.visionRange, 2);
    assert.equal(w.player.minLightLevel, 0.5);
    assert.equal(w.player.lightLevel, 0);
    assert.ok(Math.abs(w.player.encumberance - 0.165) < 1e-9);
    assert.equal(w.texts.movesLeft, '行动点: 5.00/4');
    assert.equal(w.texts.movesLeftLines, 37);
    assert.equal(w.texts.reserve, '1/1');
    assert.equal(w.texts.money, '$0.00');
    assert.equal(w.texts.version, 'v1.15 1/6/2017');
    assert.equal(w.texts.hexInfo, 'Hex Movement and Tracking Info');

    // HUD layout: GUIValues res2 + map2 capture positions, original images.
    assert.deepEqual(w.bars.hunger.label, '饱腹');
    assert.deepEqual(w.bars.thirst.label, '润泽');
    assert.deepEqual(w.bars.sleep.label, '精神');
    assert.deepEqual(w.bars.load.label, '轻便');
    assert.equal(w.bars.load.fill, 52);
    assert.equal(w.bars.bodyTemp.label, '舒适');
    assert.equal(w.bars.ambient.label, '温度:');
    // Event 12 condition 67 now creates a real 0.1 cut wound: painLeft drops to
    // 0.967, so the HUD wound bar shows 疼痛 and bRest becomes true (休养 visible).
    assert.equal(w.bars.wound.label, '疼痛');
    assert.equal(w.buttons.rest.visible, true);
    assert.ok(w.state.wounds.some((x) => x.cut === 0.1 && x.bleed === 0.1 && x.pain === 0.1));
    assert.equal(w.buttons.menu.x, 0);
    assert.equal(w.buttons.menu.y, 0);
    assert.equal(w.buttons.menu.visible, true);
    assert.equal(w.buttons.wait.x, 0);
    assert.equal(w.buttons.wait.y, 250);
    assert.equal(w.buttons.wait.visible, true);
    assert.equal(w.buttons.wait.on, false);
    assert.equal(w.buttons.wait.image, 'btn_main_wait.png');
    assert.equal(w.buttons.run.y, 310);
    assert.equal(w.buttons.run.visible, true);
    assert.equal(w.buttons.hide.y, 330);
    assert.equal(w.buttons.hideTracks.y, 350);
    assert.equal(w.buttons.spy.y, 370);
    assert.equal(w.buttons.spy.visible, true);
    assert.equal(w.buttons.sleep.visible, false);
    assert.equal(w.buttons.scavenge.visible, false);
    assert.equal(w.buttons.encounter.visible, false); // killed in GAMEREADY
    assert.equal(w.buttons.mainMap.x, 0);
    assert.equal(w.buttons.mainMap.y, 410);
    assert.equal(w.buttons.mainMap.on, true);
    assert.equal(w.buttons.mainMap.image, 'btn_main_hexmap_on.png');
    assert.equal(w.buttons.map.y, 450);
    assert.equal(w.buttons.skills.y, 530);
    assert.equal(w.buttons.craft.y, 570);
    assert.equal(w.buttons.items.y, 610);
    assert.equal(w.buttons.conditions.y, 650);
    assert.equal(w.buttons.camp.y, 690);
    assert.equal(w.buttons.vehicle.y, 730);
    assert.equal(w.buttons.msgFont.x, 924);
    assert.equal(w.buttons.msgFont.y, 667);
    assert.equal(w.buttons.msgExpand.x, 924);
    assert.equal(w.buttons.msgExpand.y, 633);
    assert.equal(w.buttons.amodeUp.x, 960);
    assert.equal(w.buttons.amodeUp.y, 686);
    assert.equal(w.buttons.amodeDown.x, 960);
    assert.equal(w.buttons.amodeDown.y, 732);
    assert.deepEqual(
        { x: w.messageWindow.x, y: w.messageWindow.y, width: w.messageWindow.width, height: w.messageWindow.height },
        { x: 63, y: 625, width: 899, height: 143 },
    );
    assert.equal(w.messageWindow.collapsed, true);
    assert.ok(w.messages.some((m) => m.text === '游戏开始.'));
    assert.ok(w.messages.some((m) => m.text.includes('移植说明')));
    assert.match(w.messages[0].text, /^你的 .+ 被 抓伤.$/);
    assert.ok(w.messages.some((m) => m.text === '游戏开始.'));

    // Explicit limitations are reported instead of fake settlement.
    assert.equal(w.unsupported.length >= 6, true);
    assert.ok(w.unsupported.some((u) => u.includes('世界遭遇')));
    assert.ok(w.unsupported.some((u) => u.includes('伤口')));
    assert.deepEqual(w.ignoredConditionFields, []);
    assert.deepEqual(w.blocked, null);

    // RandomizeEncounters: 90 me_ triggers relocated, condition 337 or 373 granted.
    assert.equal(w.randTriggerAreas.length, 90);
    assert.equal(w.remainingTriggerCount, 132); // 133 triggers - consumed unique trigger 2
    assert.deepEqual(w.consumedTriggers, [2]);
    assert.equal(w.triggerTotal, 133);
    const active = w.state.activeConditionIds;
    assert.equal(active.includes(337) || active.includes(373), true);
    for (const area of w.randTriggerAreas) {
        assert.ok(area.x >= 0 && area.x < 60 && area.y >= 0 && area.y < 212);
    }

    // Message window font toggle and click-to-expand/collapse (GUIMessageWindow).
    const fontButton = w.buttons.msgFont;
    await clickAt(page, fontButton.x + fontButton.width / 2, fontButton.y + fontButton.height / 2);
    current = await state(page);
    assert.equal(current.world.messageWindow.fontBig, false);
    await clickAt(page, fontButton.x + fontButton.width / 2, fontButton.y + fontButton.height / 2);
    current = await state(page);
    assert.equal(current.world.messageWindow.fontBig, true);
    await clickAt(page, 500, 700);
    current = await state(page);
    assert.deepEqual(
        { collapsed: current.world.messageWindow.collapsed, y: current.world.messageWindow.y, height: current.world.messageWindow.height },
        { collapsed: false, y: 425, height: 343 },
    );
    await clickAt(page, 500, 500);
    current = await state(page);
    assert.deepEqual(
        { collapsed: current.world.messageWindow.collapsed, y: current.world.messageWindow.y, height: current.world.messageWindow.height },
        { collapsed: true, y: 625, height: 143 },
    );

    assert.ok(Number.isFinite(w.camera.sprX));
    const pixels = await page.evaluate(() => document.getElementById('game').toDataURL().length);
    assert.ok(pixels > 20000);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Visibility/time-of-day match original reference.json samples (clock, terrainSample, sight/6,12,22, distance)', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const result = await page.evaluate((data) => {
        const core = window.__neoPort.worldCore;
        const clock = data.clock.map((_, h) => core.getTimeOfDayHour(h));
        const sight = {};
        for (const key of ['6', '12', '22']) {
            const [visionRange, minLight, coords] = data.sights[key];
            const visible = core.visibleFromSample(data.terrainSample, { x: 20, y: 163 }, visionRange, minLight, data.clock[key]);
            sight[key] = { visible, coords };
        }
        const distances = {
            a: core.hexDistance({ x: 20, y: 163 }, { x: 20, y: 162 }),
            b: core.hexDistance({ x: 20, y: 163 }, { x: 20, y: 161 }),
            c: core.hexDistance({ x: 20, y: 163 }, { x: 21, y: 164 }),
            d: core.hexDistance({ x: 20, y: 163 }, { x: 19, y: 163 }),
        };
        return { clock, sight, distances };
    }, {
        clock: reference.clock,
        terrainSample: reference.terrainSample,
        sights: {
            '6': reference['sight/6'],
            '12': reference['sight/12'],
            '22': reference['sight/22'],
        },
    });
    assert.deepEqual(result.clock, reference.clock);
    for (const key of ['6', '12', '22']) {
        const expected = reference[`sight/${key}`][2];
        assert.deepEqual(result.sight[key].visible, expected, `sight/${key}`);
    }
    assert.equal(result.distances.a, 1);
    assert.equal(result.distances.b, 1);
    assert.equal(result.distances.c, 1);
    assert.equal(result.distances.d, 2);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Adjacent movement, hover hex info, non-adjacent/overweight/AP-exhausted illegal moves and HUD refresh', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, 123);
    let w = current.world;
    const start = w.current;
    assert.deepEqual({ col: start.col, row: start.row }, { col: 20, row: 163 });

    // Hover an adjacent visible hex -> txtHexInfo above the message window,
    // green HexHilight for a legal adjacent move.
    const ring = () => new Map(current.world.ring1.map((t) => [`${t.col},${t.row}`, t]));
    let target = ring().get('20,162');
    assert.ok(target);
    await page.mouse.move(target.screenX + 50, target.screenY + 38);
    await page.waitForTimeout(100);
    current = await state(page);
    w = current.world;
    assert.deepEqual([w.hover.col, w.hover.row], [20, 162]);
    assert.equal(w.texts.hexInfo, '平坦草地\n行动花费: 1');
    assert.equal(w.texts.hexInfoY, 625 - 48);
    assert.deepEqual(w.highlight, { visible: true, image: 'HexHilight.png', x: 3200, y: 3240 });
    // Hover current hex -> invalid highlight (distance 0).
    const selfTile = w.current;
    await page.mouse.move(selfTile.screenX + 50, selfTile.screenY + 38);
    await page.waitForTimeout(80);
    current = await state(page);
    assert.equal(current.world.highlight.image, 'HexHilightInvalid.png');
    // Hover back and click -> move with cost 1, AP 5 -> 4, camera unchanged.
    await page.mouse.move(target.screenX + 50, target.screenY + 38);
    await page.waitForTimeout(60);
    await clickTile(page, target);
    current = await state(page);
    w = current.world;
    assert.deepEqual(w.lastMove, {
        result: 'moved',
        from: { x: 20, y: 163 },
        to: { x: 20, y: 162 },
        cost: 1,
    });
    assert.deepEqual(w.player.hex, { x: 20, y: 162 });
    assert.equal(w.player.ap.left, 4);
    assert.equal(w.texts.movesLeft, '行动点: 4.00/4');
    assert.equal(w.player.sleepDebt, 1);
    assert.deepEqual([w.camera.scrollX, w.camera.scrollY], [2570, 3006]);
    assert.equal(w.current.terrain, '平原');
    assert.equal(w.current.visited, true);
    assert.deepEqual(w.state.hex, { x: 20, y: 162 });

    // Non-adjacent click is ignored silently (distance 2).
    const pick = w.ring2.find((t) => {
        const d = Math.abs(t.col - 20) + Math.abs(t.row - 162);
        return d >= 2 && t.screenX > 63 && t.screenX < 850 && t.screenY > 0 && t.screenY < 500;
    });
    assert.ok(pick);
    const beforeMessages = w.messages.length;
    await clickTile(page, pick);
    current = await state(page);
    w = current.world;
    assert.equal(w.lastMove.result, 'ignored');
    assert.equal(w.lastMove.reason, 'not-adjacent');
    assert.ok(w.lastMove.distance > 1);
    assert.deepEqual(w.player.hex, { x: 20, y: 162 });
    assert.equal(w.player.ap.left, 4);
    assert.equal(w.player.sleepDebt, 1);
    assert.equal(w.messages.length, beforeMessages);

    // Condition 56 (过重) blocks movement with the exact source message.
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(56));
    await page.waitForTimeout(40);
    current = await state(page);
    assert.equal(current.world.state.activeConditionIds.includes(56), true);
    assert.equal(current.world.player.ap.total, 1); // 5 - 1 (210) - 100 (56) clamped to 1
    const back = new Map(current.world.ring1.map((t) => [`${t.col},${t.row}`, t])).get('20,164');
    assert.ok(back, 'ring1 around even-row (20,162) contains (20,164)');
    await clickTile(page, back);
    current = await state(page);
    w = current.world;
    assert.equal(w.lastMove.result, 'rejected');
    assert.equal(w.lastMove.reason, 'overweight');
    assert.equal(w.lastMove.message, '负重过高不能移动.');
    assert.equal(w.messages.at(-1).text, '负重过高不能移动.');
    assert.deepEqual(w.player.hex, { x: 20, y: 162 });
    assert.equal(w.player.ap.left, 4);
    await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(56));
    await page.waitForTimeout(40);

    // Remove 56 -> same click now succeeds, AP 4 -> 3, current hex (20,164).
    await clickTile(page, back);
    current = await state(page);
    w = current.world;
    assert.equal(w.lastMove.result, 'moved');
    assert.deepEqual(w.player.hex, { x: 20, y: 164 });
    assert.equal(w.player.ap.left, 3);
    assert.equal(w.texts.movesLeft, '行动点: 3.00/4');

    // Spend the remaining 3 AP bouncing between (20,162) and (20,164).
    const first162 = w.ring1.find((t) => t.col === 20 && t.row === 162);
    assert.ok(first162);
    await clickTile(page, first162);
    current = await state(page);
    assert.equal(current.world.player.ap.left, 2);
    assert.deepEqual(current.world.player.hex, { x: 20, y: 162 });
    const to164 = current.world.ring1.find((t) => t.col === 20 && t.row === 164);
    await clickTile(page, to164);
    current = await state(page);
    assert.equal(current.world.player.ap.left, 1);
    assert.deepEqual(current.world.player.hex, { x: 20, y: 164 });
    const last162 = current.world.ring1.find((t) => t.col === 20 && t.row === 162);
    await clickTile(page, last162);
    current = await state(page);
    w = current.world;
    assert.equal(w.player.ap.left, 0);
    assert.equal(w.texts.movesLeft, '行动点: 0.00/4');
    assert.deepEqual(w.player.hex, { x: 20, y: 162 });
    assert.equal(w.buttons.wait.on, true);
    assert.equal(w.buttons.wait.image, 'btn_main_wait_on.png');
    assert.equal(w.buttons.run.visible, false);
    assert.equal(w.buttons.spy.visible, false);
    assert.equal(w.buttons.hideTracks.visible, false);
    assert.equal(w.buttons.hide.visible, false);

    // Next adjacent click with 0 AP is rejected with the source message.
    const next164 = w.ring1.find((t) => t.col === 20 && t.row === 164);
    await clickTile(page, next164);
    current = await state(page);
    w = current.world;
    assert.equal(w.lastMove.result, 'rejected');
    assert.equal(w.lastMove.reason, 'no-ap');
    assert.equal(w.messages.at(-1).text, '本回合没有行动点数了.');
    assert.deepEqual(w.player.hex, { x: 20, y: 162 });
    assert.equal(w.player.ap.left, 0);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('End turn refills AP with the source formula, advances time/weather/visibility and blocks on unimplemented world encounter', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, 777);
    let w = current.world;
    const initialVisible = w.visible.length;
    // Move once (AP 4), camera stays until EndDMTurn recenters it.
    const target = w.ring1.find((t) => t.col === 20 && t.row === 165);
    await clickTile(page, target);
    current = await state(page);
    w = current.world;
    assert.equal(w.player.ap.left, 4);
    assert.deepEqual(w.player.hex, { x: 20, y: 165 });
    assert.deepEqual([w.camera.scrollX, w.camera.scrollY], [2570, 3006]);

    await pressSpace(page);
    current = await state(page);
    w = current.world;
    assert.deepEqual(w.date, { year: 2064, month: 9, day: 14, hour: 7 });
    assert.equal(w.turns, 1);
    assert.equal(w.player.ap.left, 4);
    assert.equal(w.player.ap.total, 4);
    assert.deepEqual(w.player.reserve, { remaining: 1, reserve: 1 });
    assert.equal(w.texts.movesLeft, '行动点: 4.00/4');
    assert.equal(w.texts.reserve, '1/1');
    assert.ok(w.messages.some((m) => m.text === '** 回合结束 ***'));
    assert.ok(w.messages.findIndex((m) => m.text === '** 回合结束 ***') > 0);
    assert.equal(w.player.sleepDebt, 2);
    assert.equal(w.player.foodDebt, 1);
    // Wound EndTurn adds condition 106 流血 before debts accrue; its
    // fWaterConsumptionRate +0.5 makes the first hour's waterDebt 1.5 (matches
    // tools/pixi/parity/actions.json after).
    assert.equal(w.player.waterDebt, 1.5);
    assert.equal(w.state.activeConditionIds.includes(106), true);
    assert.equal(w.timeOfDay, 0);
    // CenterCamera(sprPlayer.m_sprImage) on current hex (20,165):
    // world (3280,3300), target center (3330,3409.5) -> scroll (2650,3026).
    assert.deepEqual([w.camera.scrollX, w.camera.scrollY], [2650, 3026]);
    assert.equal(w.turns, 1);
    assert.ok(w.weather && Number.isFinite(w.weather.fTemp));

    // Two more turns reach hour 9 (timeOfDay 1, Morning sheet -> Day sheet);
    // SwapImage(true) triggers UpdateVisibility; radius becomes 2*1 = 2.
    await pressSpace(page);
    await pressSpace(page);
    current = await state(page);
    w = current.world;
    assert.deepEqual(w.date, { year: 2064, month: 9, day: 14, hour: 9 });
    assert.equal(w.timeOfDay, 1);
    assert.equal(w.timeLabel, '早晨');
    assert.equal(w.sheet, 'HexSheetSummerDay.png');
    assert.ok(w.messages.some((m) => m.text === '现在是 早晨'));
    assert.ok(w.visible.length >= initialVisible);
    assert.ok(w.visible.length > 2);
    assert.ok(w.visible.every((t) => w.map.totalTiles > 0));
    assert.equal(w.turns, 3);
    assert.deepEqual([w.camera.scrollX, w.camera.scrollY], [2650, 3026]);
    assert.equal(w.player.ap.left, 4);
    assert.equal(w.player.foodDebt, 3);
    // hour7 1.5 (bleeding hour), hour8/hour9 +1 each (condition 106 no longer re-added)
    assert.equal(w.player.waterDebt, 3.5);

    // Cold exposure in the deterministic seeded weather drops coreTemp below
    // the threshold (condition 10 体温过低) at hour 19. Stage 9 implements
    // original EndDMTurn TimeDegrade before EncounterCheck (GUIInventory/PlayState
    // order: lines 1468-1496), so ground item decay replacements consume RNG and
    // shift the deterministic weather/trigger stream from hour 20 to hour 19;
    // encounter trigger
    // 123「体温开始过低」then matches encounter 1072「低温车」. The port blocks
    // that world encounter instead of faking its settlement.
    let triggerStateBeforeBlock = {
        remaining: w.remainingTriggerCount,
        consumed: [...w.consumedTriggers],
    };
    for (let h = 9; h < 22; h++) {
        const beforeTick = await state(page);
        triggerStateBeforeBlock = {
            remaining: beforeTick.world.remainingTriggerCount,
            consumed: [...beforeTick.world.consumedTriggers],
        };
        await pressSpace(page);
        current = await state(page);
        if (current.world.blocked) break;
    }
    w = current.world;
    // Player leader is rolled during world initialization (Creature.as:351),
    // shifting this seeded weather/trigger stream: the same trigger 123 fires
    // at hour 13 instead of hour 19.
    assert.deepEqual(w.date, { year: 2064, month: 9, day: 14, hour: 13 });
    assert.equal(w.timeOfDay, 2);
    assert.equal(w.timeLabel, '中午');
    assert.equal(w.sheet, 'HexSheetSummerDay.png');
    assert.equal(w.state.activeConditionIds.includes(10), true); // 体温过低
    assert.ok(w.blocked);
    assert.equal(w.blocked.encounterId, 1072);
    assert.equal(w.blocked.name, '低温车');
    assert.deepEqual(w.blocked.triggerIds, [123]);
    assert.deepEqual(w.blocked.triggerNames, ['体温开始过低']);
    // The encounter is unresolved, so its unique trigger must remain pending.
    // Consuming it here would change the dynamic forbidden ring and make a
    // blocked turn non-atomic.
    assert.deepEqual(w.consumedTriggers, triggerStateBeforeBlock.consumed);
    assert.equal(w.consumedTriggers.includes(123), false);
    assert.equal(w.messages.at(-1).text, '未实现: 世界遭遇 #1072「低温车」已触发，世界地图在此停止结算。');
    assert.ok(w.unsupported.some((u) => u.includes('世界遭遇未实现') && u.includes('#1072')));
    assert.equal(w.texts.movesLeft.startsWith('行动点: '), true);
    assert.equal(w.player.ap.total, 2); // 5 - 1 (210) - 2 (condition 10)
    const turnsAtBlock = w.turns;
    const dateAtBlock = { ...w.date };
    const hexAtBlock = { ...w.player.hex };
    await pressSpace(page);
    current = await state(page);
    w = current.world;
    assert.equal(w.turns, turnsAtBlock); // blocked: no further settlement
    assert.deepEqual(w.date, dateAtBlock);
    assert.deepEqual(w.player.hex, hexAtBlock);
    const neighbor = w.ring1.find((t) => t.col === 20 && t.row === 163);
    await clickTile(page, neighbor);
    current = await state(page);
    w = current.world;
    assert.equal(w.lastMove.result, 'blocked');
    assert.deepEqual(w.player.hex, hexAtBlock);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Spy/run/hide actions, AP costs, button states, remaining unimplemented buttons and attack-mode selection', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, 99);
    let w = current.world;
    const spySequence = [w.texts.movesLeft];

    // Spy cursor toggle costs no AP; spying a visible hex costs 1 AP and does not move.
    await clickWorldButton(page, 'spy');
    current = await state(page);
    w = current.world;
    assert.equal(w.player.spyMode, true);
    assert.equal(w.buttons.spy.on, true);
    spySequence.push(w.texts.movesLeft);
    const self = w.current;
    await clickTile(page, self);
    current = await state(page);
    w = current.world;
    assert.equal(w.player.spyMode, false);
    assert.equal(w.messages.at(-1).text, '玩家侦测 平原.');
    assert.deepEqual(w.player.hex, { x: 20, y: 163 });
    assert.equal(w.texts.movesLeft, '行动点: 4.00/4');
    spySequence.push(w.texts.movesLeft);
    assert.deepEqual(spySequence, reference.spyClick);

    // Run: condition 123 (-0.5 move cost, +3 fatigue modifier, reserve -1 on move).
    await clickWorldButton(page, 'run');
    current = await state(page);
    w = current.world;
    assert.equal(w.state.activeConditionIds.includes(123), true);
    assert.equal(w.player.moveCost, 0.5);
    assert.equal(w.buttons.run.on, true);
    const tile162 = w.ring1.find((t) => t.col === 20 && t.row === 162);
    await clickTile(page, tile162);
    current = await state(page);
    w = current.world;
    // cost 1 * 0.5 = 0.5 AP; sleepDebt += 1 * (1 base + 3 modifier) = 4.
    assert.equal(w.player.ap.left, 3.5);
    assert.equal(w.texts.movesLeft, '行动点: 3.50/4');
    assert.equal(w.player.sleepDebt, 4);
    assert.equal(w.state.activeConditionIds.includes(123), false);
    assert.deepEqual(w.player.reserve, { remaining: 0, reserve: 1 });
    assert.equal(w.buttons.run.visible, false);
    assert.equal(w.player.moveCost, 1);

    // Hide: costs 1 AP to enter, move cost becomes 2, toggles to 停止隐匿.
    await clickWorldButton(page, 'hide');
    current = await state(page);
    w = current.world;
    assert.equal(w.player.ap.left, 2.5);
    assert.equal(w.state.activeConditionIds.includes(120), true);
    assert.equal(w.player.moveCost, 2);
    assert.equal(w.messages.at(-1).text, '玩家开始隐匿.');
    assert.equal(w.buttons.hide.on, true);
    assert.equal(w.buttons.hide.image, 'btn_main_unhide_on.png');
    const tile164 = w.ring1.find((t) => t.col === 20 && t.row === 164);
    assert.ok(tile164);
    await clickTile(page, tile164);
    current = await state(page);
    w = current.world;
    assert.equal(w.player.ap.left, 0.5);
    assert.equal(w.texts.movesLeft, '行动点: 0.50/4');
    assert.equal(w.player.sleepDebt, 5);
    assert.equal(w.state.activeConditionIds.includes(120), true);
    await clickWorldButton(page, 'hide');
    current = await state(page);
    w = current.world;
    assert.equal(w.state.activeConditionIds.includes(120), false);
    assert.equal(w.messages.at(-1).text, '玩家停止隐匿.');
    assert.equal(w.player.moveCost, 1);
    assert.equal(w.player.ap.left, 0.5);

    // Hide tracks costs 1 AP (source does not clamp here; HUD shows max(0, -0.5)).
    await clickWorldButton(page, 'hideTracks');
    current = await state(page);
    w = current.world;
    assert.equal(w.player.ap.left, -0.5);
    assert.equal(w.texts.movesLeft, '行动点: 0.00/4');
    assert.equal(w.messages.at(-1).text, '玩家隐藏痕迹.');
    assert.equal(w.buttons.hideTracks.visible, false);

    // Items/conditions buttons now open the real inventory panels (stage 5);
    // remaining unimplemented panels/actions still log explicit messages and do
    // not change AP/position.
    const apBefore = w.player.ap.left;
    const hexBefore = { ...w.player.hex };
    await clickWorldButton(page, 'items');
    current = await state(page);
    w = current.world;
    assert.equal(w.inventoryUI.mode, 'items');
    assert.equal(w.player.ap.left, apBefore);
    assert.deepEqual(w.player.hex, hexBefore);
    await clickWorldButton(page, 'mainMap');
    current = await state(page);
    w = current.world;
    assert.equal(w.inventoryUI.mode, 'none');
    await clickWorldButton(page, 'vehicle');
    current = await state(page);
    w = current.world;
    assert.equal(w.messages.at(-1).text, '未实现: 载具菜单');
    assert.ok(w.unsupported.includes('未实现: 载具菜单'));
    assert.equal(w.player.ap.left, apBefore);
    assert.deepEqual(w.player.hex, hexBefore);
    await clickWorldButton(page, 'amodeUp');
    current = await state(page);
    w = current.world;
    assert.equal(w.player.attackMode.name, '拳头');
    assert.deepEqual(w.player.attackModes.map((mode) => mode.id), [1]);
    assert.equal(w.unsupported.includes('未实现: 更改战斗方式 (L)'), false);
    assert.equal(w.player.ap.left, apBefore);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('State transfer: conditions, ground items and rewards survive the encounter chain and adjacent moves, and menu reset clears the session', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldCombatReward(page, 2026);
    let w = current.world;
    assert.deepEqual(w.state.visited, [2, 22, 17, 16, 19, 2116, 2115]);
    assert.deepEqual(w.player.hex, { x: 20, y: 164 });
    assert.equal(w.current.terrain, '冷冻机构');
    assert.equal(w.current.code, 8);
    assert.deepEqual(w.state.activeConditionIds.includes(486), true);
    assert.deepEqual(w.state.activeConditionIds.includes(212), true);
    for (const wound of [67, 69, 75]) assert.equal(w.state.activeConditionIds.includes(wound), false);
    assert.deepEqual(w.state.inventory.map((i) => i.id), ['78.4', '88.0', '89.0']);
    assert.deepEqual(w.state.skills, ['91.8', '91.3']);
    assert.deepEqual(w.labels, [{ key: '20,164', label: '盖吉斯人体冷冻机构' }]);
    // Rewards from event 17 are on current hex (20,164), alongside original terrain initial loot.
    const rewardGroundIds = w.groundByHex['20,164'].filter((i) => i.id === '1.0' || i.id === '16.1').map((i) => i.id).sort();
    assert.deepEqual(rewardGroundIds, ['1.0', '16.1']);
    assert.ok(w.state.ground.some((i) => i.id === '1.0') && w.state.ground.some((i) => i.id === '16.1'));
    const rewardUids = w.groundByHex['20,164'].filter((i) => i.id === '1.0' || i.id === '16.1').map((i) => i.uid);
    assert.equal(rewardUids.length, 2);
    assert.equal(w.current.explored, 0);
    // CenterCamera on start tile (20,164) -> same scroll as map2 reference.
    assert.deepEqual([w.camera.scrollX, w.camera.scrollY], [2570, 3006]);
    // GetHexRing around the even-row start hits the source's non-integer
    // coordinate behavior: only (20,162) and (20,166) resolve; at dawn forest
    // (20,166) is below MinLightLevel, so visible = current + (20,162).
    assert.deepEqual(
        w.visible.map((t) => [t.col, t.row]).sort().map((p) => p.join(',')),
        ['20,162', '20,164'],
    );

    // Move away: current hex ground becomes empty but per-hex ground survives.
    const tile162 = w.ring1.find((t) => t.col === 20 && t.row === 162);
    assert.ok(tile162);
    await clickTile(page, tile162);
    current = await state(page);
    w = current.world;
    assert.deepEqual(w.player.hex, { x: 20, y: 162 });
    assert.deepEqual(w.state.hex, { x: 20, y: 162 });
    // 20,164 的奖励实例不随玩家移动；20,164 仍保留这两件物品。
    assert.ok(!w.inventory.ground['20,162']?.items.some((i) => rewardUids.includes(i.uid)));
    const oldTile = w.ring1.find((t) => t.col === 20 && t.row === 164);
    assert.ok(oldTile.ground.filter((i) => rewardUids.includes(i.uid)).length === 2);
    assert.equal(w.texts.movesLeft, '行动点: 4.00/4');

    // Move back: ground items are restored on the current hex, state unchanged.
    await clickTile(page, oldTile);
    current = await state(page);
    w = current.world;
    assert.deepEqual(w.player.hex, { x: 20, y: 164 });
    assert.ok(rewardUids.every((u) => w.groundByHex['20,164'].some((i) => i.uid === u)));
    assert.ok(w.groundByHex['20,164'].some((i) => i.id === '1.0') && w.groundByHex['20,164'].some((i) => i.id === '16.1'));
    assert.deepEqual(w.state.visited, [2, 22, 17, 16, 19, 2116, 2115]);
    assert.equal(w.state.activeConditionIds.includes(486), true);
    assert.equal(w.texts.movesLeft, '行动点: 3.00/4');

    // Return to main menu: world/session state is torn down cleanly, menu usable.
    const menuBtn = w.buttons.menu;
    await clickAt(page, menuBtn.x + menuBtn.width / 2, menuBtn.y + menuBtn.height / 2);
    await waitPhase(page, 'menu');
    current = await state(page);
    assert.equal(current.world, null);
    assert.equal(current.menu.mode, 'normal');
    const play = current.menu.buttons.find((b) => b.key === 'play');
    await clickAt(page, play.x + play.width / 2, play.y + play.height / 2);
    await waitPhase(page, 'newgame');
    current = await state(page);
    assert.equal(current.phase, 'newgame');
    assert.equal(current.newGame.used, 0);
    assert.deepEqual(current.newGame.selectedSkills, []);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('Low-light forest hex adds condition 109 模糊 via UpdateVisibility and clamps AP before movement cost', async () => {
    const { context, page, pageErrors } = await newPage(env);
    let current = await openWorldNormal(page, 190);
    let w = current.world;
    const forest = w.ring1.find((t) => t.col === 21 && t.row === 162);
    assert.ok(forest);
    assert.equal(forest.code, 4);
    assert.equal(forest.terrain, '树林');
    assert.equal(forest.cost, 2);
    // At dawn the forest light level 0.25 < MinLightLevel 0.5, so hovering it
    // keeps the default hex info (source only updates txtHexInfo when visible).
    await page.mouse.move(forest.screenX + 50, forest.screenY + 38);
    await page.waitForTimeout(80);
    current = await state(page);
    assert.equal(current.world.texts.hexInfo, 'Hex Movement and Tracking Info');
    // Move into the dark forest: UpdateVisibility adds condition 109 (模糊,
    // fMovesPerTurnModifier -5), clamps movesLeft to 1+cost=3, then MovePlayer
    // deducts cost 2 -> movesLeft 1; total AP max(1, 5-1-5) = 1.
    await clickTile(page, forest);
    current = await state(page);
    w = current.world;
    assert.equal(w.lastMove.result, 'moved');
    assert.equal(w.lastMove.cost, 2);
    assert.deepEqual(w.player.hex, { x: 21, y: 162 });
    assert.equal(w.state.activeConditionIds.includes(109), true);
    assert.equal(w.player.ap.total, 1);
    assert.equal(w.player.ap.left, 1);
    assert.equal(w.texts.movesLeft, '行动点: 1.00/1');
    assert.equal(w.player.sleepDebt, 2);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
