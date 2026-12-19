import type { World } from './exploration';

export function sky(s: World) {
    const hour = (s.turn + 5) % 24;
    const period = hour < 5 || hour > 21 ? 5 : hour <= 8 ? 0 : hour <= 12 ? 1 :
        hour <= 16 ? 2 : hour <= 18 ? 3 : 4;
    const phase = ['Morning','Day','Day','Dusk','Dusk','Night'][period];
    const air = s.front;
    const weather = ['晴', '阴', air <= 32 ? '雪' : '雨'][s.cloud];
    return { hour, phase, period, air, weather };
}

// WeatherNode.UpdateWeather and gamevars.xml, starting on 2064-09-14.
export function weatherTick(s: World, roll = Math.random) {
    const { hour } = sky(s);
    const month = new Date(Date.UTC(2064,8,14,5+s.turn)).getUTCMonth();
    const summer = (1 - Math.cos(month * Math.PI / 6)) / 2;
    const season = (jan: number, july: number) => jan + summer * (july - jan);
    const low = season(8,58), high = season(25,80);
    const temperature = low + (high-low) * (1-Math.cos(hour*Math.PI/12))/2
        + (2*roll()-1) * season(42,25);
    const precip = season(50,30) + (2*roll()-1)*35;
    const cloud = season(80,20) + (2*roll()-1)*30;
    let wet = roll()*100 < precip, overcast = roll()*100 < cloud;
    s.front = s.front*0.85 + temperature*0.15;
    s.precipChance = s.precipChance*0.85 + precip*0.15;
    s.cloudChance = s.cloudChance*0.85 + cloud*0.15;
    if (wet !== (s.cloud === 2)) wet = roll()*100 < s.precipChance;
    if (overcast !== (s.cloud !== 0)) overcast = roll()*100 < s.cloudChance;
    s.cloud = wet ? 2 : overcast ? 1 : 0;
}

export function thermalState(t: number) {
    return t < 82.1 ? '体温过低' : t < 90.1 ? '寒冷' : t < 96.1 ? '颤抖' :
        t <= 100 ? '舒适' : t < 102 ? '燥热' : '中暑';
}

// conditions.xml 19, 524, 37, 528: reductions in safe limits (°F) and cooling rate.
const layers: Record<string, number[]> = {
    '78.4': [3.5, 3, 0.5], '78.1': [7, 6, 1],
    '78.0': [42, 15, 2.5], '78.7': [12, 9, 1.5], '78.2': [42, 15, 2.5],
};

export function exposure(s: World, cover: number, key: string, effects: string[], camp?: Record<string, number>) {
    const { air } = sky(s);
    const wet = s.cloud === 2 ? Math.max(0, 15 + cover) : 0;
    let min = 82 + wet, max = 110 + wet, rate = 4;
    for (const id of Object.values(s.gear)) {
        if (!layers[id]) continue;
        const [low, high, insulation] = layers[id];
        min -= low;
        max -= high;
        rate -= insulation;
    }
    const fire = s.fires[key] ? (s.fires[key] < 0.1 ? 10 : 40) : 0;
    min += (camp?.MinSafeTemp ?? 0) - fire;
    max += camp?.MaxSafeTemp ?? 0;
    rate += camp?.BodyInsulation ?? 0;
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
}
