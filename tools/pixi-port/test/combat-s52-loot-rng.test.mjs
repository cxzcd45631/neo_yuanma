import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const SKILLS = ['91.3', '91.8', '91.9', '91.5'];

function lcg(seed) {
    let value = seed >>> 0;
    return () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
    };
}

function lcgValues(seed, length) {
    const roll = lcg(seed);
    return Array.from({ length }, () => roll());
}

function lcgSequence(trial, length = 240) {
    return lcgValues(trial * 7919 + 1, length);
}

async function startNewGameToEncounter(page, seed) {
    await page.goto(env.baseUrl);
    await waitPhase(page, 'menu');
    await page.evaluate(() => window.__neoPort.clickButton('play'));
    await waitPhase(page, 'newgame');
    const click = async (x, y) => { await page.mouse.click(x, y); };
    for (const id of SKILLS) {
        const s = await state(page);
        const it = s.newGame.boxes.availSkills.items.find((i) => i.id === id);
        assert.ok(it, `newgame skill ${id} available`);
        await click(it.x + it.width / 2, it.y + it.height / 2);
    }
    await page.evaluate((sd) => {
        window.__origRandom = Math.random;
        let value = sd >>> 0;
        window.__seedCalls = 0;
        Math.random = () => {
            window.__seedCalls += 1;
            value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
            return value / 4294967296;
        };
    }, seed);
    let s = await state(page), b = s.newGame.buttons.confirm;
    await click(b.x + b.width / 2, b.y + b.height / 2);
    s = await state(page);
    if (s.phase === 'newgame') {
        b = s.newGame.buttons.confirm;
        await click(b.x + b.width / 2, b.y + b.height / 2);
    }
    await waitPhase(page, 'encounter');
    return (await state(page)).world;
}

async function openWorldWithSkills(page, seed) {
    await startNewGameToEncounter(page, seed);
    const click = async (x, y) => { await page.mouse.click(x, y); };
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

async function clearGroundToRemote(page) {
    const w = (await state(page)).world;
    const hk = `${w.player.hex.x},${w.player.hex.y}`;
    const pre = (w.inventory.ground[hk]?.items ?? []).map((i) => i.uid);
    if (pre.length === 0) return;
    await page.evaluate(() => window.__neoPort.debugSpawnGroundItem('1.0', 0, '5,5'));
    const dest = (await state(page)).world.inventory.ground['5,5'].containerUid;
    for (const uid of pre) {
        const r = await page.evaluate(([u, d]) => window.__neoPort.debugMoveItemToContainer(u, d, { auto: true }), [uid, dest]);
        assert.equal(r.ok, true, `relocate pre-existing ground item ${uid}`);
    }
}

test('stage 52 natural new game starting equipment records six seeded RNG draws in audit trace', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await startNewGameToEncounter(page, 2026);
        const audit = await page.evaluate(() => window.__neoPort.debugStartingEquipmentAudit());
        assert.equal(audit.ok, true, audit.reason);
        assert.equal(audit.rollsConsumed, 6);
        const raws = lcgValues(2026, 6);
        assert.deepEqual(audit.rollTrace.map((draw) => [draw.seq, draw.site, draw.kind, draw.tableId, draw.groupIndex, draw.depth, draw.detail]), [
            [0, 'treasure.ticket', 0, '3', 0, 1, 'item.component:78.4'],
            [1, 'treasure.ticket', 0, '0', 0, 1, 'item.contents:78.4'],
            [2, 'treasure.ticket', 0, '3', 0, 1, 'item.component:88.0'],
            [3, 'treasure.ticket', 0, '0', 0, 1, 'item.contents:88.0'],
            [4, 'treasure.ticket', 0, '3', 0, 1, 'item.component:89.0'],
            [5, 'treasure.ticket', 0, '0', 0, 1, 'item.contents:89.0'],
        ]);
        assert.deepEqual(audit.rollTrace.map((draw) => draw.raw), raws);
        assert.deepEqual(audit.rollTrace.map((draw) => draw.value), raws);
        assert.deepEqual(audit.items.map((item) => [item.defId, item.slot, item.uid, item.resolution]), [
            ['78.4', 11, 1, 'known'], ['88.0', 23, 2, 'known'], ['89.0', 5, 3, 'known'],
        ]);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 52 explicit starting equipment transaction trace survives apply/validate rollback retry with zero global Math.random calls', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldWithSkills(page, 2026);
        const rolls = lcgValues(4242, 6);
        const direct = await page.evaluate((r) => {
            const orig = Math.random;
            let calls = 0;
            Math.random = () => { calls += 1; return 0.5; };
            try {
                const result = window.__neoPort.debugStartingEquipmentTransactionForTest({ rolls: r });
                return { result, calls };
            } finally { Math.random = orig; }
        }, [...rolls]);
        assert.equal(direct.calls, 0, 'transaction explicit rolls never touch global Math.random');
        assert.equal(direct.result.result.ok, true, direct.result.result.reason);
        assert.equal(direct.result.result.rollTrace.length, 6);
        assert.deepEqual(direct.result.result.rollTrace.map((draw) => draw.raw), rolls);
        assert.equal(direct.result.rollsRemaining, 0);

        const fault = await page.evaluate((r) => {
            const orig = Math.random;
            let calls = 0;
            Math.random = () => { calls += 1; return 0.5; };
            try {
                const applyThrow = window.__neoPort.debugStartingEquipmentTransactionForTest({ rolls: r, fault: 'apply-throw' });
                const validateFail = window.__neoPort.debugStartingEquipmentTransactionForTest({ rolls: r, fault: 'validate-fail' });
                const retry = window.__neoPort.debugStartingEquipmentTransactionForTest({ rolls: r });
                return { applyThrow, validateFail, retry, calls };
            } finally { Math.random = orig; }
        }, [...rolls]);
        assert.equal(fault.calls, 0);
        assert.equal(fault.applyThrow.result.rolledBack, true);
        assert.equal(fault.applyThrow.result.rollTrace.length, 2);
        assert.deepEqual(fault.applyThrow.result.rollTrace, direct.result.result.rollTrace.slice(0, 2));
        assert.equal(fault.validateFail.result.rolledBack, true);
        assert.equal(fault.validateFail.result.rollTrace.length, 6);
        assert.deepEqual(fault.validateFail.result.rollTrace, direct.result.result.rollTrace);
        assert.equal(fault.retry.result.ok, true, fault.retry.result.reason);
        assert.deepEqual(fault.retry.result.rollTrace, direct.result.result.rollTrace);
        assert.deepEqual(fault.retry.inventory, direct.result.inventory);
        assert.deepEqual(fault.retry.conditions, direct.result.conditions);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 52 AI death transaction corpse treasure trace matches committed transaction rolls', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorldWithSkills(page, 2026);
        await clearGroundToRemote(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
        w = (await state(page)).world;
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [1, x, y]);
        assert.ok(creature);
        await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions, asleep: false }),
            [creature.id, [25, 50, 60, 149, 151, 498, 157]]);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [creature.id, lcgValues(137, 240)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
        assert.equal(created.record.status, 'committed', created.record.reason);
        assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(0.9, 0.1)), true);
        const ai = (await state(page)).world.creatures.find((c) => c.id === creature.id);
        await page.evaluate(([id, conditions]) => window.__neoPort.debugCreaturePatch(id, { conditions }),
            [creature.id, [...ai.conditions, 9]]);
        const rolls = lcgValues(260, 240);
        const spy = await page.evaluate((r) => {
            const orig = Math.random;
            let calls = 0;
            Math.random = () => { calls += 1; return 0.42; };
            try {
                return { calls, res: window.__neoPort.debugCombatTransactionAIDeath(r) };
            } finally { Math.random = orig; }
        }, rolls);
        assert.equal(spy.calls, 0, 'AI death settlement consumes only transaction RNG');
        assert.equal(spy.res.record.status, 'committed', spy.res.record.reason);
        const s = spy.res.settlement;
        assert.ok(s);
        const trace = s.corpseTreasure.trace;
        assert.equal(trace.length, 4);
        assert.deepEqual(trace.map((draw) => [draw.seq, draw.site, draw.tableId, draw.groupIndex, draw.depth, draw.detail, draw.entryId ?? null]), [
            [0, 'treasure.ticket', '396', 0, 0, 'treasure', null],
            [1, 'treasure.amount', '396', 0, 0, 'treasure', '16.1'],
            [2, 'treasure.ticket', '3', 0, 2, 'item.component:16.1', null],
            [3, 'treasure.ticket', '0', 0, 2, 'item.contents:16.1', null],
        ]);
        assert.deepEqual(trace.map((draw) => draw.raw), rolls.slice(0, trace.length));
        assert.deepEqual(trace.map((draw) => draw.raw), s.rolls.slice(0, trace.length));
        assert.equal(s.draws, s.rolls.length);
        assert.deepEqual(s.corpseTreasure.generated.map((item) => item.defId), ['16.1']);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('stage 52 AI equipment transaction trace records every treasure draw and matches rollsConsumed', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await openWorldWithSkills(page, 2026);
        const spot = await page.evaluate(() => {
            for (let y = 20; y < 156; y++) for (let x = 2; x < 45; x++) {
                if (window.__neoPort.debugCreatureCanEnter(x, y)) return { x, y };
            }
            return null;
        });
        assert.ok(spot);
        const creature = await page.evaluate((p) => window.__neoPort.debugCreatureSpawn(2, p.x, p.y, []), spot);
        assert.ok(creature);
        const rolls = lcgSequence(137, 240);
        const spy = await page.evaluate(([id, r]) => {
            const orig = Math.random;
            let calls = 0;
            Math.random = () => { calls += 1; return 0.42; };
            try {
                return { calls, tx: window.__neoPort.debugCombatTransactionAIEquipment(id, r) };
            } finally { Math.random = orig; }
        }, [creature.id, rolls]);
        assert.equal(spy.calls, 0, 'AI equipment transaction consumes only transaction RNG');
        const tx = spy.tx;
        assert.equal(tx.record.status, 'committed', tx.record.reason);
        assert.ok(tx.record.rngDraws > 100);
        assert.equal(tx.record.rngDraws, tx.record.rngCommitted);
        assert.equal(tx.rollTrace.length, tx.record.rngDraws);
        assert.deepEqual(tx.record.detail.rollTrace, tx.rollTrace);
        assert.ok(tx.rollTrace.every((draw, index) => draw.seq === index));
        assert.deepEqual(tx.rollTrace.map((draw) => draw.raw), rolls.slice(0, tx.rollTrace.length));
        const sites = new Set(tx.rollTrace.map((draw) => draw.site));
        assert.ok(sites.has('treasure.ticket'));
        assert.ok(sites.has('treasure.amount'));
        assert.ok(sites.has('item.component:100.0') || tx.rollTrace.some((draw) => draw.site === 'treasure.ticket' && draw.detail?.startsWith('item.component:')));
        assert.ok(tx.rollTrace.filter((draw) => draw.site === 'treasure.ticket').every((draw) => typeof draw.tableId === 'string'));
        assert.ok(tx.rollTrace.filter((draw) => draw.site === 'treasure.amount').every((draw) => typeof draw.entryId === 'string'));
        assert.equal(tx.equipment.templateId, 2);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
