import { applyCondition } from './places';
import { immuneScale } from './traits';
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
type Row = Record<string, string>;
const meals = new Map<string, { food: number; water: number; effects: Set<string> }>();
export function initMeals(types: Row[], conditions: Row[]) {
    meals.clear();
    const rules = new Map(conditions.map(row => [row.id,row]));
    for (const row of types) {
        if (!['98','101'].includes(row.nGroupID)) continue;
        const effects = new Set(row.aUseConditions.split(',').filter(v => v.startsWith('211=')).map(v => v.slice(4)));
        let food = 0, water = 0;
        for (const id of effects) {
            const rule = rules.get(id);
            if (!rule) continue;
            const values = rule.aModifiers.split(',').map(Number);
            rule.aFieldNames.split(',').forEach((key,i) => {
                if (key === 'fFoodDebt') food -= values[i];
                if (key === 'fWaterDebt') water -= values[i];
            });
        }
        if (food || water || effects.has('167') || effects.has('89')) meals.set(row.nGroupID + '.' + row.nSubgroupID, {food,water,effects});
    }
}

export function consume(s: World, a: Stack, list: Stack[]) {
    const meal = meals.get(a.id);
    if (!meal || !list.includes(a) || a.inside?.length) return false;
    s.food = Math.max(0, Math.min(100, s.food + meal.food * 100 / 168));
    s.water = Math.max(0, Math.min(100, s.water + meal.water * 100 / 72));
    if (!--a.n) list.splice(list.indexOf(a), 1);
    if (meal.effects.has('77')) s.poison ||= 24;
    if (meal.effects.has('48')) {
        s.enteritis ||= 48;
        s.exposures++;
    }
    // Preserve XML ordering for cannibalism triggers, including removals.
    for (const value of meal.effects) {
        const id=Number(value);
        if ([89,163,167,445,446,447,448,-452,-455,566].includes(id)) applyCondition(s,id);
    }
    if (a.id === '98.2') s.dirtyWater = true;
    if (a.id === '98.11' || a.id === '98.10') s.toxicWater = true;
    return true;
}

// Stack condition travels with items during sorting, transfers and saves.
export function decay(list: Stack[], rates: Record<string, { decay: number }>,seen=new Set<Stack>(),replace?:(item:Stack)=>Stack[]) {
    let count = 0;
    for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i];
        if (seen.has(a)) continue;
        seen.add(a);
        if (a.inside) count += decay(a.inside,rates,seen,replace);
        if (a.components) count+=decay(a.components,rates,seen,replace);
        const rate = rates[a.id].decay;
        if (!rate) continue;
        a.condition = (a.condition ?? 1) - rate;
        if (a.condition > 1e-8) continue;
        count += a.n;
        if (replace) list.splice(i,1,...replace(a));
        else if (a.id === '101.6' || a.id === '101.13') {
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
    // Reversible immune modifiers from conditions 41/42, 49, 78/79 and 607/608.
    const penalty = () => Number(!!s.choleraLate) + Number(!!s.choleraSevere) + Number(!!s.enteritisLate)
        + Number(!!s.poisonLate) + Number(!!s.poisonSevere) + (s.abdominalPain ? 30 : 0) + (s.severePain ? 60 : 0);
    const before = penalty();
    if (s.diarrhea) s.diarrhea--;
    if (s.vomiting) s.vomiting--;
    if (s.enteritisLate) s.enteritisLate--;
    if (s.choleraSevere) s.choleraSevere--;
    if (s.choleraLate && !--s.choleraLate) {
        if (roll() < 0.8) s.choleraSevere = 3;
        if (roll() < 0.8) s.diarrhea = 4;
        if (roll() < 0.8) s.vomiting = 4;
    }
    if (s.cholera && !--s.cholera) {
        s.choleraLate = 3;
        s.diarrhea = s.vomiting = 4;
    }
    if (s.enteritis && !--s.enteritis) {
        s.exposures = 0;
        if (roll() < 0.5) s.enteritisLate = 72;
        if (roll() < 0.5) s.diarrhea = 4;
    }
    if (s.abdominalPain) s.abdominalPain--;
    if (s.severePain) s.severePain--;
    if (s.poisonSevere) s.poisonSevere--;
    if (s.poisonLate && !--s.poisonLate) {
        if (roll() < 0.7) s.poisonSevere = 24;
        if (roll() < 0.7) s.diarrhea = 4;
        if (roll() < 0.7) s.severePain = 24;
    }
    if (s.poison && !--s.poison) {
        s.poisonLate = s.abdominalPain = 24;
        s.diarrhea = 4;
        effects.push('中毒加重，腹痛');
    }
    s.immunity = Math.max(0, Math.min(100, s.immunity + (before - penalty())/immuneScale(s)));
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

// Creature.EndTurn increases these debts even when food or water is carried.
// Simplified autonomous feeding uses one existing portion per hour.
export function feedRoamer(actor: import('./tracking').Roamer, floor:Stack[]=[]) {
    actor.foodDebt = (actor.foodDebt ?? 0) + 1;
    actor.waterDebt = (actor.waterDebt ?? 0) + 1;
    if (actor.foodDebt<24 && actor.waterDebt<12) return;
    for (const a of [...actor.pack??[],...floor]) {
        if (actor.locked?.some(i=>actor.pack?.[i]===a)) continue;
        const meal=meals.get(a.id);
        if (!meal || a.inside?.length || meal.effects.has('77') || meal.effects.has('48') || ['98.2','98.10','98.11'].includes(a.id)) continue;
        if (!(actor.foodDebt>=24 && meal.food>0 || actor.waterDebt>=12 && meal.water>0)) continue;
        actor.foodDebt=Math.max(0,actor.foodDebt-meal.food);
        actor.waterDebt=Math.max(0,actor.waterDebt-meal.water);
        if (!--a.n) {
            if (floor.includes(a as Stack)) floor.splice(floor.indexOf(a as Stack),1);
            else {
                const index=actor.pack!.indexOf(a);
                actor.pack!.splice(index,1);
                actor.locked=actor.locked?.map(i=>i>index?i-1:i);
            }
        }
        actor.activity='进食';
        break;
    }
}
