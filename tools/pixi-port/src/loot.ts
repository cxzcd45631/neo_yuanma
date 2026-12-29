import type { GameData, ItemDef } from './game-data';
import { capacityPx, type InventorySystem, type ItemInstance } from './inventory';

// DM.m_fRewardMult (src/DM.as:92)
export const DM_REWARD_MULT = 1.5;
// DM.m_fRewardThreshold / penalty step (src/DM.as:91, Encounter.as:550,566)
export const DM_REWARD_THRESHOLD_MS = 4 * 60 * 1000;
export const DM_REWARD_PENALTY_MS = 0.5 * 60 * 1000;

export type LootGenOptions = {
    roll?: () => number;
    param1?: boolean; // GenerateTreasure param1: randomize durability of m_bDegrades items
    param2?: boolean; // GenerateTreasure param2: reward mult on single-alternative groups
    param3?: boolean; // GenerateTreasure param3: force identify
    inPlayState?: boolean; // FlxG.state is PlayState in ItemInstance setter
    onUnsupported?: (message: string) => void;
};

export type LootBatchResult = {
    // Top-level stack leaders, mirroring GenerateTreasure's Vector.<ItemInstance> (_loc4_).
    roots: number[];
    // Each inner array is one stack's unit uids (leader first).
    stacks: number[][];
    // All unit uids belonging to remaining top-level stacks (leader first per stack).
    allTopUids: number[];
    allTopIds: string[];
    topStackSizes: number[];
    wornUids: number[];
    rootSet: Set<number>;
};

type InternalCtx = {
    data: GameData;
    inv: InventorySystem;
    roll: () => number;
    onUnsupported: (message: string) => void;
    inPlayState: boolean;
    unplacedInner: number[];
    notedComponents: Set<number>;
    notedCamp: { value: boolean };
    notedRecipeHint: { value: boolean };
};

// DataHandler.GetTreasure: out-of-range ids fall back to index (3 - 1), i.e. table 3.
function treasureGroup(data: GameData, id: number | string) {
    const key = String(id);
    return data.treasures.get(key) ?? data.treasures.get('3');
}

function setIdentifiedDeep(inv: InventorySystem, uid: number, value: boolean): void {
    const inst = inv.items.get(uid);
    if (!inst) return;
    if (inst.identified === value) {
        // ItemInstance setter early-returns when m_bIdentified == value.
        for (const childUid of inst.contents) setIdentifiedDeep(inv, childUid, value);
        return;
    }
    if (value) {
        if (inst.def.descAlt !== '') inst.desc = inst.def.descAlt;
        inst.identified = true;
    } else {
        inst.desc = inst.def.desc;
        inst.identified = false;
    }
    for (const childUid of inst.contents) setIdentifiedDeep(inv, childUid, value);
}

// DataHandler.GetItemDef: handles 7.0 random headlines and 9.0 random recipe
// hint substitution (missing hint -> 86.10). Returns the resolved ItemDef whose
// id is the instance's IDString. Dynamic defs are memoized into data.items.
export function resolveSpawnDef(ctx: InternalCtx, rawId: string): ItemDef | null {
    const { data, roll } = ctx;
    const parts = rawId.split('.');
    const group = Number(parts[0]);
    let sub = Number(parts[1] ?? 0);
    if (group === 7) {
        if (sub === 0) sub = Math.floor(roll() * data.headlines.length) + 1;
        const key = `7.${sub}`;
        const cached = data.items.get(key);
        if (cached && key !== '7.0') return cached;
        const base = data.items.get('7.0');
        if (!base || sub < 1 || sub > data.headlines.length) {
            ctx.onUnsupported(`报纸物品 ${rawId} 无法取得有效头条 (sub=${sub})`);
            return null;
        }
        const cloned: ItemDef = {
            ...base,
            id: key,
            sub,
            desc: base.desc + '\n\n' + data.headlines[sub - 1],
            ignoreSubGroupWhenStacking: true,
        };
        data.items.set(key, cloned);
        return cloned;
    }
    if (group === 9) {
        if (sub === 0) sub = Math.floor(roll() * data.nRecipesLoaded);
        if (!data.recipeHintIds.has(sub)) {
            return data.items.get('86.10') ?? null;
        }
        const key = `9.${sub}`;
        const cached = data.items.get(key);
        if (cached && key !== '9.0') return cached;
        const base = data.items.get('9.0');
        if (!base) return null;
        const cloned: ItemDef = {
            ...base,
            id: key,
            sub,
            ignoreSubGroupWhenStacking: true,
        };
        data.items.set(key, cloned);
        return cloned;
    }
    return data.items.get(rawId) ?? null;
}

function recipeExists(ctx: InternalCtx, nID: number): boolean {
    return ctx.data.recipeIds.has(nID);
}

// ItemInstance.ItemDefinition setter + DataHandler.GetItem subclass behaviors.
// Creates one independent unit (contents recursively materialized into its cap
// box when materialize=true; otherwise only rolls are consumed in exact order).
function createUnit(
    ctx: InternalCtx,
    rawId: string,
    opts: { suppressContents: boolean; wear: boolean; identifyGroup: boolean; identifyFlag: boolean; materialize: boolean },
    depth: number,
): { uid?: number; def: ItemDef | null } {
    const { data, inv, roll } = ctx;
    const def = resolveSpawnDef(ctx, rawId);
    if (!def) return { def: null };

    // m_vComponents = GetTreasure(m_nComponentID).GenerateTreasure() (always run,
    // default flags; components themselves are not modeled as m_vComponents).
    runTreasure(ctx, def.componentId, { param1: false, param2: false, param3: false, materialize: false }, depth + 1);
    if (opts.materialize && def.componentId > 3 && !ctx.notedComponents.has(def.componentId)) {
        ctx.notedComponents.add(def.componentId);
        ctx.onUnsupported(`物品组件(m_vComponents，宝物表 ${def.componentId}) 未作为独立部件建模；已按原版消耗相同随机序列`);
    }

    // Setter contents generation: only when m_bContents (param4 = !m_bSuppress)
    // and FlxG.state is PlayState; inner GenerateTreasure uses default flags.
    const generateContents = !opts.suppressContents && ctx.inPlayState;
    let parentUid: number | undefined;
    if (opts.materialize) {
        const created = inv.createInstance(def.id, 1);
        const inst = created[0];
        if (!inst) return { def: null };
        parentUid = inst.uid;
        // Ensure custom dynamic def reference matches resolved ItemDef.
        inst.def = def;
        inst.defId = def.id;
        inst.durability = def.durability;
        inst.desc = def.desc;
        inst.identified = def.descAlt === '';

        if (generateContents) {
            const inner = runTreasure(ctx, def.treasureId, { param1: false, param2: false, param3: false, materialize: true }, depth + 1);
            const placement = inv.placeManyAuto(parentUid, inner.allTopUids, { allowSub: false });
            for (const leftover of placement.unplaced) {
                inv.markUnplaced(leftover);
                ctx.unplacedInner.push(leftover);
            }
        }
    } else if (generateContents) {
        runTreasure(ctx, def.treasureId, { param1: false, param2: false, param3: false, materialize: false }, depth + 1);
    }

    // GetCamp -> ItemCamp.Randomize(): loops m_aModifiers.length (5) modifiers.
    if (def.group === 12) {
        for (let i = 0; i < 5; i++) roll();
        if (opts.materialize && !ctx.notedCamp.value) {
            ctx.notedCamp.value = true;
            ctx.onUnsupported('露营地物品(12.x, ItemCamp)已生成实例，但营地属性/条件槽/营地栏未移植');
        }
    }

    // DataHandler.GetItem for group 9 constructs ItemRecipeHint after super():
    // loop up to 10 times drawing Math.random() until recipe found.
    if (def.group === 9) {
        let loc4 = def.sub;
        let found: unknown = recipeExists(ctx, loc4) ? true : undefined;
        let tries = 10;
        while (!found && tries > 0) {
            const r = roll();
            if (loc4 === 0) loc4 = Math.floor(r * data.nRecipesLoaded);
            if (loc4 === 0) loc4++;
            found = recipeExists(ctx, loc4) ? true : undefined;
            tries--;
        }
        if (opts.materialize && !ctx.notedRecipeHint.value) {
            ctx.notedRecipeHint.value = true;
            ctx.onUnsupported('配方提示物品(9.x, ItemRecipeHint)的 RecipeText 正文与携带自动学习未完整实现（不伪造配方正文）');
        }
    }

    // TreasureGroup wear randomization happens after GetItem returns.
    let durability = def.durability;
    const isWorn = opts.wear && def.degrades;
    if (isWorn) {
        durability = roll() * def.durability;
        if (Number.isNaN(durability)) durability = 1;
    }

    if (opts.materialize && parentUid != null) {
        const inst = inv.items.get(parentUid)!;
        inst.durability = durability;
        if (opts.identifyGroup || opts.identifyFlag) setIdentifiedDeep(inv, parentUid, true);
        return { uid: parentUid, def };
    }
    return { def };
}

type RunFlags = { param1: boolean; param2: boolean; param3: boolean; materialize: boolean };

// TreasureGroup.GenerateTreasure(param1, param2, param3).
function runTreasure(ctx: InternalCtx, tableId: number | string, flags: RunFlags, depth: number): LootBatchResult {
    const empty: LootBatchResult = { roots: [], stacks: [], allTopUids: [], allTopIds: [], topStackSizes: [], wornUids: [], rootSet: new Set() };
    if (depth > 16) {
        if (flags.materialize) ctx.onUnsupported(`宝物表嵌套深度超过 16，已中止表 ${tableId} 的递归`);
        return empty;
    }
    const groupData = treasureGroup(ctx.data, tableId);
    if (!groupData) return empty;

    type Stack = number[]; // unit uids (leader first); in dry mode dummy uid 0 entries
    const batches: Stack[] = [];
    const dryBatches: Stack[] = [];
    const wornUids: number[] = [];

    for (const group of groupData.groups) {
        const ticket = ctx.roll();
        let cumulative = 0;
        for (const entry of group) {
            cumulative += flags.param2 && group.length === 1 ? DM_REWARD_MULT * entry.chance : entry.chance;
            if (ticket >= cumulative) continue;
            const amount = entry.amountMin + Math.round(ctx.roll() * (entry.amountMax - entry.amountMin));
            let lastBatch: Stack | null = null;
            for (let i = 0; i < amount; i++) {
                if (!entry.id.includes('.')) {
                    const nested = runTreasure(
                        ctx,
                        Number(entry.id),
                        { param1: flags.param1, param2: flags.param2, param3: flags.param3 || groupData.bIdentify, materialize: flags.materialize },
                        depth + 1,
                    );
                    // Nested GenerateTreasure returns stack leaders (each may hold m_vStack);
                    // concat directly to _loc4_ (outer stack list), preserving nested stacks.
                    if (flags.materialize) {
                        for (const nestedStack of nested.stacks) {
                            batches.push(nestedStack);
                            lastBatch = null;
                        }
                    } else {
                        // Mirror nested stack groupings in dry mode via allTopIds chunks.
                        // Nested stacks have per-stack lengths in nested.stacks only for materialize;
                        // for dry recursion use nested.allTopIds with nested top stack count unknown -> treat ids grouped by nested stack sizes.
                        const sizes = nested.topStackSizes;
                        let offset = 0;
                        for (const sz of sizes) {
                            dryBatches.push(nested.allTopIds.slice(offset, offset + sz) as unknown as Stack);
                            offset += sz;
                        }
                        lastBatch = null;
                    }
                    // Source: nested branch concatenates into _loc4_ and never sets _loc9_, so a later
                    // direct item in the same comma group starts its own new stack via lastBatch = null.
                    continue;
                }
                const unit = createUnit(
                    ctx,
                    entry.id,
                    {
                        suppressContents: groupData.bSuppress,
                        wear: flags.param1,
                        identifyGroup: groupData.bIdentify,
                        identifyFlag: flags.param3 || false,
                        materialize: flags.materialize,
                    },
                    depth + 1,
                );
                if (!unit.def) continue;
                if (flags.materialize && unit.uid != null && flags.param1 && unit.def.degrades) wornUids.push(unit.uid);
                if (!flags.materialize) {
                    const maxStack = unit.def.stackLimit;
                    if (!lastBatch || lastBatch.length >= maxStack) {
                        lastBatch = [];
                        dryBatches.push(lastBatch);
                    }
                    (lastBatch as unknown as string[]).push(unit.def.id);
                    continue;
                }
                const uid = unit.uid!;
                if (lastBatch && lastBatch.length < unit.def.stackLimit) {
                    lastBatch.push(uid);
                } else {
                    lastBatch = [uid];
                    batches.push(lastBatch);
                }
            }
            break; // only one '|' alternative per group triggers
        }
    }

    // bNested packing: tries placing later stacks into earlier compatible containers.
    const remainingBatches = batches.map((b) => [...b]);
    if (groupData.bNested && flags.materialize) {
        let i = remainingBatches.length - 1;
        while (i > 0) {
            let j = i - 1;
            while (j >= 0) {
                const targetStack = remainingBatches[j];
                const curStack = remainingBatches[i];
                if (!targetStack || !curStack || targetStack.length === 0 || curStack.length === 0) break;
                const containerUid = targetStack[0];
                if (!capacityPx(ctx.inv.items.get(containerUid)?.def ?? ({} as ItemDef))) {
                    j--;
                    continue;
                }
                const placedRes = ctx.inv.placeManyAuto(containerUid, curStack, { allowSub: false });
                const placedSet = new Set(placedRes.placed);
                remainingBatches[i] = curStack.filter((u) => !placedSet.has(u));
                if (remainingBatches[i].length === 0) {
                    remainingBatches.splice(i, 1);
                    break;
                }
                j--;
            }
            i--;
        }
    }

    const stacks = flags.materialize ? remainingBatches : [];
    const roots = stacks.map((s) => s[0]).filter((u): u is number => u !== undefined);
    const allTopUids = stacks.flat();
    const topStackSizes = (flags.materialize ? remainingBatches : dryBatches).map((b) => b.length);
    const allTopIds = flags.materialize ? stacks.map((s) => ctx.inv.items.get(s[0])?.defId ?? '') : (dryBatches as unknown as string[][]).flat();
    return { roots, stacks, allTopUids, allTopIds, topStackSizes, wornUids, rootSet: new Set(roots) };
}

// Public entry: GenerateTreasure for a treasure table id. Leftover inner
// contents that could not fit their own container are reported once (never lost).
export function generateTreasureLoot(data: GameData, inv: InventorySystem, tableId: number | string, opts: LootGenOptions = {}): LootBatchResult {
    const onUnsupported = opts.onUnsupported ?? (() => {});
    const ctx: InternalCtx = {
        data,
        inv,
        roll: opts.roll ?? Math.random,
        onUnsupported,
        inPlayState: opts.inPlayState ?? true,
        unplacedInner: [],
        notedComponents: new Set(),
        notedCamp: { value: false },
        notedRecipeHint: { value: false },
    };
    const result = runTreasure(
        ctx,
        tableId,
        { param1: opts.param1 ?? false, param2: opts.param2 ?? false, param3: opts.param3 ?? false, materialize: true },
        0,
    );
    if (ctx.unplacedInner.length > 0) {
        onUnsupported(`生成物品内容物超出容器容量，${ctx.unplacedInner.length} 件内容物已保留到未放置列表(uid=${ctx.unplacedInner.slice(0, 8).join(',')}...)未丢失`);
    }
    return result;
}

// Dry-run GenerateTreasure: consumes the exact Math.random() sequence without
// creating instances (used to verify RNG behavior and for component rolls).
export function consumeTreasureRolls(data: GameData, inv: InventorySystem, tableId: number | string, opts: LootGenOptions = {}): void {
    const ctx: InternalCtx = {
        data,
        inv,
        roll: opts.roll ?? Math.random,
        onUnsupported: () => {},
        inPlayState: opts.inPlayState ?? true,
        unplacedInner: [],
        notedComponents: new Set(),
        notedCamp: { value: false },
        notedRecipeHint: { value: false },
    };
    runTreasure(ctx, tableId, { param1: opts.param1 ?? false, param2: opts.param2 ?? false, param3: opts.param3 ?? false, materialize: false }, 0);
}

// ItemInstance.GetItems recursive descendant instances for a container uid.
export function descendantUids(inv: InventorySystem, rootUid: number): number[] {
    const out: number[] = [];
    const visit = (uid: number) => {
        const inst = inv.items.get(uid);
        if (!inst) return;
        for (const childUid of inst.contents) {
            const child = inv.items.get(childUid);
            if (!child) continue;
            out.push(child.uid);
            visit(child.uid);
        }
    };
    visit(rootUid);
    return out;
}

// Charge supply for ItemInstance.GetCharges / IsCharged: maps charge itemId to
// available count (units) and durability sum (for bDegrade profiles). If an id
// equals the item's own IDString, GetCharges returns [this] instead.
export function chargeSupplyForInstance(inv: InventorySystem, rootUid: number): Map<string, { count: number; durability: number }> {
    const map = new Map<string, { count: number; durability: number }>();
    const root = inv.items.get(rootUid);
    if (!root) return map;
    const add = (inst: ItemInstance) => {
        const cur = map.get(inst.defId) ?? { count: 0, durability: 0 };
        cur.count += 1;
        cur.durability += Number.isFinite(inst.durability) ? inst.durability : 1;
        map.set(inst.defId, cur);
    };
    for (const childUid of descendantUids(inv, rootUid)) {
        const child = inv.items.get(childUid);
        if (child) add(child);
    }
    add(root);
    return map;
}

// ItemInstance.IsCharged(uses, hours, hexes): GetQuantity(..., equipped=true).
export function isChargedProfiles(data: GameData, chargeProfileIds: number[], supply: Map<string, { count: number; durability: number }>, uses: number, hours: number, hexes: number): boolean {
    for (const id of chargeProfileIds) {
        const cp = data.chargeProfiles.get(id);
        if (!cp) continue;
        let remaining = cp.perUse * uses + cp.perHour * hours + cp.perHourEquipped * hours + cp.perHex * hexes;
        if (remaining === 0) continue;
        const entry = supply.get(cp.itemId);
        if (entry) {
            if (cp.degrade) remaining -= entry.durability;
            else remaining -= entry.count;
        }
        if (remaining > 0) return false;
    }
    return true;
}

// ItemInstance.Discharge for non-degrade profiles (removes charge units from
// contents). Degrade charge profiles are explicitly reported and skipped safely.
export function dischargeInstance(data: GameData, inv: InventorySystem, rootUid: number, uses: number, hours: number, hexes: number, equipped = true, onUnsupported: (m: string) => void = () => {}): void {
    const item = inv.items.get(rootUid);
    if (!item) return;
    for (const id of item.def.chargeProfileIds) {
        const cp = data.chargeProfiles.get(id);
        if (!cp) continue;
        const q = cp.perUse * uses + cp.perHour * hours + (equipped ? cp.perHourEquipped : 0) * hours + cp.perHex * hexes;
        if (q <= 0) continue;
        if (cp.degrade) {
            onUnsupported(`充能配置 ${cp.id}(${cp.itemId}) bDegrade=1 的放电替换未实现，已跳过该配置的电量扣除`);
            continue;
        }
        const targets = cp.itemId === item.defId ? [item.uid] : descendantUids(inv, rootUid).filter((u) => inv.items.get(u)?.defId === cp.itemId);
        for (let i = 0; i < q && i < targets.length; i++) {
            const ok = inv.consumeInstance(targets[i]);
            if (!ok) onUnsupported(`放电移除充能物品 ${cp.itemId}(uid=${targets[i]}) 被拒绝（含内容物或未找到），未移除其他物品`);
        }
    }
}

// ItemInstance.ReplaceDegradedItem(param1=1, prop82): moves existing contents out
// safely (never deleted with broken item), consumes empty broken instance, and
// places replacement treasure (vDegradeTreasureIDs[param1]). Atomic refusal when
// child contents cannot be rehomed first.
export function replaceDegradedInstance(
    data: GameData,
    inv: InventorySystem,
    rootUid: number,
    degradeIndex: number,
    hexKey: string,
    rng: () => number,
    onUnsupported: (m: string) => void,
): { ok: boolean; reason?: string; replacementUids: number[] } {
    const item = inv.items.get(rootUid);
    if (!item) return { ok: false, reason: 'missing', replacementUids: [] };
    const ground = inv.groundContainer(hexKey, true);
    if (!ground) return { ok: false, reason: 'no-ground', replacementUids: [] };

    // 1. Rehome contents to ground first so removing the broken item cannot orphan children.
    for (const childUid of [...item.contents]) {
        const res = inv.moveToContainer(childUid, ground.uid, { auto: true });
        if (!res.ok) {
            onUnsupported(`损坏物品 ${item.defId}(uid=${rootUid}) 的内容物无法安全移至地面，保留损坏物品不删除`);
            return { ok: false, reason: 'contents-blocked', replacementUids: [] };
        }
    }

    const oldParentUid = item.parentUid;
    const oldSlot = item.slotIndex;
    const brokenName = item.def.name;
    const wasEquipped = item.equipped && oldSlot != null;
    const degradeTable = item.def.degradeTreasureIds[degradeIndex] ?? 0;
    const loot = generateTreasureLoot(data, inv, degradeTable, { roll: rng, onUnsupported });

    if (!inv.consumeInstance(rootUid)) {
        inv.discardGenerated(loot.allTopUids);
        onUnsupported(`损坏物品 ${brokenName} 消耗被拒绝，已丢弃未放置的替换物且不删除原物品`);
        return { ok: false, reason: 'consume-refused', replacementUids: [] };
    }

    const replacementUids: number[] = [];
    let remaining = [...loot.allTopUids];
    const tryContainer = (cid: number) => {
        if (remaining.length === 0) return;
        const res = inv.placeManyAuto(cid, remaining, { allowSub: true });
        const placedSet = new Set(res.placed);
        remaining = remaining.filter((u) => !placedSet.has(u));
    };
    if (oldParentUid != null) tryContainer(oldParentUid);
    tryContainer(ground.uid);
    for (const u of remaining) {
        inv.markUnplaced(u);
        onUnsupported(`损坏替换物 ${u} 无处放置，已保留到未放置列表`);
    }
    replacementUids.push(...loot.allTopUids.filter((u) => inv.items.has(u)));
    if (wasEquipped) {
        void brokenName;
    }
    return { ok: true, replacementUids };
}

// GUIInventory.UpdateEncounterItems loop over m_dictUsedItems for one item.
export function applyToolWearAndDischarge(
    data: GameData,
    inv: InventorySystem,
    rootUid: number,
    charge: { uses: number; hours: number; hexes: number },
    hexKey: string,
    ownerName: string,
    rng: () => number,
    onUnsupported: (m: string) => void,
    onMessage: (text: string, color?: number) => void,
): void {
    const inst = inv.items.get(rootUid);
    if (!inst) return;
    const wasSocketed = inst.slotIndex != null;
    // Original temporarily sets m_bEquipped = true before Discharge/UseDegrade/EquipDegrade.
    dischargeInstance(data, inv, rootUid, charge.uses, charge.hours, charge.hexes, true, onUnsupported);
    const afterDischarge = inv.items.get(rootUid);
    if (!afterDischarge) return;
    if (charge.uses > 0) {
        afterDischarge.durability -= afterDischarge.def.degradePerUse;
        if (!Number.isFinite(afterDischarge.durability)) afterDischarge.durability = 1;
        if (afterDischarge.durability < 0) afterDischarge.durability = 0;
    }
    afterDischarge.durability -= afterDischarge.def.degradePerEquipHour * charge.hours;
    if (!Number.isFinite(afterDischarge.durability)) afterDischarge.durability = 1;
    if (afterDischarge.durability < 0) afterDischarge.durability = 0;
    if (afterDischarge.durability <= 0) {
        if (wasSocketed) onMessage(`${ownerName}的 ${afterDischarge.def.name} 损坏了。`, 0xff5d37);
        replaceDegradedInstance(data, inv, rootUid, 1, hexKey, rng, onUnsupported);
    }
}

export function rollTreasureIds(data: GameData, inv: InventorySystem, tableId: number | string, opts: LootGenOptions = {}): string[] {
    const ctx: InternalCtx = {
        data,
        inv,
        roll: opts.roll ?? Math.random,
        onUnsupported: opts.onUnsupported ?? (() => {}),
        inPlayState: opts.inPlayState ?? true,
        unplacedInner: [],
        notedComponents: new Set(),
        notedCamp: { value: false },
        notedRecipeHint: { value: false },
    };
    return runTreasure(ctx, tableId, { param1: opts.param1 ?? false, param2: opts.param2 ?? false, param3: opts.param3 ?? false, materialize: false }, 0).allTopIds;
}
