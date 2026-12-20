import { battleRange, refreshTile, tickOwned } from './exploration';
import { learnRecipe } from './crafting';
import { shopEvent } from './economy';
import { profile, standing } from './actors.ts';
import {restock} from './economy';
import { immuneScale, reserveLimit, skillFlags } from './traits';
// Story encounters use a different response validator from combat and scavenging.
import type { Encounter, ResponsePath } from './story';
import { degradeParts,terrainConditions, removeGear, consumeUnits, leaveLoot, passable, terrainCost, exploreLab, campOptions, ground, initializeTerrainGround, insert, kinds, location, terrainCode, drawLoot, wear, attackModes, type Stack, type World } from './exploration';
import { digitalFile, softwareVisible, units, generateFinds, enough, equipped, searchChargeRequirements, spendSearchCharge } from './devices';
import { discover } from './camp';
import { disabledLimb, usableHand, injure, hitSite, fracture } from './medicine';
import { forbiddenTile, summon, ring, key, distance } from './tracking';

type Row = Record<string,string>;
type Route = ResponsePath & { chance:number; counts: number[]; uses:number; hours:number; hexes:number; complexity:number };
type Place = Encounter & { row:Row; paths:Route[] };
const places = new Map<number,Place>();

const conditions = new Map<number,Row>();
const returns = new Map<string,number[]>();
const groups = new Map<string,Set<string>>();
const triggers = new Map<number,Row>();
const sources = new Map<number,Row>();
const creatures = new Map<number,Row>();
const itemProperties = new Map<string,Set<string>>();
const equipRules = new Map<string,[string,number][]>();
const possessRules = new Map<string,[string,number][]>();
const dmcEntries:{x:number;y:number;encounter:number;image:string}[]=[];

type ConditionRule = {
    fields:{name:string;value:number}[];
    effects:{name:string;args:string[]}[];
    thresholds:{stacks:number;targets:number[]}[];
    nextIds:number[];
    nextChances:number[];
};
const conditionRules = new Map<number,ConditionRule>();
// Current port slots mapped back to the slot indices used by aEquipConditions.
const slotIndexes:Record<string,number[]> = {
    左鞋:[2], 右鞋:[3], 下装:[4], 左手腕:[5], 右手腕:[6], 左手套:[7], 右手套:[8],
    肩带:[11], 内衬:[11], 上衣:[11], 外套:[11], 护甲:[11], 头巾:[17], 眼部:[17,18],
    手持:[20], 副手:[21], 肩背:[20,21], 照明:[20,21], 颈部:[20,21,23], 项链:[23],
    背包:[22], 载具:[207],
};
const randomCandidates: string[] = [];
const randomTerrain: string[] = [];
// MapUtils.RandomizeTerrain rolls one weighted replacement for every template
// tile 3. The template is stored as index-1, so these are raw map values.
const terrainRolls = [
    [3, 58], [4, 17], [5, 15], [7, 1], [9, 1], [10, 2],
    [11, 1], [15, 2], [25, 1], [26, 1], [27, 1],
] as const;
export function terrainFromRoll(n:number) {
    let total=0;
    for (const [terrain,weight] of terrainRolls) {
        total+=weight;
        if (n<total) return terrain;
    }
    return terrainRolls[terrainRolls.length-1][0];
}
let mapHeight=0;
let mapWidths:number[]=[];
// Fixed locations and terrain discoveries. The opening and lab have their own UI.
const supported = [3,4,5,6,8,9,10,11,12,13,14,15,16,17,18,19,110,111,112,113,114,115,116,117,118,119,123,124,125,126,127,128,129,130,131,132,133];
const numbers = (text:string) => (text || '').split(',').map(Number).filter(Boolean);
function parseCondition(row:Row):ConditionRule {
    const modifiers=(row.aModifiers || '').split(',');
    const fields=(row.aFieldNames || '').split(',').map((name,index)=>({
        name:name.trim(), value:Number(modifiers[index]) || 0,
    })).filter(field=>field.name);
    const effects=(row.aEffects || '').split(';').filter(Boolean).map(entry=>{
        const [name,...rest]=entry.split('=');
        return {name:name.trim(), args:rest.join('=').split(',').map(arg=>arg.trim()).filter(Boolean)};
    });
    const thresholds=(row.aThresholds || '').split(';').filter(Boolean).flatMap(entry=>{
        const [stacks,targets='']=entry.split('=');
        const ids=targets.split(',').map(Number).filter(Boolean);
        return +stacks>0 && ids.length ? [{stacks:+stacks,targets:ids}] : [];
    });
    // DataHandler drops zero placeholders before pairing successors with chances.
    const nextIds=(row.vIDNext || '').split(',').map(Number).filter(Boolean);
    const nextChances=(row.vChanceNext || '').split(',').map(Number);
    return {fields,effects,thresholds,nextIds,nextChances};
}
function parsePairs(text:string) {
    return (text || '').split(',').flatMap(part=>{
        const [slot,condition]=part.split('=');
        const id=Number(condition);
        return id ? [[slot.trim(),id] as [string,number]] : [];
    });
}
export function initPlaces(rules:Row[], story:Row[], types:Row[], states:Row[], ingredients:Row[],
    loot:Map<string,string>, scenes:Map<number,Encounter>, maps:Row[], sourceRows:Row[], creatureRows:Row[], dmcRows:Row[]=[]) {
    itemProperties.clear(); equipRules.clear(); possessRules.clear(); conditionRules.clear();
    dmcEntries.length=0;
    for (const row of dmcRows) {
        const encounter=+row.nEncounterID;
        if (encounter>1) dmcEntries.push({x:+row.nX,y:+row.nY,encounter,image:row.strImg});
    }
    for (const row of types) {
        const id=row.nGroupID+'.'+row.nSubgroupID;
        itemProperties.set(id,new Set((row.vProperties || '').split(',').filter(Boolean)));
        equipRules.set(id,parsePairs(row.aEquipConditions));
        possessRules.set(id,parsePairs(row.aPossessConditions));
    }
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
    for (const row of states) {
        conditions.set(+row.id,row);
        conditionRules.set(+row.id,parseCondition(row));
    }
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
        // GenerateTreasure makes every offered item available to this event's
        // response validator, not just the 90.* action placeholders.
        const props = (loot.get(row.nItemsID) || '').split(',').map(k=>k.split('x')[0])
            .filter(k=>k.includes('.') && k!=='0.0');
        const node = {row,paths,props,title:row.strName,description:row.strDesc||row.strName,image:row.strImg||'EncBlank.png'};
        places.set(+row.id,node);
        if (!scenes.has(+row.id)) scenes.set(+row.id,node);
    }
    for (const id of ['98','99','117']) groups.set(id,new Set());
    deviceModes.clear();
    for (const row of story) if (row.nType==='3') {
        const reward=loot.get(row.nTreasureID)?.split('x')[0];
        if (!reward) continue;
        for (const parent of places.values())
            for (const path of parent.paths)
                if (path.target===+row.id && path.requires.length===1)
                    deviceModes.set(path.requires[0],reward);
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
function learnFromCondition(s:World,id:number) {
    for (const field of conditionRules.get(id)?.fields ?? [])
        if (field.name === 'AddRecipe') learnRecipe(s,String(field.value));
}
export function startingRecipes(s:World,skills:string[]) {
    for (const id of [819,820,821,822]) learnFromCondition(s,id);
    for (const skill of skills) for (const id of skillFlags.get(skill) ?? []) learnFromCondition(s,id);
}
export function seedPlot(s:World,skills:string[],visited:number[]) {
    startingRecipes(s,skills);
    s.plot.flags[212]=-1;
    for (const id of [223,224,225,412,420]) s.plot.flags[id]=-1;
    randomizePlaces(s);
    if (!has(s,337) && !has(s,373)) s.plot.flags[Math.random()<0.5?337:373]=-1;
    for (const skill of skills) for (const flag of skillFlags.get(skill)||[]) s.plot.flags[flag]=-1;
    s.reserve = reserveLimit(s);
    for (const id of visited) for (const flag of numbers(places.get(id)?.row.aConditions||''))
        if ([16,23,432,486].includes(flag)) s.plot.flags[flag]=-1;
}
export function randomizePlaces(s:World,roll=Math.random) {
    if (s.plot.randomReady) return;
    s.plot.randomSites ??= {};
    const candidates=randomCandidates.filter(key=>key!==location(s));
    // MapUtils.RandomizeTerrain replaces each template tile 3 before placing encounters.
    // The weighted table is ordered and includes types which do not host random events.
    s.plot.terrainOverrides ??= {};
    for (const key of randomTerrain) {
        const code=terrainFromRoll(Math.floor(roll()*100));
        if (code !== 3) s.plot.terrainOverrides[key] = code;
        if (key !== location(s) && code !== 3 && [9, 11, 15].includes(code)) candidates.push(key);
    }
    for (const [id,row] of triggers) {
        if (!(row.strName ?? '').includes('me_') || !candidates.length) continue;
        const index=Math.min(candidates.length-1,Math.floor(roll()*candidates.length));
        s.plot.randomSites[id]=candidates.splice(index,1)[0];
    }
    s.plot.randomReady=true;
}

function activeFlag(s:World,id:number) {
    const expiry=s.plot.flags[id];
    return expiry===-1 || (expiry!==undefined && expiry>s.turn);
}
function addDerived(ids:Set<number>,removed:Set<number>,pairs:[string,number][]|undefined,slot?:string) {
    for (const [target,cond] of pairs ?? []) {
        if (!cond) continue;
        if (slot!==undefined && Number(conditions.get(cond)?.fDuration)>0) continue;
        if (slot!==undefined && !(slotIndexes[slot]??[]).includes(+target)) continue;
        if (cond>0) ids.add(cond); else removed.add(-cond);
    }
}
export function learnCarriedRecipes(s:World) {
    const visit=(list:Stack[])=> {
        for (const item of list) {
            if (item.id==='9.0') for (const note of item.notes??[]) {
                const match=/^#(\d+)\s/.exec(note);
                if (match) learnRecipe(s,match[1]);
            }
            if (item.inside) visit(item.inside);
        }
    };
    visit(s.pack);
    for (const list of Object.values(s.loaded)) visit(list);
}
// aEquipConditions live only while an item is worn; blank-slot
// aPossessConditions live while an item is carried (including inside a bag).
export function derivedConditions(s:World):Set<number> {
    learnCarriedRecipes(s);
    const ids=new Set<number>(), removed=new Set<number>();
    for (const [slot,id] of Object.entries(s.gear ?? {})) {
        if (!id) continue;
        if (id==='102.6' && !s.loaded[slot]?.some(a=>a.id==='40.0' && (a.condition??1)>0)) continue;
        addDerived(ids,removed,equipRules.get(id),slot);
    }
    const visit=(list:Stack[]=[])=>{
        for (const item of list) {
            addDerived(ids,removed,possessRules.get(item.id)?.filter(([target])=>target===''));
            if (item.inside?.length) visit(item.inside);
        }
    };
    for (const id of Object.values(s.gear ?? {}))
        if (id) addDerived(ids,removed,possessRules.get(id)?.filter(([target])=>target===''));
    visit(s.pack);
    for (const list of Object.values(s.loaded ?? {})) visit(list);
    for (const id of removed) ids.delete(id);
    return ids;
}
function immuneIds(s:World) {
    const ids=new Set(s.plot.immunities ?? []);
    for (const condition of derivedConditions(s)) {
        for (const effect of conditionRules.get(condition)?.effects ?? []) {
            if (effect.name!=='SetImmunity') continue;
            for (const arg of effect.args) {
                const id=Number(arg);
                if (id>0) ids.add(id);
                else if (id<0) ids.delete(-id);
            }
        }
    }
    return ids;
}
export function foreignBodyRule(item:string,slot:number) {
    const ids=(equipRules.get(item)??[]).filter(([target])=>+target===slot).map(([,id])=>id);
    const timer=ids.find(id=>id===417||id===418);
    if (!timer) return;
    const rule=conditionRules.get(timer)!;
    const injury=conditionRules.get(416)!;
    return {
        interval:Number(conditions.get(timer)!.fDuration),
        chance:rule.nextChances[rule.nextIds.indexOf(416)],
        cut:injury.fields.find(f=>f.name==='ApplyCutDamage')!.value,
        infection:injury.fields.find(f=>f.name==='Infected')!.value,
    };
}
// Creature.ArmorWound adds each active condition's protection to a wound slot.
export function armorLayer(id:string,layer:string,slot:number) {
    const ids=new Set<number>();
    addDerived(ids,new Set(),equipRules.get(id),layer);
    return armorValues(ids,slot);
}
export function armorAt(s:World,slot:number) {
    const ids=derivedConditions(s);
    for (const id of Object.keys(s.plot.flags).map(Number)) if (activeFlag(s,id)) ids.add(id);
    return armorValues(ids,slot);
}
function armorValues(ids:Set<number>,slot:number) {
    let cut=0, blunt=0;
    for (const id of ids) for (const {name,args} of conditionRules.get(id)?.effects ?? []) {
        if (name!=='ArmorWound' || +args[0]!==slot) continue;
        cut+=Number(args[1]);
        blunt+=Number(args[2]);
    }
    return {cut,blunt};
}
export function has(s:World,id:number):boolean {
    if (id>=861 && id<=863) {
        const score=conditionModifier(s,'m_nMorality');
        return id===(score>=3 ? 862 : score>=-3 ? 861 : 863);
    }
    // Approximate the neutral encounter gate only for a started, morally neutral character.
    if (id===222 && s.plot.flags[222]===undefined) return activeFlag(s,212) && has(s,861);
    if (id===188 && disabledLimb(s,'左臂') && disabledLimb(s,'右臂')) return true;
    if (id===192 && disabledLimb(s,'左腿') && disabledLimb(s,'右腿')) return true;
    if (id===477 && (disabledLimb(s,'左腿') || disabledLimb(s,'右腿'))) return true;
    if (id===412) return true;
    if (id===10) return s.core<82.1;
    if (id===420) return s.turn<24;
    if (id===18) return s.knockedOut;
    if (id===213) return s.labDiscovered;
    if (id===223 || id===224) return s.plot.flags[id] === -1;
    return activeFlag(s,id) || derivedConditions(s).has(id);
}
function preconditions(s:World,id:number) {
    const row = places.get(id)?.row;
    return !!row && numbers(row.aPreConditions).every(n=>n<0 ? !has(s,-n) : has(s,n));
}
export function eventPrice(id:number) {
    return Number(places.get(id)?.row.fPrice || 0);
}
function allowed(s:World,id:number) {
    if (id===1) return true;
    const row = places.get(id)?.row;
    return !!row && eventPrice(id)<=s.plot.money+1e-9 && preconditions(s,id);
}
// GUIDMC builds its city buttons from dmcplaces and shows only entries whose
// encounter passes the same price/precondition checks as any other story node.
export function dmcChoices(s:World) {
    return dmcEntries.filter(entry=>allowed(s,entry.encounter)).map(entry=>({
        ...entry,label:places.get(entry.encounter)?.title ?? String(entry.encounter),
    }));
}
export function triggerAt(s:World,id:number,code=terrainCode(s),roll=Math.random) {
    const row=triggers.get(id);
    if (!row || s.plot.done.includes(id)) return 0;
    // Existing games never received the starting talisman.
    if (id===8 && !s.startedWithTalisman) return 0;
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
function queueTriggers(s:World,timeOnly=false,arrival=0) {
    // DM.AppendEncounter pushes all matches; NextEncounter pops the last first.
    for (const id of timeOnly ? [3,16,116,123,133] : triggers.keys()) {
        // ATN escort into the village already resolved its regional arrival.
        if (arrival===1500 && [110,127,128,129].includes(id)) continue;
        const target=triggerAt(s,id);
        if (!target) continue;
        if (+triggers.get(id)!.bUnique && !s.plot.done.includes(id)) s.plot.done.push(id);
        if (!s.plot.queue.includes(target)) {
            s.plot.queue.push(target);
            const rule=triggers.get(id)!;
            if (+rule.bLocBased || rule.strName.includes('me_'))
                (s.plot.queueOrigins??={})[target]=location(s);
        }
    }
}
export function beginPlace(s:World,timeOnly=false) {
    if (s.plot.active || s.fight || !s.health || s.knockedOut) return 0;
    syncTerrain(s);
    randomizePlaces(s);
    queueTriggers(s,timeOnly);
    return nextPlace(s);
}
export function nextPlace(s:World) {
    if (s.fight || !s.health || s.plot.active) return 0;
    for (let i=s.plot.queue.length-1;i>=0;i--) {
        const target=s.plot.queue[i];
        if (!places.has(target) && target!==1) {s.plot.queue.splice(i,1);delete s.plot.queueOrigins?.[target];continue;}
        const origin=s.plot.queueOrigins?.[target];
        if (origin && origin!==location(s)) continue;
        if (!allowed(s,target)) continue;
        s.plot.queue.splice(i,1);
        delete s.plot.queueOrigins?.[target];
        if (enterPlace(s,target)) return target;
        s.plot.queue.splice(i,0,target);
    }
    return 0;
}

type Held = {device?:Stack;item:Stack; list?:Stack[]; slot?:string};
function heldItems(s:World) {
    const found:Held[]=[];
    function visit(list:Stack[],device?:Stack) {
        for (const item of list) {
            if (digitalFile(item) && (!device || !softwareVisible(device))) continue;
            found.push({item,list,device:digitalFile(item)?device:undefined});
            if (item.inside) visit(item.inside,item.id.startsWith('8.')?item:device);
        }
    }
    visit(s.pack);
    visit(ground(s));
    for (const [slot,id] of Object.entries(s.gear)) {
        found.push({item:{...equipped(s,slot),condition:s.condition[slot] ?? 1},slot});
        if (s.loaded[slot]) visit(s.loaded[slot],id.startsWith('8.')?equipped(s,slot):undefined);
    }
    const camp=s.camps[location(s)];
    if (camp?.sites[camp.selected]) visit(camp.sites[camp.selected].items);
    return found;
}
function inventory(s:World, path?:Route) {
    const stock=new Map<string,number>();
    function add(id:string,n:number) {stock.set(id,(stock.get(id)||0)+n);}
    for (const {item,device} of heldItems(s)) {
        if (path && !searchChargeRequirements(item.id,path.uses,path.hours,path.hexes)
            .every(c=>enough(device??item,c.id,c.count))) continue;
        add(item.id,item.n);
    }
    return stock;
}
export function placeChoices(s:World,id:number,skills:string[]):Route[] {
    // A fatal threshold can fire in the middle of an otherwise valid story route.
    if (!s.health) return [{requires:[],counts:[],target:1,chance:1,uses:0,hours:0,hexes:0,complexity:0}];
    const event=places.get(id)!;
    const result:Route[]=[];
    for (const path of event.paths) {
        if (path.target===id || !allowed(s,path.target)) continue;
        const stock=inventory(s,path);
        for (const key of [...skills,...event.props]) stock.set(key,1);
        const counts:number[]=[];
        const matches=(index:number,remaining:Map<string,number>,chosen:string[],need=path.counts[index],start=0)=>{
            if (index===path.requires.length) {result.push({...path,requires:chosen,counts:[...counts]});return;}
            const key=path.requires[index];
            const options=key.includes('.') ? [key] : [...remaining.keys()].filter(k=>groups.get(key)?.has(k));
            for (let i=start;i<options.length;i++) {
                const id=options[i],count=remaining.get(id)||0;
                if (!kinds[id] || count<=0) continue;
                for(let n=Math.min(need,count);n>0;n--){
                    counts.push(n);
                    remaining.set(id,count-n);
                    if(n===need) matches(index+1,remaining,[...chosen,id]);
                    else matches(index,remaining,[...chosen,id],need-n,i+1);
                    remaining.set(id,count);
                    counts.pop();
                }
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

function remove(s:World,id:string,count:number,route?:Route) {
    // Match the same inventory order and charge requirements as placeChoices.
    for(const {item,list,slot,device} of heldItems(s)){
        if(!count)break;
        if(item.id!==id)continue;
        if(route && !searchChargeRequirements(id,route.uses,route.hours,route.hexes)
            .every(c=>enough(device??item,c.id,c.count)))continue;
        if(slot){
            if(!route && (s.loaded[slot]?.length || (slot==='背包'&&s.pack.length)))continue;
            if(slot==='背包')s.pack=[];
            delete s.gear[slot];delete s.loaded[slot];delete s.condition[slot];
            delete s.components[slot];delete s.identifiedGear[slot];
            count--;
        }else if(list && (route || !item.inside?.length)){
            const n=Math.min(count,item.n);
            consumeUnits(item,n);
            count-=n;
            if(!item.n)list.splice(list.indexOf(item),1);
        }
    }
    return count===0;
}
function useRoute(s:World, route:Route) {
    for (const id of new Set(route.requires)) {
        if (/^(90|91|96)\./.test(id)) continue;
        const held=heldItems(s).find(({item,device})=>item.id===id &&
            searchChargeRequirements(id,route.uses,route.hours,route.hexes).every(c=>enough(device??item,c.id,c.count)));
        if (!held) return false;
        for (const charge of searchChargeRequirements(id,route.uses,route.hours,route.hexes))
            spendSearchCharge(held.device??held.item,charge.id,charge.count);
        const parts=held.slot?s.components[held.slot]:held.item.components;
        degradeParts(parts,'use',route.uses);
        degradeParts(parts,'hour',route.hours);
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
function conditionStack(s:World,id:number) {
    return s.plot.conditionStacks?.[id] ?? (s.plot.flags[id]!==undefined ? 1 : 0);
}
function clampPercent(value:number) {
    return Math.min(100,Math.max(0,value));
}
function loseRandomItem(s:World,property:number,roll:()=>number) {
    const matches=(id:string)=>property<0 || itemProperties.get(id)?.has(String(property));
    const candidates=new Set<string>();
    for (const id of Object.values(s.gear ?? {})) if (id && matches(id)) candidates.add(id);
    for (const item of s.pack) if (matches(item.id)) candidates.add(item.id);
    for (const list of Object.values(s.loaded ?? {})) for (const item of list) if (matches(item.id)) candidates.add(item.id);
    if (!candidates.size) return;
    const pool=[...candidates];
    remove(s,pool[Math.min(pool.length-1,Math.floor(roll()*pool.length))],1);
}
export function loseAllItems(s:World,slotSpec:number) {
    if (slotSpec===200) { s.ground[location(s)]=[]; return; }
    const drop=(slot:string)=>{
        if (slot==='背包') s.pack=[];
        delete s.gear[slot]; delete s.loaded[slot]; delete s.condition[slot];
        delete s.components[slot]; delete s.identifiedGear[slot];
    };
    if (slotSpec<0) {
        s.pack=[];
        for (const slot of Object.keys(s.gear)) drop(slot);
        return;
    }
    for (const [slot,indexes] of Object.entries(slotIndexes)) if (indexes.includes(slotSpec)) drop(slot);
}
// DropAllItems moves equipment onto the map. LoseAllItems destroys it.
export function dropEquipment(s:World,target:number) {
    const drops:Stack[]=[];
    for (const [slot,id] of Object.entries(s.gear)) {
        if (target>=0 && !slotIndexes[slot]?.includes(target)) continue;
        if (itemProperties.get(id)?.has('85')) continue;
        const inside=slot==='背包' ? s.pack : s.loaded[slot];
        drops.push({...equipped(s,slot),inside,condition:s.condition[slot],components:s.components[slot]});
        if (slot==='背包') s.pack=[];
        delete s.gear[slot]; delete s.loaded[slot]; delete s.condition[slot];
        delete s.components[slot]; delete s.identifiedGear[slot];
    }
    leaveLoot(s,location(s),drops);
}
function applyFields(s:World,row:Row,rule:ConditionRule,isAdd:boolean,roll:()=>number) {
    const sign=isAdd ? 1 : -1;
    for (const {name,value} of rule.fields) {
        const delta=sign*value;
        if (name==='GetDiagnostic' && isAdd) {
            const diagnosable=[40,41,42,48,49,65,66,77,78,79,106,132,133,134,135,174,175,182,183,186,187,189,190,191,193,195,198,199,200,205,292,295,296,297,303,304,305,306,307,308,316,317,318,319,468,609,610,611,613,616,618,619,620,621];
            const symptoms:Record<number,number>={40:s.cholera,41:s.choleraLate,42:s.choleraSevere,
                48:s.enteritis,49:s.enteritisLate,65:s.diarrhea,66:s.vomiting,77:s.poison,78:s.poisonLate,79:s.poisonSevere};
            const found=diagnosable.filter(id=>symptoms[id]>0 || has(s,id)).map(id=>conditions.get(id)?.strName).filter(Boolean);
            s.plot.diagnostic='病情诊断:\n\n'+(found.length?found.join('、')+'。':'非常健康。');
            s.message=s.plot.diagnostic;
            if (!s.plot.queue.includes(value)) s.plot.queue.push(value);
        }
        else if (name==='BattleRange' && isAdd && s.fight) {
            const range=openingRange(s,value,roll);
            for (const pair of [s.fight,...s.fight.others??[]]) pair.range=range;
        }
        else if (name==='UseGPS' && isAdd) {
            const scanned=[];
            let found=0;
            for (let radius=1;radius<value;radius++) for (const pos of ring(s,radius)) {
                if (pos.y<0 || pos.y>=mapHeight || pos.x<0 || pos.x>=mapWidths[pos.y]) continue;
                const at=key(pos);
                scanned.push(pos);
                s.searchUpdated[at]=s.turn-24;
                delete s.searchChecked[at];
                if (roll()<0.25) {
                    if (!s.seen.includes(at)) s.seen.push(at);
                    found++;
                }
            }
            for (const pos of scanned) refreshTile(s,pos.x,pos.y,roll);
            s.message='GPS 扫描完成，发现 '+found+' 格。';
        }
        else if (name==='EmptyGroundSlot' && isAdd) {
            // TransferItemContents with no target returns removed items, but the
            // original setter ignores that return value: these offerings vanish.
            s.ground[location(s)]=[];
        }
        else if (name==='Crippled' && isAdd && (value===1||value===2)) {
            for (const slot of ['手持','副手']) if (s.gear[slot]&&!usableHand(s,slot)) {
                const drops:Stack[]=[];
                if (removeGear(s,slot,false,drops)) leaveLoot(s,location(s),drops);
            }
        }
        else if (name==='Asleep' && isAdd && !value) s.knockedOut=false;
        else if (name==='KnockDown' && s.fight && isAdd) s.fight.down=true;
        else if (name==='m_fMoveReserveRemaining') s.reserve=Math.max(0,s.reserve+delta);
        else if (name==='Money') s.plot.money+=delta;
        else if (name==='SpawnNewCreature' && isAdd) summon(s,value);
        else if (name==='DropAllItems' && isAdd) dropEquipment(s,value);
        else if (name==='m_fBloodLeft') s.blood=clampPercent(s.blood+100*delta);
        else if (name==='m_fImmuneLeft') s.immunity=clampPercent(s.immunity+100*delta/immuneScale(s));
        else if (name==='m_fMovesLeft') s.ap=Math.max(0,s.ap+delta);
        else if (name==='fFoodDebt') s.food=clampPercent(s.food-delta*100/168);
        else if (name==='fWaterDebt') s.water=clampPercent(s.water-delta*100/72);
        else if (name==='fSleepDebt') s.energy=clampPercent(s.energy-delta*100/288);
        else if (name==='fCoreTemp') s.core+=delta;
        else if (name==='WoundCut' && isAdd && value) injure(s,hitSite(value,0,roll),value,0);
        else if (name==='WoundBruise' && isAdd && value) injure(s,hitSite(0,value,roll),0,value);
        else if (name==='CleanAndDress' && isAdd) {
            for (const wound of s.wounds) {
                wound.dressed=true; wound.bleed=0; wound.infection=0;
                if (fracture(wound)) wound.splinted=true;
            }
        }
        else if (name==='ResetTemp' && isAdd) s.core=98.6;
        else if (name==='TriggerEncounter' && isAdd && value>0 && preconditions(s,value)) {
            if (!s.plot.queue.includes(value)) s.plot.queue.push(value);
        }
        else if (name==='LoseRandomItem' && isAdd) loseRandomItem(s,value,roll);
        else if (name==='LoseAllItems' && isAdd) loseAllItems(s,value);
        else if (name==='AddRecipe' && isAdd) learnRecipe(s,String(value));
        // Remaining numeric fields are exposed through conditionModifier().
    }
    void row;
}
function syncSkillFlags(s:World,skill:string,added:boolean) {
    const prior = reserveLimit(s);
    for (const flag of skillFlags.get(skill) ?? []) {
        if (added) { s.plot.flags[flag]=-1; learnFromCondition(s,flag); }
        else delete s.plot.flags[flag];
    }
    s.reserve = Math.max(0,s.reserve + reserveLimit(s) - prior);
}
// Player.Confiscate checks parents first. A seized bag retains its entire tree.
export function confiscate(s: World, group: string, release: boolean,clear=false) {
    if (release) {
        const pending = pendingPlotLoot(s);
        if(s.lockerBox || s.locker.length)pending.push({...s.lockerBox,id:'26.11',n:1,x:0,y:0,inside:s.locker,condition:1});
        delete s.lockerBox;
        s.locker = [];
        collectPlotLoot(s);
        return;
    }
    const matches=groups.get(group);
    if(!matches)return;
    function findBox(list:Stack[]):Stack|undefined{
        for(const item of list){
            if(item.id==='26.11')return list.splice(list.indexOf(item),1)[0];
            const nested=item.inside && findBox(item.inside);
            if(nested)return nested;
        }
    }
    if(!s.lockerBox){
        for(const list of [s.pack,...Object.values(s.loaded),ground(s)]){
            s.lockerBox=findBox(list);
            if(s.lockerBox)break;
        }
        s.lockerBox??={id:'26.11',n:1,x:0,y:0};
        s.locker.push(...s.lockerBox.inside??[]);
        delete s.lockerBox.inside;
    }
    if(clear)s.locker=[];
    function scan(list: Stack[]) {
        for (const a of [...list]) {
            if (matches!.has(a.id)) {
                list.splice(list.indexOf(a), 1);
                s.locker.push(a);
            } else if (a.inside) scan(a.inside);
        }
    }
    for (const [slot, id] of Object.entries(s.gear)) {
        const contents = slot === '背包' ? s.pack : s.loaded[slot];
        if (!matches.has(id)) {
            if (contents && slot !== '背包') scan(contents);
            continue;
        }
        s.locker.push({
            id,
            n: 1,
            x: 0,
            y: 0,
            inside: contents,
            components: s.components[slot],
            identified: s.identifiedGear[slot],
            condition: s.condition[slot],
        });
        if (slot === '背包') s.pack = [];
        delete s.loaded[slot];
        delete s.gear[slot];
        delete s.components[slot];
        delete s.condition[slot];
        delete s.identifiedGear[slot];
    }
    scan(s.pack);
    scan(ground(s));
}

// TYPE_HACKING rewards change the proxy's mode rather than spawning a copy.
const deviceModes = new Map<string, string>();
const programs: Record<string, string> = { '8.7': '35.1', '8.11': '35.2', '8.15': '35.3' };
export function unlockDevice(s: World, device: Stack, skills: string[]) {
    const mode = deviceModes.get(device.id);
    if (!mode || !kinds[mode] || !device.id.startsWith('8.')) return '设备不兼容。';
    if (!skills.includes('91.0') && !derivedConditions(s).has(425)) return '需要黑客技能。';
    const program = programs[device.id];
    const devices = heldItems(s).map((h) => h.item);
    if (!devices.includes(device)) return '找不到设备。';
    const laptop =
        program &&
        devices.find((a) => a.id === '8.6' && a.inside?.some((b) => b.id === program) && units(a) >= 30);
    if (program && !laptop) return '需要已开启并装有' + kinds[program].name + '的笔记本，至少保留30格电量。';
    const costs = searchChargeRequirements(device.id, 0, device.id === '8.15' ? 1 : program ? 0.5 : 0, 0);
    if (!units(device) || costs.some((c) => !enough(device, c.id, c.count))) return '目标设备电量不足。';
    if (laptop) spendSearchCharge(laptop, '10.3', 30);
    for (const c of costs) spendSearchCharge(device, c.id, c.count);
    device.id = mode;
    return '';
}

function applyEffects(s:World,row:Row,rule:ConditionRule,isAdd:boolean,roll:()=>number) {
    for (const {name,args} of rule.effects) {
        const first=args[0] ?? '';
        if (name==='AddSkill' || name==='AddTrait') {
            if (isAdd) {
                s.plot.skillsRemoved=s.plot.skillsRemoved.filter(id=>id!==first);
                if (!s.plot.skillsAdded.includes(first)) s.plot.skillsAdded.push(first);
                syncSkillFlags(s,first,true);
            } else {
                s.plot.skillsAdded=s.plot.skillsAdded.filter(id=>id!==first);
                if (!s.plot.skillsRemoved.includes(first)) s.plot.skillsRemoved.push(first);
                syncSkillFlags(s,first,false);
            }
        } else if (name==='RemoveSkill' || name==='RemoveTrait') {
            if (isAdd) {
                s.plot.skillsAdded=s.plot.skillsAdded.filter(id=>id!==first);
                if (!s.plot.skillsRemoved.includes(first)) s.plot.skillsRemoved.push(first);
                syncSkillFlags(s,first,false);
            } else {
                s.plot.skillsRemoved=s.plot.skillsRemoved.filter(id=>id!==first);
                if (!s.plot.skillsAdded.includes(first)) s.plot.skillsAdded.push(first);
                syncSkillFlags(s,first,true);
            }
        } else if (name==='SetImmunity') {
            s.plot.immunities ??= [];
            for (const arg of args) {
                let id=Number(arg);
                if (!id) continue;
                if (!isAdd) id=-id;
                if (id>0) { if (!s.plot.immunities.includes(id)) s.plot.immunities.push(id); }
                else s.plot.immunities=s.plot.immunities.filter(current=>current!==-id);
            }
        } else if (name==='ChainCondition') {
            for (const arg of args) {
                let id=Number(arg);
                if (!id) continue;
                if (!isAdd) id=-id;
                if (id>0) applyCondition(s,id,roll);
                else removePlotCondition(s,-id,roll);
            }
        } else if (name==='ChangeFactionRep' || name==='ChangeGlobalFactionRep') {
            const faction=Number(args[0]), amount=Number(args[1]);
            if (!amount) continue;
            const ledger=name==='ChangeFactionRep' ? (s.plot.factionRep ??= {}) : (s.plot.factionGlobalRep ??= {});
            ledger[faction]=(ledger[faction] ?? 0)+(isAdd ? amount : -amount);
        } else if (name==='AddItemGround') {
            if (isAdd) for (const item of generateFinds(first,roll,false,0,false,false)) pendingPlotLoot(s).push(item);
        } else if (name==='Confiscate') {
            if (isAdd) confiscate(s,first,args[1]==='1',args[2]==='1');
        } else if (name==='EndGame') {
            if (isAdd) s.plot.ending=Number(first);
        } else if (name==='PassTime') {
            if (isAdd) {
                syncEquipmentTimers(s);
                const hours=Math.max(0,Math.min(168,Math.floor(Number(first) || 0)));
                // PassTime calls EndDMTurn(hours, null, false): needs advance and
                // the clock jumps, but weather, AI and encounter checks do not run.
                for (let i=0;i<hours;i++) {
                    tickOwned(s);
                    s.turn++;
                    if((s.turn+5)%24===0) restock(s,roll);
                    expirePlotConditions(s,roll);
                }
                s.food=clampPercent(s.food-hours*100/168);
                s.water=clampPercent(s.water-hours*100/72);
                s.energy=clampPercent(s.energy-hours*100/288);
                if (!s.food || !s.water) s.health=0;
            }
        }

    }
    void row;
}
function applyThresholds(s:World,rule:ConditionRule,stack:number,forward:boolean,roll:()=>number) {
    for (const threshold of rule.thresholds) {
        if (stack !== (forward ? threshold.stacks : threshold.stacks-1)) continue;
        for (const target of threshold.targets) {
            const add=forward ? target>0 : target<0;
            if (add) applyCondition(s,Math.abs(target),roll);
            else removePlotCondition(s,Math.abs(target),roll);
        }
    }
}
export function applyCondition(s:World,id:number,roll=Math.random) {
    if (id<0) { removePlotCondition(s,-id,roll); return; }
    if (id===1) return;
    s.plot.conditionStacks ??= {};
    s.plot.factionRep ??= {};
    s.plot.factionGlobalRep ??= {};
    if (immuneIds(s).has(id)) return;
    const row=conditions.get(id), rule=conditionRules.get(id);
    if (!row || !rule) return;
    if (row.bPermanent==='1') {
        // One-shot action carriers are never active states: replaying them runs
        // the effects again (e.g. repeated wound, money or skill grants).
        applyFields(s,row,rule,true,roll);
        applyEffects(s,row,rule,true,roll);
        applyThresholds(s,rule,1,true,roll);
        return;
    }
    const before=conditionStack(s,id);
    const stack=before+1;
    s.plot.conditionStacks[id]=stack;
    const duration=Number(row.fDuration)||0;
    const start=s.turn+(s.fight?(s.combatSeconds??0)/3600:0);
    if (before===0) s.plot.flags[id]=duration>0 ? start+duration : -1;
    else if (row.bResetTimer==='1' && duration>0) s.plot.flags[id]=start+duration;
    if (stack===1 || row.bStackable==='1') {
        if (row.bFatal==='1') { s.health=0; s.message=row.strName; }
        applyFields(s,row,rule,true,roll);
        applyEffects(s,row,rule,true,roll);
    }
    applyThresholds(s,rule,stack,true,roll);
}
export function removePlotCondition(s:World,id:number,roll=Math.random) {
    const row=conditions.get(id), rule=conditionRules.get(id);
    if (!row || !rule) return;
    const before=conditionStack(s,id);
    if (before<=0) return;
    const stackable=row.bStackable==='1';
    let after=before;
    if (row.bRemoveAll==='1' && after>1) after=1;
    after--;
    if (after===0 || stackable) {
        applyFields(s,row,rule,false,roll);
        applyEffects(s,row,rule,false,roll);
    }
    if (after<=0) {
        delete s.plot.flags[id];
        delete s.plot.conditionStacks?.[id];
    } else s.plot.conditionStacks![id]=after;
    applyThresholds(s,rule,after,false,roll);
}
const apply=applyCondition;
const removeCondition=removePlotCondition;
export function conditionModifier(s:World,name:string) {
    let total=0;
    const add=(row:Row|null|undefined,mult:number)=>{
        if (!row) return;
        const fields=(row.aFieldNames || '').split(',');
        const modifiers=(row.aModifiers || '').split(',');
        fields.forEach((field,index)=>{
            if (field.trim()===name) total+=(Number(modifiers[index]) || 0)*mult;
        });
    };
    const ids=new Set<number>([
        ...Object.keys(s.plot.flags ?? {}).map(Number),
        ...Object.keys(s.plot.conditionStacks ?? {}).map(Number),
    ]);
    for (const id of ids) {
        const count=conditionStack(s,id);
        if (!count || !activeFlag(s,id)) continue;
        const row=conditions.get(id);
        add(row,row?.bStackable==='1' ? count : 1);
    }
    for (const id of derivedConditions(s)) add(conditions.get(id),1);
    return total;
}
// Start timed slot effects once on attachment. An expired onset (e.g. 115)
// must not restart just because the item is still worn.
export function syncEquipmentTimers(s:World) {
    const active:Record<number,string>={};
    for (const [slot,item] of Object.entries(s.gear)) {
        for (const [target,id] of equipRules.get(item)??[]) {
            if (id<=0 || !(slotIndexes[slot]??[]).includes(+target) || !(Number(conditions.get(id)?.fDuration)>0)) continue;
            active[id]??=slot+'/'+item;
        }
    }
    const previous=s.plot.timedGear??{};
    s.plot.timedGear=active;
    for (const id of Object.keys(previous).map(Number)) {
        if (active[id]===previous[id]) continue;
        removePlotCondition(s,id);
        if (id===115) for (const stage of [116,117]) removePlotCondition(s,stage);
    }
    for (const id of Object.keys(active).map(Number)) {
        if (previous[id]===active[id] || conditionStack(s,id)) continue;
        if (id===115 && [116,117,118].some(stage=>conditionStack(s,stage))) continue;
        applyCondition(s,id);
    }
}
export function expirePlotConditions(s:World,roll=Math.random,now=s.turn) {
    syncEquipmentTimers(s);
    const due=Object.keys(s.plot.flags).map(Number).filter(id=>{
        const expiry=s.plot.flags[id];
        return expiry>0 && expiry<=now;
    });
    for (const id of due) {
        const expiry=s.plot.flags[id];
        if (!(expiry>0 && expiry<=now)) continue;
        const row=conditions.get(id), rule=conditionRules.get(id);
        if (!row || !rule) {
            delete s.plot.flags[id];
            delete s.plot.conditionStacks?.[id];
            continue;
        }
        if (row.bStackable==='1') {
            let guard=0;
            while (conditionStack(s,id)>0 && guard++<10000) removePlotCondition(s,id,roll);
        } else {
            if (conditionStack(s,id)>1) s.plot.conditionStacks![id]=1;
            removePlotCondition(s,id,roll);
        }
        for (let i=0;i<rule.nextIds.length;i++) {
            const next=rule.nextIds[i];
            const chance=rule.nextChances[Math.min(i,rule.nextChances.length-1)] ?? 0;
            if (roll()<chance) {
                if (next>0) applyCondition(s,next,roll);
                else removePlotCondition(s,-next,roll);
            }
        }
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
    const name=creature.strNamePublic||creature.strName;
    // Factions with a positive opinion toward player faction 0 don't engage;
    // zero or negative reputation makes the same spawned creature hostile.
    const hostile=standing(s,+creature.id)<=0;
    let attack=undefined as World['roamers'][number]['attack'];
    if (hostile) {
        let best=0;
        for (const id of (creature.vAttackModes||'').split(',').map(Number).filter(Boolean)) {
            const mode=attackModes.get(id);
            if (!mode || mode.type!==0) continue;
            if (mode.cut+mode.blunt>=best) {
                best=mode.cut+mode.blunt;
                attack={name:mode.name,range:mode.range,cut:mode.cut,blunt:mode.blunt,morale:mode.morale};
            }
        }
    }
    s.plot.characters ??= [];
    for (let i=0;i<count;i++) {
        s.plot.characters.push({...pos,creature:+creature.id,source:+source.id,event,name,image:creature.strImg});
        if (!hostile) continue;
        s.roamers ??= [];
        s.roamers.push({x:pos.x,y:pos.y,home:{...pos},kind:2,activity:'观察',leader:Math.random(),hp:80,hostile:true,plotActor:true,
            uid:event+'/'+source.id+'/'+s.plot.characters.length,creature:+creature.id,name,image:creature.strImg,corpse:profile(+creature.id)?.corpse,moves:+creature.nMovesPerTurn||4,attack});
        s.spawned ??= [];
        const home=pos.x+','+pos.y;
        if (!s.spawned.includes(home)) s.spawned.push(home);
    }
}
// DM checks a single leader's encounter list in XML order.
export function talkTo(s:World,creature:number) {
    const events=profile(creature)?.events;
    if (!events?.length || s.plot.active || s.fight) return 0;
    const flags=s.plot.flags;
    const previous=[flags[499],flags[506]];
    flags[499]=flags[506]=-1;
    const target=events.find(id=>allowed(s,id));
    if (target && enterPlace(s,target)) return target;
    [499,506].forEach((id,i)=>{
        if (previous[i]==null) delete flags[id];
        else flags[id]=previous[i];
    });
    return 0;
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
    // Commit whole stacks only. A returned vehicle and backpack may not fit
    // simultaneously, even when the floor was completely empty.
    const remaining:Stack[]=[];
    for (const a of pending) {
        const floor=structuredClone(ground(s));
        if (insert(floor,a.id,a.n,false,undefined,undefined,a)) s.ground[location(s)]=floor;
        else remaining.push(a);
    }
    s.plot.pendingByLocation[location(s)]=remaining;
    return !remaining.length;
}
// Apply only on transitions, never when rendering or restoring a saved scene.
export function enterPlace(s:World,id:number,route?:Route) {
    if (id===1) {
        s.plot.active=false;
        delete s.plot.flags[499];
        delete s.plot.flags[506];
        return true;
    }
    if (!s.health || !allowed(s,id)) return false;
    const row=places.get(id)!.row;
    if (id===238 && !exploreLab(s)) return false;
    if (route && (+row.bRemoveUsed || route.uses || route.hours || route.hexes)) {
        const copy=structuredClone(s);
        if (+row.bRemoveUsed) {
            for (const [i,key] of route.requires.entries())
                if (!/^(90|91|96)\./.test(key) && !remove(copy,key,route.counts[i],route)) return false;
        } else {
            if (!useRoute(copy,route)) return false;
            // Charge hours belong to the equipment. Only PassTime advances the story clock.
        }
        Object.assign(s,copy);
    }
    (s.plot.history??=[]).push(id);
    if (s.plot.history.length>100) s.plot.history.shift();
    // Replacing a weekly or monthly lease cancels its old reminder chain.
    if ([2222,2224,2225,2227,2228,2229,2230,2231,2232].includes(id)) {
        for (const timer of [867,868]) removePlotCondition(s,timer);
    }
    s.plot.active=true;
    s.plot.money=Math.max(0,s.plot.money-eventPrice(id));
    const teleport=(row.ptTeleport||'').split(',');
    const [x,y]=teleport.map(Number);
    // ATN 192 -> 1500 can point back to the current tile. Rechecking that
    // tile would enqueue the same arrival event on every exit.
    if (teleport.length>1 && (x || y) && (s.x!==x || s.y!==y)) {
        s.x=x; s.y=y;
        initializeTerrainGround(s);
        syncTerrain(s);
        // DM.ApplyEncounter calls EncounterCheck on the destination tile before
        // the current response closes, so its triggers wait in the event queue.
        queueTriggers(s,false,id);
    }
    const site=Object.entries(s.plot.randomSites??{}).find(([n,pos])=>pos===location(s) && Number(triggers.get(+n)?.nEncounterID)===id);
    if (site) s.plot.markers[location(s)]??=places.get(id)!.title;
    spawnPlotCharacters(s,id,row);
    for (const n of numbers(row.aConditions)) apply(s,n);
    if (id===2220) for (const timer of [867,868]) removePlotCondition(s,timer);
    for (const marker of (row.aMinimapHexes||'').split(',')) {
        const [pos,title]=marker.split('=');
        if (!/^\d+x\d+$/.test(pos)) continue;
        const key=pos.replace('x',',');
        if (title) s.plot.markers[key]=title;
        else delete s.plot.markers[key];
    }
    const key=location(s);
    s.plot.entrances[key]??=[];
    const removeCamps:number[]=[];
    for (const [item,n] of drawLoot(row.nRemoveTreasureID)) {
        if (item.startsWith('12.')) {
            for (let i=0;i<n;i++) removeCamps.push(+item.slice(3));
            continue;
        }
        if (returns.has(item)) s.plot.entrances[key]=s.plot.entrances[key].filter(k=>k!==item);
        else remove(s,item,n);
    }
    const camps:number[]=[];
    const drops=id===238 ? [] : generateFinds(row.nTreasureID,Math.random,false,0,false,false,camps);
    if (shopEvent(s,id,drops)) return true;
    for (const a of drops) {
        if (returns.has(a.id)) {
            const list=s.plot.entrances[key];
            if (!list.includes(a.id)) list.push(a.id);
        } else pendingPlotLoot(s).push(a);
    }
    if (camps.length || removeCamps.length) {
        const tile=campOptions(s);
        const selected=tile.sites[tile.selected];
        discover(tile,camps,Infinity);
        // Rental encounters replace the default camp (table 517). Keep stored items at the hex.
        for (const id of removeCamps) {
            const index=tile.sites.findIndex(site=>site.id===id);
            if (index<0 || tile.sites.length===1) continue;
            leaveLoot(s,key,tile.sites.splice(index,1)[0].items);
        }
        tile.selected=Math.max(0,tile.sites.indexOf(selected));
        s.shelters[key]=tile.sites[tile.selected].id;
    }
    if (pendingPlotLoot(s).length) collectPlotLoot(s);
    return true;
}


type Point = { x: number; y: number };
function pathTo(s:World,start: Point, end: Point) {
    const queue: Point[] = [start];
    const parents = new Map<string, Point>();
    parents.set(key(start), start);
    for (let i = 0; i < queue.length; i++) {
        const pos = queue[i];
        if (pos.x === end.x && pos.y === end.y) {
            const path: Point[] = [];
            for (let p = pos; p !== start; p = parents.get(key(p))!) path.push({ x: p.x, y: p.y });
            return path;
        }
        for (const n of ring(pos, 1)) {
            const k = key(n);
            if (parents.has(k) || forbiddenTile(s,n) || !passable(n.x, n.y)) continue;
            queue.push(n);
            parents.set(k, pos);
        }
    }
    return [];
}

// Waypoints are AI-owned. Never charge the player for the NPC's encounter.
export function travelPlotActors(s: World) {
    for (const traveler of [...s.plot.characters]) {
        const row = creatures.get(traveler.creature);
        if (!row) continue;
        const flags = new Set((row.vBaseConditions || '').split(',').map((pair) => +pair.split('=')[0]));
        if (!flags.has(632)) continue;
        const actor = s.roamers.find(
            (a) =>
                a.plotActor &&
                a.creature === traveler.creature &&
                a.home.x === traveler.x &&
                a.home.y === traveler.y,
        );
        if (actor?.hp===0) {
            s.plot.characters=s.plot.characters.filter(c=>c!==traveler);
            continue;
        }
        if (actor && distance(actor, s) <= 7) {
            delete traveler.path;
            continue;
        }
        const pos = actor ?? traveler;
        const routes = (traveler.routes ??= []);
        function effect(id: number) {
            for (const { name, args } of conditionRules.get(id)?.effects ?? []) {
                if (name === 'SetWaypoint' && !routes.some((r) => r.event === +args[2]))
                    routes.push({ x: +args[0], y: +args[1], event: +args[2] });
                if (name === 'SetPlayerCondition') applyCondition(s, +args[0]);
                if (name === 'Despawn') {
                    s.plot.characters = s.plot.characters.filter((c) => c !== traveler);
                    if (actor) s.roamers = s.roamers.filter((a) => a !== actor);
                }
            }
        }
        if (!traveler.started) {
            for (const id of flags) effect(id);
            traveler.started = true;
        }
        const dest = routes[0];
        if (!dest) continue;
        if (!traveler.path?.length || traveler.path.some(step=>forbiddenTile(s,step))) traveler.path = pathTo(s,pos, dest);
        for (let ap = +row.nMovesPerTurn; ap > 0 && traveler.path.length; ) {
            const step = traveler.path.pop()!;
            Object.assign(pos, step);
            ap -= Math.max(1, terrainCost({ ...step, plot: s.plot }));
        }
        if (pos.x !== dest.x || pos.y !== dest.y) continue;
        routes.shift();
        delete traveler.path;
        // Table 642 includes 613, the sample sled giving condition 693.
        if (row.nTreasureID === '642') flags.add(693);
        let event = places.get(dest.event);
        const seen = new Set<number>();
        while (event && !seen.has(+event.row.id)) {
            seen.add(+event.row.id);
            for (const id of numbers(event.row.aConditions)) effect(id);
            const next = event.paths.find(
                (p) =>
                    p.target > 1 &&
                    !p.requires.length &&
                    numbers(places.get(p.target)?.row.aPreConditions ?? '').every((n) =>
                        n < 0 ? !flags.has(-n) : flags.has(n),
                    ),
            );
            event = next ? places.get(next.target) : undefined;
        }
    }
}

export function syncTerrain(s:World) {
    const ids=terrainConditions(s),key=location(s)+'/'+terrainCode(s);
    if (s.plot.terrainKey===key) return;
    s.plot.terrainKey=key;
    for (const id of s.plot.terrainFlags??[]) removePlotCondition(s,id);
    s.plot.terrainFlags=ids;
    for (const id of ids) applyCondition(s,id);
}
export function clearCombatConditions(s:World) {
    for (const id of Object.keys(s.plot.flags).map(Number)) {
        if (conditions.get(id)?.bRemovePostCombat!=='1') continue;
        while (conditionStack(s,id)>0) removePlotCondition(s,id);
    }
}
export function statusRows(s:World,field='bDisplay',ids=Object.keys(s.plot.flags).map(Number)) {
    return ids.flatMap(id=>{
        const row=conditions.get(id);
        return row?.[field]==='1' && (field==='bDisplayOther'||activeFlag(s,id))?
            [{name:row.strName,color:[0xffffff,0xff8676,0x98cf84,0xffd079][+row.nColor]??0xffffff}]:[];
    });
}
export function openingRange(s:World,bias:number,roll=Math.random) {
    const {min,max}=battleRange(s);
    const r=roll();
    const draw=bias>0.66?1-r*r:bias>0 && bias<=0.33?r*r:r;
    return Math.floor(min+draw*(max-min));
}
type Carrier={pack?:{id:string;inside?:Stack[]}[];loadout?:Record<string,number>;timedGear?:Record<number,string>;diseases?:Record<number,number>;hp?:number;symptoms?:number[];weak?:boolean;baseWeak?:boolean;activity?:string};
function wornRules(a:Carrier){
    const rules=new Map<number,string>();
    for(const [slot,index] of Object.entries(a.loadout??{})){
        const item=a.pack?.[index]?.id;
        if(item==='102.6'&&!a.pack?.[index].inside?.some(v=>v.id==='40.0'&&(v.condition??1)>0))continue;
        if(item) for(const [target,id] of equipRules.get(item)??[])
            if(id>0 && (!slotIndexes[slot] || slotIndexes[slot].includes(+target))) rules.set(id,item);
    }
    return rules;
}
export function infect(s:World,a:Carrier,id:number){
    for(const effectId of [...wornRules(a).keys(),...Object.keys(a.diseases??{}).map(Number).filter(k=>a.diseases![k]>s.turn)])
        if(conditionRules.get(effectId)?.effects.some(e=>e.name==='SetImmunity' && e.args.map(Number).includes(id))) return;
    const timers=a.diseases??={};
    timers[id]=s.turn+Number(conditions.get(id)?.fDuration);
    for(const effect of conditionRules.get(id)?.effects??[]) if(effect.name==='ChainCondition')
        for(const n of effect.args.map(Number)){
            if(n<0) delete timers[-n];
            else if(conditions.has(n)) timers[n]=s.turn+Number(conditions.get(n)!.fDuration);
        }
}
const contagious=[619,620,731,732,733];
export function exchangeDisease(s:World,a:Carrier,b:Carrier,range:number,roll=Math.random) {
    for (const id of contagious) {
        const row=conditions.get(id);
        if (!row) continue;
        const first=(a.diseases?.[id]??0)>s.turn;
        if (first===((b.diseases?.[id]??0)>s.turn)) continue;
        const radius=+row.nTransferRange;
        const chance=radius>0?1-range/radius:Number(range===0);
        if (chance>0 && roll()<chance) infect(s,first?b:a,id);
    }
}
export function transmit(s:World,actor:Carrier,range:number,roll=Math.random) {
    const timers=actor.diseases??={};
    for (const id of contagious) {
        const row=conditions.get(id)!;
        const radius=+row.nTransferRange;
        const chance=radius>0?1-range/radius:Number(range===0);
        const player=activeFlag(s,id),npc=timers[id]>s.turn;
        if (player===npc || chance<=0 || roll()>=chance) continue;
        if (npc) applyCondition(s,id,roll);
        else infect(s,actor,id);
    }
}
export function progressDisease(s:World,a:Carrier,roll=Math.random) {
    const timers=a.diseases??={};
    const active=wornRules(a);
    for(const id of Object.keys(a.timedGear??{}).map(Number)) if(!active.has(id)) delete timers[id];
    for(const [id,item] of active) if(a.timedGear?.[id]!==item && Number(conditions.get(id)?.fDuration)>0) infect(s,a,id);
    a.timedGear=Object.fromEntries(active);
    const refresh=()=>{
        const ids=Object.keys(timers).map(Number).filter(id=>conditions.has(id));
        a.symptoms=ids.filter(id=>+conditions.get(id)!.nTransferRange<0 && conditions.get(id)!.bDisplayGameOver==='1');
        a.baseWeak??=!!a.weak;
        a.weak=a.baseWeak || ids.some(id=>(conditionRules.get(id)?.fields??[])
            .some(field=>field.name==='m_fEncumberanceLimit' && field.value<0));
        if (a.symptoms.length && (!a.activity || a.activity==='观察')) a.activity='患病';
    };
    refresh();
    for (const id of Object.keys(timers).map(Number)) {
        if (timers[id]>s.turn) continue;
        delete timers[id];
        const rule=conditionRules.get(id);
        rule?.nextIds.forEach((next,i)=>{
            if (roll()>=(rule.nextChances[Math.min(i,rule.nextChances.length-1)]??0)) return;
            if (next<0) {delete timers[-next];return;}
            const row=conditions.get(next);
            if (!row) return;
            for (const effect of conditionRules.get(next)?.effects??[]) {
                if (effect.name!=='ChainCondition') continue;
                for (const n of effect.args.map(Number)) {
                    if (n<0) delete timers[-n];
                    else if (conditions.has(n)) timers[n]=s.turn+Number(conditions.get(n)!.fDuration);
                }
            }
            if (row.bFatal==='1') a.hp=0;
            else if (+row.fDuration>0) timers[next]=s.turn+(+row.fDuration);
        });
    }
    refresh();
}
