import type { AttackModeDef } from './creature-data';
import type { ChargeProfileDef, GameData, TreasureEntry } from './game-data';

export type MappedChargeProfile = ChargeProfileDef & { exists: boolean; itemExists: boolean };

export type MappedAttackMode = {
    modeId: number;
    name: string;
    type: number;
    range: number;
    damageCut: number;
    damageBlunt: number;
    totalDamage: number;
    penetration: number;
    morale: number;
    chargeProfileIds: number[];
    chargeProfiles: MappedChargeProfile[];
    source: 'base' | 'item';
    itemId: string | null;
    itemName: string | null;
    slotIndex: number | null;
};

export type MappedItemAttackMode = {
    slotIndex: number;
    modeId: number;
    exists: boolean;
    mode: MappedAttackMode | null;
};

export type MappedTreasureEntry = {
    id: string;
    chance: number;
    amountMin: number;
    amountMax: number;
    kind: 'item' | 'nested' | 'missing';
    itemId: string | null;
    itemName: string | null;
    itemWeight: number | null;
    itemTreasureId: number | null;
    componentId: number | null;
    chargeProfileIds: number[];
    attackModes: MappedItemAttackMode[];
    nested: MappedTreasureTable | null;
};

export type MappedTreasureTable = {
    requestedId: string;
    resolvedId: string;
    fallback: boolean;
    name: string;
    flags: { nested: boolean; suppress: boolean; identify: boolean };
    depth: number;
    unresolvedReason: string | null;
    groups: { groupIndex: number; entries: MappedTreasureEntry[] }[];
};

export type MappedLeafItem = {
    itemId: string;
    itemName: string;
    paths: string[][];
    chargeProfileIds: number[];
    attackModes: MappedItemAttackMode[];
};

export type CreatureEquipmentMapping = {
    templateId: number;
    name: string;
    treasureIdRequested: number;
    treasureIdResolved: number;
    treasureFallback: boolean;
    treasure: MappedTreasureTable;
    baseModes: MappedAttackMode[];
    itemModes: MappedAttackMode[];
    leafItems: MappedLeafItem[];
    chargeProfiles: MappedChargeProfile[];
    templateBase151Chance: number | null;
    requiresCondition151: true;
    templateGuaranteed151: boolean;
    equipmentUnresolved: true;
    itemsCreated: 0;
    rollsConsumed: 0;
};

function mappedProfile(data: GameData, id: number): MappedChargeProfile {
    const cp = data.chargeProfiles.get(id);
    if (!cp) return { id, itemId: '', perUse: 0, perHour: 0, perHourEquipped: 0, perHex: 0,
        degrade: false, exists: false, itemExists: false };
    return { ...cp, exists: true, itemExists: data.items.has(cp.itemId) };
}

function mappedMode(data: GameData, def: AttackModeDef, source: 'base' | 'item',
    itemId: string | null, itemName: string | null, slotIndex: number | null): MappedAttackMode {
    return {
        modeId: def.id, name: def.name, type: def.type, range: def.range,
        damageCut: def.damageCut, damageBlunt: def.damageBlunt,
        totalDamage: def.damageCut + def.damageBlunt,
        penetration: def.penetration, morale: def.morale,
        chargeProfileIds: [...def.chargeProfileIds],
        chargeProfiles: def.chargeProfileIds.map((id) => mappedProfile(data, id)),
        source, itemId, itemName, slotIndex,
    };
}

type CollectState = {
    leafItems: Map<string, MappedLeafItem>;
    itemModes: Map<string, MappedAttackMode>;
    chargeProfiles: Map<number, MappedChargeProfile>;
};

function collectModeProfiles(state: CollectState, mode: MappedAttackMode): void {
    for (const cp of mode.chargeProfiles) state.chargeProfiles.set(cp.id, cp);
}

function mapEntry(data: GameData, entry: TreasureEntry, path: string[], depth: number,
    seen: Set<string>, state: CollectState): MappedTreasureEntry {
    const base = { id: entry.id, chance: entry.chance, amountMin: entry.amountMin, amountMax: entry.amountMax };
    if (!entry.id.includes('.')) {
        if (depth > 16) {
            return { ...base, kind: 'nested', itemId: null, itemName: null, itemWeight: null,
                itemTreasureId: null, componentId: null, chargeProfileIds: [], attackModes: [],
                nested: { requestedId: entry.id, resolvedId: entry.id, fallback: false, name: '',
                    flags: { nested: false, suppress: false, identify: false }, depth: depth + 1,
                    unresolvedReason: 'treasure nesting depth > 16', groups: [] } };
        }
        if (seen.has(entry.id)) {
            return { ...base, kind: 'nested', itemId: null, itemName: null, itemWeight: null,
                itemTreasureId: null, componentId: null, chargeProfileIds: [], attackModes: [],
                nested: { requestedId: entry.id, resolvedId: entry.id, fallback: false, name: '',
                    flags: { nested: false, suppress: false, identify: false }, depth: depth + 1,
                    unresolvedReason: 'treasure cycle detected', groups: [] } };
        }
        const nested = mapTable(data, entry.id, [...path, entry.id], depth + 1, new Set([...seen, entry.id]), state);
        return { ...base, kind: nested.unresolvedReason === 'treasure table missing' ? 'missing' : 'nested',
            itemId: null, itemName: null, itemWeight: null, itemTreasureId: null, componentId: null,
            chargeProfileIds: [], attackModes: [], nested };
    }
    const item = data.items.get(entry.id);
    if (!item) {
        return { ...base, kind: 'missing', itemId: entry.id, itemName: null, itemWeight: null,
            itemTreasureId: null, componentId: null, chargeProfileIds: [], attackModes: [], nested: null };
    }
    const pairs = data.creatures.itemAttackModes.get(entry.id) ?? [];
    const attackModes: MappedItemAttackMode[] = pairs.map(([slotIndex, modeId]) => {
        const def = data.creatures.attackModes.get(modeId);
        if (!def) return { slotIndex, modeId, exists: false, mode: null };
        const mode = mappedMode(data, def, 'item', entry.id, item.name, slotIndex);
        collectModeProfiles(state, mode);
        state.itemModes.set(`${entry.id}:${slotIndex}:${modeId}`, mode);
        return { slotIndex, modeId, exists: true, mode };
    });
    for (const id of item.chargeProfileIds) state.chargeProfiles.set(id, mappedProfile(data, id));
    const existing = state.leafItems.get(entry.id);
    if (existing) existing.paths.push(path);
    else state.leafItems.set(entry.id, { itemId: entry.id, itemName: item.name, paths: [path],
        chargeProfileIds: [...item.chargeProfileIds], attackModes });
    return { ...base, kind: 'item', itemId: entry.id, itemName: item.name, itemWeight: item.weight,
        itemTreasureId: item.treasureId, componentId: item.componentId,
        chargeProfileIds: [...item.chargeProfileIds], attackModes, nested: null };
}

function mapTable(data: GameData, requestedId: string, path: string[], depth: number,
    seen: Set<string>, state: CollectState): MappedTreasureTable {
    const requested = String(requestedId);
    const fallback = !data.treasures.has(requested) && data.treasures.has('3');
    const resolvedId = data.treasures.has(requested) ? requested : fallback ? '3' : requested;
    const table = data.treasures.get(resolvedId);
    if (!table) {
        return { requestedId: requested, resolvedId, fallback, name: '', flags: { nested: false, suppress: false, identify: false },
            depth, unresolvedReason: 'treasure table missing', groups: [] };
    }
    return {
        requestedId: requested, resolvedId, fallback, name: table.name,
        flags: { nested: table.bNested, suppress: table.bSuppress, identify: table.bIdentify },
        depth, unresolvedReason: null,
        groups: table.groups.map((group, groupIndex) => ({
            groupIndex,
            entries: group.map((entry) => mapEntry(data, entry, path, depth, new Set(seen), state)),
        })),
    };
}

// Read-only mapping of template treasure rows, item attack modes and charge
// profiles. It never rolls treasure, creates ItemInstance, equips anything or
// consumes Math.random(); equipmentUnresolved stays true for battle settlement.
export function mapCreatureEquipmentReadOnly(data: GameData, templateId: number): CreatureEquipmentMapping | null {
    const template = data.creatures.templates.get(templateId);
    if (!template) return null;
    const state: CollectState = { leafItems: new Map(), itemModes: new Map(), chargeProfiles: new Map() };
    const treasure = mapTable(data, String(template.treasureId), [String(template.treasureId)], 0,
        new Set([String(template.treasureId)]), state);
    const baseModes: MappedAttackMode[] = [];
    for (const id of template.attackModeIds) {
        const def = data.creatures.attackModes.get(id);
        if (!def) continue;
        const mode = mappedMode(data, def, 'base', null, null, null);
        collectModeProfiles(state, mode);
        baseModes.push(mode);
    }
    const base151 = template.baseConditions.filter(([id]) => id === 151);
    const templateBase151Chance = base151.length ? Math.max(...base151.map(([, chance]) => chance)) : null;
    return {
        templateId, name: template.namePrivate || template.namePublic,
        treasureIdRequested: template.treasureId, treasureIdResolved: Number(treasure.resolvedId),
        treasureFallback: treasure.fallback, treasure, baseModes,
        itemModes: [...state.itemModes.values()],
        leafItems: [...state.leafItems.values()],
        chargeProfiles: [...state.chargeProfiles.values()],
        templateBase151Chance,
        requiresCondition151: true,
        templateGuaranteed151: templateBase151Chance != null && templateBase151Chance >= 1,
        equipmentUnresolved: true, itemsCreated: 0, rollsConsumed: 0,
    };
}

export type EquipBestWeaponCandidate = {
    itemId: string;
    itemName: string;
    slotIndex: number;
    modeId: number;
    name: string;
    type: number;
    totalDamage: number;
    rangedZeroRangeSkip: boolean;
    betterThanCurrentBase: boolean;
    loaded: 'no-charge-profiles' | 'assumed-loaded' | 'unknown-ammo';
    selectableIfLoaded: boolean;
};
export type EquipBestWeaponPreview = {
    templateId: number;
    requiresCondition151: true;
    condition151: { presentInBase: boolean; chance: number | null; satisfied: boolean | null };
    earlyReturn: boolean;
    pairRange: number | null;
    baseModeId: number | null;
    baseTotalDamage: number | null;
    candidates: EquipBestWeaponCandidate[];
    highestDamageModeId: number | null;
    deterministicWinnerModeId: number | null;
    deterministic: boolean;
    reason: string;
    equipmentUnresolved: true;
    itemsCreated: 0;
    rollsConsumed: 0;
};
// Read-only model of AICreature.EquipBestWeapon's selection rules. Candidate
// items are the union of template treasure leaves, not generated/equipped
// instances; actual inventory order, ammo stacks and the 151 roll stay unknown.
export function previewEquipBestWeaponReadOnly(data: GameData, templateId: number,
    options: { pairRange?: number | null; assumeAmmoLoaded?: boolean } = {}): EquipBestWeaponPreview | null {
    const mapping = mapCreatureEquipmentReadOnly(data, templateId);
    if (!mapping) return null;
    const present = mapping.templateBase151Chance != null;
    const satisfied = !present ? false : mapping.templateBase151Chance! >= 1 ? true : null;
    const condition151 = { presentInBase: present, chance: mapping.templateBase151Chance, satisfied };
    const pairRange = options.pairRange ?? null;
    const baseMode = mapping.baseModes[0] ?? null;
    const empty = {
        templateId, requiresCondition151: true as const, condition151, pairRange,
        baseModeId: baseMode?.modeId ?? null, baseTotalDamage: baseMode?.totalDamage ?? null,
        equipmentUnresolved: true as const, itemsCreated: 0 as const, rollsConsumed: 0 as const,
    };
    if (satisfied === false) {
        return { ...empty, earlyReturn: true, candidates: [], highestDamageModeId: null,
            deterministicWinnerModeId: null, deterministic: true,
            reason: 'HasCondition(151) 未满足：EquipBestWeapon 立即返回，不选择任何武器模式' };
    }
    const baseDamage = baseMode?.totalDamage ?? -Infinity;
    const candidates: EquipBestWeaponCandidate[] = mapping.itemModes.map((mode) => {
        const rangedZeroRangeSkip = mode.type === 1 && pairRange === 0;
        const better = mode.totalDamage > baseDamage;
        const loaded = mode.chargeProfileIds.length === 0 ? 'no-charge-profiles' :
            options.assumeAmmoLoaded ? 'assumed-loaded' : 'unknown-ammo';
        return { itemId: mode.itemId!, itemName: mode.itemName ?? '', slotIndex: mode.slotIndex!,
            modeId: mode.modeId, name: mode.name, type: mode.type, totalDamage: mode.totalDamage,
            rangedZeroRangeSkip, betterThanCurrentBase: better, loaded,
            selectableIfLoaded: !rangedZeroRangeSkip && better && loaded !== 'unknown-ammo' };
    });
    const eligible = candidates.filter((c) => !c.rangedZeroRangeSkip);
    const highest = eligible.reduce<EquipBestWeaponCandidate | null>((best, c) =>
        !best || c.totalDamage > best.totalDamage ? c : best, null);
    const better = eligible.filter((c) => c.betterThanCurrentBase);
    const maxBetterDamage = better.reduce((n, c) => Math.max(n, c.totalDamage), -Infinity);
    const top = better.filter((c) => c.totalDamage === maxBetterDamage);
    const unknownBetter = better.filter((c) => c.loaded === 'unknown-ammo');
    let deterministicWinnerModeId: number | null = null;
    let deterministic = false;
    let reason: string;
    if (satisfied === null) {
        reason = '条件 151 在模板基础条件中非必定满足；实际是否装备武器取决于运行时条件抽签';
    } else if (!better.length) {
        deterministicWinnerModeId = baseMode?.modeId ?? null;
        deterministic = true;
        reason = '候选武器模式伤害均未超过基础模式；EquipBestWeapon 保持当前模式';
    } else if (unknownBetter.length) {
        reason = '存在伤害更高的候选武器，但其充能/弹药数量与装备/背包顺序未实例化；无法确定能否装填并选中';
    } else if (top.length !== 1) {
        reason = '最高伤害候选并列；原版按背包遍历顺序先到先得，未实例化背包无法确定';
    } else {
        deterministicWinnerModeId = top[0].modeId;
        deterministic = true;
        reason = '唯一最高伤害候选无需充能且高于基础模式；仍不创建/装备真实物品';
    }
    return { ...empty, earlyReturn: false, candidates,
        highestDamageModeId: highest?.modeId ?? null,
        deterministicWinnerModeId, deterministic, reason };
}
