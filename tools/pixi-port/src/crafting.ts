import type { GameData, ItemDef, RecipeDef } from './game-data';
import { CAPACITY_PIXEL, capacityPx, itemSize, type InventorySystem, type ItemInstance } from './inventory';
import {
    chargeSupplyForInstance,
    consumeItemCloneRolls,
    dischargeInstance,
    generateTreasureDry,
    generateTreasureLoot,
    isChargedProfiles,
} from './loot';

export const REVERSE_FALSE = 0;
export const REVERSE_TRUE = 1;
export const REVERSE_TOOLS = 2;

// GUIInventory crafting slot numbers and page capacities (items 93.6 / 93.7 / 93.8).
export const CRAFT_INGREDIENTS_SLOT = 205;
export const CRAFT_YIELD_SLOT = 206;
export const CRAFT_AVAIL_SLOT = 210;
export const CRAFT_YIELD_PAGES = 10;
export const CRAFT_AVAIL_PAGES = 10;
export const QUICK_RECIPES_PER_PAGE = 21; // GUIInventory.QuickRecipe.size.y

export type CraftCandidate = {
    key: string; // unique identity (mirrors AS3 ItemInstance reference identity)
    uid?: number; // real ItemInstance uid (m_objProxy backing item)
    skillId?: string; // skill item defId ('91.x') when sourced from grpSkillSlot
    virtualId?: string; // virtual source item id ('25.5' sunlight)
    def: ItemDef; // ItemDefinition of the candidate/proxy
    durability: number; // proxy fDurability (copied by Clone(false) at pool build)
    identified: boolean; // proxy m_bIdentified (copied by Clone(false))
    inIngredients: boolean; // Slot.nSlotIndex == 205
    socketedProxy: boolean; // m_objProxy.bSocketed
};

export type ValidateResultItem = {
    defId: string;
    def: ItemDef;
    durability: number;
    count: number; // stack unit count represented by this leader (1 for single items)
    kind: 'yield' | 'tool-preview' | 'degraded';
    hasContents: boolean; // footprint mode (vItems.length > 0)
    uids?: number[]; // materialized real unit uids (leader first) when mode === 'materialize'
};

export type ValidateResult = {
    items: ValidateResultItem[];
    reverseTemp: boolean;
};

type SimToolInfo = {
    simDur: number;
    simCompDur: Map<number, number>; // real component uid -> simulated durability after UseDegrade
};

// Host abstraction implemented by EncounterEngine for world crafting.
export type CraftHost = {
    data: GameData;
    inv: InventorySystem;
    isAlive(): boolean;
    hasCondition(id: number): boolean;
    movesLeft(): number;
    setMovesLeft(v: number): void;
    hexKey(): string;
    isBattleOnHex(): boolean;
    isBarterHex(): boolean;
    environmentBlock(): string | null;
    skillIds(): string[];
    knownRecipeIds(): number[];
    learnRecipe(id: number): void; // Player.set AddRecipe (hiddenID redirect + name sort)
    sunlightAvailable(): boolean; // !bOvercast && timeOfDay > 0 && timeOfDay < 3
    onStatusChanged(): void;
    message(text: string, color?: number): void;
    noteUnsupported(text: string): void;
    campPoolItems?(): ItemInstance[]; // sprPlayer.GetCamp().GetItems() (recursive contents)
    captureState(): unknown; // engine-level captureMedicalState
    restoreState(snap: unknown): void;
};

// Ingredient.ItemMatches (Ingredient.as:57-74): required/forbid properties on ItemDefinition.
export function ingredientMatches(data: GameData, ingredientId: number, def: ItemDef): boolean {
    const ing = data.ingredients.get(ingredientId);
    if (!ing) return false;
    const props = def.properties;
    for (const p of ing.requiredProps) if (!props.includes(p)) return false;
    for (const p of ing.forbidProps) if (props.includes(p)) return false;
    return true;
}

// Item.as m_nUsefulness = vUseSlots.length + vEquipSlots.length.
export function itemUsefulness(def: ItemDef): number {
    return def.useSlots.length + def.equipSlots.length;
}

// ItemInstance.GetTotalValue(false) (ItemInstance.as:613-642).
export function baseItemValue(item: { def: ItemDef; durability: number; identified: boolean }): number {
    const d = Number.isFinite(item.durability) ? item.durability : 1;
    if (item.identified && item.def.descAlt !== '') return item.def.monetaryValueAlt * d;
    return item.def.monetaryValue * d;
}

// Recipe.PreSortItems / CompareItemsByPrice (Recipe.as:95-143).
export function preSortCandidates(inv: InventorySystem, list: CraftCandidate[]): CraftCandidate[] {
    const expanded = list.slice();
    return expanded.sort((a, b) => {
        const ra = a.uid != null ? inv.items.get(a.uid) : undefined;
        const rb = b.uid != null ? inv.items.get(b.uid) : undefined;
        const va = baseItemValue({ def: a.def, durability: ra ? ra.durability : a.durability, identified: ra ? ra.identified : a.identified });
        const vb = baseItemValue({ def: b.def, durability: rb ? rb.durability : b.durability, identified: rb ? rb.identified : b.identified });
        const sa = (ra ? ra.slotIndex != null : a.socketedProxy ? 1 : 0) ? 1000 : 0;
        const sb = (rb ? rb.slotIndex != null : b.socketedProxy ? 1 : 0) ? 1000 : 0;
        const scoreA = va + sa + (a.inIngredients ? 0 : 1000) + ((ra ? ra.identified : a.identified) ? 10 : 0) + itemUsefulness(a.def) * 100;
        const scoreB = vb + sb + (b.inIngredients ? 0 : 1000) + ((rb ? rb.identified : b.identified) ? 10 : 0) + itemUsefulness(b.def) * 100;
        return scoreA > scoreB ? 1 : scoreA < scoreB ? -1 : 0;
    });
}

function rectsOverlap(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

type RectItem = { key: string; x: number; y: number; w: number; h: number };

// Pure cap-box space finder matching InventorySystem.findSpaceInContainer
// (y outer loop, x inner loop, 20px steps, non-overlap).
function findBoxSpace(boxW: number, boxH: number, occupied: RectItem[], w: number, h: number, ignoreKey?: string): { x: number; y: number } | null {
    for (let y = 0; y + h <= boxH; y += CAPACITY_PIXEL) {
        for (let x = 0; x + w <= boxW; x += CAPACITY_PIXEL) {
            let ok = true;
            for (const o of occupied) {
                if (o.key === ignoreKey) continue;
                if (rectsOverlap(x, y, w, h, o.x, o.y, o.w, o.h)) { ok = false; break; }
            }
            if (ok) return { x, y };
        }
    }
    return null;
}

function boxPosFree(boxW: number, boxH: number, occupied: RectItem[], w: number, h: number, x: number, y: number): boolean {
    if (x < 0 || y < 0 || x + w > boxW || y + h > boxH) return false;
    for (const o of occupied) if (rectsOverlap(x, y, w, h, o.x, o.y, o.w, o.h)) return false;
    return true;
}

function candidateFootprint(c: CraftCandidate): { w: number; h: number } {
    // Crafting proxies are Clone(false) with vItems = [] -> stored image size.
    return itemSize(c.def, { hasContents: false });
}

function cloneRealInstance(inv: InventorySystem, srcUid: number, durOverrides?: Map<number, number>): number | null {
    const src = inv.items.get(srcUid);
    if (!src) return null;
    const copy = inv.createInstance(src.defId, 1)[0];
    if (!copy) return null;
    copy.durability = durOverrides?.get(srcUid) ?? src.durability;
    copy.desc = src.desc;
    copy.identified = src.identified;
    if (src.hintRecipeId !== undefined) copy.hintRecipeId = src.hintRecipeId;
    for (const childUid of src.contents) {
        const childCopy = cloneRealInstance(inv, childUid, durOverrides);
        if (childCopy == null) continue;
        const ch = inv.items.get(childUid)!;
        const mv = inv.moveToContainer(childCopy, copy.uid, { x: ch.offsetX, y: ch.offsetY });
        if (!mv.ok) inv.moveToContainer(childCopy, copy.uid, { auto: true });
    }
    for (const compUid of src.components) {
        const compCopy = cloneRealInstance(inv, compUid, durOverrides);
        if (compCopy == null) continue;
        inv.attachComponent(copy.uid, compCopy);
    }
    return copy.uid;
}

// ItemInstance.Clone() RNG consumption: GetItem(node) rolls (component table +
// contents table), then child vItems Clones, then m_vComponents Clones, then m_vStack.
function consumeCloneTreeRolls(data: GameData, inv: InventorySystem, uid: number, roll: () => number): void {
    const it = inv.items.get(uid);
    if (!it) return;
    consumeItemCloneRolls(data, inv, it.def, roll);
    for (const c of it.contents) consumeCloneTreeRolls(data, inv, c, roll);
    for (const c of it.components) consumeCloneTreeRolls(data, inv, c, roll);
}

// Recursively UseDegrade on real item (components first, then self, matching ItemInstance.UseDegrade).
function useDegradeReal(inv: InventorySystem, uid: number): void {
    const it = inv.items.get(uid);
    if (!it) return;
    for (const cu of [...it.components]) useDegradeReal(inv, cu);
    let nd = it.durability - it.def.degradePerUse;
    if (Number.isNaN(nd)) nd = 1;
    if (nd <= 0) nd = 0;
    it.durability = nd;
}

export class RecipeValidator {
    // Per-engine cache mirroring Recipe.m_vTreasure (cached on first failed Validate).
    readonly treasureCache = new Map<number, string[]>();

    constructor(
        private readonly data: GameData,
        private readonly inv: InventorySystem,
    ) {}

    ingredientMatches(ingId: number, def: ItemDef): boolean {
        return ingredientMatches(this.data, ingId, def);
    }

    // Candidate's m_objProxy.IsCharged(1,0,0).
    isChargedCand(c: CraftCandidate): boolean {
        if (c.uid != null) {
            const real = this.inv.items.get(c.uid);
            if (real) {
                return isChargedProfiles(this.data, real.def.chargeProfileIds, chargeSupplyForInstance(this.inv, real.uid), 1, 0, 0);
            }
        }
        return isChargedProfiles(this.data, c.def.chargeProfileIds, new Map(), 1, 0, 0);
    }

    private simToolInfo(c: CraftCandidate): SimToolInfo {
        let simDur = c.durability - c.def.degradePerUse;
        if (Number.isNaN(simDur)) simDur = 1;
        if (simDur <= 0) simDur = 0;
        const simCompDur = new Map<number, number>();
        if (c.uid != null) {
            const real = this.inv.items.get(c.uid);
            const visitComp = (compUid: number) => {
                const comp = this.inv.items.get(compUid);
                if (!comp) return;
                let d = comp.durability - comp.def.degradePerUse;
                if (Number.isNaN(d)) d = 1;
                if (d <= 0) d = 0;
                simCompDur.set(compUid, d);
                for (const sub of comp.components) visitComp(sub);
            };
            if (real) for (const cu of real.components) visitComp(cu);
        }
        return { simDur, simCompDur };
    }

    private genTreasureItems(
        tableId: number,
        applyDegradeWear: boolean,
        identifyFlag: boolean,
        ctx: { roll: () => number; onUnsupported: (m: string) => void; materialize: boolean; bConfirmFlag: boolean; minDur?: number },
        kind: 'yield' | 'degraded' = 'yield',
    ): ValidateResultItem[] {
        const out: ValidateResultItem[] = [];
        if (ctx.materialize) {
            const lot = generateTreasureLoot(this.data, this.inv, tableId, {
                roll: ctx.roll,
                param1: false,
                param2: false,
                param3: identifyFlag,
                onUnsupported: ctx.onUnsupported,
            });
            for (const stack of lot.stacks) {
                const first = this.inv.items.get(stack[0]);
                if (!first) continue;
                const it: ValidateResultItem = {
                    defId: first.defId,
                    def: first.def,
                    durability: first.durability,
                    count: stack.length,
                    kind,
                    hasContents: first.contents.length > 0,
                    uids: [...stack],
                };
                out.push(it);
            }
            if (applyDegradeWear && ctx.minDur !== undefined) {
                for (const it of out) {
                    if (it.def.degrades) {
                        it.durability = ctx.minDur;
                        for (const u of it.uids ?? []) {
                            const inst = this.inv.items.get(u);
                            if (inst) inst.durability = ctx.minDur;
                        }
                    }
                }
            }
        } else {
            const dry = generateTreasureDry(this.data, this.inv, tableId, {
                roll: ctx.roll,
                param1: false,
                param2: false,
                param3: identifyFlag,
                onUnsupported: ctx.onUnsupported,
            });
            for (const st of dry.stacks) {
                const head = st[0];
                if (!head) continue;
                out.push({
                    defId: head.id,
                    def: head.def,
                    durability: applyDegradeWear && head.degrades && ctx.minDur !== undefined ? ctx.minDur : head.durability,
                    count: st.length,
                    kind,
                    hasContents: !!head.hasContents,
                });
            }
        }
        return out;
    }

    // ItemInstance.GetDegradedItems(1) on the SIMULATED tool clone (vItems empty on
    // proxy clones; m_vComponents carry simulated post-UseDegrade durability).
    private getDegradedItemsSim(
        c: CraftCandidate,
        sim: SimToolInfo,
        ctx: { roll: () => number; onUnsupported: (m: string) => void; materialize: boolean; bConfirmFlag: boolean },
    ): ValidateResultItem[] {
        const out: ValidateResultItem[] = [];
        const table0 = c.def.degradeTreasureIds[1] ?? 0;
        out.push(...this.genTreasureItems(table0, false, false, ctx, 'degraded'));

        // Real source components of c (or empty for virtual/skill items).
        const real = c.uid != null ? this.inv.items.get(c.uid) : undefined;
        const compUids = real ? real.components : [];
        for (const cuid of compUids) {
            const comp = this.inv.items.get(cuid);
            if (!comp) continue;
            const sd = sim.simCompDur.get(cuid) ?? comp.durability;
            if (sd > 0) {
                // comp.Clone() consumes GetItem rolls over the component tree.
                consumeCloneTreeRolls(this.data, this.inv, cuid, ctx.roll);
                if (ctx.materialize) {
                    const dup = cloneRealInstance(this.inv, cuid, sim.simCompDur);
                    if (dup != null) {
                        const di = this.inv.items.get(dup)!;
                        out.push({ defId: di.defId, def: di.def, durability: di.durability, count: 1, kind: 'degraded', hasContents: di.contents.length > 0, uids: [dup] });
                    }
                } else {
                    out.push({ defId: comp.def.id, def: comp.def, durability: sd, count: 1, kind: 'degraded', hasContents: comp.contents.length > 0 });
                }
            } else {
                const ctab = comp.def.degradeTreasureIds[1] ?? 0;
                out.push(...this.genTreasureItems(ctab, false, false, ctx, 'degraded'));
            }
        }
        return out;
    }

    // Exact Recipe.Validate port (src/Recipe.as:151-330).
    validate(
        r: RecipeDef,
        param1: CraftCandidate[],
        param2: boolean, // bConfirm (false in CheckRecipe/QuickRecipe, true in ConfirmCraft)
        param3: CraftCandidate[], // out: matched tool items
        param4: CraftCandidate[], // out: consumed items
        opts: { roll: () => number; onUnsupported?: (m: string) => void; materialize?: boolean } = { roll: Math.random },
    ): ValidateResult {
        const ctx = {
            roll: opts.roll,
            onUnsupported: opts.onUnsupported ?? (() => {}),
            materialize: opts.materialize ?? false,
            bConfirmFlag: param2,
            minDur: 1 as number,
        };
        const reverseTemp = { value: false };
        const consumedKeys = new Set(param4.map((c) => c.key));
        const toolKeys = new Set<string>();
        let complexityLeft = r.complexity;
        let minDur = 1; // _loc6_

        // ---- m_dictConsumed loop (Recipe.as:211-255) ----
        for (const [ingId, amount] of r.consumed) {
            let scan = 0; // _loc15_ initialized once per ingredient key
            for (let unit = 0; unit < amount; unit++) {
                while (scan < param1.length) {
                    const item = param1[scan];
                    if (ingredientMatches(this.data, ingId, item.def) && !consumedKeys.has(item.key)) {
                        if (minDur > item.durability) {
                            if (Number.isNaN(minDur)) minDur = 1;
                            minDur = item.durability;
                        }
                        param4.push(item);
                        consumedKeys.add(item.key);
                        complexityLeft--;
                        scan++;
                        if (complexityLeft <= 0) {
                            ctx.minDur = minDur;
                            const tableId = (!param2 && r.tempTreasureId !== 3) ? r.tempTreasureId : r.outputTreasureId;
                            const yieldItems = this.genTreasureItems(tableId, r.degradeOutput, r.identify, ctx, 'yield');
                            return { items: yieldItems, reverseTemp: reverseTemp.value };
                        }
                        break;
                    }
                    scan++;
                }
            }
        }

        // ---- m_dictTools loop (Recipe.as:258-294) ----
        const remainingTools: ValidateResultItem[] = []; // _loc11_
        let degradedReplaces: ValidateResultItem[] = []; // _loc12_
        const reverseToolSim: ValidateResultItem[] = []; // _loc13_
        let reverseToolComplexity = 0; // _loc14_

        for (const [ingId, amount] of r.tools) {
            if (r.reverse === REVERSE_TOOLS) reverseToolComplexity += amount;
            let scan = 0;
            for (let unit = 0; unit < amount; unit++) {
                while (scan < param1.length) {
                    const item = param1[scan];
                    if (ingredientMatches(this.data, ingId, item.def) && this.isChargedCand(item)) {
                        complexityLeft--;
                        reverseToolComplexity--;
                        const sim = this.simToolInfo(item);
                        if (!toolKeys.has(item.key)) {
                            toolKeys.add(item.key);
                            param3.push(item);
                            if (r.reverse === REVERSE_TOOLS) {
                                // _loc13_ holds sim clones for reverse-tool fallback (param2=false).
                                reverseToolSim.push({ defId: item.def.id, def: item.def, durability: sim.simDur, count: 1, kind: 'tool-preview', hasContents: false });
                            }
                            if (sim.simDur <= 0) {
                                // Source assigns (=) _loc12_, not concat.
                                degradedReplaces = this.getDegradedItemsSim(item, sim, ctx);
                            } else if (!consumedKeys.has(item.key)) {
                                remainingTools.push({ defId: item.def.id, def: item.def, durability: sim.simDur, count: 1, kind: 'tool-preview', hasContents: false });
                            }
                        }
                        scan++;
                        if (complexityLeft <= 0) {
                            const tableId = (!param2 && r.tempTreasureId !== 3) ? r.tempTreasureId : r.outputTreasureId;
                            ctx.minDur = minDur;
                            const yieldItems = this.genTreasureItems(tableId, r.degradeOutput, r.identify, ctx, 'yield');
                            if (param2) return { items: [...yieldItems, ...degradedReplaces], reverseTemp: false };
                            return { items: [...remainingTools, ...yieldItems, ...degradedReplaces], reverseTemp: false };
                        }
                        break;
                    }
                    scan++;
                }
            }
        }

        // ---- Failed primary match: cached m_vTreasure & reverse fallback ----
        if (!this.treasureCache.has(r.id)) {
            // DataHandler.GetTreasure(m_nOutput).GenerateTreasure() with DEFAULT flags.
            const dry = generateTreasureDry(this.data, this.inv, r.outputTreasureId, { roll: ctx.roll, param1: false, param2: false, param3: false });
            this.treasureCache.set(r.id, dry.leaders.map((l) => l.id));
        }
        const cachedLeaders = this.treasureCache.get(r.id) ?? [];
        // param4.length = 0 (consumed out list is cleared on non-early return).
        param4.length = 0;
        consumedKeys.clear();

        if (r.reverse !== REVERSE_FALSE && reverseToolComplexity <= 0) {
            for (const leaderId of cachedLeaders) {
                for (const item of param1) {
                    if (item.def.id === leaderId) {
                        reverseTemp.value = true;
                        if (!consumedKeys.has(item.key)) {
                            param4.push(item);
                            consumedKeys.add(item.key);
                        }
                        const result: ValidateResultItem[] = param2
                            ? []
                            : [...reverseToolSim];
                        // Component clones recovered on dismantle (item.m_vComponents).
                        if (item.uid != null) {
                            const real = this.inv.items.get(item.uid);
                            const compUids = real ? real.components : [];
                            for (const cuid of compUids) {
                                const comp = this.inv.items.get(cuid);
                                if (!comp) continue;
                                consumeCloneTreeRolls(this.data, this.inv, cuid, ctx.roll);
                                if (ctx.materialize) {
                                    const dup = cloneRealInstance(this.inv, cuid);
                                    if (dup != null) {
                                        const di = this.inv.items.get(dup)!;
                                        result.push({ defId: di.defId, def: di.def, durability: di.durability, count: 1, kind: 'degraded', hasContents: di.contents.length > 0, uids: [dup] });
                                    }
                                } else {
                                    result.push({ defId: comp.def.id, def: comp.def, durability: comp.durability, count: 1, kind: 'degraded', hasContents: comp.contents.length > 0 });
                                }
                            }
                        }
                        // Note: kind 'degraded' used here only as layout bucket marker;
                        // callers treat kind !== 'tool-preview' as ground-bound items.
                        void item;
                        return { items: result, reverseTemp: true };
                    }
                }
            }
        }

        return { items: [], reverseTemp: false };
    }
}

export type StagedEntry = { cand: CraftCandidate; x: number; y: number };
export type AvailEntry = { key: string; cand: CraftCandidate; x: number; y: number };
export type YieldEntry = ValidateResultItem & { x: number; y: number };

export type CraftButtonState = {
    confirmAlive: boolean;
    clearAlive: boolean;
    movesText: string;
    movesVisible: boolean;
    yieldTitle: string;
};

export type CraftSnapshot = {
    open: boolean;
    mode: 'avail' | 'recipes';
    availPage: number;
    availPageCount: number;
    recipeFirstIndex: number;
    yieldIndex: number;
    yieldPageCount: number;
    yieldPageRecipes: number[];
    yieldPageReverse: boolean[];
    staged: { key: string; uid?: number; defId: string; name: string; image: string; durability: number; x: number; y: number; w: number; h: number; fromSkill: boolean }[];
    availItems: { key: string; uid?: number; defId: string; name: string; image: string; durability: number; x: number; y: number; w: number; h: number; fromSkill: boolean }[];
    yieldItems: { defId: string; name: string; image: string; durability: number; count: number; kind: string; x: number; y: number; w: number; h: number }[];
    recipeName: string;
    currentRecipeId: number | null;
    reverseTemp: boolean;
    buttons: CraftButtonState;
    spaceWarning: string;
    yieldPrevAlive: boolean;
    yieldNextAlive: boolean;
    prevAlive: boolean;
    nextAlive: boolean;
    knownRecipes: { id: number; name: string }[];
    campSourceIncluded: boolean;
    lastFailure: { reason: string; message: string } | null;
    confirmHistory: { recipeId: number; hours: number; outputIds: string[]; outputUids: number[]; consumedUids: number[]; toolUids: number[] }[];
};

export class CraftSession {
    open = false;
    mode: 'avail' | 'recipes' = 'avail';
    staged: StagedEntry[] = [];
    availPages: AvailEntry[][] = [];
    availPage = 0;
    recipeFirstIndex = 0;
    yieldPages: { items: YieldEntry[]; recipe: RecipeDef; reverseTemp: boolean }[] = [];
    yieldIndex = 0;
    yieldDisplay: YieldEntry[] = [];
    yieldDisplayGhosted = true;
    objCurrentRecipe: RecipeDef | null = null;
    reverseTemp = false;
    spaceWarning = '';
    lastFailure: { reason: string; message: string } | null = null;
    readonly validator: RecipeValidator;
    readonly confirmHistory: { recipeId: number; hours: number; outputIds: string[]; outputUids: number[]; consumedUids: number[]; toolUids: number[] }[] = [];

    constructor(private readonly host: CraftHost) {
        this.validator = new RecipeValidator(host.data, host.inv);
    }

    private get data(): GameData { return this.host.data; }
    private get inv(): InventorySystem { return this.host.inv; }

    private ingBoxCap(): { w: number; h: number } {
        return capacityPx(this.data.items.get('93.6')!) ?? { w: 660, h: 220 };
    }
    private yieldBoxCap(): { w: number; h: number } {
        return capacityPx(this.data.items.get('93.7')!) ?? { w: 660, h: 220 };
    }
    private availBoxCap(): { w: number; h: number } {
        return capacityPx(this.data.items.get('93.8')!) ?? { w: 400, h: 580 };
    }

    // PlayState.ShowCraft -> UpdateScreens(PANEL_CRAFT) + UpdateCraftingItems(true).
    openPanel(): void {
        this.open = true;
        this.staged = [];
        this.yieldPages = [];
        this.yieldDisplay = [];
        this.yieldDisplayGhosted = true;
        this.objCurrentRecipe = null;
        this.reverseTemp = false;
        this.spaceWarning = '';
        this.lastFailure = null;
        this.availPage = 0;
        this.recipeFirstIndex = 0;
        this.mode = 'avail';
        this.refreshAvailPool();
    }

    closePanel(): void {
        // Items staged in 205 are references only; real items never left their
        // original ground/slot/container locations, so closing cannot lose items.
        this.open = false;
        this.staged = [];
        this.yieldPages = [];
        this.yieldDisplay = [];
        this.yieldDisplayGhosted = true;
        this.objCurrentRecipe = null;
        this.reverseTemp = false;
        this.spaceWarning = '';
    }

    // All crafting candidate sources (UpdateCraftingItems lines 2950-2958):
    // player carried items + recursive contents, current hex ground items +
    // recursive contents, GetCamp().GetItems() camp contents, skill slot items,
    // and virtual sunlight 25.5 when daytime & not overcast. Excludes property 76.
    buildPoolCandidates(): CraftCandidate[] {
        const pool: CraftCandidate[] = [];
        const seenUid = new Set<number>();
        const pushReal = (item: ItemInstance) => {
            if (seenUid.has(item.uid)) return;
            seenUid.add(item.uid);
            if (item.def.properties.includes(76)) return;
            pool.push({
                key: `uid:${item.uid}`,
                uid: item.uid,
                def: item.def,
                durability: item.durability,
                identified: item.identified,
                inIngredients: false,
                socketedProxy: item.slotIndex != null,
            });
        };
        for (const item of this.inv.playerItemsRecursive()) pushReal(item);
        for (const item of this.host.campPoolItems?.() ?? []) pushReal(item);
        const ground = this.inv.groundContainer(this.host.hexKey(), false);
        if (ground) {
            const visit = (it: ItemInstance) => {
                pushReal(it);
                for (const cu of it.contents) {
                    const ch = this.inv.items.get(cu);
                    if (ch) visit(ch);
                }
            };
            for (const cu of ground.contents) {
                const ch = this.inv.items.get(cu);
                if (ch) visit(ch);
            }
        }
        for (const skillId of this.host.skillIds()) {
            const def = this.data.items.get(skillId);
            if (!def || def.properties.includes(76)) continue;
            pool.push({
                key: `skill:${skillId}`,
                skillId,
                def,
                durability: def.durability,
                identified: def.descAlt === '',
                inIngredients: false,
                socketedProxy: true, // skills socketed in grpSkillSlot
            });
        }
        if (this.host.sunlightAvailable()) {
            const def = this.data.items.get('25.5');
            if (def && !def.properties.includes(76)) {
                pool.push({
                    key: 'sun:25.5',
                    virtualId: '25.5',
                    def,
                    durability: def.durability,
                    identified: def.descAlt === '',
                    inIngredients: false,
                    socketedProxy: false,
                });
            }
        }
        return pool;
    }

    // Rebuild virtual box 210 (vAvailCraftingPages) contents from current real pool.
    refreshAvailPool(): void {
        const cap = this.availBoxCap();
        const stagedKeys = new Set(this.staged.map((s) => s.cand.key));
        const list = this.buildPoolCandidates()
            .filter((c) => !stagedKeys.has(c.key))
            .map((c) => {
                const fp = candidateFootprint(c);
                return { cand: c, size: fp.w + fp.h, w: fp.w, h: fp.h };
            });
        // GUIInventory.CompareItems: m_nSize descending (stable for ties).
        list.sort((a, b) => b.size - a.size);
        const pages: AvailEntry[][] = Array.from({ length: CRAFT_AVAIL_PAGES }, () => []);
        for (const entry of list) {
            for (let p = 0; p < pages.length; p++) {
                const occupied: RectItem[] = pages[p].map((a) => {
                    const af = candidateFootprint(a.cand);
                    return { key: a.key, x: a.x, y: a.y, w: af.w, h: af.h };
                });
                const spot = findBoxSpace(cap.w, cap.h, occupied, entry.w, entry.h);
                if (spot) {
                    pages[p].push({ key: entry.cand.key, cand: entry.cand, x: spot.x, y: spot.y });
                    break;
                }
            }
        }
        this.availPages = pages;
        if (this.availPage >= pages.length) this.availPage = pages.length - 1;
        if (this.availPage < 0) this.availPage = 0;
        // Drop staged entries whose backing real item vanished unexpectedly.
        let dropped = false;
        this.staged = this.staged.filter((s) => {
            if (s.cand.uid != null && !this.inv.items.has(s.cand.uid)) { dropped = true; return false; }
            return true;
        });
        if (dropped) this.checkRecipe();
    }

    private liveStagedCandidate(c: CraftCandidate): CraftCandidate {
        if (c.uid == null) return { ...c, inIngredients: true };
        const real = this.inv.items.get(c.uid);
        if (!real) return { ...c, inIngredients: true };
        return {
            ...c,
            def: real.def,
            durability: real.durability,
            identified: real.identified,
            socketedProxy: real.slotIndex != null,
            inIngredients: true,
        };
    }

    private allStagedCandidates(): CraftCandidate[] {
        return this.staged.map((s) => this.liveStagedCandidate(s.cand));
    }

    // Add candidate to 205 staging box (auto or explicit position), then CheckRecipe.
    addToIngredients(key: string, pos?: { x: number; y: number }): { ok: boolean; message?: string } {
        this.lastFailure = null;
        if (this.staged.some((s) => s.cand.key === key)) {
            const msg = '该物品已在材料区中。';
            this.lastFailure = { reason: 'already-staged', message: msg };
            return { ok: false, message: msg };
        }
        const cand = this.buildPoolCandidates().find((c) => c.key === key);
        if (!cand) {
            const msg = '该物品当前不在可用材料来源中。';
            this.lastFailure = { reason: 'not-in-pool', message: msg };
            return { ok: false, message: msg };
        }
        const cap = this.ingBoxCap();
        const fp = candidateFootprint(cand);
        const occupied: RectItem[] = this.staged.map((s) => {
            const f = candidateFootprint(s.cand);
            return { key: s.cand.key, x: s.x, y: s.y, w: f.w, h: f.h };
        });
        let spot: { x: number; y: number } | null = null;
        if (pos) {
            const rx = Math.round(pos.x / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            const ry = Math.round(pos.y / CAPACITY_PIXEL) * CAPACITY_PIXEL;
            if (boxPosFree(cap.w, cap.h, occupied, fp.w, fp.h, rx, ry)) spot = { x: rx, y: ry };
        } else {
            spot = findBoxSpace(cap.w, cap.h, occupied, fp.w, fp.h);
        }
        if (!spot) {
            const msg = '材料区空间不足或此处无法放置该材料。';
            this.lastFailure = { reason: 'ing-space', message: msg };
            return { ok: false, message: msg };
        }
        this.staged.push({ cand: { ...cand, inIngredients: true }, x: spot.x, y: spot.y });
        this.checkRecipe();
        return { ok: true };
    }

    repositionStaged(key: string, pos: { x: number; y: number }): { ok: boolean } {
        const entry = this.staged.find((s) => s.cand.key === key);
        if (!entry) return { ok: false };
        const cap = this.ingBoxCap();
        const fp = candidateFootprint(entry.cand);
        const rx = Math.round(pos.x / CAPACITY_PIXEL) * CAPACITY_PIXEL;
        const ry = Math.round(pos.y / CAPACITY_PIXEL) * CAPACITY_PIXEL;
        const occupied: RectItem[] = this.staged.filter((s) => s.cand.key !== key).map((s) => {
            const f = candidateFootprint(s.cand);
            return { key: s.cand.key, x: s.x, y: s.y, w: f.w, h: f.h };
        });
        if (!boxPosFree(cap.w, cap.h, occupied, fp.w, fp.h, rx, ry)) return { ok: false };
        entry.x = rx;
        entry.y = ry;
        return { ok: true };
    }

    removeFromIngredients(key: string): { ok: boolean } {
        this.lastFailure = null;
        const before = this.staged.length;
        this.staged = this.staged.filter((s) => s.cand.key !== key);
        if (this.staged.length === before) return { ok: false };
        this.checkRecipe();
        return { ok: true };
    }

    clearIngredients(): void {
        this.staged = [];
        this.checkRecipe();
    }

    private layoutYieldItems(items: ValidateResultItem[]): { placed: YieldEntry[]; sources: ValidateResultItem[] } {
        const cap = this.yieldBoxCap();
        const occupied: RectItem[] = [];
        const placed: YieldEntry[] = [];
        const sources: ValidateResultItem[] = [];
        for (const it of items) {
            const fp = itemSize(it.def, { hasContents: it.hasContents });
            const spot = findBoxSpace(cap.w, cap.h, occupied, fp.w, fp.h);
            if (!spot) continue;
            occupied.push({ key: `y${placed.length}`, x: spot.x, y: spot.y, w: fp.w, h: fp.h });
            placed.push({ ...it, x: spot.x, y: spot.y });
            sources.push(it);
        }
        return { placed, sources };
    }

    // GUIInventory.TestItemsFitGroundCamp (lines 2156-2195): simulate AddItemToCapBox
    // into ground container first, then grpCampSlot.SocketedItem() (active camp), using
    // a full snapshot rollback so real inventory/conditions/uid counter are untouched.
    private testYieldFitsGround(items: YieldEntry[]): boolean {
        const invSnap = this.inv.captureState();
        const hostSnap = this.host.captureState();
        try {
            const ground = this.inv.groundContainer(this.host.hexKey(), true)!;
            const camp = this.inv.topItemInSlot(208);
            for (const y of items) {
                if (y.kind === 'tool-preview') continue; // m_objProxy != null excluded in SetYieldItems
                const units = this.inv.createInstance(y.defId, Math.max(1, y.count));
                for (const unit of units) {
                    if (y.hasContents) {
                        // Simulate a non-empty container so itemSize uses the filled
                        // image footprint; restored by the snapshot below.
                        const child = this.inv.createInstance('86.8', 1)[0];
                        if (child) {
                            unit.contents.push(child.uid);
                            child.parentUid = unit.uid;
                            child.offsetX = 0;
                            child.offsetY = 0;
                        }
                    }
                    const u = unit.uid;
                    // Default TestItemInCapBox param4 excludes RESULT_CAN_FIT_SUB -> direct box fit only.
                    let ok = this.inv.placeManyAuto(ground.uid, [u], { allowSub: false }).placed.includes(u);
                    if (!ok && camp && this.inv.items.has(camp.uid)) {
                        ok = this.inv.placeManyAuto(camp.uid, [u], { allowSub: false }).placed.includes(u);
                    }
                    if (!ok) return false;
                }
            }
            return true;
        } finally {
            this.inv.restoreState(invSnap);
            this.host.restoreState(hostSnap);
        }
    }

    private applyYieldPage(index: number): void {
        const page = this.yieldPages[index];
        if (!page || page.items.length === 0) {
            this.yieldDisplay = [];
            this.yieldDisplayGhosted = true;
            this.objCurrentRecipe = null;
            this.reverseTemp = false;
            return;
        }
        this.yieldIndex = index;
        this.yieldDisplay = page.items.map((i) => ({ ...i }));
        this.yieldDisplayGhosted = true;
        this.objCurrentRecipe = page.recipe;
        this.reverseTemp = page.reverseTemp;
        this.spaceWarning = this.testYieldFitsGround(this.yieldDisplay) ? '' : '地面/营地空间不足，无法摆放.';
    }

    // GUIInventory.CheckRecipe (lines 3967-4055). One page per matched recipe (max 10),
    // learns matched recipes via Player.AddRecipe, learns nothing for non-matches.
    checkRecipe(): void {
        this.lastFailure = null;
        this.yieldPages = [];
        this.yieldDisplay = [];
        this.yieldDisplayGhosted = true;
        this.objCurrentRecipe = null;
        this.reverseTemp = false;
        this.spaceWarning = '';
        this.yieldIndex = 0;
        this.refreshAvailPool();

        const pool = preSortCandidates(this.inv, this.allStagedCandidates());
        if (pool.length > 0) {
            for (const r of this.data.recipesSorted) {
                if (this.yieldPages.length >= CRAFT_YIELD_PAGES) break;
                const toolsOut: CraftCandidate[] = [];
                const consOut: CraftCandidate[] = [];
                const res = this.validator.validate(r, pool, false, toolsOut, consOut, {
                    roll: Math.random,
                    onUnsupported: (m) => this.host.noteUnsupported(m),
                    materialize: false,
                });
                if (res.items.length === 0) continue;
                // Expand items with fDurability <= 0 via GetDegradedItems(1) (as CheckRecipe).
                const expanded = this.expandPositiveItems(res.items, { roll: Math.random, onUnsupported: (m) => this.host.noteUnsupported(m) });
                const { placed } = this.layoutYieldItems(expanded);
                if (placed.length === 0) continue;
                this.yieldPages.push({ items: placed, recipe: r, reverseTemp: res.reverseTemp });
                this.host.learnRecipe(r.id); // sprPlayer.AddRecipe = r.m_nID
            }
            this.applyYieldPage(0);
        }
        this.host.onStatusChanged();
    }

    private expandPositiveItems(
        items: ValidateResultItem[],
        opts: { roll: () => number; onUnsupported: (m: string) => void },
    ): ValidateResultItem[] {
        const work = items.slice();
        const out: ValidateResultItem[] = [];
        // Mirror original loop: iterate index; if fDurability<=0 append GetDegradedItems(1) to work.
        for (let i = 0; i < work.length && i < 512; i++) {
            const it = work[i];
            if (it.durability <= 0) {
                const table = it.def.degradeTreasureIds[1] ?? 0;
                if (table) {
                    const dry = generateTreasureDry(this.data, this.inv, table, { roll: opts.roll, param1: false, param2: false, param3: false });
                    for (const st of dry.stacks) {
                        if (st[0]) work.push({ defId: st[0].id, def: st[0].def, durability: st[0].durability, count: st.length, kind: 'degraded', hasContents: !!st[0].hasContents });
                    }
                }
                continue;
            }
            out.push(it);
        }
        return out;
    }

    // QuickRecipe click (GUIInventory.as:2326-2446): auto-fills matching tools and
    // consumed items from available+staged candidates, falling back to vAlsoTry.
    quickRecipe(recipeId: number): { ok: boolean; message?: string } {
        this.lastFailure = null;
        if (!this.host.knownRecipeIds().includes(recipeId)) {
            const msg = '尚未学会该配方，无法从快速配方列表制作。';
            this.lastFailure = { reason: 'not-known', message: msg };
            return { ok: false, message: msg };
        }
        const firstRecipe = this.data.recipes.get(recipeId);
        if (!firstRecipe) return { ok: false, message: '配方不存在。' };

        this.yieldPages = [];
        this.yieldDisplay = [];
        this.yieldDisplayGhosted = true;
        this.objCurrentRecipe = null;
        this.spaceWarning = '';
        this.yieldIndex = 0;

        // Pool: avail items + items already in 205, excluding property 81 (ignore in quick recipes).
        const stagedKeys = new Set(this.staged.map((s) => s.cand.key));
        const poolRaw = this.buildPoolCandidates()
            .filter((c) => !c.def.properties.includes(81))
            .map((c) => ({ ...c, inIngredients: stagedKeys.has(c.key) }));
        const pool = preSortCandidates(this.inv, poolRaw);

        const toolsOut: CraftCandidate[] = [];
        const consOut: CraftCandidate[] = [];
        let matched: RecipeDef = firstRecipe;
        let res = this.validator.validate(matched, pool, false, toolsOut, consOut, {
            roll: Math.random,
            onUnsupported: (m) => this.host.noteUnsupported(m),
            materialize: false,
        });
        if (res.items.length === 0) {
            for (const altId of firstRecipe.alsoTry) {
                if (res.items.length > 0) break;
                if (altId > 0) {
                    const alt = this.data.recipes.get(altId);
                    if (!alt) continue;
                    matched = alt;
                    toolsOut.length = 0;
                    consOut.length = 0;
                    res = this.validator.validate(matched, pool, false, toolsOut, consOut, {
                        roll: Math.random,
                        onUnsupported: (m) => this.host.noteUnsupported(m),
                        materialize: false,
                    });
                }
            }
        }

        if (res.items.length > 0) {
            this.objCurrentRecipe = matched;
            // Stage toolsOut (_loc7_) then consumedOut (_loc8_) into 205 via AddItemToCapBox fit.
            const cap = this.ingBoxCap();
            for (const cand of [...toolsOut, ...consOut]) {
                if (this.staged.some((s) => s.cand.key === cand.key)) continue;
                const fp = candidateFootprint(cand);
                const occupied: RectItem[] = this.staged.map((s) => {
                    const f = candidateFootprint(s.cand);
                    return { key: s.cand.key, x: s.x, y: s.y, w: f.w, h: f.h };
                });
                const spot = findBoxSpace(cap.w, cap.h, occupied, fp.w, fp.h);
                if (spot) this.staged.push({ cand: { ...cand, inIngredients: true }, x: spot.x, y: spot.y });
            }
            const { placed } = this.layoutYieldItems(res.items);
            this.yieldPages = [{ items: placed, recipe: matched, reverseTemp: res.reverseTemp }];
            this.yieldIndex = 0;
            this.applyYieldPage(0);
        }
        this.refreshAvailPool();
        this.host.onStatusChanged();
        return { ok: true };
    }

    selectYieldPage(index: number): void {
        if (index < 0 || index >= this.yieldPages.length) return;
        this.applyYieldPage(index);
    }

    nextYield(): void {
        if (this.yieldIndex < this.yieldPages.length - 1 && this.yieldIndex + 1 < CRAFT_YIELD_PAGES) this.applyYieldPage(this.yieldIndex + 1);
    }
    prevYield(): void {
        if (this.yieldIndex > 0) this.applyYieldPage(this.yieldIndex - 1);
    }

    showAvail(): void {
        this.mode = 'avail';
    }
    showRecipes(): void {
        this.mode = 'recipes';
        if (this.recipeFirstIndex > this.host.knownRecipeIds().length - QUICK_RECIPES_PER_PAGE) {
            this.recipeFirstIndex = Math.max(0, this.host.knownRecipeIds().length - QUICK_RECIPES_PER_PAGE);
        }
    }

    prevPage(): void {
        if (this.mode === 'avail') {
            if (this.availPage > 0) this.availPage--;
        } else {
            this.recipeFirstIndex = Math.max(0, this.recipeFirstIndex - QUICK_RECIPES_PER_PAGE);
        }
    }
    nextPage(): void {
        if (this.mode === 'avail') {
            if (this.availPage < this.availPages.length - 1) this.availPage++;
        } else {
            const maxStart = Math.max(0, this.host.knownRecipeIds().length - QUICK_RECIPES_PER_PAGE);
            if (this.recipeFirstIndex < maxStart) this.recipeFirstIndex = Math.min(maxStart, this.recipeFirstIndex + QUICK_RECIPES_PER_PAGE);
        }
    }

    // UpdateCraftButton (GUIInventory.as:3874-3965).
    buttons(): CraftButtonState {
        let canConfirm = true;
        let movesText = '';
        let movesVisible = false;
        const left = this.host.movesLeft();
        if (left <= 0) {
            movesText = '没有足够的行动点制造.';
            canConfirm = false;
            movesVisible = true;
        } else if (this.host.isBattleOnHex()) {
            movesText = '对战中不能制造.\n';
            canConfirm = false;
            movesVisible = true;
        } else if (this.host.isBarterHex()) {
            movesText = '商店中不能制造.\n';
            canConfirm = false;
            movesVisible = true;
        } else if (this.host.hasCondition(188)) {
            movesText = '双手骨折不能制造.\n';
            canConfirm = false;
            movesVisible = true;
        } else if (!this.host.isAlive()) {
            movesText = '角色已死亡，无法制造.';
            canConfirm = false;
            movesVisible = true;
        } else if (this.host.environmentBlock()) {
            movesText = this.host.environmentBlock()!;
            canConfirm = false;
            movesVisible = true;
        } else if (this.objCurrentRecipe == null || this.objCurrentRecipe === undefined) {
            movesText = '替换上方需制作的物品.';
            canConfirm = false;
            movesVisible = false;
        } else if (this.spaceWarning !== '') {
            movesText = this.spaceWarning;
            canConfirm = false;
            movesVisible = true;
        }
        const r = this.objCurrentRecipe;
        const recipeTitle = r ? r.name + (this.reverseTemp ? ' (reversed)' : '') : '上方物品全部制作';
        const yieldTitle = canConfirm ? recipeTitle : '上方物品全部制作';
        const confirmAlive = canConfirm && this.yieldDisplayGhosted;
        const clearAlive = !confirmAlive && this.yieldDisplay.length > 0 && !this.yieldDisplayGhosted;
        return { confirmAlive, clearAlive, movesText, movesVisible, yieldTitle };
    }

    // ConfirmCraft (GUIInventory.as:3694-3872), atomic with preflight + rollback.
    confirmCraft(options: { fault?: 'apply-throw' | 'validate-fail' } = {}): { ok: boolean; reason?: string; message?: string; recipeId?: number; hours?: number; outputIds?: string[]; outputUids?: number[]; consumedUids?: number[]; toolUids?: number[] } {
        this.lastFailure = null;
        const fail = (reason: string, message: string, note = false) => {
            this.lastFailure = { reason, message };
            if (note) this.host.noteUnsupported(message);
            return { ok: false, reason, message };
        };
        const btn = this.buttons();
        if (!btn.confirmAlive || !this.objCurrentRecipe) {
            const msg = btn.movesText || '当前无法确认制造。';
            return fail('not-craftable', msg.trim(), false);
        }
        const r = this.objCurrentRecipe;
        const invSnap = this.inv.captureState();
        const engSnap = this.host.captureState();
        const movesBefore = this.host.movesLeft();
        const stagedSnap = this.staged.map((s) => ({ cand: { ...s.cand }, x: s.x, y: s.y }));
        const yieldDisplaySnap = this.yieldDisplay.map((y) => ({ ...y }));
        const yieldPagesSnap = this.yieldPages.map((pg) => ({
            items: pg.items.map((y) => ({ ...y })), recipe: pg.recipe, reverseTemp: pg.reverseTemp,
        }));
        const yieldIndexSnap = this.yieldIndex;
        const yieldDisplayGhostedSnap = this.yieldDisplayGhosted;
        const objRecipeSnap = this.objCurrentRecipe;
        const reverseTempSnap = this.reverseTemp;
        const spaceWarningSnap = this.spaceWarning;
        const historyLenSnap = this.confirmHistory.length;

        const rollback = (reason: string, message: string, note = true) => {
            this.inv.restoreState(invSnap);
            this.host.restoreState(engSnap);
            this.host.setMovesLeft(movesBefore);
            this.staged = stagedSnap.map((s) => ({ cand: { ...s.cand }, x: s.x, y: s.y }));
            this.yieldDisplay = yieldDisplaySnap.map((y) => ({ ...y }));
            this.yieldPages = yieldPagesSnap.map((pg) => ({
                items: pg.items.map((y) => ({ ...y })), recipe: pg.recipe, reverseTemp: pg.reverseTemp,
            }));
            this.yieldIndex = yieldIndexSnap;
            this.yieldDisplayGhosted = yieldDisplayGhostedSnap;
            this.objCurrentRecipe = objRecipeSnap;
            this.reverseTemp = reverseTempSnap;
            this.spaceWarning = spaceWarningSnap;
            if (this.confirmHistory.length > historyLenSnap) this.confirmHistory.splice(historyLenSnap);
            this.host.onStatusChanged();
            return fail(reason, message, note);
        };

        try {
            const pool = preSortCandidates(this.inv, this.allStagedCandidates());
            const toolsUsed: CraftCandidate[] = [];
            const consumed: CraftCandidate[] = [];
            const res = this.validator.validate(r, pool, true, toolsUsed, consumed, {
                roll: Math.random,
                onUnsupported: (m) => this.host.noteUnsupported(m),
                materialize: true,
            });
            if (res.items.length === 0) {
                // Should not happen (preview matched), clean up any materialized stragglers.
                return rollback('validate-failed', '材料在确认时已不满足配方条件，未消耗任何物品。', false);
            }

            // --- Preflight tools & consumed & components before touching real items ---
            const consumedUidSet = new Set<number>();
            for (const c of consumed) if (c.uid != null) consumedUidSet.add(c.uid);
            const toolUidSet = new Set<number>();
            for (const c of toolsUsed) if (c.uid != null) toolUidSet.add(c.uid);

            for (const uid of toolUidSet) {
                const real = this.inv.items.get(uid);
                if (!real) return rollback('tool-missing', '工具实例已不存在，已取消制造。', false);
                // Check non-degrade Discharge(1,0,0) targets can be safely consumed and are not self.
                for (const cpId of real.def.chargeProfileIds) {
                    const cp = this.data.chargeProfiles.get(cpId);
                    if (!cp) continue;
                    const q = cp.perUse;
                    if (q <= 0) continue;
                    if (cp.degrade || q < 0) {
                        return rollback('discharge-unsupported', `工具 ${real.def.name} 的充能放电规则未支持，已取消制造且未修改物品。`);
                    }
                    if (cp.itemId === real.defId) {
                        return rollback('self-discharge-unsupported', `工具 ${real.def.name} 使用时会消耗自身，已安全阻止。`);
                    }
                    const descendants: number[] = [];
                    const collectDesc = (root: number) => {
                        const it = this.inv.items.get(root);
                        if (!it) return;
                        for (const cu of it.contents) {
                            descendants.push(cu);
                            collectDesc(cu);
                        }
                    };
                    collectDesc(real.uid);
                    const targets = descendants.filter((u) => this.inv.items.get(u)?.defId === cp.itemId);
                    for (const tu of targets.slice(0, q)) {
                        const blocker = this.inv.consumeBlocker(tu);
                        if (blocker) {
                            return rollback('discharge-blocked', `工具 ${real.def.name} 的电池/充能物不可安全移除（${blocker.reason}），已取消制造且未修改物品。`);
                        }
                    }
                }
            }

            // Compute component-transfer plan BEFORE consuming items.
            let transferUids: number[] = [];
            let targetYieldLeaderUid: number | null = null;
            // Placed-in-yield items (non-positive durability already replaced in Validate;
            // expand any residual <=0 defensively).
            const placedCandidates = res.items.filter((it) => it.durability > 0);
            const { placed: yieldLayout, sources: layoutSources } = this.layoutYieldItems(placedCandidates);
            const placedWithUids = yieldLayout.map((entry, idx) => ({ entry, source: layoutSources[idx] }));
            if (placedWithUids.length === 0) {
                return rollback('yield-overflow-preview', '产物预览无法放入产物栏，已取消制造且未消耗材料。', false);
            }
            const firstWithUids = placedWithUids.find((p) => p.source.uids && p.source.uids.length > 0);
            if (!firstWithUids) {
                return rollback('yield-not-materialized', '产物未生成实例，已取消制造且未消耗材料。');
            }

            // For component transfer original picks first yield item with m_vComponents.length > 0.
            if (r.transferComponents && r.reverse !== REVERSE_FALSE) {
                for (const pw of placedWithUids) {
                    const lead = pw.source.uids?.[0];
                    const inst = lead != null ? this.inv.items.get(lead) : undefined;
                    if (inst && inst.components.length > 0) { targetYieldLeaderUid = lead!; break; }
                }
                // Original fallback when a consumed item has no m_vComponents pushes the
                // consumed proxy itself (an invalid dangling proxy after consumption) ->
                // safely refuse instead of fabricating component data.
                for (const cc of consumed) {
                    if (cc.uid == null) continue;
                    const real = this.inv.items.get(cc.uid);
                    if (!real) continue;
                    if (real.components.length === 0) {
                        return rollback('components-missing', `组件转移配方所需材料 ${real.def.name} 无部件记录（非完整生成物品），已安全拒绝且未消耗任何物品。`, true);
                    }
                }
            }

            // Compute _loc11_ (component list after m_vDestroyed filtering) as real uids.
            if (r.transferComponents && r.reverse !== REVERSE_FALSE && targetYieldLeaderUid != null) {
                const poolList: number[] = [];
                for (const cc of consumed) {
                    if (cc.uid == null) continue;
                    const real = this.inv.items.get(cc.uid);
                    if (!real) continue;
                    for (const cu of real.components) poolList.push(cu);
                }
                // Filter out components matching strDestroyed ingredients.
                const filtered = poolList.filter((cuid) => {
                    const comp = this.inv.items.get(cuid);
                    if (!comp) return false;
                    for (const dIng of r.destroyed) {
                        if (ingredientMatches(this.data, dIng, comp.def)) return false;
                    }
                    return true;
                });
                transferUids = filtered;
            }

            // Compute sim broken tool info to know which real tools will be destroyed
            // (reuse sim of pre-use durability: useDegradeReal then discharge below mutates
            // durability identically to simToolInfo).
            const brokenToolUids = new Set<number>();
            for (const uid of toolUidSet) {
                const real = this.inv.items.get(uid);
                if (!real) continue;
                useDegradeReal(this.inv, uid);
                dischargeInstance(this.data, this.inv, uid, 1, 0, 0, true, (m) => this.host.noteUnsupported(m));
                if (real.durability <= 0) brokenToolUids.add(uid);
            }

            // Original removes broken tools from 205 / original slot/container and collects
            // their vItems into _loc2_. Also unstage them here.
            const deferredContents: number[] = [];
            const rehomeContentsToDeferred = (ownerUid: number) => {
                const owner = this.inv.items.get(ownerUid);
                if (!owner) return;
                for (const childUid of [...owner.contents]) {
                    this.inv.detachToUnplaced(childUid);
                    deferredContents.push(childUid);
                }
            };
            const rehomeComponentContents = (ownerUid: number) => {
                const owner = this.inv.items.get(ownerUid);
                if (!owner) return;
                for (const cu of owner.components) {
                    rehomeContentsToDeferred(cu);
                    rehomeComponentContents(cu);
                }
            };

            for (const uid of brokenToolUids) {
                rehomeContentsToDeferred(uid);
                rehomeComponentContents(uid);
                this.inv.destroyConsumedTree(uid);
            }

            // Detach transferred components from consumed parents (so they survive on new yield item),
            // rehome remaining component contents, then consume/destroy consumed real items.
            const consumedRealUids: number[] = [];
            for (const cc of consumed) {
                if (cc.uid == null) continue;
                const real = this.inv.items.get(cc.uid);
                if (!real) continue;
                rehomeContentsToDeferred(real.uid);
                for (const tu of transferUids) {
                    if (real.components.includes(tu)) this.inv.detachComponent(tu);
                }
                rehomeComponentContents(real.uid);
                this.inv.destroyConsumedTree(real.uid);
                consumedRealUids.push(real.uid);
            }

            // Materialize yield items to GROUND (slot 200) via real stack unit uids.
            const ground = this.inv.groundContainer(this.host.hexKey(), true)!;
            const outputUids: number[] = [];
            const outputIds: string[] = [];
            for (const pw of placedWithUids) {
                const src = pw.source;
                const uids = (src.uids ?? []).filter((u) => this.inv.items.has(u));
                if (uids.length === 0) continue;
                // Original Clone() before AddItemToSlot -> consume clone tree rolls on leader tree.
                consumeCloneTreeRolls(this.data, this.inv, uids[0], Math.random);
                for (const u of uids) {
                    const placedUnit = this.placeIntoGroundThenCamp(u, ground.uid);
                    outputUids.push(u);
                    const inst = this.inv.items.get(u);
                    if (inst) outputIds.push(inst.defId);
                    if (!placedUnit) {
                        this.inv.markUnplaced(u);
                        if (inst) this.host.message(`地面和营地没有足够空间放置 ${inst.def.name}。`, 0xffc600);
                    }
                }
            }

            // Replace target yield item's default components with transferred components
            // (m_vComponents = _loc11_ in ConfirmCraft).
            if (r.transferComponents && r.reverse !== REVERSE_FALSE && !res.reverseTemp && targetYieldLeaderUid != null && this.inv.items.has(targetYieldLeaderUid)) {
                const target = this.inv.items.get(targetYieldLeaderUid)!;
                for (const oldCu of [...target.components]) {
                    this.inv.detachComponent(oldCu);
                    this.disposeLooseComponentTree(oldCu, deferredContents);
                }
                for (const cu of transferUids) {
                    if (this.inv.items.has(cu)) this.inv.attachComponent(targetYieldLeaderUid, cu);
                }
            }

            // Spilled contents of consumed / broken items placed on ground then camp (line 3856 loop).
            for (const cu of deferredContents) {
                if (!this.inv.items.has(cu)) continue;
                const inst = this.inv.items.get(cu)!;
                if (!this.placeIntoGroundThenCamp(cu, ground.uid)) {
                    this.inv.markUnplaced(cu);
                    this.host.message(`地面和营地没有足够空间放置 ${inst.def.name}。`, 0xffc600);
                }
            }

            // Remove consumed and broken tools from staged 205 (others stay).
            this.staged = this.staged.filter((s) => {
                if (s.cand.uid != null && (consumedUidSet.has(s.cand.uid) || brokenToolUids.has(s.cand.uid))) return false;
                return true;
            });

            // AP cost: m_fMovesLeft -= m_fHours (no date advance / EndTurn, matching AS3).
            this.host.setMovesLeft(this.host.movesLeft() - r.hours);
            this.host.onStatusChanged();

            if (options.fault === 'apply-throw') throw Error('制造 apply 异常（故障注入）');
            if (options.fault === 'validate-fail') throw Error('制造校验失败（故障注入）');

            this.spaceWarning = '';
            this.yieldDisplay = yieldLayout;
            this.yieldDisplayGhosted = false; // non-ghosted items in yield box -> btnCraftClear shown
            this.objCurrentRecipe = r;
            this.reverseTemp = res.reverseTemp;

            const record = {
                recipeId: r.id,
                hours: r.hours,
                outputIds,
                outputUids,
                consumedUids: consumedRealUids,
                toolUids: [...toolUidSet].filter((u) => this.inv.items.has(u)),
            };
            this.confirmHistory.push(record);
            this.refreshAvailPool();
            return { ok: true, ...record };
        } catch (err) {
            return rollback('exception-rolled-back', `制造过程中出现异常，已完整回滚所有物品与状态：${String(err)}`);
        }
    }

    // ConfirmCraft AddItemToSlot(ground) -> fallback AddItemToSlot(grpCampSlot): returns true if placed.
    private placeIntoGroundThenCamp(uid: number, groundUid: number): boolean {
        if (!this.inv.items.has(uid)) return false;
        const r1 = this.inv.placeManyAuto(groundUid, [uid], { allowSub: false });
        if (r1.placed.includes(uid)) return true;
        const camp = this.inv.topItemInSlot(208);
        if (camp && camp.uid !== uid) {
            const r2 = this.inv.placeManyAuto(camp.uid, [uid], { allowSub: false });
            if (r2.placed.includes(uid)) return true;
        }
        return false;
    }

    private disposeLooseComponentTree(uid: number, deferredContents: number[]): void {
        const it = this.inv.items.get(uid);
        if (!it) return;
        for (const childUid of [...it.contents]) {
            this.inv.detachToUnplaced(childUid);
            deferredContents.push(childUid);
        }
        for (const cu of [...it.components]) {
            this.inv.detachComponent(cu);
            this.disposeLooseComponentTree(cu, deferredContents);
        }
        this.inv.consumeInstance(uid);
    }

    // ClearCraftYield (GUIInventory.as:3681-3692).
    clearCraftYield(): void {
        this.yieldDisplay = [];
        this.yieldDisplayGhosted = true;
        this.yieldPages = [];
        this.checkRecipe();
    }

    snapshot(): CraftSnapshot {
        const knownIds = this.host.knownRecipeIds();
        const knownRecipes = knownIds
            .map((id) => this.data.recipes.get(id))
            .filter((r): r is RecipeDef => !!r)
            .map((r) => ({ id: r.id, name: r.name }));
        const buttons = this.buttons();
        const cap = this.ingBoxCap();
        void cap;
        const staged = this.staged.map((s) => {
            const live = this.liveStagedCandidate(s.cand);
            const fp = candidateFootprint(live);
            return {
                key: live.key,
                uid: live.uid,
                defId: live.def.id,
                name: live.def.name,
                image: live.def.image,
                durability: live.durability,
                x: s.x,
                y: s.y,
                w: fp.w,
                h: fp.h,
                fromSkill: !!live.skillId,
            };
        });
        const availItems = (this.availPages[this.availPage] ?? []).map((a) => {
            const fp = candidateFootprint(a.cand);
            return {
                key: a.key,
                uid: a.cand.uid,
                defId: a.cand.def.id,
                name: a.cand.def.name,
                image: a.cand.def.image,
                durability: a.cand.durability,
                x: a.x,
                y: a.y,
                w: fp.w,
                h: fp.h,
                fromSkill: !!a.cand.skillId,
            };
        });
        const yieldItems = this.yieldDisplay.map((y) => {
            const fp = itemSize(y.def, { hasContents: y.hasContents });
            return {
                defId: y.defId,
                name: y.def.name,
                image: y.def.image,
                durability: y.durability,
                count: y.count,
                kind: y.kind,
                x: y.x,
                y: y.y,
                w: fp.w,
                h: fp.h,
            };
        });
        const knownPageEnd = this.recipeFirstIndex + QUICK_RECIPES_PER_PAGE;
        return {
            open: this.open,
            mode: this.mode,
            availPage: this.availPage,
            availPageCount: this.availPages.length,
            recipeFirstIndex: this.recipeFirstIndex,
            yieldIndex: this.yieldIndex,
            yieldPageCount: this.yieldPages.length,
            yieldPageRecipes: this.yieldPages.map((pg) => pg.recipe.id),
            yieldPageReverse: this.yieldPages.map((pg) => pg.reverseTemp),
            staged,
            availItems,
            yieldItems,
            recipeName: buttons.yieldTitle,
            currentRecipeId: this.objCurrentRecipe ? this.objCurrentRecipe.id : null,
            reverseTemp: this.reverseTemp,
            buttons,
            spaceWarning: this.spaceWarning,
            yieldPrevAlive: this.yieldIndex > 0,
            yieldNextAlive: this.yieldIndex < this.yieldPages.length - 1,
            prevAlive: this.mode === 'avail' ? this.availPage > 0 : this.recipeFirstIndex > 0,
            nextAlive: this.mode === 'avail'
                ? this.availPage < this.availPages.length - 1
                : knownPageEnd < knownIds.length,
            knownRecipes,
            campSourceIncluded: true,
            lastFailure: this.lastFailure,
            confirmHistory: this.confirmHistory.map((h) => ({ ...h, outputIds: [...h.outputIds], outputUids: [...h.outputUids], consumedUids: [...h.consumedUids], toolUids: [...h.toolUids] })),
        };
    }
}
