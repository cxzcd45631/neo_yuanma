import type { BattleActor, BattleMoveDef, BattlePair, BattleState } from './battle-runtime';
import { battleOptionRanges, checkBattleMoveAvailability, effectiveRange } from './battle-runtime';
import type { GameData } from './game-data';
import { restoreAIInventory, validateAIInventoryPlain, type AIEquipmentState } from './ai-equipment';
import { checkModeChargeSupply } from './combat-attack';
import type { MapCreature } from './creature-world';
import { setAIAsleep } from './ai-wounds';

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
export type AISelectionTarget = {
    opponentId: string;
    faction: number;
    sameFaction: boolean;
    pairRange: number;
    themSpotted: boolean;
    usSpotted: boolean;
    factionRep: number | null;
    factionRepRoll: number | null;
    factionRepSkip: boolean;
    morale: number;
    moraleAdjusted: number;
    score: number;
    selected: boolean;
    reason: string;
};
export type AISelectionSameFactionExchange = {
    opponentId: string;
    actorLeader: number;
    opponentLeader: number;
    opponentFactionRepBefore: Record<number, number>;
    opponentFactionRepAfter: Record<number, number>;
};
export type AISelectionResult = {
    creatureId: number;
    actorId: string;
    targetId: string;
    activity: '?' | 'Unconscious';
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
    moveId: string | null;
    moveName: string;
    moveOrder: number;
    movePriority: number;
    moveChanceType: [number, number, number];
    noAction?: {
        reason: string;
        conditions: number[];
        targetConditions: number[];
        availableMoves: string[];
        unavailable: { moveId: string; reason: string; chanceRoll?: number }[];
    };
    lastFailUpdated: boolean;
    options: AISelectionOptions;
    pairOptions: Record<string, AISelectionOptions>;
    targets: AISelectionTarget[];
    sameFactionExchanges: AISelectionSameFactionExchange[];
    unavailable: { moveId: string; reason: string; chanceRoll?: number }[];
    draws: AISelectionDraw[];
    sleep?: {
        wakeAttempted: boolean;
        wakeRoll: number | null;
        wakeChance: number | null;
        woke: boolean;
        removedCondition18: boolean;
        movesLeftBefore: number;
        movesLeftAfter: number;
    };
};
export type AISelectionContext = {
    data: GameData;
    battle: BattleState;
    actorId: string;
    creature: MapCreature;
    equipment: AIEquipmentState;
    factionRep: number;
    factionReps?: Record<number, number>;
    factionRepMaps?: Record<number, Map<number, number>>;
    baseFactions?: Map<number, Map<number, number>>;
    tileLight: number;
    moves: BattleMoveDef[];
    overrides?: AISelectionOverrides;
    nowMs?: number;
};
export type AISelectionOpponent = { opponent: BattleActor; pair: BattlePair; inverse: BattlePair };
export type AISelectionPreflight =
    | { ok: true; actor: BattleActor; opponent: BattleActor; pair: BattlePair; inverse: BattlePair;
        opponents: AISelectionOpponent[]; potential: string[] }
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

function getFactionRepFromMap(map: Map<number, number>, faction: number, has151: boolean): number {
    const value = map.get(faction);
    if (value != null) return value;
    return has151 ? 0 : -100;
}

function factionMapRecord(map: Map<number, number>, keys: number[]): Record<number, number> {
    const out: Record<number, number> = {};
    for (const key of keys) out[key] = map.get(key) ?? 0;
    return out;
}

export function validateAISelectionContext(input: AISelectionContext): AISelectionPreflight {
    const { data, battle, actorId, creature, equipment, factionRep, tileLight, moves, overrides } = input;
    if (!Number.isFinite(factionRep) || !Number.isFinite(tileLight)) {
        return { ok: false, reason: 'AI 选招缺少有效的 factionRep 或地块光照值' };
    }
    if (battle.combatants.length < 2 || battle.combatants.length > 3) {
        return { ok: false, reason: 'AI 选招仅支持单玩家与一至两个 AI；多 AI 目标选择需要 2 或 3 名真实战斗者' };
    }
    if (battle.combatants.filter((a) => a.id === 'player').length !== 1) {
        return { ok: false, reason: 'AI 选招战场必须包含唯一真实玩家角色' };
    }
    const actor = battle.combatants.find((a) => a.id === actorId);
    if (!actor || !actor.id.startsWith('ai:') || actor.creatureId !== creature.id) {
        return { ok: false, reason: 'BattleActor 与 AI 生物身份不一致' };
    }
    const others = battle.combatants.filter((a) => a.id !== actorId);
    if (others.length < 1 || others.length > 2) {
        return { ok: false, reason: 'AI 选招目标集合数量不唯一或超出两个对手' };
    }
    if (battle.pairs.length !== battle.combatants.length * (battle.combatants.length - 1)) {
        return { ok: false, reason: 'CombatPair 未覆盖全部角色，目标集合不完整' };
    }
    const actorPairs = battle.pairs.filter((p) => p.us === actorId);
    if (actorPairs.length !== others.length) {
        return { ok: false, reason: 'AI 的 CombatPair 未覆盖全部角色，目标集合不完整' };
    }
    const opponents: AISelectionOpponent[] = [];
    const seen = new Set<string>();
    for (const pair of actorPairs) {
        const opponent = battle.combatants.find((a) => a.id === pair.them);
        if (!opponent || opponent.id === actorId || seen.has(opponent.id)) {
            return { ok: false, reason: 'AI 目标配对重复或目标不唯一' };
        }
        seen.add(opponent.id);
        const inverse = battle.pairs.find((p) => p.us === pair.them && p.them === actorId);
        if (!inverse) return { ok: false, reason: 'AI 与目标的逆向 CombatPair 不存在' };
        if (pair.range !== inverse.range) return { ok: false, reason: '双向 CombatPair 距离不一致' };
        if (pair.themSpotted == null || pair.usSpotted == null ||
            inverse.themSpotted !== pair.usSpotted || inverse.usSpotted !== pair.themSpotted) {
            return { ok: false, reason: 'CombatPair 视野标记未解析或双向不一致' };
        }
        opponents.push({ opponent, pair, inverse });
    }
    if (opponents.length !== others.length || seen.size !== others.length) {
        return { ok: false, reason: 'AI 目标集合与战斗者列表不一致' };
    }
    for (const p of battle.pairs) {
        if (!battle.combatants.some((a) => a.id === p.us) || !battle.combatants.some((a) => a.id === p.them) ||
            p.us === p.them) return { ok: false, reason: 'CombatPair 引用了非真实角色' };
        const inv = battle.pairs.find((q) => q.us === p.them && q.them === p.us);
        if (!inv || inv.range !== p.range || inv.themSpotted !== p.usSpotted || inv.usSpotted !== p.themSpotted) {
            return { ok: false, reason: 'CombatPair 双向配对不完整或不一致' };
        }
    }
    if (!actor.alive) return { ok: false, reason: 'AI 已死亡，死亡分支尚未支持' };
    for (const entry of opponents) {
        if (!entry.opponent.alive) return { ok: false, reason: '目标已死亡，战斗移除与死亡结算尚未支持' };
    }
    if (actor.asleep || has(actor, 18)) {
        // AICreature.GetBattleMove2 handles Asleep=false in selectAIMove (draws
        // the wake roll); a still-asleep AI returns Unconscious before weapon or
        // BattleMove checks, so only the structural/alive checks above apply here.
        return { ok: true, actor, opponent: opponents[0].opponent, pair: opponents[0].pair,
            inverse: opponents[0].inverse, opponents, potential: [] };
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
    if (mode.type !== 0 && mode.type !== 1) return { ok: false, reason: 'AI 攻击模式类型不是近战/远程' };
    const modeDef = data.creatures.attackModes.get(mode.modeId);
    if (!modeDef) return { ok: false, reason: `AI 攻击模式 ${mode.modeId} XML 缺失` };
    if (mode.itemUid != null) {
        const item = equipment.inventory.items.find((it) => it.uid === mode.itemUid);
        if (!item) return { ok: false, reason: `AI 当前攻击模式物品 uid ${mode.itemUid} 不存在` };
        if (item.slotIndex == null) return { ok: false, reason: `AI 当前攻击模式物品 uid ${mode.itemUid} 未装备在槽位` };
    }
    if (mode.chargeProfileIds.length > 0 || modeDef.chargeProfileIds.length > 0) {
        if (mode.itemUid == null) return { ok: false, reason: 'AI 基础模式需要充能配置但没有关联物品实例' };
        const restored = restoreAIInventory(data, creature.id, equipment.inventory);
        if (restored.error || !restored.inv) return { ok: false, reason: `AI 库存恢复失败: ${restored.error ?? 'unknown'}` };
        const issue = checkModeChargeSupply(data, restored.inv, mode.itemUid, modeDef);
        if (issue) return { ok: false, reason: `AI 远程弹药/充能未就绪: ${issue}` };
    }
    const condition151 = has(actor, 151);
    if (equipment.equipBestWeapon.condition151 !== condition151) {
        return { ok: false, reason: 'AI 条件 151 与装备初始化状态不一致，EquipBestWeapon 重算未确认' };
    }
    if (condition151) {
        if (equipment.equipBestWeapon.selectedModeId !== mode.modeId ||
            equipment.equipBestWeapon.selectedItemUid !== mode.itemUid) {
            return { ok: false, reason: 'AI 条件 151 装备选择与当前模式不一致' };
        }
        if (equipment.equipBestWeapon.pairRange != null &&
            (!Number.isFinite(equipment.equipBestWeapon.pairRange) || equipment.equipBestWeapon.pairRange < 0)) {
            return { ok: false, reason: 'AI 条件 151 下 EquipBestWeapon pairRange 非法' };
        }
    }
    const baseFactions = input.baseFactions ?? data.creatures.baseFactions;
    const requiredFactions = [...baseFactions.keys()].sort((x, y) => x - y);
    for (const entry of opponents) {
        const opponent = entry.opponent;
        if (opponent.faction === actor.faction) {
            if (opponent.id === 'player') {
                return { ok: false, reason: '同阵营玩家与 AI 互通信息尚未支持，暂不支持' };
            }
            if (!Number.isFinite(actor.leader) || !Number.isFinite(opponent.leader)) {
                return { ok: false, reason: '同阵营 AI leader 信息不完整，无法交换阵营声望' };
            }
            if (Math.abs((actor.leader ?? 0) + (opponent.leader ?? 0)) <= 1e-12) {
                return { ok: false, reason: '同阵营 AI leader 权重为零，无法交换阵营声望' };
            }
            if (Math.abs((actor.leader ?? 0) - (opponent.leader ?? 0)) <= 1e-12) {
                return { ok: false, reason: '同阵营 AI leader 相同，行动顺序不唯一' };
            }
            continue;
        }
        if (input.factionReps && !Number.isFinite(input.factionReps[opponent.faction])) {
            return { ok: false, reason: `阵营关系不完整: 缺少对阵营 ${opponent.faction} 的声望` };
        }
        if (opponent.modeType == null || opponent.modeRange == null || !Number.isFinite(opponent.modeRange)) {
            return { ok: false, reason: '对手当前攻击模式/射程未解析，无法计算 nLongestAttackRange 与近战反击分支' };
        }
        if (condition151 && has(opponent, 401)) {
            return { ok: false, reason: '目标条件 401 的士气分支尚未支持' };
        }
    }
    if (!baseFactions.has(actor.faction)) {
        return { ok: false, reason: `阵营关系不完整: AI ${actorId} 阵营 ${actor.faction} 未定义` };
    }
    if (input.factionRepMaps) {
        const actorMap = input.factionRepMaps[creature.id];
        if (!actorMap) return { ok: false, reason: `阵营关系不完整: AI ${actorId} 缺少阵营声望映射` };
        const missing = requiredFactions.filter((f) => !actorMap.has(f));
        if (missing.length > 0) {
            return { ok: false, reason: `阵营关系不完整: AI ${actorId} 缺少阵营声望 ${missing.join(',')}` };
        }
    }
    for (const entry of opponents) {
        const opponent = entry.opponent;
        if (opponent.id === 'player') continue;
        if (!baseFactions.has(opponent.faction)) {
            return { ok: false, reason: `阵营关系不完整: 目标 ${opponent.id} 阵营 ${opponent.faction} 未定义` };
        }
        if (input.factionRepMaps) {
            const map = input.factionRepMaps[opponent.creatureId ?? -1];
            if (!map) return { ok: false, reason: `阵营关系不完整: 目标 ${opponent.id} 缺少阵营声望映射` };
            const missing = requiredFactions.filter((f) => !map.has(f));
            if (missing.length > 0) {
                return { ok: false, reason: `阵营关系不完整: 目标 ${opponent.id} 缺少阵营声望 ${missing.join(',')}` };
            }
        }
    }
    for (const id of [367, 464, 109]) {
        if (has(actor, id)) return { ok: false, reason: `AI 士气/目标分支依赖条件 ${id}，尚未支持` };
    }
    if (tileLight + actor.light < actor.minLight) {
        return { ok: false, reason: '低光条件 109 分支（添加 109 与移动力上限）尚未支持' };
    }
    const movesEffective = effectiveMoves(moves, overrides);
    if (movesEffective.length === 0) {
        return { ok: false, reason: '全部 BattleMove 不可用，AI 无法选招' };
    }
    if (overrides?.disableAllMoves) {
        return { ok: false, reason: '全部 BattleMove 不可用，AI 无法选招' };
    }
    const potential: string[] = [];
    for (const entry of opponents) {
        for (const move of movesEffective) {
            const check = checkBattleMoveAvailability(battle, entry.pair, move);
            if (check.status === 'unavailable') continue;
            if (check.status === 'unknown' && check.reason !== 'chance-not-committed') {
                return { ok: false, reason: `BattleMove ${move.id} 可用性未知: ${check.reason}` };
            }
            if (!potential.includes(move.id)) potential.push(move.id);
        }
    }
    return { ok: true, actor, opponent: opponents[0].opponent, pair: opponents[0].pair,
        inverse: opponents[0].inverse, opponents, potential };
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
    let pre = validateAISelectionContext(input);
    if (!pre.ok) return failDraws(draws, pre.reason);
    const { battle, actorId, equipment, factionRep, moves, overrides, rng, data } = input;
    let actor = pre.actor;
    let multi = pre.opponents.length > 1;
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
    let sleepMeta: AISelectionResult['sleep'];
    if (input.creature.asleep || has(actor, 18)) {
        const movesLeftBefore = input.creature.movesLeft;
        const wake = setAIAsleep(input.creature, input.data, false, {
            nowMs: input.nowMs ?? 0, rng: () => rawDraw('sleep-wake'),
        });
        actor.asleep = input.creature.asleep;
        actor.conditions = [...input.creature.conditions];
        actor.movesLeft = input.creature.movesLeft;
        sleepMeta = {
            wakeAttempted: true, wakeRoll: wake.roll, wakeChance: wake.chance,
            woke: !input.creature.asleep, removedCondition18: wake.removedCondition18,
            movesLeftBefore, movesLeftAfter: input.creature.movesLeft,
        };
        if (input.creature.asleep) {
            input.creature.movesLeft = 0;
            actor.movesLeft = 0;
            const emptyOptions: AISelectionOptions = {
                all: [], approach: [], fallBack: [], offense: [], retreat: [], position: [], passive: [],
            };
            const mode = equipment.equippedAttackMode;
            const selection: AISelectionResult = {
                creatureId: input.creature.id, actorId, targetId: pre.opponent.id,
                activity: 'Unconscious', leaderFlag: true,
                modeId: mode?.modeId ?? actor.modeId ?? 0, modeType: mode?.type ?? actor.modeType ?? 0,
                modeRange: mode?.range ?? actor.modeRange ?? 0, modeItemUid: mode?.itemUid ?? actor.modeItemUid ?? null,
                modeMorale: mode?.morale ?? actor.modeMorale ?? 0,
                morale: actor.morale, moraleHidden: actor.moraleHidden ?? 0,
                moraleSitu: actor.morale + (mode?.morale ?? actor.modeMorale ?? 0),
                moraleSituHidden: actor.morale + (mode?.morale ?? actor.modeMorale ?? 0) + (actor.moraleHidden ?? 0),
                hiddenRollRaw: 0, hiddenRollMid: 0, hiddenJitter: 0,
                opponents: pre.opponents.length, combatants: battle.combatants.length,
                factionRep, factionRepRoll: 0, factionRepSkip: true,
                targetMorale: 0, targetMoraleAdjusted: 0, targetScore: 0,
                pairRange: pre.pair.range, effectiveRange: effectiveRange(pre.pair, actor),
                pairThemSpotted: Boolean(pre.pair.themSpotted), pairUsSpotted: Boolean(pre.pair.usSpotted),
                flags: { forward: false, hold: false, passiveLeaderRetreat: false, offense: false,
                    position: false, retreat: false, approach: false },
                group: 'all', moveId: null, moveName: '无行动', moveOrder: 0.5, movePriority: 0,
                moveChanceType: [0, 0, 0],
                noAction: {
                    reason: 'AI 睡眠/失去意识，按原版 GetBattleMove2 返回 Unconscious 无行动',
                    conditions: [...actor.conditions], targetConditions: [...pre.opponent.conditions],
                    availableMoves: [], unavailable: [],
                },
                lastFailUpdated: false, options: emptyOptions, pairOptions: {},
                targets: [{
                    opponentId: pre.opponent.id, faction: pre.opponent.faction,
                    sameFaction: pre.opponent.faction === actor.faction,
                    pairRange: pre.pair.range, themSpotted: Boolean(pre.pair.themSpotted),
                    usSpotted: Boolean(pre.pair.usSpotted), factionRep: null, factionRepRoll: null,
                    factionRepSkip: true, morale: pre.opponent.morale, moraleAdjusted: pre.opponent.morale,
                    score: 0, selected: true, reason: 'AI 睡眠/失去意识，未评估目标',
                }],
                sameFactionExchanges: [], unavailable: [], draws: [...draws], sleep: sleepMeta,
            };
            return { ok: true, selection };
        }
        const full = validateAISelectionContext(input);
        if (!full.ok) return failDraws(draws, full.reason, options);
        pre = full;
        actor = pre.actor;
        multi = pre.opponents.length > 1;
    }
    try {
        const originalIndex = new Map(moves.map((move, index) => [move.id, index]));
        const unavailable: { moveId: string; reason: string; chanceRoll?: number }[] = [];
        const pairOptions: Record<string, AISelectionOptions> = {};
        const pairSorted: Record<string, Record<keyof AISelectionOptions, BattleMoveDef[]>> = {};
        const pairAvailable: Record<string, BattleMoveDef[]> = {};
        let firstOptions: AISelectionOptions | undefined;
        for (const entry of pre.opponents) {
            const themId = entry.opponent.id;
            const lists: Record<keyof AISelectionOptions, BattleMoveDef[]> = {
                all: [], approach: [], fallBack: [], offense: [], retreat: [], position: [], passive: [],
            };
            const available: BattleMoveDef[] = [];
            for (const move of effectiveMoves(moves, overrides)) {
                const staticCheck = checkBattleMoveAvailability(battle, entry.pair, move);
                if (staticCheck.status === 'unavailable') {
                    unavailable.push({ moveId: move.id, reason: staticCheck.reason });
                    continue;
                }
                if (staticCheck.status === 'unknown' && staticCheck.reason !== 'chance-not-committed') {
                    return failDraws(draws, `BattleMove ${move.id} 可用性未知: ${staticCheck.reason}`, firstOptions);
                }
                const raw = drawFlat(multi ? `availability:${themId}:${move.id}` : `availability:${move.id}`);
                const check = checkBattleMoveAvailability(battle, entry.pair, move, { roll: raw });
                if (check.status === 'unknown') {
                    return failDraws(draws, `BattleMove ${move.id} 可用性未知: ${check.reason}`, firstOptions);
                }
                if (check.status !== 'available') {
                    unavailable.push({ moveId: move.id, reason: check.reason, chanceRoll: raw });
                    continue;
                }
                const effective = applyPriority(move, overrides);
                if (!finiteNonNegative(effective.priority)) {
                    return failDraws(draws, `BattleMove ${move.id} 的 fPriority 无效: ${effective.priority}`, firstOptions);
                }
                available.push(effective);
                lists.all.push(effective);
                for (const group of effective.groups) lists[group].push(effective);
            }
            const sortList = (list: BattleMoveDef[]) => [...list].sort((a, b) =>
                a.priority - b.priority || (originalIndex.get(a.id) ?? 0) - (originalIndex.get(b.id) ?? 0));
            const sorted: Record<keyof AISelectionOptions, BattleMoveDef[]> = {
                all: sortList(lists.all),
                approach: sortList(lists.approach),
                fallBack: sortList(lists.fallBack),
                offense: sortList(lists.offense),
                retreat: sortList(lists.retreat),
                position: sortList(lists.position),
                passive: sortList(lists.passive),
            };
            const pairOpt: AISelectionOptions = {
                all: sorted.all.map(moveLabel), approach: sorted.approach.map(moveLabel),
                fallBack: sorted.fallBack.map(moveLabel), offense: sorted.offense.map(moveLabel),
                retreat: sorted.retreat.map(moveLabel), position: sorted.position.map(moveLabel),
                passive: sorted.passive.map(moveLabel),
            };
            pairOptions[themId] = pairOpt;
            pairSorted[themId] = sorted;
            pairAvailable[themId] = available;
            if (!firstOptions) firstOptions = pairOpt;
        }
        options = firstOptions;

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
        let loc12: BattlePair | null = null;
        let loc13: BattlePair | null = null;
        let loc14 = false;
        let loc15 = false;
        let selectedPair: BattlePair | null = null;
        const targets: AISelectionTarget[] = [];
        const sameFactionExchanges: AISelectionSameFactionExchange[] = [];
        const baseFactions = input.baseFactions ?? data.creatures.baseFactions;
        const requiredFactions = [...baseFactions.keys()].sort((a, b) => a - b);
        let lastFactionRep = factionRep;
        let lastFactionRepRoll = 0;
        let lastFactionRepSkip = false;
        const factionRepFor = (opponent: BattleActor): number => {
            if (input.factionReps && input.factionReps[opponent.faction] != null) {
                return input.factionReps[opponent.faction];
            }
            if (opponent.faction === 0) return factionRep;
            return has(actor, 151) ? 0 : -100;
        };
        for (const entry of pre.opponents) {
            const pair = entry.pair;
            const opponent = entry.opponent;
            if (loc12 == null) loc12 = pair;
            if (opponent.faction !== actor.faction) loc12 = pair;
            if (opponent.faction === actor.faction) {
                if (opponent.id === 'player') {
                    return failDraws(draws, '同阵营玩家与 AI 互通信息尚未支持，暂不支持', options);
                }
                if (!opponent.asleep) {
                    moraleSituHidden += 0.5;
                    const opponentMap = input.factionRepMaps?.[opponent.creatureId ?? -1];
                    if (!opponentMap) {
                        return failDraws(draws, '同阵营 AI 缺少阵营声望映射，无法交换信息', options);
                    }
                    const before = factionMapRecord(opponentMap, requiredFactions);
                    const actorLeader = actor.leader ?? 0;
                    const opponentLeader = opponent.leader ?? 0;
                    for (const faction of requiredFactions) {
                        const actorRep = getFactionRepFromMap(input.factionRepMaps?.[actor.creatureId ?? -1] ?? new Map(), faction, has(actor, 151));
                        const oppRep = getFactionRepFromMap(opponentMap, faction, has(opponent, 151));
                        const averaged = (actorRep * actorLeader + oppRep * opponentLeader) / (actorLeader + opponentLeader);
                        opponentMap.set(faction, averaged);
                    }
                    sameFactionExchanges.push({
                        opponentId: opponent.id,
                        actorLeader,
                        opponentLeader,
                        opponentFactionRepBefore: before,
                        opponentFactionRepAfter: factionMapRecord(opponentMap, requiredFactions),
                    });
                    if ((opponent.leader ?? 0) > (actor.leader ?? 0) && opponent.moveId != null) {
                        const oppMove = data.battleMoves.find((m) => m.id === opponent.moveId);
                        if (oppMove?.groups.includes('passive')) {
                            loc14 = true;
                            loc13 = pair;
                        } else {
                            loc15 = true;
                        }
                        leaderFlag = false;
                    }
                }
                targets.push({
                    opponentId: opponent.id, faction: opponent.faction, sameFaction: true,
                    pairRange: pair.range, themSpotted: Boolean(pair.themSpotted), usSpotted: Boolean(pair.usSpotted),
                    factionRep: null, factionRepRoll: null, factionRepSkip: false,
                    morale: 0.5, moraleAdjusted: 0.5, score: 0.5, selected: false,
                    reason: opponent.asleep ? 'same-faction-asleep' : 'same-faction-ally',
                });
                continue;
            }
            const rep = factionRepFor(opponent);
            const roll = drawFlat(multi ? `faction-rep-flat:${opponent.id}` : 'faction-rep-flat');
            const skip = rep > 0.5 - roll;
            lastFactionRep = rep;
            lastFactionRepRoll = roll;
            lastFactionRepSkip = skip;
            if (skip) {
                moraleSituHidden += 0.1;
                opponents--;
                loc8++;
                if (loc13 == null) loc13 = pair;
                targets.push({
                    opponentId: opponent.id, faction: opponent.faction, sameFaction: false,
                    pairRange: pair.range, themSpotted: Boolean(pair.themSpotted), usSpotted: Boolean(pair.usSpotted),
                    factionRep: rep, factionRepRoll: roll, factionRepSkip: true,
                    morale: 0.5, moraleAdjusted: 0.5, score: 0.5, selected: false,
                    reason: 'faction-rep-skip',
                });
                continue;
            }
            let loc25 = 0.5;
            let loc26 = 0.5;
            if (pair.themSpotted) {
                loc25 = opponent.morale;
                if (has(actor, 151)) {
                    if (has(opponent, 401)) {
                        return failDraws(draws, '目标条件 401 的士气分支尚未支持', options);
                    }
                    loc25 += opponent.modeMorale ?? 0;
                }
                if (!pair.usSpotted) loc25--;
                if (pair.range > 0) loc26 = loc25 * 1 / pair.range;
                else loc26 = loc25;
            }
            const targetEntry: AISelectionTarget = {
                opponentId: opponent.id, faction: opponent.faction, sameFaction: false,
                pairRange: pair.range, themSpotted: Boolean(pair.themSpotted), usSpotted: Boolean(pair.usSpotted),
                factionRep: rep, factionRepRoll: roll, factionRepSkip: false,
                morale: loc25, moraleAdjusted: loc25, score: loc26, selected: false, reason: 'scored',
            };
            targets.push(targetEntry);
            if (selectedPair == null) {
                selectedPair = pair;
                loc10 = loc25;
                loc11 = loc26;
                targetEntry.selected = true;
            } else if (loc26 > loc11) {
                const previous = targets.find((t) => t.selected);
                if (previous) previous.selected = false;
                selectedPair = pair;
                loc10 = loc25;
                loc11 = loc26;
                targetEntry.selected = true;
            } else if (Math.abs(loc26 - loc11) <= 1e-12) {
                return failDraws(draws, `目标选择不唯一: ${selectedPair.them} 与 ${opponent.id} 评分相同`, options);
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
        const selectedEntry = pre.opponents.find((e) => e.pair === selectedPair) ?? pre.opponents[0];
        const selectedOpponent = selectedEntry.opponent;
        const selectedInverse = selectedEntry.inverse;
        const selectedCandidate = targets.find((t) => t.opponentId === selectedOpponent.id && !t.sameFaction && !t.factionRepSkip);
        const selectedFactionRep = selectedCandidate?.factionRep ?? factionRepFor(selectedOpponent);
        const targetMorale = selectedCandidate?.morale ?? 0.5;
        const targetMoraleAdjusted = selectedCandidate?.moraleAdjusted ?? 0.5;
        const targetScore = selectedCandidate?.score ?? 0.5;
        if (loc14 || (opponents <= 0 && !loc15)) {
            if (loc8 > 0) {
                passiveLeaderRetreat = true;
                selectedPair = loc13 ?? selectedPair;
            } else {
                forward = true;
                selectedPair = loc12 ?? selectedPair;
            }
        } else if (moraleSituHidden >= loc11 && selectedFactionRep <= 0) {
            hold = true;
        } else {
            forward = true;
        }
        const finalEntry = pre.opponents.find((e) => e.pair === selectedPair) ?? selectedEntry;
        const finalOpponent = finalEntry.opponent;
        const finalInverse = finalEntry.inverse;
        const finalOptions = pairOptions[finalOpponent.id] ?? options;
        const finalSorted = pairSorted[finalOpponent.id] ?? pairSorted[pre.opponents[0].opponent.id];
        if (finalOptions) options = finalOptions;
        if (forward) {
            if (!selectedPair.themSpotted) {
                if (!has(actor, 109)) position = true;
            } else if (finalOpponent.modeType === 0 && effectiveRange(finalInverse, finalOpponent) <= (finalOpponent.modeRange ?? -1)) {
                const standoffRoll = drawFlat(multi ? `melee-standoff-flat:${finalOpponent.id}` : 'melee-standoff-flat');
                if (has(finalOpponent, 143) || has(finalOpponent, 144) || has(finalOpponent, 145) ||
                    has(finalOpponent, 146) || has(finalOpponent, 148) || standoffRoll < 0.5) {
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
            } else if (effectiveRange(selectedPair, actor) <= (actor.modeRange ?? -1)) {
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
        let allForSelection = finalSorted.all;
        if (passiveLeaderRetreat) {
            if (finalSorted.passive.length > 0) {
                group = 'passive';
                selected = chooseFrom(finalSorted.passive, 'passive');
            } else {
                retreat = true;
            }
        } else {
            allForSelection = finalSorted.all.filter((move) => !move.groups.includes('passive'));
        }
        if (!selected) {
            if (position) {
                group = 'position';
                selected = chooseFrom(finalSorted.position, 'position');
            } else if (retreat) {
                if (finalSorted.retreat.length > 0) {
                    group = 'retreat';
                    selected = chooseFrom(finalSorted.retreat, 'retreat');
                } else {
                    group = 'fallBack';
                    selected = chooseFrom(finalSorted.fallBack, 'fallBack');
                }
            } else if (approach) {
                group = 'approach';
                selected = chooseFrom(finalSorted.approach, 'approach');
            } else if (offense) {
                group = 'offense';
                selected = chooseFrom(finalSorted.offense, 'offense');
            }
            if (!selected) {
                group = 'all';
                selected = chooseFrom(allForSelection, 'all');
            }
        }
        if (!selected && allForSelection.length > 0)
            return failDraws(draws, '没有可用的 AI BattleMove（权重池为空）', options);
        if (selected && !Number.isFinite(selected.order))
            return failDraws(draws, `BattleMove ${selected.id} 的 fOrder 无效`, options);
        if (!Number.isFinite(moraleSituHidden) || !Number.isFinite(moraleSitu) || !Number.isFinite(loc11)) {
            return failDraws(draws, 'AI 士气或目标评分不是有限数值', options);
        }
        const selectedTarget = targets.find((t) => t.opponentId === finalOpponent.id);
        if (selectedTarget) selectedTarget.selected = true;
        const availableForFinal = pairAvailable[finalOpponent.id]?.map((m) => m.id) ?? [];
        const noActionReason = selected ? undefined : availableForFinal.length === 0
            ? '全部 BattleMove 不可用，按原版 GetBattleMove2 保留 m_objMove=null'
            : '可用 BattleMove 均为被动且未进入被动撤退，按原版保留 m_objMove=null';
        const selection: AISelectionResult = {
            creatureId: input.creature.id, actorId, targetId: finalOpponent.id,
            activity: '?', leaderFlag,
            modeId: equipment.equippedAttackMode!.modeId, modeType: equipment.equippedAttackMode!.type,
            modeRange: equipment.equippedAttackMode!.range, modeItemUid: equipment.equippedAttackMode!.itemUid,
            modeMorale, morale, moraleHidden, moraleSitu, moraleSituHidden,
            hiddenRollRaw, hiddenRollMid, hiddenJitter,
            opponents, combatants, factionRep: lastFactionRep, factionRepRoll: lastFactionRepRoll,
            factionRepSkip: lastFactionRepSkip,
            targetMorale, targetMoraleAdjusted, targetScore,
            pairRange: selectedPair.range, effectiveRange: effectiveRange(selectedPair, actor),
            pairThemSpotted: Boolean(selectedPair.themSpotted), pairUsSpotted: Boolean(selectedPair.usSpotted),
            flags: { forward, hold, passiveLeaderRetreat, offense, position, retreat, approach },
            group, moveId: selected ? selected.id : null, moveName: selected ? selected.name : '无行动',
            moveOrder: selected ? selected.order : 0.5,
            movePriority: selected ? selected.priority : 0,
            moveChanceType: selected ? [...selected.chanceType] as [number, number, number] : [0, 0, 0],
            ...(selected ? {} : { noAction: {
                reason: noActionReason!,
                conditions: [...actor.conditions],
                targetConditions: [...finalOpponent.conditions],
                availableMoves: availableForFinal,
                unavailable: [...unavailable],
            } }),
            lastFailUpdated: forward, options: finalOptions ?? options!,
            pairOptions, targets, sameFactionExchanges, unavailable, draws: [...draws],
            ...(sleepMeta ? { sleep: sleepMeta } : {}),
        };
        return { ok: true, selection };
    } catch (error) {
        return failDraws(draws, error instanceof Error ? error.message : String(error), options);
    }
}
