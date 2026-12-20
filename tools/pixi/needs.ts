import { trait } from './traits.ts';
import type {World} from './exploration';

// Creature stores hours of debt. The HUD and existing saves store percentages remaining.
export const limits = {food:168, water:72, energy:288, sleep:7};
export function needStage(value:number) {
    return value <= 0 ? 4 : value <= 50 + 1e-8 ? 3 : value <= 200/3 + 1e-8 ? 2 : value <= 75 + 1e-8 ? 1 : 0;
}
export function deprivation(s:World) {
    return Math.max(0,needStage(s.food)-1) + Math.max(0,needStage(s.water)-1);
}
export function loadLimit(s:World) {
    const bonus = trait(s,'m_fEncumberanceLimit');
    const loss = (value:number) => [0,0,25,45,45][needStage(value)];
    return Math.max(1,100 + bonus - loss(s.food) - loss(s.water) - (s.energy <= 50 ? 25 : 0));
}
export function thermalCondition(core:number) {
    return core>=106 ? 14 : core>=102 ? 13 : core>=100 ? 570 : core>=90.1 && core<96.1 ? 12 : 0;
}
export function sleepQuality(s:World, camp:number) {
    const heat = s.core >= 102 && s.core < 106 ? 0.75 :
        (s.core >= 100 && s.core < 102) || (s.core >= 90.1 && s.core < 96.1) ? 0.35 : 0;
    const simulated = [thermalCondition(s.core), s.searchAllergy ? 621 : 0, s.energy<=0 ? 6 : s.energy<=50 ? 7 : 0];
    return Math.max(0,1 + trait(s,'fSleepQuality',[],simulated) + camp - heat - (s.searchAllergy ? 0.35 : 0) + (s.energy <= 0 ? 1 : s.energy <= 50 ? 0.35 : 0));
}
export function fatigueTick(s:World, hours:number, sleepHour = 0, quality = 1) {
    s.energy = sleepHour
        ? 100 - (100 - s.energy) * Math.max(0,1 - sleepHour * quality / limits.sleep)
        : Math.max(0,s.energy - hours * 100 / limits.energy);
}
