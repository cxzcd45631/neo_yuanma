import type { World } from './exploration';

type Site = '胸部' | '上臂';
type Wound = { site: Site; dressed: boolean; cut: number; infection: number; bleed: number };

export function medicalState() {
    return { wounds: [] as Wound[], blood: 100, immunity: 100, antibiotic: 0, analgesic: 0 };
}

export function injure(s: World, site: Site) {
    const w = s.wounds.find(w => w.site === site) ?? { site, dressed: false, cut: 0, bleed: 0, infection: 0 };
    if (!s.wounds.includes(w)) s.wounds.push(w);
    w.dressed = false;
    w.cut = Math.min(1, w.cut + (site === '胸部' ? 0.1 : 0.2));
    w.bleed = Math.max(w.bleed, w.cut);
    w.infection = Math.min(1, w.infection + Math.random() * 0.05);
}

export function pain(s: World) {
    const total = s.wounds.reduce((n, w) => n + (w.cut + w.infection) * 33, s.poisonLate ? 30 : 0);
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
    } else if (id === '98.1') {
        const wound = s.wounds.find(w => w.infection > 0);
        if (!wound) return '没有需要清洗的伤口。';
        wound.infection *= 0.5;
        s.message = '用净化水清洗了' + wound.site + '伤口。';
    } else if (id === '55.3') {
        if (!s.wounds.length) return '目前没有疼痛。';
        s.analgesic = 4;
        s.message = '使用止痛药，四小时内减轻疼痛。';
    } else if (id === '55.4') {
        s.antibiotic = 12;
        s.enteritisLate = s.cholera = 0;
        s.exposures = Math.max(0, s.exposures - 1);
        if (!s.exposures) s.enteritis = 0;
        s.message = '服用抗生素，十二小时内增强免疫力。';
    } else return '无法使用。';
}

// GUIInventoryWound.EndTurn updates infection before healing and staunching.
export function tickWound(w: Wound, rate: number) {
    w.infection *= 1 + w.cut * 0.1;
    w.cut *= 1 - rate * (1 - w.infection) * 0.5;
    if (w.cut < 0.01) w.cut = w.infection = 0;
    w.infection = Math.min(1, w.infection);
    w.bleed = w.bleed < 0.1 ? 0 : Math.max(0, w.bleed * (1 - 5 * rate));
    return w.dressed ? 0 : w.bleed;
}

export function recover(s: World, rate: number, effects: string[]) {
    for (const w of s.wounds) {
        const loss = tickWound(w, rate);
        if (loss) {
            s.blood = Math.max(0, s.blood - 100 * loss);
            effects.push(w.site + '出血');
        }
        s.immunity -= w.infection * w.cut * 100;
        if (!w.cut) effects.push(w.site + '伤口愈合');
    }
    s.wounds = s.wounds.filter(w => w.cut > 0);
    if (!s.blood) s.health = 0;
    s.blood = Math.min(100, s.blood + 0.078125 * Math.max(1, (100 - s.blood) / 10));
    const restore = 0.6 + (s.antibiotic ? 0.2 : 0) - (s.enteritisLate ? 0.2 : 0) - (s.poisonLate ? 2 : 0);
    s.immunity = Math.max(0, Math.min(100, s.immunity + restore));
    if (!s.immunity) s.health -= 5;
    if (s.antibiotic) s.antibiotic--;
    if (s.analgesic) s.analgesic--;
}
