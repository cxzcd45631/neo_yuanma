import { createParityEngine } from './engine-harness.mjs';

export const PRIORITY = ['90.33', '90.36', '90.34', '90.70', '90.50'];
export const MAX_ROUNDS = 60;
export const SWEEP_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 42, 2026];

const hoursOf = (d) => d.year * 372 * 24 + d.month * 31 * 24 + d.day * 24 + d.hour;
const clone = (v) => v == null ? null : JSON.parse(JSON.stringify(v));

export function verifyRealDeathNode(ctx) {
    const { world, engine } = ctx;
    const ok = engine.alive === false && engine.gameOver?.active === true &&
        world.battle === null && world.battleEntry === null && world.blocked === null &&
        !!world.battleLastPlayerDeath;
    return { ok, aftermath: realDeathAftermath(ctx) };
}

export function realDeathAftermath(ctx) {
    const { world, engine } = ctx;
    const conditions = [...engine.conditions.entries()].filter(([, n]) => n > 0)
        .map(([id]) => id).sort((a, b) => a - b);
    return {
        alive: engine.alive,
        deathReason: engine.deathReason,
        gameOver: clone(engine.gameOver),
        gameOverActive: engine.gameOver?.active === true,
        gameOverKeys: engine.gameOver ? Object.keys(engine.gameOver) : null,
        turns: world?.turns ?? null,
        movesLeft: world?.movesLeft ?? null,
        battlePresent: world ? world.battle !== null : null,
        battleEntry: clone(world?.battleEntry ?? null),
        blocked: clone(world?.blocked ?? null),
        conditions,
        date: { ...engine.date },
        battleLastPlayerDeath: !!world?.battleLastPlayerDeath,
        battleLastQueue: !!world?.battleLastQueue,
        hostileBattleQueueAudit: !!world?.hostileBattleQueueAudit,
        pendingWorldEncounter: clone(world?.pendingWorldEncounter ?? null),
        pendingEncounters: world ? [...world.pendingEncounters] : [],
        combatEncounterQueue: world ? [...world.combatEncounterQueue] : [],
        remainingTriggerCount: world ? world.remainingTriggers.length : null,
    };
}

function roundDamage(ctx, creatureId) {
    const { world, engine } = ctx;
    const resp = world.battleLastResponse;
    const actions = resp?.exchange?.actions ?? [];
    const playerAttack = actions.find((a) => a.kind === 'battle-attack');
    const aiAttack = actions.find((a) => a.kind === 'battle-ai-attack');
    const ai = world.ai.creatures.find((c) => c.id === creatureId);
    const compactWound = (wound) => wound ? {
        slotId: wound.slotId, cut: wound.cut, blunt: wound.blunt, bleed: wound.bleed,
    } : null;
    const wounds = engine.woundsSnapshot();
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
        playerBlood: engine.vitals.blood,
        playerWoundSlots: wounds.filter((x) => x.cut > 0 || x.blunt > 0 || x.bleed > 0)
            .map((x) => [x.id, x.cut, x.blunt, x.bleed]),
    };
}

export async function enterDefaultBattleNode(seed, pageIndex = 1, options = {}) {
    const ctx = await createParityEngine({
        seed, fileLabel: options.fileLabel ?? 'combat-r3-default-seed-sweep.test.mjs', pageIndex, freshRealm: options.freshRealm ?? true,
    });
    const { world, mods } = ctx;
    const cur = world.currentHex;
    const ring = mods.worldCore.getHexRing(world.grid, { x: cur.col, y: cur.row }, 1);
    const tile = ring.find((t) => t && t.type.passable && !t.barterTile);
    if (!tile) throw Error(`seed ${seed}: no passable ring1 tile`);
    const queue = [];
    const creature = world.ai.spawn(1, tile, () => queue.shift() ?? 0.5);
    if (!creature) throw Error(`seed ${seed}: spawn template 1 failed`);
    const move = world.movePlayer(tile, Math.random);
    if (move.result !== 'moved' || world.blocked?.kind !== 'combat' || !world.battle) {
        throw Error(`seed ${seed}: battle entry failed ${JSON.stringify(move)} blocked=${JSON.stringify(world.blocked)}`);
    }
    return { ctx, tile, creature, move };
}

export async function runSeedNode(seed, pageIndex = 1, options = {}) {
    const entered = await enterDefaultBattleNode(seed, pageIndex, options);
    const { ctx, creature } = entered;
    const { world, engine } = ctx;
    const creatureId = creature.id;
    const rounds = [];
    let end = null;
    let failure = null;
    let death = null;
    let completed = 0;
    for (let round = 1; round <= MAX_ROUNDS; round++) {
        if (engine.gameOver?.active) {
            const verified = verifyRealDeathNode(ctx);
            if (!verified.ok) {
                failure = { at: `round ${round} start`, reason: 'world null without verified real death' };
                end = 'world-null';
                break;
            }
            end = 'gameover';
            death = verified.aftermath;
            break;
        }
        if (!world.battle) {
            const legalVictory = !!world.battleLastAIDeath &&
                !world.ai.creatures.some((c) => c.id === creatureId) && engine.alive === true;
            const legalRetreat = !!world.battleLastMovement?.exitBattle?.battleClosed && engine.alive === true;
            if (legalVictory) end = 'victory';
            else if (legalRetreat) end = 'retreat';
            else {
                failure = { at: `round ${round} start`, reason: 'battle closed without victory/retreat settlement' };
                end = 'battle-closed-unexpected';
            }
            break;
        }
        const enabled = world.battleOptions(creatureId)
            .filter((o) => o.status === 'available' && ctx.mods.battleRuntime.isSupportedPlayerMove(o.move.id))
            .map((o) => o.move.id);
        const ordered = [...PRIORITY.filter((id) => enabled.includes(id)),
            ...enabled.filter((id) => !PRIORITY.includes(id))];
        if (ordered.length === 0) {
            failure = { at: `round ${round}`, reason: 'no operable move button in battle panel' };
            end = 'no-enabled';
            break;
        }
        const beforeRound = {
            turns: world.turns, date: { ...engine.date }, rounds: world.battle.roundsResolved,
            roundLogLen: world.battleRoundLog.length, sleepDebt: world.sleepDebt,
            conditions: [...engine.summary().activeConditionIds],
            inventory: JSON.stringify(engine.inventorySnapshot().items),
            wounds: JSON.stringify(engine.woundsSnapshot()),
            prevSeq: world.combatTransactions.at(-1)?.sequence ?? 0,
        };
        const attempts = [];
        let committed = null;
        let after = null;
        for (const id of ordered) {
            const result = world.confirmBattleResponse(id);
            const tx = result.record;
            if (!tx) {
                attempts.push({ id, status: 'no-transaction', reason: null });
                failure = { at: `round ${round} action ${id}`, reason: 'confirm produced no transaction record' };
                end = 'no-transaction';
                break;
            }
            if (!(tx.sequence > beforeRound.prevSeq)) {
                attempts.push({ id, status: tx.status, reason: tx.reason, sequence: tx.sequence, stale: true });
                failure = { at: `round ${round} action ${id}`, reason: `confirm reused transaction sequence ${tx.sequence} <= ${beforeRound.prevSeq}` };
                end = 'stale-transaction';
                break;
            }
            if (engine.gameOver?.active) {
                const verified = verifyRealDeathNode(ctx);
                if (!verified.ok) {
                    attempts.push({ id, status: 'world-null-unverified', reason: 'phase gameover without real death evidence' });
                    failure = { at: `round ${round} action ${id}`, reason: 'gameover switch without verified real death' };
                    end = 'gameover-unverified';
                    break;
                }
                attempts.push({ id, status: 'gameover', reason: 'verified real player death and GameOver switch' });
                end = 'gameover';
                death = verified.aftermath;
                committed = 'gameover';
                break;
            }
            attempts.push({ id, status: tx.status, reason: tx.reason, sequence: tx.sequence,
                rngDraws: tx.rngDraws, rngCommitted: tx.rngCommitted });
            if (tx.status === 'committed') {
                committed = id;
                after = ctx;
                break;
            }
        }
        if (failure || end === 'gameover') break;
        if (!committed) {
            failure = { at: `round ${round}`, reason: 'all legal actions rolled back/refused', attempts };
            end = 'all-rollback';
            break;
        }
        if (world.turns !== beforeRound.turns + 1) {
            failure = { at: `round ${round}`, reason: `turn did not advance once: ${beforeRound.turns} -> ${world.turns}`, attempts };
            end = 'turn-not-advanced';
            break;
        }
        if (!(hoursOf(engine.date) > hoursOf(beforeRound.date))) {
            failure = { at: `round ${round}`, reason: 'date did not advance', attempts };
            end = 'time-not-advanced';
            break;
        }
        if (world.battleRoundLog.length !== beforeRound.roundLogLen + 1) {
            failure = { at: `round ${round}`, reason: `round log did not append once: ${beforeRound.roundLogLen} -> ${world.battleRoundLog.length}`, attempts };
            end = 'log-not-appended';
            break;
        }
        if (world.battle) {
            if (world.battle.roundsResolved !== beforeRound.rounds + 1) {
                failure = { at: `round ${round}`, reason: `battle.roundsResolved did not advance once: ${beforeRound.rounds} -> ${world.battle.roundsResolved}`, attempts };
                end = 'round-not-advanced';
                break;
            }
        } else {
            const legalVictory = !!world.battleLastAIDeath &&
                !world.ai.creatures.some((c) => c.id === creatureId) && engine.alive === true;
            const legalRetreat = !!world.battleLastMovement?.exitBattle?.battleClosed && engine.alive === true;
            if (!legalVictory && !legalRetreat) {
                failure = { at: `round ${round}`, reason: 'battle closed after committed action without legal victory/retreat evidence', attempts };
                end = 'battle-closed-unexpected';
                break;
            }
            if (world.battleRoundLog.at(-1).battleClosed !== true) {
                failure = { at: `round ${round}`, reason: 'closed battle round log missing battleClosed=true', attempts };
                end = 'log-not-closed';
                break;
            }
        }
        const resourceChanged = world.sleepDebt !== beforeRound.sleepDebt ||
            JSON.stringify(engine.summary().activeConditionIds) !== JSON.stringify(beforeRound.conditions) ||
            JSON.stringify(engine.woundsSnapshot()) !== beforeRound.wounds ||
            JSON.stringify(engine.inventorySnapshot().items) !== beforeRound.inventory;
        if (!resourceChanged) {
            failure = { at: `round ${round}`, reason: 'committed round changed no fatigue/wound/condition/inventory resource', attempts };
            end = 'no-resource-change';
            break;
        }
        const resp = world.battleLastResponse;
        const exchange = resp?.exchange;
        const aiSel = exchange?.aiSelection;
        const ai = world.ai.creatures.find((c) => c.id === creatureId);
        rounds.push({
            round, available: enabled, attempts, move: committed,
            aiMove: exchange?.aiMoveId ?? null, aiOrder: exchange?.aiOrder ?? null,
            aiGroup: aiSel?.group ?? null,
            skipped: exchange?.skipped?.map((s) => ({ actorId: s.actorId, moveId: s.moveId, noAction: !!s.noAction, reason: s.reason })) ?? [],
            firstActorId: exchange?.firstActorId ?? null, secondActorId: exchange?.secondActorId ?? null,
            actions: (exchange?.actions ?? []).map((a) => [a.actorId, a.moveId, a.kind, a.status]),
            range: world.battle?.pairs.find((p) => p.us === 'player')?.range ?? null,
            turns: world.turns, roundsResolved: world.battle?.roundsResolved ?? null,
            battleClosed: world.battle === null,
            playerConditions: [...engine.summary().activeConditionIds],
            aiConditions: ai ? [...ai.conditions] : [],
            damage: roundDamage(ctx, creatureId),
        });
        completed++;
        if (!world.battle) {
            const legalVictory = !!world.battleLastAIDeath &&
                !world.ai.creatures.some((c) => c.id === creatureId) && engine.alive === true;
            end = legalVictory ? 'victory' : 'retreat';
            break;
        }
    }
    if (!end && !failure) {
        failure = { at: `cap ${MAX_ROUNDS}`, reason: `reached MAX_ROUNDS=${MAX_ROUNDS} without a legal terminal state` };
        end = 'cap';
    }
    let final;
    if (!engine.gameOver?.active) {
        const cur = world.currentHex;
        final = {
            turns: world.turns, battle: !!world.battle, hex: { x: cur.col, y: cur.row },
            conditions: [...engine.summary().activeConditionIds],
            creatures: world.ai.creatures.map((c) => [c.id, c.col, c.row, c.conditions]),
            messagesTail: world.messages.slice(-3),
        };
    } else {
        final = { phase: 'gameover', aftermath: death };
    }
    return { seed, end, completed, rounds, failure, death, final };
}
