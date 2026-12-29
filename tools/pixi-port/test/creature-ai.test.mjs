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
let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

async function openWorld(page) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(50); };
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
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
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

test('Map passability, player contact and combat block are preflighted before AP/date/items/sleep changes', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const adjacent = w.ring1.find((t) => t.passable && !t.barterTile && !forbidden.some((f) => Number(f.nX) === t.col && Number(f.nY) === t.row));
        assert.ok(adjacent);
        const c = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), adjacent);
        assert.ok(c);
        w = (await state(page)).world;
        assert.equal(w.creatures.length, 1);
        const before = { date: w.date, ap: w.player.ap.left, items: w.inventory, creature: w.creatures[0], asleep: w.player.asleep };
        const res = await page.evaluate((p) => { const w = window.__neoPort; return w.debugCreatureStep([0.5]); }, adjacent);
        assert.equal(res.blocked.kind, 'combat');
        w = (await state(page)).world;
        assert.deepEqual(w.date, before.date);
        assert.equal(w.player.ap.left, before.ap);
        assert.deepEqual(w.inventory, before.items);
        assert.equal(w.player.asleep, before.asleep);
        assert.deepEqual(w.creatures[0], before.creature);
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
        assert.equal(w.creatures[0].sleepDebt, 1);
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

test('Sleep debt >144 at home blocks unresolved AI sleep without advancing time', async () => {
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
        assert.equal(result.blocked.kind, 'unresolved');
        assert.match(result.blocked.reason, /睡眠/);
        const after = (await state(page)).world;
        assert.deepEqual(after.date, before.date);
        assert.equal(after.turns, before.turns);
        assert.deepEqual([after.creatures[0].col, after.creatures[0].row], [c.col, c.row]);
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
        assert.equal(w.creatures[0].activity, 'following tracks');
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
