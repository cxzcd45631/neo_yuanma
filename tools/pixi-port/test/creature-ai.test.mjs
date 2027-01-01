import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const dataDir = fileURLToPath(new URL('../../../data/', import.meta.url));
const table = (name) => [...readFileSync(`${dataDir}${name}.xml`, 'utf8').matchAll(new RegExp(`<table name="${name}">([\\s\\S]*?)</table>`, 'g'))]
    .filter((m) => m[1].includes('<column name="id">'))
    .map((m) => Object.fromEntries([...m[1].matchAll(/<column name="([^"]+)">([^<]*)<\/column>/g)].map((c) => [c[1], c[2]])));
const sources = table('creaturesources');
const templates = table('creatures');
const factions = table('factions');
const forbidden = table('forbiddenhexes');
const barter = table('barterhexes');
const conditions = table('conditions');
const hexTypes = table('hextypes');
const triggers = table('encountertriggers');
const AI_POINTER_CONDITIONS = [103, 104, 105, 63, 173, 177, 181, 861];
let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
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
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => { window.__origRandom = Math.random; window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122]; Math.random = () => window.__q.shift() ?? 0.99; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page);
        b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        // Keep the opening chain deterministic so world time-of-day and
        // visibility do not vary between runs.
        if (expected === 12) await page.evaluate(() => { Math.random = () => 0.5; });
    }
    return (await state(page)).world;
}

// Reference formula is computed from the XML independently of the port's parser.
function distance(a, b) {
    const dx = Math.abs(2 * a.x + a.y % 2 - 2 * b.x - b.y % 2);
    const dy = Math.abs(a.y - b.y);
    return dx + Math.max(0, dy - dx) / 2;
}
function expectedSource(tile, r) {
    const entries = sources.filter((s) => Number(s.nX) >= 0 && Number(s.nY) >= 0)
        .map((s) => ({ s, weight: Number(s.fWeight) / distance(tile, { x: Number(s.nX), y: Number(s.nY) }) ** 2 }))
        .sort((a, b) => b.weight - a.weight);
    const sum = entries.reduce((n, e) => n + e.weight, 0);
    let total = 0;
    return entries.find((e) => (total += e.weight / sum) > r)?.s;
}

test('XML source distance² weights, int-truncated group count, faction maps and first-seen population', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        assert.equal(w.creatures.length, 0, 'DM.Initialize m_nStartingCreatureCount = 0');
        for (const [x, y, roll] of [[20, 130, 0], [20, 130, 0.4], [20, 130, 0.85], [40, 164, 0.1]]) {
            const s = expectedSource({ x, y }, roll);
            assert.ok(s);
            const actual = await page.evaluate((a) => window.__neoPort.debugCreatureRules(...a), [x, y, [roll, 0.74]]);
            assert.equal(actual.sourceId, Number(s.id));
            assert.equal(actual.creatureId, Number(s.nCreatureID));
            assert.equal(actual.count, Math.trunc(Number(s.nMin) + 0.74 * Number(s.nMax)));
        }
        const tile = w.ring2.find((t) => t.passable && !barter.some((b) => Number(b.nX) === t.col && Number(b.nY) === t.row) && !forbidden.some((f) => Number(f.nX) === t.col && Number(f.nY) === t.row));
        assert.ok(tile);
        const orig = templates.find((t) => t.id === '1');
        const group = await page.evaluate((p) => window.__neoPort.debugCreatureGroup(13, p.col, p.row, [0.74]), tile);
        assert.equal(group.length, 1, 'source 13: min 1 max 1, 1 + .74 truncates to 1');
        assert.deepEqual([group[0].col, group[0].row, group[0].templateId], [tile.col, tile.row, Number(orig.id)]);
        const now = (await state(page)).world;
        const c = now.creatures.find((v) => v.id === group[0].id);
        const map = Object.fromEntries(factions.find((f) => Number(f.id) === Number(orig.nFaction)).dictFactions.split(',').map((p) => p.split('=').map(Number)));
        assert.equal(c.factionRep['0'], map['0']);
        assert.equal(c.faction, Number(orig.nFaction));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('source at exact origin follows AS3 NaN fallback; faction relation remains directional', async () => {
    const { page, context } = await newPage(env);
    try {
        await openWorld(page);
        const s = await page.evaluate(() => window.__neoPort.debugCreatureRules(28, 78, [0.01, 0.5]));
        assert.equal(s.sourceId, 0, 'Infinity/Infinity falls back to Random source, not source 13');
        assert.equal(s.creatureId, 1);
        const target = await page.evaluate(() => {
            for (let y = 90; y < 150; y++) for (let x = 15; x < 40; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        });
        assert.ok(target);
        const a = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), target);
        const b = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), target);
        assert.ok(a && b);
        const after = (await state(page)).world;
        assert.equal(after.creatures[0].factionRep['2'], -100);
        assert.equal(after.creatures[1].factionRep['1'], -10);
        assert.notEqual(after.creatures[0].factionRep['0'], after.creatures[1].factionRep['0']);
    } finally { await context.close(); }
});

test('Default AI discovery advances one hour and creates a real battle instead of preflighting a block', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const adjacent = w.ring1.find((t) => t.passable && !t.barterTile && !forbidden.some((f) => Number(f.nX) === t.col && Number(f.nY) === t.row));
        assert.ok(adjacent);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), adjacent);
        assert.ok(c);
        w = (await state(page)).world;
        assert.equal(w.creatures.length, 1);
        const before = { date: w.date, ap: w.player.ap.left, turns: w.turns,
            creature: w.creatures[0], asleep: w.player.asleep };
        const res = await page.evaluate((p) => { const w = window.__neoPort; return w.debugCreatureStep([0.5]); }, adjacent);
        assert.equal(res.blocked.kind, 'combat');
        w = (await state(page)).world;
        const hoursBefore = before.date.year * 372 * 24 + before.date.month * 31 * 24 + before.date.day * 24 + before.date.hour;
        const hoursAfter = w.date.year * 372 * 24 + w.date.month * 31 * 24 + w.date.day * 24 + w.date.hour;
        assert.equal(hoursAfter - hoursBefore, 1, 'real turn advances exactly one hour');
        assert.equal(w.turns, before.turns + 1, 'turn counter increments once');
        assert.equal(w.player.ap.left, w.player.ap.movesPerTurn + w.player.ap.modifier,
            'AP settles once for the new turn');
        assert.equal(w.player.asleep, before.asleep);
        assert.equal(w.state.gameOver, null);
        assert.ok(w.battle, 'default discovery creates a real battle');
        assert.equal(w.blocked.kind, 'combat');
        const ai = w.creatures[0];
        assert.deepEqual([ai.col, ai.row], [w.player.hex.x, w.player.hex.y]);
        assert.deepEqual(ai.conditions, [...before.creature.conditions, ...AI_POINTER_CONDITIONS],
            'AI base conditions plus Creature.UpdateStatus pointer conditions are preserved');
        assert.ok(ai.equipment);
        assert.equal(ai.equipmentUnresolved, false);
        const sleep = await page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
        assert.equal(sleep.reason, 'blocked');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI passability uses XML forbidden/shop tiles; non-combat patrol advances one hour', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        for (const row of barter) {
            const can = await page.evaluate(({ x, y }) => window.__neoPort.debugCreatureCanEnter(x, y), { x: Number(row.nX), y: Number(row.nY) });
            assert.equal(can, false, `shop ${row.nX},${row.nY}`);
        }
        for (const row of forbidden.slice(0, 4)) {
            const can = await page.evaluate(({ x, y }) => window.__neoPort.debugCreatureCanEnter(x, y), { x: Number(row.nX), y: Number(row.nY) });
            assert.equal(can, false, `forbidden ${row.nX},${row.nY}`);
        }
        const far = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2) && w.debugCreatureCanEnter(x + 1, y))
                    return { x, y };
            }
            return null;
        });
        assert.ok(far, 'find passable interior with multiple adjacent tiles');
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), far);
        assert.ok(c);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { movesLeft: 1, conditions: [], sleepDebt: 0 }), c.id);
        w = (await state(page)).world;
        const initial = { date: w.date, turns: w.turns };
        const tick = await page.evaluate(() => window.__neoPort.debugCreatureStep([0]));
        assert.equal(tick.blocked, null);
        w = (await state(page)).world;
        assert.equal(w.turns, initial.turns + 1);
        assert.equal(w.date.hour, (initial.date.hour + 1) % 24);
        assert.equal(distance({ x: c.col, y: c.row }, { x: w.creatures[0].col, y: w.creatures[0].row }), 1);
        const patrolDest = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y),
            { x: w.creatures[0].col, y: w.creatures[0].row });
        assert.equal(w.creatures[0].sleepDebt, 1 + patrolDest.cost * (1 + statMod([], 'm_fFatigueModifier')));
        assert.equal(w.creatures[0].equipmentUnresolved, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Waypoint completion blocks its encounter before time/AP changes', async () => {
    const { page, context } = await newPage(env);
    try {
        const w = await openWorld(page);
        const target = await page.evaluate(() => {
            for (let y = 20; y < 120; y++) for (let x = 5; x < 40; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        });
        assert.ok(target);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), target);
        assert.ok(c);
        await page.evaluate((args) => window.__neoPort.debugCreaturePatch(args.id,
            { movesLeft: 1, conditions: [], sleepDebt: 0, waypoints: [{ x: args.x, y: args.y, encounterId: 236 }] }),
            { id: c.id, ...target });
        const r = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(r.blocked.kind, 'encounter');
        assert.deepEqual(r.blocked.encounterIds, [236]);
        const after = (await state(page)).world;
        assert.deepEqual(after.date, w.date);
        assert.equal(after.turns, w.turns);
        assert.deepEqual([after.creatures[0].col, after.creatures[0].row], [c.col, c.row]);
    } finally { await context.close(); }
});

test('Waypoint arrival after movement blocks its encounter atomically; intermediate approach does not', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spots = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2) && w.debugCreatureCanEnter(x, y + 4))
                    return { a: { x, y }, b: { x, y: y + 2 }, c: { x, y: y + 4 } };
            }
            return null;
        });
        assert.ok(spots);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), spots.a);
        assert.ok(c);
        // Intermediate step (waypoint 2 tiles away, 1 AP): moves without triggering.
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id, {
            movesLeft: 1, conditions: [], sleepDebt: 0, detectionLevel: 999,
            waypoints: [{ x: a.wp.x, y: a.wp.y, encounterId: 236 }],
        }), { id: c.id, wp: spots.c });
        const mid = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(mid.blocked, null);
        let now = (await state(page)).world;
        let creature = now.creatures.find((v) => v.id === c.id);
        assert.deepEqual([creature.col, creature.row], [spots.b.x, spots.b.y]);
        assert.equal(creature.waypoints.length, 1);
        // Next step lands on the waypoint tile -> whole turn blocks before commit.
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { movesLeft: 1, conditions: [], sleepDebt: 0 }), c.id);
        const before = structuredClone((await state(page)).world);
        const arrive = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(arrive.blocked.kind, 'encounter');
        assert.deepEqual(arrive.blocked.encounterIds, [236]);
        assert.equal(arrive.rngCursor, 0);
        now = (await state(page)).world;
        assert.deepEqual(now.date, before.date);
        assert.equal(now.turns, before.turns);
        assert.equal(now.player.ap.left, before.player.ap.left);
        assert.deepEqual(now.inventory, before.inventory);
        assert.deepEqual(now.creatures, before.creatures);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('headHomeLoot approach moves home and deposit at home blocks atomically', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spots = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2) && w.debugCreatureCanEnter(x, y + 4))
                    return { a: { x, y }, b: { x, y: y + 2 }, c: { x, y: y + 4 } };
            }
            return null;
        });
        assert.ok(spots);
        const c1 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), spots.a);
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id, {
            movesLeft: 1, conditions: [494], sleepDebt: 0, detectionLevel: 999, home: a.c, headHomeLoot: true,
        }), { id: c1.id, c: spots.c });
        const lootStep = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(lootStep.blocked, null);
        let snap = (await state(page)).world.creatures.find((v) => v.id === c1.id);
        assert.deepEqual([snap.col, snap.row], [spots.b.x, spots.b.y]);
        assert.equal(snap.headHomeLoot, true);
        assert.notEqual(snap.activity, '');
        // At home with headHomeLoot: DepositLoot is unimplemented -> atomic block.
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id, {
            movesLeft: 1, conditions: [494], sleepDebt: 0, home: a.home, headHomeLoot: true,
        }), { id: c1.id, home: spots.b });
        const before = structuredClone((await state(page)).world);
        const deposit = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(deposit.blocked.kind, 'unresolved');
        assert.match(deposit.blocked.reason, /战利品/);
        assert.equal(deposit.rngCursor, 0);
        const after = (await state(page)).world;
        assert.deepEqual(after.creatures, before.creatures);
        assert.deepEqual(after.date, before.date);
        assert.equal(after.turns, before.turns);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('headHomeSleep approach sets flag and sleeping at home uses Asleep setter and wakes with full AP', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spots = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2) && w.debugCreatureCanEnter(x, y + 4))
                    return { a: { x, y }, b: { x, y: y + 2 }, c: { x, y: y + 4 } };
            }
            return null;
        });
        assert.ok(spots);
        const c2 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), spots.a);
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id, {
            movesLeft: 1, conditions: [], sleepDebt: 0, detectionLevel: 999, home: a.c, headHomeSleep: true,
        }), { id: c2.id, c: spots.c });
        const sleepStep = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(sleepStep.blocked, null);
        let snap = (await state(page)).world.creatures.find((v) => v.id === c2.id);
        assert.deepEqual([snap.col, snap.row], [spots.b.x, spots.b.y]);
        assert.equal(snap.headHomeSleep, true);
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id, {
            movesLeft: 1, conditions: [], sleepDebt: 0, home: a.home, headHomeSleep: true,
        }), { id: c2.id, home: spots.b });
        const before = structuredClone((await state(page)).world);
        const sleepStep2 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1]));
        assert.equal(sleepStep2.blocked, null);
        assert.ok(sleepStep2.rngCursor > 0, 'Asleep=false setter draws Math.random and waking restores AP');
        const after = (await state(page)).world;
        const slept = after.creatures.find((v) => v.id === c2.id);
        assert.deepEqual([slept.col, slept.row], [spots.b.x, spots.b.y]);
        assert.equal(slept.headHomeSleep, true);
        assert.equal(slept.asleep, false, 'sleepDebt 0 wakes through Asleep=false setter in EndTurn');
        assert.equal(slept.conditions.includes(18), false, 'waking removes condition 18');
        assert.equal(slept.conditions.includes(143), true, 'Asleep=true applied KnockDown condition 143');
        assert.equal(slept.movesLeft, 3, 'waking restores nMovesPerTurn without condition 18 modifier');
        assert.equal(after.turns, before.turns + 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('lastFail tile gate and retry timer follow AICreature.Move', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spots = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2))
                    return { a: { x, y }, b: { x, y: y + 2 } };
            }
            return null;
        });
        assert.ok(spots);
        const c3 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), spots.a);
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id, {
            movesLeft: 1, conditions: [], sleepDebt: 0, detectionLevel: 999,
            lastFail: a.b, lastFailTimer: 2,
        }), { id: c3.id, b: spots.b });
        const gated = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.equal(gated.blocked, null);
        let snap = (await state(page)).world.creatures.find((v) => v.id === c3.id);
        assert.notDeepEqual([snap.col, snap.row], [spots.b.x, spots.b.y], 'lastFail tile is forbidden while timer >= 0');
        assert.equal(snap.lastFailTimer, 1);
        assert.deepEqual(snap.lastFail, spots.b);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
            movesLeft: 1, conditions: [], sleepDebt: 0, lastFailTimer: -1,
        }), c3.id);
        const retried = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.equal(retried.blocked, null);
        snap = (await state(page)).world.creatures.find((v) => v.id === c3.id);
        assert.equal(snap.lastFail, null, 'm_nLastFailTimer < 0 clears m_tilLastFail after AlignCreatureToHex');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Sleep debt >144 at home sets AI asleep, reduces sleep debt and stays asleep', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const target = await page.evaluate(() => {
            for (let y = 20; y < 120; y++) for (let x = 5; x < 40; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        });
        assert.ok(target);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), target);
        assert.ok(c);
        const before = { date: w.date, turns: w.turns };
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { movesLeft: 1, sleepDebt: 145, conditions: [] }), c.id);
        const result = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.2]));
        assert.equal(result.blocked, null);
        const after = (await state(page)).world;
        const slept = after.creatures[0];
        assert.equal(slept.asleep, true, 'sleepDebt > 144 at home sets Asleep=true');
        assert.equal(slept.hoursSlept, 1);
        assert.ok(slept.sleepDebt < 145 && slept.sleepDebt > 0, 'EndTurn sleep quality reduces sleep debt but keeps asleep');
        assert.equal(slept.movesLeft, 0);
        assert.equal(slept.conditions.includes(18), true);
        assert.equal(slept.conditions.includes(143), true);
        assert.equal(slept.conditions.includes(8), true, 'UpdateStatus rest pointer condition 8 at debt >= 96');
        assert.equal(after.turns, before.turns + 1);
        assert.ok(after.date.hour !== before.date.hour || after.date.day !== before.date.day);
        assert.deepEqual([slept.col, slept.row], [c.col, c.row]);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Creature.CanSeeCreature rejects equality and sleeping observer', async () => {
    const { page, context } = await newPage(env);
    try {
        await openWorld(page);
        const p = (d, v, asleep = false) => page.evaluate((a) => window.__neoPort.debugCreatureDetectionFormula(...a),
            [d, v, 0, 0, asleep]);
        const light = await page.evaluate(() => window.__neoPort.debugCreatureCurrentLight());
        assert.equal(await p(1, 1 - light), false, 'equality does not count as seeing target');
        assert.equal(await p(1, 1 - light + 0.01), true);
        assert.equal(await p(-999, 999, true), false);
    } finally { await context.close(); }
});

test('Other-faction AI detection blocks only when CanSeeCreature succeeds', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spots = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2))
                    return { a: { x, y }, b: { x, y: y + 2 } };
            }
            return null;
        });
        assert.ok(spots);
        const observer = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), spots.a);
        const target = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), spots.b);
        await page.evaluate((a) => {
            const w = window.__neoPort;
            // Condition 392 (+0.6 morale) makes moraleSituHidden exceed the
            // hostile target score so AICreature.Move approaches into contact.
            w.debugCreaturePatch(a.o, { movesLeft: 1, conditions: [392], sleepDebt: 0, detectionLevel: -999 });
            w.debugCreaturePatch(a.t, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: 999, leader: -1 });
        }, { o: observer.id, t: target.id });
        const before = structuredClone((await state(page)).world);
        const step = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.equal(step.blocked.kind, 'combat');
        assert.equal(step.blocked.creatureId, observer.id);
        assert.match(step.blocked.reason, /其他阵营生物/);
        assert.equal(step.rngCursor, 0);
        const after = (await state(page)).world;
        assert.deepEqual(after.creatures, before.creatures);
        assert.deepEqual(after.date, before.date);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Blind AI and observer conditions 367/464 skip hostile detection', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const start = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        });
        assert.ok(start);
        const blind = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), start);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 1, conditions: [], sleepDebt: 0, detectionLevel: 999, leader: -1 }), blind.id);
        const visible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), blind.id);
        const layout = await page.evaluate((a) => {
            const w = window.__neoPort;
            const player = w.getState().world.player.hex;
            const odd = a.start.y % 2 === 1;
            const ring = [[0, -2], [0.5, -1], [0.5, 1], [0, 2], [-0.5, 1], [-0.5, -1]]
                .map(([dx, dy]) => ({ x: odd ? Math.ceil(a.start.x + dx) : a.start.x + dx, y: a.start.y + dy }));
            const passable = ring.filter((t) => w.debugCreatureCanEnter(t.x, t.y));
            const target = passable.find((t) => !(t.x === player.x && t.y === player.y) &&
                a.visible.some((v) => v.x === t.x && v.y === t.y));
            if (!target) return null;
            const safe = passable.find((t) => !(t.x === target.x && t.y === target.y));
            if (!safe) return null;
            return { target, safeRoll: (passable.indexOf(safe) + 0.5) / passable.length };
        }, { visible, start });
        assert.ok(layout, 'visible hostile adjacent tile and a safe random target');
        const target = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), layout.target);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: 999, leader: -1 }), target.id);
        const s1 = await page.evaluate((roll) => window.__neoPort.debugCreatureStep([0.5, roll, ...Array(300).fill(0.5)]), layout.safeRoll);
        assert.equal(s1.blocked, null, 'blind AI cannot see hostile target');

        const obs367 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), start);
        await page.evaluate((a) => {
            const w = window.__neoPort;
            w.debugCreaturePatch(a.blind, { movesLeft: 0, conditions: [], leader: -1 });
            w.debugCreaturePatch(a.target, { movesLeft: 0, conditions: [], leader: -1 });
            w.debugCreaturePatch(a.obs, { movesLeft: 1, conditions: [367], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        }, { blind: blind.id, target: target.id, obs: obs367.id });
        const s2 = await page.evaluate((roll) => window.__neoPort.debugCreatureStep([0.5, roll, ...Array(300).fill(0.5)]), layout.safeRoll);
        assert.equal(s2.blocked, null, 'condition 367 skips all AI targets');

        const obs464 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), start);
        await page.evaluate((a) => {
            const w = window.__neoPort;
            w.debugCreaturePatch(a.blind, { movesLeft: 0, conditions: [], leader: -1 });
            w.debugCreaturePatch(a.obs367, { movesLeft: 0, conditions: [367], leader: -1 });
            w.debugCreaturePatch(a.target, { movesLeft: 0, conditions: [], leader: -1 });
            w.debugCreaturePatch(a.obs, { movesLeft: 1, conditions: [464], sleepDebt: 0, detectionLevel: -999, leader: -1 });
        }, { blind: blind.id, obs367: obs367.id, target: target.id, obs: obs464.id });
        const s3 = await page.evaluate((roll) => window.__neoPort.debugCreatureStep([0.5, roll, ...Array(300).fill(0.5)]), layout.safeRoll);
        assert.equal(s3.blocked, null, 'condition 464 skips awake targets');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Scent tracking owner null allows generic tracks and same-faction owner is excluded', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const far = await page.evaluate(() => {
            for (let y = 50; y < 160; y++) for (let x = 8; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2)) return { x, y };
            }
            return null;
        });
        assert.ok(far);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), far);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 1, conditions: [493], sleepDebt: 0, detectionLevel: 999, leader: 0.5 }), c.id);
        const visible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), c.id);
        const track = visible.find((t) => distance(far, t) === 1 && t.y > far.y &&
            !w.visible.some((p) => p.col === t.x && p.row === t.y)) ??
            visible.find((t) => distance(far, t) === 1 && t.y > far.y);
        assert.ok(track);
        assert.equal(await page.evaluate((p) => window.__neoPort.debugCreatureCanEnter(p.x, p.y), track), true);
        await page.evaluate((p) => window.__neoPort.debugCreatureScent(p.x, p.y, 4, null), track);
        const s1 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1, 0.1]));
        assert.equal(s1.blocked, null);
        w = (await state(page)).world;
        let snap = w.creatures.find((v) => v.id === c.id);
        assert.deepEqual([snap.col, snap.row], [track.x, track.y]);
        assert.equal(snap.activity, 'following tracks', 'ownerless scent has no of-name suffix');

        const owner = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), far);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: 999, leader: -1 }), owner.id);
        const cur = { x: snap.col, y: snap.row };
        const visible2 = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), c.id);
        const track2 = visible2.find((t) => distance(cur, t) === 1 && !(t.x === far.x && t.y === far.y)) ??
            visible2.find((t) => distance(cur, t) === 1);
        assert.ok(track2);
        assert.equal(await page.evaluate((p) => window.__neoPort.debugCreatureCanEnter(p.x, p.y), track2), true);
        await page.evaluate((a) => {
            const w = window.__neoPort;
            w.debugCreaturePatch(a.id, { movesLeft: 1, conditions: [493], sleepDebt: 0, detectionLevel: 999, leader: 0.5 });
            w.debugCreaturePatch(a.owner, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: 999, leader: -1 });
            w.debugCreatureScent(a.cur.x, a.cur.y, 0, null);
            w.debugCreatureScent(a.track.x, a.track.y, 4, 'ai:' + a.owner);
        }, { id: c.id, owner: owner.id, track: track2, cur });
        const s2 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1, 0.1]));
        assert.equal(s2.blocked, null);
        w = (await state(page)).world;
        snap = w.creatures.find((v) => v.id === c.id);
        assert.ok(!snap.activity.startsWith('following tracks'), 'same-faction scent must not be tracked: ' + snap.activity);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Resting stops when an AI moves onto a visible tile the player can see', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const pair = await page.evaluate((visible) => {
            const w = window.__neoPort;
            const isVis = (x, y) => visible.some((t) => t.col === x && t.row === y);
            const d = (p, q) => {
                const dx = Math.abs(2 * p[0] + (p[1] % 2) - 2 * q[0] - (q[1] % 2));
                const dy = Math.abs(p[1] - q[1]);
                return dx + Math.max(0, dy - dx) / 2;
            };
            const player = w.getState().world.player.hex;
            for (const a of visible) {
                if (a.col === player.x && a.row === player.y) continue;
                if (!w.debugCreatureCanEnter(a.col, a.row)) continue;
                for (let y = a.row - 4; y <= a.row + 4; y++) for (let x = a.col - 4; x <= a.col + 4; x++) {
                    if (x === player.x && y === player.y) continue;
                    if (!isVis(x, y) || !w.debugCreatureCanEnter(x, y)) continue;
                    if (d([a.col, a.row], [x, y]) !== 1) continue;
                    return { a: { x: a.col, y: a.row }, b: { x, y } };
                }
            }
            return null;
        }, w.visible);
        assert.ok(pair);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), pair.a);
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id, {
            movesLeft: 1, conditions: [25], sleepDebt: 0, detectionLevel: 999, leader: -1, home: a.home, headHomeSleep: true,
        }), { id: c.id, home: pair.b });
        assert.equal(await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), c.id), true,
            'player CanSeeCreature is true for the lit creature');
        await page.evaluate(() => window.__neoPort.debugSetRestingForTest(true));
        const before = await state(page);
        const step = await page.evaluate(() => window.__neoPort.debugSingleAutoTurnStep());
        assert.equal(step.reason, 'rest-stopped');
        assert.equal(step.advanced, false);
        assert.equal(step.resting, false);
        const after = await state(page);
        assert.deepEqual(after.world.date, before.world.date, 'stop-rest happens before hour advance');
        assert.ok(!after.world.state.activeConditionIds.includes(185), 'condition 185 removed when rest stops');
        const snap = after.world.creatures.find((v) => v.id === c.id);
        assert.deepEqual([snap.col, snap.row], [pair.b.x, pair.b.y]);
        assert.equal(snap.headHomeSleep, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Scent tracking and sleep-to-combat preflight preserve player state', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const far = await page.evaluate(() => {
            for (let y = 50; y < 160; y++) for (let x = 8; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2)) return { x, y };
            }
            return null;
        });
        assert.ok(far);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), far);
        assert.ok(c);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { movesLeft: 1, conditions: [493], sleepDebt: 0 }), c.id);
        const visible = await page.evaluate((id) => window.__neoPort.debugCreatureVisible(id), c.id);
        const track = visible.find((t) => distance(far, t) === 1 && t.y > far.y &&
            !w.visible.some((p) => p.col === t.x && p.row === t.y)) ??
            visible.find((t) => distance(far, t) === 1 && t.y > far.y);
        assert.ok(track, 'AI has one visible nearby track hex');
        assert.equal(await page.evaluate((p) => window.__neoPort.debugCreatureCanEnter(p.x, p.y), track), true);
        await page.evaluate((p) => window.__neoPort.debugCreatureScent(p.x, p.y, 4, 'player'), track);
        const step = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1, 0.1]));
        assert.equal(step.blocked, null);
        w = (await state(page)).world;
        assert.deepEqual([w.creatures[0].col, w.creatures[0].row], [track.x, track.y]);
        assert.equal(w.creatures[0].activity, 'following tracks of 你');
        assert.equal(typeof (await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), c.id)), 'boolean');
        let tile = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), track);
        assert.ok(tile.scent > 0);
        await page.evaluate(() => window.__neoPort.debugCreatureDecayScent(1, true));
        const wet = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), track);
        assert.equal(wet.scent, Math.max(0, tile.scent - 2));
        await page.evaluate(() => window.__neoPort.debugCreatureDecayScent(1, false));
        tile = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), track);
        assert.equal(tile.scent, Math.max(0, wet.scent - 1));
        const adjacent = w.ring1.find((p) => p.passable && !p.barterTile && !forbidden.some((f) => Number(f.nX) === p.col && Number(f.nY) === p.row));
        const conflict = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), adjacent);
        assert.ok(conflict);
        w = (await state(page)).world;
        const before = { date: w.date, ap: w.player.ap.left, asleep: w.player.asleep, inventory: w.inventory };
        const sleep = await page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
        assert.equal(sleep.reason, 'blocked');
        w = (await state(page)).world;
        assert.deepEqual(w.date, before.date);
        assert.equal(w.player.ap.left, before.ap);
        assert.equal(w.player.asleep, before.asleep);
        assert.deepEqual(w.inventory, before.inventory);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

// AICreature.Initialize consumes RAND_LOW draws in a fixed order. Verifying
// the second member's detectionLevel proves the exact stream length, including
// the two extra CauseWound draws on the >0.95 initial-wound branch.
test('AICreature.Initialize survival debts and initial-wound branch follow XML base conditions and AS3 RAND_LOW stream', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const tile = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        });
        assert.ok(tile);
        const def = templates.find((t) => Number(t.id) === 1);
        const base = (def.vBaseConditions ?? '').split(',').filter(Boolean).map((pair) => {
            const [id, chance] = pair.split('=');
            return [Number(id), Number(chance)];
        });
        const expectedConditions = [...new Set(base.filter(([id, chance]) => chance >= 0.01 && id > 0).map(([id]) => id))];
        assert.ok(expectedConditions.includes(473) && expectedConditions.includes(492));
        const groupSource = sources.find((s) => Number(s.id) === 14);
        assert.equal(Number(groupSource.nCreatureID), 1);
        assert.equal(Math.trunc(Number(groupSource.nMin) + 0.1 * Number(groupSource.nMax)), 2);
        for (const woundFire of [false, true]) {
            const rolls = [0.1]; // source 14: trunc(2 + .1 * 4) = 2 members
            for (let k = 0; k < 2; k++) {
                rolls.push(0.3 + 0.1 * k, 0.6); // Creature.Initialize detection, leader
                for (const [, chance] of base) rolls.push(Math.max(0.01, chance - 0.01));
                rolls.push(0.5, 0.7, 0.9); // sleep/food/water RAND_LOW
                rolls.push(woundFire ? 0.950001 : 0.95);
                // CauseWound(DM.Rand(RAND_LOW), DM.Rand(RAND_LOW), 0, "", ""):
                // 2 severity raws + GetWoundLocation all-slot + cut loop + Damage infect.
                if (woundFire) rolls.push(0.4, 0.6, 0.5, 0.05, 0.2);
                rolls.push(0.5); // AICreature.Spawn -> Move(false) activity roll
            }
            const created = await page.evaluate((a) => window.__neoPort.debugCreatureGroup(14, a.x, a.y, a.rolls), { ...tile, rolls });
            assert.equal(created.length, 2);
            const snap = (await state(page)).world.creatures;
            for (let k = 0; k < 2; k++) {
                const c = snap.find((v) => v.id === created[k].id);
                assert.ok(c);
                assert.equal(c.detectionLevel, (0.3 + 0.1 * k) ** 2, `member ${k} RAND_LOW stream position`);
                assert.deepEqual(c.conditions, expectedConditions);
                assert.equal(c.sleepDebt, 0.5 ** 2 * 96 * 2, 'aRestedStates[2][0]=96; condition 492 doubles it');
                assert.equal(c.foodDebt, 0.7 ** 2 * 56, 'aHungerStates[2][0]=168/3');
                assert.equal(c.waterDebt, 0.9 ** 2 * 24, 'aThirstStates[2][0]=72/3');
                assert.equal(c.movesLeft, Number(def.nMovesPerTurn));
                assert.equal(c.activity, def.vActivities.split(',')[Math.floor(0.5 * def.vActivities.split(',').length)]);
                assert.equal(c.initialWoundUnresolved, woundFire);
                if (woundFire) {
                    assert.equal(c.initialWound.slotId, 100, 'cut list starts with 0.1-probability 左上臂');
                    assert.equal(c.initialWound.branch, 'cut');
                    assert.equal(c.initialWound.draws, 3, 'all-slot + cut loop stop + infect rate');
                    assert.equal(c.initialWound.cutSeverity, 0.6 ** 2);
                    assert.equal(c.initialWound.bluntSeverity, 0.4 ** 2);
                    assert.equal(c.initialWound.infectRoll, 0.2);
                } else {
                    assert.equal(c.initialWound, null);
                }
                assert.equal(c.equipmentUnresolved, true);
                assert.equal(c.startingTreasureUnresolved, true);
            }
        }
        assert.equal(w.creatures.length, 0);
        const before = (await state(page)).world;
        const result = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.2, 0.4]));
        assert.equal(result.blocked.kind, 'unresolved');
        assert.match(result.blocked.reason, /初始伤口/);
        assert.equal(result.rngCursor, 0);
        assert.deepEqual((await state(page)).world.creatures, before.creatures);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('EndDMTurn AI clock refills AP, resets detection and decays scent alongside sleep debt', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const far = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x + 1, y)) return { x, y };
            }
            return null;
        });
        assert.ok(far);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), far);
        assert.ok(c);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 1, conditions: [], sleepDebt: 0, detectionLevel: 0.9 }), c.id);
        await page.evaluate((p) => window.__neoPort.debugCreatureScent(p.x, p.y, 4, `ai:${p.id}`), { ...far, id: c.id });
        const before = (await state(page)).world;
        const tick = await page.evaluate(() => window.__neoPort.debugCreatureStep([0]));
        assert.equal(tick.blocked, null);
        const now = (await state(page)).world;
        const moved = now.creatures.find((v) => v.id === c.id);
        assert.equal(now.turns, before.turns + 1);
        assert.equal(now.date.hour, (before.date.hour + 1) % 24);
        assert.equal(distance(far, { x: moved.col, y: moved.row }), 1);
        assert.equal(moved.detectionLevel, 0.25, 'AICreature.EndTurn resets detectionLevel');
        const maxMoves = Number(templates.find((t) => Number(t.id) === 1).nMovesPerTurn);
        const dest = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), { x: moved.col, y: moved.row });
        assert.equal(moved.sleepDebt, 1 + dest.cost * (1 + statMod([], 'm_fFatigueModifier')),
            'AICreature.Move adds terrainCost * m_fFatigueModifier; EndTurn then adds hours');
        assert.equal(moved.movesLeft, Math.min(maxMoves, Math.max(0, 1 - dest.cost) + maxMoves));
        const decay = now.weather?.bPrecip ? 2 : 1;
        const expectedScent = Math.max(0, 4 - (1 - dest.cost) / maxMoves - decay);
        assert.ok(Math.abs(dest.scent - expectedScent) < 1e-9,
            `scent ${dest.scent} != leaveScent(4, 1-${dest.cost}) - ${decay}`);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Sleeping player: adjacent AI approach wakes player without advancing time', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const adj = w.ring1.find((t) => t.passable && !t.barterTile &&
            !forbidden.some((f) => Number(f.nX) === t.col && Number(f.nY) === t.row) &&
            w.visible.some((v) => v.col === t.col && v.row === t.row));
        assert.ok(adj);
        const layout = await page.evaluate((a) => {
            const w = window.__neoPort;
            const d = (p, q) => {
                const dx = Math.abs(2 * p[0] + (p[1] % 2) - 2 * q[0] - (q[1] % 2));
                const dy = Math.abs(p[1] - q[1]);
                return dx + Math.max(0, dy - dx) / 2;
            };
            for (let y = a.y - 8; y <= a.y + 8; y++) for (let x = a.x - 8; x <= a.x + 8; x++) {
                if (x < 0 || y < 0 || (x === a.px && y === a.py) || !w.debugCreatureCanEnter(x, y)) continue;
                if (d([x, y], [a.px, a.py]) !== 2) continue;
                const odd = y % 2 === 1;
                const ring = [[x, y - 2], [x + 0.5, y - 1], [x + 0.5, y + 1], [x, y + 2], [x - 0.5, y + 1], [x - 0.5, y - 1]]
                    .map(([cx, cy]) => odd ? [Math.ceil(cx), cy] : [cx, cy])
                    .map(([cx, cy]) => Number.isInteger(cx) ? [cx, cy] : null);
                const passable = ring.filter((p) => p && w.debugCreatureCanEnter(p[0], p[1]));
                const valid = (n) => ring[n - 1] && passable.some((p) => p[0] === ring[n - 1][0] && p[1] === ring[n - 1][1]);
                const dx = a.x - x, dy = a.y - y;
                let n = 0;
                if (dy < 0) { if (dx === 0 && valid(1)) n = 1; else if (dx > 0 && valid(2)) n = 2; else if (valid(6)) n = 6; }
                else if (dx === 0 && valid(4)) n = 4;
                else if (dx > 0 && valid(3)) n = 3;
                else if (valid(5)) n = 5;
                // Require a deterministic stepToward result (no random fallback).
                if (n > 0 && ring[n - 1][0] === a.x && ring[n - 1][1] === a.y) return { x, y };
            }
            return null;
        }, { x: adj.col, y: adj.row, px: w.player.hex.x, py: w.player.hex.y });
        assert.ok(layout, 'start hex whose AI step toward the waypoint lands adjacent to the player');
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), layout);
        assert.ok(c);
        await page.evaluate((args) => window.__neoPort.debugCreaturePatch(args.id, {
            movesLeft: 2, conditions: [], sleepDebt: 0, detectionLevel: -999,
            waypoints: [{ x: args.x, y: args.y, encounterId: 0 }],
        }), { id: c.id, x: adj.col, y: adj.row });
        const before = (await state(page)).world;
        const sleep = await page.evaluate(() => window.__neoPort.debugPlayerSleep(true));
        assert.equal(sleep.reason, 'woken-nearby');
        assert.equal(sleep.hoursAdvanced, 0);
        assert.equal(sleep.asleep, false);
        const after = (await state(page)).world;
        assert.equal(after.blocked, null);
        assert.equal(after.player.asleep, false, 'adjacent AI approach wakes the sleeping player');
        assert.equal(after.state.activeConditionIds.includes(18), false, 'sleep condition 18 removed on wake');
        assert.deepEqual(after.date, before.date, 'successful wake ends auto-sleep without advancing the hour');
        assert.equal(after.turns, before.turns);
        assert.equal(after.player.ap.left, after.player.ap.movesPerTurn + after.player.ap.modifier,
            'Creature.Asleep=false restores AP to full moves per turn');
        assert.deepEqual(after.inventory, before.inventory);
        const afterAi = after.creatures[0];
        const afterPlayer = after.player.hex;
        assert.equal(distance(afterPlayer, { x: afterAi.col, y: afterAi.row }), 1,
            'AI step to adjacent tile is committed before waking the player');
        assert.equal(afterAi.col === afterPlayer.x && afterAi.row === afterPlayer.y, false, 'AI stays on adjacent tile, not player tile');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

const condDefs = Object.fromEntries(conditions.map((r) => [Number(r.id), r]));
function statMod(condIds, field) {
    let sum = 0;
    for (const id of condIds) {
        const d = condDefs[id];
        if (!d) continue;
        const names = (d.aFieldNames ?? '').split(',');
        const mods = (d.aModifiers ?? '').split(',');
        names.forEach((n, i) => { if (n === field) sum += Number(mods[i] ?? 0); });
    }
    return sum;
}

test('AICreature.Initialize non-combat state, XML scent and CanEnterHex lastFail timer', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const tile = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        });
        assert.ok(tile);
        const def = templates.find((t) => Number(t.id) === 1);
        const base = (def.vBaseConditions ?? '').split(',').filter(Boolean).map((pair) => {
            const [id, chance] = pair.split('='); return [Number(id), Number(chance)];
        });
        const rolls = [0.3, 0.6, ...base.map(([, chance]) => Math.max(0.01, chance - 0.01)), 0.5, 0.7, 0.9, 0.5, 0.2];
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, p.rolls), { ...tile, rolls });
        assert.ok(c);
        const snap = (await state(page)).world.creatures.find((v) => v.id === c.id);
        const activities = def.vActivities.split(',');
        assert.deepEqual(snap.activities, activities);
        assert.equal(snap.activity, activities[Math.floor(0.2 * activities.length)],
            'AICreature.Spawn -> Move(false) rolls m_vActivities with RAND_FLAT');
        assert.equal(snap.leader, 0.6, 'Creature.Initialize m_fLeader = Math.random()');
        assert.equal(snap.detectionLevel, 0.3 ** 2, 'Creature.Initialize m_fDetectionLevel = RAND_LOW');
        assert.equal(snap.lastFailTimer, 2, 'AICreature constructor m_nLastFailTimer = 2');
        assert.equal(snap.lastFail, null);
        assert.equal(snap.headHomeSleep, false);
        assert.equal(snap.headHomeLoot, false);
        assert.equal(snap.hoursSlept, 0);
        assert.equal(snap.initialWoundUnresolved, false);
        const scent = 4 + statMod(snap.conditions, 'm_fScent');
        const moveMod = statMod(snap.conditions, 'fMovesPerTurnModifier');
        const divisor = Math.max(1, Number(def.nMovesPerTurn) + moveMod);
        const t = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), tile);
        assert.ok(Math.abs(t.scent - (scent - Number(def.nMovesPerTurn) / divisor)) < 1e-9,
            'PlayState.AlignCreatureToHex scent formula');
        assert.equal(t.owner, `ai:${c.id}`);
        const near = await page.evaluate((p) => {
            for (let y = p.y - 2; y <= p.y + 2; y++) for (let x = p.x - 2; x <= p.x + 2; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y) && (x !== p.x || y !== p.y)) return { x, y };
            return null;
        }, tile);
        assert.ok(near);
        const probe = { id: c.id, ...near };
        await page.evaluate((a) => window.__neoPort.debugCreaturePatch(a.id,
            { lastFail: { x: a.x, y: a.y }, lastFailTimer: 2 }), probe);
        assert.equal(await page.evaluate((a) => window.__neoPort.debugCreatureCanEnterFor(a.id, a.x, a.y), probe), false);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { lastFailTimer: -1 }), c.id);
        assert.equal(await page.evaluate((a) => window.__neoPort.debugCreatureCanEnterFor(a.id, a.x, a.y), probe), true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AICreature.Initialize duplicate base-condition draws, faction map, AP/scent init', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const tile = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                const t = window.__neoPort.debugCreatureTile(x, y);
                if (window.__neoPort.debugCreatureCanEnter(x, y) && t && t.scent === 0) return { x, y };
            }
            return null;
        });
        assert.ok(tile);
        const def2 = templates.find((t) => Number(t.id) === 2);
        const base2 = (def2.vBaseConditions ?? '').split(',').filter(Boolean).map((pair) => {
            const [id, chance] = pair.split('='); return [Number(id), Number(chance)];
        });
        assert.equal(base2.filter(([id]) => id === 210).length, 2, 'template 2 repeats 210=1');
        const rolls2 = [0.2, 0.9, ...base2.map(() => 0.49), 0.5, 0.5, 0.5, 0.5, 0.9];
        const c2 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, p.rolls), { ...tile, rolls: rolls2 });
        assert.ok(c2);
        const snap = (await state(page)).world.creatures.find((v) => v.id === c2.id);
        const expectedConds = [...new Set(base2.map(([id]) => id))];
        assert.deepEqual(snap.conditions, expectedConds);
        const factionRow = factions.find((f) => Number(f.id) === Number(def2.nFaction));
        const factionMap = Object.fromEntries((factionRow.dictFactions ?? '').split(',').filter(Boolean).map((p) => p.split('=').map(Number)));
        assert.deepEqual(snap.factionRep, Object.fromEntries(Object.entries(factionMap).map(([k, v]) => [k, v])));
        assert.equal(snap.movesLeft, Number(def2.nMovesPerTurn), 'Creature.Initialize m_fMovesLeft = m_nMovesPerTurn before condition modifiers');
        assert.equal(snap.activity, def2.vActivities.split(',')[Math.floor(0.9 * def2.vActivities.split(',').length)],
            'all 13 base-condition draws (including duplicate 210) precede the activity roll');
        const scent = 4 + statMod(snap.conditions, 'm_fScent');
        const divisor = Math.max(1, Number(def2.nMovesPerTurn) + statMod(snap.conditions, 'fMovesPerTurnModifier'));
        const t2 = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), tile);
        assert.ok(Math.abs(t2.scent - (scent - Number(def2.nMovesPerTurn) / divisor)) < 1e-9);
        assert.equal(t2.owner, `ai:${c2.id}`);
        assert.equal(snap.startingTreasureUnresolved, true);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AICreature.Initialize initial wound branch replays draws without creating wounds and blocks the turn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const tile = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                const t = window.__neoPort.debugCreatureTile(x, y);
                if (window.__neoPort.debugCreatureCanEnter(x, y) && t && t.scent === 0) return { x, y };
            }
            return null;
        });
        assert.ok(tile);
        const def1 = templates.find((t) => Number(t.id) === 1);
        const base1 = (def1.vBaseConditions ?? '').split(',').filter(Boolean).map((pair) => {
            const [id, chance] = pair.split('='); return [Number(id), Number(chance)];
        });
        const woundRolls = [0.3, 0.6, ...base1.map(([, chance]) => Math.max(0.01, chance - 0.01)),
            0.5, 0.7, 0.9, 0.99, 0.4, 0.6, 0.5, 0.05, 0.2, 0.5];
        const c1 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, p.rolls), { ...tile, rolls: woundRolls });
        assert.ok(c1);
        let snap = (await state(page)).world.creatures.find((v) => v.id === c1.id);
        assert.equal(snap.initialWoundUnresolved, true);
        assert.equal(snap.initialWound.slotId, 100);
        assert.equal(snap.initialWound.branch, 'cut');
        assert.equal(snap.initialWound.draws, 3);
        assert.deepEqual(snap.conditions, [...new Set(base1.map(([id]) => id))],
            'no fake wound conditions are applied to the creature');
        const before = structuredClone((await state(page)).world);
        const res = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.11, 0.22]));
        assert.equal(res.blocked.kind, 'unresolved');
        assert.match(res.blocked.reason, /初始伤口/);
        assert.equal(res.rngCursor, 0);
        const after = (await state(page)).world;
        assert.deepEqual(after.date, before.date);
        assert.equal(after.turns, before.turns);
        assert.equal(after.player.ap.left, before.player.ap.left);
        assert.deepEqual(after.inventory, before.inventory);
        assert.deepEqual(after.creatures, before.creatures);

        // Blunt branch: sorted blunt list starts with 0.1 slots; 0.5 then 0.05 -> second slot (111).
        const bluntRolls = [0.3, 0.6, ...base1.map(([, chance]) => Math.max(0.01, chance - 0.01)),
            0.5, 0.7, 0.9, 0.99, 0.6, 0.2, 0.5, 0.5, 0.05, 0.7, 0.5];
        const cb = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, p.rolls), { ...tile, rolls: bluntRolls });
        assert.ok(cb);
        snap = (await state(page)).world.creatures.find((v) => v.id === cb.id);
        assert.equal(snap.initialWound.branch, 'blunt');
        assert.equal(snap.initialWound.slotId, 111);
        assert.equal(snap.initialWound.draws, 4, 'all-slot + 2 blunt loop draws + infect rate (cut severity 0.04 > 0)');
        assert.equal(snap.initialWound.bluntSeverity, 0.6 ** 2);
        assert.equal(snap.initialWound.cutSeverity, 0.2 ** 2);
        assert.equal(snap.initialWound.infectRoll, 0.7);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AICreature.Move terrain cost, fatigue, waiting-for stop and EndTurn AP clamp/refill/reserve', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const pair = await page.evaluate(() => {
            for (let y = 20; y < 158; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (!w.debugCreatureCanEnter(x, y)) continue;
                const aTile = w.debugCreatureTile(x, y);
                if (!aTile || aTile.cost !== 1) continue;
                if (!w.debugCreatureCanEnter(x, y + 2)) continue;
                const b = w.debugCreatureTile(x, y + 2);
                if (b && b.cost === 2) return { a: { x, y }, b: { x, y: y + 2 }, cost: b.cost };
            }
            return null;
        });
        assert.ok(pair, 'adjacent lit cost-1/cost-2 passable tiles (S direction)');
        const f = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), pair.a);
        const l = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), pair.b);
        assert.ok(f && l);
        await page.evaluate((a) => {
            const w = window.__neoPort;
            w.debugCreaturePatch(a.f, { leader: 0.2, movesLeft: 5, conditions: [], sleepDebt: 0, detectionLevel: -999 });
            w.debugCreaturePatch(a.l, { leader: 0.9, movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999 });
        }, { f: f.id, l: l.id });
        const step = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.equal(step.blocked, null);
        const now = (await state(page)).world;
        const follower = now.creatures.find((v) => v.id === f.id);
        const leader = now.creatures.find((v) => v.id === l.id);
        assert.deepEqual([follower.col, follower.row], [pair.b.x, pair.b.y]);
        assert.equal(follower.activity, 'waiting for 陌生人.');
        assert.equal(follower.home.x, leader.home.x);
        assert.equal(follower.home.y, leader.home.y);
        assert.equal(follower.sleepDebt, 1 + pair.cost * (1 + statMod([], 'm_fFatigueModifier')),
            'Move adds terrainCost * fatigue; EndTurn adds one hour');
        assert.equal(follower.movesLeft, 4, 'waiting sets AP 0; EndTurn refills to nMovesPerTurn');
        assert.equal(follower.reserveRemaining, 1);
        const dest = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), pair.b);
        const scent = 4 + statMod([], 'm_fScent');
        const divisor = Math.max(1, 4 + statMod([], 'fMovesPerTurnModifier'));
        const decay = now.weather?.bPrecip ? 2 : 1;
        const expectedScent = scent - (5 - pair.cost) / divisor - decay;
        assert.ok(Math.abs(dest.scent - expectedScent) < 1e-9, `waiting must not re-align scent: ${dest.scent} vs ${expectedScent}`);

        // Negative AP clamps to 0 before the refill (Creature.as:1087,1108-1126).
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: -2, conditions: [], sleepDebt: 0, detectionLevel: -999 }), l.id);
        const neg = await page.evaluate(() => window.__neoPort.debugCreatureStep([]));
        assert.equal(neg.blocked, null);
        const leaderAfter = (await state(page)).world.creatures.find((v) => v.id === l.id);
        assert.equal(leaderAfter.movesLeft, 4, 'clamp 0 then + nMovesPerTurn instead of -2 + 4 = 2');
        assert.equal(leaderAfter.reserveRemaining, 1);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AICreature.Move TimeToSleep draw gate and random target order follow AS3', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const farTile = async (minDist) => page.evaluate((d) => {
            const w = window.__neoPort;
            const p = w.getState().world.player.hex;
            const dist = (x, y) => {
                const dx = Math.abs(2 * x + (y % 2) - 2 * p.x - (p.y % 2));
                const dy = Math.abs(y - p.y);
                return dx + Math.max(0, dy - dx) / 2;
            };
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                if (w.debugCreatureCanEnter(x, y) && dist(x, y) > d) return { x, y };
            }
            return null;
        }, minDist);
        const t1 = await farTile(8);
        assert.ok(t1);
        const c1 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), t1);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 1, conditions: [], sleepDebt: 100, detectionLevel: -999 }), c1.id);
        // activity, RAND_MID, TimeToSleep (96..144 always draws even at hour-6 chance 0), random target
        const s1 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1, 0.2, 0.3, 0.4, 0.5, ...Array(300).fill(0.5)]));
        assert.equal(s1.blocked, null);
        assert.equal(s1.rngCursor, 16, '4 AI draws (TimeToSleep in the 96..144 band) + 6 weather draws + 6 EncounterCheck trigger draws');
        const snap1 = (await state(page)).world.creatures.find((v) => v.id === c1.id);
        assert.ok(snap1.sleepDebt >= 101);

        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 0, conditions: [], sleepDebt: 0 }), c1.id);
        const t2 = await farTile(8);
        const c2 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), t2);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 1, conditions: [], sleepDebt: 50, detectionLevel: -999 }), c2.id);
        // activity, RAND_MID, random target (debt < 96 never calls TimeToSleep)
        const s2 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1, 0.2, 0.3, 0.4, ...Array(300).fill(0.5)]));
        assert.equal(s2.blocked, null);
        assert.equal(s2.rngCursor, 15, '3 AI draws (debt < 96 skips TimeToSleep) + 6 weather draws + 6 EncounterCheck trigger draws');

        // debt > 144: TimeToSleep true without a draw; move toward a different home tile.
        const cur = (await state(page)).world.creatures.find((v) => v.id === c2.id);
        const home2 = await page.evaluate((p) => {
            const w = window.__neoPort;
            for (const y of [p.y + 2, p.y - 2]) {
                if (w.debugCreatureCanEnter(p.x, y)) return { x: p.x, y };
            }
            const odd = p.y % 2 === 1;
            const ring = [[p.x, p.y - 2], [p.x + 0.5, p.y - 1], [p.x + 0.5, p.y + 1],
                [p.x, p.y + 2], [p.x - 0.5, p.y + 1], [p.x - 0.5, p.y - 1]]
                .map(([x, y]) => odd ? [Math.ceil(x), y] : [x, y])
                .filter(([x]) => Number.isInteger(x));
            for (const [x, y] of ring) if (w.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        }, { x: cur.col, y: cur.row });
        assert.ok(home2);
        await page.evaluate((a) => {
            window.__neoPort.debugCreaturePatch(a.idle, { movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999 });
            window.__neoPort.debugCreaturePatch(a.id, { movesLeft: 1, conditions: [], sleepDebt: 145, detectionLevel: -999, home: a.home });
        }, { id: c2.id, idle: c1.id, home: home2 });
        const s3 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.1, 0.2, 0.3, ...Array(300).fill(0.5)]));
        assert.equal(s3.blocked, null);
        assert.equal(s3.rngCursor, 117, '2 AI draws (debt > 144 returns true without TimeToSleep draw; home target deterministic) + 6 weather draws + 103 visibility scavenge draws + 6 EncounterCheck trigger draws');
        const snap3 = (await state(page)).world.creatures.find((v) => v.id === c2.id);
        assert.equal(snap3.headHomeSleep, true);
        assert.deepEqual([snap3.col, snap3.row], [home2.x, home2.y]);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Creature.EndTurn safe subset: consumption rates, sleep debt, move refill and unresolved blocks', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorld(page);
        const far = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++)
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            return null;
        });
        assert.ok(far);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), far);
        assert.ok(c);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
            movesLeft: 0, conditions: [7], sleepDebt: 40, foodDebt: 10, waterDebt: 5,
            detectionLevel: 0.9, lastFailTimer: 2, hoursSlept: 2, asleep: false,
        }), c.id);
        const tick = await page.evaluate(() => window.__neoPort.debugCreatureStep([]));
        assert.equal(tick.blocked, null);
        assert.equal(tick.rngCursor, 12, 'AI EndTurn makes 0 draws; 6 weather draws + 6 EncounterCheck transaction trigger draws');
        let snap = (await state(page)).world.creatures.find((v) => v.id === c.id);
        const foodRate = 1 + statMod([7], 'fFoodConsumptionRate');
        const waterRate = 1 + statMod([7], 'fWaterConsumptionRate');
        assert.equal(snap.foodDebt, 10 + foodRate, 'fFoodDebt += hours * fFoodConsumptionRate');
        assert.equal(snap.waterDebt, 5 + waterRate, 'fWaterDebt += hours * fWaterConsumptionRate');
        assert.equal(snap.sleepDebt, 41);
        assert.equal(snap.hoursSlept, 0);
        assert.equal(snap.detectionLevel, 0.25);
        assert.equal(snap.lastFailTimer, 1, 'AICreature.EndTurn decrements m_nLastFailTimer');
        assert.equal(snap.movesLeft, 3, 'movesLeft refills to nMovesPerTurn + fMovesPerTurnModifier');
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { conditions: [18], movesLeft: 0, lastFailTimer: 0 }), c.id);
        await page.evaluate(() => window.__neoPort.debugCreatureStep([]));
        snap = (await state(page)).world.creatures.find((v) => v.id === c.id);
        assert.equal(snap.movesLeft, 0, 'cap = 3 + (-100) < -50 -> 0 in Creature.EndTurn');
        // Sleeping AI EndTurn resolves sleep debt; unsupported timed condition 529 still blocks atomically.
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { asleep: true, conditions: [18], sleepDebt: 40, movesLeft: 0, lastFailTimer: 0 }), c.id);
        const sleepRolls = Array.from({ length: 240 }, (_, i) => [0.11, 0.22, 0.33][i % 3]);
        const sleepRes = await page.evaluate((r) => window.__neoPort.debugCreatureStep(r), sleepRolls);
        assert.equal(sleepRes.blocked, null);
        snap = (await state(page)).world.creatures.find((v) => v.id === c.id);
        assert.equal(snap.asleep, true, 'sleepDebt 40 after one hour remains asleep');
        assert.equal(snap.hoursSlept, 1);
        assert.ok(snap.sleepDebt < 40);
        assert.equal(snap.conditions.includes(18), true);
        const beforeUnsupported = (await state(page)).world;
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { asleep: false, conditions: [529] }), c.id);
        const beforeBlocked = (await state(page)).world;
        const res = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.11, 0.22, 0.33]));
        assert.equal(res.blocked.kind, 'unresolved');
        assert.equal(res.rngCursor, 0, 'blocked preflight leaves the random sequence untouched');
        const after = (await state(page)).world;
        assert.deepEqual(after.date, beforeBlocked.date);
        assert.equal(after.turns, beforeBlocked.turns);
        assert.equal(after.player.ap.left, beforeBlocked.player.ap.left);
        assert.deepEqual(after.inventory, beforeBlocked.inventory);
        assert.deepEqual(after.creatures[0], beforeBlocked.creatures[0]);
        void beforeUnsupported;
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AICreature.Move low-light blur 109 and GetHeading direction parity', async () => {
    const { page, context, pageErrors } = await newPage(env);
    const directions = ['staying put', 'heading north', 'heading northeast', 'heading southeast',
        'heading south', 'heading southwest', 'heading northwest'];
    try {
        await openWorld(page);
        // 20h -> timeOfDay 4, forest light 0.25 < fMinLightLevel 0.5 (dark).
        // Staying at hour <= 21 avoids the date-based "首次黄昏" encounter trigger.
        await page.evaluate(() => {
            window.__neoPort.debugAdvanceDateHours(14);
            window.__neoPort.debugSetSunlightEnv(false, 4);
        });
        const forest = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                const t = window.__neoPort.debugCreatureTile(x, y);
                if (t && t.code + 1 === 5 && t.passable && window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            }
            return null;
        });
        assert.ok(forest);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), forest);
        assert.ok(c);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 5, conditions: [], sleepDebt: 0, detectionLevel: -999 }), c.id);
        const step1 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5, ...Array(300).fill(0.5)]));
        assert.equal(step1.blocked, null);
        let snap = (await state(page)).world.creatures.find((v) => v.id === c.id);
        assert.ok(snap.conditions.includes(109), 'dark hex adds blur condition 109');
        assert.ok(directions.includes(snap.activity) || snap.activities.includes(snap.activity),
            'GetHeading returns vDirections or the Move activity roll');
        // Dawn on a plain hex (code+1 = 4, light 0.57 >= fMinLightLevel 0.5) removes 109.
        await page.evaluate(() => {
            window.__neoPort.debugAdvanceDateHours(10);
            window.__neoPort.debugSetSunlightEnv(false, 0);
        });
        const plain = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                const t = window.__neoPort.debugCreatureTile(x, y);
                if (t && t.code + 1 === 4 && window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            }
            return null;
        });
        assert.ok(plain);
        const c2 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), plain);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id,
            { movesLeft: 2, conditions: [109], sleepDebt: 0, detectionLevel: -999 }), c2.id);
        const step2 = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5, ...Array(300).fill(0.5)]));
        assert.equal(step2.blocked, null);
        snap = (await state(page)).world.creatures.find((v) => v.id === c2.id);
        assert.equal(snap.conditions.includes(109), false, 'lit hex removes blur condition 109');
        assert.ok(directions.includes(snap.activity) || snap.activities.includes(snap.activity));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AICreature.Move leader adoption, waiting, home inheritance and condition 495', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spots = await page.evaluate(() => {
            for (let y = 20; y < 160; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2) &&
                    w.debugCreatureCanEnter(x, y + 4))
                    return { follower: { x, y }, leader: { x, y: y + 4 } };
            }
            return null;
        });
        assert.ok(spots);
        const f = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), spots.follower);
        const l = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), spots.leader);
        assert.ok(f && l);
        await page.evaluate((a) => {
            const w = window.__neoPort;
            w.debugCreaturePatch(a.f, { leader: 0.2, movesLeft: 2, conditions: [], sleepDebt: 0, detectionLevel: -999 });
            w.debugCreaturePatch(a.l, { leader: 0.9, movesLeft: 0, conditions: [], sleepDebt: 0, detectionLevel: -999 });
        }, { f: f.id, l: l.id });
        await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5, ...Array(300).fill(0.5)]));
        let snap = (await state(page)).world;
        let follower = snap.creatures.find((v) => v.id === f.id);
        const leader = snap.creatures.find((v) => v.id === l.id);
        assert.equal(follower.activity, `following ${leader.name}.`,
            JSON.stringify(snap.creatures.map((v) => ({ id: v.id, col: v.col, row: v.row, leader: v.leader, activity: v.activity, conditions: v.conditions }))));
        assert.deepEqual(follower.home, leader.home, 'adopting a leader inherits m_tilHome');
        const firstStepCost = (await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y),
            { x: spots.follower.x, y: spots.follower.y + 2 })).cost;
        const expectedDistance = (2 - firstStepCost > 0) ? 0 : 1;
        assert.equal(distance({ x: follower.col, y: follower.row }, spots.leader), expectedDistance,
            'multi-step Move updates current hex between steps (first dest cost ' + firstStepCost + ')');
        // Co-located higher-leader creature: waiting, no movement.
        const same = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []),
            { x: follower.col, y: follower.row });
        await page.evaluate((a) => {
            const w = window.__neoPort;
            w.debugCreaturePatch(a.f, { movesLeft: 1, conditions: [], leader: 0.2 });
            w.debugCreaturePatch(a.s, { movesLeft: 0, conditions: [], leader: 0.99 });
        }, { f: f.id, s: same.id });
        await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5, ...Array(300).fill(0.5)]));
        snap = (await state(page)).world;
        follower = snap.creatures.find((v) => v.id === f.id);
        assert.equal(follower.activity, 'waiting for 陌生人.');
        // Condition 495 suppresses leader adoption.
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [495] }), f.id);
        await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5, ...Array(300).fill(0.5)]));
        follower = (await state(page)).world.creatures.find((v) => v.id === f.id);
        assert.notEqual(follower.activity, 'waiting for 陌生人.');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Dynamic forbidden rings, shop tiles and consumed location triggers follow XML', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        assert.ok(w.consumedTriggers.includes(2), 'unique trigger 2 consumed at starting hex');
        assert.equal((await page.evaluate(() => window.__neoPort.debugCreatureTile(20, 164))).forbidden, 0,
            'RemoveEncounterTrigger decrements the forbidden ring');
        for (const row of triggers) {
            if (row.bLocBased !== '1' || row.bAIPassable !== '0' || w.consumedTriggers.includes(Number(row.id))) continue;
            const [x, y, radius] = row.aArea.split(',').map(Number);
            const tile = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), { x, y });
            assert.ok(tile && tile.forbidden >= 1, `active trigger ${row.id} forbids ${x},${y}`);
            assert.equal(await page.evaluate((p) => window.__neoPort.debugCreatureCanEnter(p.x, p.y), { x, y }), false);
            if (radius === 0) continue;
            const ring = await page.evaluate((p) => {
                const out = [];
                for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
                    const t = window.__neoPort.debugCreatureTile(p.x + dx, p.y + dy);
                    if (t && t.forbidden > 0) out.push([p.x + dx, p.y + dy]);
                }
                return out;
            }, { x, y });
            assert.ok(ring.length > 0, `trigger ${row.id} radius ${radius} marks a ring`);
        }
        for (const row of forbidden) {
            const x = Number(row.nX), y = Number(row.nY);
            const tile = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), { x, y });
            assert.ok(tile && tile.forbidden >= 1, `forbiddenhexes.xml ${x},${y}`);
            assert.equal(await page.evaluate((p) => window.__neoPort.debugCreatureCanEnter(p.x, p.y), { x, y }), false);
        }
        for (const row of barter) {
            const x = Number(row.nX), y = Number(row.nY);
            const tile = await page.evaluate((p) => window.__neoPort.debugCreatureTile(p.x, p.y), { x, y });
            assert.equal(tile.barter, row.bBuys === '1' ? 1 : 2, `barterhexes.xml ${x},${y} buys=${row.bBuys}`);
            assert.equal(await page.evaluate((p) => window.__neoPort.debugCreatureCanEnter(p.x, p.y), { x, y }), false);
        }
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('Default AI discovery consumes movement draws once and settles battle/equipment in the same turn', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const adjacent = w.ring1.find((t) => t.passable && !t.barterTile &&
            !forbidden.some((f) => Number(f.nX) === t.col && Number(f.nY) === t.row));
        assert.ok(adjacent);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), adjacent);
        assert.ok(c);
        w = (await state(page)).world;
        const before = structuredClone(w);
        const step = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.91, 0.77, 0.63, 0.42]));
        assert.equal(step.blocked.kind, 'combat');
        assert.ok(step.rngCursor > 0, 'real turn commits its movement/equipment draws');
        const after = (await state(page)).world;
        const hoursBefore = before.date.year * 372 * 24 + before.date.month * 31 * 24 + before.date.day * 24 + before.date.hour;
        const hoursAfter = after.date.year * 372 * 24 + after.date.month * 31 * 24 + after.date.day * 24 + after.date.hour;
        assert.equal(hoursAfter - hoursBefore, 1);
        assert.equal(after.turns, before.turns + 1);
        assert.equal(after.player.ap.left, after.player.ap.movesPerTurn + after.player.ap.modifier);
        assert.ok(after.battle);
        assert.equal(after.blocked.kind, 'combat');
        const ai = after.creatures.find((v) => v.id === c.id);
        assert.deepEqual([ai.col, ai.row], [after.player.hex.x, after.player.hex.y]);
        assert.ok(ai.equipment);
        assert.equal(ai.equipmentUnresolved, false);
        assert.equal(ai.startingTreasureUnresolved, false);
        assert.deepEqual(ai.conditions, [...before.creatures.find((v) => v.id === c.id).conditions, ...AI_POINTER_CONDITIONS]);
        assert.deepEqual(after.conditions, before.conditions, 'player conditions unchanged by discovery');
        assert.equal(after.player.sleepDebt, before.player.sleepDebt + 1, 'one hour fatigue settled once');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AI equipment read-only mapping covers treasure, attack modes, charge profiles and EquipBestWeapon', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorld(page);
        const spots = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                const w = window.__neoPort;
                if (w.debugCreatureCanEnter(x, y) && w.debugCreatureCanEnter(x, y + 2))
                    return { a: { x, y }, b: { x, y: y + 2 } };
            }
            return null;
        });
        assert.ok(spots);
        const c1 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), spots.a);
        const c2 = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), spots.b);
        const before = structuredClone((await state(page)).world);
        const m1 = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentByTemplate(1));
        const m2 = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentByTemplate(2));
        assert.ok(m1 && m2);
        assert.equal(m1.templateId, 1);
        assert.equal(m1.name, '狗人');
        assert.equal(m1.treasureIdRequested, 3);
        assert.equal(m1.treasureIdResolved, 3);
        assert.equal(m1.treasureFallback, false);
        assert.equal(m1.treasure.name, '空白');
        assert.equal(m1.treasure.groups.length, 1);
        assert.deepEqual(m1.treasure.groups[0].entries[0].id, '0.0');
        assert.equal(m1.treasure.groups[0].entries[0].chance, 0);
        assert.equal(m1.treasure.groups[0].entries[0].kind, 'item');
        assert.equal(m1.treasure.groups[0].entries[0].itemName, '空白');
        assert.equal(m1.itemModes.length, 0);
        assert.equal(m1.templateBase151Chance, null);
        assert.equal(m1.templateGuaranteed151, false);
        assert.equal(m1.equipmentUnresolved, true);
        assert.equal(m1.itemsCreated, 0);
        assert.equal(m1.rollsConsumed, 0);
        const am7 = table('attackmodes').find((r) => r.id === '7');
        assert.equal(m1.baseModes.length, 1);
        assert.equal(m1.baseModes[0].modeId, 7);
        assert.equal(m1.baseModes[0].name, am7.strName);
        assert.equal(m1.baseModes[0].range, Number(am7.nRange));
        assert.equal(m1.baseModes[0].damageCut, Number(am7.fDamageCut));
        assert.equal(m1.baseModes[0].damageBlunt, Number(am7.fDamageBlunt));
        assert.equal(m1.baseModes[0].totalDamage, Number(am7.fDamageCut) + Number(am7.fDamageBlunt));

        const treasure70 = table('treasuretable').find((r) => r.id === '70');
        assert.equal(m2.name, '掠夺者');
        assert.equal(m2.treasureIdRequested, 70);
        assert.equal(m2.treasureIdResolved, 70);
        assert.equal(m2.treasure.name, treasure70.strName);
        assert.equal(m2.treasure.groups.length, treasure70.aTreasures.split(',').filter(Boolean).length);
        assert.equal(m2.templateBase151Chance, 1);
        assert.equal(m2.templateGuaranteed151, true);
        const am1 = table('attackmodes').find((r) => r.id === '1');
        assert.equal(m2.baseModes[0].modeId, 1);
        assert.equal(m2.baseModes[0].totalDamage, Number(am1.fDamageCut) + Number(am1.fDamageBlunt));
        assert.equal(m2.baseModes[0].morale, Number(am1.fMorale));
        assert.equal(m2.baseModes[0].type, Number(am1.nType));
        const item601 = table('itemtypes').find((r) => r.nGroupID === '60' && r.nSubgroupID === '1');
        const leaf601 = m2.leafItems.find((i) => i.itemId === '60.1');
        assert.ok(leaf601, 'nested random weapons table maps 60.1 rifle');
        assert.equal(leaf601.itemName, item601.strName);
        const expectedPairs = item601.aAttackModes.split(',').map((p) => p.split('=').map(Number));
        assert.deepEqual(leaf601.attackModes.map((m) => [m.slotIndex, m.modeId]),
            expectedPairs, 'item aAttackModes pairs match XML');
        const mode2 = m2.itemModes.find((m) => m.itemId === '60.1' && m.slotIndex === 20 && m.modeId === 2);
        assert.ok(mode2);
        const am2 = table('attackmodes').find((r) => r.id === '2');
        assert.equal(mode2.name, am2.strName);
        assert.equal(mode2.totalDamage, Number(am2.fDamageCut) + Number(am2.fDamageBlunt));
        assert.deepEqual(mode2.chargeProfileIds, am2.strChargeProfiles.split(',').filter(Boolean).map(Number));
        const cpRows = [...readFileSync(`${dataDir}chargeprofiles.xml`, 'utf8')
            .matchAll(/<table name="chargeprofiles">([\s\S]*?)<\/table>/g)]
            .map((m) => Object.fromEntries([...m[1].matchAll(/<column name="([^"]+)">([^<]*)<\/column>/g)].map((c) => [c[1], c[2]])));
        const cp4 = cpRows.find((r) => r.nID === '4');
        const profile4 = m2.chargeProfiles.find((p) => p.id === 4);
        assert.ok(profile4);
        assert.equal(profile4.itemId, cp4.strItemID);
        assert.equal(profile4.perUse, Number(cp4.fPerUse));
        assert.equal(profile4.exists, true);
        assert.equal(profile4.itemExists, true);
        assert.ok(m2.leafItems.some((i) => i.itemId === '30.0'), 'nested treasure maps 30.0 pistol');
        assert.ok(m2.leafItems.some((i) => i.itemId === '21.0'), 'nested random weapon/tools maps 21.0 knife');
        assert.ok(m2.chargeProfiles.some((p) => p.id === 4 && p.itemExists));

        const viaCreature = await page.evaluate((id) => window.__neoPort.debugCreatureEquipment(id), c2.id);
        assert.deepEqual(viaCreature, m2, 'debugCreatureEquipment uses the same read-only mapping');
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreatureEquipmentByTemplate(9999)), null);

        const p1 = await page.evaluate((id) => window.__neoPort.debugEquipBestWeapon(id), c1.id);
        assert.equal(p1.earlyReturn, true);
        assert.equal(p1.condition151.satisfied, false);
        assert.equal(p1.deterministic, true);
        assert.deepEqual(p1.candidates, []);
        assert.match(p1.reason, /151/);
        const p2 = await page.evaluate((id) => window.__neoPort.debugEquipBestWeapon(id), c2.id);
        assert.equal(p2.earlyReturn, false);
        assert.equal(p2.condition151.satisfied, true);
        const c601 = p2.candidates.find((c) => c.itemId === '60.1' && c.slotIndex === 20 && c.modeId === 2);
        assert.ok(c601);
        assert.equal(c601.betterThanCurrentBase, true);
        assert.equal(c601.loaded, 'unknown-ammo');
        assert.equal(p2.deterministic, false, 'higher-damage rifle ammo and inventory order are not materialized');
        assert.equal(p2.deterministicWinnerModeId, null);
        assert.match(p2.reason, /充能|弹药/);
        const p2Range0 = await page.evaluate((id) => window.__neoPort.debugEquipBestWeapon(id, 0), c2.id);
        const c601Range0 = p2Range0.candidates.find((c) => c.itemId === '60.1' && c.slotIndex === 20 && c.modeId === 2);
        assert.equal(c601Range0.rangedZeroRangeSkip, true);
        assert.equal(c601Range0.selectableIfLoaded, false);
        const p2Loaded = await page.evaluate((id) => window.__neoPort.debugEquipBestWeapon(id, null, true), c2.id);
        const c601Loaded = p2Loaded.candidates.find((c) => c.itemId === '60.1' && c.slotIndex === 20 && c.modeId === 2);
        assert.equal(c601Loaded.loaded, 'assumed-loaded');
        assert.equal(p1.itemsCreated, 0);
        assert.equal(p2.itemsCreated, 0);
        const after = (await state(page)).world;
        assert.deepEqual(after.creatures, before.creatures);
        assert.deepEqual(after.date, before.date);
        assert.equal(after.turns, before.turns);
        assert.equal(after.player.ap.left, before.player.ap.left);
        assert.deepEqual(after.inventory, before.inventory);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
