import type { AttackModeDef } from './creature-data';
import { mapCreatureEquipmentReadOnly, type CreatureEquipmentMapping } from './creature-equipment';
import type { GameData } from './game-data';
import type { InventorySystem } from './inventory';
import { descendantUids } from './loot';

export type DegradeRecord = { uid: number; defId: string; before: number; after: number };

// ItemInstance.UseDegrade: components degrade first, then self; clamp to 0 and
// NaN resets to 1. Stage 8 preflights no break replacement branch.
export function degradeItemUse(inv: InventorySystem, uid: number): DegradeRecord[] {
    const item = inv.items.get(uid);
    if (!item) return [];
    const records: DegradeRecord[] = [];
    for (const compUid of [...item.components]) records.push(...degradeItemUse(inv, compUid));
    const before = Number.isFinite(item.durability) ? item.durability : 1;
    item.durability = before - item.def.degradePerUse;
    if (!Number.isFinite(item.durability)) item.durability = 1;
    if (item.durability <= 0) item.durability = 0;
    records.push({ uid, defId: item.defId, before, after: item.durability });
    return records;
}

export type ChargeDischargeResult = {
    removed: { uid: number; defId: string }[];
    profiles: { profileId: number; itemId: string; required: number; removed: number[] }[];
};

// Strict preflight for AttackMode.Discharge/ItemInstance.Discharge branches
// used by attack modes: non-degrade, per-use-only charge profiles held inside
// the equipped item. Returns null when fully supported.
export function checkModeChargeSupply(data: GameData, inv: InventorySystem, itemUid: number | null,
    mode: AttackModeDef): string | null {
    if (mode.chargeProfileIds.length === 0) return null;
    if (itemUid == null) return '基础模式需要充能配置但没有关联物品实例';
    const item = inv.items.get(itemUid);
    if (!item) return '攻击模式关联物品不存在';
    for (const profileId of mode.chargeProfileIds) {
        const cp = data.chargeProfiles.get(profileId);
        if (!cp) return `充能配置 ${profileId} 缺失`;
        if (cp.degrade) return `充能配置 ${profileId} 的 bDegrade=1 放电替换未结算`;
        if (cp.perHour !== 0 || cp.perHourEquipped !== 0 || cp.perHex !== 0)
            return `充能配置 ${profileId} 含时间/格数消耗，攻击放电分支未结算`;
        if (!Number.isInteger(cp.perUse) || cp.perUse < 0)
            return `充能配置 ${profileId} 的 perUse 非法`;
        if (cp.perUse === 0) continue;
        if (cp.itemId === item.defId) return `充能配置 ${profileId} 指向武器自身，未结算`;
        const targets = descendantUids(inv, itemUid).filter((uid) => inv.items.get(uid)?.defId === cp.itemId);
        if (targets.length < cp.perUse)
            return `充能配置 ${profileId} 需要 ${cp.perUse} 个 ${cp.itemId}，物品内仅有 ${targets.length} 个`;
        for (const uid of targets.slice(0, cp.perUse)) {
            const blocker = inv.consumeBlocker(uid);
            if (blocker) return `充能物品 ${cp.itemId}(uid=${uid}) 无法消耗: ${blocker.message}`;
        }
    }
    return null;
}

export function dischargeModeCharges(data: GameData, inv: InventorySystem, itemUid: number,
    mode: AttackModeDef): ChargeDischargeResult {
    const item = inv.items.get(itemUid);
    if (!item) throw Error('攻击模式关联物品不存在');
    const removed: { uid: number; defId: string }[] = [];
    const profiles: { profileId: number; itemId: string; required: number; removed: number[] }[] = [];
    for (const profileId of mode.chargeProfileIds) {
        const cp = data.chargeProfiles.get(profileId);
        if (!cp) throw Error(`充能配置 ${profileId} 缺失`);
        if (cp.degrade) throw Error(`充能配置 ${profileId} 的 bDegrade=1 放电替换未结算`);
        if (cp.perHour !== 0 || cp.perHourEquipped !== 0 || cp.perHex !== 0)
            throw Error(`充能配置 ${profileId} 含时间/格数消耗，攻击放电分支未结算`);
        if (!Number.isInteger(cp.perUse) || cp.perUse < 0)
            throw Error(`充能配置 ${profileId} 的 perUse 非法`);
        if (cp.perUse === 0) continue;
        if (cp.itemId === item.defId) throw Error(`充能配置 ${profileId} 指向武器自身，未结算`);
        const removedIds: number[] = [];
        for (let i = 0; i < cp.perUse; i++) {
            const targets = descendantUids(inv, itemUid).filter((uid) => inv.items.get(uid)?.defId === cp.itemId);
            if (targets.length === 0) throw Error(`充能配置 ${profileId} 的 ${cp.itemId} 不足`);
            const uid = targets[0];
            const blocker = inv.consumeBlocker(uid);
            if (blocker) throw Error(`充能物品 ${cp.itemId}(uid=${uid}) 无法消耗: ${blocker.message}`);
            if (!inv.consumeInstance(uid)) throw Error(`充能物品 ${cp.itemId}(uid=${uid}) 消耗失败`);
            removedIds.push(uid);
            removed.push({ uid, defId: cp.itemId });
        }
        profiles.push({ profileId, itemId: cp.itemId, required: cp.perUse, removed: removedIds });
    }
    return { removed, profiles };
}

function hasPositiveChanceTreasure(table: CreatureEquipmentMapping['treasure']): boolean {
    return table.groups.some((group) => group.entries.some((entry) =>
        entry.chance > 0 || (entry.nested ? hasPositiveChanceTreasure(entry.nested) : false)));
}

// Stage 8 only settles targets whose template treasure table cannot create
// equipment/armor (e.g. template 1 -> blank table 3), so no armor/item branch
// is silently skipped.
export function checkSettledBlankEquipment(data: GameData, templateId: number): string | null {
    const mapping = mapCreatureEquipmentReadOnly(data, templateId);
    if (!mapping) return '目标模板不存在，无法解析装备映射';
    if (mapping.resolution !== 'known')
        return `目标模板 ${templateId} 的装备映射未解析(${mapping.resolution})`;
    if (mapping.itemModes.length > 0)
        return `目标模板 ${templateId} 存在未实例化的初始装备/攻击模式`;
    if (hasPositiveChanceTreasure(mapping.treasure))
        return `目标模板 ${templateId} 的初始宝物表存在未实例化装备/护甲`;
    return null;
}

export type PairConditionMechanic = 'attack' | 'discharge' | 'scatter-missile' | 'trip' | 'faction-rep' |
    'change-range' | 'change-range-all' | 'deferred' | 'missing';

export function pairConditionMechanic(data: GameData, id: number): PairConditionMechanic {
    if (id <= 0) return 'deferred';
    const def = data.conditions.get(id);
    if (!def) return 'missing';
    if (def.fieldNames.includes('Attack')) return 'attack';
    if (def.fieldNames.includes('Discharge')) return 'discharge';
    if (def.fieldNames.includes('ScatterMissile')) return 'scatter-missile';
    if (def.fieldNames.includes('Trip')) return 'trip';
    if (def.fieldNames.includes('ChangeRange')) return 'change-range';
    if (def.fieldNames.includes('ChangeRangeAll')) return 'change-range-all';
    if (def.effects.some((e) => e.method === 'ChangeFactionRep')) return 'faction-rep';
    return 'deferred';
}
