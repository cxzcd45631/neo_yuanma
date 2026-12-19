import sample from './medical.json';
import {advance, freshWorld, metabolism} from '../exploration';
import {healing, pain, recover, settleWounds, treat} from '../medicine';
import {illness} from '../provisions';

export function checkMedical(check) {
    function patient() {
        const s = freshWorld();
        s.wounds.push({site:'胸部', cut:0.2, bleed:0.2, infection:0.1, dressed:false});
        return s;
    }
    // The SWF invokes only the wound slot, excluding whole-body regeneration.
    for (const mode of ['untreated','washed','dressed']) {
        const s = patient(), w = s.wounds[0];
        if (mode === 'washed') treat(s,'98.1');
        if (mode === 'dressed') treat(s,'4.2');
        const rate = healing(s,['91.1']).rate;
        for (let i=0;i<=6;i++) {
            if (i) settleWounds(s,rate,[]);
            check('wound/'+mode+'/'+i,[rate,w.cut,w.bleed,w.infection,w.dressed,s.blood/100,s.immunity/100],sample[mode][i]);
        }
    }

    // Port regressions, including a serialized round trip while both drugs are active.
    for (const action of ['wait','rest','sleep']) {
        let s = patient();
        for (const id of ['4.2','55.3','55.4']) treat(s,id);
        for (let h=1;h<=12;h++) {
            if (h === 3) s = JSON.parse(JSON.stringify(s));
            advance(s,action);
            check('medicine/'+action+'/'+h,[s.analgesic,s.fading,s.antibiotic,s.blood],
                [Math.max(0,4-h),Number(h===4),12-h,100]);
        }
    }
    const fight = patient();
    fight.antibiotic = 2;
    recover(fight,0.1,[],0.078125,0.01,Math.random,false);
    const w = fight.wounds[0];
    check('combat infection',[fight.immunity,fight.antibiotic],[100-w.infection*w.cut+0.008,2]);
    const s = freshWorld();
    s.immunity = 90;
    s.poison = 1;
    illness(s,[]);
    check('poison II',[s.immunity,pain(s)],[59,30]);
    for (let i=0;i<24;i++) illness(s,[],()=>0);
    check('poison III',[s.poisonSevere,s.immunity,pain(s)],[24,29,76]);
    for (let i=0;i<24;i++) illness(s,[]);
    check('poison cleared',[s.immunity,pain(s)],[90,0]);
    s.cholera = 1;
    illness(s,[]);
    const water = s.water;
    metabolism(s,1,false,false);
    check('cholera II',[s.choleraLate,s.vomiting,s.diarrhea,(water-s.water)*0.72],[3,4,4,6.5]);
    for (let i=0;i<3;i++) illness(s,[],()=>0);
    check('cholera III',[s.choleraSevere,s.immunity],[3,89]);
    treat(s,'55.4');
    check('cholera treated',[s.choleraSevere,s.immunity],[0,90]);
}
