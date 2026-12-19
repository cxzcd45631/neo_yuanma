import samples from './story.json';
import {freshWorld,ground,location} from '../exploration';
import {nextPlace,triggerAt,beginPlace,placeChoices,resolvePlace,enterPlace,reentry,collectPlotLoot,seedPlot} from '../places';
import {encounters} from '../story';

export function checkPlaces(check) {
    const at=(x,y)=>Object.assign(freshWorld(),{x,y});
    const route=(s,id,...input)=>resolvePlace(placeChoices(s,id,[]),input,()=>0);
    let triggers=0,routes=0;
    for (const [name,value] of Object.entries(samples)) {
        const [kind,id,...args]=name.split('/');
        if (kind==='trigger') {
            const [x,y,code,hour]=args.map(Number);
            const s=at(x,y);
            s.turn=hour-5;
            check(name,triggerAt(s,+id,code),value);
            triggers++;
        } else if (kind==='route') {
            const target=route(freshWorld(),+id,...args)?.target;
            check(name,[target,target===1?3:Number(encounters.get(target)?.row.nTreasureID)],value);
            routes++;
        }
    }
    check('story/sample-counts',[triggers,routes,samples.done],[15,23,true]);
    const dawn=at(40,108);
    dawn.turn=1;
    check('story/night',beginPlace(dawn),1553);
    enterPlace(dawn,1);
    dawn.turn++;
    check('story/morning',beginPlace(dawn),1549);
    const city=at(57,192);
    check('story/overlap',beginPlace(city),70);
    enterPlace(city,1);
    check('story/queued-gate',nextPlace(JSON.parse(JSON.stringify(city))),26);
    const frozen=at(20,164);
    frozen.core=80;
    check('story/cold',beginPlace(frozen,true),1072);
    enterPlace(frozen,1);
    check('story/cold-once',beginPlace(frozen,true),0);
    const mine=at(19,187);
    const options=placeChoices(mine,202,[]);
    check('story/mine-chance',[resolvePlace(options,[],()=>0.74)?.target,resolvePlace(options,[],()=>0.9)?.target],[205,211]);
    const trained=at(19,187);
    seedPlot(trained,['91.2'],[]);
    check('story/skill-gate',[placeChoices(trained,200,['91.2']).some(p=>p.target===202),
        placeChoices(trained,200,['91.2']).some(p=>p.target===794)],[false,true]);
    const s=at(20,148);
    check('story/discover',[beginPlace(s),s.plot.markers['20,148']],[135,'僵僵食堂']);
    enterPlace(s,138);
    enterPlace(s,1);
    const save=JSON.parse(JSON.stringify(s));
    check('story/reentry',reentry(save),135);
    enterPlace(save,135);
    check('story/remove-token',reentry(save),0);
    enterPlace(save,141);
    enterPlace(save,138);
    check('story/reentry-after-queue',reentry(save),996);
    const lab=at(20,164);
    lab.returnedToCryo=true;
    seedPlot(lab,['91.14'],[2,12]);
    check('story/lab-entry',reentry(lab),237);
    enterPlace(lab,237);
    enterPlace(lab,238);
    check('story/lab',[lab.labDiscovered,route(lab,237,'90.13').target,route(lab,244,'90.58').target],[true,244,248]);
    const money=at(56,192);
    check('story/no-cash',!!route(money,2203,'90.124'),false);
    money.plot.money=8;
    enterPlace(money,2204);
    check('story/dinner',[money.plot.money,money.food],[0,80+500/168]);
    const ruins=at(17,124);
    check('story/park',beginPlace(ruins),936);
    enterPlace(ruins,933);
    enterPlace(ruins,1);
    check('story/park-once',triggerAt(ruins,115),0);
    const loot=at(17,124);
    enterPlace(loot,952);
    const count=ground(loot).length;
    check('story/reward',count>0,true);
    check('story/no-repeat',[enterPlace(loot,952),ground(loot).length],[false,count]);
    const gate=at(57,192);
    enterPlace(gate,33);
    check('story/teleport',location(gate),'56,191');
    const blocked=at(17,124);
    blocked.ground[location(blocked)]=Array.from({length:580},(_,i)=>({id:'86.8',n:1,x:i%20,y:Math.floor(i/20)}));
    enterPlace(blocked,952);
    check('story/overflow',blocked.plot.pending.length>0,true);
    blocked.ground[location(blocked)]=[];
    check('story/collect',[collectPlotLoot(blocked),blocked.plot.pending.length,ground(blocked).length>0],[true,0,true]);
}
