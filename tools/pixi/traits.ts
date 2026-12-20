import type { World } from './exploration';

type Row = Record<string,string>;
export const skillFlags = new Map<string,number[]>();
const vehicles = new Map<string,number[]>();
const exertionFields = new Map<number,Map<string,number>>();
const stackable = new Set<number>();
const effects = new Map<number,Map<string,number>>();

export function initTraits(types:Row[], conditions:Row[]) {
    skillFlags.clear();
    vehicles.clear();
    effects.clear();
    stackable.clear();
    exertionFields.clear();
    for (const row of types) {
        const vehicle = row.nGroupID === '3';
        if (!vehicle && !['91','96'].includes(row.nGroupID)) continue;
        const entries = (vehicle ? row.aEquipConditions : row.aPossessConditions) || '';
        const active = new Set<number>();
        for (const entry of entries.split(',')) {
            const [slot,id] = entry.split('=');
            if (+id > 1 && (!vehicle || slot === '207')) active.add(+id);
        }
        (vehicle ? vehicles : skillFlags).set(row.nGroupID+'.'+row.nSubgroupID,[...active]);
    }
    for (const row of conditions) {
        const modifier = [54,55,56,123].includes(+row.id);
        if (!row.aFieldNames) continue;
        if (row.bStackable === '1') stackable.add(+row.id);
        const values = (row.aModifiers || '').split(',').map(Number);
        const fields = new Map<string,number>();
        // Keep positional indexing, including the empty field in condition 781.
        (row.aFieldNames || '').split(',').forEach((name,i)=>{
            if (name && Number.isFinite(values[i])) fields.set(name,values[i]);
        });
        (modifier ? exertionFields : effects).set(+row.id,fields);
    }
}

// Some conditions also have dedicated simulation timers. Count their effect once.
export function trait(s:World, field:string, skills:string[] = [], simulated:number[] = []) {
    const active = new Set(vehicles.get(s.gear?.['载具'] ?? ''));
    for (const skill of skills) for (const id of skillFlags.get(skill) ?? []) active.add(id);
    let sum = 0;
    for (const id of active) sum += effects.get(id)?.get(field) ?? 0;
    for (const [key, expiry] of Object.entries(s.plot?.flags ?? {})) {
        const id = Number(key);
        if (simulated.includes(id) || active.has(id) || (expiry !== -1 && expiry <= s.turn)) continue;
        const count = stackable.has(id) ? s.plot.conditionStacks?.[id] ?? 1 : 1;
        sum += (effects.get(id)?.get(field) ?? 0) * count;
    }
    return sum;
}
// Conditions 54–56 are the three encumbrance tiers, 123 is running.
export function exertion(s:World,field:string,load:number,skills:string[] = []) {
    const burden = load ? exertionFields.get(53+load)?.get(field) ?? 0 : 0;
    const run = s.running ? exertionFields.get(123)?.get(field) ?? 0 : 0;
    return trait(s,field,skills) + burden + run;
}
export const reserveLimit = (s:World,load=0) => Math.max(0,1+exertion(s,'m_fMoveReserve',load));
export const immuneScale = (s:World) => 1+trait(s,'m_fImmuneLeftBase');
export const effort = (s:World,debt:number,load=0) => debt * Math.max(0,1+exertion(s,'m_fFatigueModifier',load)) * 100/288;
