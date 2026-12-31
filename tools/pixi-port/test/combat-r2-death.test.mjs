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
    await page.evaluate(() => {
        window.__origRandom = Math.random;
        window.__q = [0.5, 0.5, 0.5, 0.5, 0.5, 0.05, 0.9017619001679122];
        Math.random = () => window.__q.shift() ?? 0.99;
    });
    for (const expected of [12, 2117, 2115, 'world']) {
        s = await state(page); b = s.encounter.button;
        await click(b.x + b.width / 2, b.y + b.height / 2);
        if (expected === 'world') await waitPhase(page, 'world');
        else await page.waitForFunction((id) => window.__neoPort.getState().encounter?.encounterId === id, expected);
        if (expected === 12) await page.evaluate(() => { Math.random = window.__origRandom; });
        if (expected === 2115) {
            await page.evaluate((sd) => {
                let v = sd >>> 0;
                Math.random = () => { v = (Math.imul(v, 1664525) + 1013904223) >>> 0; return v / 4294967296; };
            }, 2026);
        }
    }
    return (await state(page)).world;
}

function lcgSequence(trial, length = 400) {
    let seed = (trial * 7919 + 1) >>> 0;
    return Array.from({ length }, () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    });
}

async function setupBattle(page, opts = {}) {
    let w = await openWorld(page);
    await page.evaluate((ids) => {
        for (const id of [25, ...ids]) window.__neoPort.debugWorldAddCondition(id);
    }, opts.playerConditions ?? []);
    w = (await state(page)).world;
    const { x, y } = w.player.hex;
    const defs = opts.creatures ?? [{ templateId: 1, faction: 1, conditions: [25, 50, 60, 149, 151, 498, 157] }];
    const creatures = [];
    for (const d of defs) {
        const c = await page.evaluate(([t, col, row]) => window.__neoPort.debugCreatureSpawn(t, col, row, []),
            [d.templateId, x, y]);
        assert.ok(c);
        await page.evaluate(([id, p]) => window.__neoPort.debugCreaturePatch(id, p),
            [c.id, { conditions: d.conditions, faction: d.faction, asleep: false }]);
        const eq = await page.evaluate(([id, r]) => window.__neoPort.debugCombatTransactionAIEquipment(id, r),
            [c.id, lcgSequence(137 + c.id)]);
        assert.equal(eq.record.status, 'committed', eq.record.reason);
        creatures.push(c);
    }
    const createRolls = opts.createRolls ?? (defs.length === 1 ? [0.2, 0.3, 0.0] : [0.2, 0.3, 0.4, 0.5, 0.6]);
    const created = await page.evaluate((r) => window.__neoPort.debugCombatTransactionCreate(r), createRolls);
    assert.equal(created.record.status, 'committed', created.record.reason);
    if (opts.range != null && creatures.length === 1) {
        assert.equal(await page.evaluate(([id, r]) => window.__neoPort.debugBattleSetRange(id, r),
            [creatures[0].id, opts.range]), true);
    }
    if (opts.leaders) {
        const map = { player: opts.leaders[0] };
        creatures.forEach((c, i) => { map[`ai:${c.id}`] = opts.leaders[i + 1] ?? 0.1; });
        assert.equal(await page.evaluate((m) => window.__neoPort.debugBattleSetAllLeaders(m), map), true);
    }
    return { creatures, created, world: (await state(page)).world };
}

const woundPatch = { cut: 0.9, blunt: 0, bleed: 0.9, infection: 0, pain: 0.1, staunched: false };
const responseRolls = () => Array(500).fill(0.9);

async function seedSave(page) {
    await page.evaluate(() => {
        localStorage.setItem('nsSGv1', JSON.stringify({ objSG: { m_fHours: 3.25, m_bAlive: true, m_strCharname: 'tester' } }));
        localStorage.setItem('otherSave', JSON.stringify({ keep: true }));
    });
}

const checkpoint = (w) => ({
    date: w.date, turns: w.turns, player: w.player, state: w.state, inventory: w.inventory,
    wounds: w.wounds, creatures: w.creatures, battle: w.battle, battleEntry: w.battleEntry,
    blocked: w.blocked, pendingEncounters: w.pendingEncounters, messages: w.messages,
    battleRoundLog: w.battleRoundLog, battleLastResponse: w.battleLastResponse,
    battleLastPlayerDeath: w.battleLastPlayerDeath, battleLastAIDeath: w.battleLastAIDeath,
    combatEncounterQueue: w.combatEncounterQueue,
});

const responseSummary = (res) => ({
    status: res.record.status,
    kind: res.record.kind,
    applied: res.record.applied,
    response: res.response ? {
        playerDied: res.response.playerDied,
        aiDied: res.response.aiDied,
        battleClosed: res.response.battleClosed,
        encounter: res.response.encounter,
        appendedEncounterId: res.response.appendedEncounterId,
        encounterApplied: res.response.encounterApplied,
        endDmTurn: res.response.endDmTurn,
        playerDeath: res.response.endDmTurn?.playerDeath ?? null,
        aiDeath: res.response.endDmTurn?.aiDeath ?? null,
    } : null,
});

const deathOutcome = async (page) => {
    const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
    return {
        aftermath: aftermath && {
            alive: aftermath.alive, deathReason: aftermath.deathReason,
            gameStats: aftermath.gameStats, gameOver: aftermath.gameOver,
            battlePresent: aftermath.battlePresent, battleEntry: aftermath.battleEntry,
            blocked: aftermath.blocked, creatures: aftermath.creatures,
            conditions: aftermath.conditions, date: aftermath.date, turns: aftermath.turns,
            movesLeft: aftermath.movesLeft, inventory: aftermath.inventory,
            wounds: aftermath.wounds, battleLastPlayerDeath: aftermath.battleLastPlayerDeath,
        },
        gameOverState: await page.evaluate(() => window.__neoPort.debugGameOverState()),
        save: await page.evaluate(() => localStorage.getItem('nsSGv1')),
        otherSave: await page.evaluate(() => localStorage.getItem('otherSave')),
    };
};

async function setupPlayerDeath(page) {
    await setupBattle(page, { range: 1, playerConditions: [143], leaders: [0.9, 0.5] });
    await page.evaluate((p) => window.__neoPort.debugSetWoundFieldsForTest(103, p), woundPatch);
    await page.evaluate(() => window.__neoPort.debugSetVitalsForTest({ blood: 0.100001 }));
    const w = (await state(page)).world;
    assert.equal(w.state.gameOver, null, 'player alive before confirm');
    assert.equal(await page.evaluate(() => window.__neoPort.debugGameOverState()), null);
    assert.equal(w.battleLastPlayerDeath, null);
    assert.ok(w.battle);
    assert.equal(w.vitals.blood, 0.100001);
    assert.equal(w.wounds.find((x) => x.id === 103).cut, 0.9);
    return w;
}

async function setupAiDeath(page) {
    const { creatures } = await setupBattle(page, { range: 1, playerConditions: [143], leaders: [0.9, 0.5] });
    const id = creatures[0].id;
    const wt = await page.evaluate(([cid, r]) => window.__neoPort.debugCombatTransactionAIWound(cid, r),
        [id, Array(40).fill(0.5)]);
    assert.equal(wt.record.status, 'committed', wt.record.reason);
    let w = (await state(page)).world;
    const ai = w.creatures.find((c) => c.id === id);
    const wounds = JSON.parse(JSON.stringify(ai.wounds));
    Object.assign(wounds.slots[0], woundPatch, { healed: false });
    await page.evaluate(([cid, p]) => window.__neoPort.debugCreaturePatch(cid, p),
        [id, { vitals: { blood: 0.0001 }, wounds }]);
    w = (await state(page)).world;
    const updated = w.creatures.find((c) => c.id === id);
    assert.equal(w.state.gameOver, null, 'player alive before confirm');
    assert.equal(await page.evaluate(() => window.__neoPort.debugGameOverState()), null);
    assert.equal(updated.vitals.blood, 0.0001);
    assert.equal(updated.wounds.slots[0].cut, 0.9);
    assert.equal(updated.wounds.slots[0].bleed, 0.9);
    assert.equal(updated.wounds.slots[0].healed, false);
    assert.equal(w.battleLastAIDeath, null);
    assert.ok(w.battle);
    return { w, creatureId: id };
}

test('R2-04: player turn-end bleed death commits through full response, faults roll back world/save, retry equals direct', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        await setupPlayerDeath(page);
        await seedSave(page);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const before = checkpoint((await state(page)).world);
        for (const fault of ['save-delete-fail', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) =>
                window.__neoPort.debugCombatTransactionResponse('90.107', r, { fault: f }),
            [responseRolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.response, null, fault);
            if (fault === 'save-delete-fail') assert.match(failed.record.reason, /删除存档失败/);
            else assert.match(failed.record.reason, /校验失败/);
            assert.deepEqual(checkpoint((await state(page)).world), before,
                `${fault} restores player, battle, date, turns, wounds and messages`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore,
                `${fault} keeps original save bytes`);
            assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
            assert.equal(await page.evaluate(() => window.__neoPort.debugGameOverState()), null);
        }
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionResponse('90.107', r), responseRolls());
        assert.equal(res.record.kind, 'battle-response');
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.applied, true);
        const resp = res.response;
        assert.equal(resp.playerDied, true);
        assert.equal(resp.battleClosed, true);
        assert.equal(resp.endDmTurn.hours, 0.01);
        assert.equal(resp.endDmTurn.dateBefore.hour, before.date.hour);
        assert.equal(resp.endDmTurn.dateAfter.hour, before.date.hour + 0.01);
        assert.equal(resp.endDmTurn.turnsBefore, 0);
        assert.equal(resp.endDmTurn.turnsAfter, 1);
        assert.equal(resp.endDmTurn.roundsBefore, 0);
        assert.equal(resp.endDmTurn.roundsAfter, null);
        assert.deepEqual(resp.encounter, { id: 236, type: 2, name: '战斗' });
        assert.equal(resp.appendedEncounterId, 236);
        assert.equal(resp.encounterApplied, null);
        const playerDeath = resp.endDmTurn.playerDeath;
        assert.ok(playerDeath, 'response carries the player death settlement');
        assert.equal(playerDeath.deathState.alive, false);
        assert.match(playerDeath.deathState.deathReason, /死于失血/);
        const steps = playerDeath.steps.map((s) => s.step);
        assert.equal(steps.filter((s) => s === 'end-game').length, 1, 'EndGame runs once');
        assert.equal(steps.filter((s) => s === 'log-stats').length, 1, 'stats/log run once');
        assert.equal(steps.filter((s) => s === 'delete-save').length, 1, 'save cleanup runs once');
        assert.equal(steps.filter((s) => s === 'game-over').length, 1, 'GameOver screen runs once');
        assert.equal(steps.filter((s) => s === 'remove-battle').length, 1, 'battle closes once');
        const outcome = await deathOutcome(page);
        assert.equal(outcome.aftermath.alive, false);
        assert.match(outcome.aftermath.deathReason, /死于失血/);
        assert.equal(outcome.aftermath.battlePresent, false);
        assert.equal(outcome.aftermath.battleEntry, null);
        assert.equal(outcome.aftermath.turns, 1);
        assert.equal(outcome.aftermath.date.hour, before.date.hour + 0.01);
        assert.equal(outcome.aftermath.battleLastPlayerDeath.deathState.alive, false);
        assert.ok(outcome.aftermath.gameStats);
        assert.ok(outcome.gameOverState && outcome.gameOverState.active === true);
        assert.equal(outcome.gameOverState.playerAlive, false);
        assert.equal(outcome.gameOverState.battleClosed, true);
        assert.equal(outcome.gameOverState.save.deleted, true);
        assert.ok(outcome.gameOverState.state.stats.causeOfDeath.startsWith(outcome.aftermath.deathReason));
        assert.equal(outcome.gameOverState.state.stats.causeOfDeath.split(outcome.aftermath.deathReason).length - 1, 1,
            'death reason is recorded once');
        assert.equal(outcome.save, null, 'player death removes the save slot once');
        assert.equal(outcome.otherSave, JSON.stringify({ keep: true }));
        assert.deepEqual(pageErrors, []);

        // Direct success from an identical fresh fixture must match the retry outcome.
        const direct = await newPage(env);
        try {
            await setupPlayerDeath(direct.page);
            await seedSave(direct.page);
            const directRes = await direct.page.evaluate((r) =>
                window.__neoPort.debugCombatTransactionResponse('90.107', r), responseRolls());
            assert.equal(directRes.record.status, 'committed', directRes.record.reason);
            assert.deepEqual(responseSummary(directRes), responseSummary(res),
                'retry result equals direct success');
            assert.deepEqual(await deathOutcome(direct.page), outcome,
                'retry world/GameOver/save bytes equal direct success');
            assert.deepEqual(direct.pageErrors, []);
        } finally { await direct.context.close(); }
    } finally { await context.close(); }
});

test('R2-04: AI turn-end bleed death commits through full response once, drop fault rolls back, retry equals direct', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const { creatureId } = await setupAiDeath(page);
        await seedSave(page);
        const saveBefore = await page.evaluate(() => localStorage.getItem('nsSGv1'));
        const before = checkpoint((await state(page)).world);
        for (const fault of ['drop-fail', 'validate-fail']) {
            const failed = await page.evaluate(([r, f]) =>
                window.__neoPort.debugCombatTransactionResponse('90.107', r, { fault: f }),
            [responseRolls(), fault]);
            assert.equal(failed.record.status, 'rolled-back', fault);
            assert.equal(failed.record.applied, false, fault);
            assert.equal(failed.record.stateUnchanged, true, fault);
            assert.equal(failed.response, null, fault);
            if (fault === 'drop-fail') assert.match(failed.record.reason, /掉落失败/);
            else assert.match(failed.record.reason, /校验失败/);
            assert.deepEqual(checkpoint((await state(page)).world), before,
                `${fault} restores AI, battle, date, turns, drops and messages`);
            assert.equal(await page.evaluate(() => localStorage.getItem('nsSGv1')), saveBefore,
                `${fault} keeps save bytes`);
            assert.equal(await page.evaluate(() => localStorage.getItem('otherSave')), JSON.stringify({ keep: true }));
        }
        const res = await page.evaluate((r) => window.__neoPort.debugCombatTransactionResponse('90.107', r), responseRolls());
        assert.equal(res.record.kind, 'battle-response');
        assert.equal(res.record.status, 'committed', res.record.reason);
        assert.equal(res.record.applied, true);
        const resp = res.response;
        assert.equal(resp.playerDied, undefined);
        assert.equal(resp.battleClosed, true);
        assert.equal(resp.endDmTurn.hours, 0.01);
        assert.equal(resp.endDmTurn.turnsBefore, 0);
        assert.equal(resp.endDmTurn.turnsAfter, 1);
        assert.equal(resp.endDmTurn.roundsBefore, 0);
        assert.equal(resp.endDmTurn.roundsAfter, null);
        assert.deepEqual(resp.encounter, { id: 236, type: 2, name: '战斗' });
        assert.equal(resp.appendedEncounterId, 236);
        assert.equal(resp.encounterApplied, null);
        const death = resp.endDmTurn.aiDeath;
        assert.ok(death, 'response carries the AI death settlement');
        assert.equal(death.creatureId, creatureId);
        assert.equal(death.steps.filter((s) => s.step === 'remove-ai').length, 1, 'AI removed once');
        assert.equal(death.steps.filter((s) => s.step === 'drop-items').length, 1, 'drops settled once');
        assert.equal(death.steps.filter((s) => s.step === 'cleanup-battle').length, 1, 'battle closed once');
        const dropUids = death.drops.map((d) => d.uid);
        assert.ok(dropUids.length > 0);
        assert.equal(new Set(dropUids).size, dropUids.length, 'drop UIDs unique');
        const w = (await state(page)).world;
        assert.equal(w.battle, null);
        assert.equal(w.battleEntry, null);
        assert.equal(w.blocked, null);
        assert.equal(w.creatures.some((c) => c.id === creatureId), false);
        assert.equal(w.turns, 1);
        assert.equal(w.date.hour, before.date.hour + 0.01);
        assert.equal(w.battleRoundLog.length, before.battleRoundLog.length + 1);
        assert.deepEqual(w.battleLastResponse, resp);
        assert.deepEqual(w.battleLastAIDeath, death);
        const groundKey = `${w.player.hex.x},${w.player.hex.y}`;
        const groundUids = (w.inventory.ground[groundKey]?.items ?? []).map((i) => i.uid);
        for (const uid of dropUids) {
            assert.equal(w.inventory.items.filter((i) => i.uid === uid).length, 1, `drop ${uid} exists once`);
            assert.equal(groundUids.filter((u) => u === uid).length, 1, `drop ${uid} on ground once`);
        }
        assert.deepEqual(pageErrors, []);

        // Direct success from an identical fresh fixture must match the retry outcome.
        const direct = await newPage(env);
        try {
            await setupAiDeath(direct.page);
            await seedSave(direct.page);
            const directRes = await direct.page.evaluate((r) =>
                window.__neoPort.debugCombatTransactionResponse('90.107', r), responseRolls());
            assert.equal(directRes.record.status, 'committed', directRes.record.reason);
            assert.deepEqual(responseSummary(directRes), responseSummary(res),
                'retry result equals direct success');
            assert.deepEqual(checkpoint((await state(direct.page)).world), checkpoint(w),
                'retry world/drops/inventory equal direct success');
            assert.deepEqual(direct.pageErrors, []);
        } finally { await direct.context.close(); }
    } finally { await context.close(); }
});
