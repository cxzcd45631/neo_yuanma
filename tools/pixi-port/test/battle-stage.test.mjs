import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const xml = readFileSync(fileURLToPath(new URL('../../../data/battlemoves.xml', import.meta.url)), 'utf8');
const sourceMove = (id) => {
    const rows = [...xml.matchAll(/<table name="battlemoves">([\s\S]*?)<\/table>/g)];
    const row = rows.find((r) => r[1].includes(`<column name="strID">${id}</column>`));
    assert.ok(row, `original XML move ${id}`);
    const field = (name) => row[1].match(new RegExp(`<column name="${name}">([^<]*)<\\/column>`))?.[1] ?? '';
    return { id, name: field('strName'), chanceType: field('vChanceType').split(',').map(Number),
        order: Number(field('fOrder')), fatigue: Number(field('fFatigue')),
        usPre: field('vUsPreConditions').split(',').filter(Boolean).map(Number) };
};
let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });
async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(50); };
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') { b = s.newGame.buttons.confirm; await click(b.x + b.width / 2, b.y + b.height / 2); }
    await waitPhase(page, 'encounter');
    s = await state(page);
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}
const checkpoint = (w) => ({ ap: w.player.ap.left, date: w.date, inventory: w.inventory,
    wounds: w.wounds, conditions: w.state.conditions, asleep: w.player.asleep,
    turns: w.turns, creatures: w.creatures });

test('XML move table, Battle/CombatPair range and immutable co-located initialization', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        const creature = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), tile);
        assert.ok(creature);
        const start = checkpoint((await state(page)).world);
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreateBattleAtCurrentHex([0.2, 0.3, 0.4])), null,
            'adjacent target is not a same-hex combatant');
        assert.deepEqual(checkpoint((await state(page)).world), start);
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry.creatureId, creature.id);
        assert.deepEqual(checkpoint(w), start);
        await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
        w = (await state(page)).world;
        assert.equal(w.buttons.encounter.visible, true);
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('encounter')), true);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
        assert.match(w.battlePanel.text, /未结算/);
        assert.deepEqual(checkpoint(w), start);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('an AI that appears on the player hex opens a tracked battle without settling a map turn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        const before = checkpoint((await state(page)).world);
        await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        const after = (await state(page)).world;
        assert.equal(after.blocked.kind, 'combat');
        assert.equal(after.battleEntry.creatureId, creature.id);
        assert.ok(after.battle?.pairs.some((pair) => pair.them === `ai:${creature.id}`));
        assert.equal(after.battle.roundsResolved, 0);
        assert.deepEqual(checkpoint(after), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('attacks, movement, defense, retreat and corpse actions atomically refuse when AI equipment is unknown', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const tile = w.ring1.find((t) => t.passable && !t.barterTile);
        const creature = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), tile);
        assert.ok(creature);
        for (const id of ['90.33', '90.41', '90.30', '90.44', '90.43', '90.10', '90.89']) {
            const source = sourceMove(id);
            assert.ok(source.name);
            const before = checkpoint((await state(page)).world);
            const response = await page.evaluate(([cid, mid]) => window.__neoPort.debugTryBattleMove(cid, mid), [creature.id, id]);
            assert.deepEqual(response.ok, false);
            assert.match(response.reason, /尚未同格/);
            w = (await state(page)).world;
            assert.deepEqual(w.battleLastAttempt, { creatureId: creature.id, templateId: creature.templateId,
                action: id, at: { x: creature.col, y: creature.row }, reason: response.reason });
            assert.deepEqual(checkpoint(w), before, `atomic refusal for ${id}`);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('real same-hex creature produces original sampled distance and XML-driven options but not a settled turn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        assert.ok(creature);
        const before = checkpoint((await state(page)).world);
        const battle = await page.evaluate(() => window.__neoPort.debugCreateBattleAtCurrentHex([0.2, 0.3, 0.4]));
        assert.ok(battle);
        assert.equal(battle.pairs.length, 2);
        assert.equal(battle.pairs[0].range, Math.trunc(battle.tile.minRange + 0.4 * (battle.tile.maxRange - battle.tile.minRange)));
        assert.equal(battle.pairs[0].range, battle.pairs[1].range);
        assert.equal(battle.cover, Math.min(1, 0.2 * 0.33 * (w.current.cost + w.current.vizLimiter)));
        assert.equal(battle.ground, Math.min(1, 0.3 + (w.weather.bPrecip ? 0.25 : 0)));
        assert.equal(battle.orderVerified, false, 'player leader has not been persisted in this port');
        assert.equal(battle.hoursPerTurn, 0.01);
        assert.equal(battle.roundsResolved, 0);
        const options = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        assert.equal(options.length, 63);
        assert.deepEqual(options, await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id),
            'read-only options never commit the chance roll');
        for (const id of ['90.33', '90.41', '90.44', '90.43', '90.10']) {
            const opt = options.find((v) => v.move.id === id);
            assert.ok(opt);
            const src = sourceMove(id);
            assert.equal(opt.move.name, src.name);
            assert.deepEqual(opt.move.chanceType, src.chanceType);
            assert.equal(opt.move.order, src.order);
            assert.equal(opt.move.fatigue, src.fatigue);
            assert.deepEqual(opt.move.usPre, src.usPre);
        }
        for (const id of ['90.33', '90.41', '90.10', '90.89']) {
            const response = await page.evaluate(([cid, mid]) => window.__neoPort.debugTryBattleMove(cid, mid), [creature.id, id]);
            assert.equal(response.ok, false);
            assert.match(response.reason, /EquipBestWeapon/);
        }
        w = (await state(page)).world;
        assert.equal(w.battle.roundsResolved, 0);
        assert.deepEqual(checkpoint(w), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('formula-only hit/miss and retreat probability keep all runtime state unchanged', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const before = checkpoint(w);
        const hit = await page.evaluate(() => window.__neoPort.debugBattleFormula('hit',
            { defense: 0.2, light: 0.5, type: 0, range: 1, modeRange: 1, precip: false, cover: 0, modifier: 1 }));
        assert.equal(hit, 1 - 0.2 + 0.5 * 0.25);
        assert.equal(0.8 <= hit, true, 'formula-only hypothetical hit roll');
        assert.equal(0.95 <= hit, false, 'formula-only hypothetical miss roll');
        const ranged = await page.evaluate(() => window.__neoPort.debugBattleFormula('hit',
            { defense: 0.2, light: 0, type: 1, range: 4, modeRange: 8, precip: true, cover: 0.1, modifier: 0.5 }));
        const ratio = 4 / 9;
        assert.ok(Math.abs(ranged - (0.8 - ratio * 0.15) * (1 - ratio) * 0.9 * 0.5) < 1e-12);
        const retreat = await page.evaluate(() => window.__neoPort.debugBattleFormula('retreat',
            { range: 3, min: 1, max: 5, actorMoves: 5, opponentMoves: 3, opponentEngages: true,
                opponentSpottedActor: true, opponentConditions: new Set([143, 477]), actorConditions: new Set() }));
        assert.equal(retreat, 0.5 + 0.2 + 0.2 - 0.2);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
