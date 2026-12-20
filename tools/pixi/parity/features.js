import {lootUnconscious} from '../combat';
import {confiscate} from '../places';
import {mergePackages} from '../mods';
import {succeeds} from '../combat';
import {wear} from '../exploration';
import {restock} from '../economy';
import {markCamp,selectCamp,transferCamp} from '../camp';
import {advance,mapActivity,characterLayers} from '../exploration';
import {selectMusic} from '../soundtrack';
import {load} from '../engine';
import {cycleAttack,activeMode,switchOpponent} from '../combat';
import {transmit,progressDisease,syncTerrain,clearCombatConditions,statusRows} from '../places';
import {matchingYields,autoRecipe,productList} from '../crafting';
import {attackModes,removeGear} from '../exploration';
import {weaponEffects} from '../combat';
import {fileDetails,generateFinds} from '../devices';
import {price} from '../economy';
import {handWeapon,meleeMode,extractProjectile,npcShot} from '../combat';
import {settleWounds,usableHand} from '../medicine';
import {equipActor,craftForActor} from '../exploration';
import {soundKey} from '../use';
import {book} from '../crafting';
import {profile,opinion} from '../actors';
import {combatTick} from '../combat';
import {applyCondition} from '../places';
import {useItem,useResource,itemCue} from "../use";
import {tickOwned,hourlyEquipmentAndWeather} from "../exploration";
import {craft,planRecipe} from "../crafting";
import {injure,treat} from '../medicine';
import {emptyContainer,chooseLoadout,tendActor} from '../exploration';
import {lidTarget} from '../devices';
import {moves} from '../combat';
import {triggerAt} from '../places';
import {initData} from '../story';
import {freshWorld,insert,footprint,ground,moveStack,equip,swapHands,kinds,remains} from '../exploration';
import {actorHit,skirmish,encounter,resolve,protectedHit,engageGroup} from '../combat';
import {search,transferItem,shelter,battleRange} from '../exploration';
import {fieldAction,visibility,forbiddenTile,ring,patrol} from '../tracking';
import {consume,illness,feedRoamer} from '../provisions';
import {insertFound,sendFile,softwareVisible} from '../devices';
import {resolvePlace,beginPlace,enterPlace,expirePlotConditions,has,nextPlace,loseAllItems,dropEquipment} from '../places';
import {standing,affiliation} from '../actors';

window.features=async()=>{
    await initData();
    const results=[];
    const check=(name,ok)=>results.push([name,!!ok]);
    const item=(id,n=1)=>({id,n,x:0,y:0});
    {
        const w=freshWorld(),pos='20,164',site=shelter(w).site;
        selectCamp(w,w.camps[pos].selected);
        check('camp selection',structuredClone(w).campMarkers[pos]);
        markCamp(w);
        const thing=item('13.0');
        ground(w).push(thing);
        check('camp stash',transferCamp(w,site,thing) && w.campMarkers[pos]);
        check('empty camp',transferCamp(w,site,site.items[0]) && !w.campMarkers[pos]);
        w.energy=100;
        check('healthy map actions',!mapActivity(w,'rest')&&!mapActivity(w,'sleep'));
        injure(w,'左臂',0.2);w.energy=90;
        check('injured map actions',mapActivity(w,'rest')&&mapActivity(w,'sleep'));
        w.gear={'手持':'23.0','副手':'23.0'};
        check('slot sprites',characterLayers(w).join(',')==='Person.png,CreItmCrowbarHeldL.png,CreItmCrowbarHeldR.png');
        check('music cues',selectMusic('wild',()=>0)==='5_loopMapWild01' && selectMusic('wild',()=>0.8).includes('Explore') &&
            selectMusic('city',()=>0).includes('DMC') && selectMusic('death').includes('GameOver'));
        const target=uid=>({...encounter([20,164],2),uid});
        w.fight={...target('a'),others:[target('b'),target('c')]};
        switchOpponent(w,true);
        const last=w.fight.uid;
        switchOpponent(w);
        check('previous next wrap',last==='c'&&w.fight.uid==='a'&&w.fight.round===1);
    }
    {
        const w=freshWorld();
        w.gear={'手持':'23.0','副手':'13.0'};
        w.fight={...encounter([20,164]),visible:true,range:1,choice:'33'};
        cycleAttack(w,1);
        check('offhand mode',activeMode(w).name==='木棍' && !w.fight.choice && !moves(w.fight,w,[]).includes('47'));
        cycleAttack(w,-1);
        check('reverse mode',activeMode(structuredClone(w)).name==='撬棍');
        resolve(Object.assign(w,{fight:{...w.fight,choice:'wait'}}),[],()=>0.99);
        check('mode cooldown expires',!has(w,157));
        const group=freshWorld(),pair=uid=>({...encounter([20,164],2),uid,range:3,visible:true,foeRecovering:true});
        group.roamers=['a','b'].map(uid=>({uid,hostile:true,kind:2,hp:60,x:20,y:164,home:{x:20,y:164},pack:[]}));
        group.fight={...pair('a'),others:[pair('b')],choice:'29'};
        resolve(group,[],()=>0.99);
        check('withdraw from all',group.fight.range===4 && group.fight.others[0].range===4);
        group.fight.offer='peace';
        group.fight.foeRecovering=true;
        group.fight.choice='109';
        const offered=moves(group.fight,group,[]);
        resolve(group,[],()=>0.99);
        check('ignore ceasefire',offered.includes('109') && !offered.includes('28') && group.fight.range===3);
        group.fight.choice='10';
        group.fight.foeRecovering=group.fight.others[0].foeRecovering=true;
        resolve(group,[],()=>0.2);
        check('unopposed disengage',!group.fight);
        const left=await load(kinds['50.0'].image),right=await load(kinds['50.1'].image);
        function pixels(img) {
            const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
            const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
            return ctx.getImageData(0,0,c.width,c.height).data;
        }
        const l=pixels(left),r=pixels(right);
        check('left boot mirrored',left!==right && l.every((v,i)=>i%4!==3 ||
            v===r[i+4*(left.width-1-2*(Math.floor(i/4)%left.width))]));
    }
    {
        const source={parts:[{ids:['a','b'],count:2},{ids:['t'],count:1,tool:true}]};
        const target={parts:[{ids:['a','b'],count:1},{ids:['a'],count:1},{ids:['t'],count:1,tool:true}]};
        const unsafe={parts:[{ids:['a','b','t'],count:3}]};
        const choices=matchingYields([source,target,unsafe],source,[['a','b'],['t']]);
        check('browse results without consuming tool',choices.length===2 && choices[1].plan.flat().join()==='b,a,t');
        const w=freshWorld();
        w.gear={'手持':'60.1'};w.loaded['手持']=[item('10.0',3)];
        w.fight={...encounter([20,164]),visible:true,range:3};
        cycleAttack(w,-1);
        check('manual melee excludes shots',activeMode(w).type===0 && !moves(w.fight,w,[]).includes('41'));
        cycleAttack(w,1);
        check('manual ranged mode',activeMode(w).type===1 && moves(w.fight,w,[]).includes('41'));
        const foe={kind:2,hp:60,uid:'guard',x:20,y:164,home:{x:20,y:164},pack:[],hostile:true};
        const blind=freshWorld();blind.roamers=[foe];
        blind.fight={...encounter([20,164],2),uid:foe.uid,visible:true,range:1,foeRecovering:true,choice:'95'};
        applyCondition(blind,464);
        resolve(blind,[],()=>0.01);
        check('persistent blindness',structuredClone(foe).blinded && !moves(blind.fight,blind,[]).includes('95'));
    }
    {
        const wear=(id,other=false)=>{
            const w=freshWorld(),a=item(id);
            ground(w).push(a);
            check('timed gear '+id,equip(w,a,other));
            return w;
        };
        const shoe=wear('50.0',true);
        advance(shoe,'wait');advance(shoe,'wait');
        check('blister after two hours',has(shoe,716)&&shoe.gear['右鞋']==='50.0');
        const battery=wear('33.6');
        battery.turn++;expirePlotConditions(battery,()=>0.1);
        check('battery exposure',has(battery,132));
        removeGear(battery,'手持',false);
        check('battery removed',!has(battery,472));
        const shirt=wear('78.13');
        shirt.turn++;expirePlotConditions(shirt,()=>0.1);
        check('dogman shirt protection',has(shirt,596));
        const hood=wear('102.1');
        for(let i=0;i<4;i++) advance(hood,'wait');
        const fatal=structuredClone(hood);
        advance(fatal,'wait');advance(fatal,'wait');
        check('hood countdown survives save',has(hood,117)&&!fatal.health);
        hood.fight={...encounter([20,164]),visible:true,range:1};
        cycleAttack(hood,1);
        hood.fight.choice='33';
        resolve(hood,[],()=>0.9);
        check('hood attack resets timer',has(hood,115)&&!has(hood,117));
    }
    for (const [id,interval] of [['10.4',1],['31.2',0.2]]) {
        const w=freshWorld(),effects=[];
        const wound=injure(w,'上胸部',0.1);
        wound.embedded=[item(id)];
        settleWounds(w,0,effects,interval-0.01,()=>0);
        const saved=structuredClone(w);
        settleWounds(saved,0,effects,0.01,()=>0);
        const result=saved.wounds[0];
        check('lodged injury interval '+id,wound.cut===0.1 && result.cut===0.2 && result.infection>=0.1);
        extractProjectile(saved,result);
        const cut=result.cut;
        settleWounds(saved,0,effects,1,()=>0);
        check('extraction stops injury '+id,result.cut===cut && ground(saved)[0].embeddedHours===undefined);
    }
    const s=freshWorld(), floor=ground(s);
    const spear=item('31.0');
    floor.push(spear);
    const {w,h}=kinds[spear.id];
    check('rotate',moveStack(spear,floor,floor,[h,w],0,0,1,1) && footprint(floor[0]).w===h);
    check('blocked',!moveStack(floor[0],floor,floor,[1,1],0,0,1,1) && floor[0].turns===1);
    let seed=0;
    const meat=[];
    insertFound(meat,'101.6',2,()=>seed+=0.1);
    check('durability',meat.length===2 && meat[0].condition!==meat[1].condition);
    const stack=[],split=[];
    for (const condition of [0.3,0.7]) insert(stack,'86.8',1,false,undefined,undefined,{condition});
    check('merge',stack.length===1 && stack[0].durability?.[1]===0.7);
    check('split',moveStack(stack[0],stack,split,false,undefined,undefined,1) && stack[0].condition===0.7 && split[0].condition===0.3);
    check('offhand',equip(s,floor[0],true) && swapHands(s) && s.gear['手持']==='31.0');
    s.gear['护甲']='78.2';
    s.gear['上衣']='78.4';
    floor.push(item('78.1'));
    check('lining',equip(s,floor[0],true) && s.gear['内衬']==='78.1');
    protectedHit(s,'上胸部',1,0.2,4);
    check('armor',s.condition['护甲']<1);
    const npc={kind:2,pack:[item('78.2'),item('98.1')],foodDebt:0,waterDebt:20};
    const hit=actorHit(npc,1,0.2,4,()=>0.2);
    feedRoamer(npc);
    check('npc',hit.cut<1 && npc.injuries[hit.site].cut>0 && remains(npc).length===2);
    const shooter={x:20,y:164,kind:2,pack:[{...item('28.0'),inside:[item('10.4')]}]};
    const target={x:22,y:164,kind:2,hp:100};
    skirmish(s,shooter,target,()=>0.2);
    check('nested',!shooter.pack[0].inside.length && target.hp<100 && target.embedded?.[0].lodgedAt);
    for(const choice of ['39','45','55','54','46']){
        const b=freshWorld();
        b.fight={...encounter([20,164]),choice,visible:true,range:choice==='54'?3:1};
        b.fight.down=choice==='46';b.fight.prone=choice==='45';
        if (choice==='55') b.plot.flags[72]=-1;
        if (choice==='54') b.plot.flags[207]=-1;
        resolve(b,[],()=>0.2);
        check('action/'+choice,b.fight?.round===2 && !!b.message);
    }
    const tea=item('98.7');
    s.immunity=60;
    check('tea',consume(s,tea,[tea]) && s.immunity>60);
    const drink=item('98.6');
    check('caffeine',consume(s,drink,[drink]) && has(s,89));
    const human=item('101.22');
    check('story',consume(s,human,[human]) && nextPlace(s)===1183 && has(s,449));
    const file=item('35.4');
    const device=()=>({...item('8.9'),inside:[{...item('10.3',50),x:0,y:0}]});
    const a=device(),b=device();
    a.inside.push(file);
    check('transfer',softwareVisible(a) && sendFile(a,b,file) && !a.inside.includes(file) && b.inside.some(f=>f.id===file.id));
    const rental=Object.assign(freshWorld(),{x:58,y:197});
    rental.plot.money=1000;
    for(const n of [2215,2224,2225,1]) enterPlace(rental,n);
    rental.turn+=168;
    expirePlotConditions(rental);
    check('lease',has(rental,828) && !has(rental,867) && !has(rental,818));
    rental.turn+=504;
    expirePlotConditions(rental);
    check('lease expiry',beginPlace(rental,true)===2219);
    const before=standing(s,2);
    for(let i=0;i<100;i++) s.plot.factionRep[i]=1;
    check('personal',standing(s,2)===before && affiliation(s,npc).includes('个人关系'));
    for(let i=0;i<100;i++) s.plot.factionGlobalRep[i]=1;
    check('global',standing(s,2)===before+1);
    const patient=freshWorld();
    const first=injure(patient,'左上臂',0.2),second=injure(patient,'右上臂',0.3);
    check('target wound',!treat(patient,'4.2',second) && second.dressed && !first.dressed && second.dressing.id==='4.0');
    second.infection=0.5;
    check('disinfect',!treat(patient,'98.8',second) && second.infection===0.1);
    const empty={...item('5.3'),inside:[item('4.2')]};
    check('empty',emptyContainer(patient,empty) && !empty.inside.length && ground(patient)[0].id==='4.2');
    check('lid',lidTarget('8.2')==='8.1' && lidTarget('8.1')==='8.2');
    const humanNpc={pack:[item('4.2'),item('78.2'),item('22.0')],injuries:{arm:{cut:0.2,blunt:0.7,fractured:true}}};
    check('npc gear',chooseLoadout(humanNpc)['护甲']===1);
    check('npc aid',tendActor(humanNpc)==='包扎' && tendActor(humanNpc)==='固定骨折' && humanNpc.pack.length===1);
    const story=freshWorld();
    story.plot.flags[212]=-1;
    story.plot.randomSites[20]='20,164';
    check('neutral',has(story,222) && triggerAt(story,20,4,()=>0)===250);
    story.plot.flags[225]=-1;
    check('moral gate',!has(story,222));
    for(const choice of ['49','40','42','107','108','111','127','57','128','27','38','51','48','94']){
        const b=freshWorld();
        b.gear['手持']='28.0';
        b.loaded['手持']=[item('10.4',choice==='48'?3:2)];
        b.fight={...encounter([20,164],2),choice,range:choice==='49'?1:3,
            visible:!['49','51'].includes(choice),down:['40','42','107','108','111'].includes(choice),hidden:['27','38'].includes(choice),
            home:'20,164'};
        b.roamers=[{kind:2,x:20,y:164,home:{x:20,y:164},hp:60,pack:[]}];
        if (choice==='111') {b.plot.flags[192]=-1;b.fight.stunned=true;}
        if (choice==='127') b.plot.flags[781]=-1;
        if (choice==='128') b.plot.flags[782]=-1;
        if (choice==='57') b.plot.flags[60]=-1;
        const offered=moves(b.fight,b,[]).includes(choice);
        resolve(b,[],()=>0.1);
        check('extended/'+choice,offered && (!b.fight || b.fight.round===2));
        if (choice==='94') check('surrender transfer',!b.fight&&!b.gear['手持']&&b.roamers[0].peace&&b.roamers[0].pack[0].inside[0].n===2);
        if (choice==='27') check('hidden step',b.fight?.hidden);
        if (choice==='38') check('hidden exit',!b.fight);
        if (choice==='48') check('three round burst',!b.loaded['手持'].length);
    }
    {
        const w=freshWorld(), root=item('13.3',2);
        w.pack=[root];
        check('root once',!useItem(w,root,w.pack)&&root.n===1);
        check('stale item',useItem(w,root,[root])&&root.n===1);
        const pill=item('55.2'), left={site:'左上臂',cut:1,infection:1}, right={...left,site:'右上臂'};
        w.pack=[pill]; w.wounds=[left,right];
        check('local use',!useItem(w,pill,w.pack,right)&&right.infection===0.05&&left.infection===1&&!w.pack.length);
        w.x=22;w.y=164;w.plot.terrainOverrides={'22,164':27};
        check('lake',!useResource(w,'25.2')&&ground(w).some(a=>a.id.startsWith('98.')));
        for (const [id,event] of [['99.2',1742],['99.3',1782],['8.3',1105]]) {
            const v=freshWorld(),doc=item(id);
            v.pack=[doc];
            check('event '+id,!useItem(v,doc,v.pack)&&nextPlace(v)===event&&v.pack.includes(doc));
        }
        const actorWorld=freshWorld();
        const cook={kind:2,x:22,y:164,home:{x:22,y:164},waterDebt:11,pack:['13.2','13.0','39.0','32.0','98.2'].map(id=>item(id))};
        actorWorld.roamers=[cook];
        hourlyEquipmentAndWeather(actorWorld,[],()=>{});
        check('npc boil and drink',actorWorld.fires['22,164']&&cook.waterDebt<12&&cook.pack.length===2);
        for(const [id,flag] of [['55.1',169],['55.5',351],['55.6',841],['55.7',851],['55.8',852],['44.0',630]]) {
            const v=freshWorld(),pill=item(id);
            v.pack=[pill];
            check('drug '+id,!useItem(v,pill,v.pack)&&!v.pack.length&&has(v,flag));
        }
        const kit={...item('94.0'),inside:[item('94.1')]};
        w.pack=[kit];w.poison=4;
        check('nanokit',!useItem(w,kit,w.pack)&&kit.condition===0.95&&!kit.inside.length&&!w.poison&&has(w,64));
        check('no refill',useItem(w,kit,w.pack)&&kit.condition===0.95);
        for(const [id,event] of [['8.6',1080],['8.9',1083],['8.18',1083],['8.13',1084],['8.19',1084]]) {
            const v=freshWorld(),device={...item(id),inside:[item('10.3',2),item('35.4')]};
            v.pack=[device];
            check(id,!useItem(v,device,v.pack)&&nextPlace(v)===event&&device.inside.length===2&&device.inside[0].n===2);
        }
        const clock=freshWorld(),food=item('101.6');
        clock.plot.pending=[food];
        combatTick(clock,[],[]);
        check('36 seconds',clock.combatSeconds===36&&food.condition===undefined);
        clock.combatSeconds=3564;
        combatTick(clock,[],[]);
        check('combat hour',clock.combatSeconds===0&&food.condition===1-kinds[food.id].decay);
        const turn=clock.turn,weather=clock.front;
        applyCondition(clock,626);
        check('event clock',clock.turn===turn+24&&clock.front===weather&&(food.id!=='101.6'||food.condition<1-kinds[food.id].decay));
        const dead=item('8.6');
        w.pack=[dead];
        check('no power',useItem(w,dead,w.pack)&&!w.plot.queue.length);
        const meat=item('101.6');
        w.pack=[{...item('78.2'),inside:[meat]}];w.locker=[meat];
        tickOwned(w);
        check('one clock',meat.condition===1-kinds[meat.id].decay);
        const actor={waterDebt:15,pack:[]}, supplies=[item('98.1',2)];
        feedRoamer(actor,supplies);
        check('drink floor',supplies[0].n===1&&actor.waterDebt<16);
        const first={...item('4.2'),condition:0.1},second={...first,condition:0.8};
        const c=freshWorld(),recipe={parts:[{count:1,ids:['4.2']}],cost:0,output:'4.0',degrade:true};
        c.pack=[first,second];
        const plan=planRecipe(c,recipe,[],second);
        check('preferred material',!craft(c,recipe,plan,[],second)&&c.pack[0].condition===0.1&&ground(c)[0].condition===0.8);
        check('changed material',craft(c,recipe,plan,[],second)&&c.pack.length===1);
        check('item cue',itemCue('94.0',0)==='plastic');
    }
    {
        const v=freshWorld(), data=item('36.2');
        check('file catalog',Object.keys(kinds).filter(id=>/^36\.[1-9]/.test(id)).length===88 && fileDetails(data).includes('$4') && price(data)===4);
        check('file drop',generateFinds('529',()=>0).some(a=>a.id.startsWith('36.')));
        const wound={site:'右上臂',cut:0,bleed:0,infection:0,embedded:[item('10.4')]};
        v.wounds=[wound];extractProjectile(v,wound);
        check('secondary bleeding',wound.bleed>0 && wound.cut>0 && ground(v).length===1);
        v.gear['手持']='31.0';
        applyCondition(v,186);
        check('disabled arm',!v.gear['手持']&&ground(v).some(a=>a.id==='31.0')&&!usableHand(v)&&usableHand(v,'副手')&&!usableHand(v,'副手','28.0'));
        applyCondition(v,-186);
        check('arm restored',usableHand(v));
        v.gear['副手']='31.0';
        check('offhand melee',handWeapon(v,'副手') && meleeMode(v)===handWeapon(v,'副手'));
        const human={kind:2,x:22,y:164,home:{x:22,y:164},pack:[]};
        const gear=[item('78.2')];
        equipActor(human,gear);
        check('equip ownership',!gear.length&&human.loadout['护甲']===0&&remains(human).length===2);
        const recipe=book.find(r=>r.id==='26');
        human.pack=recipe.parts.map(p=>item(p.ids[0],p.count));
        check('npc splint',craftForActor(v,human,'22.0')&&human.pack.some(a=>a.id==='22.0'));
        human.pack=[{...item('22.0'),components:[item('4.2'),item('13.0')]}];
        check('npc disassemble',craftForActor(v,human,'4.2')&&!human.pack.some(a=>a.id==='22.0'));
        const dog={...human,creature:26,foodDebt:23,pack:[]};
        v.roamers=[dog];v.ground['22,164']=[item('101.6',2)];
        hourlyEquipmentAndWeather(v,[],()=>{});
        check('wild dog forage',dog.foodDebt===0&&v.ground['22,164'][0].n===1);
        v.plot.factionRep[profile(2).faction]=5;
        check('local opinion',opinion(v,human)===standing(v,2)+5);
        const path={requires:[],counts:[],complexity:1,chance:0.35};
        let draws=0;
        check('branch per candidate',resolvePlace([{...path,target:2},{...path,target:3}],[],()=>{draws++;return 0.5}).target===3 && draws===2);
        const late=freshWorld();
        applyCondition(late,841);
        late.turn=late.plot.flags[841];
        expirePlotConditions(late,()=>0);
        check('delayed drug',has(late,840)&&!has(late,841));
        const group=freshWorld();
        group.roamers=[{kind:2,x:20,y:164,home:{x:20,y:164},hp:500,pack:[],uid:'test'}];
        group.fight={...encounter([20,164],2),range:1,visible:true,choice:'87',uid:'test',home:'20,164',hp:500};
        group.plot.flags[392]=-1;
        resolve(group,[],()=>0.25);
        const ally=group.roamers[1],hp=group.fight?.hp;
        if (group.fight) {
            group.fight.choice='wait';group.fight.foeRecovering=true;
            resolve(group,[],()=>0.25);
        }
        check('support repeats',ally?.peace&&group.fight?.allies?.includes(ally.uid)&&group.fight.hp<hp);
        const event=freshWorld();
        event.plot.queue=[1742,1782];event.plot.active=true;
        check('defer while active',!nextPlace(event)&&event.plot.queue.length===2);
        enterPlace(event,1);
        check('chain return',nextPlace(event)===1782&&enterPlace(event,1)&&nextPlace(event)===1742);
        check('audio metadata',!!soundKey('94.0',0)&&!!soundKey('94.0',1));
        for(const choice of ['28','85','88','90','93','104','7']) {
            const w=freshWorld(),enemy={kind:2,x:20,y:164,home:{x:20,y:164},hp:60,pack:[]};
            w.roamers=[enemy];
            w.fight={...encounter([20,164],2),home:'20,164',visible:true,choice,range:3,terrainRisk:1,foeRecovering:choice==='88',
                offer:({'93':'surrender','104':'peace','7':'talk'})[choice]};
            if (['85','88','90'].includes(choice)) check('blocked player '+choice,!moves(w.fight,w,[]).includes(choice));
            if (choice==='90') continue;
            if (['85','88'].includes(choice)) w.plot.flags[390]=-1;
            const offered=moves(w.fight,w,[]).includes(choice);
            resolve(w,[],()=>choice==='28'?0:0.2);
            check('move '+choice,offered&&(choice==='28'?w.fight?.down:choice==='85'?w.fight?.prone:
                choice==='88'?w.fight?.range===5:!w.fight&&enemy.peace));
        }
    }
    {
        const w=freshWorld(),npc={hp:60,diseases:{733:24}};
        transmit(w,npc,4,()=>0);
        check('outside range',!has(w,733));
        transmit(w,npc,1,()=>0);
        const exposed={};
        transmit(w,exposed,1,()=>0);
        check('blue rot transmission',has(w,733)&&exposed.diseases[733]===w.turn+24);
        const marsh=freshWorld();
        marsh.plot.terrainOverrides={'20,164':28,'21,164':14};
        syncTerrain(marsh);syncTerrain(marsh);
        check('marsh entry',has(marsh,618)&&marsh.plot.conditionStacks[618]===1);
        marsh.x++;syncTerrain(marsh);
        check('terrain exit',!has(marsh,618)&&has(marsh,457));
        const weapon=[...attackModes.values()].find(m=>m.name==='玻璃碎片');
        weaponEffects(w,weapon,()=>0);
        check('glass self injury',w.wounds.length>0&&!!weapon.sound);
        applyCondition(w,147);
        check('condition display',statusRows(w).length>0);
        clearCombatConditions(w);
        check('combat cleanup',!has(w,147)&&has(w,733));
        w.gear['头巾']='102.1';
        check('locked hood',!removeGear(w,'头巾',false)&&w.gear['头巾']==='102.1');
        const layered=freshWorld(),mask={...item('102.6'),inside:[item('40.0')]};
        layered.pack=[mask];layered.gear['眼部']='102.0';
        check('same depth blocked',!equip(layered,mask));
        delete layered.gear['眼部'];
        check('mask container',equip(layered,mask)&&layered.loaded['头巾'].length===1);
        check('filter active',has(layered,605));
        for(let i=0;i<13;i++) tickOwned(layered);
        check('filter spent',!has(layered,605)&&layered.loaded['头巾'][0].id==='40.1');
        const knife=book.find(r=>r.id==='46');
        const maker={kind:2,x:22,y:164,pack:knife.parts.map(p=>item(p.ids[0],p.count))};
        check('weapon crafting',craftForActor(w,maker,knife.output)&&maker.pack.some(a=>a.id===knife.output));
        const sleeper={kind:2,x:25,y:164,home:{x:25,y:164},waterDebt:15,sleepLeft:1,pack:[item('98.1')]};
        w.roamers=[sleeper];w.front=110;
        hourlyEquipmentAndWeather(w,[],()=>{});
        check('sleep heat',sleeper.pack.length===1&&sleeper.waterDebt===16&&sleeper.core>98.6);
        const r=book.find(r=>r.id==='3'),alt=book.find(r=>r.id==='75');
        const lab=freshWorld();
        lab.pack=alt.parts.map(p=>item(p.ids[0],p.count));
        check('alternate recipe',autoRecipe(lab,r)?.recipe===alt);
        check('temporary output',productList(book.find(r=>r.id==='91'))[0].includes(kinds['16.8'].name));
        const deferred=freshWorld();
        deferred.plot.queue=[250,1742];
        check('preserve pending event',nextPlace(deferred)===1742&&enterPlace(deferred,1)&&!nextPlace(deferred)&&deferred.plot.queue.includes(250));
        const dressed={pack:[item('78.4'),item('78.3'),item('78.5'),item('50.0'),item('50.0')],locked:[0]};
        const worn=chooseLoadout(dressed);
        check('npc layers and locks',worn['上衣']===1&&worn['内衬']===2&&worn['左鞋']===3&&worn['右鞋']===4);
        const patient={hp:60,diseases:{295:24}};
        progressDisease(freshWorld(),patient,()=>0);
        check('npc disease symptoms',patient.symptoms.includes(295));
        const contact=freshWorld(),carrier={kind:2,x:20,y:164,home:{x:20,y:164},hp:60,pack:[],plotActor:true,diseases:{731:24}};
        contact.roamers=[carrier];
        hourlyEquipmentAndWeather(contact,[],()=>{});
        check('noncombat transmission',has(contact,731));
        const dead=freshWorld(),body={kind:2,creature:25,x:20,y:164,home:{x:20,y:164},hp:0,pack:[],plotActor:true};
        dead.roamers=[body];dead.plot.characters=[{x:20,y:164,creature:25,source:0,event:1,name:'测试',image:''}];
        hourlyEquipmentAndWeather(dead,[],()=>{});
        check('plot actor death',!dead.roamers.length&&!dead.plot.characters.length&&ground(dead).length>0);
        const localized=freshWorld();localized.plot.queue=[1742];localized.plot.queueOrigins={1742:'20,164'};localized.x=21;
        check('event stays at origin',!nextPlace(localized)&&localized.plot.queue.includes(1742));
        localized.x=20;check('event resumes at origin',nextPlace(localized)===1742);
        const timed=freshWorld(),entered=enterPlace(timed,1742,{requires:[],counts:[],target:1,chance:1,uses:0,hours:1,hexes:0,complexity:0});
        check('charge hours leave world clock unchanged',entered&&timed.turn===1);
        const neutral=freshWorld();check('neutral gate closed',!has(neutral,222));
        neutral.plot.flags[212]=-1;check('neutral gate open',has(neutral,222)&&has(neutral,861));
        const crowd=freshWorld(),a={kind:2,x:20,y:164,home:{x:20,y:164},hp:60,pack:[],hostile:true,uid:'a'},b={...a,uid:'b'};
        crowd.roamers=[a,b];crowd.fight={...encounter([20,164],2),uid:'a',home:'20,164',hp:60,range:3,visible:true,choice:'wait'};
        engageGroup(crowd);resolve(crowd,[],()=>0.99);
        check('independent group turns',crowd.fight?.others?.length===1&&crowd.fight.others[0].range===2);
    }
    {
        const drone={kind:2,creature:17,pack:[]};
        check('innate drone shot',npcShot(drone,3)?.name===attackModes.get(59).name);
        const emptyGun={kind:2,pack:[item('28.0')]};
        check('empty gun cannot shoot',!npcShot(emptyGun,3));
        const low=freshWorld(),high=freshWorld();
        for (const w of [low,high]) w.fight={...encounter([20,164]),range:99,others:[{range:99}]};
        const oldRandom=Math.random;
        try {
            Math.random=()=>0.25;
            enterPlace(low,25);enterPlace(high,1904);
        } finally { Math.random=oldRandom; }
        check('ambush encounters',low.fight.range<high.fight.range && high.fight.range<=battleRange(high).max &&
            low.fight.range===low.fight.others[0].range && high.fight.range===high.fight.others[0].range);
        const arms=freshWorld(),ap=arms.ap;
        injure(arms,'左臂',1);
        check('injury stops search',search(arms,[])?.includes('手臂') && arms.ap===ap);
        injure(arms,'右臂',1);
        check('injury stops trail removal',fieldAction(arms,'main_hidetracks',[])?.includes('双臂') && arms.ap===ap);
        const camp=freshWorld(),base=visibility(camp,[]),site=shelter(camp);
        check('camp concealment',Math.abs(visibility(camp,[])-base-site.visibility)<1e-7);
        const zone=freshWorld(),edge=ring({x:26,y:104},2)[0];
        const before=forbiddenTile(zone,edge);
        zone.plot.done.push(110);
        const overlap=forbiddenTile(zone,edge);
        zone.plot.done.push(126);
        check('overlapping event rings',before && overlap && !forbiddenTile(zone,edge));
        const squad=freshWorld(),leader={kind:2,uid:'lead',hp:60,x:20,y:164,home:{x:20,y:164},leader:0.75,
            hostile:true,opinionDelta:-8,diseases:{619:40},pack:[]};
        const follower={...leader,uid:'follow',leader:0.25,opinionDelta:0,diseases:{}};
        squad.roamers=[follower,leader];
        squad.fight={...encounter([20,164],2),uid:'lead',range:3,visible:true,choice:'wait'};
        engageGroup(squad);resolve(squad,[],()=>0.5);
        check('leadership and contact',follower.opinionDelta===-6 && follower.diseases[619]>squad.turn &&
            structuredClone(squad).roamers[1].leader===0.75);
        const close=freshWorld();
        close.fight={...encounter([20,164],2),visible:true,range:3,choice:'48'};
        close.gear['手持']='60.1';close.loaded['手持']=[item('10.0',2)];
        check('two rounds insufficient',!moves(close.fight,close,[]).includes('48'));
        for (const draw of [0.01,0.99]) {
            const sleep=freshWorld(),guard={...follower,uid:'guard',sleepLeft:4,awareness:0.1,diseases:{}};
            sleep.roamers=[guard];
            sleep.fight={...encounter([20,164],2),uid:'guard',visible:true,ambush:true,range:3,choice:'28'};
            resolve(sleep,[],()=>draw);
            check('wake on approach '+draw,sleep.fight.round===2 && !!guard.sleepLeft===(draw>0.1));
        }
        const ordered=freshWorld();
        ordered.roamers=[{...leader,diseases:{}},{...follower,diseases:{}}];
        ordered.fight={...encounter([20,164],2),visible:true,uid:'lead',range:1,choice:'127'};
        applyCondition(ordered,781);
        engageGroup(ordered);
        resolve(ordered,[],()=>0.3);
        const hitAt=ordered.message.indexOf('夹击');
        check('attack before slower concealment',hitAt>=0 && ordered.message.indexOf('躲入暗处')>hitAt);
        const duel=freshWorld(),enemy={...leader,diseases:{},pack:[item('13.0'),item('31.0')],locked:[1],hp:12};
        duel.roamers=[enemy];
        duel.fight={...encounter([20,164],2),uid:'lead',visible:true,hp:12,range:1,choice:'92'};
        resolve(duel,[],()=>0.99);
        if (duel.fight?.yielding) {
            duel.fight.choice='91';
            resolve(duel,[],()=>0.99);
        }
        check('demand and accept surrender',!duel.fight && enemy.peace && enemy.pack.length===1 &&
            enemy.locked[0]===0 && enemy.pack[0].id==='31.0' && ground(duel).some(a=>a.id==='13.0'));
        const patrolWorld=freshWorld();
        const walker={...follower,x:26,y:98,home:{x:26,y:98},moves:1,hostile:false,peace:true};
        Object.assign(patrolWorld,{x:27,y:98,roamers:[walker]});
        patrol(patrolWorld,(x,y)=>x===edge.x&&y===edge.y,false,[],
            {cost:()=>1,deposit:()=>false,threat:0,value:()=>0},()=>0.5);
        check('cannot walk onto active event ring',walker.y===98);
        const long=freshWorld(),fighter={...leader,diseases:{},waterDebt:2,injuries:{左臂:{cut:0.1,blunt:0}}};
        long.roamers=[fighter];long.combatSeconds=3564;
        long.fight={...encounter([20,164],2),uid:'lead',range:3,hp:60,visible:true,choice:'wait'};
        resolve(long,[],()=>0.99);
        check('combat survival hour',fighter.waterDebt===3 && fighter.hp<60 && long.fight.hp===fighter.hp);
        const missile=freshWorld(),gun={x:20,y:164,kind:2,pack:[{...item('28.0'),inside:[item('10.4')]}]},victim={x:22,y:164,kind:2,hp:100};
        skirmish(missile,gun,victim,()=>0.99);
        check('missile conserved',Object.values(missile.ground).flat().some(a=>a.id==='10.4'));
        const loot=freshWorld(),surrenderer={kind:2,x:20,y:164,home:{x:20,y:164},hp:60,uid:'loot',locked:[1],pack:[item('31.0'),item('13.0'),{...item('5.5'),inside:[item('98.1')]}],cargo:item('78.2')};
        loot.roamers=[surrenderer];loot.fight={...encounter([20,164],2),kind:2,uid:'loot',home:'20,164',visible:true,choice:'89',range:0,yielding:true,prone:true,stunned:true};
        resolve(loot,[],()=>0.99);
        check('surrender preserves locked slot',surrenderer.locked[0]===0 && surrenderer.pack.length===1 && surrenderer.pack[0].id==='13.0'&&!surrenderer.cargo&&JSON.stringify([loot.ground,loot.plot.pending,loot.plot.pendingByLocation]).includes('98.1'));
        for (const [id,amount] of [['10.6',0.2],['31.2',0.2]]) {
            const medical=freshWorld(),wound={site:'胸部',cut:0,bleed:0,infection:0,embedded:[item(id)]};
            medical.wounds=[wound];extractProjectile(medical,wound);
            check('remove '+id,Math.abs(wound.cut-amount)<1e-8&&ground(medical).filter(a=>a.id===id).length===1);
        }
        const diagnosis=freshWorld();diagnosis.plot.money=300;
        const water=item('98.2');diagnosis.pack.push(water);consume(diagnosis,water,diagnosis.pack);
        for (let i=0;i<49;i++) illness(diagnosis,[],()=>0);
        enterPlace(diagnosis,852);
        check('dynamic diagnosis',diagnosis.plot.diagnostic.includes('霍乱')&&diagnosis.plot.diagnostic.includes('、')&&diagnosis.plot.queue.includes(860));
        const healthy=freshWorld();applyCondition(healthy,353);
        check('healthy diagnosis',healthy.plot.diagnostic.includes('非常健康')&&structuredClone(healthy).plot.diagnostic.includes('非常健康'));
        const gps=freshWorld();enterPlace(gps,2194);
        check('gps rings',Object.keys(gps.searchLocations).length===36 && Object.keys(gps.searchChecked).length===36);
        for (const hours of [0.1,0.2,0.5]) {
            const timed=freshWorld();enterPlace(timed,1742,{requires:[],counts:[],target:1,chance:1,uses:0,hours,hexes:0,complexity:0});
            check('fractional hours '+hours,timed.turn===1);
        }
        const offerings=freshWorld();ground(offerings).push(item('13.0'));applyCondition(offerings,479);
        check('empty ground slot',!ground(offerings).length&&!offerings.plot.pending.length);
        const paper=freshWorld(),recipe=book.find(r=>r.id&&!r.hidden),note={...item('9.0'),notes:['#'+recipe.id+' '+recipe.name]};
        ground(paper).push(note);
        const ignored=!paper.knownRecipes.includes(recipe.id);transferItem(paper,note,ground(paper),paper.pack,true);
        check('carried recipe note',ignored&&structuredClone(paper).knownRecipes.filter(id=>id===recipe.id).length===1);
        const destroyed=freshWorld();destroyed.gear['上衣']='78.4';destroyed.loaded['上衣']=[item('98.1')];loseAllItems(destroyed,11);
        check('slot destroys contents',!destroyed.gear['上衣']&&!destroyed.loaded['上衣']&&!ground(destroyed).length);
        const dropped=freshWorld();dropped.gear['上衣']='78.4';dropped.loaded['上衣']=[item('98.1')];dropEquipment(dropped,11);
        check('drop preserves contents',!dropped.gear['上衣']&&ground(dropped).some(a=>a.inside?.[0]?.id==='98.1'));
    }
    {
        const w=freshWorld(),c=item('16.0');
        w.pack=[c,{...item('78.2'),components:[item('16.0')]}];
        for(let i=0;i<13;i++)tickOwned(w);
        check('corpse',w.pack.some(a=>a.id==='101.10'));
        check('component time',w.pack.find(a=>a.id==='78.2')?.components[0]?.id==='101.10');
        w.gear['上衣']='78.4';w.components['上衣']=[item('4.0')];
        wear(w,'上衣',1);
        check('natural break',ground(w).some(a=>a.id==='86.1')&&ground(w).some(a=>a.id==='4.0'));
        restock(w);const shop=Object.values(w.shops)[0];restock(w);
        check('restock guard',shop&&shop===Object.values(w.shops)[0]&&w.plot.flags[807]===w.turn+2);
        check('ending music',selectMusic('ending')==='153_cueEnding01');
        check('chance rules',succeeds(6,.5,0,0,0,()=>.4)&&!succeeds(4,2,0,.2,0,()=>.45));
        const base={itemtypes:[],recipes:[]};
        mergePackages(base,['one','two'].map(name=>({name,tables:{itemtypes:[{nGroupID:'1',nSubgroupID:'0'}],recipes:[{id:'1',result:'@{itemtypes:1.0}'}]}})));
        check('isolated packages',base.recipes[0].result==='1.0'&&base.recipes[1].result==='2.0');
        let draws=0;
        const path={requires:[],counts:[],complexity:0,chance:.3};
        check('independent encounter draws',resolvePlace([{...path,target:4},{...path,target:5}],[],()=>++draws===1?.9:.4)?.target===5);
    }
    {
        const w=freshWorld(),npc={kind:2,hp:60,x:w.x,y:w.y,home:{x:20,y:164},pack:[{...item('102.6'),inside:[item('40.0')]}]};
        chooseLoadout(npc);
        w.plot.flags[733]=50;
        transmit(w,npc,1,()=>0);
        check('npc mask',!npc.diseases?.[733]);
        npc.pack[0].inside[0].condition=.00001;
        w.roamers=[npc];tickOwned(w);
        transmit(w,npc,1,()=>0);
        check('npc expired filter',npc.pack[0].inside[0].id==='40.1'&&npc.diseases?.[733]>w.turn);
        w.pack=[item('46.0')];
        check('reverse looting',lootUnconscious(w,npc)&&!w.pack.length&&npc.pack.some(a=>a.id==='46.0'));
        const dog={hp:60,x:22,y:164,home:'22,164',diseases:{733:w.turn+1}};
        w.dogs=[dog];w.turn++;
        hourlyEquipmentAndWeather(w,[],()=>{});
        check('dog disease clock',!(dog.diseases[733]<=w.turn));
        const locker=freshWorld();
        locker.pack=[{...item('26.11'),inside:[item('4.0')]}];
        confiscate(locker,'98',false,false);
        const saved=JSON.parse(JSON.stringify(locker));
        confiscate(saved,'0',true,true);
        check('locker save',!saved.lockerBox&&ground(saved).some(a=>a.id==='26.11'&&a.inside?.[0]?.id==='4.0'));
        tickOwned(saved);
        check('locker unpacks',ground(saved).some(a=>a.id==='4.0'));
    }
    return results;
};
