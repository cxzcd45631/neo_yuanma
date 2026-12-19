import { injure } from './medicine';
import { tileLight, useGear, wear, ground, insert, location, type World } from './exploration';
export type Fight = {
    origin: [number, number];
    home?: string;
    ambush?: boolean;
    hp: number;
    range: number;
    round: number;
    visible: boolean;
    cover: boolean;
    opening: boolean;
    choice: string;
    last: string;
};
export function encounter(origin: [number, number]): Fight {
    return {
        origin,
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
export function weapon(s: World) {
    if (
        s.fight?.visible &&
        s.fight.range > 1 &&
        s.gear['手持'] === '29.0' &&
        s.pack.some((a) => a.id === '86.8')
    )
        return '弹弓';
    return s.gear['手持'] === '21.0' ? '玻璃小刀' : s.gear['手持'] === '23.0' ? '撬棍' : '拳头';
}
// CombatPair.EffectiveRange, InRange and CheckAttack, attack mode 34.
export function slingShot(range: number, trained: boolean, light: number, wet: boolean,
                          defense = 0, cover = 0) {
    const effective = range * (trained ? 1 : 2);
    const fraction = effective / 26;
    const accuracy = (1 - defense + (light - (wet ? 0.15 : 0)) * fraction)
        * (1 - fraction) * (1 - cover);
    return { allowed: effective <= 25, chance: Math.max(0.05, Math.min(1, accuracy)) };
}

export function moves(f: Fight, s: World, skills: string[] = []) {
    if (!f.visible) return ['37', '32', '34', 'wait'];
    return [
        ...(weapon(s) === '弹弓' && slingShot(f.range, skills.includes('91.16'), 0, false).allowed ? ['41'] : []),
        ...(f.range <= 1 ? ['33', '44', '43'] : ['28', '30']),
        '29',
        '32',
        '31',
        'wait',
    ];
}
export function resolve(s: World, skills: string[], roll = Math.random) {
    const f = s.fight!;
    const dog = s.dogs.find(d => d.home === f.home);
    const move = f.choice;
    if (!moves(f, s, skills).includes(move)) return;
    const log: string[] = [];
    const attack = move === '33' || move === '41';
    const guard = move === '44' || move === '43';
    if (move === '37' || move === '31') {
        if (dog) {
            dog.hp = f.hp;
            dog.target = { x: f.origin[0], y: f.origin[1] };
            dog.memory = 3;
        }
        [s.x, s.y] = f.origin;
        s.fight = null;
        s.message = '你脱离了战斗，狗人可能继续追击。';
        return;
    }
    if (move === '32') f.cover = true;
    if (move === '34' || f.round >= 2) f.visible = true;
    if (move === '29') f.range++;
    if (move === '28' || move === '30') f.range = Math.max(1, f.range - (move === '30' ? 2 : 1));
    if (attack) {
        const equipped = weapon(s);
        if (move === '41') {
            const ammo = s.pack.find((a) => a.id === '86.8')!;
            if (--ammo.n === 0) s.pack.splice(s.pack.indexOf(ammo), 1);
        }
        const hit =
            (equipped === '撬棍' ? 26 : equipped === '玻璃小刀' ? 24 : equipped === '弹弓' ? 20 : 15) +
            (skills.includes(move === '41' ? '91.16' : '91.3') ? 6 : 0) +
            (skills.includes('91.8') ? 4 : 0) +
            (f.opening && !f.ambush ? 15 : 0);
        const trained = skills.includes(move === '41' ? '91.16' : '91.3');
        const landed = move !== '41' || f.ambush || roll() <= slingShot(f.range, trained,
            tileLight(s) - (skills.includes('91.10') ? 0.1 : 0.5), s.cloud === 2).chance;
        f.ambush = false;
        if (landed) f.hp -= hit;
        if (equipped !== '拳头') {
            const broken = useGear(s, '手持', trained ? 1 : 2);
            if (broken) log.push(broken);
        }
        log.push(landed ? '击中狗人，造成 ' + hit + ' 点伤害' : '石子没有击中狗人');
        f.opening = false;
    }
    if (f.hp <= 0) {
        const home = f.home ?? location(s);
        s.defeated.push(home);
        s.dogs = s.dogs.filter(d => d.home !== home);
        s.fight = null;
        const loot = insert(ground(s), '16.1', 1, false);
        s.message = '狗人倒下了。' + (loot ? '可以在营地用小刀分割尸体。' : '地面已满。');
        return;
    }
    if (f.range > 1) {
        f.range--;
        f.last = '前进';
        log.push('狗人逼近');
    } else {
        f.visible = true;
        f.last = '攻击';
        const loss = guard
            ? 0
            : Math.max(
                  1,
                  11 - (s.gear['护甲'] ? 5 : 0) - (f.cover ? 7 : 0) - (skills.includes('91.9') ? 3 : 0),
              );
        s.health = Math.max(0, s.health - loss);
        if (loss >= 5) {
            injure(s, '上臂');
            log.push('上臂抓伤出血');
        }
        if (loss && s.gear['护甲']) {
            const broken = wear(s, '护甲', 0.05);
            if (broken) log.push(broken);
        }
        log.push(guard ? '挡住攻击，下次反击增强' : '狗人扑击，健康 -' + loss);
        f.opening = guard;
        f.cover = false;
    }
    s.energy = Math.max(0, s.energy - (move === '30' ? 5 : 1));
    s.message = log.join(' · ');
    f.choice = '';
    f.round++;
}
