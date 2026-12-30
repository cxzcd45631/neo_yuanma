import type { AttackModeDef } from './creature-data';
import type { ChargeProfileDef, GameData, ItemDef, TreasureEntry } from './game-data';

export type EquipmentResolution = 'known' | 'unknown' | 'unsupported';

export type MappedDurability = {
    base: number;
    degradePerUse: number;
    degradePerHour: number;
    degradePerEquipHour: number;
    properties: number[];
    socketLocked: boolean;
};

export type EquipmentIssue = { code: string; path: string; detail: string };

export type MappedChargeProfile = ChargeProfileDef & {
    exists: boolean;
    itemExists: boolean;
    resolution: EquipmentResolution;
    issues: string[];
};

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
    orderIndex: number;
    durability: MappedDurability | null;
    resolution: EquipmentResolution;
    issues: string[];
};

export type MappedItemAttackMode = {
    slotIndex: number;
    modeId: number;
    attackModeIndex: number;
    exists: boolean;
    mode: MappedAttackMode | null;
    resolution: EquipmentResolution;
    issues: string[];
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
    groupIndex: number;
    entryIndex: number;
    orderIndex: number;
    durability: MappedDurability | null;
    resolution: EquipmentResolution;
    issues: string[];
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
    resolution: EquipmentResolution;
    issues: string[];
};

export type MappedLeafItem = {
    itemId: string;
    itemName: string;
    paths: string[][];
    orderIndex: number;
    durability: MappedDurability | null;
    chargeProfileIds: number[];
    attackModes: MappedItemAttackMode[];
    resolution: EquipmentResolution;
    issues: string[];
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
    resolution: EquipmentResolution;
    issues: EquipmentIssue[];
    priorityRule: string;
    equipmentUnresolved: true;
    itemsCreated: 0;
    rollsConsumed: 0;
};

const PRIORITY_RULE = 'EquipBestWeapon: 条件151未满足立即返回；当前模式未装填则退回基础模式；按 GetItems 实际顺序遍历物品 aAttackModes；仅在严格更高伤害且远程 pairRange!=0 时尝试装填/切换';

function combineResolution(values: EquipmentResolution[]): EquipmentResolution {
    if (values.includes('unsupported')) return 'unsupported';
    if (values.includes('unknown')) return 'unknown';
    return 'known';
}

function unique(list: string[]): string[] {
    return [...new Set(list)];
}

function mapDurability(def: ItemDef): MappedDurability {
    return {
        base: def.durability,
        degradePerUse: def.degradePerUse,
        degradePerHour: def.degradePerHour,
        degradePerEquipHour: def.degradePerEquipHour,
        properties: [...def.properties],
        socketLocked: def.socketLocked,
    };
}

function mappedProfile(data: GameData, id: number): MappedChargeProfile {
    const cp = data.chargeProfiles.get(id);
    if (!cp) return { id, itemId: '', perUse: 0, perHour: 0, perHourEquipped: 0, perHex: 0,
        degrade: false, exists: false, itemExists: false, resolution: 'unsupported', issues: ['charge-profile-missing'] };
    const itemExists = data.items.has(cp.itemId);
    return { ...cp, exists: true, itemExists,
        resolution: itemExists ? 'known' : 'unsupported',
        issues: itemExists ? [] : ['charge-item-missing'] };
}

function mappedMode(data: GameData, def: AttackModeDef, source: 'base' | 'item',
    itemId: string | null, itemName: string | null, slotIndex: number | null,
    orderIndex: number, durability: MappedDurability | null): MappedAttackMode {
    const chargeProfiles = def.chargeProfileIds.map((id) => mappedProfile(data, id));
    const issues = unique(chargeProfiles.flatMap((p) => p.issues));
    return {
        modeId: def.id, name: def.name, type: def.type, range: def.range,
        damageCut: def.damageCut, damageBlunt: def.damageBlunt,
        totalDamage: def.damageCut + def.damageBlunt,
        penetration: def.penetration, morale: def.morale,
        chargeProfileIds: [...def.chargeProfileIds],
        chargeProfiles,
        source, itemId, itemName, slotIndex, orderIndex, durability,
        resolution: combineResolution(chargeProfiles.map((p) => p.resolution)),
        issues,
    };
}

type CollectState = {
    leafItems: Map<string, MappedLeafItem>;
    itemModes: Map<string, MappedAttackMode>;
    chargeProfiles: Map<number, MappedChargeProfile>;
    entryOrder: number;
    leafOrder: number;
};

function collectModeProfiles(state: CollectState, mode: MappedAttackMode): void {
    for (const cp of mode.chargeProfiles) state.chargeProfiles.set(cp.id, cp);
}

function mapEntry(data: GameData, entry: TreasureEntry, path: string[], depth: number,
    seen: Set<string>, state: CollectState, groupIndex: number, entryIndex: number): MappedTreasureEntry {
    const base = { id: entry.id, chance: entry.chance, amountMin: entry.amountMin, amountMax: entry.amountMax,
        groupIndex, entryIndex, orderIndex: state.entryOrder++ };
    if (!entry.id.includes('.')) {
        if (depth > 16) {
            return { ...base, kind: 'nested', itemId: null, itemName: null, itemWeight: null,
                itemTreasureId: null, componentId: null, chargeProfileIds: [], attackModes: [],
                durability: null, resolution: 'unsupported', issues: ['nesting-depth'],
                nested: { requestedId: entry.id, resolvedId: entry.id, fallback: false, name: '',
                    flags: { nested: false, suppress: false, identify: false }, depth: depth + 1,
                    unresolvedReason: 'treasure nesting depth > 16', groups: [],
                    resolution: 'unsupported', issues: ['nesting-depth'] } };
        }
        if (seen.has(entry.id)) {
            return { ...base, kind: 'nested', itemId: null, itemName: null, itemWeight: null,
                itemTreasureId: null, componentId: null, chargeProfileIds: [], attackModes: [],
                durability: null, resolution: 'unsupported', issues: ['treasure-cycle'],
                nested: { requestedId: entry.id, resolvedId: entry.id, fallback: false, name: '',
                    flags: { nested: false, suppress: false, identify: false }, depth: depth + 1,
                    unresolvedReason: 'treasure cycle detected', groups: [],
                    resolution: 'unsupported', issues: ['treasure-cycle'] } };
        }
        const nested = mapTable(data, entry.id, [...path, entry.id], depth + 1, new Set([...seen, entry.id]), state);
        return { ...base, kind: nested.unresolvedReason === 'treasure table missing' ? 'missing' : 'nested',
            itemId: null, itemName: null, itemWeight: null, itemTreasureId: null, componentId: null,
            chargeProfileIds: [], attackModes: [], durability: null,
            resolution: nested.resolution, issues: [...nested.issues], nested };
    }
    const item = data.items.get(entry.id);
    if (!item) {
        return { ...base, kind: 'missing', itemId: entry.id, itemName: null, itemWeight: null,
            itemTreasureId: null, componentId: null, chargeProfileIds: [], attackModes: [],
            durability: null, resolution: 'unsupported', issues: ['item-missing'], nested: null };
    }
    const durability = mapDurability(item);
    const pairs = data.creatures.itemAttackModes.get(entry.id) ?? [];
    const attackModes: MappedItemAttackMode[] = pairs.map(([slotIndex, modeId], attackModeIndex) => {
        const def = data.creatures.attackModes.get(modeId);
        if (!def) {
            return { slotIndex, modeId, attackModeIndex, exists: false, mode: null,
                resolution: 'unsupported', issues: ['attack-mode-missing'] };
        }
        const mode = mappedMode(data, def, 'item', entry.id, item.name, slotIndex,
            attackModeIndex, durability);
        collectModeProfiles(state, mode);
        state.itemModes.set(`${entry.id}:${slotIndex}:${modeId}`, mode);
        return { slotIndex, modeId, attackModeIndex, exists: true, mode,
            resolution: mode.resolution, issues: [...mode.issues] };
    });
    const profiles = item.chargeProfileIds.map((id) => mappedProfile(data, id));
    for (const profile of profiles) state.chargeProfiles.set(profile.id, profile);
    const issues = unique([...attackModes.flatMap((m) => m.issues), ...profiles.flatMap((p) => p.issues)]);
    const resolution = combineResolution([...attackModes.map((m) => m.resolution), ...profiles.map((p) => p.resolution)]);
    const existing = state.leafItems.get(entry.id);
    if (existing) {
        existing.paths.push(path);
    } else {
        state.leafItems.set(entry.id, { itemId: entry.id, itemName: item.name, paths: [path],
            orderIndex: state.leafOrder++, durability,
            chargeProfileIds: [...item.chargeProfileIds], attackModes,
            resolution, issues });
    }
    return { ...base, kind: 'item', itemId: entry.id, itemName: item.name, itemWeight: item.weight,
        itemTreasureId: item.treasureId, componentId: item.componentId,
        chargeProfileIds: [...item.chargeProfileIds], attackModes, nested: null,
        durability, resolution, issues };
}

function mapTable(data: GameData, requestedId: string, path: string[], depth: number,
    seen: Set<string>, state: CollectState): MappedTreasureTable {
    const requested = String(requestedId);
    const fallback = !data.treasures.has(requested) && data.treasures.has('3');
    const resolvedId = data.treasures.has(requested) ? requested : fallback ? '3' : requested;
    const table = data.treasures.get(resolvedId);
    if (!table) {
        return { requestedId: requested, resolvedId, fallback, name: '', flags: { nested: false, suppress: false, identify: false },
            depth, unresolvedReason: 'treasure table missing', groups: [],
            resolution: 'unsupported', issues: ['treasure-table-missing'] };
    }
    const groups = table.groups.map((group, groupIndex) => ({
        groupIndex,
        entries: group.map((entry, entryIndex) =>
            mapEntry(data, entry, path, depth, new Set(seen), state, groupIndex, entryIndex)),
    }));
    const entryIssues = groups.flatMap((g) => g.entries.flatMap((e) => e.issues));
    const issues = unique([...(fallback ? ['treasure-table-missing-fallback'] : []), ...entryIssues]);
    const entryResolutions = groups.flatMap((g) => g.entries.map((e) => e.resolution));
    const resolution = combineResolution([
        ...(fallback ? ['unknown' as const] : []),
        ...entryResolutions,
    ]);
    return {
        requestedId: requested, resolvedId, fallback, name: table.name,
        flags: { nested: table.bNested, suppress: table.bSuppress, identify: table.bIdentify },
        depth, unresolvedReason: null, groups, resolution, issues,
    };
}

function collectIssueDetails(table: MappedTreasureTable, path: string, out: EquipmentIssue[]): void {
    for (const code of table.issues) {
        if (code === 'treasure-table-missing' || code === 'treasure-table-missing-fallback') {
            out.push({ code, path, detail: table.unresolvedReason ?? `resolved ${table.resolvedId}` });
        }
    }
    for (const group of table.groups) for (const entry of group.entries) {
        const entryPath = `${path}>${entry.id}`;
        for (const code of entry.issues) {
            if (entry.nested?.issues.includes(code) && entry.kind === 'nested') continue;
            out.push({ code, path: entryPath, detail: `${entry.itemName ?? entry.id}` });
        }
        if (entry.nested) collectIssueDetails(entry.nested, entryPath, out);
    }
}

// Read-only mapping of template treasure rows, item attack modes and charge
// profiles. It never rolls treasure, creates ItemInstance, equips anything or
// consumes Math.random(); equipmentUnresolved stays true for battle settlement.
export function mapCreatureEquipmentReadOnly(data: GameData, templateId: number): CreatureEquipmentMapping | null {
    const template = data.creatures.templates.get(templateId);
    if (!template) return null;
    const state: CollectState = { leafItems: new Map(), itemModes: new Map(), chargeProfiles: new Map(),
        entryOrder: 0, leafOrder: 0 };
    const treasure = mapTable(data, String(template.treasureId), [String(template.treasureId)], 0,
        new Set([String(template.treasureId)]), state);
    const baseModes: MappedAttackMode[] = [];
    template.attackModeIds.forEach((id, orderIndex) => {
        const def = data.creatures.attackModes.get(id);
        if (!def) {
            baseModes.push({ modeId: id, name: '', type: 0, range: 0, damageCut: 0, damageBlunt: 0,
                totalDamage: 0, penetration: 0, morale: 0, chargeProfileIds: [], chargeProfiles: [],
                source: 'base', itemId: null, itemName: null, slotIndex: null, orderIndex,
                durability: null, resolution: 'unsupported', issues: ['attack-mode-missing'] });
            return;
        }
        const mode = mappedMode(data, def, 'base', null, null, null, orderIndex, null);
        collectModeProfiles(state, mode);
        baseModes.push(mode);
    });
    const base151 = template.baseConditions.filter(([id]) => id === 151);
    const templateBase151Chance = base151.length ? Math.max(...base151.map(([, chance]) => chance)) : null;
    const leafItems = [...state.leafItems.values()];
    const itemModes = [...state.itemModes.values()];
    const chargeProfiles = [...state.chargeProfiles.values()];
    const resolution = combineResolution([
        treasure.resolution,
        ...baseModes.map((m) => m.resolution),
        ...itemModes.map((m) => m.resolution),
        ...leafItems.map((i) => i.resolution),
    ]);
    const issueDetails: EquipmentIssue[] = [];
    collectIssueDetails(treasure, String(template.treasureId), issueDetails);
    for (const mode of baseModes) for (const code of mode.issues)
        issueDetails.push({ code, path: `base:${mode.modeId}`, detail: mode.name });
    for (const leaf of leafItems) for (const code of leaf.issues) {
        if (treasure.issues.includes(code) && issueDetails.some((i) => i.code === code && i.path.includes(leaf.itemId))) continue;
        issueDetails.push({ code, path: `leaf:${leaf.itemId}`, detail: leaf.itemName });
    }
    const dedupedIssues = issueDetails.filter((issue, index, all) =>
        all.findIndex((other) => other.code === issue.code && other.path === issue.path) === index);
    return {
        templateId, name: template.namePrivate || template.namePublic,
        treasureIdRequested: template.treasureId, treasureIdResolved: Number(treasure.resolvedId),
        treasureFallback: treasure.fallback, treasure, baseModes,
        itemModes, leafItems, chargeProfiles,
        templateBase151Chance,
        requiresCondition151: true,
        templateGuaranteed151: templateBase151Chance != null && templateBase151Chance >= 1,
        resolution, issues: dedupedIssues, priorityRule: PRIORITY_RULE,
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
    orderIndex: number;
    treasureOrder: number;
    tieBreakOrder: number;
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
    orderedCandidates: EquipBestWeaponCandidate[];
    highestDamageModeId: number | null;
    deterministicWinnerModeId: number | null;
    deterministic: boolean;
    priorityRule: string;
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
        priorityRule: PRIORITY_RULE,
        equipmentUnresolved: true as const, itemsCreated: 0 as const, rollsConsumed: 0 as const,
    };
    if (satisfied === false) {
        return { ...empty, earlyReturn: true, candidates: [], orderedCandidates: [],
            highestDamageModeId: null, deterministicWinnerModeId: null, deterministic: true,
            reason: 'HasCondition(151) 未满足：EquipBestWeapon 立即返回，不选择任何武器模式' };
    }
    const baseDamage = baseMode?.totalDamage ?? -Infinity;
    const treasureOrder = new Map(mapping.leafItems.map((leaf) => [leaf.itemId, leaf.orderIndex]));
    const candidates: EquipBestWeaponCandidate[] = mapping.itemModes.map((mode, tieBreakOrder) => {
        const rangedZeroRangeSkip = mode.type === 1 && pairRange === 0;
        const better = mode.totalDamage > baseDamage;
        const loaded = mode.chargeProfileIds.length === 0 ? 'no-charge-profiles' :
            options.assumeAmmoLoaded ? 'assumed-loaded' : 'unknown-ammo';
        return { itemId: mode.itemId!, itemName: mode.itemName ?? '', slotIndex: mode.slotIndex!,
            modeId: mode.modeId, name: mode.name, type: mode.type, totalDamage: mode.totalDamage,
            orderIndex: mode.orderIndex, treasureOrder: treasureOrder.get(mode.itemId!) ?? Number.MAX_SAFE_INTEGER,
            tieBreakOrder, rangedZeroRangeSkip, betterThanCurrentBase: better, loaded,
            selectableIfLoaded: !rangedZeroRangeSkip && better && loaded !== 'unknown-ammo' };
    });
    const orderedCandidates = [...candidates].sort((a, b) =>
        b.totalDamage - a.totalDamage || a.treasureOrder - b.treasureOrder ||
        a.orderIndex - b.orderIndex || a.tieBreakOrder - b.tieBreakOrder);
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
        reason = '最高伤害候选并列；原版按 GetItems 背包遍历顺序先到先得，未实例化背包无法确定';
    } else {
        deterministicWinnerModeId = top[0].modeId;
        deterministic = true;
        reason = '唯一最高伤害候选无需充能且高于基础模式；仍不创建/装备真实物品';
    }
    return { ...empty, earlyReturn: false, candidates, orderedCandidates,
        highestDamageModeId: highest?.modeId ?? null,
        deterministicWinnerModeId, deterministic, reason };
}
