import {systems} from './systems';
import {ecology} from './ecology';
import {dynamic} from './dynamic';
import {checkRoundtwo} from './roundtwo';
import {longrun} from './longrun';
import {journey} from './journey';
import {progression} from './progression';
import {checkShops} from './shops';
import {checkActors} from './actors';
import {checkTraits} from './traits';
import {checkPlaces} from './places';
import {checkSurvival} from './survival';
import {checkMedical} from './medical';
import {checkCamps} from './camps';
import {checkEquipment} from './equipment';
import {checkCatalog} from "./catalog";
import catalog from "./catalog.json";
import {checkSearch} from './search';
import { replay } from "./replay";
import {initData} from '../story';
import {book, craft, planRecipe, slotsByItem, wear, useGear, mass, searchStats, freshWorld, kinds, ground, insert, drawLoot, siteTable, search, sites, advance, openLockedSearch, initializeTerrainGround} from '../exploration';
import {weaponMorale, moraleMargin, adversaries, foeAttack, strike, meleeChance, defense, tactics, decide, slingShot, encounter, resolve} from '../combat';
import {exposure, sky} from '../climate';
import {slots,bone,fracture,painStage,painMorale,unconscious,updateShock,injure, pain, treat, tickWound, recover} from '../medicine';
import {consume, decay, illness} from '../provisions';
import {heading, ring, species, patrol, takeStep, arrivalScent, fieldAction, inspect, movementCost, canDetect, visibility, fieldOfView, distance, key} from '../tracking';

window.compare = async (r, stages) => {
    await initData();
    const checks = [];
    function check(name, actual, expected) {
        const equal = (a,b) => typeof b === 'number' ? Math.abs(a-b)<1e-7 :
            Array.isArray(b) ? Array.isArray(a) && a.length===b.length && b.every((v,i)=>equal(a[i],v)) : a===b;
        checks.push({name,actual,expected,ok:expected!==undefined && equal(actual,expected)});
    }
    check('complete',r.done,true);
    checkMedical(check);
    checkSurvival(check);
    journey(check);
    journey(check, undefined, 'strong');
    journey(check, undefined, 'fatal');
    longrun(check);
    dynamic(check);
    checkRoundtwo(check);
    systems(check);
    ecology(check);
    checkPlaces(check);
    checkTraits(check);
    checkActors(check);
    progression(check);
    checkShops(check);
    // A truncated capture must not silently reduce the number of comparisons.
    for (const [group,count] of [['strike',4],['guard',2],['decision',2],['drops',4],['recipe',27],['gear',7],['search',32],['sling',6],['decay',5],['move',1]]) {
        if (Object.keys(r).filter(k=>k.startsWith(group+'/')).length<count)
            throw Error('Missing reference events: '+group);
    }
    const tile = '20,164';
    const world = () => ({...freshWorld(),front:45,cloud:0});
    checkSearch(world,check);
    checkCamps(world,check);
    check('woundSlots',slots.map(([id,site,,prob])=>[id,prob,bone(site)?0.67:1]),r.woundSlots);
    const patient=world();
    const arm=injure(patient,'左臂',0,0.75);
    check('armBlow',[arm.blunt,arm.bleed,pain(patient)/100],r.armBlow);
    if (!fracture(arm) || treat(patient,'22.0')) throw Error('Splint failed');
    tickWound(arm,r.armSplint[1]);
    check('armSplint',[arm.splinted,arm.blunt],[r.armSplint[0],r.armSplint[2]]);
    const shock=world();
    for (const remaining of [0.8,0.6,0.3,0.24,0.9]) {
        const amount=(1-remaining)*100;
        updateShock(shock,amount);
        const stage=painStage(amount);
        const event='shock/'+remaining;
        const out=unconscious(shock);
        check(event,[stage===1,stage===2,stage===3,shock.knockedOut,out],r[event].slice(0,5));
        if (!out) check(event+'/morale',painMorale(amount),r[event][5]);
    }
    advance(shock,'wait');
    if (unconscious(shock) || !shock.ap) throw Error('Expected recovery after shock');
    for (const [id,name] of Object.entries({1:'拳头',7:'爪子',11:'撬棍',22:'玻璃小刀',34:'弹弓'}))
        check('morale/'+id,weaponMorale[name],r['morale/'+id]);
    const duelState=world();
    duelState.gear['手持']='21.0';
    duelState.fight={...encounter([20,164]),range:1,hp:20};
    if (moraleMargin(duelState,[],false,()=>0.5)>=0 || moraleMargin(duelState,[],true,()=>0.5)<=0)
        throw Error('Courage should affect a close duel');
    const looterDuel=world();
    looterDuel.fight={...encounter([20,164],2),visible:true,range:1};
    if (moraleMargin(looterDuel,[],false,()=>0.5)<0 || moraleMargin(looterDuel,[],false,()=>0.5,true)>=0)
        throw Error('Timidity should affect a looter duel');
    check('clock',r.clock.map((_,i)=>sky({...world(),turn:i+19}).period),r.clock);
    for(const hour of [6,12,22]) {
        const [vision,min,coords]=r['sight/'+hour];
        const [x,y]=coords[0];
        const field=fieldOfView({x,y},sky({...world(),turn:hour-5}).period,vision,min,p=>{
            const row=r.terrainSample[key(p)];
            return row && {nVizLimiter:row[0],nVizIncrease:row[1],vLightLevels:row[2]};
        });
        check('sight/'+hour,[...field].sort(),coords.map(c=>c.join(',')).sort());
    }
    for(const temp of [20,55]) {
        const [air,precip,description]=r['weather/'+temp];
        check('weather/'+temp,sky({...world(),front:air,cloud:precip?2:0}).weather,
            /雪|雹/.test(description)?'雪':'雨');
    }
    for(const name of ['cold/0/false','cold/37/false','cold/25/false','cold/0/true','hot','rewarm']) {
        const s=world();
        if(name.includes('/37/')) s.gear['外套']='78.7';
        if(name.includes('/25/')) s.fires[tile]=2.5;
        if(name.endsWith('true')) s.cloud=2;
        if(name==='hot') s.front=120;
        if(name==='rewarm') Object.assign(s,{core:94,front:90});
        exposure(s,0,tile,[]);
        check(name,s.core,r[name][2]??r[name]);
    }
    for(const [name,expected] of Object.entries(r)) {
        const [group,id,...ids]=name.split('/');
        const s=world();
        if(group==='sling') {
            const [allowed,frequency,defense,light,cover,wet,trained,seen]=expected;
            const shot=slingShot(+id,trained,light,wet,defense,cover);
            check(name+'/range',shot.allowed,allowed);
            const chance=seen?shot.chance:1;
            checks.push({name:name+'/accuracy',actual:chance,expected:frequency,
                ok:Number.isFinite(cover) && Math.abs(chance-frequency)<0.05});
        }
        if(group==='gear') {
            const slot=slotsByItem[id];
            s.gear[slot]=id;
            useGear(s,slot);
            const used=s.condition[slot]??1;
            wear(s,slot,kinds[id].hour);
            check(name,[mass({id,n:1}),used,s.condition[slot]??1],expected);
        }
        if(group==='search') {
            s.site=({50:'Apt02',53:'Office01',55:'Forest01',58:'Garage01'})[id];
            s.tools=ids[1]==='none'?[]:ids[1].split('+');
            s.pack=s.tools.map((id,x)=>({id,n:1,x,y:0}));
            const [light,min,coeff,loot,accident,noise]=expected;
            const stats=searchStats(s,[],light,min,coeff);
            const percent=n=>Math.min(100,Math.max(0,Math.round(n*100)));
            check(name,[stats.loot,stats.safe,stats.quiet],[loot,1-accident,1-noise].map(percent));
        }
        if(group==='decay') {
            if(id==='97.0') {
                s.fires[tile]=2.5;
                exposure(s,0,tile,[]);
                check(name,s.fires[tile]/2.5,expected);
            } else {
                const stack={id,n:1};
                decay([stack],kinds);
                check(name,stack.condition,expected);
            }
        }
        if(group!=='recipe') continue;
        for(const input of ids) {
            if(input==='97.0') s.fires[tile]=2.5;
            else if(input==='97.1') s.fires[tile]=1/12;
            else if(!input.startsWith('91.') && !insert(ground(s),input,1,false)) throw Error(input);
        }
        const before = JSON.stringify([s.ap,s.fires,ground(s)]);
        if(id==='46') for (const a of ground(s)) a.condition=0.6;
        const fire=['1','2','33'].includes(id);
        const standard=book.find(entry=>entry.id===id);
        const skills=ids.filter(id=>id.startsWith('91.'));
        const plan=planRecipe(s,standard,skills);
        const error=plan ? craft(s,standard,plan,skills) : 'missing';
        if (error && JSON.stringify([s.ap,s.fires,ground(s)])!==before)
            throw Error('Rejected recipe changed resources: '+name);
        if(id==='46') check('craftedWear',ground(s).find(a=>a.id==='21.0')?.condition,r.craftedWear);
        const outputs=error?[]:fire?[s.fires[tile]<0.1?'97.1':'97.0']:
            ground(s).filter(a=>!ids.includes(a.id)).flatMap(a=>Array(a.n).fill(a.id));
        check(name,[!error,5-s.ap,outputs.sort()],[!!expected[1].length,expected[1].length?expected[0]:0,expected[1].sort()]);
    }
    const shooter=world();
    shooter.gear['手持']='29.0';
    shooter.pack=[{id:'86.8',n:2,x:0,y:0}];
    shooter.fight={...encounter([20,164]),visible:true,range:12,choice:'41'};
    resolve(shooter,[],()=>0.999);
    check('discharge',shooter.condition['手持'],r.discharge);
    if (shooter.fight.hp!==60 || shooter.pack[0].n!==1) throw Error('Miss should still consume ammo');
    shooter.fight.range=25;
    shooter.fight.choice='41';
    resolve(shooter,['91.16'],()=>0);
    check('trained',[shooter.fight.hp<60,shooter.condition['手持']],r.trained);
    const bag=world();
    bag.pack=[{id:'23.0',n:1,x:0,y:0}];
    check('pack',mass({id:bag.gear['背包'],n:1,inside:bag.pack}),r.pack);
    wear(bag,'背包',1);
    if (bag.pack.length || bag.gear['背包'] || ground(bag)[0]?.id!=='23.0')
        throw Error('Broken pack should leave its contents on the ground');
    const s=world();
    injure(s,'胸部');
    const w=s.wounds[0];
    check('window',[w.cut,w.bleed],[r.window[0],r.window[2]]);
    Object.assign(w,{cut:0.2,bleed:0.2,infection:0.1});
    const loss=tickWound(w,r.cut[4]);
    check('cut',[w.cut,w.infection,loss],r.cut.slice(1,4));
    treat(s,'4.2');
    const stopped=tickWound(w,r.cut[4]);
    check('dressing',[w.dressed,w.infection,stopped],r.dressing);
    treat(s,'98.1');
    check('wash',w.infection,r.wash);
    w.cut=1;
    const initial=pain(s);
    treat(s,'55.3');
    check('condition/171',[(initial-pain(s))/100,s.analgesic],[r['condition/171'][2]-0.4,r['condition/171'][4]]);
    s.wounds=[];
    s.enteritis=48;
    s.immunity=50;
    treat(s,'55.4');
    check('antibiotic',!!s.enteritis,r.antibiotic);
    check('condition/82',s.antibiotic,r['condition/82'][4]);
    recover(s,0.1,[]);
    check('immune gain',(s.immunity-50)/100-0.006,r['condition/82'][3]);
    s.wounds=[w];
    for(const id of ['98.2','98.1','101.6','101.13','101.8','101.12','55.3','55.4']) {
        const a={id,n:1};
        s.food=s.water=0;
        if(id.startsWith('55.')) { const error=treat(s,id); if(error) throw Error(error); }
        else consume(s,a,[a]);
        check('use/'+id,[s.food*1.68,s.water*0.72,!!s.enteritis,s.dirtyWater],r['use/'+id]);
    }
    check('condition/48',s.enteritis,r['condition/48'][4]);
    check('condition/77',s.poison,r['condition/77'][4]);
    // The SWF rolls a second gut infection independently when untreated water expires.
    const infected=structuredClone(s);
    for(let i=0;i<24;i++) {
        illness(s,[],()=>0.99);
        recover(s,0.1,[]);
        if (i<2) illness(infected,[],()=>0.1);
        if (i===1) check('afterHour',[s.exposures,infected.exposures].includes(r.afterHour[0])
            && s.dirtyWater===r.afterHour[1] && infected.dirtyWater===r.afterHour[1],true);
    }
    check('poison24',[!!s.poison,!!s.poisonLate,!!s.diarrhea,pain(s)>=30],r.poison24);

    const waiting=world();
    advance(waiting,'wait');
    check('base/hour',[(80-waiting.food)*r.base[0]/100,(80-waiting.water)*r.base[1]/100],r.base.slice(2,4));
    const ids = drops => drops.map(([id])=>id).sort();
    const resources = ids(drawLoot('153',()=>0));
    check('loot/153',resources,Object.keys(r['loot/153']).sort());
    for (const id of ['45','52']) {
        const supported=Object.keys(r['loot/'+id]).filter(id=>kinds[id]).sort();
        check('loot/'+id,[...new Set(ids(drawLoot(id,()=>0)))],supported);
    }
    // Compare observed supported IDs with a reproducible sample from the same table.
    let seed=17;
    const random=()=> (seed=seed*16807%2147483647)/2147483647;
    for (const [id,site] of Object.entries({50:'Apt02',53:'Office01',55:'Forest01',58:'Garage01'})) {
        const [table,observed]=r['drops/'+id];
        const actual=siteTable(site);
        const generated=new Set();
        for(let i=0;i<3000;i++) for(const [item] of drawLoot(actual,random)) generated.add(item);
        const supported=Object.keys(observed).filter(item=>kinds[item]);
        check('drops/'+id,[Number(actual),supported.length>0,supported.filter(item=>!generated.has(item))],
            [table,true,[]]);
    }
    for(const [id,name] of Object.entries({1:'拳头',7:'爪子',11:'撬棍',22:'玻璃小刀'})) {
        const [reach,mult,cut,blunt]=r['strike/'+id];
        const avg=strike(name,mult,()=>0.5);
        check('strike/'+id,[avg.reach,Math.abs(avg.cut-cut)<0.015,Math.abs(avg.blunt-blunt)<0.015],[reach,true,true]);
    }
    for(const [condition,move] of [[153,'43'],[154,'44']]) {
        const [delta,base,light,rate]=r['guard/'+condition];
        check('guard/'+condition,[defense[move],Math.abs(meleeChance(base+defense[move],light)-rate)<0.05],[delta,true]);
    }
    for(const [group,a,b] of [['approach','28','30'],['defend','43','44']]) {
        const [first,last,rate,costA,costB]=r['decision/90.'+a];
        let count=0;
        for(let i=0;i<2000;i++) if(decide(group,()=>(i+0.5)/2000)===b) count++;
        check('decision/'+group,[tactics[a].priority,tactics[b].priority,Math.abs(count/2000-rate)<0.05,
            tactics[a].fatigue,tactics[b].fatigue],[first,last,true,costA,costB]);
    }
    const forest=world();
    forest.site='Forest01';
    for (forest.y=160;forest.y<170;forest.y++) if(sites(forest).some(site=>site.key===forest.site)) break;
    const searchError=search(forest,['91.12'],()=>0.99);
    if(searchError) throw Error(searchError);
    check('forest search empty on missed roll',forest.found.length,0);
    const precision=world();
    precision.site='Garage01';
    const probability=searchStats(precision,[],1,0.5,0.333);
    check('search/probability-precision',probability.lootChance * 100 === probability.loot,false);
    const repeat=world();
    repeat.site='Cryo01';
    repeat.searchLocations[tile]=['103.11','103.11'];
    const firstError=search(repeat,[],()=>0.99);
    check('search/duplicate',[firstError === undefined,sites(repeat).length,repeat.ap],[true,1,4]);
    search(repeat,[],()=>0.99);
    check('search/exhausted',sites(repeat).length,0);
    const locked=world();
    locked.site='LockedGarage';
    locked.searchLocations[tile]=['103.10'];
    check('search/locked',!!search(locked,[],()=>0.5),true);
    locked.tools=['23.0'];
    locked.pack=[{id:'23.0',n:1,x:0,y:0}];
    check('search/open-crowbar',openLockedSearch(locked,[]),'');
    locked.tools=[];
    check('search/locked-again',!!openLockedSearch(locked,[]),true);
    const initialGround=world();
    initializeTerrainGround(initialGround);
    const before=JSON.stringify(ground(initialGround));
    initializeTerrainGround(initialGround);
    check('search/terrain-once',JSON.stringify(ground(initialGround)),before);
    const refresh=world();
    refresh.y=forest.y;
    const refreshTile=refresh.x+','+refresh.y;
    refresh.searchLocations[refreshTile]=[];
    refresh.searchUpdated[refreshTile]=refresh.turn;
    refresh.turn+=300;
    const originalRandom=Math.random;
    Math.random=()=>0;
    try { sites(refresh); } finally { Math.random=originalRandom; }
    check('search/hourly-locations',sites(refresh).length>0,true);
    const skilled=world();
    skilled.site='Cryo01';
    skilled.searchLocations[tile]=['103.11','103.11'];
    search(skilled,['91.1','91.4'],()=>0.5);
    check('search/skill-conditions',skilled.searchConditions.sort((a,b)=>a-b),[16,23]);
    const skilledAgain=world();
    skilledAgain.site='Cryo01';
    skilledAgain.searchLocations[tile]=['103.11'];
    skilledAgain.searchConditions=[16,23];
    search(skilledAgain,['91.1','91.4'],()=>0.5);
    check('search/skill-once',skilledAgain.found,repeat.found);
    const toolWear=world();
    toolWear.site='Garage01';
    toolWear.searchLocations[tile]=['103.9'];
    toolWear.tools=['23.0'];
    toolWear.pack=[{id:'23.0',n:1,x:0,y:0}];
    search(toolWear,[],()=>0.99);
    check('search/tool-wear',toolWear.pack[0].condition,0.999);
    const absent=world();
    absent.site='Garage01';
    absent.tools=['23.0'];
    const absentStats=searchStats(absent,[],1,0.5,1);
    absent.tools=[];
    check('search/missing-tool',searchStats(absent,[],1,0.5,1).loot,absentStats.loot);
    const lockpick=world();
    lockpick.site='Office01';
    lockpick.tools=['41.0'];
    lockpick.pack=[{id:'41.0',n:1,x:0,y:0}];
    const withoutSkill=searchStats(lockpick,[],1,0.5,1).loot;
    check('search/lockpicking-skill',searchStats(lockpick,['91.13'],1,0.5,1).loot-withoutSkill,40);
    const allergy=world();
    allergy.site='Garage01';
    allergy.searchLocations[tile]=['103.9'];
    allergy.tools=['23.0'];
    allergy.pack=[{id:'23.0',n:1,x:0,y:0}];
    const randoms=[0,0.99,0.99];
    search(allergy,[],()=>randoms.shift() ?? 0.99);
    check('search/allergy',[allergy.searchEvent,allergy.searchAllergy,pain(allergy),allergy.immunity],[1724,1,15,85]);
    advance(allergy,'wait');
    check('search/allergy-expiry',allergy.searchAllergy,0);

    // Integration checks for the modeled duel. Both guards can fail, neither
    // grants a damage bonus, and the same roll can beat dodge but not block.
    const duel=(choice,roll,ambush=false)=>{
        const state=world();
        state.fight={...encounter([20,164]),visible:true,range:1,choice,ambush,opening:ambush};
        resolve(state,[],()=>roll);
        return state;
    };
    const blocked=duel('44',0.5), dodged=duel('43',0.5);
    if (blocked.health!==100 || dodged.health>=100 || blocked.fight.opening || dodged.fight.opening)
        throw Error('Guard resolution');
    if (duel('44',0.2).health>=100 || duel('43',0.8).health!==100)
        throw Error('Guard should depend on the attack roll');
    const base=duel('33',0.5), hidden=duel('33',0.5,true);
    if (60-hidden.fight.hp!==2*(60-base.fight.hp)) throw Error('Ambush wound multiplier');
    const fight=world();
    fight.fight={...encounter([20,164]),visible:true,range:1,opening:true,ambush:true,choice:'33',hp:1};
    resolve(fight,[],()=>0.5);
    check('ambush/hit',fight.fight===null,r.ambush[1]);
    check('loot/396',ground(fight).map(a=>a.id),Object.keys(r['loot/396']));
    const u=world();
    fieldAction(u,'main_hide',[]);
    check('hide',[u.ap-5,visibility(u,[])-0.5,movementCost(1,u.hiding,false)],r.hide);
    fieldAction(u,'main_hide',[]);
    fieldAction(u,'main_run',[]);
    check('run',movementCost(1,false,u.running),r.run[0]);
    const runner=world();
    runner.ap=4;
    fieldAction(runner,'main_run',[]);
    const running=runner.running;
    takeStep(runner,{x:19,y:165},r.step[1],[]);
    check('step',[running,runner.ap,runner.reserve],[r.step[0],r.step[2],r.step[3]]);
    check('run/scent',runner.scents[key(runner)].strength+4/runner.movesPerTurn,r.run[1]);
    const [scent,moves,modifier]=r.movingFrom;
    check('step/scent',arrivalScent(scent+r.run[1]-r.base[5],4,moves+modifier),r.step[4]);
    u.scents[tile]={age:0,strength:8,to:{x:20,y:164}};
    fieldAction(u,'main_hidetracks',[]);
    check('mask',[u.scents[tile].strength,u.ap-5],r.mask);
    const v=world(), ap=[v.ap];
    fieldAction(v,'main_spy',[]);
    ap.push(v.ap);
    inspect(v,v,'平原');
    check('spyClick',[...ap,v.ap],r.spyClick.map(str=>Number(str.split(':')[1].split('/')[0])));
    v.scents[tile]={age:0,strength:8,to:{x:20,y:164}};
    for (const [name,cloud] of [['scentRain',2],['scentDry',0]]) {
        v.cloud=cloud;
        patrol(v,()=>true,false,[]);
        check(name,v.scents[tile].strength,r[name]);
    }
    check('distance',distance(v,{x:19,y:165}),r.distance);
    check('ambush/unseen',canDetect(0.5,1,0,0.5,5.5),r.ambush[0]);
    check('detected',canDetect(0.5,1,0,0.5,-4.5),r.detected);
    for (const [id,profile] of Object.entries(species)) {
        const sample=r['species/'+id];
        // Condition 51 can lower the base threshold by three at spawn.
        const threshold = profile.threshold - (sample[5] ? 3 : 0);
        check('species/'+id,[profile.moves,threshold,profile.tracks,profile.loots],sample.slice(0,4));
    }
    for (const [id,rival] of Object.entries(adversaries)) {
        const [nid,mode,range,cut,blunt,morale,smart,treasure,corpseId,body]=r['combatant/'+id];
        const avg=strike(rival.attack,0.5,()=>0.5);
        check('combatant/'+id,[rival.attack,avg.reach,avg.cut>0,avg.blunt>0,weaponMorale[rival.attack],rival.corpse],
            [mode,range,cut>0,blunt>0,morale,body]);
    }
    const rout=world();
    rout.roamers=[{x:20,y:164,kind:2,home:{x:20,y:164},activity:'跟踪',hp:1}];
    rout.fight={...encounter([20,164],2),home:'20,164',visible:true,range:1,opening:true,ambush:true,choice:'33',hp:1};
    resolve(rout,[],()=>0.5);
    check('looter/corpse',[rout.fight===null,rout.roamers.length,...ground(rout).map(a=>a.id)],
        [true,0,...Object.keys(r['loot/402'])]);
    check('looter/defeat',rout.message.startsWith('掠夺者倒下了') && rout.defeated.includes('20,164'),true);
    const spoils=world();
    spoils.roamers=[{x:20,y:164,kind:2,home:{x:20,y:164},activity:'跟踪',hp:1,
        pack:[{id:'86.1',n:2}],cargo:{id:'86.2',n:1,x:0,y:0}}];
    spoils.fight={...encounter([20,164],2),home:'20,164',visible:true,range:1,opening:true,ambush:true,choice:'33',hp:1};
    resolve(spoils,[],()=>0.5);
    check('looter/drops',ground(spoils).map(a=>a.id).sort(),['16.2','86.1','86.2']);
    const bare=foeAttack(2);
    check('looter/bare',[bare.name,bare.range,bare.morale,Math.abs(bare.blunt*0.25-r['strike/1'][3])<0.015],
        ['拳头',r['strike/1'][0],r['morale/1'],true]);
    const armed=foeAttack(2,[{id:'23.0',n:1}]);
    check('looter/weapon',[armed.name,armed.range,armed.morale,Math.abs(armed.blunt*0.25-r['strike/11'][3])<0.015],
        ['撬棍',r['strike/11'][0],r['morale/11'],true]);
    for(let dir=1;dir<=6;dir++) for(const reverse of [0,1]) {
        const name='heading/'+dir+'/'+reverse;
        const [x,y,tx,ty,exits,ax,ay]=r[name];
        const cells=[{x,y},...ring({x,y},1)];
        const dest=heading({x,y},{x:tx,y:ty},(i,j)=>cells.some((p,k)=>p.x===i&&p.y===j&&exits[k]),!!reverse);
        check(name,[dest.x,dest.y],[ax,ay]);
    }
    const [x,y,tx,ty,ax,ay]=r.chase;
    const dog={x,y,home:key({x,y}),memory:2,target:{x:tx,y:ty}};
    const chase={...world(),x:tx,y:ty-2,dogs:[dog],hiding:true};
    patrol(chase,()=>true,false,['91.2']);
    check('chase',[dog.x,dog.y],[ax,ay]);
    for(const k of Object.keys(r).filter(k=>k.startsWith('move/'))) {
        const [x,y,nx,ny,,allowed]=r[k];
        const d={x,y,home:key({x,y}),memory:0};
        const state={...world(),x:x+2,y,dogs:[d]};
        const visited=new Set();
        patrol(state,(x,y)=>{visited.add(key({x,y})); return true},false,[]);
        check(k,[distance({x,y},d),visited.has(key(d))],[distance({x,y},{x:nx,y:ny}),allowed]);
    }
    checkCatalog(catalog,check);
    checkEquipment(check);
    if(stages) {
        const original = Math.random;
        Math.random = () => 0.5;
        try { replay(stages,check); } finally { Math.random = original; }
    }
    return checks;
};
