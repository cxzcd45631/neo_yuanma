import {loadTables} from './mods';
import {params} from './climate';
import { initUses } from './use';
import { initBoundaries, initForbidden } from './tracking';
import { initEconomy } from './economy';
import { initActors } from './actors.ts';
import { initTraits } from './traits';
import { initMeals } from './provisions';
import { initDevices } from './devices';
import { initPlaces } from './places';
import { initWorld, attackModes } from './exploration';
// Opening encounters and shared XML data.
type Row = Record<string, string>;
async function table(name: string) {
    const response = await fetch('../../data/' + name + '.xml');
    if (!response.ok) throw Error(name + ' ' + response.status);
    const xml = new DOMParser().parseFromString(
        (await response.text()).replace(/^<\?xml[^>]*>/, ''),
        'application/xml',
    );
    if (xml.querySelector('parsererror')) throw Error('无法读取 ' + name);
    return [...xml.querySelectorAll('table[name="' + name + '"]')].map((t) => {
        const row: Row = {};
        for (const col of t.children) row[col.getAttribute('name')!] = col.textContent ?? '';
        return row;
    });
}

export type Item = { id: string; name: string; info: string; image: string; points: number };
export type ResponsePath = { requires: string[]; target: number };
export type Encounter = {
    title: string;
    description: string;
    image: string;
    paths: ResponsePath[];
    props: string[];
};
export const items = new Map<string, Item>();
export const encounters = new Map<number, Encounter>();
export let budget = 0;

export async function initData() {
    const [vars, types, story, loot, maps, hex, recipes, ingredients, camps, modes, charges, conditions, headlines, triggers, creatureSources, creatures, dmc, factions, moves, shops, forbidden, files] = await loadTables(
        [
            'gamevars',
            'itemtypes',
            'encounters',
            'treasuretable',
            'maps',
            'hextypes',
            'recipes',
            'ingredients',
            'camptypes',
            'attackmodes',
            'chargeprofiles',
            'conditions',
            'headlines', 'encountertriggers', 'creaturesources', 'creatures', 'dmcplaces', 'factions', 'battlemoves', 'barterhexes', 'forbiddenhexes','datafiles',
        ],table,
    );
    for(const r of vars) if(r.strName) params[r.strName]=Number(r.strValue);
    const template=types.find(r=>r.nGroupID==='36' && r.nSubgroupID==='0')!;
    for (const file of files) if (file.id) types.push({...template,nSubgroupID:file.id,strName:file.strName,
        strDesc:file.strDesc,fMonetaryValue:file.fValue,vImageList:file.strImg});
    initUses(types);
    initDevices(types, charges, headlines, recipes);
    initMeals(types, conditions);
    await initWorld(types, maps, hex, recipes, ingredients, loot, camps, story, modes, conditions);
    budget = Number(vars.find((r) => r.strName === 'nSkillPoints')?.strValue);
    if (!budget) throw Error('缺少天赋点数');
    for (const row of types) {
        if (!['90', '91', '96'].includes(row.nGroupID)) continue;
        const id = row.nGroupID + '.' + row.nSubgroupID;
        items.set(id, {
            id,
            name: row.strName,
            info: row.strDesc,
            image: 'x2_' + row.vImageList.split(',')[0],
            points: row.nGroupID === '96' ? -Number(row.fWeight) : Number(row.fWeight),
        });
    }
    const groups = new Map(loot.map((r) => [r.id, r.aTreasures]));
    const rows = new Map(story.map((r) => [Number(r.id), r]));
    function visit(id: number) {
        if (id === 1 || encounters.has(id)) return;
        const row = rows.get(id)!;
        const paths = row.aResponses.split(',').map((rule) => {
            const [left, right] = rule.split('=');
            return {
                requires: left ? left.split('+').map((s) => s.split('x')[0]) : [],
                target: Number(right.split('x')[0]),
            };
        });
        const props = groups
            .get(row.nItemsID)!
            .split(',')
            .map((s) => s.split('x')[0])
            .filter((s) => s.includes('.') && s !== '0.0');
        encounters.set(id, {
            title: row.strName,
            description: row.strDesc,
            image: row.strImg,
            paths,
            props,
        });
        for (const path of paths) visit(path.target);
    }
    visit(2);
    initEconomy(shops,types);
    initForbidden(forbidden);
    initBoundaries(triggers);
    initActors(factions,creatures,creatureSources,loot,moves,conditions,attackModes);
    initTraits(types, conditions);
    initPlaces(triggers, story, types, conditions, ingredients, groups, encounters, maps, creatureSources, creatures, dmc);
}

// GUIInventory.SkillPairCheck: flaw and talent subgroup IDs are mutually exclusive.
const conflicts = new Map<string, string>();
for (const [flaw, skill] of [
    [0, 4],
    [1, 7],
    [2, 8],
    [3, 9],
    [11, 6],
]) {
    conflicts.set('96.' + flaw, '91.' + skill);
    conflicts.set('91.' + skill, '96.' + flaw);
}
export function blocked(id: string, chosen: string[]) {
    return chosen.includes(conflicts.get(id) ?? '');
}
export function points(chosen: string[]) {
    let used = 0,
        limit = budget;
    for (const id of chosen) {
        const cost = items.get(id)!.points;
        if (cost < 0) limit -= cost;
        else used += cost;
    }
    return { used, left: limit - used };
}
export function randomSkills(ids: string[]) {
    // The original randomizer rolls for flaws first, then for affordable talents.
    const result: string[] = [];
    for (const id of ids) {
        if (!blocked(id, result) && items.get(id)!.points <= points(result).left && Math.random() < 0.5)
            result.push(id);
    }
    return result;
}
export function choices(id: number, chosen: string[], visited: number[]) {
    const event = encounters.get(id)!;
    const allowed = new Set([...event.props, ...chosen]);
    return event.paths.filter(
        (p) =>
            p.target !== id &&
            p.requires.every((k) => allowed.has(k)) &&
            !(p.requires.length && visited.includes(p.target)),
    );
}
export function match(paths: ResponsePath[], selected: string[]) {
    return paths.find(
        (p) => p.requires.length === selected.length && p.requires.every((k) => selected.includes(k)),
    );
}
