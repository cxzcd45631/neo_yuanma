import { trait, effort, exertion } from './traits';
import { fatigueTick } from './needs';
import { illness } from './provisions';
import {enough, equipped, spend, minimumLight, lighting} from './devices';
import { healing, recover, injure, hitSite, fracture, pain, painMorale, unconscious } from './medicine';
import { burden, removeGear, hourlyEquipmentAndWeather, metabolism, tileLight, useGear, wear, ground, insert, location, attackModes, itemAttackModes, type World } from './exploration';
import { key, species, type Dog, type Roamer } from './tracking';
export type Fight = {
    origin: [number, number];
    home?: string;
    kind?: number;
    ambush?: boolean;
    hp: number;
    range: number;
    round: number;
    visible: boolean;
    cover: boolean;
    opening: boolean;
    choice: string;
    last: string;
    morale?: number;
    stunned?: boolean;
    name?: string;
    image?: string;
    corpse?: string;
};
export function encounter(origin: [number, number], kind = 1): Fight {
    return {
        origin,
        kind,
        hp: 60,
        range: 3,
        round: 1,
        visible: false,
        cover: false,
        opening: false,
        choice: '',
        last: '',
    };
}
export function rangedMode(s:World) {
    const held=equipped(s,'手持');
    for (const id of itemAttackModes.get(held.id)??[]) {
        const mode=attackModes.get(id);
        if(mode?.type===1 && mode.ammo.length && mode.ammo.every(p=>enough(held,p.id,p.count))) return mode;
    }
    // Legacy sling saves keep loose stones in the pack.
    if(held.id==='29.0' && s.pack.some(a=>a.id==='86.8'))return attackModes.get(34);
}
export function weapon(s: World) {
    if(s.fight?.visible && s.fight.range>1 && rangedMode(s))
        return s.gear['手持']==='29.0'?'弹弓':'远程武器';
    return s.gear['手持'] === '21.0' ? '玻璃小刀' : s.gear['手持'] === '23.0' ? '撬棍' : '拳头';
}
// CombatPair.EffectiveRange, InRange and CheckAttack, attack mode 34.
export function slingShot(range: number, trained: boolean, light: number, wet: boolean,
                          defense = 0, cover = 0, reach = 25) {
    const effective = range * (trained ? 1 : 2);
    const fraction = effective / (reach + 1);
    const accuracy = (1 - defense + (light - (wet ? 0.15 : 0)) * fraction)
        * (1 - fraction) * (1 - cover);
    return { allowed: effective <= reach, chance: Math.max(0.05, Math.min(1, accuracy)) };
}

// AttackMode.GetWoundLevel: independent RAND_MID samples for cuts and blunt trauma.
const strikes = {
    拳头: [1,0,0.6], 爪子: [1,1,0.2], 撬棍: [2,0,1.1], 玻璃小刀: [1,0.4,0], 脚踢: [1,0,0.7],
};
export function woundLevel(cut: number, blunt: number, multiplier: number, roll = Math.random) {
    const middle = () => (1 + (2 * roll() - 1) ** 3) / 2;
    return {cut: middle()*cut*multiplier, blunt: middle()*blunt*multiplier};
}
export function strike(name: keyof typeof strikes, multiplier: number, roll = Math.random) {
    const [reach,cut,blunt] = strikes[name];
    return {reach, ...woundLevel(cut, blunt, multiplier, roll)};
}
export type FoeAttack = { name: string; range: number; cut: number; blunt: number; morale: number };
// EquipBestWeapon: carried melee attack modes win by cut + blunt. Ranged modes
// (sling, throws) need their charge profile and never beat the fist here.
export function foeAttack(kind: number, pack?: { id: string; n: number }[]): FoeAttack {
    if (kind !== 2) return { name: species[1].attack, range: 1, cut: 1, blunt: 0.2, morale: weaponMorale.爪子 };
    let best: FoeAttack = { name: '拳头', range: 1, cut: 0, blunt: 0.6, morale: weaponMorale.拳头 };
    for (const item of pack ?? []) for (const id of itemAttackModes.get(item.id) ?? []) {
        const mode = attackModes.get(id);
        if (!mode || mode.type !== 0) continue;
        if (mode.cut + mode.blunt > best.cut + best.blunt)
            best = { name: mode.name, range: mode.range, cut: mode.cut, blunt: mode.blunt, morale: mode.morale };
    }
    return best;
}
export function opponent(s: World, f: Fight): Dog | Roamer | undefined {
    return (f.kind ?? 1) === 2
        ? s.roamers?.find(a => a.kind === 2 && key(a.home) === f.home)
        : s.dogs.find(d => d.home === f.home);
}

export function meleeChance(defense: number, light: number) {
    return Math.min(1, Math.max(0.05, 1 - defense + light * 0.25));
}

export const defense = { '43': 0.5, '44': 0.75 };
export const tactics = {
    '102': {priority:0.6, fatigue:1},
    '28': {priority:0.4, fatigue:1}, '30': {priority:0.6, fatigue:3},
    '43': {priority:0.6, fatigue:3}, '44': {priority:0.8, fatigue:1},
};

// AICreature.GetRandomMove uses RAND_HIGH and the order of the candidate list.
export function decide(pair: 'approach' | 'defend', roll = Math.random) {
    const [a,b] = pair === 'approach' ? ['28','30'] as const : ['43','44'] as const;
    const split = tactics[a].priority / (tactics[a].priority + tactics[b].priority);
    return 1 - roll() ** 2 >= split ? b : a;
}

// AttackMode.fMorale. The single-opponent model uses each species' attack mode
// and distance, with pain and stun penalties instead of a fixed HP cutoff.
// Dogmen roll condition 149 (brave, +0.3 hidden); looters condition 150 (timid, -0.3).
export const weaponMorale = {拳头:0.05, 爪子:0.5, 撬棍:0.25, 玻璃小刀:0.3, 远程武器:0.2, 弹弓:0.2, 脚踢:0};
export const adversaries = {
    1: { attack: species[1].attack, corpse: species[1].corpse },
    2: { attack: species[2].attack, corpse: species[2].corpse },
};
export function moraleMargin(s: World, skills: string[], brave: boolean, roll = Math.random, timid = false) {
    const f=s.fight!;
    const kind=f.kind ?? 1;
    const foe = kind === 2 ? opponent(s, f) as Roamer | undefined : undefined;
    const attack = foe?.attack ?? foeAttack(kind, foe?.pack);
    const jitter=(2*roll()-1)**3 * 0.0625;
    const courage=(kind === 2 ? ((timid || foe?.timid) ? -0.3 : 0) + (foe?.mood ?? 0) + (foe?.hostile ? 0.3 : 0) : (brave ? 0.3 : 0));
    const own=attack.morale + courage + jitter
        + painMorale((60-f.hp)*100/60) - (f.stunned ? 0.3 : 0);
    const threat=threatOf(s) + trait(s,'m_fMorale',skills) - (f.choice === '102' ? 0.3 : 0)
        + painMorale(pain(s)) - (s.searchAllergy ? 0.15 : 0) - (f.ambush ? 1 : 0);
    return own - threat/Math.max(1,f.range);
}

export function threatOf(s: World) {
    return weapon(s)==='远程武器' ? rangedMode(s)!.morale : weaponMorale[weapon(s)];
}
export function moves(f: Fight, s: World, skills: string[] = []) {
    if (unconscious(s)) return ['wait'];
    const mode=rangedMode(s);
    const drop = s.gear['载具'] ? ['102'] : [];
    if (!f.visible) return ['37', '32', '34', 'wait', ...drop];
    return [
        ...(mode && f.range>1 && slingShot(f.range, skills.includes('91.16'), 0, false,0,0,mode.range).allowed ? ['41'] : []),
        ...(f.range <= (weapon(s) === '撬棍' ? 2 : 1) ? ['33'] : []),
        ...(f.range > 1 ? ['28','30'] : []),
        ...(f.range <= 3 ? ['44'] : []), '43',
        '29',
        '32',
        '31',
        'wait', ...drop,
    ];
}
export function resolve(s: World, skills: string[], roll = Math.random) {
    const f = s.fight!;
    const kind = f.kind ?? 1;
    const fallback = species[kind === 2 ? 2 : 1];
    const rival = { ...fallback, name: f.name ?? fallback.name, image: f.image ?? fallback.image, corpse: f.corpse ?? fallback.corpse };
    const dog = kind === 1 ? s.dogs.find(d => d.home === f.home) : undefined;
    const looter = kind === 2 ? s.roamers?.find(a => a.kind === 2 && key(a.home) === f.home) : undefined;
    const foe = dog ?? looter;
    const foeAtk = looter?.attack ?? foeAttack(kind, looter?.pack);
    const move = f.choice;
    if (!moves(f, s, skills).includes(move)) return;
    if (move === '102' && !removeGear(s,'载具',false)) {
        s.message = '地面空间不足，无法扔下载具。';
        return;
    }
    // EndDMTurn advances 0.01 hours even on withdrawal. Keep turn indices integral.
    s.combatSeconds = (s.combatSeconds ?? 0) + 36;
    const hourElapsed = s.combatSeconds >= 3600;
    const log: string[] = move === '102' ? ['你扔下了载具。'] : [];
    if (hourElapsed) {
        s.combatSeconds -= 3600;
        s.turn++;
        hourlyEquipmentAndWeather(s,log);
    }
    const out = unconscious(s);
    const { rate, blood, immune } = healing(s, skills);
    if (hourElapsed) illness(s, log, roll);
    recover(s, rate, log, blood, 0.01, roll, hourElapsed, immune);
    metabolism(s, 0.01, out, false);
    fatigueTick(s,0.01);
    const fatigue = tactics[move as keyof typeof tactics]?.fatigue ?? (move === '33' ? 3 : 1);
    s.energy = Math.max(0, s.energy - effort(s,fatigue,burden(s)));
    if (!s.food || !s.water) s.health = 0;
    const attack = move === '33' || move === '41';
    const guard = move === '44' || move === '43';
    const light = tileLight(s);
    f.morale = moraleMargin(s, skills, dog?.brave ?? false, roll, looter?.timid ?? false);
    const retreat = f.morale < 0 && !f.ambush && !looter?.hostile;
    f.stunned = false;
    if (foe && retreat) {
        foe.avoid = location(s);
        foe.avoidTurns = 2;
    }
    // An opponent threatening a melee strike may force a defensive move.
    const meleeReach = weapon(s) === '撬棍' ? 2 : 1;
    const response = retreat ? (f.range > meleeReach || unconscious(s) || roll() < 0.5 ? '29' : decide('defend',roll))
        : f.range > 1 ? decide('approach',roll) : '33';
    const opposed = response === '43' || response === '44' ? defense[response] : 0;
    if (move === '37' || move === '31') {
        if (dog) {
            dog.hp = f.hp;
            dog.target = retreat ? undefined : { x: f.origin[0], y: f.origin[1] };
            dog.memory = retreat ? 0 : 3;
        } else if (looter) looter.hp = f.hp;
        [s.x, s.y] = f.origin;
        s.fight = null;
        s.message = '你脱离了战斗，' + rival.name + '可能继续追击。';
        return;
    }
    if (move === '32') f.cover = true;
    if (move === '34' || f.round >= 2) f.visible = true;
    if (move === '29') f.range++;
    if (move === '28' || move === '30') f.range = Math.max(1, f.range - (move === '30' ? 2 : 1));
    if (attack) {
        const wielded = weapon(s);
        const mode = move==='41' ? rangedMode(s) : undefined;
        if(mode){
            const held=equipped(s,'手持');
            for(const cost of mode.ammo){
                if(enough(held,cost.id,cost.count)) spend(held,cost.id,cost.count);
                else spend({ ...held, inside:s.pack },cost.id,cost.count);
            }
        }
        const trained = skills.includes(move === '41' ? '91.16' : '91.3');
        const delta = light - lighting(s) - minimumLight(s,skills);
        const chance = move === '41' ? slingShot(f.range, trained, delta, s.cloud === 2,0,0,mode?.range).chance
            : meleeChance(opposed, delta);
        const landed = f.ambush || roll() <= chance;
        let hit = 20 + (trained ? 6 : 0);
        if (mode && wielded !== '弹弓') {
            const wound=woundLevel(mode.cut,mode.blunt,1,roll);
            hit=Math.round((wound.cut+wound.blunt)*100);
        } else if (wielded !== '弹弓' && wielded !== '远程武器') {
            const mult = 0.5 + trait(s,'AttDmgMult',skills);
            const wound = strike(wielded, mult, roll);
            hit = Math.round((wound.cut + wound.blunt) * 100);
        }
        if (f.ambush) hit *= 2;
        f.ambush = false;
        if (landed) { f.hp -= hit; f.stunned = hit >= 50; }
        if (wielded !== '拳头') {
            const broken = useGear(s, '手持', trained ? 1 : 2);
            if (broken) log.push(broken);
        }
        log.push(landed ? '击中' + rival.name + '，造成 ' + hit + ' 点伤害' : '没有击中' + rival.name);
        f.opening = false;
    }
    if (f.hp <= 0) {
        const home = f.home ?? location(s);
        s.defeated.push(home);
        if (dog) s.dogs = s.dogs.filter(d => d.home !== home);
        if (looter && s.roamers) s.roamers = s.roamers.filter(a => a !== looter);
        s.fight = null;
        const loot = insert(ground(s), rival.corpse, 1, false);
        if (looter) {
            // AICreature.KillCreature drops the corpse and everything the creature carried.
            if (looter.plotActor && s.plot?.characters) {
                const home=key(looter.home);
                const index=s.plot.characters.findIndex(a=>key(a)===home && a.creature===looter.creature);
                if (index>=0) s.plot.characters.splice(index,1);
            }
            for (const item of looter.pack ?? []) insert(ground(s), item.id, item.n, false);
            if (looter.cargo) insert(ground(s), looter.cargo.id, looter.cargo.n, false, undefined, undefined, looter.cargo);
        }
        s.message = rival.name + '倒下了。' + (loot ? '可以在营地用小刀分割尸体。' : '地面已满。');
        return;
    }
    if (response === '33') f.visible = true;
    if (response === '28' || response === '30') {
        f.range = Math.max(1, f.range - (response === '30' ? 2 : 1));
        f.last = response === '30' ? '冲锋' : '前进';
        log.push(rival.name + f.last);
    } else if (response !== '33') {
        if (response === '29') f.range++;
        f.last = response === '29' ? '后退' : response === '44' ? '格挡' : '躲闪';
        log.push(rival.name + f.last);
    } else {
        f.last = '攻击';
        const protection = (guard ? defense[move] : 0) + (move === '102' ? 0.5 : 0) + exertion(s,'m_fDefense',burden(s),skills) - (s.searchAllergy ? 0.06 : 0);
        const landed = f.range <= foeAtk.range && roll() <= meleeChance(protection, light - 0.1);
        if (landed) {
            // AttDmgMult is 0.5; condition 61 虚弱 subtracts 0.25 (halves it here).
            const mult = (unconscious(s) ? 1.5 : 0.5) * (1+trait(s,'DefDmgMult',skills)) * (looter?.weak ? 0.5 : 1);
            const wound = woundLevel(foeAtk.cut, foeAtk.blunt, mult, roll);
            const trauma = Math.round(100 * (wound.cut + wound.blunt));
            const loss = Math.max(0, trauma - (s.gear['护甲'] ? 5 : 0) -
                (f.cover ? 7 : 0));
            s.health = Math.max(0, s.health - loss);
            if (loss > 0) {
                const site=hitSite(wound.cut,wound.blunt,roll);
                const scale=loss/trauma;
                const injury=injure(s,site,wound.cut*scale,wound.blunt*scale);
                log.push(site + (fracture(injury) ? '骨折' : injury.bleed ? '抓伤出血' : '挫伤'));
            }
            if (loss && s.gear['护甲']) {
                const broken = wear(s,'护甲',0.05);
                if (broken) log.push(broken);
            }
            log.push(rival.name + '扑击，健康 -' + loss);
        } else log.push(rival.name + '的攻击落空');
        if (move === '43' && roll() < (s.movesPerTurn - 3) * 0.1) f.range++;
        f.cover = false;
    }
    s.message = log.join(' · ');
    f.choice = '';
    f.round++;
}
