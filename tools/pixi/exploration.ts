import { foreignBodyRule,syncEquipmentTimers, expirePlotConditions, learnCarriedRecipes, progressDisease, transmit } from './places';
import {params} from './climate';
import {restock,type Inventory} from './economy';
import { trait, immuneScale, reserveLimit } from './traits';
import { deprivation, fatigueTick, limits, loadLimit, sleepQuality, thermalCondition } from './needs';
import { markCamp, campState, initCamps, drawCamps, visitCamp, campStats, discover } from './camp';
import { ageFilter,accepts, identifyFinds, checkPower, tickDevices, tickEquipment, generateFinds, lighting, minimumLight, requirements, enough, equipped, searchChargeRequirements, spendSearchCharge } from './devices';
import { profile } from './actors';
import { distance, fieldOfView, trackingState, bindFieldRules, setLooterPack, key, species, type Roamer } from './tracking';
import { feedRoamer, decay, illness, foodNames, cooking } from './provisions';
import { slots,disabledLimb, usableHand, healing, medicalState, recover, pain, painStage, unconscious, legPenalty, hitSite, injure } from './medicine';
import { exposure, initLayers, sky, weatherTick } from './climate';
import { readRecipes, craft, book, planRecipe, reverseRecipe } from './crafting';
export { book, planRecipe, craft } from './crafting';
import { load } from './engine';
type Row = Record<string, string>;
type Kind = {
    sprites:Record<string,string>;
    value: number;
    decay: number;
    locked:boolean;depth:number;use: number;
    natural?:string; onBreak?: string;
    hour: number;
    capacity?: [number, number];
    name: string;
    image: string;
    w: number;
    h: number;
    max: number;
    weight: number;
};
export const kinds: Record<string, Kind> = {};
export type AttackModeData = { image?:string;sound?:string; self?:string; transfer: boolean; penetration: number; ammo: ReturnType<typeof requirements>; name: string; range: number; cut: number; blunt: number; morale: number; type: number };
export const attackModes = new Map<number, AttackModeData>();
export const itemAttackModes = new Map<string, number[]>();
let map: number[][], terrain: Row[];

export const searchText = new Map<number,string>();
const places = new Map<string, Row>();
const searchEncounters = new Map<string, Row>();
export const searchProperties = new Map<string, Set<string>>();
const searchIngredients = new Map<string, Row>();
const searchSites = new Map<string, { key: string; name: string; image: string; encounter: string }>();
export async function initWorld(
    types: Row[],
    maps: Row[],
    hex: Row[],
    recipes: Row[],
    ingredients: Row[],
    loot: Row[],
    campTypes: Row[],
    story: Row[],
    modes: Row[] = [],
    conditions: Row[] = [],
) {
    for (const r of modes)
        attackModes.set(+r.id, {image:r.strIMG,sound:r.strSnd,self:r.vAttackerConditions, transfer: r.bTransfer==='1', penetration: Number(r.nPenetration)||0, ammo: requirements(r.strChargeProfiles), name: r.strName, range: +r.nRange, cut: +r.fDamageCut,
            blunt: +r.fDamageBlunt, morale: +r.fMorale, type: +r.nType });
    for (const r of types) {
        searchProperties.set(r.nGroupID + '.' + r.nSubgroupID, new Set((r.vProperties || '').split(',')));
        const ids = (r.aAttackModes ?? '').split(',').filter(Boolean).map((s) => +s.split('=')[1]);
        if (['28','30','60'].includes(r.nGroupID) && ids.some(id=>attackModes.get(id)?.type===1))
            slotsByItem[r.nGroupID+'.'+r.nSubgroupID]='手持';
        if (/(^|,)(20|21)=/.test(r.aAttackModes ?? '') && ids.some(id=>{
            const mode=attackModes.get(id);
            return mode?.type===0 || mode?.ammo.some(cost=>cost.id===r.nGroupID+'.'+r.nSubgroupID);
        }))
            slotsByItem[r.nGroupID+'.'+r.nSubgroupID] ??= '手持';
        if (ids.length) itemAttackModes.set(r.nGroupID + '.' + r.nSubgroupID, ids);
    }
    map = maps
        .find((r) => r.id === '2')!
        .strDef.trim()
        .split(/\r?\n/)
        .map((line) => line.split(',').map(Number));
    terrain = [];
    initCamps(campTypes, types, conditions);
    initLayers(types,conditions);
    for (const row of ingredients) searchIngredients.set(row.nID, row);
    for (const row of story) {
        searchEncounters.set(row.id, row);
        if (row.nType === '1' && row.strImg.startsWith('ItmScavenge') && !places.has(row.strImg.slice(11, -4)))
            places.set(row.strImg.slice(11, -4), row);
    }
    for (const response of (searchEncounters.get('42')?.aResponses ?? '').split(',')) {
        const [requirement, output] = response.split('=');
        const item = requirement?.split('x')[0];
        if (!item?.startsWith('103.') || !output) continue;
        const definition = types.find(r => r.nGroupID + '.' + r.nSubgroupID === item);
        const encounter = searchEncounters.get(output.split('x')[0]);
        if (!definition || !encounter) continue;
        const key = item === '103.11' ? 'Cryo01' : item === '103.10' ? 'LockedGarage' :
            definition.vImageList.split(',')[0].replace(/^ItmScavenge|\.png$/g, '');
        if (encounter.nType === '1') places.set(key, encounter);
        searchSites.set(item, { key, name: definition.strDesc || definition.strName,
            image: 'x2_' + definition.vImageList.split(',')[0], encounter: encounter.id });
    }
    for (const row of story) searchText.set(+row.id,row.strDesc);
    for (const r of hex) terrain[+r.id - 1] = r;
    await Promise.all(
        types.filter((r) => r.nGroupID).map(async (r) => {
            const id = r.nGroupID + '.' + r.nSubgroupID;
            const image = (r.bMirrored==='1'?'mirror:':'')+'x2_' + r.vImageList.split(',')[+r.vImageUsage.split(',')[0]];
            const img = await load(image);
            kinds[id] = {
                sprites:Object.fromEntries((r.vSpriteList||'').split(',').filter(Boolean).map(pair=>pair.split('='))),
                image,
                name: foodNames[id] || (id.startsWith("91.") ? r.strName : r.strDesc) || r.strName || id,
                natural:r.vDegradeTreasureIDs?.split(',')[0],
                decay:id==='26.11'?100:Number(r.fDegradePerHour)||0,
                w: Math.ceil(img.width / 20),
                h: Math.ceil(img.height / 20),
                max: Math.max(1, +r.nStackLimit),
                weight: +r.fWeight,
                value: Number(r.fMonetaryValue) || 0,
                locked:r.bSocketLocked==='1',depth:+r.nSlotDepth||0,use: +r.fDegradePerUse,
                onBreak: r.vDegradeTreasureIDs?.split(',')[1],
                hour: +r.fEquipDegradePerHour,
                capacity: r.aCapacities
                    ? (r.aCapacities.split('x').map(Number) as [number, number])
                    : undefined,
            };
        }),
    );
    for (const row of loot) treasureRules.set(row.id,row);
    readRecipes(types, recipes, ingredients, loot);
}

// Mixed non-perishable stacks are consumed from the front. Old saves store one value.
export function unitWear(a:{condition?:number; durability?:number[]},count:number,start=0) {
    return Array.from({length:count},(_,i)=>a.durability?.[i+start]??a.condition??1);
}
export function consumeUnits(a:{n:number;condition?:number;durability?:number[];notes?:string[]},n:number) {
    a.n-=n;
    a.notes?.splice(0,n);
    if (a.durability) {
        a.durability.splice(0,n);
        a.condition=a.durability[0];
        if (a.n<2) delete a.durability;
    }
}
export function footprint(a:{id:string; turns?:number}) {
    const {w,h}=kinds[a.id];
    return (a.turns??0)%2 ? {w:h,h:w} : {w,h};
}
export type Stack = {
    turns?:number;
    lodgedAt?:string;
    embeddedHours?:number;
    durability?:number[];
    identified?: boolean;
    notes?: string[];
    condition?: number;
    inside?: Stack[];
    components?: Stack[];
    id: string;
    n: number;
    x: number;
    y: number;
};
export function battleRange(s:World) {
    const row=terrain[terrainCode(s)];
    return {min:+row.nMinRange,max:+row.nMaxRange,cover:0.33*(+row.nVizLimiter+ +row.nTerrainCost)};
}
export function terrainConditions(s:World) {
    return (terrain[terrainCode(s)]?.vCondIDs??'').split(',').map(Number).filter(Boolean);
}
export function terrainName(s:World) { return terrain[terrainCode(s)].strName; }
export function quantity(s: World, id: string) {
    return [...ground(s), ...s.pack].reduce((n, a) => (a.id === id ? n + a.n : n), 0);
}
export function freshWorld() {
    return {
        x:params.nStartHexX??20,y:params.nStartHexY??164,
        forecast:'',visitedHexes:[] as string[],
        turn: 1, combatSeconds: 0,
        core: 98.6, front: 58, cloud: 1, precipChance: 35, cloudChance: 35,
        fires: {} as Record<string, number>,
        startedWithTalisman: false,
        knownRecipes: [] as string[],
        ap: 5, movesPerTurn: 4,
        pack: [] as Stack[],
        ground: {} as Record<string, Stack[]>,
        seen: [] as string[],
        shops: {} as Record<number,Inventory>,
        locker: [] as Stack[],lockerBox:undefined as Stack|undefined,
        plot: {
            timedGear:{} as Record<number,string>,terrainKey:'',terrainFlags:[] as number[],messages:[] as string[], personalMarkers:{} as Record<string,string>, history: [] as number[], active: false, money: 0, queue: [] as number[], queueOrigins:{} as Record<number,string>, done: [] as number[], flags: {} as Record<number,number>,
            markers: {} as Record<string,string>, entrances: {} as Record<string,string[]>,
            claimed: [] as number[], pending: [] as Stack[], pendingByLocation: {} as Record<string,Stack[]>,
            randomSites: {} as Record<number,string>, randomReady: false, terrainOverrides: {} as Record<string,number>,
            skillsAdded: [] as string[], skillsRemoved: [] as string[], ending: 0, diagnostic: '',
            conditionStacks: {} as Record<number,number>,
            factionRep: {} as Record<number,number>, factionGlobalRep: {} as Record<number,number>,
            immunities: [] as number[], characters: [] as {started?:boolean;routes?:{x:number;y:number;event:number}[];path?:{x:number;y:number}[];x:number;y:number;creature:number;source:number;event:number;name:string;image:string}[],
        },
        searched: [] as string[],
        searchLocations: {} as Record<string, string[]>,
        searchUpdated: {} as Record<string, number>,
        searchChecked: {} as Record<string, number>,
        siteIndex: -1,
        searchConditions: [] as number[],
        searchAllergy: 0,
        message: '',
        enteritis: 0, poison: 0, enteritisLate: 0, poisonLate: 0, cholera: 0,
        choleraLate: 0, choleraSevere: 0, vomiting: 0, poisonSevere: 0, abdominalPain: 0, severePain: 0,
        dirtyWater: false, toxicWater: false, diarrhea: 0, exposures: 0,
        food: 80,
        water: 80,
        ...medicalState(),
        ...trackingState(),
        fight: null as import('./combat').Fight | null,
        loaded: {} as Record<string,Stack[]>,
        components: {} as Record<string,Stack[]>,
        identifiedGear: {} as Record<string, boolean>,
        condition: {} as Record<string, number>,
        selectedMode:undefined as {id:number;slot:string}|undefined,
        gear: { 上衣: '78.4', 背包: '5.5' } as Record<string, string>,
        site: '',
        alerted: [] as string[],
        tools: [] as string[],
        searchEvent: 0, searchNoise: false,
        searchRewardClock: Date.now(),
        found: [] as [string, number][],
        foundDetails: [] as Stack[],
        defeated: [] as string[],
        health: 100,
        energy: 90,
        ...campState(),
        shelters: {} as Record<string, number>,
    };
}
export type World = ReturnType<typeof freshWorld>;

// DM.as equips slots 11, 23 and 5. Legacy saves use freshWorld defaults only.
export function startingWorld() {
    const s = freshWorld();
    s.gear['项链']='88.0';
    s.gear['左手腕']='89.0';
    s.startedWithTalisman=true;
    return s;
}
export const location = (s: World) => s.x + ',' + s.y;
export function ground(s: World) {
    return (s.ground[location(s)] ??= []);
}
export function initializeTerrainGround(s: World, x=s.x, y=s.y, roll=Math.random) {
    const key=x+','+y;
    if (s.ground[key]) return;
    const list: Stack[] = [];
    s.ground[key]=list;
    for (const a of generateFinds(terrain[tileCode(s,x,y)]?.nTreasureID ?? '', roll))
        insert(list, a.id, a.n, false, undefined, undefined, a);
}
export function mass(a: Stack): number {
    return kinds[a.id].weight * a.n + (a.inside ?? []).reduce((v, b) => v + mass(b), 0);
}
export function weight(s: World) {
    return (
        Object.values(s.gear).reduce((v, id) => v + kinds[id].weight, 0) +
        Object.values(s.loaded).flat().reduce((v,a)=>v+mass(a),0) +
        s.pack.reduce((v, a) => v + mass(a), 0)
    );
}
export function burden(s: World) {
    const n = weight(s) * 100 / loadLimit(s);
    return n >= 100 ? 3 : n >= 50 ? 2 : n >= 25 ? 1 : 0;
}
function scraps(a:Stack) {
    const result=[...a.inside??[]];
    for(const part of a.components??[]){
        if((part.condition??1)>0)result.push(part);
        else result.push(...scraps(part));
    }
    const table=kinds[a.id].natural;
    if(a.id==='26.11')return result;
    if (table && +table>0) for(let i=0;i<a.n;i++) result.push(...generateFinds(table,Math.random,false,0,false));
    return result;
}
export function wear(s: World, slot: string, loss: number) {
    const id = s.gear[slot];
    if (!id || !loss) return '';
    const left = (s.condition[slot] ?? 1) - loss;
    if (left > 1e-8) {
        s.condition[slot] = left;
        return '';
    }
    const inside=slot==='背包'?s.pack:s.loaded[slot];
    leaveLoot(s,location(s),scraps({id,n:1,x:0,y:0,inside,components:s.components[slot]}));
    if(slot==='背包')s.pack=[];
    delete s.loaded[slot];
    delete s.components[slot];
    delete s.gear[slot];
    delete s.condition[slot];
    delete s.identifiedGear[slot];
    return kinds[id].name + '已损坏。';
}
export function degradeParts(parts:Stack[]|undefined,field:'hour'|'use',amount=1){
    for(const part of parts??[]){
        degradeParts(part.components,field,amount);
        const rate=kinds[part.id][field];
        if(rate)part.condition=Math.max(0,(part.condition??1)-rate*amount);
    }
}
export function useGear(s: World, slot: string, uses = 1) {
    const id = s.gear[slot];
    if(id)degradeParts(s.components[slot],'use',uses);
    return id ? wear(s, slot, kinds[id].use * uses) : '';
}
export type Grid = boolean | [number, number];
export function insert(
    list: Stack[],
    id: string,
    n: number,
    pack: Grid,
    x?: number,
    y?: number,
    meta: Pick<Stack, 'durability' | 'turns' | 'identified' | 'notes' | 'condition' | 'inside' | 'components'> = {},
) {
    const originalCount = n;
    const {w,h}=footprint({id,turns:meta.turns}), {max}=kinds[id],
        cols = Array.isArray(pack) ? pack[0] : pack ? 10 : 20,
        rows = Array.isArray(pack) ? pack[1] : pack ? 10 : 29;
    for (const a of list) {
        if (
            !!a.identified !== !!meta.identified ||
            !!a.notes !== !!meta.notes ||
            a.components ||
            meta.components ||
            a.inside ||
            meta.inside ||
            (kinds[id].decay && (a.condition ?? 1) !== (meta.condition ?? 1)) ||
            a.id !== id ||
            (x !== undefined && (a.x !== x || a.y !== y))
        )
            continue;
        const count = Math.min(max - a.n, n);
        if (!count) continue;
        if (a.durability || meta.durability || (a.condition??1)!==(meta.condition??1))
            a.durability=[...unitWear(a,a.n),...unitWear(meta,count,originalCount-n)];
        if (meta.notes) a.notes!.push(...meta.notes.slice(originalCount - n, originalCount - n + count));
        a.n += count;
        n -= count;
        if (!n) return true;
    }
    for (let i = 0; i < cols * rows; i++) {
        const left = i % cols,
            top = Math.floor(i / cols);
        if (x !== undefined && (left !== x || top !== y)) continue;
        if (left + w > cols || top + h > rows) continue;
        if (
            list.some(
                (a) =>
                    left < a.x + footprint(a).w &&
                    left + w > a.x &&
                    top < a.y + footprint(a).h &&
                    top + h > a.y,
            )
        )
            continue;
        const count = Math.min(max, n);
        list.push({
            id,
            n: count,
            turns: meta.turns,
            x: left,
            y: top,
            notes: meta.notes?.slice(originalCount - n, originalCount - n + count),
            identified: meta.identified,
            condition: meta.durability?.[originalCount-n]??meta.condition,
            durability: count>1 ? meta.durability?.slice(originalCount-n,originalCount-n+count) : undefined,
            inside: meta.inside,
            components: meta.components,
        });
        n -= count;
        if (!n) return true;
    }
    return false;
}
function containsGrid(item: Stack, grid: Stack[]): boolean {
    return item.inside === grid || !!item.inside?.some(child => containsGrid(child, grid));
}
export function transferItem(s:World,...args:Parameters<typeof moveStack>) {
    if (!moveStack(...args)) return false;
    learnCarriedRecipes(s);
    return true;
}
export function moveStack(a: Stack, from: Stack[], to: Stack[], grid: Grid, x?: number, y?: number, count = a.n, rotation=0) {
    const index = from.indexOf(a);
    if (index < 0 || containsGrid(a, to) || !Number.isSafeInteger(count) || count < 1 || count > a.n) return false;
    if (count < a.n && (a.inside?.length || a.components?.length || from === to)) return false;
    const part = {...a, turns: ((a.turns??0)+rotation+4)%4, n: count, notes: a.notes?.slice(0,count)};
    function deduct(list: Stack[]) {
        const entry = list[index];
        if (entry.n === count) list.splice(index,1);
        else {
            consumeUnits(entry,count);
        }
    }
    // Preserve aliases when lifting a stack from a nested container.
    const {source, next} = structuredClone({source: from, next: to});
    deduct(source);
    if (!insert(next, a.id, count, grid, x, y, part)) return false;
    deduct(from);
    to.splice(0, to.length, ...next);
    return true;
}
export function sortGrid(list: Stack[], pack: Grid) {
    const next: Stack[] = [];
    for (const a of [...list].sort((a, b) => kinds[b.id].h - kinds[a.id].h)) {
        if (!insert(next, a.id, a.n, pack, undefined, undefined, a)) return false;
    }
    list.splice(0, list.length, ...next);
    return true;
}
export function tileLight(s: World) {
    return lighting(s) + ambientLight(s);
}
function ambientLight(s: World) {
    return Number(terrain[terrainCode(s)].vLightLevels.split(',')[sky(s).period]);
}
// PlayState.UpdateVisibility limits movement in darkness, without lighting adjacent hexes.
export function limitDarkTravel(s: World, skills: string[]) {
    if (tileLight(s) < minimumLight(s,skills)) s.ap=Math.min(s.ap,1+terrainCost(s));
}
export function terrainCost(s: {x:number;y:number;plot?:World['plot']}) {
    return Number(terrain[s.plot?.terrainOverrides?.[s.x+','+s.y] ?? map[s.y][s.x]].nTerrainCost);
}
export function passable(x: number, y: number) {
    return terrain[map[y]?.[x]]?.bPassable === '1';
}
function visibleTiles(s:World,skills:string[]) {
    return fieldOfView(s, sky(s).period, 2 + trait(s,'VisionRange',skills) + Number(!!s.gear['颈部']),
        minimumLight(s,skills), p => terrain[tileCode(s,p.x,p.y)]);
}
export function nearby(s: World, mini: boolean, skills: string[] = [],scale=0.25,pan={x:0,y:0}) {
    const sight=visibleTiles(s,skills);
    const seen = new Set(s.seen);
    const result = [];
    for (let y = 0; y < map.length; y++) {
        for (let x = 0; x < map[y].length; x++) {
            const worldX = 80 * (2 * (x - s.x) + (y & 1) - (s.y & 1)),
                worldY=20*(y-s.y),dx=worldX-pan.x,dy=worldY-pan.y;
            if (Math.abs(dx) > (mini ? 600/scale : 720) || Math.abs(dy) > (mini ? 300/scale : 360)) continue;
            const key = x + ',' + y,
                code = tileCode(s,x,y),
                type = terrain[code];
            const distance = Math.max(Math.abs(worldX) / 80, (Math.abs(worldX) / 80 + Math.abs(worldY) / 20) / 2);
            const visible = sight.has(key);
            if (visible && !seen.has(key)) s.seen.push(key);
            if (visible || seen.has(key) || distance === 1) result.push({ x, y, dx, dy, distance, visible, code, type });
        }
    }
    return result;
}
// Sprite slots in itemtypes.xml are separate from inventory grid positions.
const spriteSlots:Record<string,number[]>={
    左鞋:[2],右鞋:[3],下装:[4],内衬:[11],上衣:[11],外套:[11],护甲:[11],肩带:[11],
    背包:[22,13],肩背:[14,13],头巾:[17],眼部:[17],手持:[20],副手:[21],照明:[21,20],
};
export function characterLayers(s:World) {
    const images=['Person.png'];
    for (const [slot,indices] of Object.entries(spriteSlots)) {
        const sprites=kinds[s.gear[slot]]?.sprites;
        const image=indices.map(i=>sprites?.[i]).find(Boolean);
        if (image) images.push(image);
    }
    return images;
}
export function mapActivity(s:World,activity:'rest'|'sleep') {
    return activity==='rest'?pain(s)+200-s.blood-s.immunity>0:(100-s.energy)*limits.energy/100>16;
}
export const slotsByItem: Record<string, string> = {
    ...Object.fromEntries([3,4,5,9,10,11,12,13,17].map(n=>['78.'+n,'上衣'])),
    ...Object.fromEntries([6,8,16].map(n=>['78.'+n,'外套'])),
    ...Object.fromEntries([0,1,2,3,4].map(n=>['95.'+n,'下装'])),
    ...Object.fromEntries([0,1,2,3,4,5,6,7,8,9,10].map(n=>['50.'+n,[1,3,5,8,10].includes(n)?'右鞋':'左鞋'])),
    '24.0':'左手套','24.1':'左手套','102.4':'头巾',
    '102.1':'头巾','102.2':'头巾','102.5':'头巾','102.6':'头巾',
    '33.6':'手持','88.0':'项链',
    '89.0':'左手腕','89.1':'左手腕','89.2':'左手腕','89.3':'左手腕',
    '78.1': '上衣',
    '78.7': '外套',
    '78.0': '外套',
    '78.2': '护甲','78.14':'肩带','78.15':'肩带',
    '5.2': '背包', '5.3': '背包', '5.5': '背包',
    '5.0': '肩背', '5.1': '肩背', '5.4': '手持', '5.6': '手持',
    '3.0': '载具', '3.1': '载具', '3.2': '载具', '3.3': '载具', '3.4': '载具',
    '16.1': '手持',
    '19.3': '手持',
    '21.0': '手持',
    '29.0': '手持',
    ...Object.fromEntries(['34.0','34.1','8.8','8.9','8.12','8.13','8.18','8.19'].map(id=>[id,'照明'])),
    '102.0':'眼部','102.3':'眼部',

    '23.0': '手持',
    '23.1': '肩背',
    '100.2': '颈部',
    '100.4': '颈部',
};
export function packSize(s:World): [number,number] {
    return kinds[s.gear['背包']]?.capacity ?? [0,0];
}
export function fitsPack(s:World, a:Stack) {
    return !!s.gear['背包'] && accepts(equipped(s,'背包'),a);
}
export function emptyContainer(s:World,item:Stack) {
    if (!item.inside?.length || item.id.startsWith('8.') || item.inside.some(a=>/^(35|36)\./.test(a.id))) return false;
    const contents=item.inside.splice(0);
    leaveLoot(s,location(s),contents);
    return true;
}
export function swapHands(s:World) {
    if (!s.gear['手持'] && !s.gear['副手']) return false;
    if (s.gear['副手']&&!usableHand(s,'手持',s.gear['副手']) || s.gear['手持']&&!usableHand(s,'副手',s.gear['手持'])) return false;
    for (const map of [s.gear,s.loaded,s.condition,s.components,s.identifiedGear]) {
        [map['手持'],map['副手']]=[map['副手'],map['手持']];
        for (const slot of ['手持','副手']) if (map[slot]===undefined) delete map[slot];
    }
    syncEquipmentTimers(s);
    s.selectedMode=undefined;
    if (s.fight) {s.fight.choice=''; delete s.fight.shotId;}
    return true;
}
export function equip(s: World, a: Stack, secondary=false) {
    let slot = slotsByItem[a.id];
    if (secondary && slot==='手持') slot='副手';
    if (secondary && (slot==='左鞋'||slot==='右鞋')) slot=slot==='左鞋'?'右鞋':'左鞋';
    if (slot==='手持'||slot==='副手') {
        if (!usableHand(s,slot,a.id)) return false;
        const other=s.gear[slot==='手持'?'副手':'手持'];
        if (other && [other,a.id].some(id=>/^(28|60)\./.test(id))) return false;
    }
    if (secondary && slot==='上衣' && (!s.gear['上衣'] || s.gear['内衬'])) return false;
    if (slot==='上衣' && s.gear[slot] && !s.gear['内衬'] && secondary) slot='内衬';
    if (slot==='左手腕' && s.gear[slot] && !s.gear['右手腕']) slot='右手腕';
    if (slot==='左手套' && s.gear[slot] && !s.gear['右手套']) slot='右手套';
    if (!secondary && a.id==='50.6' && s.gear[slot] && !s.gear['右鞋']) slot='右鞋';
    const from = s.pack.includes(a) ? s.pack : ground(s);
    if (slot !== '背包' && a.inside?.length && !['手持','副手','眼部','头巾','照明','肩背','载具','下装','外套','护甲'].includes(slot)) return false;
    // Eye and head items share slot 17, body armor and coats share slot 11.
    const otherLayer=({眼部:'头巾',头巾:'眼部',护甲:'外套',外套:'护甲'} as Record<string,string>)[slot];
    if (otherLayer && s.gear[otherLayer] && kinds[s.gear[otherLayer]].depth===kinds[a.id].depth) return false;
    if (!slot || !from.includes(a)) return false;
    if (slot === '背包' && (s.gear[slot] || from === s.pack)) return false;
    const next = structuredClone(from);
    const index = from.indexOf(a);
    consumeUnits(next[index],1);
    if (next[index].n === 0) next.splice(index, 1);
    const old = s.gear[slot];
    if (old && kinds[old].locked) return false;
    if (old && from === s.pack && !fitsPack(s,equipped(s,slot))) return false;
    if (
        old &&
        !insert(next, old, 1, from === s.pack ? packSize(s) : false, undefined, undefined, { identified: s.identifiedGear[slot], condition: s.condition[slot], components: s.components[slot], inside: s.loaded[slot] })
    )
        return false;
    from.splice(0, from.length, ...next);
    if (a.components) s.components[slot] = a.components;
    else delete s.components[slot];
    if(slot !== '背包' && kinds[a.id].capacity) s.loaded[slot]=a.inside??[];
    else delete s.loaded[slot];
    s.gear[slot] = a.id;
    s.identifiedGear[slot] = !!a.identified;
    s.condition[slot] = a.condition ?? 1;
    syncEquipmentTimers(s);
    if (slot === '背包') s.pack = a.inside ?? [];
    if (slot === '载具') { s.running = false; s.reserve = Math.min(s.reserve,reserveLimit(s)); }
    return true;
}
export function unloadWeapon(s: World) {
    const ammo=s.loaded['手持'];
    if(!ammo?.length)return false;
    const floor=structuredClone(ground(s));
    for(const a of ammo) if(!insert(floor,a.id,a.n,false,undefined,undefined,a))return false;
    s.ground[location(s)]=floor;
    s.loaded['手持']=[];
    return true;
}
export function removeGear(s: World, slot: string, toPack: boolean, recipient?:Stack[]) {
    const id = s.gear[slot];
    if (!id || kinds[id].locked || (toPack && (slot === '背包' || !fitsPack(s,equipped(s,slot))))) return false;
    const contents = slot === '背包' ? s.pack : s.loaded[slot];
    if (
        !insert(recipient ?? (toPack ? s.pack : ground(s)), id, 1, toPack ? packSize(s) : false, undefined, undefined, {
            identified: s.identifiedGear[slot],
            condition: s.condition[slot],
            components: s.components[slot],
            inside: contents,
        })
    )
        return false;
    if (slot === '背包') s.pack = [];
    delete s.loaded[slot];
    delete s.components[slot];
    delete s.gear[slot];
    delete s.condition[slot];
    delete s.identifiedGear[slot];
    syncEquipmentTimers(s);
    return true;
}
function tileCode(s:World,x:number,y:number) { return s.plot.terrainOverrides?.[x+','+y] ?? map[y]?.[x]; }
export function terrainCode(s: World) { return tileCode(s,s.x,s.y); }
type SearchPool = { sites: string[]; updated?: number };
type SiteRoll = (initial: boolean) => string[];

// FlxHexTile.UpdateScavengeItems checks capacity before appending a whole batch.
export function refreshPool(
    pool: SearchPool,
    hour: number,
    visible: boolean,
    passable: boolean,
    coefficient: number,
    generate: SiteRoll,
    roll = Math.random,
) {
    if (!visible || !passable || pool.sites.length >= 5 || roll() > coefficient) return;
    if (pool.updated === undefined) {
        pool.sites.push(...generate(true));
    } else {
        const elapsed = hour - pool.updated;
        if (elapsed < 1) return;
        for (let remaining = Math.min(300, elapsed); remaining > 0 && pool.sites.length < 5; remaining--) {
            if (roll() <= coefficient) pool.sites.push(...generate(false));
        }
    }
    pool.updated = hour;
}

export function refreshTile(s: World, x: number, y: number, roll: () => number) {
    const key = x + ',' + y;
    const type = terrain[tileCode(s,x,y)];
    if (!type) return;
    const hour = s.turn + (s.combatSeconds ?? 0) / 3600;
    // A redraw, opening the panel or loading a save must not reroll a failed gate.
    const lastCheck = s.searchChecked[key];
    if (lastCheck === hour) return;
    const previous = s.searchLocations[key];
    const pool: SearchPool = {
        sites: (previous ?? []).filter((id) => searchSites.has(id)),
        updated: s.searchUpdated[key],
    };
    // A saved empty pool is exhausted, even if the old save lacks its timestamp.
    if (previous && pool.updated === undefined && lastCheck === undefined) pool.updated = hour;
    const generate = (initial: boolean) => {
        const table = initial ? type.nScavengeInitialID : type.nScavengeItemsIDPerHour;
        const batch = drawLoot(table, roll)
            .flatMap(([id, n]) => Array<string>(n).fill(id))
            .filter((id) => searchSites.has(id));
        if (initial && s.searched.length) {
            // Migrate records from saves predating per-tile pools, one occurrence at a time.
            for (const record of s.searched) {
                if (record === key) return [];
                if (!record.startsWith(key + '/')) continue;
                const i = batch.findIndex((id) => key + '/' + searchSites.get(id)!.key === record);
                if (i >= 0) batch.splice(i, 1);
            }
        }
        return batch;
    };
    if (pool.sites.length < 5) s.searchChecked[key] = hour;
    refreshPool(pool, hour, true, type.bPassable === '1', searchCoefficient({ x, y }), generate, roll);
    s.searchLocations[key] = pool.sites;
    if (pool.updated !== undefined) s.searchUpdated[key] = pool.updated;
}

export function refreshVisibleSearch(s: World, skills: string[], roll = Math.random) {
    for (const key of visibleTiles(s, skills)) {
        const [x, y] = key.split(',').map(Number);
        initializeTerrainGround(s, x, y, roll);
        refreshTile(s, x, y, roll);
    }
}

export function sites(s: World, roll = Math.random) {
    refreshTile(s, s.x, s.y, roll);
    return (s.searchLocations[location(s)] ?? []).map((id, index) => ({
        ...searchSites.get(id)!,
        id,
        index,
    }));
}
export function searchCoefficient(s: Pick<World,'x'|'y'>) {
    if (map[s.y][s.x] === 13) return 1;
    const dx = Math.abs(2 * (s.x - 57) + (s.y & 1));
    const dy = Math.abs(s.y - 192);
    const originalDistance = dx + Math.max(0, dy - dx) / 2;
    return Math.min(1, originalDistance / 20) ** 2;
}
export function openLockedSearch(s: World, skills: string[]) {
    if (s.site !== 'LockedGarage') return '';
    if (s.tools.some(id => searchProperties.get(id)?.has('52') && selectedSearchTool(s, id))) {
        return '';
    }
    if (s.tools.includes('41.0') && selectedSearchTool(s, '41.0')) {
        return '';
    }
    return '这个仓库上了锁，需要撬棍或合适的钥匙。';
}
function searchRow(s: World) {
    if (s.site === 'LockedGarage') {
        if (s.tools.some(id => searchProperties.get(id)?.has('52') && selectedSearchTool(s, id))) return searchEncounters.get('63');
        if (s.tools.includes('41.0') && selectedSearchTool(s, '41.0')) return searchEncounters.get('60');
    }
    return places.get(s.site);
}
export function searchToolApplies(s: World, item: string) {
    if (s.site === 'LockedGarage' && (item === '41.0' || searchProperties.get(item)?.has('52'))) return true;
    return (searchRow(s)?.aResponses ?? '').split(',').some(response => {
        const id = response.split('=')[0].split('x')[0];
        const rule = searchIngredients.get(id);
        const props = searchProperties.get(item) ?? new Set<string>();
        return id.includes('.') ? item === id : !!rule &&
            rule.strRequiredProps.split('&').filter(Boolean).every(p => props.has(p)) &&
            !rule.strForbidProps.split('&').filter(Boolean).some(p => props.has(p));
    });
}
type SearchTool = { item: Stack; slot?: string; list?: Stack[] };
function selectedSearchTool(s: World, id: string): SearchTool | undefined {
    const slot = Object.keys(s.gear).find(slot => s.gear[slot] === id);
    if (slot) return { item: { ...equipped(s, slot), condition: s.condition[slot] ?? 1 }, slot };
    for (const list of [s.pack, ground(s)]) {
        const item = list.find(item => item.id === id);
        if (item) return {item, list};
    }
}
function applicableSearchEffects(s: World, skills: string[]) {
    const selected = [...s.tools, ...skills];
    return (searchRow(s)?.aResponses ?? '').split(',').flatMap(response => {
        const [condition, target] = response.split('=');
        if (!condition || !target) return [];
        const [id, amount] = condition.split('x');
        if (Number(amount) !== 1) return [];
        const rule = searchIngredients.get(id);
        const [, , uses = '0', hours = '0', hexes = '0'] = target.split('x');
        const matched = selected.filter(item => {
            const props = searchProperties.get(item) ?? new Set<string>();
            const matches = id.includes('.') ? item === id : !!rule &&
                rule.strRequiredProps.split('&').filter(Boolean).every(p => props.has(p)) &&
                !rule.strForbidProps.split('&').filter(Boolean).some(p => props.has(p));
            if (!matches || skills.includes(item)) return matches;
            const tool = selectedSearchTool(s, item);
            return !!tool && searchChargeRequirements(item, +uses, +hours, +hexes)
                .every(charge => enough(tool.item, charge.id, charge.count));
        });
        const effect = searchEncounters.get(target.split('x')[0]);
        const conditions = [...(s.searchConditions ?? []), ...(skills.includes('91.13') ? [419] : [])];
        const preconditions = (effect?.aPreConditions ?? '').split(',').filter(Boolean).every(value => {
            const id = Number(value);
            return id < 0 ? !conditions.includes(-id) : conditions.includes(id);
        });
        return matched.length && effect?.nType === '1' && preconditions
            ? [{ effect, matched, uses: +uses, hours: +hours, hexes: +hexes }] : [];
    });
}
// Encounter.HandleScavengeResponse scales base chances before applying tools.
export function searchStats(s: World, skills: string[] = [], light = ambientLight(s),
                            minimum = minimumLight(s,skills),
                            proximity = searchCoefficient(s)) {
    const row = searchRow(s);
    const visibility = Math.min(1, light / minimum);
    // Match the original addition order before rounding the three HUD bars.
    let loot = Number(row?.fLootChance ?? 0.25) * visibility;
    let accident = Number(row?.fAccidentChance ?? 0) * (2 - visibility);
    let noise = Number(row?.fCreatureChance ?? 0) * (2 - visibility);
    for (const {effect} of applicableSearchEffects(s, skills)) {
        loot += Number(effect.fLootChance);
        accident += Number(effect.fAccidentChance);
        noise += Number(effect.fCreatureChance);
    }
    const percent = (value: number) => Math.min(100, Math.max(0, Math.round(value * 100)));
    return {
        description: row?.strDesc,
        loot: percent(loot * proximity),
        safe: percent(1 - accident),
        quiet: percent(1 - noise * proximity),
        lootChance: loot * proximity,
        accidentChance: accident,
        creatureChance: noise * proximity,
    };
}
type Drops = [string, number][];
export const treasureRules = new Map<string,Row>();

// TreasureGroup.GenerateTreasure rolls comma groups independently. Alternatives
// separated by | share one cumulative roll, including unsupported items.
export function* rollGroups(table: string, roll: () => number, reward: boolean): Generator<[string, number]> {
    for (const group of (treasureRules.get(table)?.aTreasures ?? '').split(',')) {
        const ticket = roll();
        let cumulative = 0;
        const alternatives = group.split('|');
        for (const rule of alternatives) {
            const [id, chance, amount] = rule.split('x');
            if (!amount) continue;
            cumulative += Number(chance) * (reward && alternatives.length === 1 ? 1.5 : 1);
            if (ticket >= cumulative) continue;
            const [low, high = low] = amount.split('-').map(Number);
            const n = low + Math.round(roll() * (high - low));
            if (n > 0) yield [id, n];
            break;
        }
    }
}
export function drawLoot(table: string, roll = Math.random, depth = 0, reward = false): Drops {
    const drops: Drops = [];
    if (depth > 12) return drops;
    for (const [id, n] of rollGroups(table, roll, reward)) {
        if (!id.includes('.')) {
            for (let i = 0; i < n; i++) drops.push(...drawLoot(id, roll, depth + 1, reward));
        } else if (kinds[id]) drops.push([id, n]);
    }
    return drops;
}
export function searchEffects(s: World, skills: string[]) {
    const loot: string[] = [], accidents: number[] = [], conditions: number[] = [];
    for (const {effect} of applicableSearchEffects(s, skills)) {
        loot.push(...effect.vLoot.split(',').filter(id => id !== '3' && id !== '0'));
        accidents.push(...effect.vAccidents.split(',').map(Number).filter(id => id > 1));
        conditions.push(...effect.aConditions.split(',').map(Number).filter(id => id > 1));
    }
    return {loot, accidents, conditions};
}
function useSearchTools(s: World, skills: string[]) {
    const used = new Map<string, { uses: number; hours: number; hexes: number }>();
    for (const response of applicableSearchEffects(s, skills))
        for (const id of response.matched)
            if (!skills.includes(id)) used.set(id, response);
    if (s.site === 'LockedGarage') {
        const id = s.tools.find(id => searchProperties.get(id)?.has('52')) ??
            s.tools.find(id => id === '41.0');
        if (id) used.set(id, {uses: 1, hours: 0, hexes: 0});
    }
    for (const [id, duration] of used) {
        const tool = selectedSearchTool(s, id);
        if (!tool) continue;
        for (const charge of searchChargeRequirements(id, duration.uses, duration.hours, duration.hexes))
            spendSearchCharge(tool.item, charge.id, charge.count);
        checkPower([tool.item]);
        if (tool.slot) s.gear[tool.slot] = tool.item.id;
        const loss = kinds[id].use * duration.uses + kinds[id].hour * duration.hours;
        if (tool.slot) {
            s.condition[tool.slot] = tool.item.condition ?? 1;
            if (loss) wear(s, tool.slot, loss);
        } else {
            tool.item.condition = (tool.item.condition ?? 1) - loss;
            if (tool.item.condition <= 0 && tool.list) tool.list.splice(tool.list.indexOf(tool.item), 1);
        }
    }
}

// Treasure 70 is a looter's random equipment; only supported kinds survive drawLoot.
bindFieldRules(s=>s.camps?.[key(s)] ? shelter(s).visibility : 0,
    s=>disabledLimb(s,'左臂') && disabledLimb(s,'右臂'));
setLooterPack((table='70') => generateFinds(table,Math.random,false,0,false));

export function siteTable(site: string) {
    return places.get(site)?.vLoot.split(',')[0];
}

export function searchResultText(s: World) {
    const warning = s.searchNoise ? '\n\n你的行动可能警醒了附近的生物！' : '';
    if (s.foundCamp || s.found.length) return '你发现了一些东西！' +
        (s.found.length > 1 ? '\n(查看物品菜单去看看它是什么)' : '') + (s.foundCamp ? '\n\n你找到了一个露营地！' : '') + warning;
    const event = s.searchEvent && searchText.get(s.searchEvent);
    return (event ? event + '\n\n' : '') + '这次什么也没找到。' + warning;
}

export function search(s: World, skills: string[] = [], roll = Math.random) {
    if (disabledLimb(s,'左臂') || disabledLimb(s,'右臂')) return '手臂失能，无法搜寻。';
    const selected=sites(s).find(a=>a.key===s.site && (s.siteIndex<0 || a.index===s.siteIndex));
    if(!selected)return '请选择地点。';
    const locked = openLockedSearch(s, skills);
    if (locked) return locked;
    if (s.ap <= 0) return '行动点不足，按空格结束回合。';
    const stats = searchStats(s, skills);
    const row = searchRow(s);
    const table = row?.vLoot.split(',')[0];
    const effects = searchEffects(s, skills);
    const coefficient = searchCoefficient(s);
    const now = Date.now();
    s.searchRewardClock ??= now;
    const guaranteed = coefficient > 0 && (now - s.searchRewardClock) * coefficient > 240000;
    const hazards = (row?.vAccidents ?? '1').split(',').map(Number);
    const accident = !guaranteed && hazards[0] !== 1 && roll() < stats.accidentChance;
    const drops: Stack[] = [];
    const campIds: number[] = [];
    const lootWon = !!table && !accident && (guaranteed || roll() < stats.lootChance);
    if (lootWon && table) {
        drops.push(...generateFinds(table, roll, guaranteed, 0, true, false, campIds));
        for (const bonus of effects.loot) drops.push(...generateFinds(bonus, roll, guaranteed, 0, true, false, campIds));
    }
    identifyFinds(drops, skills, s.searchConditions);
    const next = structuredClone(ground(s));
    for (const a of drops) if (!insert(next, a.id, a.n, false, undefined, undefined, a)) return '地面空间不足。';
    s.ground[location(s)] = next;
    s.foundCamp = !!campIds.length && discover(campOptions(s, roll), campIds, +terrain[terrainCode(s)].nCampItems, roll);
    useSearchTools(s, skills);
    const current = s.searchLocations[location(s)];
    current.splice(selected.index,1);
    s.siteIndex=-1;
    const record=location(s)+'/'+s.site;
    if(!s.searched.includes(record))s.searched.push(record);
    s.found = drops.map(a => [a.id, a.n]);
    s.foundDetails = drops;
    s.searchEvent = 0;
    s.searchConditions ??= [];
    for (const condition of effects.conditions)
        if (!s.searchConditions.includes(condition)) s.searchConditions.push(condition);
    if (guaranteed) s.searchRewardClock = now;
    else if (accident || !lootWon) s.searchRewardClock -= 30000;
    s.ap = Math.max(0, s.ap - 1);
    s.message = s.foundCamp ? '发现营地，按 R 查看。' : drops.length ? '搜寻完成，按 Q 查看地面物品。' : '没有找到可用物品。';
    if (accident) {
        const pool = hazards.concat(effects.accidents).filter(id => id > 1);
        const event = pool[Math.floor(roll()*pool.length)];
        const encounter = searchEncounters.get(String(event));
        s.searchEvent = event || 0;
        for (const condition of (encounter?.aConditions ?? '').split(',')) {
            const cut = condition === '67' ? 0.1 : condition === '69' ? 0.3 : 0;
            const blunt = condition === '68' ? 0.1 : condition === '75' ? 0.3 : 0;
            if (cut || blunt) injure(s, hitSite(cut, blunt, roll), cut, blunt);
            if (condition === '621' && !s.searchAllergy) {
                s.searchAllergy = 1;
                s.immunity = Math.max(0, s.immunity - 15/immuneScale(s));
            }
        }
        s.message += ' 搜寻时发生意外。';
    }
    s.searchNoise = roll() < stats.creatureChance;
    if (s.searchNoise) {
        const dogs = s.dogs.filter(d => distance(d, s) <= 4);
        const looters = s.roamers.filter(a => a.kind === 2 && distance(a, s) <= 4 && !a.timid);
        for (const dog of dogs) {
            dog.target = {x:s.x,y:s.y};
            dog.memory = Math.max(dog.memory, 4);
        }
        for (const looter of looters) looter.home = {x:s.x,y:s.y};
        const target = !dogs.length && !looters.length && nearby(s, false).find(
            (t) =>
                t.distance === 1 &&
                t.type.bPassable === '1' &&
                !(t.x === 20 && t.y === 164) &&
                !s.defeated.includes(t.x + ',' + t.y),
        );
        if (target) {
            s.alerted.push(target.x + ',' + target.y);
        }
        s.message += ' 你的行动可能警醒了附近的生物！';
    }
}

export function campOptions(s: World, roll = Math.random) {
    return visitCamp(s, terrain[terrainCode(s)].nDefaultCampID, roll);
}
// Return to cryo: encounter 237 -> 238 -> 244. The corridor awards table 157.
export function exploreLab(s: World) {
    if (location(s) !== '20,164' || !s.returnedToCryo || s.labDiscovered) return false;
    const tile = campOptions(s);
    const table = searchEncounters.get('238')?.nTreasureID;
    if (!table || tile.sites.length >= +terrain[terrainCode(s)].nCampItems) return false;
    const lab = drawCamps(table).find(c => c.id === 8);
    if (!lab) return false;
    tile.selected = tile.sites.push(lab) - 1;
    s.shelters[location(s)] = lab.id;
    s.labDiscovered = true;
    s.message = '你找到了一个露营地！' + campStats(lab).strDesc;
    return true;
}
export function shelter(s: World) {
    const tile = campOptions(s);
    return campStats(tile.sites[tile.selected],s);
}
// Condition 106 applies once after wounds tick. Rest (185) reduces both rates.
export function metabolism(s: World, hours: number, out: boolean, resting: boolean) {
    const rate = (out ? 0.5 : 1) - (resting ? 0.25 : 0) + (s.energy <= 50 && s.energy > 0 ? 0.25 : 0);
    const sweat = s.core >= 106 ? 1 : s.core >= 102 ? 0.5 : s.core >= 100 ? 0.25 : 0;
    const bleeding = s.wounds.some(w => !w.dressed && w.bleed > 0);
    const simulated = [out ? 18 : 0, resting ? 185 : 0, s.energy<=50 && s.energy>0 ? 7 : 0,
        thermalCondition(s.core), bleeding ? 106 : 0, s.diarrhea ? 65 : 0, s.vomiting ? 66 : 0,
        s.choleraLate ? 41 : 0, s.choleraSevere ? 42 : 0];
    s.food = Math.max(0, s.food - hours * Math.max(0,rate+trait(s,'fFoodConsumptionRate',[],simulated)) * 100 / limits.food);
    const dehydration = (s.diarrhea ? 1.5 : 0) + (s.vomiting ? 1.5 : 0)
        + (s.choleraLate ? 2.5 : 0) + (s.choleraSevere ? 5 : 0);
    s.water = Math.max(0, s.water - hours * Math.max(0,rate + trait(s,'fWaterConsumptionRate',[],simulated) + sweat + dehydration + (bleeding ? 0.5 : 0)) * 100 / limits.water);
}

// insert may partly merge before failing. Preserve each whole rejected stack at its original hex.
export function leaveLoot(s: World, tile: string, items: Stack[]) {
    let complete = true;
    for (const item of items) {
        const next = structuredClone(s.ground[tile] ?? []);
        if (insert(next,item.id,item.n,false,undefined,undefined,item)) s.ground[tile] = next;
        else {
            complete = false;
            s.plot.pendingByLocation ??= {};
            (s.plot.pendingByLocation[tile] ??= []).push(item);
        }
    }
    return complete;
}

export function remains(actor: Roamer): Stack[] {
    const items = [{id:actor.corpse ?? species[actor.kind].corpse,n:1}, ...(actor.pack ?? []), ...(actor.embedded ?? [])]
        .map(a => ({...a,x:0,y:0}));
    return actor.cargo ? [...items, actor.cargo] : items;
}

// Store indices into the real pack so equipment cannot be looted twice.
export function trackLocks(actor:Roamer) {
    const locked=(actor.locked??[]).map(i=>actor.pack?.[i]);
    return ()=>{
        if (!locked.length) return;
        const pack=actor.pack??[];
        actor.locked=pack.flatMap((item,i)=>locked.includes(item)?[i]:[]);
    };
}
export function chooseLoadout(actor:Roamer) {
    const pack=actor.pack??[];
    const slots:Record<string,number>={};
    const locked=new Set(actor.locked??[]);
    const alternate:Record<string,string>={左鞋:'右鞋',左手套:'右手套',左手腕:'右手腕',上衣:'内衬'};
    for (const [i,a] of pack.entries()) {
        if (locked.has(i)) continue;
        let slot=slotsByItem[a.id];
        if (slot && alternate[slot] && slots[slot]!==undefined) slot=alternate[slot];
        if (slot==='手持' && slots[slot]!==undefined) {
            const current=pack[slots[slot]];
            if (![current.id,a.id].some(id=>/^(28|60)\./.test(id))) {
                if (kinds[a.id].value>kinds[current.id].value) slots['副手']=slots[slot];
                else slot='副手';
            }
        }
        if (!slot || !a.n || (a.condition??1)<=0) continue;
        const old=pack[slots[slot]];
        if (!old || (a.condition??1)*kinds[a.id].value>(old.condition??1)*kinds[old.id].value) slots[slot]=i;
    }
    if (/^(28|60)\./.test(pack[slots['手持']]?.id)) delete slots['副手'];
    return actor.loadout=slots;
}
export function tendActor(actor:Roamer) {
    const pack=actor.pack??[];
    function take(id:string) {
        const item=pack.find((a,i)=>!actor.locked?.includes(i) && a.id===id && a.n>0);
        const restore=trackLocks(actor);
        if (!item) return false;
        consumeUnits(item,1);
        if (!item.n) pack.splice(pack.indexOf(item),1);
        restore();
        chooseLoadout(actor);
        return true;
    }
    for (const w of Object.values(actor.injuries??{})) {
        if ((w.infection??0)>0.15 && take('55.4')) {w.infection=0;return '服用抗生素';}
        if (w.cut>0 && !w.bandaged && take('4.2')) {w.bandaged=true;return '包扎';}
        if (w.fractured && !w.splinted && take('22.0')) {w.splinted=true;return '固定骨折';}
    }
    return '';
}
// Use the same material planner as the player, with an isolated inventory.
export function craftForActor(s:World,actor:Roamer,need:string) {
    if (!actor.pack?.length || !profile(actor.creature??actor.kind)?.human) return false;
    const reserved=actor.pack.filter((_,i)=>actor.locked?.includes(i));
    const local={...freshWorld(),x:actor.x,y:actor.y,turn:s.turn,cloud:s.cloud,ap:4,
        gear:{},pack:actor.pack.filter(a=>!reserved.includes(a)).map(a=>({...a,x:a.x??0,y:a.y??0})),fires:{...s.fires}};
    const choices=book.filter(r=>r.output===need && !r.hidden);
    for (const item of local.pack) {
        const undo=reverseRecipe(item);
        if (undo?.preview?.split(',').some(p=>p.startsWith(need+'x'))) choices.push(undo);
    }
    for (const recipe of choices) {
        const plan=planRecipe(local,recipe);
        if (!plan || craft(local,recipe,plan)) continue;
        actor.pack=[...reserved,...local.pack,...ground(local)];
        actor.locked=reserved.map((_,i)=>i);
        actor.activity=recipe.id?.startsWith('undo/')?'拆解':'制作';
        if (local.fires[key(actor)]) s.fires[key(actor)]=local.fires[key(actor)];
        else delete s.fires[key(actor)];
        chooseLoadout(actor);
        return true;
    }
    return false;
}
export function equipActor(actor:Roamer,floor:Stack[]) {
    const pack=actor.pack??=[];
    const slots=chooseLoadout(actor);
    for (const item of floor) {
        const slot=slotsByItem[item.id];
        if (!slot || slot==='载具' || item.inside?.length || item.n!==1) continue;
        const old=pack[slots[slot]];
        if (old && actor.locked?.includes(slots[slot])) continue;
        if (old && kinds[old.id].value*(old.condition??1)>=kinds[item.id].value*(item.condition??1)) continue;
        if (pack.reduce((n,a)=>n+mass(a as Stack),0)+mass(item)>100) continue;
        floor.splice(floor.indexOf(item),1);
        pack.push(item);
        chooseLoadout(actor);
        actor.activity='换装';
        break;
    }
}
function ageRoamers(s:World) {
    for(const actor of [...s.dogs,...s.roamers]) for(const item of actor.embedded??[]){
        const site=item.lodgedAt??'胸部';
        const rule=foreignBodyRule(item.id,slots.find(([,n])=>n===site)?.[0]??104);
        if(!rule || rule.interval<=0) continue;
        item.embeddedHours=(item.embeddedHours??0)+1;
        while(item.embeddedHours>=rule.interval){
            item.embeddedHours-=rule.interval;
            if(Math.random()>=rule.chance) continue;
            const w=(actor.injuries??={})[site]??={cut:0,blunt:0,infection:0};
            w.cut=Math.min(1,w.cut+rule.cut);
            w.infection=Math.min(1,(w.infection??0)+rule.infection);
            actor.hp=Math.max(0,(actor.hp??60)-100*rule.cut);
        }
    }
    for(const dog of [...s.dogs]){
        if(!s.fight && distance(dog,s)<=3) transmit(s,dog,distance(dog,s));
        progressDisease(s,dog);
        if(dog.hp<=0 && !s.fight){
            leaveLoot(s,key(dog),[{id:'16.1',n:1,x:0,y:0},...dog.embedded??[]]);
            s.dogs.splice(s.dogs.indexOf(dog),1);
        }
    }
    for (const actor of [...s.roamers]) {

        // Active opponents remain owned by the battle until its resolution.
        const pair=s.fight && [s.fight,...(s.fight.others ?? [])].find(f =>
            f.kind===actor.kind && (f.uid ? actor.uid===f.uid : f.home===key(actor.home)));
        if (pair) actor.hp=pair.hp;
        const config=profile(actor.creature??actor.kind);
        const human=config?.human;
        if (!actor.diseases) {
            actor.diseases={};
            if (config?.base.includes(620)) actor.diseases[620]=s.turn+24;
        }
        // Nearby peaceful contact uses the same transfer radii as combat.
        if (!s.fight && distance(actor,s)<=3) transmit(s,actor,distance(actor,s));
        progressDisease(s,actor);
        const sleeping=!!actor.sleepLeft || (human && (actor.awakeHours??0)>=17 && distance(actor,s)>1);
        if (human && !pair && actor.hp!==0) {
            actor.awakeHours=(actor.awakeHours??0)+1;
            const hour=sky(s).hour,nocturnal=actor.diseases[492]>s.turn || !!config.base.includes(492);
            const chance=nocturnal?(hour>5&&hour<21?0.5+(hour-5)/8:0):hour<6?0.75+hour/8:hour>22?0.5+(hour-22)/8:0;
            if(!actor.sleepLeft && actor.awakeHours>=12 && (actor.awakeHours>=24 || Math.random()<chance)) actor.returnToSleep=true;
            if(actor.returnToSleep && (key(actor)===key(actor.home)||actor.awakeHours>=30) && distance(actor,s)>1){
                actor.returnToSleep=false;
                actor.sleepLeft=Math.min(9,Math.ceil(actor.awakeHours/3));
                actor.activity=s.camps[key(actor)] || key(actor)===key(actor.home)?'营地休息':'露宿';
            }
            if (actor.sleepLeft) {
                actor.sleepLeft--;
                actor.awakeHours=0;
                if (actor.hp!==0 && (actor.hp??60)<60) actor.hp=(actor.hp??60)+1;
            } else {
                const floor=s.ground[key(actor)]??[];
                if (!actor.plotActor && distance(actor,s)>0) equipActor(actor,floor);
                if (actor.cargo && /^(98|101|55|4|22|13|39|32)\./.test(actor.cargo.id)) {
                    (actor.pack??=[]).push(actor.cargo);
                    delete actor.cargo;
                }
                const wounds=Object.values(actor.injuries??{});
                const need=wounds.some(w=>w.cut&&!w.bandaged)?'4.2':wounds.some(w=>w.fractured&&!w.splinted)?'22.0':'';
                if (need && !actor.pack?.some(a=>a.id===need)) craftForActor(s,actor,need);
                else if (!need && actor.pack?.length && s.turn%4===0) {
                    const slots=chooseLoadout(actor);
                    const goals=['手持','外套','背包','头巾'].filter(slot=>slots[slot]===undefined);
                    const ids=new Set(actor.pack.map(a=>a.id));
                    for (const recipe of book) {
                        if (recipe.hidden || !goals.includes(slotsByItem[recipe.output]) ||
                            !recipe.parts.some(p=>!p.tool) || !recipe.parts.every(p=>p.tool||p.ids.some(id=>ids.has(id)))) continue;
                        if (craftForActor(s,actor,recipe.output)) break;
                    }
                }
                const care=tendActor(actor);
                if (care) actor.activity=care;
            }
        }
        for (const wound of Object.values(actor.injuries??{})) {
            if (wound.cut>0 && !wound.bandaged) {
                wound.infection=Math.min(1,(wound.infection??0)+wound.cut*0.1);
                actor.hp=Math.max(0,(actor.hp??60)-Math.ceil(2*wound.cut));
            } else wound.infection=Math.max(0,(wound.infection??0)-0.02);
            if ((wound.infection??0)>0.3) actor.hp=Math.max(0,(actor.hp??60)-1);
            wound.cut=Math.max(0,wound.cut-(wound.bandaged?0.05:0.01));
            wound.blunt=Math.max(0,wound.blunt-(wound.splinted?0.08:0.03));
            if (!wound.blunt) wound.fractured=false;
        }
        if (human) {
            const tile=key(actor), pack=actor.pack??=[];
            const get=(id:string)=>pack.find((a,i)=>!actor.locked?.includes(i) && a.id===id && a.n && !a.inside?.length);
            const use=(id:string)=>{
                const item=get(id)!;
                const restore=trackLocks(actor);
                consumeUnits(item,1);
                if (!item.n) pack.splice(pack.indexOf(item),1);
                restore();
            };
            const hungry=(actor.foodDebt??0)>=23, thirsty=(actor.waterDebt??0)>=11;
            const worn=chooseLoadout(actor);
            const insulation=['外套','上衣','内衬','下装'].reduce((total,slot)=>{
                const piece=pack[worn[slot]];
                return total+(piece?(piece.condition??1)*(slot==='外套'?12:5):0);
            },0);
            const ambient=sky(s).air+insulation+(sleeping&&s.camps[tile]?10:0);
            const cold=ambient<45;
            if (!pair && !sleeping && !s.fires[tile] && (cold || hungry || thirsty) && get('39.0') && get('13.2') && get('13.0')) {
                use('13.2');use('13.0');
                s.fires[tile]=2.5;
                actor.activity='生火';
            }
            const target=ambient+(s.fires[tile]?25:0);
            const core=actor.core??98.6;
            actor.core=Math.max(88,Math.min(108,core+(target<45?-0.3:target>105?0.4:Math.max(-1,Math.min(1,98.6-core)))));
            if (actor.core<95 || actor.core>102) actor.hp=Math.max(0,(actor.hp??60)-1);
            if (!pair && !sleeping) {
                const recipe=cooking.find(r=>(thirsty && r.output==='98.1'||hungry && r.output.startsWith('101.')) &&
                    (!r.tool || s.fires[tile] && get(r.tool)) && r.ids.every(get));
                if (recipe) {
                    recipe.ids.forEach(use);
                    pack.push({id:recipe.output,n:1});
                }
            }
            if (sleeping || pair) {
                actor.foodDebt=(actor.foodDebt??0)+1;
                actor.waterDebt=(actor.waterDebt??0)+1;
            } else feedRoamer(actor,s.ground[tile]);
            chooseLoadout(actor);
        }
        else if (actor.kind===8) {
            const floor=s.ground[key(actor)]??[];
            // Deer forage in place and never equip or cook supplies.
            const forage=floor.filter(a=>['98.1','101.12'].includes(a.id));
            feedRoamer(actor,forage);
            if (forage.length || floor.some(a=>!a.n)) s.ground[key(actor)]=floor.filter(a=>a.n);
        } else if ([26,27,28].includes(actor.creature??0)) {
            const floor=s.ground[key(actor)]??[];
            actor.foodDebt=(actor.foodDebt??0)+1;
            actor.waterDebt=(actor.waterDebt??0)+1;
            const prey=floor.find(a=>!a.inside?.length && (actor.waterDebt!>=12 && a.id==='98.1' ||
                actor.foodDebt!>=24 && ['101.6','101.9','101.13','101.11'].includes(a.id)));
            if (prey) {
                if (prey.id==='98.1') actor.waterDebt-=12; else actor.foodDebt-=24;
                consumeUnits(prey,1);
                if (!prey.n) floor.splice(floor.indexOf(prey),1);
                actor.activity='觅食';
            }
        } else if (actor.hp!==0) continue;

        if (pair) {
            if ((actor.foodDebt??0)>=limits.food || (actor.waterDebt??0)>=limits.water) actor.hp=0;
            pair.hp=actor.hp??pair.hp;
            continue;
        }
        if (actor.hp!==0 && (actor.foodDebt??0)<limits.food && (actor.waterDebt??0)<limits.water) continue;
        if (actor.plotActor) {
            const index=s.plot.characters.findIndex(c=>c.creature===actor.creature && key(c)===key(actor.home));
            if (index>=0) s.plot.characters.splice(index,1);
        }
        leaveLoot(s,key(actor),remains(actor));
        s.roamers.splice(s.roamers.indexOf(actor),1);
        const home = key(actor.home);
        if (!s.roamers.some(a=>key(a.home)===home) && !s.defeated.includes(home)) s.defeated.push(home);
    }
}

export function tickOwned(s:World,effects:string[]=[]) {
    const powered=new Set<Stack>(), aged=new Set<Stack>();
    tickEquipment(s,powered);
    function visit(items:Stack[]) {
        tickDevices(items,powered);
        return decay(items,kinds,aged,scraps);
    }
    let spoiled=visit(s.pack)+visit(s.ground[location(s)]??[]);
    for (const items of [...Object.values(s.loaded),...Object.values(s.components)]) spoiled+=visit(items);
    for (const items of [...Object.values(s.ground),s.plot.pending,...Object.values(s.plot.pendingByLocation??{})]) visit(items??[]);
    for (const [pos,tile] of Object.entries(s.camps)) {
        for (const [index,site] of tile.sites.entries()) {
            const occupied=site.items.length>0;
            visit(site.items);
            if (occupied && !site.items.length && index===tile.selected) markCamp(s,pos,false);
        }
    }
    for (const shop of Object.values(s.shops??{})) visit(shop.items);
    for (const wound of s.wounds) {
        if (wound.embedded) visit(wound.embedded);
    }
    for (const a of [...s.roamers,...s.dogs]) {
        if (a.embedded) visit(a.embedded);
        if ('pack' in a && a.pack) {
            const restore=trackLocks(a);
            for(const i of new Set(Object.values(a.loadout??{}))){
                const item=a.pack[i];
                if(!item)continue;
                const rate=kinds[item.id]?.hour;
                if(rate)item.condition=(item.condition??1)-rate;
                degradeParts(item.components,'hour');
                ageFilter(item);
            }
            for(const item of [...a.pack])if((item.condition??1)<=0){
                a.pack.splice(a.pack.indexOf(item),1);
                leaveLoot(s,key(a),scraps({...item,x:0,y:0}));
            }
            visit(a.pack as Stack[]);
            restore();
            chooseLoadout(a);
        }
        if ('cargo' in a && a.cargo) {
            const items=[a.cargo];
            visit(items);
            if (!items.length) delete a.cargo;
        }
    }
    for (const [slot, id] of Object.entries(s.gear)) {
        degradeParts(s.components[slot],'hour');
        const broken = wear(s, slot, kinds[id].hour+kinds[id].decay);
        if (broken) effects.push(broken);
    }
    return spoiled;
}

// Movement and a completed hour of combat tick these shared world clocks once.
export function hourlyEquipmentAndWeather(s:World, effects:string[], updateWeather: (world: World) => void = weatherTick) {
    if(sky(s).hour===0) restock(s);
    const previous = sky(s).weather;
    updateWeather(s);
    if (sky(s).weather !== previous) effects.push('转' + sky(s).weather);
    const spoiled=tickOwned(s,effects);
    if (s.searchAllergy && --s.searchAllergy <= 0) s.immunity = Math.min(100, s.immunity + 15/immuneScale(s));
    ageRoamers(s);
    if (spoiled) effects.push('食物变质 ×' + spoiled);
}

export type Activity = 'wait' | 'rest' | 'sleep';
export function advance(s: World, activity: Activity, skills: string[] = [], sleepHour = 1, updateWeather?: (world: World) => void) {
    syncEquipmentTimers(s);
    const camp = shelter(s);
    const sleeping = activity === 'sleep' || !s.energy,
        resting = !sleeping && activity === 'rest';
    const before = s.health;
    const healingRates = healing(s, skills, resting, sleeping);
    const out = unconscious(s);
    s.reserve = Math.min(reserveLimit(s,burden(s)), s.reserve + Math.max(0, s.ap));
    s.turn++;
    const effects: string[] = [];
    const quality = sleepQuality(s, camp.fSleepQuality);
    hourlyEquipmentAndWeather(s,effects,updateWeather);
    illness(s, effects);
    recover(s, healingRates.rate + Number(camp.m_fHealPerHourMod), effects, healingRates.blood, 1, Math.random, true, healingRates.immune);
    metabolism(s, 1, out || sleeping, resting && !out);
    fatigueTick(s,1,sleeping ? sleepHour : 0,quality);
    exposure(s, Number(camp.WetTempAdjustMod), location(s), effects, camp.thermal, resting || sleeping || out);
    expirePlotConditions(s);
    if (s.health<=0 && s.plot.flags[118]) effects.push('被扼杀者兜帽杀死');
    const impaired = painStage(pain(s)) + Number(s.blood < 33) + legPenalty(s);
    if (out && !unconscious(s)) effects.push('恢复意识');
    if (legPenalty(s) || disabledLimb(s,'左腿') || disabledLimb(s,'右腿')) s.reserve = 0;
    if (!s.food) {
        s.health = 0;
        effects.push('饥饿');
    }
    if (!s.water) {
        s.health = 0;
        effects.push('脱水');
    }
    if (!s.energy) {
        s.knockedOut = true;
        effects.push('精疲力竭');
    }
    if (s.health && s.health === before) {
        if (resting || sleeping)
            s.health += (resting ? 6 : 3) + Math.round(Number(camp.m_fHealPerHourMod) * 100);
    }
    s.health = Math.min(100, Math.max(0, s.health));
    const load = burden(s);
    s.ap = s.health && !unconscious(s) ? Math.max(0, 4 + trait(s,'fMovesPerTurnModifier') - deprivation(s) - Number(impaired) - [0, 1, 3, 4][load] - (s.core < 82.1 || s.core >= 106 ? 2 : s.core < 90.1 ? 1 : 0)) : 0;
    s.movesPerTurn = s.ap;
    if (s.health !== before) effects.push('健康 ' + (s.health > before ? '+' : '') + (s.health - before));
    s.message = [sleeping ? '睡眠一小时' : resting ? '休息一小时' : '新回合开始', ...effects].join(' · ');
}

// Recipes 1, 2, 33. A small fire burns out within one hourly turn.
export function tendFire(s: World, small = false) {
    const key = location(s);
    const fuel = s.fires[key] ?? 0;
    if (fuel >= 0.1) return '中型营火无法继续添柴。';
    if (!fuel && !quantity(s, '39.0')) return '需要火源，可在冷冻机构或车库寻找打火机。';
    const cost = fuel ? 0.15 : small ? 0.1 : 0.25;
    if (s.ap < cost) return '行动点不足。';
    const needs = fuel ? ['13.0'] : small ? ['13.2'] : ['13.2', '13.0'];
    if (needs.some(id => !quantity(s, id))) return '材料不足，可去树林搜寻。';
    const stacks = [...ground(s), ...s.pack];
    for (const id of needs) stacks.find(a => a.id === id && a.n > 0)!.n--;
    s.ground[key] = ground(s).filter(a => a.n);
    s.pack = s.pack.filter(a => a.n);
    s.ap = Math.round((s.ap - cost) * 100) / 100;
    s.fires[key] = !fuel && small ? 1 / 12 : 2.5;
    s.message = fuel ? '营火已添柴。' : '你生起了营火。';
}

export function cook(s: World, recipe: typeof cooking[number]) {
    if (recipe.tool && !s.fires[location(s)]) return '请先在这里生火。';
    if (recipe.tool && !quantity(s, recipe.tool)) return '缺少工具：' + kinds[recipe.tool].name;
    const parts = recipe.ids.map(id => ({ count: 1, ids: [id] }));
    return craft(s, { ...recipe, parts }, recipe.ids.map(id => [id]));
}

export function butcher(s: World, trapping: boolean) {
    if (s.ap < 1) return '行动点不足。';
    if (!quantity(s, '21.0') && s.gear['手持'] !== '21.0') return '需要玻璃小刀。';
    const floor = structuredClone(ground(s));
    const index = floor.findIndex(a => a.id === '16.1' || a.id === '16.2');
    if (index < 0) return '请把狗人尸体或人形尸体放在地上。';
    const dog = floor[index].id === '16.1';
    floor.splice(index, 1);
    // Recipes 61 and 70: dogman meat and pelt (treasure 400) or human meat (treasure 470).
    if (dog) {
        if (!insert(floor, '101.9', 8, false) || !insert(floor, '101.6', 7, false) ||
            (trapping && !insert(floor, '78.0', 1, false))) return '地面空间不足。';
    } else if (!insert(floor, '101.24', 8, false) || !insert(floor, '101.19', 7, false)) return '地面空间不足。';
    s.ground[location(s)] = floor;
    s.ap--;
    s.message = dog
        ? '分割完成，获得 8 份肉条、7 份肉块' + (trapping ? '和狗人毛皮大衣。' : '。')
        : '分割完成，获得 8 份人肉条、7 份人肉块。';
}
