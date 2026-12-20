// Diagnostic cases outside the green smoke suite. Return observed and expected values separately.
import {initData} from '../story';
import {book,craft,equip,freshWorld,ground,insert,shelter,tickOwned,useGear,wear} from '../exploration';
import {planRecipe,reverseRecipe} from '../crafting';
import {generateFinds,itemName} from '../devices';
import {price} from '../economy';
import {resolve,moves,encounter,attackOptions,activeMode,loadedShots} from '../combat';
import {placeChoices,enterPlace} from '../places';

window.auditGaps=async()=>{
    await initData();
    const results=[];
    const check=(id,actual,expected)=>results.push({id,actual,expected});
    const item=(id,n=1)=>({id,n,x:0,y:0});
    for(const [event,target,id,content] of [[1946,1952,'19.2','10.3'],[28,31,'11.3','87.1']]){
        for(const filled of [false,true]){
            const w=freshWorld();
            w.pack=[{...item(id),inside:filled?[item(content,content==='10.3'?80:1)]:[]}];
            const route=placeChoices(w,event,[]).find(r=>r.target===target);
            if(!route)throw Error('No route '+event);
            check('I01 '+event+(filled?' filled':' empty'),enterPlace(w,target,route)&&!w.pack.length,true);
        }
    }
    {
        const w=freshWorld();
        const route=placeChoices(w,944,['91.10']).find(r=>r.target===951);
        if(!route || !enterPlace(w,951,route))throw Error('No night vision route');
        check('I02 night vision turn',w.turn,1);
    }
    const recipe=book.find(r=>r.id==='3');
    const recipeWorld=()=>{
        const w=freshWorld();
        w.pack=[item('98.2'),item('55.2')];
        return w;
    };
    const plan=planRecipe(recipeWorld(),recipe);
    if(!plan)throw Error('Recipe 3 control failed');
    {
        const w=recipeWorld();
        const error=craft(w,recipe,plan);
        if(error)throw Error(error);
        const a=ground(w).find(a=>a.id==='98.1');
        check('I03 purified', [itemName(a),price(a)],['水(煮沸)',5]);
    }
    for(const key of ['camp','vehicle']){
        const w=recipeWorld(),med=w.pack.pop();
        if(key==='camp')shelter(w).site.items.push(med);
        else { w.gear['载具']='3.4'; w.loaded['载具']=[{...item('11.0'),inside:[med]}]; }
        check('I04 '+key,!!planRecipe(w,recipe),true);
        const result=craft(w,recipe,plan);
        const remaining=key==='camp'?shelter(w).site.items:w.loaded['载具'][0].inside;
        check('I04 consume '+key,!result&&!remaining.some(a=>a.id===med.id)&&!w.pack.length,true);
    }
    {
        const w=recipeWorld();
        w.plot.flags[188]=-1;
        check('I05 disabled arms blocked',!!craft(w,recipe,plan),true);
    }
    {
        const w=recipeWorld();
        w.ap=0.05;
        check('I06 positive AP',craft(w,recipe,plan)??'ok','ok');
        const blocked=recipeWorld();blocked.ap=0;
        check('I06 zero AP',!!craft(blocked,recipe,plan)&&blocked.pack.length===2,true);
    }
    {
        const w=recipeWorld(),site=shelter(w).site;
        site.items=[];
        const floor=ground(w);
        while(floor.length<580 && insert(floor,'98.1',2,false)){}
        if(insert(structuredClone(floor),'98.1',1,false)) throw Error('Floor not full');
        check('I07 overflow',craft(w,recipe,plan)??site.items.some(a=>a.id==='98.1'),true);
    }
    {
        const rifle=generateFinds('39',()=>0.4).find(a=>a.id==='60.1');
        check('I08 spawned component',rifle.components?.find(a=>a.id==='86.17')?.condition??null,0.4);
        const w=freshWorld();
        w.gear['手持']='60.1';
        const part={...item('86.17'),condition:1};
        w.components['手持']=[part];
        useGear(w,'手持');
        check('I09 use',part.condition,0.9999);
        w.gear['载具']='3.4';
        const wheel={...item('86.5'),condition:1};
        w.components['载具']=[wheel];
        tickOwned(w);
        check('I09 equipped',wheel.condition,0.997);
        part.condition=0;
        wear(w,'手持',2);
        check('I10 dead component returned',ground(w).some(a=>a.id==='86.17'&&a.condition===0),false);
    }
    for(const range of [0,1,2]){
        const w=freshWorld();
        const f=w.fight={...encounter([20,164],2),visible:true,range};
        check('I11 approach '+range,moves(f,w).includes('28'),range>=1);
        w.gear['手持']='60.1';w.loaded['手持']=[item('10.0',3)];
        w.selectedMode={id:loadedShots(w)[0],slot:'手持'};
        if(!w.selectedMode.id)throw Error('Unloaded rifle');
        check('I12 shot '+range,moves(f,w).includes('41'),range>=1);
        const b=freshWorld();
        b.plot.flags[390]=-1;
        b.fight={...encounter([20,164],2),visible:true,range,prone:true};
        check('I13 stomp '+range,moves(b.fight,b).includes('86'),range===0);
        f.prone=f.stunned=true;
        f.uid='victim';w.roamers=[{uid:f.uid,kind:2,creature:2,home:{x:20,y:164},pack:[item('13.0')]}];
        check('I13 loot '+range,moves(f,w).includes('89'),range===0);
    }
    for(const slot of ['手持','副手']){
        const w=freshWorld();
        const gun={...item('60.1'),inside:[item('10.0',3)]};
        ground(w).push(gun);
        if (!equip(w,gun,slot==='副手'))throw Error('Cannot equip rifle');
        check('I14 loaded '+slot,attackOptions(w).some(o=>o.slot===slot&&o.id===2),true);
        if(slot==='手持')check('I15 default loaded rifle',activeMode(w).type,1);
    }
    for(const full of [false,true]){
        const w=freshWorld(),sling={...item('29.0'),inside:full?[item('86.8')]:[]};
        ground(w).push(sling);
        const undo=reverseRecipe(sling);
        check('I16 dismantle '+(full?'loaded':'empty'),!!planRecipe(w,undo),true);
    }
    {
        const w=freshWorld();
        w.gear={'手持':'60.1','副手':'60.1'};
        w.loaded={'手持':[item('10.0',3)],'副手':[item('10.0',3)]};
        w.condition={'手持':1,'副手':1};
        w.selectedMode={slot:'副手',id:2};
        w.fight={...encounter([20,164]),range:1,visible:true,choice:'41',foeRecovering:true};
        resolve(w,[],()=>0.75);
        check('I14 ammo source',[w.loaded['手持'][0]?.n,w.loaded['副手'][0]?.n],[3,2]);
        check('I14 wear source',w.condition['手持']===1&&w.condition['副手']<1,true);
    }
    {
        const w=freshWorld(),sling={...item('29.0'),inside:[item('86.8')]};
        ground(w).push(sling);
        const undo=reverseRecipe(sling);
        const result=craft(w,undo,planRecipe(w,undo),[],sling);
        check('I16 return contents',!result&&ground(w).filter(a=>a.id==='86.8').reduce((n,a)=>n+a.n,0)===1,true);
    }
    return results;
};
