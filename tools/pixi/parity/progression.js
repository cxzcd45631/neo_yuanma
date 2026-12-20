import native from './seizure.json';
import { freshWorld, ground, moveStack } from '../exploration';
import {
    travelPlotActors,
    applyCondition,
    unlockDevice,
    enterPlace,
    placeChoices,
    pendingPlotLoot,
    collectPlotLoot,
} from '../places';
import { makeActor } from '../actors';
import { units } from '../devices';
import { refreshPopulation, populationCaps } from '../tracking';
import { encounter, engageGroup, skirmish, resolve, moves, switchOpponent, rangedMode } from '../combat';
const item = (id, n = 1, inside) => ({ id, n, x: 0, y: 0, inside });
export function progression(check) {
    if (native.length !== 3) throw Error('Missing native seizure samples');
    for (const sample of native) {
        const player = freshWorld();
        player.gear = {};
        player.pack = sample.ids.map((id) => item(id));
        applyCondition(player, { 98: 653, 99: 682, 117: 811 }[sample.group]);
        check(
            'locker/native/' + sample.group,
            player.locker.map((a) => a.id),
            sample.selected,
        );
    }
    check(
        'actors/caps',
        [populationCaps.global, populationCaps.local],
        [native[0].globalCap, native[0].localCap],
    );
    const s = freshWorld();
    s.pack = [item('60.1', 1, [item('10.0', 3)])];
    s.gear['载具'] = '3.0';
    s.loaded['载具'] = [item('86.8', 3)];
    applyCondition(s, 811);
    check(
        'locker/vehicle',
        [s.locker.map((a) => a.id), s.pack.length, !!s.gear['载具']],
        [['3.0'], 1, false],
    );
    const loaded = JSON.parse(JSON.stringify(s));
    applyCondition(loaded, 654);
    applyCondition(loaded, 654);
    check(
        'locker/once',
        [loaded.locker.length, ground(loaded).length, ground(loaded)[0]?.inside?.[0]?.n],
        [0, 1, 3],
    );
    const nested = [item('5.0', 1, [item('60.1', 1, [item('10.0', 3)])])];
    const inner = nested[0].inside[0].inside;
    const before = JSON.stringify(nested);
    check('inventory/cycle', moveStack(nested[0], nested, inner, false), false);
    check('inventory/no-room', moveStack(inner[0], inner, nested, [0, 0]), false);
    check('inventory/rollback', JSON.stringify(nested), before);
    check('inventory/lift', moveStack(inner[0], inner, nested, false), true);
    const restored = JSON.parse(JSON.stringify(nested));
    check('inventory/conservation', [restored[0].inside[0].inside.length, restored[1]?.n], [0, 3]);
    const city = freshWorld();
    city.pack = [item('60.1', 1, [item('10.0', 3)])];
    enterPlace(city, 994);
    check('locker/tree', [city.locker.length, city.locker[0]?.inside?.[0]?.inside?.[0]?.n], [1, 3]);
    city.ground['20,164'] = Array.from({ length: 580 }, (_, i) => ({
        ...item('86.8'),
        x: i % 20,
        y: Math.floor(i / 20),
    }));
    enterPlace(city, 995);
    check('locker/full', pendingPlotLoot(city).length, 1);
    city.ground['20,164'] = [];
    check('locker/reclaim', [collectPlotLoot(city), ground(city).length], [true, 1]);
    const overflow = freshWorld();
    overflow.locker = Array.from({ length: 20 }, () => item('5.5'));
    applyCondition(overflow, 654);
    check(
        'locker/overflow',
        [
            ground(overflow).length > 0,
            pendingPlotLoot(overflow).length > 0,
            ground(overflow).length + pendingPlotLoot(overflow).length,
        ],
        [true, true, 20],
    );
    const fatal = freshWorld();
    enterPlace(fatal, 1939);
    enterPlace(fatal, 1979);
    check(
        'grayling/fatal',
        [
            fatal.health,
            placeChoices(fatal, 1979, []).map((p) => p.target),
            enterPlace(fatal, 1982),
            enterPlace(fatal, 2198),
            fatal.plot.ending,
        ],
        [0, [1], false, false, 0],
    );
    const ending = freshWorld();
    enterPlace(ending, 2198);
    check('ending/indiana', ending.plot.ending, 2198);
    const laptop = item('8.3', 1, [item('10.3', 120), item('35.1'), item('35.2'), item('35.3')]);
    s.pack = [laptop];
    check('software/skill', !!unlockDevice(s, laptop, []), true);
    check('software/laptop', [unlockDevice(s, laptop, ['91.0']), laptop.id], ['', '8.6']);
    for (const [id, mode] of [
        ['8.7', '8.9'],
        ['8.11', '8.13'],
        ['8.15', '8.17'],
    ]) {
        const target = item(id, 1, []);
        s.pack.push(target);
        const before = units(laptop);
        check('software/flat/' + id, [!!unlockDevice(s, target, ['91.0']), units(laptop)], [true, before]);
        target.inside.push(item('10.3', 100));
        check(
            'software/target/' + id,
            [unlockDevice(s, target, ['91.0']), target.id, units(laptop)],
            ['', mode, before - 30],
        );
    }
    for (const id of [19, 21, 22]) {
        let story = freshWorld();
        story.plot.characters = [{ creature: id, x: 40, y: 108 }];
        for (let turn = 0; turn < 160 && story.plot.characters.length; turn++) {
            travelPlotActors(story);
            if (turn === 3) story = JSON.parse(JSON.stringify(story));
        }
        check(
            'actors/journey/' + id,
            [story.plot.characters.length, !!story.plot.flags[636], !!story.plot.flags[640]],
            [0, id === 19, id === 21],
        );
    }
    const district = Object.assign(freshWorld(), { x: 55, y: 192, seen: ['57,192'], tensionClock: 0 });
    refreshPopulation(
        district,
        () => true,
        61000,
        () => 0.5,
    );
    check(
        'actors/frontier',
        district.roamers.map((a) => a.creature),
        [14, 14],
    );
    const shooter = makeActor({ x: 19, y: 165 }, 3);
    shooter.pack = [
        { id: '60.1', n: 1 },
        { id: '10.0', n: 1 },
    ];
    const rival = makeActor({ x: 21, y: 165 }, 26);
    skirmish(district, shooter, rival, () => 0.999);
    check('actors/ranged', [shooter.pack.length, rival.hp], [1, 60]);
    const duel = freshWorld();
    duel.gear['手持'] = '60.1';
    duel.pack = [item('10.0', 2)];
    duel.fight = { ...encounter([20, 163]), visible: true, choice: 'reload' };
    resolve(duel, [], () => 0.9);
    check('fight/reload', [duel.pack[0]?.n, !!rangedMode(duel), duel.combatSeconds], [1, true, 36]);
    const group = freshWorld();
    group.roamers = ['a', 'b'].map((uid) => ({
        ...makeActor({ x: 20, y: 164 }, 2),
        uid,
        hostile: true,
        hp: 12,
    }));
    group.fight = { ...encounter([20, 163], 2), home: '20,164', uid: 'a', hp: 12, visible: true, range: 1 };
    engageGroup(group);
    switchOpponent(group);
    check('fight/switch', [group.fight.uid, group.fight.others.length], ['b', 1]);
    group.fight.choice = '56';
    resolve(group, [], () => 0.01);
    check('fight/trip', moves(group.fight, group).includes('86'), true);
    group.fight.choice = '92';
    resolve(group, [], () => 0.9);
    check('fight/yield', moves(group.fight, group).includes('91'), true);
    group.fight.choice = '91';
    resolve(group, [], () => 0.5);
    check('fight/next', [group.roamers[1].peace, group.fight?.uid, group.combatSeconds], [true, 'a', 108]);
}
