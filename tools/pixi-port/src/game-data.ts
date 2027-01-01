import type { DataHandler } from './data-handler';
import { buildCreatureData, type CreatureData } from './creature-data';
import { parseBattleMoves, type BattleMoveDef } from './battle-runtime';

export type ItemDef = {
    id: string;
    group: number;
    sub: number;
    name: string;
    desc: string;
    weight: number;
    image: string;
    capacities: { w: number; h: number }[];
    possessConditions: { slot: number | null; condition: number }[];
    equipConditions: { slot: number; condition: number }[];
    useConditions: { slot: number | null; condition: number }[];
    spriteList: { slot: number; image: string }[];
    imageNames: string[];
    imageUsage: [number, number];
    equipSlots: { slot: number; stored: number; full: number }[];
    useSlots: number[];
    formatId: number;
    contentIds: number[];
    properties: number[];
    slotDepth: number;
    stackLimit: number;
    sounds: string[];
    durability: number;
    degradePerHour: number;
    degradePerEquipHour: number;
    degradePerUse: number;
    monetaryValue: number;
    descAlt: string;
    socketLocked: boolean;
    treasureId: number;
    componentId: number;
    condId: number;
    monetaryValueAlt: number;
    degradeTreasureIds: number[];
    chargeProfileIds: number[];
    degrades: boolean;
    ignoreSubGroupWhenStacking: boolean;
    dischargeTime?: boolean;
    dischargeHex?: boolean;
    dischargeEquip?: boolean;
    // camptypes.xml base modifiers in condition-394 field order:
    // [m_fSleepAwareness, m_fVisibility, WetTempAdjustMod, m_fHealPerHourMod, fSleepQuality].
    campBaseMods?: number[];
};

export type ResponseRule = {
    raw: string;
    requirements: { id: string; amount: number; isItem: boolean }[];
    hasIngredients: boolean;
    output: number;
    chance: number;
    charges: [number, number, number];
    complexity: number;
};

export type EncounterRow = {
    id: number;
    name: string;
    desc: string;
    image: string;
    type: number;
    itemsId: number;
    treasureId: number;
    removeTreasureId: number;
    removeUsed: boolean;
    price: number;
    lootChance: number;
    accidentChance: number;
    creatureChance: number;
    loot: number[];
    accidents: number[];
    teleportRange: number;
    creatureId: number;
    removeCreatures: boolean;
    teleport: { x: number; y: number };
    conditionsRaw: number[];
    minimapHexes: { x: number; y: number; label: string; flag: number }[];
    responsesRaw: string;
    responses: ResponseRule[];
    preconditions: number[];
    raw: Record<string, string>;
};

export type TreasureEntry = { id: string; chance: number; amountMin: number; amountMax: number };
export type TreasureGroupData = {
    name: string;
    aTreasures?: string;
    groups: TreasureEntry[][];
    bNested: boolean;
    bSuppress: boolean;
    bIdentify: boolean;
};
export type IngredientDef = { id: number; name: string; requiredProps: number[]; forbidProps: number[] };

// DataHandler.ParseRecipes / Recipe.as (m_nID 1-based -> m_vRecipes[id - 1]).
export type RecipeDef = {
    id: number;
    name: string; // strType + ' - ' + strName (Recipe.m_strName)
    secretName: string;
    tools: Map<number, number>; // ingredientId -> required count (strTools order)
    consumed: Map<number, number>; // ingredientId -> required count
    destroyed: number[]; // strDestroyed comma-separated ingredient IDs
    outputTreasureId: number; // nTreasureID
    tempTreasureId: number; // nTempTreasureID (3 = none -> m_bOutputTemp=false)
    hours: number; // fHours
    reverse: number; // nReverse: 0 REVERSE_FALSE, 1 REVERSE_TRUE, 2 REVERSE_TOOLS
    hiddenId: number; // nHiddenID (AddRecipe redirects to hidden recipe id)
    identify: boolean; // bIdentify
    transferComponents: boolean; // bTransferComponents
    alsoTry: number[]; // vAlsoTry recipe IDs (used by QuickRecipe only)
    degradeOutput: boolean; // bDegradeOutput
    typeName: string; // strType
    scrap: boolean; // bScrap != '0' -> creates 9.<id> hint item
    complexity: number; // sum of tool counts + sum of consumed counts
};
export type ChargeProfileDef = {
    id: number;
    itemId: string;
    perUse: number;
    perHour: number;
    perHourEquipped: number;
    perHex: number;
    degrade: boolean;
};
export type ConditionDef = {
    id: number;
    name: string;
    desc: string;
    fieldNames: string[];
    modifiers: number[];
    stackable: boolean;
    fatal: boolean;
    permanent: boolean;
    removePostCombat: boolean;
    duration: number;
    display: boolean;
    displayOther: boolean;
    displayGameOver: boolean;
    colorIndex: number;
    effects: { method: string; params: string[] }[];
    // PlayerCondition.m_vIDNext: signed condition IDs, "0"/"" entries filtered out.
    idNext: number[];
    chanceNext: number[];
    resetTimer: boolean; // bResetTimer -> m_bReset
    removeAll: boolean; // bRemoveAll -> m_bRemoveAll
    thresholds: { stack: number; conditions: number[] }[]; // aThresholds
};
export type HexTypeDef = {
    id: number;
    code: number;
    name: string;
    desc: string;
    terrainCost: number;
    vizLimiter: number;
    vizIncrease: number;
    passable: boolean;
    lightLevels: number[];
    condIds: number[];
    defaultCampId: number;
    scavengeInitialId: number;
    scavengeItemsIdPerHour: number;
    treasureId: number;
    campItems: number;
    minRange: number;
    maxRange: number;
};
export type MapDef = { id: number; name: string; def: string };
export type TriggerRow = {
    id: number;
    name: string;
    encounterId: number;
    chance: number;
    locBased: boolean;
    dateBased: boolean;
    hexBased: boolean;
    unique: boolean;
    aiPassable: boolean;
    area: { x: number; y: number; radius: number };
    hexTypes: number[];
    dateMin: string;
    dateMax: string;
};
export type OwnedItem = { id: string; count: number };
export type BarterHexDef = { id: number; x: number; y: number; buys: boolean; treasureId: number };

export type GameData = {
    gameVars: Map<string, string>;
    creatures: CreatureData;
    battleMoves: BattleMoveDef[];
    items: Map<string, ItemDef>;
    conditions: Map<number, ConditionDef>;
    baseConditions: number[];
    triggers: TriggerRow[];
    treasures: Map<string, TreasureGroupData>;
    encounters: Map<number, EncounterRow>;
    ingredients: Map<number, IngredientDef>;
    recipes: Map<number, RecipeDef>;
    recipesSorted: RecipeDef[];
    chargeProfiles: Map<number, ChargeProfileDef>;
    headlines: string[];
    recipeHintIds: Set<number>;
    recipeIds: Set<number>;
    nRecipesLoaded: number;
    budget: number;
    skills: ItemDef[];
    flaws: ItemDef[];
    skillById: (id: string) => ItemDef | undefined;
    treasureIds: (id: number | string) => string[];
    encounterName: (id: number) => string;
    barterHexes: BarterHexDef[];
    hexTypes: Map<number, HexTypeDef>;
    mapDefs: MapDef[];
    playerBase: { movesPerTurn: number; image: string; name: string };
    capacityPx: (itemId: string, zoom: number) => { w: number; h: number };
};

export function parseTreasureGroups(aTreasures: string | undefined): TreasureEntry[][] {
    if (!aTreasures) return [];
    return aTreasures
        .split(',')
        .filter((group) => group !== '')
        .map((group) =>
            group
                .split('|')
                .map((raw) => {
                    const parts = raw.split('x');
                    const id = (parts[0] ?? '').trim();
                    const chance = Number(parts[1] ?? 0);
                    const range = (parts[2] ?? '0').split('-');
                    const amountMin = Number(range[0] ?? 0);
                    const amountMax = range.length > 1 ? Number(range[1]) : amountMin;
                    return { id, chance, amountMin, amountMax: Math.max(amountMin, amountMax) };
                })
                .filter((entry) => entry.id !== ''),
        );
}

function parseTreasureIds(aTreasures: string | undefined): string[] {
    if (!aTreasures) return [];
    return aTreasures
        .split(',')
        .map((entry) => entry.split('x')[0].trim())
        .filter((id) => id !== '' && id !== '0.0');
}

function parseCapacities(value: string | undefined): { w: number; h: number }[] {
    if (!value) return [];
    return value
        .split(',')
        .filter(Boolean)
        .map((entry) => {
            const [w, h] = entry.split('x').map(Number);
            return { w, h };
        })
        .filter((c) => Number.isFinite(c.w) && Number.isFinite(c.h));
}

function parseEquipSlots(value: string | undefined, usage: [number, number]): { slot: number; stored: number; full: number }[] {
    if (!value) return [];
    return value
        .split(',')
        .filter((entry) => entry.trim() !== '')
        .map((entry) => {
            const parts = entry.split('=');
            const slot = Number(parts[0]);
            let stored: number;
            let full: number;
            if (parts.length === 1) {
                stored = usage[0];
                full = usage[0];
            } else if (parts.length === 2) {
                stored = Number(parts[1]);
                full = usage[1];
            } else {
                stored = Number(parts[1]);
                full = Number(parts[2]);
            }
            return {
                slot: Number.isFinite(slot) ? slot : -1,
                stored: Number.isFinite(stored) ? stored : 0,
                full: Number.isFinite(full) ? full : 0,
            };
        })
        .filter((entry) => entry.slot >= 0);
}

function parseSpriteList(value: string | undefined): { slot: number; image: string }[] {
    if (!value) return [];
    return value
        .split(',')
        .filter(Boolean)
        .map((entry) => {
            const [slotRaw, image = ''] = entry.split('=');
            return { slot: Number(slotRaw), image };
        })
        .filter((entry) => Number.isFinite(entry.slot) && entry.image !== '');
}

// Encounter.MinimapStrToArray: "xXy=label=flag,..." (x is the separator).
function parseMinimapHexes(value: string | undefined): { x: number; y: number; label: string; flag: number }[] {
    if (!value) return [];
    const parts = value.split(',');
    if (parts[0] === '') return [];
    return parts.map((part) => {
        const eq = part.split('=');
        const xy = eq[0].split('x');
        const x = Number(xy[0]);
        const y = Number(xy[1]);
        const label = eq[1] ?? '';
        const flag = eq.length > 2 ? Number(eq[2]) : 1;
        return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0, label, flag: Number.isFinite(flag) ? flag : 1 };
    });
}

function parsePossess(value: string | undefined): { slot: number | null; condition: number }[] {
    if (!value) return [];
    const result: { slot: number | null; condition: number }[] = [];
    for (const entry of value.split(',')) {
        if (!entry) continue;
        const [slotRaw, condRaw] = entry.split('=');
        const slot = slotRaw === '' ? null : Number(slotRaw);
        const condition = Number(condRaw);
        if (Number.isFinite(condition)) result.push({ slot, condition });
    }
    return result;
}

export function parseResponses(aResponses: string | undefined): ResponseRule[] {
    if (!aResponses) return [];
    return aResponses
        .split(',')
        .filter((raw) => raw !== '')
        .map((raw) => {
            const [left, right = ''] = raw.split('=');
            const requirements = (left ? left.split('+') : []).map((entry) => {
                const parts = entry.split('x');
                const id = (parts[0] ?? '').trim();
                return { id, amount: Number(parts[1] ?? 1), isItem: id.includes('.') };
            });
            const parts = right.split('x');
            const output = Number(parts[0] ?? 0);
            const chance = Number(parts[1] ?? 1);
            const charges: [number, number, number] =
                parts.length === 5 ? [Number(parts[2]), Number(parts[3]), Number(parts[4])] : [0, 0, 0];
            let complexity = 0;
            for (const req of requirements) {
                if (req.id !== '') complexity += req.amount;
            }
            complexity += charges[0] + charges[1] + charges[2];
            return {
                raw,
                requirements,
                hasIngredients: requirements.some((req) => req.id !== '' && !req.isItem),
                output,
                chance,
                charges,
                complexity,
            };
        });
}

function parsePreconditions(value: string | undefined): number[] {
    if (!value) return [];
    return value
        .split(',')
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isFinite(n) && n !== 0);
}

function parseConditionEffects(value: string | undefined): number[] {
    if (!value) return [];
    return value
        .split(',')
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isFinite(n));
}

export function buildGameData(dh: DataHandler): GameData {
    const rows = (name: string) => dh.tableRows[name] ?? [];
    const gameVars = new Map<string, string>();
    for (const row of rows('gamevars')) gameVars.set(row.strName, row.strValue);

    const items = new Map<string, ItemDef>();
    for (const row of rows('itemtypes')) {
        const id = `${row.nGroupID}.${row.nSubgroupID}`;
        const imageNames = (row.vImageList ?? '')
            .split(',')
            .map((name) => name.trim())
            .filter(Boolean);
        const rawUsage = (row.vImageUsage ?? '')
            .split(',')
            .map((part) => Number(part.trim()));
        const imageUsage: [number, number] = [
            Number.isFinite(rawUsage[0]) ? rawUsage[0] : 0,
            Number.isFinite(rawUsage[1]) ? rawUsage[1] : 0,
        ];
        const properties = (row.vProperties ?? '')
            .split(',')
            .map((part) => Number(part.trim()))
            .filter(Number.isFinite);
        const durability = Number(row.fDurability);
        const stackLimit = Number(row.nStackLimit);
        items.set(id, {
            id,
            group: Number(row.nGroupID),
            sub: Number(row.nSubgroupID),
            name: row.strName ?? '',
            desc: row.strDesc ?? '',
            weight: Number(row.fWeight ?? 0),
            image: imageNames[0] ?? '',
            capacities: parseCapacities(row.aCapacities),
            possessConditions: parsePossess(row.aPossessConditions),
            equipConditions: parsePossess(row.aEquipConditions)
                .filter((entry): entry is { slot: number; condition: number } => entry.slot !== null),
            useConditions: parsePossess(row.aUseConditions),
            spriteList: parseSpriteList(row.vSpriteList),
            imageNames,
            imageUsage,
            equipSlots: parseEquipSlots(row.vEquipSlots, imageUsage),
            useSlots: (row.vUseSlots ?? '')
                .split(',')
                .map((part) => Number(part.trim()))
                .filter(Number.isFinite),
            formatId: Number(row.nFormatID ?? 0) || 0,
            contentIds: (row.aContentIDs ?? '')
                .split(',')
                .map((part) => Number(part.trim()))
                .filter(Number.isFinite),
            properties,
            slotDepth: Number(row.nSlotDepth ?? 0) || 0,
            stackLimit: Number.isFinite(stackLimit) && stackLimit > 1 ? stackLimit : 1,
            sounds: (row.aSounds ?? '')
                .split(',')
                .map((part) => part.trim())
                .filter(Boolean),
            durability: Number.isFinite(durability) && durability > 0 ? durability : 1,
            degradePerHour: Number(row.fDegradePerHour ?? 0) || 0,
            degradePerEquipHour: Number(row.fEquipDegradePerHour ?? 0) || 0,
            degradePerUse: Number(row.fDegradePerUse ?? 0) || 0,
            monetaryValue: Number(row.fMonetaryValue ?? 0) || 0,
            descAlt: row.strDescAlt ?? '',
            socketLocked: row.bSocketLocked === '1',
            treasureId: Number(row.nTreasureID ?? 0) || 0,
            componentId: Number(row.nComponentID ?? 0) || 0,
            condId: Number(row.nCondID ?? 0) || 0,
            monetaryValueAlt: Number(row.fMonetaryValueAlt ?? 0) || 0,
            degradeTreasureIds: (row.vDegradeTreasureIDs ?? '')
                .split(',')
                .filter(Boolean)
                .map(Number),
            chargeProfileIds: (row.strChargeProfiles ?? '')
                .split(',')
                .filter(Boolean)
                .map(Number)
                .filter(Number.isFinite),
            degrades: false,
            ignoreSubGroupWhenStacking: properties.includes(88),
        });
        const it = items.get(id)!;
        it.degrades =
            it.degradePerHour !== 0 ||
            it.degradePerEquipHour !== 0 ||
            (it.degradePerUse > 0 && it.degradePerUse < 1);
    }

    const conditions = new Map<number, ConditionDef>();
    for (const row of rows('conditions')) {
        const id = Number(row.id);
        const fieldNames = (row.aFieldNames ?? '').split(',');
        const rawModifiers = (row.aModifiers ?? '').split(',');
        conditions.set(id, {
            id,
            name: row.strName ?? '',
            desc: (row.strDesc ?? '').replace(/<us>/gi, '你'),
            fieldNames,
            modifiers: fieldNames.map((_, i) => {
                const value = Number(rawModifiers[i]);
                return Number.isFinite(value) ? value : 0;
            }),
            stackable: row.bStackable === '1',
            fatal: row.bFatal === '1',
            permanent: row.bPermanent === '1',
            removePostCombat: row.bRemovePostCombat === '1',
            duration: Number(row.fDuration ?? 0) || 0,
            display: row.bDisplay === '1',
            displayOther: row.bDisplayOther === '1',
            displayGameOver: row.bDisplayGameOver === '1',
            colorIndex: Number(row.nColor ?? 0) || 0,
            effects: (row.aEffects ?? '')
                .split(';')
                .filter((part) => part.includes('='))
                .map((part) => {
                    const eq = part.indexOf('=');
                    const method = part.slice(0, eq);
                    const params = part.slice(eq + 1).split(',').map((p) => p.trim());
                    return { method, params };
                }),
            idNext: (row.vIDNext ?? '')
                .split(',')
                .filter((part) => part !== '' && part !== '0')
                .map(Number)
                .filter(Number.isFinite),
            chanceNext: (row.vChanceNext ?? '')
                .split(',')
                .filter((part) => part !== '')
                .map(Number),
            resetTimer: row.bResetTimer === '1',
            removeAll: row.bRemoveAll === '1',
            thresholds: (row.aThresholds ?? '')
                .split(';')
                .filter((part) => part.includes('='))
                .map((part) => {
                    const [stackRaw, listRaw] = part.split('=');
                    return {
                        stack: Number(stackRaw),
                        conditions: (listRaw ?? '').split(',').filter((v) => v !== '').map(Number),
                    };
                }),
        });
    }

    // Player extends Creature(creature 23); Creature.Initialize adds every base
    // condition whose chance roll succeeds (all entries below have chance 1).
    const baseConditions: number[] = [];
    const playerCreature = rows('creatures').find((row) => row.id === '23');
    const playerBase = {
        movesPerTurn: Number(playerCreature?.nMovesPerTurn ?? 5),
        image: playerCreature?.strImg ?? 'Person.png',
        name: playerCreature?.strNamePublic ?? '你',
    };
    for (const entry of (playerCreature?.vBaseConditions ?? '').split(',')) {
        if (!entry) continue;
        const [idRaw, chanceRaw] = entry.split('=');
        const id = Number(idRaw);
        const chance = Number(chanceRaw ?? 1);
        if (Number.isFinite(id) && chance >= 1) baseConditions.push(id);
    }

    const triggers: TriggerRow[] = rows('encountertriggers').map((row) => {
        const [ax, ay, radius] = (row.aArea ?? '0,0,0').split(',').map(Number);
        return {
            id: Number(row.id),
            name: row.strName ?? '',
            encounterId: Number(row.nEncounterID ?? 0),
            chance: Number(row.fChance ?? 0),
            locBased: row.bLocBased !== '0',
            dateBased: row.bDateBased !== '0',
            hexBased: row.bHexBased !== '0',
            unique: row.bUnique !== '0',
            aiPassable: row.bAIPassable !== '0',
            area: { x: Number.isFinite(ax) ? ax : 0, y: Number.isFinite(ay) ? ay : 0, radius: Number.isFinite(radius) ? radius : 0 },
            hexTypes: (row.aHexTypes ?? '')
                .split(',')
                .map(Number)
                .filter(Number.isFinite),
            dateMin: row.dateMin ?? '',
            dateMax: row.dateMax ?? '',
        };
    });

    const hexTypes = new Map<number, HexTypeDef>();
    for (const row of rows('hextypes')) {
        // FlxHexTile.index = DataHandler.GetHexType(index) array slot: map code
        // n selects hextypes.xml row id n+1 (terrain 0 -> 海洋 id 1).
        const id = Number(row.id);
        const code = id - 1;
        hexTypes.set(code, {
            id,
            code,
            name: row.strName ?? '',
            desc: row.strDesc ?? '',
            terrainCost: Number(row.nTerrainCost ?? 0),
            vizLimiter: Number(row.nVizLimiter ?? 0),
            vizIncrease: Number(row.nVizIncrease ?? 0),
            passable: row.bPassable === '1',
            lightLevels: (row.vLightLevels ?? '').split(',').map(Number),
            condIds: (row.vCondIDs ?? '').split(',').map(Number).filter((n) => Number.isFinite(n) && n > 0),
            defaultCampId: Number(row.nDefaultCampID ?? 0),
            scavengeInitialId: Number(row.nScavengeInitialID ?? 0),
            scavengeItemsIdPerHour: Number(row.nScavengeItemsIDPerHour ?? 0),
            treasureId: Number(row.nTreasureID ?? 0) || 0,
            campItems: Number(row.nCampItems ?? 0) || 0,
            minRange: Number(row.nMinRange ?? 0),
            maxRange: Number(row.nMaxRange ?? 0),
        });
    }

    const mapDefs: MapDef[] = rows('maps').map((row) => ({
        id: Number(row.id),
        name: row.strName ?? '',
        def: row.strDef ?? '',
    }));

    const treasures = new Map<string, TreasureGroupData>();
    for (const row of rows('treasuretable')) {
        treasures.set(row.id, {
            name: row.strName ?? '',
            aTreasures: row.aTreasures ?? '',
            groups: parseTreasureGroups(row.aTreasures),
            bNested: row.bNested === '1',
            bSuppress: row.bSuppress === '1',
            bIdentify: row.bIdentify === '1',
        });
    }

    // DataHandler.ParseCampTypes: each camptypes row clones item 12.1 and
    // overrides subgroup, strDesc, image 0, nTreasureID and aCapacities.
    const baseCamp = items.get('12.1');
    if (baseCamp) {
        for (const row of rows('camptypes')) {
            const sub = Number(row.id);
            const id = '12.' + sub;
            const imageNames = [...baseCamp.imageNames];
            if (row.vImageList) imageNames[0] = row.vImageList;
            items.set(id, {
                ...baseCamp,
                id,
                sub,
                desc: row.strDesc ?? '',
                image: imageNames[0] ?? baseCamp.image,
                imageNames,
                capacities: parseCapacities(row.aCapacities),
                treasureId: Number(row.nTreasureID ?? 0) || 0,
                campBaseMods: [
                    Number(row.m_fAlertness ?? 0) || 0,
                    Number(row.m_fVisibility ?? 0) || 0,
                    Number(row.WetTempAdjustMod ?? 0) || 0,
                    Number(row.m_fHealPerHourMod ?? 0) || 0,
                    Number(row.fSleepQuality ?? 0) || 0,
                ],
            });
        }
    }

    const barterHexes: BarterHexDef[] = rows('barterhexes').map((row) => ({
        id: Number(row.id),
        x: Number(row.nX ?? 0) || 0,
        y: Number(row.nY ?? 0) || 0,
        buys: row.bBuys === '1',
        treasureId: Number(row.nRestockTreasureID ?? 3) || 3,
    }));

    const ingredients = new Map<number, IngredientDef>();
    for (const row of rows('ingredients')) {
        const id = Number(row.nID);
        const list = (v: string | undefined) =>
            (v ?? '')
                .split('&')
                .map((p) => Number(p.trim()))
                .filter((n) => Number.isFinite(n) && n !== 0);
        ingredients.set(id, {
            id,
            name: row.strName ?? '',
            requiredProps: list(row.strRequiredProps),
            forbidProps: list(row.strForbidProps),
        });
    }
    const chargeProfiles = new Map<number, ChargeProfileDef>();
    for (const row of rows('chargeprofiles')) {
        chargeProfiles.set(Number(row.nID), {
            id: Number(row.nID),
            itemId: row.strItemID ?? '',
            perUse: Number(row.fPerUse ?? 0) || 0,
            perHour: Number(row.fPerHour ?? 0) || 0,
            perHourEquipped: Number(row.fPerHourEquipped ?? 0) || 0,
            perHex: Number(row.fPerHex ?? 0) || 0,
            degrade: row.bDegrade === '1',
        });
    }
    // Item.Initialize (src/Item.as:138-157) sets discharge flags from charge profile rates.
    for (const it of items.values()) {
        it.dischargeTime = it.chargeProfileIds.some((id) => (chargeProfiles.get(id)?.perHour ?? 0) !== 0);
        it.dischargeHex = it.chargeProfileIds.some((id) => (chargeProfiles.get(id)?.perHex ?? 0) !== 0);
        it.dischargeEquip = it.chargeProfileIds.some((id) => (chargeProfiles.get(id)?.perHourEquipped ?? 0) !== 0);
    }
    const headlines = rows('headlines')
        .sort((a, b) => Number(a.id) - Number(b.id))
        .map((r) => r.strHeadline ?? '');
    // DataHandler.ParseRecipes: hint items 9.<nID> exist when bScrap is not "0".
    const recipeRows = rows('recipes');
    const recipeHintIds = new Set<number>();
    const recipeIds = new Set<number>();
    for (const row of recipeRows) recipeIds.add(Number(row.nID));
    for (const row of recipeRows) {
        const scrap = row.bScrap;
        if (scrap !== '0') recipeHintIds.add(Number(row.nID));
    }
    const maxRecipeId = recipeRows.reduce((m, r) => Math.max(m, Number(r.nID) || 0), 0);
    const nRecipesLoaded = recipeRows.length;
    void maxRecipeId;
    const parseAmountPairs = (raw: string | undefined, sep: string): Map<number, number> => {
        const map = new Map<number, number>();
        if (!raw) return map;
        for (const part of raw.split(sep)) {
            if (!part) continue;
            const bits = part.split('x');
            const amount = Number(bits[0]);
            const ingId = Number(bits[1]);
            if (Number.isFinite(amount) && Number.isFinite(ingId)) map.set(ingId, amount);
        }
        return map;
    };
    // DataHandler.ParseRecipes: synthesize Item clone for 9.<id> from 9.0 template
    // when bScrap != '0', with m_bIgnoreSubGroupWhenStacking = true.
    const hintTemplate = items.get('9.0');
    if (hintTemplate) {
        for (const subId of recipeHintIds) {
            const key = `9.${subId}`;
            if (!items.has(key)) {
                items.set(key, {
                    ...hintTemplate,
                    id: key,
                    sub: subId,
                    ignoreSubGroupWhenStacking: true,
                });
            }
        }
    }
    const recipes = new Map<number, RecipeDef>();
    for (const row of recipeRows) {
        const id = Number(row.nID);
        const tools = parseAmountPairs(row.strTools, '+');
        const consumed = parseAmountPairs(row.strConsumed, '+');
        const destroyed: number[] = [];
        for (const part of (row.strDestroyed ?? '').split(',')) {
            if (part.trim() === '') continue;
            const v = Number(part.trim());
            if (Number.isFinite(v)) destroyed.push(v);
        }
        const alsoTry: number[] = [];
        for (const part of (row.vAlsoTry ?? '').split(',')) {
            if (part.trim() === '') continue;
            const v = Number(part.trim());
            if (Number.isFinite(v)) alsoTry.push(v);
        }
        let complexity = 0;
        for (const v of tools.values()) complexity += v;
        for (const v of consumed.values()) complexity += v;
        recipes.set(id, {
            id,
            name: `${row.strType ?? ''} - ${row.strName ?? ''}`,
            secretName: row.strSecretName ?? '',
            tools,
            consumed,
            destroyed,
            outputTreasureId: Number(row.nTreasureID) || 0,
            tempTreasureId: Number(row.nTempTreasureID) || 0,
            hours: Number(row.fHours ?? 0) || 0,
            reverse: Number(row.nReverse ?? 0) || 0,
            hiddenId: Number(row.nHiddenID ?? 0) || 0,
            identify: row.bIdentify === '1',
            transferComponents: row.bTransferComponents === '1',
            alsoTry,
            degradeOutput: row.bDegradeOutput === '1',
            typeName: row.strType ?? '',
            scrap: (row.bScrap ?? '1') !== '0',
            complexity,
        });
    }
    const recipesSorted = [...recipes.values()]
        .sort((a, b) => a.id - b.id)
        .sort((a, b) => (a.complexity > b.complexity ? -1 : a.complexity < b.complexity ? 1 : 0));
    const treasureIds = (id: number | string): string[] => {
        const data = treasures.get(String(id));
        if (!data) return [];
        return data.groups.flatMap((group) => group.map((entry) => entry.id)).filter((id) => id.includes('.'));
    };

    const encounters = new Map<number, EncounterRow>();
    for (const row of rows('encounters')) {
        const id = Number(row.id);
        const [tx, ty] = (row.ptTeleport ?? '0,0').split(',').map(Number);
        encounters.set(id, {
            id,
            name: row.strName ?? '',
            desc: row.strDesc ?? '',
            image: row.strImg ?? '',
            type: Number(row.nType ?? 0),
            itemsId: Number(row.nItemsID ?? 0),
            treasureId: Number(row.nTreasureID ?? 0),
            removeTreasureId: Number(row.nRemoveTreasureID ?? 0),
            removeUsed: row.bRemoveUsed === '1',
            price: Number(row.fPrice ?? 0),
            lootChance: Number(row.fLootChance ?? 0) || 0,
            accidentChance: Number(row.fAccidentChance ?? 0) || 0,
            creatureChance: Number(row.fCreatureChance ?? 0) || 0,
            loot: (row.vLoot ?? '')
                .split(',')
                .filter((p) => p.trim() !== '')
                .map(Number)
                .filter(Number.isFinite),
            accidents: (row.vAccidents ?? '')
                .split(',')
                .filter((p) => p.trim() !== '')
                .map(Number)
                .filter(Number.isFinite),
            teleportRange: Number(row.nTeleportRange ?? 0) || 0,
            creatureId: Number(row.nCreatureID ?? 0) || 0,
            removeCreatures: row.bRemoveCreatures === '1',
            teleport: { x: Number.isFinite(tx) ? tx : 0, y: Number.isFinite(ty) ? ty : 0 },
            conditionsRaw: parseConditionEffects(row.aConditions),
            minimapHexes: parseMinimapHexes(row.aMinimapHexes),
            responsesRaw: row.aResponses ?? '',
            responses: parseResponses(row.aResponses),
            preconditions: parsePreconditions(row.aPreConditions),
            raw: row,
        });
    }

    const byId = (id: string) => items.get(id);
    const budget = Number(gameVars.get('nSkillPoints') ?? 0);
    // DM.Initialize: DataHandler.GetTreasure(587) = available skills,
    // DataHandler.GetTreasure(588) = available traits/flaws.
    const skills = treasureIds(587)
        .map((id) => byId(id))
        .filter((item): item is ItemDef => !!item && item.group === 91);
    const flaws = treasureIds(588)
        .map((id) => byId(id))
        .filter((item): item is ItemDef => !!item && item.group === 96);

    return {
        gameVars,
        creatures: buildCreatureData(dh.tableRows),
        battleMoves: parseBattleMoves(rows('battlemoves')),
        items,
        conditions,
        baseConditions,
        triggers,
        treasures,
        encounters,
        ingredients,
        recipes,
        recipesSorted,
        chargeProfiles,
        headlines,
        recipeHintIds,
        recipeIds,
        nRecipesLoaded,
        budget,
        skills,
        flaws,
        skillById: byId,
        treasureIds,
        encounterName: (id: number) => encounters.get(id)?.name ?? '',
        barterHexes,
        hexTypes,
        mapDefs,
        playerBase,
        capacityPx: (itemId: string, zoom: number) => {
            const def = byId(itemId);
            const cap = def?.capacities[0];
            return cap ? { w: cap.w * 10 * zoom, h: cap.h * 10 * zoom } : { w: 0, h: 0 };
        },
    };
}

export type PoolItem = { id: string; desc?: string; image?: string };

// PlayerResponse.Validate for item-only responses (the cryo chain uses no
// ingredients). Returns the matched subset of the candidate pool.
export function validateResponseItems<T extends { id: string }>(
    rule: ResponseRule,
    pool: T[],
): { ok: boolean; matched: T[] } {
    const remaining = new Map<string, number>();
    for (const req of rule.requirements) {
        if (!req.isItem) continue;
        remaining.set(req.id, (remaining.get(req.id) ?? 0) + req.amount);
    }
    const matched: T[] = [];
    for (const item of pool) {
        const left = remaining.get(item.id) ?? 0;
        if (left > 0) {
            remaining.set(item.id, left - 1);
            matched.push(item);
        }
    }
    let ok = !rule.hasIngredients;
    for (const left of remaining.values()) if (left > 0) ok = false;
    return { ok, matched };
}

export function preconditionsOk(rule: ResponseRule, encounter: EncounterRow | undefined, activeConditions: Set<number>): boolean {
    if (!encounter) return false;
    for (const cond of encounter.preconditions) {
        if (cond > 0 && !activeConditions.has(cond)) return false;
        if (cond < 0 && activeConditions.has(-cond)) return false;
    }
    return true;
}

// TreasureGroup.GenerateTreasure (flags false): one roll per comma group,
// chance accumulation within '|' alternatives, amount = min + round(rand * (max-min)).
export function generateTreasure(data: GameData, id: number | string, rng: () => number = Math.random): OwnedItem[] {
    const treasure = data.treasures.get(String(id));
    if (!treasure) return [];
    const result: OwnedItem[] = [];
    for (const group of treasure.groups) {
        const roll = rng();
        let acc = 0;
        let picked: TreasureEntry | null = null;
        for (const entry of group) {
            acc += entry.chance;
            if (roll < acc) {
                picked = entry;
                break;
            }
        }
        if (!picked) continue;
        const amount = picked.amountMin + Math.round(rng() * (picked.amountMax - picked.amountMin));
        if (amount <= 0) continue;
        if (!picked.id.includes('.')) {
            for (let i = 0; i < amount; i++) result.push(...generateTreasure(data, picked.id, rng));
        } else if (data.items.has(picked.id)) {
            const existing = result.find((item) => item.id === picked!.id);
            if (existing) existing.count += amount;
            else result.push({ id: picked.id, count: amount });
        }
    }
    return result;
}

// Creature.Initialize base conditions + skill/flaw aPossessConditions for slots
// 213 (traits) / 214 (skills) and slot-less entries. Returns ordered entries.
export function initialConditionIds(data: GameData, skillIds: string[], traitIds: string[]): { added: number[]; removed: number[] } {
    const added: number[] = [...data.baseConditions];
    const removed: number[] = [];
    const apply = (ids: string[], slot: number) => {
        for (const id of ids) {
            const def = data.skillById(id);
            if (!def) continue;
            for (const entry of def.possessConditions) {
                if (entry.slot !== null && entry.slot !== slot) continue;
                if (entry.condition > 0) added.push(entry.condition);
                else if (entry.condition < 0) removed.push(-entry.condition);
            }
        }
    };
    apply(skillIds, 214);
    apply(traitIds, 213);
    return { added, removed };
}

export function activeConditionsFromSelection(data: GameData, skillIds: string[], traitIds: string[]): Set<number> {
    const { added, removed } = initialConditionIds(data, skillIds, traitIds);
    const active = new Set<number>(added);
    for (const id of removed) active.delete(id);
    return active;
}
