import { trait } from './traits';
import { distance } from './tracking';
import { ground, insert, location, moveStack, rollGroups, type Stack, type World } from './exploration';
import { generateFinds } from './devices';

type Row = Record<string, string>;
export type Camp = { id: number; base: number[]; items: Stack[] };
type Tile = { sites: Camp[]; selected: number };
const definitions = new Map<number, Row>();
const effects = new Map<string, Row[]>();
const fields = ['fSleepQuality', 'm_fHealPerHourMod', 'WetTempAdjustMod', 'm_fAlertness', 'm_fVisibility'];

export function initCamps(camps: Row[], types: Row[], conditions: Row[]) {
    definitions.clear();
    effects.clear();
    for (const row of camps) definitions.set(+row.id, row);
    const rules = new Map(conditions.map((r) => [r.id, r]));
    for (const row of types) {
        const mods = (row.aPossessConditions ?? '').split(',').flatMap((pair) => {
            const [slot, id] = pair.split('=');
            const rule = rules.get(id);
            return slot === '208' && rule ? [rule] : [];
        });
        if (mods.length) effects.set(row.nGroupID + '.' + row.nSubgroupID, mods);
    }
}

export function campState() {
    return {
        campMarkers:{} as Record<string,boolean>,
        camps: {} as Record<string, Tile>,
        foundCamp: false,
        returnedToCryo: false,
        labDiscovered: false,
    };
}

function makeCamp(id: number, roll: () => number): Camp {
    const row = definitions.get(id)!;
    const items: Stack[] = [];
    // ItemCamp.Randomize rolls each modifier separately, once per instance.
    const base = fields.map((field) => (+row[field] * (1 + roll())) / 2);
    if (row.nTreasureID !== '3') {
        for (const a of generateFinds(row.nTreasureID, roll, false, 0, false))
            insert(items, a.id, a.n, dimensions(id), undefined, undefined, a);
    }
    return { id, items, base };
}

function dimensions(id: number): [number, number] {
    const [w, h] = definitions.get(id)!.aCapacities.split('x').map(Number);
    return [w, h];
}

export function drawCamps(table: string, roll = Math.random, depth = 0): Camp[] {
    const sites: Camp[] = [];
    if (depth > 12) return sites;
    for (const [code, n] of rollGroups(table, roll, false)) {
        for (let i = 0; i < n; i++) {
            if (!code.includes('.')) sites.push(...drawCamps(code, roll, depth + 1));
            else if (code.startsWith('12.') && definitions.has(+code.slice(3)))
                sites.push(makeCamp(+code.slice(3), roll));
        }
    }
    return sites;
}

export function visitCamp(s: World, table: string, roll = Math.random) {
    const key = location(s);
    if (!s.camps[key]) {
        const sites = drawCamps(table, roll);
        if (!sites.length) sites.push(makeCamp(1, roll));
        const old = s.shelters[key];
        if (definitions.has(old) && !sites.some((c) => c.id === old)) sites[0] = makeCamp(old, roll);
        const selected = sites.findIndex((c) => c.id === old);
        s.camps[key] = { sites, selected: selected < 0 ? Math.floor(roll() * sites.length) : selected };
    }
    return s.camps[key];
}

export function discover(tile: Tile, ids: number[], capacity: number, roll = Math.random) {
    const before = tile.sites.length;
    for (const id of ids) {
        if (tile.sites.length >= capacity) break;
        if (definitions.has(id)) tile.sites.push(makeCamp(id, roll));
    }
    return tile.sites.length > before;
}

export function campStats(site: Camp, s?: World) {
    const row = definitions.get(site.id)!;
    const stats: Record<string, number> = { MinSafeTemp: 0, MaxSafeTemp: 0, BodyInsulation: 0 };
    fields.forEach(
        (field, i) => (stats[field === 'm_fAlertness' ? 'm_fSleepAwareness' : field] = site.base[i]),
    );
    const seen = new Set<string>();
    for (const item of site.items) {
        for (const rule of effects.get(item.id) ?? []) {
            const stacks = rule.bStackable === '1';
            if (!stacks && seen.has(rule.id)) continue;
            seen.add(rule.id);
            const values = rule.aModifiers.split(',').map(Number);
            rule.aFieldNames.split(',').forEach((field, i) => {
                if (field in stats) stats[field] += values[i] * (stacks ? item.n : 1);
            });
        }
    }
    return {
        fSleepQuality: stats.fSleepQuality,
        m_fHealPerHourMod: stats.m_fHealPerHourMod,
        WetTempAdjustMod: stats.WetTempAdjustMod,
        awareness: stats.m_fSleepAwareness + (s ? trait(s,'m_fSleepAwareness') : 0),
        visibility: stats.m_fVisibility,
        thermal: stats,
        strDesc: row.strDesc,
        vImageList: row.vImageList,
        size: dimensions(site.id),
        site,
    };
}

export function markCamp(s:World,pos=location(s),marked=!s.campMarkers?.[pos]) {
    s.campMarkers??={};
    if (marked) s.campMarkers[pos]=true;
    else delete s.campMarkers[pos];
}
export function selectCamp(s:World,index:number) {
    const tile=s.camps[location(s)];
    if (!tile?.sites[index]) return;
    tile.selected=index;
    s.shelters[location(s)]=tile.sites[index].id;
    markCamp(s,location(s),true);
}
export function transferCamp(s: World, site: Camp, item: Stack, count = item.n) {
    const floor = ground(s);
    const moved=site.items.includes(item)
        ? moveStack(item, site.items, floor, false, undefined, undefined, count)
        : moveStack(item, floor, site.items, dimensions(site.id), undefined, undefined, count);
    if (moved) markCamp(s,location(s),site.items.length>0);
    return moved;
}

export function wakeReason(s: World, hours: number, awareness: number, roll = Math.random) {
    if (s.energy >= 100) return '睡足了';
    if (!s.food || !s.water) return '饥渴难耐';
    if (s.core < 96.1 || s.core > 100) return '体温异常';
    const near = [...s.dogs, ...s.roamers.filter((a) => a.kind === 2 && !a.timid)];
    if (near.some((a) => distance(a, s) <= 1) && roll() < 0.1 + awareness) return '附近有动静';
    return hours >= 12 ? '结束长睡' : '';
}
