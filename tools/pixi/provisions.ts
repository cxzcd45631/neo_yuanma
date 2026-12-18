import type { Stack, World } from './exploration';

export const cooking = [
    { name: '煮水', ids: ['98.2'], output: '98.11', cost: 0.5, fire: true },
    { name: '烤肉', ids: ['101.6'], output: '101.13', cost: 1, fire: true },
    { name: '净水片消毒', ids: ['98.2', '55.2'], output: '98.1', cost: 0.25, fire: false },
];

export const foodNames: Record<string, string> = {
    '98.2': '生水（有风险）', '98.1': '净化水', '55.2': '净水片',
};

const meals: Record<string, [number, number]> = {
    '98.2': [0, 20], '98.1': [0, 20], '98.11': [0, 20],
    '101.12': [20, 3], '101.6': [30, 0], '101.13': [35, 0], '101.8': [10, 0],
};

export function consume(s: World, a: Stack, list: Stack[]) {
    const meal = meals[a.id];
    if (!meal || !list.includes(a)) return false;
    s.food = Math.min(100, s.food + meal[0]);
    s.water = Math.min(100, s.water + meal[1]);
    if (!--a.n) list.splice(list.indexOf(a), 1);
    if (a.id === '101.8') s.poison = 24;
    if (a.id === '101.6' || a.id === '101.8' || (a.id === '98.2' && Math.random() < 0.5))
        s.enteritis = 48;
    return true;
}

// Stack condition travels with items during sorting, transfers and saves.
export function decay(list: Stack[], rates: Record<string, { decay: number }>) {
    let count = 0;
    for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i];
        if (a.inside) count += decay(a.inside, rates);
        const rate = rates[a.id].decay;
        if (!rate) continue;
        a.condition = (a.condition ?? 1) - rate;
        if (a.condition > 1e-8) continue;
        count += a.n;
        if (a.id === '101.6' || a.id === '101.13') {
            a.id = '101.8';
            delete a.condition;
        } else list.splice(i, 1);
    }
    return count;
}

export function illness(s: World, resting: boolean, effects: string[]) {
    if (s.enteritis) {
        s.water = Math.max(0, s.water - 6);
        s.food = Math.max(0, s.food - 2);
        const relief = resting && s.water > 0 ? 2 : 1;
        s.enteritis = Math.max(0, s.enteritis - relief - (s.antibiotic ? 5 : 0));
        effects.push(s.enteritis ? '肠胃炎，注意补水' : '肠胃炎消退');
    }
    if (s.poison) {
        s.health -= 3;
        s.energy = Math.max(0, s.energy - 5);
        s.poison = Math.max(0, s.poison - (resting && s.water > 0 ? 3 : 1));
        effects.push(s.poison ? '食物中毒' : '中毒消退');
    }
}
