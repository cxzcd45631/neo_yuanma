import type { ConditionDef, GameData, HexTypeDef, TriggerRow } from './game-data';
import type { InventorySystem, ItemInstance } from './inventory';
import type { WoundSystem } from './wounds';
import { linesFor } from './text-layout';
import { bodyStyle } from './gui-values';

// Map/hex constants from MapUtils.Initialize and PlayState.
export const N_X_OFFSET = 160;
export const N_Y_OFFSET = 20;
export const TILE_W = 100;
export const TILE_H = 76;
export const HOURS_PER_TURN = 1;
export const CAM_MSG_MINHEIGHT = 143;
export const SCREEN_W = 1360;
export const SCREEN_H = 768;
export const END_TURN_MSG = '** 回合结束 ***';

export const HEX_SHEETS = [
    'HexSheetSummerMorning.png',
    'HexSheetSummerDay.png',
    'HexSheetSummerDay.png',
    'HexSheetSummerDusk.png',
    'HexSheetSummerDusk.png',
    'HexSheetSummerNight.png',
];
export const HEX_BLANKS = [
    'HexBlankDawn.png',
    'HexBlankDay.png',
    'HexBlankDay.png',
    'HexBlankDusk.png',
    'HexBlankDusk.png',
    'HexBlankNight.png',
];

// MapUtils.RandomizeTerrain weights (3 = the only replaced terrain code).
export const RANDOMIZE_CODES = [3, 4, 5, 7, 9, 10, 11, 15, 25, 26, 27];
export const RANDOMIZE_WEIGHTS = [58, 17, 15, 1, 1, 2, 1, 2, 1, 1, 1];

export type DateParts = { year: number; month: number; day: number; hour: number };

export type HexTile = {
    index: number;
    col: number;
    row: number;
    code: number;
    type: HexTypeDef;
    x: number;
    y: number;
    width: number;
    height: number;
    exploredState: number;
    visited: boolean;
    scent: number;
    scentOwner?: string | null; // m_objScentOwner: 'player' or 'ai:<cid>'
    barterTile?: number; // m_nBarterTile (0 = BARTER_NONE)
};

export class WorldGrid {
    readonly tiles: HexTile[];
    readonly widthPx: number;
    readonly heightPx: number;
    readonly missingTypes: number[] = [];

    constructor(
        readonly width: number,
        readonly height: number,
        tiles: HexTile[],
    ) {
        this.tiles = tiles;
        this.widthPx = N_X_OFFSET * (width - 1) + TILE_W + N_X_OFFSET / 2;
        this.heightPx = N_Y_OFFSET * (height - 1) + TILE_H;
    }

    get totalTiles(): number {
        return this.tiles.length;
    }

    getTile(col: number, row: number): HexTile | null {
        if (!Number.isInteger(col) || !Number.isInteger(row)) return null;
        if (col < 0 || row < 0 || col >= this.width || row >= this.height) return null;
        return this.tiles[row * this.width + col] ?? null;
    }

    getByIndex(index: number): HexTile | null {
        return this.tiles[index] ?? null;
    }
}

export function makeRandomTerrainPool(): number[] {
    const pool: number[] = [];
    for (let i = 0; i < RANDOMIZE_CODES.length; i++) {
        for (let j = 0; j < RANDOMIZE_WEIGHTS[i]; j++) pool.push(RANDOMIZE_CODES[i]);
    }
    return pool;
}

// MapUtils.RandomizeTerrain: only cells equal to 3 are replaced using
// uint(int(Math.random() * 100)) into the 100-entry weight pool.
export function randomizeTerrainDef(def: string, rng: () => number): string {
    const pool = makeRandomTerrainPool();
    const rows = def.split('\n');
    const out: string[] = [];
    for (let r = 0; r < rows.length; r++) {
        if (r > 0) out.push('\n');
        const cells = rows[r].split(',');
        for (let c = 0; c < cells.length; c++) {
            if (c > 0) out.push(',');
            if (Number(cells[c]) === 3) {
                const idx = Math.floor(rng() * 100);
                out.push(String(pool[idx] ?? pool[0]));
            } else {
                out.push(cells[c]);
            }
        }
    }
    return out.join('');
}

// FlxHexmap.loadHexMap: width from the first non-short row, height decreases
// for each short line (including a trailing blank line).
export function loadHexMap(def: string, hexTypes: Map<number, HexTypeDef>): WorldGrid {
    const lines = def.split('\n');
    let height = lines.length;
    const data: number[] = [];
    let width = 0;
    let i = 0;
    while (i < height) {
        const line = lines[i++];
        const cells = line.split(',');
        if (cells.length <= 1) {
            height -= 1;
        } else {
            if (width === 0) width = cells.length;
            for (let c = 0; c < width; c++) {
                const value = Number(cells[c]);
                data.push(Number.isFinite(value) ? Math.trunc(value) >>> 0 : 0);
            }
        }
    }
    const total = width * height;
    const tiles: HexTile[] = [];
    const gridMissing = new Set<number>();
    for (let index = 0; index < total; index++) {
        const col = index % width;
        const row = Math.floor(index / width);
        const code = data[index] ?? 0;
        let type = hexTypes.get(code);
        if (!type) {
            gridMissing.add(code);
            type = hexTypes.get(0) ?? {
                id: 1,
                code: 0,
                name: '海洋',
                desc: '深水',
                terrainCost: 11,
                vizLimiter: 0,
                vizIncrease: 0,
                passable: false,
                lightLevels: [0, 0, 0, 0, 0, 0],
                condIds: [],
                defaultCampId: 0,
                scavengeInitialId: 0,
                scavengeItemsIdPerHour: 0,
                treasureId: 3,
                campItems: 0,
                minRange: 0,
                maxRange: 0,
            };
        }
        const x = col * N_X_OFFSET + (row % 2 !== 0 ? N_X_OFFSET / 2 : 0);
        const y = row * N_Y_OFFSET;
        tiles.push({
            index,
            col,
            row,
            code,
            type,
            x,
            y,
            width: TILE_W,
            height: TILE_H,
            exploredState: 2,
            visited: false,
            scent: 0,
            scentOwner: null,
            barterTile: 0,
        });
    }
    const grid = new WorldGrid(width, height, tiles);
    for (const code of gridMissing) grid.missingTypes.push(code);
    return grid;
}

// MapUtils.GetHexDistance (note the y-parity stagger term).
export function hexDistance(a: { x: number; y: number }, b: { x: number; y: number }): number {
    const ax = a.x * 2 + (a.y % 2 === 0 ? 0 : 1);
    const ay = a.y;
    const bx = b.x * 2 + (b.y % 2 === 0 ? 0 : 1);
    const by = b.y;
    let dx = ax - bx;
    dx = dx > 0 ? dx : -dx;
    let dy = ay - by;
    dy = dy > 0 ? dy : -dy;
    dy -= dy > dx ? dx : dy;
    dy = dy / 2;
    return dx + dy;
}

function tileAtPoint(grid: WorldGrid, x: number, y: number): HexTile | null {
    // Non-integer coordinates index a missing Array property in AS3 -> null.
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) return null;
    return grid.getByIndex(y * grid.width + x) ?? null;
}

// MapUtils.GetHexRing: exact six-side traversal order. Non-integer candidate
// coordinates resolve to null, matching Flash Array access semantics.
export function getHexRing(grid: WorldGrid, center: { x: number; y: number }, radius: number): (HexTile | null)[] {
    const r = Math.max(0, Math.trunc(radius));
    if (r === 0) return [grid.getTile(center.x, center.y)];
    const result: (HexTile | null)[] = new Array(6 * r).fill(null);
    let out = 0;
    const odd = center.y % 2 === 1;
    const push = (x: number, y: number) => {
        result[out++] = tileAtPoint(grid, x, y);
    };
    for (let i = 0; i < r; i++) {
        let x = center.x + i / 2;
        if (odd) x = Math.ceil(x);
        push(x, center.y - 2 * r + i);
    }
    for (let i = 0; i < r; i++) {
        let x = center.x + r / 2;
        if (odd) x = Math.ceil(x);
        push(x, center.y - r + 2 * i);
    }
    for (let i = 0; i < r; i++) {
        let x = center.x + r / 2 - i / 2;
        if (odd) x = Math.ceil(x);
        push(x, center.y + r + i);
    }
    for (let i = 0; i < r; i++) {
        let x = center.x - i / 2;
        if (odd) x = Math.ceil(x);
        push(x, center.y + 2 * r - i);
    }
    for (let i = 0; i < r; i++) {
        let x = center.x - r / 2;
        if (odd) x = Math.ceil(x);
        push(x, center.y + r - 2 * i);
    }
    for (let i = 0; i < r; i++) {
        let x = center.x - r / 2 + i / 2;
        if (odd) x = Math.ceil(x);
        push(x, center.y - r - i);
    }
    return result;
}

// Six neighbours of the odd-r offset grid used by MapUtils.GetHexDistance.
// Order matches the screen-facing directions N, NE, SE, S, SW, NW.
export function getHexNeighbors(grid: WorldGrid, center: { x: number; y: number }): HexTile[] {
    const odd = center.y % 2 === 1;
    const offsets: [number, number][] = odd
        ? [[0, -2], [1, -1], [1, 1], [0, 2], [0, 1], [0, -1]]
        : [[0, -2], [0, -1], [0, 1], [0, 2], [-1, 1], [-1, -1]];
    const out: HexTile[] = [];
    for (const [dx, dy] of offsets) {
        const tile = grid.getTile(center.x + dx, center.y + dy);
        if (tile) out.push(tile);
    }
    return out;
}

export type HexRouteStep = { x: number; y: number; cost: number };

// Weighted six-direction route over passable tiles. Terrain cost is the edge
// weight; equal-cost paths keep the deterministic N,NE,SE,S,SW,NW order.
export function findHexRoute(
    grid: WorldGrid,
    from: { x: number; y: number },
    to: { x: number; y: number },
    canEnter: (tile: HexTile) => boolean = (tile) => tile.type.passable,
): HexRouteStep[] | null {
    const start = grid.getTile(from.x, from.y);
    const goal = grid.getTile(to.x, to.y);
    if (!start || !goal) return null;
    if (start === goal) return [];
    if (!canEnter(goal)) return null;
    type Node = { tile: HexTile; dist: number; seq: number };
    const heap: Node[] = [];
    let seq = 0;
    const push = (node: Node) => {
        heap.push(node);
        let i = heap.length - 1;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            const a = heap[i], b = heap[parent];
            if (a.dist > b.dist || (a.dist === b.dist && a.seq >= b.seq)) break;
            heap[i] = b; heap[parent] = a; i = parent;
        }
    };
    const pop = (): Node | null => {
        if (heap.length === 0) return null;
        const top = heap[0];
        const last = heap.pop()!;
        if (heap.length > 0) {
            heap[0] = last;
            let i = 0;
            for (;;) {
                const l = i * 2 + 1, r = l + 1;
                let best = i;
                const less = (x: number, y: number) => heap[x].dist < heap[y].dist ||
                    (heap[x].dist === heap[y].dist && heap[x].seq < heap[y].seq);
                if (l < heap.length && less(l, best)) best = l;
                if (r < heap.length && less(r, best)) best = r;
                if (best === i) break;
                const t = heap[i]; heap[i] = heap[best]; heap[best] = t; i = best;
            }
        }
        return top;
    };
    const key = (t: HexTile) => t.row * grid.width + t.col;
    const dist = new Map<number, number>();
    const prev = new Map<number, HexTile>();
    const done = new Set<number>();
    dist.set(key(start), 0);
    push({ tile: start, dist: 0, seq: seq++ });
    while (heap.length > 0) {
        const cur = pop()!;
        const ck = key(cur.tile);
        if (done.has(ck)) continue;
        done.add(ck);
        if (cur.tile === goal) break;
        for (const next of getHexNeighbors(grid, { x: cur.tile.col, y: cur.tile.row })) {
            if (!canEnter(next)) continue;
            const nk = key(next);
            if (done.has(nk)) continue;
            const edge = Number.isFinite(next.type.terrainCost) ? Math.max(0, next.type.terrainCost) : 0;
            const nd = cur.dist + edge;
            const old = dist.get(nk);
            if (old == null || nd < old) {
                dist.set(nk, nd);
                prev.set(nk, cur.tile);
                push({ tile: next, dist: nd, seq: seq++ });
            }
        }
    }
    const goalKey = key(goal);
    if (!dist.has(goalKey)) return null;
    const path: HexTile[] = [];
    let cur: HexTile | undefined = goal;
    while (cur && cur !== start) {
        path.push(cur);
        cur = prev.get(key(cur));
    }
    if (cur !== start) return null;
    path.reverse();
    return path.map((t) => ({
        x: t.col,
        y: t.row,
        cost: Number.isFinite(t.type.terrainCost) ? Math.max(0, t.type.terrainCost) : 0,
    }));
}

// MapUtils.CanSeeHex
export function canSeeHex(tile: HexTile | null, minLight: number, timeOfDay: number): boolean {
    if (!tile) return false;
    const light = tile.type.lightLevels[timeOfDay];
    if (light == null || Number.isNaN(light)) return false;
    return minLight <= light;
}

// MapUtils.GetVisibleHexes (scavenge/ground-loot side effect is applied by WorldSession.updateVisibility).
export function getVisibleHexes(
    grid: WorldGrid,
    center: { x: number; y: number },
    radiusNumber: number,
    minLight: number,
    timeOfDay: number,
): HexTile[] {
    const radius = Math.max(0, Math.trunc(radiusNumber));
    let prevRing = getHexRing(grid, center, 1);
    let flags: number[] = [2, 2, 2, 2, 2, 2];
    const centerTile = grid.getTile(center.x, center.y);
    const visible: HexTile[] = [];
    if (centerTile) visible.push(centerTile);
    for (let i = 0; i < 6; i++) {
        if (canSeeHex(prevRing[i], minLight, timeOfDay)) {
            flags[i] = 0;
            if (prevRing[i]) visible.push(prevRing[i]!);
        }
    }
    for (let r = 2; r <= radius; r++) {
        const ring = getHexRing(grid, center, r);
        const newFlags: number[] = [];
        for (let i = 0; i < prevRing.length; i++) {
            const parentIndex = Math.trunc((i * r) / (r - 1));
            const parent = prevRing[i];
            const open = parent != null && parent.type.vizLimiter === 0 && flags[i] === 0;
            if (i % (r - 1) === r - 2) {
                if (open) {
                    const a = ring[parentIndex] ?? null;
                    const b = ring[parentIndex + 1] ?? null;
                    if (canSeeHex(a, minLight, timeOfDay)) {
                        if (a) visible.push(a);
                        newFlags.push(0);
                    } else newFlags.push(2);
                    if (canSeeHex(b, minLight, timeOfDay)) {
                        if (b) visible.push(b);
                        newFlags.push(0);
                    } else newFlags.push(2);
                } else {
                    newFlags.push(2, 2);
                }
            } else if (open) {
                const a = ring[parentIndex] ?? null;
                if (canSeeHex(a, minLight, timeOfDay)) {
                    if (a) visible.push(a);
                    newFlags.push(0);
                } else newFlags.push(2);
            } else {
                newFlags.push(2);
            }
        }
        prevRing = ring;
        flags = newFlags;
    }
    return visible;
}

// MapUtils.GetHexUnderPoint
export function getHexUnderPoint(grid: WorldGrid, px: number, py: number): HexTile | null {
    let best: HexTile | null = null;
    let bestDist = -1;
    let idx = 0;
    const total = grid.totalTiles;
    const tiles = grid.tiles;
    while (idx < total) {
        const tile = tiles[idx];
        if (!tile) break;
        if (py - tile.y > tile.height || tile.x - px > tile.width) {
            idx += grid.width - (idx % grid.width) - 1;
        } else if (tile.y - py > 0) {
            break;
        }
        if (px > tile.x && px < tile.x + tile.width && py > tile.y && py < tile.y + tile.height) {
            const mx = tile.x + tile.width * 0.5;
            const my = tile.y + tile.height * 0.5;
            const dist = Math.abs(Math.sqrt((px - mx) * (px - mx) + (py - my) * (py - my)));
            if (bestDist < 0 || dist < bestDist) {
                bestDist = dist;
                best = tile;
            }
        }
        idx++;
    }
    return best;
}

// WeatherNode.GetTimeOfDay (sunrise 6, sunset 19)
export function getTimeOfDayHour(hour: number): number {
    const h = Math.floor(hour);
    if (h <= 4) return 5;
    if (h <= 8) return 0;
    if (h <= 12) return 1;
    if (h <= 16) return 2;
    if (h <= 18) return 3;
    if (h <= 21) return 4;
    return 5;
}

export const TIME_STRINGS = ['黎明', '早晨', '中午', '下午', '黄昏', '夜晚'];
const MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
export function timeOfDayString(date: DateParts): string {
    return TIME_STRINGS[getTimeOfDayHour(date.hour)];
}
export function monthName(month: number): string {
    return MONTHS[month - 1] ?? '';
}
export function weatherTimeString(date: DateParts, showClock: boolean): string {
    if (!showClock) return timeOfDayString(date);
    const hour = String(Math.trunc(date.hour)).padStart(2, '0');
    return `${hour}:00\n${monthName(date.month)} ${date.day}`;
}

export type WeatherState = {
    fTemp: number;
    fPrecipChance: number;
    fOvercastChance: number;
    bPrecip: boolean;
    bOvercast: boolean;
    strWeather: string;
    popup: string;
    skyDay: boolean;
    skyNight: boolean;
    skyCloud: boolean;
    skyRain: boolean;
    skySnow: boolean;
};

const WARM_PRECIP = ['下雨', '下毛毛细雨', '下倾盆大雨'];
const COLD_PRECIP = ['下冰雹', '下雪', '下雨夹雪'];
const TEMP_TYPES = ['极寒', '上冻', '寒冷', '凉爽', '温暖', '炎热', '炙热'];
const TEMP_TYPE_MAXES = [-40, 5, 32, 60, 75, 85, 95, 105];
const OVERCAST_TYPES = ['阴天', '多云', '大部多云'];
const NON_OVERCAST_TYPES = ['晴朗', '少部多云'];

export class WeatherSim {
    private readonly temps: number[];
    private readonly precips: number[];
    private readonly overcast: number[];
    last: WeatherState | null = null;

    constructor(data: GameData) {
        const num = (name: string) => {
            const value = Number(data.gameVars.get(name));
            return Number.isFinite(value) ? value : undefined;
        };
        const temps = [
            num('nTempJulyHigh'),
            num('nTempJulyLow'),
            num('nTempJulyVar'),
            num('nTempJanHigh'),
            num('nTempJanLow'),
            num('nTempJanVar'),
        ];
        const precips = [num('fPrecipChanceJuly'), num('fPrecipChanceJan'), num('fPrecipChanceVar')];
        const overcast = [num('fCloudChanceJuly'), num('fCloudChanceJan'), num('fCloudChanceVar')];
        if (temps.some((v) => v === undefined)) {
            this.temps = [80, 58, 25, 25, 8, 42];
            this.precips = [30, 50, 35];
            this.overcast = [20, 80, 30];
        } else {
            this.temps = temps as number[];
            this.precips = precips as number[];
            this.overcast = overcast as number[];
        }
    }

    // WeatherNode.GetTemperature (Date.getMonth()/getHours() are local date fields).
    private temperature(date: DateParts, rng: () => number): number {
        const jsMonth = date.month - 1;
        const l2 = this.temps[0] - this.temps[3];
        const l3 = this.temps[1] - this.temps[4];
        const l4 = this.temps[2] - this.temps[5];
        const l5 = Math.cos((2 * Math.PI * jsMonth) / 12);
        const l6 = (-l2 * l5 + Math.abs(l2)) / 2 + Math.min(this.temps[0], this.temps[3]);
        const l7 = (-l3 * l5 + Math.abs(l3)) / 2 + Math.min(this.temps[1], this.temps[4]);
        const l8 = (-l4 * l5 + Math.abs(l4)) / 2 + Math.min(this.temps[2], this.temps[5]);
        const l9 = l6 - l7;
        const hour = Math.floor(date.hour);
        const l10 = (-l9 * Math.cos((2 * Math.PI * hour) / 24) + Math.abs(l9)) / 2 + Math.min(l6, l7);
        return l10 + (2 * rng() - 1) * l8;
    }

    private precipChance(date: DateParts, rng: () => number): number {
        const jsMonth = date.month - 1;
        const l2 = this.precips[0] - this.precips[1];
        const l3 = (-l2 * Math.cos((2 * Math.PI * jsMonth) / 12) + Math.abs(l2)) / 2 + Math.min(this.precips[0], this.precips[1]);
        return l3 + (2 * rng() - 1) * this.precips[2];
    }

    private overcastChance(date: DateParts, rng: () => number): number {
        const jsMonth = date.month - 1;
        const l2 = this.overcast[0] - this.overcast[1];
        const l3 = (-l2 * Math.cos((2 * Math.PI * jsMonth) / 12) + Math.abs(l2)) / 2 + Math.min(this.overcast[0], this.overcast[1]);
        return l3 + (2 * rng() - 1) * this.overcast[2];
    }

    updateWeather(date: DateParts, rng: () => number = Math.random): WeatherState {
        let temp = this.temperature(date, rng);
        let precipChance = this.precipChance(date, rng);
        let overcastChance = this.overcastChance(date, rng);
        let precip = 100 * rng() < precipChance;
        let overcast = 100 * rng() < overcastChance;
        const last = this.last;
        if (last) {
            temp = 0.15 * temp + 0.85 * last.fTemp;
            precipChance = 0.15 * precipChance + 0.85 * last.fPrecipChance;
            overcastChance = 0.15 * overcastChance + 0.85 * last.fOvercastChance;
            if (precip !== last.bPrecip) precip = 100 * rng() < precipChance;
            if (overcast !== last.bOvercast) overcast = 100 * rng() < overcastChance;
        }
        let strWeather = NON_OVERCAST_TYPES[Math.floor(rng() * NON_OVERCAST_TYPES.length)] ?? NON_OVERCAST_TYPES[0];
        let skyCloud = false;
        let skyRain = false;
        let skySnow = false;
        if (precip || overcast) {
            overcast = true;
            strWeather = OVERCAST_TYPES[Math.floor(rng() * OVERCAST_TYPES.length)] ?? OVERCAST_TYPES[0];
            skyCloud = true;
            if (precip) {
                if (temp <= 32) {
                    strWeather += ', ' + (COLD_PRECIP[Math.floor(rng() * COLD_PRECIP.length)] ?? COLD_PRECIP[0]);
                } else {
                    strWeather += ', ' + (WARM_PRECIP[Math.floor(rng() * WARM_PRECIP.length)] ?? WARM_PRECIP[0]);
                }
            }
        }
        let prefix = '';
        for (let i = 0; i < TEMP_TYPES.length; i++) {
            if (temp <= TEMP_TYPE_MAXES[i]) break;
            prefix = TEMP_TYPES[i] + ', ';
        }
        strWeather = prefix + strWeather;
        const partly = strWeather.indexOf('Partly') !== -1;
        let skyDay = false;
        let skyNight = false;
        if (!overcast || partly) {
            if (partly) skyCloud = true;
            if (getTimeOfDayHour(date.hour) !== 5) skyDay = true;
            else skyNight = true;
        }
        if (precip) {
            // Source checks the English word "Snow"; localized Chinese strings never match,
            // so precipitation always selects the rain icon/sprite in this build.
            if (strWeather.indexOf('Snow') !== -1) skySnow = true;
            else skyRain = true;
        }
        const state: WeatherState = {
            fTemp: temp,
            fPrecipChance: precipChance,
            fOvercastChance: overcastChance,
            bPrecip: precip,
            bOvercast: overcast,
            strWeather,
            popup: strWeather,
            skyDay,
            skyNight,
            skyCloud,
            skyRain,
            skySnow,
        };
        this.last = state;
        return state;
    }
}

// Creature.Initialize defaults plus condition modifier whitelist used by the
// world map simulation. Fields outside this table are recorded as ignored.
export type PlayerStats = {
    fMovesPerTurnModifier: number;
    m_fMoveCost: number;
    m_fFatigueModifier: number;
    m_fMoveReserve: number;
    m_fMoveReserveRemainingMod: number;
    nVisionRange: number;
    fMinLightLevel: number;
    m_fLightLevel: number;
    m_fBaseDetectionLevel: number;
    m_fTrackingThreshold: number;
    m_fScent: number;
    m_fVisibility: number;
    fFoodConsumptionRate: number;
    fWaterConsumptionRate: number;
    fMinSafeTemp: number;
    fMaxSafeTemp: number;
    fBodyInsulation: number;
    m_fEncumberanceLimit: number;
    fSleepQuality: number;
    m_fHealPerHour: number;
    m_fHealPerHourMod: number;
    m_fImmuneRestoreRate: number;
    m_fBloodRestoreRate: number;
    fPassiveRewarmPerHour: number;
    WetTempAdjustMod: number;
    m_fDefense: number;
    m_fMoraleHidden: number;
    m_fSleepAwareness: number;
    m_nMorality: number;
    AttDmgMult: number;
    DefDmgMult: number;
};

const STAT_BASE: PlayerStats = {
    fMovesPerTurnModifier: 0,
    m_fMoveCost: 1,
    m_fFatigueModifier: 1,
    m_fMoveReserve: 1,
    m_fMoveReserveRemainingMod: 0,
    nVisionRange: 2,
    fMinLightLevel: 0.5,
    m_fLightLevel: 0,
    m_fBaseDetectionLevel: 0.5,
    m_fTrackingThreshold: 3,
    m_fScent: 4,
    m_fVisibility: 0.5,
    fFoodConsumptionRate: 1,
    fWaterConsumptionRate: 1,
    fMinSafeTemp: 82,
    fMaxSafeTemp: 110,
    fBodyInsulation: 4,
    m_fEncumberanceLimit: 100,
    fSleepQuality: 1,
    m_fHealPerHour: 0.1,
    m_fHealPerHourMod: 0,
    m_fImmuneRestoreRate: 0.006,
    m_fBloodRestoreRate: 0.00078125,
    fPassiveRewarmPerHour: 2.16,
    WetTempAdjustMod: 0,
    m_fDefense: 0,
    m_fMoraleHidden: 0,
    m_fSleepAwareness: 0.1,
    m_nMorality: 0,
    AttDmgMult: 0.5,
    DefDmgMult: 1,
};

const FIELD_ALIAS: Record<string, keyof PlayerStats> = {
    VisionRange: 'nVisionRange',
    MinLightLevel: 'fMinLightLevel',
    LightLevel: 'm_fLightLevel',
    BaseDetectionLevel: 'm_fBaseDetectionLevel',
    m_fMoveReserveRemaining: 'm_fMoveReserveRemainingMod',
    MinSafeTemp: 'fMinSafeTemp',
    MaxSafeTemp: 'fMaxSafeTemp',
    BodyInsulation: 'fBodyInsulation',
};

// Fields with immediate side effects on other systems (wounds, recipes, debt
// changes from consumed items, boolean flags) are not stat modifiers.
const NON_STAT_FIELDS = new Set([
    'fFoodDebt', 'fWaterDebt', 'WoundCut', 'WoundBruise',
    // Immediate Creature fields applied via applyConditionFieldEffects, not computePlayerStats:
    'm_fBloodLeft', 'm_fImmuneLeft', 'm_fPainLeft',
    'm_fBloodLeftBase', 'm_fImmuneLeftBase', 'm_fPainLeftBase', 'm_fMovesLeft', 'fSleepDebt', 'fCoreTemp', 'Money', 'CleanAndDress',
]);

export function isStatModifierField(field: string): boolean {
    const key = FIELD_ALIAS[field] ?? field;
    return Object.prototype.hasOwnProperty.call(STAT_BASE, key) && !NON_STAT_FIELDS.has(field);
}

export type ComputedStats = { stats: PlayerStats; ignoredFields: string[] };

export function computePlayerStats(
    data: GameData,
    conditions: Map<number, number>,
    extraMods?: { field: string; value: number }[],
): ComputedStats {
    const stats: PlayerStats = { ...STAT_BASE };
    const ignored = new Set<string>();
    for (const [id, count] of conditions) {
        if (count <= 0) continue;
        const def: ConditionDef | undefined = data.conditions.get(id);
        if (!def) continue;
        const times = def.stackable ? count : 1;
        for (let i = 0; i < def.fieldNames.length; i++) {
            const field = (def.fieldNames[i] ?? '').trim();
            if (field === '' || field === 'null' || field === 'undefined') continue;
            if (NON_STAT_FIELDS.has(field)) continue;
            const key = FIELD_ALIAS[field] ?? (field as keyof PlayerStats);
            if (!(key in stats)) {
                ignored.add(field);
                continue;
            }
            const mod = Number(def.modifiers[i] ?? 0);
            if (Number.isFinite(mod)) stats[key] += mod * times;
        }
    }
    for (const extra of extraMods ?? []) {
        const key = FIELD_ALIAS[extra.field] ?? (extra.field as keyof PlayerStats);
        if (key in stats && Number.isFinite(extra.value)) stats[key] += extra.value;
    }
    return { stats, ignoredFields: [...ignored].sort() };
}

// Text height helper matching FlxTextSprite (same calculation as text.ts).
export function textHeight(text: string, width: number, spec?: { font?: string; size?: number }): number {
    const s = bodyStyle(text, width);
    if (spec?.font) s.font = spec.font;
    if (spec?.size) s.size = spec.size;
    const lines = linesFor(s);
    const advance = s.font === 'pixelmid' ? 704 : s.font === 'pixeltiny' ? 1072 : 896;
    return Math.floor((lines.length * s.size * advance) / 1024 + 4);
}

export type WorldMessage = { text: string; color: number; alpha: number };

export type PlayerGameStats = {
    hoursSurvived: number;
    morality: number;
    causeOfDeath: string;
    log: string;
    conditions: string;
    encounterId: number;
    playerName: string;
    fatalConditions: number[];
    fatalDescriptions: string[];
    fatalDescriptionText: string;
    displayGameOverConditions: number[];
    playerImage: 'unresolved';
};

export type PlayerGameOverState = {
    active: true;
    stats: PlayerGameStats;
    statsText: string;
    logText: string;
    conditionsText: string;
    clipboardText: string;
    floatyText: string;
    saveKey: string;
    saveExisted: boolean;
    saveDeleted: boolean;
    battleClosed: boolean;
    playerAlive: false;
};

export type SaveDeleteResult = { key: string; existed: boolean; deleted: boolean };

export type WorldHost = {
    data: GameData;
    conditions: Map<number, number>;
    conditionStartMs?: Map<number, number>;
    crippled?: Set<number>;
    immunities?: Set<number>;
    visited?: number[];
    visits?: unknown[];
    transitions?: unknown[];
    leftFacility?: boolean;
    date: DateParts;
    hex: { x: number; y: number };
    inv: InventorySystem;
    wounds: WoundSystem;
    vitals: { blood: number; immune: number; pain: number; coreTemp: number; foodDebt: number; waterDebt: number; sleepDebt: number };
    vitalsBase?: { blood: number; immune: number; pain: number };
    alive?: boolean;
    deathReason?: string;
    startDate?: DateParts;
    gameStats?: PlayerGameStats | null;
    gameOver?: PlayerGameOverState | null;
    deleteSaveGame?(): SaveDeleteResult;
    readSaveGameRaw?(): string | null;
    writeSaveGameRaw?(raw: string): void;
    restoreSaveGameRaw?(raw: string | null): void;
    skills?: string[];
    traits?: string[];
    knownRecipeIds?: number[];
    morale?: number;
    gameNowMs?(): number;
    onCreatureEndTurnConditions?(hours: number, rng: () => number): void;
    degradeWoundEquipmentForTurn?(hours: number, rng: () => number): void;
    activeCampExtraMods?(): { field: string; value: number }[];
    worldAddCondition?(id: number, rng?: () => number): void;
    worldRemoveCondition?(id: number, rng?: () => number): void;
    onFatalCondition?(id: number): void;
    worldEncounterIssue?(id: number): string | null;
    updateCampItems?(rng?: () => number): void;
    onCreatureEquipAndTimeDegrade?(hours: number, nowMs: number, rng: () => number): void;
    onEndDMTurnTimeDegrade?(rng?: () => number): void;
    onMoveTimeDegrade?(rng?: () => number): void;
    onHexMovedCraftClear?(): void;
    applyPointerConditionFields?(id: number, sign: number): void;
    money: number;
    revealedHexes: Set<string>;
    mapLabels: Map<string, string>;
    teleportTrail: { x: number; y: number }[];
    consumedTriggers: Set<number>;
    messages: WorldMessage[];
    unsupportedWorld: string[];
    captureUnsupported?(): string[];
    restoreUnsupported?(values: string[]): void;
    groundFor(x: number, y: number): ItemInstance[];
    groundTotalValue?(x: number, y: number): number;
    message(text: string, color?: number): void;
    noteWorldUnsupported(text: string): void;
    playerName: string;
    playerLeader?: number;
    startHex: { x: number; y: number };
};

export const COLORS = {
    default: 0xffffff,
    bad: 0xff5d37,
    good: 0x00ff00,
    important: 0xffc600,
};

export const COND_BLUR = 109;
export const COND_RUN = 123;
export const COND_HIDDEN = 120;
export const COND_HIDDEN_MOVING = 121;
export const COND_OVERWEIGHT = 56;
export const COND_RESTOCK = 807;

export const HUNGER_STATES: [number, number][] = [
    [168, 2],
    [84, 3],
    [56, 4],
    [42, 5],
    [0, 104],
];
export const THIRST_STATES: [number, number][] = [
    [72, 32],
    [36, 31],
    [24, 30],
    [18, 62],
    [0, 105],
];
export const RESTED_STATES: [number, number][] = [
    [288, 6],
    [144, 7],
    [96, 8],
    [0, 103],
];

export function daysInMonth(year: number, month: number): number {
    const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month === 2) {
        const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
        return leap ? 29 : 28;
    }
    return days[month - 1] ?? 30;
}

export function conditionsSatisfiedBy(
    enc: { price: number; preconditions: number[] },
    conditions: Map<number, number>,
    money: number,
): boolean {
    if (enc.price > 0 && money < enc.price) return false;
    for (const cond of enc.preconditions) {
        if (cond === 0) continue;
        const present = (conditions.get(Math.abs(cond)) ?? 0) > 0;
        if (cond > 0 && !present) return false;
        if (cond < 0 && present) return false;
    }
    return true;
}

// Reference-data helper: rebuild the visibility result from the original
// tools/pixi/parity/reference.json terrainSample (keys "x,y" ->
// [vizLimiter, vizIncrease, "6 light levels"]) using the ported UpdateVisibility
// radius + MapUtils.GetVisibleHexes.
export function visibleFromReferenceSample(
    sample: Record<string, [number, number, string]>,
    center: { x: number; y: number },
    visionRange: number,
    minLight: number,
    timeOfDay: number,
): [number, number][] {
    const types = new Map<string, HexTypeDef>();
    const makeType = (vizLimiter: number, vizIncrease: number, light: string, code: number): HexTypeDef => ({
        id: code + 1,
        code,
        name: '',
        desc: '',
        terrainCost: 1,
        vizLimiter,
        vizIncrease,
        passable: vizLimiter === 0,
        lightLevels: light.split(',').map(Number),
        condIds: [],
        defaultCampId: 0,
        scavengeInitialId: 0,
        scavengeItemsIdPerHour: 0,
        treasureId: 3,
        campItems: 0,
        minRange: 0,
        maxRange: 0,
    });
    for (const [key, value] of Object.entries(sample)) {
        types.set(key, makeType(value[0], value[1], value[2], 0));
    }
    const fallback = makeType(2, 0, '0,0,0,0,0,0', 1);
    const tiles: HexTile[] = [];
    const width = 60;
    const height = 212;
    for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
            const key = col + ',' + row;
            const type = types.get(key) ?? fallback;
            tiles.push({
                index: row * width + col,
                col,
                row,
                code: type.code,
                type,
                x: col * N_X_OFFSET + (row % 2 !== 0 ? N_X_OFFSET / 2 : 0),
                y: row * N_Y_OFFSET,
                width: TILE_W,
                height: TILE_H,
                exploredState: 2,
                visited: false,
                scent: 0,
            });
        }
    }
    const grid = new WorldGrid(width, height, tiles);
    const centerTile = grid.getTile(center.x, center.y);
    if (!centerTile) return [];
    const light = centerTile.type.lightLevels[timeOfDay] ?? 0;
    const radius = Math.max(light * visionRange, 0) + centerTile.type.vizIncrease;
    return getVisibleHexes(grid, center, radius, minLight, timeOfDay).map((t) => [t.col, t.row] as [number, number]);
}
