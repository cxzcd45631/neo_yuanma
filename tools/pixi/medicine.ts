import { trait, immuneScale } from './traits';
import { foreignBodyRule } from './places';
import { deprivation } from './needs';
import type { Stack, World } from './exploration';

// GUIInventory.AddWound order matters: each eligible slot gets its own roll.
export const slots = [
    [100,'左上臂','UAC',0.1],[111,'右上臂','UAC',0.1],[101,'头部','HC',0.1],
    [102,'右下臂','LAC',0.1],[112,'左下臂','LAC',0.1],[103,'左臂','AF',0.1],
    [113,'右臂','AF',0.1],[104,'上胸部','UCC',0.25],[105,'下胸部','LCC',0.35],
    [106,'上腹部','USC',0.3],[107,'下腹部','LSC',0.25],[108,'左大腿','ULC',0.25],
    [114,'右大腿','ULC',0.1],[109,'左小腿','LLC',0.1],[115,'右小腿','LLC',0.1],
    [110,'左腿','LF',0.1],[116,'右腿','LF',0.1],
] as const;
type Site = typeof slots[number][1] | '胸部' | '上臂';
type Wound = { dressing?:Stack; splint?:Stack; embedded?: Stack[]; site: Site; dressed: boolean; cut: number; infection: number; bleed: number;
    blunt?: number; splinted?: boolean };

export function bone(site: Site) {
    return ['左臂','右臂','左腿','右腿'].includes(site);
}
export function fracture(w: Wound) {
    return bone(w.site) && (w.blunt ?? 0) >= 0.67;
}
export function hitSite(cut: number, blunt: number, roll = Math.random): Site {
    const candidates = slots.filter(([,site]) => blunt > cut || !bone(site));
    return (candidates.find(slot => roll() <= slot[3]) ?? candidates[candidates.length-1])[1];
}
export function painStage(amount: number) {
    return amount > 75 ? 3 : amount > 50 ? 2 : amount > 25 ? 1 : 0;
}
export function painMorale(amount: number) {
    return [0,-0.15,-0.3,0][painStage(amount)];
}
export function disabledLimb(s:World,limb:'左臂'|'右臂'|'左腿'|'右腿') {
    const active=(id:number)=>s.plot.flags[id]===-1 || s.plot.flags[id]>s.turn;
    const leg=limb.endsWith('腿');
    return (!leg && active(188)) || active({'左臂':186,'右臂':187,'左腿':190,'右腿':191}[limb]) || leg && active(192) ||
        s.wounds.some(w=>w.site.startsWith(limb[0]) && w.site.endsWith(limb[1]) &&
            (w.cut>=1 || (w.blunt??0)>=1 && !w.splinted));
}
export function usableHand(s:World,slot='手持',id=s.gear[slot]) {
    const left=disabledLimb(s,'左臂'),right=disabledLimb(s,'右臂');
    return /^(28|60)\./.test(id??'') ? !left&&!right : slot==='副手'?!right:!left;
}
export function legPenalty(s: World) {
    // Explicit paralysis already contributes its movement penalty through trait().
    const active=(id:number)=>s.plot.flags[id]===-1 || s.plot.flags[id]>s.turn;
    if (active(192)) return 0;
    return 3*(['左腿','右腿'] as const).filter(limb=>{
        if (active(limb==='左腿'?190:191)) return false;
        return disabledLimb(s,limb) || s.wounds.some(w=>fracture(w)&&w.site.startsWith(limb[0])&&w.site.endsWith('腿'));
    }).length;
}
export function unconscious(s: World) {
    return s.knockedOut || [6,180,193,614].some(id=>s.plot.flags[id]===-1||s.plot.flags[id]>s.turn) || painStage(pain(s)) === 3;
}
export function updateShock(s: World, amount = pain(s), elapsed = false) {
    if (painStage(amount) === 3) s.knockedOut = true;
    else if (elapsed) s.knockedOut = false;
    if (s.knockedOut) s.ap = 0;
}

export function medicalState() {
    return { knockedOut: false, wounds: [] as Wound[], blood: 100, immunity: 100, antibiotic: 0, analgesic: 0, fading: 0 };
}

export function injure(s: World, site: Site, cut = site === '胸部' ? 0.1 : 0.2, blunt = 0) {
    const w = s.wounds.find(w => w.site === site) ?? { site, dressed: false, cut: 0, bleed: 0, infection: 0 };
    if (!s.wounds.includes(w)) s.wounds.push(w);
    w.blunt = Math.min(1,(w.blunt ?? 0) + blunt);
    if (cut > 0) {
        w.dressed = false;
        delete w.dressing;
        w.cut = Math.min(1,w.cut + cut);
        w.bleed = Math.max(w.bleed,w.cut);
        w.infection = Math.min(1,w.infection + Math.random()*0.05);
    } else if (!bone(site) && w.blunt > 0.5) {
        w.bleed = Math.min(1,w.bleed + w.blunt - 0.5);
    }
    updateShock(s);
    return w;
}

export function pain(s: World) {
    const total = s.wounds.reduce((n, w) => n + Math.min(1,w.cut + (w.blunt ?? 0) + w.infection) * 33, (s.abdominalPain ? 30 : 0) + (s.severePain ? 76 : 0));
    return Math.max(0, total + 100*trait(s,'m_fPain') - 100*trait(s,'m_fPainLeft') + (s.searchAllergy ? 15 : 0) - (s.analgesic ? 25 : s.fading ? 12 : 0)) / (1+trait(s,'m_fPainLeftBase'));
}

export const remedies: Record<string, string> = {
    '22.0': '粗制夹板', '4.2': '干净的布', '55.3': '止痛药', '55.4': '抗生素',
};

// Conditions 171 and 82 reset their timers on another dose.
export function treat(s: World, id: string, target?:World['wounds'][number]) {
    if (target && !s.wounds.includes(target)) return '伤口已变化。';
    const candidates=target?[target]:s.wounds;
    if (id === '22.0') {
        const wound = candidates.find(w => fracture(w) && !w.splinted);
        if (!wound) return '没有需要固定的骨折。';
        wound.splinted = true;
        wound.splint={id,n:1,x:0,y:0};
        s.message = wound.site + '已用夹板固定。';
    } else if (id === '4.2') {
        const wound = candidates.find(w => !w.dressed && (w.cut || w.bleed));
        if (!wound) return '没有需要包扎的伤口。';
        wound.dressed = true;
        wound.dressing={id:'4.0',n:1,x:0,y:0};
        s.message = wound.site + '已包扎，出血停止。';
    } else if (id === '98.1' || id==='98.8') {
        const wound = candidates.find(w => w.infection > 0);
        if (!wound) return '没有需要清洗的伤口。';
        wound.infection *= id==='98.8'?0.2:0.5;
        s.message = (id==='98.8'?'用酒精消毒了':'用净化水清洗了') + wound.site + '伤口。';
    } else if (id === '55.3') {
        if (!s.wounds.length && !s.abdominalPain && !s.severePain) return '目前没有疼痛。';
        s.analgesic = 4;
        s.fading = 0;
        s.message = '使用止痛药，四小时内减轻疼痛。';
    } else if (id === '55.4') {
        s.antibiotic = 12;
        s.immunity = Math.min(100, s.immunity + (Number(!!s.enteritisLate) + Number(!!s.choleraLate) + Number(!!s.choleraSevere))/immuneScale(s));
        s.enteritisLate = s.cholera = s.choleraLate = s.choleraSevere = 0;
        s.exposures = Math.max(0, s.exposures - 1);
        if (!s.exposures) s.enteritis = 0;
        s.message = '服用抗生素，十二小时内增强免疫力。';
    } else return '无法使用。';
}

// GUIInventoryWound.EndTurn updates infection before healing and staunching.
export function tickWound(w: Wound, rate: number, roll = Math.random, hours = 1) {
    rate *= hours;
    const bluntRate = fracture(w) && !w.splinted ? rate * (2*roll()-1)**3 / 2 : rate;
    w.infection *= 1 + hours * w.cut * 0.1;
    w.cut *= 1 - rate * (1 - w.infection) * 0.5;
    w.blunt = Math.min(1,(w.blunt ?? 0) * (1 - bluntRate * (1 - w.infection) * 0.5));
    if (w.blunt < 0.01) w.blunt = 0;
    if (w.cut < 0.01) w.cut = w.infection = 0;
    w.infection = Math.min(1, w.infection);
    w.bleed = w.bleed < 0.1 ? 0 : Math.max(0, w.bleed * (1 - 5 * rate));
    return w.dressed ? 0 : w.bleed;
}

// Conditions 10/11 (hypothermia), 53 (medicine) and 185 (rest).
export function healing(s: World, skills: string[], resting = false, sleeping = false) {
    const penalty = deprivation(s) + (s.core < 82.1 ? 2 : s.core < 90.1 ? 1 : 0);
    const recovery = sleeping || unconscious(s) ? 2 : resting ? 1 : 0;
    return {
        rate: 0.1 + trait(s,'m_fHealPerHourMod',skills)
            + recovery * 0.025 - penalty * 0.005,
        blood: 0.078125 + 100*trait(s,'m_fBloodRestoreRate',skills) + (recovery - penalty) * 0.01,
        immune: 100*trait(s,'m_fImmuneRestoreRate',skills) + recovery * 0.1 - penalty * 0.05,
    };
}

export function restoreBlood(s: World, rate: number) {
    s.blood = Math.min(100, s.blood + rate * Math.max(1, (100 - s.blood) / 10));
}

export function settleWounds(s: World, rate: number, effects: string[], hours = 1, roll = Math.random) {
    for (const w of s.wounds) {
        for (const item of w.embedded??[]) {
            const slot=slots.find(([,name])=>name===w.site)?.[0]??(w.site==='胸部'?104:100);
            const rule=foreignBodyRule(item.id,slot);
            if (!rule || !(rule.interval>0)) continue;
            let elapsed=(item.embeddedHours??0)+hours;
            while (elapsed+1e-9>=rule.interval) {
                elapsed-=rule.interval;
                if (roll()>=rule.chance) continue;
                w.cut=Math.min(1,w.cut+rule.cut);
                w.bleed=Math.max(w.bleed,rule.cut);
                w.infection=Math.min(1,w.infection+rule.infection);
                effects.push(w.site+'的异物加重伤势');
            }
            item.embeddedHours=Math.max(0,elapsed);
        }
        const loss = tickWound(w, rate, roll, hours);
        if (loss) {
            s.blood = Math.max(0, s.blood - 100 * loss * hours);
            effects.push(w.site + '出血');
        }
        s.immunity -= w.infection * w.cut * 100 * hours / immuneScale(s);
        if (!w.cut && !w.blunt && !w.embedded?.length && !w.dressing && !w.splint) effects.push(w.site + '伤口愈合');
    }
    s.wounds = s.wounds.filter(w => w.cut > 0 || !!w.blunt || !!w.embedded?.length || !!w.dressing || !!w.splint);
}

export function recover(s: World, rate: number, effects: string[], bloodRate = 0.078125,
    hours = 1, roll = Math.random, hourElapsed = true, immuneMod = 0) {
    // Creature.EndTurn expires conditions before applying restoration.
    if (hourElapsed) {
        if (s.antibiotic) s.antibiotic--;
        if (s.fading) s.fading--;
        if (s.analgesic && !--s.analgesic) s.fading = 1;
    }
    settleWounds(s, rate, effects, hours, roll);
    if (s.blood < 10) s.health = 0;
    restoreBlood(s, bloodRate * hours);
    const restore = 0.6 + immuneMod + (s.antibiotic ? 0.2 : 0) - (s.enteritisLate ? 0.2 : 0) - (s.poisonLate ? 2 : 0)
        - (s.poisonSevere ? 3 : 0) - (s.choleraLate ? 5 : 0) - (s.choleraSevere ? 15 : 0);
    s.immunity = Math.max(0, Math.min(100, s.immunity + hours * restore / immuneScale(s)));
    if (!s.immunity) s.health -= 5 * hours;
    updateShock(s,pain(s),hourElapsed);
}
