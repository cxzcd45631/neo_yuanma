import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { defaultRefDir, defaultRenderDir, projectRoot, validateReport } from './render-lib.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const results = [];
const failures = [];
const runProcess = (args) => new Promise((resolveRun) => {
    const started = performance.now();
    const child = spawn(process.execPath, args, { cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', (code) => resolveRun({ code: code ?? 1, stdout, stderr, ms: Math.round(performance.now() - started) }));
});
async function check(name, fn) {
    const started = performance.now();
    try {
        const detail = await fn();
        results.push({ name, ok: true, ms: Math.round(performance.now() - started), detail: detail ?? null });
        process.stdout.write(`[render-selftest] PASS ${name} (${Math.round(performance.now() - started)}ms)\n`);
    } catch (error) {
        failures.push({ name, error: error instanceof Error ? error.message : String(error) });
        results.push({ name, ok: false, error: failures.at(-1).error });
        process.stdout.write(`[render-selftest] FAIL ${name}: ${failures.at(-1).error}\n`);
    }
}

let normalReport = null;
await check('normal real-render run captures three nonblank shots and validates report', async () => {
    const run = await runProcess([resolve(here, 'render-v2.mjs')]);
    assert.equal(run.code, 0, run.stdout + run.stderr);
    const reportPath = resolve(defaultRenderDir(), 'render-results.json');
    assert.ok(existsSync(reportPath), 'default report path must exist under project-relative results dir');
    normalReport = JSON.parse(readFileSync(reportPath, 'utf8'));
    const validation = validateReport(normalReport);
    assert.equal(validation.ok, true, JSON.stringify(validation.failures));
    for (const shot of normalReport.shots) assert.ok(existsSync(resolve(projectRoot, shot.path)), `shot missing ${shot.path}`);
    return { reportPath, shots: normalReport.shots.map((s) => s.path), checks: normalReport.checks.length };
});

await check('offset temporary reference causes non-zero layout failure', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pixi-v2-render-offset-'));
    try {
        const refDir = join(dir, 'refs');
        mkdirSync(refDir, { recursive: true });
        for (const name of ['menu2.json', 'map2.json', 'battle.json']) copyFileSync(resolve(defaultRefDir, name), resolve(refDir, name));
        const menu = JSON.parse(readFileSync(resolve(refDir, 'menu2.json'), 'utf8'));
        const play = menu.elements.find((e) => e.image === 'x2_btn_play_off.png');
        assert.ok(play);
        play.x += 25;
        writeFileSync(resolve(refDir, 'menu2.json'), JSON.stringify(menu), 'utf8');
        const outDir = join(dir, 'out');
        const run = await runProcess([resolve(here, 'render-v2.mjs'), `--ref-dir=${refDir}`, `--out=${outDir}`]);
        assert.notEqual(run.code, 0, 'offset reference must fail');
        const report = JSON.parse(readFileSync(resolve(outDir, 'render-results.json'), 'utf8'));
        assert.ok(report.failures.some((f) => String(f.label).includes('menu.play.x')), JSON.stringify(report.failures.map((f) => f.label)));
        assert.equal(report.ok, false);
        return { failureLabels: report.failures.map((f) => f.label).slice(0, 5), ms: run.ms };
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

await check('missing screenshot, stale report, missing test ID and page error are rejected', () => {
    assert.ok(normalReport);
    const missingShot = structuredClone(normalReport);
    missingShot.shots[0].path = 'test-results/v2/render/does-not-exist.png';
    const r1 = validateReport(missingShot);
    assert.equal(r1.ok, false);
    assert.ok(r1.failures.some((f) => f.label.startsWith('shot.menu')), JSON.stringify(r1.failures.map((f) => f.label)));
    const stale = structuredClone(normalReport);
    stale.generatedAt = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString();
    const r2 = validateReport(stale);
    assert.equal(r2.ok, false);
    assert.ok(r2.failures.some((f) => f.label === 'generatedAt.fresh'));
    const staleFp = structuredClone(normalReport);
    staleFp.sourceFingerprint = 'stale-fingerprint';
    const r3 = validateReport(staleFp);
    assert.equal(r3.ok, false);
    assert.ok(r3.failures.some((f) => f.label === 'sourceFingerprint'));
    const missingId = structuredClone(normalReport);
    missingId.testIds = missingId.testIds.slice(0, -1);
    const r4 = validateReport(missingId);
    assert.equal(r4.ok, false);
    assert.ok(r4.failures.some((f) => f.label.startsWith('testId.')));
    const pageErr = structuredClone(normalReport);
    pageErr.pageErrors = ['injected page error'];
    const r5 = validateReport(pageErr);
    assert.equal(r5.ok, false);
    assert.ok(r5.failures.some((f) => f.label === 'pageErrors.empty'));
    return { rejected: ['missing-screenshot', 'stale-time', 'stale-fingerprint', 'missing-test-id', 'page-error'] };
});

const summary = { schema: 'pixi-v2-render-selftest-v1', ok: failures.length === 0, results, failures, generatedAt: new Date().toISOString() };
const outPath = resolve(defaultRenderDir(), 'render-selftest.json');
mkdirSync(resolve(outPath, '..'), { recursive: true });
writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf8');
process.stdout.write(`[render-selftest] ${summary.ok ? 'PASS' : 'FAIL'} ${results.length - failures.length}/${results.length} checks; summary=${outPath}\n`);
if (!summary.ok) process.exitCode = 1;
