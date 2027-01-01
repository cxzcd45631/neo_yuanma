import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, newPage, state, waitPhase } from './helpers.mjs';
import { openWorldSeeded, clickWorldButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const manifest = JSON.parse(readFileSync(new URL('../generated/resources.json', import.meta.url), 'utf8'));

const initScript = `
    window.__unhandledRejections = [];
    window.addEventListener('unhandledrejection', (event) => {
        window.__unhandledRejections.push(String(event.reason));
    });
`;

function requestCounter(page) {
    const counts = new Map();
    page.on('request', (request) => {
        const url = request.url();
        counts.set(url, (counts.get(url) ?? 0) + 1);
    });
    return {
        count(fragment) {
            let total = 0;
            for (const [url, n] of counts) if (url.includes(fragment)) total += n;
            return total;
        },
        total() {
            let total = 0;
            for (const n of counts.values()) total += n;
            return total;
        },
    };
}

function audioCue(snapshot, cue) {
    return snapshot.entries.sounds.find((entry) => entry.cue === cue) ?? null;
}

function playedCues(snapshot) {
    return snapshot.audio.played.map((entry) => entry.cue);
}

async function waitForResource(page, predicate, label) {
    await page.waitForFunction(predicate, null, { timeout: 15000 }).catch((error) => {
        throw new Error(`${label}: ${error.message}`);
    });
}

async function enterWorldFromMenu(page, seed = 2026) {
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    let s = await state(page);
    let b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') {
        b = s.newGame.buttons.confirm;
        await click(b.x + b.width / 2, b.y + b.height / 2);
    }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((item) => item.id === '90.1');
    assert.ok(skill, 'opening skill exists');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page);
        b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let value = sd >>> 0;
                Math.random = () => {
                    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
                    return value / 4294967296;
                };
            }, seed);
        }
    }
    return (await state(page)).world;
}

function lcgSequence(trial, length = 64) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

test('stage 82 resource manifest, cold cache, fonts/images/sounds inventory and preloader release', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env, initScript);
    try {
        const requests = requestCounter(page);
        await page.goto(env.baseUrl);
        await waitPhase(page, 'menu');
        await waitForResource(page, () => window.__neoPort.resources().counts.sounds.loaded >= 1, 'title music loaded');
        const st = await state(page);
        const res = st.resources;

        assert.equal(res.manifest.fonts, 4);
        assert.deepEqual(res.manifest.fontFiles, manifest.fonts);
        assert.equal(res.manifest.sounds, 154);
        assert.equal(res.manifest.soundCues, 153);
        assert.equal(res.manifest.images, 2326);
        assert.equal(res.manifest.animations.length, 6);
        assert.deepEqual(
            res.manifest.animations.map((animation) => [animation.id, animation.status]),
            [
                ['preloader-progress', 'ported'],
                ['title-scroll-parallax', 'ported'],
                ['title-sparkle', 'ported'],
                ['encounter-button-on', 'ported'],
                ['weather-sky', 'ported'],
                ['weather-precip-vfx', 'ported'],
            ],
        );
        assert.ok(res.manifest.animations.every((animation) => animation.source.startsWith('src/') && animation.assets.length > 0));

        assert.equal(res.counts.fonts.total, 4);
        assert.equal(res.counts.fonts.loaded, 3);
        assert.equal(res.counts.fonts.failed, 0);
        assert.deepEqual(
            res.entries.fonts.map((font) => [font.name, font.status]).sort(),
            [
                ['pixelmid', 'loaded'],
                ['pixelsupertiny', 'loaded'],
                ['pixeltiny', 'loaded'],
            ],
        );

        assert.equal(res.counts.images.total, 2326);
        assert.equal(res.counts.images.bulkLoaded, 2326);
        assert.equal(res.counts.images.bulkFailed, 0);
        assert.equal(res.counts.images.namedFailed, 0);
        assert.ok(res.counts.images.namedCached > 300, 'menu images are retained in the named cache');
        assert.equal(res.counts.images.released, 3, 'preloader images are released after menu boot');
        assert.ok(res.counts.textures.released >= 3, 'preloader textures are released after menu boot');
        assert.ok(res.events.filter((event) => event.type === 'textures-released').reduce((sum, event) => sum + event.detail.count, 0) >= 3);
        assert.ok(res.events.some((event) => event.type === 'image-released' && event.detail.name === '163_Preloader_ImgLoadingScreenBG.png'));

        assert.equal(res.counts.sounds.total, 154);
        assert.equal(res.counts.sounds.failed, 0);
        assert.equal(res.audio.activeMusic, 'cueTitleMusic');
        assert.equal(res.audio.played[0].cue, 'cueTitleMusic');
        assert.equal(res.audio.played[0].loop, true);
        assert.equal(audioCue(res, 'cueTitleMusic').status, 'loaded');
        assert.equal(audioCue(res, 'cueTitleMusic').loop, true);
        assert.equal(audioCue(res, 'cueTitleMusic').volume, 0.5);
        assert.ok(res.cache.misses > 400);
        assert.equal(res.cache.hits, 0);
        assert.deepEqual(res.diagnostics, []);
        assert.deepEqual(st.loading.images.failed, 0);
        assert.equal(requests.count('148_cueTitleMusic_cueTitleMusic.mp3'), 1);
        assert.equal(requests.count('179_Preloader_PixelMid_pixelmid.ttf'), 1);
        assert.equal(requests.count('169_Preloader_PixelTiny_pixeltiny.ttf'), 1);
        assert.equal(requests.count('159_Preloader_PixelSuperTiny_pixelsupertiny.ttf'), 1);
        assert.equal(requests.count('163_Preloader_ImgLoadingScreenBG.png'), 1);
        assert.equal(requests.count('x2_btn_play_off.png'), 1);
        const played = await page.evaluate(() => window.__playedMedia);
        assert.ok(played.some((url) => url.includes('148_cueTitleMusic_cueTitleMusic.mp3')));
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
    } finally {
        await context.close();
    }
});

test('stage 82 formal menu audio preferences, skill-select cue and warm cache reuse', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env, initScript);
    try {
        const requests = requestCounter(page);
        await page.goto(env.baseUrl);
        await waitPhase(page, 'menu');
        await waitForResource(page, () => window.__neoPort.resources().counts.sounds.loaded >= 1, 'title music loaded');
        let st = await state(page);
        assert.equal(st.resources.audio.activeMusic, 'cueTitleMusic');
        assert.equal(audioCue(st.resources, 'cueTitleMusic').volume, 0.5);

        await page.evaluate(() => window.__neoPort.clickButton('options'));
        await page.waitForTimeout(50);
        await page.evaluate(() => window.__neoPort.clickButton('musicDn'));
        st = await state(page);
        assert.equal(st.menu.prefs.musicVolume, 0.9);
        assert.ok(Math.abs(audioCue(st.resources, 'cueTitleMusic').volume - 0.45) < 1e-9);
        await page.evaluate(() => window.__neoPort.clickButton('masterDn'));
        st = await state(page);
        assert.equal(st.menu.prefs.masterVolume, 0.4);
        assert.ok(Math.abs(audioCue(st.resources, 'cueTitleMusic').volume - 0.36) < 1e-9);
        await page.evaluate(() => window.__neoPort.clickButton('muteOptions'));
        st = await state(page);
        assert.equal(st.menu.prefs.mute, true);
        assert.equal(audioCue(st.resources, 'cueTitleMusic').volume, 0);
        await page.evaluate(() => window.__neoPort.clickButton('muteOptions'));
        st = await state(page);
        assert.equal(st.menu.prefs.mute, false);
        assert.ok(Math.abs(audioCue(st.resources, 'cueTitleMusic').volume - 0.36) < 1e-9);
        await page.evaluate(() => window.__neoPort.clickButton('mainOptions'));
        await page.waitForTimeout(50);
        st = await state(page);
        assert.equal(st.menu.mode, 'normal');
        assert.equal(st.resources.audio.activeMusic, 'cueTitleMusic');
        assert.equal(requests.count('148_cueTitleMusic_cueTitleMusic.mp3'), 1, 'volume changes reuse cached title audio');
        assert.equal(requests.count('179_Preloader_PixelMid_pixelmid.ttf'), 1);
        assert.equal(requests.count('x2_btn_play_off.png'), 1);

        await page.evaluate(() => window.__neoPort.clickButton('play'));
        await waitPhase(page, 'newgame');
        await waitForResource(page, () => window.__neoPort.resources().audio.played.some((entry) => entry.cue === 'cueSkillSelect'), 'skill select played');
        st = await state(page);
        assert.equal(st.resources.audio.activeMusic, 'cueSkillSelect');
        assert.ok(playedCues(st.resources).includes('cueSkillSelect'));
        assert.equal(audioCue(st.resources, 'cueTitleMusic').active, false);
        assert.equal(audioCue(st.resources, 'cueSkillSelect').kind, 'music');
        assert.ok(Math.abs(audioCue(st.resources, 'cueSkillSelect').volume - 0.36) < 1e-9);
        assert.equal(requests.count('147_cueSkillSelect_cueSkillSelect.mp3'), 1);
        assert.equal(requests.count('148_cueTitleMusic_cueTitleMusic.mp3'), 1, 'title audio is not fetched again');
        assert.ok((await page.evaluate(() => window.__playedMedia)).some((url) => url.includes('147_cueSkillSelect_cueSkillSelect.mp3')));
        assert.deepEqual(st.resources.diagnostics, []);
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
    } finally {
        await context.close();
    }
});

test('stage 82 world weather loops/VFX, footsteps, item sounds, raw image warm cache and release on return to menu', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env, initScript);
    try {
        const requests = requestCounter(page);
        await openWorldSeeded(env, page, 1);
        await waitForResource(
            page,
            () => window.__neoPort.getState().world.weatherVfx.sprites === 100,
            'rain particles created',
        );
        let st = await state(page);
        assert.equal(st.world.weather.bPrecip, true);
        assert.equal(st.world.weatherVfx.kind, 'rain');
        assert.equal(st.world.weatherVfx.sprites, 100);
        assert.equal(st.world.weatherVfx.visible, true);
        assert.deepEqual(st.world.weatherVfx.texturesLoaded, { rain: true, snow: true });
        assert.ok(st.world.weatherVfx.sample, 'rain particle sample exists');
        assert.deepEqual(st.resources.audio.loops, ['loopWildernessBirds', 'loopRainLight']);
        assert.ok(playedCues(st.resources).includes('loopWildernessBirds'));
        assert.ok(playedCues(st.resources).includes('loopRainLight'));
        assert.equal(audioCue(st.resources, 'loopRainLight').volumeScale, 0.25);
        assert.equal(audioCue(st.resources, 'loopRainLight').volume, 0.125);
        assert.equal(audioCue(st.resources, 'loopWildernessBirds').loop, true);
        assert.equal(requests.count('152_loopWildernessBirds_loopWildernessBirds.mp3'), 1);
        assert.equal(requests.count('149_loopRainLight_loopRainLight.mp3'), 1);
        assert.equal(st.resources.counts.raw.loaded, 2, 'VFXRain/VFXSnow raw textures are loaded');
        assert.deepEqual(st.resources.diagnostics, []);

        const firstSample = { ...st.world.weatherVfx.sample };
        await page.waitForTimeout(180);
        st = await state(page);
        assert.ok(
            st.world.weatherVfx.sample.x !== firstSample.x || st.world.weatherVfx.sample.y !== firstSample.y,
            'rain particles advance across frames',
        );

        const tile = st.world.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile, 'passable neighbor exists');
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        await page.waitForTimeout(200);
        st = await state(page);
        assert.equal(st.world.lastMove.result, 'moved');
        assert.ok(playedCues(st.resources).includes('cueFootstepsDirt'));
        assert.equal(requests.count('44_NEOScavengerSounds_cueFootstepsDirt_NEOScavengerSounds_cueFootstepsDirt.mp3'), 1);

        // Weather transition: force a clear non-precip weather turn and verify loops/VFX lifecycle.
        await page.evaluate(() => { Math.random = () => 0.99; });
        await page.evaluate(() => window.__neoPort.debugAdvanceWorldTurns(1));
        await page.waitForTimeout(120);
        st = await state(page);
        assert.equal(st.world.weather.bPrecip, false);
        assert.equal(st.world.weatherVfx.kind, null);
        assert.equal(st.world.weatherVfx.sprites, 0);
        assert.ok(!st.resources.audio.loops.includes('loopRainLight'));
        assert.ok(st.resources.audio.loops.includes('loopWildernessBirds') || st.resources.audio.loops.includes('loopCrickets'));

        // Inventory raw image cache, warm reopen, and item pickup/putdown sounds.
        await clickWorldButton(page, 'items');
        await waitForResource(page, () => window.__neoPort.getState().resources.counts.raw.loaded >= 10, 'inventory raw images loaded');
        st = await state(page);
        const rawRequestsAfterOpen = st.resources.counts.raw.requests;
        const hitsAfterOpen = st.resources.cache.rawHits;
        assert.ok(rawRequestsAfterOpen >= 10);
        assert.ok(hitsAfterOpen > 0);
        assert.equal(st.resources.counts.raw.failed, 0);
        await clickWorldButton(page, 'items');
        await page.waitForTimeout(100);
        await clickWorldButton(page, 'items');
        await page.waitForTimeout(150);
        st = await state(page);
        assert.equal(st.resources.counts.raw.requests, rawRequestsAfterOpen, 'reopening inventory reuses raw texture cache');
        assert.ok(st.resources.cache.rawHits > hitsAfterOpen, 'warm raw cache records hits');
        const gown = st.world.inventoryUI.items.find((item) => item.defId === '78.4');
        assert.ok(gown, 'hospital gown item exists');
        await page.mouse.click(gown.x + gown.w / 2, gown.y + gown.h / 2);
        await page.waitForTimeout(60);
        await page.mouse.click(gown.x + gown.w / 2, gown.y + gown.h / 2);
        await page.waitForTimeout(250);
        st = await state(page);
        assert.ok(playedCues(st.resources).includes('cueCloth'), 'pickup cue from itemtypes aSounds[0]');
        assert.ok(playedCues(st.resources).includes('cueClothesEnd'), 'putdown cue from itemtypes aSounds[1]');
        assert.equal(requests.count('124_NEOScavengerSounds_cueCloth_NEOScavengerSounds_cueCloth.mp3'), 1);
        assert.equal(requests.count('58_NEOScavengerSounds_cueClothesEnd_NEOScavengerSounds_cueClothesEnd.mp3'), 1);
        assert.deepEqual(st.resources.diagnostics, []);

        await clickWorldButton(page, 'menu');
        await waitPhase(page, 'menu');
        await page.waitForTimeout(150);
        st = await state(page);
        assert.equal(st.phase, 'menu');
        assert.equal(st.resources.counts.raw.loaded, 0, 'raw item textures released when world closes');
        assert.ok(st.resources.counts.raw.released >= rawRequestsAfterOpen);
        assert.deepEqual(st.resources.audio.loops, []);
        assert.equal(st.resources.audio.activeMusic, 'cueTitleMusic');
        assert.equal(requests.count('148_cueTitleMusic_cueTitleMusic.mp3'), 1, 'title audio element is reused from cache');
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
    } finally {
        await context.close();
    }
});

test('stage 82 missing resources produce explicit diagnostics instead of silent blank fallbacks', { timeout: 180000 }, async () => {
    {
        const { context, page, pageErrors } = await newPage(env, initScript);
        try {
            const requests = requestCounter(page);
            await page.route('**/assets/sounds/148_cueTitleMusic_cueTitleMusic.mp3', (route) => route.abort());
            await page.route('**/img/x2_ItmHospitalGown.png', (route) => route.abort());
            await page.route('**/assets/sounds/124_NEOScavengerSounds_cueCloth_NEOScavengerSounds_cueCloth.mp3', (route) => route.abort());
            await openWorldSeeded(env, page, 2026);
            await waitForResource(
                page,
                () => window.__neoPort.getState().resources.diagnostics.some((d) => d.code === 'sound-load-failed' && d.key === 'cueTitleMusic'),
                'title sound failure diagnostic',
            );
            await clickWorldButton(page, 'items');
            await waitForResource(
                page,
                () => window.__neoPort.getState().resources.counts.raw.failed >= 1,
                'raw image failure diagnostic',
            );
            const gownRequestsAtFailure = requests.count('x2_ItmHospitalGown.png');
            await page.waitForTimeout(400);
            let st = await state(page);
            assert.ok(st.resources.diagnostics.some((d) =>
                d.code === 'image-load-failed' && d.key === 'x2_ItmHospitalGown.png' && d.url.includes('/img/x2_ItmHospitalGown.png')));
            assert.equal(st.resources.counts.raw.failed, 1);
            assert.equal(st.resources.entries.rawFailed[0].name, 'x2_ItmHospitalGown.png');
            assert.equal(requests.count('x2_ItmHospitalGown.png'), gownRequestsAtFailure, 'failed raw image is not retried in a loop');
            const gown = st.world.inventoryUI.items.find((item) => item.defId === '78.4');
            assert.ok(gown, 'inventory still renders the item entry with an explicit diagnostic');
            await page.mouse.click(gown.x + gown.w / 2, gown.y + gown.h / 2);
            await page.waitForTimeout(60);
            await page.mouse.click(gown.x + gown.w / 2, gown.y + gown.h / 2);
            await waitForResource(
                page,
                () => window.__neoPort.getState().resources.diagnostics.some((d) => d.code === 'sound-load-failed' && d.key === 'cueCloth'),
                'item sound failure diagnostic',
            );
            st = await state(page);
            assert.ok(st.resources.diagnostics.some((d) => d.code === 'sound-load-failed' && d.key === 'cueCloth' && d.url.includes('124_NEOScavengerSounds_cueCloth')));
            assert.equal(audioCue(st.resources, 'cueCloth').status, 'failed');
            assert.equal(audioCue(st.resources, 'cueTitleMusic').status, 'failed');
            assert.ok(st.resources.counts.sounds.failed >= 2);
            assert.deepEqual(pageErrors, []);
            assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
        } finally {
            await context.close();
        }
    }
    {
        const { context, page, pageErrors } = await newPage(env, initScript);
        try {
            await page.route('**/assets/fonts/179_Preloader_PixelMid_pixelmid.ttf', (route) => route.abort());
            await page.goto(env.baseUrl);
            await page.waitForFunction(() => document.querySelector('canvas')?.dataset.phase === 'error', null, { timeout: 15000 });
            const info = await page.evaluate(() => ({
                phase: document.querySelector('canvas')?.dataset.phase,
                bootError: window.__neoPortBootError ?? '',
                resources: window.__neoPortResources(),
            }));
            assert.equal(info.phase, 'error');
            assert.ok(info.bootError.length > 0, 'boot fails explicitly when a required font is missing');
            assert.equal(info.resources.counts.fonts.failed, 1);
            assert.ok(info.resources.diagnostics.some((d) =>
                d.kind === 'font' && d.key === 'pixelmid' && d.code === 'font-load-failed' && d.url.includes('179_Preloader_PixelMid_pixelmid.ttf')));
            assert.deepEqual(pageErrors, []);
            assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
        } finally {
            await context.close();
        }
    }
});

test('stage 82 page refresh resets failed/cached resource state and restores menu audio/images', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env, initScript);
    try {
        const titleRoute = '**/assets/sounds/148_cueTitleMusic_cueTitleMusic.mp3';
        const playImageRoute = '**/img/x2_btn_play_off.png';
        await page.route(titleRoute, (route) => route.abort());
        await page.route(playImageRoute, (route) => route.abort());
        await page.goto(env.baseUrl);
        await waitPhase(page, 'menu');
        await waitForResource(
            page,
            () => window.__neoPort.getState().resources.diagnostics.some((d) => d.code === 'sound-load-failed' && d.key === 'cueTitleMusic'),
            'title failure before refresh',
        );
        let st = await state(page);
        assert.equal(st.resources.counts.sounds.failed, 1);
        assert.ok(st.resources.diagnostics.some((d) => d.code === 'image-load-failed' && d.key === 'x2_btn_play_off.png'));
        assert.ok(st.loading.images.failedNames.includes('x2_btn_play_off.png'));
        assert.ok(st.menu.buttons.find((b) => b.key === 'play').visible, 'menu remains usable with explicit missing image diagnostic');

        await page.unroute(titleRoute);
        await page.unroute(playImageRoute);
        await page.reload();
        await waitPhase(page, 'menu');
        await waitForResource(page, () => window.__neoPort.resources().counts.sounds.loaded >= 1, 'title loaded after refresh');
        st = await state(page);
        assert.equal(st.resources.counts.sounds.failed, 0);
        assert.equal(st.resources.counts.images.namedFailed, 0);
        assert.equal(st.loading.images.failed, 0);
        assert.deepEqual(st.resources.diagnostics, []);
        assert.equal(st.resources.audio.activeMusic, 'cueTitleMusic');
        assert.equal(audioCue(st.resources, 'cueTitleMusic').status, 'loaded');
        assert.equal(st.resources.counts.images.released, 3, 'preloader release runs again after refresh');
        assert.ok(st.resources.cache.misses > 0);
        assert.equal(st.resources.cache.hits, 0, 'refresh starts from a cold in-page resource cache');
        const played = await page.evaluate(() => window.__playedMedia);
        assert.ok(played.some((url) => url.includes('148_cueTitleMusic_cueTitleMusic.mp3')));
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
    } finally {
        await context.close();
    }
});

test('stage 82 audio cache eviction, repeated world cycles and long-flow memory stability', { timeout: 240000 }, async () => {
    const { context, page, pageErrors } = await newPage(env, initScript);
    try {
        await openWorldSeeded(env, page, 2026);
        let st = await state(page);
        assert.equal(st.phase, 'world');
        const heapStart = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);

        const cues = [...new Set(manifest.sounds.map((sound) => sound.cue))].slice(0, 30);
        for (const cue of cues) {
            await page.evaluate((value) => window.__neoPort.debugResourcePlayCue(value), cue);
        }
        await page.waitForTimeout(100);
        st = await state(page);
        assert.ok(st.resources.counts.sounds.cached <= 24, `audio cache capped at 24, got ${st.resources.counts.sounds.cached}`);
        assert.ok(st.resources.counts.sounds.evicted >= 6, 'LRU eviction removed older one-shot cues');
        assert.ok(st.resources.entries.sounds.length <= 24);
        const activeLoop = st.resources.entries.sounds.find((entry) => entry.cue === 'loopWildernessBirds');
        assert.ok(activeLoop && activeLoop.active && activeLoop.loop, 'active ambient loop is not evicted');

        const cycles = [];
        for (let cycle = 0; cycle < 3; cycle++) {
            if (cycle > 0) await enterWorldFromMenu(page, 2026 + cycle);
            await waitForResource(page, () => window.__neoPort.getState().phase === 'world', 'world entered');
            await clickWorldButton(page, 'items');
            await waitForResource(page, () => window.__neoPort.getState().resources.counts.raw.loaded >= 10, 'raw textures loaded');
            let current = await state(page);
            const gown = current.world.inventoryUI.items.find((item) => item.defId === '78.4');
            assert.ok(gown, `cycle ${cycle} gown exists`);
            for (let i = 0; i < 8; i++) {
                await page.mouse.click(gown.x + gown.w / 2, gown.y + gown.h / 2);
                await page.waitForTimeout(30);
                await page.mouse.click(gown.x + gown.w / 2, gown.y + gown.h / 2);
                await page.waitForTimeout(45);
                current = await state(page);
                const groundGown = current.world.inventoryUI.items.find((item) => item.defId === '78.4' && item.source === 'ground');
                if (groundGown) {
                    await page.mouse.click(groundGown.x + groundGown.w / 2, groundGown.y + groundGown.h / 2);
                    await page.waitForTimeout(30);
                    await page.mouse.click(groundGown.x + groundGown.w / 2, groundGown.y + groundGown.h / 2);
                    await page.waitForTimeout(45);
                }
            }
            for (let i = 0; i < 6; i++) {
                await clickWorldButton(page, 'items');
                await page.waitForTimeout(40);
            }
            current = await state(page);
            if (current.panel.active === 'items') await clickWorldButton(page, 'items');
            await page.waitForTimeout(80);
            await clickWorldButton(page, 'menu');
            await waitPhase(page, 'menu');
            await page.waitForTimeout(100);
            current = await state(page);
            assert.equal(current.resources.counts.raw.loaded, 0, `cycle ${cycle} releases raw textures`);
            assert.ok(current.resources.counts.raw.released > 0, `cycle ${cycle} records raw release`);
            assert.deepEqual(current.resources.audio.loops, [], `cycle ${cycle} stops ambient loops`);
            assert.equal(current.resources.audio.activeMusic, 'cueTitleMusic');
            assert.ok(current.resources.counts.sounds.cached <= 24, `cycle ${cycle} keeps audio cache bounded`);
            assert.deepEqual(current.resources.diagnostics, [], `cycle ${cycle} has no resource diagnostics`);
            cycles.push({
                rawReleased: current.resources.counts.raw.released,
                texturesCached: current.resources.counts.textures.cached,
                soundsCached: current.resources.counts.sounds.cached,
                cacheHits: current.resources.cache.hits,
            });
        }
        assert.ok(cycles[2].rawReleased > cycles[0].rawReleased, 'each world cycle releases raw textures');
        assert.ok(cycles[2].texturesCached < cycles[0].texturesCached + 120, 'texture cache stays bounded across cycles');
        assert.ok(cycles[2].cacheHits > cycles[0].cacheHits, 'raw cache reuse grows across cycles');
        const heapEnd = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
        if (heapStart > 0 && heapEnd > 0) {
            const growthMb = (heapEnd - heapStart) / (1024 * 1024);
            assert.ok(growthMb < 160, `JS heap growth stays bounded across long flow: ${growthMb.toFixed(1)} MB`);
        }
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
    } finally {
        await context.close();
    }
});

test('stage 82 game over cue and return-to-menu audio lifecycle', { timeout: 180000 }, async () => {
    const { context, page, pageErrors } = await newPage(env, initScript);
    try {
        await openWorldSeeded(env, page, 2026);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        let st = await state(page);
        const { x, y } = st.world.player.hex;
        const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
        assert.ok(creature);
        await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, {
            conditions, asleep: false,
        }), [creature.id, [25, 50, 60, 149, 151, 498, 157, 506]]);
        const equipment = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgSequence(137)]);
        assert.equal(equipment.record.status, 'committed', equipment.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(9));
        const death = await page.evaluate((rolls) => {
            const original = Math.random;
            Math.random = () => 0.42;
            try {
                return window.__neoPort.debugCombatTransactionPlayerDeath(rolls, {});
            } finally {
                Math.random = original;
            }
        }, lcgSequence(272, 32));
        assert.equal(death.record.status, 'committed', death.record.reason);
        await waitPhase(page, 'gameover');
        await waitForResource(
            page,
            () => window.__neoPort.resources().audio.played.some((entry) => entry.cue === 'cueGameOver'),
            'game over cue played',
        );
        st = await state(page);
        assert.equal(st.phase, 'gameover');
        assert.ok(playedCues(st.resources).includes('cueGameOver'));
        assert.equal(st.resources.audio.activeMusic, 'cueGameOver');
        assert.equal(audioCue(st.resources, 'cueGameOver').loop, false);
        assert.deepEqual(st.resources.audio.loops, []);
        assert.equal(audioCue(st.resources, 'loopWildernessBirds').active, false);
        assert.ok((await page.evaluate(() => window.__playedMedia)).some((url) => url.includes('154_cueGameOver_cueGameOver.mp3')));

        const playAgain = st.gameOver.buttons.playAgain;
        await page.mouse.click(playAgain.x + playAgain.width / 2, playAgain.y + playAgain.height / 2);
        await waitPhase(page, 'menu');
        st = await state(page);
        assert.equal(st.phase, 'menu');
        assert.equal(st.resources.audio.activeMusic, 'cueTitleMusic');
        assert.equal(audioCue(st.resources, 'cueGameOver').active, false);
        assert.equal(audioCue(st.resources, 'cueTitleMusic').active, true);
        assert.ok(playedCues(st.resources).lastIndexOf('cueTitleMusic') > playedCues(st.resources).lastIndexOf('cueGameOver'));
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), []);
    } finally {
        await context.close();
    }
});
