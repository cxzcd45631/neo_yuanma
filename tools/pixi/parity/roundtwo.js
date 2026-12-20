import sample from './roundtwo.json';
import { weatherTick } from '../climate';
import { freshWorld, burden } from '../exploration';
import { combatTick } from '../combat';
import { actions } from '../actors';
import { effort } from '../traits';
import { limits } from '../needs';

export function checkRoundtwo(check) {
    const weather = sample.weatherSeries;
    check('roundtwo/weather/sample', [
        weather.length,
        weather.every(row => row.slice(1, 4).every(Number.isFinite)),
        weather.every(row => !row[4] || row[5]),
    ], [72, true, true]);
    check('roundtwo/weather/transitions', [
        weather.some(row => row[4]),
        weather.slice(1).some((row, i) => row[4] !== weather[i][4]),
        weather.slice(1).some((row, i) => row[5] !== weather[i][5]),
    ], [true, true, true]);

    // With unknown original random inputs, each smoothed observation must still
    // lie between the minimum and maximum raw weather for that hour.
    const summer = (1 - Math.cos(8 * Math.PI / 6)) / 2;
    const season = (jan, july) => jan + summer * (july - jan);
    const low = season(8, 58), high = season(25, 80), variance = season(42, 25);
    for (let i = 1; i < weather.length; i++) {
        const hour = (6 + weather[i][0]) % 24;
        const base = low + (high - low) * (1 - Math.cos(hour * Math.PI / 12)) / 2;
        const min = weather[i - 1][1] * 0.85 + (base - variance) * 0.15;
        const max = weather[i - 1][1] * 0.85 + (base + variance) * 0.15;
        check('roundtwo/weather/bounds/' + weather[i][0],
            weather[i][1] >= min - 1e-7 && weather[i][1] <= max + 1e-7, true);
    }

    const callCounts = [];
    for (const [previous, chance, tail] of [
        [0, 0, [0.9, 0.9, 0.5]],
        [2, 100, [0.1, 0.1, 0.5, 0.5, 0.5]],
        [1, 100, [0.9, 0.1, 0.5, 0.5]],
        [2, 0, [0.9, 0.9, 0.9, 0.9, 0.5]],
    ]) {
        const world = Object.assign(freshWorld(), {
            turn: 2, cloud: previous, precipChance: chance, cloudChance: chance,
        });
        const rolls = [0.5, 0.5, 0.5, ...tail];
        let index = 0;
        weatherTick(world, () => rolls[index++] ?? 0.5);
        callCounts.push([index, world.cloud]);
    }
    check('roundtwo/weather/randomCalls', callCounts, [[6, 0], [8, 2], [7, 1], [8, 0]]);

    const battle = sample.battleSeries;
    check('roundtwo/battle/sample', [
        battle.length,
        battle.some(row => row[5] > 0.001),
        battle.some(row => row[5] <= 0.001),
        battle.some(row => row[7] > 0.001),
        battle.every(row => !row[12] || row[13].split('|').includes(row[12])),
    ], [20, true, true, true, true]);
    check('roundtwo/battle/vitals', [
        battle.every(row => row[17] > 90 && row[17] < 100),
        battle.at(-1)[1],
        battle.at(-1)[2],
    ], [true, true, true]);
    const world = freshWorld();
    world.food = world.water = world.energy = 100;
    for (const row of battle) {
        const action = actions.get(row[12].split('.')[1]);
        if (action) world.energy = Math.max(0, world.energy - effort(world, action.fatigue, burden(world)));
        combatTick(world, [], [], () => 0.5, current => {
            current.front = 70;
            current.cloud = 0;
        });
        const debt = ['food', 'water', 'energy'].map(field => (100 - world[field]) * limits[field] / 100);
        check('roundtwo/battle/tick/' + row[0], debt, row.slice(14, 17));
    }
}
