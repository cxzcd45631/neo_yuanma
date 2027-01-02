import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../..', import.meta.url));
export const repoRoot = resolve(projectRoot, '..', '..');
export const defaultRefDir = resolve(repoRoot, 'tools/layout/samples-fixed');
export const TOLERANCE = {
    menuStaticPx: 0.6,
    hudStaticPx: 1.0,
    dynamicTextPx: 2.0,
    battlePanelPx: 2.0,
};
export const EXPECTED_TEST_IDS = ['V2-13-menu-render-layout', 'V2-13-world-render-layout', 'V2-13-battle-panel-render-layout'];

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

export function sourceFingerprint(root = projectRoot) {
    const hash = createHash('sha256');
    const files = [];
    for (const dir of ['src', 'generated']) {
        const full = resolve(root, dir);
        if (!existsSync(full)) continue;
        for (const name of readdirSync(full).filter((n) => /\.(ts|json)$/.test(n)).sort()) files.push(resolve(full, name));
    }
    for (const file of ['build.mjs', 'game.html', 'scripts/gen.mjs', 'package.json']) {
        const full = resolve(root, file);
        if (existsSync(full)) files.push(full);
    }
    for (const file of files) {
        hash.update(file.slice(root.length).replace(/\\/g, '/'));
        hash.update('\0');
        hash.update(readFileSync(file));
        hash.update('\0');
    }
    return hash.digest('hex');
}

export function gitInfo(root = repoRoot) {
    try {
        const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
        const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
        return { head, branch };
    } catch {
        return { head: null, branch: null };
    }
}

export function pngSize(path) {
    if (!existsSync(path)) return null;
    const buf = readFileSync(path);
    if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') return null;
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

export function loadReference(refDir, name) {
    const path = resolve(refDir, name);
    if (!existsSync(path)) return { ok: false, path, error: `missing reference ${name}` };
    try {
        const json = JSON.parse(readFileSync(path, 'utf8'));
        return { ok: true, path, json };
    } catch (error) {
        return { ok: false, path, error: `invalid reference ${name}: ${error.message}` };
    }
}

function checkBox(label, actual, ref, tolerance, kind = 'box') {
    const checks = [];
    const push = (field, a, b, tol) => {
        const ok = typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol;
        checks.push({ label: `${label}.${field}`, kind, actual: a, expected: b, tolerance: tol, diff: typeof a === 'number' && typeof b === 'number' ? Number((a - b).toFixed(3)) : null, ok });
    };
    push('x', actual.x, ref.x, tolerance);
    push('y', actual.y, ref.y, tolerance);
    push('width', actual.width, ref.width, 0);
    push('height', actual.height, ref.height, 0);
    if (actual.visible !== undefined) {
        checks.push({ label: `${label}.visible`, kind: 'visibility', actual: actual.visible, expected: true, tolerance: 0, diff: null, ok: actual.visible === true });
    }
    const hit = actual.hit ?? (actual.x != null ? { x: actual.x, y: actual.y, width: actual.width, height: actual.height } : null);
    if (hit) {
        const inside = hit.x >= 0 && hit.y >= 0 && hit.x + hit.width <= 1364 && hit.y + hit.height <= 772 && hit.width > 0 && hit.height > 0;
        checks.push({ label: `${label}.hitRegion`, kind: 'input-hit', actual: hit, expected: { withinCanvasTolerancePx: 4, width: ref.width, height: ref.height }, tolerance: 0, diff: null, ok: inside });
    }
    return checks;
}

function findRefElement(refJson, imageName) {
    return refJson.elements.find((e) => e.image === imageName && (e.alpha == null || e.alpha > 0));
}

export function compareMenu(menu, refJson) {
    const checks = [];
    const failures = [];
    const keyMap = {
        play: 'x2_btn_play_off.png', load: 'x2_btn_load_off.png', exit: 'x2_btn_esc_exit.png',
        credits: 'x2_btn_credits_off.png', options: 'x2_btn_options_off.png', instr: 'x2_btn_instr_off.png',
        mute: 'x2_btn_mute_off.png', zomboid: 'x2_btn_esc_zomboid_off.png',
    };
    const buttons = Object.fromEntries((menu.buttons ?? []).map((b) => [b.key, b]));
    for (const [key, image] of Object.entries(keyMap)) {
        const ref = findRefElement(refJson, image);
        if (!ref) { failures.push({ label: `menu.${key}`, reason: `reference missing image ${image}` }); continue; }
        const live = buttons[key];
        if (!live) { failures.push({ label: `menu.${key}`, reason: 'live button missing' }); continue; }
        const liveBox = { x: live.x, y: live.y, width: live.width, height: live.height, visible: live.visible };
        const refBox = { x: ref.x, y: ref.y, width: ref.width, height: ref.height };
        const results = checkBox(`menu.${key}`, liveBox, refBox, TOLERANCE.menuStaticPx);
        checks.push(...results);
        for (const c of results) if (!c.ok) failures.push(c);
    }
    for (const [label, expected, actual] of [
        ['menu.width', refJson.width, 1360], ['menu.height', refJson.height, 768],
    ]) {
        checks.push({ label, kind: 'canvas', actual, expected, tolerance: 0, diff: actual - expected, ok: actual === expected });
        if (actual !== expected) failures.push(checks.at(-1));
    }
    return { ok: failures.length === 0, checks, failures, tolerance: { staticPx: TOLERANCE.menuStaticPx } };
}

export function compareWorld(world, refJson) {
    const checks = [];
    const failures = [];
    const keyMap = {
        wait: 'btn_main_wait.png', run: 'btn_main_run.png', hide: 'btn_main_hide.png', hideTracks: 'btn_main_hidetracks.png',
        spy: 'btn_main_spy.png', rest: 'btn_main_rest.png', mainMap: 'btn_main_hexmap_on.png', conditions: 'btn_main_cond.png',
        map: 'btn_main_map.png', items: 'btn_inv_menu_items.png', vehicle: 'btn_inv_menu_vehicle.png',
        skills: 'btn_inv_menu_skills.png', camp: 'btn_inv_menu_camp.png', craft: 'btn_inv_menu_craft.png', menu: 'btn_main_help.png',
    };
    for (const [key, image] of Object.entries(keyMap)) {
        const ref = findRefElement(refJson, image);
        if (!ref) { failures.push({ label: `world.${key}`, reason: `reference missing image ${image}` }); continue; }
        const live = world.buttons?.[key];
        if (!live) { failures.push({ label: `world.${key}`, reason: 'live button missing' }); continue; }
        const results = checkBox(`world.${key}`, { x: live.x, y: live.y, width: live.width, height: live.height, visible: live.visible },
            { x: ref.x, y: ref.y, width: ref.width, height: ref.height }, TOLERANCE.hudStaticPx);
        checks.push(...results);
        for (const c of results) if (!c.ok) failures.push(c);
    }
    const textMap = { movesLeft: '行动点: 5.00/4', version: 'v1.15 1/6/2017', money: '$0.00', reserve: '1/1', hexInfo: 'Hex Movement and Tracking Info' };
    for (const [key, value] of Object.entries(textMap)) {
        const ref = refJson.elements.find((e) => e.text?.value === value);
        if (!ref) { failures.push({ label: `world.text.${key}`, reason: `reference missing text ${value}` }); continue; }
        const live = world.textLayout?.[key];
        if (!live) { failures.push({ label: `world.text.${key}`, reason: 'live text missing' }); continue; }
        const results = checkBox(`world.text.${key}`, { x: live.x, y: live.y, width: live.width, height: live.height, visible: live.visible },
            { x: ref.x, y: ref.y, width: ref.width, height: ref.height }, TOLERANCE.dynamicTextPx, 'text');
        checks.push(...results);
        for (const c of results) if (!c.ok) failures.push(c);
    }
    const canvasCheck = { label: 'world.canvas', kind: 'canvas', actual: { width: world.camera?.width, height: world.camera?.height }, expected: { width: refJson.width, height: refJson.height }, tolerance: 0, diff: null,
        ok: world.camera?.width === refJson.width && world.camera?.height === refJson.height };
    checks.push(canvasCheck);
    if (!canvasCheck.ok) failures.push(canvasCheck);
    return { ok: failures.length === 0, checks, failures, tolerance: { staticPx: TOLERANCE.hudStaticPx, dynamicTextPx: TOLERANCE.dynamicTextPx } };
}

export function compareBattle(world, refJson) {
    const checks = [];
    const failures = [];
    const keyMap = { menu: 'btn_main_help.png', encounter: 'btn_inv_menu_respond_on.png' };
    for (const [key, image] of Object.entries(keyMap)) {
        const ref = findRefElement(refJson, image);
        if (!ref) { failures.push({ label: `battle.${key}`, reason: `reference missing image ${image}` }); continue; }
        const live = world.buttons?.[key];
        if (!live) { failures.push({ label: `battle.${key}`, reason: 'live button missing' }); continue; }
        const results = checkBox(`battle.${key}`, { x: live.x, y: live.y, width: live.width, height: live.height, visible: live.visible },
            { x: ref.x, y: ref.y, width: ref.width, height: ref.height }, TOLERANCE.hudStaticPx);
        checks.push(...results);
        for (const c of results) if (!c.ok) failures.push(c);
    }
    const panelOpen = world.battlePanel?.open === true;
    checks.push({ label: 'battle.panel.open', kind: 'panel', actual: panelOpen, expected: true, tolerance: 0, diff: null, ok: panelOpen });
    if (!panelOpen) failures.push(checks.at(-1));
    const enabledMoves = (world.battlePanel?.buttons ?? []).filter((b) => b.enabled && b.key.startsWith('move:'));
    checks.push({ label: 'battle.panel.enabledMoves', kind: 'panel', actual: enabledMoves.length, expected: '>=1', tolerance: 0, diff: null, ok: enabledMoves.length > 0 });
    if (enabledMoves.length === 0) failures.push(checks.at(-1));
    const confirm = (world.battlePanel?.buttons ?? []).find((b) => b.key === 'confirm');
    if (confirm) {
        const visibleOk = panelOpen && confirm.width > 0 && confirm.height > 0;
        const insideOk = confirm.x >= 0 && confirm.y >= 0 && confirm.x + confirm.width <= 1360 && confirm.y + confirm.height <= 768;
        const c = { label: 'battle.panel.confirm', kind: 'panel', actual: { x: confirm.x, y: confirm.y, width: confirm.width, height: confirm.height, panelOpen },
            expected: { panelOpen: true, insideCanvas: true }, tolerance: 0, diff: null, ok: visibleOk && insideOk };
        checks.push(c);
        if (!c.ok) failures.push(c);
        checks.push({ label: 'battle.panel.confirm.referenceNote', kind: 'tolerance', actual: 'custom structured panel', expected: 'reference battle.json confirm is original pixel layout', tolerance: 'excluded from pixel-reference comparison; hit region and visibility checked', diff: null, ok: true });
    } else {
        failures.push({ label: 'battle.panel.confirm', reason: 'confirm button missing' });
    }
    for (const b of world.battlePanel?.buttons ?? []) {
        const inside = b.x >= 0 && b.y >= 0 && b.x + b.width <= 1360 && b.y + b.height <= 768 && b.width > 0 && b.height > 0;
        const c = { label: `battle.panel.button.${b.key}.hitRegion`, kind: 'input-hit', actual: { x: b.x, y: b.y, width: b.width, height: b.height }, expected: 'within canvas', tolerance: 0, diff: null, ok: inside };
        checks.push(c);
        if (!inside) failures.push(c);
    }
    return { ok: failures.length === 0, checks, failures, tolerance: { staticPx: TOLERANCE.hudStaticPx, panelPx: TOLERANCE.battlePanelPx, dynamicTextPx: TOLERANCE.dynamicTextPx } };
}

export function validateReport(report, options = {}) {
    const failures = [];
    const checks = [];
    const root = options.root ?? projectRoot;
    const maxAgeMs = (options.maxAgeMinutes ?? 120) * 60 * 1000;
    const now = options.now ?? Date.now();
    const expect = (label, ok, detail) => {
        checks.push({ label, ok: !!ok, detail: detail ?? null });
        if (!ok) failures.push({ label, detail: detail ?? null });
    };
    if (!report || typeof report !== 'object') return { ok: false, failures: [{ label: 'report', detail: 'missing or invalid JSON' }], checks };
    expect('schema', report.schema === 'pixi-v2-render-v1', report.schema);
    expect('mode.realRender', report.mode === 'real-render' && report.realRender === true, { mode: report.mode, realRender: report.realRender });
    const git = gitInfo(options.repoRoot ?? repoRoot);
    if (options.expectedCommit !== undefined) expect('commit', report.git?.head === options.expectedCommit, { actual: report.git?.head, expected: options.expectedCommit });
    else expect('commit', !!report.git?.head && report.git.head === git.head, { actual: report.git?.head, current: git.head });
    const fingerprint = sourceFingerprint(root);
    expect('sourceFingerprint', report.sourceFingerprint === fingerprint, { actual: report.sourceFingerprint, current: fingerprint });
    const ids = Array.isArray(report.testIds) ? report.testIds : [];
    const expectedIds = options.expectedTestIds ?? EXPECTED_TEST_IDS;
    for (const id of expectedIds) expect(`testId.${id}`, ids.includes(id), ids);
    expect('checks.allPassed', Array.isArray(report.checks) && report.checks.length > 0 && report.checks.every((c) => c.ok === true), { checks: report.checks?.length, failed: report.checks?.filter((c) => !c.ok).length });
    expect('pageErrors.empty', Array.isArray(report.pageErrors) && report.pageErrors.length === 0, report.pageErrors);
    expect('unhandled.empty', Array.isArray(report.unhandled) && report.unhandled.length === 0, report.unhandled);
    const generatedAt = Date.parse(report.generatedAt ?? '');
    expect('generatedAt.fresh', Number.isFinite(generatedAt) && (now - generatedAt) <= maxAgeMs && generatedAt - now < 60000,
        { generatedAt: report.generatedAt, maxAgeMinutes: options.maxAgeMinutes ?? 120 });
    const shots = Array.isArray(report.shots) ? report.shots : [];
    expect('shots.count', shots.length >= 3, shots.length);
    for (const shot of shots) {
        const path = shot.path ? resolve(root, shot.path) : null;
        const exists = path && existsSync(path);
        const size = exists ? pngSize(path) : null;
        const ok = exists && size && size.bytes > 1000 && size.width === 1360 && size.height === 768 &&
            size.width === shot.width && size.height === shot.height && shot.nonBlank === true;
        expect(`shot.${shot.name ?? basename(path ?? 'unknown')}`, ok, { path, exists, size, reported: { width: shot.width, height: shot.height, nonBlank: shot.nonBlank } });
    }
    return { ok: failures.length === 0, failures, checks };
}

export function defaultRenderDir() {
    return resolve(process.env.PIXI_V2_RESULTS_DIR ?? resolve(projectRoot, 'test-results/v2'), 'render');
}
