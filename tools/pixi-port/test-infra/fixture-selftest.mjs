import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { startWorkerFixture } from './worker-fixture.mjs';
import { launch, newPage } from '../test/helpers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const helpersUrl = pathToFileURL(resolve(root, 'test/helpers.mjs')).href;

function withSharedEnv(childEnv, fn) {
    const keys = ['PIXI_SHARED_BROWSER_WS', 'PIXI_SHARED_BASE_URL', 'PIXI_SHARED_OFFSETS_URL', 'PIXI_CACHE_PNG'];
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    for (const key of keys) {
        if (childEnv[key] === undefined) delete process.env[key];
        else process.env[key] = childEnv[key];
    }
    return Promise.resolve().then(fn).finally(() => {
        for (const key of keys) {
            if (saved[key] === undefined) delete process.env[key];
            else process.env[key] = saved[key];
        }
    });
}

async function check(name, fn) {
    const started = Date.now();
    await fn();
    console.log(`[selftest] PASS ${name} (${Date.now() - started}ms)`);
}

function spawnWorker(files, env) {
    return new Promise((resolvePromise, reject) => {
        const child = spawn(process.execPath, ['test-infra/run-worker.mjs', ...files], {
            cwd: root,
            env: { ...process.env, ...env },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
        child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
        child.on('error', reject);
        child.on('close', (code) => resolvePromise({ code, stdout, stderr }));
    });
}

const fixtureA = await startWorkerFixture({ cachePng: true });
const fixtureB = await startWorkerFixture({ cachePng: false });
try {
    await check('independent workers use distinct server ports', async () => {
        assert.notEqual(fixtureA.serverInfo.port, fixtureB.serverInfo.port);
        for (const fixture of [fixtureA, fixtureB]) {
            const response = await fetch(fixture.serverInfo.baseUrl);
            assert.equal(response.status, 200);
            await response.arrayBuffer();
        }
    });

    await check('PNG cache endpoint and offsets are complete', async () => {
        const response = await fetch(`${fixtureA.serverInfo.origin}/__test_png_offsets`);
        assert.equal(response.status, 200);
        const offsets = await response.json();
        const paths = Object.keys(offsets);
        assert.ok(paths.length > 2000);
        assert.ok(paths.every((path) => path.startsWith('/img/') && path.endsWith('.png')));
        const packed = await fetch(`${fixtureA.serverInfo.origin}/__test_png`);
        assert.equal(packed.status, 200);
        const bytes = Buffer.from(await packed.arrayBuffer());
        for (const path of [paths[0], paths[Math.floor(paths.length / 2)], paths[paths.length - 1]]) {
            const [start, end] = offsets[path];
            assert.ok(start >= 0 && end > start && end <= bytes.length);
            assert.deepEqual(bytes.subarray(start, end), await (await fetch(fixtureA.serverInfo.origin + path)).arrayBuffer().then((b) => Buffer.from(b)));
        }
    });

    await check('shared browser contexts isolate state and still capture page errors', async () => {
        await withSharedEnv(fixtureA.childEnv, async () => {
            const env = await launch();
            assert.equal(env.shared, true);
            assert.ok(Object.keys(env.offsets).length > 2000);
            try {
                const first = await newPage(env);
                await first.page.goto(`${fixtureA.serverInfo.origin}/__test_png_offsets`);
                await first.page.evaluate(() => {
                    localStorage.setItem('selftest-leak', 'yes');
                    window.__selftestLeak = 'yes';
                });
                assert.equal(first.pageErrors.length, 0);
                await first.page.evaluate(() => {
                    setTimeout(() => { throw new Error('selftest-page-error'); }, 0);
                });
                for (let i = 0; i < 100 && first.pageErrors.length === 0; i++) await delay(20);
                assert.ok(first.pageErrors.some((message) => message.includes('selftest-page-error')));
                await first.context.close();

                const second = await newPage(env);
                await second.page.goto(`${fixtureA.serverInfo.origin}/__test_png_offsets`);
                assert.deepEqual(await second.page.evaluate(() => [localStorage.getItem('selftest-leak'), window.__selftestLeak ?? null]), [null, null]);
                await second.context.close();
            } finally {
                await env.close();
            }
            const reconnected = await launch();
            try {
                const { context, page } = await newPage(reconnected);
                await page.goto('data:text/html,<title>reconnect</title>');
                assert.equal(await page.title(), 'reconnect');
                await context.close();
            } finally {
                await reconnected.close();
            }
        });
    });

    await check('cached PNG transport returns the same bytes as direct server responses', async () => {
        await withSharedEnv(fixtureA.childEnv, async () => {
            const env = await launch();
            try {
                const { context, page } = await newPage(env);
                const paths = Object.keys(env.offsets);
                const samples = [paths[0], paths[Math.floor(paths.length / 2)], paths[paths.length - 1]];
                await page.goto('data:text/html,<title>fetch</title>');
                await page.goto(fixtureA.serverInfo.origin + samples[0]);
                for (const path of samples) {
                    const cached = await page.evaluate(async (url) => {
                        const response = await fetch(url);
                        return Array.from(new Uint8Array(await response.arrayBuffer()));
                    }, path);
                    const direct = Array.from(new Uint8Array(await (await fetch(fixtureB.serverInfo.origin + path)).arrayBuffer()));
                    assert.deepEqual(cached, direct);
                }
                await context.close();
            } finally {
                await env.close();
            }
        });
    });
} finally {
    await fixtureA.close();
    await fixtureB.close();
}

await check('one failing test does not pollute the next test in a shared worker', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pixi-fixture-selftest-'));
    try {
        const failFile = join(dir, 'fail.test.mjs');
        const passFile = join(dir, 'pass.test.mjs');
        const resultFile = join(dir, 'result.json');
        writeFileSync(failFile, `
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage } from '${helpersUrl}';
test('intentional failure leaves no state behind', async () => {
    const env = await launch();
    try {
        const { context, page } = await newPage(env);
        await page.goto(new URL('/__test_png_offsets', env.baseUrl).href);
        await page.evaluate(() => { localStorage.setItem('selftest-leak', 'yes'); window.__selftestLeak = 'yes'; });
        await context.close();
        assert.fail('intentional selftest failure');
    } finally {
        await env.close();
    }
});
`, 'utf8');
        writeFileSync(passFile, `
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage } from '${helpersUrl}';
test('fresh context after failure sees clean state', async () => {
    const env = await launch();
    try {
        const { context, page, pageErrors } = await newPage(env);
        await page.goto(new URL('/__test_png_offsets', env.baseUrl).href);
        assert.deepEqual(await page.evaluate(() => [localStorage.getItem('selftest-leak'), window.__selftestLeak ?? null]), [null, null]);
        assert.deepEqual(pageErrors, []);
        await context.close();
    } finally {
        await env.close();
    }
});
`, 'utf8');
        const result = await spawnWorker([failFile, passFile], {
            PIXI_WORKER_ID: 'selftest',
            PIXI_WORKER_RESULT_FILE: resultFile,
            PIXI_CACHE_PNG: '1',
        });
        assert.equal(result.code, 1);
        assert.match(result.stdout, /\[worker selftest\]/);
        const summary = JSON.parse((await import('node:fs')).readFileSync(resultFile, 'utf8'));
        assert.equal(summary.fixtureError, null);
        assert.equal(summary.results.length, 2);
        assert.notEqual(summary.results[0].code, 0);
        assert.equal(summary.results[1].code, 0);
        assert.equal(summary.results[1].counts.pass, 1);
        assert.equal(summary.results[1].counts.fail ?? 0, 0);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

console.log('[selftest] all fixture checks passed');
