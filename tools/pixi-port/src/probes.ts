import type { GameData } from './game-data';
import { InventorySystem, type InventoryHost } from './inventory';
import { generateTreasureLoot } from './loot';
import { computeScavengePreview, refreshScavengePool, type ScavItemRef, type RefreshPoolState } from './scavenge';
import { initialConditionIds } from './game-data';

function makeIsolatedInv(data: GameData): InventorySystem {
    const host: InventoryHost = {
        addCondition: () => {},
        removeCondition: () => {},
        message: () => {},
        noteUnsupported: () => {},
        onInventoryChanged: () => {},
    };
    return new InventorySystem((id) => data.items.get(id), host);
}

type PlainDrop = {
    id: string;
    n: number;
    condition: number;
    identified: boolean;
    description: string;
    wears: boolean;
    inside: PlainDrop[];
};

function serializeInside(inv: InventorySystem, containerUid: number, wornSet: Set<number>, depth = 0): PlainDrop[] {
    if (depth > 16) return [];
    const container = inv.items.get(containerUid);
    if (!container) return [];
    // Group stack members sharing (offsetX, offsetY) preserving first-appearance order.
    const groups = new Map<string, number[]>();
    for (const uid of container.contents) {
        const inst = inv.items.get(uid);
        if (!inst) continue;
        const key = inst.offsetX + ',' + inst.offsetY;
        let arr = groups.get(key);
        if (!arr) { arr = []; groups.set(key, arr); }
        arr.push(uid);
    }
    const out: PlainDrop[] = [];
    for (const uids of groups.values()) {
        const inst = inv.items.get(uids[0])!;
        out.push({
            id: inst.defId,
            n: uids.length,
            condition: inst.durability,
            identified: inst.identified,
            description: inst.desc,
            wears: wornSet.has(inst.uid),
            inside: serializeInside(inv, inst.uid, wornSet, depth + 1),
        });
    }
    return out;
}

function percent(v: number): number {
    return Math.min(100, Math.max(0, Math.round(v * 100)));
}

export function createScavengeProbes(getData: () => GameData | null) {
    return {
        // FlxHexTile.UpdateScavengeItems site-pool timeline against search-refresh.json.
        runRefreshTimeline(steps: { hour: number; visible?: boolean; passable?: boolean; take?: number }[]) {
            const pool: RefreshPoolState<string> = { sites: [], updated: null };
            const out: { sites: string[]; updated: number | null }[] = [];
            for (const step of steps) {
                const { hour, visible = true, passable = true, take = 0 } = step;
                pool.sites.splice(0, take);
                refreshScavengePool(pool, hour, visible, passable, 1, (initial) => (initial ? ['103.11'] : ['103.3']), Math.random);
                out.push({ sites: pool.sites.slice(), updated: pool.updated });
            }
            return out;
        },

        // HandleScavengeResponse preview against search-preview.json (420 rows).
        runSearchPreview(rows: { encounter: number; period: number; light: number; minimum: number; coefficient: number; items: string[] }[]) {
            const data = getData();
            if (!data) return [];
            return rows.map((row) => {
                const enc = data.encounters.get(row.encounter);
                const skills = row.items.filter((id) => id.startsWith('91.'));
                const initConds = initialConditionIds(data, skills, []);
                const active = new Set<number>([...data.baseConditions, ...initConds.added]);
                for (const id of initConds.removed) active.delete(id);
                const refs: ScavItemRef[] = row.items.map((id, i) => {
                    const def = data.items.get(id)!;
                    const supply = new Map<string, { count: number; durability: number }>();
                    if (id === '34.1' || id === '102.3') supply.set('10.3', { count: 1, durability: 1 });
                    return { key: id + ':' + i, id, def, isSkill: id.startsWith('91.'), supply };
                });
                const p = computeScavengePreview(
                    data,
                    enc!,
                    refs,
                    {
                        activeConditions: active,
                        money: 0,
                        hasCondition: (id) => active.has(id),
                        lightLevel: row.light,
                        minLightLevel: row.minimum,
                        dmcCoeff: row.coefficient,
                    },
                    (matched) => {
                        // Non-scavenge branch preview: find first matching normal output deterministically.
                        for (const r of enc!.responses) {
                            const t = data.encounters.get(r.output);
                            if (t && t.type !== 1 && r.requirements.length === 0) return { targetId: r.output };
                        }
                        void matched;
                        return { targetId: 1 };
                    },
                );
                return {
                    loot: percent(p.lootChanceTemp),
                    safe: percent(1 - p.accidentChanceTemp),
                    quiet: percent(1 - p.creatureChanceTemp),
                    minimum: row.minimum,
                    lootChance: p.lootChanceTemp,
                    accidentChance: p.accidentChanceTemp,
                    creatureChance: p.creatureChanceTemp,
                    bonusLoot: p.bonusLoot,
                    bonusAccidents: p.bonusAccidents,
                };
            });
        },

        // reference.json search/* samples: [light, minLight, dmcCoeff, loot, acc, creature].
        runReferenceSearchSamples(samples: { key: string; expected: number[] }[]) {
            const data = getData();
            if (!data) return [];
            return samples.map((sample) => {
                const parts = sample.key.split('/');
                const encId = Number(parts[1]);
                const period = Number(parts[2]);
                const toolStr = parts.slice(3).join('/');
                const toolIds = toolStr === 'none' ? [] : toolStr.split('+');
                const enc = data.encounters.get(encId)!;
                const refs: ScavItemRef[] = toolIds.map((id, i) => ({
                    key: id + ':' + i,
                    id,
                    def: data.items.get(id)!,
                    supply: new Map(),
                }));
                const active = new Set<number>(data.baseConditions);
                const p = computeScavengePreview(
                    data,
                    enc,
                    refs,
                    {
                        activeConditions: active,
                        money: 0,
                        hasCondition: (id) => active.has(id),
                        lightLevel: sample.expected[0],
                        minLightLevel: sample.expected[1],
                        dmcCoeff: sample.expected[2],
                    },
                    () => ({ targetId: 40 }),
                );
                void period;
                return {
                    key: sample.key,
                    // Computed probabilities compared to native expected[3..5]; expected[0..2] are input light/minLight/coeff.
                    actual: [p.lootChanceTemp, p.accidentChanceTemp, p.creatureChanceTemp],
                    expectedProb: sample.expected.slice(3),
                };
            });
        },

        // TreasureGroup.GenerateTreasure samples against search-drops.json.
        runDropSamples(samples: { table: string; mode: 'half' | 'wear412'; targetId?: string; condition?: number }[]) {
            const data = getData();
            if (!data) return [];
            return samples.map((s) => {
                const inv = makeIsolatedInv(data);
                let seq: number[] = [];
                let roll: () => number;
                if (s.mode === 'half') {
                    roll = () => 0.5;
                } else {
                    // Compute ticket landing inside targetId's window in the first treasure group.
                    let ticket = 0;
                    const groups = data.treasures.get(s.table)?.groups[0] ?? [];
                    for (const entry of groups) {
                        if (entry.id === s.targetId) { ticket += entry.chance / 2; break; }
                        ticket += entry.chance;
                    }
                    seq = [ticket, 0.5];
                    let idx = 0;
                    roll = () => (idx < seq.length ? seq[idx++] : (s.condition ?? 0.5));
                }
                void seq;
                const res = generateTreasureLoot(data, inv, s.table, {
                    param1: true,
                    param2: false,
                    roll,
                    onUnsupported: () => {},
                });
                const wornSet = new Set(res.wornUids);
                const items = res.roots
                    .map((uid) => inv.items.get(uid))
                    .filter((i): i is NonNullable<typeof i> => !!i)
                    .map((inst) => plainItem(inv, inst.uid, wornSet, 0));
                const countUnits = (arr: PlainDrop[]): number => arr.reduce((n, a) => n + a.n + countUnits(a.inside), 0);
                const unitSum = countUnits(items);
                return { table: s.table, items, instanceCount: inv.items.size, unitSum };
            });
        },
        runCustomRefreshChecks() {
            const results: Record<string, unknown> = {};
            // 1. Failed gate random (> coeff): no initial roll, gate roll consumed once.
            {
                const pool = { sites: [] as string[], updated: null as number | null };
                let rolls = 0;
                let genCalls = 0;
                const seq = [0.7];
                refreshScavengePool(pool, 5, true, true, 0.2, () => { genCalls++; return ['103.3']; }, () => { rolls++; return seq.shift() ?? 0.1; });
                results.gateFail = { sites: pool.sites.slice(), updated: pool.updated, rolls, genCalls };
            }
            // 2. Passed gate, failed inner roll: updated advances to hour, no generation.
            {
                const pool = { sites: ['103.3'], updated: 1 as number | null };
                let rolls = 0;
                let genCalls = 0;
                const seq = [0.1, 0.7];
                refreshScavengePool(pool, 2, true, true, 0.2, () => { genCalls++; return ['103.3']; }, () => { rolls++; return seq.shift() ?? 0.5; });
                results.innerFail = { sites: pool.sites.slice(), updated: pool.updated, rolls, genCalls };
            }
            // 3. 300-hour cap with non-integer leftover semantics (401 elapsed -> 300 iterations).
            {
                const pool = { sites: [] as string[], updated: 1 as number | null };
                let rolls = 0;
                let genCalls = 0;
                refreshScavengePool(pool, 401, true, true, 0.5, () => { genCalls++; return ['103.3']; }, () => { rolls++; return 0.1; });
                results.cap300 = { sitesLen: pool.sites.length, updated: pool.updated, rolls, genCalls };
            }
            return results;
        },
    };
}

function plainItem(inv: InventorySystem, uid: number, wornSet: Set<number>, depth: number): PlainDrop {
    const inst = inv.items.get(uid)!;
    return {
        id: inst.defId,
        n: 1, // for top-level each instance is one leader; stacks grouped by caller below
        condition: inst.durability,
        identified: inst.identified,
        description: inst.desc,
        wears: wornSet.has(inst.uid),
        inside: serializeInside(inv, uid, wornSet, depth + 1),
    };
}
