import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { launch, waitPhase } from '../test/helpers.mjs';

const started = performance.now();
const env = await launch();
let context;
let page;
const failures = [];

async function state() {
    return page.evaluate(() => document.querySelector('canvas')?.dataset.phase !== 'world'
        ? window.__neoPort.getState()
        : new Promise(resolve => requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(window.__neoPort.getState())))));
}

async function click(x, y) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(40);
}

async function openWorld() {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    assert.equal(await page.evaluate(() => window.__neoPort.clickButton('play')), true);
    await waitPhase(page, 'newgame');
    let s = await state();
    let b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state();
    if (s.phase === 'newgame') {
        b = s.newGame.buttons.confirm;
        await click(b.x + b.width / 2, b.y + b.height / 2);
    }
    await waitPhase(page, 'encounter');
    s = await state();
    const skill = Object.values(s.encounter.boxes).flatMap((box) => box.items).find((i) => i.id === '90.1');
    assert.ok(skill, 'opening skill exists');
    await click(skill.x + skill.width / 2, skill.y + skill.height / 2);
    await page.evaluate(() => { Math.random = () => 0.5; });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state();
        b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
    }
}

async function check(name, fn) {
    try {
        await fn();
        process.stdout.write(`✔ ${name}\n`);
    } catch (error) {
        failures.push({ name, error: error instanceof Error ? error.message : String(error) });
        process.stdout.write(`✖ ${name}: ${failures.at(-1).error}\n`);
    }
}

try {
    context = await env.browser.newContext({ viewport: { width: 1360, height: 768 } });
    page = await context.newPage();
    page.setDefaultNavigationTimeout(90000);
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.addInitScript(() => {
        window.__playedMedia = [];
        HTMLMediaElement.prototype.play = function () { window.__playedMedia.push(this.src); return Promise.resolve(); };
    });
    await openWorld();

    await check('world boot and state snapshot', async () => {
        const s = await state();
        assert.equal(s.phase, 'world');
        assert.ok(s.world.map.totalTiles > 0);
        assert.ok(s.world.player);
    });

    const world = await state();
    const far = world.world.ring2.find((t) => t.passable && !t.barterTile) ?? world.world.ring1.find((t) => t.passable);
    assert.ok(far, 'passable probe tile exists');

    let creature;
    await check('AI spawn, XML equipment mapping and one safe movement tick', async () => {
        creature = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.col, p.row, []), far);
        assert.ok(creature);
        const equipment = await page.evaluate(() => window.__neoPort.debugCreatureEquipmentByTemplate(1));
        assert.equal(equipment.equipmentUnresolved, true);
        assert.equal(equipment.itemsCreated, 0);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { movesLeft: 1 }), creature.id);
        const tick = await page.evaluate(() => window.__neoPort.debugCreatureStep([0.5, 0.5, 0.5]));
        assert.ok(tick && ('blocked' in tick));
        assert.equal(tick.blocked, null, JSON.stringify(tick));
    });

    await check('read-only attack and trip formulas do not mutate world state', async () => {
        const before = await state();
        const result = await page.evaluate(() => window.__neoPort.debugCombatTransactionFormula({
            attack: { defense: 0.2, light: 0.5, type: 0, range: 1, modeRange: 1, precip: false, cover: 0, modifier: 1 },
        }));
        assert.equal(result.record.status, 'read-only');
        assert.equal(result.record.rngDraws, 0);
        assert.equal(result.record.stateUnchanged, true);
        const after = await state();
        assert.deepEqual(after.world.date, before.world.date);
        assert.deepEqual(after.world.inventory, before.world.inventory);
    });

    await check('combat transaction creates only a blocked read-only battle model', async () => {
        const current = (await state()).world.player.hex;
        const same = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(1, p.x, p.y, []), current);
        assert.ok(same);
        const before = await state();
        const result = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.4]));
        assert.equal(result.record.status, 'committed');
        assert.equal(result.battle.settlement, 'blocked-unresolved-equipment');
        assert.equal(result.battle.roundsResolved, 0);
        const after = await state();
        assert.deepEqual(after.world.date, before.world.date);
        assert.deepEqual(after.world.inventory, before.world.inventory);
    });

    await check('battle move remains atomically refused', async () => {
        const before = await state();
        const result = await page.evaluate((id) => window.__neoPort.debugCombatTransactionMove(id, '90.33'), creature?.id ?? id);
        assert.equal(result.response.ok, false);
        assert.equal(result.record.applied, false);
        assert.equal(result.record.stateUnchanged, true);
        const after = await state();
        assert.deepEqual(after.world.date, before.world.date);
        assert.deepEqual(after.world.inventory, before.world.inventory);
    });

    await check('inventory invariants stay valid after combat probes', async () => {
        const result = await page.evaluate(() => window.__neoPort.debugInventoryInvariants());
        assert.deepEqual(result, []);
    });

    assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join('; ')}`);
} finally {
    await context?.close();
    await env.close();
}

const elapsed = Math.round(performance.now() - started);
process.stdout.write(`fast tests: ${5 - failures.length}/5 passed, ${elapsed} ms\n`);
if (failures.length) {
    process.stderr.write(JSON.stringify({ failures }, null, 2) + '\n');
}
const exitCode = failures.length ? 1 : 0;
process.exitCode = exitCode;
await Promise.all([
    new Promise((resolve) => process.stdout.write('', resolve)),
    new Promise((resolve) => process.stderr.write('', resolve)),
]);
process.exit(exitCode);
