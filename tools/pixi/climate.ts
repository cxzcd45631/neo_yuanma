import { thermalCondition } from './needs.ts';
import { trait } from './traits.ts';
import type { World } from './exploration';

export const params:Record<string,number>={};
export const epoch=()=>Date.UTC(params.nStartDateYear??2064,(params.nStartDateMonth??9)-1,params.nStartDateDay??14,(params.nStartDateHour??6)-1);
export function sky(s: World) {
    const hour = (s.turn + (params.nStartDateHour??6)-1) % 24;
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
    const month = new Date(epoch()+3600000*s.turn).getUTCMonth();
    const summer = (1 - Math.cos(month * Math.PI / 6)) / 2;
    const season = (jan: number, july: number) => jan + summer * (july - jan);
    const low = season(params.nTempJanLow??8,params.nTempJulyLow??58), high = season(params.nTempJanHigh??25,params.nTempJulyHigh??80);
    const temperature = low + (high-low) * (1-Math.cos(hour*Math.PI/12))/2
        + (2*roll()-1) * season(params.nTempJanVar??42,params.nTempJulyVar??25);
    const precip = season(params.fPrecipChanceJan??50,params.fPrecipChanceJuly??30) + (2*roll()-1)*(params.fPrecipChanceVar??35);
    const cloud = season(params.fCloudChanceJan??80,params.fCloudChanceJuly??20) + (2*roll()-1)*(params.fCloudChanceVar??30);
    let wet = roll()*100 < precip, overcast = roll()*100 < cloud;
    s.front = s.front*0.85 + temperature*0.15;
    s.precipChance = s.precipChance*0.85 + precip*0.15;
    s.cloudChance = s.cloudChance*0.85 + cloud*0.15;
    if (wet !== (s.cloud === 2)) wet = roll()*100 < s.precipChance;
    if (overcast !== (s.cloud !== 0)) overcast = roll()*100 < s.cloudChance;
    s.cloud = wet ? 2 : overcast ? 1 : 0;
    s.forecast=roll()<0.5?'晴朗':'局部多云';
    if(wet||overcast) s.forecast=roll()<0.5?'阴天':'乌云密布';
    if(wet) s.forecast+=(roll()<0.5?'，小':'，大')+(s.front<=32?'雪':'雨');
}

export function thermalState(t: number) {
    return t < 82.1 ? '体温过低' : t < 90.1 ? '寒冷' : t < 96.1 ? '颤抖' :
        t < 100 ? '舒适' : t < 102 ? '燥热' : '中暑';
}

// Item slots select a condition. Some garments only modify the lower limit.
const layers = new Map<string,number[]>();
type Row = Record<string,string>;
export function initLayers(types:Row[], conditions:Row[]) {
    const rules = new Map(conditions.map(rule=>[rule.id,rule]));
    layers.clear();
    for (const item of types) {
        const slot = item.vEquipSlots?.split('=')[0].split(',')[0];
        const layer = [0,0,0];
        for (const entry of (item.aEquipConditions || '').split(',')) {
            const [target,id] = entry.split('=');
            const rule = rules.get(id);
            if (target !== slot || !rule?.aFieldNames || !rule.aModifiers) continue;
            const values = rule.aModifiers.split(',').map(Number);
            rule.aFieldNames.split(',').forEach((field,i)=>{
                const index = ['MinSafeTemp','MaxSafeTemp','BodyInsulation'].indexOf(field);
                if (index>=0) layer[index] += values[i];
            });
        }
        if (layer.some(Boolean)) layers.set(item.nGroupID+'.'+item.nSubgroupID,layer);
    }
}

export function exposure(s: World, cover: number, key: string, effects: string[], camp?: Record<string, number>, resting = false, hours = 1, tickFires = true) {
    const { air } = sky(s);
    const wet = s.cloud === 2 ? Math.max(0, 15 + cover) : 0;
    const simulated = [thermalCondition(s.core), resting ? 185 : 0];
    let min = 82 + wet + trait(s,'MinSafeTemp',[],simulated);
    let max = 110 + wet + trait(s,'MaxSafeTemp',[],simulated);
    let rate = 4 + trait(s,'BodyInsulation');
    for (const id of Object.values(s.gear)) {
        const layer = layers.get(id);
        if (!layer) continue;
        const [low, high, insulation] = layer;
        min += low;
        max += high;
        rate += insulation;
    }
    const fire = s.fires[key] ? (s.fires[key] < 0.1 ? 10 : 40) : 0;
    min += (camp?.MinSafeTemp ?? 0) - fire;
    max += camp?.MaxSafeTemp ?? 0;
    rate += camp?.BodyInsulation ?? 0;
    // Conditions 12, 185, 570, 13 and 14 shift both safe thresholds.
    const shift = (resting ? 15 : 0) + (s.core >= 100 ? 15 : s.core >= 90.1 && s.core < 96.1 ? -5 : 0);
    min += shift;
    max += shift;
    // Creature.Exposure, one hour per turn.
    const limit = Math.min(min, s.core);
    if (air < limit) s.core += Math.max(0, rate) * hours * (1 - Math.exp((limit - air) / 40));
    else s.core = Math.min(air < max ? 98.6 : Infinity, s.core + hours * ((s.core >= 100 ? 1.16 : 2.16) + trait(s,'fPassiveRewarmPerHour',[],simulated)));
    if (s.core < 96.1 || s.core >= 100) {
        effects.push(thermalState(s.core));
    }
    if (s.core < 90.1 || s.core >= 102) s.health -= 5 * hours;
    if (s.core < 82.1 || s.core >= 106) s.health -= 10 * hours;
    if (s.core < 68.1 || s.core >= 108.6) s.health = 0;
    if (!tickFires) return;
    for (const tile of Object.keys(s.fires)) {
        if (--s.fires[tile] <= 0) {
            delete s.fires[tile];
            if (tile === key) effects.push('营火熄灭');
        }
    }
}
