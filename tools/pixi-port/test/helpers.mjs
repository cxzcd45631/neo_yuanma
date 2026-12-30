import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer as createLock } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { createServer, listen } from '../server.mjs';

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
    const context = await env.browser.newContext({ viewport: { width: 1360, height: 768 } });
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(90000);
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const testFile = (process.argv[1] ?? '').split(/[\\/]/).pop() ?? '';
    const legacyTest = process.env.PIXI_TEST_LEGACY === '1';
    const pixelCheck = ['stage1.test.mjs', 'stage2.test.mjs', 'stage3.test.mjs', 'stage4.test.mjs'].includes(testFile);
    await page.addInitScript(({ fastLoad, noRender }) => {
        window.__PIXI_TEST_FAST_LOAD__ = fastLoad;
        window.__PIXI_TEST_NO_RENDER__ = noRender;
    }, {
        fastLoad: !legacyTest && testFile !== 'stage1.test.mjs',
        noRender: !legacyTest && !pixelCheck,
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
    }, deterministicPageSeed());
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
    if (initScript) await page.addInitScript(initScript);
    return { context, page, pageErrors };
}

export async function waitPhase(page, phase, timeout = phase === 'menu' ? 300000 : 30000) {
    await page.waitForFunction(
        (p) => document.querySelector('canvas')?.dataset.phase === p,
        phase,
        { timeout },
    );
}

export async function state(page) {
    // getState syncs the world screen before snapshotting, so input-driven UI
    // changes are visible without waiting for animation frames.
    return page.evaluate(() => window.__neoPort.getState());
}

export async function clickButton(page, key) {
    const current = await state(page);
    const button = current.menu.buttons.find((b) => b.key === key && b.visible);
    if (!button) throw Error('Visible button not found: ' + key);
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
}
