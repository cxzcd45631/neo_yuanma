import type { Stack, World } from './exploration';

// Recipe IDs 4, 63, 3, 6. Tools are checked but never consumed.
export const cooking = [
    { name: '煮水', ids: ['98.2'], output: '98.1', cost: 0.2, tool: '32.0' },
    { name: '烤肉块', ids: ['101.6'], output: '101.13', cost: 0.4, tool: '13.0' },
    { name: '净水片消毒', ids: ['98.2', '55.2'], output: '98.1', cost: 0.1, tool: '' },
    { name: '煮化工水', ids: ['98.10'], output: '98.11', cost: 0.2, tool: '32.0' },
    { name: '烤肉条', ids: ['101.9'], output: '101.11', cost: 0.2, tool: '13.0' },
];

export const foodNames: Record<string, string> = {
    '98.10': '化工污染水', '98.2': '生水（有风险）', '98.1': '净化水', '55.2': '净水片', '98.11': '煮沸的化工污染水',
};

// AS3 uses hours of debt. The HUD stores the remaining percentage.
const meals: Record<string, [number, number]> = {
    '98.10': [0, 4], '98.2': [0, 4], '98.1': [0, 4], '98.11': [0, 4],
    '101.12': [1, 0.5], '101.6': [48, 6], '101.13': [48, 6], '101.8': [12, 0],
    '101.9': [4, 0.5], '101.11': [4, 0.5], '101.10': [1, 0],
};

export function consume(s: World, a: Stack, list: Stack[]) {
    const meal = meals[a.id];
    if (!meal || !list.includes(a)) return false;
    s.food = Math.min(100, s.food + meal[0] * 100 / 168);
    s.water = Math.min(100, s.water + meal[1] * 100 / 72);
    if (!--a.n) list.splice(list.indexOf(a), 1);
    if (a.id === '101.8' || a.id === '101.10') s.poison ||= 24;
    if (['101.6','101.8','101.9','101.10'].includes(a.id)) {
        s.enteritis ||= 48;
        s.exposures++;
    }
    if (a.id === '98.2') s.dirtyWater = true;
    if (a.id === '98.11' || a.id === '98.10') s.toxicWater = true;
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
        } else if (a.id === '101.9' || a.id === '101.11') {
            a.id = '101.10';
            delete a.condition;
        } else if (a.id === '101.19') {
            a.id = '101.21';
            delete a.condition;
        } else if (a.id === '101.24') {
            a.id = '101.25';
            delete a.condition;
        } else list.splice(i, 1);
    }
    return count;
}

// PlayerCondition.Update rolls each successor independently on expiration.
export function illness(s: World, effects: string[], roll = Math.random) {
    if (s.diarrhea) {
        s.water = Math.max(0, s.water - 1.5 * 100 / 72);
        s.diarrhea--;
    }
    if (s.enteritisLate) s.enteritisLate--;
    if (s.cholera && !--s.cholera) s.diarrhea = 4;
    if (s.enteritis && !--s.enteritis) {
        s.exposures = 0;
        if (roll() < 0.5) s.enteritisLate = 72;
        if (roll() < 0.5) s.diarrhea = 4;
    }
    if (s.poisonLate) s.poisonLate--;
    if (s.poison && !--s.poison) {
        s.poisonLate = 24;
        s.diarrhea = 4;
        s.immunity = Math.max(0, s.immunity - 31);
        effects.push('中毒加重，腹痛');
    }
    if (s.dirtyWater) {
        if (roll() < 0.05) s.cholera ||= 48;
        if (roll() < 0.2) { s.enteritis ||= 48; s.exposures++; }
        s.dirtyWater = false;
    }
    if (s.toxicWater) {
        if (roll() < 0.5) s.poison ||= 24;
        s.toxicWater = false;
    }
    if (s.diarrhea) effects.push('腹泻，注意补水');
}
