import type { World } from './exploration';

type Site = '胸部' | '上臂';
type Wound = { site: Site; dressed: boolean; age: number; infection: number; healing: number };

export function medicalState() {
    return { wounds: [] as Wound[], blood: 100, immunity: 100, antibiotic: 0, analgesic: 0 };
}

export function injure(s: World, site: Site) {
    const previous = s.wounds.find(w => w.site === site);
    if (previous) {
        previous.dressed = false;
        previous.healing = 0;
    } else s.wounds.push({ site, dressed: false, age: 0, infection: 0, healing: 0 });
}

export function pain(s: World) {
    const total = s.wounds.reduce((n, w) => n + (w.dressed ? 10 : 25) + (w.infection >= 6 ? 20 : 0), 0);
    return Math.max(0, total - (s.analgesic ? 25 : 0));
}

export const remedies: Record<string, string> = {
    '4.2': '干净的布', '55.3': '止痛药', '55.4': '抗生素',
};

// Conditions 171 and 82 reset their timers on another dose.
export function treat(s: World, id: string) {
    if (id === '4.2') {
        const wound = s.wounds.find(w => !w.dressed);
        if (!wound) return '没有需要包扎的伤口。';
        wound.dressed = true;
        s.message = wound.site + '已包扎，出血停止。';
    } else if (id === '55.3') {
        if (!s.wounds.length) return '目前没有疼痛。';
        s.analgesic = 4;
        s.message = '使用止痛药，四小时内减轻疼痛。';
    } else if (id === '55.4') {
        s.antibiotic = 12;
        s.message = '服用抗生素，十二小时内增强免疫力。';
    } else return '无法使用。';
}

export function recover(s: World, resting: boolean, effects: string[]) {
    const weak = !s.water || !s.food || s.core < 96.1 || s.core > 100;
    const bleeding = s.wounds.some(w => !w.dressed);
    const infected = s.wounds.some(w => w.infection >= 6);
    const change = (s.antibiotic ? 8 : 0) + (weak ? -6 : infected ? -3 : 2);
    s.immunity = Math.max(0, Math.min(100, s.immunity + change));
    if (!bleeding && !weak) s.blood = Math.min(100, s.blood + (resting ? 4 : 2));
    for (const w of s.wounds) {
        const wasInfected = w.infection >= 6;
        if (!w.dressed) {
            const loss = Math.min(10, 3 + w.age);
            s.blood = Math.max(0, s.blood - loss);
            s.health -= loss;
            effects.push(w.site + '出血');
        }
        w.age++;
        const risk = !w.dressed ? 2 : weak || s.immunity < 50 ? 1 : -1;
        w.infection = Math.max(0, Math.min(12, w.infection + risk - (s.antibiotic ? 4 : 0)));
        if (w.infection >= 6) {
            effects.push(w.site + '感染');
            s.health -= w.infection >= 10 ? 6 : 3;
        } else {
            if (wasInfected) effects.push(w.site + '感染消退');
            if (w.dressed && !weak) w.healing += resting ? 2 : 1;
            if (w.healing >= 6) effects.push(w.site + '伤口愈合');
        }
    }
    s.wounds = s.wounds.filter(w => w.healing < 6);
    if (!s.blood) s.health = 0;
    if (s.antibiotic) s.antibiotic--;
    if (s.analgesic) s.analgesic--;
}
