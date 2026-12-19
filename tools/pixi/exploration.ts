import { distance, fieldOfView, trackingState, setLooterPack } from './tracking';
import { decay, illness, foodNames, cooking } from './provisions';
import { healing, medicalState, recover, pain, painStage, unconscious, legPenalty, hitSite, injure } from './medicine';
import { exposure, sky, weatherTick } from './climate';
import { load } from './engine';
type Row = Record<string, string>;
type Kind = {
    value: number;
    decay: number;
    use: number;
    hour: number;
    capacity?: [number, number];
    name: string;
    image: string;
    w: number;
    h: number;
    max: number;
    weight: number;
};
export const kinds: Record<string, Kind> = {};
export type AttackModeData = { name: string; range: number; cut: number; blunt: number; morale: number; type: number };
export const attackModes = new Map<number, AttackModeData>();
export const itemAttackModes = new Map<string, number[]>();
let map: number[][], terrain: Row[];
let camps: Row[] = [];
export const searchText = new Map<number,string>();
const places = new Map<string, Row>();
export async function initWorld(
    types: Row[],
    maps: Row[],
    hex: Row[],
    recipes: Row[],
    ingredients: Row[],
    loot: Row[],
    campTypes: Row[],
    story: Row[],
    modes: Row[] = [],
) {
    for (const r of modes)
        attackModes.set(+r.id, { name: r.strName, range: +r.nRange, cut: +r.fDamageCut,
            blunt: +r.fDamageBlunt, morale: +r.fMorale, type: +r.nType });
    for (const r of types) {
        const ids = (r.aAttackModes ?? '').split(',').filter(Boolean).map((s) => +s.split('=')[1]);
        if (ids.length) itemAttackModes.set(r.nGroupID + '.' + r.nSubgroupID, ids);
    }
    map = maps
        .find((r) => r.id === '2')!
        .strDef.trim()
        .split(/\r?\n/)
        .map((line) => line.split(',').map(Number));
    terrain = [];
    camps = campTypes;
    for (const row of story)
        if (['50', '53', '55', '58'].includes(row.id)) places.set(row.strImg.slice(11, -4), row);
    for (const row of story)
        if (['69','43','105','106'].includes(row.id)) searchText.set(+row.id,row.strDesc);
    for (const r of hex) terrain[+r.id - 1] = r;
    await Promise.all(
        [
            '89.0',
            '86.6',
            '86.8',
            '13.2', '13.1',
            '101.12',
            '98.11', '98.1', '98.2', '98.10', '55.2', '101.6', '101.8', '101.13',
            '4.2',
            '4.0',
            '13.0',
            '86.1',
            '86.2',
            '18.0',
            '18.1',
            '16.1',
            '16.2',
            '101.19', '101.21', '101.24', '101.25',
            '21.0',
            '29.0',
            '23.0',
            '23.1',
            '100.0',
            '100.1',
            '100.2',
            '100.4',
            '22.0',
            '78.4',
            '78.1',
            '78.7',
            '78.2',
            '5.3',
            '5.5',
            '55.3',
            '55.4', '32.0', '39.0', '101.9', '101.10', '101.11', '78.0',
        ].map(async (id) => {
            const r = types.find((r) => r.nGroupID + '.' + r.nSubgroupID === id)!;
            const image = 'x2_' + r.vImageList.split(',')[+r.vImageUsage.split(',')[0]];
            const img = await load(image);
            kinds[id] = {
                image,
                name: foodNames[id] ?? r.strDesc,
                decay: id.startsWith('101.') ? Number(r.fDegradePerHour) : 0,
                w: Math.ceil(img.width / 20),
                h: Math.ceil(img.height / 20),
                max: Math.max(1, +r.nStackLimit),
                weight: +r.fWeight,
                value: Number(r.fMonetaryValue) || 0,
                use: +r.fDegradePerUse,
                hour: +r.fEquipDegradePerHour,
                capacity: r.aCapacities
                    ? (r.aCapacities.split('x').map(Number) as [number, number])
                    : undefined,
            };
        }),
    );
    for (const row of loot) tables.set(row.id, row.aTreasures ?? '');
    readRecipes(types, recipes, ingredients, loot);
}

export type Stack = { condition?: number; inside?: Stack[]; id: string; n: number; x: number; y: number };
type Part = { count: number; ids: string[] };
type Recipe = { id?: string; degrade?: boolean; name: string; output: string; cost: number; parts: Part[] };
export const book: Recipe[] = [];

// Only single-output, tool-free recipes whose ingredients use simple conjunctions.
function readRecipes(types: Row[], recipes: Row[], ingredients: Row[], loot: Row[]) {
    const props = new Map(
        types.map((r) => [r.nGroupID + '.' + r.nSubgroupID, new Set((r.vProperties ?? '').split(','))]),
    );
    for (const id of ['35', '19', '26', '20', '46', '51', '36', '37', '39']) {
        const r = recipes.find((row) => row.nID === id)!;
        const output = loot.find((row) => row.id === r.nTreasureID)!.aTreasures.split('x')[0];
        const parts = r.strConsumed.split('+').map((rule) => {
            const [count, group] = rule.split('x');
            const spec = ingredients.find((row) => row.nID === group)!;
            const ids = Object.keys(kinds)
                .filter((id) => !id.startsWith('5.') && !id.startsWith('78.'))
                .filter((key) => key !== output)
                .sort()
                .filter((key) => {
                    const p = props.get(key)!;
                    return (
                        spec.strRequiredProps.split('&').every((v) => p.has(v)) &&
                        !spec.strForbidProps.split('&').some((v) => v && p.has(v))
                    );
                });
            if (!ids.length) throw Error('缺少材料 ' + spec.strName);
            return { count: +count, ids };
        });
        book.push({ id, degrade: r.bDegradeOutput === '1', name: r.strName, output, cost: +r.fHours, parts });
    }
}
export function quantity(s: World, id: string) {
    return [...ground(s), ...s.pack].reduce((n, a) => (a.id === id ? n + a.n : n), 0);
}
export function craft(s: World, r: Recipe, groups: string[][]) {
    if (s.ap < r.cost) return '行动点不足。';
    const floor = structuredClone(ground(s));
    const pack = structuredClone(s.pack);
    const next = [...floor, ...pack];
    let condition = 1;
    for (const [i, part] of r.parts.entries()) {
        const group = groups[i];
        if (!group || group.length !== part.count) return '材料不足。';
        for (const id of group) {
            if (!part.ids.includes(id)) return '材料不符合配方。';
            const stack = next.find(a => a.id === id && a.n > 0);
            if (!stack) return '材料不足：' + kinds[id].name;
            condition = Math.min(condition, stack.condition ?? 1);
            stack.n--;
        }
    }
    const output = floor.filter((a) => a.n);
    if (!insert(output, r.output, 1, false, undefined, undefined, r.degrade ? {condition} : {})) return '地面空间不足，请先整理。';
    s.ground[location(s)] = output;
    s.pack = pack.filter((a) => a.n);
    s.ap = Math.round((s.ap - r.cost) * 100) / 100;
    s.message = '制作完成：' + r.name + '，已放在地上，按 Q 拾取。';
}
export function freshWorld() {
    return {
        x: 20,
        y: 164,
        turn: 1, combatSeconds: 0,
        core: 98.6, front: 58, cloud: 1, precipChance: 35, cloudChance: 35,
        fires: {} as Record<string, number>,
        ap: 5, movesPerTurn: 4,
        pack: [] as Stack[],
        ground: {} as Record<string, Stack[]>,
        seen: [] as string[],
        searched: [] as string[],
        message: '',
        enteritis: 0, poison: 0, enteritisLate: 0, poisonLate: 0, cholera: 0,
        dirtyWater: false, toxicWater: false, diarrhea: 0, exposures: 0,
        food: 80,
        water: 80,
        ...medicalState(),
        ...trackingState(),
        fight: null as import('./combat').Fight | null,
        condition: {} as Record<string, number>,
        gear: { 上衣: '78.4', 背包: '5.5' } as Record<string, string>,
        site: '',
        alerted: [] as string[],
        tools: [] as string[],
        searchEvent: 0,
        found: [] as [string, number][],
        defeated: [] as string[],
        health: 100,
        energy: 90,
        shelters: {} as Record<string, number>,
    };
}
export type World = ReturnType<typeof freshWorld>;
export const location = (s: World) => s.x + ',' + s.y;
export function ground(s: World) {
    return (s.ground[location(s)] ??= []);
}
export function mass(a: Stack): number {
    return kinds[a.id].weight * a.n + (a.inside ?? []).reduce((v, b) => v + mass(b), 0);
}
export function weight(s: World) {
    return (
        Object.values(s.gear).reduce((v, id) => v + kinds[id].weight, 0) +
        s.pack.reduce((v, a) => v + mass(a), 0)
    );
}
export function burden(s: World) {
    const n = weight(s);
    return n >= 100 ? 3 : n >= 50 ? 2 : n >= 25 ? 1 : 0;
}
export function wear(s: World, slot: string, loss: number) {
    const id = s.gear[slot];
    if (!id || !loss) return '';
    const left = (s.condition[slot] ?? 1) - loss;
    if (left > 1e-8) {
        s.condition[slot] = left;
        return '';
    }
    if (slot === '背包') {
        const floor = structuredClone(ground(s));
        for (const a of s.pack) {
            if (!insert(floor, a.id, a.n, false, undefined, undefined, a))
                return '地面空间不足，请先清空破损背包。';
        }
        s.ground[location(s)] = floor;
        s.pack = [];
    }
    delete s.gear[slot];
    delete s.condition[slot];
    return kinds[id].name + '已损坏。';
}
export function useGear(s: World, slot: string, uses = 1) {
    const id = s.gear[slot];
    return id ? wear(s, slot, kinds[id].use * uses) : '';
}
export type Grid = boolean | [number, number];
export function insert(
    list: Stack[],
    id: string,
    n: number,
    pack: Grid,
    x?: number,
    y?: number,
    meta: Pick<Stack, 'condition' | 'inside'> = {},
) {
    const { w, h, max } = kinds[id],
        cols = Array.isArray(pack) ? pack[0] : pack ? 10 : 20,
        rows = Array.isArray(pack) ? pack[1] : pack ? 10 : 29;
    for (const a of list) {
        if (
            a.inside ||
            meta.inside ||
            (a.condition ?? 1) !== (meta.condition ?? 1) ||
            a.id !== id ||
            (x !== undefined && (a.x !== x || a.y !== y))
        )
            continue;
        const count = Math.min(max - a.n, n);
        a.n += count;
        n -= count;
        if (!n) return true;
    }
    for (let i = 0; i < cols * rows; i++) {
        const left = i % cols,
            top = Math.floor(i / cols);
        if (x !== undefined && (left !== x || top !== y)) continue;
        if (left + w > cols || top + h > rows) continue;
        if (
            list.some(
                (a) =>
                    left < a.x + kinds[a.id].w &&
                    left + w > a.x &&
                    top < a.y + kinds[a.id].h &&
                    top + h > a.y,
            )
        )
            continue;
        const count = Math.min(max, n);
        list.push({ id, n: count, x: left, y: top, condition: meta.condition, inside: meta.inside });
        n -= count;
        if (!n) return true;
    }
    return false;
}
export function moveStack(a: Stack, from: Stack[], to: Stack[], grid: Grid, x?: number, y?: number) {
    if (
        (Array.isArray(grid) && grid[0] === 4 && a.id === '5.3') ||
        !from.includes(a) ||
        a.inside === to ||
        (a.id === '5.5' && grid)
    )
        return false;
    const next = structuredClone(to.filter((b) => b !== a));
    if (!insert(next, a.id, a.n, grid, x, y, a)) return false;
    from.splice(from.indexOf(a), 1);
    to.splice(0, to.length, ...next);
    return true;
}
export function sortGrid(list: Stack[], pack: Grid) {
    const next: Stack[] = [];
    for (const a of [...list].sort((a, b) => kinds[b.id].h - kinds[a.id].h)) {
        if (!insert(next, a.id, a.n, pack, undefined, undefined, a)) return false;
    }
    list.splice(0, list.length, ...next);
    return true;
}
export function tileLight(s: World) {
    return Number(terrain[map[s.y][s.x]].vLightLevels.split(',')[sky(s).period]);
}
export function terrainCost({x,y}: {x:number;y:number}) {
    return Number(terrain[map[y][x]].nTerrainCost);
}
export function passable(x: number, y: number) {
    return terrain[map[y]?.[x]]?.bPassable === '1';
}
export function nearby(s: World, mini: boolean, skills: string[] = []) {
    const sight = fieldOfView(s, sky(s).period, 2 + Number(!!s.gear['颈部']),
        skills.includes('91.10') ? 0.1 : 0.5, p => terrain[map[p.y]?.[p.x]]);
    const seen = new Set(s.seen);
    const result = [];
    for (let y = 0; y < map.length; y++) {
        for (let x = 0; x < map[y].length; x++) {
            const dx = 80 * (2 * (x - s.x) + (y & 1) - (s.y & 1)),
                dy = 20 * (y - s.y);
            if (Math.abs(dx) > (mini ? 2400 : 720) || Math.abs(dy) > (mini ? 1200 : 360)) continue;
            const key = x + ',' + y,
                code = map[y][x],
                type = terrain[code];
            const distance = Math.max(Math.abs(dx) / 80, (Math.abs(dx) / 80 + Math.abs(dy) / 20) / 2);
            const visible = sight.has(key);
            if (visible && !seen.has(key)) s.seen.push(key);
            if (visible || seen.has(key) || distance === 1) result.push({ x, y, dx, dy, distance, visible, code, type });
        }
    }
    return result;
}
export const slotsByItem: Record<string, string> = {
    '78.4': '上衣',
    '78.1': '上衣',
    '78.7': '外套',
    '78.0': '外套',
    '78.2': '护甲',
    '5.5': '背包',
    '16.1': '手持',
    '21.0': '手持',
    '29.0': '手持',
    '23.0': '手持',
    '23.1': '肩背',
    '100.2': '颈部',
    '100.4': '颈部',
};
export function equip(s: World, a: Stack) {
    const slot = slotsByItem[a.id];
    const from = s.pack.includes(a) ? s.pack : ground(s);
    if (!slot || !from.includes(a)) return false;
    if (slot === '背包' && (s.gear[slot] || from === s.pack)) return false;
    const next = structuredClone(from);
    const index = from.indexOf(a);
    if (--next[index].n === 0) next.splice(index, 1);
    const old = s.gear[slot];
    if (
        old &&
        !insert(next, old, 1, from === s.pack, undefined, undefined, { condition: s.condition[slot] })
    )
        return false;
    from.splice(0, from.length, ...next);
    s.gear[slot] = a.id;
    s.condition[slot] = a.condition ?? 1;
    if (slot === '背包') s.pack = a.inside ?? [];
    return true;
}
export function removeGear(s: World, slot: string, toPack: boolean) {
    const id = s.gear[slot];
    if (!id || (toPack && (!s.gear['背包'] || slot === '背包'))) return false;
    const contents = slot === '背包' ? s.pack : undefined;
    if (
        !insert(toPack ? s.pack : ground(s), id, 1, toPack, undefined, undefined, {
            condition: s.condition[slot],
            inside: contents,
        })
    )
        return false;
    if (contents) s.pack = [];
    delete s.gear[slot];
    delete s.condition[slot];
    return true;
}
export function terrainCode(s: World) {
    return map[s.y][s.x];
}
export function sites(s: World) {
    const code = terrainCode(s);
    const candidates: Record<string, string> = {
        Cryo01: '冷冻机构',
        Forest01: '树林',
        Grass01: '草地',
        Office01: '废弃办公室',
        Garage01: '车库',
        Apt02: '公寓',
    };
    const keys =
        code === 8
            ? ['Cryo01']
            : [4, 10, 26, 30].includes(code)
              ? ['Forest01']
              : [7, 9, 11, 15].includes(code)
                ? ['Garage01', 'Apt02', 'Office01']
                : ['Grass01'];
    return keys
        .filter((k) => !s.searched.includes(location(s)) && !s.searched.includes(location(s) + '/' + k))
        .map((key) => ({ key, name: candidates[key] }));
}
// Encounter.HandleScavengeResponse scales base chances before applying tools.
export function searchStats(s: World, skills: string[] = [], light = tileLight(s),
                            minimum = skills.includes('91.10') ? 0.1 : 0.5,
                            proximity = terrainCode(s) === 13 ? 1 : Math.min(1, distance(s, {x:57,y:192}) / 20) ** 2) {
    const row = places.get(s.site);
    const visibility = Math.min(1, light / minimum);
    const pry = row?.aResponses.includes('52x1=49x') && s.tools.some(id => id.startsWith('23.'));
    const botany = s.site === 'Forest01' && skills.includes('91.12');
    const percent = (value: number) => Math.min(100, Math.max(0, Math.round(value * 100)));
    const loot = Number(row?.fLootChance ?? 0.25) * visibility + (pry ? 0.2 : 0) + (botany ? 0.25 : 0);
    const accident = Number(row?.fAccidentChance ?? 0) * (2 - visibility) + (pry ? 0.1 : 0);
    const noise = Number(row?.fCreatureChance ?? 0) * (2 - visibility) + (pry ? 0.1 : 0);
    return {
        description: row?.strDesc,
        loot: percent(loot * proximity),
        safe: percent(1 - accident),
        quiet: percent(1 - noise * proximity),
    };
}
type Drops = [string, number][];
const tables = new Map<string, string>();

// TreasureGroup.GenerateTreasure rolls comma groups independently. Alternatives
// separated by | share one cumulative roll, including unsupported items.
export function drawLoot(table: string, roll = Math.random, depth = 0): Drops {
    const drops: Drops = [];
    if (depth > 12) return drops;
    for (const group of (tables.get(table) ?? '').split(',')) {
        let ticket = roll();
        for (const rule of group.split('|')) {
            const [id,chance,amount] = rule.split('x');
            if (!amount || (ticket -= Number(chance)) >= 0) continue;
            const [low,high=low] = amount.split('-').map(Number);
            const n = low + Math.round(roll() * (high-low));
            if (!id.includes('.')) {
                for (let i=0;i<n;i++) drops.push(...drawLoot(id,roll,depth+1));
            } else if (kinds[id] && n > 0) drops.push([id,n]);
            break;
        }
    }
    return drops;
}

// Treasure 70 is a looter's random equipment; only supported kinds survive drawLoot.
setLooterPack(() => drawLoot('70').map(([id, n]) => ({ id, n })));

export function siteTable(site: string) {
    return places.get(site)?.vLoot.split(',')[0];
}

export function search(s: World, skills: string[] = [], roll = Math.random) {
    if (!sites(s).some((a) => a.key === s.site)) return '请选择地点。';
    if (s.searched.includes(location(s))) return '这里已经搜过了。';
    if (s.ap <= 0) return '行动点不足，按空格结束回合。';
    const stats = searchStats(s, skills);
    const table = siteTable(s.site);
    const accident = roll()*100 >= stats.safe;
    const drops: Drops = [];
    // Wood is a separate terrain resource. The opening and grassland still use
    // their existing supplies until those encounters have reference captures.
    if (s.site === 'Forest01') drops.push(...drawLoot('153',roll));
    if (s.site === 'Cryo01') drops.push(['86.6',5],['98.1',2],['4.2',2],['86.1',3],['13.0',1],
        ['23.0',1],['5.3',2],['78.1',1],['55.3',2],['55.4',1],['39.0',1],['32.0',1],['55.2',2]);
    if (s.site === 'Grass01') drops.push(['86.8',3],['101.12',1],['100.1',1],['98.2',2]);
    if (table && !accident && roll()*100 < stats.loot) {
        drops.push(...drawLoot(table,roll));
        if (s.site === 'Forest01' && skills.includes('91.12')) drops.push(...drawLoot('52',roll));
    }
    const next = structuredClone(ground(s));
    for (const [id, n] of drops) if (!insert(next, id, n, false)) return '地面空间不足。';
    s.ground[location(s)] = next;
    s.searched.push(location(s) + '/' + s.site);
    s.found = drops;
    s.searchEvent = 0;
    s.ap = Math.max(0, s.ap - 1);
    s.message = drops.length ? '搜寻完成，按 Q 查看地面物品。' : '没有找到可用物品。';
    if (accident) {
        if (s.site === 'Forest01') {
            const event = [106,105,43][Math.floor(roll()*3)];
            s.searchEvent = event;
            if (event === 43) injure(s,hitSite(0.1,0,roll),0.1);
            if (event !== 106) injure(s,hitSite(0,0.1,roll),0,0.1);
            s.message += event === 43 ? ' 跌入峡谷。' : event === 105 ? ' 在岩石上滑倒。' : ' 滑下山坡。';
        } else {
            s.energy = Math.max(0, s.energy - 10);
            s.message += ' 搜寻遇险，精神 -10。';
        }
    }
    if (roll() * 100 >= stats.quiet) {
        const target = nearby(s, false).find(
            (t) =>
                t.distance === 1 &&
                t.type.bPassable === '1' &&
                !(t.x === 20 && t.y === 164) &&
                !s.defeated.includes(t.x + ',' + t.y),
        );
        if (target) {
            s.alerted.push(target.x + ',' + target.y);
            s.message += ' 附近出现狗人。';
        }
    }
}

export function campOptions(s: World) {
    const group = terrain[map[s.y][s.x]].nDefaultCampID;
    const options: Record<string, number[]> = {
        '519': [1, 3, 4],
        '521': [1, 2, 3, 6],
        '523': [1, 2, 5, 7],
    };
    return (options[group] ?? [1]).map((id) => camps.find((c) => +c.id === id)!);
}
export function shelter(s: World) {
    const options = campOptions(s);
    return options.find((c) => +c.id === s.shelters[location(s)]) ?? options[0];
}
// Condition 106 applies once after wounds tick. Rest (185) reduces both rates.
export function metabolism(s: World, hours: number, out: boolean, resting: boolean) {
    const rate = (out ? 0.5 : 1) - (resting ? 0.25 : 0);
    const bleeding = s.wounds.some(w => !w.dressed && w.bleed > 0);
    s.food = Math.max(0, s.food - hours * rate * 100 / 168);
    s.water = Math.max(0, s.water - hours * (rate + (bleeding ? 0.5 : 0)) * 100 / 72);
}

export type Activity = 'wait' | 'rest' | 'sleep';
export function advance(s: World, activity: Activity, skills: string[] = []) {
    const camp = shelter(s);
    const sleeping = activity === 'sleep',
        resting = activity === 'rest';
    const before = s.health;
    const healingRates = healing(s, skills, resting);
    const out = unconscious(s);
    s.reserve = Math.min(1, s.reserve + Math.max(0, s.ap));
    s.turn++;
    const effects: string[] = [];
    const previous = sky(s).weather;
    weatherTick(s);
    if (sky(s).weather !== previous) effects.push('转' + sky(s).weather);
    exposure(s, Number(camp.WetTempAdjustMod), location(s), effects);
    s.energy = Math.max(
        0,
        Math.min(
            100,
            s.energy + (sleeping ? Math.round(30 * (1 + Number(camp.fSleepQuality))) : resting ? 4 : -7),
        ),
    );
    let spoiled = decay(s.pack, kinds);
    for (const [tile, list] of Object.entries(s.ground)) {
        const count = decay(list, kinds);
        if (tile === location(s)) spoiled += count;
    }
    if (spoiled) effects.push('食物变质 ×' + spoiled);
    illness(s, effects);
    recover(s, healingRates.rate + Number(camp.m_fHealPerHourMod), effects, healingRates.blood);
    metabolism(s, 1, out, resting);
    const impaired = painStage(pain(s)) + Number(s.blood < 33) + legPenalty(s);
    if (out && !unconscious(s)) effects.push('恢复意识');
    if (legPenalty(s)) s.reserve = 0;
    if (!s.food) {
        s.health -= 5;
        effects.push('饥饿');
    }
    if (!s.water) {
        s.health -= 10;
        effects.push('脱水');
    }
    if (!s.energy) {
        s.health -= 3;
        effects.push('精疲力竭');
    }
    if (s.health === before) {
        if (resting || sleeping)
            s.health += (resting ? 6 : 3) + Math.round(Number(camp.m_fHealPerHourMod) * 100);
    }
    s.health = Math.min(100, Math.max(0, s.health));
    const load = burden(s);
    s.ap = s.health && !unconscious(s) ? Math.max(0, (s.energy < 20 ? 2 : s.energy < 40 ? 3 : 4) - Number(impaired) - [0, 1, 3, 4][load] - (s.core < 82.1 ? 2 : s.core < 90.1 ? 1 : 0)) : 0;
    s.movesPerTurn = s.ap;
    for (const [slot, id] of Object.entries(s.gear)) {
        const broken = wear(s, slot, kinds[id].hour);
        if (broken) effects.push(broken);
    }
    if (s.health !== before) effects.push('健康 ' + (s.health > before ? '+' : '') + (s.health - before));
    s.message = [sleeping ? '睡眠一小时' : resting ? '休息一小时' : '新回合开始', ...effects].join(' · ');
}

// A stack may satisfy more than one ingredient group. Reserve each unit only once.
export function planRecipe(s: World, r: Recipe) {
    const available = new Map(Object.keys(kinds).map((id) => [id, quantity(s, id)]));
    const plan: string[][] = r.parts.map(() => []);
    function assign(i: number): boolean {
        if (i === r.parts.length) return true;
        const part = r.parts[i];
        if (plan[i].length === part.count) return assign(i + 1);
        for (const id of part.ids) {
            const count = available.get(id)!;
            if (!count) continue;
            available.set(id, count - 1);
            plan[i].push(id);
            if (assign(i)) return true;
            plan[i].pop();
            available.set(id, count);
        }
        return false;
    }
    return assign(0) ? plan : null;
}

// Recipes 1, 2, 33. A small fire burns out within one hourly turn.
export function tendFire(s: World, small = false) {
    const key = location(s);
    const fuel = s.fires[key] ?? 0;
    if (fuel >= 0.1) return '中型营火无法继续添柴。';
    if (!fuel && !quantity(s, '39.0')) return '需要火源，可在冷冻机构或车库寻找打火机。';
    const cost = fuel ? 0.15 : small ? 0.1 : 0.25;
    if (s.ap < cost) return '行动点不足。';
    const needs = fuel ? ['13.0'] : small ? ['13.2'] : ['13.2', '13.0'];
    if (needs.some(id => !quantity(s, id))) return '材料不足，可去树林搜寻。';
    const stacks = [...ground(s), ...s.pack];
    for (const id of needs) stacks.find(a => a.id === id && a.n > 0)!.n--;
    s.ground[key] = ground(s).filter(a => a.n);
    s.pack = s.pack.filter(a => a.n);
    s.ap = Math.round((s.ap - cost) * 100) / 100;
    s.fires[key] = !fuel && small ? 1 / 12 : 2.5;
    s.message = fuel ? '营火已添柴。' : '你生起了营火。';
}

export function cook(s: World, recipe: typeof cooking[number]) {
    if (recipe.tool && !s.fires[location(s)]) return '请先在这里生火。';
    if (recipe.tool && !quantity(s, recipe.tool)) return '缺少工具：' + kinds[recipe.tool].name;
    const parts = recipe.ids.map(id => ({ count: 1, ids: [id] }));
    return craft(s, { ...recipe, parts }, recipe.ids.map(id => [id]));
}

export function butcher(s: World, trapping: boolean) {
    if (s.ap < 1) return '行动点不足。';
    if (!quantity(s, '21.0') && s.gear['手持'] !== '21.0') return '需要玻璃小刀。';
    const floor = structuredClone(ground(s));
    const index = floor.findIndex(a => a.id === '16.1' || a.id === '16.2');
    if (index < 0) return '请把狗人尸体或人形尸体放在地上。';
    const dog = floor[index].id === '16.1';
    floor.splice(index, 1);
    // Recipes 61 and 70: dogman meat and pelt (treasure 400) or human meat (treasure 470).
    if (dog) {
        if (!insert(floor, '101.9', 8, false) || !insert(floor, '101.6', 7, false) ||
            (trapping && !insert(floor, '78.0', 1, false))) return '地面空间不足。';
    } else if (!insert(floor, '101.24', 8, false) || !insert(floor, '101.19', 7, false)) return '地面空间不足。';
    s.ground[location(s)] = floor;
    s.ap--;
    s.message = dog
        ? '分割完成，获得 8 份肉条、7 份肉块' + (trapping ? '和狗人毛皮大衣。' : '。')
        : '分割完成，获得 8 份人肉条、7 份人肉块。';
}
