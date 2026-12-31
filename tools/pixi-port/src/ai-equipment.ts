import type { AttackModeDef } from './creature-data';
import { mapCreatureEquipmentReadOnly, type CreatureEquipmentMapping } from './creature-equipment';
import type { GameData, ItemDef } from './game-data';
import { InventorySystem, type InventoryHost, type ItemInstance, type PlainInventoryState } from './inventory';
import { chargeSupplyForInstance, generateTreasureLoot, isChargedProfiles } from './loot';
import type { LootRollTrace } from './rng';
import { WOUND_SLOT_IDS } from './wounds';

export const AI_INV_CATEGORY_ORDER = [2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 17, 20, 21, 22, 23];
// AICreature.Initialize AddWound order (non-aircraft branch).
export const AI_WOUND_SLOT_ORDER = [100, 111, 101, 102, 112, 103, 113, 104, 105, 106, 107, 108, 114, 109, 115, 110, 116];
export const AI_SLOT_ALLOWANCES: Record<number, number[]> = {
    2: [1], 3: [1], 4: [1], 5: [1], 6: [1], 7: [1], 8: [1],
    11: [3, 1, 1, 1], 12: [1], 13: [1], 14: [1], 17: [1, 1, 1],
    20: [1], 21: [1], 22: [1], 23: [3],
};
const AI_SLOT_ORDER = [...AI_INV_CATEGORY_ORDER, ...AI_WOUND_SLOT_ORDER];
const AI_HOLD_SLOTS = new Set([20, 21]);
export const AI_UID_BASE = 1_000_000_000;
export const AI_UID_STRIDE = 1_000_000;
export const AI_SUPPORTED_TEMPLATES = new Set([1, 2]);

export function aiUidStart(creatureId: number): number {
    return AI_UID_BASE + Math.max(1, Math.trunc(creatureId)) * AI_UID_STRIDE;
}

export type AIEquipmentIssue = { code: string; path: string; detail: string };

export type AIAttackModeState = {
    modeId: number;
    name: string;
    type: number;
    range: number;
    damageCut: number;
    damageBlunt: number;
    totalDamage: number;
    penetration: number;
    morale: number;
    transfer: boolean;
    chargeProfileIds: number[];
    source: 'base' | 'item';
    itemUid: number | null;
    slotIndex: number | null;
    orderIndex: number;
};

export type AIEquipBestWeaponState = {
    condition151: boolean;
    earlyReturn: boolean;
    reason: string;
    pairRange: number | null;
    selectedModeId: number | null;
    selectedItemUid: number | null;
    consideredModes: number;
    ammoTransfers: { ammoUid: number; weaponUid: number; fromSlot: number | null; ok: boolean }[];
    displacedUids: number[];
};

export type AIEquipmentState = {
    templateId: number;
    treasureId: number;
    treasureCondition535: boolean;
    inventory: PlainInventoryState;
    attackModes: AIAttackModeState[];
    currentAttackModeIndex: number;
    equippedAttackMode: AIAttackModeState | null;
    takeOrder: number[];
    equipBestWeapon: AIEquipBestWeaponState;
    conditionEvents: { condition: number; add: boolean }[];
    unresolved: {
        conditionEffects: true;
        possessConditionEffects: true;
        stacking: true;
        armor: true;
        tileValueRecalculation: true;
        battleSettlement: true;
    };
    issues: AIEquipmentIssue[];
};

export type AIEquipmentResult =
    | { ok: true; state: AIEquipmentState; rollsConsumed: number; rollTrace: LootRollTrace[] }
    | { ok: false; reason: string; issues: AIEquipmentIssue[]; rollsConsumed: number; rollTrace: LootRollTrace[] };

type HostLog = { messages: string[]; unsupported: string[]; conditionEvents: { condition: number; add: boolean }[] };

function makeHost(log: HostLog): InventoryHost {
    return {
        addCondition: (id) => { log.conditionEvents.push({ condition: id, add: true }); },
        removeCondition: (id) => { log.conditionEvents.push({ condition: id, add: false }); },
        message: (text) => { log.messages.push(text); },
        noteUnsupported: (text) => { log.unsupported.push(text); },
        onInventoryChanged: () => {},
    };
}

function createAIInventory(data: GameData, creatureId: number, log: HostLog): InventorySystem {
    return new InventorySystem((id) => data.items.get(id), makeHost(log), {
        slotOrder: AI_SLOT_ORDER,
        slotAllowances: AI_SLOT_ALLOWANCES,
        uidStart: aiUidStart(creatureId),
        includeWoundSlots: true,
    });
}

export function validateAIEquipmentTemplate(data: GameData, templateId: number): {
    ok: boolean; reason: string; issues: AIEquipmentIssue[]; mapping: CreatureEquipmentMapping | null;
} {
    const template = data.creatures.templates.get(templateId);
    if (!template) {
        return { ok: false, reason: `生物模板 ${templateId} 未解析`, issues: [{ code: 'template-missing', path: String(templateId), detail: '' }], mapping: null };
    }
    if (!AI_SUPPORTED_TEMPLATES.has(templateId)) {
        return { ok: false, reason: `阶段十九仅支持模板 1/2 的确定性装备实例化，模板 ${templateId} 尚未验证`,
            issues: [{ code: 'template-unsupported', path: String(templateId), detail: template.namePrivate }], mapping: null };
    }
    const mapping = mapCreatureEquipmentReadOnly(data, templateId);
    if (!mapping) {
        return { ok: false, reason: `模板 ${templateId} 装备映射失败`, issues: [{ code: 'mapping-missing', path: String(templateId), detail: '' }], mapping: null };
    }
    const issues: AIEquipmentIssue[] = mapping.issues.map((issue) => ({ code: issue.code, path: issue.path, detail: issue.detail }));
    if (mapping.treasureFallback) {
        issues.push({ code: 'treasure-table-missing-fallback', path: String(template.treasureId), detail: 'treasure table missing, fallback to 3' });
    }
    if (!data.treasures.has(String(template.treasureId))) {
        issues.push({ code: 'treasure-table-missing', path: String(template.treasureId), detail: 'requested treasure table missing' });
    }
    if (mapping.treasure.flags.nested || mapping.treasure.flags.suppress || mapping.treasure.flags.identify) {
        // loot.ts implements these flags; keep them visible in detail only.
    }
    for (const mode of mapping.baseModes) {
        const def = data.creatures.attackModes.get(mode.modeId);
        if (!def) issues.push({ code: 'attack-mode-missing', path: `base:${mode.modeId}`, detail: '' });
        else if (def.transfer) issues.push({ code: 'attack-mode-transfer-unsupported', path: `base:${mode.modeId}`, detail: def.name });
        for (const profileId of def?.chargeProfileIds ?? []) {
            const cp = data.chargeProfiles.get(profileId);
            if (!cp) issues.push({ code: 'charge-profile-missing', path: `base:${mode.modeId}:${profileId}`, detail: '' });
            else if (!data.items.has(cp.itemId)) issues.push({ code: 'charge-item-missing', path: `base:${mode.modeId}:${profileId}`, detail: cp.itemId });
        }
    }
    for (const profile of mapping.chargeProfiles) {
        if (!profile.exists) issues.push({ code: 'charge-profile-missing', path: `charge-profile:${profile.id}`, detail: '' });
        else if (!profile.itemExists) issues.push({ code: 'charge-item-missing', path: `charge-profile:${profile.id}`, detail: profile.itemId });
    }
    const uniqueIssues = issues.filter((issue, index, all) =>
        all.findIndex((other) => other.code === issue.code && other.path === issue.path) === index);
    if (uniqueIssues.length > 0 || mapping.resolution !== 'known') {
        const codes = [...new Set(uniqueIssues.map((i) => i.code))];
        const reason = codes.length ? `AI 装备配置不完整/不支持: ${codes.join(', ')}` : `AI 装备映射未确认: ${mapping.resolution}`;
        return { ok: false, reason, issues: uniqueIssues, mapping };
    }
    return { ok: true, reason: '', issues: [], mapping };
}

function buildMode(data: GameData, def: AttackModeDef, source: 'base' | 'item', itemUid: number | null,
    slotIndex: number | null, orderIndex: number): AIAttackModeState {
    return {
        modeId: def.id, name: def.name, type: def.type, range: def.range,
        damageCut: def.damageCut, damageBlunt: def.damageBlunt,
        totalDamage: def.damageCut + def.damageBlunt,
        penetration: def.penetration, morale: def.morale, transfer: def.transfer,
        chargeProfileIds: [...def.chargeProfileIds], source, itemUid, slotIndex, orderIndex,
    };
}

function slotAcceptsItem(def: ItemDef, slotIndex: number): boolean {
    return def.equipSlots.some((entry) => entry.slot === slotIndex) || def.useSlots.includes(slotIndex);
}

function equipSlotAcceptsItem(def: ItemDef, slotIndex: number): boolean {
    return def.equipSlots.some((entry) => entry.slot === slotIndex);
}

function socketedItem(inv: InventorySystem, slotIndex: number, depth: number): ItemInstance | null {
    const levels = inv.slots.get(slotIndex);
    if (!levels || levels.length === 0) return null;
    let d = depth;
    if (AI_HOLD_SLOTS.has(slotIndex) || WOUND_SLOT_IDS.has(slotIndex) || d < 0 || d >= levels.length) d = levels.length - 1;
    if (levels[d].length > 0) return inv.items.get(levels[d][levels[d].length - 1]) ?? null;
    for (let i = levels.length - 1; i >= 0; i--) {
        if (levels[i].length > 0) return inv.items.get(levels[i][levels[i].length - 1]) ?? null;
    }
    return null;
}

function getAllSocketedItems(inv: InventorySystem, slotIndex: number): ItemInstance[] {
    const levels = inv.slots.get(slotIndex);
    if (!levels) return [];
    const out: ItemInstance[] = [];
    for (const level of levels) for (const uid of level) {
        const item = inv.items.get(uid);
        if (item) out.push(item);
    }
    return out;
}

function totalValue(inv: InventorySystem, uid: number, guard = 0): number {
    const item = inv.items.get(uid);
    if (!item || guard > 64) return 0;
    const dur = Number.isFinite(item.durability) ? item.durability : 1;
    let value = item.identified && item.def.descAlt !== ''
        ? item.def.monetaryValueAlt * dur : item.def.monetaryValue * dur;
    for (const childUid of item.contents) {
        const child = inv.items.get(childUid);
        if (child && child.parentUid === uid) value += totalValue(inv, childUid, guard + 1);
    }
    return value;
}

function effectiveSlot(inv: InventorySystem, uid: number): number | null {
    let cur = inv.items.get(uid);
    let guard = 0;
    while (cur && guard++ < 64) {
        if (cur.slotIndex != null) return cur.slotIndex;
        if (cur.parentUid != null) { cur = inv.items.get(cur.parentUid); continue; }
        return null;
    }
    return null;
}

function removeItemAttackModes(state: AIEquipmentState, uid: number): void {
    const linked = state.attackModes.filter((mode) => mode.itemUid === uid);
    for (const mode of linked) {
        const idx = state.attackModes.indexOf(mode);
        if (idx < 0) continue;
        state.attackModes.splice(idx, 1);
        if (idx <= state.currentAttackModeIndex) {
            let next = state.currentAttackModeIndex - 1;
            if (next < 0) next = state.attackModes.length - 1;
            if (next >= state.attackModes.length) next = 0;
            state.currentAttackModeIndex = Math.max(0, next);
        }
    }
}

function addItemAttackModes(data: GameData, state: AIEquipmentState, item: ItemInstance, slotIndex: number): string | null {
    const pairs = data.creatures.itemAttackModes.get(item.defId) ?? [];
    for (const [pairSlot, modeId] of pairs) {
        if (pairSlot !== slotIndex) continue;
        const def = data.creatures.attackModes.get(modeId);
        if (!def) return `attack mode ${modeId} missing for item ${item.defId}`;
        state.attackModes.push(buildMode(data, def, 'item', item.uid, pairSlot, state.attackModes.length));
    }
    return null;
}

type SocketOutcome = { ok: true } | { ok: false; reason: string; hard?: boolean };

function aiSocketItem(inv: InventorySystem, data: GameData, state: AIEquipmentState, uid: number, slotIndex: number): SocketOutcome {
    const item = inv.items.get(uid);
    if (!item) return { ok: false, reason: 'missing-item', hard: true };
    if (!inv.slots.has(slotIndex)) return { ok: false, reason: 'slot-missing', hard: true };
    if (!slotAcceptsItem(item.def, slotIndex)) return { ok: false, reason: 'slot-reject' };
    const depth = item.def.slotDepth;
    if (!inv.isSlotDepthFree(slotIndex, depth)) return { ok: false, reason: 'slot-occupied' };
    const wasSocketed = item.slotIndex != null;
    if (wasSocketed) removeItemAttackModes(state, uid);
    const res = inv.socketItemNoSwap(uid, slotIndex);
    if (!res.ok) {
        if (wasSocketed) return { ok: false, reason: res.reason ?? 'socket-failed', hard: true };
        return { ok: false, reason: res.reason ?? 'socket-failed' };
    }
    const modeErr = addItemAttackModes(data, state, item, slotIndex);
    if (modeErr) return { ok: false, reason: modeErr, hard: true };
    return { ok: true };
}

function aiUnsocketItem(inv: InventorySystem, state: AIEquipmentState, uid: number, lockedSlots?: Set<number>): SocketOutcome {
    const item = inv.items.get(uid);
    if (!item) return { ok: false, reason: 'missing-item', hard: true };
    if (item.slotIndex == null) return { ok: false, reason: 'not-socketed' };
    if (lockedSlots?.has(item.slotIndex)) return { ok: false, reason: 'slot-locked' };
    if (item.def.socketLocked) return { ok: false, reason: 'socket-locked' };
    const res = inv.unsocketItem(uid, false);
    if (!res.ok) return { ok: false, reason: res.reason ?? 'unsocket-failed' };
    removeItemAttackModes(state, uid);
    return { ok: true };
}

function aiRemoveItem(inv: InventorySystem, state: AIEquipmentState, uid: number, lockedSlots?: Set<number>): ItemInstance | null {
    const item = inv.items.get(uid);
    if (!item) return null;
    if (item.slotIndex != null) {
        const res = aiUnsocketItem(inv, state, uid, lockedSlots);
        return res.ok ? item : null;
    }
    if (item.parentUid != null || item.unplaced || item.componentOf != null) {
        inv.unsocketToLoose(uid);
    }
    return item;
}

function aiAddItemToCapBox(inv: InventorySystem, state: AIEquipmentState, uid: number, containerUid: number): number | null {
    const item = inv.items.get(uid);
    const container = inv.items.get(containerUid);
    if (!item || !container) return uid;
    const wasSocketed = item.slotIndex != null;
    const res = inv.moveToContainer(uid, containerUid, { auto: true });
    if (!res.ok) return uid;
    if (wasSocketed) removeItemAttackModes(state, uid);
    return null;
}

function aiAddItemToSlot(inv: InventorySystem, data: GameData, state: AIEquipmentState, uid: number, slotIndex: number): number | null {
    const item = inv.items.get(uid);
    if (!item) return uid;
    if (!inv.slots.has(slotIndex)) return uid;
    if (slotAcceptsItem(item.def, slotIndex)) {
        if (inv.isSlotDepthFree(slotIndex, item.def.slotDepth)) {
            const socket = aiSocketItem(inv, data, state, uid, slotIndex);
            if (socket.ok) return null;
            if (socket.hard) return uid;
        }
        return uid;
    }
    const top = socketedItem(inv, slotIndex, -1);
    if (top && top.uid !== uid) {
        return aiAddItemToCapBox(inv, state, uid, top.uid);
    }
    return uid;
}

type TakeOutcome = { result: number | null; reason?: string };

function aiTakeItem(inv: InventorySystem, data: GameData, state: AIEquipmentState, uid: number, guard = 0, lockedSlots?: Set<number>): TakeOutcome {
    const item = inv.items.get(uid);
    if (!item) return { result: uid, reason: 'missing-item' };
    if (guard > 32) return { result: uid, reason: 'take-item-recursion' };
    for (const entry of item.def.equipSlots) {
        const slotIndex = entry.slot;
        if (!inv.slots.has(slotIndex)) continue;
        if (!equipSlotAcceptsItem(item.def, slotIndex)) continue;
        const socket = aiSocketItem(inv, data, state, uid, slotIndex);
        if (socket.ok) return { result: null };
        if (socket.hard) return { result: uid, reason: socket.reason };
        const existing = socketedItem(inv, slotIndex, item.def.slotDepth);
        if (existing && existing.uid !== uid && slotAcceptsItem(item.def, slotIndex) &&
            totalValue(inv, uid) > totalValue(inv, existing.uid)) {
            const uns = aiUnsocketItem(inv, state, existing.uid, lockedSlots);
            if (uns.ok) {
                const resock = aiSocketItem(inv, data, state, uid, slotIndex);
                if (resock.ok) {
                    const displaced = aiTakeItem(inv, data, state, existing.uid, guard + 1, lockedSlots);
                    if (displaced.result != null) {
                        return { result: existing.uid, reason: `displaced item ${existing.defId} could not be placed` };
                    }
                    return { result: null };
                }
                const restore = aiSocketItem(inv, data, state, existing.uid, slotIndex);
                if (!restore.ok) return { result: uid, reason: 'restore-displaced-failed' };
            }
        }
    }
    let last: number | null = uid;
    for (const slotIndex of AI_INV_CATEGORY_ORDER) {
        const res = aiAddItemToSlot(inv, data, state, uid, slotIndex);
        last = res;
        if (res !== uid) return { result: res };
    }
    return { result: last };
}

function collectContents(inv: InventorySystem, uid: number, out: number[], group: number, sub: number, guard = 0): void {
    if (guard > 64) return;
    const item = inv.items.get(uid);
    if (!item) return;
    for (const childUid of item.contents) {
        const child = inv.items.get(childUid);
        if (!child) continue;
        const matches = !(group > 0 && child.def.group !== group) && !(sub >= 0 && child.def.sub !== sub);
        if (matches) out.push(child.uid);
        collectContents(inv, child.uid, out, group, sub, guard + 1);
    }
}

function getAIItems(inv: InventorySystem, opts: { includeWoundSlots: boolean; includeContents: boolean; group?: number; sub?: number }): number[] {
    const group = opts.group ?? -1;
    const sub = opts.sub ?? -1;
    const out: number[] = [];
    const slots = opts.includeWoundSlots
        ? [...AI_INV_CATEGORY_ORDER, ...AI_WOUND_SLOT_ORDER] : AI_INV_CATEGORY_ORDER;
    for (const slotIndex of slots) {
        for (const item of getAllSocketedItems(inv, slotIndex)) {
            const matches = !(group > 0 && item.def.group !== group) && !(sub >= 0 && item.def.sub !== sub);
            if (matches) out.push(item.uid);
            if (opts.includeContents) collectContents(inv, item.uid, out, group, sub);
        }
    }
    return out;
}

function modeIsLoaded(data: GameData, inv: InventorySystem, itemUid: number, modeDef: AttackModeDef): boolean {
    if (modeDef.chargeProfileIds.length === 0) return true;
    const supply = chargeSupplyForInstance(inv, itemUid);
    return isChargedProfiles(data, modeDef.chargeProfileIds, supply, 1, 0, 0);
}

function validateGeneratedItems(data: GameData, inv: InventorySystem): AIEquipmentIssue[] {
    const issues: AIEquipmentIssue[] = [];
    for (const item of inv.items.values()) {
        const pairs = data.creatures.itemAttackModes.get(item.defId) ?? [];
        for (const [slotIndex, modeId] of pairs) {
            const def = data.creatures.attackModes.get(modeId);
            if (!def) {
                issues.push({ code: 'attack-mode-missing', path: `${item.defId}@${slotIndex}:${modeId}`, detail: item.def.name });
                continue;
            }
            if (def.transfer) {
                issues.push({ code: 'attack-mode-transfer-unsupported', path: `${item.defId}@${slotIndex}:${modeId}`, detail: def.name });
            }
            for (const profileId of def.chargeProfileIds) {
                const cp = data.chargeProfiles.get(profileId);
                if (!cp) issues.push({ code: 'charge-profile-missing', path: `${item.defId}@${slotIndex}:${modeId}:${profileId}`, detail: '' });
                else if (!data.items.has(cp.itemId)) issues.push({ code: 'charge-item-missing', path: `${item.defId}@${slotIndex}:${modeId}:${profileId}`, detail: cp.itemId });
            }
        }
        for (const profileId of item.def.chargeProfileIds) {
            const cp = data.chargeProfiles.get(profileId);
            if (!cp) issues.push({ code: 'charge-profile-missing', path: `${item.defId}:${profileId}`, detail: item.def.name });
            else if (!data.items.has(cp.itemId)) issues.push({ code: 'charge-item-missing', path: `${item.defId}:${profileId}`, detail: cp.itemId });
        }
    }
    return issues.filter((issue, index, all) =>
        all.findIndex((other) => other.code === issue.code && other.path === issue.path) === index);
}

export function validateAIInventoryPlain(state: PlainInventoryState, data?: GameData): string[] {
    const errors: string[] = [];
    const items = new Map<number, PlainInventoryState['items'][number]>();
    for (const item of state.items) {
        if (items.has(item.uid)) errors.push(`duplicate uid ${item.uid}`);
        items.set(item.uid, item);
        if (data && !data.items.has(item.defId)) errors.push(`uid ${item.uid} missing def ${item.defId}`);
    }
    if (state.unplaced.length > 0) errors.push(`unplaced items: ${state.unplaced.join(',')}`);
    const placed = new Set<number>();
    for (const [slotIndex, levels] of state.slots) {
        levels.forEach((level, depth) => {
            for (const uid of level) {
                if (placed.has(uid)) errors.push(`duplicate placement uid ${uid}`);
                placed.add(uid);
                const item = items.get(uid);
                if (!item) errors.push(`slot ${slotIndex}/${depth} missing uid ${uid}`);
                else if (item.slotIndex !== slotIndex || item.slotDepth !== depth)
                    errors.push(`slot ${slotIndex}/${depth} mismatch uid ${uid}`);
            }
        });
    }
    for (const item of state.items) {
        if (item.contents.length !== new Set(item.contents).size) errors.push(`uid ${item.uid} duplicate contents`);
        for (const childUid of item.contents) {
            const child = items.get(childUid);
            if (!child) errors.push(`uid ${item.uid} missing content ${childUid}`);
            else if (child.parentUid !== item.uid) errors.push(`uid ${childUid} parent mismatch`);
        }
        if (item.components.length !== new Set(item.components).size) errors.push(`uid ${item.uid} duplicate components`);
        for (const compUid of item.components) {
            const comp = items.get(compUid);
            if (!comp) errors.push(`uid ${item.uid} missing component ${compUid}`);
            else if (comp.componentOf !== item.uid) errors.push(`component ${compUid} owner mismatch`);
        }
        if (item.parentUid != null) {
            const parent = items.get(item.parentUid);
            if (!parent) errors.push(`uid ${item.uid} missing parent ${item.parentUid}`);
            else if (!parent.contents.includes(item.uid)) errors.push(`uid ${item.uid} parent contents mismatch`);
        }
        if (item.componentOf != null) {
            const owner = items.get(item.componentOf);
            if (!owner) errors.push(`component ${item.uid} missing owner ${item.componentOf}`);
            else if (!owner.components.includes(item.uid)) errors.push(`component ${item.uid} owner components mismatch`);
        }
        const owned = item.parentUid != null || item.componentOf != null || item.slotIndex != null;
        if (!owned) errors.push(`orphan uid ${item.uid} def ${item.defId}`);
        if (item.parentUid != null && item.slotIndex != null) errors.push(`uid ${item.uid} both parent and slot`);
        // cycle check through parentUid
        let cur: PlainInventoryState['items'][number] | undefined = item;
        let guard = 0;
        const seen = new Set<number>();
        while (cur?.parentUid != null && guard++ < 128) {
            if (seen.has(cur.uid)) { errors.push(`container cycle at uid ${cur.uid}`); break; }
            seen.add(cur.uid);
            cur = items.get(cur.parentUid);
        }
    }
    return errors;
}

function parseModeIdFromItemId(itemId: string): [number, number] {
    const parts = itemId.split('.');
    const group = Number.parseInt(parts[0] ?? '', 10);
    const sub = Number.parseInt(parts[1] ?? '', 10);
    return [Number.isFinite(group) ? group : 0, Number.isFinite(sub) ? sub : 0];
}

export type InstantiateAIEquipmentOptions = {
    creatureId: number;
    templateId: number;
    conditions: number[];
    roll: () => number;
    pairRange?: number | null;
    onRoll?: (draw: LootRollTrace) => void;
};

export function instantiateAIEquipment(data: GameData, opts: InstantiateAIEquipmentOptions): AIEquipmentResult {
    let draws = 0;
    const rollTrace: LootRollTrace[] = [];
    const roll = () => { draws++; return opts.roll(); };
    const fail = (reason: string, issues: AIEquipmentIssue[] = []): AIEquipmentResult => ({
        ok: false, reason, issues, rollsConsumed: draws, rollTrace: [...rollTrace],
    });
    const validation = validateAIEquipmentTemplate(data, opts.templateId);
    if (!validation.ok || !validation.mapping) return fail(validation.reason, validation.issues);
    const mapping = validation.mapping;
    const template = data.creatures.templates.get(opts.templateId)!;
    const log: HostLog = { messages: [], unsupported: [], conditionEvents: [] };
    const inv = createAIInventory(data, opts.creatureId, log);
    const state: AIEquipmentState = {
        templateId: opts.templateId,
        treasureId: template.treasureId,
        treasureCondition535: opts.conditions.includes(535),
        inventory: inv.capturePlainState(),
        attackModes: [],
        currentAttackModeIndex: 0,
        equippedAttackMode: null,
        takeOrder: [],
        equipBestWeapon: {
            condition151: opts.conditions.includes(151), earlyReturn: false, reason: '',
            pairRange: opts.pairRange ?? null, selectedModeId: null, selectedItemUid: null,
            consideredModes: 0, ammoTransfers: [], displacedUids: [],
        },
        conditionEvents: log.conditionEvents,
        unresolved: {
            conditionEffects: true, possessConditionEffects: true, stacking: true,
            armor: true, tileValueRecalculation: true, battleSettlement: true,
        },
        issues: [],
    };
    for (let i = 0; i < template.attackModeIds.length; i++) {
        const modeId = template.attackModeIds[i];
        const def = data.creatures.attackModes.get(modeId);
        if (!def) return fail(`基础攻击模式 ${modeId} 缺失`, [{ code: 'attack-mode-missing', path: `base:${modeId}`, detail: '' }]);
        if (def.transfer) return fail(`基础攻击模式 ${modeId} 为转移弹体，阶段十九不支持`,
            [{ code: 'attack-mode-transfer-unsupported', path: `base:${modeId}`, detail: def.name }]);
        state.attackModes.push(buildMode(data, def, 'base', null, null, state.attackModes.length));
    }
    const loot = generateTreasureLoot(data, inv, template.treasureId, {
        roll,
        param1: state.treasureCondition535,
        param2: false,
        param3: false,
        inPlayState: true,
        onUnsupported: (message) => { log.unsupported.push(message); },
        onRoll: (draw) => {
            const entry = { ...draw, seq: rollTrace.length };
            rollTrace.push(entry);
            opts.onRoll?.(entry);
        },
    });
    if (log.unsupported.length > 0) {
        return fail(`treasure 生成包含未支持分支: ${log.unsupported.join('; ')}`,
            log.unsupported.map((detail) => ({ code: 'treasure-generation-unsupported', path: String(template.treasureId), detail })));
    }
    if (inv.unplaced.length > 0) {
        return fail(`treasure 生成后存在未放置物品: ${inv.unplaced.join(',')}`,
            [{ code: 'generated-item-unplaced', path: String(template.treasureId), detail: inv.unplaced.join(',') }]);
    }
    const generatedIssues = validateGeneratedItems(data, inv);
    if (generatedIssues.length > 0) {
        return fail(`treasure 生成物品包含不支持配置: ${[...new Set(generatedIssues.map((i) => i.code))].join(', ')}`, generatedIssues);
    }
    const queue = [...loot.allTopUids];
    const processed = new Set<number>();
    while (queue.length > 0) {
        const uid = queue.shift()!;
        if (processed.has(uid)) continue;
        processed.add(uid);
        if (!inv.items.has(uid)) {
            return fail(`treasure 生成物品 uid ${uid} 丢失`, [{ code: 'generated-item-missing', path: String(uid), detail: '' }]);
        }
        state.takeOrder.push(uid);
        const taken = aiTakeItem(inv, data, state, uid);
        if (taken.result === uid) {
            return fail(`TakeItem 无法安置物品 ${inv.items.get(uid)?.defId ?? uid} (uid ${uid}): ${taken.reason ?? 'no slot/container'}`,
                [{ code: 'take-item-unplaced', path: String(uid), detail: inv.items.get(uid)?.defId ?? '' }]);
        }
        if (taken.result != null) {
            if (taken.result === uid) return fail(`TakeItem 递归无法安置 uid ${uid}`,
                [{ code: 'take-item-unplaced', path: String(uid), detail: '' }]);
            queue.push(taken.result);
        }
    }
    if (log.unsupported.length > 0) {
        return fail(`物品安置包含未支持分支: ${log.unsupported.join('; ')}`,
            log.unsupported.map((detail) => ({ code: 'take-item-unsupported', path: String(opts.templateId), detail })));
    }
    const baseMode = state.attackModes[state.currentAttackModeIndex] ?? state.attackModes[0] ?? null;
    const selectedInitial = baseMode;
    let selected: AIAttackModeState | null = selectedInitial;
    let selectedIsEphemeral = false;
    let selectedItemUid: number | null = selectedInitial?.itemUid ?? null;
    const eq = state.equipBestWeapon;
    if (!opts.conditions.includes(151)) {
        eq.earlyReturn = true;
        eq.reason = 'HasCondition(151) 未满足：EquipBestWeapon 立即返回，不选择任何武器模式';
    } else if (!baseMode) {
        eq.earlyReturn = true;
        eq.reason = '没有基础攻击模式，EquipBestWeapon 无当前模式';
    } else {
        let current: AIAttackModeState = baseMode;
        const currentMode = state.attackModes[state.currentAttackModeIndex];
        if (currentMode && !modeIsLoadedForState(data, inv, currentMode)) {
            current = state.attackModes[0] ?? currentMode;
        }
        const items = getAIItems(inv, { includeWoundSlots: true, includeContents: true });
        let selectedCandidate: { modeDef: AttackModeDef; itemUid: number; item: ItemInstance } | null = null;
        for (const itemUid of items) {
            const item = inv.items.get(itemUid);
            if (!item) continue;
            const pairs = data.creatures.itemAttackModes.get(item.defId) ?? [];
            for (const [slotIndex, modeId] of pairs) {
                const modeDef = data.creatures.attackModes.get(modeId);
                if (!modeDef) return fail(`攻击模式 ${modeId} 缺失`, [{ code: 'attack-mode-missing', path: `${item.defId}@${slotIndex}:${modeId}`, detail: '' }]);
                if (modeDef.transfer) {
                    return fail(`攻击模式 ${modeId} 为转移弹体，阶段十九不支持`,
                        [{ code: 'attack-mode-transfer-unsupported', path: `${item.defId}@${slotIndex}:${modeId}`, detail: modeDef.name }]);
                }
                eq.consideredModes++;
                if (modeDef.type === 1 && opts.pairRange === 0) continue;
                const candidateDamage = modeDef.damageCut + modeDef.damageBlunt;
                const currentDamage = current.damageCut + current.damageBlunt;
                if (!(candidateDamage > currentDamage)) continue;
                if (modeIsLoaded(data, inv, item.uid, modeDef)) {
                    selectedCandidate = { modeDef, itemUid: item.uid, item };
                    current = buildMode(data, modeDef, 'item', item.uid, slotIndex, current.orderIndex);
                    continue;
                }
                const firstProfileId = modeDef.chargeProfileIds[0];
                const profile = firstProfileId != null ? data.chargeProfiles.get(firstProfileId) : undefined;
                if (!profile) return fail(`充能配置 ${firstProfileId ?? -1} 缺失`,
                    [{ code: 'charge-profile-missing', path: `mode:${modeId}`, detail: '' }]);
                if (!data.items.has(profile.itemId)) return fail(`充能物品 ${profile.itemId} 缺失`,
                    [{ code: 'charge-item-missing', path: `mode:${modeId}:${firstProfileId}`, detail: profile.itemId }]);
                const [group, sub] = parseModeIdFromItemId(profile.itemId);
                const ammo = getAIItems(inv, { includeWoundSlots: false, includeContents: true, group, sub });
                if (ammo.length === 0) continue;
                const ammoUid = ammo[0];
                const fromSlot = effectiveSlot(inv, ammoUid);
                const removed = aiRemoveItem(inv, state, ammoUid);
                if (removed) {
                    const leftover = aiAddItemToCapBox(inv, state, ammoUid, item.uid);
                    const transferOk = leftover == null;
                    eq.ammoTransfers.push({ ammoUid, weaponUid: item.uid, fromSlot, ok: transferOk });
                    if (transferOk) {
                        selectedCandidate = { modeDef, itemUid: item.uid, item };
                        current = buildMode(data, modeDef, 'item', item.uid, slotIndex, current.orderIndex);
                    } else if (leftover != null) {
                        if (fromSlot != null) {
                            const restored = aiAddItemToSlot(inv, data, state, leftover, fromSlot);
                            if (restored !== null) {
                                return fail(`弹药退回槽位失败 uid ${leftover}`,
                                    [{ code: 'ammo-restore-failed', path: String(leftover), detail: '' }]);
                            }
                        } else {
                            return fail(`弹药转移失败且无原槽位可退回 uid ${leftover}`,
                                [{ code: 'ammo-transfer-failed', path: String(leftover), detail: '' }]);
                        }
                    }
                }
            }
        }
        if (selectedCandidate) {
            selected = buildMode(data, selectedCandidate.modeDef, 'item', selectedCandidate.itemUid, null, -1);
            selectedIsEphemeral = true;
            selectedItemUid = selectedCandidate.itemUid;
        }
    }
    const lockedSlots = new Set<number>();
    if (!eq.earlyReturn && selected && (selectedIsEphemeral || selected !== selectedInitial)) {
        let changeMode = false;
        if (selected.itemUid != null) {
            const item = inv.items.get(selected.itemUid);
            if (!item) return fail(`EquipBestWeapon 选中物品 uid ${selected.itemUid} 不存在`, [{ code: 'selected-item-missing', path: String(selected.itemUid), detail: '' }]);
            const pairs = data.creatures.itemAttackModes.get(item.defId) ?? [];
            const pair = pairs.find((p) => p[1] === selected!.modeId);
            if (!pair) return fail(`物品 ${item.defId} 缺少攻击模式 ${selected.modeId} 的槽位映射`,
                [{ code: 'attack-mode-slot-missing', path: `${item.defId}:${selected.modeId}`, detail: '' }]);
            const targetSlot = pair[0];
            if (!inv.slots.has(targetSlot)) return fail(`目标槽位 ${targetSlot} 在 AI 私有库存中不存在`,
                [{ code: 'slot-missing', path: String(targetSlot), detail: '' }]);
            if (item.slotIndex !== targetSlot) {
                const displacedThisStep: number[] = [];
                if (!inv.isSlotDepthFree(targetSlot, item.def.slotDepth)) {
                    const existing = socketedItem(inv, targetSlot, item.def.slotDepth);
                    if (existing) {
                        const displaced = aiUnsocketItem(inv, state, existing.uid);
                        if (!displaced.ok) return fail(`无法腾出槽位 ${targetSlot}：${displaced.reason}`,
                            [{ code: 'slot-displace-failed', path: String(existing.uid), detail: displaced.reason }]);
                        displacedThisStep.push(existing.uid);
                        eq.displacedUids.push(existing.uid);
                    }
                }
                const removed = aiRemoveItem(inv, state, item.uid);
                if (!removed) return fail(`无法从当前位置取出选中物品 uid ${item.uid}`,
                    [{ code: 'selected-remove-failed', path: String(item.uid), detail: '' }]);
                const socketed = aiSocketItem(inv, data, state, item.uid, targetSlot);
                if (!socketed.ok) {
                    return fail(`EquipBestWeapon 装备选中物品失败: ${socketed.reason}`,
                        [{ code: 'equip-socket-failed', path: String(item.uid), detail: socketed.reason }]);
                }
                lockedSlots.add(targetSlot);
                try {
                    for (const displacedUid of displacedThisStep) {
                        const displaced = aiTakeItem(inv, data, state, displacedUid, 0, lockedSlots);
                        if (displaced.result != null) {
                            return fail(`EquipBestWeapon 腾出物品 uid ${displacedUid} 无法重新安置`,
                                [{ code: 'displaced-take-failed', path: String(displacedUid), detail: displaced.reason ?? '' }]);
                        }
                    }
                } finally {
                    lockedSlots.delete(targetSlot);
                }
                const linked = state.attackModes.find((m) => m.itemUid === item.uid && m.modeId === selected!.modeId);
                if (!linked) return fail(`装备后未找到攻击模式 ${selected.modeId}`,
                    [{ code: 'attack-mode-link-missing', path: String(selected.modeId), detail: '' }]);
                selected = linked;
                changeMode = true;
            } else {
                const linked = state.attackModes.find((m) => m.itemUid === item.uid && m.modeId === selected!.modeId);
                if (!linked) return fail(`已装备物品缺少攻击模式 ${selected.modeId}`,
                    [{ code: 'attack-mode-link-missing', path: String(selected.modeId), detail: '' }]);
                selected = linked;
                changeMode = true;
            }
        } else {
            changeMode = true;
        }
        if (changeMode) {
            const idx = selected ? state.attackModes.indexOf(selected) : -1;
            if (idx >= 0) {
                state.currentAttackModeIndex = idx;
            }
        }
        eq.selectedModeId = selected?.modeId ?? null;
        eq.selectedItemUid = selected?.itemUid ?? null;
        eq.reason = 'EquipBestWeapon 已按 GetItems 顺序与严格更高伤害选择武器模式';
    } else if (eq.earlyReturn) {
        eq.selectedModeId = state.attackModes[state.currentAttackModeIndex]?.modeId ?? null;
        eq.selectedItemUid = state.attackModes[state.currentAttackModeIndex]?.itemUid ?? null;
    } else {
        eq.selectedModeId = state.attackModes[state.currentAttackModeIndex]?.modeId ?? null;
        eq.selectedItemUid = state.attackModes[state.currentAttackModeIndex]?.itemUid ?? null;
        eq.reason = '候选武器模式伤害均未超过当前模式；EquipBestWeapon 保持当前模式';
    }
    state.inventory = inv.capturePlainState();
    state.equippedAttackMode = state.attackModes[state.currentAttackModeIndex] ?? null;
    const invErrors = validateAIInventoryPlain(state.inventory, data);
    if (invErrors.length > 0) {
        return fail(`AI 私有库存不变量失败: ${invErrors.join('; ')}`,
            invErrors.map((detail) => ({ code: 'inventory-invariant', path: String(opts.templateId), detail })));
    }
    return { ok: true, state, rollsConsumed: draws, rollTrace: [...rollTrace] };
}

function modeIsLoadedForState(data: GameData, inv: InventorySystem, mode: AIAttackModeState): boolean {
    if (mode.chargeProfileIds.length === 0) return true;
    const itemUid = mode.itemUid;
    if (itemUid == null) {
        const supply = new Map<string, { count: number; durability: number }>();
        return isChargedProfiles(data, mode.chargeProfileIds, supply, 1, 0, 0);
    }
    return isChargedProfiles(data, mode.chargeProfileIds, chargeSupplyForInstance(inv, itemUid), 1, 0, 0);
}

export function restoreAIInventory(data: GameData, creatureId: number, snapshot: PlainInventoryState): { inv: InventorySystem | null; error: string | null } {
    const log: HostLog = { messages: [], unsupported: [], conditionEvents: [] };
    const inv = createAIInventory(data, creatureId, log);
    const error = inv.restorePlainState(snapshot, (id) => data.items.get(id));
    if (error) return { inv: null, error };
    const errors = validateAIInventoryPlain(snapshot, data);
    if (errors.length > 0) return { inv: null, error: errors.join('; ') };
    return { inv, error: null };
}
