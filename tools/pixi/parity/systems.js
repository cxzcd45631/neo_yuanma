import {exposure} from '../climate';
import {inventoryAt,trade} from '../economy';
import {transferCamp} from '../camp';
import {metabolism, startingWorld, removeGear, freshWorld, ground, equip, moveStack, shelter, slotsByItem, itemAttackModes, attackModes} from '../exploration';
import {extractProjectile, skirmish, loadedShots, cycleShot, rangedMode, resolve, protectedHit, encounter, meleeMode, moves, threatOf} from '../combat';
import {learnRecipe} from '../crafting';
import {expirePlotConditions, has, startingRecipes, applyCondition, triggerAt, enterPlace, removePlotCondition} from '../places';
import {trait} from '../traits';
import {sleepQuality} from '../needs';

export function systems(check) {
    const item = (id,n=1) => ({id,n,x:0,y:0});
    const reload=s=>JSON.parse(JSON.stringify(s));
    for (const [id,event,flag,pos] of [[14,1740,640,[56,193]],[131,1877,710,[57,192]]]) {
        const s=Object.assign(freshWorld(),{x:57,y:192});
        applyCondition(s,flag);
        enterPlace(s,triggerAt(s,id));
        enterPlace(s,1);
        const back=Object.assign(reload(s),{x:57,y:192});
        check('arrival/gate/'+id,[s.x,s.y,s.plot.active,triggerAt(back,id)],[...pos,false,event]);
        back.turn=back.plot.flags[flag];
        expirePlotConditions(back);
        check('arrival/reopen/'+id,triggerAt(back,id),0);
    }
    for (const [id,flags,path] of [[110,[554,564,565],[1452]],[127,[554],[1500]],[128,[554,565],[1528,1529,1435]],[129,[551,554],[]]]) {
        const s=Object.assign(freshWorld(),{x:26,y:104});
        for (const flag of flags) s.plot.flags[flag]=-1;
        const steps=[triggerAt(s,id,4),...path];
        check('arrival/tribe/'+id,steps.every(n=>enterPlace(s,n)),true);
        enterPlace(s,1);
        const back=reload(s);
        check('arrival/exit/'+id,[back.health===0,back.y,back.plot.queue.includes(192),back.plot.active],
            [id===110,id===129?110:104,false,false]);
    }
    for (const [rent,renew,cost,camp] of [[2215,2222,20,11],[2216,2227,45,12],[2217,2230,120,13]]) {
        const s=Object.assign(freshWorld(),{x:58,y:197});
        s.plot.money=cost-1;
        check('lease/short/'+rent,enterPlace(s,rent),false);
        s.plot.money=cost*2;
        s.camps['58,197']={selected:0,sites:[{id:1,items:[item('13.0')]}]};
        enterPlace(s,rent);
        enterPlace(s,1);
        check('lease/start/'+rent,[s.plot.money,s.shelters['58,197'],ground(s).some(a=>a.id==='13.0'),triggerAt(s,133,4)],[cost,camp,true,0]);
        s.turn+=24;
        expirePlotConditions(s);
        const back=reload(s);
        check('lease/expired/'+rent,triggerAt(back,133,4),2219);
        for (const n of [2219,2221,renew,1]) enterPlace(back,n);
        check('lease/renew/'+rent,[back.plot.money,has(back,818),back.plot.flags[817],back.camps['58,197'].sites.length],[0,false,back.turn+24,1]);
        back.turn+=24;
        expirePlotConditions(back);
        enterPlace(back,2220);
        enterPlace(back,1);
        check('lease/exit/'+rent,[back.y,has(back,818),has(back,827),triggerAt(back,133,4)],[198,false,false,0]);
    }
    for (const [values,ids] of [
        [{diarrhea:2,vomiting:2,choleraLate:2},[65,66,41]],
        [{choleraSevere:2},[42]], [{energy:35,searchAllergy:1},[7,621]],
        [{core:101},[570]],[{core:103},[13]],[{core:107},[14]],[{core:94},[12]],
    ]) {
        const sample=flags=>{
            const s=Object.assign(freshWorld(),{front:135,cloud:0},values);
            for (const id of flags) s.plot.flags[id]=s.turn+1;
            const quality=sleepQuality(s,0);
            metabolism(s,1,false,false);
            exposure(s,0,'room',[]);
            return [s.food,s.water,s.core,quality];
        };
        check('overlap/'+ids,sample(ids),sample([]));
    }
    const shotPatient=freshWorld();
    shotPatient.roamers=[{x:20,y:164,kind:2,home:{x:20,y:164},hp:100,hostile:true,pack:[item('31.0')]}];
    shotPatient.fight={...encounter([20,164],2),home:'20,164',visible:true,choice:'wait',range:2};
    resolve(shotPatient,[],()=>0.1);
    const saved=reload(shotPatient);
    const wound=saved.wounds.find(w=>w.embedded?.length);
    check('shot/shotPatient',[saved.roamers[0].pack.length,wound?.embedded[0].id],[0,'31.0']);
    if (wound) {
        extractProjectile(saved,wound);
        extractProjectile(saved,wound);
        check('shot/extract',[wound.embedded.length,ground(saved).filter(a=>a.id==='31.0').length],[0,1]);
    }
    const duel=freshWorld();
    duel.dogs=[{x:20,y:164,home:'20,164',hp:100}];
    duel.gear['手持']='31.0';
    duel.components['手持']=[item('13.0')];
    duel.fight={...encounter([20,164]),home:'20,164',hp:100,visible:true,choice:'41',range:2};
    resolve(duel,['91.16'],()=>0.01);
    const spears=s=>Object.values(s.ground).flat().filter(a=>a.id==='31.0');
    check('shot/living',[duel.dogs[0].embedded?.[0].condition,spears(duel).length],[0.91,0]);
    duel.fight.choice='31';
    resolve(duel,[],()=>0.01);
    check('shot/escape',[!!duel.fight,duel.dogs[0].embedded?.length],[false,1]);
    for (const full of [false,true]) {
        const s=reload(duel);
        if (full) s.ground['20,164']=Array.from({length:580},(_,i)=>({...item('13.0'),x:i%20,y:Math.floor(i/20)}));
        s.fight={...encounter([20,164]),home:'20,164',hp:1,visible:true,choice:'33',range:1};
        resolve(s,[],()=>0.4);
        const pending=(s.plot.pendingByLocation['20,164']??[]).filter(a=>a.id==='31.0');
        check('shot/reload/'+full,[s.dogs.length,spears(s).length,pending.length,(pending[0]??spears(s)[0])?.components?.[0].id],[0,+!full,+full,'13.0']);
    }
    for (const hit of [false,true]) {
        const s=freshWorld();
        const a={x:20,y:164,kind:2,pack:[item('31.0')]};
        const b={x:22,y:164,kind:2,hp:100};
        skirmish(s,a,b,()=>hit?0.01:0.99);
        check('shot/npc/'+hit,[a.pack.length,b.embedded?.length??0,spears(s).length],[0,+hit,+!hit]);
    }
    for (const [id,event,x,y,flags] of [
        [14,1740,57,192,[640]], [131,1877,57,192,[710]], [133,2219,58,197,[818]],
        [16,1764,20,164,[546,565]], [116,1761,20,164,[546,114]],
        [110,1526,26,104,[554,564,565]], [127,192,26,104,[554,412]],
        [128,1527,26,104,[554,565]], [129,1531,26,104,[551,554]],
    ]) {
        const world=Object.assign(freshWorld(),{x,y});
        check('new/locked/'+id,triggerAt(world,id,4),0);
        for (const flag of flags) world.plot.flags[flag]=-1;
        check('new/event/'+id,triggerAt(world,id,4),event);
        if (x===26) check('new/terrain/'+id,triggerAt(world,id,3),0);
    }
    for (const roll of [0.01,0.99]) {
        const thrower=freshWorld();
        thrower.gear['手持']='31.0';
        thrower.components['手持']=[item('13.0')];
        thrower.fight={...encounter([20,164]),visible:true,choice:'41',range:2};
        resolve(thrower,['91.16'],()=>roll);
        const drops=Object.values(thrower.ground).flat().filter(a=>a.id==='31.0');
        check('new/throw/'+roll,[!!thrower.gear['手持'],drops.length,drops[0]?.components?.[0].id,drops[0]?.condition],[false,1,'13.0',0.91]);
    }
    const crowd=freshWorld();
    applyCondition(crowd,391);
    applyCondition(crowd,559);
    check('new/summon',crowd.roamers.map(a=>[a.creature,a.x,a.y]),[[6,20,164],[17,20,164]]);
    while (crowd.roamers.length<66) crowd.roamers.push({...crowd.roamers[0]});
    applyCondition(crowd,391);
    check('new/cap',crowd.roamers.length,66);
    const patient=freshWorld();
    patient.blood=24;
    patient.immunity=77;
    applyCondition(patient,352);
    applyCondition(patient,857);
    check('new/transfusion',[patient.blood,patient.immunity],[100,72]);
    applyCondition(patient,225);
    check('new/good',has(patient,862),true);
    applyCondition(patient,230);
    check('new/neutral',has(patient,861),true);
    removePlotCondition(patient,225);
    applyCondition(patient,228);
    check('new/evil',has(patient,863),true);
    const stripped=startingWorld();
    stripped.pack.push(item('86.8',4));
    stripped.gear['载具']='3.0';
    stripped.loaded['载具']=[item('4.2')];
    applyCondition(stripped,489);
    check('new/drop-cargo',[!!stripped.gear['载具'],ground(stripped)[0]?.inside?.[0]?.id], [false,'4.2']);
    applyCondition(stripped,400);
    check('new/drop-all',[stripped.gear['项链'],stripped.pack.length,ground(stripped).find(a=>a.id==='5.5')?.inside?.[0]?.n],['88.0',0,4]);
    const archer=freshWorld();
    archer.gear['手持']='28.0';
    archer.loaded['手持']=[item('10.4'),item('10.5')];
    archer.fight={...encounter([20,164]),range:5,visible:true,choice:'41'};
    check('new/shots',loadedShots(archer),[23,24]);
    cycleShot(archer);
    check('new/switch',[archer.fight.choice,rangedMode(JSON.parse(JSON.stringify(archer))).ammo[0].id],['','10.5']);
    archer.loaded['手持'].pop();
    check('new/fallback',rangedMode(archer).ammo[0].id,'10.4');
    const guard=freshWorld();
    guard.gear={'护甲':'78.2'};
    const hit=(site,p)=>{
        const h=protectedHit(guard,site,1,0.2,p);
        return [h.cut,h.blunt];
    };
    check('new/blocked',hit('上胸部',1),[0,0]);
    check('new/uncovered',hit('头部',1),[1,0.2]);
    check('new/penetrate',hit('上胸部',4),[0.25,0.15]);
    check('new/wear',guard.condition['护甲']<1,true);
    guard.gear['头巾']='102.5';
    check('new/helmet',hit('头部',4),[0,0.2]);
    delete guard.gear['头巾'];
    check('new/unhelmet',hit('头部',4),[1,0.2]);
    const player=startingWorld();
    check('new/amulet',[player.gear['左手腕'],triggerAt(player,8),triggerAt(freshWorld(),8)],['89.0',0,0]);
    const pass=item('89.1');
    ground(player).push(pass);
    equip(player,pass);
    check('new/wrist',[player.gear['左手腕'],player.gear['右手腕']],['89.0','89.1']);
    removeGear(player,'项链',false);
    check('new/haunt',triggerAt(player,8),5);
    check('new/spawn',enterPlace(player,5),true);
    check('new/once',[triggerAt(player,8),triggerAt(player,130)],[0,0]);
    removePlotCondition(player,567);
    check('new/return',triggerAt(player,130),1534);
    equip(player,ground(player).find(a=>a.id==='88.0'));
    check('new/safe',triggerAt(player,130),0);
    const s = freshWorld();
    for (const [id,name,reach] of [['31.0','尖锐长矛戳刺',3],['21.3','菜刀',1],['60.1','枪托',1]]) {
        const a = item(id);
        ground(s).push(a);
        check('new/equip/'+id,equip(s,a),true);
        s.fight = {...encounter([s.x,s.y]),visible:true,range:reach};
        check('new/melee/'+id,[meleeMode(s).name,moves(s.fight,s).includes('33')],[name,true]);
        s.fight.range++;
        check('new/reach/'+id,moves(s.fight,s).includes('33'),false);
    }
    for (const [id,ids] of itemAttackModes) {
        if (slotsByItem[id] !== '手持') continue;
        const mode = ids.map(i=>attackModes.get(i)).find(m=>m?.type===0);
        if (!mode) continue;
        const world=freshWorld();
        world.gear['手持']=id;
        check('new/weapon/'+id,[meleeMode(world).name,threatOf(world)],[mode.name,mode.morale]);
    }
    const a = {...item('86.8',3),notes:['A','B','C']};
    const bag = [{...item('5.3'),inside:[a]}];
    const before=JSON.stringify(bag);
    check('new/full',moveStack(a,bag[0].inside,bag,[1,1],undefined,undefined,1),false);
    check('new/rollback',JSON.stringify(bag),before);
    check('new/lift',moveStack(a,bag[0].inside,bag,true,undefined,undefined,1),true);
    check('new/notes',[bag[0].inside[0].n,bag[0].inside[0].notes,bag[1].n,bag[1].notes],[2,['B','C'],1,['A']]);
    const market=Object.assign(freshWorld(),{x:57,y:194});
    const site=shelter(market).site;
    const pile={...item('86.6',5),notes:['1','2','3','4','5']};
    ground(market).push(pile);
    inventoryAt(market).length=0;
    check('new/camp',transferCamp(market,site,pile,2),true);
    check('new/sale',!trade(market,false,'地面',pile,1),true);
    check('new/ledger',[site.items[0].notes,inventoryAt(market)[0].notes,pile.notes],[['1','2'],['3'],['4','5']]);
    const room=Object.assign(freshWorld(),{front:60,cloud:0,core:98.6});
    applyCondition(room,816);
    exposure(room,0,'room',[]);
    check('new/ac',room.core,98.6);
    removePlotCondition(room,816);
    exposure(room,0,'room',[]);
    check('new/outside',room.core<98.6,true);
    const w=freshWorld();
    startingRecipes(w,[]);
    check('new/basic',[w.knownRecipes.includes('1'),w.knownRecipes.includes('25')],[true,false]);
    startingRecipes(w,['91.1']);
    applyCondition(w,829);
    check('new/skill',w.knownRecipes.filter(id=>id==='25').length,1);
    const t=freshWorld();
    learnRecipe(t,'71');
    check('new/hidden',JSON.parse(JSON.stringify(t)).knownRecipes,['6']);
    const awareness=shelter(w).awareness;
    const quality=sleepQuality(w,0);
    applyCondition(w,351);
    check('new/sedation',[shelter(w).awareness-awareness,sleepQuality(w,0)-quality],[-0.5,0.8]);
    applyCondition(w,195);
    applyCondition(w,195);
    check('new/concussion',[trait(w,'m_fDefense'),trait(w,'fMovesPerTurnModifier')],[-0.12,-2]);
    w.turn+=8;
    check('new/expiry',shelter(w).awareness,awareness);
}
