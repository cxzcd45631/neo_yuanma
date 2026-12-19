// Story encounters use a different response validator from combat and scavenging.
import type { Encounter, ResponsePath } from './story';
import { exploreLab, campOptions, ground, initializeTerrainGround, insert, kinds, location, terrainCode, drawLoot, type Stack, type World } from './exploration';
import { generateFinds } from './devices';
import { discover } from './camp';
import { distance } from './tracking';
import { injure } from './medicine';

type Row = Record<string,string>;
type Route = ResponsePath & { chance:number; counts: number[] };
type Place = Encounter & { row:Row; paths:Route[] };
const places = new Map<number,Place>();
const skillFlags=new Map<string,number[]>();
const conditions = new Map<number,Row>();
const returns = new Map<string,number[]>();
const groups = new Map<string,Set<string>>();
const triggers = new Map<number,Row>();
// Fixed locations and terrain discoveries. The opening and lab have their own UI.
const supported = [3,4,5,6,9,10,11,12,13,15,17,18,19,114,115,117,118,119,123,124,125,126,132];
const numbers = (text:string) => (text || '').split(',').map(Number).filter(Boolean);
export function initPlaces(rules:Row[], story:Row[], types:Row[], states:Row[], ingredients:Row[],
    loot:Map<string,string>, scenes:Map<number,Encounter>) {
    for (const row of rules) if (supported.includes(+row.id)) triggers.set(+row.id,row);
    for (const row of states) conditions.set(+row.id,row);
    for (const row of story) {
        if (+row.nType || +row.id<=1) continue;
        const paths:Route[] = [];
        for (const rule of (row.aResponses || '').split(',')) {
            const [input,output] = rule.split('=');
            if (!output) continue;
            const [target,chance] = output.split('x').map(Number);
            const parts = input.split('+').filter(Boolean).map(k=>k.split('x'));
            paths.push({target,chance,requires:parts.map(k=>k[0]),counts:parts.map(k=>+k[1] || 1)});
            for (const [id] of parts) if (!id.includes('.')) groups.set(id,new Set());
        }
        const props = (loot.get(row.nItemsID) || '').split(',').map(k=>k.split('x')[0]).filter(k=>k.startsWith('90.'));
        const node = {row,paths,props,title:row.strName,description:row.strDesc||row.strName,image:row.strImg||'EncBlank.png'};
        places.set(+row.id,node);
        if (!scenes.has(+row.id)) scenes.set(+row.id,node);
    }
    for (const rule of ingredients) {
        const group = groups.get(rule.nID);
        if (!group) continue;
        const required = rule.strRequiredProps.split('&').filter(Boolean);
        const forbidden = rule.strForbidProps.split('&').filter(Boolean);
        for (const item of types) {
            const props = (item.vProperties||'').split(',');
            if (required.every(k=>props.includes(k)) && !forbidden.some(k=>props.includes(k)))
                group.add(item.nGroupID+'.'+item.nSubgroupID);
        }
    }
    for (const item of types.filter(t=>['91','96'].includes(t.nGroupID))) {
        skillFlags.set(item.nGroupID+'.'+item.nSubgroupID,(item.aPossessConditions || '').split(',')
            .map(k=>Number(k.split('=')[1])).filter(n=>n>1));
    }
    for (const item of types.filter(t=>t.nGroupID==='26')) {
        const ids:number[] = [];
        for (const entry of (item.aUseConditions||'').split(',')) {
            const condition = conditions.get(+entry.split('=')[1]);
            if (!condition?.aFieldNames) continue;
            condition.aFieldNames.split(',').forEach((field,i)=>{
                if (field==='TriggerEncounter') ids.push(+condition.aModifiers.split(',')[i]);
            });
        }
        if (ids.length) returns.set('26.'+item.nSubgroupID,ids);
    }
}

// Import opening flags without replaying damage, rewards or inventory changes.
export function seedPlot(s:World,skills:string[],visited:number[]) {
    s.plot.flags[212]=-1;
    if (!has(s,337) && !has(s,373)) s.plot.flags[Math.random()<0.5?337:373]=-1;
    for (const skill of skills) for (const flag of skillFlags.get(skill)||[]) s.plot.flags[flag]=-1;
    for (const id of visited) for (const flag of numbers(places.get(id)?.row.aConditions||''))
        if ([16,23,432,486].includes(flag)) s.plot.flags[flag]=-1;
}

function has(s:World,id:number) {
    if (id===412) return true;
    if (id===10) return s.core<82.1;
    if (id===420) return s.turn<24;
    if (id===18) return s.knockedOut;
    if (id===213) return s.labDiscovered;
    const expiry = s.plot.flags[id];
    return expiry===-1 || expiry>s.turn;
}
function allowed(s:World,id:number) {
    if (id===1) return true;
    const row = places.get(id)?.row;
    return !!row && +row.fPrice<=s.plot.money &&
        numbers(row.aPreConditions).every(n=>n<0 ? !has(s,-n) : has(s,n));
}
export function triggerAt(s:World,id:number,code=terrainCode(s)) {
    const row=triggers.get(id);
    if (!row || s.plot.done.includes(id)) return 0;
    if (+row.bHexBased && !numbers(row.aHexTypes).includes(code+1)) return 0;
    if (+row.bLocBased) {
        const [x,y,radius]=row.aArea.split(',').map(Number);
        if (distance(s,{x,y})>radius) return 0;
    }
    if (+row.bDateBased) {
        const date=new Date(Date.UTC(2064,8,14,5+s.turn));
        const min=row.dateMin.split('-').map(Number), max=row.dateMax.split('-').map(Number);
        if ([date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),date.getUTCHours()]
            .some((v,i)=>v<min[i] || v>max[i])) return 0;
    }
    return allowed(s,+row.nEncounterID) ? +row.nEncounterID : 0;
}
export function reentry(s:World) {
    if (s.returnedToCryo && location(s)==='20,164' && allowed(s,237)) return 237;
    for (const token of s.plot.entrances[location(s)] || []) {
        const target=returns.get(token)?.find(id=>allowed(s,id));
        if (target) return target;
    }
    return 0;
}
export function beginPlace(s:World,timeOnly=false) {
    if (s.plot.active || s.fight || !s.health || s.knockedOut) return 0;
    // DM.AppendEncounter pushes all matches; NextEncounter pops the last first.
    for (const id of timeOnly ? [3,123] : supported) {
        const target=triggerAt(s,id);
        if (!target) continue;
        if (+triggers.get(id)!.bUnique) s.plot.done.push(id);
        s.plot.queue.push(target);
    }
    return nextPlace(s);
}
export function nextPlace(s:World) {
    while (s.plot.queue.length) {
        const target=s.plot.queue.pop()!;
        if (enterPlace(s,target)) return target;
    }
    return 0;
}

function inventory(s:World) {
    const stock=new Map<string,number>();
    function add(id:string,n:number) {stock.set(id,(stock.get(id)||0)+n);}
    function visit(list:Stack[]) {
        for (const a of list) {add(a.id,a.n); if(a.inside) visit(a.inside);}
    }
    visit(s.pack);
    visit(Object.values(s.loaded).flat());
    visit(ground(s));
    for (const id of Object.values(s.gear)) add(id,1);
    return stock;
}
export function placeChoices(s:World,id:number,skills:string[]):Route[] {
    const event=places.get(id)!;
    const stock=inventory(s);
    for (const key of [...skills,...event.props]) stock.set(key,1);
    const result:Route[]=[];
    for (const path of event.paths) {
        if (path.target===id || !allowed(s,path.target)) continue;
        const requires=path.requires.map((key,i)=>key.includes('.') ? key :
            [...stock.keys()].find(k=>groups.get(key)?.has(k) && stock.get(k)!>=path.counts[i]) || '');
        if (requires.every((k,i)=>kinds[k] && (stock.get(k)||0)>=path.counts[i]))
            result.push({...path,requires});
    }
    // A missing scripted condition must never trap the player on a story screen.
    return result.length ? result : [{requires:[],counts:[],target:1,chance:1}];
}
export function resolvePlace(paths:Route[],selected:string[],roll=Math.random) {
    let chance=0;
    for (const path of paths) {
        if (path.requires.length!==selected.length || !path.requires.every(k=>selected.includes(k))) continue;
        chance+=path.chance;
        if (roll()<chance) return path;
    }
    return chance ? {requires:[],counts:[],target:1,chance:1} : undefined;
}

function remove(s:World,id:string,count:number) {
    function take(list:Stack[]) {
        for (const a of [...list]) {
            if (a.inside) take(a.inside);
            if (!count || a.id!==id || a.inside?.length) continue;
            const n=Math.min(count,a.n);
            a.n-=n;
            count-=n;
            if (!a.n) list.splice(list.indexOf(a),1);
        }
    }
    take(s.pack);
    for (const list of Object.values(s.loaded)) take(list);
    take(ground(s));
    for (const [slot,key] of Object.entries(s.gear)) {
        if (!count || key!==id || s.loaded[slot]?.length || (slot==='背包' && s.pack.length)) continue;
        delete s.gear[slot]; delete s.loaded[slot]; delete s.condition[slot];
        delete s.components[slot]; delete s.identifiedGear[slot]; count--;
    }
    return !count;
}
function apply(s:World,id:number) {
    if (id<0) {delete s.plot.flags[-id]; return;}
    const rule=conditions.get(id);
    if (!rule || id===1) return;
    s.plot.flags[id]=+rule.fDuration>0 ? s.turn + +rule.fDuration : -1;
    if (+rule.bFatal) { s.health=0; s.message=rule.strName; }
    (rule.aFieldNames||'').split(',').forEach((key,i)=>{
        const value=Number(rule.aModifiers?.split(',')[i]);
        const clamp=(n:number)=>Math.min(100,Math.max(0,n));
        if (key==='Money') s.plot.money=Math.max(0,s.plot.money+value);
        if (key==='fFoodDebt') s.food=clamp(s.food-value*100/168);
        if (key==='fWaterDebt') s.water=clamp(s.water-value*100/72);
        if (key==='fSleepDebt') s.energy=clamp(s.energy-value*100/288);
        if (key==='WoundCut') injure(s,'胸部',value);
        if (key==='WoundBruise') injure(s,'胸部',0,value);
    });
}
export function collectPlotLoot(s:World) {
    const floor=structuredClone(ground(s));
    for (const a of s.plot.pending)
        if (!insert(floor,a.id,a.n,false,undefined,undefined,a)) return false;
    s.ground[location(s)]=floor;
    s.plot.pending=[];
    return true;
}
// Apply only on transitions, never when rendering or restoring a saved scene.
export function enterPlace(s:World,id:number,route?:Route) {
    if (id===1) {s.plot.active=false;return true;}
    if (!allowed(s,id)) return false;
    const row=places.get(id)!.row;
    if (id===238 && !exploreLab(s)) return false;
    if (+row.bRemoveUsed && route) {
        const copy=structuredClone(s);
        for (const [i,key] of route.requires.entries())
            if (!/^(90|91|96)\./.test(key) && !remove(copy,key,route.counts[i])) return false;
        Object.assign(s,copy);
    }
    s.plot.active=true;
    s.plot.money-=+row.fPrice;
    for (const n of numbers(row.aConditions)) apply(s,n);
    for (const marker of (row.aMinimapHexes||'').split(',')) {
        const [pos,title]=marker.split('=');
        if (!/^\d+x\d+$/.test(pos)) continue;
        const key=pos.replace('x',',');
        if (title) s.plot.markers[key]=title;
        else delete s.plot.markers[key];
    }
    const [x,y]=(row.ptTeleport||'').split(',').map(Number);
    if (x && y) {s.x=x;s.y=y;initializeTerrainGround(s);}
    const key=location(s);
    s.plot.entrances[key]??=[];
    for (const [item,n] of drawLoot(row.nRemoveTreasureID)) {
        if (returns.has(item)) s.plot.entrances[key]=s.plot.entrances[key].filter(k=>k!==item);
        else remove(s,item,n);
    }
    const camps:number[]=[];
    const drops=id===238 ? [] : generateFinds(row.nTreasureID,Math.random,false,0,false,false,camps);
    for (const a of drops) {
        if (returns.has(a.id)) {
            const list=s.plot.entrances[key];
            if (!list.includes(a.id)) list.push(a.id);
        } else if (!s.plot.claimed.includes(id)) s.plot.pending.push(a);
    }
    if (camps.length && !s.plot.claimed.includes(id)) discover(campOptions(s),camps,Infinity);
    if ((drops.length || camps.length) && !s.plot.claimed.includes(id)) s.plot.claimed.push(id);
    if (s.plot.pending.length) collectPlotLoot(s);
    return true;
}
