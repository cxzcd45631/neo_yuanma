import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, newPage, state } from './helpers.mjs';
import { enterDefaultBattle, clickBattlePanelButton } from './r3-helpers.mjs';

let env;
before(async () => { env = await launch(); });
after(async () => { await env.close(); });

const PRIORITY = ['90.33', '90.36', '90.34', '90.70', '90.50'];
const MAX_ROUNDS = 60;
const hoursOf = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;

async function verifyRealDeath(page) {
    const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
    const ok = !!aftermath && aftermath.alive === false && aftermath.gameOver?.active === true &&
        aftermath.battlePresent === false && aftermath.battleEntry === null && aftermath.blocked === null &&
        !!aftermath.battleLastPlayerDeath;
    return { ok, aftermath };
}

async function sceneSummary(page, st) {
    if (st?.world) {
        const w = st.world;
        return {
            phase: st.phase, turns: w.turns, date: w.date, hex: w.player.hex,
            battle: w.battle ? { ids: w.battle.combatants.map((a) => a.id), rounds: w.battle.roundsResolved,
                pairs: w.battle.pairs.map((p) => [p.us, p.them, p.range]) } : null,
            panelOpen: w.battlePanel.open,
            enabled: w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:')).map((b) => b.key.slice(5)),
            blocked: w.blocked, conditions: w.state.activeConditionIds,
            creatures: w.creatures.map((c) => [c.id, c.col, c.row, c.conditions]),
            lastTransaction: w.battleDebug.lastTransaction,
            lastAttempt: w.battleLastAttempt,
            messages: w.messages.slice(-8),
            unsupported: w.unsupported.slice(-8),
        };
    }
    const aftermath = await page.evaluate(() => window.__neoPort.debugGameOverAftermath());
    return { phase: st?.phase ?? null, aftermath };
}

function roundDamage(w, creatureId) {
    const resp = w.battleLastResponse;
    const actions = resp?.exchange?.actions ?? [];
    const playerAttack = actions.find((a) => a.kind === 'battle-attack');
    const aiAttack = actions.find((a) => a.kind === 'battle-ai-attack');
    const ai = w.creatures.find((c) => c.id === creatureId);
    const compactWound = (wound) => wound ? {
        slotId: wound.slotId, cut: wound.cut, blunt: wound.blunt, bleed: wound.bleed,
    } : null;
    return {
        playerAttack: playerAttack ? {
            moveId: playerAttack.moveId, success: playerAttack.exchange?.success ?? null,
            wound: compactWound(playerAttack.exchange?.attack?.wound),
            attackerConditions: playerAttack.exchange?.attackerConditionsApplied?.map((c) => [c.id, c.added]) ?? [],
        } : null,
        aiAttack: aiAttack ? {
            moveId: aiAttack.moveId, success: aiAttack.aiAttack?.success ?? null,
            branch: aiAttack.aiAttack?.branch ?? null,
            wound: compactWound(aiAttack.aiAttack?.attack?.wound),
            attacks: aiAttack.aiAttack?.attacks?.map((a) => compactWound(a.wound)) ?? null,
            usConditions: aiAttack.aiAttack?.usConditionsApplied?.map((c) => [c.id, c.added, c.removed]) ?? [],
            themConditions: aiAttack.aiAttack?.themConditionsApplied?.map((c) => [c.id, c.added, c.removed]) ?? [],
        } : null,
        aiDeath: actions.some((a) => a.aiDeath),
        playerDeath: actions.some((a) => a.playerDeath),
        aiWounds: ai?.wounds?.slots?.filter((s) => s.cut > 0 || s.blunt > 0 || s.bleed > 0)
            .map((s) => [s.slotId, s.cut, s.blunt, s.bleed]) ?? [],
        aiBlood: ai?.vitals?.blood ?? null,
        playerBlood: w.vitals.blood,
        playerWoundSlots: w.wounds.filter((x) => x.cut > 0 || x.blunt > 0 || x.bleed > 0)
            .map((x) => [x.id, x.cut, x.blunt, x.bleed]),
    };
}

async function runSeed(page, seed) {
    const info = await enterDefaultBattle(env, page, seed);
    const creatureId = info.creature.id;
    const rounds = [];
    let end = null;
    let failure = null;
    let death = null;
    let completed = 0;
    for (let round = 1; round <= MAX_ROUNDS; round++) {
        let st = await state(page);
        if (!st.world) {
            if (st.phase === 'gameover') {
                const verified = await verifyRealDeath(page);
                if (!verified.ok) {
                    failure = { at: `round ${round} start`, reason: 'world null without verified real death', scene: await sceneSummary(page, st) };
                    end = 'world-null';
                    break;
                }
                end = 'gameover';
                death = verified.aftermath;
                break;
            }
            failure = { at: `round ${round} start`, reason: `unexpected world null in phase ${st.phase}`, scene: await sceneSummary(page, st) };
            end = 'world-null';
            break;
        }
        let w = st.world;
        if (!w.battle) {
            const legalVictory = !!w.battleLastAIDeath && !w.creatures.some((c) => c.id === creatureId) && w.state.alive === true;
            const legalRetreat = !!w.battleLastMovement?.exitBattle?.battleClosed && w.state.alive === true;
            if (legalVictory) end = 'victory';
            else if (legalRetreat) end = 'retreat';
            else {
                failure = { at: `round ${round} start`, reason: 'battle closed without victory/retreat settlement', scene: await sceneSummary(page, st) };
                end = 'battle-closed-unexpected';
            }
            break;
        }
        if (!w.battlePanel.open) {
            const eb = w.buttons.encounter;
            if (!eb || !eb.visible) {
                failure = { at: `round ${round} start`, reason: 'battle panel unreachable: encounter button missing/hidden', scene: await sceneSummary(page, st) };
                end = 'no-panel';
                break;
            }
            await page.mouse.click(eb.x + eb.width / 2, eb.y + eb.height / 2);
            st = await state(page);
            w = st.world;
            if (!w || !w.battlePanel.open) {
                failure = { at: `round ${round} start`, reason: 'battle panel did not open after clicking encounter', scene: await sceneSummary(page, st) };
                end = 'panel-blocked';
                break;
            }
        }
        const enabled = w.battlePanel.buttons.filter((b) => b.enabled && b.key.startsWith('move:'))
            .map((b) => b.key.slice(5));
        const ordered = [...PRIORITY.filter((id) => enabled.includes(id)),
            ...enabled.filter((id) => !PRIORITY.includes(id))];
        if (ordered.length === 0) {
            failure = { at: `round ${round}`, reason: 'no operable move button in battle panel', scene: await sceneSummary(page, st) };
            end = 'no-enabled';
            break;
        }
        const beforeRound = {
            turns: w.turns, date: { ...w.date }, rounds: w.battle.roundsResolved,
            roundLogLen: w.battleRoundLog.length, sleepDebt: w.player.sleepDebt,
            conditions: [...w.state.activeConditionIds], inventory: JSON.stringify(w.inventory.items),
            wounds: JSON.stringify(w.wounds),
            prevSeq: w.battleDebug.lastTransaction?.sequence ?? 0,
        };
        const attempts = [];
        let committed = null;
        let after = null;
        for (const id of ordered) {
            await clickBattlePanelButton(page, `move:${id}`);
            await clickBattlePanelButton(page, 'confirm');
            try {
                await page.waitForFunction((prev) => {
                    const st = window.__neoPort.getState();
                    if (!st.world) return true;
                    return st.phase === 'gameover' ||
                        (st.world.battleDebug.lastTransaction?.sequence ?? 0) > prev;
                }, beforeRound.prevSeq, { timeout: 2000 });
            } catch (error) {
                const stTimedOut = await state(page);
                failure = { at: `round ${round} action ${id}`, reason: 'confirm produced no transaction advance within 2000ms',
                    scene: await sceneSummary(page, stTimedOut) };
                attempts.push({ id, status: 'no-response', reason: failure.reason });
                end = 'no-response';
                break;
            }
            const st2 = await state(page);
            if (!st2.world) {
                if (st2.phase === 'gameover') {
                    const verified = await verifyRealDeath(page);
                    if (!verified.ok) {
                        attempts.push({ id, status: 'world-null-unverified', reason: 'phase gameover without real death evidence' });
                        failure = { at: `round ${round} action ${id}`, reason: 'gameover switch without verified real death', scene: await sceneSummary(page, st2) };
                        end = 'gameover-unverified';
                        break;
                    }
                    attempts.push({ id, status: 'gameover', reason: 'verified real player death and GameOver switch' });
                    end = 'gameover';
                    death = verified.aftermath;
                    committed = 'gameover';
                    break;
                }
                attempts.push({ id, status: 'world-null', phase: st2.phase });
                failure = { at: `round ${round} action ${id}`, reason: `unexpected world null phase ${st2.phase}`, scene: await sceneSummary(page, st2) };
                end = 'world-null';
                break;
            }
            const tx = st2.world.battleDebug.lastTransaction;
            if (!tx) {
                attempts.push({ id, status: 'no-transaction', reason: null });
                failure = { at: `round ${round} action ${id}`, reason: 'confirm produced no transaction record', scene: await sceneSummary(page, st2) };
                end = 'no-transaction';
                break;
            }
            if (!(tx.sequence > beforeRound.prevSeq)) {
                attempts.push({ id, status: tx.status, reason: tx.reason, sequence: tx.sequence, stale: true });
                failure = { at: `round ${round} action ${id}`, reason: `confirm reused transaction sequence ${tx.sequence} <= ${beforeRound.prevSeq}`, scene: await sceneSummary(page, st2) };
                end = 'stale-transaction';
                break;
            }
            attempts.push({ id, status: tx.status, reason: tx.reason, sequence: tx.sequence,
                rngDraws: tx.rngDraws, rngCommitted: tx.rngCommitted });
            if (tx.status === 'committed') {
                committed = id;
                after = st2;
                break;
            }
        }
        if (failure || end === 'gameover') break;
        if (!committed) {
            failure = { at: `round ${round}`, reason: 'all legal actions rolled back/refused', scene: await sceneSummary(page, await state(page)), attempts };
            end = 'all-rollback';
            break;
        }
        const w2 = after.world;
        if (w2.turns !== beforeRound.turns + 1) {
            failure = { at: `round ${round}`, reason: `turn did not advance once: ${beforeRound.turns} -> ${w2.turns}`, scene: await sceneSummary(page, after), attempts };
            end = 'turn-not-advanced';
            break;
        }
        if (!(hoursOf(w2.date) > hoursOf(beforeRound.date))) {
            failure = { at: `round ${round}`, reason: 'date did not advance', scene: await sceneSummary(page, after), attempts };
            end = 'time-not-advanced';
            break;
        }
        if (w2.battleRoundLog.length !== beforeRound.roundLogLen + 1) {
            failure = { at: `round ${round}`, reason: `round log did not append once: ${beforeRound.roundLogLen} -> ${w2.battleRoundLog.length}`, scene: await sceneSummary(page, after), attempts };
            end = 'log-not-appended';
            break;
        }
        if (w2.battle) {
            if (w2.battle.roundsResolved !== beforeRound.rounds + 1) {
                failure = { at: `round ${round}`, reason: `battle.roundsResolved did not advance once: ${beforeRound.rounds} -> ${w2.battle.roundsResolved}`, scene: await sceneSummary(page, after), attempts };
                end = 'round-not-advanced';
                break;
            }
        } else {
            const legalVictory = !!w2.battleLastAIDeath && !w2.creatures.some((c) => c.id === creatureId) && w2.state.alive === true;
            const legalRetreat = !!w2.battleLastMovement?.exitBattle?.battleClosed && w2.state.alive === true;
            if (!legalVictory && !legalRetreat) {
                failure = { at: `round ${round}`, reason: 'battle closed after committed action without legal victory/retreat evidence', scene: await sceneSummary(page, after), attempts };
                end = 'battle-closed-unexpected';
                break;
            }
            if (w2.battleRoundLog.at(-1).battleClosed !== true) {
                failure = { at: `round ${round}`, reason: 'closed battle round log missing battleClosed=true', scene: await sceneSummary(page, after), attempts };
                end = 'log-not-closed';
                break;
            }
        }
        const resourceChanged = w2.player.sleepDebt !== beforeRound.sleepDebt ||
            JSON.stringify(w2.state.activeConditionIds) !== JSON.stringify(beforeRound.conditions) ||
            JSON.stringify(w2.wounds) !== beforeRound.wounds ||
            JSON.stringify(w2.inventory.items) !== beforeRound.inventory;
        if (!resourceChanged) {
            failure = { at: `round ${round}`, reason: 'committed round changed no fatigue/wound/condition/inventory resource', scene: await sceneSummary(page, after), attempts };
            end = 'no-resource-change';
            break;
        }
        const resp = w2.battleLastResponse;
        const exchange = resp?.exchange;
        const aiSel = exchange?.aiSelection;
        const ai = w2.creatures.find((c) => c.id === creatureId);
        rounds.push({
            round, available: enabled, attempts, move: committed,
            aiMove: exchange?.aiMoveId ?? null, aiOrder: exchange?.aiOrder ?? null,
            aiGroup: aiSel?.group ?? null,
            skipped: exchange?.skipped?.map((s) => ({ actorId: s.actorId, moveId: s.moveId, noAction: !!s.noAction, reason: s.reason })) ?? [],
            firstActorId: exchange?.firstActorId ?? null, secondActorId: exchange?.secondActorId ?? null,
            actions: (exchange?.actions ?? []).map((a) => [a.actorId, a.moveId, a.kind, a.status]),
            range: w2.battle?.pairs.find((p) => p.us === 'player')?.range ?? null,
            turns: w2.turns, roundsResolved: w2.battle?.roundsResolved ?? null,
            battleClosed: w2.battle === null,
            playerConditions: [...w2.state.activeConditionIds],
            aiConditions: ai ? [...ai.conditions] : [],
            damage: roundDamage(w2, creatureId),
        });
        completed++;
        if (!w2.battle) {
            const legalVictory = !!w2.battleLastAIDeath && !w2.creatures.some((c) => c.id === creatureId) && w2.state.alive === true;
            end = legalVictory ? 'victory' : 'retreat';
            break;
        }
    }
    if (!end && !failure) {
        failure = { at: `cap ${MAX_ROUNDS}`, reason: `reached MAX_ROUNDS=${MAX_ROUNDS} without a legal terminal state`, scene: await sceneSummary(page, await state(page)) };
        end = 'cap';
    }
    const stFinal = await state(page);
    const result = {
        seed, end, completed, rounds, failure, death,
        final: stFinal.world ? {
            turns: stFinal.world.turns, battle: !!stFinal.world.battle, hex: stFinal.world.player.hex,
            conditions: stFinal.world.state.activeConditionIds,
            creatures: stFinal.world.creatures.map((c) => [c.id, c.col, c.row, c.conditions]),
            messagesTail: stFinal.world.messages.slice(-3),
        } : { phase: stFinal.phase, aftermath: death },
    };
    console.log('SEED_TABLE', JSON.stringify(result));
    return result;
}

test('R4-05 default seed sweep 1,2,3,4,5,6,7,8,42,2026 requires legal terminals and preserves failures', async () => {
    const results = [];
    const failures = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 42, 2026]) {
        const { page, context, pageErrors } = await newPage(env);
        try {
            const result = await runSeed(page, seed);
            results.push(result);
            if (result.failure) failures.push({ seed, failure: result.failure, attempts: result.rounds.at(-1)?.attempts ?? null, pageErrors });
            else if (!['gameover', 'victory', 'retreat'].includes(result.end))
                failures.push({ seed, failure: { reason: `unexpected terminal ${result.end}`, final: result.final }, pageErrors });
            if (result.end === 'gameover' && !(result.death?.alive === false && result.death?.gameOver?.active === true)) {
                failures.push({ seed, failure: { reason: 'gameover terminal missing verified death aftermath', final: result.final }, pageErrors });
            }
            if (pageErrors.length > 0) failures.push({ seed, failure: { reason: 'page errors', pageErrors } });
        } catch (error) {
            const st = await state(page).catch(() => null);
            failures.push({ seed, failure: { reason: `test threw: ${error instanceof Error ? error.message : String(error)}`,
                scene: await sceneSummary(page, st).catch(() => null) }, pageErrors });
        } finally { await context.close(); }
    }
    if (failures.length > 0) {
        assert.fail(`R4-05 seed failures (${failures.length}): ${JSON.stringify(failures, null, 2)}`);
    }
    assert.equal(results.length, 10);
    assert.ok(results.every((r) => ['gameover', 'victory', 'retreat'].includes(r.end)),
        'all ten seeds reach a verified legal terminal state');
    assert.ok(results.every((r) => r.completed > 0 && r.rounds.length === r.completed),
        'every seed records real committed rounds');
    assert.ok(results.some((r) => r.rounds.some((x) => x.damage.playerAttack?.success === true)),
        'at least one seed lands a real player attack');
    assert.ok(results.some((r) => r.rounds.some((x) => x.damage.aiAttack?.success === true)),
        'at least one seed lands a real AI attack');
    assert.ok(results.some((r) => r.rounds.some((x) => x.actions.some(([, , kind]) => kind === 'battle-attack'))),
        'real player attack actions are recorded');
    assert.ok(results.some((r) => r.rounds.some((x) => x.actions.some(([, , kind]) => kind === 'battle-ai-attack'))),
        'real AI attack actions are recorded');
});

test('R4-05 independent real panel death scenario verifies GameOver aftermath', async () => {
    const { page, context, pageErrors } = await newPage(env);
    try {
        const result = await runSeed(page, 8);
        assert.equal(result.failure, null, JSON.stringify(result.failure));
        assert.equal(result.end, 'gameover');
        assert.equal(result.death.alive, false);
        assert.equal(result.death.gameOver.active, true);
        assert.equal(result.death.battlePresent, false);
        assert.equal(result.death.battleEntry, null);
        assert.equal(result.death.blocked, null);
        assert.ok(result.death.battleLastPlayerDeath);
        assert.ok(result.rounds.length > 0);
        assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
});
