import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { startWorkerFixture } from './worker-fixture.mjs';

const files = process.argv.slice(2);
const workerId = process.env.PIXI_WORKER_ID ?? '?';
const resultFile = process.env.PIXI_WORKER_RESULT_FILE;
const cachePng = process.env.PIXI_CACHE_PNG === '1';
const noBrowser = process.env.PIXI_NO_BROWSER === '1';

function parseCounts(text) {
    const counts = {};
    for (const match of text.matchAll(/^ℹ (tests|pass|fail|cancelled|skipped|todo|duration_ms) ([0-9.]+)\s*$/gm)) {
        counts[match[1]] = match[1] === 'duration_ms' ? Number(match[2]) : Number.parseInt(match[2], 10);
    }
    return counts;
}

function runFile(file, env) {
    return new Promise((resolve) => {
        const started = performance.now();
        const child = spawn(process.execPath, ['--test', file], {
            cwd: process.cwd(),
            env: { ...process.env, ...env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => {
            const text = chunk.toString();
            stdout += text;
            process.stdout.write(text);
        });
        child.stderr.on('data', (chunk) => {
            const text = chunk.toString();
            stderr += text;
            process.stderr.write(text);
        });
        child.on('error', (error) => {
            resolve({ file, code: 1, elapsedMs: Math.round(performance.now() - started), counts: {},
                error: error instanceof Error ? error.message : String(error), stdout, stderr });
        });
        child.on('close', (code) => {
            resolve({ file, code: code ?? 1, elapsedMs: Math.round(performance.now() - started),
                counts: parseCounts(stdout), stdout: undefined, stderr: undefined });
        });
    });
}

let fixture = null;
let results = [];
let fixtureError = null;
try {
    if (noBrowser) {
        process.stdout.write(`[worker ${workerId}] pure-node files=${files.length}\n`);
    } else {
        fixture = await startWorkerFixture({ cachePng });
        process.stdout.write(`[worker ${workerId}] server ${fixture.serverInfo.origin} cachePng=${cachePng} files=${files.length}\n`);
    }
    for (const file of files) {
        process.stdout.write(`\n===== [worker ${workerId}] ${file} =====\n`);
        const result = await runFile(file, fixture?.childEnv ?? {});
        results.push(result);
        process.stdout.write(`[worker ${workerId}] ${file} exit=${result.code} elapsedMs=${result.elapsedMs}\n`);
    }
} catch (error) {
    fixtureError = error instanceof Error ? error.stack ?? error.message : String(error);
    process.stderr.write(`[worker ${workerId}] fixture error: ${fixtureError}\n`);
} finally {
    if (fixture) await fixture.close();
}

const summary = {
    workerId,
    files,
    results,
    fixtureError,
    failed: fixtureError != null || results.some((r) => r.code !== 0),
};
if (resultFile) writeFileSync(resultFile, JSON.stringify(summary, null, 2), 'utf8');
const exitCode = summary.failed ? 1 : 0;
process.exitCode = exitCode;
await Promise.all([
    new Promise((resolve) => process.stdout.write('', resolve)),
    new Promise((resolve) => process.stderr.write('', resolve)),
]);
process.exit(exitCode);
