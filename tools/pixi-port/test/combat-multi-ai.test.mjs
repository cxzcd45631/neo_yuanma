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

function lcgSequence(trial, length = 500) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastExit: w.battleLastExit,
    battleLastAIDeath: w.battleLastAIDeath, battleLastAISelection: w.battleLastAISelection,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages,
    unsupported: w.unsupported, playerFactionRep: w.playerFactionRep,
});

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

async function setupMultiBattle(page, opts = {}) {
    let w = await openWorld(page);
    if (opts.clearGround) await clearGroundToRemote(page);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const defs = opts.creatures ?? [
        { templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] },
        { templateId: 1, faction: 2, conditions: [25, 50, 60, 149, 151, 498, 157] },
    ];
    const creatures = [];
    for (const d of defs) {
        const c = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [d.templateId, x, y]);
        assert.ok(c);
        const patch = { conditions: d.conditions, faction: d.faction, asleep: false };
        if (d.factionRep) patch.factionRep = d.factionRep;
        if (d.leader != null) patch.leader = d.leader;
        await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p), [c.id, patch]);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [c.id, lcgSequence(137 + c.id)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        creatures.push(c);
    }
    const rolls = opts.createRolls ?? [0.2, 0.3, 0.4, 0.5, 0.6];
    const created = await page.evaluate((r) => window.__neoPort.debugCombatTransactionCreate(r), rolls);
    assert.equal(created.record.status, 'committed', created.record.reason);
    return { creatures, created, world: (await state(page)).world, x, y };
}

const selectAI = (page, id, rolls, options) =>
    page.evaluate(([cid, r, opt]) => window.__neoPort.debugCombatTransactionAISelection(cid, r, opt), [id, rolls, options]);

test('two co-located AI create a three-combatant, six-pair battle with real bidirectional pairs', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures, created } = await setupMultiBattle(page);
        assert.equal(created.record.kind, 'battle-create');
        assert.equal(created.record.status, 'committed', created.record.reason);
        assert.equal(created.record.rngDraws, 5);
        assert.equal(created.record.rngCommitted, 5);
        const b = created.battle;
        assert.ok(b);
        assert.equal(b.combatants.length, 3);
        assert.deepEqual(b.combatants.map((a) => a.id).sort(),
            ['ai:' + creatures[0].id, 'ai:' + creatures[1].id, 'player'].sort());
        assert.equal(b.pairs.length, 6);
        const ids = b.combatants.map((a) => a.id);
        for (const us of ids) {
            for (const them of ids) {
                if (us === them) continue;
                const pair = b.pairs.find((p) => p.us === us && p.them === them);
                assert.ok(pair, `pair ${us}->${them}`);
                assert.ok(Number.isFinite(pair.range));
                assert.equal(typeof pair.usSpotted, 'boolean');
                assert.equal(typeof pair.themSpotted, 'boolean');
                const inv = b.pairs.find((p) => p.us === them && p.them === us);
                assert.equal(inv.range, pair.range);
                assert.equal(inv.usSpotted, pair.themSpotted);
                assert.equal(inv.themSpotted, pair.usSpotted);
            }
        }
        const naturalWorld = (await state(page)).world;
        assert.equal(b.orderVerified, true, 'natural player and AI leaders initialize battle order');
        assert.equal(b.combatants.find((a) => a.id === 'player').leader, naturalWorld.playerLeader);
        assert.ok(b.combatants.filter((a) => a.id.startsWith('ai:')).every((a) => Number.isFinite(a.leader)));
        assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(null, null)), false);
        const clearedBattle = (await state(page)).world.battle;
        assert.equal(clearedBattle.orderVerified, false, 'cleared leaders remain unresolved until explicitly set');
        const ordered = await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 3, ['ai:' + a]: 2, ['ai:' + b]: 1,
        }), [creatures[0].id, creatures[1].id]);
        assert.equal(ordered, true);
        const afterSet = (await state(page)).world.battle;
        assert.equal(afterSet.orderVerified, true);
        assert.deepEqual(afterSet.combatants.map((a) => a.id), ['player', `ai:${creatures[0].id}`, `ai:${creatures[1].id}`]);
        const beforeOrder = checkpoint((await state(page)).world);
        const order = await page.evaluate(() => window.__neoPort.debugCombatTransactionOrderAudit('90.52', '90.41'));
        assert.equal(order.record.status, 'read-only');
        assert.equal(order.audit.multi, true);
        assert.equal(order.audit.sorted.length, 3);
        assert.equal(order.audit.leaderVerified, true);
        assert.equal(order.audit.aiOrders.length, 2);
        assert.equal(order.audit.sorted[0].actorId, 'player');
        assert.equal(order.audit.tie, true);
        assert.deepEqual(order.audit.tieActors, [`ai:${creatures[0].id}`, `ai:${creatures[1].id}`]);
        assert.equal(order.audit.nextActor, null);
        assert.deepEqual(checkpoint((await state(page)).world), beforeOrder, 'multi order audit is read-only');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('same-faction AI exchanges faction reputation without targeting its ally and blocks leader ties', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupMultiBattle(page, {
            creatures: [
                { templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] },
                { templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] },
            ],
        });
        const [first, second] = creatures;
        await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 3, ['ai:' + a]: 2, ['ai:' + b]: 2,
        }), [first.id, second.id]);
        const tied = await selectAI(page, first.id, lcgSequence(42));
        assert.equal(tied.record.status, 'refused');
        assert.equal(tied.record.rngDraws, 0);
        assert.match(tied.record.reason, /行动顺序不唯一/);
        await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 3, ['ai:' + a]: 2, ['ai:' + b]: 1,
        }), [first.id, second.id]);
        const secondRep = (await state(page)).world.creatures.find((c) => c.id === second.id).factionRep;
        const patchedRep = { ...secondRep, 2: 0.75 };
        await page.evaluate(([id, rep]) => window.__neoPort.debugCreaturePatch(id, { factionRep: rep }),
            [second.id, patchedRep]);
        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(42);
        const res = await selectAI(page, first.id, rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const sel = res.selection;
        assert.ok(sel);
        assert.equal(sel.actorId, `ai:${first.id}`);
        assert.equal(sel.targetId, 'player');
        assert.equal(sel.sameFactionExchanges.length, 1);
        const ex = sel.sameFactionExchanges[0];
        assert.equal(ex.opponentId, `ai:${second.id}`);
        assert.equal(ex.actorLeader, 2);
        assert.equal(ex.opponentLeader, 1);
        assert.notDeepEqual(ex.opponentFactionRepAfter, ex.opponentFactionRepBefore);
        const w = (await state(page)).world;
        const secondAfter = w.creatures.find((c) => c.id === second.id);
        for (const [key, value] of Object.entries(ex.opponentFactionRepAfter)) {
            assert.equal(secondAfter.factionRep[key], value, `opponent factionRep[${key}] synced`);
        }
        assert.equal(secondAfter.factionRep[0], patchedRep[0], 'faction 0 entry untouched by ExchangeFactionInfo');
        const firstAfter = w.creatures.find((c) => c.id === first.id);
        assert.deepEqual(firstAfter.factionRep, before.creatures.find((c) => c.id === first.id).factionRep);
        assert.equal(sel.targets.find((t) => t.opponentId === `ai:${second.id}`).sameFaction, true);
        assert.equal(sel.targets.find((t) => t.opponentId === `ai:${second.id}`).selected, false);
        assert.equal(sel.targets.find((t) => t.opponentId === 'player').selected, true);
        assert.deepEqual(w.battleLastAISelection, sel);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('different-faction AI selects a unique target, repeats under fixed RNG and blocks ties or incomplete faction maps', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupMultiBattle(page);
        const [first, second] = creatures;
        await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 3, ['ai:' + a]: 2, ['ai:' + b]: 1,
        }), [first.id, second.id]);
        const rolls = lcgSequence(77);
        const res = await selectAI(page, first.id, rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const sel = res.selection;
        assert.equal(sel.targets.length, 2);
        assert.equal(sel.targets.filter((t) => t.selected).length, 1);
        const chosen = sel.targets.find((t) => t.selected);
        const max = Math.max(...sel.targets.filter((t) => !t.factionRepSkip).map((t) => t.score));
        assert.equal(chosen.score, max);
        assert.equal(sel.targetId, chosen.opponentId);
        assert.equal(sel.pairOptions['player'].all.length > 0, true);
        assert.equal(sel.pairOptions[`ai:${second.id}`].all.length > 0, true);
        const draws = sel.draws.map((d) => d.label);
        assert.ok(draws.some((l) => l.startsWith('availability:player:')));
        assert.ok(draws.some((l) => l.startsWith(`availability:ai:${second.id}:`)));
        const afterFirst = checkpoint((await state(page)).world);
        const again = await selectAI(page, first.id, rolls);
        assert.equal(again.record.status, 'committed', again.record.reason);
        assert.deepEqual(again.selection, sel, 'same fixed stream yields identical selection');
        assert.deepEqual(checkpoint((await state(page)).world), afterFirst);
        const other = await selectAI(page, second.id, rolls);
        assert.equal(other.record.status, 'committed', other.record.reason);
        assert.equal(other.selection.actorId, `ai:${second.id}`);
        assert.notEqual(other.selection.actorId, sel.actorId);
        assert.notDeepEqual(other.selection.draws.map((d) => d.label), draws, 'second AI does not copy first AI draw labels');
        assert.equal(other.selection.targets.length, 2);
        assert.equal(other.selection.targets.filter((t) => t.selected).length, 1);
        assert.deepEqual(pageErrors, []);

        const fullRep = (await state(page)).world.creatures.find((c) => c.id === first.id).factionRep;
        await page.evaluate(([id]) => window.__neoPort.debugCreaturePatch(id, {
            factionRep: { 0: 0 }, replaceFactionRep: true,
        }), [first.id]);
        const beforeIncomplete = checkpoint((await state(page)).world);
        const incomplete = await selectAI(page, first.id, rolls);
        assert.equal(incomplete.record.status, 'refused');
        assert.equal(incomplete.record.rngDraws, 0);
        assert.equal(incomplete.selection, null);
        assert.match(incomplete.record.reason, /阵营关系不完整/);
        assert.deepEqual(checkpoint((await state(page)).world), beforeIncomplete);
        await page.evaluate(([id, rep]) => window.__neoPort.debugCreaturePatch(id, {
            factionRep: rep, replaceFactionRep: true,
        }), [first.id, fullRep]);

        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetPairRange('player', a, 1)
            && window.__neoPort.debugBattleSetPairRange(a, b, 22), [first.id, second.id]), true);
        const beforeTie = checkpoint((await state(page)).world);
        const tie = await selectAI(page, first.id, rolls);
        assert.equal(tie.record.status, 'rolled-back');
        assert.equal(tie.record.applied, false);
        assert.equal(tie.selection, null);
        assert.match(tie.record.reason, /目标选择不唯一/);
        assert.equal(tie.record.rngCursor, 0);
        assert.deepEqual(checkpoint((await state(page)).world), beforeTie);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('one AI exits non-lethally while the other remains in the open battle and faults roll back', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupMultiBattle(page);
        const [first, second] = creatures;
        await page.evaluate(() => {
            for (const id of [151, 137, 143, 147, 498]) window.__neoPort.debugWorldAddCondition(id);
        });
        const aiConds = [25, 50, 60, 149, 151, 498, 157, 137, 143, 147, 506];
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, asleep: false }),
            [first.id, aiConds]);
        const before = checkpoint((await state(page)).world);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([id, f]) => window.__neoPort.debugCombatTransactionBattleExit(
                id, '90.104', [], { fault: f, targetId: 'player' }), [first.id, fault]);
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.record.rngDraws, 0);
            assert.equal(failed.record.rngCursor, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
        }
        const res = await page.evaluate(([id]) => window.__neoPort.debugCombatTransactionBattleExit(
            id, '90.104', [], { targetId: 'player' }), [first.id]);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const ex = res.exit;
        assert.ok(ex);
        assert.equal(ex.actorId, `ai:${first.id}`);
        assert.equal(ex.targetId, 'player');
        assert.equal(ex.battleClosed, false);
        assert.equal(ex.exitReason, 'actor-condition-500-partial');
        assert.deepEqual(ex.combatantsBefore, ['player', `ai:${first.id}`, `ai:${second.id}`]);
        assert.deepEqual(ex.combatantsAfter, ['player', `ai:${second.id}`]);
        assert.equal(ex.exitActions.length, 1);
        assert.equal(ex.exitActions[0].actorId, `ai:${first.id}`);
        assert.equal(ex.exitActions[0].removed, true);
        assert.equal(ex.exitActions[0].condition376Added, true);
        assert.equal(ex.exitActions[0].removed506, true);
        const w = (await state(page)).world;
        assert.deepEqual(w.battleLastExit, ex);
        assert.ok(w.battle);
        assert.deepEqual(w.battle.combatants.map((a) => a.id), ['player', `ai:${second.id}`]);
        assert.equal(w.battle.pairs.length, 2);
        assert.ok(w.battle.pairs.every((p) => p.us !== `ai:${first.id}` && p.them !== `ai:${first.id}`));
        assert.ok(w.battleEntry);
        const firstAfter = w.creatures.find((c) => c.id === first.id);
        assert.ok(firstAfter);
        assert.ok(firstAfter.conditions.includes(376));
        assert.ok(firstAfter.conditions.includes(500));
        assert.ok(!firstAfter.conditions.includes(506));
        const secondAfter = w.creatures.find((c) => c.id === second.id);
        assert.ok(secondAfter);
        assert.deepEqual(secondAfter.conditions, before.creatures.find((c) => c.id === second.id).conditions);
        const playerCondIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
        assert.ok(playerCondIds.includes(500));
        assert.ok(!playerCondIds.includes(376), 'player 376 is only added when the battle closes');
        const remain = await selectAI(page, second.id, lcgSequence(99));
        assert.equal(remain.record.status, 'committed', remain.record.reason);
        assert.equal(remain.selection.actorId, `ai:${second.id}`);
        assert.equal(remain.selection.targetId, 'player');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('one of two AI dies, drops loot, leaves the battle open and blocks ambiguous death targets', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupMultiBattle(page, { clearGround: true });
        const [first, second] = creatures;
        const ordered = await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 3, ['ai:' + a]: 2, ['ai:' + b]: 1,
        }), [first.id, second.id]);
        assert.equal(ordered, true);
        const firstNow = (await state(page)).world.creatures.find((c) => c.id === first.id);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [first.id, [...firstNow.conditions, 9]]);
        const secondNow = (await state(page)).world.creatures.find((c) => c.id === second.id);
        const secondConds = [...secondNow.conditions];
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [second.id, [...secondConds, 9]]);
        const beforeAmbiguous = checkpoint((await state(page)).world);
        const ambiguous = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), lcgSequence(260));
        assert.equal(ambiguous.record.status, 'refused');
        assert.equal(ambiguous.record.rngDraws, 0);
        assert.equal(ambiguous.settlement, null);
        assert.match(ambiguous.record.reason, /目标不唯一/);
        assert.deepEqual(checkpoint((await state(page)).world), beforeAmbiguous);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [second.id, secondConds]);
        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(260, 240);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) => window.__neoPort.debugCombatTransactionAIDeath(r, { fault: f }),
                [rolls, fault]);
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.settlement, null);
            assert.deepEqual(checkpoint((await state(page)).world), before);
        }
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), rolls);
        assert.equal(res.record.status, 'committed', res.record.reason);
        const s = res.settlement;
        assert.ok(s);
        assert.equal(s.creatureId, first.id);
        assert.equal(s.battleAfter.closed, false);
        assert.deepEqual(s.battleAfter.combatants, ['player', `ai:${second.id}`]);
        assert.equal(s.battleAfter.pairCount, 2);
        assert.equal(s.postCombat.condition376Added, false);
        assert.deepEqual(s.postCombat.removedPostCombat, []);
        assert.ok(s.drops.length > 0, 'corpse/AI items drop into ground or camp');
        const w = (await state(page)).world;
        assert.ok(w.battle);
        assert.deepEqual(w.battle.combatants.map((a) => a.id), ['player', `ai:${second.id}`]);
        assert.equal(w.battle.pairs.length, 2);
        assert.ok(!w.creatures.some((c) => c.id === first.id));
        const secondAfter = w.creatures.find((c) => c.id === second.id);
        assert.ok(secondAfter);
        assert.deepEqual(secondAfter.conditions, secondConds);
        assert.ok(w.battleEntry);
        const playerCondIds = w.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
        assert.ok(!playerCondIds.includes(376), 'player 376 is only added when the last opponent leaves');
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [second.id, [...secondAfter.conditions, 9]]);
        const secondDeath = await page.evaluate((r) => window.__neoPort.debugCombatTransactionAIDeath(r), lcgSequence(261, 240));
        assert.equal(secondDeath.record.status, 'committed', secondDeath.record.reason);
        assert.equal(secondDeath.settlement.creatureId, second.id);
        assert.equal(secondDeath.settlement.battleAfter.closed, true);
        assert.deepEqual(secondDeath.settlement.battleAfter.combatants, []);
        const finalWorld = (await state(page)).world;
        assert.equal(finalWorld.battle, null);
        assert.equal(finalWorld.battleEntry, null);
        assert.equal(finalWorld.creatures.length, 0);
        const finalConds = finalWorld.state.conditions.filter((c) => c.count > 0).map((c) => c.id);
        assert.ok(finalConds.includes(376), 'player 376 added when the last AI dies');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('multi-AI selection exchange faults roll back faction reputation and full world snapshot', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatures } = await setupMultiBattle(page, {
            creatures: [
                { templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] },
                { templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] },
            ],
        });
        const [first, second] = creatures;
        await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetAllLeaders({
            player: 3, ['ai:' + a]: 2, ['ai:' + b]: 1,
        }), [first.id, second.id]);
        const secondRep = (await state(page)).world.creatures.find((c) => c.id === second.id).factionRep;
        const patchedRep = { ...secondRep, 2: 0.75 };
        await page.evaluate(([id, rep]) => window.__neoPort.debugCreaturePatch(id, { factionRep: rep }),
            [second.id, patchedRep]);
        const before = checkpoint((await state(page)).world);
        const rolls = lcgSequence(42);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await selectAI(page, first.id, rolls, { fault });
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.selection, null);
            assert.equal(failed.record.rngCursor, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
        }
        const ok = await selectAI(page, first.id, rolls);
        assert.equal(ok.record.status, 'committed', ok.record.reason);
        assert.equal(ok.selection.sameFactionExchanges.length, 1);
        const w = (await state(page)).world;
        const secondAfter = w.creatures.find((c) => c.id === second.id);
        assert.notDeepEqual(secondAfter.factionRep, patchedRep);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
