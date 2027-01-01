import type { ConditionDef, ItemDef } from './game-data';
import { WOUND_SLOT_IDS } from './wounds';

// GUIInventorySlot.CapacityPixel = GUIValues.m_fItemZoom * 10; res2 has Item.zoom=2.
export const ITEM_ZOOM = 2;
export const CAPACITY_PIXEL = ITEM_ZOOM * 10; // 20 px per capacity cell at zoom 2

export const GUIFIT_CANNOT_FIT = 0;
export const GUIFIT_CAN_SOCKET_SWAP = 1;
export const GUIFIT_CAN_FIT_SWAP = 2;
export const GUIFIT_CAN_STACK_PARTIAL = 3;
export const GUIFIT_CAN_SOCKET = 4;
export const GUIFIT_CAN_STACK_FULL = 5;
export const GUIFIT_CAN_FIT = 6;
export const GUIFIT_CAN_FIT_SUB = 7;
export const GUIFIT_CAN_SOCKET_PARTIAL = 8;

// GUIInventory constructor slot creation order and stack allowances.
export const INV_SLOT_ORDER = [2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 17, 22, 23, 20, 21];

export const SLOT_DEFS: Record<number, { name: string; allowances: number[]; carried: boolean; button: string; buttonOn: string }> = {
    2: { name: 'LEFT SHOE', allowances: [1], carried: true, button: 'btn_inv_body_shoel.png', buttonOn: 'btn_inv_body_shoel_on.png' },
    3: { name: 'RIGHT SHOE', allowances: [1], carried: true, button: 'btn_inv_body_shoer.png', buttonOn: 'btn_inv_body_shoer_on.png' },
    4: { name: 'LEGS', allowances: [1], carried: true, button: 'btn_inv_body_legs.png', buttonOn: 'btn_inv_body_legs_on.png' },
    5: { name: 'LEFT WRIST', allowances: [1], carried: true, button: 'btn_inv_body_wristl.png', buttonOn: 'btn_inv_body_wristl_on.png' },
    6: { name: 'RIGHT WRIST', allowances: [1], carried: true, button: 'btn_inv_body_wristr.png', buttonOn: 'btn_inv_body_wristr_on.png' },
    7: { name: 'LEFT HAND', allowances: [1], carried: true, button: 'btn_inv_body_handl.png', buttonOn: 'btn_inv_body_handl_on.png' },
    8: { name: 'RIGHT HAND', allowances: [1], carried: true, button: 'btn_inv_body_handr.png', buttonOn: 'btn_inv_body_handr_on.png' },
    11: { name: 'TORSO', allowances: [3, 1, 1, 1], carried: true, button: 'btn_inv_body_torso.png', buttonOn: 'btn_inv_body_torso_on.png' },
    12: { name: 'BELT', allowances: [1], carried: true, button: 'btn_inv_body_belt.png', buttonOn: 'btn_inv_body_belt_on.png' },
    13: { name: 'LEFT SHOULDER', allowances: [1], carried: true, button: 'btn_inv_body_shoulderl.png', buttonOn: 'btn_inv_body_shoulderl_on.png' },
    14: { name: 'RIGHT SHOULDER', allowances: [1], carried: true, button: 'btn_inv_body_shoulderr.png', buttonOn: 'btn_inv_body_shoulderr_on.png' },
    17: { name: 'HEAD', allowances: [1], carried: true, button: 'btn_inv_body_head.png', buttonOn: 'btn_inv_body_head_on.png' },
    20: { name: 'HOLD IN LEFT HAND', allowances: [1], carried: true, button: 'btn_inv_body_holdl.png', buttonOn: 'btn_inv_body_holdl_on.png' },
    21: { name: 'HOLD IN RIGHT HAND', allowances: [1], carried: true, button: 'btn_inv_body_holdr.png', buttonOn: 'btn_inv_body_holdr_on.png' },
    22: { name: 'BACKPACK', allowances: [1], carried: true, button: 'btn_inv_backpack.png', buttonOn: 'btn_inv_backpack_on.png' },
    23: { name: 'NECK #1', allowances: [3], carried: true, button: 'btn_inv_neck.png', buttonOn: 'btn_inv_neck_on.png' },
    // GUIInventory.as:576-577: camp slot 208 and available-camp list slot 209 are NOT carried and NOT in vInvCategories.
    208: { name: 'CAMP', allowances: [1], carried: false, button: 'btn_camp.png', buttonOn: 'btn_camp_on.png' },
    209: { name: 'AVAILABLE CAMP SITES', allowances: [1], carried: false, button: 'blank.png', buttonOn: 'blank.png' },
};
export const GROUND_SLOT = 200;

export type CampStatsFields = {
    awareness: number;
    visibility: number;
    wetTempAdjust: number;
    healPerHourMod: number;
    sleepQuality: number;
};

export type CampRuntimeData = {
    subType: number;
    // m_objCond.m_aModifiers after ItemCamp.Randomize: [m_fSleepAwareness, m_fVisibility, WetTempAdjustMod, m_fHealPerHourMod, fSleepQuality].
    conditionModifiers: number[];
    // ItemCamp's own 5 public fields used by GUITintBar UpdateCampStats (include gear stats from contents).
    stats: CampStatsFields;
    // m_dictConds[id].m_nStacked counts.
    condStacks: Record<string, number>;
};

export type ItemInstance = {
    uid: number;
    defId: string;
    def: ItemDef;
    durability: number;
    desc: string;
    identified: boolean;
    contents: number[];
    parentUid: number | null;
    offsetX: number;
    offsetY: number;
    slotIndex: number | null;
    slotDepth: number;
    rotations: number;
    equipped: boolean;
    unplaced: boolean;
    // ItemInstance.m_vComponents (independent component instance uids).
    components: number[];
    componentOf: number | null;
    hintRecipeId?: number;
    camp?: CampRuntimeData;
    // ItemInstance.m_objLastDegradeDate (ms timestamp; undefined/null means uninitialized).
    lastDegradeMs?: number | null;
};

// ItemInstance.strDesc/m_bIdentified consistency: saved desc is derived from
// the persisted Identified flag (SaveGameItem.as stores Identified only), while
// descAlt-empty items (newspapers, recipe hints) may append dynamic suffix text.
export function itemDescriptionMatchesState(def: ItemDef, identified: boolean, desc: string): boolean {
    if (typeof identified !== 'boolean' || typeof desc !== 'string') return false;
    if (def.descAlt !== '') return desc === (identified ? def.descAlt : def.desc);
    return desc.startsWith(def.desc);
}

export type PlainItemState = {
    uid: number;
    defId: string;
    durability: number;
    desc: string;
    identified: boolean;
    contents: number[];
    parentUid: number | null;
    offsetX: number;
    offsetY: number;
    slotIndex: number | null;
    slotDepth: number;
    rotations: number;
    equipped: boolean;
    unplaced: boolean;
    components: number[];
    componentOf: number | null;
    hintRecipeId?: number;
    camp?: CampRuntimeData;
    lastDegradeMs?: number | null;
};

export type PlainInventoryState = {
    items: PlainItemState[];
    slots: [number, number[][]][];
    unplaced: number[];
    nextUid: number;
};

export type LocationSnapshot = {
    kind: 'slot' | 'container' | 'none';
    slotIndex?: number;
    depth?: number;
    containerUid?: number;
    hexKey?: string;
    x?: number;
    y?: number;
};

export type ItemSnapshot = {
    uid: number;
    defId: string;
    name: string;
    desc: string;
    width: number;
    height: number;
    storedWidth: number;
    storedHeight: number;
    image: string;
    weight: number;
    weightWithContents: number;
    durability: number;
    identified: boolean;
    equipped: boolean;
    location: LocationSnapshot;
    parentUid: number | null;
    contents: number[];
    unplaced: boolean;
    components: number[];
    componentOf: number | null;
    rotations: number;
    stackCount: number;
    stackLeaderUid: number;
    group: number;
    sub: number;
    stackLimit: number;
    ignoreSubGroupWhenStacking: boolean;
    hintRecipeId?: number;
};

export type GroundSnapshot = {
    containerUid: number;
    capacity: { w: number; h: number } | null;
    items: {
        uid: number; defId: string; name: string; width: number; height: number; x: number; y: number; image: string;
        rotations: number; stackCount: number; stackLeaderUid: number;
    }[];
};

export type MoveOutcome = {
    ok: boolean;
    reason?: string;
    message?: string;
    result?: number;
    uid: number;
    movedUids?: number[];
    stackTargetUid?: number;
    stackCount?: number;
    splitRemainingUids?: number[];
    oldLocation?: LocationSnapshot;
    newLocation?: LocationSnapshot;
};

export type MoveToContainerOptions = {
    x?: number; y?: number; auto?: boolean;
    wholeStack?: boolean;
    count?: number;
    rotations?: number;
};

export type MoveToSlotOptions = {
    wholeStack?: boolean;
    count?: number;
    rotations?: number;
};

type ContainerFit = {
    result: number;
    x?: number;
    y?: number;
    stackTargetUid?: number;
    stackTargetUids?: number[];
    stackFree?: number;
    targetContainerUid?: number;
    nestedContainerUid?: number;
};

export type InventoryHost = {
    addCondition(id: number): void;
    removeCondition(id: number): void;
    message(text: string, color?: number): void;
    noteUnsupported(text: string): void;
    onInventoryChanged(): void;
    onWoundSlotEquipChange?(slotIndex: number, item: ItemInstance, add: boolean): void;
    gameNowMs?(): number;
    conditionDef?(id: number): ConditionDef | undefined;
    isCharged?(uid: number, uses: number, hours: number, hexes: number): boolean;
    currentHexMapIndex?(): number | null;
    currentHexKey?(): string | null;
    setCampConditionFlag?(active: boolean): void;
};

function imageSizeForSize(def: ItemDef, imageIndex: number): { w: number; h: number } {
    const idx = imageIndex >= 0 && imageIndex < def.imageNames.length ? imageIndex : 0;
    const name = def.imageNames[idx] ?? def.imageNames[0] ?? '';
    if (name === '' || name === 'blank.png') return { w: CAPACITY_PIXEL, h: CAPACITY_PIXEL };
    const x2 = __IMAGE_SIZES__['x2_' + name];
    if (x2) return { w: x2[0], h: x2[1] };
    const base = __IMAGE_SIZES__[name];
    if (base) return { w: base[0] * ITEM_ZOOM, h: base[1] * ITEM_ZOOM };
    return { w: CAPACITY_PIXEL, h: CAPACITY_PIXEL };
}

export function capacityPx(def: ItemDef): { w: number; h: number } | null {
    const cap = def.capacities[0];
    if (!cap) return null;
    return { w: cap.w * CAPACITY_PIXEL, h: cap.h * CAPACITY_PIXEL };
}

export function itemImageIndex(def: ItemDef, opts: { slotIndex?: number | null; hasContents?: boolean } = {}): number {
    const mode = opts.hasContents ? 1 : 0;
    if (opts.slotIndex != null) {
        const entry = def.equipSlots.find((e) => e.slot === opts.slotIndex);
        if (entry) return mode === 0 ? entry.stored : entry.full;
    }
    return mode === 0 ? def.imageUsage[0] : def.imageUsage[1];
}

export function itemImageName(def: ItemDef, imageIndex?: number): string {
    const idx = imageIndex ?? def.imageUsage[0];
    return def.imageNames[idx] ?? def.imageNames[0] ?? 'blank.png';
}

export function normalizeRotation(angle: number): number {
    if (!Number.isFinite(angle)) return 0;
    const quarter = Math.round(angle / 90) * 90;
    return ((quarter % 360) + 360) % 360;
}

export function itemSize(def: ItemDef, opts: { slotIndex?: number | null; hasContents?: boolean; rotations?: number } = {}): { w: number; h: number } {
    const base = imageSizeForSize(def, itemImageIndex(def, opts));
    if (normalizeRotation(opts.rotations ?? 0) % 180 === 90) return { w: base.h, h: base.w };
    return base;
}

function rectsOverlap(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

export class InventorySystem {
    readonly items = new Map<number, ItemInstance>();
    readonly slots = new Map<number, number[][]>();
    readonly groundContainers = new Map<string, number>();
    readonly siteContainers = new Map<string, number>();
    readonly unplaced: number[] = [];
    // FlxHexTile.m_vCampItems by hex.nMapIndex, and ItemCamp home hex lookup.
    readonly tileCamps = new Map<number, number[]>();
    readonly campHomeHex = new Map<number, number>();
    // Creature.m_dictCamps (mapIndex -> remembered indices into tileCamps).
    readonly campKnownIndices = new Map<number, number[]>();
    // FlxHexTile.IsCampTile (m_bCampTile) by mapIndex.
    readonly campMarkers = new Set<number>();
    availCampContainerUid: number | null = null;
    private possessApplied = new Map<number, number>();
    private inPossessSync = false;
    lastFailure: { operation: string; uid: number; reason: string; message: string } | null = null;
    private nextUid = 1;
    private readonly slotAllowances: Record<number, number[]> | null;

    constructor(
        private readonly getDef: (id: string) => ItemDef | undefined,
        private readonly host: InventoryHost,
        options: { slotOrder?: number[]; slotAllowances?: Record<number, number[]>; uidStart?: number; includeWoundSlots?: boolean } = {},
    ) {
        this.slotAllowances = options.slotAllowances ?? null;
        for (const slotIndex of options.slotOrder ?? INV_SLOT_ORDER) {
            const allowances = this.allowancesFor(slotIndex);
            if (allowances) this.slots.set(slotIndex, allowances.map(() => []));
        }
        // GUIInventoryWound slots (100..116) are vSocketedItems[0] lists with allowance [1].
        if (options.includeWoundSlots !== false) {
            for (const woundId of WOUND_SLOT_IDS) this.slots.set(woundId, [[]]);
        }
        this.nextUid = options.uidStart ?? 1;
    }

    private allowancesFor(slotIndex: number): number[] | null {
        return this.slotAllowances?.[slotIndex] ?? SLOT_DEFS[slotIndex]?.allowances ?? (WOUND_SLOT_IDS.has(slotIndex) ? [1] : null);
    }

    private slotDepthFor(slotIndex: number, item: ItemInstance): number {
        if (slotIndex === 20 || slotIndex === 21 || WOUND_SLOT_IDS.has(slotIndex)) return 0;
        return item.def.slotDepth;
    }

    isSlotDepthFree(slotIndex: number, depth: number): boolean {
        const levels = this.slots.get(slotIndex);
        const allowances = this.allowancesFor(slotIndex);
        if (!levels || !allowances) return false;
        if (slotIndex === 20 || slotIndex === 21 || WOUND_SLOT_IDS.has(slotIndex)) {
            return (levels[0]?.length ?? 0) < allowances[0];
        }
        return depth >= 0 && depth < levels.length && depth < allowances.length && levels[depth].length < allowances[depth];
    }

    // ItemInstance constructor equivalent.
    createInstance(defId: string, quantity = 1): ItemInstance[] {
        const def = this.getDef(defId);
        if (!def) {
            this.host.noteUnsupported(`物品定义不存在: ${defId}`);
            return [];
        }
        if (def.capacities.length > 0) {
            // Contents are generated from nTreasureID in the original ItemInstance
            // constructor; containers in this stage are filled by explicit moves.
        }
        const result: ItemInstance[] = [];
        // Every unit is an independent ItemInstance with its own uid and
        // durability; no merged-count replacement is used.
        for (let i = 0; i < quantity; i++) {
            const uid = this.nextUid++;
            const inst: ItemInstance = {
                uid,
                defId,
                def,
                durability: def.durability,
                desc: def.desc,
                identified: def.descAlt === '',
                contents: [],
                parentUid: null,
                offsetX: 0,
                offsetY: 0,
                slotIndex: null,
                slotDepth: 0,
                rotations: 0,
                equipped: false,
                unplaced: false,
                components: [],
                componentOf: null,
            };
            if (def.degrades || def.dischargeEquip || def.dischargeTime) {
                inst.lastDegradeMs = this.host.gameNowMs?.() ?? null;
            }
            if (def.group === 12) {
                this.initCampData(inst, def.campBaseMods ?? [0, 0, 0, 0, 0]);
            }
            this.items.set(uid, inst);
            result.push(inst);
        }
        return result;
    }

    private fail(operation: string, uid: number, reason: string, message: string): MoveOutcome {
        this.lastFailure = { operation, uid, reason, message };
        return { ok: false, uid, reason, message };
    }

    acceptsSlot(item: ItemInstance, slotIndex: number): boolean {
        return (
            item.def.equipSlots.some((e) => e.slot === slotIndex) ||
            item.def.useSlots.includes(slotIndex)
        );
    }

    slotItems(slotIndex: number): number[] {
        const levels = this.slots.get(slotIndex);
        if (!levels) return [];
        const out: number[] = [];
        for (const level of levels) out.push(...level);
        return out;
    }

    topItemInSlot(slotIndex: number): ItemInstance | null {
        const levels = this.slots.get(slotIndex);
        if (!levels) return null;
        for (let d = levels.length - 1; d >= 0; d--) {
            const arr = levels[d];
            if (arr.length > 0) return this.items.get(arr[arr.length - 1]) ?? null;
        }
        return null;
    }

    itemAtDepth(slotIndex: number, depth: number): ItemInstance | null {
        const levels = this.slots.get(slotIndex);
        if (!levels || depth < 0 || depth >= levels.length) return null;
        const arr = levels[depth];
        if (arr.length === 0) return null;
        return this.items.get(arr[arr.length - 1]) ?? null;
    }

    private ensureSlotLevels(slotIndex: number): number[][] {
        let levels = this.slots.get(slotIndex);
        if (!levels) {
            const allowances = this.allowancesFor(slotIndex);
            if (!allowances) return [];
            levels = allowances.map(() => []);
            this.slots.set(slotIndex, levels);
        }
        return levels;
    }

    availCampContainer(create = true): ItemInstance | null {
        if (this.availCampContainerUid != null) {
            const found = this.items.get(this.availCampContainerUid);
            if (found) return found;
        }
        if (!create) return null;
        const container = this.createInstance('93.5', 1)[0];
        if (!container) return null;
        this.availCampContainerUid = container.uid;
        return container;
    }

    // ItemInstance.Slot resolution: root socketed slot or recursive parent container's slot;
    // ground 93.4 container behaves as slot 200, avail camp 93.5 container as slot 209.
    effectivePlayerSlot(uid: number, guard = 0): number | null {
        if (guard > 64) return null;
        const item = this.items.get(uid);
        if (!item || item.unplaced || item.componentOf != null) return null;
        if (item.slotIndex != null) return item.slotIndex;
        for (const cid of this.groundContainers.values()) if (cid === uid) return GROUND_SLOT;
        if (uid === this.availCampContainerUid) return 209;
        if (item.parentUid != null) return this.effectivePlayerSlot(item.parentUid, guard + 1);
        return null;
    }

    private purgeCampRefs(uid: number): void {
        this.campHomeHex.delete(uid);
        for (const [k, list] of this.tileCamps) {
            const i = list.indexOf(uid);
            if (i >= 0) list.splice(i, 1);
            if (list.length === 0) this.tileCamps.delete(k);
        }
    }

    releaseToLooseTileList(uid: number): void {
        const item = this.items.get(uid);
        if (!item) return;
        if (item.parentUid == null && item.slotIndex == null) return;
        this.unsocketToLoose(uid);
    }

    unsocketToLoose(uid: number): void {
        const item = this.items.get(uid);
        if (!item) return;
        const oldSlot = item.slotIndex;
        this.detach(uid);
        if (oldSlot != null) this.commitEquipChange(uid, oldSlot, null);
        this.changed();
    }

    // ItemCamp initialization after ItemCamp.Randomize.
    initCampData(inst: ItemInstance, conditionModifiers: number[]): void {
        inst.camp = {
            subType: inst.def.sub,
            conditionModifiers: [...conditionModifiers],
            stats: { awareness: 0, visibility: 1, wetTempAdjust: 0, healPerHourMod: 0, sleepQuality: 0 },
            condStacks: {},
        };
        this.recomputeCampStats(inst);
    }

    // Deterministic recomputation of ItemCamp's 5 public fields from base modifiers +
    // contents' slot-208 possess conditions (ItemCamp.UpdateCampStats / GetStatsFromCondition).
    // Only field names that are own properties on AS3 ItemCamp apply.
    recomputeCampStats(campItem: ItemInstance): void {
        const c = campItem.camp;
        if (!c) return;
        const stats: CampStatsFields = { awareness: 0, visibility: 1, wetTempAdjust: 0, healPerHourMod: 0, sleepQuality: 0 };
        const cm = c.conditionModifiers;
        stats.awareness += cm[0] ?? 0;
        stats.visibility += cm[1] ?? 0;
        stats.wetTempAdjust += cm[2] ?? 0;
        stats.healPerHourMod += cm[3] ?? 0;
        stats.sleepQuality += cm[4] ?? 0;

        const counts = new Map<number, number>();
        const visit = (uid: number) => {
            const it = this.items.get(uid);
            if (!it) return;
            for (const entry of it.def.possessConditions) {
                if (entry.slot !== 208 || entry.condition <= 0) continue;
                counts.set(entry.condition, (counts.get(entry.condition) ?? 0) + 1);
            }
            for (const childUid of it.contents) visit(childUid);
        };
        for (const childUid of campItem.contents) visit(childUid);
        c.condStacks = {};
        for (const [cid, count] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
            c.condStacks[String(cid)] = count;
            this.addCampConditionFields(stats, cid, count);
        }
        c.stats = stats;
    }

    // Applies a condition's positive field effects onto ItemCamp's own 5 fields,
    // honoring PlayerCondition.ApplyConditionEffects stackability (times applied).
    private addCampConditionFields(stats: CampStatsFields, cid: number, count: number, removeSign = 1): void {
        const def = this.host.conditionDef?.(cid);
        if (!def || count <= 0) return;
        const applications = def.stackable ? count : 1;
        for (let a = 0; a < applications; a++) {
            for (let i = 0; i < def.fieldNames.length; i++) {
                const f = def.fieldNames[i];
                const m = Number(def.modifiers[i] ?? 0) * removeSign;
                if (f === 'm_fSleepAwareness') stats.awareness += m;
                else if (f === 'm_fVisibility') stats.visibility += m;
                else if (f === 'WetTempAdjustMod') stats.wetTempAdjust += m;
                else if (f === 'm_fHealPerHourMod') stats.healPerHourMod += m;
                else if (f === 'fSleepQuality') stats.sleepQuality += m;
            }
        }
    }

    // ItemCamp.IncrementStackingStats for a kit item (camps.json probe / direct stat updates).
    incrementCampStackingStats(campItem: ItemInstance, kit: ItemInstance | ItemDef, delta: number): void {
        if (!campItem.camp || !Number.isFinite(delta)) return;
        const steps = Math.abs(Math.trunc(delta));
        const kitDef = 'def' in kit ? kit.def : kit;
        const entries = kitDef.possessConditions.filter((e) => e.slot === 208 && e.condition > 0);
        for (let n = 0; n < steps; n++) {
            for (const entry of entries) {
                const cid = entry.condition;
                const def = this.host.conditionDef?.(cid);
                const key = String(cid);
                if (delta > 0) {
                    const cur = campItem.camp.condStacks[key] ?? 0;
                    const next = cur + 1;
                    campItem.camp.condStacks[key] = next;
                    if (next === 1 || def?.stackable) this.addCampConditionFields(campItem.camp.stats, cid, 1);
                } else {
                    let working = campItem.camp.condStacks[key] ?? 0;
                    if (def?.removeAll && working > 1) working = 1;
                    working -= 1;
                    if (working === 0) delete campItem.camp.condStacks[key]; else campItem.camp.condStacks[key] = working;
                    if ((working === 0 || def?.stackable) && working >= 0) {
                        this.addCampConditionFields(campItem.camp.stats, cid, 1, -1);
                    }
                }
            }
        }
    }

    private groundItemOnCurrentHex(uid: number, groundUid: number): boolean {
        let cur: number | null = uid;
        let guard = 0;
        while (cur != null && guard++ < 64) {
            if (cur === groundUid) return true;
            cur = this.items.get(cur)?.parentUid ?? null;
        }
        return false;
    }

    // ItemInstance.UpdatePossessConditions for player conditions: computed declaratively
    // from current item placements so moves, swaps, sort and rollback cannot drift stacks.
    syncPossessConditions(): void {
        if (this.inPossessSync) return;
        this.inPossessSync = true;
        try {
            const desired = new Map<number, number>();
            for (const [uid, item] of this.items) {
                if (item.componentOf != null) continue;
                const effSlot = this.effectivePlayerSlot(uid);
                if (effSlot == null || effSlot === 212) continue;
                if (effSlot === GROUND_SLOT) {
                    const curKey = this.host.currentHexKey?.() ?? null;
                    const groundUid = curKey != null ? this.groundContainers.get(curKey) : undefined;
                    if (groundUid == null || this.effectivePlayerSlot(uid) !== GROUND_SLOT ||
                        !this.groundItemOnCurrentHex(uid, groundUid)) continue;
                }
                if (item.def.dischargeTime || item.def.dischargeHex) {
                    const charged = this.host.isCharged ? this.host.isCharged(uid, 0, 0.1, 1) : true;
                    if (!charged) continue;
                }
                for (const entry of item.def.possessConditions) {
                    if (entry.condition <= 0) continue;
                    if (entry.slot !== null && entry.slot !== 0 && entry.slot !== effSlot) continue;
                    desired.set(entry.condition, (desired.get(entry.condition) ?? 0) + 1);
                }
            }
            const allIds = new Set<number>([...this.possessApplied.keys(), ...desired.keys()]);
            for (const id of [...allIds].sort((a, b) => a - b)) {
                const a = this.possessApplied.get(id) ?? 0;
                const d = desired.get(id) ?? 0;
                for (let i = 0; i < a - d; i++) this.host.removeCondition(id);
                for (let i = 0; i < d - a; i++) this.host.addCondition(id);
            }
            this.possessApplied = new Map(desired);
            const active208 = this.topItemInSlot(208);
            this.host.setCampConditionFlag?.(!!active208?.camp);
        } finally {
            this.inPossessSync = false;
        }
    }

    private changed(): void {
        for (const item of this.items.values()) if (item.camp) this.recomputeCampStats(item);
        this.syncPossessConditions();
        this.host.onInventoryChanged();
    }

    groundContainer(hexKey: string, create = true): ItemInstance | null {
        const existing = this.groundContainers.get(hexKey);
        if (existing != null) return this.items.get(existing) ?? null;
        if (!create) return null;
        const container = this.createInstance('93.4', 1)[0];
        if (!container) return null;
        this.groundContainers.set(hexKey, container.uid);
        return container;
    }

    siteContainer(hexKey: string): ItemInstance | null {
        const existing = this.siteContainers.get(hexKey);
        if (existing != null) return this.items.get(existing) ?? null;
        const container = this.createInstance('93.4', 1)[0];
        if (!container) return null;
        this.siteContainers.set(hexKey, container.uid);
        return container;
    }

    groundInstances(hexKey: string): ItemInstance[] {
        const container = this.groundContainer(hexKey, false);
        if (!container) return [];
        return container.contents.map((uid) => this.items.get(uid)).filter((i): i is ItemInstance => !!i);
    }

    locationOf(uid: number): LocationSnapshot {
        const item = this.items.get(uid);
        if (!item) return { kind: 'none' };
        if (item.unplaced) return { kind: 'none' };
        if (item.slotIndex != null) return { kind: 'slot', slotIndex: item.slotIndex, depth: item.slotDepth };
        if (item.parentUid != null) {
            const parent = this.items.get(item.parentUid);
            let hexKey: string | undefined;
            if (parent) {
                for (const [key, containerUid] of this.groundContainers) {
                    if (containerUid === parent.uid) {
                        hexKey = key;
                        break;
                    }
                }
            }
            return { kind: 'container', containerUid: item.parentUid, hexKey, x: item.offsetX, y: item.offsetY };
        }
        return { kind: 'none' };
    }

    // Legacy/test helpers
    carriedSlotsItems(): ItemInstance[] {
        const out: ItemInstance[] = [];
        for (const slotIndex of INV_SLOT_ORDER) {
            for (const uid of this.slotItems(slotIndex)) {
                const item = this.items.get(uid);
                if (item) out.push(item);
            }
        }
        return out;
    }

    // GetItems(true,true,true,false): all carried top-level items and nested contents.
    playerItemsRecursive(): ItemInstance[] {
        const out: ItemInstance[] = [];
        const visit = (item: ItemInstance) => {
            out.push(item);
            for (const childUid of item.contents) {
                const child = this.items.get(childUid);
                if (child) visit(child);
            }
        };
        for (const item of this.carriedSlotsItems()) visit(item);
        return out;
    }

    private canStackDefsOn(movingDef: ItemDef, targetDef: ItemDef): boolean {
        return movingDef.group === targetDef.group && targetDef.stackLimit > 1 &&
            (movingDef.ignoreSubGroupWhenStacking || targetDef.sub === movingDef.sub);
    }

    private stackClassCompatible(a: ItemDef, b: ItemDef): boolean {
        return a.group === b.group && a.stackLimit > 1 && b.stackLimit > 1 &&
            (this.canStackDefsOn(a, b) || this.canStackDefsOn(b, a));
    }

    // Stack members remain independent ItemInstances; grouping is derived from
    // shared location (container + offset, or a stack-allowing slot level) and
    // the item XML group/subgroup/stackLimit rules.
    stackGroupUids(uid: number): number[] {
        const item = this.items.get(uid);
        if (!item || item.unplaced || item.componentOf != null) return item ? [uid] : [];
        if (item.parentUid != null) {
            const parent = this.items.get(item.parentUid);
            if (!parent) return [uid];
            const bucket = parent.contents
                .map((childUid) => this.items.get(childUid))
                .filter((it): it is ItemInstance => !!it && it.offsetX === item.offsetX && it.offsetY === item.offsetY);
            if (bucket.length <= 1) return bucket.length === 1 ? [bucket[0].uid] : [uid];
            const anchor = bucket.find((cand) => this.stackClassCompatible(cand.def, item.def)) ?? item;
            if (!this.stackClassCompatible(anchor.def, item.def)) return [uid];
            const group = bucket
                .filter((cand) => this.stackClassCompatible(anchor.def, cand.def))
                .map((cand) => cand.uid);
            return group.length > 0 ? group : [uid];
        }
        if (item.slotIndex != null && (item.slotIndex === 20 || item.slotIndex === 21)) {
            const arr = this.slots.get(item.slotIndex)?.[item.slotDepth] ?? [];
            const bucket = arr
                .map((childUid) => this.items.get(childUid))
                .filter((it): it is ItemInstance => !!it);
            if (bucket.length <= 1) return bucket.length === 1 ? [bucket[0].uid] : [uid];
            const anchor = bucket.find((cand) => this.stackClassCompatible(cand.def, item.def)) ?? item;
            if (!this.stackClassCompatible(anchor.def, item.def)) return [uid];
            const group = bucket
                .filter((cand) => this.stackClassCompatible(anchor.def, cand.def))
                .map((cand) => cand.uid);
            return group.length > 0 ? group : [uid];
        }
        return [uid];
    }

    stackLeaderUid(uid: number): number {
        const item = this.items.get(uid);
        const group = this.stackGroupUids(uid);
        if (group.length === 0) return uid;
        if (item?.slotIndex != null && (item.slotIndex === 20 || item.slotIndex === 21)) {
            return group[group.length - 1];
        }
        return group[0];
    }

    stackCount(uid: number): number {
        return this.stackGroupUids(uid).length;
    }

    private applyItemIdentified(item: ItemInstance, value: boolean): void {
        if (item.identified === value) return;
        if (value) {
            if (item.def.descAlt !== '') item.desc = item.def.descAlt;
            item.identified = true;
        } else {
            item.desc = item.def.desc;
            item.identified = false;
        }
    }

    // ItemInstance.Identified setter: early-returns when unchanged; otherwise
    // updates strDesc from strDescAlt/strDesc and propagates to m_vStack.
    setItemIdentified(uid: number, value: boolean): boolean {
        const item = this.items.get(uid);
        if (!item) return false;
        if (item.identified === value) return true;
        this.applyItemIdentified(item, value);
        for (const memberUid of this.stackGroupUids(uid)) {
            if (memberUid === uid) continue;
            const member = this.items.get(memberUid);
            if (member) this.applyItemIdentified(member, value);
        }
        return true;
    }

    // ItemInstance.IdentifyContents(): set Identified=true on the instance and
    // recursively on every direct content unit (used by TreasureGroup bIdentify).
    setItemIdentifiedDeep(uid: number, value: boolean): boolean {
        const item = this.items.get(uid);
        if (!item) return false;
        this.setItemIdentified(uid, value);
        for (const childUid of [...item.contents]) this.setItemIdentifiedDeep(childUid, value);
        return true;
    }

    // ItemInstance.Description(): lazily identify when the player has the item's
    // m_nCondID condition (skills are represented by possess conditions).
    itemDescription(uid: number, hasCondition: (id: number) => boolean): string {
        const item = this.items.get(uid);
        if (!item) return '';
        if (item.identified) return item.desc;
        if (item.def.descAlt !== '' && item.def.condId > 0 && hasCondition(item.def.condId)) {
            this.setItemIdentified(uid, true);
            return item.desc;
        }
        return item.desc;
    }

    // GUIInventory.CanStackOnItem: target XML group, target stackLimit > 1,
    // moving ignoreSubGroupWhenStacking or equal subgroup; returns remaining room.
    canStackOnItem(movingUid: number, targetUid: number): number {
        if (movingUid === targetUid) return 0;
        const moving = this.items.get(movingUid);
        const target = this.items.get(targetUid);
        if (!moving || !target) return 0;
        const movingGroup = this.stackGroupUids(movingUid);
        if (movingGroup.includes(targetUid)) return 0;
        const leader = this.items.get(this.stackLeaderUid(targetUid));
        if (!leader) return 0;
        if (leader.def.group !== moving.def.group || leader.def.stackLimit <= 1) return 0;
        if (!(moving.def.ignoreSubGroupWhenStacking || leader.def.sub === moving.def.sub)) return 0;
        return Math.max(0, leader.def.stackLimit - this.stackCount(leader.uid));
    }

    weightPlusContents(uid: number): number {
        const item = this.items.get(uid);
        if (!item) return 0;
        let total = item.def.weight;
        for (const childUid of item.contents) total += this.weightPlusContents(childUid);
        return total;
    }

    stackWeightPlusContents(uid: number): number {
        let total = 0;
        for (const memberUid of this.stackGroupUids(uid)) total += this.weightPlusContents(memberUid);
        return total;
    }

    private itemStoredSize(item: ItemInstance): { w: number; h: number } {
        return itemSize(item.def, { hasContents: item.contents.length > 0, rotations: item.rotations });
    }

    private itemDisplaySize(item: ItemInstance, slotIndex: number | null): { w: number; h: number } {
        return itemSize(item.def, { slotIndex, hasContents: item.contents.length > 0, rotations: item.rotations });
    }

    encumberance(): number {
        let total = 0;
        for (const slotIndex of INV_SLOT_ORDER) {
            if (!SLOT_DEFS[slotIndex]?.carried) continue;
            for (const uid of this.slotItems(slotIndex)) total += this.weightPlusContents(uid);
        }
        // Wound slots pass m_bCarried=true to GUIInventorySlot, so bandages/splints
        // socketed on wounds also add WeightPlusContents to Encumberance.
        for (const woundId of WOUND_SLOT_IDS) {
            for (const uid of this.slotItems(woundId)) total += this.weightPlusContents(uid);
        }
        return total;
    }

    // Unsocket/detach an item without placing it into another slot or box, and
    // track it in `unplaced` (never leaves a detached item outside all indexes).
    detachToUnplaced(uid: number): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('detachToUnplaced', uid, 'missing-item', '物品不存在。');
        if (item.unplaced) return { ok: true, uid, oldLocation: this.locationOf(uid), newLocation: this.locationOf(uid) };
        const oldLoc = this.locationOf(uid);
        const oldSlot = item.slotIndex;
        this.detach(uid);
        if (oldSlot != null) this.commitEquipChange(uid, oldSlot, null);
        item.unplaced = true;
        if (!this.unplaced.includes(uid)) this.unplaced.push(uid);
        this.changed();
        return { ok: true, uid, oldLocation: oldLoc, newLocation: this.locationOf(uid) };
    }

    private static cloneCamp(c: CampRuntimeData | undefined): CampRuntimeData | undefined {
        return c ? { subType: c.subType, conditionModifiers: [...c.conditionModifiers], stats: { ...c.stats }, condStacks: { ...c.condStacks } } : undefined;
    }

    private static cloneItem(it: ItemInstance): ItemInstance {
        return { ...it, contents: [...it.contents], components: [...it.components], camp: InventorySystem.cloneCamp(it.camp) };
    }

    captureState(): {
        items: Map<number, ItemInstance>;
        slots: [number, number[][]][];
        groundContainers: [string, number][];
        siteContainers: [string, number][];
        unplaced: number[];
        lastFailure: InventorySystem['lastFailure'];
        nextUid: number;
        tileCamps: [number, number[]][];
        campHomeHex: [number, number][];
        campKnownIndices: [number, number[]][];
        campMarkers: number[];
        availCampContainerUid: number | null;
        possessApplied: [number, number][];
    } {
        const cloned = new Map<number, ItemInstance>();
        for (const [uid, it] of this.items) cloned.set(uid, InventorySystem.cloneItem(it));
        return {
            items: cloned,
            slots: [...this.slots.entries()].map(([k, lv]) => [k, lv.map((a) => [...a])] as [number, number[][]]),
            groundContainers: [...this.groundContainers.entries()],
            siteContainers: [...this.siteContainers.entries()],
            unplaced: [...this.unplaced],
            lastFailure: this.lastFailure ? { ...this.lastFailure } : null,
            nextUid: this.nextUid,
            tileCamps: [...this.tileCamps.entries()].map(([k, v]) => [k, [...v]]),
            campHomeHex: [...this.campHomeHex.entries()],
            campKnownIndices: [...this.campKnownIndices.entries()].map(([k, v]) => [k, [...v]]),
            campMarkers: [...this.campMarkers],
            availCampContainerUid: this.availCampContainerUid,
            possessApplied: [...this.possessApplied.entries()],
        };
    }

    restoreState(snap: ReturnType<InventorySystem['captureState']>): void {
        this.items.clear();
        for (const [uid, it] of snap.items) this.items.set(uid, InventorySystem.cloneItem(it));
        this.slots.clear();
        for (const [k, lv] of snap.slots) this.slots.set(k, lv.map((a) => [...a]));
        this.groundContainers.clear();
        for (const [k, v] of snap.groundContainers) this.groundContainers.set(k, v);
        this.siteContainers.clear();
        for (const [k, v] of snap.siteContainers) this.siteContainers.set(k, v);
        this.unplaced.length = 0;
        this.unplaced.push(...snap.unplaced);
        this.lastFailure = snap.lastFailure ? { ...snap.lastFailure } : null;
        this.nextUid = snap.nextUid;
        this.tileCamps.clear();
        for (const [k, v] of snap.tileCamps) this.tileCamps.set(k, [...v]);
        this.campHomeHex.clear();
        for (const [k, v] of snap.campHomeHex) this.campHomeHex.set(k, v);
        this.campKnownIndices.clear();
        for (const [k, v] of snap.campKnownIndices) this.campKnownIndices.set(k, [...v]);
        this.campMarkers.clear();
        for (const m of snap.campMarkers) this.campMarkers.add(m);
        this.availCampContainerUid = snap.availCampContainerUid;
        this.possessApplied = new Map(snap.possessApplied);
    }

    // Plain JSON-safe snapshot for private AI inventories. Unlike captureState,
    // ItemDef references are replaced by defId and rebuilt through resolveDef.
    capturePlainState(): PlainInventoryState {
        return {
            items: [...this.items.values()].map((it) => {
                const { def: _def, ...rest } = it;
                void _def;
                return {
                    ...rest,
                    defId: it.defId,
                    contents: [...it.contents],
                    components: [...it.components],
                    ...(it.camp ? { camp: InventorySystem.cloneCamp(it.camp) } : {}),
                };
            }),
            slots: [...this.slots.entries()].map(([k, lv]) => [k, lv.map((a) => [...a])] as [number, number[][]]),
            unplaced: [...this.unplaced],
            nextUid: this.nextUid,
        };
    }

    restorePlainState(snap: PlainInventoryState, resolveDef: (id: string) => ItemDef | undefined): string | null {
        const defs = new Map<number, ItemDef>();
        for (const s of snap.items) {
            const def = resolveDef(s.defId);
            if (!def) return `missing item definition ${s.defId} for uid ${s.uid}`;
            defs.set(s.uid, def);
        }
        this.items.clear();
        for (const s of snap.items) {
            const def = defs.get(s.uid)!;
            this.items.set(s.uid, {
                uid: s.uid, defId: s.defId, def, durability: s.durability, desc: s.desc,
                identified: s.identified, contents: [...s.contents], parentUid: s.parentUid,
                offsetX: s.offsetX, offsetY: s.offsetY, slotIndex: s.slotIndex, slotDepth: s.slotDepth,
                rotations: s.rotations, equipped: s.equipped, unplaced: s.unplaced,
                components: [...s.components], componentOf: s.componentOf,
                ...(s.hintRecipeId !== undefined ? { hintRecipeId: s.hintRecipeId } : {}),
                ...(s.camp ? { camp: InventorySystem.cloneCamp(s.camp) } : {}),
                ...(s.lastDegradeMs !== undefined ? { lastDegradeMs: s.lastDegradeMs } : {}),
            });
        }
        this.slots.clear();
        for (const [k, lv] of snap.slots) this.slots.set(k, lv.map((a) => [...a]));
        this.unplaced.length = 0;
        this.unplaced.push(...snap.unplaced);
        this.nextUid = snap.nextUid;
        this.lastFailure = null;
        return null;
    }

    // Import selected root items (plus their container contents/components) from a
    // private AI PlainInventoryState into this world inventory for death drops.
    // Root items become loose top-level instances ready for DropItem placement.
    adoptPlainItems(snap: PlainInventoryState, resolveDef: (id: string) => ItemDef | undefined,
        rootUids: number[]): { ok: true; adopted: number[] } | { ok: false; reason: string } {
        const source = new Map(snap.items.map((s) => [s.uid, s]));
        const included = new Set<number>();
        const visit = (uid: number): string | null => {
            if (included.has(uid)) return null;
            const s = source.get(uid);
            if (!s) return `AI 物品 uid ${uid} 不存在`;
            const def = resolveDef(s.defId);
            if (!def) return `AI 物品 ${s.defId}(uid=${uid}) 定义缺失`;
            if (s.unplaced) return `AI 物品 ${s.defId}(uid=${uid}) 处于未放置状态`;
            if (this.items.has(uid)) return `玩家库存已存在 uid ${uid}，无法导入 AI 物品`;
            included.add(uid);
            for (const child of s.contents) {
                const error = visit(child);
                if (error) return error;
            }
            for (const comp of s.components) {
                const error = visit(comp);
                if (error) return error;
            }
            return null;
        };
        for (const uid of rootUids) {
            const error = visit(uid);
            if (error) return { ok: false, reason: error };
        }
        const rootSet = new Set(rootUids);
        for (const uid of included) {
            const s = source.get(uid)!;
            if (s.parentUid != null && !included.has(s.parentUid))
                return { ok: false, reason: `AI 物品 uid ${uid} 的父容器 ${s.parentUid} 不在掉落集合` };
            if (s.componentOf != null && !included.has(s.componentOf))
                return { ok: false, reason: `AI 部件 uid ${uid} 所属物品 ${s.componentOf} 不在掉落集合` };
            if (!rootSet.has(uid) && s.slotIndex != null)
                return { ok: false, reason: `AI 内容物 uid ${uid} 仍绑定槽位 ${s.slotIndex}` };
            if (rootSet.has(uid) && (s.parentUid != null || s.componentOf != null))
                return { ok: false, reason: `AI 顶层物品 uid ${uid} 仍属于父容器/部件` };
        }
        for (const uid of included) {
            const s = source.get(uid)!;
            const def = resolveDef(s.defId)!;
            const isRoot = rootSet.has(uid);
            this.items.set(uid, {
                uid: s.uid, defId: s.defId, def, durability: s.durability, desc: s.desc,
                identified: s.identified, contents: [...s.contents], parentUid: s.parentUid,
                offsetX: isRoot ? 0 : s.offsetX, offsetY: isRoot ? 0 : s.offsetY,
                slotIndex: isRoot ? null : s.slotIndex, slotDepth: isRoot ? 0 : s.slotDepth,
                rotations: s.rotations, equipped: isRoot ? false : s.equipped,
                unplaced: false, components: [...s.components], componentOf: s.componentOf,
                ...(s.hintRecipeId !== undefined ? { hintRecipeId: s.hintRecipeId } : {}),
                ...(s.camp ? { camp: InventorySystem.cloneCamp(s.camp) } : {}),
                ...(s.lastDegradeMs !== undefined ? { lastDegradeMs: s.lastDegradeMs } : {}),
            });
        }
        if (included.size > 0) {
            const maxUid = Math.max(...included);
            if (this.nextUid <= maxUid) this.nextUid = maxUid + 1;
        }
        return { ok: true, adopted: [...included] };
    }

    // ---- slot equipment condition helpers ----
    private applyEquipConditions(item: ItemInstance, slotIndex: number, add: boolean): void {
        for (const entry of item.def.equipConditions) {
            if (entry.slot !== slotIndex) continue;
            const cond = entry.condition;
            if (add) {
                if (cond > 0) this.host.addCondition(cond);
                else if (cond < 0) this.host.removeCondition(-cond);
            } else {
                if (cond > 0) this.host.removeCondition(cond);
                else if (cond < 0) this.host.addCondition(-cond);
            }
        }
        if (WOUND_SLOT_IDS.has(slotIndex)) this.host.onWoundSlotEquipChange?.(slotIndex, item, add);
    }

    // ---- pure structural detach/attach ----
    private detach(uid: number): { parentUid: number | null; offsetX: number; offsetY: number; slotIndex: number | null; slotDepth: number } {
        const item = this.items.get(uid)!;
        const old = {
            parentUid: item.parentUid,
            offsetX: item.offsetX,
            offsetY: item.offsetY,
            slotIndex: item.slotIndex,
            slotDepth: item.slotDepth,
        };
        if (item.parentUid != null) {
            const parent = this.items.get(item.parentUid);
            if (parent) {
                const idx = parent.contents.indexOf(uid);
                if (idx >= 0) parent.contents.splice(idx, 1);
            }
        }
        if (item.slotIndex != null) {
            const levels = this.slots.get(item.slotIndex);
            if (levels) {
                const arr = levels[item.slotDepth];
                if (arr) {
                    const idx = arr.indexOf(uid);
                    if (idx >= 0) arr.splice(idx, 1);
                }
            }
        }
        item.parentUid = null;
        item.offsetX = 0;
        item.offsetY = 0;
        item.slotIndex = null;
        item.slotDepth = 0;
        item.equipped = false;
        item.unplaced = false;
        const uIdx = this.unplaced.indexOf(uid);
        if (uIdx >= 0) this.unplaced.splice(uIdx, 1);
        if (old.parentUid != null) {
            const parent = this.items.get(old.parentUid);
            if (parent?.camp && parent.slotIndex === 208 && parent.contents.length === 0) {
                // ItemCamp.RemoveItem lines 135-137: clears IsCampTile on current hex.
                const curIdx = this.host.currentHexMapIndex?.();
                if (curIdx != null) this.campMarkers.delete(curIdx);
            }
        }
        return old;
    }

    private attachContainer(uid: number, containerUid: number, x: number, y: number): void {
        const item = this.items.get(uid)!;
        const container = this.items.get(containerUid)!;
        item.parentUid = containerUid;
        item.offsetX = x;
        item.offsetY = y;
        item.slotIndex = null;
        item.slotDepth = 0;
        item.equipped = false;
        item.unplaced = false;
        const uIdx = this.unplaced.indexOf(uid);
        if (uIdx >= 0) this.unplaced.splice(uIdx, 1);
        container.contents.push(uid);
        if (container.camp && (container.slotIndex === 208 || this.topItemInSlot(208)?.uid === container.uid)) {
            const curIdx = this.host.currentHexMapIndex?.();
            if (curIdx != null) this.campMarkers.add(curIdx);
        }
    }

    private attachSlot(uid: number, slotIndex: number): void {
        const item = this.items.get(uid)!;
        const levels = this.ensureSlotLevels(slotIndex);
        // GUIInventoryWound.SocketItem always pushes to vSocketedItems[0]; hold slots too.
        const depth = this.slotDepthFor(slotIndex, item);
        const arr = levels[Math.min(depth, levels.length - 1)];
        arr.push(uid);
        item.slotIndex = slotIndex;
        item.slotDepth = Math.min(depth, levels.length - 1);
        item.parentUid = null;
        item.offsetX = 0;
        item.offsetY = 0;
        item.equipped = true;
        item.unplaced = false;
        const uIdx = this.unplaced.indexOf(uid);
        if (uIdx >= 0) this.unplaced.splice(uIdx, 1);
    }

    private restore(uid: number, old: { parentUid: number | null; offsetX: number; offsetY: number; slotIndex: number | null; slotDepth: number }): void {
        if (old.slotIndex != null) {
            const item = this.items.get(uid)!;
            const levels = this.ensureSlotLevels(old.slotIndex);
            item.slotIndex = old.slotIndex;
            item.slotDepth = old.slotDepth;
            item.parentUid = null;
            item.offsetX = 0;
            item.offsetY = 0;
            item.equipped = true;
            levels[old.slotDepth].push(uid);
        } else if (old.parentUid != null) {
            const item = this.items.get(uid)!;
            item.parentUid = old.parentUid;
            item.offsetX = old.offsetX;
            item.offsetY = old.offsetY;
            item.slotIndex = null;
            item.slotDepth = 0;
            item.equipped = false;
            const parent = this.items.get(old.parentUid);
            if (parent) parent.contents.push(uid);
        }
    }

    private isAncestor(possibleAncestorUid: number, uid: number): boolean {
        let current: number | null = this.items.get(uid)?.parentUid ?? null;
        let guard = 0;
        while (current != null && guard++ < 1000) {
            if (current === possibleAncestorUid) return true;
            current = this.items.get(current)?.parentUid ?? null;
        }
        return false;
    }

    acceptsContainerItem(containerUid: number, uid: number): boolean {
        const container = this.items.get(containerUid);
        const item = this.items.get(uid);
        if (!container || !item) return false;
        if (container.uid === uid) return false;
        const cap = capacityPx(container.def);
        if (!cap) return false;
        if (this.isAncestor(uid, containerUid)) return false;
        if (!container.def.contentIds.includes(item.def.formatId)) return false;
        if (container.defId === item.defId) {
            // ItemInstance.AcceptsItem: same ID is rejected when rigid or holding items.
            const full = imageSizeForSize(item.def, item.def.imageUsage[1]);
            const stored = imageSizeForSize(item.def, item.def.imageUsage[0]);
            const rigid = !(full.w > stored.w || full.h > stored.h);
            if (rigid || item.contents.length > 0) return false;
        }
        return true;
    }

    containerFit(
        containerUid: number,
        uid: number,
        pos: { x: number; y: number } | null,
        ignoreUid?: number,
        opts: { allowStack?: boolean; allowSub?: boolean; movingUids?: number[]; rotations?: number } = {},
    ): ContainerFit {
        const item = this.items.get(uid);
        if (!item) return { result: GUIFIT_CANNOT_FIT };
        const movingUids = opts.movingUids ? [...opts.movingUids] : [uid];
        const ignore = new Set<number>(movingUids);
        if (ignoreUid != null) ignore.add(ignoreUid);
        return this.containerFitInternal(containerUid, movingUids, uid, pos, {
            allowStack: opts.allowStack ?? false,
            allowSub: opts.allowSub ?? false,
            rotationOverride: opts.rotations,
            ignoreUids: ignore,
            depth: 0,
        });
    }

    containerFitStackAware(
        containerUid: number,
        uid: number,
        pos: { x: number; y: number } | null,
        opts: { movingUids?: number[]; rotations?: number } = {},
    ): ContainerFit {
        const movingUids = opts.movingUids ? [...opts.movingUids] : [uid];
        return this.containerFitInternal(containerUid, movingUids, uid, pos, {
            allowStack: true,
            allowSub: true,
            rotationOverride: opts.rotations,
            ignoreUids: new Set(movingUids),
            depth: 0,
        });
    }

    private containerFitInternal(
        containerUid: number,
        movingUids: number[],
        primaryUid: number,
        pos: { x: number; y: number } | null,
        opts: {
            allowStack: boolean;
            allowSub: boolean;
            rotationOverride?: number;
            ignoreUids: Set<number>;
            depth: number;
        },
    ): ContainerFit {
        const container = this.items.get(containerUid);
        const primary = this.items.get(primaryUid);
        if (!container || !primary || opts.depth > 8) return { result: GUIFIT_CANNOT_FIT };
        if (!this.acceptsContainerItem(containerUid, primaryUid)) return { result: GUIFIT_CANNOT_FIT };
        const cap = capacityPx(container.def);
        if (!cap) return { result: GUIFIT_CANNOT_FIT };
        const size = itemSize(primary.def, {
            hasContents: primary.contents.length > 0,
            rotations: opts.rotationOverride ?? primary.rotations,
        });
        if (pos == null) {
            if (opts.allowStack) {
                const stackFit = this.autoStackFit(container, movingUids, primaryUid, size, opts);
                if (stackFit) return stackFit;
            }
            for (let y = 0; y <= cap.h; y += CAPACITY_PIXEL) {
                for (let x = 0; x <= cap.w; x += CAPACITY_PIXEL) {
                    const fit = this.explicitContainerFit(container, movingUids, primary, size, { x, y }, {
                        ...opts,
                        allowStack: false,
                        allowSub: false,
                    });
                    if (fit.result === GUIFIT_CAN_FIT) return fit;
                }
            }
            if (opts.allowSub) {
                const movingSet = new Set(movingUids);
                for (const childUid of container.contents) {
                    if (movingSet.has(childUid) || opts.ignoreUids.has(childUid)) continue;
                    const child = this.items.get(childUid);
                    if (!child || !capacityPx(child.def)) continue;
                    if (!this.acceptsContainerItem(child.uid, primaryUid)) continue;
                    const nested = this.containerFitInternal(child.uid, movingUids, primaryUid, null, {
                        ...opts,
                        depth: opts.depth + 1,
                    });
                    if (nested.result !== GUIFIT_CANNOT_FIT) {
                        return { ...nested, nestedContainerUid: child.uid, targetContainerUid: child.uid };
                    }
                }
            }
            return { result: GUIFIT_CANNOT_FIT };
        }
        return this.explicitContainerFit(container, movingUids, primary, size, pos, opts);
    }

    private explicitContainerFit(
        container: ItemInstance,
        movingUids: number[],
        primary: ItemInstance,
        size: { w: number; h: number },
        pos: { x: number; y: number },
        opts: {
            allowStack: boolean;
            allowSub: boolean;
            rotationOverride?: number;
            ignoreUids: Set<number>;
            depth: number;
        },
    ): ContainerFit {
        const cap = capacityPx(container.def);
        if (!cap) return { result: GUIFIT_CANNOT_FIT };
        const x = Math.round(pos.x / CAPACITY_PIXEL) * CAPACITY_PIXEL;
        const y = Math.round(pos.y / CAPACITY_PIXEL) * CAPACITY_PIXEL;
        if (x < 0 || y < 0 || x + size.w > cap.w || y + size.h > cap.h) {
            return { result: GUIFIT_CANNOT_FIT };
        }
        const movingSet = new Set(movingUids);
        const overlaps: ItemInstance[] = [];
        for (const otherUid of container.contents) {
            if (movingSet.has(otherUid) || opts.ignoreUids.has(otherUid)) continue;
            const other = this.items.get(otherUid);
            if (!other) continue;
            const os = this.itemStoredSize(other);
            if (rectsOverlap(x, y, size.w, size.h, other.offsetX, other.offsetY, os.w, os.h)) {
                overlaps.push(other);
            }
        }
        if (overlaps.length === 0) return { result: GUIFIT_CAN_FIT, x, y };
        if (!opts.allowStack && !opts.allowSub) return { result: GUIFIT_CANNOT_FIT };
        for (const other of overlaps) {
            if (
                opts.allowSub && opts.depth < 8 && capacityPx(other.def) &&
                !movingSet.has(other.uid) && this.acceptsContainerItem(other.uid, primary.uid)
            ) {
                const nested = this.containerFitInternal(other.uid, movingUids, primary.uid, null, {
                    ...opts,
                    depth: opts.depth + 1,
                });
                if (nested.result !== GUIFIT_CANNOT_FIT) {
                    return { ...nested, nestedContainerUid: other.uid, targetContainerUid: other.uid };
                }
            }
            if (opts.allowStack) {
                const free = this.canStackOnItem(primary.uid, other.uid);
                if (free <= 0) continue;
                const leaderUid = this.stackLeaderUid(other.uid);
                const leader = this.items.get(leaderUid);
                if (!leader) continue;
                const targetUids = this.stackGroupUids(leaderUid).filter((u) => !movingSet.has(u));
                if (targetUids.length === 0) continue;
                const targetSet = new Set(targetUids);
                const tx = Math.round(leader.offsetX / CAPACITY_PIXEL) * CAPACITY_PIXEL;
                const ty = Math.round(leader.offsetY / CAPACITY_PIXEL) * CAPACITY_PIXEL;
                if (tx < 0 || ty < 0 || tx + size.w > cap.w || ty + size.h > cap.h) continue;
                let blocked = false;
                for (const checkUid of container.contents) {
                    if (movingSet.has(checkUid) || targetSet.has(checkUid) || opts.ignoreUids.has(checkUid)) continue;
                    const chk = this.items.get(checkUid);
                    if (!chk) continue;
                    const cs = this.itemStoredSize(chk);
                    if (rectsOverlap(tx, ty, size.w, size.h, chk.offsetX, chk.offsetY, cs.w, cs.h)) {
                        blocked = true;
                        break;
                    }
                }
                if (blocked) continue;
                return {
                    result: free >= movingUids.length ? GUIFIT_CAN_STACK_FULL : GUIFIT_CAN_STACK_PARTIAL,
                    x: tx,
                    y: ty,
                    stackTargetUid: leaderUid,
                    stackTargetUids: targetUids,
                    stackFree: free,
                    targetContainerUid: container.uid,
                };
            }
        }
        return { result: GUIFIT_CANNOT_FIT };
    }

    private autoStackFit(
        container: ItemInstance,
        movingUids: number[],
        primaryUid: number,
        size: { w: number; h: number },
        opts: { allowStack: boolean; allowSub: boolean; ignoreUids: Set<number>; depth: number },
    ): ContainerFit | null {
        const cap = capacityPx(container.def);
        if (!cap) return null;
        const movingSet = new Set(movingUids);
        const seen = new Set<number>();
        for (const otherUid of container.contents) {
            if (movingSet.has(otherUid) || opts.ignoreUids.has(otherUid)) continue;
            const leaderUid = this.stackLeaderUid(otherUid);
            if (seen.has(leaderUid) || movingSet.has(leaderUid)) continue;
            seen.add(leaderUid);
            const free = this.canStackOnItem(primaryUid, leaderUid);
            if (free <= 0) continue;
            const leader = this.items.get(leaderUid);
            if (!leader) continue;
            const targetUids = this.stackGroupUids(leaderUid).filter((u) => !movingSet.has(u));
            if (targetUids.length === 0) continue;
            const targetSet = new Set(targetUids);
            const tx = Math.round(leader.offsetX / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const ty = Math.round(leader.offsetY / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            if (tx < 0 || ty < 0 || tx + size.w > cap.w || ty + size.h > cap.h) continue;
            let blocked = false;
            for (const checkUid of container.contents) {
                if (movingSet.has(checkUid) || targetSet.has(checkUid) || opts.ignoreUids.has(checkUid)) continue;
                const chk = this.items.get(checkUid);
                if (!chk) continue;
                const cs = this.itemStoredSize(chk);
                if (rectsOverlap(tx, ty, size.w, size.h, chk.offsetX, chk.offsetY, cs.w, cs.h)) {
                    blocked = true;
                    break;
                }
            }
            if (blocked) continue;
            return {
                result: free >= movingUids.length ? GUIFIT_CAN_STACK_FULL : GUIFIT_CAN_STACK_PARTIAL,
                x: tx,
                y: ty,
                stackTargetUid: leaderUid,
                stackTargetUids: targetUids,
                stackFree: free,
                targetContainerUid: container.uid,
            };
        }
        return null;
    }

    private itemOffsetFor(container: ItemInstance, uid: number): { x: number; y: number } {
        const item = this.items.get(uid);
        return { x: item?.offsetX ?? 0, y: item?.offsetY ?? 0 };
    }

    findSpaceInContainer(containerUid: number, uid: number, ignoreUid?: number): { x: number; y: number } | null {
        const container = this.items.get(containerUid);
        const item = this.items.get(uid);
        if (!container || !item) return null;
        const cap = capacityPx(container.def);
        if (!cap) return null;
        // FindSpaceInCapBox scans y outer, x inner, stepping CapacityPixel.
        for (let y = 0; y <= cap.h; y += CAPACITY_PIXEL) {
            for (let x = 0; x <= cap.w; x += CAPACITY_PIXEL) {
                const fit = this.containerFit(containerUid, uid, { x, y }, ignoreUid);
                if (fit.result === GUIFIT_CAN_FIT) return { x: fit.x!, y: fit.y! };
            }
        }
        return null;
    }

    fitSocketSlot(uid: number, slotIndex: number, movingCount = 1): { result: number; existingUid?: number; stackFree?: number } {
        const item = this.items.get(uid);
        if (!item) return { result: GUIFIT_CANNOT_FIT };
        if (!this.acceptsSlot(item, slotIndex)) return { result: GUIFIT_CANNOT_FIT };
        const levels = this.ensureSlotLevels(slotIndex);
        if (levels.length === 0) return { result: GUIFIT_CANNOT_FIT };
        // GUIInventoryWound.IsSlotDepthFree checks vSocketedItems[0].length < allowance;
        // hold slots (20/21) also socket into vSocketedItems[0].
        const depth = this.slotDepthFor(slotIndex, item);
        if (depth < 0 || depth >= levels.length) return { result: GUIFIT_CANNOT_FIT };
        const arr = levels[depth];
        const others = arr.filter((u) => u !== uid);
        if (others.length === 0) return { result: GUIFIT_CAN_SOCKET };
        const existingUid = arr[arr.length - 1] === uid ? others[others.length - 1] : arr[arr.length - 1];
        const existing = this.items.get(existingUid);
        if (!existing) return { result: GUIFIT_CAN_SOCKET };
        if (slotIndex === 20 || slotIndex === 21) {
            const free = this.canStackOnItem(uid, existingUid);
            if (free > 0) {
                return {
                    result: free >= movingCount ? GUIFIT_CAN_STACK_FULL : GUIFIT_CAN_STACK_PARTIAL,
                    existingUid,
                    stackFree: free,
                };
            }
        }
        if (existing.def.socketLocked) return { result: GUIFIT_CANNOT_FIT };
        return { result: GUIFIT_CAN_SOCKET_SWAP, existingUid };
    }

    // ---- move operations ----
    private commitEquipChange(uid: number, oldSlot: number | null, newSlot: number | null): void {
        const item = this.items.get(uid);
        if (!item) return;
        if (oldSlot != null) this.applyEquipConditions(item, oldSlot, false);
        if (newSlot != null) this.applyEquipConditions(item, newSlot, true);
    }

    moveToSlot(uid: number, slotIndex: number, opts: MoveToSlotOptions = {}): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('moveToSlot', uid, 'missing-item', '物品不存在。');
        if (!this.acceptsSlot(item, slotIndex)) {
            return this.fail('moveToSlot', uid, 'slot-reject', `无法将 ${item.def.name} 放入该槽位。`);
        }
        const rotationOverride = opts.rotations != null ? normalizeRotation(opts.rotations) : undefined;
        if (item.slotIndex === slotIndex) {
            if (rotationOverride != null && rotationOverride !== item.rotations) {
                const rotated = this.rotateItem(uid, rotationOverride - item.rotations, { wholeStack: opts.wholeStack });
                return rotated.ok ? { ...rotated, result: GUIFIT_CAN_SOCKET } : rotated;
            }
            const loc = this.locationOf(uid);
            return { ok: true, uid, result: GUIFIT_CAN_SOCKET, oldLocation: loc, newLocation: loc };
        }
        const holdSlot = slotIndex === 20 || slotIndex === 21;
        let movingUids = holdSlot ? this.selectStackUids(uid, opts) : [uid];
        let fit = this.fitSocketSlot(uid, slotIndex, movingUids.length);
        if (movingUids.length > 1 && fit.result !== GUIFIT_CAN_STACK_FULL &&
            fit.result !== GUIFIT_CAN_STACK_PARTIAL && fit.result !== GUIFIT_CAN_SOCKET) {
            movingUids = [uid];
            fit = this.fitSocketSlot(uid, slotIndex, 1);
        }
        if (fit.result === GUIFIT_CANNOT_FIT) {
            const existing = this.topItemInSlot(slotIndex);
            const msg = existing ? `该槽位已被 ${existing.def.name} 占用或物品不可交换。` : `无法将 ${item.def.name} 放入该槽位。`;
            return this.fail('moveToSlot', uid, 'slot-occupied', msg);
        }
        if (fit.result === GUIFIT_CAN_STACK_FULL || fit.result === GUIFIT_CAN_STACK_PARTIAL) {
            const existingUid = fit.existingUid!;
            const existing = this.items.get(existingUid)!;
            const free = fit.stackFree ?? this.canStackOnItem(uid, existingUid);
            const mergeCount = Math.min(movingUids.length, Math.max(0, free));
            if (mergeCount <= 0) {
                return this.fail('moveToSlot', uid, 'stack-full', `该槽位堆叠已满。`);
            }
            const mergeUids = movingUids.slice(0, mergeCount);
            const remainder = movingUids.slice(mergeCount);
            const oldLoc = this.locationOf(uid);
            const movedUids: number[] = [];
            for (const mu of mergeUids) {
                const it = this.items.get(mu);
                if (!it) continue;
                const oldSlot = it.slotIndex;
                this.detach(mu);
                this.attachSlot(mu, slotIndex);
                it.rotations = existing.rotations;
                this.commitEquipChange(mu, oldSlot, slotIndex);
                movedUids.push(mu);
            }
            this.changed();
            return {
                ok: true,
                uid,
                result: fit.result,
                movedUids,
                stackTargetUid: existing.uid,
                stackCount: this.stackCount(existing.uid),
                splitRemainingUids: remainder,
                oldLocation: oldLoc,
                newLocation: this.locationOf(uid),
            };
        }
        if (fit.result === GUIFIT_CAN_SOCKET) {
            if (movingUids.length > 1) {
                const leader = this.items.get(movingUids[movingUids.length - 1])!;
                if (leader.def.stackLimit <= 1 || movingUids.length > leader.def.stackLimit) {
                    return this.fail('moveToSlot', uid, 'stack-limit', '物品不可堆叠或超过堆叠上限。');
                }
                for (const mu of movingUids) {
                    const it = this.items.get(mu);
                    if (!it) return this.fail('moveToSlot', uid, 'missing-item', '物品不存在。');
                    if (!this.stackClassCompatible(it.def, leader.def)) {
                        return this.fail('moveToSlot', uid, 'stack-mismatch', '堆叠物品定义不一致。');
                    }
                }
            }
            const oldLoc = this.locationOf(uid);
            const oldSlots = new Map<number, number | null>();
            for (const mu of movingUids) {
                const it = this.items.get(mu);
                if (!it) continue;
                oldSlots.set(mu, it.slotIndex);
                this.detach(mu);
            }
            for (const mu of movingUids) {
                const it = this.items.get(mu);
                if (!it) continue;
                this.attachSlot(mu, slotIndex);
                if (rotationOverride != null) it.rotations = rotationOverride;
                this.commitEquipChange(mu, oldSlots.get(mu) ?? null, slotIndex);
            }
            this.changed();
            return {
                ok: true,
                uid,
                result: GUIFIT_CAN_SOCKET,
                movedUids: movingUids,
                oldLocation: oldLoc,
                newLocation: this.locationOf(uid),
            };
        }
        // CAN_SOCKET_SWAP: the occupied item is unsocketed and must fit into the
        // source location; otherwise the swap is rolled back without losing state.
        const existingUid = fit.existingUid!;
        const existing = this.items.get(existingUid)!;
        const oldLoc = this.locationOf(uid);
        const old = this.detach(uid);
        const oldExisting = this.detach(existingUid);
        this.attachSlot(uid, slotIndex);
        if (rotationOverride != null) item.rotations = rotationOverride;
        let placedExisting = false;
        const oldSlotForMoved = old.slotIndex;
        if (old.slotIndex != null) {
            const sf = this.fitSocketSlot(existingUid, old.slotIndex);
            if (sf.result === GUIFIT_CAN_SOCKET) {
                this.attachSlot(existingUid, old.slotIndex);
                placedExisting = true;
            }
        } else if (old.parentUid != null) {
            const space = this.findSpaceInContainer(old.parentUid, existingUid);
            if (space) {
                this.attachContainer(existingUid, old.parentUid, space.x, space.y);
                placedExisting = true;
            }
        }
        if (!placedExisting) {
            // rollback
            const movedLevels = this.ensureSlotLevels(slotIndex);
            const mArr = movedLevels[WOUND_SLOT_IDS.has(slotIndex) ? 0 : item.def.slotDepth];
            const mi = mArr.indexOf(uid);
            if (mi >= 0) mArr.splice(mi, 1);
            item.slotIndex = null;
            item.slotDepth = 0;
            item.equipped = false;
            this.restore(existingUid, oldExisting);
            this.restore(uid, old);
            return this.fail('moveToSlot', uid, 'swap-no-space', `没有足够的空间移走 ${existing.def.name}。`);
        }
        // Conditions: existing left target slot; moved entered target slot.
        this.applyEquipConditions(existing, slotIndex, false);
        this.commitEquipChange(uid, oldSlotForMoved, slotIndex);
        if (old.slotIndex != null) this.applyEquipConditions(existing, old.slotIndex, true);
        this.changed();
        return { ok: true, uid, result: GUIFIT_CAN_SOCKET_SWAP, movedUids: [uid], oldLocation: oldLoc, newLocation: this.locationOf(uid) };
    }

    // GUIInventorySlot.SocketItem when the target depth is free (no swap/stack).
    socketItemNoSwap(uid: number, slotIndex: number): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('socketItemNoSwap', uid, 'missing-item', '物品不存在。');
        if (!this.acceptsSlot(item, slotIndex)) {
            return this.fail('socketItemNoSwap', uid, 'slot-reject', `无法将 ${item.def.name} 放入该槽位。`);
        }
        const depth = this.slotDepthFor(slotIndex, item);
        if (!this.isSlotDepthFree(slotIndex, depth)) {
            const existing = this.topItemInSlot(slotIndex);
            const msg = existing ? `该槽位已被 ${existing.def.name} 占用或物品不可交换。` : `无法将 ${item.def.name} 放入该槽位。`;
            return this.fail('socketItemNoSwap', uid, 'slot-occupied', msg);
        }
        const oldLoc = this.locationOf(uid);
        const old = this.detach(uid);
        this.attachSlot(uid, slotIndex);
        this.commitEquipChange(uid, old.slotIndex, slotIndex);
        this.changed();
        return { ok: true, uid, result: GUIFIT_CAN_SOCKET, oldLocation: oldLoc, newLocation: this.locationOf(uid) };
    }

    // Hold slots (20/21) hold one stack leader plus its stack members; our
    // representation stores each generated unit separately, so a stack group
    // occupies one hold slot as a unit list (leader last to match SocketedItem).
    socketStackNoSwap(uids: number[], slotIndex: number, opts: { rotations?: number } = {}): MoveOutcome {
        if (uids.length === 0) return this.fail('socketStackNoSwap', 0, 'empty-stack', '堆叠物品为空。');
        const leader = this.items.get(uids[uids.length - 1]);
        const first = this.items.get(uids[0]);
        if (!leader || !first) return this.fail('socketStackNoSwap', uids[uids.length - 1], 'missing-item', '物品不存在。');
        if (!this.slots.has(slotIndex)) return this.fail('socketStackNoSwap', leader.uid, 'slot-missing', '槽位不存在。');
        if (!this.acceptsSlot(leader, slotIndex)) return this.fail('socketStackNoSwap', leader.uid, 'slot-reject', `无法将 ${leader.def.name} 放入该槽位。`);
        if (uids.length > 1) {
            if (slotIndex !== 20 && slotIndex !== 21) return this.fail('socketStackNoSwap', leader.uid, 'stack-slot-unsupported', '只有手持槽位允许整组堆叠。');
            if (leader.def.stackLimit <= 1 || uids.length > leader.def.stackLimit) return this.fail('socketStackNoSwap', leader.uid, 'stack-limit', '物品不可堆叠或超过堆叠上限。');
            for (const uid of uids) {
                const it = this.items.get(uid);
                if (!it) return this.fail('socketStackNoSwap', uid, 'missing-item', '物品不存在。');
                if (!this.canStackDefsOn(it.def, leader.def)) return this.fail('socketStackNoSwap', uid, 'stack-mismatch', '堆叠物品定义不一致。');
            }
        }
        const depth = this.slotDepthFor(slotIndex, leader);
        if (!this.isSlotDepthFree(slotIndex, depth)) {
            const existing = this.topItemInSlot(slotIndex);
            const msg = existing ? `该槽位已被 ${existing.def.name} 占用。` : `无法将 ${leader.def.name} 放入该槽位。`;
            return this.fail('socketStackNoSwap', leader.uid, 'slot-occupied', msg);
        }
        const oldLoc = this.locationOf(leader.uid);
        let oldLeaderSlot: number | null = null;
        for (const uid of uids) {
            const it = this.items.get(uid)!;
            if (uid === leader.uid) oldLeaderSlot = it.slotIndex;
            this.detach(uid);
        }
        const targetRotation = opts.rotations != null ? normalizeRotation(opts.rotations) : leader.rotations;
        for (const uid of uids) {
            const it = this.items.get(uid)!;
            this.attachSlot(uid, slotIndex);
            it.rotations = targetRotation;
        }
        this.commitEquipChange(leader.uid, oldLeaderSlot, slotIndex);
        this.changed();
        return { ok: true, uid: leader.uid, result: GUIFIT_CAN_SOCKET, movedUids: [...uids], oldLocation: oldLoc, newLocation: this.locationOf(leader.uid) };
    }

    // Removes a whole socketed stack group (all compatible units in the
    // same slot level) and returns its uids; ordinary slots yield one uid.
    unsocketStack(leaderUid: number, force = false): { ok: boolean; uids: number[]; reason?: string; message?: string } {
        const item = this.items.get(leaderUid);
        if (!item) return { ok: false, uids: [], reason: 'missing-item', message: '物品不存在。' };
        if (item.slotIndex == null) return { ok: false, uids: [], reason: 'not-socketed', message: '物品未装备在槽位中。' };
        if (!force && item.def.socketLocked) return { ok: false, uids: [], reason: 'socket-locked', message: `${item.def.name} 已锁定在槽位中。` };
        const slotIndex = item.slotIndex;
        const levels = this.slots.get(slotIndex);
        const arr = levels?.[item.slotDepth] ?? [];
        const uids = (slotIndex === 20 || slotIndex === 21)
            ? this.stackGroupUids(leaderUid)
            : arr.filter((uid) => {
                const it = this.items.get(uid);
                return !!it && it.defId === item.defId;
            });
        if (uids.length === 0) uids.push(leaderUid);
        for (const uid of uids) this.detach(uid);
        this.commitEquipChange(leaderUid, slotIndex, null);
        this.changed();
        return { ok: true, uids };
    }

    // GUIInventorySlot.UnSocketItem for one socketed item (respects bStackLocked).
    unsocketItem(uid: number, force = false): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('unsocketItem', uid, 'missing-item', '物品不存在。');
        if (item.slotIndex == null) return this.fail('unsocketItem', uid, 'not-socketed', '物品未装备在槽位中。');
        if (!force && item.def.socketLocked) {
            return this.fail('unsocketItem', uid, 'socket-locked', `${item.def.name} 已锁定在槽位中。`);
        }
        const oldLoc = this.locationOf(uid);
        const oldSlot = item.slotIndex;
        this.detach(uid);
        this.commitEquipChange(uid, oldSlot, null);
        this.changed();
        return { ok: true, uid, oldLocation: oldLoc, newLocation: this.locationOf(uid) };
    }

    private selectStackUids(uid: number, opts: { wholeStack?: boolean; count?: number }): number[] {
        const group = this.stackGroupUids(uid);
        if (group.length === 0) return [];
        let count = 1;
        if (opts.count != null && Number.isFinite(opts.count)) {
            count = Math.max(1, Math.min(group.length, Math.trunc(opts.count)));
        } else if (opts.wholeStack) {
            count = group.length;
        }
        if (count >= group.length) return [...group];
        const ordered = [uid, ...group.filter((u) => u !== uid)];
        return ordered.slice(0, count);
    }

    private findDirectSpaceForGroup(
        containerUid: number,
        movingUids: number[],
        primaryUid: number,
        rotationOverride?: number,
    ): { x: number; y: number } | null {
        const container = this.items.get(containerUid);
        const primary = this.items.get(primaryUid);
        if (!container || !primary) return null;
        const cap = capacityPx(container.def);
        if (!cap) return null;
        const movingSet = new Set(movingUids);
        const size = itemSize(primary.def, {
            hasContents: primary.contents.length > 0,
            rotations: rotationOverride ?? primary.rotations,
        });
        for (let y = 0; y <= cap.h; y += CAPACITY_PIXEL) {
            for (let x = 0; x <= cap.w; x += CAPACITY_PIXEL) {
                if (x + size.w > cap.w || y + size.h > cap.h) continue;
                let blocked = false;
                for (const childUid of container.contents) {
                    if (movingSet.has(childUid)) continue;
                    const chk = this.items.get(childUid);
                    if (!chk) continue;
                    const cs = this.itemStoredSize(chk);
                    if (rectsOverlap(x, y, size.w, size.h, chk.offsetX, chk.offsetY, cs.w, cs.h)) {
                        blocked = true;
                        break;
                    }
                }
                if (!blocked) return { x, y };
            }
        }
        return null;
    }

    moveToContainer(uid: number, containerUid: number, opts: MoveToContainerOptions = {}): MoveOutcome {
        const item = this.items.get(uid);
        const container = this.items.get(containerUid);
        if (!item || !container) return this.fail('moveToContainer', uid, 'missing-item', '物品或容器不存在。');
        if (!this.acceptsContainerItem(containerUid, uid)) {
            return this.fail('moveToContainer', uid, 'container-reject', `无法将 ${item.def.name} 放入 ${container.def.name}。`);
        }
        const movingUids = this.selectStackUids(uid, opts);
        if (movingUids.length === 0) return this.fail('moveToContainer', uid, 'missing-item', '物品或容器不存在。');
        const movingSet = new Set(movingUids);
        const rotationOverride = opts.rotations != null ? normalizeRotation(opts.rotations) : undefined;
        const explicit = !opts.auto && opts.x != null && opts.y != null;
        const oldLoc = this.locationOf(uid);
        if (explicit && item.parentUid === containerUid) {
            const rx = Math.round(opts.x! / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const ry = Math.round(opts.y! / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            if (rx === item.offsetX && ry === item.offsetY) {
                const rotationSame = movingUids.every((mu) => {
                    const it = this.items.get(mu);
                    return !!it && (rotationOverride == null || it.rotations === rotationOverride);
                });
                if (rotationSame) {
                    return { ok: true, uid, result: GUIFIT_CAN_FIT, movedUids: [], oldLocation: oldLoc, newLocation: oldLoc };
                }
            }
        }
        const fit = this.containerFitStackAware(containerUid, uid, explicit ? { x: opts.x!, y: opts.y! } : null, {
            movingUids,
            rotations: rotationOverride,
        });
        if (fit.result === GUIFIT_CANNOT_FIT) {
            return this.fail('moveToContainer', uid, 'no-space', `没有足够的空间放置 ${item.def.name}。`);
        }
        const targetContainerUid = fit.targetContainerUid ?? containerUid;
        if (!this.items.has(targetContainerUid)) {
            return this.fail('moveToContainer', uid, 'missing-item', '物品或容器不存在。');
        }
        if (fit.result === GUIFIT_CAN_STACK_FULL || fit.result === GUIFIT_CAN_STACK_PARTIAL) {
            const leaderUid = fit.stackTargetUid;
            const leader = leaderUid != null ? this.items.get(leaderUid) : undefined;
            if (!leader) return this.fail('moveToContainer', uid, 'no-space', `没有足够的空间放置 ${item.def.name}。`);
            const free = fit.stackFree ?? this.canStackOnItem(uid, leader.uid);
            const mergeCount = Math.min(movingUids.length, Math.max(0, free));
            if (mergeCount <= 0) {
                return this.fail('moveToContainer', uid, 'no-space', `没有足够的空间放置 ${item.def.name}。`);
            }
            const mergeUids = movingUids.slice(0, mergeCount);
            const remainderUids = movingUids.slice(mergeCount);
            let remainderPos: { x: number; y: number } | null = null;
            if (remainderUids.length > 0) {
                const sourceGroupSize = this.stackGroupUids(uid).length;
                const subsetSplit = movingUids.length < sourceGroupSize;
                if (item.parentUid === targetContainerUid || subsetSplit) {
                    remainderPos = null;
                } else {
                    remainderPos = this.findDirectSpaceForGroup(
                        targetContainerUid,
                        remainderUids,
                        remainderUids[0],
                        rotationOverride,
                    );
                    if (!remainderPos) {
                        return this.fail('moveToContainer', uid, 'no-space', `没有足够的空间放置 ${item.def.name}。`);
                    }
                }
            }
            const movedUids: number[] = [];
            for (const mu of mergeUids) {
                const it = this.items.get(mu);
                if (!it) continue;
                const oldSlot = it.slotIndex;
                this.detach(mu);
                this.attachContainer(mu, targetContainerUid, leader.offsetX, leader.offsetY);
                it.rotations = leader.rotations;
                if (oldSlot != null) this.commitEquipChange(mu, oldSlot, null);
                movedUids.push(mu);
            }
            if (remainderPos) {
                for (const ru of remainderUids) {
                    const it = this.items.get(ru);
                    if (!it) continue;
                    const oldSlot = it.slotIndex;
                    this.detach(ru);
                    this.attachContainer(ru, targetContainerUid, remainderPos.x, remainderPos.y);
                    if (rotationOverride != null) it.rotations = rotationOverride;
                    if (oldSlot != null) this.commitEquipChange(ru, oldSlot, null);
                    movedUids.push(ru);
                }
            }
            this.changed();
            return {
                ok: true,
                uid,
                result: fit.result,
                movedUids,
                stackTargetUid: leader.uid,
                stackCount: this.stackCount(leader.uid),
                splitRemainingUids: remainderUids.filter((u) => !movedUids.includes(u)),
                oldLocation: oldLoc,
                newLocation: this.locationOf(uid),
            };
        }
        const movedUids: number[] = [];
        for (const mu of movingUids) {
            const it = this.items.get(mu);
            if (!it) continue;
            const oldSlot = it.slotIndex;
            this.detach(mu);
            this.attachContainer(mu, targetContainerUid, fit.x!, fit.y!);
            if (rotationOverride != null) it.rotations = rotationOverride;
            if (oldSlot != null) this.commitEquipChange(mu, oldSlot, null);
            movedUids.push(mu);
        }
        void movingSet;
        this.changed();
        const result = fit.nestedContainerUid != null && fit.result === GUIFIT_CAN_FIT ? GUIFIT_CAN_FIT_SUB : fit.result;
        return { ok: true, uid, result, movedUids, oldLocation: oldLoc, newLocation: this.locationOf(uid) };
    }

    splitStack(
        uid: number,
        count: number,
        dest?: { containerUid: number; x?: number; y?: number; auto?: boolean } | { slotIndex: number },
    ): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('splitStack', uid, 'missing-item', '物品不存在。');
        const group = this.stackGroupUids(uid);
        if (group.length <= 1) return this.fail('splitStack', uid, 'not-stack', `${item.def.name} 不在堆叠中。`);
        if (!Number.isFinite(count) || Math.trunc(count) < 1 || Math.trunc(count) >= group.length) {
            return this.fail('splitStack', uid, 'invalid-count', `拆分数量必须小于堆叠数量 ${group.length}。`);
        }
        const c = Math.trunc(count);
        if (dest && 'containerUid' in dest) {
            return this.moveToContainer(uid, dest.containerUid, {
                x: dest.x,
                y: dest.y,
                auto: dest.auto,
                count: c,
                wholeStack: false,
            });
        }
        if (dest && 'slotIndex' in dest) {
            return this.moveToSlot(uid, dest.slotIndex, { count: c, wholeStack: false });
        }
        return this.fail('splitStack', uid, 'no-destination', '拆分需要目标容器或槽位。');
    }

    mergeStack(uid: number, targetUid: number): MoveOutcome {
        const source = this.items.get(uid);
        const target = this.items.get(targetUid);
        if (!source || !target) return this.fail('mergeStack', uid, 'missing-item', '物品不存在。');
        if (this.stackGroupUids(uid).includes(targetUid)) {
            const loc = this.locationOf(uid);
            return { ok: true, uid, result: GUIFIT_CAN_STACK_FULL, movedUids: [], oldLocation: loc, newLocation: loc };
        }
        const free = this.canStackOnItem(uid, targetUid);
        if (free <= 0) {
            return this.fail('mergeStack', uid, 'stack-reject', `无法将 ${source.def.name} 合并到 ${target.def.name}。`);
        }
        if (target.parentUid != null) {
            return this.moveToContainer(uid, target.parentUid, {
                x: target.offsetX,
                y: target.offsetY,
                auto: false,
                wholeStack: true,
            });
        }
        if (target.slotIndex != null && (target.slotIndex === 20 || target.slotIndex === 21)) {
            return this.moveToSlot(uid, target.slotIndex, { wholeStack: true });
        }
        return this.fail('mergeStack', uid, 'stack-reject', `无法将 ${source.def.name} 合并到 ${target.def.name}。`);
    }

    rotateItem(uid: number, delta = 90, opts: { wholeStack?: boolean } = {}): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('rotateItem', uid, 'missing-item', '物品不存在。');
        void opts;
        // ItemInstance stack members share the leader's angle.
        const movingUids = this.stackGroupUids(uid);
        const targetRotation = normalizeRotation(item.rotations + delta);
        const oldLoc = this.locationOf(uid);
        if (targetRotation === item.rotations && movingUids.every((mu) => this.items.get(mu)?.rotations === targetRotation)) {
            return { ok: true, uid, result: GUIFIT_CAN_FIT, movedUids: [], oldLocation: oldLoc, newLocation: oldLoc };
        }
        if (item.parentUid != null) {
            const parent = this.items.get(item.parentUid);
            const cap = parent ? capacityPx(parent.def) : null;
            if (!parent || !cap) return this.fail('rotateItem', uid, 'no-space', `没有足够的空间旋转 ${item.def.name}。`);
            const movingSet = new Set(movingUids);
            const size = itemSize(item.def, {
                hasContents: item.contents.length > 0,
                rotations: targetRotation,
            });
            const x = Math.round(item.offsetX / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const y = Math.round(item.offsetY / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            if (x < 0 || y < 0 || x + size.w > cap.w || y + size.h > cap.h) {
                return this.fail('rotateItem', uid, 'no-space', `没有足够的空间旋转 ${item.def.name}。`);
            }
            for (const otherUid of parent.contents) {
                if (movingSet.has(otherUid)) continue;
                const other = this.items.get(otherUid);
                if (!other) continue;
                const os = this.itemStoredSize(other);
                if (rectsOverlap(x, y, size.w, size.h, other.offsetX, other.offsetY, os.w, os.h)) {
                    return this.fail('rotateItem', uid, 'no-space', `没有足够的空间旋转 ${item.def.name}。`);
                }
            }
        }
        for (const mu of movingUids) {
            const it = this.items.get(mu);
            if (it) it.rotations = targetRotation;
        }
        this.changed();
        return { ok: true, uid, result: GUIFIT_CAN_FIT, movedUids: movingUids, oldLocation: oldLoc, newLocation: this.locationOf(uid) };
    }

    setItemRotation(uid: number, rotation: number, opts: { wholeStack?: boolean } = {}): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('setItemRotation', uid, 'missing-item', '物品不存在。');
        const target = normalizeRotation(rotation);
        return this.rotateItem(uid, target - item.rotations, opts);
    }

    moveToSlotOrGround(
        uid: number,
        target:
            | { type: 'slot'; slotIndex: number; wholeStack?: boolean; count?: number; rotations?: number }
            | {
                type: 'ground'; hexKey: string; x?: number; y?: number; auto?: boolean;
                wholeStack?: boolean; count?: number; rotations?: number;
            },
    ): MoveOutcome {
        if (target.type === 'slot') {
            return this.moveToSlot(uid, target.slotIndex, {
                wholeStack: target.wholeStack,
                count: target.count,
                rotations: target.rotations,
            });
        }
        const container = this.groundContainer(target.hexKey, true);
        if (!container) return this.fail('moveToGround', uid, 'no-ground', '当前地块没有地面容器。');
        const auto = target.auto ?? (target.x == null || target.y == null);
        return this.moveToContainer(uid, container.uid, {
            x: target.x,
            y: target.y,
            auto,
            wholeStack: target.wholeStack,
            count: target.count,
            rotations: target.rotations,
        });
    }

    // Right-click Take/Drop on a carried item: moves it to current hex ground.
    dropToGround(uid: number, hexKey: string, opts: { wholeStack?: boolean; count?: number; rotations?: number } = {}): MoveOutcome {
        return this.moveToSlotOrGround(uid, { type: 'ground', hexKey, auto: true, ...opts });
    }

    // Double-click / ContextTakeDrop on a ground item: auto-socket into first
    // accepting free inventory slot (vInvCategories order).
    takeFromGroundAuto(uid: number, opts: { wholeStack?: boolean; count?: number } = {}): MoveOutcome {
        const item = this.items.get(uid);
        if (!item) return this.fail('takeAuto', uid, 'missing-item', '物品不存在。');
        const movingUids = this.selectStackUids(uid, opts);
        for (const slotIndex of INV_SLOT_ORDER) {
            const fit = this.fitSocketSlot(uid, slotIndex, movingUids.length);
            if (fit.result === GUIFIT_CAN_SOCKET ||
                fit.result === GUIFIT_CAN_STACK_FULL || fit.result === GUIFIT_CAN_STACK_PARTIAL) {
                return this.moveToSlot(uid, slotIndex, opts);
            }
            // AddItemToSlot default branch tries the socketed item's capacity;
            // if it cannot fit, it leaves the ground item in place.
            if (fit.result === GUIFIT_CAN_SOCKET_SWAP) {
                const top = this.topItemInSlot(slotIndex);
                if (top && capacityPx(top.def)) {
                    const capped = this.containerFitStackAware(top.uid, uid, null, { movingUids });
                    if (capped.result !== GUIFIT_CANNOT_FIT) {
                        const moved = this.moveToContainer(uid, top.uid, { auto: true, ...opts });
                        if (moved.ok) return moved;
                    }
                }
            }
        }
        return this.fail('takeAuto', uid, 'no-slot', `${item.def.name} 无法装备到任何可用槽位。`);
    }

    // GUIInventory.ArrangeItemsInCapBox / SortItems: descending by m_nSize
    // (width + height) then first-fit placement from the top-left. Stack groups
    // are sorted and placed as one logical unit so their shared offset survives.
    sortContainer(containerUid: number): boolean {
        const container = this.items.get(containerUid);
        if (!container) return false;
        const children = container.contents.slice();
        if (children.length <= 1) return true;
        const groups: { uids: number[]; primaryUid: number }[] = [];
        const seen = new Set<number>();
        for (const childUid of children) {
            if (seen.has(childUid)) continue;
            const group = this.stackGroupUids(childUid);
            const uids = group.length > 0 ? group : [childUid];
            for (const uid of uids) seen.add(uid);
            groups.push({ uids, primaryUid: uids[0] });
        }
        if (groups.length <= 1) return true;
        const old = children.map((uid) => ({ uid, x: this.items.get(uid)!.offsetX, y: this.items.get(uid)!.offsetY }));
        for (const uid of children) {
            const item = this.items.get(uid)!;
            const idx = container.contents.indexOf(uid);
            if (idx >= 0) container.contents.splice(idx, 1);
            item.parentUid = null;
            item.offsetX = 0;
            item.offsetY = 0;
        }
        const sorted = groups.slice().sort((a, b) => {
            const ia = this.items.get(a.primaryUid)!;
            const ib = this.items.get(b.primaryUid)!;
            const sa = this.itemStoredSize(ia);
            const sb = this.itemStoredSize(ib);
            const na = sa.w + sa.h;
            const nb = sb.w + sb.h;
            if (na > nb) return -1;
            if (na < nb) return 1;
            return ia.uid - ib.uid;
        });
        const placedUids: number[] = [];
        let failed = false;
        for (const group of sorted) {
            const fit = this.containerFit(containerUid, group.primaryUid, null, undefined, {
                movingUids: group.uids,
                allowStack: false,
                allowSub: false,
            });
            if (fit.result !== GUIFIT_CAN_FIT) {
                failed = true;
                break;
            }
            for (const uid of group.uids) {
                this.attachContainer(uid, containerUid, fit.x!, fit.y!);
                placedUids.push(uid);
            }
        }
        if (failed) {
            for (const uid of placedUids) {
                const idx = container.contents.indexOf(uid);
                if (idx >= 0) container.contents.splice(idx, 1);
                const inst = this.items.get(uid)!;
                inst.parentUid = null;
            }
            for (const o of old) {
                const inst = this.items.get(o.uid)!;
                inst.parentUid = container.uid;
                inst.offsetX = o.x;
                inst.offsetY = o.y;
                container.contents.push(o.uid);
            }
            return false;
        }
        this.changed();
        return true;
    }

    // Stack-aware automatic placement used by TreasureGroup loot generation and
    // ground spawns. Stacks are still independent ItemInstances: stack members
    // share their leader's (x, y) offset inside the same container.
    placeManyAuto(containerUid: number, uids: number[], opts: { allowSub?: boolean } = {}): { placed: number[]; unplaced: number[] } {
        const placed: number[] = [];
        const unplaced: number[] = [];
        for (const uid of [...uids]) {
            if (!this.items.has(uid)) continue;
            if (this.placeUnitAuto(containerUid, uid, opts.allowSub ?? false, 0)) placed.push(uid);
            else unplaced.push(uid);
        }
        if (placed.length > 0) this.changed();
        return { placed, unplaced };
    }

    private placeUnitAuto(containerUid: number, uid: number, allowSub: boolean, depth: number): boolean {
        const container = this.items.get(containerUid);
        const item = this.items.get(uid);
        if (!container || !item || containerUid === uid) return false;
        if (!this.acceptsContainerItem(containerUid, uid)) return false;
        // CanStackOnItem: same group/subgroup rules, target stackLimit room.
        if (item.def.stackLimit > 1) {
            const seen = new Set<number>();
            for (const childUid of container.contents) {
                if (childUid === uid) continue;
                const leaderUid = this.stackLeaderUid(childUid);
                if (seen.has(leaderUid)) continue;
                seen.add(leaderUid);
                if (this.canStackOnItem(uid, leaderUid) <= 0) continue;
                const leader = this.items.get(leaderUid);
                if (!leader) continue;
                this.detach(uid);
                this.attachContainer(uid, containerUid, leader.offsetX, leader.offsetY);
                item.rotations = leader.rotations;
                return true;
            }
        }
        const space = this.findSpaceInContainer(containerUid, uid, uid);
        if (space) {
            this.detach(uid);
            this.attachContainer(uid, containerUid, space.x, space.y);
            return true;
        }
        if (allowSub && depth < 8) {
            for (const childUid of [...container.contents]) {
                const child = this.items.get(childUid);
                if (!child || child.uid === uid) continue;
                if (!capacityPx(child.def)) continue;
                if (!this.acceptsContainerItem(child.uid, uid)) continue;
                if (this.placeUnitAuto(child.uid, uid, true, depth + 1)) return true;
            }
        }
        return false;
    }

    // Detach a top-level item from ground/slot/camp and keep it in managed unplaced list
    // Reserved for future AI inventory ownership; current map AI deliberately
    // blocks looting instead of detaching items without a real creature inventory.
    releaseItemToUnplaced(uid: number): boolean {
        const item = this.items.get(uid);
        if (!item || item.componentOf != null) return false;
        if (item.parentUid == null && item.slotIndex == null) {
            this.markUnplaced(uid);
            return true;
        }
        const old = this.detach(uid);
        void old;
        this.markUnplaced(uid);
        this.changed();
        return true;
    }

    markUnplaced(uid: number): void {
        const item = this.items.get(uid);
        if (!item) return;
        if (item.parentUid != null || item.slotIndex != null) return;
        item.unplaced = true;
        if (!this.unplaced.includes(uid)) this.unplaced.push(uid);
    }

    // Dispose freshly generated loot instances that were never handed to the
    // player (e.g. site-pool candidates rolled while the pool is already full).
    discardGenerated(uids: number[]): void {
        const removeDeep = (uid: number) => {
            const inst = this.items.get(uid);
            if (!inst) return;
            for (const childUid of [...inst.contents]) removeDeep(childUid);
            this.detach(uid);
            this.purgeCampRefs(uid);
            this.items.delete(uid);
        };
        for (const uid of uids) removeDeep(uid);
        if (uids.length > 0) this.changed();
    }

    // Ground rewards / spawns: add independent ItemInstance units with auto
    // placement. Failures are kept in `unplaced` and reported, never lost or
    // merged.
    addGeneratedToGround(hexKey: string, defId: string, count = 1): { uids: number[]; placed: number[]; unplaced: number[] } {
        const container = this.groundContainer(hexKey, true)!;
        const created = this.createInstance(defId, count);
        const placed: number[] = [];
        const unplaced: number[] = [];
        for (const item of created) {
            const space = this.findSpaceInContainer(container.uid, item.uid);
            if (space) {
                this.attachContainer(item.uid, container.uid, space.x, space.y);
                placed.push(item.uid);
            } else {
                item.unplaced = true;
                this.unplaced.push(item.uid);
                unplaced.push(item.uid);
                this.host.noteUnsupported(`地面没有足够空间放置 ${item.def.name}(uid=${item.uid})；已保留为未放置状态`);
                this.host.message(`地面没有足够空间放置 ${item.def.name}。`, 0xffc600);
            }
        }
        if (placed.length > 0) this.changed();
        return { uids: created.map((i) => i.uid), placed, unplaced };
    }

    // Structural blockers for removing an instance. Returns null when the
    // instance can be detached/deleted safely; otherwise a reason that must
    // leave all state untouched (consume is atomic; unsupported is rejected).
    consumeBlocker(uid: number): { reason: string; message: string } | null {
        const item = this.items.get(uid);
        if (!item) return { reason: 'missing-item', message: '物品不存在。' };
        if (uid === this.availCampContainerUid) {
            return { reason: 'ui-container', message: `无法消耗界面营地列表容器 ${item.defId}。` };
        }
        for (const containerUid of this.groundContainers.values()) {
            if (containerUid === uid) {
                return { reason: 'ground-container', message: `无法消耗地面容器 ${item.defId}。` };
            }
        }
        if (item.contents.length > 0) {
            return {
                reason: 'contents-unsupported',
                message: `消耗含内容物的物品 ${item.defId}：内容物处理未实现，已拒绝且未修改任何状态。`,
            };
        }
        if (item.components.length > 0) {
            return {
                reason: 'components-present',
                message: `消耗含部件的物品 ${item.defId}：部件未先转移，已拒绝且未修改任何状态。`,
            };
        }
        return null;
    }

    // Remove a consumed item instance (encounter bRemoveUsed / nRemoveTreasureID).
    // Unsupported removals (items holding contents, ground containers) are
    // rejected atomically before any detach/delete occurs, so no orphaned
    // child items can be left behind.
    consumeInstance(uid: number): boolean {
        const item = this.items.get(uid);
        const blocker = this.consumeBlocker(uid);
        if (blocker) {
            this.fail('consumeInstance', uid, blocker.reason, blocker.message);
            if (blocker.reason !== 'missing-item') this.host.noteUnsupported(blocker.message);
            return false;
        }
        if (!item) return false;
        if (item.slotIndex != null) this.commitEquipChange(uid, item.slotIndex, null);
        this.detach(uid);
        this.purgeCampRefs(uid);
        this.items.delete(uid);
        this.changed();
        return true;
    }

    // Detach a component child from its owner's components list. Caller must
    // place or remove the detached child within the same atomic transaction.
    detachComponent(childUid: number): boolean {
        const child = this.items.get(childUid);
        if (!child || child.componentOf == null) return false;
        const owner = this.items.get(child.componentOf);
        if (owner) {
            const idx = owner.components.indexOf(childUid);
            if (idx >= 0) owner.components.splice(idx, 1);
        }
        child.componentOf = null;
        return true;
    }

    // Attach an existing loose (not parented/slotted/unplaced/component) instance
    // as a component of owner.
    attachComponent(ownerUid: number, childUid: number): boolean {
        const owner = this.items.get(ownerUid);
        const child = this.items.get(childUid);
        if (!owner || !child || ownerUid === childUid) return false;
        if (child.parentUid != null || child.slotIndex != null || child.componentOf != null || child.unplaced) return false;
        owner.components.push(childUid);
        child.componentOf = ownerUid;
        return true;
    }

    // Destroy an item whose contents (and all component contents) have already
    // been emptied, cascading over its m_vComponents subtree. Mirrors original
    // GC of a consumed ItemInstance and its components without orphans.
    destroyConsumedTree(rootUid: number): boolean {
        const root = this.items.get(rootUid);
        if (!root || root.contents.length > 0) return false;
        const compHasContents = (uid: number): boolean => {
            const it = this.items.get(uid);
            if (!it) return false;
            if (it.contents.length > 0) return true;
            return it.components.some(compHasContents);
        };
        if (root.components.some(compHasContents)) return false;
        const toDelete: number[] = [];
        const stack = [rootUid];
        while (stack.length > 0) {
            const uid = stack.pop()!;
            const it = this.items.get(uid);
            if (!it) continue;
            toDelete.push(uid);
            for (const cu of it.components) stack.push(cu);
        }
        for (const uid of toDelete) {
            const it = this.items.get(uid);
            if (!it) continue;
            if (it.slotIndex != null) this.commitEquipChange(uid, it.slotIndex, null);
            this.detach(uid);
            if (it.componentOf != null) this.detachComponent(uid);
            this.purgeCampRefs(uid);
            this.items.delete(uid);
        }
        this.changed();
        return true;
    }

    findFirstInstance(id: string, opts: { scope?: 'player' | 'ground'; hexKey?: string } = {}): ItemInstance | null {
        const scope = opts.scope ?? 'player';
        const search = (item: ItemInstance): ItemInstance | null => {
            if (item.defId === id) return item;
            for (const childUid of item.contents) {
                const child = this.items.get(childUid);
                if (!child) continue;
                const found = search(child);
                if (found) return found;
            }
            return null;
        };
        if (scope === 'player') {
            for (const item of this.playerItemsRecursive()) if (item.defId === id) return item;
            return null;
        }
        for (const item of this.groundInstances(opts.hexKey ?? '')) {
            const found = search(item);
            if (found) return found;
        }
        return null;
    }

    // Remove by defId from player carried items / ground current hex. A
    // specified uid is authoritative: it never falls back to another instance.
    // If any selected candidate cannot be consumed (e.g. holds contents), the
    // whole call is rejected atomically and returns no removed uids.
    removeByDefId(id: string, opts: { scope?: 'player' | 'ground'; hexKey?: string; count?: number; uid?: number } = {}): number[] {
        return this.removeByDefIdDetailed(id, opts).removed;
    }

    removeByDefIdDetailed(
        id: string,
        opts: { scope?: 'player' | 'ground'; hexKey?: string; count?: number; uid?: number } = {},
    ): { removed: number[]; blocked: { uid?: number; reason: string; message: string } | null } {
        const count = opts.count ?? 1;
        if (!(count > 0)) return { removed: [], blocked: null };
        if (opts.uid != null) {
            const uid = opts.uid;
            const item = this.items.get(uid);
            if (!item) {
                const message = `指定物品(uid=${uid})不存在，未回退移除其他实例。`;
                this.fail('removeByDefId', uid, 'missing-item', message);
                return { removed: [], blocked: { uid, reason: 'missing-item', message } };
            }
            if (item.defId !== id) {
                const message = `指定物品(uid=${uid})为 ${item.defId}，与要移除的 ${id} 不一致，未移除任何物品。`;
                this.fail('removeByDefId', uid, 'def-mismatch', message);
                return { removed: [], blocked: { uid, reason: 'def-mismatch', message } };
            }
            const blocker = this.consumeBlocker(uid);
            if (blocker) {
                this.fail('removeByDefId', uid, blocker.reason, blocker.message);
                if (blocker.reason !== 'missing-item') this.host.noteUnsupported(blocker.message);
                return { removed: [], blocked: { uid, reason: blocker.reason, message: blocker.message } };
            }
            if (!this.consumeInstance(uid)) {
                const failure = this.lastFailure!;
                return { removed: [], blocked: { uid, reason: failure.reason, message: failure.message } };
            }
            return { removed: [uid], blocked: null };
        }
        const candidates: ItemInstance[] = [];
        if (opts.scope === 'ground') {
            const container = this.groundContainer(opts.hexKey ?? '', false);
            if (!container) return { removed: [], blocked: null };
            for (const uid of container.contents) {
                const item = this.items.get(uid);
                if (item && item.defId === id) candidates.push(item);
                if (candidates.length >= count) break;
            }
        } else {
            for (const item of this.playerItemsRecursive()) {
                if (item.defId === id) candidates.push(item);
                if (candidates.length >= count) break;
            }
        }
        // Pre-validate every candidate before mutating anything.
        for (const candidate of candidates) {
            const blocker = this.consumeBlocker(candidate.uid);
            if (blocker) {
                this.fail('removeByDefId', candidate.uid, blocker.reason, blocker.message);
                if (blocker.reason !== 'missing-item') this.host.noteUnsupported(blocker.message);
                return { removed: [], blocked: { uid: candidate.uid, reason: blocker.reason, message: blocker.message } };
            }
        }
        const removed: number[] = [];
        for (const candidate of candidates) {
            if (this.consumeInstance(candidate.uid)) removed.push(candidate.uid);
            else {
                const failure = this.lastFailure;
                return {
                    removed: [],
                    blocked: { uid: candidate.uid, reason: failure?.reason ?? 'consume-failed', message: failure?.message ?? '' },
                };
            }
        }
        return { removed, blocked: null };
    }

    // Debug/test invariant audit: every child/parent, slot and unplaced link
    // must stay reciprocal and point at existing instances.
    ownershipAudit(): {
        ok: boolean; invariants: string[]; itemCount: number; nextUid: number; maxUid: number;
        duplicateUids: number[]; danglingParents: number[]; danglingChildren: number[];
        danglingComponents: number[]; unplacedCount: number; groundContainers: number; siteContainers: number;
    } {
        const invariants = this.checkInvariants();
        const uids = [...this.items.keys()];
        const seen = new Set<number>();
        const duplicateUids: number[] = [];
        for (const uid of uids) {
            if (seen.has(uid)) duplicateUids.push(uid);
            seen.add(uid);
        }
        const maxUid = uids.length > 0 ? Math.max(...uids) : 0;
        if (this.nextUid <= maxUid) invariants.push(`nextUid ${this.nextUid} <= maxUid ${maxUid}`);
        const danglingParents: number[] = [];
        const danglingChildren: number[] = [];
        const danglingComponents: number[] = [];
        for (const item of this.items.values()) {
            if (item.parentUid != null && !this.items.has(item.parentUid)) danglingParents.push(item.uid);
            for (const child of item.contents) if (!this.items.has(child)) danglingChildren.push(child);
            for (const comp of item.components) if (!this.items.has(comp)) danglingComponents.push(comp);
        }
        return {
            ok: invariants.length === 0, invariants, itemCount: uids.length, nextUid: this.nextUid, maxUid,
            duplicateUids, danglingParents, danglingChildren, danglingComponents,
            unplacedCount: this.unplaced.length, groundContainers: this.groundContainers.size,
            siteContainers: this.siteContainers.size,
        };
    }

    checkInvariants(): string[] {
        const errors: string[] = [];
        const rootContainerUids = new Set<number>([...this.groundContainers.values(), ...this.siteContainers.values()]);
        if (this.availCampContainerUid != null) {
            rootContainerUids.add(this.availCampContainerUid);
            if (!this.items.has(this.availCampContainerUid)) errors.push('availCampContainer references missing item');
        }
        const listedCampUids = new Set<number>();
        for (const [hexIdx, list] of this.tileCamps) {
            for (const uid of list) {
                const it = this.items.get(uid);
                if (!it) errors.push(`tileCamps[${hexIdx}] references missing uid ${uid}`);
                else if (!it.camp) errors.push(`tileCamps[${hexIdx}] uid ${uid} is not an ItemCamp`);
                if (listedCampUids.has(uid)) errors.push(`camp uid ${uid} listed in multiple tileCamps entries`);
                listedCampUids.add(uid);
                if (this.campHomeHex.get(uid) !== hexIdx) errors.push(`camp uid ${uid} campHomeHex mismatch for ${hexIdx}`);
            }
        }
        for (const [uid, item] of this.items) {
            if (item.uid !== uid) errors.push(`item key ${uid} != uid ${item.uid}`);
            if (![0, 90, 180, 270].includes(item.rotations)) {
                errors.push(`uid ${uid} has invalid rotation ${String(item.rotations)}`);
            }
            if (item.parentUid != null) {
                const parent = this.items.get(item.parentUid);
                if (!parent) errors.push(`uid ${uid} has missing parent ${item.parentUid}`);
                else if (!parent.contents.includes(uid)) errors.push(`uid ${uid} missing from parent ${item.parentUid}.contents`);
                if (item.slotIndex != null) errors.push(`uid ${uid} has both parent and slot`);
            }
            if (item.slotIndex != null) {
                const levels = this.slots.get(item.slotIndex);
                if (!levels || !levels[item.slotDepth]?.includes(uid)) errors.push(`uid ${uid} missing from slot ${item.slotIndex}/${item.slotDepth}`);
            }
            if (item.componentOf != null) {
                const owner = this.items.get(item.componentOf);
                if (!owner) errors.push(`component uid ${uid} has missing owner ${item.componentOf}`);
                else if (!owner.components.includes(uid)) errors.push(`component uid ${uid} missing from owner ${item.componentOf}.components`);
                if (item.parentUid != null || item.slotIndex != null || item.unplaced) errors.push(`component uid ${uid} has container/slot/unplaced state`);
            } else if (!item.unplaced && item.parentUid == null && item.slotIndex == null && !rootContainerUids.has(uid) && !listedCampUids.has(uid)) {
                errors.push(`uid ${uid} has no location and is not unplaced`);
            }
            const seenComp = new Set<number>();
            for (const cuid of item.components) {
                if (seenComp.has(cuid)) errors.push(`uid ${uid} lists component ${cuid} twice`);
                seenComp.add(cuid);
                const cu = this.items.get(cuid);
                if (!cu) errors.push(`uid ${uid} has missing component ${cuid}`);
                else if (cu.componentOf !== uid) errors.push(`component ${cuid} componentOf ${cu.componentOf} != ${uid}`);
            }
            const seen = new Set<number>();
            for (const childUid of item.contents) {
                if (seen.has(childUid)) errors.push(`uid ${uid} lists child ${childUid} twice`);
                seen.add(childUid);
                const child = this.items.get(childUid);
                if (!child) errors.push(`uid ${uid} contains missing child ${childUid}`);
                else if (child.parentUid !== uid) errors.push(`child ${childUid} parentUid ${child.parentUid} != ${uid}`);
            }
            const group = this.stackGroupUids(uid);
            if (group.length > 1) {
                const leaderUid = this.stackLeaderUid(uid);
                if (leaderUid === uid) {
                    const leader = this.items.get(leaderUid);
                    if (leader && group.length > leader.def.stackLimit) {
                        errors.push(`uid ${uid} stack group ${group.length} exceeds stackLimit ${leader.def.stackLimit}`);
                    }
                }
                const leader = this.items.get(leaderUid);
                if (leader && group.some((mu) => this.items.get(mu)?.rotations !== leader.rotations)) {
                    errors.push(`uid ${uid} stack group has mismatched rotations`);
                }
            }
        }
        for (const [slotIndex, levels] of this.slots) {
            const all = new Set<number>();
            levels.forEach((level, depth) => {
                for (const uid of level) {
                    if (all.has(uid)) errors.push(`uid ${uid} appears twice in slot ${slotIndex}`);
                    all.add(uid);
                    const item = this.items.get(uid);
                    if (!item) errors.push(`slot ${slotIndex} references missing uid ${uid}`);
                    else if (item.slotIndex !== slotIndex || item.slotDepth !== depth) errors.push(`slot ${slotIndex}/${depth} uid ${uid} has mismatched item slot`);
                }
            });
        }
        for (const uid of this.unplaced) {
            const item = this.items.get(uid);
            if (!item) errors.push(`unplaced references missing uid ${uid}`);
            else if (!item.unplaced) errors.push(`unplaced uid ${uid} not marked unplaced`);
        }
        for (const [hexKey, containerUid] of [...this.groundContainers, ...this.siteContainers]) {
            const container = this.items.get(containerUid);
            if (!container) errors.push(`ground container ${hexKey} references missing uid ${containerUid}`);
            else if (container.contents.some((childUid) => !this.items.has(childUid))) errors.push(`ground container ${hexKey} has missing child`);
        }
        return errors;
    }

    snapshot(): { items: ItemSnapshot[]; slots: Record<string, number[][]>; ground: Record<string, GroundSnapshot>; unplaced: number[] } {
        const items: ItemSnapshot[] = [];
        for (const item of this.items.values()) {
            const loc = this.locationOf(item.uid);
            const sizeOpts = {
                slotIndex: loc.kind === 'slot' ? loc.slotIndex! : null,
                hasContents: item.contents.length > 0,
                rotations: item.rotations,
            };
            const size = itemSize(item.def, sizeOpts);
            const storedSize = this.itemStoredSize(item);
            const group = this.stackGroupUids(item.uid);
            const stackCount = group.length;
            const stackLeaderUid = this.stackLeaderUid(item.uid);
            items.push({
                uid: item.uid,
                defId: item.defId,
                name: item.def.name,
                desc: item.desc,
                width: size.w,
                height: size.h,
                storedWidth: storedSize.w,
                storedHeight: storedSize.h,
                image: itemImageName(item.def, itemImageIndex(item.def, sizeOpts)),
                weight: item.def.weight * stackCount,
                weightWithContents: this.stackWeightPlusContents(item.uid),
                durability: item.durability,
                identified: item.identified,
                equipped: item.equipped,
                location: loc,
                parentUid: item.parentUid,
                contents: [...item.contents],
                unplaced: item.unplaced,
                components: [...item.components],
                componentOf: item.componentOf,
                rotations: item.rotations,
                stackCount,
                stackLeaderUid,
                group: item.def.group,
                sub: item.def.sub,
                stackLimit: item.def.stackLimit,
                ignoreSubGroupWhenStacking: item.def.ignoreSubGroupWhenStacking,
                ...(item.hintRecipeId !== undefined ? { hintRecipeId: item.hintRecipeId } : {}),
            });
        }
        items.sort((a, b) => a.uid - b.uid);
        const slots: Record<string, number[][]> = {};
        for (const [slot, levels] of this.slots) slots[String(slot)] = levels.map((level) => [...level]);
        const ground: Record<string, GroundSnapshot> = {};
        for (const [hexKey, containerUid] of this.groundContainers) {
            const container = this.items.get(containerUid);
            if (!container) continue;
            const cap = capacityPx(container.def);
            ground[hexKey] = {
                containerUid,
                capacity: cap,
                items: container.contents
                    .map((uid) => this.items.get(uid))
                    .filter((i): i is ItemInstance => !!i)
                    .map((i) => {
                        const st = this.itemStoredSize(i);
                        const group = this.stackGroupUids(i.uid);
                        return {
                            uid: i.uid,
                            defId: i.defId,
                            name: i.def.name,
                            width: st.w,
                            height: st.h,
                            x: i.offsetX,
                            y: i.offsetY,
                            image: itemImageName(i.def, itemImageIndex(i.def, { hasContents: i.contents.length > 0 })),
                            rotations: i.rotations,
                            stackCount: group.length,
                            stackLeaderUid: this.stackLeaderUid(i.uid),
                        };
                    }),
            };
        }
        return { items, slots, ground, unplaced: [...this.unplaced] };
    }
}
