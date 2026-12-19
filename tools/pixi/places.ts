// Story encounters use a different response validator from combat and scavenging.
import type { Encounter, ResponsePath } from './story';
import { exploreLab, campOptions, ground, initializeTerrainGround, insert, kinds, location, terrainCode, drawLoot, wear, type Stack, type World } from './exploration';
import { generateFinds, enough, equipped, searchChargeRequirements, spendSearchCharge } from './devices';
import { discover } from './camp';
import { injure } from './medicine';
import { ring } from './tracking';

type Row = Record<string,string>;
type Route = ResponsePath & { chance:number; counts: number[]; uses:number; hours:number; hexes:number; complexity:number };
type Place = Encounter & { row:Row; paths:Route[] };
const places = new Map<number,Place>();
const skillFlags=new Map<string,number[]>();
const conditions = new Map<number,Row>();
const returns = new Map<string,number[]>();
const groups = new Map<string,Set<string>>();
const triggers = new Map<number,Row>();
const sources = new Map<number,Row>();
const creatures = new Map<number,Row>();
const randomCandidates: string[] = [];
const randomTerrain: string[] = [];
let mapHeight=0;
let mapWidths:number[]=[];
// Fixed locations and terrain discoveries. The opening and lab have their own UI.
const supported = [3,4,5,6,9,10,11,12,13,15,17,18,19,114,115,117,118,119,123,124,125,126,132];
const numbers = (text:string) => (text || '').split(',').map(Number).filter(Boolean);
export function initPlaces(rules:Row[], story:Row[], types:Row[], states:Row[], ingredients:Row[],
    loot:Map<string,string>, scenes:Map<number,Encounter>, maps:Row[], sourceRows:Row[], creatureRows:Row[]) {
    for (const row of sourceRows) sources.set(+row.id,row);
    for (const row of creatureRows) creatures.set(+row.id,row);
    for (const row of rules) if (supported.includes(+row.id) || (row.strName ?? '').includes('me_')) triggers.set(+row.id,row);
    const map = maps.find(row=>row.id==='2')?.strDef.trim().split(/\r?\n/).map(line=>line.split(',').map(Number)) ?? [];
    mapHeight=map.length;
    mapWidths=map.map(line=>line.length);
    randomCandidates.length=0;
    randomTerrain.length=0;
    map.forEach((line,y)=>line.forEach((code,x)=>{
        if (!(x>50 && y>180) && !(x===20 && y===164)) {
            if ([10,12,16].includes(code+1)) randomCandidates.push(x+','+y);
            if (code===3) randomTerrain.push(x+','+y);
        }
    }));
    for (const row of states) conditions.set(+row.id,row);
    for (const row of story) {
        if (+row.nType || +row.id<=1) continue;
        const paths:Route[] = [];
        for (const rule of (row.aResponses || '').split(',')) {
            const [input,output] = rule.split('=');
            if (!output) continue;
            const [target,chance,uses=0,hours=0,hexes=0] = output.split('x').map(Number);
            const parts = input.split('+').filter(Boolean).map(k=>k.split('x'));
            const counts=parts.map(k=>+k[1] || 1);
            paths.push({target,chance,requires:parts.map(k=>k[0]),counts,uses,hours,hexes,
                complexity:counts.reduce((a,b)=>a+b,0)+uses+hours+hexes});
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
    for (const id of [223,224,225,412,420]) s.plot.flags[id]=-1;
    randomizePlaces(s);
    if (!has(s,337) && !has(s,373)) s.plot.flags[Math.random()<0.5?337:373]=-1;
    for (const skill of skills) for (const flag of skillFlags.get(skill)||[]) s.plot.flags[flag]=-1;
    for (const id of visited) for (const flag of numbers(places.get(id)?.row.aConditions||''))
        if ([16,23,432,486].includes(flag)) s.plot.flags[flag]=-1;
}
export function randomizePlaces(s:World,roll=Math.random) {
    if (s.plot.randomReady) return;
    s.plot.randomSites ??= {};
    const candidates=randomCandidates.filter(key=>key!==location(s));
    // MapUtils.RandomizeTerrain replaces each template tile 3 before placing encounters.
    // Preserve only the three eligible terrain types here, leaving other terrain unchanged.
    s.plot.terrainOverrides ??= {};
    for (const key of randomTerrain) {
        const n=Math.floor(roll()*100);
        const code=n===91?9:n===94?11:n===95||n===96?15:0;
        if (code) { s.plot.terrainOverrides[key]=code; if (key!==location(s)) candidates.push(key); }
    }
    for (const [id,row] of triggers) {
        if (!(row.strName ?? '').includes('me_') || !candidates.length) continue;
        const index=Math.min(candidates.length-1,Math.floor(roll()*candidates.length));
        s.plot.randomSites[id]=candidates.splice(index,1)[0];
    }
    s.plot.randomReady=true;
}

function has(s:World,id:number) {
    if (id===412) return true;
    if (id===10) return s.core<82.1;
    if (id===420) return s.turn<24;
    if (id===18) return s.knockedOut;
    if (id===213) return s.labDiscovered;
    if (id===223 || id===224) return s.plot.flags[id] === -1;
    const expiry = s.plot.flags[id];
    return expiry===-1 || expiry>s.turn;
}
function allowed(s:World,id:number) {
    if (id===1) return true;
    const row = places.get(id)?.row;
    return !!row && +row.fPrice<=s.plot.money &&
        numbers(row.aPreConditions).every(n=>n<0 ? !has(s,-n) : has(s,n));
}
export function triggerAt(s:World,id:number,code=terrainCode(s),roll=Math.random) {
    const row=triggers.get(id);
    if (!row || s.plot.done.includes(id)) return 0;
    if (+row.bHexBased && !numbers(row.aHexTypes).includes(code+1)) return 0;
    if (row.strName.includes('me_')) {
        if (s.plot.randomSites?.[id]!==location(s)) return 0;
    } else if (+row.bLocBased) {
        const [x,y,radius]=row.aArea.split(',').map(Number);
        const dx=Math.abs(2*(s.x-x)+(s.y&1)-(y&1)),dy=Math.abs(s.y-y);
        if (Math.floor(dx+Math.max(0,dy-dx)/2)>radius) return 0;
    }
    if (+row.bDateBased) {
        const date=new Date(Date.UTC(2064,8,14,5+s.turn));
        const min=row.dateMin.split('-').map(Number), max=row.dateMax.split('-').map(Number);
        if ([date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate(),date.getUTCHours()]
            .some((v,i)=>v<min[i] || v>max[i])) return 0;
    }
    return roll()<Number(row.fChance) && allowed(s,+row.nEncounterID) ? +row.nEncounterID : 0;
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
    randomizePlaces(s);
    // DM.AppendEncounter pushes all matches; NextEncounter pops the last first.
    for (const id of timeOnly ? [3,123] : triggers.keys()) {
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

type Held = {item:Stack; list?:Stack[]; slot?:string};
function heldItems(s:World) {
    const found:Held[]=[];
    function visit(list:Stack[]) {
        for (const item of list) {
            found.push({item,list});
            if (item.inside) visit(item.inside);
        }
    }
    visit(s.pack);
    visit(ground(s));
    for (const [slot,id] of Object.entries(s.gear)) {
        found.push({item:{...equipped(s,slot),condition:s.condition[slot] ?? 1},slot});
        if (s.loaded[slot]) visit(s.loaded[slot]);
    }
    const camp=s.camps[location(s)];
    if (camp?.sites[camp.selected]) visit(camp.sites[camp.selected].items);
    return found;
}
function inventory(s:World, path?:Route) {
    const stock=new Map<string,number>();
    function add(id:string,n:number) {stock.set(id,(stock.get(id)||0)+n);}
    for (const {item} of heldItems(s)) {
        if (path && !searchChargeRequirements(item.id,path.uses,path.hours,path.hexes)
            .every(c=>enough(item,c.id,c.count))) continue;
        add(item.id,item.n);
    }
    return stock;
}
export function placeChoices(s:World,id:number,skills:string[]):Route[] {
    const event=places.get(id)!;
    const result:Route[]=[];
    for (const path of event.paths) {
        if (path.target===id || !allowed(s,path.target)) continue;
        const stock=inventory(s,path);
        for (const key of [...skills,...event.props]) stock.set(key,1);
        const matches=(index:number,remaining:Map<string,number>,chosen:string[])=>{
            if (index===path.requires.length) {result.push({...path,requires:chosen});return;}
            const key=path.requires[index];
            const options=key.includes('.') ? [key] : [...remaining.keys()].filter(k=>groups.get(key)?.has(k));
            for (const id of options) {
                const count=remaining.get(id)||0;
                if (!kinds[id] || count<path.counts[index]) continue;
                remaining.set(id,count-path.counts[index]);
                matches(index+1,remaining,[...chosen,id]);
                remaining.set(id,count);
            }
        };
        matches(0,stock,[]);
    }
    // A missing scripted condition must never trap the player on a story screen.
    return result.length ? result : [{requires:[],counts:[],target:1,chance:1,uses:0,hours:0,hexes:0,complexity:0}];
}
export function resolvePlace(paths:Route[],selected:string[],roll=Math.random) {
    const valid=paths.filter(path=>path.requires.every((id,index)=>
        path.requires.filter((v,i)=>v===id && i<=index).length<=selected.filter(v=>v===id).length));
    if (!valid.length) return;
    const complexity=Math.max(...valid.map(path=>path.complexity));
    let chance=0;
    for (const path of valid.filter(path=>path.complexity===complexity)) {
        chance+=path.chance;
        if (roll()<chance) return path;
    }
    return chance ? {requires:[],counts:[],target:1,chance:1,uses:0,hours:0,hexes:0,complexity:0} : undefined;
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
    const camp=s.camps[location(s)];
    if (camp?.sites[camp.selected]) take(camp.sites[camp.selected].items);
    for (const [slot,key] of Object.entries(s.gear)) {
        if (!count || key!==id || s.loaded[slot]?.length || (slot==='背包' && s.pack.length)) continue;
        delete s.gear[slot]; delete s.loaded[slot]; delete s.condition[slot];
        delete s.components[slot]; delete s.identifiedGear[slot]; count--;
    }
    return !count;
}
function useRoute(s:World, route:Route) {
    for (const id of new Set(route.requires)) {
        if (/^(90|91|96)\./.test(id)) continue;
        const held=heldItems(s).find(({item})=>item.id===id &&
            searchChargeRequirements(id,route.uses,route.hours,route.hexes).every(c=>enough(item,c.id,c.count)));
        if (!held) return false;
        for (const charge of searchChargeRequirements(id,route.uses,route.hours,route.hexes))
            spendSearchCharge(held.item,charge.id,charge.count);
        const loss=kinds[id].use*route.uses+kinds[id].hour*route.hours;
        if (held.slot) {
            s.condition[held.slot]=held.item.condition ?? 1;
            if (loss) wear(s,held.slot,loss);
        } else {
            held.item.condition=(held.item.condition ?? 1)-loss;
            if (held.item.condition<=0 && held.list) held.list.splice(held.list.indexOf(held.item),1);
        }
    }
    return true;
}
function removeCondition(s:World,id:number) {
    if (s.plot.flags[id]===undefined) return;
    delete s.plot.flags[id];
    s.plot.immunities ??= [];
    const rule=conditions.get(id);
    if (!rule) return;
    for (const entry of (rule.aEffects||'').split(';')) {
        const [effect,args='']=entry.split('=');
        if (effect==='SetImmunity') for (const n of numbers(args)) {
            if (n>0) s.plot.immunities=s.plot.immunities.filter(id=>id!==n);
            else if (!s.plot.immunities.includes(-n)) s.plot.immunities.push(-n);
        }
        if (effect==='ChainCondition') for (const n of numbers(args)) apply(s,-n);
        if (effect==='AddSkill' || effect==='AddTrait') {
            s.plot.skillsAdded=s.plot.skillsAdded.filter(id=>id!==args);
            if (!s.plot.skillsRemoved.includes(args)) s.plot.skillsRemoved.push(args);
        }
        if (effect==='RemoveSkill' || effect==='RemoveTrait') {
            s.plot.skillsRemoved=s.plot.skillsRemoved.filter(id=>id!==args);
            if (!s.plot.skillsAdded.includes(args)) s.plot.skillsAdded.push(args);
        }
    }
}
function apply(s:World,id:number) {
    if (id<0) {removeCondition(s,-id); return;}
    s.plot.immunities ??= [];
    if (s.plot.immunities.includes(id)) return;
    const rule=conditions.get(id);
    if (!rule || id===1) return;
    if (id===222 || id===223 || id===224) { s.plot.flags[id]=-1; return; }
    const active=has(s,id);
    if (active && rule.bStackable!=='1') {
        if (rule.bResetTimer==='1' && +rule.fDuration>0) s.plot.flags[id]=s.turn + +rule.fDuration;
        return;
    }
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
    for (const entry of (rule.aEffects||'').split(';')) {
        const [effect,args='']=entry.split('=');
        if (effect==='AddSkill' || effect==='AddTrait') {
            s.plot.skillsRemoved=s.plot.skillsRemoved.filter(id=>id!==args);
            if (!s.plot.skillsAdded.includes(args)) s.plot.skillsAdded.push(args);
        }
        if (effect==='RemoveSkill' || effect==='RemoveTrait') {
            s.plot.skillsAdded=s.plot.skillsAdded.filter(id=>id!==args);
            if (!s.plot.skillsRemoved.includes(args)) s.plot.skillsRemoved.push(args);
        }
        if (effect==='ChainCondition') for (const next of numbers(args)) apply(s,next);
        if (effect==='SetImmunity') for (const next of numbers(args)) {
            if (next>0 && !s.plot.immunities.includes(next)) s.plot.immunities.push(next);
            if (next<0) s.plot.immunities=s.plot.immunities.filter(id=>id!==-next);
        }
        if (effect==='AddItemGround') {
            for (const item of generateFinds(args.split(',')[0],Math.random,false,0,false,false)) pendingPlotLoot(s).push(item);
        }
        if (effect==='EndGame') s.plot.ending=Number(args.split(',')[0]);
    }
}
export function expirePlotConditions(s:World,roll=Math.random) {
    for (const [key,expiry] of Object.entries(s.plot.flags)) {
        if (expiry<0 || expiry>s.turn) continue;
        const id=Number(key), rule=conditions.get(id);
        removeCondition(s,id);
        if (!rule) continue;
        const chances=(rule.vChanceNext||'').split(',').map(Number);
        (rule.vIDNext||'').split(',').map(Number).forEach((next,i)=>{
            if (next && roll() < (chances[Math.min(i,chances.length-1)] ?? 0)) apply(s,next);
        });
    }
}
function spawnPlotCharacters(s:World,event:number,row:Row,roll=Math.random) {
    const source=sources.get(+row.nCreatureID);
    const creature=source && creatures.get(+source.nCreatureID);
    if (!source || !creature) return;
    const [radius,index]=(row.ptCreatureHex||'0,0').split(',').map(Number);
    const pos=radius ? ring(s,radius)[index] : {x:s.x,y:s.y};
    if (!pos || pos.y<0 || pos.y>=mapHeight || pos.x<0 || pos.x>=mapWidths[pos.y]) return;
    // AS3 assigns the sampled value to an int before entering the loop.
    const count=Math.floor(+source.nMin+roll()*+source.nMax);
    s.plot.characters ??= [];
    for (let i=0;i<count;i++) s.plot.characters.push({...pos,creature:+creature.id,source:+source.id,event,
        name:creature.strNamePublic||creature.strName,image:creature.strImg});
}
export function pendingPlotLoot(s:World) {
    s.plot.pendingByLocation ??= {};
    if (s.plot.pending.length) {
        (s.plot.pendingByLocation[location(s)] ??= []).push(...s.plot.pending);
        s.plot.pending=[];
    }
    return (s.plot.pendingByLocation[location(s)] ??= []);
}
export function collectPlotLoot(s:World) {
    const pending=pendingPlotLoot(s);
    const floor=structuredClone(ground(s));
    for (const a of pending)
        if (!insert(floor,a.id,a.n,false,undefined,undefined,a)) return false;
    s.ground[location(s)]=floor;
    s.plot.pendingByLocation[location(s)]=[];
    return true;
}
// Apply only on transitions, never when rendering or restoring a saved scene.
export function enterPlace(s:World,id:number,route?:Route) {
    if (id===1) {s.plot.active=false;return true;}
    if (!allowed(s,id)) return false;
    const row=places.get(id)!.row;
    if (id===238 && !exploreLab(s)) return false;
    if (route && (+row.bRemoveUsed || route.uses || route.hours || route.hexes)) {
        const copy=structuredClone(s);
        if (+row.bRemoveUsed) {
            for (const [i,key] of route.requires.entries())
                if (!/^(90|91|96)\./.test(key) && !remove(copy,key,route.counts[i])) return false;
        } else if (!useRoute(copy,route)) return false;
        Object.assign(s,copy);
    }
    s.plot.active=true;
    s.plot.money-=+row.fPrice;
    const teleport=(row.ptTeleport||'').split(',');
    const [x,y]=teleport.map(Number);
    if (teleport.length>1 && (x || y)) {s.x=x;s.y=y;initializeTerrainGround(s);}
    spawnPlotCharacters(s,id,row);
    for (const n of numbers(row.aConditions)) apply(s,n);
    for (const marker of (row.aMinimapHexes||'').split(',')) {
        const [pos,title]=marker.split('=');
        if (!/^\d+x\d+$/.test(pos)) continue;
        const key=pos.replace('x',',');
        if (title) s.plot.markers[key]=title;
        else delete s.plot.markers[key];
    }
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
        } else pendingPlotLoot(s).push(a);
    }
    if (camps.length) discover(campOptions(s),camps,Infinity);
    if (pendingPlotLoot(s).length) collectPlotLoot(s);
    return true;
}
