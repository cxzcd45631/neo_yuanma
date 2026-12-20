import { leadership, coordinate, attitude, affiliation, profile, standing, friendly, regionalSource, distance, makeActor } from './actors.ts';
import { trait, effort, exertion } from './traits.ts';
import type { Stack, World } from './exploration';
// Set by exploration so node --experimental-strip-types can load this module alone.
export let looterPack: (table?:string) => { id: string; n: number }[] = () => [];
export function setLooterPack(factory: (table?:string) => { id: string; n: number }[]) {
    looterPack = factory;
}

export type Point = { x: number; y: number };
type Trail = {owner?:string;faction?:number; age: number; strength: number; to: Point };
type Injuries = {
    blinded?:boolean;
    diseases?:Record<number,number>;
    symptoms?:number[];
    injuries?: Record<string,{cut:number;blunt:number;bandaged?:boolean;infection?:number;fractured?:boolean;splinted?:boolean}>;
};
export type Dog = Point & Injuries & {
    embedded?: Stack[];
    home: string;
    hp: number;
    brave?: boolean;
    tracker?: boolean;
    avoid?: string;
    avoidTurns?: number;
    activity?: string;
    target?: Point;
    memory: number;
};
type Passable = (x: number, y: number) => boolean;
export const key = (p: Point) => p.x + ',' + p.y;
const point = ({ x, y }: Point) => ({ x, y });

export function trackingState() {
    return {
        roamers: [] as Roamer[],
        dogs: [] as Dog[],
        tensionClock: Date.now(),
        spawned: [] as string[],
        tracks: {} as Record<string, Trail>,
        scents: {} as Record<string, Trail>,
        hiding: false,
        running: false,
        reserve: 1,
        aiming: false,
        inspected: '',
    };
}

// The map uses staggered rows, 80 px per half-column and 20 px per row.
export { distance };

function neighbors({ x, y }: Point, passable: Passable) {
    const left = x + (y & 1) - 1;
    return [
        { x, y: y - 2 },
        { x: left, y: y - 1 },
        { x: left + 1, y: y - 1 },
        { x, y: y + 2 },
        { x: left, y: y + 1 },
        { x: left + 1, y: y + 1 },
    ].filter((p) => passable(p.x, p.y));
}

// DM.CreateTension chooses a passable frontier hex outside the opening area.
// Keep special actors and carried loot when retiring distant ambient groups.
let campVisibility = (s:World)=>0;
let armsDisabled = (s:World)=>false;
export function bindFieldRules(camp:typeof campVisibility,arms:typeof armsDisabled) {
    campVisibility=camp;
    armsDisabled=arms;
}
const boundaries=new Map<string,number[]>();
export function initBoundaries(rows:Record<string,string>[]) {
    boundaries.clear();
    for (const r of rows) {
        if (!+r.bLocBased || +r.bAIPassable) continue;
        const [x,y,radius]=r.aArea.split(',').map(Number);
        for (const pos of radius?ring({x,y},radius):[{x,y}]) {
            const tile=key(pos);
            boundaries.set(tile,[...boundaries.get(tile)??[],+r.id]);
        }
    }
}
export function forbiddenTile(s:World,p:Point) {
    return forbidden.has(key(p)) || !!boundaries.get(key(p))?.some(id=>!s.plot.done.includes(id));
}
const forbidden = new Set<string>();
export function initForbidden(rows: Record<string, string>[]) {
    forbidden.clear();
    for (const row of rows) forbidden.add(row.nX + ',' + row.nY);
}
export const populationCaps = { global: 66, local: 6 };
function countPopulation(s: World) {
    return s.dogs.length + s.roamers.length;
}
// Creature.SpawnNewCreature checks the summoner's faction on ring 3 and the origin.
export function summon(s: World, id: number) {
    const p = profile(id);
    if (!p || countPopulation(s) >= populationCaps.global) return;
    const zone = new Set([...ring(s,3).map(key),key(s)]);
    const allies = s.roamers.filter(a => zone.has(key(a)) && profile(a.creature ?? a.kind)?.faction === 0);
    if (allies.length + 1 >= populationCaps.local) return;
    const a = makeActor({x:s.x,y:s.y},id);
    let index=0;
    do { a.uid='summon/'+s.turn+'/'+id+'/'+index++; } while (s.roamers.some(other=>other.uid===a.uid));
    if (p.human) {
        a.pack=looterPack(p.treasure);
        if (a.attack?.name==='拳头') delete a.attack;
    }
    s.roamers.push(a);
}
function canSpawn(s: World, pos: Point, id: number) {
    if (countPopulation(s) >= populationCaps.global || forbiddenTile(s,pos)) return false;
    const faction = profile(id)?.faction ?? id;
    const same = s.roamers.filter(
        (a) => distance(a, pos) <= 7 && (profile(a.creature ?? a.kind)?.faction ?? a.kind) === faction,
    );
    const dogs =
        faction === (profile(1)?.faction ?? 1) ? s.dogs.filter((d) => distance(d, pos) <= 7).length : 0;
    return same.length + dogs < populationCaps.local;
}
export function refreshPopulation(s: World, passable: Passable, now = Date.now(), roll = Math.random) {
    if (s.fight || s.plot.active || now - s.tensionClock <= 60000) return;
    s.tensionClock = now;
    const keep = (p: Point) => distance(p, s) <= 22;
    s.roamers = s.roamers.filter((a) => a.plotActor || a.embedded?.length || a.cargo || a.peace || a.opinionDelta || keep(a));
    s.dogs = s.dogs.filter((d) => keep(d) || d.embedded?.length || d.memory > 0);
    s.spawned = s.spawned.filter((home) => s.dogs.some((d) => d.home === home));
    if (countPopulation(s) >= populationCaps.global) return;
    const seen = new Set(s.seen);
    const candidates = s.seen
        .map((k) => {
            const [x, y] = k.split(',').map(Number);
            return { x, y };
        })
        .filter(
            (p) =>
                distance(s, p) >= 2 &&
                distance(s, p) <= 6 &&
                distance({ x: 20, y: 164 }, p) > 1 &&
                passable(p.x, p.y) &&
                !forbiddenTile(s,p) &&
                neighbors(p, passable).some((n) => !seen.has(key(n))) &&
                !s.dogs.some((d) => key(d) === key(p) || d.home === key(p)) &&
                !s.roamers.some((a) => key(a) === key(p)),
        );
    if (!candidates.length) return;
    const pos = candidates[Math.floor(roll() * candidates.length)];
    const { id, minimum } = regionalSource(pos, roll);
    if (!profile(id)) return;
    for (let i = 0; i < minimum && canSpawn(s, pos, id); i++) {
        if (id === 1) {
            s.dogs.push({
                ...pos,
                home: key(pos),
                tracker: roll() < 0.5,
                brave: roll() < 0.8,
                hp: 60,
                memory: 0,
            });
            break;
        }
        const a = makeActor(pos, id);
        a.uid = 'regional/' + now + '/' + i;
        if (profile(id)?.human) {
            a.pack = looterPack(profile(id)?.treasure);
            if (a.attack?.name === '拳头') delete a.attack;
        }
        s.roamers.push(a);
    }
}

export function populate(s: World, passable: Passable) {
    s.roamers ??= [];
    const known = new Set([...s.spawned, ...s.defeated]);
    function spawn(x: number, y: number) {
        const home = key({ x, y });
        if (!canSpawn(s,{x,y},1) || known.has(home) || !passable(x, y) || home === '20,164') return;
        known.add(home);
        s.spawned.push(home);
        if (
            home !== key(s) &&
            !s.roamers.some((a) => key(a) === home) &&
            !s.dogs.some((d) => key(d) === home)
        )
            s.dogs.push({
                x,
                y,
                home,
                tracker: Math.random() < 0.5,
                brave: Math.random() < 0.8,
                hp: 60,
                memory: 0,
            });
    }
    for (let y = s.y - 10; y <= s.y + 10; y++)
        for (let x = s.x - 5; x <= s.x + 5; x++)
            if ((x === 19 && y === 165) || (x * 17 + y * 13) % 23 === 0) spawn(x, y);
    for (const tile of s.alerted) {
        const [x, y] = tile.split(',').map(Number);
        spawn(x, y);
    }
    s.alerted = [];
    for (let y = s.y - 8; y <= s.y + 8; y++)
        for (let x = s.x - 4; x <= s.x + 4; x++) {
            const pos = { x, y },
                hash = (x * 31 + y * 17) % 59;
            if (hash !== 0 && hash !== 23) continue;
            if (countPopulation(s)>=populationCaps.global || forbiddenTile(s,pos) || !passable(x, y) || distance(s, pos) < 2 || key(pos) === '20,164' || known.has(key(pos)))
                continue;
            if (
                s.roamers.some((a) => key(a.home) === key(pos) || key(a) === key(pos)) ||
                s.dogs.some((d) => key(d) === key(pos))
            )
                continue;
            if (hash === 0) {
                // Retain the existing tutorial population inside the starting safe area.
                const {id,count}=distance(pos,{x:20,y:164})>10 ? regionalSource(pos) : {id:2,count:1};
                if (id===1) { spawn(x,y); continue; }
                if (id!==2 || count>1) {
                    for (let i=0;i<count && canSpawn(s,pos,id);i++) {
                        const a=makeActor(pos,id);
                        a.uid=key(pos)+'/'+id+'/'+i;
                        if (profile(id)?.human) {
                            a.pack=looterPack(profile(id)?.treasure);
                            if (a.attack?.name==='拳头') delete a.attack;
                        }
                        s.roamers.push(a);
                    }
                    continue;
                }
                // Base conditions 52/61/150: mood from 运动健将/虚弱, timidity, weak damage.
                if (!canSpawn(s,pos,2)) continue;
                const strong = Math.random() < 0.5;
                const weak = Math.random() < 0.5;
                const timid = Math.random() < 0.5;
                s.roamers.push({ x, y, home: pos, kind: 2, activity: '观察', leader:Math.random(), hp: 60, timid, weak,
                    mood: (strong ? 0.15 : 0) + (weak ? -0.3 : 0),
                    pack: looterPack() });
            } else {
                if (!canSpawn(s,pos,8)) continue;
                s.roamers.push(profile(8) ? makeActor(pos,8) : { x, y, home: pos, kind: 8, activity: '观察' });
            }
        }
}

export function arrivalScent(scent: number, ap: number, moves: number) {
    return scent - ap / Math.max(1, moves);
}

export function leaveTrail(s: World, to: Point, skills: string[]) {
    // AlignCreatureToHex deposits scent on arrival, before paying terrain cost.
    const scent =
        4 +
        exertion(s,'m_fScent',0,skills) +
        (s.wounds.some((w) => !w.dressed && w.bleed > 0) ? 2 : 0);
    const strength = arrivalScent(scent, s.ap, s.movesPerTurn ?? 4);
    if (strength > (s.scents[key(to)]?.strength ?? 0))
        s.scents[key(to)] = { owner:'玩家',faction:0,age: 0, strength, to: point(to) };
    s.aiming = false;
    s.inspected = '';
}

export function visibility(s: World, skills: string[]) {
    const lamp=['34.1','8.18','8.19'].includes(s.gear?.['照明']);
    return campVisibility(s) + (lamp?1:0.5) + trait(s,'m_fVisibility',skills) - (s.hiding ? (skills.includes('91.2') ? 0.5 : 0.25) : 0);
}

export function canDetect(
    visible: number,
    light: number,
    source: number,
    minimum: number,
    threshold: number,
) {
    return threshold < visible + light + source - minimum;
}

export function movementCost(cost: number, hiding: boolean, running: boolean) {
    return cost * (1 + Number(hiding) - 0.5 * Number(running));
}

export function takeStep(s: World, to: Point, terrain: number, skills: string[], load = 0) {
    leaveTrail(s, to, skills);
    // Encounter trigger 7 is a return to the starting hex, not character creation.
    if (to.x === 20 && to.y === 164 && (s.x !== 20 || s.y !== 164)) s.returnedToCryo = true;
    s.ap = Math.max(0, s.ap - movementCost(terrain, s.hiding, s.running));
    s.energy = Math.max(0,s.energy - effort(s,terrain,load));
    if (s.running) {
        s.reserve = Math.max(0, s.reserve - 1);
        if (!s.reserve) s.running = false;
    }
    s.x = to.x;
    s.y = to.y;
}

export function fieldAction(s: World, command: string, skills: string[]) {
    if (command === 'main_run') {
        if (s.gear['载具']) return '拖行载具时无法奔跑。';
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
    if (command==="main_hidetracks" && armsDisabled(s)) return "双臂失能，无法掩盖足迹。";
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
    const dog = s.dogs.find((d) => key(d) === s.inspected);
    const actor = s.roamers?.find((a) => key(a) === s.inspected);
    if (actor) {
        s.message = name + ' · ' + (actor.name ?? species[actor.kind].name) + ' · ' + affiliation(s,actor) + ' · ' + actor.activity;
        return;
    }
    s.message = '玩家侦测 ' + name + (dog ? ' · 狗人，健康 ' + dog.hp : '。');
}

// AICreature.ApproachHex uses the sign of the projected displacement, then
// tries the western fallback on that side of the ring before staying put.
export function heading(from: Point, target: Point, allowed: Passable, flee = false) {
    const sign = flee ? -1 : 1;
    const dx = sign * (2 * (target.x - from.x) + (target.y & 1) - (from.y & 1));
    const north = sign * (target.y - from.y) < 0;
    const cells = ring(from, 1);
    const preferred = north ? (dx === 0 ? 0 : dx > 0 ? 1 : 5) : dx === 0 ? 3 : dx > 0 ? 2 : 4;
    for (const index of [preferred, north ? 5 : 4]) {
        const p = cells[index];
        if (allowed(p.x, p.y)) return p;
    }
    return point(from);
}

export const species = {
    1: { name: '狗人', image: 'CreDogman.png', moves: 3, threshold: 1.5, tracks: true, loots: false, attack: '爪子', wield: '利爪', corpse: '16.1' },
    2: { name: '掠夺者', image: 'CreHuman.png', moves: 4, threshold: 3, tracks: false, loots: true, attack: '拳头', wield: '拳头', corpse: '16.2' },
    8: { name: '鹿', image: 'CreDeerDoe.png', moves: 5, threshold: 3, tracks: false, loots: false, attack: '脚踢', wield: '脚踢', corpse: '16.3' },
} as const;

export type Roamer = Point & Injuries & { returnToSleep?:boolean;leader?:number; baseWeak?:boolean; opinions?:Record<number,number>; awareness?:number; core?:number; awakeHours?:number; sleepLeft?:number; loadout?:Record<string,number>; locked?:number[]; embedded?: Stack[]; foodDebt?:number; waterDebt?:number; kind: 2 | 8; home: Point; cargo?: Stack; activity: string; hp?: number; timid?: boolean; mood?: number; weak?: boolean; pack?: (Pick<Stack,"id"|"n"> & Partial<Stack>)[]; avoid?: string; avoidTurns?: number;
    opinionDelta?:number; peace?: boolean; uid?:string; name?: string; image?: string; corpse?: string; moves?: number; hostile?: boolean; plotActor?: boolean; creature?: number;
    attack?: { penetration?: number; name: string; range: number; cut: number; blunt: number; morale: number } };
type Rules = {
    cost: (p: Point) => number;
    value: (item: Stack) => number;
    campSight?:(site:World["camps"][string]["sites"][number])=>number;
    canCarry?: (a:Roamer,item:Stack)=>boolean;
    deposit: (tile: Point, item: Stack) => boolean;
    threat: number;
    canShoot?: (a:Roamer,range:number)=>boolean;
    clash?: (a:Roamer,b:Roamer)=>void;
};

export function mapMorale(own: number, threat: number, range: number, allies: number, roll: number) {
    const factor = 1 + Math.max(3 - range, 0) / 3;
    const jitter = (2 * roll - 1) ** 3 * 0.0625;
    return own + allies * 0.2 - 0.1 + jitter - threat * (1 + (threat < 0 ? -factor : factor));
}

function roam(s: World, passable: Passable, radius: number, rules: Rules, roll: () => number) {
    const actors = [...s.roamers ?? []].sort((a,b)=>leadership(b)-leadership(a));
    const orders=new Map<Roamer,{target?:Roamer;flee:boolean}>();
    const leaders=coordinate(actors.filter(a=>distance(a,s)<=7));
    const occupied = new Set([...s.dogs, ...actors, s].map(key));
    let attacker: Roamer | undefined;
    for (const a of actors) {
        if (a.hp===0 || distance(a, s) > 7) continue;
        if (a.sleepLeft && (distance(a,s)>1 || s.hiding)) {a.activity='睡眠';continue;}
        if (a.sleepLeft) a.sleepLeft=0;
        if (a.cargo && key(a)===key(a.home) && rules.deposit(a.home,a.cargo)) delete a.cargo;
        const config = species[a.kind];
        const id=a.creature ?? a.kind;
        const peaceful=friendly(s,a);
        const loots=config.loots && (!a.creature || !!profile(id)?.human);
        const order=orders.get(leaders.get(a)!);
        const rival=order?.target ?? actors.find(b=>b!==a && b.hp!==0 && distance(a,b)<=(a.blinded?0:2) &&
            attitude(a,profile(b.creature ?? b.kind)?.faction ?? b.kind)<0);
        if (a.avoid) {
            a.avoidTurns = (a.avoidTurns ?? 0) - 1;
            if (a.avoidTurns < 0) a.avoid = undefined;
        }
        const allowed = (x: number, y: number) =>
            passable(x, y) && !occupied.has(key({ x, y })) && key({ x, y }) !== '20,164' && key({ x, y }) !== a.avoid;
        const limp=Object.entries(a.injuries??{}).some(([site,w])=>site.endsWith('腿') && w.fractured && !w.splinted);
        for (let ap = limp ? 1 : a.moves ?? config.moves; ap > 0; ) {
            const options = neighbors(a, allowed);
            if (!options.length) break;
            const range = distance(a, s);
            const danger = !order?.target && !peaceful && (range===0 || (!a.blinded && (!!a.hostile || range<=radius)));
            let dest: Point | undefined;
            if (danger) {
                const flee = order?.flee ?? (a.kind === 8 || ((a.hp??60)<15 && !!a.injuries && !a.hostile) || a.avoid === key(s) || (!a.hostile && mapMorale(0, rules.threat, range, 1, roll()) < 0));
                orders.set(a,{flee});
                a.activity = flee ? '逃跑' : '跟踪';
                if (!flee) {
                    if (range === 0) {
                        attacker = a;
                        break;
                    }
                    // AICreature.Move follows the player and only engages on the same hex.
                    dest = heading(a, s, (x, y) => allowed(x, y) || (passable(x,y) && key({ x, y }) === key(s)), false);
                    if (key(dest) === key(s)) {
                        attacker = a;
                        break;
                    }
                } else dest = heading(a, s, allowed, true);
            } else if(a.returnToSleep){
                if(key(a)===key(a.home))break;
                a.activity='回营睡眠';
                dest=heading(a,a.home,allowed);
            } else if (rival) {
                const flee=order?.flee ?? (a.kind===8 || !!a.timid || (a.hp ?? 60)<30);
                if (rival.hp===0) break;
                orders.set(a,{target:rival,flee});
                a.activity=flee?'躲避敌对阵营':'追踪敌对阵营';
                if (!flee && (distance(a,rival)<=1 || rules.canShoot?.(a,distance(a,rival)))) {
                    rules.clash?.(a,rival);
                    break;
                }
                dest=heading(a,rival,allowed,flee);
            } else if (a.creature===17 && a.peace && distance(a,s)>1) {
                a.activity='护卫';
                dest=heading(a,s,allowed);
            } else if ([26,27,28].includes(id) && (a.foodDebt??0)>=23) {
                dest=[a,...options].find(p=>s.ground[key(p)]?.some(t=>['101.6','101.9','101.13','101.11'].includes(t.id)));
                if (dest) a.activity='寻找补给';
            } else if ((a.waterDebt??0)>=11 || (a.foodDebt??0)>=23) {
                const food=(item:Stack)=>!item.inside?.length && ((a.waterDebt??0)>=11 && item.id==='98.1' ||
                    (a.foodDebt??0)>=23 && (a.kind===8 ? item.id==='101.12' : ['101.13','101.11'].includes(item.id)));
                dest=[a,...options].find(tile=>s.ground[key(tile)]?.some(food));
                if (dest) {
                    a.activity='寻找补给';
                    if (key(dest)===key(a)) break;
                } else if (a.cargo) dest=heading(a,a.home,allowed);
            } else if (peaceful && !a.cargo) {
                a.activity='友好巡逻';
                dest=distance(a,a.home)>2 ? heading(a,a.home,allowed) : options[Math.floor(roll()*options.length)];
            } else if (a.cargo) {
                a.activity = '返回营地';
                dest = heading(a, a.home, allowed);
            } else if (loots) {
                let best = 0;
                for (const tile of [a, ...options]) {
                    if (key(tile) === key(a.home)) continue;
                    const value = (s.ground[key(tile)] ?? []).reduce(
                        (sum, item) => sum + rules.value(item),
                        0,
                    );
                    if (value > best) {
                        best = value;
                        dest = tile;
                    }
                }
                if (dest) a.activity = '搜寻物资';
            }
            if (!dest) a.activity = a.kind === 8 ? '觅食' : '巡逻';
            if (!dest || (key(dest) === key(a) && danger))
                dest = options[Math.floor(roll() * options.length)];
            if (a.activity==='寻找补给' && key(dest)===key(a)) break;
            if (key(a) !== key(s)) occupied.delete(key(a));
            const source=key(a),prior=s.scents[key(dest)];
            Object.assign(a, point(dest));
            const trail={age:0,strength:config.moves,to:point(dest),owner:a.name??config.name,faction:profile(id)?.faction??id};
            if((s.tracks[source]?.strength??0)<trail.strength) s.tracks[source]=trail;
            if((s.scents[key(a)]?.strength??0)<trail.strength) s.scents[key(a)]=trail;
            occupied.add(key(a));
            ap -= Math.max(1, rules.cost(a));
            if (a.activity === '逃跑' && distance(a, s) > radius) break;
            if (a.activity==='寻找补给') break;
            if (danger || rival || peaceful || !loots) continue;
            if (a.cargo && key(a) === key(a.home)) {
                if (rules.deposit(a.home, a.cargo)) delete a.cargo;
                break;
            }
            const scent=prior;
            const faction=profile(id)?.faction??id;
            if(scent?.faction && scent.faction!==faction && attitude(a,scent.faction)>0) continue;
            const tile=s.camps?.[key(a)];
            const sources=[s.ground[key(a)]??[]];
            if(tile && sources[0].some(t=>rules.value(t)>0)) sources.push(...tile.sites.filter(site=>
                (rules.campSight?.(site)??site.base[4]??0)+0.5>roll()).map(site=>site.items));
            const loot=sources.flat();
            if (!a.cargo && loot?.length && key(a) !== key(a.home) && scent) {
                const available=loot.filter(item=>rules.canCarry?.(a,item)??true);
                if (!available.length) continue;
                const best = available.reduce((x, y) => (rules.value(x) > rules.value(y) ? x : y));
                if (rules.value(best) > 0) {
                    const list=sources.find(items=>items.includes(best))!;
                    a.cargo=list.splice(list.indexOf(best),1)[0];
                }
            }
        }
        if (attacker) break;
    }
    return attacker;
}

export function patrol(
    s: World,
    passable: Passable,
    night: boolean,
    skills: string[],
    rules?: Rules,
    roll = Math.random,
) {
    const terrainAllowed=passable;
    passable=(x,y)=>terrainAllowed(x,y) && !forbiddenTile(s,{x,y});
    for (const trails of [s.scents, s.tracks]) {
        for (const [tile, t] of Object.entries(trails)) {
            t.age++;
            t.strength -= s.cloud === 2 ? 2 : 1;
            if (t.strength <= 0) delete trails[tile];
        }
    }
    s.inspected = '';
    s.aiming = false;
    const baseRadius =
        s.fires[key(s)] || s.running
            ? 4
            : s.hiding
              ? skills.includes('91.2')
                  ? 0
                  : 1
              : night || s.cloud === 2
                ? 1
                : 2;
    const radius = Math.max(0,baseRadius + 2*(campVisibility(s)+trait(s,"m_fVisibility",skills)));
    let attacker: Dog | Roamer | undefined;
    if (rules) attacker = roam(s, passable, radius, rules, roll);
    const occupied = new Set([...s.dogs, ...(s.roamers ?? [])].map(key));
    const safe = key(s) === '20,164' || (s.turn <= 4 && distance(s, { x: 20, y: 164 }) <= 1);
    for (const dog of s.dogs) {
        if (dog.avoid) {
            dog.avoidTurns = (dog.avoidTurns ?? 0) - 1;
            if (dog.avoidTurns < 0) dog.avoid = undefined;
        }
        if (distance(s, dog) > 7) continue;
        if (standing(s,1)>0) {
            dog.target=undefined;
            dog.memory=0;
            dog.activity='巡逻';
            continue;
        }
        const allowed = (x: number, y: number) =>
            passable(x, y) &&
            !occupied.has(key({ x, y })) &&
            key({ x, y }) !== dog.avoid &&
            key({ x, y }) !== key(s) &&
            key({ x, y }) !== '20,164';
        for (let ap = rules ? species[1].moves : 1; ap > 0; ) {
            const range = distance(s, dog);
            const sees = !dog.blinded && range <= radius;
            const next = neighbors(dog, allowed);
            const allies = s.dogs.filter((other) => distance(other, dog) <= 2).length;
            const flee =
                sees &&
                (dog.avoid === key(s) ||
                    (rules &&
                        mapMorale(
                            0.5 + (dog.brave ? 0.3 : 0) - (dog.hp < 30 ? 0.3 : 0),
                            rules.threat,
                            range,
                            allies,
                            roll(),
                        ) < 0));
            if (sees) {
                dog.target = point(s);
                dog.memory = 3;
                dog.activity = flee ? '逃跑' : '追击';
                if (range <= 1 && !safe && !flee) {
                    attacker ??= dog;
                    break;
                }
            } else {
                const threshold = species[1].threshold - (dog.tracker ? 3 : 0);
                const trail = ring(dog, 1)
                    .filter((p) => key(p) !== dog.avoid)
                    .map((p) => s.scents[key(p)]).filter(t=>t?.faction!==1)
                    .filter((t) => t && t.strength >= threshold && roll() < 0.85)
                    .sort((a, b) => a.age - b.age || b.strength - a.strength)[0];
                if (trail) {
                    dog.target = point(trail.to);
                    dog.memory = 3;
                } else if (dog.target && --dog.memory <= 0) dog.target = undefined;
                dog.activity = dog.target ? '追踪' : '巡逻';
            }
            if (!next.length) break;
            const target = dog.target;
            if (!flee && target && key(target) === key(dog)) {
                dog.target = undefined;
                break;
            }
            if (target && key(target) === key(s) && range === 1 && !flee) break;
            let dest = target
                ? heading(dog, target, allowed, !!flee)
                : next[Math.floor(roll() * next.length)];
            if (key(dest) === key(dog)) {
                if (!flee) break;
                dest = next[Math.floor(roll() * next.length)];
            }
            occupied.delete(key(dog));
            const trail={owner:'狗人',faction:1,age:0,strength:3,to:point(dest)};
            if((s.tracks[key(dog)]?.strength??0)<3) s.tracks[key(dog)]=trail;
            if((s.scents[key(dest)]?.strength??0)<3) s.scents[key(dest)]=trail;
            Object.assign(dog, dest);
            occupied.add(key(dog));
            ap -= Math.max(1, rules?.cost(dest) ?? 1);
            if (flee && distance(s, dog) > radius) {
                dog.memory = 0;
                dog.target = undefined;
                break;
            }
            if (distance(s, dog) === 1 && !s.message.includes('脚步声')) s.message += ' · 附近传来脚步声';
        }
    }
    return attacker;
}

export function escapeTile(s: World, dog: Point, passable: Passable) {
    return neighbors(s, passable)
        .filter((p) => !s.dogs.some((d) => key(d) === key(p)) && !(s.roamers ?? []).some((a) => key(a) === key(p)))
        .sort((a, b) => distance(b, dog) - distance(a, dog))[0];
}

// MapUtils.GetHexRing walks clockwise from north in doubled column coordinates.
export function ring(center: Point, radius: number) {
    let col = 2 * center.x + (center.y & 1),
        y = center.y - 2 * radius;
    const cells: Point[] = [];
    for (const [dx, dy] of [
        [1, 1],
        [0, 2],
        [-1, 1],
        [-1, -1],
        [0, -2],
        [1, -1],
    ]) {
        for (let step = 0; step < radius; step++) {
            cells.push({ x: Math.floor(col / 2), y });
            col += dx;
            y += dy;
        }
    }
    return cells;
}

type Terrain = Record<string, string>;
export function fieldOfView(
    center: Point,
    period: number,
    vision: number,
    minimum: number,
    terrain: (p: Point) => Terrain | undefined,
) {
    const origin = terrain(center)!;
    const light = (tile: Terrain) => Number(tile.vLightLevels.split(',')[period]);
    const range = Math.floor(light(origin) * vision + Number(origin.nVizIncrease));
    const visible = new Set([key(center)]);
    // The first ring only requires light. Outer rings inherit terrain occlusion.
    let previous: Point[] = [];
    for (let r = 1; r <= Math.max(1, range); r++) {
        const cells = ring(center, r);
        for (let i = 0; i < cells.length; i++) {
            const p = cells[i],
                tile = terrain(p);
            if (!tile || light(tile) < minimum) continue;
            if (r > 1) {
                const parent = previous[i - Math.floor(i / r) - Number(i % r === r - 1)];
                if (!visible.has(key(parent)) || Number(terrain(parent)!.nVizLimiter)) continue;
            }
            visible.add(key(p));
        }
        previous = cells;
    }
    return visible;
}
