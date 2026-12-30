import { attackHitChance, effectiveRange, previewTripCheck, retreatChance,
    type BattleActor, type BattleMoveDef, type BattlePair, type BattleState } from './battle-runtime';

export type BattleCheckBranch = 'always' | 'morale' | 'flat' | 'trip-normal' | 'trip-custom' |
    'sleep-awake' | 'unspotted' | 'normal' | 'retreat' | 'default';
export type BattleAttackFormulaInputs = {
    defense: number;
    tileLight: number;
    targetLight: number;
    minLight: number;
    light: number;
    type: 0 | 1;
    range: number;
    modeRange: number;
    precip: boolean;
    cover: number;
    modifier: number;
};
export type BattleCheckResult = {
    supported: true;
    success: boolean;
    branch: BattleCheckBranch;
    chanceType: [number, number, number];
    chance: number | null;
    rolls: number[];
    draws: number;
    attackType: 0 | 1 | null;
    modifier: number;
    targetAsleep: boolean;
    usSpotted: boolean | null;
    formula: BattleAttackFormulaInputs | null;
};
export type BattleCheckUnsupported = {
    supported: false;
    reason: string;
    chanceType: [number, number, number];
    draws: 0;
};
export type BattleCheckOutcome = BattleCheckResult | BattleCheckUnsupported;

// BattleMove.Succeeds + CombatPair.CheckAttack/CheckTrip with caller-supplied
// RNG. It performs only the success roll sequence (awareness, hit, flat, trip)
// and never applies wounds, conditions, discharge, degrade or death.
export function evaluateBattleMoveSuccess(input: {
    move: BattleMoveDef;
    pair: BattlePair;
    us: BattleActor;
    them: BattleActor;
    battle: BattleState;
    tileLight: number;
    precip: boolean;
    rng: () => number;
    opponentEngages?: boolean;
}): BattleCheckOutcome {
    const { move, pair, us, them, battle, rng } = input;
    const chanceType = move.chanceType;
    const modifier = Number(chanceType[2] ?? 0);
    const type = chanceType[1];
    const rolls: number[] = [];
    const draw = () => {
        const value = rng();
        if (!Number.isFinite(value) || value < 0 || value >= 1) throw Error('invalid combat check RNG draw');
        rolls.push(value);
        return value;
    };
    const base = {
        chanceType, modifier, targetAsleep: them.asleep, usSpotted: pair.usSpotted, formula: null,
    };
    if (type === 7) {
        const chanceRaw = retreatChance({
            range: pair.range, min: battle.tile.minRange, max: battle.tile.maxRange,
            actorMoves: us.movesPerTurn, opponentMoves: them.movesPerTurn,
            opponentEngages: input.opponentEngages ?? false,
            opponentSpottedActor: pair.usSpotted === true,
            opponentConditions: new Set(them.conditions), actorConditions: new Set(us.conditions),
        });
        const roll = draw();
        const finite = Number.isFinite(chanceRaw);
        return { supported: true, success: finite && roll < chanceRaw, branch: 'retreat',
            ...base, chance: finite ? chanceRaw : null, rolls, draws: rolls.length, attackType: null };
    }
    if (type === 0 || type === 5) {
        return { supported: true, success: true, branch: type === 0 ? 'always' : 'morale',
            ...base, chance: null, rolls, draws: 0, attackType: null };
    }
    if (type === 6) {
        const roll = draw();
        const success = roll <= modifier;
        return { supported: true, success, branch: 'flat', ...base, chance: modifier,
            rolls, draws: rolls.length, attackType: null };
    }
    if (type === 3 || type === 4) {
        const multiplier = type === 3 ? 1 : modifier;
        const roll = draw();
        const trip = previewTripCheck({ ground: battle.ground, multiplier,
            actorConditions: us.conditions, roll });
        return { supported: true, success: trip.trip, branch: type === 3 ? 'trip-normal' : 'trip-custom',
            ...base, chance: trip.chance, rolls, draws: rolls.length, attackType: null };
    }
    if (type === 1 || type === 2) {
        const attackType: 0 | 1 = type === 1 ? 0 : 1;
        if (them.asleep) {
            const awarenessRoll = draw();
            if (awarenessRoll > them.sleepAwareness) {
                return { supported: true, success: true, branch: 'sleep-awake', ...base,
                    chance: null, rolls, draws: rolls.length, attackType };
            }
        }
        if (pair.usSpotted == null) {
            return { supported: false, reason: 'CombatPair.UsSpotted 未解析，无法判定自动命中',
                chanceType, draws: 0 };
        }
        if (pair.usSpotted === false) {
            return { supported: true, success: true, branch: 'unspotted', ...base,
                chance: null, rolls, draws: rolls.length, attackType };
        }
        if (us.modeRange == null) {
            return { supported: false, reason: '攻击者 CurrentAttackMode.m_nRange 未解析',
                chanceType, draws: 0 };
        }
        const formula: BattleAttackFormulaInputs = {
            defense: them.defense,
            tileLight: input.tileLight,
            targetLight: them.light,
            minLight: us.minLight,
            light: input.tileLight + them.light - us.minLight,
            type: attackType,
            range: effectiveRange(pair, us),
            modeRange: us.modeRange,
            precip: input.precip,
            cover: battle.cover,
            modifier,
        };
        const chance = attackHitChance({
            defense: formula.defense, light: formula.light, type: formula.type,
            range: formula.range, modeRange: formula.modeRange, precip: formula.precip,
            cover: formula.cover, modifier: formula.modifier,
        });
        const hitRoll = draw();
        return { supported: true, success: hitRoll <= chance, branch: 'normal', ...base,
            chance, rolls, draws: rolls.length, attackType, formula };
    }
    return { supported: true, success: true, branch: 'default', ...base, chance: null,
        rolls, draws: 0, attackType: null };
}
