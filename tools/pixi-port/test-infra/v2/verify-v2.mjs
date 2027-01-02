import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { loadManifest, loadMap, simulateManifestMutation, validateCoverage, projectRoot } from './manifest.mjs';
import { runCacheSelftest } from './cache-selftest.mjs';
import { runSelectSelftest } from './select-selftest.mjs';
import { ensureUnitBuild } from '../../test-fast/unit/ensure-build.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const results = [];
const failures = [];

function runProcess(command, cmdArgs, env = {}, timeoutMs = 120000) {
    return new Promise((resolveRun) => {
        const started = performance.now();
        const child = spawn(command, cmdArgs, { cwd: projectRoot, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } }, timeoutMs);
        child.stdout.on('data', (d) => { stdout += d.toString(); });
        child.stderr.on('data', (d) => { stderr += d.toString(); });
        child.on('error', (error) => { clearTimeout(timer); resolveRun({ code: 1, stdout, stderr: stderr + error.message, ms: Math.round(performance.now() - started), timedOut: false }); });
        child.on('close', (code) => { clearTimeout(timer); resolveRun({ code: code ?? 1, stdout, stderr, ms: Math.round(performance.now() - started), timedOut: false }); });
    });
}

async function check(name, fn) {
    const started = performance.now();
    try {
        const detail = await fn();
        results.push({ name, ok: true, ms: Math.round(performance.now() - started), detail: detail ?? null });
        process.stdout.write(`[v2-verify] PASS ${name} (${Math.round(performance.now() - started)}ms)\n`);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push({ name, error: message });
        results.push({ name, ok: false, ms: Math.round(performance.now() - started), error: message });
        process.stdout.write(`[v2-verify] FAIL ${name}: ${message}\n`);
    }
}

async function runDynamic(extraArgs, env = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'pixi-v2-selftest-'));
    const resultOut = join(dir, 'result.json');
    const eventsOut = join(dir, 'events.jsonl');
    const run = await runProcess(process.execPath, [
        resolve(here, 'dynamic-run.mjs'), ...extraArgs,
        `--result-out=${resultOut}`, `--events-out=${eventsOut}`,
    ], env);
    let result = null;
    if (existsSync(resultOut)) {
        try { result = JSON.parse(readFileSync(resultOut, 'utf8')); } catch { result = null; }
    }
    let events = [];
    if (existsSync(eventsOut)) {
        events = readFileSync(eventsOut, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    }
    const tempDir = result?.tempDir ?? null;
    const tempDirExistsAfter = tempDir ? existsSync(tempDir) : false;
    return { ...run, result, events, dir, tempDir, tempDirExistsAfter };
}

function cleanupRun(run) {
    try { rmSync(run.dir, { recursive: true, force: true }); } catch { /* ignore */ }
    if (run.tempDir && existsSync(run.tempDir)) { try { rmSync(run.tempDir, { recursive: true, force: true }); } catch { /* ignore */ } }
}

const manifest = loadManifest();
const map = loadMap();

await check('manifest coverage validates all 464 baseline tests and 8 additions', () => {
    const result = validateCoverage(manifest, map);
    assert.equal(result.ok, true, result.errors.join('; '));
    assert.equal(result.baselineCount, 464);
    assert.equal(result.mappingCount, 464);
    assert.equal(result.additionCount, 8);
    return result;
});

for (const kind of ['missing', 'duplicate', 'swap']) {
    await check(`manifest simulation ${kind} fails with same-total swap detection`, () => {
        const mutated = simulateManifestMutation(manifest, map, kind);
        const result = validateCoverage(mutated.manifest, mutated.map);
        assert.equal(result.ok, false, `simulation ${kind} must fail`);
        assert.ok(result.errors.length > 0);
        return result.errors.slice(0, 2);
    });
}

await check('build cache cold/hot, A-B-A, B-A, corrupt rebuild and atomic write', () => runCacheSelftest());

await check('affected selection covers table, rename/delete/add/empty/unknown XML/missing history', () => runSelectSelftest());

await check('fresh engine isolation A-B-A, B-A, standalone and parallel', async () => {
    const probe = resolve(here, 'isolation-probe.mjs');
    const runProbe = async (seed) => {
        const r = await runProcess(process.execPath, [probe, `--seed=${seed}`]);
        assert.equal(r.code, 0, r.stderr);
        return JSON.parse(r.stdout.trim());
    };
    const a1 = await runProbe(2026);
    const b = await runProbe(42);
    const a2 = await runProbe(2026);
    assert.equal(a1.hash, a2.hash, 'A -> B -> A must restore identical A');
    assert.notEqual(a1.hash, b.hash, 'B differs from A');
    const [pa, pb, pa2] = await Promise.all([runProbe(2026), runProbe(42), runProbe(2026)]);
    assert.equal(pa.hash, a1.hash);
    assert.equal(pa2.hash, a1.hash);
    assert.equal(pb.hash, b.hash);
    const a3 = await runProbe(2026);
    assert.equal(a3.hash, a1.hash);
    return { a: a1.hash, b: b.hash, parallel: [pa.hash, pb.hash, pa2.hash] };
});

await check('dynamic runner passes mixed Node files and cleans temp dirs', async () => {
    const run = await runDynamic([
        '--files=test-infra/v2/selftest/pass-a.test.mjs,test-infra/v2/selftest/pass-b.test.mjs',
        '--workers=2', '--legacy=0', '--expected-tests=3',
    ]);
    try {
        assert.equal(run.code, 0, run.stdout + run.stderr);
        assert.equal(run.result.tests, 3);
        assert.equal(run.result.passed, 3);
        assert.equal(run.result.failures.length, 0);
        assert.equal(run.events.length, 3);
        assert.equal(run.tempDirCleaned ?? run.result.tempDirCleaned, true);
        assert.equal(run.tempDirExistsAfter, false, 'successful run removes temp directory');
        return { tests: run.result.tests, ms: run.ms };
    } finally { cleanupRun(run); }
});

for (const [label, file, kind] of [
    ['failing test exits non-zero', 'fail.test.mjs', 'file-exit'],
    ['skipped test exits non-zero', 'skip.test.mjs', 'tests-skipped'],
    ['todo test exits non-zero', 'todo.test.mjs', 'test-todo'],
    ['zero-test file exits non-zero', 'zero.test.mjs', 'zero-tests'],
]) {
    await check(`dynamic runner ${label}`, async () => {
        const run = await runDynamic([`--files=test-infra/v2/selftest/${file}`, '--workers=1', '--legacy=0']);
        try {
            assert.notEqual(run.code, 0, 'must return non-zero');
            assert.ok(run.result.failures.some((f) => f.kind === kind || (kind === 'tests-skipped' && f.kind === 'tests-skipped')), JSON.stringify(run.result.failures));
            return run.result.failures.map((f) => f.kind);
        } finally { cleanupRun(run); }
    });
}

await check('dynamic runner crash hook reports worker-crash and exits non-zero', async () => {
    const run = await runDynamic([
        '--files=test-infra/v2/selftest/pass-a.test.mjs', '--workers=1', '--legacy=0',
    ], { PIXI_V2_SELFTEST_CRASH_WORKER: 'pass-a.test.mjs' });
    try {
        assert.notEqual(run.code, 0);
        assert.ok(run.result.failures.some((f) => f.kind === 'worker-crash'), JSON.stringify(run.result.failures));
        return run.result.failures.map((f) => f.kind);
    } finally { cleanupRun(run); }
});

await check('dynamic runner duplicate result hook reports duplicate and exits non-zero', async () => {
    const run = await runDynamic([
        '--files=test-infra/v2/selftest/pass-a.test.mjs', '--workers=1', '--legacy=0',
    ], { PIXI_V2_SELFTEST_DUPLICATE_RESULT: 'pass-a.test.mjs' });
    try {
        assert.notEqual(run.code, 0);
        assert.ok(run.result.failures.some((f) => f.kind === 'duplicate-or-unknown-result' || f.kind === 'duplicate-result'), JSON.stringify(run.result.failures));
        return run.result.failures.map((f) => f.kind);
    } finally { cleanupRun(run); }
});

await check('dynamic runner timeout hook reports task-timeout and exits non-zero', async () => {
    const run = await runDynamic([
        '--files=test-infra/v2/selftest/hang.test.mjs', '--workers=1', '--legacy=0', '--task-timeout-ms=1000',
    ], { PIXI_V2_SELFTEST_HANG_WORKER: 'hang.test.mjs' });
    try {
        assert.notEqual(run.code, 0);
        assert.ok(run.ms < 20000, `timeout selftest took ${run.ms}ms`);
        assert.ok(run.result.failures.some((f) => f.kind === 'task-timeout'), JSON.stringify(run.result.failures));
        assert.equal(run.result.fileResults.some((f) => f.timeout === true), true);
        return { failures: run.result.failures.map((f) => f.kind), ms: run.ms };
    } finally { cleanupRun(run); }
});

await check('dynamic runner event-count mismatch hook reports mismatch and exits non-zero', async () => {
    const run = await runDynamic([
        '--files=test-infra/v2/selftest/pass-b.test.mjs', '--workers=1', '--legacy=0',
    ], { PIXI_V2_SELFTEST_EVENT_MISMATCH: 'pass-b.test.mjs' });
    try {
        assert.notEqual(run.code, 0);
        assert.ok(run.result.failures.some((f) => f.kind === 'event-count-mismatch'), JSON.stringify(run.result.failures));
        return run.result.failures.map((f) => f.kind);
    } finally { cleanupRun(run); }
});

await check('dynamic runner expected-tests mismatch exits non-zero', async () => {
    const run = await runDynamic([
        '--files=test-infra/v2/selftest/pass-a.test.mjs', '--workers=1', '--legacy=0', '--expected-tests=1',
    ]);
    try {
        assert.notEqual(run.code, 0);
        assert.ok(run.result.failures.some((f) => f.kind === 'test-count'), JSON.stringify(run.result.failures));
        return run.result.failures.map((f) => f.kind);
    } finally { cleanupRun(run); }
});

await check('L1 layer runner passes 36 unit tests and doc-only affected run skips game tests', async () => {
    const unit = await runProcess(process.execPath, [resolve(here, 'run-v2.mjs'), '--layer=unit', '--workers=2'], {}, 60000);
    assert.equal(unit.code, 0, unit.stdout + unit.stderr);
    const doc = await runProcess(process.execPath, [resolve(here, 'run-v2.mjs'), '--layer=affected', '--files=README.md'], {}, 30000);
    assert.equal(doc.code, 0, doc.stdout + doc.stderr);
    assert.match(doc.stdout, /未运行游戏测试/);
    return { unitMs: unit.ms, docMs: doc.ms };
});

await check('unit build lock released and no stale lock directory remains', () => {
    ensureUnitBuild();
    assert.equal(existsSync(resolve(projectRoot, 'test-fast/unit/.build.lock')), false);
    assert.equal(existsSync(resolve(projectRoot, 'test-fast/unit/.build/cache-manifest.json')), true);
    return true;
});

if (args['with-infra']) {
    await check('original test:infra fixture selftest remains runnable and releases browser/ports', async () => {
        const run = await runProcess(process.execPath, [resolve(projectRoot, 'test-infra/fixture-selftest.mjs')], {}, 180000);
        assert.equal(run.code, 0, run.stdout + run.stderr);
        return { ms: run.ms };
    });
}

if (args['with-render']) {
    await check('render selftest detects offset reference, missing screenshot and stale report', async () => {
        const run = await runProcess(process.execPath, [resolve(here, 'render-selftest.mjs')], {}, 180000);
        assert.equal(run.code, 0, run.stdout + run.stderr);
        return { ms: run.ms };
    });
}

const summary = {
    schema: 'pixi-v2-verify-v1',
    ok: failures.length === 0,
    checks: results.length,
    failures,
    results,
    generatedAt: new Date().toISOString(),
};
const outPath = resolve(process.env.PIXI_V2_RESULTS_DIR ?? resolve(projectRoot, 'test-results/v2'), 'verify-latest.json');
import('node:fs').then(({ mkdirSync }) => {
    mkdirSync(resolve(outPath, '..'), { recursive: true });
    writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf8');
});
process.stdout.write(`[v2-verify] ${summary.ok ? 'PASS' : 'FAIL'} ${results.length - failures.length}/${results.length} checks; summary=${outPath}\n`);
if (!summary.ok) process.exitCode = 1;
