import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { ensureUnitBuild } from '../../test-fast/unit/ensure-build.mjs';
import { loadManifest, loadMap, projectRoot } from './manifest.mjs';
import { selectAffected, formatSelection } from './select-affected.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));

function parseArgs(argv) {
    const out = { layer: 'daily', workers: null, legacy: null, json: false, verbose: false };
    for (const arg of argv) {
        if (!arg.startsWith('--')) { out.layer = arg; continue; }
        const m = arg.match(/^--([^=]+)=(.*)$/);
        if (m) out[m[1]] = m[2];
        else out[arg.slice(2)] = true;
    }
    out.layer = String(out.layer ?? 'daily');
    if (!['unit', 'engine', 'affected', 'daily', 'full'].includes(out.layer))
        throw Error(`Unknown layer: ${out.layer} (unit|engine|affected|daily|full)`);
    if (out.workers != null) {
        out.workers = Number(out.workers);
        if (!Number.isInteger(out.workers) || out.workers < 1) throw Error('--workers must be positive integer');
    }
    if (out.legacy != null) out.legacy = String(out.legacy) === '1' || out.legacy === true;
    return out;
}

const args = parseArgs(process.argv.slice(2));
const manifest = loadManifest();
const map = loadMap();
const categories = JSON.parse(readFileSync(resolve(projectRoot, 'test-infra/categories.json'), 'utf8'));
const allBaselineFiles = () => readdirSync(resolve(projectRoot, 'test')).filter((n) => n.endsWith('.test.mjs')).sort().map((n) => `test/${n}`);
const allV2Files = () => readdirSync(resolve(projectRoot, 'test/v2')).filter((n) => n.endsWith('.test.mjs')).sort().map((n) => `test/v2/${n}`);
const baselineFileById = new Map(manifest.tests.map((t) => [t.id, t.file]));
const migratedOriginals = new Set();
{
    const byFile = new Map();
    for (const m of map.mappings) {
        const file = baselineFileById.get(m.baselineId);
        if (!file) continue;
        if (!byFile.has(file)) byFile.set(file, []);
        byFile.get(file).push(m);
    }
    for (const [file, maps] of byFile) {
        if (maps.length && maps.every((m) => m.status === 'migrated')) migratedOriginals.add(file);
    }
}
const keyOf = (file, name) => `${basename(file)}::${name}`;
const baseKeys = manifest.tests.map((t) => ({ key: keyOf(t.file, t.name), file: t.file, name: t.name, id: t.id }));
const nodeKeys = map.mappings.filter((m) => m.mode === 'node' && m.v2File).map((m) => ({ key: keyOf(m.v2File, m.v2Name), file: m.v2File, name: m.v2Name, id: m.v2Id }));
const addKeys = (map.additions ?? []).map((a) => ({ key: keyOf(a.file, a.name), file: a.file, name: a.name, id: a.id }));
const dedupeKeys = (keys) => {
    const seen = new Set();
    return keys.filter((k) => !seen.has(k.key) && seen.add(k.key));
};

function newestMtime(files) {
    let newest = 0;
    for (const file of files) {
        if (existsSync(file)) newest = Math.max(newest, statSync(file).mtimeMs);
    }
    return newest;
}

function runCommand(command, cmdArgs, options = {}) {
    return new Promise((resolveRun) => {
        const started = performance.now();
        const child = spawn(command, cmdArgs, { cwd: options.cwd ?? projectRoot, env: options.env ?? process.env, stdio: options.stdio ?? 'inherit' });
        child.on('error', (error) => resolveRun({ code: 1, error: error.message, ms: Math.round(performance.now() - started) }));
        child.on('close', (code) => resolveRun({ code: code ?? 1, ms: Math.round(performance.now() - started) }));
    });
}

async function ensureBrowserBuild() {
    const dist = resolve(projectRoot, 'dist/game.js');
    const sources = [
        ...readdirSync(resolve(projectRoot, 'src')).filter((n) => n.endsWith('.ts')).map((n) => resolve(projectRoot, 'src', n)),
        ...readdirSync(resolve(projectRoot, 'generated')).filter((n) => n.endsWith('.json')).map((n) => resolve(projectRoot, 'generated', n)),
        resolve(projectRoot, 'build.mjs'), resolve(projectRoot, 'game.html'), resolve(projectRoot, 'scripts/gen.mjs'),
    ];
    const needsBuild = !existsSync(dist) || statSync(dist).mtimeMs < newestMtime(sources);
    if (!needsBuild) return { built: false, ms: 0 };
    process.stdout.write('[v2] dist/game.js missing or stale; running npm run build (build time recorded separately)\n');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const result = await runCommand(npm, ['run', 'build']);
    if (result.code !== 0) throw Error(`build failed with exit code ${result.code}`);
    return { built: true, ms: result.ms };
}

function planForLayer(layer, selection) {
    if (layer === 'unit') {
        const files = [...new Set(categories.unit ?? [])].sort();
        return { files, legacy: false, mode: 'L1-unit', expected: baseKeys.filter((k) => files.includes(k.file)), allowed: baseKeys.filter((k) => files.includes(k.file)), requireRealRender: false };
    }
    if (layer === 'engine') {
        const files = allV2Files().filter((f) => basename(f).startsWith('engine-'));
        return { files, legacy: false, mode: 'L2-engine', expected: [...nodeKeys, ...addKeys].filter((k) => files.includes(k.file)), allowed: [...nodeKeys, ...addKeys].filter((k) => files.includes(k.file)), requireRealRender: false };
    }
    if (layer === 'daily') {
        const files = [...allBaselineFiles().filter((f) => !migratedOriginals.has(f)), ...allV2Files()].sort();
        const expected = [
            ...baseKeys.filter((k) => files.includes(k.file)),
            ...nodeKeys.filter((k) => files.includes(k.file)),
            ...addKeys.filter((k) => files.includes(k.file)),
        ];
        return { files, legacy: false, mode: 'L4-daily', expected: dedupeKeys(expected), allowed: dedupeKeys(expected), requireRealRender: false,
            notRunRealRenderOnly: [...migratedOriginals].sort().map((f) => ({ file: f, reason: '已迁移到 Node L2，原浏览器完整路径仅 L5 运行' })).concat([
                { file: 'R8-A..R8-E', reason: '已知产品缺陷复现集，单独 npm run test:v2:r8 运行' },
                { file: 'soak-strict', reason: '严格/压力稳定性长跑单列运行' },
            ]) };
    }
    if (layer === 'full') {
        const files = [...allBaselineFiles(), ...allV2Files()].sort();
        const expected = [...baseKeys, ...nodeKeys, ...addKeys];
        return { files, legacy: true, mode: 'L5-full', expected: dedupeKeys(expected), allowed: dedupeKeys(expected), requireRealRender: true };
    }
    if (layer === 'affected') {
        if (!selection) throw Error('affected layer requires selection');
        if (selection.docOnly) return { files: [], legacy: false, mode: 'L3-affected', docOnly: true, expected: [], allowed: [] };
        if (selection.layers.includes('L5')) {
            const fullPlan = planForLayer('full', selection);
            return { ...fullPlan, mode: 'L3-affected->L4+L5', selection };
        }
        const files = selection.files;
        const expected = [
            ...baseKeys.filter((k) => files.includes(k.file)),
            ...nodeKeys.filter((k) => files.includes(k.file)),
            ...addKeys.filter((k) => files.includes(k.file)),
        ];
        const legacy = args.legacy != null ? args.legacy : !!selection.requireRealRender;
        return { files, legacy, mode: 'L3-affected', expected: dedupeKeys(expected), allowed: dedupeKeys(expected), requireRealRender: !!selection.requireRealRender, selection };
    }
    throw Error('unreachable');
}

let selection = null;
if (args.layer === 'affected') {
    selection = selectAffected({
        base: args.base,
        files: args.files ? String(args.files).split(',').map((s) => s.trim()).filter(Boolean) : null,
    });
    if (args.json) process.stdout.write(JSON.stringify(selection, null, 2) + '\n');
    else process.stdout.write(formatSelection(selection) + '\n');
    if (selection.docOnly) {
        process.stdout.write('V2 affected: 未运行游戏测试（纯文档或空差异）\n');
        process.exit(0);
    }
}

const plan = planForLayer(args.layer, selection);
if (plan.docOnly) process.exit(0);
if (args['dry-run'] || args.explain) {
    process.stdout.write(JSON.stringify({ layer: args.layer, mode: plan.mode, legacy: plan.legacy, files: plan.files, expectedTests: plan.expected.length }, null, 2) + '\n');
    process.exit(0);
}

const workers = args.workers ?? (args.layer === 'unit' ? 2 : args.layer === 'engine' ? 2 : 6);
const resultDir = resolve(process.env.PIXI_V2_RESULTS_DIR ?? resolve(projectRoot, 'test-results/v2'));
mkdirSync(resultDir, { recursive: true });
const runId = `${args.layer}-${Date.now()}`;
const resultOut = args['result-out'] ? resolve(String(args['result-out'])) : join(resultDir, `${runId}.json`);
const eventsOut = args['events-out'] ? resolve(String(args['events-out'])) : join(resultDir, `${runId}-events.jsonl`);
const metricsDir = mkdtempSync(join(tmpdir(), 'pixi-v2-metrics-'));
const tempDir = mkdtempSync(join(tmpdir(), 'pixi-v2-run-'));

let unitBuildMs = 0;
if (args.layer === 'unit' || args.layer === 'engine') {
    const started = performance.now();
    ensureUnitBuild();
    unitBuildMs = Math.round(performance.now() - started);
}
let browserBuild = { built: false, ms: 0 };
if (plan.files.some((f) => f.startsWith('test/') && !f.startsWith('test/v2/')) || plan.requireRealRender) {
    browserBuild = await ensureBrowserBuild();
}

const env = {
    ...process.env,
    PIXI_V2_METRICS_DIR: metricsDir,
    ...(plan.requireRealRender ? { PIXI_V2_REQUIRE_REAL_RENDER: '1' } : { PIXI_V2_REQUIRE_REAL_RENDER: '0' }),
};
const dynArgs = [
    resolve(here, 'dynamic-run.mjs'),
    `--files=${plan.files.join(',')}`,
    `--workers=${workers}`,
    `--legacy=${plan.legacy ? '1' : '0'}`,
    `--mode=${plan.mode}`,
    `--result-out=${resultOut}`,
    `--events-out=${eventsOut}`,
];
if (plan.requireRealRender) dynArgs.push('--no-cache-png');
if (args.verbose) dynArgs.push('--verbose');
const started = performance.now();
const run = await runCommand(process.execPath, dynArgs, { env });
const totalMs = Math.round(performance.now() - started);

let dynamic = null;
if (existsSync(resultOut)) {
    try { dynamic = JSON.parse(readFileSync(resultOut, 'utf8')); } catch { dynamic = null; }
}
const failures = [];
if (run.code !== 0) failures.push({ kind: 'dynamic-run-exit', code: run.code, error: run.error ?? null });
if (!dynamic) failures.push({ kind: 'missing-dynamic-result', resultOut });

const events = [];
if (existsSync(eventsOut)) {
    for (const line of readFileSync(eventsOut, 'utf8').split(/\r?\n/).filter(Boolean)) {
        try { events.push(JSON.parse(line)); } catch { failures.push({ kind: 'events-malformed' }); }
    }
}
const eventCounts = new Map();
for (const e of events) {
    const key = keyOf(e.file ?? '', e.name);
    if (!eventCounts.has(key)) eventCounts.set(key, []);
    eventCounts.get(key).push(e);
}
const expectedSet = new Set(plan.expected.map((e) => e.key));
const allowedSet = new Set(plan.allowed.map((e) => e.key));
for (const expected of plan.expected) {
    const entries = eventCounts.get(expected.key) ?? [];
    if (entries.length === 0) failures.push({ kind: 'missing-expected-test', id: expected.id, file: expected.file, name: expected.name });
    else if (entries.length > 1) failures.push({ kind: 'duplicate-test-event', id: expected.id, file: expected.file, name: expected.name, count: entries.length });
    else if (entries[0].type !== 'test:pass') failures.push({ kind: 'expected-test-not-pass', id: expected.id, file: expected.file, name: expected.name, type: entries[0].type });
    if (entries[0]?.skip || entries[0]?.todo) failures.push({ kind: 'expected-test-skipped-or-todo', id: expected.id, file: expected.file, name: expected.name });
}
for (const [key, entries] of eventCounts) {
    if (!allowedSet.has(key)) failures.push({ kind: 'unregistered-test-event', key, count: entries.length });
    if (entries.length > 1) {
        const first = entries[0];
        if (!expectedSet.has(key)) failures.push({ kind: 'duplicate-test-event', key, count: entries.length, name: first.name });
    }
}
const passedEvents = events.filter((e) => e.type === 'test:pass' && !e.skip && !e.todo).length;
const failedEvents = events.filter((e) => e.type === 'test:fail').length;
const skippedEvents = events.filter((e) => e.skip).length;
const todoEvents = events.filter((e) => e.todo).length;
if (failedEvents) failures.push({ kind: 'failed-events', failedEvents });
if (skippedEvents) failures.push({ kind: 'skipped-events', skippedEvents });
if (todoEvents) failures.push({ kind: 'todo-events', todoEvents });
if (dynamic && dynamic.tests !== events.length)
    failures.push({ kind: 'summary-events-mismatch', summaryTests: dynamic.tests, events: events.length });

const metrics = { files: 0, counters: {} };
for (const name of readdirSync(metricsDir).filter((n) => n.endsWith('.jsonl'))) {
    for (const line of readFileSync(join(metricsDir, name), 'utf8').split(/\r?\n/).filter(Boolean)) {
        try {
            const entry = JSON.parse(line);
            metrics.files += 1;
            for (const [k, v] of Object.entries(entry.counters ?? {})) metrics.counters[k] = (metrics.counters[k] ?? 0) + (typeof v === 'number' ? v : 0);
        } catch { /* ignore */ }
    }
}
if (plan.requireRealRender) {
    if ((metrics.counters.realRenderChecks ?? 0) === 0)
        failures.push({ kind: 'real-render-not-verified', checks: 0 });
    if ((metrics.counters.realRenderFailures ?? 0) > 0)
        failures.push({ kind: 'real-render-flag-failures', failures: metrics.counters.realRenderFailures });
}

const summary = {
    schema: 'pixi-v2-run-v2',
    layer: args.layer,
    mode: plan.mode,
    legacy: plan.legacy,
    requireRealRender: plan.requireRealRender,
    workers,
    plannedFiles: plan.files.length,
    plannedTests: plan.expected.length,
    events: events.length,
    passedEvents, failedEvents, skippedEvents, todoEvents,
    dynamicTests: dynamic?.tests ?? null,
    durationMs: totalMs,
    unitBuildMs,
    browserBuild,
    selection: selection ? { ...selection, files: selection.files } : null,
    notRunRealRenderOnly: plan.notRunRealRenderOnly ?? [],
    replacedOriginals: [...migratedOriginals].sort(),
    metrics,
    failures,
    resultOut, eventsOut, metricsDir, tempDir,
    dynamic,
    environment: {
        node: process.version, platform: process.platform, arch: process.arch,
        cpus: (await import('node:os')).cpus().length,
        memoryGB: Math.round((await import('node:os')).totalmem() / (1024 ** 3)),
        legacy: plan.legacy, render: plan.requireRealRender ? 'PIXI_TEST_LEGACY=1 real render required' : `PIXI_TEST_LEGACY=${plan.legacy ? 1 : 0} fast`,
        cachePng: !plan.requireRealRender,
    },
    generatedAt: new Date().toISOString(),
};
const summaryPath = join(resultDir, `${args.layer}-latest.json`);
writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
writeFileSync(join(resultDir, `${args.layer}-latest-events.jsonl`), events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : ''), 'utf8');

process.stdout.write('\nV2 layer summary\n');
process.stdout.write(`Layer: ${args.layer} mode=${plan.mode} legacy=${plan.legacy} realRender=${plan.requireRealRender} workers=${workers}\n`);
process.stdout.write(`Files: ${plan.files.length}; expectedTests=${plan.expected.length}; events=${events.length}; passed=${passedEvents}; failed=${failedEvents}; skipped=${skippedEvents}; duration=${(totalMs / 1000).toFixed(1)}s; unitBuild=${unitBuildMs}ms; browserBuild=${browserBuild.ms}ms${browserBuild.built ? ' (built)' : ''}\n`);
process.stdout.write(`Metrics: files=${metrics.files}; evaluateCalls=${metrics.counters.evaluateCalls ?? 0}; stateReads=${metrics.counters.stateReads ?? 0}; fixedWaitCalls=${metrics.counters.fixedWaitCalls ?? 0}; realRenderChecks=${metrics.counters.realRenderChecks ?? 0}\n`);
if (plan.notRunRealRenderOnly?.length) {
    process.stdout.write('L4 未运行的真实渲染专属/独立场景:\n');
    for (const item of plan.notRunRealRenderOnly) process.stdout.write(`  - ${item.file}: ${item.reason}\n`);
}
process.stdout.write(`Summary: ${summaryPath}\nEvents: ${eventsOut}\n`);
if (failures.length) {
    process.stdout.write('Failures:\n');
    for (const f of failures.slice(0, 40)) process.stdout.write(`  - ${JSON.stringify(f)}\n`);
    process.exitCode = 1;
} else {
    process.stdout.write(`PASS: ${passedEvents}/${plan.expected.length} expected tests, 0 failures, 0 skipped\n`);
}
if (args['metrics-out']) {
    const dest = resolve(String(args['metrics-out']));
    mkdirSync(dest, { recursive: true });
    for (const name of readdirSync(metricsDir).filter((n) => n.endsWith('.jsonl'))) {
        try { copyFileSync(join(metricsDir, name), join(dest, name)); } catch { /* best effort */ }
    }
}
try { rmSync(metricsDir, { recursive: true, force: true }); } catch { /* best effort */ }
try { rmSync(tempDir, { recursive: true, force: true }); } catch { /* best effort */ }
process.exit(process.exitCode ?? 0);
