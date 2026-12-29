import type { GameData } from './game-data';
import type { DataHandler } from './data-handler';
import { EncounterEngine } from './game-state';
import { computePlayerStats } from './world-core';
import { RecipeValidator, preSortCandidates, type CraftCandidate } from './crafting';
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

export function createScavengeProbes(getData: () => GameData | null, getDh?: () => DataHandler) {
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
                return { table: s.table, items, instanceCount: [...inv.items.values()].filter((it) => it.componentOf == null).length, unitSum };
            });
        },
        // Exact replay of events.as.inc:608-652 and 771-778 against reference.json.
        runMedicalReferenceSamples() {
            const dh = getDh?.();
            if (!dh) throw new Error('DataHandler not available for medical probes');
            const makeEngine = () => new EncounterEngine(dh, { skills: ['91.1'], traits: [], used: 0, limit: 0, left: 0 });
            const engine = makeEngine();
            const condResults: Record<string, unknown> = {};
            const hasC = (id: number) => (engine.conditions.get(id) ?? 0) > 0;
            const healPerHour = (e: EncounterEngine) => {
                const st = computePlayerStats(e.data, e.conditions).stats;
                return st.m_fHealPerHour + st.m_fHealPerHourMod;
            };
            for (const n of [36, 86, 405, 48, 77, 171, 82]) {
                engine.vitals.foodDebt = 60;
                engine.vitals.waterDebt = 30;
                engine.vitals.pain = 0.4;
                const imm0 = computePlayerStats(engine.data, engine.conditions).stats.m_fImmuneRestoreRate;
                engine.addCondition(n);
                const immAfter = computePlayerStats(engine.data, engine.conditions).stats.m_fImmuneRestoreRate;
                condResults['condition/' + n] = [60 - engine.vitals.foodDebt, 30 - engine.vitals.waterDebt, engine.vitals.pain, immAfter - imm0, engine.data.conditions.get(n)?.duration ?? 0];
            }

            // cut / dressing / wash on first wounded slot (native loop breaks on first cut > 0).
            const wound = engine.wounds.slots.find((w) => w.cut > 0) ?? engine.wounds.getWound(102)!;
            wound.infection = 0.1;
            wound.cut = 0.2;
            wound.bleed = 0.2;
            wound.staunched = false;
            const bloodBefore = engine.vitals.blood;
            const beforeCut = wound.cut;
            engine.wounds.endTurnOne(wound, 1, engine.gameNowMs(), Math.random);
            condResults.cut = [beforeCut, wound.cut, wound.infection, bloodBefore - engine.vitals.blood, healPerHour(engine)];
            const sockDress = engine.debugSocketItemDefOnWoundForTest('4.2', wound.def.id);
            if (!sockDress.ok) throw new Error('4.2 socket failed on wound ' + wound.def.id + ': ' + sockDress.message);
            const bloodBefore2 = engine.vitals.blood;
            engine.wounds.endTurnOne(wound, 1, engine.gameNowMs(), Math.random);
            condResults.dressing = [wound.staunched, wound.infection, bloodBefore2 - engine.vitals.blood];
            engine.wounds.useItemOnWound(wound, engine.data.items.get('98.1')!.useConditions, Math.random);
            condResults.wash = wound.infection;

            // Antibiotic slot 211 UseItem on an active condition 48.
            engine.wounds.useItemOnCreatureSlot(engine.data.items.get('55.4')!.useConditions, 211);
            condResults.antibiotic = hasC(48);

            for (const id of ['98.2', '98.1', '101.6', '101.13', '101.8', '101.12', '55.3', '55.4']) {
                engine.vitals.foodDebt = 60;
                engine.vitals.waterDebt = 30;
                engine.wounds.useItemOnCreatureSlot(engine.data.items.get(id)!.useConditions, 211);
                condResults['use/' + id] = [60 - engine.vitals.foodDebt, 30 - engine.vitals.waterDebt, hasC(48), hasC(429)];
            }

            // afterHour: EndDMTurn(1) advances objDate by 1h and updates conditions; 429 rolls both missed in native capture (rng 0.5).
            engine.debugAdvanceDateHoursForTest(1);
            engine.condEngine.updateAll(engine.gameNowMs(), () => 0.5);
            condResults.afterHour = [engine.conditions.get(48) ?? 0, hasC(429)];

            // poison24: Update(p, new Date(bad.m_objDate.time + 24h)); native roll hit all three vIDNext entries (chanceNext=[1]).
            const start77 = engine.conditionStartMs.get(77) ?? engine.gameNowMs();
            engine.debugUpdateOneConditionForProbe(77, start77 + 24 * 3600000, () => 0);
            condResults.poison24 = [hasC(77), hasC(78), hasC(65), hasC(607)];

            // armBlow / armSplint on fresh engine with real m_fHealPerHourMod +0.03 (condition 72) on top of skill 91.1 -> 0.17.
            const armEngine = makeEngine();
            armEngine.addCondition(72);
            armEngine.debugSetWoundFieldsForTest(103, { cut: 0, blunt: 0, bleed: 0, infection: 0, pain: 0, staunched: false });
            const armWound = armEngine.wounds.getWound(103)!;
            const priorPain = armEngine.vitals.pain;
            armEngine.wounds.damageOnSlot(armWound, 0.75, 0, Math.random, { param6: false });
            condResults.armBlow = [armWound.blunt, armWound.bleed, priorPain - armEngine.vitals.pain];
            const sockSplint = armEngine.debugSocketItemDefOnWoundForTest('22.0', 103);
            if (!sockSplint.ok) throw new Error('22.0 socket failed on 103: ' + sockSplint.message);
            const heal = healPerHour(armEngine);
            armEngine.wounds.endTurnOne(armWound, 1, armEngine.gameNowMs(), Math.random);
            condResults.armSplint = [armWound.splinted, heal, armWound.blunt];
            return condResults;
        },

        // medical.json untreated / washed / dressed rows (wound-only EndTurn, skill 91.1 rate 0.14).
        runMedicalProgressionSamples() {
            const dh = getDh?.();
            if (!dh) throw new Error('DataHandler not available for medical progression probes');
            const out: Record<string, unknown[][]> = {};
            for (const mode of ['untreated', 'washed', 'dressed'] as const) {
                const engine = new EncounterEngine(dh, { skills: ['91.1'], traits: [], used: 0, limit: 0, left: 0 });
                const w = engine.wounds.getWound(102)!;
                w.cut = 0.2;
                w.bleed = 0.2;
                w.infection = 0.1;
                w.pain = 0.2;
                w.staunched = false;
                w.healed = false;
                engine.vitals.blood = 1;
                engine.vitals.immune = 1;
                if (mode === 'washed') {
                    engine.wounds.useItemOnWound(w, engine.data.items.get('98.1')!.useConditions, () => 0.5);
                } else if (mode === 'dressed') {
                    const sock = engine.debugSocketItemDefOnWoundForTest('4.2', 102);
                    if (!sock.ok) throw new Error('medical progression dress failed: ' + sock.message);
                }
                const st = computePlayerStats(engine.data, engine.conditions).stats;
                const rate = st.m_fHealPerHour + st.m_fHealPerHourMod;
                const rows: unknown[][] = [];
                for (let i = 0; i <= 6; i++) {
                    if (i > 0) engine.wounds.endTurnOne(w, 1, engine.gameNowMs(), Math.random);
                    rows.push([rate, w.cut, w.bleed, w.infection, w.staunched, engine.vitals.blood, engine.vitals.immune]);
                }
                out[mode] = rows;
            }
            return out;
        },
        // Exact 171 (4h +0.25 painLeft -> 172 1h +0.12 -> baseline) lifecycle with clean condition set.
        // Exact replay of events.as.inc:486-509 against reference.json recipe/* & craftedWear.
        runRecipeReferenceSamples() {
            const dh = getDh?.();
            if (!dh) throw new Error('DataHandler not available for recipe probes');
            const engine = new EncounterEngine(dh, { skills: [], traits: [], used: 0, limit: 0, left: 0 });
            const validator = new RecipeValidator(engine.data, engine.inv);
            const specs = [
                [35,'86.1','86.1','86.1'],[35,'86.1','86.1'],[19,'13.0','4.0'],
                [26,'13.0','86.1','86.1'],[20,'13.0','4.0','13.2','13.2'],
                [20,'13.0','13.2','13.2','4.0'],[20,'13.0','4.0','4.0','4.0'],[26,'13.0','86.1','4.0'],
                [46,'86.6','86.1'],[51,'86.2','86.2','4.0'],[36,'86.2','23.0'],
                [37,'86.2','100.0'],[39,'86.2','100.1'],[2,'39.0','13.2'],[33,'97.1','13.0'],[6,'101.9','97.0','13.0'],[61,'16.1','21.0','91.11'],[60,'16.1','21.0'],[33,'97.0','13.0'],[1,'39.0','13.2','13.0'],[1,'13.2','13.0'],
                [3,'98.2','55.2'],[4,'98.2','32.0','97.0'],[4,'98.2','97.0'],
                [63,'101.6','97.0','13.0'],[63,'101.6','97.0'],[76,'98.10','32.0','97.0'],
            ];
            const out: Record<string, unknown> = {};
            for (const spec of specs) {
                const inputs: CraftCandidate[] = [];
                for (let j = 1; j < spec.length; j++) {
                    const created = engine.inv.createInstance(String(spec[j]), 1)[0];
                    if (!created) continue;
                    if (spec[0] === 46) created.durability = 0.6;
                    if (spec[j] === '39.0') {
                        const inner = engine.inv.createInstance('98.3', 1)[0];
                        if (inner) { created.contents.push(inner.uid); inner.parentUid = created.uid; }
                    }
                    inputs.push({
                        key: 'p' + created.uid,
                        uid: created.uid,
                        def: created.def,
                        durability: created.durability,
                        identified: created.identified,
                        inIngredients: false,
                        socketedProxy: false,
                    });
                }
                const r = engine.data.recipes.get(spec[0] as number)!;
                const pool = preSortCandidates(engine.inv, inputs);
                const res = validator.validate(r, pool, true, [], [], { roll: Math.random, materialize: false });
                if (spec[0] === 46 && res.items.length) out.craftedWear = res.items[0].durability;
                out['recipe/' + spec.join('/')] = [r.hours, res.items.map((i) => i.defId)];
            }
            return out;
        },

        runAnalgesicLifecycleSample() {
            const dh = getDh?.();
            if (!dh) throw new Error('DataHandler not available');
            const e = new EncounterEngine(dh, { skills: [], traits: [], used: 0, limit: 0, left: 0 });
            // Remove all starting non-permanent conditions cleanly (reverses modifiers via RemoveConditionEffects).
            for (const id of [...e.conditions.keys()]) {
                let guard = 0;
                while ((e.conditions.get(id) ?? 0) > 0 && guard++ < 32) e.removeCondition(id);
            }
            e.vitals.pain = 0.2;
            const pill = () => e.itemUse.useItemNew(e.debugCreateItemForTest('55.3', 1)[0], 211, { rng: () => 0.5 });
            const step = (hours: number) => {
                e.debugAdvanceDateHoursForTest(hours);
                e.condEngine.updateAll(e.gameNowMs(), () => 0.5);
                e.afterMedicalChangeForProbe();
            };
            const snap = () => [e.conditions.get(171) ?? 0, e.conditions.get(172) ?? 0, e.vitals.pain, e.conditionStartMs.get(171) != null ? 4 - (e.gameNowMs() - e.conditionStartMs.get(171)!) / 3600000 : null];
            const out: unknown[][] = [];
            out.push(snap()); // initial [0,0,0.2,null]
            pill();
            out.push(snap()); // after dose 1: [1,0,0.45,4]
            step(2);
            out.push(snap()); // t=2h: [1,0,0.45,2]
            pill();
            out.push(snap()); // dose 2 at t=2h: stack 2, pain still 0.45, timer 4h -> [2,0,0.45,4]
            step(4);
            out.push(snap()); // t=6h: 171 expired (-0.25), 172 active (+0.12) -> [0,1,0.32,0->null]
            out[out.length - 1][3] = e.conditionStartMs.get(172) != null ? 1 - (e.gameNowMs() - e.conditionStartMs.get(172)!) / 3600000 : null;
            step(1);
            out.push(snap()); // t=7h: 172 expired -> [0,0,0.2,null]
            return out;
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
