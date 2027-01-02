import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(here, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const modes = String(args.modes ?? 'unit,engine').split(',').map((s) => s.trim()).filter(Boolean);
const repeats = Number(args.repeat ?? args.repeats ?? 1);
const workers = args.workers != null ? Number(args.workers) : null;
const timeoutMs = Number(args['timeout-ms'] ?? 3600000);
const legacyOverride = args.legacy != null ? String(args.legacy) : null;
const slowFile = String(args['slow-file'] ?? 'test/combat-r3-default-seed-sweep.test.mjs');
const newSlowFile = String(args['new-slow-file'] ?? 'test/v2/engine-seed-sweep.test.mjs');
const baseRef = args.base ? String(args.base) : null;
const affectedFiles = args.files ? String(args.files) : null;
const runId = args.runId ? String(args.runId) : `bench-${Date.now()}`;
const outDir = resolve(args.outdir ? String(args.outdir) : resolve(process.env.PIXI_V2_RESULTS_DIR ?? resolve(projectRoot, 'test-results/v2'), 'bench', runId));
mkdirSync(outDir, { recursive: true });
const outPath = args.out ? resolve(String(args.out)) : join(outDir, 'bench-results.json');

const MODE_DEFS = {
    unit: { kind: 'v2', layer: 'unit', label: 'L1 unit (Node)' },
    engine: { kind: 'v2', layer: 'engine', label: 'L2 engine (Node)' },
    daily: { kind: 'v2', layer: 'daily', label: 'L4 daily logic+fast browser' },
    l4: { kind: 'v2', layer: 'daily', label: 'L4 daily logic+fast browser' },
    full: { kind: 'v2', layer: 'full', label: 'L5 full real render' },
    l5: { kind: 'v2', layer: 'full', label: 'L5 full real render' },
    affected: { kind: 'v2', layer: 'affected', label: 'L3 affected selection' },
    old0: { kind: 'old-full', legacy: '0', label: 'old test:full:fast legacy=0 (fast)' },
    old1: { kind: 'old-full', legacy: '1', label: 'old test:full:fast legacy=1 (real render)' },
    'old-slow': { kind: 'old-slow', legacy: legacyOverride ?? '1', label: 'old slow browser file' },
    'new-slow': { kind: 'new-slow', legacy: '0', label: 'new Node seed-sweep file' },
};

function runCommand(command, cmdArgs, env, logFile) {
    return new Promise((resolveRun) => {
        const started = performance.now();
        const child = spawn(command, cmdArgs, { cwd: projectRoot, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } }, timeoutMs);
        child.stdout.on('data', (d) => { stdout += d.toString(); });
        child.stderr.on('data', (d) => { stderr += d.toString(); });
        child.on('error', (error) => {
            clearTimeout(timer);
            writeFileSync(logFile, stdout + '\n' + stderr + '\nERROR: ' + error.message + '\n', 'utf8');
            resolveRun({ code: 1, stdout, stderr, ms: Math.round(performance.now() - started), error: error.message });
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            writeFileSync(logFile, stdout + '\n--- STDERR ---\n' + stderr + '\nEXIT=' + (code ?? 1) + '\n', 'utf8');
            resolveRun({ code: code ?? 1, stdout, stderr, ms: Math.round(performance.now() - started), error: null });
        });
    });
}

async function runOnce(mode, repeat) {
    const def = MODE_DEFS[mode];
    if (!def) throw Error(`Unknown benchmark mode: ${mode}`);
    const logFile = join(outDir, `${mode}-run${repeat}.log`);
    const resultFile = join(outDir, `${mode}-run${repeat}-result.json`);
    const eventsFile = join(outDir, `${mode}-run${repeat}-events.jsonl`);
    let run;
    let tests = null, passed = null, failed = null, skipped = null;
    if (def.kind === 'v2') {
        const cmdArgs = [resolve(here, 'run-v2.mjs'), `--layer=${def.layer}`, `--result-out=${resultFile}`, `--events-out=${eventsFile}`];
        if (workers != null) cmdArgs.push(`--workers=${workers}`);
        if (def.layer === 'affected') {
            if (baseRef) cmdArgs.push(`--base=${baseRef}`);
            if (affectedFiles) cmdArgs.push(`--files=${affectedFiles}`);
        }
        run = await runCommand(process.execPath, cmdArgs, {}, logFile);
        if (existsSync(resultFile)) {
            try {
                const summary = JSON.parse(readFileSync(resultFile, 'utf8'));
                tests = summary.tests ?? null; passed = summary.passed ?? null; failed = summary.failed ?? null; skipped = summary.skipped ?? null;
            } catch { /* keep null */ }
        }
    } else if (def.kind === 'old-full') {
        const cmdArgs = [resolve(projectRoot, 'test-infra/run-shards.mjs')];
        if (workers != null) cmdArgs.push(`--workers=${workers}`);
        run = await runCommand(process.execPath, cmdArgs, { PIXI_TEST_LEGACY: def.legacy }, logFile);
        const m = run.stdout.match(/Logs:\s*(.+)/);
        if (m) {
            const summaryPath = join(m[1].trim(), 'summary.json');
            if (existsSync(summaryPath)) {
                try {
                    const summary = JSON.parse(readFileSync(summaryPath, 'utf8'));
                    tests = summary.tests ?? null; passed = summary.passed ?? null; failed = summary.failed ?? null; skipped = summary.skipped ?? null;
                } catch { /* keep null */ }
            }
        }
    } else if (def.kind === 'old-slow') {
        const cmdArgs = ['--test', '--test-reporter=./test-infra/v2/reporter.mjs', resolve(projectRoot, slowFile)];
        run = await runCommand(process.execPath, cmdArgs, { PIXI_TEST_LEGACY: def.legacy, PIXI_V2_EVENTS_FILE: eventsFile }, logFile);
        if (existsSync(eventsFile)) {
            const lines = readFileSync(eventsFile, 'utf8').split(/\r?\n/).filter(Boolean);
            tests = lines.length;
            passed = lines.filter((l) => l.includes('"type":"test:pass"')).length;
            failed = lines.filter((l) => l.includes('"type":"test:fail"')).length;
            skipped = lines.filter((l) => l.includes('"skip":true')).length;
        }
    } else if (def.kind === 'new-slow') {
        const cmdArgs = ['--test', '--test-reporter=./test-infra/v2/reporter.mjs', resolve(projectRoot, newSlowFile)];
        run = await runCommand(process.execPath, cmdArgs, { PIXI_TEST_LEGACY: def.legacy, PIXI_V2_EVENTS_FILE: eventsFile }, logFile);
        if (existsSync(eventsFile)) {
            const lines = readFileSync(eventsFile, 'utf8').split(/\r?\n/).filter(Boolean);
            tests = lines.length;
            passed = lines.filter((l) => l.includes('"type":"test:pass"')).length;
            failed = lines.filter((l) => l.includes('"type":"test:fail"')).length;
            skipped = lines.filter((l) => l.includes('"skip":true')).length;
        }
    }
    return {
        mode, label: def.label, repeat, exitCode: run.code, durationMs: run.ms, tests, passed, failed, skipped,
        logFile, resultFile: def.kind === 'v2' ? resultFile : null, eventsFile: def.kind === 'v2' || def.kind === 'old-slow' || def.kind === 'new-slow' ? eventsFile : null,
        error: run.error,
    };
}

const runs = [];
for (const mode of modes) {
    for (let repeat = 1; repeat <= repeats; repeat++) {
        process.stdout.write(`[bench] ${mode} run ${repeat}/${repeats}...\n`);
        const result = await runOnce(mode, repeat);
        runs.push(result);
        process.stdout.write(`[bench] ${mode} run ${repeat}: exit=${result.exitCode} duration=${(result.durationMs / 1000).toFixed(1)}s tests=${result.tests ?? '—'}\n`);
    }
}
function median(values) {
    const v = values.filter((x) => typeof x === 'number').sort((a, b) => a - b);
    if (!v.length) return null;
    const mid = Math.floor(v.length / 2);
    return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}
const modeSummaries = modes.map((mode) => {
    const list = runs.filter((r) => r.mode === mode);
    const durations = list.map((r) => r.durationMs);
    return {
        mode, label: MODE_DEFS[mode].label, runs: list.length,
        exitCodes: list.map((r) => r.exitCode), allPassed: list.every((r) => r.exitCode === 0),
        medianMs: median(durations), minMs: durations.length ? Math.min(...durations) : null, maxMs: durations.length ? Math.max(...durations) : null,
        tests: list[0]?.tests ?? null, passed: list[0]?.passed ?? null, failed: list[0]?.failed ?? null,
        failuresRetained: list.filter((r) => r.exitCode !== 0).map((r) => ({ repeat: r.repeat, exitCode: r.exitCode, logFile: r.logFile })),
    };
});
const report = {
    schema: 'pixi-v2-bench-v1',
    generatedAt: new Date().toISOString(),
    runId, modes, repeats, workers, legacyOverride, slowFile, newSlowFile,
    environment: { node: process.version, platform: process.platform, arch: process.arch, cpus: (await import('node:os')).cpus().length, memoryGB: Math.round((await import('node:os')).totalmem() / (1024 ** 3)) },
    outDir, runs, summaries: modeSummaries,
};
writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
process.stdout.write('\n| 模式 | 重复 | 退出码 | 中位数ms | 最小/最大ms | 用例 | 通过/失败 | 失败日志保留 |\n|---|---:|---|---:|---|---:|---|---|\n');
for (const s of modeSummaries) {
    process.stdout.write(`| ${s.label} (${s.mode}) | ${s.runs} | ${s.exitCodes.join(',')} | ${s.medianMs ?? '—'} | ${s.minMs ?? '—'}/${s.maxMs ?? '—'} | ${s.tests ?? '—'} | ${s.passed ?? '—'}/${s.failed ?? '—'} | ${s.failuresRetained.length ? s.failuresRetained.map((f) => basename(f.logFile)).join(',') : '无'} |\n`);
}
process.stdout.write(`Bench JSON: ${outPath}\nLogs: ${outDir}\n`);
if (runs.some((r) => r.exitCode !== 0)) process.exitCode = 1;
