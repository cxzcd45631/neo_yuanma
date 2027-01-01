import type { AttackModeDef } from './creature-data';
import type { GameData } from './game-data';
import type { InventorySystem, ItemInstance } from './inventory';
import { INV_SLOT_ORDER } from './inventory';
import { chargeSupplyForInstance } from './loot';
import type { MapCreature } from './creature-world';
import type { HexTile } from './world-core';

// Source attack moves: data/battlemoves.xml 90.33 and 90.41. These
// requirements are preflight-only; none of the move consequences are applied.
const ATTACK_MOVE_REQUIREMENTS = {
    0: { id: '90.33', minRange: -1, minCharges: 1,
        forbiddenConditions: [188, 158, 143, 144, 148, 145, 146, 390, 464] },
    1: { id: '90.41', minRange: 1, minCharges: 1,
        forbiddenConditions: [188, 158, 144, 148, 145, 146] },
} as const;

// Only read-only combat prerequisites. A map creature has no settled equipment,
// defense, wounds, battle move or corpse inventory; a positive preview is NOT a hit.
export type PlayerAttackMode = {
    key: string;
    id: number;
    name: string;
    image: string;
    type: number;
    range: number;
    damageCut: number;
    damageBlunt: number;
    penetration: number;
    morale: number;
    itemUid: number | null;
    chargeProfileIds: number[];
    chargesLeft: number | null; // null means the charge profile cannot be proven
    attackerConditions: [number, number][]; // consequences only; never a loading requirement
};

function linkedMode(data: GameData, inv: InventorySystem, def: AttackModeDef, itemUid: number | null): PlayerAttackMode {
    let chargesLeft: number | null = def.chargeProfileIds.length ? -1 : null;
    if (def.chargeProfileIds.length) {
        const supply = itemUid == null ? null : chargeSupplyForInstance(inv, itemUid);
        for (const id of def.chargeProfileIds) {
            const cp = data.chargeProfiles.get(id);
            if (!cp || !supply || !Number.isInteger(cp.perUse) || cp.perUse < 0 || cp.degrade ||
                cp.perHour !== 0 || cp.perHex !== 0 || cp.perHourEquipped !== 0) {
                chargesLeft = null;
                break;
            }
            if (cp.perUse === 0) continue;
            const count = Math.floor((supply.get(cp.itemId)?.count ?? 0) / cp.perUse);
            chargesLeft = chargesLeft === -1 ? count : Math.min(chargesLeft!, count);
        }
        if (chargesLeft === -1) chargesLeft = 0; // AttackMode.ChargesLeft, all zero-quantity profiles
    }
    return {
        key: itemUid == null ? `base:${def.id}` : `item:${itemUid}:${def.id}`,
        id: def.id, name: def.name, image: def.image, type: def.type, range: def.range,
        damageCut: def.damageCut, damageBlunt: def.damageBlunt, penetration: def.penetration,
        morale: def.morale, itemUid, chargeProfileIds: [...def.chargeProfileIds], chargesLeft,
        attackerConditions: def.attackerConditions.map(([id, chance]) => [id, chance]),
    };
}

// Creature.Initialize base modes, then GUIInventorySlot's aAttackModes entries
// for the actual equipped slot. An item in a bag or on the ground grants no mode.
export function playerAttackModes(data: GameData, inv: InventorySystem): PlayerAttackMode[] {
    const modes: PlayerAttackMode[] = [];
    for (const id of data.creatures.templates.get(23)?.attackModeIds ?? []) {
        const def = data.creatures.attackModes.get(id);
        if (def) modes.push(linkedMode(data, inv, def, null));
    }
    for (const slot of INV_SLOT_ORDER) {
        for (const uid of inv.slotItems(slot)) {
            const item = inv.items.get(uid);
            if (!item || !item.equipped || item.slotIndex !== slot) continue;
            for (const [allowedSlot, id] of data.creatures.itemAttackModes.get(item.defId) ?? []) {
                if (allowedSlot !== slot) continue;
                const def = data.creatures.attackModes.get(id);
                if (def) modes.push(linkedMode(data, inv, def, uid));
            }
        }
    }
    return modes;
}

export type CombatPreview = {
    settled: false;
    action: 'attack' | 'retreat';
    creatureId: number;
    templateId: number;
    modeKey: string | null;
    modeId: number | null;
    requestedModeId: number | null;
    moveId: string | null;
    canSeeTarget: boolean;
    ap: number;
    combatHoursIfResolved: number;
    // CombatPair.nRange is an intra-hex randomized distance, NOT hexDistance.
    pairRange: { min: number; max: number; sampled: number | null; effectiveMin: number; effectiveMax: number; verdict: 'in' | 'out' | 'unknown' };
    reasonCode: 'missing-tool' | 'move-unresolved' | 'move-unavailable' | 'no-ap' | 'not-detected' | 'out-of-range' | 'range-unresolved' |
        'no-ammo' | 'charge-unresolved' | 'equipment-unresolved' | 'retreat-unresolved';
    reason: string;
};

export function previewCombat(input: {
    creature: MapCreature;
    battleTile: HexTile;
    mode: PlayerAttackMode | null;
    requestedModeId?: number;
    action: 'attack' | 'retreat';
    ap: number;
    canSeeTarget: boolean;
    hasRangedTraining: boolean; // Creature.HasCondition(87), CombatPair.EffectiveRange
    playerConditions: ReadonlySet<number>;
    pairRoll?: number; // optional deterministic probe only; never commit a sampled encounter
}): CombatPreview {
    const { creature, battleTile: tile, mode } = input;
    const move = mode?.type === 0 || mode?.type === 1 ? ATTACK_MOVE_REQUIREMENTS[mode.type] : null;
    const lo = tile.type.minRange;
    const hi = tile.type.maxRange;
    const valid = Number.isFinite(lo) && Number.isFinite(hi) && lo >= 0 && hi >= lo;
    const sampled = valid && input.pairRoll != null && Number.isFinite(input.pairRoll) &&
        input.pairRoll >= 0 && input.pairRoll < 1 ? Math.trunc(lo + input.pairRoll * (hi - lo)) : null;
    // int(min + Math.random()*(max-min)) spans [trunc(min), ceil(max)-1].
    const min = valid ? Math.trunc(lo) : 0;
    const max = valid ? (hi === lo ? Math.trunc(lo) : Math.max(min, Math.ceil(hi) - 1)) : 0;
    const factor = mode?.type === 1 && !input.hasRangedTraining ? 2 : 1;
    const effectiveMin = (sampled ?? min) * factor;
    const effectiveMax = (sampled ?? max) * factor;
    const verdict = !valid || !mode ? 'unknown' :
        (move && effectiveMax < move.minRange) || effectiveMin > mode.range ? 'out' :
        (move && effectiveMin < move.minRange) || effectiveMax > mode.range ? 'unknown' : 'in';
    let reasonCode: CombatPreview['reasonCode'];
    let reason: string;
    if (input.action === 'retreat') {
        reasonCode = 'retreat-unresolved';
        reason = '撤退依赖 CombatPair.CheckRetreat、AI 行动与事件结算';
    } else if (!mode) {
        reasonCode = 'missing-tool';
        reason = '所选攻击模式没有对应的基础模式或已装备工具';
    } else if (!move) {
        reasonCode = 'move-unresolved';
        reason = '攻击模式类型没有对应可证明的原版普通攻击行动';
    } else if (!(input.ap > 0) || !Number.isFinite(input.ap)) {
        reasonCode = 'no-ap';
        reason = '玩家当前无可用地图行动点，不能通过地图接触入口';
    } else if (move.forbiddenConditions.some((id) => input.playerConditions.has(id))) {
        reasonCode = 'move-unavailable';
        reason = `战斗行动 ${move.id} 的玩家前置条件不满足`;
    } else if (!input.canSeeTarget) {
        reasonCode = 'not-detected';
        reason = '尚未侦测目标；接触后的视野/行动不可安全推定';
    } else if (verdict === 'out') {
        reasonCode = 'out-of-range';
        reason = 'CombatPair 有效距离超出当前攻击模式射程或不满足远程最小距离';
    } else if (mode.chargeProfileIds.length && (mode.chargesLeft ?? 0) < move.minCharges && mode.chargesLeft !== null) {
        reasonCode = 'no-ammo';
        reason = '攻击模式没有足够的原版充能配置所需弹药/充能物';
    } else if (mode.chargeProfileIds.length && mode.chargesLeft === null) {
        reasonCode = 'charge-unresolved';
        reason = '攻击模式充能配置无法可靠核对';
    } else if (verdict === 'unknown') {
        reasonCode = 'range-unresolved';
        reason = '原版 Battle 尚未创建，CombatPair 随机距离尚未抽取/地块距离无效';
    } else {
        reasonCode = 'equipment-unresolved';
        reason = '仅通过前置条件；敌人装备、AI 行动、伤口及战后掉落未结算';
    }
    return {
        settled: false, action: input.action, creatureId: creature.id, templateId: creature.templateId,
        modeKey: mode?.key ?? null, modeId: mode?.id ?? null, requestedModeId: input.requestedModeId ?? null,
        moveId: move?.id ?? null,
        canSeeTarget: input.canSeeTarget,
        ap: input.ap, combatHoursIfResolved: 0.01,
        pairRange: { min, max, sampled, effectiveMin, effectiveMax, verdict }, reasonCode, reason,
    };
}

// AttackMode.GetWoundLevel and DM.Rand(RAND_MID), *not* a wound settlement.
// Caller supplies actual attacker AttDmgMult and two raw RNG draws, cut then blunt.
export function sampleWoundLevel(mode: Pick<PlayerAttackMode, 'type' | 'damageCut' | 'damageBlunt'>,
    attackerDamageMultiplier: number, cutRoll: number, bluntRoll: number): { cut: number; blunt: number } {
    const mid = (r: number) => 0.5 + 0.5 * (2 * r - 1) ** 3;
    const multiplier = mode.type === 0 ? attackerDamageMultiplier : 1;
    return { cut: mid(cutRoll) * mode.damageCut * multiplier,
        blunt: mid(bluntRoll) * mode.damageBlunt * multiplier };
}


export type PlayerAttackValidationIssue = { code: string; detail: string };
export type PlayerChargeValidation = {
    profileId: number;
    itemId: string;
    itemExists: boolean;
    perUse: number;
    degrade: boolean;
    required: number;
    available: number;
    afterUse: number;
    loaded: boolean;
    resolution: 'known' | 'unsupported';
    issues: string[];
};
export type PlayerAttackModeValidation = {
    modeKey: string | null;
    modeId: number | null;
    source: 'base' | 'item' | 'missing';
    itemUid: number | null;
    itemDefId: string | null;
    itemName: string | null;
    itemSlot: number | null;
    expectedSlots: number[];
    durability: {
        current: number;
        degradePerUse: number;
        degradeCount: number;
        afterAttack: number;
        wouldBreak: boolean;
        properties: number[];
        degradeIndex: number;
    } | null;
    charges: PlayerChargeValidation[];
    chargesLeft: number | null;
    loaded: boolean | null;
    attackerConditions: [number, number][];
    resolution: 'known' | 'unknown' | 'unsupported';
    issues: PlayerAttackValidationIssue[];
    canAttack: boolean;
    reason: string;
};

// Read-only validation of the player's current attack mode against the real
// inventory instance: equipped slot linkage, XML mode/charge profile/item
// definitions, ammo/charge counts and weapon durability after the attack's
// UseDegrade calls. This is a readiness audit; it never draws RNG or settles
// a hit, discharge, degrade replacement or target wound.
export function validatePlayerAttackMode(input: {
    data: GameData;
    inv: InventorySystem;
    mode: PlayerAttackMode | null;
    playerConditions: ReadonlySet<number>;
}): PlayerAttackModeValidation {
    const { data, inv, mode, playerConditions } = input;
    const issues: PlayerAttackValidationIssue[] = [];
    const unsupported = new Set<string>();
    const unknown = new Set<string>();
    const add = (code: string, detail: string, kind: 'unsupported' | 'unknown' | 'known' = 'unsupported') => {
        issues.push({ code, detail });
        if (kind === 'unsupported') unsupported.add(code);
        else if (kind === 'unknown') unknown.add(code);
    };
    const empty = (reason: string): PlayerAttackModeValidation => ({
        modeKey: mode?.key ?? null, modeId: mode?.id ?? null, source: 'missing',
        itemUid: null, itemDefId: null, itemName: null, itemSlot: null, expectedSlots: [],
        durability: null, charges: [], chargesLeft: null, loaded: null,
        attackerConditions: [], resolution: 'unsupported', issues, canAttack: false, reason,
    });
    if (!mode) {
        add('mode-missing', '当前没有可校验的玩家攻击模式');
        return empty('没有可校验的玩家攻击模式');
    }
    const modeDef = data.creatures.attackModes.get(mode.id);
    if (!modeDef) {
        add('attack-mode-missing', `attackmodes.xml 缺少模式 ${mode.id}`);
        return empty(`攻击模式 ${mode.id} 的 XML 定义缺失`);
    }
    const attackerConditions = mode.attackerConditions.map(([id, chance]) => [id, chance] as [number, number]);
    for (const [id, chance] of attackerConditions) {
        if (!data.conditions.has(id)) add('attacker-condition-missing', `攻击模式 ${mode.id} 引用的条件 ${id} 未定义`);
        if (!Number.isFinite(chance)) add('attacker-condition-chance-invalid', `攻击模式 ${mode.id} 条件 ${id} 概率无效`);
    }
    let source: 'base' | 'item' = mode.itemUid == null ? 'base' : 'item';
    let item: ItemInstance | null = null;
    let itemDefId: string | null = null;
    let itemName: string | null = null;
    let itemSlot: number | null = null;
    let expectedSlots: number[] = [];
    let durability: PlayerAttackModeValidation['durability'] = null;
    let charges: PlayerChargeValidation[] = [];
    let chargesLeft: number | null = 0;
    let loaded: boolean | null = true;
    if (source === 'base') {
        const template = data.creatures.templates.get(23);
        if (!template || !template.attackModeIds.includes(mode.id)) {
            add('base-mode-unlinked', `玩家模板 23 未包含基础模式 ${mode.id}`);
        }
        if (modeDef.chargeProfileIds.length > 0) {
            add('base-mode-charge-unresolved', `基础模式 ${mode.id} 需要充能配置但无关联物品实例`);
            chargesLeft = null;
            loaded = null;
        }
    } else {
        const uid = mode.itemUid!;
        item = inv.items.get(uid) ?? null;
        if (!item) {
            add('item-missing', `攻击模式 ${mode.id} 关联物品 uid=${uid} 已不存在`);
        } else {
            itemDefId = item.defId;
            itemName = item.def.name;
            itemSlot = item.slotIndex;
            if (!item.equipped || item.slotIndex == null) {
                add('item-not-equipped', `物品 ${item.defId}(uid=${uid}) 未实际装备在槽位`);
            }
            const pairs = data.creatures.itemAttackModes.get(item.defId) ?? [];
            expectedSlots = pairs.filter(([, id]) => id === mode.id).map(([slot]) => slot);
            if (!pairs.some(([slot, id]) => id === mode.id && slot === item!.slotIndex)) {
                add('mode-not-linked', `物品 ${item.defId}(uid=${uid}) 当前槽位 ${item.slotIndex ?? 'none'} 未链接模式 ${mode.id}`);
            }
            const current = Number.isFinite(item.durability) ? item.durability : 1;
            const degradePerUse = item.def.degradePerUse;
            const noDoubleDegrade = (mode.type === 0 && playerConditions.has(50)) ||
                (mode.type === 1 && playerConditions.has(87));
            const degradeCount = 1 + (noDoubleDegrade ? 0 : 1);
            const afterAttack = current - degradePerUse * degradeCount;
            const wouldBreak = afterAttack <= 0;
            const properties = [...item.def.properties];
            const degradeIndex = properties.includes(82) ? 1 : 0;
            durability = { current, degradePerUse, degradeCount, afterAttack, wouldBreak,
                properties, degradeIndex };
            if (wouldBreak) {
                add('weapon-break-pending', `物品 ${item.defId}(uid=${uid}) 攻击后耐久 ${afterAttack} <= 0，将在 EndTurn 执行 ReplaceDegradedItem 替换`, 'known');
            }
        }
        if (!item) {
            chargesLeft = null;
            loaded = null;
        } else {
            const supply = chargeSupplyForInstance(inv, item.uid);
            for (const id of modeDef.chargeProfileIds) {
                const cp = data.chargeProfiles.get(id);
                if (!cp) {
                    add('charge-profile-missing', `模式 ${mode.id} 引用的充能配置 ${id} 缺失`);
                    charges.push({ profileId: id, itemId: '', itemExists: false, perUse: 0, degrade: false,
                        required: 0, available: 0, afterUse: 0, loaded: false, resolution: 'unsupported',
                        issues: ['charge-profile-missing'] });
                    continue;
                }
                const itemExists = data.items.has(cp.itemId);
                const cpIssues: string[] = [];
                let cpUnsupported = false;
                if (!itemExists) {
                    add('charge-item-missing', `充能配置 ${id} 引用的物品 ${cp.itemId} 定义缺失`);
                    cpIssues.push('charge-item-missing');
                    cpUnsupported = true;
                }
                const required = cp.perUse;
                const supplyEntry = supply.get(cp.itemId);
                const available = cp.degrade
                    ? (supplyEntry?.durability ?? 0)
                    : (supplyEntry?.count ?? 0);
                const loadedProfile = required <= 0 || available >= required;
                if (cp.degrade && required > 0) {
                    add('charge-degrade-unresolved', `充能配置 ${id} 的 bDegrade=1 放电/转移分支尚未接入战斗结算`);
                    cpIssues.push('charge-degrade-unresolved');
                    cpUnsupported = true;
                }
                if (!loadedProfile) {
                    add('insufficient-charges', `充能配置 ${id} 需要 ${required} 个 ${cp.itemId}，实际可用 ${available}`, 'known');
                    cpIssues.push('insufficient-charges');
                }
                charges.push({ profileId: id, itemId: cp.itemId, itemExists, perUse: cp.perUse,
                    degrade: cp.degrade, required, available, afterUse: available - required,
                    loaded: loadedProfile, resolution: cpUnsupported ? 'unsupported' : 'known',
                    issues: cpIssues });
            }
            if (charges.some((c) => c.resolution === 'unsupported')) {
                chargesLeft = null;
                loaded = null;
            } else {
                loaded = charges.every((c) => c.loaded);
                const requiredCharges = charges.filter((c) => c.required > 0);
                chargesLeft = requiredCharges.length === 0 ? 0 :
                    Math.min(...requiredCharges.map((c) => Math.floor(c.available / c.required)));
            }
        }
    }
    const resolution: PlayerAttackModeValidation['resolution'] = unsupported.size > 0 ? 'unsupported' :
        unknown.size > 0 ? 'unknown' : 'known';
    const canAttack = resolution === 'known' && loaded === true && !unsupported.size;
    let reason: string;
    if (unsupported.size > 0) {
        const first = issues.find((i) => unsupported.has(i.code));
        reason = first ? `攻击模式校验失败: ${first.detail}` : '攻击模式校验失败';
    } else if (unknown.size > 0) {
        const first = issues.find((i) => unknown.has(i.code));
        reason = first ? `攻击模式分支未结算: ${first.detail}` : '攻击模式分支未结算';
    } else if (loaded === false) {
        reason = '攻击模式充能/弹药不足，无法攻击';
    } else if (durability?.wouldBreak) {
        reason = '攻击模式校验通过（攻击后武器耐久耗尽，EndTurn 执行损坏替换）';
    } else {
        reason = '攻击模式校验通过（仅就绪审计，不表示命中或结算）';
    }
    return {
        modeKey: mode.key, modeId: mode.id, source, itemUid: mode.itemUid,
        itemDefId, itemName, itemSlot, expectedSlots, durability,
        charges, chargesLeft, loaded, attackerConditions,
        resolution, issues, canAttack, reason,
    };
}
