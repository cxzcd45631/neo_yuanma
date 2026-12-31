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

const core = (w) => ({ date: w.date, turns: w.turns, player: w.player, vitals: w.vitals,
    inventory: w.inventory, wounds: w.wounds, creatures: w.creatures, battle: w.battle,
    blocked: w.blocked, battleEntry: w.battleEntry, pendingEncounters: w.pendingEncounters });

test('more than two co-located AI opponents refuse battle creation without drawing RNG or mutating state', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const w = await openWorld(page);
        const { x, y } = w.player.hex;
        const first = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        const second = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        const third = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        assert.ok(first && second && third);
        const before = core((await state(page)).world);
        assert.equal(await page.evaluate(() => window.__neoPort.debugCreateBattleAtCurrentHex([0.2, 0.3, 0.4, 0.5])), null);
        const tx = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.4, 0.5]));
        assert.equal(tx.record.status, 'refused');
        assert.match(tx.record.reason, /超过两个真实 AI/);
        assert.equal(tx.record.rngDraws, 0);
        assert.equal(tx.record.rngCursor, 0);
        assert.equal(tx.record.stateUnchanged, true);
        assert.equal(tx.battle, null);
        assert.deepEqual(core((await state(page)).world), before);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});

test('BattleActor mirrors Creature combat stats, bookkeeping fields and natural player leader', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        let w = await openWorld(page);
        await page.evaluate(() => window.__neoPort.debugWorldAddCondition(50));
        const { x, y } = w.player.hex;
        const creature = await page.evaluate(([col, row]) => window.__neoPort.debugCreatureSpawn(1, col, row, []), [x, y]);
        await page.evaluate((id) => window.__neoPort.debugCreaturePatch(id, {
            conditions: [25, 50], detectionLevel: 0.35,
        }), creature.id);
        w = (await state(page)).world;
        const tx = await page.evaluate(() => window.__neoPort.debugCombatTransactionCreate([0.2, 0.3, 0.4]));
        assert.equal(tx.record.status, 'committed');
        const battle = tx.battle;
        assert.ok(battle);
        const player = battle.combatants.find((a) => a.id === 'player');
        const ai = battle.combatants.find((a) => a.id === `ai:${creature.id}`);
        assert.ok(player && ai);
        assert.equal(battle.orderVerified, true, 'natural player and AI leaders initialize battle order');
        assert.equal(player.leader, w.playerLeader);
        assert.equal(ai.leader, w.creatures.find((c) => c.id === creature.id).leader);
        assert.deepEqual(battle.combatants.map((a) => a.id).sort(), ['player', `ai:${creature.id}`].sort());
        const ps = w.player.stats;
        assert.equal(player.visibility, ps.m_fVisibility);
        assert.equal(player.light, ps.m_fLightLevel);
        assert.equal(player.minLight, ps.fMinLightLevel);
        assert.ok(Math.abs(player.detection - (ps.m_fBaseDetectionLevel + 0.25)) < 1e-12);
        assert.ok(Math.abs(player.defense - 0.2) < 1e-12, 'condition 50 defense +0.2');
        assert.equal(player.sleepAwareness, ps.m_fSleepAwareness);
        assert.ok(Math.abs(player.morale - 0.3) < 1e-12, 'host morale from condition 50');
        assert.ok(Math.abs(player.attDmgMult - 1) < 1e-12, 'condition 50 AttDmgMult +0.5');
        assert.equal(player.defDmgMult, 1);
        assert.equal(player.fatigueModifier, ps.m_fFatigueModifier);
        assert.equal(player.movesPerTurn, w.player.ap.total);
        assert.equal(player.movesLeft, w.player.ap.left);
        assert.equal(player.cover, 0);
        assert.equal(player.order, 0.5);
        assert.equal(player.alive, true);
        assert.equal(player.exitBattle, 0);
        assert.equal(player.moveId, null);
        assert.equal(player.targetId, null);
        assert.equal(player.moveLastId, null);
        assert.equal(player.targetLastId, null);
        assert.equal(player.modeId, w.player.attackMode.id);
        assert.equal(player.modeRange, w.player.attackMode.range);
        assert.equal(ai.visibility, 1);
        assert.equal(ai.light, 0.8);
        assert.equal(ai.minLight, 0.5);
        assert.ok(Math.abs(ai.detection - (0.5 + 0.35)) < 1e-12);
        assert.ok(Math.abs(ai.defense - 0.2) < 1e-12);
        assert.equal(ai.sleepAwareness, 0.1);
        assert.ok(Math.abs(ai.morale - 0.3) < 1e-12);
        assert.ok(Math.abs(ai.attDmgMult - 1) < 1e-12);
        assert.equal(ai.defDmgMult, 1);
        assert.equal(ai.fatigueModifier, 1);
        assert.equal(ai.movesPerTurn, 3);
        assert.equal(ai.movesLeft, 3);
        assert.equal(ai.cover, 0);
        assert.equal(ai.order, 0.5);
        assert.equal(ai.alive, true);
        assert.equal(ai.exitBattle, 0);
        assert.equal(ai.moveId, null);
        assert.equal(ai.targetId, null);
        assert.equal(ai.modeId, null);
        assert.equal(ai.equipped, false);
        assert.equal(battle.roundsResolved, 0);
        assert.equal(battle.hoursPerTurn, 0.01);
        assert.equal(battle.settlement, 'blocked-unresolved-equipment');
        for (const actor of battle.combatants) {
            for (const key of ['visibility', 'light', 'minLight', 'detection', 'defense', 'sleepAwareness',
                'morale', 'attDmgMult', 'defDmgMult', 'fatigueModifier', 'movesPerTurn', 'movesLeft',
                'cover', 'order', 'exitBattle']) assert.equal(Number.isFinite(actor[key]), true, `${actor.id}.${key}`);
        }
        assert.equal(await page.evaluate(() => window.__neoPort.debugBattleSetLeader(null, null)), false);
        const cleared = (await state(page)).world.battle;
        assert.equal(cleared.orderVerified, false);
        assert.equal(cleared.combatants.find((a) => a.id === 'player').leader, null);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
