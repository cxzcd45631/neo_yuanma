import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

const dataDir = fileURLToPath(new URL('../../../data/', import.meta.url));
const table = (name) => [...readFileSync(`${dataDir}${name}.xml`, 'utf8').matchAll(new RegExp(`<table name="${name}">([\\s\\S]*?)</table>`, 'g'))]
    .filter((m) => m[1].includes('<column name="id">') || m[1].includes('<column name="nID">'))
    .map((m) => Object.fromEntries([...m[1].matchAll(/<column name="([^"]+)">([^<]*)<\/column>/g)].map((c) => [c[1], c[2]])));
const modes = table('attackmodes');
const items = table('itemtypes');
const profiles = table('chargeprofiles');
const creatures = table('creatures');
const xmlMode = (id) => modes.find((m) => Number(m.id) === id);
const ref = (mode) => ({ id: Number(mode.id), name: mode.strName, range: Number(mode.nRange),
    type: Number(mode.nType), damageCut: Number(mode.fDamageCut), damageBlunt: Number(mode.fDamageBlunt) });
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
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    return (await state(page)).world;
}

function playerCheckpoint(w) {
    return { ap: w.player.ap.left, date: w.date, inventory: w.inventory, wounds: w.wounds,
        asleep: w.player.asleep, resting: w.player.resting, turns: w.turns };
}
async function spawnNear(page, w) {
    const tile = w.ring1.find((t) => t.passable && !t.barterTile);
    assert.ok(tile);
    const creature = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), tile);
    assert.ok(creature);
    return { tile, creature };
}
function assertXmlMode(mode, id) {
    assert.deepEqual({ id: mode.id, name: mode.name, range: mode.range, type: mode.type,
        damageCut: mode.damageCut, damageBlunt: mode.damageBlunt }, ref(xmlMode(id)));
}

test('base mode, HUD buttons and O/L cycle use player template + original mode table without AP cost', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const baseId = Number(creatures.find((c) => c.id === '23').vAttackModes);
        assertXmlMode(w.player.attackMode, baseId);
        assert.deepEqual(w.player.attackModes.map((m) => m.id), [baseId]);
        const before = playerCheckpoint(w);
        assert.equal(await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp')), true);
        w = (await state(page)).world;
        assertXmlMode(w.player.attackMode, baseId);
        await page.keyboard.press('KeyL');
        w = (await state(page)).world;
        assert.deepEqual(playerCheckpoint(w), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('equipped rifle grants XML modes; no tool or no ammo blocks; loaded mode remains preview-only', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const { creature } = await spawnNear(page, w);
        const rifleDef = items.find((i) => i.id === '67');
        assert.equal(`${rifleDef.nGroupID}.${rifleDef.nSubgroupID}`, '60.1');
        const uid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1')))[0];
        assert.ok(uid);
        w = (await state(page)).world;
        assert.deepEqual(w.player.attackModes.map((m) => m.id), [1], 'loose item cannot grant an attack mode');
        assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), uid)).ok);
        w = (await state(page)).world;
        const fromXml = rifleDef.aAttackModes.split(',').filter((p) => p.startsWith('20=')).map((p) => Number(p.split('=')[1]));
        assert.deepEqual(w.player.attackModes.map((m) => m.id), [1, ...fromXml]);
        const rifle = w.player.attackModes.find((m) => m.id === 2);
        assertXmlMode(rifle, 2);
        assert.equal(rifle.chargesLeft, 0);
        assert.deepEqual(rifle.attackerConditions, [[211, 1]], '211 is a post-hit threat condition, not ammunition');
        // Select the empty rifle, then let the independent preflight sample a known pair distance.
        for (let i = 0; i < 4 && w.player.attackMode.id !== 2; i++) {
            await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
            w = (await state(page)).world;
        }
        assert.equal(w.player.attackMode.id, 2);
        const roll = 0.2;
        // The spawn location may be dark; sight takes precedence over ammo in
        // the preview. A real temporary visibility condition is not synthesized.
        const seen = (await page.evaluate((id) => window.__neoPort.debugCreatureDetect(id), creature.id)) === true;
        const before = playerCheckpoint(w);
        let p = await page.evaluate(([id, r]) => window.__neoPort.debugCombatPreview(id, 'attack', r), [creature.id, roll]);
        const expected = Math.trunc(w.ring1.find((t) => t.col === creature.col && t.row === creature.row).minRange +
            roll * (w.ring1.find((t) => t.col === creature.col && t.row === creature.row).maxRange -
            w.ring1.find((t) => t.col === creature.col && t.row === creature.row).minRange));
        assert.equal(p.pairRange.sampled, expected);
        assert.equal(p.pairRange.effectiveMin, expected * 2);
        assert.equal(p.moveId, '90.41');
        assert.equal(p.reasonCode, seen ? 'no-ammo' : 'not-detected');
        const hypothetical = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.2,
            { canSeeTarget: true }), creature.id);
        assert.equal(hypothetical.reasonCode, 'no-ammo');
        assert.equal(hypothetical.settled, false);
        assert.equal(p.settled, false);
        const cp = profiles.find((v) => v.nID === xmlMode(2).strChargeProfiles);
        assert.equal(cp.strItemID, '10.0');
        const ammo = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
        assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammo, uid])).ok);
        w = (await state(page)).world;
        assert.equal(w.player.attackMode.chargesLeft, 1);
        p = await page.evaluate(([id, r]) => window.__neoPort.debugCombatPreview(id, 'attack', r), [creature.id, roll]);
        assert.equal(p.reasonCode, seen ? 'equipment-unresolved' : 'not-detected');
        const viable = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.2,
            { canSeeTarget: true }), creature.id);
        assert.equal(viable.reasonCode, 'equipment-unresolved');
        assert.equal(viable.settled, false);
        const unsampled = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', undefined,
            { canSeeTarget: true }), creature.id);
        assert.equal(unsampled.pairRange.sampled, null, 'normal contact never invents a CombatPair range');
        assert.equal(unsampled.pairRange.min, w.ring1.find((t) => t.col === creature.col && t.row === creature.row).minRange);
        const noTraining = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.99,
            { canSeeTarget: true }), creature.id);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(87));
        const trained = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.99,
            { canSeeTarget: true }), creature.id);
        assert.equal(noTraining.pairRange.effectiveMin, trained.pairRange.effectiveMin * 2);
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(87));
        assert.equal(p.settled, false);
        assert.deepEqual(playerCheckpoint((await state(page)).world).date, before.date);
        // No hit, consumption, wound, loot or calendar advance is allowed.
        const checkpoint = playerCheckpoint((await state(page)).world);
        const retreat = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'retreat', 0.2), creature.id);
        assert.equal(retreat.reasonCode, 'retreat-unresolved');
        assert.deepEqual(playerCheckpoint((await state(page)).world), checkpoint);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('range/AP/detection preflight stays read-only and default AI contact settles a real battle without fabricated preview outcome', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const { tile, creature } = await spawnNear(page, w);
        let p = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.99), creature.id);
        assert.equal(p.modeId, 1);
        assert.equal(p.pairRange.verdict, 'out');
        assert.equal(p.reasonCode, p.canSeeTarget ? 'out-of-range' : 'not-detected');
        const out = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.99,
            { canSeeTarget: true }), creature.id);
        assert.equal(out.reasonCode, 'out-of-range');
        const noTool = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.1,
            { canSeeTarget: true, requestedModeId: 2 }), creature.id);
        assert.equal(noTool.reasonCode, 'missing-tool');
        assert.equal(noTool.modeId, null);
        // 90.33's -143 prerequisite is a real condition, not an AP charge.
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(143));
        const knocked = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0.1,
            { canSeeTarget: true }), creature.id);
        assert.equal(knocked.reasonCode, 'move-unavailable');
        await page.evaluate(() => window.__neoPort.debugWorldRemoveCondition(143));
        // A negative/zero AP preview rejects without changing date or inventory.
        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(0));
        p = await page.evaluate((id) => window.__neoPort.debugCombatPreview(id, 'attack', 0), creature.id);
        assert.equal(p.reasonCode, 'no-ap');
        await page.evaluate(() => window.__neoPort.debugWorldSetMovesLeft(5));
        w = (await state(page)).world;
        const before = playerCheckpoint(w);
        const block = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.equal(block.blocked.kind, 'combat');
        assert.equal(block.blocked.creatureId, creature.id);
        assert.match(block.blocked.reason, /同格真实生物触发战斗/);
        assert.ok(block.blocked.reason.length);
        w = (await state(page)).world;
        assert.ok(w.battle, 'default AI contact creates a real battle instead of a preview-only block');
        assert.equal(w.creatures[0].id, creature.id);
        assert.equal(w.turns, before.turns + 1);
        assert.notDeepEqual(w.date, before.date);
        const afterContact = playerCheckpoint(w);
        const again = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5]));
        assert.deepEqual(again.blocked, block.blocked, 'blocked battle transition is idempotent');
        assert.deepEqual(playerCheckpoint((await state(page)).world), afterContact);
        // Contact target is the actual template at an adjacent map tile, never a fake combatant.
        assert.deepEqual([tile.col, tile.row], [creature.col, creature.row]);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('actual player click on creature hex moves into supported contact and opens battle without date/carried inventory/wound changes', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        const { tile, creature } = await spawnNear(page, w);
        const before = playerCheckpoint((await state(page)).world);
        await page.mouse.click(tile.screenX + 50, tile.screenY + 38);
        w = (await state(page)).world;
        assert.equal(w.lastMove.result, 'moved');
        assert.deepEqual(w.player.hex, { x: tile.col, y: tile.row });
        assert.equal(w.blocked.kind, 'combat');
        assert.equal(w.blocked.creatureId, creature.id);
        assert.ok(w.battle);
        assert.equal(w.battle.orderVerified, true);
        assert.ok(w.player.ap.left < before.ap);
        assert.deepEqual(w.date, before.date);
        // Entering the tile legitimately runs AlignPlayerToHex/UpdateCampItems/UpdateVisibility
        // and may generate that tile's initial ground scavenge loot / camp slot; carried slots stay intact.
        const carriedSlots = (inv) => Object.fromEntries(Object.entries(inv.slots)
            .filter(([slot]) => !['200', '208', '209'].includes(slot)));
        assert.deepEqual(carriedSlots(w.inventory), carriedSlots(before.inventory));
        assert.deepEqual(w.wounds, before.wounds);
        assert.equal(w.player.asleep, before.asleep);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('AttackMode.GetWoundLevel is formula-only: DM.Rand(MID), no damage without target wounds', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const before = playerCheckpoint(w);
        const expected = (r) => 0.5 + 0.5 * (2 * r - 1) ** 3;
        for (const [id, mult, a, b] of [[1, 1.6, 0.2, 0.9], [2, 99, 0.9, 0.2], [7, 1.3, 0.5, 0.7]]) {
            const mode = xmlMode(id);
            const actual = await page.evaluate(([m, k, x, y]) => window.__neoPort.debugCombatWoundLevel(m, k, x, y), [id, mult, a, b]);
            assert.equal(actual.cut, expected(a) * Number(mode.fDamageCut) * (Number(mode.nType) === 0 ? mult : 1));
            assert.equal(actual.blunt, expected(b) * Number(mode.fDamageBlunt) * (Number(mode.nType) === 0 ? mult : 1));
        }
        assert.deepEqual(playerCheckpoint((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
