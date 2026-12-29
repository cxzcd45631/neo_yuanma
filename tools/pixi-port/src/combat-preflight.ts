import type { AttackModeDef } from './creature-data';
import type { GameData } from './game-data';
import type { InventorySystem } from './inventory';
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
