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
const num = (v, fallback = 0) => v === '' || v == null ? fallback : Number(v);
const list = (v) => (v ?? '').split(',').filter(Boolean).map(Number);
const nested = (v) => [...(v ?? '').matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].split(',').map(Number));
const fullSourceMove = (id) => {
    const rows = [...xml.matchAll(/<table name="battlemoves">([\s\S]*?)<\/table>/g)];
    const row = rows.find((r) => r[1].includes(`<column name="strID">${id}</column>`));
    assert.ok(row, `original XML move ${id}`);
    const field = (name) => row[1].match(new RegExp(`<column name="${name}">([^<]*)<\\/column>`))?.[1] ?? '';
    const text = (name) => field(name).replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
        .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const ct = list(field('vChanceType'));
    return {
        id, name: text('strName'), success: text('strSuccess'), fail: text('strFail'), popUp: text('strPopUp'),
        chanceType: ct.length === 3 ? ct : [0, 0, 0],
        usPre: list(field('vUsPreConditions')), themPre: list(field('vThemPreConditions')),
        seeThem: num(field('nSeeThem'), 2), seeUs: num(field('nSeeUs'), 2),
        allOutOfRange: field('bAllOutOfRange') === '1', inAttackRange: field('bInAttackRange') === '1',
        minCharges: num(field('nMinCharges')), minRange: num(field('nMinRange'), -1),
        maxRange: num(field('nMaxRange'), -1), attackModeType: num(field('nAttackModeType'), -1),
        hexTypes: list(field('vHexTypes')), chance: num(field('fChance'), 1),
        priority: num(field('fPriority')), detect: num(field('fDetect'), 1),
        order: num(field('fOrder'), 0.5), fatigue: num(field('fFatigue')),
        groups: [['approach', 'bApproach'], ['fallBack', 'bFallBack'], ['offense', 'bOffense'],
            ['retreat', 'bRetreat'], ['position', 'bPosition'], ['passive', 'bPassive']]
            .filter(([, f]) => field(f) === '1').map(([g]) => g),
        consequences: Object.fromEntries(['vUsConditions', 'vThemConditions', 'vPairConditions',
            'vUsFailConditions', 'vThemFailConditions', 'vPairFailConditions']
            .map((k) => [k, nested(field(k))])),
    };
};
let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });
async function openWorld(page) {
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
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: tile.col, y: tile.row });
        assert.equal(w.blocked.kind, 'combat');
        assert.ok(w.battle, 'natural map contact creates a real same-hex Battle');
        assert.equal(w.battleEntry.creatureId, creature.id);
        assert.equal(w.battle.orderVerified, true);
        assert.ok(Number.isFinite(w.battle.combatants.find((a) => a.id === 'player').leader));
        const aiAfterContact = w.creatures.find((c) => c.id === creature.id);
        assert.equal(aiAfterContact.equipmentUnresolved, false);
        assert.equal(aiAfterContact.startingTreasureUnresolved, false);
        assert.ok(aiAfterContact.equipment);
        assert.ok(w.player.ap.left < start.ap);
        await page.waitForFunction(() => window.__neoPort.getState().world.buttons.encounter.visible === true);
        w = (await state(page)).world;
        assert.equal(w.buttons.encounter.visible, true);
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('encounter')), true);
        w = (await state(page)).world;
        assert.equal(w.battlePanel.open, true);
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
        assert.equal(battle.orderVerified, true, 'player leader is initialized at Creature.Initialize lifecycle');
        assert.equal(battle.hoursPerTurn, 0.01);
        assert.equal(battle.roundsResolved, 0);
        const options = await page.evaluate((id) => window.__neoPort.debugBattleOptions(id), creature.id);
        assert.equal(options.length, 63);
        for (const opt of options) assert.deepEqual(opt.move, fullSourceMove(opt.move.id), 'all 63 BattleMove fields match XML: ' + opt.move.id);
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

test('Battle sight flags and CheckAttack/CheckTrip read-only preview formulas', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        const { x, y } = w0.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { conditions: [25], sleepDebt: 0, detectionLevel: 999 }), creature.id);
        const before = checkpoint((await state(page)).world);
        const battle = await page.evaluate(() => window.__neoPort.debugCreateBattleAtCurrentHex([0.2, 0.3, 0.4]));
        assert.ok(battle);
        const playerPair = battle.pairs.find((p) => p.us === 'player');
        const aiPair = battle.pairs.find((p) => p.us === 'ai:' + creature.id);
        assert.ok(playerPair && aiPair);
        assert.equal(playerPair.them, 'ai:' + creature.id);
        assert.equal(playerPair.themSpotted, true, 'player sees lit creature via CanSeeCreature');
        assert.equal(playerPair.usSpotted, false, 'blind creature cannot see player');
        assert.equal(aiPair.usSpotted, true, 'inverse pair mirrors spotted flag');
        assert.equal(aiPair.themSpotted, false);
        assert.equal(battle.pairs[0].range, battle.pairs[1].range);

        const base = { defense: 0.2, light: 0.5, type: 0, range: 1, modeRange: 1,
            precip: false, cover: 0, modifier: 1, targetAsleep: false, targetSleepAwareness: 0.1,
            usSpotted: true, awarenessRoll: 0.5, hitRoll: 0.9 };
        const normal = await page.evaluate((i) => window.__neoPort.debugBattleAttackCheck(i),
            { ...base, hitRoll: 0.925 });
        assert.equal(normal.branch, 'normal');
        assert.ok(Math.abs(normal.chance - 0.925) < 1e-12);
        assert.equal(normal.hit, true, 'CheckAttack uses <= for the hit roll boundary');
        assert.equal(normal.draws, 1);
        assert.equal(normal.awarenessRoll, null);
        const normalMiss = await page.evaluate((i) => window.__neoPort.debugBattleAttackCheck(i),
            { ...base, hitRoll: 0.9250001 });
        assert.equal(normalMiss.hit, false);
        const sleepAuto = await page.evaluate((i) => window.__neoPort.debugBattleAttackCheck(i),
            { ...base, targetAsleep: true, awarenessRoll: 0.2, hitRoll: 0.999 });
        assert.equal(sleepAuto.branch, 'sleep-awake');
        assert.equal(sleepAuto.hit, true);
        assert.equal(sleepAuto.draws, 1);
        assert.equal(sleepAuto.chance, null);
        assert.equal(sleepAuto.hitRoll, null);
        const sleepAwake = await page.evaluate((i) => window.__neoPort.debugBattleAttackCheck(i),
            { ...base, targetAsleep: true, awarenessRoll: 0.1, hitRoll: 0.9 });
        assert.equal(sleepAwake.branch, 'normal', 'awareness roll <= threshold falls through to normal attack');
        assert.equal(sleepAwake.draws, 2);
        assert.equal(sleepAwake.hit, true);
        assert.equal(sleepAwake.awarenessRoll, 0.1);
        const unspotted = await page.evaluate((i) => window.__neoPort.debugBattleAttackCheck(i),
            { ...base, usSpotted: false, hitRoll: 0.999 });
        assert.equal(unspotted.branch, 'unspotted');
        assert.equal(unspotted.hit, true);
        assert.equal(unspotted.draws, 0);
        assert.equal(unspotted.chance, null);
        const sleepUnspotted = await page.evaluate((i) => window.__neoPort.debugBattleAttackCheck(i),
            { ...base, targetAsleep: true, usSpotted: false, awarenessRoll: 0.05, hitRoll: 0.999 });
        assert.equal(sleepUnspotted.branch, 'unspotted');
        assert.equal(sleepUnspotted.draws, 1, 'sleeping awareness roll is consumed before unspotted auto-hit');
        assert.equal(sleepUnspotted.hit, true);

        const tripBase = await page.evaluate((i) => window.__neoPort.debugBattleTrip(i),
            { ground: battle.ground, multiplier: 1, actorConditions: [], roll: 0 });
        assert.ok(Math.abs(tripBase.chance - battle.ground / 16) < 1e-12);
        assert.equal(tripBase.trip, true);
        const tripHigh = await page.evaluate((i) => window.__neoPort.debugBattleTrip(i),
            { ground: battle.ground, multiplier: 1, actorConditions: [], roll: 0.999 });
        assert.equal(tripHigh.trip, false);
        const tripHalf = await page.evaluate((i) => window.__neoPort.debugBattleTrip(i),
            { ground: battle.ground, multiplier: 1, actorConditions: [52], roll: 0 });
        assert.ok(Math.abs(tripHalf.chance - battle.ground / 32) < 1e-12);
        const tripZero = await page.evaluate((i) => window.__neoPort.debugBattleTrip(i),
            { ground: battle.ground, multiplier: 1, actorConditions: [370], roll: 0 });
        assert.equal(tripZero.chance, 0);
        assert.equal(tripZero.trip, false);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Combat transactions commit only verifiable battle models and roll back refusals', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const empty = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.4]));
        assert.equal(empty.record.status, 'refused');
        assert.equal(empty.record.applied, false);
        assert.match(empty.record.reason, /未同格/);
        assert.equal(empty.record.rngDraws, 0);
        assert.equal(empty.record.rngCursor, 0);
        assert.equal(empty.record.stateUnchanged, true);
        assert.equal(empty.battle, null);

        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        const before = checkpoint((await state(page)).world);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.4]));
        assert.equal(created.record.status, 'committed');
        assert.equal(created.record.applied, true);
        assert.equal(created.record.rngDraws, 3);
        assert.equal(created.record.rngCommitted, 3);
        assert.equal(created.record.rngCursor, 3);
        assert.equal(created.record.stateUnchanged, true);
        assert.ok(created.battle);
        assert.equal(created.battle.pairs.length, 2);
        assert.equal(created.battle.pairs[0].range, Math.trunc(created.battle.tile.minRange + 0.4 * (created.battle.tile.maxRange - created.battle.tile.minRange)));
        assert.equal(created.battle.roundsResolved, 0);
        assert.equal(created.battle.settlement, 'blocked-unresolved-equipment');
        assert.equal(created.record.detail.battle.range, created.battle.pairs[0].range);
        assert.deepEqual(checkpoint((await state(page)).world), before, 'model commit leaves core world state untouched');

        const existing = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.9, 0.9, 0.9]));
        assert.equal(existing.record.status, 'committed');
        assert.equal(existing.record.rngDraws, 0);
        assert.equal(existing.record.rngCommitted, 0);
        assert.equal(existing.record.detail.existing, true);
        assert.equal(existing.battle.pairs[0].range, created.battle.pairs[0].range);
        assert.deepEqual(checkpoint((await state(page)).world), before);

        const extra = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        assert.ok(extra);
        const beforeExtra = checkpoint((await state(page)).world);
        const conflict = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.5, 0.5, 0.5]));
        assert.equal(conflict.record.status, 'rolled-back');
        assert.equal(conflict.record.applied, false);
        assert.match(conflict.record.reason, /角色数量/);
        assert.equal(conflict.record.rngDraws, 0);
        assert.equal(conflict.record.rngCursor, 0);
        assert.equal(conflict.record.rngCommitted, 0);
        assert.equal(conflict.record.stateUnchanged, true);
        assert.equal(conflict.battle.pairs.length, 2, 'failed validation restores the previous battle');
        assert.deepEqual(checkpoint((await state(page)).world), beforeExtra);

        for (const moveId of ['90.33', '90.41', '90.44', '90.10']) {
            const tx = await page.evaluate(([id, mid]) => window.__neoPort.debugCombatTransactionMove(id, mid), [creature.id, moveId]);
            assert.equal(tx.record.status, 'refused');
            assert.equal(tx.record.applied, false);
            assert.equal(tx.record.rngDraws, 0);
            assert.equal(tx.record.rngCursor, 0);
            assert.equal(tx.record.stateUnchanged, true);
            assert.match(tx.record.reason, /EquipBestWeapon/);
            assert.equal(tx.response.ok, false);
            assert.equal(tx.battleUnchanged, true);
            assert.deepEqual(checkpoint((await state(page)).world), beforeExtra, 'battle move refusal is atomic for ' + moveId);
        }

        const formula = await page.evaluate(() => window.__neoPort.debugCombatTransactionFormula({
            attack: { defense: 0.2, light: 0.5, type: 0, range: 1, modeRange: 1,
                precip: false, cover: 0, modifier: 1, targetAsleep: true, targetSleepAwareness: 0.1,
                usSpotted: true, awarenessRoll: 0.2, hitRoll: 0.999 },
            trip: { ground: 0.5, multiplier: 1, actorConditions: [52], roll: 0 },
        }));
        assert.equal(formula.record.status, 'read-only');
        assert.equal(formula.record.applied, false);
        assert.equal(formula.record.rngDraws, 0);
        assert.equal(formula.record.rngCursor, 0);
        assert.equal(formula.record.stateUnchanged, true);
        assert.equal(formula.result.attack.branch, 'sleep-awake');
        assert.equal(formula.result.attack.hit, true);
        assert.equal(formula.result.attack.draws, 1);
        assert.ok(Math.abs(formula.result.trip.chance - 0.5 / 32) < 1e-12);
        assert.equal(formula.result.trip.trip, true);
        assert.deepEqual(checkpoint((await state(page)).world), beforeExtra);

        const log = await page.evaluate(() => window.__neoPort.debugCombatTransactions());
        assert.ok(log.length >= 8);
        assert.ok(log.every((r, i) => i === 0 || r.sequence > log[i - 1].sequence), 'transaction sequence increases');
        assert.equal(log[log.length - 1].kind, 'battle-formula');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
