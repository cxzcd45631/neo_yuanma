import { fork } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const projectDir = resolve(here, '..', '..');
const testDir = resolve(projectDir, 'test');

function parseArgs(argv) {
    const out = {
        files: null, workers: 6, legacy: null, cachePng: true, taskTimeoutMs: 900000,
        expectedTests: null, resultOut: null, eventsOut: null, verbose: false, mode: 'dynamic',
        weightsFile: null,
    };
    for (const arg of argv) {
        if (arg.startsWith('--files=')) out.files = arg.slice('--files='.length).split(',').filter(Boolean);
        else if (arg.startsWith('--workers=')) out.workers = Number(arg.slice('--workers='.length));
        else if (arg.startsWith('--legacy=')) out.legacy = arg.slice('--legacy='.length) === '1';
        else if (arg === '--cache-png') out.cachePng = true;
        else if (arg === '--no-cache-png') out.cachePng = false;
        else if (arg.startsWith('--task-timeout-ms=')) out.taskTimeoutMs = Number(arg.slice('--task-timeout-ms='.length));
        else if (arg.startsWith('--expected-tests=')) out.expectedTests = Number(arg.slice('--expected-tests='.length));
        else if (arg.startsWith('--result-out=')) out.resultOut = arg.slice('--result-out='.length);
        else if (arg.startsWith('--events-out=')) out.eventsOut = arg.slice('--events-out='.length);
        else if (arg.startsWith('--weights-file=')) out.weightsFile = arg.slice('--weights-file='.length);
        else if (arg.startsWith('--mode=')) out.mode = arg.slice('--mode='.length);
        else if (arg === '--verbose') out.verbose = true;
        else if (arg === '--json') out.json = true;
        else if (arg.startsWith('--')) throw Error('Unknown argument: ' + arg);
        else (out.positional ??= []).push(arg);
    }
    if (!Number.isInteger(out.workers) || out.workers < 1) throw Error('--workers must be a positive integer');
    if (!Number.isFinite(out.taskTimeoutMs) || out.taskTimeoutMs < 1000) throw Error('--task-timeout-ms must be >= 1000');
    return out;
}

function needsBrowser(file) {
    const source = readFileSync(file, 'utf8');
    return /from ['"][^'"]*helpers\.mjs['"]/.test(source);
}

function discover(options) {
    if (options.files) return [...new Set(options.files.map((f) => resolve(projectDir, f)))];
    if (options.positional?.length) return [...new Set(options.positional.map((f) => resolve(projectDir, f)))];
    return readdirSync(testDir).filter((n) => n.endsWith('.test.mjs')).sort().map((n) => resolve(testDir, n));
}

function loadWeights(options) {
    const candidates = [];
    if (options.weightsFile) candidates.push(resolve(projectDir, options.weightsFile));
    candidates.push(resolve(projectDir, 'test-infra/v2/timings.json'), resolve(projectDir, 'test-infra/weights.json'));
    for (const file of candidates) {
        if (!existsSync(file)) continue;
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        if (raw && typeof raw === 'object') {
            if (options.legacy != null && raw[options.legacy ? 'legacy' : 'fast']) return raw[options.legacy ? 'legacy' : 'fast'];
            if (!Object.values(raw).some((v) => typeof v === 'number')) {
                const key = Object.keys(raw).find((k) => raw[k] && typeof raw[k] === 'object');
                if (key) return raw[key];
            }
            return raw;
        }
    }
    return {};
}

const options = parseArgs(process.argv.slice(2));
const files = discover(options);
if (!files.length) throw Error('No test files selected');
for (const file of files) if (!existsSync(file)) throw Error('Test file missing: ' + file);
const browserFiles = files.filter(needsBrowser);
const weights = loadWeights(options);
const weightOf = (file) => Number(weights[basename(file)] ?? 15000);
const tempDir = mkdtempSync(join(tmpdir(), 'pixi-v2-dynamic-'));
const eventsDir = join(tempDir, 'events');
const logsDir = join(tempDir, 'logs');
mkdirSync(eventsDir, { recursive: true });
mkdirSync(logsDir, { recursive: true });

const queue = files
    .map((file) => ({ file, weight: weightOf(file) }))
    .sort((a, b) => b.weight - a.weight || a.file.localeCompare(b.file));
const plan = queue.map((task, index) => ({
    taskId: index + 1,
    file: task.file,
    weight: task.weight,
    eventsFile: join(eventsDir, `task-${String(index + 1).padStart(3, '0')}-${basename(task.file)}.jsonl`),
    logFile: join(logsDir, `task-${String(index + 1).padStart(3, '0')}-${basename(task.file)}.log`),
}));
const pending = [...plan];
const running = new Map();
const results = new Map();
const failures = [];
const workerEvents = [];
const workerBusyMs = new Map();
const workerIdleMs = new Map();
const started = performance.now();
let workerSeq = 0;
let stopping = false;

const env = {
    ...process.env,
    PIXI_CACHE_PNG: options.cachePng ? '1' : '0',
    PIXI_NO_BROWSER: browserFiles.length ? '0' : '1',
    PIXI_V2_TASK_TIMEOUT_MS: String(options.taskTimeoutMs),
    ...(options.legacy == null ? {} : { PIXI_TEST_LEGACY: options.legacy ? '1' : '0' }),
};

function spawnWorker() {
    const id = ++workerSeq;
    const worker = fork(resolve(here, 'dynamic-worker.mjs'), [], {
        cwd: projectDir,
        env: { ...env, PIXI_WORKER_ID: String(id) },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    const state = { id, worker, ready: false, current: null, idleSince: performance.now(), exited: false, log: join(logsDir, `worker-${id}.log`) };
    let logText = '';
    worker.stdout.on('data', (chunk) => {
        logText += chunk.toString();
        if (options.verbose) process.stdout.write(chunk);
    });
    worker.stderr.on('data', (chunk) => {
        logText += chunk.toString();
        if (options.verbose) process.stderr.write(chunk);
    });
    worker.on('message', (message) => onWorkerMessage(state, message));
    worker.on('error', (error) => {
        failures.push({ kind: 'worker-error', workerId: id, error: error instanceof Error ? error.message : String(error) });
    });
    worker.on('exit', (code, signal) => {
        state.exited = true;
        writeFileSync(state.log, logText, 'utf8');
        if (state.current) {
            const task = state.current.task;
            clearTimeout(state.current.timer);
            failures.push({ kind: 'worker-crash', workerId: id, taskId: task.taskId, file: task.file,
                code, signal, message: 'worker exited before reporting task result' });
            running.delete(id);
            results.set(task.taskId, { taskId: task.taskId, file: task.file, code: code ?? 1, elapsedMs: 0,
                counts: {}, eventsFile: task.eventsFile, crashed: true, error: `worker exited ${code ?? signal}` });
            state.current = null;
            recordIdle(state);
        }
        if (!stopping && (pending.length > 0 || running.size < Math.min(options.workers, files.length))) {
            if (pending.length > 0) spawnWorker();
        }
    });
    worker.once('message', function first(message) {
        if (message?.type === 'ready') {
            state.ready = true;
            state.idleSince = performance.now();
            dispatch(state);
        }
    });
    return state;
}

function recordIdle(state) {
    if (state.idleSince != null) {
        workerIdleMs.set(state.id, (workerIdleMs.get(state.id) ?? 0) + (performance.now() - state.idleSince));
        state.idleSince = null;
    }
}

function dispatch(state) {
    if (state.exited || !state.ready || state.current) return;
    const task = pending.shift();
    if (!task) {
        if (running.size === 0) stopAll();
        return;
    }
    if (state.idleSince != null) {
        workerIdleMs.set(state.id, (workerIdleMs.get(state.id) ?? 0) + (performance.now() - state.idleSince));
        state.idleSince = null;
    }
    const startedTask = performance.now();
    const timer = setTimeout(() => {
        if (state.current?.task.taskId !== task.taskId) return;
        failures.push({ kind: 'task-watchdog', workerId: state.id, taskId: task.taskId, file: task.file,
            message: `parent watchdog fired after ${options.taskTimeoutMs + 30000}ms` });
        running.delete(state.id);
        results.set(task.taskId, { taskId: task.taskId, file: task.file, code: 124, elapsedMs: Math.round(performance.now() - startedTask),
            counts: {}, eventsFile: task.eventsFile, timeout: true, error: 'parent watchdog timeout' });
        state.current = null;
        try { state.worker.kill(); } catch { /* ignore */ }
        if (pending.length > 0) spawnWorker();
        else if (running.size === 0) stopAll();
    }, options.taskTimeoutMs + 30000);
    state.current = { task, timer, startedAt: startedTask };
    running.set(state.id, state.current);
    state.worker.send({ type: 'run', task: { ...task, timeoutMs: options.taskTimeoutMs } });
}

function onWorkerMessage(state, message) {
    if (!message) return;
    if (message.type === 'ready') {
        state.ready = true;
        state.idleSince = performance.now();
        dispatch(state);
        return;
    }
    if (message.type === 'fatal') {
        failures.push({ kind: 'worker-fatal', workerId: state.id, error: message.error });
        return;
    }
    if (message.type === 'stopped') return;
    if (message.type !== 'result') return;
    const current = state.current;
    if (!current) {
        failures.push({ kind: 'duplicate-or-unknown-result', workerId: state.id, taskId: message.taskId,
            file: message.result?.file ?? null, message: 'result arrived with no running task' });
        return;
    }
    if (message.taskId !== current.task.taskId) {
        failures.push({ kind: 'duplicate-or-unknown-result', workerId: state.id, taskId: message.taskId,
            file: message.result?.file ?? null, message: `expected task ${current.task.taskId}` });
        return;
    }
    clearTimeout(current.timer);
    const task = current.task;
    const elapsed = Math.round(performance.now() - current.startedAt);
    workerBusyMs.set(state.id, (workerBusyMs.get(state.id) ?? 0) + elapsed);
    state.current = null;
    running.delete(state.id);
    state.idleSince = performance.now();
    const result = { taskId: task.taskId, ...message.result, elapsedMs: message.result?.elapsedMs ?? elapsed };
    if (results.has(task.taskId)) {
        failures.push({ kind: 'duplicate-result', workerId: state.id, taskId: task.taskId, file: task.file });
    } else {
        results.set(task.taskId, result);
    }
    if (options.verbose || result.code !== 0 || result.error) {
        process.stdout.write(`[v2 ${state.id}] ${basename(task.file)} code=${result.code} tests=${result.counts?.tests ?? 0} fail=${result.counts?.fail ?? 0} ${elapsed}ms\n`);
    }
    dispatch(state);
}

function stopAll() {
    if (stopping) return;
    stopping = true;
    for (const state of [...workers]) {
        if (state.exited) continue;
        recordIdle(state);
        try { state.worker.send({ type: 'stop' }); } catch { /* ignore */ }
        const timer = setTimeout(() => { try { state.worker.kill(); } catch { /* ignore */ } }, 5000);
        state.worker.once('exit', () => clearTimeout(timer));
    }
}

const workers = [];
const initialWorkers = Math.min(options.workers, files.length);
for (let i = 0; i < initialWorkers; i++) workers.push(spawnWorker());

await new Promise((resolveDone) => {
    const check = setInterval(() => {
        if (pending.length === 0 && running.size === 0 && [...workers].every((w) => w.exited || !w.current)) {
            if (!stopping) stopAll();
        }
        if (stopping && [...workers].every((w) => w.exited)) {
            clearInterval(check);
            resolveDone();
        }
    }, 50);
});

const totalElapsed = performance.now() - started;
for (const task of plan) {
    const result = results.get(task.taskId);
    if (!result) {
        failures.push({ kind: 'missing-result', taskId: task.taskId, file: task.file });
        continue;
    }
    if (result.code !== 0) failures.push({ kind: 'file-exit', taskId: task.taskId, file: task.file, code: result.code, error: result.error ?? null });
    if (result.error && !result.crashed) failures.push({ kind: 'file-error', taskId: task.taskId, file: task.file, error: result.error });
    if (result.timeout) failures.push({ kind: 'task-timeout', taskId: task.taskId, file: task.file });
    if (!existsSync(task.eventsFile)) {
        failures.push({ kind: 'events-missing', taskId: task.taskId, file: task.file });
    } else {
        const lines = readFileSync(task.eventsFile, 'utf8').split(/\r?\n/).filter(Boolean);
        const parsed = [];
        for (const line of lines) {
            try { parsed.push(JSON.parse(line)); } catch { failures.push({ kind: 'events-malformed', taskId: task.taskId, file: task.file }); }
        }
        if (parsed.length !== (result.counts?.tests ?? 0)) {
            failures.push({ kind: 'event-count-mismatch', taskId: task.taskId, file: task.file,
                events: parsed.length, reported: result.counts?.tests ?? 0 });
        }
    }
    if (result.code === 0) {
        const c = result.counts ?? {};
        if ((c.tests ?? 0) === 0) failures.push({ kind: 'zero-tests', taskId: task.taskId, file: task.file });
        if ((c.fail ?? 0) > 0) failures.push({ kind: 'test-failed', taskId: task.taskId, file: task.file, fail: c.fail });
        if ((c.skipped ?? 0) > 0) failures.push({ kind: 'test-skipped', taskId: task.taskId, file: task.file, skipped: c.skipped });
        if ((c.todo ?? 0) > 0) failures.push({ kind: 'test-todo', taskId: task.taskId, file: task.file, todo: c.todo });
        if ((c.cancelled ?? 0) > 0) failures.push({ kind: 'test-cancelled', taskId: task.taskId, file: task.file, cancelled: c.cancelled });
    }
}
const executedFiles = new Set([...results.values()].map((r) => r.file));
if (executedFiles.size !== files.length) failures.push({ kind: 'missing-files', executed: executedFiles.size, planned: files.length });
for (const file of files) if (!executedFiles.has(file)) failures.push({ kind: 'missing-file', file });
if (results.size !== plan.length) failures.push({ kind: 'result-count', results: results.size, planned: plan.length });

let tests = 0, passed = 0, failed = 0, skipped = 0, cancelled = 0, todo = 0;
const fileResults = [];
for (const task of plan) {
    const r = results.get(task.taskId);
    if (!r) continue;
    const c = r.counts ?? {};
    tests += c.tests ?? 0; passed += c.pass ?? 0; failed += c.fail ?? 0;
    skipped += c.skipped ?? 0; cancelled += c.cancelled ?? 0; todo += c.todo ?? 0;
    fileResults.push({ workerId: r.workerId ?? null, file: r.file, elapsedMs: r.elapsedMs, code: r.code, counts: c,
        timeout: !!r.timeout, crashed: !!r.crashed, error: r.error ?? null });
}
if (failed > 0) failures.push({ kind: 'tests-failed', failed });
if (skipped > 0) failures.push({ kind: 'tests-skipped', skipped });
if (options.expectedTests != null && tests !== options.expectedTests)
    failures.push({ kind: 'test-count', tests, expected: options.expectedTests });

let eventsOut = options.eventsOut;
if (!eventsOut) eventsOut = join(tempDir, 'events.jsonl');
const allEvents = [];
for (const task of plan) {
    if (!existsSync(task.eventsFile)) continue;
    for (const line of readFileSync(task.eventsFile, 'utf8').split(/\r?\n/).filter(Boolean)) {
        try {
            const entry = JSON.parse(line);
            allEvents.push({ ...entry, file: entry.file ?? task.file });
        } catch { /* already reported */ }
    }
}
writeFileSync(eventsOut, allEvents.map((e) => JSON.stringify(e)).join('\n') + (allEvents.length ? '\n' : ''), 'utf8');

const summary = {
    schema: 'pixi-v2-dynamic-run-v1',
    mode: options.mode,
    legacy: options.legacy,
    cachePng: options.cachePng,
    workers: initialWorkers,
    plannedFiles: files.length,
    executedFiles: fileResults.length,
    tests, passed, failed, skipped, cancelled, todo,
    totalElapsedMs: Math.round(totalElapsed),
    workerStats: [...new Set([...workerBusyMs.keys(), ...workerIdleMs.keys()])].sort((a, b) => a - b).map((id) => ({
        workerId: id,
        busyMs: Math.round(workerBusyMs.get(id) ?? 0),
        idleMs: Math.round(workerIdleMs.get(id) ?? 0),
    })),
    failures,
    fileResults,
    eventsOut,
    tempDir,
    plan: plan.map((t) => ({ taskId: t.taskId, file: t.file, weight: t.weight })),
};
const resultOut = options.resultOut ?? join(tempDir, 'result.json');
let tempDirCleaned = false;
if (failures.length === 0 && !options.keepTemp && !resultOut.startsWith(tempDir) && !eventsOut.startsWith(tempDir)) {
    try {
        rmSync(tempDir, { recursive: true, force: true });
        tempDirCleaned = true;
    } catch { /* best effort cleanup on success */ }
}
summary.tempDirCleaned = tempDirCleaned;
writeFileSync(resultOut, JSON.stringify(summary, null, 2), 'utf8');

process.stdout.write('\nV2 dynamic summary\n');
process.stdout.write(`Workers: ${initialWorkers}; files=${files.length}; tests=${tests}; pass=${passed}; fail=${failed}; skipped=${skipped}; duration=${(totalElapsed / 1000).toFixed(1)}s\n`);
process.stdout.write(`Result: ${resultOut}\nEvents: ${eventsOut}\nLogs: ${tempDir}\n`);
if (failures.length) {
    process.stdout.write('Failures:\n');
    for (const f of failures.slice(0, 30)) process.stdout.write(`  - ${JSON.stringify(f)}\n`);
    process.exitCode = 1;
} else {
    process.stdout.write(`PASS: ${tests}/${tests} tests, ${files.length} files, 0 failures, 0 skipped\n`);
}
if (options.json) process.stdout.write(JSON.stringify({ resultOut, eventsOut, tests, failed, failures: failures.length }) + '\n');
process.exit(process.exitCode ?? 0);
