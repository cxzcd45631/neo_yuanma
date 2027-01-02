import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { startWorkerFixture } from '../worker-fixture.mjs';

const workerId = process.env.PIXI_WORKER_ID ?? '?';
const cachePng = process.env.PIXI_CACHE_PNG !== '0';
const taskTimeoutMs = Number(process.env.PIXI_V2_TASK_TIMEOUT_MS ?? 900000);
const crashHook = process.env.PIXI_V2_SELFTEST_CRASH_WORKER ?? '';
const duplicateHook = process.env.PIXI_V2_SELFTEST_DUPLICATE_RESULT ?? '';
const hangHook = process.env.PIXI_V2_SELFTEST_HANG_WORKER ?? '';
const eventMismatchHook = process.env.PIXI_V2_SELFTEST_EVENT_MISMATCH ?? '';
let fixture = null;
let current = null;
let stopped = false;

function summarizeEvents(file, taskFile = null) {
    const raw = existsSync(file) ? readFileSync(file, 'utf8') : '';
    const lines = raw
        .split(String.fromCharCode(10))
        .map((line) => (line.endsWith(String.fromCharCode(13)) ? line.slice(0, -1) : line))
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .filter((line) => {
            if (!taskFile || !line.name || !String(line.name).endsWith('.test.mjs')) return true;
            try { return resolve(process.cwd(), line.name) !== resolve(taskFile); } catch { return true; }
        });
    const counts = { tests: lines.length, pass: 0, fail: 0, skipped: 0, todo: 0, cancelled: 0 };
    for (const line of lines) {
        if (line.type === 'test:pass') {
            if (line.skip) counts.skipped += 1;
            else if (line.todo) counts.todo += 1;
            else counts.pass += 1;
        } else if (line.type === 'test:fail') counts.fail += 1;
    }
    return counts;
}

function runTask(task) {
    return new Promise((resolveTask) => {
        if (crashHook && task.file.endsWith(crashHook)) {
            process.exit(42);
        }
        const started = performance.now();
        if (hangHook && task.file.endsWith(hangHook)) {
            const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
            let timedOut = false;
            const timer = setTimeout(() => {
                timedOut = true;
                try { child.kill(); } catch { /* already gone */ }
            }, task.timeoutMs ?? taskTimeoutMs);
            child.on('close', () => {
                clearTimeout(timer);
                resolveTask({
                    file: task.file,
                    code: timedOut ? 124 : 1,
                    elapsedMs: Math.round(performance.now() - started),
                    counts: summarizeEvents(task.eventsFile, task.file),
                    eventsFile: task.eventsFile,
                    timeout: timedOut,
                    error: timedOut ? `task timeout after ${task.timeoutMs ?? taskTimeoutMs}ms` : null,
                });
            });
            return;
        }
        const child = spawn(process.execPath, ['--test', '--test-reporter=./test-infra/v2/reporter.mjs', task.file], {
            cwd: process.cwd(),
            env: {
                ...process.env,
                ...(fixture?.childEnv ?? {}),
                PIXI_V2_EVENTS_FILE: task.eventsFile,
                PIXI_V2_TASK_FILE: task.file,
            },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            try { child.kill(); } catch { /* already gone */ }
        }, task.timeoutMs ?? taskTimeoutMs);
        child.stdout.on('data', (chunk) => process.stdout.write(chunk.toString()));
        child.stderr.on('data', (chunk) => process.stderr.write(chunk.toString()));
        child.on('error', (error) => {
            clearTimeout(timer);
            resolveTask({ file: task.file, code: 1, elapsedMs: Math.round(performance.now() - started),
                counts: summarizeEvents(task.eventsFile, task.file), eventsFile: task.eventsFile,
                timeout: false, error: error instanceof Error ? error.message : String(error) });
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            const counts = summarizeEvents(task.eventsFile, task.file);
            if (eventMismatchHook && task.file.endsWith(eventMismatchHook)) counts.tests += 1;
            const result = {
                file: task.file,
                code: timedOut ? 124 : (code ?? 1),
                elapsedMs: Math.round(performance.now() - started),
                counts,
                eventsFile: task.eventsFile,
                timeout: timedOut,
                error: timedOut ? `task timeout after ${task.timeoutMs ?? taskTimeoutMs}ms` : null,
            };
            resolveTask(result);
            if (duplicateHook && task.file.endsWith(duplicateHook) && process.send) {
                process.send({ type: 'result', taskId: task.taskId, result });
            }
        });
    });
}

process.on('message', async (message) => {
    if (!message) return;
    if (message.type === 'run') {
        current = message.task;
        try {
            const result = await runTask(message.task);
            if (process.send) process.send({ type: 'result', taskId: message.task.taskId, result });
        } catch (error) {
            if (process.send) process.send({ type: 'result', taskId: message.task.taskId,
                result: { file: message.task.file, code: 1, elapsedMs: 0, counts: {}, eventsFile: message.task.eventsFile,
                    timeout: false, error: error instanceof Error ? error.stack ?? error.message : String(error) } });
        } finally {
            current = null;
        }
    } else if (message.type === 'stop') {
        stopped = true;
        if (fixture) await fixture.close();
        if (process.send) process.send({ type: 'stopped', workerId });
        process.exit(0);
    }
});

try {
    if (process.env.PIXI_NO_BROWSER === '1') {
        process.stdout.write(`[v2-worker ${workerId}] pure-node mode\n`);
    } else {
        fixture = await startWorkerFixture({ cachePng });
        process.stdout.write(`[v2-worker ${workerId}] server ${fixture.serverInfo.origin} cachePng=${cachePng}\n`);
    }
    if (process.send) process.send({ type: 'ready', workerId, pid: process.pid });
} catch (error) {
    if (process.send) process.send({ type: 'fatal', workerId, error: error instanceof Error ? error.stack ?? error.message : String(error) });
    process.exit(1);
}
process.on('SIGTERM', async () => { if (fixture) await fixture.close(); process.exit(0); });
