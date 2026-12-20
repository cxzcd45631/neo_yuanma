import samples from './actors.json';
import {profile,relation,opinion,react,standing,regionalSource,makeActor,actions,friendly} from '../actors';
import {freshWorld} from '../exploration';
import {applyCondition,removePlotCondition,talkTo} from '../places';
import {encounter,moves,resolve,npcShot,skirmish} from '../combat';
import {patrol} from '../tracking';

export function checkActors(check) {
    for (const [label,expected] of Object.entries(samples)) {
        const [prefix,key]=label.split('/');
        if (prefix==='talk') check(label,talkTo(freshWorld(),+key),expected);
        if (prefix==='actor') {
            const p=profile(+key);
            check(label,[p.faction,p.moves,p.events.join(','),Array.from({length:15},(_,i)=>relation(+key,i))],expected);
        } else if (prefix==='action') {
            const m=actions.get(key);
            check(label,[m.min,m.max,m.priority,m.fatigue,m.chance],expected);
        }
    }
    const s=freshWorld();
    check('regional',[regionalSource({x:57,y:192}).id,regionalSource({x:20,y:158},()=>0.1).id],[14,26]);
    const npc=makeActor({x:20,y:164},18);
    s.roamers=[npc];
    const before=standing(s,18);
    applyCondition(s,604);
    const after=standing(s,18);
    check('conversion',[standing(s,18),friendly(s,npc)],[1,true]);
    removePlotCondition(s,604);
    check('rep/604',[before,after,standing(s,18)],samples['rep/604']);
    check('guard conversation',talkTo(freshWorld(),14),1396);
    const t=freshWorld();
    t.roamers=[makeActor({x:20,y:164},2)];
    t.fight={...encounter([20,164],2),home:'20,164',visible:true,choice:'23'};
    const offer=resolve(t,[],()=>0.9);
    check('offer',[offer,t.fight,t.roamers[0].peace,talkTo(t,offer)],[2,null,true,1328]);
    const u=freshWorld();
    u.fight={...encounter([20,164]),visible:true,choice:'35',cover:true};
    resolve(u,[],()=>0.8);
    check('cover step',[u.fight.cover,u.fight.range>=2],[true,true]);
    Object.assign(u.fight,{range:1,choice:'47',hp:300});
    resolve(u,[],()=>0.4);
    check('recovery',moves(u.fight,u),['wait']);
    u.fight.choice='wait';
    resolve(u,[],()=>0.4);
    check('recovered',moves(u.fight,u).includes('33'),true);
    const p=freshWorld();
    const guard=makeActor({x:21,y:165},14);
    p.roamers=[guard];
    const rules={cost:()=>1,value:()=>0,deposit:()=>true,threat:0};
    check('friendly patrol',!!patrol(p,()=>true,false,[],rules,()=>0.5),false);
    const gunner=makeActor({x:19,y:165},3);
    gunner.pack=[{id:'60.1',n:1},{id:'10.0',n:1}];
    const duel=freshWorld();
    duel.roamers=[gunner];
    duel.fight={...encounter([20,164],2),home:'19,165',visible:true,choice:'wait'};
    check('gunner/loaded',!!npcShot(gunner,3),true);
    resolve(duel,[],()=>0.98);
    check('gunner/miss-spends',[gunner.pack.length,!!npcShot(gunner,3)],[1,false]);
    const deer=makeActor({x:20,y:164},8);
    deer.hp=1;
    const hunt=freshWorld();
    hunt.roamers=[deer];
    hunt.fight={...encounter([19,165],8),range:1,home:'20,164',hp:1,visible:true,choice:'33',ambush:true};
    resolve(hunt,[],()=>0.5);
    check('hunt/deer',[hunt.fight,hunt.roamers.length,hunt.ground['20,164'].some(a=>a.id==='16.3')],[null,0,true]);
    const flight=freshWorld();
    const doe=makeActor({x:20,y:164},8);
    flight.roamers=[doe];
    flight.fight={...encounter([19,165],8),range:4,home:"20,164",visible:true,choice:"wait"};
    resolve(flight,[],()=>0.5);
    check("hunt/escape",[flight.fight,doe.x!==20 || doe.y!==164],[null,true]);
    const wolf=makeActor({x:19,y:163},26);
    wolf.hp=1;
    const guardState=freshWorld();
    guardState.roamers=[guard,wolf];
    // This melee fixture must be adjacent, independently of the earlier patrol.
    Object.assign(guard,{x:19,y:165});
    skirmish(guardState,guard,wolf,()=>0.8);
    check('guard/wild dog',[guardState.roamers.length,guardState.ground['19,163'][0].id],[1,'16.9']);
    const group=freshWorld();
    const party=[0,1].map(i=>({...makeActor({x:20,y:164},24),uid:'unit'+i}));
    group.roamers=[...party];
    react(group,party[0],'33');
    check('group/local hostility',[opinion(group,party[1]),standing(group,24)],[-10,0]);
    group.fight={...encounter([19,165],2),uid:'unit1',range:1,home:'20,164',hp:1,visible:true,choice:'33',ambush:true};
    resolve(group,[],()=>0.5);
    check('group/identity',[group.roamers.map(a=>a.uid),group.defeated.length],[['unit0'],0]);
}
