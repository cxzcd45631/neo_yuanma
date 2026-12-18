import type { World } from './exploration';

type Point = { x: number; y: number };
type Trail = { age: number; strength: number; to: Point };
type Dog = Point & { home: string; hp: number; target?: Point; memory: number };
type Passable = (x: number, y: number) => boolean;
export const key = (p: Point) => p.x + ',' + p.y;
const point = ({x, y}: Point) => ({x, y});

export function trackingState() {
    return {
        dogs: [] as Dog[], spawned: [] as string[],
        tracks: {} as Record<string, Trail>, scents: {} as Record<string, Trail>,
        hiding: false, running: false, scouted: false, masked: false,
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
            s.dogs.push({ x, y, home, hp: 60, memory: 0 });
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

export function leaveTrail(s: World, to: Point, skills: string[]) {
    const strength = s.running ? 6 : s.hiding ? (skills.includes('91.2') ? 0.5 : 1) : 3;
    if (!s.masked) s.scents[key(s)] = { age: 0, strength, to: point(to) };
    s.masked = s.scouted = false;
}

export function fieldAction(s: World, command: string, skills: string[]) {
    if (command === 'main_run') {
        if (!s.running && s.energy < 10) return '太疲劳，无法奔跑。';
        s.running = !s.running;
        s.hiding = false;
        s.message = s.running ? '开始奔跑，脚印更明显。' : '停止奔跑。';
        return;
    }
    if (command === 'main_hide' && s.hiding) {
        s.hiding = false;
        s.message = '玩家停止隐匿。';
        return;
    }
    if (s.ap < 1) return '行动点不足。';
    if (command === 'main_spy' && s.scouted) return '这里已经侦查过了。';
    if (command === 'main_hidetracks' && s.masked) return '此处痕迹已掩盖。';
    s.ap--;
    if (command === 'main_hide') {
        s.running = false;
        s.hiding = true;
        s.message = '玩家开始隐匿。';
    } else if (command === 'main_hidetracks') {
        const trail = s.scents[key(s)];
        if (trail) trail.strength *= skills.includes('91.5') ? 0.1 : 0.5;
        s.masked = true;
        s.message = '已掩盖此处痕迹，离开时不留脚印。';
    } else {
        s.scouted = true;
        s.message = '侦查中，悬停查看足迹。移动或结束回合后失效。';
    }
}

export function patrol(s: World, passable: Passable, night: boolean, skills: string[]) {
    for (const trails of [s.scents, s.tracks]) {
        for (const [tile, t] of Object.entries(trails)) {
            t.age++;
            t.strength -= s.cloud === 2 ? 2 : 0.5;
            if (t.strength <= 0) delete trails[tile];
        }
    }
    s.scouted = false;
    const radius = s.fires[key(s)] || s.running ? 4 : s.hiding ?
        (skills.includes('91.2') || s.masked ? 0 : 1) : night || s.cloud === 2 ? 1 : 2;
    let attacker: Dog | undefined;
    const occupied = new Set(s.dogs.map(key));
    for (const dog of s.dogs) {
        const range = distance(s, dog);
        if (range > 7) continue;
        const next = neighbors(dog, passable).filter(p => !occupied.has(key(p)));
        const trail = [dog, ...next].map(p => s.scents[key(p)]).filter(Boolean)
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
