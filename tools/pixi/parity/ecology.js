import originalEcology from './ecology.json';
import {makeActor} from '../actors';
import {freshWorld, ground, equip, removeGear, hourlyEquipmentAndWeather, passable} from '../exploration';
import {collectPlotLoot, pendingPlotLoot, triggerAt, enterPlace, placeChoices, resolvePlace} from '../places';
import {refreshPopulation, populationCaps, ring, key, patrol} from '../tracking';

const save = s => JSON.parse(JSON.stringify(s));
export function ecology(check) {
    let s=freshWorld();
    const dry=makeActor({x:20,y:164},2);
    dry.cargo={id:'5.0',n:1,x:0,y:0,inside:[{id:'4.2',n:3,x:0,y:0}]};
    const supplied=makeActor({x:21,y:164},2);
    supplied.pack=[{id:'98.1',n:100}];
    let suppliedLast=supplied;
    s.roamers=[dry,supplied];
    s.ground['20,164']=Array.from({length:580},(_,i)=>({id:'86.8',n:1,x:i%20,y:Math.floor(i/20)}));
    for(let i=1;i<=100;i++) {
        s.turn++;
        suppliedLast=s.roamers.find(a=>a.pack?.some(item=>item.id==='98.1'))||suppliedLast;
        hourlyEquipmentAndWeather(s,[],()=>{});
        if(i===71 || i===72) s=save(s);
        check('ecology/hour/'+i,s.roamers.length,i<72?2:0);
        if(i<=24) {
            const row=originalEcology.series[i-1];
            check('ecology/original/hour/'+i,
                [supplied.foodDebt,supplied.waterDebt,supplied.pack[0].n,row[11].includes('98.1')],
                [row[5],row[6],100,true]);
        }
    }
    const originalDeath=originalEcology.series.find(row=>!row[8]);
    check('ecology/original/trajectory',[
        new Set(originalEcology.series.map(row=>row[1]+','+row[2])).size>1,
        originalEcology.series.some(row=>row[3]?.startsWith('looting')),
        originalEcology.series.some(row=>row[3]==='depositing loot.'),originalDeath?.[0]
    ],[true,true,true,72]);
    check('ecology/supplies',[suppliedLast.foodDebt,suppliedLast.waterDebt,suppliedLast.pack[0].n],[72,72,100]);
    check('ecology/pending',[pendingPlotLoot(s).length,s.defeated],[2,['20,164','21,164']]);
    s.ground['20,164']=[];
    collectPlotLoot(s);
    s=save(s);
    collectPlotLoot(s);
    check('ecology/once',[ground(s).length,ground(s).find(a=>a.id==='5.0')?.inside[0].n],[2,3]);

    const lure=freshWorld();
    const device={id:'19.3',n:1,x:0,y:0};
    ground(lure).push(device);
    check('lure/equip',equip(lure,device),true);
    for (const [id,turn,chance] of [[111,17,0.35],[112,19,0.35],[113,8,0.15]]) {
        lure.turn=turn;
        check('lure/'+id,[triggerAt(lure,id,3,()=>chance-0.01),triggerAt(lure,id,3,()=>chance)],[840,0]);
    }
    const encounter=save(lure);
    removeGear(lure,'手持',false);
    check('lure/remove',triggerAt(lure,113,3,()=>0),0);
    enterPlace(encounter,840);
    const paths=placeChoices(encounter,840,[]);
    const path=resolvePlace(paths,[],()=>0.1);
    enterPlace(encounter,path.target,path);
    check('lure/spawn',[path.target,encounter.roamers[0]?.creature],[841,1]);
    check('lure/escape',resolvePlace(paths,[],()=>0.9).target,869);

    let region=freshWorld();
    region.seen=ring(region,5).map(key);
    region.tensionClock=0;
    let seed=14, peak=0;
    const roll=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
    const rules={cost:()=>1,value:()=>0,deposit:()=>false,threat:1};
    for(let i=1;i<=100;i++) {
        region.turn++;
        hourlyEquipmentAndWeather(region,[],()=>{});
        refreshPopulation(region,passable,i*61000,roll);
        patrol(region,passable,i%24<6,[],rules,roll);
        if(i%10===0)region=save(region);
        peak=Math.max(peak,region.dogs.length+region.roamers.length);
    }
    check('ecology/boundary',[peak>0,peak<=populationCaps.global,region.tensionClock],[true,true,6100000]);
}
