import sample from './longrun.json';
import { advance, freshWorld } from '../exploration';
import { injure } from '../medicine';
import { limits } from '../needs';

export function longrun(check) {
    const s = freshWorld();
    s.food = s.water = s.energy = 100;
    injure(s, '胸部');
    const weather = (world) => {
        world.front = 90;
        world.cloud = 0;
    };
    check('longrun/complete', [sample.done, sample.series.length], [true, 100]);
    for (let hour = 1; hour <= 100; hour++) {
        if (hour > 1 && hour % 24 === 1) {
            s.water += 2400 / limits.water;
            s.food += 1200 / limits.food;
        }
        advance(s, 'wait', [], 1, weather);
        const debt = ['food', 'water', 'energy'].map((k) => ((100 - s[k]) * limits[k]) / 100);
        check('longrun/hour/' + hour, [...debt, s.core], sample.series[hour - 1]);
        if (!s.health || s.turn !== hour + 1) throw Error('Interrupted survival run at ' + hour);
    }
}
