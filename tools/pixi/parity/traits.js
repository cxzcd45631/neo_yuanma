import samples from './traits.json';
import {freshWorld,ground,equip,metabolism} from '../exploration';
import {seedPlot} from '../places';
import {trait,effort,reserveLimit} from '../traits';
import {visibility} from '../tracking';
import {moves,resolve,encounter} from '../combat';
import {loadLimit,sleepQuality} from '../needs';
import {pain,healing} from '../medicine';

const fields = 'fFoodConsumptionRate fWaterConsumptionRate m_fHealPerHourMod m_fBloodRestoreRate m_fImmuneRestoreRate m_fPainLeftBase m_fImmuneLeftBase m_fEncumberanceLimit m_fMoveReserve m_fFatigueModifier m_fDefense m_fMorale AttDmgMult DefDmgMult VisionRange BaseDetectionLevel m_fScent m_fTrackingThreshold MinLightLevel fSleepQuality m_fVisibility'.split(' ');
const stats = s => fields.map(name=>trait(s,name));
const item = id=>({id,x:0,y:0,n:1});
const player = (...skills)=>{
    const s=freshWorld();
    seedPlot(s,skills,[]);
    return s;
};
export function checkTraits(check) {
    const skills={53:1,50:3,24:'96.0',35:4,51:5,52:6,58:'96.1',59:7,60:8,61:'96.2',71:'96.3',72:9,57:10,87:16,97:'96.5',364:17,787:'96.11',781:18,782:19};
    for (const [id,skill] of Object.entries(skills)) {
        const name='trait/'+id;
        const expected=samples[name]?.slice();
        if (id==='781' && expected[16]===null) expected[16]=0; // malformed original scent
        check(name,stats(player(typeof skill==='number'?'91.'+skill:skill)),expected);
    }
    for (let i=0;i<5;i++) {
        const id='3.'+i, s=player();
        ground(s).push(item(id));
        equip(s,ground(s)[0]);
        s.loaded['载具']=[item('4.2')];
        s.fight={...encounter([s.x,s.y]),choice:'102'};
        const available=()=>moves(s.fight,s).includes('102');
        check('vehicle/'+id,[stats(s),available()],samples['vehicle/'+id]);
        check('visibility/'+id,visibility(s,[]),1);
        const blocked=structuredClone(s);
        blocked.ground['20,164']=Array.from({length:580},(_,n)=>({...item('86.8'),x:n%20,y:Math.floor(n/20)}));
        resolve(blocked,[],()=>0.5);
        check('blocked/'+id,[blocked.gear['载具'],blocked.loaded['载具'][0].id,blocked.fight.round],[id,'4.2',s.fight.round]);
        resolve(s,[],()=>0.5);
        check('drop/'+id,[!s.gear['载具'],available(),stats(s)],samples['drop/'+id]);
        check('cargo/'+id,ground(s)[0]?.inside?.[0]?.id,'4.2');
    }
    const runner=player('91.6','91.8','96.5');
    check('runner',[runner.reserve,effort(runner,2),loadLimit(runner),sleepQuality(runner,0)],[3,100/288,150,0.65]);
    runner.running=true;
    check('runner/load',[effort(runner,2,1),reserveLimit(runner,1)],[800/288,2]);
    const slow=player('91.7','91.9');
    slow.abdominalPain=true;
    slow.food=slow.water=100;
    metabolism(slow,1,false,false);
    check('slow',[slow.food,slow.water,pain(slow),healing(slow,['91.7','91.9']).rate],[100-75/168,100-50/72,20,0.11]);
}
