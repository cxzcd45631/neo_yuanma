import { load } from './engine';
type Row = Record<string, string>;
type Kind = { name: string; image: string; w: number; h: number; max: number; weight: number };
export const kinds: Record<string, Kind> = {};
let map: number[][], terrain: Row[];
export async function initWorld(types: Row[], maps: Row[], hex: Row[]) {
    map = maps
        .find((r) => r.id === '2')!
        .strDef.trim()
        .split(/\r?\n/)
        .map((line) => line.split(',').map(Number));
    terrain = [];
    for (const r of hex) terrain[+r.id - 1] = r;
    await Promise.all(
        ['86.6', '86.8', '13.2', '101.12', '98.11', '4.2'].map(async (id) => {
            const r = types.find((r) => r.nGroupID + '.' + r.nSubgroupID === id)!;
            const image = 'x2_' + r.vImageList.split(',')[+r.vImageUsage.split(',')[0]];
            const img = await load(image);
            kinds[id] = {
                image,
                name: r.strDesc,
                w: Math.ceil(img.width / 20),
                h: Math.ceil(img.height / 20),
                max: Math.max(1, +r.nStackLimit),
                weight: +r.fWeight,
            };
        }),
    );
}
type Stack = { id: string; n: number; x: number; y: number };
export function freshWorld() {
    return {
        x: 20,
        y: 164,
        turn: 1,
        ap: 5,
        pack: [] as Stack[],
        ground: {} as Record<string, Stack[]>,
        seen: [] as string[],
        searched: [] as string[],
        message: '',
        food: 80,
        water: 80,
    };
}
export type World = ReturnType<typeof freshWorld>;
export const location = (s: World) => s.x + ',' + s.y;
export function ground(s: World) {
    return (s.ground[location(s)] ??= []);
}
export function weight(s: World) {
    return s.pack.reduce((sum, a) => sum + kinds[a.id].weight * a.n, 0);
}
function insert(list: Stack[], id: string, n: number, pack: boolean, x?: number, y?: number) {
    const { w, h, max } = kinds[id],
        cols = pack ? 10 : 20,
        rows = pack ? 10 : 29;
    for (const a of list) {
        if (a.id !== id || (x !== undefined && (a.x !== x || a.y !== y))) continue;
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
        list.push({ id, n: count, x: left, y: top });
        n -= count;
        if (!n) return true;
    }
    return false;
}
export function transfer(s: World, a: Stack, pack: boolean, x?: number, y?: number) {
    const from = s.pack.includes(a) ? s.pack : ground(s),
        to = pack ? s.pack : ground(s);
    const next = structuredClone(to.filter((b) => b !== a));
    if (!insert(next, a.id, a.n, pack, x, y)) return false;
    from.splice(from.indexOf(a), 1);
    to.splice(0, to.length, ...next);
    return true;
}
export function sortGrid(list: Stack[], pack: boolean) {
    const next: Stack[] = [];
    for (const a of [...list].sort((a, b) => kinds[b.id].h - kinds[a.id].h)) {
        if (!insert(next, a.id, a.n, pack)) return false;
    }
    list.splice(0, list.length, ...next);
    return true;
}
export function consume(s: World, a: Stack) {
    const stat = a.id === '98.11' ? 'water' : a.id === '101.12' ? 'food' : null;
    if (!stat) return false;
    s[stat] = Math.min(100, s[stat] + 20);
    if (!--a.n) s.pack.splice(s.pack.indexOf(a), 1);
    return true;
}
export function nearby(s: World, mini: boolean) {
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
            const visible = distance <= 2;
            if (visible && !seen.has(key)) s.seen.push(key);
            if (visible || seen.has(key))
                result.push({ x, y, dx, dy, distance, visible, code, type });
        }
    }
    return result;
}
export function search(s: World) {
    if (s.searched.includes(location(s))) return '这里已经搜过了。';
    if (s.ap <= 0) return '行动点不足，按空格结束回合。';
    const code = map[s.y][s.x];
    const drops: [string, number][] =
        code === 8
            ? [
                  ['86.6', 5],
                  ['98.11', 2],
                  ['4.2', 2],
              ]
            : [4, 10, 26, 30].includes(code)
              ? [
                    ['13.2', 3],
                    ['101.12', 2],
                ]
              : [7, 9, 11, 15].includes(code)
                ? [
                      ['4.2', 2],
                      ['86.6', 3],
                  ]
                : [
                      ['86.8', 3],
                      ['101.12', 1],
                  ];
    const next = structuredClone(ground(s));
    for (const [id, n] of drops) if (!insert(next, id, n, false)) return '地面空间不足。';
    s.ground[location(s)] = next;
    s.searched.push(location(s));
    s.ap--;
    s.message = '搜寻完成，点击地上的物品装入背包。';
}
