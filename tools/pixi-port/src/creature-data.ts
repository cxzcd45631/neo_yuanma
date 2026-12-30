// Creature, faction, creature-source, attack-mode and forbidden-hex tables from
// XML rows (DataHandler.ParseCreatures / ParseCreatureSources / ParseFactions /
// ParseForbiddenHexes / ParseAttackModes). All IDs are raw XML IDs (no mod remap).

export type AttackModeDef = {
    id: number;
    name: string;
    image: string;
    range: number;
    damageCut: number;
    damageBlunt: number;
    morale: number;
    type: number;
    chargeProfileIds: number[];
    penetration: number;
    attackerConditions: [number, number][]; // vAttackerConditions: applied on hit, NOT ammo prerequisites
    transfer: boolean; // bTransfer
};

export type CreatureTemplateDef = {
    id: number; // m_nID (creatures.xml id)
    namePrivate: string; // strName -> m_strNamePrivate
    namePublic: string; // strNamePublic -> m_strNamePublic
    image: string; // strImg
    movesPerTurn: number; // nMovesPerTurn
    treasureId: number; // nTreasureID (starting equipment treasure table)
    faction: number; // nFaction (m_nFaction)
    attackModeIds: number[]; // vAttackModes (base attack modes added in Initialize)
    baseConditions: [number, number][]; // vBaseConditions [condId, chance], duplicates kept
    corpseId: number; // nCorpseID
    activities: string[]; // vActivities (split by ',', not trimmed in AS3)
    encounterIds: number[]; // vEncounterIDs (m_vEncounterIDs)
};

export type SourceCreatureDef = {
    id: number; // m_vCreatureTable key (1-based)
    name: string;
    x: number;
    y: number;
    creatureId: number; // creatures.xml template id
    min: number; // m_nMin
    max: number; // m_nMax
    weight: number; // m_fWeight
};

export type CreatureData = {
    templatesList: (CreatureTemplateDef | undefined)[]; // index id-1 (m_aCreatures)
    templates: Map<number, CreatureTemplateDef>;
    sourcesList: (SourceCreatureDef | undefined)[]; // index id-1 (m_vCreatureTable)
    sources: Map<number, SourceCreatureDef>;
    baseFactions: Map<number, Map<number, number>>; // DataSet.m_dictFactions initial
    attackModes: Map<number, AttackModeDef>;
    baseForbidden: Map<string, number>; // base m_dictForbiddenHexes ("x,y" -> 1)
    barterCoords: { x: number; y: number; buys: boolean }[]; // barterhexes.xml rows (shop tiles)
    itemAttackModes: Map<string, [number, number][]>; // item defId -> [slotIndex, attackModeId]
    triggerAiPassable: Map<number, boolean>; // encounter trigger id -> bAIPassable
};

function num(s: string | undefined, fallback = 0): number {
    const n = Number(s);
    return Number.isFinite(n) ? n : fallback;
}

function int(s: string | undefined, fallback = 0): number {
    return Math.trunc(num(s, fallback));
}

function idList(s: string | undefined): number[] {
    if (!s) return [];
    return s
        .split(',')
        .filter((part) => part !== '')
        .map((part) => int(part, 0))
        .filter((n) => Number.isFinite(n));
}

export function buildCreatureData(tableRows: Record<string, Record<string, string>[]>): CreatureData {
    const rows = (t: string) => tableRows[t] ?? [];

    const attackModes = new Map<number, AttackModeDef>();
    for (const r of rows('attackmodes')) {
        const id = int(r.id);
        attackModes.set(id, {
            id,
            name: r.strName ?? '',
            image: r.strIMG ?? '',
            range: num(r.nRange, 1),
            damageCut: num(r.fDamageCut, 0),
            damageBlunt: num(r.fDamageBlunt, 0),
            morale: num(r.fMorale, 0),
            type: int(r.nType, 0),
            chargeProfileIds: idList(r.strChargeProfiles),
            penetration: num(r.nPenetration, 0),
            attackerConditions: (r.vAttackerConditions ?? '').split(',').filter(Boolean).map((pair) => {
                const [idRaw, chanceRaw] = pair.split('x');
                return [num(idRaw, NaN), num(chanceRaw, NaN)] as [number, number];
            }).filter(([id, chance]) => Number.isFinite(id) && Number.isFinite(chance)),
            transfer: r.bTransfer === '1',
        });
    }

    const templatesList: (CreatureTemplateDef | undefined)[] = [];
    const templates = new Map<number, CreatureTemplateDef>();
    for (const r of rows('creatures')) {
        const id = int(r.id);
        const baseConditions: [number, number][] = [];
        for (const pair of (r.vBaseConditions ?? '').split(',')) {
            if (!pair) continue;
            const [k, v] = pair.split('=');
            if (k == null || k === '') continue;
            const cid = int(k, NaN);
            const chance = num(v, NaN);
            if (Number.isFinite(cid) && Number.isFinite(chance)) baseConditions.push([cid, chance]);
        }
        const def: CreatureTemplateDef = {
            id,
            namePrivate: r.strName ?? '',
            namePublic: r.strNamePublic ?? '',
            image: r.strImg ?? '',
            movesPerTurn: int(r.nMovesPerTurn, 1),
            treasureId: int(r.nTreasureID, 3),
            faction: int(r.nFaction, 0),
            attackModeIds: idList(r.vAttackModes),
            baseConditions,
            corpseId: int(r.nCorpseID, 3),
            activities: (r.vActivities ?? '').split(','),
            encounterIds: idList(r.vEncounterIDs),
        };
        templates.set(id, def);
        templatesList[id - 1] = def; // ParseCreatures: m_aCreatures[_loc12_ - 1] = template
    }

    const sourcesList: (SourceCreatureDef | undefined)[] = [];
    const sources = new Map<number, SourceCreatureDef>();
    for (const r of rows('creaturesources')) {
        const id = int(r.id);
        const def: SourceCreatureDef = {
            id,
            name: r.strName ?? '',
            x: int(r.nX),
            y: int(r.nY),
            creatureId: int(r.nCreatureID),
            min: int(r.nMin, 1),
            max: int(r.nMax, 1),
            weight: num(r.fWeight, 1),
        };
        sources.set(id, def);
        sourcesList[id - 1] = def; // ParseCreatureSources: m_vCreatureTable[_loc6_ - 1]
    }

    const baseFactions = new Map<number, Map<number, number>>();
    for (const r of rows('factions')) {
        const id = int(r.id);
        const dict = new Map<number, number>();
        for (const pair of (r.dictFactions ?? '').split(',')) {
            if (!pair) continue;
            const [k, v] = pair.split('=');
            if (k == null || k === '') continue;
            dict.set(int(k), num(v));
        }
        baseFactions.set(id, dict);
    }

    const baseForbidden = new Map<string, number>();
    for (const r of rows('forbiddenhexes')) {
        baseForbidden.set(`${int(r.nX)},${int(r.nY)}`, 1);
    }

    const barterCoords: { x: number; y: number; buys: boolean }[] = [];
    for (const r of rows('barterhexes')) {
        barterCoords.push({ x: int(r.nX), y: int(r.nY), buys: r.bBuys === '1' });
    }

    const itemAttackModes = new Map<string, [number, number][]>();
    for (const r of rows('itemtypes')) {
        const raw = r.aAttackModes ?? '';
        if (!raw) continue;
        const list: [number, number][] = [];
        for (const pair of raw.split(',')) {
            const [a, b] = pair.split('=');
            if (a == null || b == null) continue;
            list.push([int(a), int(b)]);
        }
        if (list.length > 0) itemAttackModes.set(`${int(r.nGroupID)}.${int(r.nSubgroupID)}`, list);
    }

    const triggerAiPassable = new Map<number, boolean>();
    for (const r of rows('encountertriggers')) {
        triggerAiPassable.set(int(r.id), r.bAIPassable === '1');
    }

    return {
        templatesList,
        templates,
        sourcesList,
        sources,
        baseFactions,
        attackModes,
        baseForbidden,
        barterCoords,
        itemAttackModes,
        triggerAiPassable,
    };
}
