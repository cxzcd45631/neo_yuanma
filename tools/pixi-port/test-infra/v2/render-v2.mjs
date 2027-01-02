import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { launch, newPage, state, waitPhase } from '../../test/helpers.mjs';
import { openWorldSeeded, enterDefaultBattle } from '../../test/r3-helpers.mjs';
import {
    compareMenu, compareWorld, compareBattle, defaultRefDir, defaultRenderDir,
    gitInfo, loadReference, pngSize, projectRoot, sourceFingerprint,
} from './render-lib.mjs';

process.env.PIXI_TEST_LEGACY = '1';
process.env.PIXI_V2_REQUIRE_REAL_RENDER = '1';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const outDir = args.out ? resolve(String(args.out)) : defaultRenderDir();
const refDir = args['ref-dir'] ? resolve(String(args['ref-dir'])) : defaultRefDir;
mkdirSync(outDir, { recursive: true });
const started = performance.now();

async function pixelStats(page) {
    return page.evaluate(() => {
        const c = document.getElementById('game');
        const t = document.createElement('canvas');
        t.width = 170; t.height = 96;
        const ctx = t.getContext('2d');
        ctx.drawImage(c, 0, 0, t.width, t.height);
        const d = ctx.getImageData(0, 0, t.width, t.height).data;
        let nonBlack = 0;
        const colors = new Set();
        for (let i = 0; i < d.length; i += 4) {
            if (d[i] + d[i + 1] + d[i + 2] > 12) nonBlack++;
            colors.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4));
        }
        return {
            width: c.width, height: c.height,
            nonBlackRatio: Number((nonBlack / (t.width * t.height)).toFixed(4)),
            uniqueColors: colors.size,
            dataUrlLength: c.toDataURL().length,
        };
    });
}

async function capture(page, name, referenceName) {
    const file = resolve(outDir, `${name}.png`);
    await page.locator('#game').screenshot({ path: file });
    const stats = await pixelStats(page);
    const size = pngSize(file);
    const nonBlank = !!size && size.bytes > 1000 && stats.nonBlackRatio >= 0.05 && stats.uniqueColors >= 20 && stats.dataUrlLength > 20000;
    const ref = loadReference(refDir, referenceName);
    const checks = [
        { label: `${name}.screenshot.exists`, kind: 'screenshot', actual: existsSync(file), expected: true, ok: existsSync(file) },
        { label: `${name}.screenshot.size`, kind: 'screenshot', actual: size, expected: { width: 1360, height: 768, minBytes: 1000 }, ok: !!size && size.width === 1360 && size.height === 768 && size.bytes > 1000 },
        { label: `${name}.screenshot.nonBlank`, kind: 'screenshot', actual: { nonBlackRatio: stats.nonBlackRatio, uniqueColors: stats.uniqueColors, dataUrlLength: stats.dataUrlLength }, expected: { nonBlackRatio: '>=0.05', uniqueColors: '>=20', dataUrlLength: '>20000' }, ok: nonBlank },
        { label: `${name}.reference.exists`, kind: 'reference', actual: ref.ok, expected: true, detail: ref.ok ? ref.path : ref.error, ok: ref.ok },
    ];
    return {
        name, path: relative(projectRoot, file).replace(/\\/g, '/'), absolutePath: file,
        width: size?.width ?? stats.width, height: size?.height ?? stats.height, bytes: size?.bytes ?? null,
        nonBlackRatio: stats.nonBlackRatio, uniqueColors: stats.uniqueColors, nonBlank,
        referenceName, referenceOk: ref.ok, referenceError: ref.ok ? null : ref.error,
        checks, referenceJson: ref.ok ? ref.json : null,
    };
}

const env = await launch();
const opened = await newPage(env, { seed: 2026 });
const { page, context, pageErrors } = opened;
const unhandled = [];
const layout = {};
const shots = [];
const checks = [];
const failures = [];
let flags = null;
try {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.waitForFunction(() => {
        const c = document.getElementById('game');
        return !!c && c.width > 0 && c.toDataURL().length > 20000;
    }, { timeout: 15000 }).catch(() => {});
    flags = await page.evaluate(() => window.__PIXI_TEST_ACTIVE_FLAGS__ ?? null);
    const flagsOk = !!flags && flags.noRender === false && flags.legacyTest === true;
    checks.push({ label: 'render.flags.realRenderActive', kind: 'flags', actual: flags, expected: { noRender: false, legacyTest: true }, ok: flagsOk });
    if (!flagsOk) failures.push(checks.at(-1));

    const menuState = await state(page);
    const menuShot = await capture(page, 'menu', 'menu2.json');
    shots.push(menuShot);
    checks.push(...menuShot.checks);
    for (const c of menuShot.checks) if (!c.ok) failures.push(c);
    if (menuShot.referenceJson) {
        layout.menu = compareMenu(menuState.menu, menuShot.referenceJson);
        checks.push(...layout.menu.checks);
        failures.push(...layout.menu.failures);
    }

    const world = await openWorldSeeded(env, page, 2026);
    await page.waitForFunction(() => {
        const c = document.getElementById('game');
        return !!c && c.width > 0 && c.toDataURL().length > 20000;
    }, { timeout: 15000 }).catch(() => {});
    const worldState = await state(page);
    const worldShot = await capture(page, 'world', 'map2.json');
    shots.push(worldShot);
    checks.push(...worldShot.checks);
    for (const c of worldShot.checks) if (!c.ok) failures.push(c);
    if (worldShot.referenceJson) {
        layout.world = compareWorld(worldState.world, worldShot.referenceJson);
        checks.push(...layout.world.checks);
        failures.push(...layout.world.failures);
    }

    await enterDefaultBattle(env, page, 2026);
    await page.waitForFunction(() => window.__neoPort.getState().world?.battlePanel?.open === true, { timeout: 8000 }).catch(() => {});
    const battleState = await state(page);
    const battleShot = await capture(page, 'battle', 'battle.json');
    shots.push(battleShot);
    checks.push(...battleShot.checks);
    for (const c of battleShot.checks) if (!c.ok) failures.push(c);
    if (battleShot.referenceJson) {
        layout.battle = compareBattle(battleState.world, battleShot.referenceJson);
        checks.push(...layout.battle.checks);
        failures.push(...layout.battle.failures);
    }

    unhandled.push(...await page.evaluate(() => window.__renderUnhandled ?? []));
    if (pageErrors.length) failures.push({ label: 'pageErrors', actual: pageErrors, expected: [], ok: false });
    if (unhandled.length) failures.push({ label: 'unhandled', actual: unhandled, expected: [], ok: false });
} catch (error) {
    failures.push({ label: 'render-exception', actual: error instanceof Error ? error.stack ?? error.message : String(error), ok: false });
} finally {
    try { await context?.close(); } catch { /* ignore */ }
    try { await env.close(); } catch { /* ignore */ }
}

const report = {
    schema: 'pixi-v2-render-v1',
    generatedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - started),
    mode: 'real-render',
    realRender: true,
    legacy: true,
    refDir: relative(projectRoot, refDir).replace(/\\/g, '/'),
    outDir: relative(projectRoot, outDir).replace(/\\/g, '/'),
    git: gitInfo(),
    sourceFingerprint: sourceFingerprint(),
    environment: { node: process.version, platform: process.platform, arch: process.arch },
    testIds: ['V2-13-menu-render-layout', 'V2-13-world-render-layout', 'V2-13-battle-panel-render-layout'],
    flags,
    tolerances: {
        note: '布局与渲染检查；未做像素差异对照。动态文本/字体/背景层容差 2px，静态 HUD/菜单按钮 0.6-1px，战斗面板 2px。',
        menuStaticPx: 0.6, hudStaticPx: 1.0, dynamicTextPx: 2.0, battlePanelPx: 2.0,
    },
    shots: shots.map((s) => ({ ...s, referenceJson: undefined })),
    checks,
    failures,
    pageErrors: [...pageErrors],
    unhandled,
    layout: Object.fromEntries(Object.entries(layout).map(([k, v]) => [k, { ok: v.ok, failures: v.failures, tolerance: v.tolerance, checks: v.checks }])),
    ok: failures.length === 0 && pageErrors.length === 0 && unhandled.length === 0,
};
const reportPath = resolve(outDir, 'render-results.json');
writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
process.stdout.write(JSON.stringify({
    ok: report.ok, mode: report.mode, durationMs: report.durationMs,
    checks: checks.length, failures: failures.length,
    failureLabels: failures.slice(0, 12).map((f) => f.label),
    shots: shots.map((s) => ({ name: s.name, path: s.path, nonBlank: s.nonBlank, bytes: s.bytes })),
    report: relative(projectRoot, reportPath).replace(/\\/g, '/'),
}, null, 2) + '\n');
process.exit(report.ok ? 0 : 1);
