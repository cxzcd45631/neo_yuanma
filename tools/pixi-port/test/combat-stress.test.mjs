import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state, waitPhase } from './helpers.mjs';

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
        if (expected === 'world') {
            await page.evaluate(() => {
                let seed = 0x12345678;
                Math.random = () => {
                    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                    return seed / 4294967296;
                };
            });
        }
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
    }
    await page.evaluate(() => { Math.random = window.__origRandom; });
    return (await state(page)).world;
}

async function setupRifleBattle(page, { range = 2, ammoCount = 1 } = {}) {
    let w = await openWorld(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    const rifleUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('60.1')))[0];
    assert.ok((await page.evaluate((u) => window.__neoPort.debugMoveItemToSlot(u, 20), rifleUid)).ok);
    for (let i = 0; i < ammoCount; i++) {
        const ammoUid = (await page.evaluate(() => window.__neoPort.debugCreateItemForTest('10.0')))[0];
        assert.ok((await page.evaluate(([a, b]) => window.__neoPort.debugMoveItemToContainer(a, b, { auto: true }), [ammoUid, rifleUid])).ok);
    }
    for (let i = 0; i < 5; i++) {
        w = (await state(page)).world;
        if (w.player.attackMode.id === 2) break;
        await page.evaluate(() => window.__neoPort.clickWorldButton('amodeUp'));
    }
    w = (await state(page)).world;
    assert.equal(w.player.attackMode.id, 2);
    const { x, y } = w.player.hex;
    const creature = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []), [1, x, y]);
    await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, { conditions: [25], asleep: false }), creature.id);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(143));
    const created = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.0]));
    assert.equal(created.record.status, 'committed');
    assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r), [creature.id, range]), true);
    return { creature, rifleUid };
}

const rollbackCheckpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
    playerFactionRep: w.playerFactionRep, battle: w.battle,
    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
    battleLastDeathAudit: w.battleLastDeathAudit, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, messages: w.messages,
});

const canonical = (w) => ({ ...rollbackCheckpoint(w), battleDebug: w.battleDebug });

test('deterministic multi-turn combat replay matches across pages with fault rollback before every commit', async () => {
    const run = async () => {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { creature, rifleUid } = await setupRifleBattle(page, { range: 2, ammoCount: 1 });
            const aiId = `ai:${creature.id}`;
            const script = await page.evaluate(([id, rifle]) => {
                const rolls = (head = [], fill = 0.5, count = 400) => {
                    const arr = new Array(count).fill(fill);
                    head.forEach((v, i) => { arr[i] = v; });
                    return arr;
                };
                const cp = () => {
                    const w = window.__neoPort.getState().world;
                    return JSON.stringify({
                        date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
                        inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
                        playerFactionRep: w.playerFactionRep, battle: w.battle,
                        battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
                        battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
                        battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
                        battleLastDeathAudit: w.battleLastDeathAudit, blocked: w.blocked,
                        pendingEncounters: w.pendingEncounters, messages: w.messages,
                    });
                };
                const faults = [];
                const results = [];
                const commit = (name, run, faultRun, rollsArg, expectedKind, expectedSuccess) => {
                    for (const fault of ['apply-throw', 'validate-fail']) {
                        const before = cp();
                        const failed = faultRun(fault);
                        const after = cp();
                        faults.push({ name, fault, status: failed.record.status,
                            applied: failed.record.applied, stateUnchanged: failed.record.stateUnchanged,
                            rngDraws: failed.record.rngDraws, rngCommitted: failed.record.rngCommitted,
                            rngCursor: failed.record.rngCursor, snapshotSame: before === after,
                            recordKind: failed.record.kind });
                    }
                    const res = run();
                    const record = res.record;
                    results.push({ name, kind: record.kind, status: record.status, applied: record.applied,
                        rngDraws: record.rngDraws, rngCommitted: record.rngCommitted,
                        rngCursor: record.rngCursor, stateUnchanged: record.stateUnchanged,
                        reason: record.reason, success: res.movement?.success ?? res.exchange?.success ?? null });
                    return res;
                };

                commit('approach',
                    () => window.__neoPort.debugCombatTransactionMovement('player', '90.107', []),
                    (f) => window.__neoPort.debugCombatTransactionMovement('player', '90.107', [], { fault: f }),
                    [], 'battle-movement', true);
                const hitRes = commit('player-hit',
                    () => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', rolls([0, 0])),
                    (f) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', rolls([0, 0]), { fault: f }),
                    rolls([0, 0]), 'battle-attack', true);
                const ammo2 = window.__neoPort.debugCreateItemForTest('10.0')[0];
                const movedAmmo = window.__neoPort.debugMoveItemToContainer(ammo2, rifle, { auto: true });
                if (!movedAmmo.ok) throw Error('second ammo move failed: ' + movedAmmo.reason);
                const missRoll = Math.min(0.999999, hitRes.check.chance + 0.01);
                const missRolls = () => rolls([0.5, missRoll]);
                commit('player-miss',
                    () => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', missRolls()),
                    (f) => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', missRolls(), { fault: f }),
                    missRolls(), 'battle-attack', false);
                for (let i = 0; i < 2; i++) {
                    commit(`turn-after-hit-${i + 1}`,
                        () => window.__neoPort.debugCombatTransactionEndDMTurn(rolls([], 0.5)),
                        (f) => window.__neoPort.debugCombatTransactionEndDMTurn(rolls([], 0.5), { fault: f }),
                        rolls([], 0.5), 'battle-turn', null);
                }
                commit('ai-hit',
                    () => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', rolls([0, 0])),
                    (f) => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', rolls([0, 0]), { fault: f }),
                    rolls([0, 0]), 'battle-ai-attack', true);
                for (let i = 0; i < 2; i++) {
                    commit(`turn-after-ai-hit-${i + 1}`,
                        () => window.__neoPort.debugCombatTransactionEndDMTurn(rolls([], 0.5)),
                        (f) => window.__neoPort.debugCombatTransactionEndDMTurn(rolls([], 0.5), { fault: f }),
                        rolls([], 0.5), 'battle-turn', null);
                }
                commit('turn-final',
                    () => window.__neoPort.debugCombatTransactionEndDMTurn(rolls([], 0.5)),
                    (f) => window.__neoPort.debugCombatTransactionEndDMTurn(rolls([], 0.5), { fault: f }),
                    rolls([], 0.5), 'battle-turn', null);

                const order = window.__neoPort.debugCombatTransactionOrderAudit('90.33', '90.41');
                const death = window.__neoPort.debugCombatTransactionDeathAudit();
                return { aiId: id, faults, results,
                    order: { status: order.record.status, applied: order.record.applied,
                        rngDraws: order.record.rngDraws, tie: order.audit?.tie },
                    death: { status: death.record.status, applied: death.record.applied,
                        rngDraws: death.record.rngDraws, settlementBlocked: death.audit?.settlementBlocked },
                    transactions: window.__neoPort.debugCombatTransactions().map((r) => ({
                        sequence: r.sequence, kind: r.kind, action: r.action, status: r.status,
                        applied: r.applied, rngDraws: r.rngDraws, rngCommitted: r.rngCommitted,
                        rngCursor: r.rngCursor, stateUnchanged: r.stateUnchanged,
                    })),
                };
            }, [creature.id, rifleUid]);
            assert.deepEqual(pageErrors, []);
            const w = (await state(page)).world;
            assert.equal(w.battle.roundsResolved, 5);
            assert.ok(w.battle);
            for (const r of script.results) {
                assert.equal(r.status, 'committed', `${r.name}: ${r.reason}`);
                assert.equal(r.applied, true, r.name);
                if (r.kind === 'battle-attack' || r.kind === 'battle-ai-attack' || r.kind === 'battle-movement') {
                    assert.equal(r.rngCommitted, r.rngDraws, r.name);
                    assert.equal(r.rngCursor, r.rngDraws, r.name);
                }
            }
            assert.equal(script.results.find((r) => r.name === 'approach').success, true);
            assert.equal(script.results.find((r) => r.name === 'player-hit').success, true);
            assert.equal(script.results.find((r) => r.name === 'ai-hit').success, true);
            assert.equal(script.results.find((r) => r.name === 'player-miss').success, false);
            assert.equal(script.faults.length, 18);
            for (const f of script.faults) {
                assert.equal(f.status, 'rolled-back', `${f.name}/${f.fault}`);
                assert.equal(f.applied, false, `${f.name}/${f.fault}`);
                assert.equal(f.stateUnchanged, true, `${f.name}/${f.fault}`);
                assert.equal(f.rngCommitted, 0, `${f.name}/${f.fault}`);
                assert.equal(f.rngCursor, 0, `${f.name}/${f.fault}`);
                assert.equal(f.snapshotSame, true, `${f.name}/${f.fault} restores full world`);
                if (['player-hit', 'ai-hit', 'player-miss'].includes(f.name))
                    assert.ok(f.rngDraws > 0, `${f.name}/${f.fault} drew before rollback`);
            }
            assert.equal(script.order.status, 'read-only');
            assert.equal(script.order.applied, false);
            assert.equal(script.order.rngDraws, 0);
            assert.equal(script.order.tie, true);
            assert.equal(script.death.status, 'read-only');
            assert.equal(script.death.applied, false);
            assert.equal(script.death.rngDraws, 0);
            assert.equal(script.death.settlementBlocked, true);
            assert.ok(script.transactions.length <= 64);
            assert.ok(script.transactions.every((t) => Number.isFinite(t.rngCursor) && t.rngCursor >= 0));
            assert.ok(script.transactions.filter((t) => t.status === 'rolled-back').every((t) => t.rngCommitted === 0 && t.rngCursor === 0));
            assert.ok(w.battle.pairs.every((p) => Number.isFinite(p.range) && p.range >= 0));
            for (const pair of w.battle.pairs) {
                const inv = w.battle.pairs.find((p) => p.us === pair.them && p.them === pair.us);
                assert.equal(inv.range, pair.range);
            }
            const playerActor = w.battle.combatants.find((a) => a.id === 'player');
            const playerCondIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
            assert.deepEqual([...playerActor.conditions].sort((a, b) => a - b), [...playerCondIds].sort((a, b) => a - b));
            for (const c of w.creatures) {
                const actor = w.battle.combatants.find((a) => a.id === `ai:${c.id}`);
                assert.ok(actor);
                assert.deepEqual(actor.conditions, c.conditions);
                assert.equal(actor.asleep, c.asleep);
            }
            const ai = w.creatures.find((c) => c.id === creature.id);
            assert.ok(ai.vitals.blood > 0 && w.vitals.blood > 0);
            return { world: canonical(w), script: { ...script, aiId } };
        } finally { await context.close(); }
    };

    const first = await run();
    const second = await run();
    assert.deepEqual(first.script.results.map((r) => [r.name, r.status, r.rngDraws, r.rngCommitted, r.rngCursor]),
        second.script.results.map((r) => [r.name, r.status, r.rngDraws, r.rngCommitted, r.rngCursor]));
    assert.deepEqual(first.script.faults, second.script.faults);
    assert.deepEqual(first.script.transactions, second.script.transactions);
    assert.deepEqual(first.world, second.world, 'deterministic replay produces identical final world');
});

test('repeated refusals, read-only audits and rollback faults keep combat state invariant', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creature } = await setupRifleBattle(page, { range: 1, ammoCount: 1 });
        const summary = await page.evaluate((id) => {
            const full = () => {
                const w = window.__neoPort.getState().world;
                return JSON.stringify({
                    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
                    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
                    playerFactionRep: w.playerFactionRep, battle: w.battle,
                    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
                    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
                    battleLastExit: w.battleLastExit, battleLastOrderAudit: w.battleLastOrderAudit,
                    battleLastDeathAudit: w.battleLastDeathAudit, blocked: w.blocked,
                    pendingEncounters: w.pendingEncounters, messages: w.messages,
                });
            };
            const core = () => {
                const w = window.__neoPort.getState().world;
                return JSON.stringify({
                    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
                    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures,
                    playerFactionRep: w.playerFactionRep, battle: w.battle,
                    battleLastCheck: w.battleLastCheck, battleLastExchange: w.battleLastExchange,
                    battleLastAIAttack: w.battleLastAIAttack, battleLastMovement: w.battleLastMovement,
                    battleLastExit: w.battleLastExit, blocked: w.blocked,
                    pendingEncounters: w.pendingEncounters, messages: w.messages,
                });
            };
            const failures = [];
            const counts = { refused: 0, rolledBack: 0, readOnly: 0 };
            for (let i = 0; i < 6; i++) {
                const cases = [
                    ['attack-unsupported', 'refused', () => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.43', new Array(240).fill(0.5))],
                    ['movement-unsupported', 'refused', () => window.__neoPort.debugCombatTransactionMovement('player', '90.22', [])],
                    ['exit-unavailable', 'refused', () => window.__neoPort.debugCombatTransactionBattleExit('player', '90.104', [])],
                    ['attack-fault', 'rolled-back', () => window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.41', new Array(240).fill(0.5), { fault: 'validate-fail' })],
                    ['ai-attack-fault', 'rolled-back', () => window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', new Array(240).fill(0.5), { fault: 'apply-throw' })],
                    ['turn-fault', 'rolled-back', () => window.__neoPort.debugCombatTransactionEndDMTurn(new Array(240).fill(0.5), { fault: 'validate-fail' })],
                ];
                for (const [name, expected, run] of cases) {
                    const before = full();
                    const res = run();
                    const after = full();
                    const rec = res.record;
                    if (rec.status !== expected) failures.push(`${i}/${name}: status ${rec.status} != ${expected}`);
                    if (rec.applied !== false) failures.push(`${i}/${name}: applied`);
                    if (rec.stateUnchanged !== true) failures.push(`${i}/${name}: stateUnchanged`);
                    if (rec.rngCommitted !== 0) failures.push(`${i}/${name}: rngCommitted`);
                    if (before !== after) failures.push(`${i}/${name}: world snapshot changed`);
                    if (expected === 'refused') {
                        counts.refused++;
                        if (rec.rngDraws !== 0 || rec.rngCursor !== 0) failures.push(`${i}/${name}: refusal drew RNG`);
                    } else {
                        counts.rolledBack++;
                        if (rec.rngCursor !== 0) failures.push(`${i}/${name}: rollback RNG`);
                        if (name !== 'turn-fault' && !(rec.rngDraws > 0)) failures.push(`${i}/${name}: rollback draw count`);
                    }
                }
                const orderBefore = core();
                const order = window.__neoPort.debugCombatTransactionOrderAudit('90.33', '90.41');
                const orderAfter = core();
                if (order.record.status !== 'read-only' || order.record.applied || order.record.rngDraws !== 0 ||
                    orderBefore !== orderAfter) failures.push(`${i}/order-audit: invariant`);
                counts.readOnly++;
                const deathBefore = core();
                const death = window.__neoPort.debugCombatTransactionDeathAudit();
                const deathAfter = core();
                if (death.record.status !== 'read-only' || death.record.applied || death.record.rngDraws !== 0 ||
                    deathBefore !== deathAfter) failures.push(`${i}/death-audit: invariant`);
                counts.readOnly++;
            }
            const w = window.__neoPort.getState().world;
            const tx = window.__neoPort.debugCombatTransactions();
            return { failures, counts, txCount: tx.length, lastSequence: tx[tx.length - 1]?.sequence ?? 0,
                battlePresent: !!w.battle, pairRanges: w.battle?.pairs.map((p) => p.range) ?? [],
                roundsResolved: w.battle?.roundsResolved ?? -1,
                alive: w.state.alive, blood: w.vitals.blood,
                playerActorConditions: w.battle?.combatants.find((a) => a.id === 'player')?.conditions ?? [],
                playerConditionIds: w.state.conditions.filter((c) => c.count > 0).map((c) => c.id),
            };
        }, creature.id);
        assert.deepEqual(summary.failures, []);
        assert.deepEqual(summary.counts, { refused: 18, rolledBack: 18, readOnly: 12 });
        assert.equal(summary.txCount, 49);
        assert.equal(summary.lastSequence, 49);
        assert.equal(summary.battlePresent, true);
        assert.equal(summary.roundsResolved, 0);
        assert.equal(summary.alive, true);
        assert.ok(summary.blood > 0);
        assert.ok(summary.pairRanges.every((r) => Number.isFinite(r) && r >= 0));
        assert.deepEqual([...summary.playerActorConditions].sort((a, b) => a - b),
            [...summary.playerConditionIds].sort((a, b) => a - b));
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
