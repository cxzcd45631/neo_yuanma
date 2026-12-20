import { infect,exchangeDisease, openingRange, applyCondition,clearCombatConditions,expirePlotConditions,transmit,dropEquipment, has, armorAt, armorLayer } from './places';
import { exposure } from './climate';
import { leadership, coordinate, distance, friendly, moveRows, actions, profile, opinion, react } from './actors.ts';
import { trait, effort, exertion } from './traits';
import { fatigueTick } from './needs';
import { illness } from './provisions';
import {generateFinds, accepts, capacity, enough, equipped, spend, minimumLight, lighting} from './devices';
import { disabledLimb, usableHand, slots, healing, recover, injure, hitSite, fracture, pain, painMorale, unconscious } from './medicine';
import { type Stack, mass,searchProperties,tendActor, chooseLoadout, consumeUnits, slotsByItem, kinds, leaveLoot, remains, battleRange, trackLocks, passable, burden, removeGear, hourlyEquipmentAndWeather, metabolism, tileLight, useGear, wear, ground, insert, location, attackModes, itemAttackModes, type World } from './exploration';
import { summon, ring, escapeTile, key, species, type Dog, type Roamer } from './tracking';
export type Fight = {
    enemyCover?:boolean;coverLevel?:number;terrainRisk?:number;
    allies?:string[];
    offer?:'talk'|'peace'|'surrender';
    shotId?: number;
    down?:boolean;
    hidden?:boolean;
    blinded?:boolean;
    obstacles?:number;
    others?: Fight[];
    prone?: boolean;
    yielding?: boolean;
    origin: [number, number];
    home?: string;
    uid?: string;
    recovering?: boolean;
    foeRecovering?: boolean;
    kind?: number;
    ambush?: boolean;
    choseRange?:boolean;
    hp: number;
    range: number;
    round: number;
    visible: boolean;
    cover: boolean;
    opening: boolean;
    choice: string;
    last: string;
    morale?: number;
    stunned?: boolean;
    name?: string;
    image?: string;
    corpse?: string;
};
export function ambushRange(s:World,roll=Math.random) {
    return openingRange(s,has(s,741)?1:has(s,740)?0.1:0,roll);
}
export function encounter(origin: [number, number], kind = 1): Fight {
    return {
        origin,
        kind,
        hp: 60,
        range: 3,
        round: 1,
        visible: false,
        cover: false,
        opening: false,
        choice: '',
        last: '',
    };
}
export function loadedShots(s: World,slot='手持') {
    if (!usableHand(s,slot)) return [];
    const held = equipped(s,slot);
    const ids = new Set<number>();
    for (const id of itemAttackModes.get(held.id) ?? []) {
        const mode = attackModes.get(id);
        if (mode?.type !== 1 || !mode.ammo.length) continue;
        if (mode.ammo.every(p => p.id===held.id ? p.count===1 : enough(held,p.id,p.count))) ids.add(id);
    }
    // Legacy sling saves keep loose stones in the pack.
    if (held.id==='29.0' && s.pack.some(a=>a.id==='86.8')) ids.add(34);
    return [...ids];
}
function shotChoice(s:World){
    const options=attackOptions(s).filter(o=>attackModes.get(o.id)?.type===1);
    const manual=s.selectedMode;
    return options.find(o=>o.id===manual?.id && o.slot===manual.slot)
        ??options.find(o=>o.id===s.fight?.shotId)??options[0];
}
export function rangedMode(s:World){
    const choice=shotChoice(s);
    return choice && attackModes.get(choice.id);
}
// Manual selection keeps the source hand, even when two weapons have the same mode.
export function attackOptions(s:World) {
    const options=[{id:1,slot:''}];
    for (const slot of ['手持','副手']) {
        if (!usableHand(s,slot)) continue;
        for (const id of new Set(itemAttackModes.get(s.gear[slot])??[])) {
            const mode=attackModes.get(id);
            if (mode?.type===0 && !mode.ammo.length) options.push({id,slot});
        }
    }
    if (s.gear['头巾']==='102.1') options.push({id:16,slot:'头巾'});
    for(const slot of ['手持','副手'])for(const id of loadedShots(s,slot))options.push({id,slot});
    return options;
}
function selected(s:World) {
    const choice=s.selectedMode;
    return choice && attackOptions(s).find(o=>o.id===choice.id && o.slot===choice.slot);
}
function chooseMode(s:World,option:{id:number;slot:string}) {
    s.selectedMode=option;
    const f=s.fight;
    if (!f) return;
    if (attackModes.get(option.id)?.type===1) f.shotId=option.id;
    f.choice='';
    applyCondition(s,157);
}
export function cycleAttack(s:World,step:1|-1) {
    const options=attackOptions(s);
    if (options.length<2) return false;
    const choice=selected(s),mode=activeMode(s);
    const index=options.findIndex(o=>choice?o.id===choice.id && o.slot===choice.slot:attackModes.get(o.id)===mode);
    chooseMode(s,options[(index+step+options.length)%options.length]);
    return true;
}
export function cycleShot(s:World) {
    const options=attackOptions(s).filter(o=>attackModes.get(o.id)?.type===1);
    if(!s.fight || options.length<2)return false;
    const current=shotChoice(s);
    const index=options.findIndex(o=>o.slot===current?.slot && o.id===current.id);
    chooseMode(s,options[(index+1)%options.length]);
    return true;
}
export function handWeapon(s:World,slot:string) {
    if (!usableHand(s,slot)) return;
    for (const id of itemAttackModes.get(s.gear[slot])??[]) {
        const mode=attackModes.get(id);
        if (mode?.type===0 && !mode.ammo.length) return mode;
    }
}
export function meleeMode(s: World) {
    const choice=selected(s);
    if (choice && attackModes.get(choice.id)?.type===0) return attackModes.get(choice.id)!;
    return handWeapon(s,'手持')??handWeapon(s,'副手')??attackModes.get(1)!;
}
export function activeMode(s: World) {
    const choice=selected(s);
    if (choice) return attackModes.get(choice.id)!;
    if(!s.fight){
        let best=attackModes.get(1)!;
        for(const option of attackOptions(s)){
            const mode=attackModes.get(option.id)!;
            if(mode.cut+mode.blunt<=best.cut+best.blunt)continue;
            best=mode;
            if(mode.ammo[0]?.id===s.gear[option.slot] && mode.ammo.length)break;
        }
        return best;
    }
    if (s.fight && s.fight.range>=1 && !['33','47'].includes(s.fight.choice))
        return rangedMode(s) ?? meleeMode(s);
    return meleeMode(s);
}
// CombatPair.EffectiveRange, InRange and CheckAttack, attack mode 34.
export function slingShot(range: number, trained: boolean, light: number, wet: boolean,
                          defense = 0, cover = 0, reach = 25) {
    const effective = range * (trained ? 1 : 2);
    const fraction = effective / (reach + 1);
    const accuracy = (1 - defense + (light - (wet ? 0.15 : 0)) * fraction)
        * (1 - fraction) * (1 - cover);
    return { allowed: effective <= reach, chance: Math.max(0.05, Math.min(1, accuracy)) };
}

// AttackMode.GetWoundLevel: independent RAND_MID samples for cuts and blunt trauma.
const strikes = {
    拳头: [1,0,0.6], 爪子: [1,1,0.2], 撬棍: [2,0,1.1], 玻璃小刀: [1,0.4,0], 脚踢: [1,0,0.7],
};
export function woundLevel(cut: number, blunt: number, multiplier: number, roll = Math.random) {
    const middle = () => (1 + (2 * roll() - 1) ** 3) / 2;
    return {cut: middle()*cut*multiplier, blunt: middle()*blunt*multiplier};
}
// GUIInventoryWound.Damage resolves penetration before the defender multiplier.
export function protectedHit(s:World,site:ReturnType<typeof hitSite>,cut:number,blunt:number,penetration=0,mult=1) {
    const slot = slots.find(row=>row[1]===site)?.[0] ?? 104;
    const armor = armorAt(s,slot);
    const ratio = armor.cut >= 1 ? penetration / armor.cut : 0;
    if (armor.cut >= 1) {
        blunt += cut * (ratio <= 1 ? ratio : 1/ratio);
        cut = ratio <= 1 ? 0 : cut * (1 - 1/ratio);
    }
    const absorbed = Math.min(blunt, Math.max(0,armor.blunt));
    const messages:string[]=[];
    let remaining=absorbed;
    for (const layer of ['护甲','外套','上衣','内衬','头巾','下装','左手套','右手套','左鞋','右鞋']) {
        const id=s.gear[layer];
        if (!id) continue;
        const part=armorLayer(id,layer,slot);
        const stopped=Math.min(remaining,Math.max(0,part.blunt));
        remaining-=stopped;
        const loss=stopped+(armor.cut>0 ? ratio*part.cut/armor.cut : 0);
        if (loss>0) messages.push(wear(s,layer,kinds[id].hour*30*loss));
    }
    const broken=messages.filter(Boolean).join(' · ');
    return {cut:cut*mult,blunt:(blunt-absorbed)*mult,broken};
}
export function strike(name: keyof typeof strikes, multiplier: number, roll = Math.random) {
    const [reach,cut,blunt] = strikes[name];
    return {reach, ...woundLevel(cut, blunt, multiplier, roll)};
}
export type FoeAttack = { penetration?: number; name: string; range: number; cut: number; blunt: number; morale: number };
// EquipBestWeapon: carried melee attack modes win by cut + blunt. Ranged modes
// (sling, throws) need their charge profile and never beat the fist here.
export function foeAttack(kind: number, pack?: { id: string; n: number }[]): FoeAttack {
    if (kind===8 && profile(8)?.attack) return profile(8)!.attack!;
    if (kind !== 2) return { penetration: attackModes.get(7)?.penetration, name: species[1].attack, range: 1, cut: 1, blunt: 0.2, morale: weaponMorale.爪子 };
    let best: FoeAttack = { name: '拳头', range: 1, cut: 0, blunt: 0.6, morale: weaponMorale.拳头 };
    for (const item of pack ?? []) for (const id of itemAttackModes.get(item.id) ?? []) {
        const mode = attackModes.get(id);
        if (!mode || mode.type !== 0) continue;
        if (mode.cut + mode.blunt > best.cut + best.blunt)
            best = { penetration: mode.penetration, name: mode.name, range: mode.range, cut: mode.cut, blunt: mode.blunt, morale: mode.morale };
    }
    return best;
}
// Keep references to the owning lists so firing can empty nested magazines.
function inventories(pack:NonNullable<Roamer['pack']>) {
    const lists=[pack];
    for (const list of lists) for (const item of list) if (item.inside?.length) lists.push(item.inside);
    return lists;
}
export function npcShot(actor:Roamer | undefined,range:number) {
    if (!actor || range<=1) return;
    const pack=inventories(actor.pack??[]).flat();
    const usable=(mode:NonNullable<ReturnType<typeof profile>>['attackModes'][number])=>
        mode.type===1 && slingShot(range,false,0,false,0,0,mode.range).allowed &&
        (!mode.ammo.length || mode.ammo.every(cost=>cost.count>0 && pack.reduce((n,a)=>n+(a.id===cost.id?a.n:0),0)>=cost.count));
    // Innate attacks do not require a weapon item. Ordinary guns still require
    // their configured ammunition; drones and similar creatures use mode 59 here.
    for (const mode of profile(actor.creature??actor.kind)?.attackModes??[]) if (usable(mode)) return mode;
    for (const item of pack) for (const id of itemAttackModes.get(item.id) ?? []) {
        const mode=attackModes.get(id);
        if (mode && usable(mode)) return mode;
    }
}

function removeActor(s:World,a:Roamer) {
    if (a.plotActor) {
        const i=s.plot.characters.findIndex(p=>key(p)===key(a.home) && p.creature===a.creature);
        if (i>=0) s.plot.characters.splice(i,1);
    }
    s.roamers=s.roamers.filter(other=>other!==a);
    if (!s.roamers.some(other=>key(other.home)===key(a.home))) s.defeated.push(key(a.home));
}

// Preserve each stack separately, including crafted parts and remaining durability.
function takeProjectiles(pack: {id:string; n:number}[], id:string, count:number) {
    const taken: Stack[] = [];
    for (const item of [...pack]) {
        if (item.id !== id) continue;
        const n = Math.min(count,item.n);
        const copy:Stack = {x:0,y:0,...item,n};
        if (copy.notes) copy.notes = copy.notes.slice(0,n);
        copy.durability=copy.durability?.slice(0,n);
        taken.push(copy);
        consumeUnits(item,n);
        if (!item.n) pack.splice(pack.indexOf(item),1);
        count -= n;
        if (!count) break;
    }
    return taken;
}

function wearWeapon(actor:Roamer,name:string) {
    for (const list of inventories(actor.pack??[])) {
        const a=list.find(item=>kinds[item.id]?.use && itemAttackModes.get(item.id)?.some(id=>attackModes.get(id)?.name===name));
        if (!a) continue;
        const left=(a.condition??1)-kinds[a.id].use;
        if (left>1e-8) {
            a.condition=left;
            if (a.durability) a.durability[0]=left;
        } else {
            consumeUnits(a,1);
            const restore=trackLocks(actor);
            if (!a.n) list.splice(list.indexOf(a),1,...a.inside??[]);
            restore();
        }
        chooseLoadout(actor);
        return;
    }
}
function expendAmmo(actor: Roamer, mode: NonNullable<ReturnType<typeof npcShot>>) {
    const restore=trackLocks(actor);
    const used:Stack[]=[];
    for (const cost of mode.ammo) {
        let need=cost.count;
        for (const list of inventories(actor.pack??[]).reverse()) {
            const batch=takeProjectiles(list,cost.id,need);
            used.push(...batch);
            need-=batch.reduce((n,a)=>n+a.n,0);
            if (!need) break;
        }
    }
    restore();
    chooseLoadout(actor);
    return mode.transfer ? used : [];
}

export function extractProjectile(s:World, wound:World['wounds'][number]) {
    if (!s.wounds.includes(wound)) return;
    const item=wound.embedded?.shift();
    if (!item) return;
    // Removing an embedded projectile reverses the slot condition (-415).
    const amount=['10.6','10.4','31.2'].includes(item.id)?0.2:0.1;
    wound.cut=Math.min(1,wound.cut+amount);
    wound.bleed=Math.max(wound.bleed,amount);
    wound.dressed=false;
    if (wound.dressing) {
        leaveLoot(s,location(s),[wound.dressing]);
        delete wound.dressing;
    }
    s.message=wound.site+'取出异物，伤口重新出血';
    delete item.lodgedAt;
    delete item.embeddedHours;
    leaveLoot(s,location(s),[item]);
    if (!wound.embedded?.length && !wound.cut && !wound.blunt) s.wounds.splice(s.wounds.indexOf(wound),1);
}

// CombatPair.Discharge / ScatterMissile. Only cutting projectiles lodge in a living target.
function settleShot(s:World, items:Stack[], origin:{x:number;y:number}, landed:boolean,
                    target:{embedded?:Stack[]} | undefined, roll:()=>number) {
    for (let item of items) {
        delete item.durability;
        item.condition=(item.condition ?? 1)-kinds[item.id].use;
        if (item.condition<=0) {
            // GetDegradedItems(1) returns treasure, contents, then intact parts.
            const replacement = generateFinds(kinds[item.id].onBreak ?? '3',roll,false,0,false)[0]
                ?? item.inside?.[0] ?? item.components?.find(a=>(a.condition ?? 1)>0);
            if (!replacement) continue;
            item = replacement;
        }
        if (target && landed) {
            // GUIInventoryWound has a single socket per body site.
            item.embeddedHours=0;
            if ('site' in target && target.embedded?.length) {
                for (const previous of target.embedded) {
                    delete previous.lodgedAt;
                    delete previous.embeddedHours;
                }
                leaveLoot(s,key(origin),target.embedded.splice(0));
            }
            if (item.lodgedAt && target.embedded) {
                const old=target.embedded.findIndex(other=>other.lodgedAt===item.lodgedAt);
                if (old>=0) {
                    const [displaced]=target.embedded.splice(old,1);
                    delete displaced.lodgedAt;
                    delete displaced.embeddedHours;
                    leaveLoot(s,key(origin),[displaced]);
                }
            }
            (target.embedded ??= []).push(item);
            continue;
        }
        const nearby=landed ? [] : ring(origin,1);
        delete item.lodgedAt;
        leaveLoot(s,nearby.length ? key(nearby[Math.floor(roll()*nearby.length)]) : key(origin),[item]);
    }
}

// Equipment is selected from the actual pack, never copied into a second loot list.
export function actorHit(actor:Dog|Roamer,cut:number,blunt:number,penetration:number,roll:()=>number) {
    const site=hitSite(cut,blunt,roll);
    const slot=slots.find(row=>row[1]===site)?.[0]??104;
    if ('kind' in actor && actor.pack) {
        for (const layer of ['护甲','外套','上衣','内衬','头巾','下装','左鞋','右鞋']) {
            const item=actor.pack[chooseLoadout(actor)[layer]];
            if (!item) continue;
            const armor=armorLayer(item.id,layer,slot);
            if (!armor.cut && !armor.blunt) continue;
            const ratio=armor.cut>=1 ? penetration/armor.cut : 0;
            if (armor.cut>=1) {
                blunt+=cut*(ratio<=1?ratio:1/ratio);
                cut=ratio<=1?0:cut*(1-1/ratio);
            }
            const stopped=Math.min(blunt,Math.max(0,armor.blunt));
            blunt-=stopped;
            item.condition=(item.condition??1)-kinds[item.id].hour*30*(ratio+stopped);
            if (item.condition<=0 && !item.inside?.length) {
                const restore=trackLocks(actor);
                actor.pack.splice(actor.pack.indexOf(item),1);
                restore();
                chooseLoadout(actor);
            }
        }
    }
    if (cut+blunt>0) {
        const wound=((actor.injuries??={})[site]??={cut:0,blunt:0});
        wound.cut=Math.min(1,wound.cut+cut);
        wound.blunt=Math.min(1,wound.blunt+blunt);
        if (cut>0) wound.bandaged=false;
        if (wound.blunt>=0.5 && /臂|腿/.test(site)) wound.fractured=true;
    }
    return {site,cut,blunt};
}

// One exchange per actor and map turn; even missed shots use ammunition.
export function lootUnconscious(s:World,a:Roamer){
    const taken:Stack[]=[];
    const eligible=(id:string)=>!kinds[id].locked&&!searchProperties.get(id)?.has('77')&&kinds[id].value>0;
    for(const list of [s.pack,...Object.values(s.loaded)]){
        const index=list.findIndex(item=>eligible(item.id));
        if(index>=0){taken.push(...list.splice(index,1));break;}
    }
    if(!taken.length)for(const [slot,id] of Object.entries(s.gear)){
        if(eligible(id)&&removeGear(s,slot,false,taken))break;
    }
    if(!taken.length)return false;
    const weight=[...a.pack??[],...taken].reduce((n,item)=>n+mass(item as Stack),0);
    if(weight>100){leaveLoot(s,location(s),taken);a.avoid=location(s);a.avoidTurns=3;}
    else {(a.pack??=[]).push(...taken);chooseLoadout(a);}
    a.activity='搜身';return true;
}
export function skirmish(s: World, a: Roamer, b: Roamer, roll = Math.random) {
    if (a.sleepLeft || a.hp===0 || b.hp===0) return;
    const left=[s.fight,...s.fight?.others??[]].find(f=>f&&opponent(s,f)===a);
    const right=[s.fight,...s.fight?.others??[]].find(f=>f&&opponent(s,f)===b);
    const range=left&&right?Math.abs(left.range-right.range):distance(a,b);
    if(range<=1 && b.sleepLeft && profile(a.creature??a.kind)?.human && b.pack?.length){
        const locked=new Set(b.locked),worn=new Set(Object.values(b.loadout??{}));
        const index=b.pack.map((item,i)=>({item,i})).filter(({item,i})=>!locked.has(i)&&kinds[item.id]?.value>0)
            .sort((x,y)=>Number(worn.has(x.i))-Number(worn.has(y.i))||kinds[y.item.id].value-kinds[x.item.id].value)[0]?.i;
        if(index!==undefined){
            const restore=trackLocks(b);
            const [item]=b.pack.splice(index,1);
            if([...(a.pack??[]),item].reduce((v,it)=>v+kinds[it.id].weight*it.n,0)<=100)(a.pack??=[]).push(item);
            else leaveLoot(s,key(b),[{...item,x:0,y:0}]);
            restore();chooseLoadout(a);chooseLoadout(b);a.activity='搜身';return;
        }
    }
    const shot = a.blinded?undefined:npcShot(a,range);
    if (range > 1 && !shot) return;
    exchangeDisease(s,a,b,range,roll);
    if (b.sleepLeft && roll()<(b.awareness??0.1)*Number(moveRows.get(shot?'41':'33')?.fDetect??1)) b.sleepLeft=0;
    const fired = shot ? expendAmmo(a,shot) : [];
    const attack = shot ?? a.attack ?? foeAttack(2, a.pack);
    npcEffects(s,a,attack,roll);
    wearWeapon(a,attack.name);
    if (shot) {
        a.activity = '射击';
        if (roll() > slingShot(range, false, 0, s.cloud === 2, 0, 0, shot.range).chance) return settleShot(s,fired,a,false,undefined,roll);
    }
    const raw = woundLevel(attack.cut, attack.blunt, (shot ? 1 : 0.5) * (a.weak ? 0.5 : 1), roll);
    const damage=actorHit(b,raw.cut,raw.blunt,attack.penetration??0,roll);
    for (const a of fired) a.lodgedAt=damage.site;
    b.hp = Math.max(0, (b.hp ?? 60) - Math.round(100 * (damage.cut + damage.blunt)));
    settleShot(s,fired,b,true,damage.cut>0 && b.hp ? b : undefined,roll);
    a.activity = '交战';
    if (b.hp) return;
    leaveLoot(s,key(b),remains(b));
    removeActor(s, b);
}

export function opponent(s: World, f: Fight): Dog | Roamer | undefined {
    return (f.kind ?? 1) !== 1
        ? s.roamers?.find(a => a.kind === f.kind && (f.uid ? a.uid === f.uid : key(a.home) === f.home))
        : s.dogs.find(d => d.home === f.home);
}

export function meleeChance(defense: number, light: number) {
    return Math.min(1, Math.max(0.05, 1 - defense + light * 0.25));
}

export const defense = { '43': 0.5, '44': 0.75 };
export const tactics = {
    '102': {priority:0.6, fatigue:1},
    '28': {priority:0.4, fatigue:1}, '30': {priority:0.6, fatigue:3},
    '43': {priority:0.6, fatigue:3}, '44': {priority:0.8, fatigue:1},
};

// AICreature.GetRandomMove uses RAND_HIGH and the order of the candidate list.
export function decide(pair: 'approach' | 'defend', roll = Math.random) {
    const [a,b] = pair === 'approach' ? ['28','30'] as const : ['43','44'] as const;
    const split = tactics[a].priority / (tactics[a].priority + tactics[b].priority);
    return 1 - roll() ** 2 >= split ? b : a;
}

// AttackMode.fMorale. The single-opponent model uses each species' attack mode
// and distance, with pain and stun penalties instead of a fixed HP cutoff.
// Dogmen roll condition 149 (brave, +0.3 hidden); looters condition 150 (timid, -0.3).
export const weaponMorale = {拳头:0.05, 爪子:0.5, 撬棍:0.25, 玻璃小刀:0.3, 远程武器:0.2, 弹弓:0.2, 脚踢:0};
export const adversaries = {
    1: { attack: species[1].attack, corpse: species[1].corpse },
    2: { attack: species[2].attack, corpse: species[2].corpse },
};
export function moraleMargin(s: World, skills: string[], brave: boolean, roll = Math.random, timid = false) {
    const f=s.fight!;
    const kind=f.kind ?? 1;
    const foe = kind !== 1 ? opponent(s, f) as Roamer | undefined : undefined;
    const attack = foe?.attack ?? foeAttack(kind, foe?.pack);
    const jitter=(2*roll()-1)**3 * 0.0625;
    const courage=(kind === 2 ? ((timid || foe?.timid) ? -0.3 : 0) + (foe?.mood ?? 0) + (foe?.hostile ? 0.3 : 0) : (brave ? 0.3 : 0));
    const own=attack.morale + courage + jitter
        + painMorale((60-f.hp)*100/60) - (f.stunned ? 0.3 : 0);
    const threat=threatOf(s) * (f.choice==='52' ? 2 : 1) + trait(s,'m_fMorale',skills) + trait(s,'m_fMoraleHidden',skills) - (f.choice === '102' ? 0.3 : 0)
        + painMorale(pain(s)) - (s.searchAllergy ? 0.15 : 0) - (f.ambush ? 1 : 0);
    return own - threat/Math.max(1,f.range);
}

export function threatOf(s: World) {
    return (s.fight?.visible ? activeMode(s) : meleeMode(s)).morale;
}
export function moves(f:Fight,s:World,skills:string[]=[]) {
    const actor=f.kind===2?opponent(s,f) as Roamer|undefined:undefined;
    const npc=profile(actor?.creature??f.kind??1);
    const immobile=disabledLimb(s,'左腿')&&disabledLimb(s,'右腿');
    const us=new Set([151,412,f.down||immobile?143:0,f.cover?137:0,f.recovering?144:0,
        s.gear['载具']?488:0,f.offer==='surrender'?404:0,s.vomiting?66:0]);
    const manual=selected(s);
    const sightLost=f.blinded || opponent(s,f)?.blinded;
    const offer=f.offer==='talk'||f.offer==='peace';
    const them=new Set([...(npc?.base??[]),offer?500:0,f.prone?143:0,f.foeRecovering?144:0,
        f.yielding?403:0,f.offer==='talk'?506:0,f.offer==='peace'?498:0,sightLost?460:0,
        f.stunned?18:0]);
    function matches(text:string,set:Set<number>,player=false) {
        return (text||'').split(',').map(Number).filter(Boolean).every(n=>{
            const id=Math.abs(n);
            return (n>0)===(set.has(id)||(player&&has(s,id)));
        });
    }
    return candidates(f,s,skills).filter(id=>{
        const row=moveRows.get(id);
        if (!row) return true;
        if (manual && +row.nAttackModeType>=0 && +row.nAttackModeType!==attackModes.get(manual.id)?.type) return false;
        if (+row.nMinCharges>0 && ['41','48','51'].includes(id)) {
            const slot=shotChoice(s)?.slot??'手持';
            const mode=rangedMode(s);
            if (!mode || !mode.ammo.every(c=>c.id===s.gear[slot]?+row.nMinCharges===1:
                enough(equipped(s,slot),c.id,c.count*Number(row.nMinCharges)) ||
                (s.gear[slot]==='29.0' && enough({id:'29.0',inside:s.pack,n:1,x:0,y:0},c.id,c.count*Number(row.nMinCharges))))) return false;
        }
        if (row.bAllOutOfRange==='1') {
            const pairs=[f,...f.others??[]];
            const nearest=Math.min(...pairs.map(p=>p.range));
            if (pairs.some(p=>{
                const a=opponent(s,p) as Roamer|undefined;
                if (p.stunned || a?.sleepLeft || a?.hp===0) return false;
                return (npcShot(a,Math.max(2,p.range))?.range??a?.attack?.range??1)>=nearest;
            })) return false;
        }
        return (+row.nSeeThem===2||!!+row.nSeeThem===f.visible) &&
            (+row.nSeeUs===2||!!+row.nSeeUs===!(f.hidden || sightLost)) &&
            (+row.nMinRange<0||f.range>=+row.nMinRange) && (+row.nMaxRange<0||f.range<=+row.nMaxRange) &&
            matches(row.vUsPreConditions,us,true) && matches(row.vThemPreConditions,them);
    });
}
function candidates(f: Fight, s: World, skills: string[]) {
    if (unconscious(s) || f.recovering) return ['wait'];
    const mode=rangedMode(s);
    const actor=f.kind===2 ? opponent(s,f) as Roamer | undefined : undefined;
    const npc=actor && profile(actor.creature ?? 2);
    const drop = s.gear['载具'] ? ['102'] : [];
    if (disabledLimb(s,'左腿')&&disabledLimb(s,'右腿')) return ['42','108','111','wait'];
    if (f.down) return ['40','42',...(f.range<=1?['46']:[]),...(f.range>1?['107']:[]),'108','111','wait'];
    const support=[...(has(s,392)?['87']:[]),...(has(s,558)&&!has(s,729)?[f.visible?'105':'120']:[])];
    if (!f.visible) return ['37','32','34','wait',...drop,...support,
        ...(f.range<=Math.max(1,meleeMode(s).range)?['49']:[]),
        ...(mode && f.range>=1 && slingShot(f.range,skills.includes('91.16'),0,false,0,0,mode.range).allowed?['51']:[]),'50','121'];
    return [
        ...(mode && f.range>=1 && slingShot(f.range, skills.includes('91.16'), 0, false,0,0,mode.range).allowed ? ['41'] : []),
        ...(f.range <= Math.max(1,meleeMode(s).range) ? ['33'] : []),
        ...(f.range>=1?['28','109','30']:[]),
        ...(f.range <= 3 ? ['44'] : []), '43',
        '29',
        '32',
        '31','10',
        'wait', ...drop,
        ...(f.cover ? (f.range>0 ? ['35','36'] : ['35']) : []),
        '52',
        ...(npc?.human ? [...(npc.events.length ? ['23'] : []),'103'] : []),
        ...(f.range<=1 ? ['47', f.prone?'86':'56'] : []),
        ...(npc?.human ? [f.yielding?'91':'92'] : []),
        ...(reloadPlan(s) ? ['reload'] : []),...support,
        ...(f.hidden || f.blinded || opponent(s,f)?.blinded?['22','38','27','61']:['127']),
        ...(f.range>1?['57']:[]), '53','128','129',
        ...(f.range<=5 && f.range>1 && !f.recovering?['85']:[]),
        ...(!disabledLimb(s,'左腿')&&!disabledLimb(s,'右腿')?['88']:[]),
        ...(npc?.human && f.offer?[{talk:'7',peace:'104',surrender:'93'}[f.offer]]:[]),
        ...(npc?.human?['90','94',...(f.stunned && f.prone?['89']:[])]:[]),
        ...(has(s,464)&&!f.blinded&&f.range<=1?['95']:[]),
        ...(has(s,781)&&f.range<=4?['130']:[]),
        ...(mode && mode.ammo.length
             && f.range>=1 && slingShot(f.range,skills.includes('91.16'),0,false,0,0,mode.range).allowed?['48']:[]),
        ...['45','39','55','54'].filter(id=>{
            const rule=actions.get(id);
            return rule && f.range>=rule.min && f.range<=rule.max ;
        }),
    ];
}
// CombatPair.CheckRetreat for one fleeing animal and one pursuer.
function escapeChance(s:World,a:Roamer,f:Fight) {
    if (f.foeRecovering) return 0;
    if (!f.visible || !actions.get(f.choice)?.pursues) return 1;
    const {min,max}=battleRange(s);
    const distance=Math.max(0,f.range-min)/Math.max(1,max-min);
    return distance+0.1*((a.moves ?? species[a.kind].moves)-s.movesPerTurn)
        +(f.recovering ? 0.2 : 0)+(s.gear['载具'] ? 0.2 : 0);
}
// One clock per round. Keep each opponent's range, injuries and recovery
// separate; switching targets cannot clear the player's recovery penalty.
export function engageGroup(s: World) {
    const f = s.fight;
    if (!f || f.others) return;
    const primary = opponent(s, f);
    f.others = [];
    if (!primary) return;
    for (const a of [...s.roamers].sort((a,b)=>leadership(b)-leadership(a))) {
        if (a === primary || key(a) !== key(primary) || a.kind === 8 || !a.hp || friendly(s, a)) continue;
        if (!a.hostile && opinion(s, a) >= 0 && (!('kind' in primary) || key(a.home) !== key(primary.home)))
            continue;
        f.others.push({
            ...encounter(f.origin, a.kind),
            uid: a.uid,
            home: key(a.home),
            name: a.name,
            image: a.image,
            corpse: a.corpse,
            hp: a.hp,
            visible: f.visible,
            range: f.range,
        });
    }
}
function focus(s: World, f: Fight, discard: boolean, previous=false) {
    const queue = f.others;
    if (!queue?.length) return;
    const next = previous?queue.pop()!:queue.shift()!;
    delete f.others;
    f.choice = '';
    if (!discard) previous?queue.unshift(f):queue.push(f);
    Object.assign(next, {
        others: queue, allies:f.allies, terrainRisk:f.terrainRisk,coverLevel:f.coverLevel,
        round: f.round, shotId:f.shotId,
        cover: f.cover,
        recovering: f.recovering, down:f.down, hidden:f.hidden,
        choice: '',
    });
    s.fight = next;
}
export function switchOpponent(s: World,previous=false) {
    if (s.fight) focus(s, s.fight, false,previous);
}

function reloadPlan(s: World) {
    const slot=s.selectedMode?.slot==='副手'||!s.gear['手持']?'副手':'手持';
    if (!usableHand(s,slot)) return;
    const held = equipped(s,slot);
    if (!held.id) return;
    const grid = capacity(held);
    if (!grid) return;
    for (const index of itemAttackModes.get(held.id) ?? []) {
        const mode = attackModes.get(index);
        if (mode?.type !== 1) continue;
        for (const cost of mode.ammo) {
            if (cost.id === '10.3' || enough(held, cost.id, cost.count)) continue;
            const ammo = s.pack.find((a) => a.id === cost.id && accepts(held, a));
            if (!ammo) continue;
            const next = structuredClone(held.inside ?? []);
            if (insert(next, ammo.id, 1, grid, undefined, undefined, ammo)) return { ammo, next, slot };
        }
    }
}
function surrenderItems(actor:Roamer) {
    const taken:Stack[]=[], kept:NonNullable<Roamer['pack']>=[], locked:number[]=[];
    for (const [i,item] of (actor.pack??[]).entries()) {
        if (actor.locked?.includes(i) || kinds[item.id]?.locked) {
            if (actor.locked?.includes(i)) locked.push(kept.length);
            kept.push(item);
        } else taken.push({x:0,y:0,...item});
    }
    const cargo=actor.cargo;
    const drop=cargo && !kinds[cargo.id]?.locked;
    if (drop) taken.push({...cargo,x:0,y:0});
    return {taken,commit(){
        actor.pack=kept;
        actor.locked=locked;
        if (drop) delete actor.cargo;
        chooseLoadout(actor);
    }};
}
export function resolve(s: World, skills: string[], roll = Math.random) {
    const f = s.fight!;
    const move=f.choice;
    const talk = resolveTarget(s, skills, roll);
    const departed=!s.fight && ['10','31','37','38','50','53','111','94','90','93'].includes(move);
    if ((!s.fight && !f.others?.length) || departed || !s.health) {
        clearCombatConditions(s);
        for (const a of s.roamers) if (a.uid && f.allies?.includes(a.uid)) a.activity='护卫';
    }
    if (!f.others?.length || !s.health || departed) return talk;
    if (!s.fight) {
        f.round++;
        focus(s, f, true);
        s.message += ' · 还有敌人在场。';
        return;
    }
    return talk;
}

export function combatTick(s:World, skills:string[], log:string[], roll = Math.random,
                           updateWeather?: (world:World) => void) {
    // EndDMTurn advances 0.01 hours even on withdrawal. Keep turn indices integral.
    s.combatSeconds = (s.combatSeconds ?? 0) + 36;
    const hourElapsed = s.combatSeconds >= 3600;
    if (hourElapsed) {
        s.combatSeconds -= 3600;
        s.turn++;
        hourlyEquipmentAndWeather(s,log,updateWeather);
    }
    expirePlotConditions(s,roll,s.turn+s.combatSeconds/3600);
    const out = unconscious(s);
    const { rate, blood, immune } = healing(s, skills);
    if (hourElapsed) illness(s, log, roll);
    recover(s, rate, log, blood, 0.01, roll, hourElapsed, immune);
    metabolism(s, 0.01, out, false);
    fatigueTick(s,0.01);
    exposure(s,0,location(s),log,undefined,out,0.01,hourElapsed);
    s.health = s.food && s.water ? Math.max(0, s.health) : 0;
    return hourElapsed;
}

export function weaponEffects(s:World,mode:{self?:string},roll=Math.random) {
    for (const effect of (mode.self??'').split(',')) {
        const [id,p]=effect.split('x').map(Number);
        if (id && roll()<p) applyCondition(s,id,roll);
    }
}
function npcEffects(s:World,a:Roamer,mode:FoeAttack,roll:()=>number){
    const self=(mode as {self?:string}).self??[...attackModes.values()].find(m=>m.name===mode.name)?.self;
    for(const token of (self??'').split(',')){
        const [id,p]=token.split('x').map(Number);
        if(!id || roll()>=p)continue;
        if(id<0) delete a.diseases?.[-id];
        else infect(s,a,id);
    }
}
export function succeeds(type:number,value:number,attack:number,trip:number,escape:number,roll=Math.random){
    switch(type){
        case 1:case 2:return roll()<=attack*value;
        case 3:return roll()<trip;
        case 4:return roll()<trip*value;
        case 6:return roll()<=value;
        case 7:return roll()<escape;
        default:return true;
    }
}
function actionEffects(s:World,f:Fight,id:string,success:boolean,roll:()=>number) {
    const row=moveRows.get(id);
    if (!row) return;
    const target=opponent(s,f);
    if(success && target && 'kind' in target && (['33','41','47','48','49','51','95','10'].includes(id)||row.vChanceType?.split(',')[1]==='7')) react(s,target,id);
    if(!success) for(const m of (row.vPairFailConditions??'').matchAll(/\[(-?\d+),(\d+),([.\d-]+)\]/g)){
        if(!succeeds(+m[2],+m[3],0,(f.terrainRisk??0)/16,Math.min(1,f.range/Math.max(1,battleRange(s).max)),roll)) continue;
        const n=+m[1],actor=opponent(s,f);
        if(n===138) f.range=Math.max(0,f.range-1);
        if(n===139) f.range++;
        if(n===209) for(const pair of [f,...f.others??[]])pair.range++;
        if(n===159) f.down=true;
        if(n===491 && actor && 'kind' in actor)for(const a of s.roamers){
            if(key(a)===key(actor) && (profile(a.creature??a.kind)?.faction??a.kind)===(profile(actor.creature??actor.kind)?.faction??actor.kind)){
                a.opinionDelta=(a.opinionDelta??0)-5;a.peace=false;
            }
        }
    }
    const suffix=success?'Conditions':'FailConditions';
    for (const side of ['Us','Them']) {
        const raw=row['v'+side+suffix]??'';
        for (const m of raw.matchAll(/\[(-?\d+),(\d+),([.\d-]+)\]/g)) {
            const n=+m[1];
            if (side==='Us' && [147,148,145,146,340,339,737].includes(Math.abs(n))) applyCondition(s,n,roll);
            if (side==='Us' && Math.abs(n)===143) f.down=n>0;
            if (side==='Us' && Math.abs(n)===144) f.recovering=n>0;
            if (side==='Us' && Math.abs(n)===137) f.cover=n>0;
            if (side==='Us' && Math.abs(n)===66) s.vomiting=n>0?4:0;
            if (side==='Them' && Math.abs(n)===144) f.foeRecovering=n>0;
            if (side==='Them' && Math.abs(n)===143) f.prone=n>0;
            if (side==='Them' && Math.abs(n)===460) f.blinded=n>0;
            if (side==='Them' && Math.abs(n)===18) f.stunned=n>0;
            if (side==='Them' && Math.abs(n)===403) f.yielding=n>0;
        }
    }
}
export function tripChance(s:World,f:Fight,id:string) {
    const factor=actions.get(id)?.trip??0;
    return has(s,370)?0:(f.terrainRisk??0)*factor*(has(s,52)?0.5:1)/16;
}
function resolveTarget(s: World, skills: string[], roll = Math.random) {
    const f = s.fight!;
    const kind = f.kind ?? 1;
    const fallback = species[kind===8 ? 8 : kind === 2 ? 2 : 1];
    const rival = { ...fallback, name: f.name ?? fallback.name, image: f.image ?? fallback.image, corpse: f.corpse ?? fallback.corpse };
    const dog = kind === 1 ? s.dogs.find(d => d.home === f.home) : undefined;
    const looter = kind!==1 ? opponent(s,f) as Roamer | undefined : undefined;
    const foe = dog ?? looter;

    if (foe?.blinded) f.blinded=true;
    const requested=f.choice;
    if (!moves(f,s,skills).includes(requested)) return;
    let move=({109:'28',49:'33',51:'41',48:'41',121:'34',129:'52'} as Record<string,string>)[requested]??requested;
    const blind=requested==='49'||requested==='51';
    if (move === '102' && !removeGear(s,'载具',false)) {
        s.message = '地面空间不足，无法扔下载具。';
        return;
    }
    const log: string[] = move === '102' ? ['你扔下了载具。'] : [];
    const pairs=[f,...f.others??[]];
    const group:Roamer[]=[];
    for (const pair of pairs) {
        const other=opponent(s,pair);
        if (!other) continue;
        transmit(s,other,pair.range,roll);
        if ('kind' in other) {
            for (const prior of group) exchangeDisease(s,prior,other,distance(prior,other),roll);
            group.push(other);
            if (other.sleepLeft && (!(f.hidden || f.ambush) ||
                roll()<Number(moveRows.get(requested)?.fDetect??0)*(other.awareness??0.1))) {
                other.sleepLeft=0;
                log.push((other.name??'对手')+'被惊醒');
            }
        }
    }
    const leaders=coordinate(group);
    if (combatTick(s,skills,log,roll)) {
        f.others=f.others?.filter(pair=>{
            if (pair.hp>0) return true;
            const a=opponent(s,pair);
            if (a && 'kind' in a) {
                leaveLoot(s,location(s),remains(a));
                removeActor(s,a);
            }
            return false;
        });
    }
    if (!s.health) return;
    const shot=f.blinded?undefined:npcShot(looter,f.range);
    const foeAtk = shot ?? looter?.attack ?? foeAttack(kind, looter?.pack);
    f.coverLevel??=Math.min(1,battleRange(s).cover*roll());
    f.terrainRisk??=Math.min(1,roll()+(s.cloud===2?0.25:0));
    const risk=tripChance(s,f,requested);
    if (risk && succeeds(3,1,0,risk,0,roll)) {
        f.down=true;f.cover=false;f.hidden=false;
        log.push('被地形绊倒');
        move='wait';
    }
    const flurry=move==='47';
    const attack = move === '33' || move === '41' || flurry;
    const guard = move === '44' || move === '43';
    const light = tileLight(s);
    f.morale = moraleMargin(s, skills, dog?.brave ?? false, roll, looter?.timid ?? false);
    const priorOpinion=looter ? opinion(s,looter) : 0;
    const retreat = kind===8 || ((f.morale??0) < 0 && !f.ambush && !looter?.hostile);
    const resting=!!(f.hp<=0 || looter?.sleepLeft || f.stunned || f.foeRecovering || f.prone);
    f.stunned = false;
    if (foe && retreat) {
        foe.avoid = location(s);
        foe.avoidTurns = 2;
    }
    // An opponent threatening a melee strike may force a defensive move.
    const meleeReach = Math.max(1,meleeMode(s).range);
    const care=!resting && looter && f.hp>0 && f.hp<40 && f.range>1 && !f.foeRecovering ? tendActor(looter) : '';
    if (care) log.push(rival.name+care);
    let response = care || resting ? 'wait' : kind===8 ? '29' : retreat ? (f.range > meleeReach || unconscious(s) || roll() < 0.5 ? '29' : decide('defend',roll))
        : looter && f.hp<25 && f.range<=1 && !f.ambush && roll()<0.35 ? decide('defend',roll)
        : shot ? '41' : f.range > 1 ? decide('approach',roll) : '33';
    if(!resting && looter && !looter.blinded && f.range<=1 && unconscious(s) && profile(looter.creature??2)?.human)response='89';
    if(!resting && response==='44' && (f.coverLevel??0)>0.5)response='32';
    const predator=looter?.creature===7;
    if (predator && retreat && response==='29') response='88';
    if (predator && !retreat && ['28','30'].includes(response) && f.range<=3 && roll()<0.35)
        response='85';
    const enemyRisk=(f.terrainRisk??0)*(actions.get(response)?.trip??0)/16;
    if (enemyRisk && roll()<enemyRisk) {
        response='wait';f.prone=true;
        log.push(rival.name+'被地形绊倒');
    }
    f.foeRecovering=false;
    const opposed = response === '43' || response === '44' ? defense[response] : 0;
    // Freeze intentions before resolving any actor. Ties retain leadership order.
    const queue:{order:number;leader:number;run:()=>void}[]=[];
    const plan=(id:string,leader:number,run:()=>void)=>{
        queue.push({order:actions.get(id)?.order??1,leader,run});
    };
    let talk:number|undefined;
    const pursuers=new Map<Fight,string>([[f,response]]);
    const withdraw=(steps:number)=>{
        for (const pair of [f,...f.others??[]]) pair.range+=steps;
    };
    const playerTurn=()=>{
        if (looter && ['90','93','104','7'].includes(move)) {
            if (move==='90'||move==='93') {
                dropEquipment(s,-1);
                leaveLoot(s,location(s),s.pack);s.pack=[];
                s.message='交出物品并投降';
            } else s.message=move==='7'?'同意交谈':'双方停战';
            looter.peace=true;looter.hostile=false;looter.hp=f.hp;
            s.fight=null;
            return move==='7'?looter.creature??2:undefined;
        }
        delete f.offer;
        if (move==='reload') {
            const plan=reloadPlan(s)!;
            s.loaded[plan.slot]=plan.next;
            consumeUnits(plan.ammo,1);
            if (!plan.ammo.n) s.pack.splice(s.pack.indexOf(plan.ammo),1);
            log.push('装填了一发弹药');
        }
        const fatigue = actions.get(requested)?.fatigue ?? 0;
        if (move==='40') {f.down=false;log.push('站起身');}
        if (move==='42'||move==='108'||move==='27') {withdraw(1);log.push('拉开距离');}
        if (move==='107'||move==='22') f.range=Math.max(1,f.range-1);
        if (move==='127') {
            f.hidden=roll()<(skills.includes('91.2')?0.8:0.45);
            log.push(f.hidden?'躲入暗处':'隐蔽失败');
        }
        if (move==='61') f.hidden=false;
        if (move==='57') {f.cover=false;f.obstacles=2;log.push('布置障碍，阻挡接近');}
        if (move==='128') {f.opening=true; f.ambush=roll()<0.35;log.push(f.ambush?'发现破绽':'观察对手');}
        if (move==='87'||move==='105'||move==='120') {
            const n=s.roamers.length;
            summon(s,move==='87'?6:17);
            const ally=s.roamers[n];
            if (ally) {
                ally.peace=true;ally.activity='支援';
                f.foeRecovering=true;
                log.push(ally.name+'赶来支援');
                if (ally.uid) (f.allies??=[]).push(ally.uid);
                if (move!=='87') s.plot.flags[729]=s.turn+1;
            } else log.push('没有援军回应');
        }
        if (move==='88') {
            withdraw(2);if (roll()>=0.5) f.range++;f.hidden=f.cover=false;
            log.push('跳退至 '+f.range+' 格');
        }
        if (move==='95') {
            const hit=f.hidden || !!looter?.sleepLeft || roll()<=meleeChance(opposed,light-lighting(s)-minimumLight(s,skills));
            actionEffects(s,f,requested,hit,roll);
            if (hit) {
                if(foe){
                    foe.blinded=true;
                    const lost=new Set(['91.4','91.10','91.17','96.0']);
                    for(const id of [356,358,360,362])delete foe.diseases?.[id];
                    if('kind' in foe){
                        foe.awareness=0;
                        const restore=trackLocks(foe);
                        foe.pack=foe.pack?.filter(a=>!lost.has(a.id));
                        restore();chooseLoadout(foe);
                    }else{foe.tracker=false;foe.target=undefined;foe.memory=0;}
                }
                f.blinded=true;
                log.push('对手失去视力');
            } else log.push('挖眼失手');
        }
        if (move==='130' && roll()<(actions.get(move)?.chance??0.05)) {f.hp=0;log.push('致命一击');}
        if (move==='89' && looter && (looter.pack?.length || looter.cargo)) {
            const {taken,commit}=surrenderItems(looter);
            commit();
            // leaveLoot retains whole container trees and queues overflow per hex.
            leaveLoot(s,location(s),taken);
            chooseLoadout(looter);
            f.foeRecovering=true;log.push('对手交出 '+taken.reduce((n,a)=>n+a.n,0)+' 件物品');
        }
        if (move==='94' && looter) {
            if (roll()<0.5) {
                const surrendered:Stack[]=[];
                if (s.gear['手持'] && !removeGear(s,'手持',false,surrendered)) {
                    log.push('无法交出武器');
                } else {
                    (looter.pack??=[]).push(...surrendered);
                    chooseLoadout(looter);
                    looter.hostile=false;looter.peace=true;looter.hp=f.hp;s.fight=null;
                    s.message='对手接受了你的投降。';return;
                }
            } else log.push('对手拒绝了你的投降');
        }
        s.energy = Math.max(0, s.energy - effort(s,fatigue,burden(s)));
        f.recovering=false;
        if (['28','29','30','35','36','22','27','88'].includes(move)) actionEffects(s,f,requested,true,roll);
        if (!['28','29','30','35','36','22','27','88','10'].includes(move) && !attack && move!=='95' && moveRows.get(requested)?.vChanceType?.split(',')[1]!=='7')
            actionEffects(s,f,requested,true,roll);
        if(looter && !attack && !['95','10'].includes(move) && moveRows.get(requested)?.vChanceType?.split(',')[1]!=='7')react(s,looter,requested);
        if (looter && (move==='23' || move==='103')) {
            f.cover=false;
            const id=looter.creature ?? 2;
            if (priorOpinion>0.5-roll() || (f.morale??0)<0) {
                looter.hp=f.hp;
                looter.peace=true;
                looter.activity='停战';
                s.fight=null;
                s.message=rival.name+'同意停战。';
                return move==='23' ? id : undefined;
            }
            log.push(rival.name+'拒绝了提议。');
            f.recovering=true;
        }
        // Move 91 was validated before its XML effect consumed condition 403.
        if (looter && move === '91') {
            const floor = structuredClone(ground(s));
            const {taken,commit}=surrenderItems(looter);
            if (taken.every(a=>insert(floor,a.id,a.n,false,undefined,undefined,a))) {
                s.ground[location(s)] = floor;
            } else {
                f.yielding=true;
                s.message = '地面空间不足，对方仍保管着物品。';
                f.choice = '';
                f.round++;
                return;
            }
            commit();
            looter.peace = true;
            looter.hp = f.hp;
            looter.hostile=false;
            looter.activity = '投降';
            s.fight = null;
            s.message = rival.name + '放下了物品。';
            return;
        }
        f.yielding = false;
        if (looter && move === '92') {
            if ((f.morale??0) < 0 || f.hp <= 15) {
                f.yielding = true;
                f.foeRecovering = true;
                log.push(rival.name + '愿意投降，可选择接受。');
            } else log.push(rival.name + '拒绝投降。');
        }
        if (f.prone) {
            f.prone = false;
            f.foeRecovering = true;
            log.push(rival.name + '正在起身');
        }
        if (move==='85') {
            f.range=Math.max(1,f.range-2);f.hidden=f.cover=false;
            if (roll()<(actions.get('85')?.chance??0.5)) {f.prone=true;f.foeRecovering=true;}
            log.push(f.prone?'扑倒目标':'扑击落空');
        }
        if (move === '56') {
            f.prone = roll() < (actions.get('56')?.chance ?? 0.1);
            if (f.prone) f.foeRecovering = true;
            log.push(f.prone ? '将目标绊倒了' : '踢绊落空');
        }
        if (move === '86') {
            const blunt=roll()<(actions.get('86')?.chance??0.5)?strike('拳头',1,roll).blunt:0;
            const damage=Math.round(100*(foe?actorHit(foe,0,blunt,0,roll).blunt:blunt));
            f.hp -= damage;
            log.push('践踏造成 ' + damage + ' 点伤害');
        }

        if (move==='46') {
            f.prone=roll()<(actions.get(move)?.chance??0.5);
            if (f.prone) f.foeRecovering=true;
            log.push(f.prone?'将对方扯倒':'扯倒失败');
        }
        if (['39','45','55'].includes(move)) {
            const tackle=move==='39', head=move==='55';
            if (tackle) f.range=1;
            const chance=actions.get(move)?.chance || (tackle?0.45:0.65);
            if (roll()<chance) {
                const raw=strike('脚踢',head?0.7:tackle?0.25:0.5,roll);
                const impact=foe ? actorHit(foe,0,raw.blunt,0,roll).blunt : raw.blunt;
                f.hp-=Math.round(impact*100);
                if (tackle) f.prone=true;
                if (tackle || head) f.foeRecovering=true;
                if (!head && !tackle) f.range++;
                log.push((head?'头槌':tackle?'擒抱':'踢击')+'命中');
            } else log.push('攻击落空');
            f.recovering=tackle||head;
        }
        if (move==='54' && roll()<(actions.get('54')?.chance||0.5)) {
            f.range=Math.max(1,f.range-1);
            f.foeRecovering=true;
            log.push('诱使对方靠近');
        }
        if (move==='52') log.push('你举起武器威胁对手。');
        if (move==='10' || moveRows.get(requested)?.vChanceType?.split(',')[1]==='7') {
            const {min,max}=battleRange(s);
            let total=0;
            for (const pair of pairs) {
                const a=opponent(s,pair);
                if (f.hidden || pair.blinded || pair.stunned || !actions.get(pursuers.get(pair)??'')?.pursues) {
                    total++;
                    continue;
                }
                const speed=a && 'kind' in a ? a.moves??species[a.kind].moves : species[1].moves;
                total+=Math.max(0,pair.range-min)/Math.max(1,max-min)+0.1*(s.movesPerTurn-speed)
                    +(pair.prone?0.2:0)+(pair.foeRecovering?0.2:0)-(has(s,477)?0.2:0);
            }
            f.cover=false;
            if(!succeeds(7,0,0,0,total/pairs.length,roll)) {
                actionEffects(s,f,requested,false,roll);
                log.push('撤离失败，对方仍在追击');
                return;
            }
            actionEffects(s,f,requested,true,roll);
        }
        if (['10','37','31','50','53','38','111'].includes(move)) {
            if (dog) {
                dog.hp = f.hp;
                dog.target = retreat ? undefined : { x: f.origin[0], y: f.origin[1] };
                dog.memory = retreat ? 0 : 3;
            } else if (looter) looter.hp = f.hp;
            const exit=move==='50'?escapeTile(s,{x:f.origin[0],y:f.origin[1]},passable):undefined;
            if (exit) Object.assign(s,{x:exit.x,y:exit.y});
            else [s.x,s.y]=f.origin;
            s.fight = null;
            s.message = '你脱离了战斗，' + rival.name + '可能继续追击。';
            return;
        }
        if (move === '32') f.cover = true;
        if (['28','29','30'].includes(move)) f.cover=false;
        if (move==='35') withdraw(1);
        if (move==='36') f.range=Math.max(0,f.range-1);
        if (move === '34' || f.round >= 2) f.visible = true;
        if (move === '29') withdraw(1);
        if (move === '28' || move === '30') f.range = Math.max(0, f.range - (move === '30' ? 2 : 1));
        if (attack) {
            const melee = meleeMode(s);
            const hand=selected(s)?.slot??(handWeapon(s,'手持')?'手持':'副手');
            const mode = move==='41' ? rangedMode(s) : undefined;
            weaponEffects(s,mode??melee,roll);
            const shotSlot=mode?shotChoice(s)!.slot:hand;
            const projectiles:Stack[]=[];
            if(mode){
                const held=equipped(s,shotSlot);
                for(const cost of mode.ammo){
                    if(cost.id===held.id) {
                        projectiles.push({...held, condition:s.condition[shotSlot],components:s.components[shotSlot]});
                        delete s.gear[shotSlot];
                        delete s.loaded[shotSlot];
                        delete s.condition[shotSlot];
                        delete s.identifiedGear[shotSlot];
                        delete s.components[shotSlot];
                        continue;
                    }
                    const source=enough(held,cost.id,cost.count) ? held : {...held,inside:s.pack};
                    if (mode.transfer) projectiles.push(...takeProjectiles(source.inside ?? [],cost.id,cost.count));
                    else spend(source,cost.id,cost.count);
                }
            }
            const trained = skills.includes(move === '41' ? '91.16' : '91.3');
            const delta = light - lighting(s) - minimumLight(s,skills);
            const chance = move === '41' ? slingShot(f.range, trained, delta, s.cloud === 2,0,0,mode?.range).chance
                : meleeChance(opposed, delta);
            const [,kindChance=1,multiplier=1]=(moveRows.get(requested)?.vChanceType||'0,1,1').split(',').map(Number);
            const landed = f.ambush || f.hidden || f.blinded || !!looter?.sleepLeft || succeeds(kindChance,multiplier,chance*(blind?0.35:1)*(f.enemyCover?1-(f.coverLevel??0):1),0,0,roll);
            actionEffects(s,f,requested,landed,roll);
            f.hidden=false;
            let piercing = false;
            const impact=(raw:{cut:number;blunt:number})=>{
                if (!landed || !foe) return raw;
                const wound=actorHit(foe,raw.cut,raw.blunt,(mode??melee).penetration,roll);
                for (const item of projectiles) item.lodgedAt=wound.site;
                log.push(wound.site);
                return wound;
            };
            let hit = 20 + (trained ? 6 : 0);
            if (mode && s.gear[shotSlot] !== '29.0') {
                const wound=impact(woundLevel(mode.cut,mode.blunt,1,roll));
                piercing = wound.cut>0;
                hit=Math.round((wound.cut+wound.blunt)*100);
            } else if (!mode) {
                const mult = 0.5 + trait(s,'AttDmgMult',skills);
                const wound = impact(woundLevel(melee.cut,melee.blunt,mult,roll));
                hit = Math.round((wound.cut + wound.blunt) * 100);
            }
            if (requested==='48' && mode) {
                f.recovering=true;
                const held=equipped(s,shotSlot);
                for (let burst=1;burst<Number(moveRows.get(requested)!.nMinCharges);burst++) {
                    const second:Stack[]=[];
                    for (const cost of mode.ammo) {
                        if (mode.transfer) second.push(...takeProjectiles(held.inside??[],cost.id,cost.count));
                        else spend(held,cost.id,cost.count);
                    }
                    const extra=roll()<chance*0.75;
                    const raw=woundLevel(mode.cut,mode.blunt,1,roll);
                    const damage=extra && foe?actorHit(foe,raw.cut,raw.blunt,mode.penetration,roll):raw;
                    if ('site' in damage && typeof damage.site==='string') for (const a of second) a.lodgedAt=damage.site;
                    if (extra) f.hp-=Math.round(100*(damage.cut+damage.blunt));
                    settleShot(s,second,s,extra,damage.cut>0 && f.hp>0?foe:undefined,roll);
                    log.push(extra?'连射命中':'连射落空');
                }
            }
            if (flurry) {
                f.recovering=f.foeRecovering=true;
                const otherHand=hand==='手持'?'副手':'手持';
                const secondary=hand?handWeapon(s,otherHand):undefined;
                if (secondary) {
                    const broken=useGear(s,otherHand,trained?1:2);
                    log.push('副手连击 · '+secondary.name);
                    if (broken) log.push(broken);
                }
                for (let i=0;i<2;i++) if (roll()<0.75*chance) {
                    const weapon=i===0&&secondary?secondary:melee;
                    const wound=woundLevel(weapon.cut,weapon.blunt,0.5+trait(s,'AttDmgMult',skills),roll);
                    const impact=foe?actorHit(foe,wound.cut,wound.blunt,weapon.penetration,roll):wound;
                    const damage=Math.round((impact.cut+impact.blunt)*100);
                    f.hp-=damage;
                    log.push('追加攻击造成 '+damage+' 点伤害');
                }
            }
            if (f.ambush) hit *= 2;
            f.ambush = false;
            if (landed) {
                f.hp -= hit;
                f.stunned = hit >= 50;
                if (f.stunned) f.prone=true;
                if (looter && hit>0) looter.sleepLeft=0;
            }
            settleShot(s,projectiles,s,landed,piercing && f.hp>0 ? looter ?? dog : undefined,roll);
            if (mode || melee !== attackModes.get(1)) {
                const broken = useGear(s, shotSlot, trained ? 1 : 2);
                if (broken) log.push(broken);
            }
            log.push(landed ? '击中' + rival.name + '，造成 ' + hit + ' 点伤害' : '没有击中' + rival.name);
            f.opening = false;
        }
    };
    plan(requested,1,()=>{if (f.hp>0) talk=playerTurn();});
    plan(response,looter?leadership(looter):0,()=>{
        if (f.hp<=0 || looter?.sleepLeft || f.stunned || f.foeRecovering) return;
        if(response==='89'&&looter){
            f.last='搜身';log.push(lootUnconscious(s,looter)?'随身物品被搜走':'没有可搜走的物品');return;
        }
        if(response==='32'){f.enemyCover=true;f.last='寻找掩护';return;}
        if(['28','29','30'].includes(response))f.enemyCover=false;
        if (response==='41' && looter && !npcShot(looter,f.range)) return;
        if (response === '33' || response==='41') f.visible = true;
        if (response==='wait') {
            f.last='恢复中';
            log.push(rival.name+'正在恢复。');
        } else if (response === '28' || response === '30') {
            if (f.obstacles) {f.obstacles--;log.push('障碍挡住了对手');}
            else f.range = Math.max(1, f.range - (response === '30' ? 2 : 1));
            f.last = response === '30' ? '冲锋' : '前进';
            log.push(rival.name + f.last);
        } else if (response==='88') {
            f.range+=roll()<0.5?2:3;
            log.push(rival.name+'跳退');
        } else if (response==='85') {
            f.range=Math.max(1,f.range-2);
            if (roll()<(actions.get('85')?.chance??0.5)) f.down=true;
            log.push(rival.name+(f.down?'将你扑倒':'扑击落空'));
        } else if (response !== '33' && response!=='41') {
            if (response === '29') f.range++;
            f.last = response === '29' ? '后退' : response === '44' ? '格挡' : '躲闪';
            log.push(rival.name + f.last);
        } else {
            f.last = shot ? shot.name : '攻击';
            const fired = shot && looter ? expendAmmo(looter,shot) : [];
            if(looter){npcEffects(s,looter,foeAtk,roll);wearWeapon(looter,foeAtk.name);}
            const protection = (['35','36','32'].includes(move) ? 0.25 : flurry ? -0.5 : 0) + (guard ? defense[move as '43'|'44'] : 0) + (move === '102' ? 0.5 : move==='88'?-0.25:0) + exertion(s,'m_fDefense',burden(s),skills) - (s.searchAllergy ? 0.06 : 0);
            const chance=shot ? slingShot(f.range,false,light-0.5,s.cloud===2,protection,f.cover?(f.coverLevel??0.5):0,shot.range).chance
                : meleeChance(protection, light - 0.1);
            const landed = f.range <= foeAtk.range && roll() <= chance*(f.blinded?0.35:1)*(f.hidden?0.4:1)*(move==='42'?0.5:1);
            if (landed) {
                // AttDmgMult is 0.5; condition 61 虚弱 subtracts 0.25 (halves it here).
                const mult = (shot ? 1 : unconscious(s) ? 1.5 : 0.5) * (looter?.weak ? 0.5 : 1);
                const raw = woundLevel(foeAtk.cut, foeAtk.blunt, mult, roll);
                const site=hitSite(raw.cut,raw.blunt,roll);
                const wound=protectedHit(s,site,raw.cut,raw.blunt,foeAtk.penetration,1+trait(s,'DefDmgMult',skills));
                if (wound.broken) log.push(wound.broken);
                const trauma = Math.round(100 * (wound.cut + wound.blunt));
                const loss = Math.max(0, trauma - (f.cover && !shot ? 7 : 0));
                s.health = Math.max(0, s.health - loss);
                if (loss > 0) {
                    if (loss>=25 && wound.blunt>wound.cut) {f.down=true;log.push('你被击倒');}
                    const scale=loss/trauma;
                    const injury=injure(s,site,wound.cut*scale,wound.blunt*scale);
                    settleShot(s,fired,s,true,wound.cut>0 && s.health ? injury : undefined,roll);
                    log.push(site + (fracture(injury) ? '骨折' : injury.bleed ? '抓伤出血' : '挫伤'));
                } else settleShot(s,fired,s,true,undefined,roll);
                log.push(rival.name + (shot ? '射击，健康 -' : '扑击，健康 -') + loss);
            } else {
                settleShot(s,fired,s,false,undefined,roll);
                log.push(rival.name + '的攻击落空');
            }
            if (move === '43' && roll() < (s.movesPerTurn - 3) * 0.1) withdraw(1);
            f.cover = false;
        }
    });
    for (const other of f.others??[]) {
        const a=opponent(s,other) as Roamer|undefined;
        if (!a || a.peace || a.hp===0 || a.sleepLeft) continue;
        const shot=a.blinded?undefined:npcShot(a,other.range);
        const leader=leaders.get(a);
        const rule=moveRows.get(response);
        const hold=leader===looter && !!leader && !!rule && [rule.bPassive,rule.bRetreat,rule.bFallBack].includes('1');
        const flee=(a.hp??60)<15 && !a.hostile;
        const intent=flee?'29':hold?response:shot?'41':other.range>1?'28':'33';
        pursuers.set(other,intent);
        plan(intent,leadership(a),()=>{
            if (a.hp===0 || a.peace || !s.roamers.includes(a)) return;
            other.visible=other.visible||tileLight(s)>=minimumLight(s,skills);
            other.hidden=!!f.hidden && !a.blinded && roll()>(a.awareness??0.1);
            if(other.hidden && other.range>1)return;
            if (other.foeRecovering || other.prone || other.stunned) {
                other.foeRecovering=other.prone=other.stunned=false;
                return;
            }
            if(flee){other.range++;return;}
            if(hold){if(rule?.bRetreat==='1'||rule?.bFallBack==='1')other.range++;return;}
            if (intent==='28') {other.range--;return;}
            const fired = shot ? expendAmmo(a,shot) : [];
            const protection = (move === '43' || move === '44' ? defense[move] : 0) + (f.cover ? 0.25 : 0);
            const chance = shot
                ? slingShot(
                      other.range,
                      false,
                      tileLight(s) - 0.5,
                      s.cloud === 2,
                      protection,
                      f.cover ? (f.coverLevel??0.5) : 0,
                      shot.range,
                  ).chance
                : meleeChance(protection, tileLight(s) - 0.1);
            const atk = shot ?? a.attack ?? foeAttack(a.kind, a.pack);
            npcEffects(s,a,atk,roll);
            wearWeapon(a,atk.name);
            if (roll() > chance*(a.blinded?0.35:1)) { settleShot(s,fired,s,false,undefined,roll); return; }
            const wound = woundLevel(atk.cut, atk.blunt, a.weak ? 0.25 : 0.5, roll);
            const site=hitSite(wound.cut,wound.blunt,roll);
            const hit=protectedHit(s,site,wound.cut,wound.blunt,atk.penetration,1+trait(s,'DefDmgMult',skills));
            if (hit.broken) log.push(hit.broken);
            const damage = Math.round(100 * (hit.cut + hit.blunt));
            const injury = damage>0 ? injure(s,site,hit.cut,hit.blunt) : undefined;
            settleShot(s,fired,s,true,hit.cut>0 && damage<s.health ? injury : undefined,roll);
            if (damage>0) {
                s.health = Math.max(0, s.health - damage);
                log.push((a.name ?? '另一名敌人') + '夹击，健康 -' + damage);
            }
        });
    }
    for (const uid of f.allies??[]) {
        const ally=s.roamers.find(a=>a.uid===uid && a.hp!==0 && key(a)===location(s));
        if (!ally || !foe || ally.sleepLeft) continue;
        const shot=ally.blinded?undefined:npcShot(ally,f.range);
        const attack=shot??ally.attack??foeAttack(ally.kind,ally.pack);
        if (f.range>attack.range) continue;
        plan(shot?'41':'33',leadership(ally),()=>{
            if (f.hp<=0 || ally.hp===0 || f.range>attack.range) return;
            exchangeDisease(s,ally,foe,f.range,roll);
            const fired=shot?expendAmmo(ally,shot):[];
            const raw=woundLevel(attack.cut,attack.blunt,0.5,roll);
            const hit=actorHit(foe,raw.cut,raw.blunt,attack.penetration??0,roll);
            wearWeapon(ally,attack.name);
            const damage=Math.round(100*(hit.cut+hit.blunt));
            f.hp-=damage;
            settleShot(s,fired,ally,true,f.hp>0&&hit.cut>0?foe:undefined,roll);
            log.push('援军造成 '+damage+' 点伤害');
        });
    }
    const round=f.round;
    for (const action of queue.sort((a,b)=>a.order-b.order || b.leader-a.leader)) {
        if (!s.health || !s.fight || f.round!==round) break;
        action.run();
    }
    if (!s.fight || f.round!==round) return talk;
    if (f.hp <= 0) {
        const home = f.home ?? location(s);
        if (!looter) s.defeated.push(home);
        if (dog) s.dogs = s.dogs.filter(d => d.home !== home);
        if (looter) removeActor(s,looter);
        s.fight = null;
        const loot = leaveLoot(s,location(s),looter ? remains(looter) : [{id:rival.corpse,n:1,x:0,y:0},...(dog?.embedded ?? [])]);
        s.message = rival.name + '倒下了。' + (loot ? '战利品留在地上。' : '地面已满，整理后可领取剩余物品。');
        return;
    }
    if (kind===8 && looter && response==='29' && roll()<escapeChance(s,looter,f)) {
        const dest=escapeTile(s,{x:f.origin[0],y:f.origin[1]},passable);
        if (dest) {
            Object.assign(looter,dest,{hp:f.hp,activity:'逃跑'});
            s.fight=null;
            s.message='鹿逃出了视野。';
            return;
        }
    }
    if (looter && profile(looter.creature??2)?.human && f.visible && !f.yielding && f.round%3===0) {
        f.offer=s.health<25?'surrender':f.hp<25?'peace':priorOpinion>=0&&profile(looter.creature??2)?.events.length?'talk':undefined;
        if (f.offer) log.push({surrender:'对方要求你投降',peace:'对方提议停战',talk:'对方希望交谈'}[f.offer]);
    }
    if (foe) foe.hp=f.hp;
    s.message = log.join(' · ');
    f.choice = '';
    f.round++;
}
