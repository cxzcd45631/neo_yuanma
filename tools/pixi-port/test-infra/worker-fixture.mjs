import { chromium } from 'playwright-core';
import { chromeExecutable, startTestServer } from '../test/helpers.mjs';

export async function startWorkerFixture(options = {}) {
    const cachePng = options.cachePng ?? process.env.PIXI_CACHE_PNG === '1';
    const serverInfo = await startTestServer({ cachePng });
    const browserServer = await chromium.launchServer({
        executablePath: chromeExecutable(),
        headless: process.env.PIXI_X11 !== '1',
        args: process.env.PIXI_X11 === '1'
            ? ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--no-sandbox']
            : ['--enable-unsafe-swiftshader', '--no-sandbox'],
    });
    const wsEndpoint = browserServer.wsEndpoint();
    const childEnv = {
        PIXI_CACHE_PNG: cachePng ? '1' : '0',
        PIXI_SHARED_BROWSER_WS: wsEndpoint,
        PIXI_SHARED_BASE_URL: serverInfo.baseUrl,
        ...(cachePng ? { PIXI_SHARED_OFFSETS_URL: `${serverInfo.origin}/__test_png_offsets` } : {}),
        PIXI_TEST_WORKER: '1',
    };
    return {
        serverInfo,
        browserServer,
        wsEndpoint,
        childEnv,
        async close() {
            await browserServer.close();
            serverInfo.server.closeAllConnections?.();
            serverInfo.server.close();
        },
    };
}
