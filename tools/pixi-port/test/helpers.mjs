import { existsSync } from 'node:fs';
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

export async function launch() {
    const server = createServer();
    const port = await listen(server);
    const browser = await chromium.launch({
        executablePath: chromeExecutable(),
        headless: true,
        args: ['--enable-unsafe-swiftshader', '--no-sandbox'],
    });
    const baseUrl = `http://127.0.0.1:${port}/tools/pixi-port/game.html`;
    return {
        server,
        browser,
        baseUrl,
        async close() {
            await browser.close();
            server.close();
        },
    };
}

export async function newPage(env, initScript = '') {
    const context = await env.browser.newContext({ viewport: { width: 1360, height: 768 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.addInitScript(() => {
        window.__playedMedia = [];
        HTMLMediaElement.prototype.play = function () {
            window.__playedMedia.push(this.src);
            return Promise.resolve();
        };
    });
    if (initScript) await page.addInitScript(initScript);
    return { context, page, pageErrors };
}

export async function waitPhase(page, phase, timeout = 30000) {
    await page.waitForFunction(
        (p) => document.querySelector('canvas')?.dataset.phase === p,
        phase,
        { timeout },
    );
}

export async function state(page) {
    return page.evaluate(() => window.__neoPort.getState());
}

export async function clickButton(page, key) {
    const current = await state(page);
    const button = current.menu.buttons.find((b) => b.key === key && b.visible);
    if (!button) throw Error('Visible button not found: ' + key);
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await page.waitForTimeout(40);
}
