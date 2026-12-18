import type { World } from './exploration';

export function sky(s: World) {
    const hour = (s.turn + 5) % 24;
    const phase = hour < 5 || hour > 21 ? 'Night' : hour <= 8 ? 'Morning' : hour <= 16 ? 'Day' : 'Dusk';
    const air = Math.round(s.front + 11 * Math.cos((hour - 15) * Math.PI / 12) - s.cloud * 4);
    const weather = ['晴', '阴', air <= 32 ? '雪' : '雨'][s.cloud];
    return { hour, phase, air, weather };
}

export function thermalState(t: number) {
    return t < 82.1 ? '体温过低' : t < 90.1 ? '寒冷' : t < 96.1 ? '颤抖' :
        t <= 100 ? '舒适' : t < 102 ? '燥热' : '中暑';
}

// conditions.xml 19, 524, 37, 528: reductions in safe limits (°F) and cooling rate.
const layers: Record<string, number[]> = {
    '78.4': [3.5, 3, 0.5], '78.1': [7, 6, 1],
    '78.7': [12, 9, 1.5], '78.2': [42, 15, 2.5],
};

export function exposure(s: World, cover: number, key: string, effects: string[]) {
    const { air, weather } = sky(s);
    const wet = s.cloud === 2 ? Math.max(0, 15 + cover) : 0;
    let min = 82 + wet, max = 110 + wet, rate = 4;
    for (const id of Object.values(s.gear)) {
        if (!layers[id]) continue;
        const [low, high, insulation] = layers[id];
        min -= low;
        max -= high;
        rate -= insulation;
    }
    if (s.fires[key]) min -= 40;
    if (s.core < 96.1) min -= 5;
    // Creature.Exposure, one hour per turn.
    const limit = Math.min(min, s.core);
    if (air < limit) s.core += Math.max(0.25, rate) * (1 - Math.exp((limit - air) / 40));
    else s.core = Math.min(air < max ? 98.6 : Infinity, s.core + 2.16);
    if (s.core < 96.1 || s.core > 100) {
        effects.push(thermalState(s.core));
        s.energy = Math.max(0, s.energy - 3);
        if (s.core > 100) s.water = Math.max(0, s.water - 4);
    }
    if (s.core < 90.1 || s.core >= 102) s.health -= 5;
    if (s.core < 82.1 || s.core >= 106) s.health -= 10;
    if (s.core < 68.1 || s.core >= 108.6) s.health = 0;
    for (const tile of Object.keys(s.fires)) {
        if (--s.fires[tile] <= 0) {
            delete s.fires[tile];
            if (tile === key) effects.push('营火熄灭');
        }
    }
    if (--s.forecast <= 0) {
        s.forecast = 3 + Math.floor(Math.random() * 5);
        s.front = Math.max(32, Math.min(90, s.front + Math.round(Math.random() * 28 - 14)));
        s.cloud = Math.floor(Math.random() * 3);
    }
    if (sky(s).weather !== weather) effects.push('转' + sky(s).weather);
}
