import type { GameData, ItemDef } from './game-data';
import { capacityPx, type InventorySystem, type ItemInstance } from './inventory';
import { DM_RAND, dmRand, type LootRollTrace } from './rng';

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
    onRoll?: (draw: LootRollTrace) => void;
};

export type LootBatchResult = {
    dryStacks?: DryUnit[][]; // dry mode: one array per returned stack leader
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
    onRoll?: (draw: LootRollTrace) => void;
    seq: number;
};

function makeCtx(data: GameData, inv: InventorySystem, opts: LootGenOptions): InternalCtx {
    return {
        data,
        inv,
        roll: opts.roll ?? Math.random,
        onUnsupported: opts.onUnsupported ?? (() => {}),
        inPlayState: opts.inPlayState ?? true,
        unplacedInner: [],
        notedComponents: new Set(),
        notedCamp: { value: false },
        notedRecipeHint: { value: false },
        onRoll: opts.onRoll,
        seq: 0,
    };
}

function drawRoll(
    ctx: InternalCtx,
    site: string,
    meta: Partial<Pick<LootRollTrace, 'tableId' | 'groupIndex' | 'entryId' | 'depth' | 'detail'>> = {},
    kind: number = DM_RAND.FLAT,
): number {
    const raw = ctx.roll();
    const value = dmRand(kind, raw);
    ctx.onRoll?.({ seq: ctx.seq, site, kind, raw, value, ...meta });
    ctx.seq += 1;
    return value;
}

// Lightweight dry-run unit descriptor used by Recipe.Validate previews so no
// temporary ItemInstances pollute InventorySystem.items. Carries exact
// durability/identification/component descriptors after full Item setter rolls.
export type DryUnit = {
    def: ItemDef;
    id: string;
    durability: number;
    desc: string;
    identified: boolean;
    degrades: boolean;
    stackSize?: number; // units in this DryUnit's stack (default 1); components holds stack leaders
    hasContents?: boolean;
    components: DryUnit[]; // stack-leader components (mirrors m_vComponents)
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
    const { data } = ctx;
    const parts = rawId.split('.');
    const group = Number(parts[0]);
    let sub = Number(parts[1] ?? 0);
    if (group === 7) {
        if (sub === 0) sub = Math.floor(drawRoll(ctx, 'item.headline', { entryId: rawId }) * data.headlines.length) + 1;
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
        if (sub === 0) sub = Math.floor(drawRoll(ctx, 'item.recipeSubgroup', { entryId: rawId }) * data.nRecipesLoaded);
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

// Rebuild persisted dynamic item definitions (newspaper headlines 7.x and
// recipe hints 9.x) without consuming RNG. Save files store the resolved
// IDString, while the base XML only defines 7.0/9.0.
export function resolveSavedItemDef(data: GameData, defId: string): ItemDef | undefined {
    const existing = data.items.get(defId);
    if (existing) return existing;
    const match = /^(7|9)\.(\d+)$/.exec(defId);
    if (!match) return undefined;
    const group = Number(match[1]);
    const sub = Number(match[2]);
    if (group === 7) {
        const base = data.items.get('7.0');
        if (!base || sub < 1 || sub > data.headlines.length) return undefined;
        const cloned: ItemDef = {
            ...base,
            id: defId,
            sub,
            desc: base.desc + '\n\n' + data.headlines[sub - 1],
            ignoreSubGroupWhenStacking: true,
        };
        data.items.set(defId, cloned);
        return cloned;
    }
    if (!data.recipeHintIds.has(sub)) return undefined;
    const base = data.items.get('9.0');
    if (!base) return undefined;
    const cloned: ItemDef = {
        ...base,
        id: defId,
        sub,
        ignoreSubGroupWhenStacking: true,
    };
    data.items.set(defId, cloned);
    return cloned;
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
): { uid?: number; def: ItemDef | null; dry?: DryUnit } {
    const { data, inv } = ctx;
    const def = resolveSpawnDef(ctx, rawId);
    if (!def) return { def: null };

    // m_vComponents = GetTreasure(m_nComponentID).GenerateTreasure() (default flags).
    // Materialized as real component children on the instance when materialize=true
    // (enables reverse dismantling, component transfer and component UseDegrade).
    const compRes = runTreasure(ctx, def.componentId, { param1: false, param2: false, param3: false, materialize: opts.materialize }, depth + 1, `item.component:${def.id}`);

    // Setter contents generation: only when m_bContents (param4 = !m_bSuppress)
    // and FlxG.state is PlayState; inner GenerateTreasure uses default flags.
    const generateContents = !opts.suppressContents && ctx.inPlayState;
    let parentUid: number | undefined;
    let dryHasContents = false;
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
            const inner = runTreasure(ctx, def.treasureId, { param1: false, param2: false, param3: false, materialize: true }, depth + 1, `item.contents:${def.id}`);
            const placement = inv.placeManyAuto(parentUid, inner.allTopUids, { allowSub: false });
            for (const leftover of placement.unplaced) {
                inv.markUnplaced(leftover);
                ctx.unplacedInner.push(leftover);
            }
        }
        // Attach materialized component units (all units of top-level stacks,
        // never placed inside capacity boxes).
        for (const stack of compRes.stacks ?? []) {
            for (const cuid of stack) {
                inv.attachComponent(parentUid, cuid);
            }
        }
    } else if (generateContents) {
        const innerDry = runTreasure(ctx, def.treasureId, { param1: false, param2: false, param3: false, materialize: false }, depth + 1, `item.contents:${def.id}`);
        dryHasContents = (innerDry.dryStacks ?? []).length > 0;
    }

    // DataHandler.GetCamp -> ItemCamp.Randomize(): clones m_objCond and scales
    // each of its 5 modifiers by 0.5 * (1 + Math.random()). Contents and components
    // were already generated inside ItemInstance.set ItemDefinition above.
    if (def.group === 12) {
        const r = [0, 1, 2, 3, 4].map((index) =>
            drawRoll(ctx, 'camp.modifier', { entryId: def.id, detail: `modifier-${index}` }));
        if (opts.materialize && parentUid != null) {
            const inst = inv.items.get(parentUid);
            if (inst) {
                const base = def.campBaseMods ?? [0, 0, 0, 0, 0];
                inv.initCampData(inst, base.map((m, i) => 0.5 * m * (1 + r[i])));
            }
        }
    }

    // ItemRecipeHint constructor (ItemRecipeHint.as:22-48): up to 10 rolls for 9.0,
    // resolves m_objRecipe, appends name + RecipeText to strDesc without altering
    // recipe's persistent m_bKnown flag. Carried-slot auto-learn is handled by
    // EncounterEngine on inventory changes via hintRecipeId.
    let hintRecipeId: number | undefined;
    let hintRecipeText: string | undefined;
    if (def.group === 9) {
        let loc4 = def.sub;
        let found: unknown = recipeExists(ctx, loc4) ? true : undefined;
        let tries = 10;
        while (!found && tries > 0) {
            const r = drawRoll(ctx, 'item.recipeHint', { entryId: def.id, detail: `try-${tries}` });
            if (loc4 === 0) loc4 = Math.floor(r * data.nRecipesLoaded);
            if (loc4 === 0) loc4++;
            found = recipeExists(ctx, loc4) ? true : undefined;
            tries--;
        }
        hintRecipeId = loc4;
        const rdef = data.recipes.get(loc4);
        if (rdef) {
            const lines: string[] = [];
            for (const [ingId, cnt] of rdef.tools) lines.push(`${cnt}x ${data.ingredients.get(ingId)?.name ?? ''}`);
            for (const [ingId, cnt] of rdef.consumed) lines.push(`${cnt}x ${data.ingredients.get(ingId)?.name ?? ''}`);
            hintRecipeText = '\n\n' + rdef.name + '\n\n' + lines.join('\n');
        } else {
            hintRecipeText = '\n\nMissing Recipe\n\n';
        }
    }

    // TreasureGroup wear randomization happens after GetItem returns.
    let durability = def.durability;
    const isWorn = opts.wear && def.degrades;
    if (isWorn) {
        durability = drawRoll(ctx, 'item.durability', { entryId: def.id, detail: 'wear' }) * def.durability;
        if (Number.isNaN(durability)) durability = 1;
    }

    if (opts.materialize && parentUid != null) {
        const inst = inv.items.get(parentUid)!;
        inst.durability = durability;
        if (opts.identifyGroup || opts.identifyFlag) setIdentifiedDeep(inv, parentUid, true);
        if (hintRecipeId !== undefined) inst.hintRecipeId = hintRecipeId;
        if (hintRecipeText) inst.desc += hintRecipeText;
        return { uid: parentUid, def };
    }
    const identified = opts.identifyGroup || opts.identifyFlag || def.descAlt === '';
    const dryDesc = (identified && def.descAlt !== '' ? def.descAlt : def.desc) + (hintRecipeText ?? '');
    const compLeaders = (compRes.dryStacks ?? []).map((st) => st[0]).filter((u): u is DryUnit => !!u);
    const dry: DryUnit = { def, id: def.id, durability, desc: dryDesc, identified, degrades: def.degrades, stackSize: 1, hasContents: dryHasContents, components: compLeaders };
    return { def, dry };
}

type RunFlags = { param1: boolean; param2: boolean; param3: boolean; materialize: boolean };

// TreasureGroup.GenerateTreasure(param1, param2, param3).
function runTreasure(ctx: InternalCtx, tableId: number | string, flags: RunFlags, depth: number, origin = 'treasure'): LootBatchResult {
    const empty: LootBatchResult = { roots: [], stacks: [], allTopUids: [], allTopIds: [], topStackSizes: [], dryStacks: [], wornUids: [], rootSet: new Set() };
    if (depth > 16) {
        if (flags.materialize) ctx.onUnsupported(`宝物表嵌套深度超过 16，已中止表 ${tableId} 的递归`);
        return empty;
    }
    const groupData = treasureGroup(ctx.data, tableId);
    if (!groupData) return empty;

    type Stack = number[]; // unit uids (leader first)
    const batches: Stack[] = [];
    const dryBatches: Stack[] = [];
    const dryStacks: DryUnit[][] = [];
    const wornUids: number[] = [];

    for (let groupIndex = 0; groupIndex < groupData.groups.length; groupIndex++) {
        const group = groupData.groups[groupIndex];
        const ticket = drawRoll(ctx, 'treasure.ticket', { tableId: String(tableId), groupIndex, depth, detail: origin });
        let cumulative = 0;
        for (const entry of group) {
            cumulative += flags.param2 && group.length === 1 ? DM_REWARD_MULT * entry.chance : entry.chance;
            if (ticket >= cumulative) continue;
            const amount = entry.amountMin + Math.round(drawRoll(ctx, 'treasure.amount', {
                tableId: String(tableId), groupIndex, depth, entryId: entry.id, detail: origin,
            }) * (entry.amountMax - entry.amountMin));
            let lastBatch: Stack | null = null;
            for (let i = 0; i < amount; i++) {
                if (!entry.id.includes('.')) {
                    const nested = runTreasure(
                        ctx,
                        Number(entry.id),
                        { param1: flags.param1, param2: flags.param2, param3: flags.param3 || groupData.bIdentify, materialize: flags.materialize },
                        depth + 1,
                        'treasure.nested',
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
                        for (const nst of nested.dryStacks ?? []) {
                            dryStacks.push(nst);
                            dryBatches.push(nst.map((u) => u.id) as unknown as Stack);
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
                    let curDry: DryUnit[] | undefined;
                    if (!lastBatch || lastBatch.length >= maxStack) {
                        lastBatch = [];
                        dryBatches.push(lastBatch);
                        curDry = [];
                        dryStacks.push(curDry);
                    } else {
                        curDry = dryStacks[dryStacks.length - 1];
                    }
                    (lastBatch as unknown as string[]).push(unit.def.id);
                    if (unit.dry) curDry!.push(unit.dry);
                    for (const u of curDry!) u.stackSize = curDry!.length;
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
    return { roots, stacks, allTopUids, allTopIds, topStackSizes, dryStacks, wornUids, rootSet: new Set(roots) };
}

// DataHandler.GetItem equivalent with full ItemInstance setter (materializes
// m_vComponents and nTreasureID contents in PlayState with exact RNG).
export function spawnFullItem(
    data: GameData,
    inv: InventorySystem,
    defId: string,
    opts: LootGenOptions = {},
): { uid?: number; def: ItemDef | null } {
    const ctx = makeCtx(data, inv, opts);
    return createUnit(ctx, defId, { suppressContents: false, wear: false, identifyGroup: false, identifyFlag: false, materialize: true }, 0);
}

// Public entry: GenerateTreasure for a treasure table id. Leftover inner
// contents that could not fit their own container are reported once (never lost).
export function generateTreasureLoot(data: GameData, inv: InventorySystem, tableId: number | string, opts: LootGenOptions = {}): LootBatchResult {
    const ctx = makeCtx(data, inv, opts);
    const onUnsupported = ctx.onUnsupported;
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
    const ctx = makeCtx(data, inv, { ...opts, onUnsupported: () => {} });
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

    // Also detach/rehome components (m_vComponents) so consumeInstance never
    // leaves orphaned component children when a component-bearing item breaks.
    for (const compUid of [...item.components]) {
        const comp = inv.items.get(compUid);
        if (!comp) continue;
        if (comp.contents.length > 0) {
            for (const subUid of [...comp.contents]) {
                const r = inv.moveToContainer(subUid, ground.uid, { auto: true });
                if (!r.ok) inv.markUnplaced(subUid);
            }
        }
        inv.detachComponent(compUid);
        if (!inv.placeManyAuto(ground.uid, [compUid], { allowSub: true }).placed.includes(compUid)) {
            inv.markUnplaced(compUid);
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
    const ctx = makeCtx(data, inv, opts);
    return runTreasure(ctx, tableId, { param1: opts.param1 ?? false, param2: opts.param2 ?? false, param3: opts.param3 ?? false, materialize: false }, 0).allTopIds;
}

// Dry GenerateTreasure for previews/validation: consumes the exact same RNG
// sequence as generateTreasureLoot without creating InventorySystem instances.
export function generateTreasureDry(
    data: GameData,
    inv: InventorySystem,
    tableId: number | string,
    opts: LootGenOptions = {},
): { stacks: DryUnit[][]; leaders: DryUnit[]; allTopIds: string[] } {
    const ctx = makeCtx(data, inv, opts);
    const res = runTreasure(ctx, tableId, { param1: opts.param1 ?? false, param2: opts.param2 ?? false, param3: opts.param3 ?? false, materialize: false }, 0);
    const stacks = res.dryStacks ?? [];
    return { stacks, leaders: stacks.map((s) => s[0]).filter((u): u is DryUnit => !!u), allTopIds: stacks.flat().map((u) => u.id) };
}

// ItemInstance.Clone() RNG side effect: Clone calls DataHandler.GetItem(def.id)
// (which rolls m_vComponents and nTreasureID contents in PlayState) before
// overwriting properties, m_vComponents and m_vStack from clones. Used to keep
// exact RNG sequence when original Validate clones a component for output.
export function consumeItemCloneRolls(data: GameData, inv: InventorySystem, def: ItemDef, roll: () => number): void {
    generateTreasureDry(data, inv, def.componentId, { roll });
    generateTreasureDry(data, inv, def.treasureId, { roll });
}
