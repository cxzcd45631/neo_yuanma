import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function clickNewGameItem(page, id) {
    const s = await state(page);
    const all = [...Object.values(s.newGame.boxes).flatMap((box) => box.items)];
    const item = all.find((it) => it.id === id);
    assert.ok(item, `new-game item ${id} available`);
    await page.mouse.click(item.x + item.width / 2, item.y + item.height / 2);
}

async function openWorldWithSelection(page, { skills = [], traits = [], seed = 2026 } = {}) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    for (const id of [...traits, ...skills]) await clickNewGameItem(page, id);
    const click = async (x, y) => { await page.mouse.click(x, y); };
    for (let i = 0; i < 4; i++) {
        const s = await state(page);
        if (s.phase !== 'newgame') break;
        const b = s.newGame.buttons.confirm;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(50);
    }
    await waitPhase(page, 'encounter');
    let s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); const b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, seed);
        }
    }
    return (await state(page)).world;
}

const metadata = (page) => page.evaluate(() => window.__neoPort.debugCharacterMetadata());
const saveRaw = async (page) => {
    const saved = await page.evaluate(() => window.__neoPort.debugSaveGame());
    assert.equal(saved.record.status, 'committed', saved.record.reason);
    return page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
};
const metaFields = (m) => ({
    playerName: m.playerName, skills: m.skills, traits: m.traits,
    knownRecipeIds: m.knownRecipeIds, startHex: m.startHex,
    stats: m.stats, derivedStats: m.derivedStats, activeConditionIds: m.activeConditionIds,
});

test('loading two different characters restores skills/traits/recipes/startHex/stats; invalid, apply-throw and validate-fail keep every field and save bytes intact', async () => {
    const a = await newPage(env);
    const b = await newPage(env);
    try {
        await openWorldWithSelection(a.page, { skills: ['91.1'], traits: [], seed: 2026 });
        await openWorldWithSelection(b.page, { skills: ['91.8'], traits: ['96.0'], seed: 2026 });
        await b.page.evaluate(() => window.__neoPort.debugLearnRecipe(1));
        const metaA = await metadata(a.page);
        const metaB = await metadata(b.page);
        assert.notDeepEqual(metaA.skills, metaB.skills);
        assert.notDeepEqual(metaA.traits, metaB.traits);
        assert.notDeepEqual(metaA.knownRecipeIds, metaB.knownRecipeIds);
        assert.ok(metaB.knownRecipeIds.includes(1));
        const rawA = await saveRaw(a.page);
        const rawB = await saveRaw(b.page);
        // Keep A's original save bytes in storage as the independent comparison baseline.
        const originalStorage = await a.page.evaluate(() => localStorage.getItem('nsSGv1'));
        assert.equal(originalStorage, rawA);

        // Normal load of B into A restores all metadata, recipes, stats and conditions.
        const loadB = await a.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawB);
        assert.equal(loadB.record.status, 'committed', loadB.record.reason);
        const loadedB = await metadata(a.page);
        assert.deepEqual(metaFields(loadedB), metaFields(metaB));
        const stateB = (await state(a.page)).world.state;
        assert.deepEqual(stateB.skills, metaB.skills);
        assert.deepEqual(stateB.traits, metaB.traits);
        assert.deepEqual(stateB.knownRecipes, metaB.knownRecipes);
        assert.equal(await a.page.evaluate(() => localStorage.getItem('nsSGv1')), originalStorage,
            'raw override load leaves original save bytes intact');

        // Corrupt currentHex coordinate (spec reproduction) is rejected before apply.
        const badCoord = JSON.parse(rawB);
        badCoord.objSG.meta.knownRecipeIds = [12, 34];
        badCoord.objSG.snapshot.currentHex.x = -10;
        const rejected = await a.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(badCoord));
        assert.equal(rejected.record.status, 'refused');
        assert.match(rejected.record.reason, /当前坐标非法/);
        assert.deepEqual(metaFields(await metadata(a.page)), metaFields(metaB));
        assert.equal(await a.page.evaluate(() => localStorage.getItem('nsSGv1')), originalStorage);

        // Invalid recipe metadata is rejected too.
        const badMeta = JSON.parse(rawB);
        badMeta.objSG.meta.knownRecipeIds = [999999];
        badMeta.objSG.snapshot.knownRecipeIds = [999999];
        const rejectedMeta = await a.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), JSON.stringify(badMeta));
        assert.equal(rejectedMeta.record.status, 'refused');
        assert.match(rejectedMeta.record.reason, /配方元数据非法/);
        assert.deepEqual(metaFields(await metadata(a.page)), metaFields(metaB));

        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await a.page.evaluate(([r, f]) => window.__neoPort.debugLoadGameRaw(r, { fault: f }),
                [rawB, fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.deepEqual(metaFields(await metadata(a.page)), metaFields(metaB),
                `${fault} restores metadata/skills/traits/recipes/stats`);
            assert.equal(await a.page.evaluate(() => localStorage.getItem('nsSGv1')), originalStorage,
                `${fault} restores original save bytes`);
        }

        // Legal different startHex (21,164) applied then failed must roll back, not leak.
        const shifted = JSON.parse(rawB);
        shifted.objSG.meta.startHex.x = 21;
        shifted.objSG.snapshot.startHex.x = 21;
        const shiftedRaw = JSON.stringify(shifted);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await a.page.evaluate(([r, f]) => window.__neoPort.debugLoadGameRaw(r, { fault: f }),
                [shiftedRaw, fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            const afterFault = await metadata(a.page);
            assert.deepEqual(afterFault.startHex, { x: 20, y: 164 }, `${fault} must not leak startHex`);
            assert.deepEqual(metaFields(afterFault), metaFields(metaB), `${fault} leaves character metadata unchanged`);
            assert.equal(await a.page.evaluate(() => localStorage.getItem('nsSGv1')), originalStorage);
        }

        // A valid shifted-start save commits and updates startHex; loading B again restores it.
        const loadShifted = await a.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), shiftedRaw);
        assert.equal(loadShifted.record.status, 'committed', loadShifted.record.reason);
        assert.deepEqual((await metadata(a.page)).startHex, { x: 21, y: 164 });
        const loadB2 = await a.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawB);
        assert.equal(loadB2.record.status, 'committed', loadB2.record.reason);
        assert.deepEqual(metaFields(await metadata(a.page)), metaFields(metaB));

        // After failures the world can continue playing (move) and then reload another valid save.
        const w = (await state(a.page)).world;
        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        await a.page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        const moved = (await state(a.page)).world;
        assert.deepEqual(moved.player.hex, { x: tile.col, y: tile.row });
        const loadA = await a.page.evaluate((r) => window.__neoPort.debugLoadGameRaw(r), rawA);
        assert.equal(loadA.record.status, 'committed', loadA.record.reason);
        assert.deepEqual(metaFields(await metadata(a.page)), metaFields(metaA));
        const stateA = (await state(a.page)).world.state;
        assert.deepEqual(stateA.skills, metaA.skills);
        assert.deepEqual(stateA.traits, metaA.traits);
        assert.deepEqual(stateA.knownRecipes, metaA.knownRecipes);
        assert.deepEqual(a.pageErrors, []);
        assert.deepEqual(b.pageErrors, []);
    } finally {
        await a.context.close();
        await b.context.close();
    }
});
