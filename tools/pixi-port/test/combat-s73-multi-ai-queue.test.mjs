import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { openWorldSeeded } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

function lcgSequence(seed, length = 500) {
    let s = seed >>> 0;
    return Array.from({ length }, () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    });
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, vitals: w.vitals, state: w.state,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    battleEntry: w.battleEntry, battleLastQueue: w.battleLastQueue,
    battleLastAISelection: w.battleLastAISelection, blocked: w.blocked,
    pendingEncounters: w.pendingEncounters, messages: w.messages,
    unsupported: w.unsupported, playerFactionRep: w.playerFactionRep,
});

const stable = (w) => {
    const cp = checkpoint(w);
    delete cp.battle;
    delete cp.battleEntry;
    delete cp.battleLastQueue;
    return cp;
};

async function openBattlePage(page, seed = 30) {
    await openWorldSeeded(env, page, seed);
    await page.evaluate(() => window.__neoPort.debugWorldAddCondition(25));
    const w = (await state(page)).world;
    return { x: w.player.hex.x, y: w.player.hex.y };
}

async function spawnAI(page, x, y, opts) {
    const c = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
        [opts.templateId ?? 1, x, y]);
    assert.ok(c);
    const patch = { conditions: opts.conditions, faction: opts.faction, asleep: false, leader: opts.leader };
    await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p), [c.id, patch]);
    if (opts.equip) {
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [c.id, lcgSequence(137 + c.id)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
    }
    return c;
}

async function createBattle(page, playerLeader = 5, aiLeader = 4, rolls = [0.2, 0.3, 0.0]) {
    const created = await page.evaluate((r) => window.__neoPort.debugCombatTransactionCreate(r), rolls);
    assert.equal(created.record.status, 'committed', created.record.reason);
    const ok = await page.evaluate(([pl, al]) => window.__neoPort.debugBattleSetLeader(pl, al), [playerLeader, aiLeader]);
    assert.equal(ok, true);
    return created.battle;
}

const addBystander = (page, id, rolls, options) =>
    page.evaluate(([cid, r, o]) => window.__neoPort.debugCombatTransactionBattleAdd(cid, r, o), [id, rolls, options]);
const removeBystander = (page, actor, options) =>
    page.evaluate(([a, o]) => window.__neoPort.debugCombatTransactionBattleRemove(a, o), [actor, options]);
const hostileQueue = (page, rolls, options) =>
    page.evaluate(([r, o]) => window.__neoPort.debugCombatTransactionHostileQueue(r, o), [rolls, options]);
const hostileAudit = (page) => page.evaluate(() => window.__neoPort.debugHostileBattleQueueAudit());

const AI_CONDS = [25, 50, 60, 149, 151, 498, 157];

test('S73-01 bystander joins existing battle through AddCreature/ProcessAddQueue with atomic rollback', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { x, y } = await openBattlePage(page);
        const first = await spawnAI(page, x, y, { faction: 2, conditions: AI_CONDS, leader: 4, equip: true });
        const created = await createBattle(page, 5, 4);
        const second = await spawnAI(page, x, y, { faction: 1, conditions: AI_CONDS, leader: 3 });
        const before = checkpoint((await state(page)).world);
        const beforeSave = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        assert.equal(before.battleLastQueue, null);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await addBystander(page, second.id, [0.2, 0.4], { fault });
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.record.kind, 'battle-queue');
            assert.equal(failed.record.rngDraws, 2);
            assert.equal(failed.record.rngCursor, 0);
            assert.equal(failed.queue, null);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), beforeSave);
        }
        const res = await addBystander(page, second.id, [0.2, 0.4]);
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.kind, 'battle-queue');
        assert.equal(res.record.rngDraws, 2);
        assert.equal(res.record.rngCommitted, 2);
        const q = res.queue;
        assert.ok(q);
        assert.equal(q.kind, 'add');
        assert.equal(q.actorId, `ai:${second.id}`);
        assert.equal(q.creatureId, second.id);
        assert.deepEqual(q.queued, [`ai:${second.id}`]);
        assert.deepEqual(q.queueBefore, []);
        assert.deepEqual(q.queueAfter, []);
        assert.deepEqual(q.combatantsBefore, ['player', `ai:${first.id}`]);
        assert.deepEqual(q.combatantsAfter, ['player', `ai:${first.id}`, `ai:${second.id}`]);
        assert.equal(q.pairsBefore, 2);
        assert.equal(q.pairsAfter, 6);
        assert.equal(q.pairRangesAdded.length, 4);
        assert.equal(q.battleClosed, false);
        assert.equal(q.orderVerifiedBefore, true);
        assert.equal(q.orderVerifiedAfter, true);
        assert.deepEqual(q.factionCountsBefore, { 0: 1, 2: 1 });
        assert.deepEqual(q.factionCountsAfter, { 0: 1, 1: 1, 2: 1 });
        assert.deepEqual(q.rolls, [0.2, 0.4]);
        assert.equal(q.draws, 2);
        const b = (await state(page)).world.battle;
        assert.ok(b);
        assert.deepEqual(b.combatants.map((a) => a.id), ['player', `ai:${first.id}`, `ai:${second.id}`]);
        assert.equal(b.pairs.length, 6);
        assert.deepEqual(b.factionCounts, { 0: 1, 1: 1, 2: 1 });
        assert.deepEqual(b.addQueue, []);
        assert.deepEqual(b.removeQueue, []);
        assert.equal(b.orderVerified, true);
        const tileMin = created.tile.minRange;
        const tileMax = created.tile.maxRange;
        const expected = [
            Math.trunc(tileMin + 0.2 * (tileMax - tileMin)),
            Math.trunc(tileMin + 0.4 * (tileMax - tileMin)),
        ];
        assert.equal(b.pairs.find((p) => p.us === `ai:${second.id}` && p.them === 'player').range, expected[0]);
        assert.equal(b.pairs.find((p) => p.us === 'player' && p.them === `ai:${second.id}`).range, expected[0]);
        assert.equal(b.pairs.find((p) => p.us === `ai:${second.id}` && p.them === `ai:${first.id}`).range, expected[1]);
        assert.equal(b.pairs.find((p) => p.us === `ai:${first.id}` && p.them === `ai:${second.id}`).range, expected[1]);
        for (const id of b.combatants.map((a) => a.id)) {
            for (const other of b.combatants.map((a) => a.id)) {
                if (id === other) continue;
                const p = b.pairs.find((v) => v.us === id && v.them === other);
                const inv = b.pairs.find((v) => v.us === other && v.them === id);
                assert.ok(p && inv, `pair ${id}<->${other}`);
                assert.equal(inv.range, p.range);
                assert.equal(typeof p.usSpotted, 'boolean');
                assert.equal(typeof p.themSpotted, 'boolean');
                assert.equal(inv.usSpotted, p.themSpotted);
                assert.equal(inv.themSpotted, p.usSpotted);
            }
        }
        const joined = b.combatants.find((a) => a.id === `ai:${second.id}`);
        assert.equal(joined.faction, 1);
        assert.equal(joined.leader, 3);
        assert.equal(joined.cover, 0);
        assert.deepEqual(joined.conditions, AI_CONDS);
        const afterStable = stable((await state(page)).world);
        assert.deepEqual({ ...afterStable, battle: before.battle, battleEntry: before.battleEntry },
            { ...stable(before), battle: before.battle, battleEntry: before.battleEntry });
        const wAfter = (await state(page)).world;
        assert.deepEqual(wAfter.battleLastQueue, q);
        const duplicate = await addBystander(page, second.id, [0.9]);
        assert.equal(duplicate.record.status, 'refused');
        assert.equal(duplicate.record.rngDraws, 0);
        assert.match(duplicate.record.reason, /已在战场/);
        assert.deepEqual(checkpoint((await state(page)).world), checkpoint(wAfter));
        const missing = await addBystander(page, 999999, [0.9]);
        assert.equal(missing.record.status, 'refused');
        assert.equal(missing.record.rngDraws, 0);
        assert.match(missing.record.reason, /不存在/);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('S73-02 bystander leaves battle through RemoveCreature/ProcessRemoveQueue and last removal closes battle', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { x, y } = await openBattlePage(page);
        const first = await spawnAI(page, x, y, { faction: 2, conditions: AI_CONDS, leader: 4, equip: true });
        await createBattle(page, 5, 4);
        const second = await spawnAI(page, x, y, { faction: 1, conditions: AI_CONDS, leader: 3 });
        const joined = await addBystander(page, second.id, [0.2, 0.4]);
        assert.equal(joined.record.status, 'committed', joined.record.reason);
        const beforeRefuse = checkpoint((await state(page)).world);
        const refusedPlayer = await removeBystander(page, 'player');
        assert.equal(refusedPlayer.record.status, 'refused');
        assert.equal(refusedPlayer.record.rngDraws, 0);
        assert.match(refusedPlayer.record.reason, /禁止留下无玩家战场/);
        assert.deepEqual(checkpoint((await state(page)).world), beforeRefuse);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await removeBystander(page, second.id, { fault });
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.record.applied, false);
            assert.equal(failed.record.rngDraws, 0);
            assert.equal(failed.record.rngCursor, 0);
            assert.equal(failed.queue, null);
            assert.deepEqual(checkpoint((await state(page)).world), beforeRefuse);
        }
        const res = await removeBystander(page, second.id);
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.kind, 'battle-queue');
        assert.equal(res.record.rngDraws, 0);
        const q = res.queue;
        assert.ok(q);
        assert.equal(q.kind, 'remove');
        assert.equal(q.actorId, `ai:${second.id}`);
        assert.deepEqual(q.queued, [`ai:${second.id}`]);
        assert.deepEqual(q.queueBefore, []);
        assert.deepEqual(q.queueAfter, []);
        assert.deepEqual(q.combatantsBefore, ['player', `ai:${first.id}`, `ai:${second.id}`]);
        assert.deepEqual(q.combatantsAfter, ['player', `ai:${first.id}`]);
        assert.deepEqual(q.closedRemaining, []);
        assert.equal(q.pairsBefore, 6);
        assert.equal(q.pairsAfter, 2);
        assert.equal(q.pairsRemoved.length, 4);
        assert.deepEqual(q.factionCountsBefore, { 0: 1, 1: 1, 2: 1 });
        assert.deepEqual(q.factionCountsAfter, { 0: 1, 2: 1 });
        assert.equal(q.battleClosed, false);
        let w = (await state(page)).world;
        assert.ok(w.battle);
        assert.deepEqual(w.battle.combatants.map((a) => a.id), ['player', `ai:${first.id}`]);
        assert.equal(w.battle.pairs.length, 2);
        assert.equal(w.battle.pairs.some((p) => p.us === `ai:${second.id}` || p.them === `ai:${second.id}`), false);
        assert.deepEqual(w.battleLastQueue, q);
        const secondAfter = w.creatures.find((c) => c.id === second.id);
        assert.ok(secondAfter, 'removed bystander stays on the map tile');
        assert.deepEqual(secondAfter.conditions, AI_CONDS, 'queue removal does not add 376/500');
        assert.deepEqual([secondAfter.col, secondAfter.row], [x, y]);
        const firstAfter = w.creatures.find((c) => c.id === first.id);
        assert.deepEqual(firstAfter.conditions, AI_CONDS);
        const missing = await removeBystander(page, 999999);
        assert.equal(missing.record.status, 'refused');
        assert.equal(missing.record.rngDraws, 0);
        assert.match(missing.record.reason, /不在当前战场/);
        assert.deepEqual(checkpoint((await state(page)).world), checkpoint(w));
        const beforeClose = checkpoint(w);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await removeBystander(page, first.id, { fault });
            assert.equal(failed.record.status, 'rolled-back', `${fault}: ${failed.record.reason}`);
            assert.equal(failed.queue, null);
            assert.deepEqual(checkpoint((await state(page)).world), beforeClose);
        }
        const closed = await removeBystander(page, first.id);
        assert.equal(closed.record.status, 'committed', closed.record.reason);
        assert.equal(closed.record.rngDraws, 0);
        const cq = closed.queue;
        assert.ok(cq);
        assert.equal(cq.kind, 'remove');
        assert.equal(cq.battleClosed, true);
        assert.deepEqual(cq.combatantsAfter, []);
        assert.deepEqual(cq.closedRemaining, ['player']);
        assert.equal(cq.pairsAfter, 0);
        assert.deepEqual(cq.factionCountsAfter, {});
        w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.deepEqual(w.battleLastQueue, cq);
        assert.deepEqual(w.state.activeConditionIds.includes(376), false, 'CloseBattle does not add 376');
        assert.deepEqual(w.state.activeConditionIds.includes(500), false, 'CloseBattle does not add 500');
        assert.ok(w.creatures.find((c) => c.id === first.id), 'last AI remains on map after queue close');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('S73-03 same-faction ally is excluded from ranges, AI selection and direct attacks', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { x, y } = await openBattlePage(page);
        const first = await spawnAI(page, x, y, { faction: 1, conditions: AI_CONDS, leader: 2, equip: true });
        await createBattle(page, 3, 2);
        const second = await spawnAI(page, x, y, { faction: 1, conditions: AI_CONDS, leader: 1 });
        const joined = await addBystander(page, second.id, [0.2, 0.4]);
        assert.equal(joined.record.status, 'committed', joined.record.reason);
        assert.equal(await page.evaluate(([a, b]) => window.__neoPort.debugBattleSetPairRange('player', a, 3)
            && window.__neoPort.debugBattleSetPairRange('player', b, 15)
            && window.__neoPort.debugBattleSetPairRange(a, b, 20), [first.id, second.id]), true);
        const firstRanges = await page.evaluate((id) => window.__neoPort.debugBattleOptionRanges(id), first.id);
        assert.equal(firstRanges.opposingCount, 1, 'same-faction ally is not an opposing pair');
        assert.equal(firstRanges.shortestRange, 3);
        assert.equal(firstRanges.longestRange, 3, 'ally pair range 20 is excluded');
        const secondRanges = await page.evaluate((id) => window.__neoPort.debugBattleOptionRanges(id), second.id);
        assert.equal(secondRanges.opposingCount, 1);
        assert.equal(secondRanges.shortestRange, 15);
        assert.equal(secondRanges.longestRange, 15);
        const playerRanges = await page.evaluate(() => window.__neoPort.debugBattleOptionRanges('player'));
        assert.equal(playerRanges.opposingCount, 2);
        assert.equal(playerRanges.shortestRange, 3);
        assert.equal(playerRanges.longestRange, 15);
        const sel = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAISelection(id, r),
            [first.id, lcgSequence(42)]);
        assert.equal(sel.record.status, 'committed', sel.record.reason);
        assert.equal(sel.selection.actorId, `ai:${first.id}`);
        assert.equal(sel.selection.targetId, 'player');
        assert.equal(sel.selection.sameFactionExchanges.length, 1);
        assert.equal(sel.selection.sameFactionExchanges[0].opponentId, `ai:${second.id}`);
        assert.equal(sel.selection.targets.find((t) => t.opponentId === `ai:${second.id}`).sameFaction, true);
        assert.equal(sel.selection.targets.find((t) => t.opponentId === `ai:${second.id}`).selected, false);
        assert.equal(sel.selection.targets.find((t) => t.opponentId === 'player').selected, true);
        assert.equal(sel.selection.pairRange, 3);
        const beforeAiAttack = checkpoint((await state(page)).world);
        const sameAiAttack = await page.evaluate(([id, target, r]) =>
            window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r, { targetId: target }),
        [first.id, `ai:${second.id}`, lcgSequence(7)]);
        assert.equal(sameAiAttack.record.status, 'refused');
        assert.equal(sameAiAttack.record.rngDraws, 0);
        assert.match(sameAiAttack.record.reason, /同阵营目标/);
        assert.deepEqual(checkpoint((await state(page)).world), beforeAiAttack);
        const diffAiAttack = await page.evaluate(([id, target, r]) =>
            window.__neoPort.debugCombatTransactionAIAttack(id, '90.33', r, { targetId: target }),
        [first.id, 'player', lcgSequence(7)]);
        assert.equal(diffAiAttack.record.status === 'refused' || diffAiAttack.record.status === 'committed', true);
        assert.equal(diffAiAttack.record.status === 'committed' && diffAiAttack.record.rngDraws === 0, false,
            'different-faction AI attack still uses the real attack path');
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
    {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const { x, y } = await openBattlePage(page);
            const same = await spawnAI(page, x, y, { faction: 0, conditions: AI_CONDS, leader: 2, equip: true });
            await createBattle(page, 3, 2);
            const before = checkpoint((await state(page)).world);
            const res = await page.evaluate(([id, r]) =>
                window.__neoPort.debugCombatTransactionPlayerAttack('player', '90.33', r,
                    { targetId: `ai:${id}`, skipAvailabilityCheck: true }),
            [same.id, lcgSequence(5)]);
            assert.equal(res.record.status, 'refused');
            assert.equal(res.record.rngDraws, 0);
            assert.match(res.record.reason, /同阵营目标/);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.deepEqual(pageErrors, []);
        } finally { await context.close(); }
    }
});

test('S73-04 hostile AI-vs-AI queue follows DM.UpdateCreatures faction/500 rules and blocks safely', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w0 = await openWorldSeeded(env, page, 30);
        const tile = w0.ring1.find((t) => t.passable && !t.barterTile);
        assert.ok(tile);
        const a = await spawnAI(page, tile.col, tile.row, { faction: 1, conditions: AI_CONDS, leader: 2 });
        const b = await spawnAI(page, tile.col, tile.row, { faction: 2, conditions: AI_CONDS, leader: 5 });
        const audit = await hostileAudit(page);
        assert.equal(audit.count, 1);
        assert.equal(audit.entries.length, 1);
        const entry = audit.entries[0];
        assert.deepEqual({ x: entry.tile.x, y: entry.tile.y }, { x: tile.col, y: tile.row });
        assert.deepEqual(entry.combatants, [`ai:${b.id}`, `ai:${a.id}`], 'Battle.SortLeaders descending');
        assert.deepEqual(entry.factions, [1, 2]);
        assert.deepEqual(entry.activeFactions, [1, 2]);
        assert.match(entry.reason, /敌对队列/);
        const before = checkpoint((await state(page)).world);
        const beforeSave = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        const blocked = await hostileQueue(page, [0.2, 0.3]);
        assert.equal(blocked.record.status, 'refused');
        assert.equal(blocked.record.kind, 'battle-hostile-queue');
        assert.equal(blocked.record.rngDraws, 0);
        assert.equal(blocked.record.rngCursor, 0);
        assert.match(blocked.record.reason, /敌对队列/);
        assert.match(blocked.record.reason, /尚未完成真实结算/);
        assert.equal(blocked.audit.count, 1);
        assert.deepEqual(blocked.audit.entries, audit.entries);
        assert.deepEqual(checkpoint((await state(page)).world), before);
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), beforeSave);
        const fault = await hostileQueue(page, [0.2], { fault: 'validate-fail' });
        assert.equal(fault.record.status, 'refused');
        assert.deepEqual(checkpoint((await state(page)).world), before);
        const aConds = (await state(page)).world.creatures.find((c) => c.id === a.id).conditions;
        const bConds = (await state(page)).world.creatures.find((c) => c.id === b.id).conditions;
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, faction: 1 }),
            [b.id, bConds]);
        assert.equal((await hostileAudit(page)).count, 0, 'same-faction tile is not hostile');
        const sameBefore = checkpoint((await state(page)).world);
        const sameTx = await hostileQueue(page, [0.2]);
        assert.equal(sameTx.record.status, 'read-only');
        assert.equal(sameTx.record.applied, false);
        assert.equal(sameTx.record.rngDraws, 0);
        assert.equal(sameTx.audit.count, 0);
        assert.deepEqual(checkpoint((await state(page)).world), sameBefore);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds, faction: 2 }),
            [b.id, bConds]);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [a.id, [...aConds, 500]]);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [b.id, [...bConds, 500]]);
        assert.equal((await hostileAudit(page)).count, 0, 'both condition 500: no hostile queue');
        const both500Before = checkpoint((await state(page)).world);
        const both500Tx = await hostileQueue(page);
        assert.equal(both500Tx.record.status, 'read-only');
        assert.equal(both500Tx.audit.count, 0);
        assert.deepEqual(checkpoint((await state(page)).world), both500Before);
        await page.evaluate(([id, conds]) => window.__neoPort.debugCreaturePatch(id, { conditions: conds }),
            [b.id, bConds]);
        const one500 = await hostileAudit(page);
        assert.equal(one500.count, 1, 'AS3 UpdateCreatures queues when the other occupant lacks condition 500');
        assert.deepEqual(one500.entries[0].activeFactions, [2]);
        const one500Before = checkpoint((await state(page)).world);
        const one500Tx = await hostileQueue(page);
        assert.equal(one500Tx.record.status, 'refused');
        assert.equal(one500Tx.audit.count, 1);
        assert.deepEqual(checkpoint((await state(page)).world), one500Before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('S73-05 join/remove/hostile rollback preserves full world, messages, RNG and save across retries', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { x, y } = await openBattlePage(page);
        const first = await spawnAI(page, x, y, { faction: 2, conditions: AI_CONDS, leader: 4, equip: true });
        await createBattle(page, 5, 4);
        const second = await spawnAI(page, x, y, { faction: 1, conditions: AI_CONDS, leader: 3 });
        const before = checkpoint((await state(page)).world);
        const beforeSave = await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw());
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await addBystander(page, second.id, [0.2, 0.4], { fault });
            assert.equal(failed.record.status, 'rolled-back', failed.record.reason);
            assert.equal(failed.record.rngDraws, 2);
            assert.equal(failed.record.rngCursor, 0);
            assert.deepEqual(checkpoint((await state(page)).world), before);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), beforeSave);
        }
        const joined = await addBystander(page, second.id, [0.2, 0.4]);
        assert.equal(joined.record.status, 'committed', joined.record.reason);
        const afterJoin = checkpoint((await state(page)).world);
        for (const fault of ['apply-throw', 'validate-fail']) {
            const failed = await removeBystander(page, second.id, { fault });
            assert.equal(failed.record.status, 'rolled-back', failed.record.reason);
            assert.equal(failed.record.rngDraws, 0);
            assert.deepEqual(checkpoint((await state(page)).world), afterJoin);
            assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), beforeSave);
        }
        const removed = await removeBystander(page, second.id);
        assert.equal(removed.record.status, 'committed', removed.record.reason);
        const afterRemove = (await state(page)).world;
        assert.deepEqual(afterRemove.battle.combatants.map((a) => a.id), ['player', `ai:${first.id}`]);
        assert.deepEqual(afterRemove.battle.pairs.map((p) => [p.us, p.them, p.range]).sort(),
            before.battle.pairs.map((p) => [p.us, p.them, p.range]).sort(),
            'remove restores the original two-combatant pair set');
        assert.equal(afterRemove.battleLastQueue.kind, 'remove');
        assert.equal(afterRemove.battleLastQueue.actorId, `ai:${second.id}`);
        const stableAfter = stable(afterRemove);
        const stableBefore = stable(before);
        assert.deepEqual({ ...stableAfter, battle: null, battleEntry: null },
            { ...stableBefore, battle: null, battleEntry: null });
        assert.equal(await page.evaluate(() => window.__neoPort.debugReadSaveGameRaw()), beforeSave);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
