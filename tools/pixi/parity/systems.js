import {exposure} from '../climate';
import {inventoryAt,trade} from '../economy';
import {transferCamp} from '../camp';
import {startingWorld, removeGear, freshWorld, ground, equip, moveStack, shelter, slotsByItem, itemAttackModes, attackModes} from '../exploration';
import {loadedShots, cycleShot, rangedMode, resolve, protectedHit, encounter, meleeMode, moves, threatOf} from '../combat';
import {learnRecipe} from '../crafting';
import {has, startingRecipes, applyCondition, triggerAt, enterPlace, removePlotCondition} from '../places';
import {trait} from '../traits';
import {sleepQuality} from '../needs';

export function systems(check) {
    const item = (id,n=1) => ({id,n,x:0,y:0});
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
