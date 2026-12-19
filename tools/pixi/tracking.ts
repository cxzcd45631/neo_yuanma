import type { World } from './exploration';

type Point = { x: number; y: number };
type Trail = { age: number; strength: number; to: Point };
type Dog = Point & { home: string; hp: number; brave?: boolean; target?: Point; memory: number };
type Passable = (x: number, y: number) => boolean;
export const key = (p: Point) => p.x + ',' + p.y;
const point = ({x, y}: Point) => ({x, y});

export function trackingState() {
    return {
        dogs: [] as Dog[], spawned: [] as string[],
        tracks: {} as Record<string, Trail>, scents: {} as Record<string, Trail>,
        hiding: false, running: false, reserve: 1, aiming: false, inspected: '',
    };
}

// The map uses staggered rows, 80 px per half-column and 20 px per row.
export function distance(a: Point, b: Point) {
    const dx = Math.abs(2 * (a.x - b.x) + (a.y & 1) - (b.y & 1));
    return Math.max(dx, (dx + Math.abs(a.y - b.y)) / 2);
}

function neighbors({x, y}: Point, passable: Passable) {
    const left = x + (y & 1) - 1;
    return [{x, y:y-2}, {x:left, y:y-1}, {x:left+1, y:y-1},
            {x, y:y+2}, {x:left, y:y+1}, {x:left+1, y:y+1}]
        .filter(p => passable(p.x, p.y));
}

export function populate(s: World, passable: Passable) {
    const known = new Set([...s.spawned, ...s.defeated]);
    function spawn(x: number, y: number) {
        const home = key({x,y});
        if (known.has(home) || !passable(x,y) || home === '20,164') return;
        known.add(home);
        s.spawned.push(home);
        if (home !== key(s) && !s.dogs.some(d => key(d) === home))
            s.dogs.push({ x, y, home, brave: Math.random() < 0.8, hp: 60, memory: 0 });
    }
    for (let y = s.y - 10; y <= s.y + 10; y++)
        for (let x = s.x - 5; x <= s.x + 5; x++)
            if ((x === 19 && y === 165) || (x * 17 + y * 13) % 23 === 0) spawn(x,y);
    for (const tile of s.alerted) {
        const [x,y] = tile.split(',').map(Number);
        spawn(x,y);
    }
    s.alerted = [];
}

export function arrivalScent(scent: number, ap: number, moves: number) {
    return scent - ap / Math.max(1, moves);
}

export function leaveTrail(s: World, to: Point, skills: string[]) {
    // AlignCreatureToHex deposits scent on arrival, before paying terrain cost.
    const scent = 4 + (s.running ? 3 : 0) - (skills.includes('91.5') ? 2 : 0)
        + (s.wounds.some(w => !w.dressed && w.bleed > 0) ? 2 : 0);
    const strength = arrivalScent(scent, s.ap, s.movesPerTurn ?? 4);
    if (strength > (s.scents[key(to)]?.strength ?? 0))
        s.scents[key(to)] = { age: 0, strength, to: point(to) };
    s.aiming = false;
    s.inspected = '';
}

export function visibility(s: World, skills: string[]) {
    return 0.5 - (s.hiding ? (skills.includes('91.2') ? 0.5 : 0.25) : 0);
}

export function canDetect(visible: number, light: number, source: number, minimum: number, threshold: number) {
    return threshold < visible + light + source - minimum;
}

export function movementCost(cost: number, hiding: boolean, running: boolean) {
    return cost * (1 + Number(hiding) - 0.5 * Number(running));
}

export function takeStep(s: World, to: Point, terrain: number, skills: string[]) {
    leaveTrail(s, to, skills);
    s.ap = Math.max(0, s.ap - movementCost(terrain, s.hiding, s.running));
    if (s.running) {
        s.energy = Math.max(0, s.energy - terrain * 4);
        s.reserve = Math.max(0, s.reserve - 1);
        if (!s.reserve) s.running = false;
    }
    s.x = to.x;
    s.y = to.y;
}

export function fieldAction(s: World, command: string, skills: string[]) {
    if (command === 'main_run') {
        if (!s.running && s.reserve <= 0) return '奔跑储备不足，留出行动点结束回合。';
        s.running = !s.running;
        s.message = s.running ? '开始奔跑，脚印更明显。' : '停止奔跑。';
        return;
    }
    if (command === 'main_spy') {
        s.aiming = !s.aiming;
        s.message = s.aiming ? '选择侦查目标，消耗 1 行动点。' : '已取消侦查。';
        return;
    }
    if (command === 'main_hide' && s.hiding) {
        s.hiding = false;
        s.message = '玩家停止隐匿。';
        return;
    }
    if (s.ap < 1) return '行动点不足。';
    s.ap--;
    if (command === 'main_hide') {
        s.hiding = true;
        s.message = '玩家开始隐匿。';
    } else if (command === 'main_hidetracks') {
        const trail = s.scents[key(s)];
        if (trail) trail.strength *= skills.includes('91.5') ? 0.1 : 0.5;
        s.message = '已减弱当前地块的痕迹。';
    }
}

export function inspect(s: World, tile: Point, name: string) {
    if (s.ap < 1) return '行动点不足。';
    s.ap--;
    s.aiming = false;
    s.inspected = key(tile);
    const dog = s.dogs.find(d => key(d) === s.inspected);
    s.message = '玩家侦测 ' + name + (dog ? ' · 狗人，健康 ' + dog.hp : '。');
}

export function patrol(s: World, passable: Passable, night: boolean, skills: string[]) {
    for (const trails of [s.scents, s.tracks]) {
        for (const [tile, t] of Object.entries(trails)) {
            t.age++;
            t.strength -= s.cloud === 2 ? 2 : 1;
            if (t.strength <= 0) delete trails[tile];
        }
    }
    s.inspected = '';
    s.aiming = false;
    const radius = s.fires[key(s)] || s.running ? 4 : s.hiding ?
        (skills.includes('91.2') ? 0 : 1) : night || s.cloud === 2 ? 1 : 2;
    let attacker: Dog | undefined;
    const occupied = new Set(s.dogs.map(key));
    for (const dog of s.dogs) {
        const range = distance(s, dog);
        if (range > 7) continue;
        const next = neighbors(dog, passable).filter(p => !occupied.has(key(p)));
        const trail = [dog, ...next].map(p => s.scents[key(p)]).filter(t => t && t.strength >= 1)
            .sort((a,b) => a.age - b.age || b.strength - a.strength)[0];
        if (range <= radius || trail) {
            dog.target = range <= radius ? point(s) : point(trail.to);
            dog.memory = 3;
        } else if (dog.target && --dog.memory <= 0) dog.target = undefined;
        // Allow a short start near the cryo facility before patrols close in.
        const safe = key(s) === '20,164' || (s.turn <= 4 && distance(s, {x:20,y:164}) <= 1);
        if (range === 1 && range <= radius && !safe) {
            attacker ??= dog;
            continue;
        }
        const choices = next.filter(p => key(p) !== key(s) && key(p) !== '20,164');
        if (!choices.length) continue;
        const target = dog.target;
        const dest = target ? choices.sort((a,b) => distance(a,target) - distance(b,target))[0]
            : choices[(s.turn + dog.x + dog.y) % choices.length];
        if (target && distance(dest,target) >= distance(dog,target)) continue;
        occupied.delete(key(dog));
        s.tracks[key(dog)] = { age: 0, strength: 3, to: dest };
        Object.assign(dog, dest);
        occupied.add(key(dog));
        if (distance(s,dog) === 1 && !s.message.includes('脚步声')) s.message += ' · 附近传来脚步声';
    }
    return attacker;
}

export function escapeTile(s: World, dog: Dog, passable: Passable) {
    return neighbors(s, passable).filter(p => !s.dogs.some(d => key(d) === key(p)))
        .sort((a,b) => distance(b,dog) - distance(a,dog))[0];
}

// MapUtils.GetHexRing walks clockwise from north in doubled column coordinates.
function ring(center: Point, radius: number) {
    let col = 2 * center.x + (center.y & 1), y = center.y - 2 * radius;
    const cells: Point[] = [];
    for (const [dx,dy] of [[1,1],[0,2],[-1,1],[-1,-1],[0,-2],[1,-1]]) {
        for (let step = 0; step < radius; step++) {
            cells.push({ x: Math.floor(col / 2), y });
            col += dx;
            y += dy;
        }
    }
    return cells;
}

type Terrain = Record<string,string>;
export function fieldOfView(center: Point, period: number, vision: number, minimum: number,
    terrain: (p: Point) => Terrain | undefined) {
    const origin = terrain(center)!;
    const light = (tile: Terrain) => Number(tile.vLightLevels.split(',')[period]);
    const range = Math.floor(light(origin) * vision + Number(origin.nVizIncrease));
    const visible = new Set([key(center)]);
    // The first ring only requires light. Outer rings inherit terrain occlusion.
    let previous: Point[] = [];
    for (let r = 1; r <= Math.max(1,range); r++) {
        const cells = ring(center,r);
        for (let i = 0; i < cells.length; i++) {
            const p = cells[i], tile = terrain(p);
            if (!tile || light(tile) < minimum) continue;
            if (r > 1) {
                const parent = previous[i - Math.floor(i/r) - Number(i%r === r-1)];
                if (!visible.has(key(parent)) || Number(terrain(parent)!.nVizLimiter)) continue;
            }
            visible.add(key(p));
        }
        previous = cells;
    }
    return visible;
}
