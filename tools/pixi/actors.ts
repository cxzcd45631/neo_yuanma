import type { World, AttackModeData } from './exploration';
import type { Roamer, Point } from './tracking';

type Row = Record<string,string>;
const factions = new Map<number,{name:string, opinions:Map<number,number>}>();
const creatures = new Map<number,Row>();
const bodies = new Map<number,string>();
const sources:Row[]=[];
const pairOpinion=new Map<string,number>();
export const moveRows=new Map<string,Row>();
const attacks = new Map<number,AttackModeData>();
export const actions = new Map<string,{order:number,min:number,max:number,trip:number,priority:number,fatigue:number,chance:number,pursues:boolean}>();

export function initActors(groups:Row[],types:Row[],regions:Row[],loot:Row[],moves:Row[],conditions:Row[],modes:Map<number,AttackModeData>) {
    sources.length=0;
    for (const row of groups) {
        const opinions=new Map<number,number>();
        for (const pair of (row.dictFactions||'').split(',')) {
            const [id,value]=pair.split('=');
            if (value) opinions.set(+id,+value);
        }
        factions.set(+row.id,{name:row.strName,opinions});
    }
    for (const row of types) creatures.set(+row.id,row);
    for (const row of loot) bodies.set(+row.id,(row.aTreasures||'').split('x')[0]);
    for (const row of regions) if (+row.nX>=0) sources.push(row);
    for (const [id,mode] of modes) attacks.set(id,mode);
    const reputation=new Map<number,number>();
    for (const r of conditions) {
        const m=/^ChangeFactionRep=(-?\d+)$/.exec(r.aEffects||'');
        if (m) reputation.set(+r.id,+m[1]);
    }
    for (const r of moves) if (r.strID) {
        moveRows.set(r.strID.split('.')[1],r);
        let change=0;
        for (const m of (r.vPairConditions||'').matchAll(/\[(-?\d+),/g))
            change+=reputation.get(+m[1]) ?? 0;
        pairOpinion.set(r.strID.split('.')[1],change);
    }
    for (const r of moves) if (r.strID) actions.set(r.strID.split('.')[1],{order:+r.fOrder,min:+r.nMinRange,max:+r.nMaxRange,
        trip:tripFactor(r.vPairConditions),pursues:!!(+r.bApproach || +r.bOffense || +r.bPosition),priority:+r.fPriority,fatigue:+r.fFatigue,chance:+r.fChance});
}
function tripFactor(value:string) {
    const rule=/\[159,(\d),([\d.]+)\]/.exec(value);
    return rule ? rule[1]==='3'?1:+rule[2] : 0;
}
export function profile(id:number) {
    const r=creatures.get(id);
    if (!r) return;
    const faction=+r.nFaction;
    const attackModes=(r.vAttackModes||'').split(',').map(n=>attacks.get(+n)).filter(m=>m!==undefined);
    const attack=attackModes.find(m=>m.type===0);
    return {faction,activities:(r.vActivities||'').split(',').filter(Boolean),
        base:(r.vBaseConditions||'').split(',').filter(v=>v.endsWith('=1')).map(v=>+v.split('=')[0]), moves:+r.nMovesPerTurn, name:r.strNamePublic || r.strName, image:r.strImg,
        events:(r.vEncounterIDs||'').split(',').map(Number).filter(Boolean),
        human:(r.vBaseConditions||'').split(',').some(c=>c.startsWith('151=')),
        corpse:bodies.get(+r.nCorpseID),treasure:r.nTreasureID,attack,attackModes};
}
export function relation(id:number,target=0) {
    const p=profile(id);
    return factions.get(p?.faction ?? id)?.opinions.get(target) ?? (p?.human ? 0 : -100);
}
export function leadership(a:Roamer) {
    return a.leader??=Math.random();
}
export function attitude(a:Roamer,target:number) {
    return a.opinions?.[target] ?? relation(a.creature??a.kind,target);
}
// Snapshot groups before movement. A sleeping member neither leads nor exchanges reports.
export function coordinate(actors:Roamer[]) {
    const leaders=new Map<Roamer,Roamer>();
    const groups=new Map<string,Roamer[]>();
    for (const a of actors) {
        if (a.hp===0 || a.sleepLeft) continue;
        const id=a.creature??a.kind;
        const key=[a.x,a.y,profile(id)?.faction??id].join(',');
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key)!.push(a);
    }
    for (const group of groups.values()) {
        if (group.length<2) continue;
        group.sort((a,b)=>leadership(b)-leadership(a));
        const leader=group[0];
        for (const a of group.slice(1)) {
            leaders.set(a,leader);
            const weight=leadership(leader)/(leadership(leader)+leadership(a)||1);
            a.opinionDelta=(a.opinionDelta??0)*(1-weight)+(leader.opinionDelta??0)*weight;
            for (const id of factions.keys()) {
                (a.opinions??={})[id]=attitude(a,id)*(1-weight)+attitude(leader,id)*weight;
            }
        }
    }
    // Adjacent awake scouts share a leader without merging distant groups.
    for(const a of actors){
        if(leaders.has(a)||a.sleepLeft||a.hp===0||a.blinded)continue;
        const faction=profile(a.creature??a.kind)?.faction??a.kind;
        const leader=actors.find(b=>!b.sleepLeft&&b.hp!==0&&!b.blinded&&distance(a,b)===1&&
            (profile(b.creature??b.kind)?.faction??b.kind)===faction&&leadership(b)>leadership(a));
        if(leader)leaders.set(a,leader);
    }
    return leaders;
}
export function standing(s:World,id:number) {
    const faction=profile(id)?.faction ?? id;
    return relation(id)+(s.plot?.factionGlobalRep?.[faction] ?? 0);
}
export function opinion(s:World,a:Roamer) {
    const id=a.creature??a.kind;
    return standing(s,id)+(s.plot?.factionRep?.[profile(id)?.faction??id]??0)+(a.opinionDelta ?? 0);
}
// CombatPair.ChangeFactionRep is shared by members of the target faction on this hex.
export function react(s:World,target:Roamer,move:string) {
    const delta=pairOpinion.get(move);
    if (!delta) return;
    const faction=profile(target.creature ?? target.kind)?.faction;
    for (const a of s.roamers) {
        if (a.x!==target.x || a.y!==target.y || profile(a.creature ?? a.kind)?.faction!==faction) continue;
        a.opinionDelta=(a.opinionDelta ?? 0)+delta;
        if (delta<0) a.peace=false;
    }
}
export function friendly(s:World,a:Roamer) {
    return a.peace || opinion(s,a)>0;
}
export function affiliation(s:World,a:Roamer) {
    const id=a.creature ?? a.kind;
    const group=factions.get(profile(id)?.faction ?? id);
    const personal=s.plot?.factionRep?.[profile(id)?.faction??id]??0;
    return (group?.name ?? '')+(personal?' · 个人关系 '+(personal>0?'+':'')+personal:'')+' · '+(a.peace?'停战':friendly(s,a)?'友好':opinion(s,a)<0?'敌对':'中立');
}
// DataHandler.GetRandomCreature uses inverse squared hex distance. At a
// source itself only coincident sources participate, avoiding Infinity/Infinity.
export function distance(a:Point,b:Point) {
    const dx=Math.abs(2*(a.x-b.x)+(a.y&1)-(b.y&1));
    return Math.max(dx,(dx+Math.abs(a.y-b.y))/2);
}
export function regionalSource(pos:Point,roll=Math.random) {
    const rows=sources.map(row=>({row,d:distance(pos,{x:+row.nX,y:+row.nY})}));
    const atSource=rows.some(v=>!v.d);
    const pool=rows.filter(v=>!atSource || !v.d)
        .map(({row,d})=>({row,weight:+row.fWeight/(d*d || 1)}))
        .sort((a,b)=>b.weight-a.weight);
    let pick=roll()*pool.reduce((sum,r)=>sum+r.weight,0);
    const row=(pool.find(r=>(pick-=r.weight)<0) ?? pool[0])?.row;
    return row ? {id:+row.nCreatureID,minimum:+row.nMin,count:Math.floor(+row.nMin+roll()*+row.nMax)} : {id:2,count:1,minimum:1};
}
export function makeActor(pos:Point,id:number):Roamer {
    const p=profile(id)!;
    return {...pos,leader:Math.random(),home:{...pos},creature:id,kind:id===8?8:2,activity:'观察',hp:60,
        name:p.name,image:p.image,corpse:p.corpse,moves:p.moves,attack:p.attack};
}
