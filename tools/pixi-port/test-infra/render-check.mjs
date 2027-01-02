import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, state, waitPhase } from '../test/helpers.mjs';
import { openWorldSeeded, enterDefaultBattle } from '../test/r3-helpers.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const m = arg.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [arg.replace(/^--/, ''), 'true'];
}));
const root = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(root, '..', '..');
const outDir = resolve(String(args.out ?? 'C:/Users/0/.capy/work/render'));
mkdirSync(outDir, { recursive: true });

function pngSize(path) {
    if (!existsSync(path)) return null;
    const buf = readFileSync(path);
    if (buf.length < 24) return null;
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function layoutRef(name) {
    const path = resolve(repoRoot, 'tools/layout/samples-fixed', name);
    if (!existsSync(path)) return null;
    const json = JSON.parse(readFileSync(path, 'utf8'));
    return { width: json.width, height: json.height, elements: Array.isArray(json.elements) ? json.elements.length : 0 };
}

async function pixelStats(page) {
    return page.evaluate(() => {
        const c = document.getElementById('game');
        const t = document.createElement('canvas');
        t.width = 170;
        t.height = 96;
        const ctx = t.getContext('2d');
        ctx.drawImage(c, 0, 0, t.width, t.height);
        const d = ctx.getImageData(0, 0, t.width, t.height).data;
        let nonBlack = 0;
        const colors = new Set();
        for (let i = 0; i < d.length; i += 4) {
            if (d[i] + d[i + 1] + d[i + 2] > 12) nonBlack++;
            colors.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4));
        }
        return {
            width: c.width, height: c.height,
            nonBlackRatio: Number((nonBlack / (t.width * t.height)).toFixed(4)),
            uniqueColors: colors.size,
        };
    });
}

async function capture(page, name, referencePng, referenceJson) {
    const path = resolve(outDir, name + '.png');
    await page.locator('#game').screenshot({ path });
    const stats = await pixelStats(page);
    const refSize = pngSize(resolve(repoRoot, 'tools/layout/samples-fixed', referencePng));
    const refLayout = layoutRef(referenceJson);
    const shotSize = pngSize(path);
    const layoutMatch = refLayout
        ? `${refLayout.width}x${refLayout.height} 参考布局 ${refLayout.elements} 个元素；实际画布 ${stats.width}x${stats.height}；尺寸一致=${refLayout.width === stats.width && refLayout.height === stats.height}`
        : '—';
    return {
        name,
        path,
        width: shotSize?.width ?? stats.width,
        height: shotSize?.height ?? stats.height,
        nonBlackRatio: stats.nonBlackRatio,
        uniqueColors: stats.uniqueColors,
        reference: refSize ? `${referencePng} ${refSize.width}x${refSize.height} 尺寸一致=${refSize.width === stats.width && refSize.height === stats.height}` : referencePng,
        layoutMatch,
    };
}

const env = await launch();
const context = await env.browser.newContext({ viewport: { width: 1360, height: 768 } });
const page = await context.newPage();
const pageErrors = [];
const unhandled = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await page.addInitScript(() => {
    window.__renderUnhandled = [];
    window.addEventListener('unhandledrejection', (ev) => window.__renderUnhandled.push(String(ev.reason)));
    HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
});
const shots = [];
try {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.waitForTimeout(350);
    shots.push(await capture(page, 'menu', 'menu2.png', 'menu2.json'));

    await openWorldSeeded(env, page, 2026);
    await page.waitForTimeout(400);
    const w = (await state(page)).world;
    shots.push(await capture(page, 'world', 'map2.png', 'map2.json'));

    await enterDefaultBattle(env, page, 2026);
    await page.waitForTimeout(300);
    const battle = (await state(page)).world;
    shots.push(await capture(page, 'battle', 'battle.png', 'battle.json'));

    unhandled.push(...await page.evaluate(() => window.__renderUnhandled ?? []));
    const result = {
        at: new Date().toISOString(),
        realRender: true,
        world: { hex: w.player.hex, date: w.date, turns: w.turns },
        battleOpen: battle.battlePanel?.open ?? false,
        pageErrors,
        unhandled,
        shots,
    };
    writeFileSync(resolve(outDir, 'render-results.json'), JSON.stringify(result, null, 2));
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} finally {
    await context.close();
    await env.close();
}
