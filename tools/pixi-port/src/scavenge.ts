import type { GameData, EncounterRow, ItemDef, ResponseRule, IngredientDef } from './game-data';
import { hexDistance } from './world-core';
import { isChargedProfiles, chargeSupplyForInstance } from './loot';

// DM constants (src/DM.as:87-92, Encounter.as)
export const DMC_CENTER = { x: 57, y: 192 };
export const DMC_RADIUS = 20;
export const DMCHexes = [13];
export const DM_REWARD_THRESHOLD_MS = 4 * 60 * 1000;
export const DM_REWARD_PENALTY_MS = 0.5 * 60 * 1000;
export const MAX_SCAVENGE_ITEMS = 5;

// FlxHexTile.SetHexType + FlxHexmap.loadHexMap: tile.code is FlxHexTile.index.
export function hexDmcCoefficient(tile: { code: number; col: number; row: number }): number {
    if (DMCHexes.includes(tile.code)) return 1;
    let coeff = hexDistance(DMC_CENTER, { x: tile.col, y: tile.row }) / DMC_RADIUS;
    if (coeff > 1) coeff = 1;
    return coeff * coeff;
}

export type RefreshPoolState<T> = { sites: T[]; updated: number | null };

// FlxHexTile.UpdateScavengeItems site-pool portion (after bScavenged ground loot).
// param2 corresponds to UpdateScavengeItems' second argument (true when called
// from MapUtils.GetVisibleHexes / PlayState.UpdateVisibility).
export function refreshScavengePool<T>(
    pool: RefreshPoolState<T>,
    hour: number,
    param2: boolean,
    passable: boolean,
    coefficient: number,
    generate: (initial: boolean) => T[],
    roll: () => number,
): RefreshPoolState<T> {
    const gateRoll = roll(); // Math.random() drawn before the gate check (line 470).
    if (param2 === false || !passable || pool.sites.length >= MAX_SCAVENGE_ITEMS || gateRoll > coefficient) {
        return pool;
    }
    if (pool.updated == null) {
        pool.updated = hour;
        pool.sites.push(...generate(true));
    } else {
        const elapsed = hour - pool.updated;
        if (elapsed >= 1) {
            const capped = elapsed > 300 ? 300 : elapsed;
            let remaining = capped;
            while (remaining > 0) {
                if (roll() <= coefficient) {
                    const batch = generate(false);
                    if (pool.sites.length < MAX_SCAVENGE_ITEMS) pool.sites.push(...batch);
                }
                remaining--;
            }
            pool.updated = hour;
        }
    }
    return pool;
}

export type ScavItemRef = {
    key: string; // unique identity in pool/selection
    id: string; // IDString (def.id)
    def: ItemDef;
    uid?: number; // InventorySystem uid for real items (player/ground/site)
    isSkill?: boolean;
    isToken?: boolean; // 90.10 response token from nItemsID (92)
    isSite?: boolean; // m_vScavengeItems item
    supply: Map<string, { count: number; durability: number }>; // charge supply
};

export type ScavengeRuleCtx = {
    activeConditions: Set<number>;
    money: number;
    hasCondition: (id: number) => boolean;
};

// Encounter.PreconditionsOK(creature)
export function targetPreconditionsOk(target: EncounterRow | undefined, ctx: ScavengeRuleCtx): boolean {
    if (!target) return false;
    if (target.price > 0 && ctx.money < target.price) return false;
    for (const cond of target.preconditions) {
        const present = ctx.activeConditions.has(Math.abs(cond));
        if (cond > 0 && !present) return false;
        if (cond < 0 && present) return false;
    }
    return true;
}

export function ingredientItemMatches(ing: IngredientDef, def: ItemDef): boolean {
    for (const p of ing.requiredProps) if (!def.properties.includes(p)) return false;
    for (const p of ing.forbidProps) if (def.properties.includes(p)) return false;
    return true;
}

export function ruleIsFree(rule: ResponseRule): boolean {
    const itemsLeft = rule.requirements.filter((r) => r.isItem).reduce((s, r) => s + r.amount, 0);
    const ingCount = rule.requirements.filter((r) => !r.isItem && r.id !== '').length;
    return itemsLeft === 0 && ingCount === 0;
}

function itemChargedForRule(data: GameData, ref: ScavItemRef, rule: ResponseRule): boolean {
    return isChargedProfiles(data, ref.def.chargeProfileIds, ref.supply, rule.charges[0], rule.charges[1], rule.charges[2]);
}

// PlayerResponse.Validate(creature, param2, param3 matched vector).
// Supports explicit item IDs and Ingredient property rules (with distinct-item
// amount feasibility) and IsCharged checks on the underlying item's charges.
export function validatePlayerResponse(
    data: GameData,
    rule: ResponseRule,
    pool: ScavItemRef[],
    ctx: ScavengeRuleCtx,
): { ok: boolean; matched: ScavItemRef[] } {
    const target = data.encounters.get(rule.output);
    if (!targetPreconditionsOk(target, ctx)) return { ok: false, matched: [] };

    const matched: ScavItemRef[] = [];
    const matchedKeys = new Set<string>();
    let itemsLeft = 0;
    const itemReqs = rule.requirements.filter((r) => r.isItem && r.id !== '');
    const remaining: number[] = [];
    for (const req of itemReqs) {
        itemsLeft += req.amount;
        remaining.push(req.amount);
    }

    for (const item of pool) {
        // AS3 m_aItemIDs.indexOf(IDString) picks the first matching item slot.
        let idx = -1;
        for (let i = 0; i < itemReqs.length; i++) {
            if (itemReqs[i].id === item.id) { idx = i; break; }
        }
        if (idx >= 0 && remaining[idx] > 0 && itemChargedForRule(data, item, rule)) {
            remaining[idx] -= 1;
            itemsLeft -= 1;
            if (!matchedKeys.has(item.key)) {
                matchedKeys.add(item.key);
                matched.push(item);
            }
        }
    }

    const ingReqs = rule.requirements.filter((r) => !r.isItem && r.id !== '');
    let ingOk = true;
    const ingMatched: ScavItemRef[] = [];
    if (ingReqs.length > 0) {
        const candidatesPerReq: ScavItemRef[][] = [];
        for (const req of ingReqs) {
            const ing = data.ingredients.get(Number(req.id));
            if (!ing) {
                ingOk = false;
                candidatesPerReq.push([]);
                continue;
            }
            const matches = pool.filter((item) => ingredientItemMatches(ing, item.def) && itemChargedForRule(data, item, rule));
            candidatesPerReq.push(matches);
            for (const m of matches) if (!ingMatched.some((x) => x.key === m.key)) ingMatched.push(m);
        }
        const slots: number[] = [];
        ingReqs.forEach((_req, i) => {
            for (let n = 0; n < ingReqs[i].amount; n++) slots.push(i);
        });
        const assignSlots = (slotIdx: number, usedKeys: Set<string>): boolean => {
            if (slotIdx >= slots.length) return true;
            const list = candidatesPerReq[slots[slotIdx]] ?? [];
            let tried = 0;
            for (const candidate of list) {
                if (usedKeys.has(candidate.key)) continue;
                usedKeys.add(candidate.key);
                if (assignSlots(slotIdx + 1, usedKeys)) return true;
                usedKeys.delete(candidate.key);
                if (++tried > 64) break;
            }
            return false;
        };
        if (ingOk) {
            ingOk = assignSlots(0, new Set());
        }
        for (const m of ingMatched) {
            if (!matchedKeys.has(m.key)) {
                matchedKeys.add(m.key);
                matched.push(m);
            }
        }
    }

    return { ok: itemsLeft <= 0 && ingOk, matched };
}

export type ScavengeOption = { key: string; id: string; desc: string; ref: ScavItemRef; rule: ResponseRule };

// GUIInventory.UpdateEncounterItems pool -> response box options.
export function buildResponseOptions(data: GameData, responses: ResponseRule[], pool: ScavItemRef[], ctx: ScavengeRuleCtx): ScavengeOption[] {
    const options: ScavengeOption[] = [];
    const seen = new Set<string>();
    for (const rule of responses) {
        const target = data.encounters.get(rule.output);
        if (!target || !targetPreconditionsOk(target, ctx)) continue;
        const { ok, matched } = validatePlayerResponse(data, rule, pool, ctx);
        if (!ok) continue;
        for (const m of matched) {
            if (seen.has(m.key)) continue;
            seen.add(m.key);
            options.push({ key: m.key, id: m.id, desc: target.name, ref: m, rule });
        }
    }
    return options;
}

// Encounter.HandleResponse default branch (used for TYPE_NORMAL encounters and
// HandleScavengeResponse's early non-scavenge branch). Also generates target
// m_vTreasure and m_vRemoveTreasure in HandleResponse (side effects via hooks).
export function resolveNormalResponseRule(
    data: GameData,
    responses: ResponseRule[],
    selected: ScavItemRef[],
    ctx: ScavengeRuleCtx,
    roll: () => number,
): { rule: ResponseRule | null; matched: ScavItemRef[]; targetId: number } {
    let maxComplexity = -1;
    const candidates: { rule: ResponseRule; matched: ScavItemRef[] }[] = [];
    for (const rule of responses) {
        const { ok, matched } = validatePlayerResponse(data, rule, selected, ctx);
        if (!ok) continue;
        if (rule.complexity > maxComplexity) {
            candidates.length = 0;
            candidates.push({ rule, matched });
            maxComplexity = rule.complexity;
        } else if (rule.complexity === maxComplexity) {
            candidates.push({ rule, matched });
        }
    }
    let accumulated = 0;
    for (const candidate of candidates) {
        if (roll() < accumulated + candidate.rule.chance) {
            return { rule: candidate.rule, matched: candidate.matched, targetId: candidate.rule.output };
        }
        accumulated += candidate.rule.chance;
    }
    // HandleResponse initializes _loc5_ = 1 (DM.m_nNullEnc).
    return { rule: null, matched: [], targetId: 1 };
}

export type UsedToolCharge = { ref: ScavItemRef; uses: number; hours: number; hexes: number };

export type ScavengePreviewResult = {
    branch: 'scavenge' | 'normal';
    // For branch === 'normal', the outcome encounter id of normal HandleResponse.
    normalTargetId?: number;
    previewName: string; // m_strName of HandleResponse result (what txtEncResponse shows)
    defaultTargetId: number;
    lootChanceTemp: number;
    accidentChanceTemp: number;
    creatureChanceTemp: number;
    bonusLoot: number[];
    bonusAccidents: number[];
    bonusConditionsRaw: number[];
    usedCharges: UsedToolCharge[]; // m_dictUsedItems entries (dedup by underlying item)
};

export function lightScale(lightLevel: number, minLightLevel: number): number {
    let scale = 1;
    if (lightLevel < minLightLevel) scale = lightLevel / minLightLevel;
    return scale;
}

// HandleScavengeResponse preview phase (lines 466-523) and common tail (630-635).
// param2=false never rolls outcomes, never mutates site pools, never adds 99.
export function computeScavengePreview(
    data: GameData,
    enc: EncounterRow,
    selected: ScavItemRef[],
    ctx: ScavengeRuleCtx & { lightLevel: number; minLightLevel: number; dmcCoeff: number },
    normalRunner: (matchedPool: ScavItemRef[], usedSoFar: UsedToolCharge[]) => { targetId: number },
): ScavengePreviewResult {
    const scale = lightScale(ctx.lightLevel, ctx.minLightLevel);
    let loot = enc.lootChance * scale;
    let accident = enc.accidentChance * (2 - scale);
    let creature = enc.creatureChance * (2 - scale);
    const bonusLoot: number[] = [];
    const bonusAccidents: number[] = [];
    const bonusConditionsRaw: number[] = [];
    const seenRules = new Set<ResponseRule>();
    // m_dictUsedItems dictionary: keyed by underlying proxy item; later rule overwrites value.
    const usedMap = new Map<string, UsedToolCharge>();
    const usedOrder: string[] = [];

    let defaultTargetId = 1; // DM.m_nNullEnc initial _loc3_

    for (const rule of enc.responses) {
        if (ruleIsFree(rule)) {
            defaultTargetId = rule.output;
            continue;
        }
        if (seenRules.has(rule)) continue;
        const { ok, matched } = validatePlayerResponse(data, rule, selected, ctx);
        if (!ok) continue;
        seenRules.add(rule);
        for (const m of matched) {
            // Original checks m_objProxy != null (clones have proxy to real item).
            // Our refs for real items and skills have underlying targets; tokens without uid also proxy to themselves.
            const key = m.uid != null ? 'uid:' + m.uid : m.key;
            if (!usedMap.has(key)) usedOrder.push(key);
            usedMap.set(key, { ref: m, uses: rule.charges[0], hours: rule.charges[1], hexes: rule.charges[2] });
        }
        const target = data.encounters.get(rule.output);
        if (!target) {
            // Validate already required target to exist for preconditions; safe guard.
            continue;
        }
        for (const c of target.conditionsRaw) bonusConditionsRaw.push(c);
        if (target.type !== 1) {
            const normal = normalRunner(matched, usedOrder.map((k) => usedMap.get(k)!));
            // Lines 506-510: base chances without bonus/dmc, then early return BEFORE line 630 rename.
            const normalTarget = data.encounters.get(normal.targetId);
            return {
                branch: 'normal',
                normalTargetId: normal.targetId,
                previewName: normalTarget?.name ?? '',
                defaultTargetId: normal.targetId,
                lootChanceTemp: enc.lootChance * scale,
                accidentChanceTemp: enc.accidentChance * (2 - scale),
                creatureChanceTemp: enc.creatureChance * (2 - scale),
                bonusLoot,
                bonusAccidents,
                bonusConditionsRaw,
                usedCharges: usedOrder.map((k) => usedMap.get(k)!),
            };
        }
        loot += target.lootChance;
        accident += target.accidentChance;
        creature += target.creatureChance;
        bonusLoot.push(...target.loot);
        bonusAccidents.push(...target.accidents);
    }

    loot *= ctx.dmcCoeff;
    creature *= ctx.dmcCoeff;
    // AS3 calls this.RangeCap(temp) WITHOUT assigning the return value (lines 521-523):
    // stored temp chances are intentionally NOT clamped (samples confirm >1 / <0 values).

    const defaultTarget = data.encounters.get(defaultTargetId);
    void defaultTarget;
    return {
        branch: 'scavenge',
        // Line 630: _loc3_.m_strName = this.m_strName (overrides default clone's name).
        previewName: enc.name,
        defaultTargetId,
        lootChanceTemp: loot,
        accidentChanceTemp: accident,
        creatureChanceTemp: creature,
        bonusLoot,
        bonusAccidents,
        bonusConditionsRaw,
        usedCharges: usedOrder.map((k) => usedMap.get(k)!),
    };
}

export type ScavengeRollOutcome = {
    // Resulting encounter clone info (HandleScavengeResponse outcome object).
    targetId: number;
    isCloneOf: number;
    name: string; // line 630 sets m_strName = this.m_strName
    desc: string;
    descBase: string;
    image: string;
    conditionsRaw: number[]; // includes pushed 99 and _loc7_ bonus conditions
    treasureId: number; // m_nTreasureID on outcome
    treasureRootUids: number[]; // m_vTreasure leaders
    treasureUnitUids: number[]; // all units for placement
    treasureStacks: number[][];
    removeIds: string[];
    usedCharges: UsedToolCharge[];
    outcomeType: number; // outcome.m_nType
    guaranteedReward: boolean;
    accidentId: number | null;
    foundLoot: boolean;
    creatureAlert: boolean;
    removeSiteUid: number | null; // m_objScavLoc removed from hex m_vScavengeItems
    removedSiteFromPool: boolean; // whether indexOf found it (session applies splice)
    lastRewardDeltaOrReset: { lastRewardMs: number };
    scavengeEncId: number;
};

export type ScavengeRollCtx = ScavengeRuleCtx & {
    lightLevel: number;
    minLightLevel: number;
    dmcCoeff: number;
    campItemsOnTile: number; // hextype nCampItems (max camp sites on hex)
    campCountOnTile?: number; // current m_vCampItems.length
    nowMs: number;
    lastRewardMs: number;
    roll: () => number;
    // Injected loot generator (wraps generateTreasureLoot on InventorySystem).
    generateLoot: (tableId: number, flags: { param1: boolean; param2: boolean }) => { roots: number[]; allTopUids: number[]; stacks: number[][] };
    rootGroupOf: (uid: number) => number; // item nGroupID lookup by uid for camp group 12 check
    scavLocUid: number | null; // GUIInventory.m_objScavLoc
    sitePoolContainsUid: (uid: number) => boolean; // m_vScavengeItems.indexOf >= 0
};

// HandleScavengeResponse with param2 = true (lines 524-629 + 630-635).
// Also models accident creature branch text; AI creature spawning (CreateTension /
// m_tilHome changes) is reported via the returned creatureAlert flag so the
// session can mark it explicitly unimplemented rather than faking creatures.
export function computeScavengeRollOutcome(data: GameData, enc: EncounterRow, preview: ScavengePreviewResult, ctx: ScavengeRollCtx): ScavengeRollOutcome {
    const defaultTarget = data.encounters.get(preview.defaultTargetId) ?? data.encounters.get(40) ?? data.encounters.get(1)!;

    let outcomeTarget = defaultTarget;
    let outcomeImage = enc.image; // free response clone sets m_strImg = this.m_strImg
    let outcomeDesc = defaultTarget.desc; // m_strDescBase on clone
    const descBaseDefault = defaultTarget.desc;
    let conditionsRaw = [...defaultTarget.conditionsRaw];
    let treasureId = 3; // line 524
    let treasureRoots: number[] = [];
    let treasureUnits: number[] = [];
    let treasureStacks: number[][] = [];
    let treasureGeneratedNow = false; // m_vTreasure non-empty (or assigned)

    let lastRewardMs = ctx.lastRewardMs;
    const guaranteed = (ctx.nowMs - lastRewardMs) * ctx.dmcCoeff > DM_REWARD_THRESHOLD_MS;
    let skipAccident = false;
    if (enc.accidents.length > 0 && enc.accidents[0] === 1) skipAccident = true;
    let accidentId: number | null = null;
    let foundLoot = false;

    const combineLoot = (param2: boolean) => {
        const allStacks: number[][] = [];
        const main = ctx.generateLoot(enc.loot[0] ?? 3, { param1: true, param2 });
        allStacks.push(...main.stacks);
        for (const bonusTable of preview.bonusLoot) {
            // Original iterates raw m_vBonusLoot (including 3) without filtering.
            const bonus = ctx.generateLoot(bonusTable, { param1: true, param2 });
            allStacks.push(...bonus.stacks);
        }
        treasureStacks = allStacks;
        treasureRoots = allStacks.map((s) => s[0]).filter((u) => u !== undefined);
        treasureUnits = allStacks.flat();
        treasureGeneratedNow = true;
    };

    if (guaranteed) {
        treasureId = enc.loot[0] ?? 3;
        combineLoot(true);
        lastRewardMs = ctx.nowMs;
    } else if (!skipAccident && ctx.roll() < preview.accidentChanceTemp) {
        const pool = [...enc.accidents, ...preview.bonusAccidents];
        const idx = pool.length > 0 ? Math.floor(ctx.roll() * pool.length) : 0;
        const accId = pool[idx];
        const accEncounter = accId !== undefined ? data.encounters.get(accId) : undefined;
        accidentId = accEncounter ? accEncounter.id : null;
        if (accEncounter) {
            outcomeTarget = accEncounter;
            outcomeImage = accEncounter.image; // Clone keeps accident's strImg
            outcomeDesc = accEncounter.desc; // clone m_strDesc
            conditionsRaw = [...accEncounter.conditionsRaw];
            treasureId = accEncounter.treasureId; // clone m_nTreasureID
            treasureRoots = [];
            treasureUnits = [];
            treasureStacks = [];
            treasureGeneratedNow = false; // m_vTreasure empty on fresh Clone
        }
        lastRewardMs -= DM_REWARD_PENALTY_MS;
    } else {
        const rollValue = ctx.roll(); // DM.Rand(RAND_FLAT)
        if (rollValue < preview.lootChanceTemp) {
            treasureId = enc.loot[0] ?? 3;
            combineLoot(false);
        } else {
            lastRewardMs -= DM_REWARD_PENALTY_MS;
        }
    }

    let desc = outcomeDesc;
    const treasureCount = treasureRoots.length;
    if (treasureGeneratedNow && treasureCount > 0) {
        desc = '你发现了一些东西！';
        if (treasureCount > 1) desc += '\n(查看物品菜单去看看它是什么)';
        // Encounter.as lines 576-583: group 12 item and m_vCampItems.length < nCampItems.
        let hasCampGroupItem = false;
        for (const uid of treasureRoots) {
            if (ctx.rootGroupOf(uid) === 12) { hasCampGroupItem = true; break; }
        }
        if (hasCampGroupItem && (ctx.campCountOnTile ?? 0) < ctx.campItemsOnTile) {
            desc += '\n\n你找到了一个露营地！';
        }
    } else {
        // Note: for accident clones m_vTreasure.length is 0 here, so "这次什么也没找到" is appended
        // even when the accident later drops items from its own nTreasureID (exact AS3 behavior).
        if (desc !== '') desc += '\n\n';
        desc += '这次什么也没找到。';
    }

    let creatureAlert = false;
    if (ctx.roll() < preview.creatureChanceTemp) {
        // Creature AI not simulated -> no nearby AICreature home reassignment; CreateTension unimplemented.
        creatureAlert = true;
        desc += '\n\n你的行动可能警醒了附近的生物！';
    }

    // Lines 621-622: push 99 then concat _loc7_ bonus conditions onto outcome m_aConditions.
    conditionsRaw = [...conditionsRaw, 99, ...preview.bonusConditionsRaw];

    // Line 630: m_strName = this.m_strName.
    const outcomeName = enc.name;

    let removeSiteUid: number | null = null;
    let removedSiteFromPool = false;
    if (ctx.scavLocUid != null && ctx.sitePoolContainsUid(ctx.scavLocUid)) {
        removeSiteUid = ctx.scavLocUid;
        removedSiteFromPool = true;
    }

    return {
        targetId: outcomeTarget.id,
        isCloneOf: outcomeTarget.id,
        name: outcomeName,
        desc,
        descBase: outcomeTarget.desc || descBaseDefault,
        image: outcomeImage,
        conditionsRaw,
        treasureId,
        treasureRootUids: treasureRoots,
        treasureUnitUids: treasureUnits,
        treasureStacks,
        removeIds: [],
        usedCharges: preview.usedCharges,
        outcomeType: outcomeTarget.type,
        guaranteedReward: guaranteed,
        accidentId,
        foundLoot: treasureGeneratedNow && treasureCount > 0,
        creatureAlert,
        removeSiteUid,
        removedSiteFromPool,
        lastRewardDeltaOrReset: { lastRewardMs },
        scavengeEncId: enc.id,
    };
}

// Utility type re-export to keep import used by callers.
export type ChargeSupply = ReturnType<typeof chargeSupplyForInstance>;
