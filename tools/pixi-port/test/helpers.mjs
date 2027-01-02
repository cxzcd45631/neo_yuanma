import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer as createLock } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright-core';
import { createServer, listen } from '../server.mjs';
import { metrics } from '../test-infra/v2/metrics.mjs';

export function chromeExecutable() {
    const candidates = [
        process.env.CHROME_PATH,
        'C:/Program Files/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
        'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ].filter(Boolean);
    const found = candidates.find((p) => existsSync(p));
    if (!found) throw Error('Chrome/Chromium not found; set CHROME_PATH to a local browser executable.');
    return found;
}

export async function startTestServer(options = {}) {
    const cachePng = options.cachePng ?? process.env.PIXI_CACHE_PNG === '1';
    const server = createServer();
    const offsets = {};
    if (cachePng) {
        const root = new URL('../../../img/', import.meta.url);
        const images = new Map();
        for (const entry of readdirSync(root, { withFileTypes: true })) {
            if (entry.isFile() && /^[a-z0-9._-]+\.png$/i.test(entry.name)) {
                images.set('/img/' + entry.name, readFileSync(new URL(entry.name, root)));
            }
        }
        let start = 0;
        for (const [path, bytes] of images) {
            offsets[path] = [start, start + bytes.length];
            start += bytes.length;
        }
        const packed = Buffer.concat([...images.values()]);
        const [handle] = server.listeners('request');
        server.off('request', handle);
        server.on('request', (req, res) => {
            if (req.method === 'GET' && req.url === '/__test_png') {
                res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
                return res.end(packed);
            }
            if (req.method === 'GET' && req.url === '/__test_png_offsets') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify(offsets));
            }
            const image = req.method === 'GET' && images.get(req.url);
            if (!image) return handle(req, res);
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            res.end(image);
        });
    }
    const port = await listen(server);
    const origin = `http://127.0.0.1:${port}`;
    return {
        server,
        offsets,
        port,
        origin,
        baseUrl: `${origin}/tools/pixi-port/game.html`,
    };
}

export async function launch() {
    const sharedWs = process.env.PIXI_SHARED_BROWSER_WS;
    const sharedBaseUrl = process.env.PIXI_SHARED_BASE_URL;
    if (sharedWs && sharedBaseUrl) {
        const browser = await chromium.connect(sharedWs);
        let offsets = {};
        const offsetsUrl = process.env.PIXI_SHARED_OFFSETS_URL;
        if (offsetsUrl) {
            try {
                const response = await fetch(offsetsUrl);
                if (response.ok) offsets = await response.json();
            } catch {
                offsets = {};
            }
        }
        return {
            server: null,
            offsets,
            browser,
            baseUrl: sharedBaseUrl,
            shared: true,
            async close() {
                await browser.close();
            },
        };
    }
    // On small Linux workers serialize browser suites before their test timers
    // start. The abstract socket is automatically released on process exit.
    const lock = createLock();
    if (process.env.PIXI_SERIAL === '1' && process.platform === 'linux') {
        for (;;) {
            try {
                await new Promise((resolve, reject) => {
                    lock.once('error', reject);
                    lock.listen('\0pixi-port-' + process.ppid, resolve);
                });
                lock.removeAllListeners('error');
                lock.unref();
                break;
            } catch (error) {
                lock.removeAllListeners('listening');
                if (error.code !== 'EADDRINUSE') throw error;
                await delay(1000);
            }
        }
    }
    const serverInfo = await startTestServer({ cachePng: process.env.PIXI_CACHE_PNG === '1' });
    const browser = await chromium.launch({
        executablePath: chromeExecutable(),
        headless: process.env.PIXI_X11 !== '1',
        args: process.env.PIXI_X11 === '1' ? ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--no-sandbox'] : ['--enable-unsafe-swiftshader', '--no-sandbox'],
    });
    return {
        server: serverInfo.server,
        offsets: serverInfo.offsets,
        browser,
        baseUrl: serverInfo.baseUrl,
        shared: false,
        async close() {
            await browser.close();
            serverInfo.server.closeAllConnections?.();
            serverInfo.server.close();
            if (lock.listening) lock.close();
        },
    };
}


let pageSeedCounter = 0;
function deterministicPageSeed() {
    const label = (process.argv[1] ?? 'pixi-port').split(/[\\/]/).pop();
    let hash = 2166136261;
    for (let i = 0; i < label.length; i++) {
        hash ^= label.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash + Math.imul(++pageSeedCounter, 0x9e3779b9) + 0x51ed270b) >>> 0;
}

export async function newPage(env, initScript = '') {
    const options = typeof initScript === 'string' || typeof initScript === 'function'
        ? { initScript }
        : (initScript ?? {});
    const init = options.initScript ?? null;
    const startedNewPage = performance.now();
    const context = await env.browser.newContext({ viewport: { width: 1360, height: 768 } });
    const page = await context.newPage();
    metrics.add('newContext');
    metrics.add('pageOpen');
    page.setDefaultNavigationTimeout(90000);
    if (metrics.enabled) {
        const originalEvaluate = page.evaluate.bind(page);
        page.evaluate = (fn, arg) => {
            const started = performance.now();
            return originalEvaluate(fn, arg).then((result) => {
                metrics.add('evaluateCalls');
                metrics.add('evaluateMs', performance.now() - started);
                if (metrics.counters.evaluateCalls % 10 === 1) {
                    metrics.add('evaluateBytesSamples');
                    try { metrics.add('evaluateBytes', JSON.stringify(result)?.length ?? 0); } catch { /* non-serializable result */ }
                }
                return result;
            });
        };
        const originalGoto = page.goto.bind(page);
        page.goto = (url, opts) => {
            const started = performance.now();
            return originalGoto(url, opts).finally(() => {
                metrics.add('gotoCount');
                metrics.add('gotoMs', performance.now() - started);
            });
        };
        const originalWaitForTimeout = page.waitForTimeout.bind(page);
        page.waitForTimeout = (ms) => {
            metrics.add('fixedWaitCalls');
            metrics.add('fixedWaitMs', Number(ms) || 0);
            return originalWaitForTimeout(ms);
        };
    }
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const testFile = (process.argv[1] ?? '').split(/[\\/]/).pop() ?? '';
    const legacyTest = process.env.PIXI_TEST_LEGACY === '1';
    const pixelCheck = ['stage1.test.mjs', 'stage2.test.mjs', 'stage3.test.mjs', 'stage4.test.mjs'].includes(testFile);
    await page.addInitScript(({ fastLoad, noRender, legacyTest: legacy, testFile: file }) => {
        window.__PIXI_TEST_FAST_LOAD__ = fastLoad;
        window.__PIXI_TEST_NO_RENDER__ = noRender;
        window.__PIXI_TEST_ACTIVE_FLAGS__ = { fastLoad, noRender, legacyTest: legacy, testFile: file };
    }, {
        fastLoad: !legacyTest && testFile !== 'stage1.test.mjs',
        noRender: !legacyTest && !pixelCheck,
        legacyTest,
        testFile,
    });
    await page.addInitScript((initialSeed) => {
        let state = initialSeed >>> 0;
        Math.random = () => {
            state = (state + 0x6D2B79F5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }, options.seed ?? deterministicPageSeed());
    await page.addInitScript(() => {
        window.__playedMedia = [];
        HTMLMediaElement.prototype.play = function () {
            window.__playedMedia.push(this.src);
            return Promise.resolve();
        };
    });
    // Loading tests exercise each request and inject individual network errors.
    // Other suites may transport the same PNGs together, still decoding every entry.
    if (process.env.PIXI_CACHE_PNG === '1' && !process.argv[1]?.endsWith('stage1.test.mjs')) {
        await page.addInitScript((offsets) => {
            const original = window.fetch.bind(window);
            let packed;
            window.fetch = async (url, options) => {
                const path = typeof url === 'string' && url.startsWith(location.origin + '/img/')
                    ? new URL(url).pathname : '';
                if (!offsets[path]) return original(url, options);
                packed ??= original('/__test_png').then(r => r.blob());
                const [start, end] = offsets[path];
                return new Response((await packed).slice(start, end, 'image/png'));
            };
        }, env.offsets);
    }
    if (init) await page.addInitScript(init);
    metrics.add('newPageMs', performance.now() - startedNewPage);
    if (process.env.PIXI_V2_REQUIRE_REAL_RENDER === '1') {
        const previousGoto = page.goto.bind(page);
        page.goto = async (url, opts) => {
            const result = await previousGoto(url, opts);
            const flags = await page.evaluate(() => window.__PIXI_TEST_ACTIVE_FLAGS__ ?? null);
            metrics.add('realRenderChecks');
            if (!flags || flags.noRender !== false || flags.legacyTest !== true) {
                metrics.add('realRenderFailures');
                throw Error(`V2-13 real render flags not active: ${JSON.stringify(flags)}`);
            }
            return result;
        };
    }
    return { context, page, pageErrors };
}

export async function waitPhase(page, phase, timeout = phase === 'menu' ? 300000 : 30000) {
    const started = performance.now();
    metrics.add('waitPhaseCalls');
    await page.waitForFunction(
        (p) => document.querySelector('canvas')?.dataset.phase === p,
        phase,
        { timeout },
    );
    metrics.add('waitPhaseMs', performance.now() - started);
}

export async function state(page) {
    // getState syncs the world screen before snapshotting, so input-driven UI
    // changes are visible without waiting for animation frames.
    const started = performance.now();
    const result = await page.evaluate(() => window.__neoPort.getState());
    metrics.add('stateReads');
    metrics.add('stateMs', performance.now() - started);
    if (metrics.enabled && metrics.counters.stateReads % 10 === 1) {
        metrics.add('stateBytesSamples');
        try { metrics.add('stateBytes', JSON.stringify(result)?.length ?? 0); } catch { /* ignore */ }
    }
    return result;
}

function pickPath(value, path) {
    return path.split('.').reduce((current, key) => (current == null ? undefined : current[key]), value);
}

// V2-03 first step: keep getState's synchronization semantics but filter fields
// inside page.evaluate so only assertion-relevant data crosses the boundary.
export async function stateFields(page, paths) {
    const started = performance.now();
    const result = await page.evaluate((fieldPaths) => {
        const full = window.__neoPort.getState();
        const pick = (value, path) => path.split('.').reduce((current, key) => (current == null ? undefined : current[key]), value);
        const out = {};
        for (const path of fieldPaths) out[path] = pick(full, path);
        return out;
    }, paths);
    metrics.add('stateReads');
    metrics.add('stateMs', performance.now() - started);
    if (metrics.enabled && metrics.counters.stateReads % 10 === 1) {
        metrics.add('stateBytesSamples');
        try { metrics.add('stateBytes', JSON.stringify(result)?.length ?? 0); } catch { /* ignore */ }
    }
    return result;
}

// V2-03 read-only query: never syncs UI, opens encounters or advances time.
export async function query(page, selector) {
    return page.evaluate((sel) => window.__neoPort.debugQuery(sel), selector);
}

// Explicit synchronization followed by a lightweight read-only query.
export async function queryWithSync(page, selector) {
    return page.evaluate((sel) => {
        window.__neoPort.debugSyncUi();
        return window.__neoPort.debugQuery(sel);
    }, selector);
}

// V2-04: read once inside the browser and return exact mismatch paths,
// never a single boolean that hides which field diverged.
export async function compareStateFields(page, expected) {
    const started = performance.now();
    const result = await page.evaluate((expect) => {
        const full = window.__neoPort.getState();
        const pick = (value, path) => path.split('.').reduce((current, key) => (current == null ? undefined : current[key]), value);
        const mismatches = [];
        for (const [path, want] of Object.entries(expect)) {
            const actual = pick(full, path);
            if (JSON.stringify(actual) !== JSON.stringify(want)) mismatches.push({ path, expected: want, actual });
        }
        return { ok: mismatches.length === 0, checked: Object.keys(expect).length, mismatches };
    }, expected);
    metrics.add('stateReads');
    metrics.add('stateMs', performance.now() - started);
    return result;
}

export async function waitForStateFields(page, expected, timeout = 5000) {
    const started = performance.now();
    const result = await page.evaluate((expect) => {
        const pick = (value, path) => path.split('.').reduce((current, key) => (current == null ? undefined : current[key]), value);
        return new Promise((resolve) => {
            const deadline = performance.now() + expect.timeoutMs;
            const tick = () => {
                const full = window.__neoPort.getState();
                const mismatches = [];
                for (const [path, want] of Object.entries(expect.fields)) {
                    const actual = pick(full, path);
                    if (JSON.stringify(actual) !== JSON.stringify(want)) mismatches.push({ path, expected: want, actual });
                }
                if (mismatches.length === 0) return resolve({ ok: true, mismatches: [], state: full });
                if (performance.now() >= deadline) return resolve({ ok: false, mismatches, state: full });
                requestAnimationFrame(tick);
            };
            tick();
        });
    }, { fields: expected, timeoutMs: timeout });
    metrics.add('stateReads');
    metrics.add('stateMs', performance.now() - started);
    return result;
}

export async function clickButton(page, key) {
    const current = await state(page);
    const button = current.menu.buttons.find((b) => b.key === key && b.visible);
    if (!button) throw Error('Visible button not found: ' + key);
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
}
