import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const map2 = JSON.parse(readFileSync(path.resolve(here, '../../layout/samples-fixed/map2.json'), 'utf8'));
const MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function clickButton(page, key) {
    const w = (await state(page)).world;
    const b = w.buttons[key];
    assert.ok(b, `world button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(60);
}

function refText(value) {
    const found = map2.elements.find((e) => e.camera === 0 && e.text?.value === value);
    assert.ok(found, `map2 reference text ${value}`);
    return found;
}

function refImage(image) {
    const found = map2.elements.find((e) => e.image === image);
    assert.ok(found, `map2 reference image ${image}`);
    return found;
}

function assertElementBox(actual, ref, label, tolerance = 0) {
    assert.equal(actual.x, Math.round(ref.screen[4]), `${label}.x`);
    assert.ok(Math.abs(actual.y - ref.screen[5]) <= tolerance, `${label}.y ${actual.y} vs ${ref.screen[5]}`);
    assert.equal(actual.width, ref.width, `${label}.width`);
    assert.equal(actual.height, ref.height, `${label}.height`);
}

test('Stage 79 world HUD, map scale, bars, weather, message and attack-panel layout match the original map2 capture', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.waitForTimeout(120);
        const st = await state(page);
        const w = st.world;

        // Canvas / camera / hex tile scale.
        assert.equal(map2.width, 1360);
        assert.equal(map2.height, 768);
        assert.equal(w.camera.width, map2.width);
        assert.equal(w.camera.height, map2.height);
        assert.equal(w.map.tileWidth, 100);
        assert.equal(w.map.tileHeight, 76);
        const canvas = await page.evaluate(() => {
            const c = document.getElementById('game');
            return { width: c.width, height: c.height, pixels: c.toDataURL().length };
        });
        assert.equal(canvas.width, 1360);
        assert.equal(canvas.height, 768);
        assert.ok(canvas.pixels > 20000, 'world canvas has real rendered pixels');

        // HUD text layout (map2 reference positions/widths).
        const expectedTexts = {
            movesLeft: '行动点: 5.00/4',
            version: 'v1.15 1/6/2017',
            hexInfo: 'Hex Movement and Tracking Info',
            money: '$0.00',
            reserve: '1/1',
        };
        for (const [key, value] of Object.entries(expectedTexts)) {
            const ref = refText(value);
            const actual = w.textLayout[key];
            assert.equal(actual.text, value, `${key}.text`);
            assert.equal(actual.x, ref.x, `${key}.x`);
            assert.equal(actual.y, ref.y, `${key}.y`);
            assert.equal(actual.width, ref.width, `${key}.width`);
            assert.equal(actual.height, ref.height, `${key}.height`);
            assert.equal(actual.font, ref.text.font, `${key}.font`);
            assert.equal(actual.size, ref.text.size, `${key}.size`);
        }

        // HUD button layout against map2 image entries.
        const buttonRefs = {
            menu: 'btn_main_help.png',
            wait: 'btn_main_wait.png',
            run: 'btn_main_run.png',
            rest: 'btn_main_rest.png',
            hide: 'btn_main_hide.png',
            hideTracks: 'btn_main_hidetracks.png',
            spy: 'btn_main_spy.png',
            mainMap: 'btn_main_hexmap_on.png',
            conditions: 'btn_main_cond.png',
            map: 'btn_main_map.png',
            items: 'btn_inv_menu_items.png',
            vehicle: 'btn_inv_menu_vehicle.png',
            skills: 'btn_inv_menu_skills.png',
            camp: 'btn_inv_menu_camp.png',
            craft: 'btn_inv_menu_craft.png',
            msgFont: 'x2_btn_font_up.png',
            msgExpand: 'x2_btn_up_off.png',
            amodeUp: 'x2_btn_amode_up.png',
            amodeDown: 'x2_btn_amode_dn.png',
        };
        for (const [key, image] of Object.entries(buttonRefs)) {
            const ref = refImage(image);
            const actual = w.buttons[key];
            assert.equal(actual.image, image, `${key}.image`);
            assertElementBox(actual, ref, `button ${key}`, 1);
        }

        // Status bars: 7 rows, label y=50+30i, bg y+19 h10, fill y+20 h8, overlay/arrow at y+19.
        const barTexts = ['饱腹', '润泽', '精神', '轻便', '舒适', '温度:', '疼痛'];
        assert.equal(w.barWidgets.length, 7);
        for (let i = 0; i < barTexts.length; i++) {
            const ref = refText(barTexts[i]);
            const bar = w.barWidgets[i];
            assert.equal(bar.label.text, barTexts[i], `bar ${i} label`);
            assert.equal(bar.label.x, ref.x);
            assert.equal(bar.label.y, ref.y);
            assert.equal(bar.label.width, ref.width);
            assert.equal(bar.label.height, ref.height);
            assert.deepEqual(bar.bg, { x: 0, y: ref.y + 19, width: 59, height: 10 });
            assert.equal(bar.fill.x, 0);
            assert.equal(bar.fill.y, ref.y + 20);
            assert.equal(bar.fill.height, 8);
            assert.equal(bar.fill.width, w.bars[bar.key].fill);
            assert.equal(bar.overlay.image, 'GUINBar.png');
            assert.deepEqual({ x: bar.overlay.x, y: bar.overlay.y, width: bar.overlay.width, height: bar.overlay.height },
                { x: 0, y: ref.y + 19, width: 59, height: 10 });
            assert.match(bar.arrow.image, /^GUINBarArrow(Green|Red)\.png$/);
            assert.deepEqual({ x: bar.arrow.x, y: bar.arrow.y, width: bar.arrow.width, height: bar.arrow.height },
                { x: 0, y: ref.y + 19, width: 59, height: 10 });
            assert.equal(bar.arrow.alpha, 1, `bar ${bar.key} initial arrow visible`);
            assert.ok(bar.arrow.state === 'green' || bar.arrow.state === 'red');
        }

        // Map label (grpLabels) and player sprite screen positions against map2.
        const refLabel = refText('盖吉斯人体冷冻机构');
        assert.equal(w.labels.length, 1);
        assert.deepEqual(w.labels[0], { key: '20,164', label: '盖吉斯人体冷冻机构' });
        assert.equal(w.labelWidgets.length, 1);
        assert.equal(w.labelWidgets[0].text, '盖吉斯人体冷冻机构');
        assert.equal(w.labelWidgets[0].screenX, refLabel.screen[4]);
        assert.equal(w.labelWidgets[0].screenY, refLabel.screen[5]);
        assert.equal(w.labelWidgets[0].width, refLabel.width);
        assert.equal(w.labelWidgets[0].height, refLabel.height);
        const refPlayer = refImage('Person.png');
        assert.equal(w.player.spriteScreenX, refPlayer.screen[4]);
        assert.ok(Math.abs(w.player.spriteScreenY - refPlayer.screen[5]) <= 1,
            `player sprite y ${w.player.spriteScreenY} vs ${refPlayer.screen[5]}`);
        assert.equal(w.player.spriteWidth, refPlayer.width);
        assert.equal(w.player.spriteHeight, refPlayer.height);

        // Weather icon (x2_SkyCloud.png) and message window frame.
        const refCloud = refImage('x2_SkyCloud.png');
        const cloud = w.sky.find((s) => s.name === 'SkyCloud');
        assert.ok(cloud);
        assert.equal(cloud.visible, true);
        assert.equal(cloud.image, 'x2_SkyCloud.png');
        assertElementBox({ ...cloud, width: cloud.width, height: cloud.height }, refCloud, 'weather cloud');
        assert.equal(w.sky.filter((s) => s.visible).length, 1, 'only current sky sprite visible');
        const refFrame = refImage('GUIMessageFrameBig_1360x768.png');
        assert.equal(w.messageWindow.frameImage, 'GUIMessageFrameBig_1360x768.png');
        assert.equal(w.messageWindow.sourceHeight, refFrame.height);
        assert.equal(w.messageWindow.x, Math.round(refFrame.screen[4]));
        assert.equal(w.messageWindow.y, Math.round(refFrame.screen[5]));
        assert.equal(w.messageWindow.width, refFrame.width);
        assert.equal(w.messageWindow.height, 143);
        assert.equal(w.messageWindow.collapsed, true);
        assert.equal(w.messageWindow.lastTextBottom, w.messageWindow.height, 'messages bottom-aligned in collapsed window');

        // Attack panel widgets.
        const refBlank = refImage('GUIBlankBlock.png');
        const refModeFrame = refImage('AModeFrame_1360x768.png');
        const refPunch = refImage('x2_AModePunch.png');
        const refAttackText = refText('= 拳头');
        assert.deepEqual({ image: w.attackPanel.blank.image, x: w.attackPanel.blank.x, y: w.attackPanel.blank.y,
            width: w.attackPanel.blank.width, height: w.attackPanel.blank.height },
            { image: 'GUIBlankBlock.png', x: refBlank.screen[4], y: refBlank.screen[5],
                width: refBlank.width, height: refBlank.height });
        assert.deepEqual({ image: w.attackPanel.frame.image, x: w.attackPanel.frame.x, y: w.attackPanel.frame.y,
            width: w.attackPanel.frame.width, height: w.attackPanel.frame.height },
            { image: 'AModeFrame_1360x768.png', x: refModeFrame.screen[4], y: refModeFrame.screen[5],
                width: refModeFrame.width, height: refModeFrame.height });
        assert.deepEqual({ image: w.attackPanel.icon.image, x: w.attackPanel.icon.x, y: w.attackPanel.icon.y,
            width: w.attackPanel.icon.width, height: w.attackPanel.icon.height },
            { image: 'x2_AModePunch.png', x: refPunch.screen[4], y: refPunch.screen[5],
                width: refPunch.width, height: refPunch.height });
        assert.deepEqual({ text: w.attackPanel.text.text, x: w.attackPanel.text.x, y: w.attackPanel.text.y,
            width: w.attackPanel.text.width, height: w.attackPanel.text.height },
            { text: '= 拳头', x: refAttackText.screen[4], y: refAttackText.screen[5],
                width: refAttackText.width, height: refAttackText.height });
        assert.equal(w.attackPanel.charges.visible, false);

        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('Stage 79 map icons match FlxHexmap: value-based ground icons, search, scent tracks and camp marker', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.waitForTimeout(100);
        let w = (await state(page)).world;
        const currentKey = `${w.player.hex.x},${w.player.hex.y}`;
        const visible = new Map(w.visible.map((t) => [`${t.col},${t.row}`, t]));
        const currentTile = w.visible.find((t) => `${t.col},${t.row}` === currentKey);
        const searchTile = w.visible.find((t) => w.tileScavenge[`${t.col},${t.row}`]?.siteUids.length > 0);
        assert.ok(currentTile && searchTile, 'visible current tile and a site-pool tile exist');
        const searchKey = `${searchTile.col},${searchTile.row}`;
        assert.ok(w.tileScavenge[searchKey].siteUids.length > 0);
        assert.equal((w.tileScavenge[currentKey]?.siteUids.length ?? 0) > 0, false, 'current cryo tile has no site tokens');

        const iconFor = (world, kind, col, row) =>
            world.tileIcons.find((i) => i.kind === kind && i.col === col && i.row === row);

        // Search icon at tile.x+15, tile.y+43 for tiles with m_vScavengeItems; absent without site items.
        let search = iconFor(w, 'search', searchTile.col, searchTile.row);
        assert.ok(search);
        assert.deepEqual({ image: search.image, x: search.x, y: search.y, width: search.width, height: search.height },
            { image: 'IcoSearch.png', x: searchTile.x + 15, y: searchTile.y + 43, width: 20, height: 20 });
        assert.equal(iconFor(w, 'search', currentTile.col, currentTile.row), undefined);

        // Ground icons require GetTotalValue() > 0: zero-value item alone has no icon.
        const zeroUid = await page.evaluate((key) => window.__neoPort.debugSpawnGroundItem('13.0', 1, key), currentKey);
        assert.equal(zeroUid.placed.length, 1);
        w = (await state(page)).world;
        assert.equal(iconFor(w, 'items', currentTile.col, currentTile.row), undefined, 'zero-value ground item has no icon');

        // Value item on visited current tile -> IcoOldItems at x+15, y+22; zero item still in total.
        const oldItem = await page.evaluate((key) => window.__neoPort.debugSpawnGroundItem('86.1', 1, key), currentKey);
        assert.equal(oldItem.placed.length, 1);
        w = (await state(page)).world;
        const oldIcon = iconFor(w, 'items', currentTile.col, currentTile.row);
        assert.ok(oldIcon);
        assert.deepEqual({ image: oldIcon.image, x: oldIcon.x, y: oldIcon.y, width: oldIcon.width, height: oldIcon.height },
            { image: 'IcoOldItems.png', x: currentTile.x + 15, y: currentTile.y + 22, width: 20, height: 20 });

        // Unvisited neighbor with value item -> IcoNewItems; zero-value-only neighbor -> none.
        const neighbor = w.ring1.find((t) => t.visited === false && t.passable && t.explored === 0 &&
            `${t.col},${t.row}` !== currentKey && `${t.col},${t.row}` !== searchKey &&
            t.ground.length === 0);
        assert.ok(neighbor, 'unvisited empty neighbor exists');
        const neighborKey = `${neighbor.col},${neighbor.row}`;
        const zeroOnly = w.ring1.find((t) => t.visited === false && t.passable && t.explored === 0 &&
            `${t.col},${t.row}` !== neighborKey &&
            `${t.col},${t.row}` !== currentKey && `${t.col},${t.row}` !== searchKey &&
            t.ground.length === 0);
        assert.ok(zeroOnly, 'second unvisited empty neighbor exists');
        const zeroOnlyKey = `${zeroOnly.col},${zeroOnly.row}`;
        await page.evaluate((key) => window.__neoPort.debugSpawnGroundItem('13.0', 1, key), zeroOnlyKey);
        const newItem = await page.evaluate((key) => window.__neoPort.debugSpawnGroundItem('86.1', 1, key), neighborKey);
        assert.equal(newItem.placed.length, 1);
        w = (await state(page)).world;
        assert.equal(iconFor(w, 'items', zeroOnly.col, zeroOnly.row), undefined);
        const newIcon = iconFor(w, 'items', neighbor.col, neighbor.row);
        assert.ok(newIcon);
        assert.deepEqual({ image: newIcon.image, x: newIcon.x, y: newIcon.y, width: newIcon.width, height: newIcon.height },
            { image: 'IcoNewItems.png', x: neighbor.x + 15, y: neighbor.y + 22, width: 20, height: 20 });

        // Ground item + search icon coexist at y+22 and y+43 on a site tile; removing the ground item removes only its icon.
        const searchGround = await page.evaluate((key) => window.__neoPort.debugSpawnGroundItem('86.1', 1, key), searchKey);
        w = (await state(page)).world;
        assert.ok(iconFor(w, 'items', searchTile.col, searchTile.row));
        search = iconFor(w, 'search', searchTile.col, searchTile.row);
        assert.ok(search);
        assert.equal(iconFor(w, 'items', searchTile.col, searchTile.row).y, searchTile.y + 22);
        assert.equal(search.y, searchTile.y + 43);
        const consumed = await page.evaluate((uid) => window.__neoPort.debugConsumeInstance(uid), searchGround.uids[0]);
        assert.equal(consumed.ok, true);
        w = (await state(page)).world;
        assert.equal(iconFor(w, 'items', searchTile.col, searchTile.row), undefined);
        assert.ok(iconFor(w, 'search', searchTile.col, searchTile.row), 'search icon remains');

        // Tracks: condition 51 lowers tracking threshold to 0, so all 5 IcoTracks01..05 indices are observable.
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(51));
        w = (await state(page)).world;
        assert.equal(w.player.trackingThreshold, 0);
        const trackTile = neighbor;
        for (const [scent, image] of [[0.4, 'IcoTracks01.png'], [1.4, 'IcoTracks02.png'], [2.4, 'IcoTracks03.png'],
            [3.4, 'IcoTracks04.png'], [9, 'IcoTracks05.png']]) {
            await page.evaluate(([x, y, s]) => window.__neoPort.debugCreatureScent(x, y, s, 'player'),
                [trackTile.col, trackTile.row, scent]);
            w = (await state(page)).world;
            const tracks = iconFor(w, 'tracks', trackTile.col, trackTile.row);
            assert.ok(tracks, `tracks icon at scent ${scent}`);
            assert.deepEqual({ image: tracks.image, x: tracks.x, y: tracks.y, width: tracks.width, height: tracks.height },
                { image, x: trackTile.x + 65, y: trackTile.y + 22, width: 20, height: 20 });
        }
        await page.evaluate(([x, y]) => window.__neoPort.debugCreatureScent(x, y, 0, null), [trackTile.col, trackTile.row]);
        w = (await state(page)).world;
        assert.equal(iconFor(w, 'tracks', trackTile.col, trackTile.row), undefined);

        // Camp marker: right click toggles IcoCamp at x+70, y+33.
        await page.mouse.click(trackTile.screenX + 50, trackTile.screenY + 38, { button: 'right' });
        await page.waitForTimeout(80);
        w = (await state(page)).world;
        const camp = iconFor(w, 'camp', trackTile.col, trackTile.row);
        assert.ok(camp, 'camp icon after right click');
        assert.deepEqual({ image: camp.image, x: camp.x, y: camp.y, width: camp.width, height: camp.height },
            { image: 'IcoCamp.png', x: trackTile.x + 70, y: trackTile.y + 33, width: 20, height: 20 });
        await page.mouse.click(trackTile.screenX + 50, trackTile.screenY + 38, { button: 'right' });
        await page.waitForTimeout(80);
        w = (await state(page)).world;
        assert.equal(iconFor(w, 'camp', trackTile.col, trackTile.row), undefined);

        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('Stage 79 hover info: weather clock/temperature, player popup and AI spy popup match original PlayState order', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.waitForTimeout(100);
        let w = (await state(page)).world;
        assert.ok(w.weather);

        // Weather tooltip: popup + period; condition 572 adds HH:MM + month/day; condition 836 adds outside temp.
        await page.mouse.move(1290, 20);
        await page.waitForTimeout(80);
        let st = await state(page);
        assert.equal(st.world.tooltip.visible, true);
        assert.equal(st.world.tooltip.text, `${w.weather.popup}\n${w.timeLabel}`);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(572));
        await page.mouse.move(1291, 21);
        await page.waitForTimeout(80);
        st = await state(page);
        const date = st.world.date;
        const expectedClock = `${String(date.hour).padStart(2, '0')}:00\n${MONTHS[date.month - 1]} ${date.day}`;
        assert.equal(st.world.tooltip.text, `${w.weather.popup}\n${expectedClock}`);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(836));
        await page.mouse.move(1292, 22);
        await page.waitForTimeout(80);
        st = await state(page);
        assert.equal(st.world.tooltip.text,
            `${w.weather.popup}\n${expectedClock}\n室外温度: ${w.weather.fTemp.toFixed(2)}F`);

        // Player popup: name, status (displayOther conditions), weapon, stealth flag.
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(137));
        w = (await state(page)).world;
        await page.mouse.move(w.player.spriteScreenX + 50, w.player.spriteScreenY + 38);
        await page.waitForTimeout(80);
        st = await state(page);
        assert.equal(st.world.tooltip.visible, true);
        const playerTip = st.world.tooltip.text;
        assert.ok(playerTip.startsWith('你\n当前状态:  '), playerTip);
        assert.ok(playerTip.includes('\n位于掩体中\n'), playerTip);
        assert.ok(playerTip.includes(`\n当前武器: ${w.player.attackMode.name}\n`), playerTip);
        assert.ok(playerTip.endsWith('\n潜行： false'), playerTip);
        await clickButton(page, 'hide');
        w = (await state(page)).world;
        assert.ok(w.state.activeConditionIds.includes(120) || w.state.activeConditionIds.includes(121));
        await page.mouse.move(w.player.spriteScreenX + 51, w.player.spriteScreenY + 39);
        await page.waitForTimeout(80);
        st = await state(page);
        assert.equal(st.world.tooltip.text.split('\n').at(-1), '潜行： true');

        // AI popup before spy: name only. Spy click marks m_bSpied and costs 1 AP.
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        const spawn = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(1, 20, 161, []));
        assert.ok(spawn);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 137], asleep: false }), spawn.id);
        w = (await state(page)).world;
        let creature = w.creatures.find((c) => c.id === spawn.id);
        assert.ok(creature);
        assert.equal(creature.visible, true, 'spawned AI sprite visible for hover/click');
        const aiCenter = { x: creature.screenX + creature.spriteWidth / 2, y: creature.screenY + creature.spriteHeight / 2 };
        await page.mouse.move(aiCenter.x, aiCenter.y);
        await page.waitForTimeout(80);
        st = await state(page);
        assert.equal(st.world.tooltip.text, '狗人', 'unspied AI popup only shows name');
        assert.equal(creature.spied, false);

        const apBefore = w.player.ap.left;
        await clickButton(page, 'spy');
        w = (await state(page)).world;
        assert.equal(w.player.spyMode, true);
        assert.equal(w.buttons.spy.on, true);
        await page.mouse.click(aiCenter.x, aiCenter.y);
        await page.waitForTimeout(100);
        st = await state(page);
        w = st.world;
        creature = w.creatures.find((c) => c.id === spawn.id);
        assert.equal(w.player.spyMode, false);
        assert.equal(w.buttons.spy.on, false);
        assert.equal(w.player.ap.left, apBefore - 1);
        assert.equal(creature.spied, true);
        assert.equal(w.messages.at(-1).text, '玩家侦测 狗人.');
        assert.equal(w.blocked, null, 'spying an AI does not create an unresolved block');

        await page.mouse.move(aiCenter.x + 1, aiCenter.y + 1);
        await page.waitForTimeout(80);
        st = await state(page);
        const expectedAiTip = [
            '狗人',
            '当前状态:  位于掩体中',
            '当前武器: 爪子',
            `Activity: ${creature.activity}`,
            `Sees Player: ${creature.seesPlayer ? 'Yes' : 'Not yet'}`,
        ].join('\n');
        assert.equal(st.world.tooltip.text, expectedAiTip);

        // AI private name (condition 504) uses strName instead of strNamePublic.
        const second = await page.evaluate(() => window.__neoPort.debugCreatureSpawn(2, 20, 162, []));
        assert.ok(second);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25, 504], asleep: false }), second.id);
        w = (await state(page)).world;
        const secondC = w.creatures.find((c) => c.id === second.id);
        assert.ok(secondC);
        if (secondC.visible) {
            await page.mouse.move(secondC.screenX + secondC.spriteWidth / 2, secondC.screenY + secondC.spriteHeight / 2);
            await page.waitForTimeout(80);
            st = await state(page);
            assert.equal(st.world.tooltip.text, '掠夺者');
        }

        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});

test('Stage 79 message window scrolling, expand/collapse/font reset and dynamic grpLabels sync without consuming RNG', async () => {
    const { context, page, pageErrors } = await newPage(env);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.waitForTimeout(100);
        let w = (await state(page)).world;
        const startCalls = await page.evaluate(() => window.__seedCalls);

        // Real HUD actions append messages until the collapsed 143px window overflows.
        await clickButton(page, 'hide');
        await clickButton(page, 'hide');
        await clickButton(page, 'hideTracks');
        await clickButton(page, 'spy');
        w = (await state(page)).world;
        await page.mouse.click(w.player.screenX + 50, w.player.screenY + 38);
        await page.waitForTimeout(80);
        await clickButton(page, 'run');
        w = (await state(page)).world;
        assert.ok(w.messages.length >= 8, `messages ${w.messages.length}`);
        assert.equal(w.messageWindow.collapsed, true);
        assert.equal(w.messageWindow.scrollOffset, 0);
        assert.equal(w.messageWindow.textCount, Math.min(22, w.messages.length));
        const before = { ...w.messageWindow };
        assert.ok(before.firstTextY < 0, `collapsed overflow firstTextY ${before.firstTextY}`);
        assert.equal(before.lastTextBottom, before.height);
        assert.ok(before.visibleTextCount < before.textCount);

        // Wheel up scrolls GUIMessageWindow.ScrollUp by the first text height until top; extra wheel is a no-op.
        await page.mouse.move(500, 700);
        let previousOffset = 0;
        for (let i = 0; i < 22 && (await state(page)).world.messageWindow.firstTextY < 0; i++) {
            await page.mouse.wheel(0, -120);
            await page.waitForTimeout(40);
            w = (await state(page)).world;
            assert.ok(w.messageWindow.scrollOffset > previousOffset, 'ScrollUp increases offset');
            previousOffset = w.messageWindow.scrollOffset;
        }
        w = (await state(page)).world;
        assert.ok(w.messageWindow.scrollOffset > 0);
        assert.ok(w.messageWindow.firstTextY >= 0, 'first message fully visible after ScrollUp loop');
        assert.ok(w.messageWindow.lastTextBottom > before.height);
        const up = { ...w.messageWindow };
        await page.mouse.wheel(0, -120);
        await page.waitForTimeout(40);
        w = (await state(page)).world;
        assert.equal(w.messageWindow.scrollOffset, up.scrollOffset, 'ScrollUp at first.y >= 0 is a no-op');

        // Wheel down scrolls by the last text height until the last bottom is at the window bottom (+4 tolerance).
        let guard = 0;
        while ((await state(page)).world.messageWindow.lastTextBottom > before.height + 4 && guard++ < 22) {
            await page.mouse.wheel(0, 120);
            await page.waitForTimeout(40);
        }
        w = (await state(page)).world;
        assert.ok(w.messageWindow.lastTextBottom <= before.height + 4, 'ScrollDown stops at bottom condition');
        assert.ok(w.messageWindow.scrollOffset < up.scrollOffset);
        const atBottom = { ...w.messageWindow };
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(40);
        w = (await state(page)).world;
        assert.equal(w.messageWindow.scrollOffset, atBottom.scrollOffset, 'ScrollDown at bottom is a no-op');

        // Expand resets to bottom in the 343px window; collapse resets back to 143px.
        if (w.messageWindow.scrollOffset === 0) {
            await page.mouse.wheel(0, -120);
            await page.waitForTimeout(40);
            w = (await state(page)).world;
        }
        assert.notEqual(w.messageWindow.scrollOffset, 0, 'window is scrolled before expand');
        const expand = w.buttons.msgExpand;
        await page.mouse.click(expand.x + expand.width / 2, expand.y + expand.height / 2);
        await page.waitForTimeout(80);
        w = (await state(page)).world;
        assert.equal(w.messageWindow.collapsed, false);
        assert.equal(w.messageWindow.y, 425);
        assert.equal(w.messageWindow.height, 343);
        assert.equal(w.messageWindow.scrollOffset, 0);
        assert.equal(w.messageWindow.lastTextBottom, 343);
        const collapse = w.buttons.msgCollapse;
        await page.mouse.click(collapse.x + collapse.width / 2, collapse.y + collapse.height / 2);
        await page.waitForTimeout(80);
        w = (await state(page)).world;
        assert.equal(w.messageWindow.collapsed, true);
        assert.equal(w.messageWindow.y, 625);
        assert.equal(w.messageWindow.height, 143);
        assert.equal(w.messageWindow.scrollOffset, 0);

        // Font toggle resets layout/scroll; collapsed window still bottom-aligns.
        const font = w.buttons.msgFont;
        await page.mouse.click(font.x + font.width / 2, font.y + font.height / 2);
        await page.waitForTimeout(80);
        w = (await state(page)).world;
        assert.equal(w.messageWindow.fontBig, false);
        assert.equal(w.messageWindow.scrollOffset, 0);
        assert.equal(w.messageWindow.lastTextBottom, 143);
        await page.mouse.click(font.x + font.width / 2, font.y + font.height / 2);
        await page.waitForTimeout(80);
        w = (await state(page)).world;
        assert.equal(w.messageWindow.fontBig, true);
        assert.equal(w.messageWindow.scrollOffset, 0);

        // No HUD/wheel/message operation consumes the gameplay RNG stream.
        assert.equal(await page.evaluate(() => window.__seedCalls), startCalls);

        // Dynamic grpLabels: load a real save with changed/new mapLabels, then restore the original save.
        const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
        assert.equal(saved.record.status, 'committed');
        const raw = saved.save.raw;
        const parsed = JSON.parse(raw);
        assert.deepEqual(parsed.objSG.snapshot.mapLabels, [['20,164', '盖吉斯人体冷冻机构']]);
        parsed.objSG.snapshot.mapLabels = [['20,164', '测试标签'], ['20,161', '新标签']];
        parsed.objSG.snapshot.revealedHexes = [...new Set([...parsed.objSG.snapshot.revealedHexes, '20,161'])];
        const loaded = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(parsed));
        assert.equal(loaded.record.status, 'committed', loaded.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(w.labels, [{ key: '20,164', label: '测试标签' }, { key: '20,161', label: '新标签' }]);
        assert.equal(w.labelWidgets.length, 2);
        const tile164 = w.visible.find((t) => t.col === 20 && t.row === 164) ?? w.ring1.find((t) => t.col === 20 && t.row === 164);
        const tile161 = w.visible.find((t) => t.col === 20 && t.row === 161) ?? w.ring1.find((t) => t.col === 20 && t.row === 161);
        const label164 = w.labelWidgets.find((l) => l.key === '20,164');
        const label161 = w.labelWidgets.find((l) => l.key === '20,161');
        assert.equal(label164.text, '测试标签');
        assert.equal(label164.x, tile164.x);
        assert.equal(label164.y, tile164.y + 35);
        assert.equal(label164.screenX, tile164.x - w.camera.scrollX);
        assert.equal(label164.screenY, tile164.y + 35 - w.camera.scrollY);
        assert.equal(label161.text, '新标签');
        assert.equal(label161.x, tile161.x);
        assert.equal(label161.y, tile161.y + 35);

        const restored = await page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), raw);
        assert.equal(restored.record.status, 'committed', restored.record.reason);
        w = (await state(page)).world;
        assert.deepEqual(w.labels, [{ key: '20,164', label: '盖吉斯人体冷冻机构' }]);
        assert.equal(w.labelWidgets.length, 1);
        assert.equal(w.labelWidgets[0].key, '20,164');
        assert.equal(w.labelWidgets[0].text, '盖吉斯人体冷冻机构');
        assert.equal(await page.evaluate(() => window.__seedCalls), startCalls);

        assert.deepEqual(pageErrors, []);
    } finally {
        await context.close();
    }
});
