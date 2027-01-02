import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const projectRoot = resolve(here, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [a.replace(/^--/, ''), 'true'];
}));
const metricsDir = args['metrics-dir'] ? resolve(String(args['metrics-dir'])) : null;
const resultPath = args.result ? resolve(String(args.result)) : null;
const eventsPath = args.events ? resolve(String(args.events)) : null;
const outPath = args.out ? resolve(String(args.out)) : resolve(process.env.PIXI_V2_RESULTS_DIR ?? resolve(projectRoot, 'test-results/v2'), 'metrics-report.json');

const counterKeys = [
    'newContext', 'pageOpen', 'newPageMs', 'gotoCount', 'gotoMs', 'evaluateCalls', 'evaluateBytes', 'evaluateBytesSamples', 'evaluateMs',
    'stateReads', 'stateBytes', 'stateBytesSamples', 'stateMs', 'waitPhaseCalls', 'waitPhaseMs', 'fixedWaitCalls', 'fixedWaitMs',
    'realRenderChecks', 'realRenderFailures',
];
const perFile = new Map();
const totals = Object.fromEntries(counterKeys.map((k) => [k, 0]));
let metricSamples = 0;
if (metricsDir && existsSync(metricsDir)) {
    for (const name of readdirSync(metricsDir).filter((n) => n.endsWith('.jsonl')).sort()) {
        for (const line of readFileSync(resolve(metricsDir, name), 'utf8').split(/\r?\n/).filter(Boolean)) {
            try {
                const entry = JSON.parse(line);
                metricSamples += 1;
                const fileKey = entry.file ? basename(entry.file) : name;
                if (!perFile.has(fileKey)) perFile.set(fileKey, { file: fileKey, samples: 0, elapsedMs: 0, counters: Object.fromEntries(counterKeys.map((k) => [k, 0])) });
                const target = perFile.get(fileKey);
                target.samples += 1;
                target.elapsedMs += entry.elapsedMs ?? 0;
                for (const k of counterKeys) {
                    const v = entry.counters?.[k] ?? 0;
                    target.counters[k] = (target.counters[k] ?? 0) + v;
                    totals[k] += v;
                }
            } catch { /* ignore malformed metric line */ }
        }
    }
}

let dynamic = null;
if (resultPath && existsSync(resultPath)) {
    try { dynamic = JSON.parse(readFileSync(resultPath, 'utf8')); } catch { dynamic = null; }
}
const events = [];
if (eventsPath && existsSync(eventsPath)) {
    for (const line of readFileSync(eventsPath, 'utf8').split(/\r?\n/).filter(Boolean)) {
        try { events.push(JSON.parse(line)); } catch { /* ignore */ }
    }
}
const eventByFile = new Map();
const testDurations = [];
for (const e of events) {
    const file = e.file ? basename(e.file) : 'unknown';
    if (!eventByFile.has(file)) eventByFile.set(file, { file, tests: 0, pass: 0, fail: 0, durationMs: 0 });
    const f = eventByFile.get(file);
    f.tests += 1;
    if (e.type === 'test:pass') f.pass += 1;
    if (e.type === 'test:fail') f.fail += 1;
    const d = Number(e.durationMs ?? 0);
    f.durationMs += d;
    testDurations.push({ file, name: e.name, durationMs: d, type: e.type });
}
testDurations.sort((a, b) => b.durationMs - a.durationMs);
const fileResults = dynamic?.fileResults ?? [];
const fileRows = [];
const allFiles = new Set([...perFile.keys(), ...eventByFile.keys(), ...fileResults.map((r) => basename(r.file))]);
for (const file of [...allFiles].sort()) {
    const m = perFile.get(file);
    const e = eventByFile.get(file);
    const r = fileResults.find((x) => basename(x.file) === file);
    const counters = m?.counters ?? null;
    fileRows.push({
        file,
        tests: e?.tests ?? r?.counts?.tests ?? null,
        pass: e?.pass ?? r?.counts?.pass ?? null,
        fail: e?.fail ?? r?.counts?.fail ?? null,
        durationMs: r?.elapsedMs ?? e?.durationMs ?? null,
        metricsCollected: !!m,
        metricsSamples: m?.samples ?? 0,
        counters: counters ?? null,
        missingMetrics: counters ? [] : counterKeys,
    });
}
fileRows.sort((a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0));
const slowestFiles = fileRows.slice(0, 10);
const slowestTests = testDurations.slice(0, 10);
const workerStats = dynamic?.workerStats ?? [];
const wallMs = dynamic?.totalElapsedMs ?? null;
const busySum = workerStats.reduce((n, w) => n + (w.busyMs ?? 0), 0);
const idleSum = workerStats.reduce((n, w) => n + (w.idleMs ?? 0), 0);
const report = {
    schema: 'pixi-v2-metrics-report-v1',
    generatedAt: new Date().toISOString(),
    inputs: { metricsDir, resultPath, eventsPath },
    metricSamples,
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, metricSamples || dynamic ? v : null])),
    averages: {
        stateBytesPerSample: totals.stateBytesSamples ? totals.stateBytes / totals.stateBytesSamples : null,
        evaluateBytesPerSample: totals.evaluateBytesSamples ? totals.evaluateBytes / totals.evaluateBytesSamples : null,
    },
    missing: [
        ...(metricSamples === 0 ? ['metrics JSONL not collected for this run'] : []),
        ...(dynamic ? [] : ['worker busy/idle not collected (no dynamic result JSON)']),
        ...(events.length ? [] : ['assertion/event durations not collected (no events JSONL)']),
    ],
    wallMs,
    cumulativeFileMs: fileResults.reduce((n, r) => n + (r.elapsedMs ?? 0), 0) || null,
    workerStats,
    workerBusyMs: dynamic ? busySum : null,
    workerIdleTailMs: dynamic ? idleSum : null,
    slowestFiles,
    slowestTests,
    files: fileRows,
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
const fmt = (v) => v == null ? '—' : (typeof v === 'number' ? Math.round(v).toString() : String(v));
const bytesCell = (bytes, samples) => {
    if (bytes == null) return '—';
    if (!samples) return `${fmt(bytes)}`;
    return `${fmt(bytes)} (${fmt(samples)}次, 均值${fmt(bytes / samples)})`;
};
process.stdout.write('| 文件 | 用例 | 耗时ms | 状态读取 | 状态字节(抽样) | evaluate | eval字节(抽样) | 固定等待 | 上下文/页面 | 指标 |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---|\n');
for (const row of slowestFiles) {
    const c = row.counters;
    process.stdout.write(`| ${row.file} | ${fmt(row.tests)} | ${fmt(row.durationMs)} | ${fmt(c?.stateReads)} | ${c ? bytesCell(c.stateBytes, c.stateBytesSamples) : '—'} | ${fmt(c?.evaluateCalls)} | ${c ? bytesCell(c.evaluateBytes, c.evaluateBytesSamples) : '—'} | ${fmt(c?.fixedWaitCalls)} | ${c ? `${fmt(c.newContext)}/${fmt(c.pageOpen)}` : '—'} | ${row.metricsCollected ? '已采集' : '未采集'} |\n`);
}
if (workerStats.length) {
    process.stdout.write(`\nWorker busy=${fmt(busySum)}ms idleTail=${fmt(idleSum)}ms wall=${fmt(wallMs)}ms; files=${dynamic?.fileResults?.length ?? 0}\n`);
}
if (report.missing.length) process.stdout.write(`未采集: ${report.missing.join('; ')}\n`);
process.stdout.write(`Metrics report: ${outPath}\n`);
