import { consumeUnits, ground, kinds, leaveLoot, location, type Stack, type World } from './exploration';
import { enough, searchChargeRequirements, spendSearchCharge, units } from './devices';
import { applyCondition, collectPlotLoot } from './places';
import { immuneScale } from './traits';
import { slots } from './medicine';
import { surroundings } from './crafting';

const rules=new Map<string,number[][]>();
const audio=new Map<string,string[]>();
export function initUses(rows:Record<string,string>[]) {
    rules.clear();
    audio.clear();
    for (const row of rows) {
        const id=row.nGroupID+'.'+row.nSubgroupID;
        if (row.aSounds) audio.set(id,row.aSounds.split(','));
        if (row.aUseConditions) rules.set(id,row.aUseConditions.split(',').map(pair=>pair.split('=').map(Number)));
    }
}
export function soundKey(id:string,index:number) {
    return audio.get(id)?.[index]?.trim().toLowerCase();
}
export function itemCue(id:string,index:number) {
    const name=audio.get(id)?.[index]??'';
    return /paper|book/i.test(name)?'paper':/cloth|fabric|rag/i.test(name)?'cloth':
        /plastic|medkit/i.test(name)?'plastic':/metal/i.test(name)?'metal':
        /^(7|9)\./.test(id)?'paper':/^(4|78|95)\./.test(id)?'cloth':/^(8|33|34)\./.test(id)?'plastic':'metal';
}
export function generalUse(id:string) {
    return !/^(98|101)\./.test(id) && !['55.3','55.4'].includes(id) && rules.get(id)?.some(([t])=>t===211);
}
export function useResource(s:World,id:string) {
    if (!/^25\.[0-3]$/.test(id) || !surroundings(s,[]).includes(id)) return '此处没有该资源';
    for (const [target,effect] of rules.get(id)??[]) if (target===211) applyCondition(s,effect);
    collectPlotLoot(s);
}
export function useItem(s:World,a:Stack,list:Stack[],wound?:World['wounds'][number]) {
    const reachable=(items:Stack[]):boolean=>items===list || items.some(b=>b.inside && reachable(b.inside));
    const camp=s.camps[location(s)];
    const owners=[s.pack,ground(s),...Object.values(s.loaded)];
    if (camp?.sites[camp.selected]) owners.push(camp.sites[camp.selected].items);
    if (!list.includes(a)||a.n<=0||!owners.some(reachable)) return '物品已移动';
    if (wound ? !s.wounds.includes(wound)||!wound.cut : !generalUse(a.id)) return '目标无效';
    const site=wound?slots.find(slot=>slot[1]===wound.site)?.[0]:211;
    const effects=rules.get(a.id)?.filter(([t])=>t===site);
    if (!effects?.length) return '目标无效';
    const costs=searchChargeRequirements(a.id,1,0,0).filter(c=>c.count>0);
    if ((a.id.startsWith('8.') && a.id!=='8.3' && !units(a)) || costs.some(c=>!enough(a,c.id,c.count))) return '电量或耗材不足';
    for (const c of costs) spendSearchCharge(a,c.id,c.count);
    const wear=kinds[a.id].use;
    if (wear>0) {
        const left=(a.condition??1)-wear;
        if (left<=1e-8) {
            consumeUnits(a,1);
            if (!a.n) {
                list.splice(list.indexOf(a),1);
                if (a.inside?.length) leaveLoot(s,location(s),a.inside);
            }
        } else {
            a.condition=left;
            if (a.durability) a.durability[0]=left;
        }
    }
    // Legacy disease timers coexist with the plot condition ledger.
    const timers:Record<number,'cholera'|'choleraLate'|'choleraSevere'|'enteritis'|'enteritisLate'|'poison'|'poisonLate'|'poisonSevere'>={
        40:'cholera',41:'choleraLate',42:'choleraSevere',48:'enteritis',49:'enteritisLate',
        77:'poison',78:'poisonLate',79:'poisonSevere'
    };
    for (const [,id] of effects) {
        const timer=timers[-id];
        if (timer && s[timer]) {
            if ([-41,-42,-49,-78,-79].includes(id)) s.immunity=Math.min(100,s.immunity+1/immuneScale(s));
            s[timer]=0;
            if (id===-48) s.exposures=0;
        }
        if (wound && id===164) wound.infection*=0.05;
        else applyCondition(s,id);
    }
    collectPlotLoot(s);
}
