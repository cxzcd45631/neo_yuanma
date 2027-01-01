import type { GameData } from './game-data';
import type { HexTile } from './world-core';

// Battle.as / CombatPair.as model only: constructing a pair is not an attack or a turn.
// The caller must supply real co-located occupants, never substitute a mock opponent.
export type BattleActor = {
    id: string; creatureId: number | null; templateId: number;
    faction: number; leader: number | null; conditions: number[]; asleep: boolean;
    modeId: number | null; modeType: number | null; modeRange: number | null;
    chargesLeft: number | null; equipped: boolean; modeItemUid: number | null;
    // Optional resolved attack-mode metadata (stage 19 equipment / stage 20 selection).
    modeMorale?: number; modeChargeProfiles?: number | null; moraleHidden?: number;
    // Creature combat fields mirrored from Creature.as for CombatPair/BattleMove:
    visibility: number; light: number; minLight: number; detection: number;
    defense: number; sleepAwareness: number; morale: number;
    attDmgMult: number; defDmgMult: number; fatigueModifier: number;
    movesPerTurn: number; movesLeft: number;
    // Natural equipment state mirrored for battle entry/panel parity:
    // player carried weight, wound-slot armor totals and AI private inventory weight.
    encumberance?: number | null;
    armorCut?: number;
    armorBlunt?: number;
    armorResolution?: 'known' | 'unresolved';
    // Battle bookkeeping fields mirrored from Creature/Battle.
    cover: number; order: number; alive: boolean; exitBattle: number;
    moveId: string | null; targetId: string | null;
    moveLastId: string | null; targetLastId: string | null;
};
export type BattlePair = { us: string; them: string; range: number; usSpotted: boolean | null; themSpotted: boolean | null };
export type BattleState = {
    tile: { x: number; y: number; code: number; minRange: number; maxRange: number };
    cover: number; ground: number; combatants: BattleActor[]; orderVerified: boolean;
    pairs: BattlePair[]; hoursPerTurn: 0.01; roundsResolved: number;
    settlement: 'blocked-unresolved-equipment';
    // Battle.as vAddCreatures/vRemoveCreatures/m_dictFactions parity. Optional so
    // older read-only fixtures that construct a BattleState by hand stay valid.
    addQueue?: string[];
    removeQueue?: string[];
    factionCounts?: Record<number, number>;
};
export type BattleMoveDef = {
    id: string; name: string; success: string; fail: string; popUp: string;
    chanceType: [number, number, number];
    usPre: number[]; themPre: number[]; seeThem: number; seeUs: number;
    allOutOfRange: boolean; inAttackRange: boolean; minCharges: number;
    minRange: number; maxRange: number; attackModeType: number; hexTypes: number[];
    chance: number; priority: number; detect: number; order: number; fatigue: number;
    groups: ('approach' | 'fallBack' | 'offense' | 'retreat' | 'position' | 'passive')[];
    consequences: Record<string, [number, number, number][]>;
};
const numeric = (s: string | undefined, fallback = 0) => s === '' || s == null ? fallback : Number(s);
const list = (s: string | undefined): number[] => (s ?? '').split(',').filter(Boolean).map(Number);
const nested = (s: string | undefined): [number, number, number][] =>
    [...(s ?? '').matchAll(/\[([^\]]+)\]/g)].map((m) => m[1].split(',').map(Number) as [number, number, number]);
export function parseBattleMoves(rows: Record<string, string>[]): BattleMoveDef[] {
    return rows.filter((r) => r.strID).map((r) => ({
        id: r.strID, name: r.strName ?? '', success: r.strSuccess ?? '', fail: r.strFail ?? '', popUp: r.strPopUp ?? '',
        chanceType: (list(r.vChanceType).length === 3 ? list(r.vChanceType) : [0, 0, 0]) as [number, number, number],
        usPre: list(r.vUsPreConditions), themPre: list(r.vThemPreConditions),
        seeThem: numeric(r.nSeeThem, 2), seeUs: numeric(r.nSeeUs, 2),
        allOutOfRange: r.bAllOutOfRange === '1', inAttackRange: r.bInAttackRange === '1',
        minCharges: numeric(r.nMinCharges), minRange: numeric(r.nMinRange, -1),
        maxRange: numeric(r.nMaxRange, -1), attackModeType: numeric(r.nAttackModeType, -1),
        hexTypes: list(r.vHexTypes), chance: numeric(r.fChance, 1),
        priority: numeric(r.fPriority), detect: numeric(r.fDetect, 1), order: numeric(r.fOrder, 0.5), fatigue: numeric(r.fFatigue),
        groups: ([['approach', 'bApproach'], ['fallBack', 'bFallBack'], ['offense', 'bOffense'],
            ['retreat', 'bRetreat'], ['position', 'bPosition'], ['passive', 'bPassive']] as const)
            .filter(([, field]) => r[field] === '1').map(([group]) => group),
        consequences: Object.fromEntries(['vUsConditions', 'vThemConditions', 'vPairConditions',
            'vUsFailConditions', 'vThemFailConditions', 'vPairFailConditions'].map((key) => [key, nested(r[key])])),
    }));
}
export function makeBattle(tile: HexTile, actors: BattleActor[], precip: boolean, rng: () => number,
    canSee: (us: BattleActor, them: BattleActor) => boolean | null): BattleState {
    if (typeof rng !== 'function') throw Error('battle RNG is required');
    const finiteActorFields = ['visibility', 'light', 'minLight', 'detection', 'defense', 'sleepAwareness',
        'morale', 'attDmgMult', 'defDmgMult', 'fatigueModifier', 'movesPerTurn', 'movesLeft', 'cover', 'order',
        'exitBattle'] as const;
    if (actors.length < 2 || !actors.every((a) => !!a.id) || new Set(actors.map((a) => a.id)).size !== actors.length ||
        !actors.every((a) => finiteActorFields.every((field) => Number.isFinite(a[field]))) ||
        !Number.isFinite(tile.type.minRange) || !Number.isFinite(tile.type.maxRange) ||
        tile.type.minRange < 0 || tile.type.maxRange < tile.type.minRange) throw Error('unresolved battle occupants/range');
    // Battle constructor consumes cover, ground, then one FLAT roll per unordered pair.
    const checkedRoll = () => {
        const value = rng();
        if (!Number.isFinite(value) || value < 0 || value >= 1) throw Error('invalid battle RNG draw');
        return value;
    };
    const cover = Math.min(1, checkedRoll() * 0.33 * (tile.type.vizLimiter + tile.type.terrainCost));
    const ground = Math.min(1, (precip ? 0.25 : 0) + checkedRoll());
    const pairs: BattlePair[] = [];
    for (let i = 0; i < actors.length; i++) for (let j = 0; j < i; j++) {
        const us = actors[i], them = actors[j];
        const range = Math.trunc(tile.type.minRange + checkedRoll() * (tile.type.maxRange - tile.type.minRange));
        const themSeesUs = canSee(them, us);
        const usSeesThem = canSee(us, them);
        pairs.push({ us: us.id, them: them.id, range,
            usSpotted: themSeesUs, themSpotted: usSeesThem });
        pairs.push({ us: them.id, them: us.id, range,
            usSpotted: usSeesThem, themSpotted: themSeesUs });
    }
    const orderVerified = actors.every((a) => a.leader != null);
    return { tile: { x: tile.col, y: tile.row, code: tile.code, minRange: tile.type.minRange,
        maxRange: tile.type.maxRange }, cover, ground,
        combatants: orderVerified ? [...actors].sort((a, b) => b.leader! - a.leader!) : [...actors],
        orderVerified, pairs, hoursPerTurn: 0.01,
        roundsResolved: 0, settlement: 'blocked-unresolved-equipment',
        addQueue: [], removeQueue: [], factionCounts: battleFactionCounts(actors) };
}
export function battleFactionCounts(actors: BattleActor[]): Record<number, number> {
    const counts: Record<number, number> = {};
    for (const actor of actors) counts[actor.faction] = (counts[actor.faction] ?? 0) + 1;
    return counts;
}
export function battleNumberCombatants(battle: BattleState): number {
    return battle.combatants.length;
}
export function battleNumberOpponents(battle: BattleState, actorId: string): number {
    const actor = battle.combatants.find((a) => a.id === actorId);
    if (!actor) throw Error('actor not found');
    const sameFaction = battle.factionCounts?.[actor.faction] ??
        battle.combatants.filter((a) => a.faction === actor.faction).length;
    return battle.combatants.length - sameFaction;
}
// Battle.as:68 AddCreature / RemoveCreature queue only; Process*Queue does the work.
export function battleAddCreature(battle: BattleState, actorId: string): boolean {
    if (!actorId) throw Error('battle actor id is required');
    if (battle.combatants.some((a) => a.id === actorId)) return false;
    battle.addQueue ??= [];
    if (battle.addQueue.includes(actorId)) return false;
    battle.addQueue.push(actorId);
    return true;
}
export function battleRemoveCreature(battle: BattleState, actorId: string): boolean {
    if (!actorId) throw Error('battle actor id is required');
    if (!battle.combatants.some((a) => a.id === actorId)) return false;
    battle.removeQueue ??= [];
    if (battle.removeQueue.includes(actorId)) return false;
    battle.removeQueue.push(actorId);
    return true;
}
export type BattleQueueProcessResult = {
    added: string[];
    removed: string[];
    pairsAdded: BattlePair[];
    pairsRemoved: BattlePair[];
    factionCounts: Record<number, number>;
};
export function battleProcessAddQueue(battle: BattleState, resolveActor: (actorId: string) => BattleActor | null,
    rng: () => number, canSee: (us: BattleActor, them: BattleActor) => boolean | null): BattleQueueProcessResult {
    if (typeof rng !== 'function') throw Error('battle RNG is required');
    battle.addQueue ??= [];
    battle.factionCounts ??= battleFactionCounts(battle.combatants);
    const added: string[] = [];
    const pairsAdded: BattlePair[] = [];
    const checkedRoll = () => {
        const value = rng();
        if (!Number.isFinite(value) || value < 0 || value >= 1) throw Error('invalid battle RNG draw');
        return value;
    };
    for (const actorId of [...battle.addQueue]) {
        const actor = resolveActor(actorId);
        if (!actor || actor.id !== actorId) throw Error(`battle addQueue actor ${actorId} is unresolved`);
        if (battle.combatants.some((a) => a.id === actorId)) continue;
        battle.factionCounts[actor.faction] = (battle.factionCounts[actor.faction] ?? 0) + 1;
        actor.cover = 0;
        for (const existing of battle.combatants) {
            const range = Math.trunc(battle.tile.minRange + checkedRoll() * (battle.tile.maxRange - battle.tile.minRange));
            const existingSeesActor = canSee(existing, actor);
            const actorSeesExisting = canSee(actor, existing);
            pairsAdded.push({ us: actor.id, them: existing.id, range,
                usSpotted: existingSeesActor, themSpotted: actorSeesExisting });
            pairsAdded.push({ us: existing.id, them: actor.id, range,
                usSpotted: actorSeesExisting, themSpotted: existingSeesActor });
        }
        battle.combatants.push(actor);
        added.push(actorId);
    }
    battle.pairs.push(...pairsAdded);
    battle.addQueue.length = 0;
    battle.orderVerified = battle.combatants.every((a) => a.leader != null);
    if (battle.orderVerified) battle.combatants.sort((a, b) => b.leader! - a.leader!);
    battle.factionCounts = battleFactionCounts(battle.combatants);
    return { added, removed: [], pairsAdded, pairsRemoved: [], factionCounts: { ...battle.factionCounts } };
}
export function battleProcessRemoveQueue(battle: BattleState): BattleQueueProcessResult {
    battle.removeQueue ??= [];
    battle.factionCounts ??= battleFactionCounts(battle.combatants);
    const removed: string[] = [];
    const pairsRemoved: BattlePair[] = [];
    for (const actorId of [...battle.removeQueue]) {
        const index = battle.combatants.findIndex((a) => a.id === actorId);
        if (index < 0) continue;
        const actor = battle.combatants[index];
        const keptPairs: BattlePair[] = [];
        for (const pair of battle.pairs) {
            if (pair.us === actorId || pair.them === actorId) pairsRemoved.push(pair);
            else keptPairs.push(pair);
        }
        battle.pairs.splice(0, battle.pairs.length, ...keptPairs);
        battle.combatants.splice(index, 1);
        battle.factionCounts[actor.faction] = (battle.factionCounts[actor.faction] ?? 0) - 1;
        if ((battle.factionCounts[actor.faction] ?? 0) <= 0) delete battle.factionCounts[actor.faction];
        removed.push(actorId);
    }
    battle.removeQueue.length = 0;
    battle.orderVerified = battle.combatants.every((a) => a.leader != null);
    if (battle.orderVerified) battle.combatants.sort((a, b) => b.leader! - a.leader!);
    battle.factionCounts = battleFactionCounts(battle.combatants);
    return { added: [], removed, pairsAdded: [], pairsRemoved, factionCounts: { ...battle.factionCounts } };
}
export function effectiveRange(pair: BattlePair, us: BattleActor): number {
    return pair.range * (us.modeType === 1 && !us.conditions.includes(87) ? 2 : 1);
}
export type MoveCheckName = 'actor-state' | 'us-preconditions' | 'them-preconditions' |
    'see-them' | 'see-us' | 'all-out-of-range' | 'in-attack-range' | 'min-charges' |
    'min-range' | 'max-range' | 'attack-mode-type' | 'hex-type' | 'chance';
export type MoveCheck = { check: MoveCheckName; status: 'pass' | 'fail' | 'unknown'; detail?: string };
export type MoveFilter = {
    move: BattleMoveDef;
    status: 'available' | 'unavailable' | 'unknown';
    reason: string;
    checks: MoveCheck[];
    chanceRoll: number | null;
    rngDraws: number;
    wouldDraw: number;
};
export type BattleOptionRanges = {
    actorId: string;
    shortestRange: number;
    longestRange: number;
    longestAttackRange: number;
    unknownAttackRange: boolean;
    opposingCount: number;
};
export function battleOptionRanges(battle: BattleState, actorId: string): BattleOptionRanges {
    const actor = battle.combatants.find((a) => a.id === actorId);
    if (!actor) throw Error('actor not found');
    const opposing = battle.pairs.filter((p) => p.us === actorId &&
        battle.combatants.find((a) => a.id === p.them)?.faction !== actor.faction);
    const ranges = opposing.map((p) => p.range);
    const targets = opposing.map((p) => battle.combatants.find((a) => a.id === p.them))
        .filter((a): a is BattleActor => !!a);
    const activeTargets = targets.filter((a) => !a.asleep && !a.conditions.includes(18));
    const knownAttackRanges = activeTargets.map((a) => a.modeRange)
        .filter((v): v is number => v != null);
    return {
        actorId,
        shortestRange: ranges.length ? Math.min(...ranges) : -1,
        longestRange: ranges.length ? Math.max(...ranges) : -1,
        longestAttackRange: knownAttackRanges.length ? Math.max(...knownAttackRanges) : -1,
        unknownAttackRange: activeTargets.some((a) => a.modeRange == null),
        opposingCount: opposing.length,
    };
}
type MoveEvaluationInput = {
    rng?: () => number;
    sampleRoll?: number;
    preview?: boolean;
};
function evaluateBattleMove(battle: BattleState, pair: BattlePair, move: BattleMoveDef,
    input: MoveEvaluationInput): MoveFilter {
    const us = battle.combatants.find((a) => a.id === pair.us);
    const them = battle.combatants.find((a) => a.id === pair.them);
    if (!us || !them) throw Error('pair occupant not found');
    const ranges = battleOptionRanges(battle, us.id);
    const checks: MoveCheck[] = [];
    const done = (status: MoveFilter['status'], reason: string, extra: Partial<MoveFilter> = {}): MoveFilter => ({
        move, status, reason, checks, chanceRoll: null, rngDraws: 0, wouldDraw: 0, ...extra,
    });
    const has = (actor: BattleActor, requirement: number) => requirement > 0 ? actor.conditions.includes(requirement) :
        requirement < 0 ? !actor.conditions.includes(-requirement) : true;
    checks.push({ check: 'actor-state', status: us.asleep || us.conditions.includes(18) ? 'fail' : 'pass',
        detail: us.asleep ? 'asleep' : us.conditions.includes(18) ? 'condition-18' : 'ready' });
    if (us.asleep || us.conditions.includes(18)) return done('unavailable', 'actor-asleep');
    const usPre = move.usPre.every((c) => has(us, c));
    checks.push({ check: 'us-preconditions', status: usPre ? 'pass' : 'fail',
        detail: usPre ? '' : `requirements=${move.usPre.join(',')}` });
    if (!usPre) return done('unavailable', 'condition');
    const themPre = move.themPre.every((c) => has(them, c));
    checks.push({ check: 'them-preconditions', status: themPre ? 'pass' : 'fail',
        detail: themPre ? '' : `requirements=${move.themPre.join(',')}` });
    if (!themPre) return done('unavailable', 'condition');
    const seeThemKnown = move.seeThem === 2 || pair.themSpotted != null;
    const seeThemFail = seeThemKnown && move.seeThem !== 2 && Boolean(move.seeThem) !== pair.themSpotted;
    checks.push({ check: 'see-them', status: !seeThemKnown ? 'unknown' : seeThemFail ? 'fail' : 'pass',
        detail: move.seeThem === 2 ? 'not-required' : pair.themSpotted == null ? 'unresolved' : String(pair.themSpotted) });
    if (seeThemFail) return done('unavailable', 'sight');
    const seeUsKnown = move.seeUs === 2 || pair.usSpotted != null;
    const seeUsFail = seeUsKnown && move.seeUs !== 2 && Boolean(move.seeUs) !== pair.usSpotted;
    checks.push({ check: 'see-us', status: !seeUsKnown ? 'unknown' : seeUsFail ? 'fail' : 'pass',
        detail: move.seeUs === 2 ? 'not-required' : pair.usSpotted == null ? 'unresolved' : String(pair.usSpotted) });
    if (seeUsFail) return done('unavailable', 'sight');
    const outOfRangeFail = move.allOutOfRange && ranges.longestAttackRange >= ranges.shortestRange;
    const outOfRangeUnknown = move.allOutOfRange && ranges.unknownAttackRange;
    checks.push({ check: 'all-out-of-range', status: !move.allOutOfRange ? 'pass' :
        outOfRangeFail ? 'fail' : outOfRangeUnknown ? 'unknown' : 'pass',
        detail: !move.allOutOfRange ? 'not-required' :
            `longestAttack=${ranges.longestAttackRange},shortest=${ranges.shortestRange}` });
    if (outOfRangeFail) return done('unavailable', 'opponent-range');
    const effective = effectiveRange(pair, us);
    const rangeFail = move.inAttackRange && us.modeRange != null && effective > us.modeRange;
    const rangeUnknown = move.inAttackRange && us.modeRange == null;
    checks.push({ check: 'in-attack-range', status: !move.inAttackRange ? 'pass' :
        rangeFail ? 'fail' : rangeUnknown ? 'unknown' : 'pass',
        detail: !move.inAttackRange ? 'not-required' :
            `effective=${effective},modeRange=${us.modeRange ?? 'unknown'}` });
    if (rangeFail) return done('unavailable', 'out-of-range');
    const hasChargeProfiles = us.modeChargeProfiles == null ? true : us.modeChargeProfiles > 0;
    const chargeFail = move.minCharges > 0 && hasChargeProfiles && us.chargesLeft != null && us.chargesLeft < move.minCharges;
    const chargeUnknown = move.minCharges > 0 && hasChargeProfiles && us.modeId != null &&
        us.chargesLeft == null && (us.modeChargeProfiles != null || !us.equipped);
    checks.push({ check: 'min-charges', status: move.minCharges <= 0 ? 'pass' :
        chargeFail ? 'fail' : chargeUnknown ? 'unknown' : 'pass',
        detail: move.minCharges <= 0 ? 'not-required' :
            `need=${move.minCharges},left=${us.chargesLeft ?? 'unknown'}` });
    if (chargeFail) return done('unavailable', 'charges');
    const minRangeFail = move.minRange >= 0 && pair.range < move.minRange;
    checks.push({ check: 'min-range', status: move.minRange < 0 ? 'pass' : minRangeFail ? 'fail' : 'pass',
        detail: move.minRange < 0 ? 'not-required' : `range=${pair.range},min=${move.minRange}` });
    if (minRangeFail) return done('unavailable', 'pair-range');
    const maxRangeFail = move.maxRange >= 0 && pair.range > move.maxRange;
    checks.push({ check: 'max-range', status: move.maxRange < 0 ? 'pass' : maxRangeFail ? 'fail' : 'pass',
        detail: move.maxRange < 0 ? 'not-required' : `range=${pair.range},max=${move.maxRange}` });
    if (maxRangeFail) return done('unavailable', 'pair-range');
    const typeFail = move.attackModeType >= 0 && us.modeType != null && move.attackModeType !== us.modeType;
    const typeUnknown = move.attackModeType >= 0 && us.modeType == null;
    checks.push({ check: 'attack-mode-type', status: move.attackModeType < 0 ? 'pass' :
        typeFail ? 'fail' : typeUnknown ? 'unknown' : 'pass',
        detail: move.attackModeType < 0 ? 'not-required' :
            `required=${move.attackModeType},actual=${us.modeType ?? 'unknown'}` });
    if (typeFail) return done('unavailable', 'attack-type');
    const hexFail = move.hexTypes.length > 0 && !move.hexTypes.includes(battle.tile.code + 1);
    checks.push({ check: 'hex-type', status: move.hexTypes.length === 0 ? 'pass' : hexFail ? 'fail' : 'pass',
        detail: move.hexTypes.length === 0 ? 'not-required' : `tile=${battle.tile.code + 1}` });
    if (hexFail) return done('unavailable', 'hex-type');

    // Unknown precedence mirrors the existing AS3 preflight order: all-out-of-range,
    // sight, attack mode, attack range, then unresolved charges.
    const unknownOrder: { reason: string; active: boolean; detail: string }[] = [
        { reason: 'opponent-range-unresolved', active: outOfRangeUnknown, detail: 'opponent attack range unresolved' },
        { reason: 'sight-unresolved', active: !seeThemKnown || !seeUsKnown, detail: 'pair sight flag unresolved' },
        { reason: 'attack-mode-unresolved', active: us.modeType == null &&
            (move.attackModeType >= 0 || move.inAttackRange || move.minCharges > 0), detail: 'actor attack mode unresolved' },
        { reason: 'attack-range-unresolved', active: rangeUnknown, detail: 'actor attack range unresolved' },
        { reason: 'charges-unresolved', active: chargeUnknown, detail: 'actor charges unresolved' },
    ];
    const unknown = unknownOrder.find((u) => u.active);
    if (unknown) {
        // Reflect the selected unknown in the corresponding check entry.
        const name: MoveCheckName = unknown.reason === 'opponent-range-unresolved' ? 'all-out-of-range' :
            unknown.reason === 'sight-unresolved' ? 'see-them' :
            unknown.reason === 'attack-mode-unresolved' ? 'attack-mode-type' :
            unknown.reason === 'attack-range-unresolved' ? 'in-attack-range' : 'min-charges';
        const item = checks.find((c) => c.check === name);
        if (item) item.status = 'unknown';
        return done('unknown', unknown.reason);
    }

    if (input.preview) {
        if (move.chance < 1) {
            checks.push({ check: 'chance', status: 'unknown',
                detail: `fChance=${move.chance}; preview does not draw FLAT` });
            return done('unknown', 'chance-not-committed', { wouldDraw: 1 });
        }
        checks.push({ check: 'chance', status: 'pass',
            detail: `fChance=${move.chance}; AS3 still draws FLAT` });
        return done('available', '', { wouldDraw: 1 });
    }
    let roll: number;
    let draws = 0;
    if (input.rng) {
        roll = input.rng();
        draws = 1;
    } else if (input.sampleRoll != null) {
        roll = input.sampleRoll;
        draws = 1;
    } else {
        // Audit without a supplied sample roll: chance=1 is guaranteed, otherwise unknown.
        if (move.chance < 1) {
            checks.push({ check: 'chance', status: 'unknown', detail: `fChance=${move.chance}; no sample roll` });
            return done('unknown', 'chance-not-committed', { wouldDraw: 1 });
        }
        checks.push({ check: 'chance', status: 'pass', detail: `fChance=${move.chance}; AS3 still draws FLAT` });
        return done('available', '', { wouldDraw: 1 });
    }
    const chanceFail = roll > move.chance;
    checks.push({ check: 'chance', status: chanceFail ? 'fail' : 'pass',
        detail: `roll=${roll},fChance=${move.chance}` });
    return done(chanceFail ? 'unavailable' : 'available', chanceFail ? 'chance' : '',
        { chanceRoll: roll, rngDraws: draws, wouldDraw: 1 });
}
export function filterBattleMoves(battle: BattleState, pair: BattlePair, moves: BattleMoveDef[],
    rng: () => number): MoveFilter[] {
    return moves.map((move) => evaluateBattleMove(battle, pair, move, { rng }))
        .sort((a, b) => a.move.priority - b.move.priority);
}
export function checkBattleMoveAvailability(battle: BattleState, pair: BattlePair, move: BattleMoveDef,
    options: { roll?: number } = {}): MoveFilter {
    if (options.roll != null && (!Number.isFinite(options.roll) || options.roll < 0 || options.roll >= 1))
        throw Error('invalid hypothetical FLAT roll');
    return evaluateBattleMove(battle, pair, move, options.roll != null
        ? { sampleRoll: options.roll } : {});
}
// UI/read-only option inspection: no DM.Rand draw. The chance field is not
// considered succeeded until the actual (currently blocked) battle turn runs.
export function previewBattleMoves(battle: BattleState, pair: BattlePair, moves: BattleMoveDef[]): MoveFilter[] {
    return moves.map((move) => evaluateBattleMove(battle, pair, move, { preview: true }))
        .sort((a, b) => a.move.priority - b.move.priority);
}
// CombatPair.CheckAttack formula, with no RNG or side effects. A sleeping/unspotted
// target requires the caller to resolve its awareness branch before using this.
export function attackHitChance(input: { defense: number; light: number; type: 0 | 1;
    range: number; modeRange: number; precip: boolean; cover: number; modifier: number }): number {
    let chance = 1 - input.defense;
    if (input.type === 0) chance += input.light * 0.25;
    else {
        const ratio = input.range / ((Math.trunc(input.modeRange) || 2) + 1);
        if (input.precip) chance -= ratio * 0.15;
        chance += input.light * ratio;
        chance *= 1 - ratio;
        chance *= 1 - input.cover;
    }
    return Math.max(0.05, chance * input.modifier);
}
export function retreatChance(input: { range: number; min: number; max: number;
    actorMoves: number; opponentMoves: number; opponentEngages: boolean; opponentSpottedActor: boolean;
    opponentConditions: ReadonlySet<number>; actorConditions: ReadonlySet<number> }): number {
    if (input.actorConditions.has(144) || input.actorConditions.has(145)) return 0;
    if (!input.opponentEngages || !input.opponentSpottedActor) return 1;
    let value = input.range >= input.min ? (input.range - input.min) / (input.max - input.min) : 0;
    value += 0.1 * (input.actorMoves - input.opponentMoves);
    for (const id of [143, 144, 145, 146]) if (input.opponentConditions.has(id)) value += 0.2;
    if (input.opponentConditions.has(477)) value -= 0.2;
    if (input.actorConditions.has(477)) value += 0.2;
    return value; // AS3 does not clamp (and min==max can be NaN).
}
export type AttackCheckPreview = {
    hit: boolean; branch: 'sleep-awake' | 'unspotted' | 'normal';
    chance: number | null; awarenessRoll: number | null; hitRoll: number | null; draws: number;
};
// CombatPair.CheckAttack complete read-only branch, including sleeping awareness
// (strict >) and unspotted auto-hit; the normal branch uses <= for the hit roll.
export function previewAttackCheck(input: { defense: number; light: number; type: 0 | 1;
    range: number; modeRange: number; precip: boolean; cover: number; modifier: number;
    targetAsleep: boolean; targetSleepAwareness: number; usSpotted: boolean;
    awarenessRoll: number; hitRoll: number }): AttackCheckPreview {
    let draws = 0;
    let awarenessRoll: number | null = null;
    if (input.targetAsleep) {
        draws++;
        awarenessRoll = input.awarenessRoll;
        if (awarenessRoll > input.targetSleepAwareness)
            return { hit: true, branch: 'sleep-awake', chance: null, awarenessRoll, hitRoll: null, draws };
    }
    if (!input.usSpotted)
        return { hit: true, branch: 'unspotted', chance: null, awarenessRoll, hitRoll: null, draws };
    draws++;
    const chance = attackHitChance(input);
    return { hit: input.hitRoll <= chance, branch: 'normal', chance, awarenessRoll, hitRoll: input.hitRoll, draws };
}
export type TripCheckPreview = { chance: number; roll: number; trip: boolean };
// CombatPair.CheckTrip: ground/16, condition 52 halves the multiplier, 370 zeroes it;
// the roll comparison is strict < and the ground value is Battle.fGround.
export function previewTripCheck(input: { ground: number; multiplier: number;
    actorConditions: ReadonlySet<number> | readonly number[]; roll: number }): TripCheckPreview {
    const has = (id: number) => input.actorConditions instanceof Set
        ? input.actorConditions.has(id) : (input.actorConditions as readonly number[]).includes(id);
    let multiplier = input.multiplier;
    if (has(52)) multiplier *= 0.5;
    if (has(370)) multiplier *= 0;
    const chance = input.ground / 16 * multiplier;
    return { chance, roll: input.roll, trip: input.roll < chance };
}
// Unified panel/preflight/execution support range. Keep the battle panel,
// exchange preflight and movement/exit dispatch on this single list.
export const SUPPORTED_PLAYER_MOVE_IDS = [
    '90.33', '90.41', '90.107', '90.108', '90.88', '90.104', '90.7',
    '90.70', '90.50', '90.34', '90.32', '90.36', '90.38', '90.40', '90.42',
] as const;
export const SUPPORTED_AI_MOVE_IDS = [
    '90.33', '90.41', '90.47', '90.39', '90.46', '90.22', '90.28', '90.30', '90.40', '90.70', '90.50', '90.34', '90.32',
    '90.36', '90.38', '90.42', '90.108',
] as const;
export function isSupportedPlayerMove(id: string): boolean {
    return (SUPPORTED_PLAYER_MOVE_IDS as readonly string[]).includes(id);
}
export function isSupportedAIMove(id: string): boolean {
    return (SUPPORTED_AI_MOVE_IDS as readonly string[]).includes(id);
}
export function isSupportedMovementMove(id: string): boolean {
    return ['90.107', '90.108', '90.88', '90.70', '90.50', '90.34', '90.32', '90.36', '90.38',
        '90.22', '90.28', '90.30', '90.40', '90.42'].includes(id);
}

export function battleMoveForId(data: GameData, id: string): BattleMoveDef | undefined {
    return data.battleMoves.find((move) => move.id === id);
}
