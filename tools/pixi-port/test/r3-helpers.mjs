import assert from 'node:assert/strict';
import { state, waitPhase } from './helpers.mjs';

export async function openWorldSeeded(env, page, seed = 2026) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                window.__seedCalls = 0;
                Math.random = () => {
                    window.__seedCalls += 1;
                    v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
                    return v / 4294967296;
                };
            }, seed);
        }
    }
    await rewindInitialRestockRng(page, seed);
    return (await state(page)).world;
}

// Stage 77 adds StartGame RestockShops() RNG draws before encounterCheck.
// Deterministic combat tests were recorded against the pre-restock stream;
// rewind the LCG by the restock draw count so later gameplay draws match.
export async function rewindInitialRestockRng(page, seed) {
    await page.evaluate((sd) => {
        const draws = window.__neoPort.debugInitialRestockDraws?.() ?? 0;
        const total = window.__seedCalls ?? 0;
        const steps = Math.max(0, total - draws);
        let v = sd >>> 0;
        for (let i = 0; i < steps; i++) v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
        window.__seedCalls = steps;
        Math.random = () => {
            window.__seedCalls += 1;
            v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
            return v / 4294967296;
        };
    }, seed);
}

export const dateHours = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

export async function clickBattlePanelButton(page, key) {
    const w = (await state(page)).world;
    const b = w.battlePanel.buttons.find((v) => v.key === key);
    assert.ok(b, `battle panel button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

export async function clickWorldButton(page, key) {
    const w = (await state(page)).world;
    const b = w.buttons[key];
    assert.ok(b, `world button ${key}`);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

export async function spawnOnTile(page, tile, templateId = 1, patch = {}) {
    const creature = await page.evaluate(([t, id]) => window.__neoPort.debugCreatureSpawn(id, t.col, t.row, []),
        [tile, templateId]);
    assert.ok(creature, `spawn template ${templateId}`);
    if (Object.keys(patch).length) {
        await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p), [creature.id, patch]);
    }
    return creature;
}

export async function enterDefaultBattle(env, page, seed = 2026) {
    const w0 = await openWorldSeeded(env, page, seed);
    const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile);
    const creature = await spawnOnTile(page, tile, 1);
    await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
    let w = (await state(page)).world;
    assert.equal(w.lastMove.result, 'moved');
    assert.equal(w.blocked?.kind, 'combat');
    assert.ok(w.battle);
    await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
    w = (await state(page)).world;
    const callsBeforePanel = await page.evaluate(() => window.__seedCalls);
    await clickWorldButton(page, 'encounter');
    w = (await state(page)).world;
    assert.equal(w.battlePanel.open, true);
    assert.equal(await page.evaluate(() => window.__seedCalls), callsBeforePanel);
    return { w, w0, tile, creature, callsBeforePanel };
}

export const battleSight = (w, creatureId) => {
    const aiId = `ai:${creatureId}`;
    const playerPair = w.battle.pairs.find((p) => p.us === 'player' && p.them === aiId);
    const aiPair = w.battle.pairs.find((p) => p.us === aiId && p.them === 'player');
    return { playerPair, aiPair };
};
