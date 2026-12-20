import sample from './dynamic.json';
import {advance, freshWorld} from '../exploration';
import {combatTick} from '../combat';
import {injure} from '../medicine';
import {limits} from '../needs';

export function dynamic(check) {
    let s = freshWorld();
    s.food = s.water = s.energy = 100;
    injure(s, '胸部');
    // The probe sets sleep quality to 1 and applies no campsite weather modifiers.
    s.camps['20,164']={selected:0,sites:[{id:1,base:[0,0,0,0,0],items:[]}]};
    check('dynamic/complete', [sample.done,sample.series.length], [true,100]);
    let ticks = 0;
    for (let turn=0; turn<100; turn++) {
        const phase=turn%20;
        if (!phase && turn) {
            s.water += 1600/limits.water;
            s.food += 1000/limits.food;
        }
        const weather = world => {
            world.cloud = phase===2 || phase===3 ? 2 : 0;
            world.front = world.cloud ? 72 : phase>=11 ? 98 : 89;
        };
        weather(s);
        if (phase===2) {
            ticks++;
            combatTick(s,[],[],()=>0.5,weather);
            s=JSON.parse(JSON.stringify(s));
        } else {
            const action=phase>=16 ? 'sleep' : phase===11 || phase===12 ? 'rest' : 'wait';
            advance(s,action,[],phase>=16 ? phase-15 : 1,weather);
        }
        const debt=['food','water','energy'].map(k=>(100-s[k])*limits[k]/100);
        check('dynamic/turn/'+(turn+1),[...debt,s.core],sample.series[turn]);
        if (!s.health || s.turn!==turn+2-ticks || s.combatSeconds!==36*ticks) throw Error('Interrupted cycle at '+turn);
    }

    let fight = freshWorld();
    fight.fires['20,164']=2;
    for (let i=1; i<=100; i++) {
        combatTick(fight,[],[],()=>0.5,world=>{world.front=89; world.cloud=0;});
        if(i===99) {
            fight=JSON.parse(JSON.stringify(fight));
            check('combat/fire/99',[fight.turn,fight.combatSeconds,fight.fires['20,164']],[1,3564,2]);
        }
    }
    check('combat/fire/100',[fight.turn,fight.combatSeconds,fight.fires['20,164']],[2,0,1]);
}
