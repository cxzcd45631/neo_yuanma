import type { BattleActor, BattleMoveDef, BattlePair, BattleState } from './battle-runtime';
import { battleOptionRanges, checkBattleMoveAvailability, effectiveRange } from './battle-runtime';
import type { GameData } from './game-data';
import { validateAIInventoryPlain, type AIEquipmentState } from './ai-equipment';
import type { MapCreature } from './creature-world';

export type AISelectionDraw = { label: string; raw: number; value: number };
export type AISelectionOverrides = {
    movePriorities?: Record<string, number>;
    removeMoves?: string[];
    disableAllMoves?: boolean;
};
export type AISelectionOptions = {
    all: string[];
    approach: string[];
    fallBack: string[];
    offense: string[];
    retreat: string[];
    position: string[];
    passive: string[];
};
export type AISelectionResult = {
    creatureId: number;
    actorId: string;
    targetId: string;
    activity: '?';
    leaderFlag: boolean;
    modeId: number;
    modeType: number;
    modeRange: number;
    modeItemUid: number | null;
    modeMorale: number;
    morale: number;
    moraleHidden: number;
    moraleSitu: number;
    moraleSituHidden: number;
    hiddenRollRaw: number;
    hiddenRollMid: number;
    hiddenJitter: number;
    opponents: number;
    combatants: number;
    factionRep: number;
    factionRepRoll: number;
    factionRepSkip: boolean;
    targetMorale: number;
    targetMoraleAdjusted: number;
    targetScore: number;
    pairRange: number;
    effectiveRange: number;
    pairThemSpotted: boolean;
    pairUsSpotted: boolean;
    flags: {
        forward: boolean;
        hold: boolean;
        passiveLeaderRetreat: boolean;
        offense: boolean;
        position: boolean;
        retreat: boolean;
        approach: boolean;
    };
    group: 'position' | 'retreat' | 'fallBack' | 'approach' | 'offense' | 'passive' | 'all';
    moveId: string;
    moveName: string;
    moveOrder: number;
    movePriority: number;
    moveChanceType: [number, number, number];
    lastFailUpdated: boolean;
    options: AISelectionOptions;
    unavailable: { moveId: string; reason: string; chanceRoll?: number }[];
    draws: AISelectionDraw[];
};
export type AISelectionContext = {
    data: GameData;
    battle: BattleState;
    actorId: string;
    creature: MapCreature;
    equipment: AIEquipmentState;
    factionRep: number;
    tileLight: number;
    moves: BattleMoveDef[];
    overrides?: AISelectionOverrides;
};
export type AISelectionPreflight =
    | { ok: true; actor: BattleActor; opponent: BattleActor; pair: BattlePair; inverse: BattlePair; potential: string[] }
    | { ok: false; reason: string };
export type AISelectionOutcome =
    | { ok: true; selection: AISelectionResult }
    | { ok: false; reason: string; draws: AISelectionDraw[]; options?: AISelectionOptions };

const has = (actor: BattleActor, id: number) => actor.conditions.includes(id);
const finiteNonNegative = (value: number) => Number.isFinite(value) && value >= 0;
const moveLabel = (move: BattleMoveDef) => move.id;

function effectiveMoves(moves: BattleMoveDef[], overrides?: AISelectionOverrides): BattleMoveDef[] {
    if (overrides?.disableAllMoves) return [];
    const removed = new Set(overrides?.removeMoves ?? []);
    return moves.filter((move) => !removed.has(move.id));
}

function applyPriority(move: BattleMoveDef, overrides?: AISelectionOverrides): BattleMoveDef {
    const override = overrides?.movePriorities?.[move.id];
    if (override == null) return move;
    return { ...move, priority: override };
}

export function validateAISelectionContext(input: AISelectionContext): AISelectionPreflight {
    const { data, battle, actorId, creature, equipment, factionRep, tileLight, moves, overrides } = input;
    if (!Number.isFinite(factionRep) || !Number.isFinite(tileLight)) {
        return { ok: false, reason: 'AI 选招缺少有效的 factionRep 或地块光照值' };
    }
    if (battle.combatants.length !== 2 || battle.pairs.length !== 2) {
        return { ok: false, reason: 'AI 选招仅支持单一 AI 与单一玩家，多 AI 目标选择尚未支持' };
    }
    const actor = battle.combatants.find((a) => a.id === actorId);
    const opponent = battle.combatants.find((a) => a.id !== actorId);
    if (!actor || !opponent || opponent.id !== 'player' || !actor.id.startsWith('ai:')) {
        return { ok: false, reason: 'AI 选招仅支持单一 AI 对单一玩家，目标集合未解析' };
    }
    if (actor.creatureId !== creature.id) {
        return { ok: false, reason: 'BattleActor 与 AI 生物身份不一致' };
    }
    const pair = battle.pairs.find((p) => p.us === actor.id && p.them === opponent.id);
    const inverse = battle.pairs.find((p) => p.us === opponent.id && p.them === actor.id);
    if (!pair || !inverse) return { ok: false, reason: 'AI 与玩家的双向 CombatPair 不存在' };
    if (pair.range !== inverse.range) return { ok: false, reason: '双向 CombatPair 距离不一致' };
    if (pair.themSpotted == null || pair.usSpotted == null ||
        inverse.themSpotted !== pair.usSpotted || inverse.usSpotted !== pair.themSpotted) {
        return { ok: false, reason: 'CombatPair 视野标记未解析或双向不一致' };
    }
    if (!actor.alive) return { ok: false, reason: 'AI 已死亡，死亡分支尚未支持' };
    if (!opponent.alive) return { ok: false, reason: '目标已死亡，战斗移除与死亡结算尚未支持' };
    if (actor.asleep || has(actor, 18)) {
        return { ok: false, reason: 'AI 睡眠/失去意识分支尚未支持，不能调用 GetBattleMove2' };
    }
    if (creature.equipment == null || creature.equipmentUnresolved || creature.startingTreasureUnresolved) {
        return { ok: false, reason: 'AI 初始 treasure、装备与 EquipBestWeapon 尚未可靠实例化' };
    }
    if (creature.equipment !== equipment) return { ok: false, reason: 'AI 装备状态与生物引用不一致' };
    const inventoryErrors = validateAIInventoryPlain(equipment.inventory, data);
    if (inventoryErrors.length > 0) {
        return { ok: false, reason: 'AI 私有库存不变量失败: ' + inventoryErrors.join('; ') };
    }
    const mode = equipment.equippedAttackMode;
    const indexedMode = equipment.attackModes[equipment.currentAttackModeIndex];
    if (!mode || !indexedMode || indexedMode.modeId !== mode.modeId) {
        return { ok: false, reason: 'AI 当前攻击模式索引与装备状态不一致' };
    }
    if (actor.modeId !== mode.modeId || actor.modeType !== mode.type || actor.modeRange !== mode.range ||
        actor.modeItemUid !== mode.itemUid || !actor.equipped) {
        return { ok: false, reason: 'AI BattleActor 攻击模式未与阶段十九装备同步' };
    }
    if (mode.transfer) return { ok: false, reason: 'AI 特殊转移武器/弹体尚未支持' };
    if (mode.chargeProfileIds.length > 0) return { ok: false, reason: 'AI 远程弹药与充能武器尚未支持' };
    if (mode.type !== 0) return { ok: false, reason: 'AI 远程攻击模式尚未支持' };
    const condition151 = has(actor, 151);
    if (equipment.equipBestWeapon.condition151 !== condition151) {
        return { ok: false, reason: 'AI 条件 151 与装备初始化状态不一致，EquipBestWeapon 重算未确认' };
    }
    if (condition151) {
        if (equipment.equipBestWeapon.pairRange != null) {
            return { ok: false, reason: 'AI 条件 151 下 EquipBestWeapon 重算依赖未确认的 pairRange' };
        }
        const baseModeId = equipment.attackModes[0]?.modeId ?? null;
        if (equipment.equipBestWeapon.selectedModeId !== baseModeId || mode.modeId !== baseModeId) {
            return { ok: false, reason: 'AI 条件 151 下 EquipBestWeapon 重算可能改变当前模式，暂不支持' };
        }
    }
    if (actor.faction === opponent.faction) {
        return { ok: false, reason: '同阵营互通信息与 leader 比较尚未确认，暂不支持' };
    }
    for (const id of [367, 464, 109]) {
        if (has(actor, id)) return { ok: false, reason: `AI 士气/目标分支依赖条件 ${id}，尚未支持` };
    }
    if (has(opponent, 401)) return { ok: false, reason: '目标条件 401 的士气分支尚未支持' };
    if (tileLight + actor.light < actor.minLight) {
        return { ok: false, reason: '低光条件 109 分支（添加 109 与移动力上限）尚未支持' };
    }
    if (opponent.modeType == null || opponent.modeRange == null || !Number.isFinite(opponent.modeRange)) {
        return { ok: false, reason: '对手当前攻击模式/射程未解析，无法计算 nLongestAttackRange 与近战反击分支' };
    }
    if (effectiveMoves(moves, overrides).length === 0) {
        return { ok: false, reason: '全部 BattleMove 不可用，AI 无法选招' };
    }
    const potential: string[] = [];
    for (const move of effectiveMoves(moves, overrides)) {
        const check = checkBattleMoveAvailability(battle, pair, move);
        if (check.status === 'unavailable') continue;
        if (check.status === 'unknown' && check.reason !== 'chance-not-committed') {
            return { ok: false, reason: `BattleMove ${move.id} 可用性未知: ${check.reason}` };
        }
        potential.push(move.id);
    }
    if (potential.length === 0) {
        return { ok: false, reason: '全部 BattleMove 不可用，AI 无法选招' };
    }
    return { ok: true, actor, opponent, pair, inverse, potential };
}

export function previewAISelectionStatic(input: AISelectionContext): AISelectionPreflight {
    return validateAISelectionContext(input);
}

function failDraws(draws: AISelectionDraw[], reason: string, options?: AISelectionOptions): AISelectionOutcome {
    return { ok: false, reason, draws: [...draws], options };
}

export function selectAIMove(input: AISelectionContext & { rng: () => number }): AISelectionOutcome {
    const draws: AISelectionDraw[] = [];
    let options: AISelectionOptions | undefined;
    const pre = validateAISelectionContext(input);
    if (!pre.ok) return failDraws(draws, pre.reason);
    const { battle, actorId, equipment, factionRep, moves, overrides, rng } = input;
    const actor = pre.actor;
    const opponent = pre.opponent;
    const pair = pre.pair;
    const inverse = pre.inverse;
    const rawDraw = (label: string): number => {
        const raw = rng();
        if (!Number.isFinite(raw) || raw < 0 || raw >= 1) {
            throw Error(`invalid AI selection RNG draw: ${raw}`);
        }
        draws.push({ label, raw, value: raw });
        return raw;
    };
    const drawFlat = (label: string): number => rawDraw(label);
    const drawMid = (label: string): number => {
        const raw = rawDraw(label);
        const v = 2 * raw - 1;
        const value = 0.5 * v * v * v + 0.5;
        draws[draws.length - 1].value = value;
        return value;
    };
    const drawHigh = (label: string): number => {
        const raw = rawDraw(label);
        const value = 1 - raw * raw;
        draws[draws.length - 1].value = value;
        return value;
    };
    try {
        const lists: Record<keyof AISelectionOptions, BattleMoveDef[]> = {
            all: [], approach: [], fallBack: [], offense: [], retreat: [], position: [], passive: [],
        };
        const unavailable: { moveId: string; reason: string; chanceRoll?: number }[] = [];
        const originalIndex = new Map(moves.map((move, index) => [move.id, index]));
        const available: BattleMoveDef[] = [];
        for (const move of effectiveMoves(moves, overrides)) {
            const staticCheck = checkBattleMoveAvailability(battle, pair, move);
            if (staticCheck.status === 'unavailable') {
                unavailable.push({ moveId: move.id, reason: staticCheck.reason });
                continue;
            }
            if (staticCheck.status === 'unknown' && staticCheck.reason !== 'chance-not-committed') {
                return failDraws(draws, `BattleMove ${move.id} 可用性未知: ${staticCheck.reason}`);
            }
            const raw = drawFlat(`availability:${move.id}`);
            const check = checkBattleMoveAvailability(battle, pair, move, { roll: raw });
            if (check.status === 'unknown') {
                return failDraws(draws, `BattleMove ${move.id} 可用性未知: ${check.reason}`);
            }
            if (check.status !== 'available') {
                unavailable.push({ moveId: move.id, reason: check.reason, chanceRoll: raw });
                continue;
            }
            const effective = applyPriority(move, overrides);
            if (!finiteNonNegative(effective.priority)) {
                return failDraws(draws, `BattleMove ${move.id} 的 fPriority 无效: ${effective.priority}`);
            }
            available.push(effective);
            lists.all.push(effective);
            for (const group of effective.groups) lists[group].push(effective);
        }
        const sortList = (list: BattleMoveDef[]) => [...list].sort((a, b) =>
            a.priority - b.priority || (originalIndex.get(a.id) ?? 0) - (originalIndex.get(b.id) ?? 0));
        const sorted = {
            all: sortList(lists.all),
            approach: sortList(lists.approach),
            fallBack: sortList(lists.fallBack),
            offense: sortList(lists.offense),
            retreat: sortList(lists.retreat),
            position: sortList(lists.position),
            passive: sortList(lists.passive),
        };
        options = {
            all: sorted.all.map(moveLabel), approach: sorted.approach.map(moveLabel),
            fallBack: sorted.fallBack.map(moveLabel), offense: sorted.offense.map(moveLabel),
            retreat: sorted.retreat.map(moveLabel), position: sorted.position.map(moveLabel),
            passive: sorted.passive.map(moveLabel),
        };
        if (available.length === 0) {
            return failDraws(draws, '全部 BattleMove 不可用，AI 无法选招', options);
        }

        const ranges = battleOptionRanges(battle, actorId);
        const modeMorale = equipment.equippedAttackMode?.morale ?? actor.modeMorale ?? 0;
        const morale = actor.morale;
        const moraleHidden = actor.moraleHidden ?? 0;
        const hiddenRollMid = drawMid('morale-hidden-mid');
        const hiddenRollRaw = draws[draws.length - 1].raw;
        const hiddenJitter = (hiddenRollMid - 0.5) * 0.125;
        const moraleSitu = morale + modeMorale;
        let moraleSituHidden = moraleSitu + moraleHidden + hiddenJitter;
        let opponents = ranges.opposingCount;
        const combatants = battle.combatants.length;
        let leaderFlag = true;
        if (opponents === combatants - 1) leaderFlag = false;
        let loc8 = 0;
        let loc10 = 0;
        let loc11 = 0;
        let loc12: BattlePair | null = pair;
        let loc13: BattlePair | null = null;
        let loc14 = false;
        let loc15 = false;
        let selectedPair: BattlePair | null = null;
        // Single AI / single player: one enemy pair in m_dictCombatPairs.
        loc12 = pair;
        if (has(actor, 367)) return failDraws(draws, 'AI 条件 367 分支尚未支持', options);
        if (has(actor, 464)) return failDraws(draws, 'AI 条件 464 分支尚未支持', options);
        if (opponent.faction === actor.faction) return failDraws(draws, '同阵营互通信息尚未确认', options);
        const factionRepRoll = drawFlat('faction-rep-flat');
        const factionRepSkip = factionRep > 0.5 - factionRepRoll;
        let targetMorale = 0.5;
        let targetMoraleAdjusted = 0.5;
        let targetScore = 0.5;
        if (factionRepSkip) {
            moraleSituHidden += 0.1;
            opponents--;
            loc8++;
            loc13 = pair;
        } else {
            let loc25 = 0.5;
            let loc26 = 0.5;
            if (pair.themSpotted) {
                loc25 = opponent.morale;
                if (has(actor, 151)) {
                    if (has(opponent, 401)) return failDraws(draws, '目标条件 401 的士气分支尚未支持', options);
                    loc25 += opponent.modeMorale ?? 0;
                }
                if (!pair.usSpotted) loc25--;
                if (pair.range > 0) loc26 = loc25 * 1 / pair.range;
                else loc26 = loc25;
            }
            targetMorale = loc25;
            targetMoraleAdjusted = loc25;
            targetScore = loc26;
            if (selectedPair == null) {
                selectedPair = pair;
                loc10 = loc25;
                loc11 = loc26;
            } else if (loc26 > loc11) {
                selectedPair = pair;
                loc10 = loc25;
                loc11 = loc26;
            }
        }
        let forward = false;
        let hold = false;
        let passiveLeaderRetreat = false;
        let offense = false;
        let position = false;
        let retreat = false;
        let approach = false;
        if (selectedPair == null) selectedPair = loc12;
        if (!selectedPair) return failDraws(draws, 'AI 目标配对未解析', options);
        if (loc14 || (opponents <= 0 && !loc15)) {
            if (loc8 > 0) {
                passiveLeaderRetreat = true;
                selectedPair = loc13 ?? pair;
            } else {
                forward = true;
                selectedPair = loc12 ?? pair;
            }
        } else if (moraleSituHidden >= loc11 && factionRep <= 0) {
            hold = true;
        } else {
            forward = true;
        }
        let lastFailUpdated = false;
        if (forward) {
            lastFailUpdated = true;
            if (!selectedPair.themSpotted) {
                if (!has(actor, 109)) position = true;
            } else if (opponent.modeType === 0 && effectiveRange(inverse, opponent) <= (opponent.modeRange ?? -1)) {
                if (has(opponent, 143) || has(opponent, 144) || has(opponent, 145) ||
                    has(opponent, 146) || has(opponent, 148) || drawFlat('melee-standoff-flat') < 0.5) {
                    retreat = true;
                } else {
                    position = true;
                }
            } else {
                retreat = true;
            }
        } else if (hold) {
            if (!selectedPair.themSpotted) {
                if (!has(actor, 109)) position = true;
            } else if (effectiveRange(pair, actor) <= (actor.modeRange ?? -1)) {
                offense = true;
            } else {
                approach = true;
            }
        }
        const chooseFrom = (pool: BattleMoveDef[], label: string): BattleMoveDef | null => {
            if (pool.length === 0) {
                drawHigh(`random-move:${label}:empty`);
                return null;
            }
            const sum = pool.reduce((total, move) => total + move.priority, 0);
            if (!Number.isFinite(sum) || sum <= 0) {
                throw Error(`${label} 候选池总优先级为零，拒绝无权重选招`);
            }
            const seen = new Set<number>();
            for (const move of pool) {
                if (seen.has(move.priority)) {
                    throw Error(`${label} 候选池存在相同优先级 ${move.priority}，排序不确定`);
                }
                seen.add(move.priority);
            }
            const roll = drawHigh(`random-move:${label}`);
            const ticket = roll * sum;
            let remaining = sum;
            for (let i = pool.length - 1; i >= 0; i--) {
                remaining -= pool[i].priority;
                if (ticket >= remaining) return pool[i];
            }
            return null;
        };
        let selected: BattleMoveDef | null = null;
        let group: AISelectionResult['group'] = 'all';
        let allForSelection = sorted.all;
        if (passiveLeaderRetreat) {
            if (sorted.passive.length > 0) {
                group = 'passive';
                selected = chooseFrom(sorted.passive, 'passive');
            } else {
                retreat = true;
            }
        } else {
            allForSelection = sorted.all.filter((move) => !move.groups.includes('passive'));
        }
        if (!selected) {
            if (position) {
                group = 'position';
                selected = chooseFrom(sorted.position, 'position');
            } else if (retreat) {
                if (sorted.retreat.length > 0) {
                    group = 'retreat';
                    selected = chooseFrom(sorted.retreat, 'retreat');
                } else {
                    group = 'fallBack';
                    selected = chooseFrom(sorted.fallBack, 'fallBack');
                }
            } else if (approach) {
                group = 'approach';
                selected = chooseFrom(sorted.approach, 'approach');
            } else if (offense) {
                group = 'offense';
                selected = chooseFrom(sorted.offense, 'offense');
            }
            if (!selected) {
                group = 'all';
                selected = chooseFrom(allForSelection, 'all');
            }
        }
        if (!selected) return failDraws(draws, '没有可用的 AI BattleMove（权重池为空）', options);
        if (!Number.isFinite(selected.order)) return failDraws(draws, `BattleMove ${selected.id} 的 fOrder 无效`, options);
        if (!Number.isFinite(moraleSituHidden) || !Number.isFinite(moraleSitu) || !Number.isFinite(loc11)) {
            return failDraws(draws, 'AI 士气或目标评分不是有限数值', options);
        }
        const selection: AISelectionResult = {
            creatureId: input.creature.id, actorId, targetId: selectedPair.them,
            activity: '?', leaderFlag,
            modeId: equipment.equippedAttackMode!.modeId, modeType: equipment.equippedAttackMode!.type,
            modeRange: equipment.equippedAttackMode!.range, modeItemUid: equipment.equippedAttackMode!.itemUid,
            modeMorale, morale, moraleHidden, moraleSitu, moraleSituHidden,
            hiddenRollRaw, hiddenRollMid, hiddenJitter,
            opponents, combatants, factionRep, factionRepRoll, factionRepSkip,
            targetMorale, targetMoraleAdjusted, targetScore,
            pairRange: selectedPair.range, effectiveRange: effectiveRange(pair, actor),
            pairThemSpotted: Boolean(pair.themSpotted), pairUsSpotted: Boolean(pair.usSpotted),
            flags: { forward, hold, passiveLeaderRetreat, offense, position, retreat, approach },
            group, moveId: selected.id, moveName: selected.name, moveOrder: selected.order,
            movePriority: selected.priority, moveChanceType: [...selected.chanceType] as [number, number, number],
            lastFailUpdated, options, unavailable, draws: [...draws],
        };
        return { ok: true, selection };
    } catch (error) {
        return failDraws(draws, error instanceof Error ? error.message : String(error), options);
    }
}
