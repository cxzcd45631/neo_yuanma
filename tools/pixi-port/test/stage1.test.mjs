import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { clickButton, launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => {
    env = await launch();
});
after(async () => {
    await env.close();
});

const TABLE_ORDER = [
    'gamevars', 'chargeprofiles', 'containertypes', 'itemtypes', 'treasuretable',
    'attackmodes', 'hextypes', 'conditions', 'factions', 'creatures',
    'creaturesources', 'encounters', 'headlines', 'datafiles', 'camptypes',
    'battlemoves', 'maps', 'encountertriggers', 'itemprops', 'ingredients',
    'recipes', 'barterhexes', 'forbiddenhexes', 'dmcplaces',
];

test('loading screen is visible first, then enters the main menu with the 24-table fallback order', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.route('**/getmods.php', async (route) => {
        await new Promise((r) => setTimeout(r, 700));
        const response = await route.fetch();
        await route.fulfill({ response });
    });
    await page.goto(env.baseUrl);
    await waitPhase(page, 'loading');
    const early = await state(page);
    assert.equal(early.phase, 'loading');
    assert.equal(early.menu, null);
    assert.match(early.loading.screen.loadingText, /^加载中\.\.\.\d+%\nv1\.15 1\/6\/2017$/);
    assert.equal(early.loading.screen.loadingText, '加载中...0%\nv1.15 1/6/2017');
    assert.match(early.loading.screen.debugText, / row: 0\n打开文本编辑器并粘贴以查看所有启动日志$/);
    assert.equal(early.loading.complete, false);

    await waitPhase(page, 'menu');
    const loaded = await state(page);
    assert.equal(loaded.loading.percent, 1);
    assert.equal(loaded.loading.complete, true);
    assert.equal(loaded.loading.version, 'v1.15 1/6/2017');
    assert.equal(loaded.loading.tables && Object.keys(loaded.loading.tables).length, 24);
    for (const table of TABLE_ORDER) {
        assert.ok(loaded.loading.tables[table], 'table ' + table + ' loaded');
        assert.ok(loaded.loading.tables[table].rows > 0, 'table ' + table + ' has rows');
    }
    assert.equal(loaded.loading.templateItems.stepVisited, true);
    assert.equal(loaded.loading.templateItems.rulesImplemented, false);
    assert.equal('templatesUpdated' in loaded.loading, false);
    const templateLog = loaded.loading.loadLog.find((entry) => entry.step === 'UpdateTemplateItems');
    assert.equal(templateLog.outcome, 'step visited; rule rewrite not implemented');
    assert.equal(loaded.loading.images.total, 2326);
    assert.equal(loaded.loading.images.loaded, 2326);
    assert.equal(loaded.loading.images.failed, 0);

    const log = loaded.loading.debugLog;
    assert.equal(log[0], '解析mod列表.');
    assert.ok(log.some((m) => m.startsWith('加载mod数据文件...') && m.endsWith('/neogame.xml')));
    assert.ok(log.includes('找不到文件。'));
    assert.ok(log.includes('\n尝试分离数据表...'));
    const xmlLoads = log.filter((m) => m.startsWith('加载mod数据文件...') && m.includes('/data/'));
    assert.deepEqual(
        xmlLoads.map((m) => m.split('/data/')[1].replace('.xml', '')),
        TABLE_ORDER,
    );
    assert.equal(log[log.length - 1], '数据加载完毕。');
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('loading stalls with the original error message when getmods.php is missing', async () => {
    const { context, page } = await newPage(env);
    await page.route('**/getmods.php', (route) => route.abort());
    await page.goto(env.baseUrl);
    await waitPhase(page, 'loading');
    await page.waitForFunction(
        () => window.__neoPort.getState().loading.debugTail === '找不到文件。',
        null,
        { timeout: 10000 },
    );
    await page.waitForTimeout(500);
    const stalled = await state(page);
    assert.equal(stalled.phase, 'loading');
    assert.equal(stalled.menu, null);
    assert.equal(stalled.loading.complete, false);
    assert.equal(stalled.loading.percent, 0);
    assert.ok(stalled.loading.debugLog.some((m) => m.includes('getmods.php')));
    assert.equal(stalled.loading.debugTail, '找不到文件。');
    assert.match(stalled.loading.screen.loadingText, /^加载中\.\.\.0%/);
    assert.equal(stalled.loading.screen.debugText.split('\n')[0], '找不到文件。 row: 0');
    await context.close();
});

test('loading stalls when a base data XML is missing (data/gamevars.xml)', async () => {
    const { context, page } = await newPage(env);
    await page.route('**/data/gamevars.xml', (route) => route.abort());
    await page.goto(env.baseUrl);
    await waitPhase(page, 'loading');
    await page.waitForFunction(
        () => document.querySelector('canvas').dataset.debugTail === '找不到文件。',
        null,
        { timeout: 10000 },
    );
    await page.waitForTimeout(400);
    const stalled = await state(page);
    assert.equal(stalled.phase, 'loading');
    assert.equal(stalled.menu, null);
    assert.equal(stalled.loading.complete, false);
    assert.ok(stalled.loading.percent < 1);
    assert.ok(stalled.loading.debugLog.some((m) => m.includes('/data/gamevars.xml')));
    assert.equal(stalled.loading.debugTail, '找不到文件。');
    assert.ok(
        stalled.loading.loadLog.some(
            (entry) => entry.url && entry.url.includes('/data/gamevars.xml') && entry.outcome.includes('stalled'),
        ),
    );
    await context.close();
});

test('a missing image is recorded but does not stop loading (StoreImages(null) semantics)', async () => {
    const { context, page } = await newPage(env);
    await page.route('**/img/AMode308.png', (route) => route.abort());
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const loaded = await state(page);
    assert.equal(loaded.loading.complete, true);
    assert.equal(loaded.loading.images.total, 2326);
    assert.equal(loaded.loading.images.loaded, 2326);
    assert.equal(loaded.loading.images.failed, 1);
    assert.deepEqual(loaded.loading.images.failedNames, ['AMode308.png']);
    assert.equal(loaded.menu.mode, 'normal');
    await context.close();
});

test('main menu visible content and positions match GUIValues / the reference menu capture', async () => {
    const { context, page } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    const current = await state(page);
    const menu = current.menu;
    assert.equal(menu.mode, 'normal');
    assert.equal(menu.lastMessage, '测试保存游戏:成功!');
    assert.deepEqual(menu.saveTest, { ok: true, warningVisible: false });
    assert.equal(menu.version, 'v1.15 1/6/2017');
    assert.equal(menu.copyright, 'Copyright 2014  Blue Bottle Games. All Rights Reserved.');

    const visibleButtons = menu.buttons.filter((b) => b.visible);
    assert.deepEqual(
        visibleButtons.map((b) => b.key).sort(),
        ['bbg', 'credits', 'exit', 'greenlight', 'instr', 'load', 'mute', 'options', 'play', 'zomboid'],
    );
    const byKey = Object.fromEntries(menu.buttons.map((b) => [b.key, b]));
    assert.deepEqual(
        { x: byKey.play.x, y: byKey.play.y, image: byKey.play.image },
        { x: 627, y: 146, image: 'x2_btn_play_off.png' },
    );
    assert.deepEqual(
        { x: byKey.load.x, y: byKey.load.y, image: byKey.load.image },
        { x: 627, y: 16, image: 'x2_btn_load_off.png' },
    );
    assert.deepEqual(
        { x: byKey.exit.x, y: byKey.exit.y, image: byKey.exit.image },
        { x: 627, y: 250, image: 'x2_btn_esc_exit.png' },
    );

    const texts = Object.fromEntries(menu.texts.map((t) => [t.key, t]));
    assert.equal(texts.m_txtVersion.text, 'v1.15 1/6/2017');
    assert.equal(texts.m_txtVersion.visible, true);
    assert.equal(texts.m_txtVersion.color, 11846087);
    assert.equal(texts.m_txtVersion.align, 'right');
    assert.equal(texts.m_txtVersion.size, 32);
    assert.equal(texts.m_txtCopyright.text, 'Copyright 2014  Blue Bottle Games. All Rights Reserved.');
    assert.equal(texts.m_txtCopyright.visible, true);
    assert.equal(texts.m_txtCopyright.align, 'left');
    assert.equal(texts.m_txtLoadingGame.visible, true);

    // Compare every visible image (background layers, logo, flags, buttons) with
    // the read-only replay capture produced from the original SWF.
    const referencePath = resolve(import.meta.dirname, '../../layout/samples-fixed/menu2.json');
    if (existsSync(referencePath)) {
        const reference = JSON.parse(readFileSync(referencePath, 'utf8'));
        const actualImages = [
            ...menu.images.map((i) => ({ key: i.key, x: i.x, y: i.y, width: i.width, height: i.height })),
            ...visibleButtons.map((b) => ({ key: b.image, x: b.x, y: b.y, width: b.width, height: b.height })),
        ];
        const refImages = reference.elements.filter((e) => e.alpha > 0 && e.image);
        assert.equal(actualImages.length, refImages.length);
        for (const ref of refImages) {
            const isBg = ref.image.startsWith('titleScroll');
            const match = actualImages.find(
                (a) =>
                    a.key === ref.image &&
                    Math.abs(a.x - ref.x) < 0.6 &&
                    Math.abs(a.y - ref.y) < 0.6 &&
                    a.width === ref.width &&
                    a.height === ref.height,
            );
            if (!isBg) {
                assert.ok(match, `visible image differs from reference: ${ref.image} @ ${ref.x},${ref.y} ${ref.width}x${ref.height}`);
            } else {
                assert.ok(
                    actualImages.some(
                        (a) =>
                            a.key === ref.image &&
                            Math.abs(a.y - ref.y) < 0.6 &&
                            a.width === ref.width &&
                            a.height === ref.height,
                    ),
                    `background layer differs: ${ref.image} y=${ref.y}`,
                );
            }
        }
        for (const ref of reference.elements.filter((e) => e.alpha > 0 && e.text)) {
            const match = menu.texts.find(
                (t) => t.text === ref.text.value && Math.abs(t.x - ref.x) < 0.6 && Math.abs(t.y - ref.y) < 0.6,
            );
            assert.ok(match, 'visible text differs from reference: ' + ref.text.value.slice(0, 30));
        }
    }

    // Canvas actually painted (not just scene graph state).
    const dataUrlLength = await page.evaluate(() => document.getElementById('game').toDataURL().length);
    assert.ok(dataUrlLength > 20000, 'menu canvas should contain rendered pixels');
    await context.close();
});

test('menu interactions: hover, unimplemented entries, panels, options and preference persistence', async () => {
    const { context, page, pageErrors } = await newPage(env);
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');

    // Hover changes the button bitmap to the over/on image; leaving restores off.
    let current = await state(page);
    const play = current.menu.buttons.find((b) => b.key === 'play' && b.visible);
    await page.mouse.move(play.x + play.width / 2, play.y + play.height / 2);
    await page.waitForTimeout(30);
    current = await state(page);
    assert.equal(current.menu.buttons.find((b) => b.key === 'play').status, 'hover');
    assert.equal(current.menu.buttons.find((b) => b.key === 'play').image, 'x2_btn_play_on.png');
    await page.mouse.move(5, 760);
    await page.waitForTimeout(30);
    current = await state(page);
    assert.equal(current.menu.buttons.find((b) => b.key === 'play').status, 'normal');
    assert.equal(current.menu.buttons.find((b) => b.key === 'play').image, 'x2_btn_play_off.png');

    // Unimplemented entries show an explicit message instead of pretending to work.
    for (const [key, expected] of [
        ['load', '未实现：读取存档'],
        ['exit', '未实现：退出游戏'],
        ['bbg', '未实现：外部链接'],
        ['zomboid', '未实现：外部链接'],
        ['greenlight', '未实现：外部链接'],
    ]) {
        await clickButton(page, key);
        current = await state(page);
        assert.equal(current.menu.mode, 'normal');
        assert.ok(current.menu.lastMessage.startsWith(expected), key + ': ' + current.menu.lastMessage);
        const spriteText = current.menu.texts.find((t) => t.key === 'm_txtLoadingGame');
        assert.equal(spriteText.text, current.menu.lastMessage);
        assert.ok(spriteText.alpha > 0.9);
        const button = current.menu.buttons.find((b) => b.key === key);
        assert.equal(button.on, false, key + ' resets its on state when unimplemented');
    }
    assert.ok(current.menu.unimplemented.length >= 5);

    // Options panel.
    await clickButton(page, 'options');
    current = await state(page);
    assert.equal(current.menu.mode, 'options');
    assert.equal(current.menu.buttons.find((b) => b.key === 'play').visible, false);
    const visibleOptions = current.menu.buttons.filter((b) => b.visible).map((b) => b.key).sort();
    assert.deepEqual(visibleOptions, [
        'auto', 'autosave', 'filter', 'fpsDn', 'fpsUp', 'fullscreen', 'mainOptions', 'masterDn', 'masterUp',
        'musicDn', 'musicUp', 'muteOptions', 'r1024', 'r1360', 'r800', 'reset', 'soundDn', 'soundUp', 'stretch',
    ]);
    let optText = Object.fromEntries(current.menu.texts.filter((t) => t.visible).map((t) => [t.key, t.text]));
    assert.equal(optText.m_txtMasterVolName, '游戏音量');
    assert.equal(optText.m_txtMusicVolName, '音乐音量');
    assert.equal(optText.m_txtSoundVolName, '音效音量');
    assert.equal(optText.m_txtFPSName, '锁定 FPS');
    assert.deepEqual(
        [optText.m_txtMasterVolValue, optText.m_txtMusicVolValue, optText.m_txtSoundVolValue, optText.m_txtFPSValue],
        ['100%', '100%', '100%', '60'],
    );

    await clickButton(page, 'musicDn');
    current = await state(page);
    assert.equal(current.menu.prefs.musicVolume, 0.9);
    optText = Object.fromEntries(current.menu.texts.filter((t) => t.visible).map((t) => [t.key, t.text]));
    assert.equal(optText.m_txtMusicVolValue, '90%');
    assert.equal(current.menu.buttons.find((b) => b.key === 'musicDn').on, false);
    await clickButton(page, 'musicUp');
    current = await state(page);
    assert.equal(current.menu.prefs.musicVolume, 1);

    await clickButton(page, 'masterDn');
    current = await state(page);
    assert.equal(current.menu.prefs.masterVolume, 0.4);
    optText = Object.fromEntries(current.menu.texts.filter((t) => t.visible).map((t) => [t.key, t.text]));
    assert.equal(optText.m_txtMasterVolValue, '40%');

    await clickButton(page, 'muteOptions');
    current = await state(page);
    assert.equal(current.menu.prefs.mute, true);
    assert.equal(current.menu.buttons.find((b) => b.key === 'muteOptions').image, 'x2_btn_mute_on.png');

    await clickButton(page, 'autosave');
    current = await state(page);
    assert.equal(current.menu.prefs.autosave, false);
    assert.equal(current.menu.buttons.find((b) => b.key === 'autosave').on, false);
    await page.mouse.move(5, 760);
    await page.waitForTimeout(30);
    current = await state(page);
    assert.equal(current.menu.buttons.find((b) => b.key === 'autosave').image, 'x2_btn_autosave_off.png');

    await clickButton(page, 'fpsDn');
    current = await state(page);
    assert.equal(current.menu.prefs.flashFramerate, 50);
    optText = Object.fromEntries(current.menu.texts.filter((t) => t.visible).map((t) => [t.key, t.text]));
    assert.equal(optText.m_txtFPSValue, '50');
    await clickButton(page, 'fpsUp');
    current = await state(page);
    assert.equal(current.menu.prefs.flashFramerate, 60);

    // Unimplemented options must say so.
    for (const key of ['auto', 'r800', 'r1024', 'r1360', 'fullscreen', 'filter', 'stretch']) {
        await clickButton(page, key);
        current = await state(page);
        assert.ok(current.menu.lastMessage.startsWith('未实现：'), key + ' -> ' + current.menu.lastMessage);
    }
    await clickButton(page, 'reset');
    current = await state(page);
    assert.ok(current.menu.lastMessage.includes('未实现'));

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('flixel')));
    assert.equal(stored.sound.mute, true);
    assert.equal(stored.sound.volmaster, 0.4);
    assert.equal(stored.sound.volmusic, 1);
    assert.equal(stored.autosave, false);
    assert.equal(stored.res.nFPS, 60);

    await clickButton(page, 'mainOptions');
    current = await state(page);
    assert.equal(current.menu.mode, 'normal');
    assert.equal(current.menu.buttons.find((b) => b.key === 'play').visible, true);

    // Instructions panel.
    await clickButton(page, 'instr');
    current = await state(page);
    assert.equal(current.menu.mode, 'instructions');
    assert.deepEqual(
        current.menu.buttons.filter((b) => b.visible).map((b) => b.key).sort(),
        ['mainInstr', 'manual', 'wiki'],
    );
    const helpImages = current.menu.images.filter((i) => i.group === 'instructions').map((i) => i.key);
    for (const img of ['x2_sprHelpCur.png', 'x2_sprHelpLClick.png', 'x2_sprHelpRClick.png', 'x2_sprHelpSpace.png', 'x2_sprHelpWASD.png']) {
        assert.ok(helpImages.includes(img), 'instructions shows ' + img);
    }
    await clickButton(page, 'wiki');
    current = await state(page);
    assert.ok(current.menu.lastMessage.startsWith('未实现：外部链接'));
    await clickButton(page, 'manual');
    current = await state(page);
    assert.ok(current.menu.lastMessage.startsWith('未实现：外部链接'));
    await clickButton(page, 'mainInstr');
    current = await state(page);
    assert.equal(current.menu.mode, 'normal');

    // Credits panel opens and any press closes it.
    await clickButton(page, 'credits');
    current = await state(page);
    assert.equal(current.menu.mode, 'credits');
    const creditText = Object.fromEntries(current.menu.texts.filter((t) => t.visible).map((t) => [t.key, t.text]));
    assert.ok(creditText.txtCreditNames.startsWith('Daniel Fedor'));
    assert.ok(creditText.txtCreditRoles.startsWith('Created By:'));
    await page.mouse.click(680, 400);
    await page.waitForTimeout(40);
    current = await state(page);
    assert.equal(current.menu.mode, 'normal');
    assert.equal(current.menu.buttons.find((b) => b.key === 'credits').on, false);

    // Mute button in the normal group toggles off and persists.
    await clickButton(page, 'mute');
    current = await state(page);
    assert.equal(current.menu.prefs.mute, false);
    assert.equal(current.menu.buttons.find((b) => b.key === 'mute').on, false);
    await page.mouse.move(5, 760);
    await page.waitForTimeout(30);
    current = await state(page);
    assert.equal(current.menu.buttons.find((b) => b.key === 'mute').image, 'x2_btn_mute_off.png');

    // Reload in the same context: prefs are read back (LoadPrefs).
    await page.reload();
    await waitPhase(page, 'menu');
    current = await state(page);
    assert.equal(current.menu.prefs.prefsLoaded, true);
    assert.equal(current.menu.prefs.autosave, false);
    assert.equal(current.menu.prefs.masterVolume, 0.4);
    assert.equal(current.menu.prefs.mute, false);
    assert.deepEqual(pageErrors, []);
    await context.close();
});

test('SaveTest failure shows the warning UI; Retry can recover after storage works', async () => {
    const { context, page, pageErrors } = await newPage(
        env,
        `(() => {
            const original = Storage.prototype.setItem;
            let fail = true;
            Storage.prototype.setItem = function (key, value) {
                if (fail && key === 'nsTest') throw new Error('quota');
                return original.call(this, key, value);
            };
            window.__allowNsTest = () => { fail = false; };
        })();`,
    );
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    let current = await state(page);
    assert.equal(current.menu.mode, 'normal');
    assert.equal(current.menu.lastMessage, '错误:无法保存。');
    assert.deepEqual(current.menu.saveTest, { ok: false, warningVisible: true });
    const visible = current.menu.buttons.filter((b) => b.visible).map((b) => b.key);
    assert.ok(visible.includes('moreinfo'));
    assert.ok(visible.includes('retry'));
    assert.ok(current.menu.images.some((i) => i.key === 'GUISaveGameWarning.png'));

    await clickButton(page, 'moreinfo');
    current = await state(page);
    assert.ok(current.menu.lastMessage.startsWith('未实现：外部链接'));

    await page.evaluate(() => window.__allowNsTest());
    await clickButton(page, 'retry');
    current = await state(page);
    assert.deepEqual(current.menu.saveTest, { ok: true, warningVisible: false });
    assert.equal(current.menu.lastMessage, '测试保存游戏:成功!');
    assert.equal(current.menu.buttons.find((b) => b.key === 'retry').visible, false);
    assert.deepEqual(pageErrors, []);
    await context.close();
});
