import type { GameData } from './game-data';
import type { HexTile } from './world-core';

// Battle.as / CombatPair.as model only: constructing a pair is not an attack or a turn.
// The caller must supply real co-located occupants, never substitute a mock opponent.
export type BattleActor = {
    id: string; creatureId: number | null; templateId: number;
    faction: number; leader: number | null; conditions: number[]; asleep: boolean;
    modeId: number | null; modeType: number | null; modeRange: number | null;
    chargesLeft: number | null; equipped: boolean;
    // Creature combat fields mirrored from Creature.as for CombatPair/BattleMove:
    visibility: number; light: number; minLight: number; detection: number;
    defense: number; sleepAwareness: number; morale: number;
    attDmgMult: number; defDmgMult: number; fatigueModifier: number;
    movesPerTurn: number; movesLeft: number;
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
        roundsResolved: 0, settlement: 'blocked-unresolved-equipment' };
}
export function effectiveRange(pair: BattlePair, us: BattleActor): number {
    return pair.range * (us.modeType === 1 && !us.conditions.includes(87) ? 2 : 1);
}
export type MoveFilter = { move: BattleMoveDef; status: 'available' | 'unavailable' | 'unknown'; reason: string };
export function filterBattleMoves(battle: BattleState, pair: BattlePair, moves: BattleMoveDef[],
    rng: () => number): MoveFilter[] {
    const us = battle.combatants.find((a) => a.id === pair.us);
    const them = battle.combatants.find((a) => a.id === pair.them);
    if (!us || !them) throw Error('pair occupant not found');
    const opposing = battle.pairs.filter((p) => p.us === us.id && battle.combatants.find((a) => a.id === p.them)?.faction !== us.faction);
    const shortest = opposing.length ? Math.min(...opposing.map((p) => p.range)) : -1;
    const longestAttack = opposing.filter((p) => {
        const a = battle.combatants.find((v) => v.id === p.them);
        return a && !a.asleep && !a.conditions.includes(18);
    }).map((p) => battle.combatants.find((a) => a.id === p.them)?.modeRange)
        .filter((v): v is number => v != null);
    const maxAttack = longestAttack.length ? Math.max(...longestAttack) : -1;
    const opponentRangeUnknown = opposing.some((p) => {
        const actor = battle.combatants.find((a) => a.id === p.them);
        return actor && !actor.asleep && !actor.conditions.includes(18) && actor.modeRange == null;
    });
    const unavailable = (move: BattleMoveDef): string => {
        const has = (actor: BattleActor, requirement: number) => requirement > 0 ? actor.conditions.includes(requirement) :
            requirement < 0 ? !actor.conditions.includes(-requirement) : true;
        if (us.asleep || us.conditions.includes(18)) return 'actor-asleep';
        if (!move.usPre.every((c) => has(us, c)) || !move.themPre.every((c) => has(them, c))) return 'condition';
        if (move.seeThem !== 2 && pair.themSpotted != null && Boolean(move.seeThem) !== pair.themSpotted ||
            move.seeUs !== 2 && pair.usSpotted != null && Boolean(move.seeUs) !== pair.usSpotted) return 'sight';
        if (move.allOutOfRange && maxAttack >= shortest) return 'opponent-range';
        if (move.inAttackRange && us.modeRange != null && effectiveRange(pair, us) > us.modeRange) return 'out-of-range';
        if (move.minCharges > 0 && us.chargesLeft != null && us.chargesLeft < move.minCharges) return 'charges';
        if (move.minRange >= 0 && pair.range < move.minRange || move.maxRange >= 0 && pair.range > move.maxRange) return 'pair-range';
        if (move.attackModeType >= 0 && us.modeType != null && move.attackModeType !== us.modeType) return 'attack-type';
        if (move.hexTypes.length && !move.hexTypes.includes(battle.tile.code + 1)) return 'hex-type';
        return '';
    };
    return moves.map((move): MoveFilter => {
        const reason = unavailable(move);
        // In AS3 IsAvailable always draws FLAT after earlier checks, even if chance=1.
        if (reason) return { move, status: 'unavailable', reason };
        if (move.allOutOfRange && opponentRangeUnknown)
            return { move, status: 'unknown', reason: 'opponent-range-unresolved' };
        if (move.seeThem !== 2 && pair.themSpotted == null || move.seeUs !== 2 && pair.usSpotted == null)
            return { move, status: 'unknown', reason: 'sight-unresolved' };
        if (us.modeType == null && (move.attackModeType >= 0 || move.inAttackRange || move.minCharges > 0))
            return { move, status: 'unknown', reason: 'attack-mode-unresolved' };
        if (move.inAttackRange && us.modeRange == null)
            return { move, status: 'unknown', reason: 'attack-range-unresolved' };
        if (move.minCharges > 0 && us.modeId != null && us.chargesLeft == null && !us.equipped)
            return { move, status: 'unknown', reason: 'charges-unresolved' };
        const roll = rng();
        if (roll > move.chance) return { move, status: 'unavailable', reason: 'chance' };
        return { move, status: 'available', reason: '' };
    }).sort((a, b) => a.move.priority - b.move.priority);
}
// UI/read-only option inspection: no DM.Rand draw. The chance field is not
// considered succeeded until the actual (currently blocked) battle turn runs.
export function previewBattleMoves(battle: BattleState, pair: BattlePair, moves: BattleMoveDef[]): MoveFilter[] {
    const preview = filterBattleMoves(battle, pair, moves, () => 0);
    return preview.map((item) => item.status === 'available' && item.move.chance < 1
        ? { ...item, status: 'unknown' as const, reason: 'chance-not-committed' } : item);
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
export function battleMoveForId(data: GameData, id: string): BattleMoveDef | undefined {
    return data.battleMoves.find((move) => move.id === id);
}
