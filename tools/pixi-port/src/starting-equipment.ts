import type { GameData } from './game-data';
import { InventorySystem, type PlainInventoryState } from './inventory';
import { spawnFullItem } from './loot';
import type { LootRollTrace } from './rng';

export type StartingEquipmentSpec = { defId: string; slot: number };

// DM.StartGame (src/DM.as:150-152): AddItemToSlot for 78.4/88.0/89.0.
export const PLAYER_STARTING_EQUIPMENT: readonly StartingEquipmentSpec[] = [
    { defId: '78.4', slot: 11 },
    { defId: '88.0', slot: 23 },
    { defId: '89.0', slot: 5 },
];

export type StartingEquipmentIssue = { code: string; path: string; detail: string };

export type StartingEquipmentItemAudit = {
    defId: string;
    name: string;
    slot: number;
    uid: number | null;
    durability: number | null;
    source: 'DM.StartGame';
    equipConditions: { slot: number; condition: number }[];
    contents: number[];
    components: number[];
    parentUid: number | null;
    componentOf: number | null;
    resolution: 'known' | 'unsupported';
    issues: string[];
};

export type StartingEquipmentAudit = {
    source: 'DM.StartGame';
    ok: boolean;
    reason: string;
    items: StartingEquipmentItemAudit[];
    issues: StartingEquipmentIssue[];
    rollsConsumed: number | null;
    rollTrace: LootRollTrace[];
};

export type StartingEquipmentOptions = {
    roll?: () => number;
    items?: readonly StartingEquipmentSpec[];
    fault?: 'apply-throw' | 'validate-fail';
    overrides?: { removeItem?: string; removeSlot?: number };
    captureConditions?: () => unknown;
    restoreConditions?: (snapshot: unknown) => void;
};

export type StartingEquipmentResult = StartingEquipmentAudit & { rolledBack: boolean };

function uniqueIssues(issues: StartingEquipmentIssue[]): StartingEquipmentIssue[] {
    return issues.filter((issue, index, all) =>
        all.findIndex((other) => other.code === issue.code && other.path === issue.path) === index);
}

function itemIssueCodes(data: GameData, inv: InventorySystem, inst: NonNullable<ReturnType<InventorySystem['topItemInSlot']>>): string[] {
    const issues: string[] = [];
    if (!data.items.has(inst.defId)) issues.push('item-missing');
    if (inst.parentUid != null) issues.push('parent-unexpected');
    if (inst.componentOf != null) issues.push('component-unexpected');
    if (inst.unplaced) issues.push('item-unplaced');
    if (!Number.isFinite(inst.durability) || inst.durability <= 0) issues.push('durability-invalid');
    for (const childUid of inst.contents) {
        const child = inv.items.get(childUid);
        if (!child) issues.push(`missing-content:${childUid}`);
        else if (child.parentUid !== inst.uid) issues.push(`content-parent-mismatch:${childUid}`);
    }
    for (const compUid of inst.components) {
        const comp = inv.items.get(compUid);
        if (!comp) issues.push(`missing-component:${compUid}`);
        else if (comp.componentOf !== inst.uid) issues.push(`component-owner-mismatch:${compUid}`);
    }
    return issues;
}

function auditItemFromInventory(data: GameData, inv: InventorySystem, spec: StartingEquipmentSpec): StartingEquipmentItemAudit {
    const def = data.items.get(spec.defId);
    const issues: string[] = [];
    if (!def) issues.push('item-missing');
    if (!inv.slots.has(spec.slot)) issues.push('slot-missing');
    if (def && !inv.slots.has(spec.slot)) issues.push('slot-missing');
    if (def && inv.slots.has(spec.slot) && !inv.acceptsSlot({
        uid: -1, defId: def.id, def, durability: def.durability, desc: def.desc,
        identified: def.descAlt === '', contents: [], parentUid: null, offsetX: 0, offsetY: 0,
        slotIndex: null, slotDepth: 0, rotations: 0, equipped: false, unplaced: false,
        components: [], componentOf: null,
    }, spec.slot)) issues.push('slot-reject');
    const found = inv.slotItems(spec.slot)
        .map((uid) => inv.items.get(uid))
        .find((inst): inst is NonNullable<typeof inst> => !!inst && inst.defId === spec.defId) ?? null;
    if (!found) issues.push('starting-item-missing');
    if (found) {
        issues.push(...itemIssueCodes(data, inv, found));
        if (found.slotIndex !== spec.slot) issues.push('slot-mismatch');
    }
    const resolution = issues.length > 0 ? 'unsupported' : 'known';
    return {
        defId: spec.defId,
        name: def?.name ?? '',
        slot: spec.slot,
        uid: found?.uid ?? null,
        durability: found?.durability ?? null,
        source: 'DM.StartGame',
        equipConditions: def ? def.equipConditions.map((entry) => ({ ...entry })) : [],
        contents: found ? [...found.contents] : [],
        components: found ? [...found.components] : [],
        parentUid: found?.parentUid ?? null,
        componentOf: found?.componentOf ?? null,
        resolution,
        issues,
    };
}

export function auditPlayerStartingEquipment(
    data: GameData,
    inv: InventorySystem,
    specs: readonly StartingEquipmentSpec[] = PLAYER_STARTING_EQUIPMENT,
): StartingEquipmentAudit {
    const items = specs.map((spec) => auditItemFromInventory(data, inv, spec));
    const issues: StartingEquipmentIssue[] = [];
    for (const item of items) {
        for (const code of item.issues) {
            issues.push({ code, path: `${item.defId}@${item.slot}`, detail: item.name });
        }
    }
    const unique = uniqueIssues(issues);
    return {
        source: 'DM.StartGame',
        ok: unique.length === 0,
        reason: unique.length === 0 ? '' : `开局装备审计失败: ${[...new Set(unique.map((i) => i.code))].join(', ')}`,
        items,
        issues: unique,
        rollsConsumed: null,
        rollTrace: [],
    };
}

function snapshotInventory(inv: InventorySystem): PlainInventoryState {
    return inv.capturePlainState();
}

export function applyPlayerStartingEquipment(
    data: GameData,
    inv: InventorySystem,
    options: StartingEquipmentOptions = {},
): StartingEquipmentResult {
    const specs = options.items ?? PLAYER_STARTING_EQUIPMENT;
    const roll = options.roll ?? (() => Math.random());
    let draws = 0;
    const rollTrace: LootRollTrace[] = [];
    const countedRoll = () => { draws++; return roll(); };
    const before = snapshotInventory(inv);
    const beforeUnplaced = new Set(inv.unplaced);
    const conditionSnapshot = options.captureConditions?.();
    const preflightIssues: StartingEquipmentIssue[] = [];
    const seenSlots = new Set<number>();
    for (const spec of specs) {
        const path = `${spec.defId}@${spec.slot}`;
        if (options.overrides?.removeItem === spec.defId) {
            preflightIssues.push({ code: 'item-missing', path, detail: 'override removeItem' });
            continue;
        }
        if (options.overrides?.removeSlot === spec.slot) {
            preflightIssues.push({ code: 'slot-missing', path, detail: 'override removeSlot' });
            continue;
        }
        const def = data.items.get(spec.defId);
        if (!def) {
            preflightIssues.push({ code: 'item-missing', path, detail: '' });
            continue;
        }
        if (seenSlots.has(spec.slot)) {
            preflightIssues.push({ code: 'slot-duplicate', path, detail: def.name });
            continue;
        }
        seenSlots.add(spec.slot);
        if (!inv.slots.has(spec.slot)) {
            preflightIssues.push({ code: 'slot-missing', path, detail: def.name });
            continue;
        }
        const accepts = def.equipSlots.some((entry) => entry.slot === spec.slot) || def.useSlots.includes(spec.slot);
        if (!accepts) {
            preflightIssues.push({ code: 'slot-reject', path, detail: def.name });
            continue;
        }
        if (!inv.isSlotDepthFree(spec.slot, def.slotDepth)) {
            preflightIssues.push({ code: 'slot-occupied', path, detail: def.name });
        }
    }
    if (preflightIssues.length > 0) {
        const unique = uniqueIssues(preflightIssues);
        return {
            source: 'DM.StartGame',
            ok: false,
            reason: `开局装备预检失败: ${[...new Set(unique.map((i) => i.code))].join(', ')}`,
            items: [],
            issues: unique,
            rollsConsumed: 0,
            rollTrace: [],
            rolledBack: false,
        };
    }

    const auditItems: StartingEquipmentItemAudit[] = [];
    const runtimeIssues: StartingEquipmentIssue[] = [];
    const createdUids = new Set<number>();
    const rollback = (reason: string, issues: StartingEquipmentIssue[]): StartingEquipmentResult => {
        const restoreError = inv.restorePlainState(before, (id) => data.items.get(id));
        options.restoreConditions?.(conditionSnapshot);
        if (restoreError) runtimeIssues.push({ code: 'rollback-restore-failed', path: 'inventory', detail: restoreError });
        return {
            source: 'DM.StartGame',
            ok: false,
            reason,
            items: [],
            issues: uniqueIssues([...issues, ...runtimeIssues]),
            rollsConsumed: draws,
            rollTrace: [...rollTrace],
            rolledBack: true,
        };
    };

    try {
        for (const spec of specs) {
            const def = data.items.get(spec.defId)!;
            const spawnIssues: string[] = [];
            const spawned = spawnFullItem(data, inv, spec.defId, {
                roll: countedRoll,
                inPlayState: true,
                onRoll: (draw) => { rollTrace.push({ ...draw, seq: rollTrace.length }); },
                onUnsupported: (message) => { spawnIssues.push(message); },
            });
            if (spawned.uid == null || !spawned.def) {
                throw Error(`开局装备 ${spec.defId} 创建失败`);
            }
            if (spawnIssues.length > 0) {
                for (const detail of spawnIssues) {
                    runtimeIssues.push({ code: 'spawn-unsupported', path: `${spec.defId}@${spec.slot}`, detail });
                }
                throw Error(`开局装备 ${spec.defId} 生成包含未支持分支: ${spawnIssues.join('; ')}`);
            }
            const inst = inv.items.get(spawned.uid);
            if (!inst) throw Error(`开局装备 ${spec.defId} 创建后丢失 uid=${spawned.uid}`);
            if (createdUids.has(inst.uid)) throw Error(`开局装备 UID 重复: ${inst.uid}`);
            createdUids.add(inst.uid);
            if (inv.unplaced.some((uid) => !beforeUnplaced.has(uid))) {
                throw Error(`开局装备 ${spec.defId} 生成后存在未放置内容物`);
            }
            const createdIssues = itemIssueCodes(data, inv, inst);
            if (createdIssues.length > 0) {
                throw Error(`开局装备 ${spec.defId} 不变量失败: ${createdIssues.join(', ')}`);
            }
            const moved = inv.moveToSlot(inst.uid, spec.slot);
            if (!moved.ok) {
                throw Error(`开局装备 ${spec.defId} 无法放入槽位 ${spec.slot}: ${moved.message ?? moved.reason ?? 'unknown'}`);
            }
            const placed = inv.items.get(inst.uid);
            if (!placed || placed.slotIndex !== spec.slot || placed.parentUid != null) {
                throw Error(`开局装备 ${spec.defId} 槽位落点校验失败`);
            }
            const placedIssues = itemIssueCodes(data, inv, placed);
            if (placedIssues.length > 0) {
                throw Error(`开局装备 ${spec.defId} 放置后不变量失败: ${placedIssues.join(', ')}`);
            }
            if (placed.durability !== def.durability) {
                throw Error(`开局装备 ${spec.defId} 耐久与定义不一致: ${placed.durability} != ${def.durability}`);
            }
            auditItems.push({
                defId: spec.defId,
                name: def.name,
                slot: spec.slot,
                uid: placed.uid,
                durability: placed.durability,
                source: 'DM.StartGame',
                equipConditions: def.equipConditions.map((entry) => ({ ...entry })),
                contents: [...placed.contents],
                components: [...placed.components],
                parentUid: placed.parentUid,
                componentOf: placed.componentOf,
                resolution: 'known',
                issues: [],
            });
            if (options.fault === 'apply-throw' && auditItems.length === 1) {
                throw Error('开局装备审计 apply 异常');
            }
        }
        if (options.fault === 'validate-fail') {
            throw Error('开局装备审计校验失败');
        }
        for (const item of auditItems) {
            if (item.uid == null || !inv.items.has(item.uid)) {
                throw Error(`开局装备 ${item.defId} 提交前丢失`);
            }
            if (item.resolution !== 'known' || item.issues.length > 0) {
                throw Error(`开局装备 ${item.defId} 审计未确认`);
            }
        }
        const unique = uniqueIssues(runtimeIssues);
        if (unique.length > 0) {
            return rollback(`开局装备生成包含未支持分支: ${[...new Set(unique.map((i) => i.code))].join(', ')}`, unique);
        }
        return {
            source: 'DM.StartGame',
            ok: true,
            reason: '',
            items: auditItems,
            issues: [],
            rollsConsumed: draws,
            rollTrace: [...rollTrace],
            rolledBack: false,
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const code = options.fault === 'apply-throw' ? 'audit-apply-throw'
            : options.fault === 'validate-fail' ? 'audit-validate-fail'
                : 'starting-equipment-apply-failed';
        const issue = { code, path: 'DM.StartGame', detail: message };
        return rollback(message, [...runtimeIssues, issue]);
    }
}
