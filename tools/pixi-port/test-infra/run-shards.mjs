import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const here = fileURLToPath(new URL('.', import.meta.url));
const projectDir = resolve(here, '..');
const testDir = resolve(projectDir, 'test');

function parseArgs(argv) {
    const out = { workers: 4, cachePng: true, category: null, expectedTests: null, verbose: false };
    for (const arg of argv) {
        if (arg === '--no-cache-png') out.cachePng = false;
        else if (arg === '--cache-png') out.cachePng = true;
        else if (arg.startsWith('--workers=')) out.workers = Number(arg.slice('--workers='.length));
        else if (arg.startsWith('--category=')) out.category = arg.slice('--category='.length);
        else if (arg.startsWith('--expected-tests=')) out.expectedTests = Number(arg.slice('--expected-tests='.length));
        else throw Error(`Unknown argument: ${arg}`);
    }
    if (!Number.isInteger(out.workers) || out.workers < 1) throw Error('--workers must be a positive integer');
    if (out.expectedTests != null && (!Number.isInteger(out.expectedTests) || out.expectedTests < 0))
        throw Error('--expected-tests must be a non-negative integer');
    return out;
}

function discoverFiles(options) {
    if (options.category) {
        const categories = JSON.parse(readFileSync(resolve(here, 'categories.json'), 'utf8'));
        const entries = categories[options.category];
        if (!entries) throw Error(`Unknown category: ${options.category}`);
        const files = entries.map((entry) => resolve(projectDir, entry));
        for (const file of files) if (!existsSync(file)) throw Error(`Category file missing: ${file}`);
        return [...new Set(files)];
    }
    const files = readdirSync(testDir)
        .filter((name) => name.endsWith('.test.mjs'))
        .sort()
        .map((name) => resolve(testDir, name));
    if (files.length === 0) throw Error('No test/*.test.mjs files found');
    return files;
}

function assignBalanced(files, weights, workerCount) {
    const load = Array.from({ length: workerCount }, () => 0);
    const shards = Array.from({ length: workerCount }, () => []);
    const sorted = [...files].sort((a, b) => {
        const wa = weights[basename(a)] ?? 15000;
        const wb = weights[basename(b)] ?? 15000;
        return wb - wa || a.localeCompare(b);
    });
    for (const file of sorted) {
        let target = 0;
        for (let i = 1; i < workerCount; i++) if (load[i] < load[target]) target = i;
        shards[target].push(file);
        load[target] += weights[basename(file)] ?? 15000;
    }
    return { shards, load };
}

function needsBrowser(file) {
    const source = readFileSync(file, 'utf8');
    return /from ['"][^'"]*helpers\.mjs['"]/.test(source);
}

function prefixLines(stream, prefix, logStream, echo, onText) {
    let buffer = '';
    stream.on('data', (chunk) => {
        const text = chunk.toString();
        buffer += text;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
            const out = `${prefix}${line}\n`;
            if (echo) process.stdout.write(out);
            logStream.write(out);
            onText?.(line);
        }
    });
    stream.on('end', () => {
        if (buffer) {
            const out = `${prefix}${buffer}\n`;
            if (echo) process.stdout.write(out);
            logStream.write(out);
            onText?.(buffer);
        }
    });
}

const options = parseArgs(process.argv.slice(2));
const weights = JSON.parse(readFileSync(resolve(here, 'weights.json'), 'utf8'));
const files = discoverFiles(options);
const expectedTests = options.expectedTests ?? (options.category ? null : 350);
const workerCount = Math.min(options.workers, files.length);
const { shards, load } = assignBalanced(files, weights, workerCount);
const assigned = shards.flat();
if (assigned.length !== files.length || new Set(assigned).size !== files.length ||
    files.some((file) => !assigned.includes(file))) {
    throw Error('Shard assignment lost or duplicated test files');
}

const logDir = mkdtempSync(join(tmpdir(), 'pixi-port-test-'));
const started = performance.now();
process.stdout.write(`Test shards: workers=${workerCount} files=${files.length} cachePng=${options.cachePng} category=${options.category ?? 'full'} verbose=${options.verbose}\n`);
process.stdout.write(`Logs: ${logDir}\n`);
process.stdout.write('Shard assignment:\n');
for (let i = 0; i < workerCount; i++) {
    process.stdout.write(`  worker ${i + 1} load=${load[i]}ms files=${shards[i].map((f) => basename(f)).join(', ')}\n`);
}

const logStreams = [];
const workers = shards.map((shardFiles, index) => {
    const workerId = index + 1;
    const browserNeeded = shardFiles.some(needsBrowser);
    const resultFile = join(logDir, `worker-${workerId}.json`);
    const logFile = join(logDir, `worker-${workerId}.log`);
    const logStream = createWriteStream(logFile);
    logStreams.push(logStream);
    const child = spawn(process.execPath, [resolve(here, 'run-worker.mjs'), ...shardFiles], {
        cwd: projectDir,
        env: {
            ...process.env,
            PIXI_WORKER_ID: String(workerId),
            PIXI_WORKER_RESULT_FILE: resultFile,
            PIXI_CACHE_PNG: options.cachePng ? '1' : '0',
            PIXI_NO_BROWSER: browserNeeded ? '0' : '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const startedAt = performance.now();
    prefixLines(child.stdout, `[w${workerId}] `, logStream, options.verbose);
    prefixLines(child.stderr, `[w${workerId}:err] `, logStream, options.verbose);
    const done = new Promise((resolveDone) => {
        child.on('error', (error) => {
            resolveDone({ workerId, exitCode: 1, elapsedMs: Math.round(performance.now() - startedAt),
                error: error instanceof Error ? error.message : String(error), resultFile });
        });
        child.on('close', (code) => {
            logStream.end();
            resolveDone({ workerId, exitCode: code ?? 1, elapsedMs: Math.round(performance.now() - startedAt),
                error: null, resultFile });
        });
    });
    return done;
});

const workerRuns = await Promise.all(workers);
await Promise.all(logStreams.map((stream) => new Promise((resolve) => {
    if (stream.closed) resolve();
    else stream.once('close', resolve);
})));
const totalElapsed = performance.now() - started;
const failures = [];
const fileResults = [];
let tests = 0, passed = 0, failed = 0, skipped = 0, cancelled = 0, todo = 0;
const workerSummaries = [];
for (const run of workerRuns) {
    if (run.exitCode !== 0) failures.push(`worker ${run.workerId} exited with ${run.exitCode}`);
    let summary = null;
    if (existsSync(run.resultFile)) {
        summary = JSON.parse(readFileSync(run.resultFile, 'utf8'));
    } else {
        failures.push(`worker ${run.workerId} did not write result file`);
    }
    if (summary?.fixtureError) failures.push(`worker ${run.workerId} fixture error: ${summary.fixtureError}`);
    const workerFiles = summary?.results ?? [];
    let wTests = 0, wPassed = 0, wFailed = 0, wSkipped = 0;
    for (const result of workerFiles) {
        const c = result.counts ?? {};
        if (result.code !== 0) failures.push(`${basename(result.file)} exited with ${result.code}`);
        if (result.error) failures.push(`${basename(result.file)}: ${result.error}`);
        const t = c.tests ?? 0;
        const p = c.pass ?? 0;
        const f = c.fail ?? 0;
        const s = c.skipped ?? 0;
        const ca = c.cancelled ?? 0;
        const to = c.todo ?? 0;
        tests += t; passed += p; failed += f; skipped += s; cancelled += ca; todo += to;
        wTests += t; wPassed += p; wFailed += f; wSkipped += s;
        if (f > 0) failures.push(`${basename(result.file)} reported ${f} failed tests`);
        if (t === 0) failures.push(`${basename(result.file)} reported 0 tests`);
        fileResults.push({ workerId: run.workerId, file: result.file, elapsedMs: result.elapsedMs,
            code: result.code, counts: c });
    }
    if (summary) {
        const expectedWorkerFiles = shards[run.workerId - 1];
        if (workerFiles.length !== expectedWorkerFiles.length)
            failures.push(`worker ${run.workerId} executed ${workerFiles.length}/${expectedWorkerFiles.length} files`);
        const names = new Set(workerFiles.map((r) => resolve(r.file)));
        for (const file of expectedWorkerFiles) if (!names.has(resolve(file)))
            failures.push(`worker ${run.workerId} missed ${basename(file)}`);
    }
    workerSummaries.push({ workerId: run.workerId, elapsedMs: run.elapsedMs,
        files: workerFiles.length, tests: wTests, passed: wPassed, failed: wFailed, skipped: wSkipped,
        exitCode: run.exitCode });
}
if (fileResults.length !== files.length) failures.push(`executed ${fileResults.length}/${files.length} test files`);
if (failed > 0) failures.push(`${failed} test(s) failed`);
if (skipped > 0) failures.push(`${skipped} test(s) skipped`);
if (cancelled > 0) failures.push(`${cancelled} test(s) cancelled`);
if (todo > 0) failures.push(`${todo} test(s) todo`);
if (expectedTests != null && tests !== expectedTests)
    failures.push(`test count ${tests} != expected ${expectedTests}`);

process.stdout.write('\nSummary\n');
process.stdout.write(`Title: ${options.category ? `Category regression (${options.category})` : 'Full fast regression'}\n`);
process.stdout.write(`Workers: ${workerCount}\n`);
process.stdout.write(`Files: ${files.length}\n`);
process.stdout.write(`Tests: ${tests}\n`);
process.stdout.write(`Passed: ${passed}\n`);
process.stdout.write(`Failed: ${failed}\n`);
process.stdout.write(`Skipped: ${skipped}\n`);
process.stdout.write(`Duration: ${(totalElapsed / 1000).toFixed(1)}s\n`);
process.stdout.write('Worker timings:\n');
for (const w of workerSummaries) {
    process.stdout.write(`  worker ${w.workerId}: ${(w.elapsedMs / 1000).toFixed(1)}s files=${w.files} tests=${w.tests} passed=${w.passed} failed=${w.failed} skipped=${w.skipped} exit=${w.exitCode}\n`);
}
process.stdout.write('File timings:\n');
for (const r of fileResults.sort((a, b) => b.elapsedMs - a.elapsedMs)) {
    process.stdout.write(`  w${r.workerId} ${basename(r.file)} ${(r.elapsedMs / 1000).toFixed(1)}s tests=${r.counts.tests ?? 0} pass=${r.counts.pass ?? 0} fail=${r.counts.fail ?? 0}\n`);
}
if (failures.length) {
    process.stdout.write('Failures:\n');
    for (const failure of failures) process.stdout.write(`  - ${failure}\n`);
    process.stderr.write(`Test run failed (${failures.length} issue(s)); logs: ${logDir}\n`);
    process.exitCode = 1;
} else {
    process.stdout.write(`PASS: ${tests}/${tests} tests, ${files.length} files, 0 failures, 0 skipped\n`);
}
writeFileSync(join(logDir, 'summary.json'), JSON.stringify({
    options, files, shards: shards.map((s) => s.map((f) => basename(f))),
    workerSummaries, fileResults, tests, passed, failed, skipped, cancelled, todo,
    totalElapsedMs: Math.round(totalElapsed), failures,
}, null, 2), 'utf8');
const exitCode = failures.length ? 1 : 0;
process.exitCode = exitCode;
await Promise.all([
    new Promise((resolve) => process.stdout.write('', resolve)),
    new Promise((resolve) => process.stderr.write('', resolve)),
]);
process.exit(exitCode);
