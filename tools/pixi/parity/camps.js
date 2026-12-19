import { takeStep } from '../tracking';
import samples from './camps.json';
import { campStats, drawCamps, visitCamp, discover, transferCamp, wakeReason } from '../camp';
import {
    exploreLab,
    advance,
    ground,
    insert,
    treasureRules,
    search,
    searchResultText,
    shelter,
} from '../exploration';

export function checkCamps(world, check) {
    if (samples.length !== 7 || samples[0].changes.length !== 5) throw Error('Missing camp samples');
    // The SWF shuffles the list. Replay each observed branch at the midpoint of its interval.
    for (const { table, ids, changes } of samples) {
        const [group, , range] = treasureRules.get(String(table)).aTreasures.split('x');
        const [low, high] = range.split('-').map(Number);
        const tickets = [0, high > low ? Math.min(0.999, (ids.length - low) / (high - low)) : 0];
        if (!group.includes('.')) {
            for (const id of ids) {
                let left = 0;
                for (const entry of treasureRules.get(group).aTreasures.split('|')) {
                    const [code, chance] = entry.split('x');
                    if (code === id) {
                        tickets.push(left + Number(chance) / 2, 0, ...Array(5).fill(0.5));
                        break;
                    }
                    left += Number(chance);
                }
            }
        }
        const sites = drawCamps(String(table), () => tickets.shift() ?? 0.5);
        check(
            'camp/terrain/' + table,
            sites.map((site) => '12.' + site.id),
            ids,
        );
        const stats = () => {
            const c = campStats(sites[0]);
            return [c.fSleepQuality, c.m_fHealPerHourMod, c.WetTempAdjustMod, c.awareness, c.visibility];
        };
        for (const [index, { id, delta }] of changes.entries()) {
            const before = stats();
            sites[0].items.push({ id, n: 1 });
            check(
                'camp/gear/' + index,
                stats().map((n, i) => n - before[i]),
                delta,
            );
        }
    }
    const s = world();
    const tile = visitCamp(s, '519', () => 0);
    const site = tile.sites[0];
    const floor = ground(s);
    insert(floor, '14.0', 1, false);
    check('camp/store', transferCamp(s, site, floor[0]), true);
    check('camp/separate', [site.items.length, tile.sites[1].items.length, floor.length], [1, 0, 0]);
    const loaded = JSON.parse(JSON.stringify(s));
    const restored = visitCamp(loaded, '519', () => {
        throw Error('Camp rerolled');
    }).sites[0];
    check('camp/reload', [restored.items[0].id, restored.base], ['14.0', site.base]);
    check('camp/take', transferCamp(loaded, restored, restored.items[0]), true);
    check(
        'camp/limit',
        [discover(tile, [3, 4], 3), discover(tile, [3], 3), tile.sites.length],
        [true, false, 3],
    );
    const legacy = world();
    legacy.shelters['20,164'] = 4;
    check('camp/legacy', shelter(legacy).site.id, 4);
    const visitor = world();
    check('camp/cryo-start', exploreLab(visitor), false);
    takeStep(visitor, { x: 20, y: 163 }, 1, []);
    takeStep(visitor, { x: 20, y: 164 }, 1, []);
    check('camp/cryo-return', exploreLab(visitor), true);
    const replay = JSON.parse(JSON.stringify(visitor));
    check(
        'camp/cryo-once',
        [
            exploreLab(replay),
            shelter(replay).site.id,
            shelter(replay)
                .site.items.map((a) => a.id)
                .sort(),
        ],
        [false, 8, ['26.2', '26.3']],
    );
    const sleeper = world();
    sleeper.energy = 30;
    sleeper.front = 80;
    sleeper.fires['20,164'] = 3;
    const quality = 1.35 + shelter(sleeper).fSleepQuality;
    advance(sleeper, 'sleep', [], 1);
    check('camp/sleep', sleeper.energy, 30 + 10 * quality);
    sleeper.core = 95;
    check('camp/cold', wakeReason(sleeper, 2, 0), '体温异常');
    sleeper.core = 98;
    sleeper.dogs = [{ x: sleeper.x, y: sleeper.y }];
    check(
        'camp/noise',
        wakeReason(sleeper, 2, 0.3, () => 0.2),
        '附近有动静',
    );
    // Exercise the group-12 reward path without adding new drops to the original tables.
    const house = treasureRules.get('40');
    const original = house.aTreasures;
    try {
        house.aTreasures = '12.4x1x1';
        const player = world();
        player.site = 'House01';
        player.searchLocations['20,164'] = ['103.0'];
        player.searchRewardClock = Date.now() - 3600000;
        search(player, [], () => 0.5);
        check(
            'camp/found',
            [player.foundCamp, player.found.length, searchResultText(player).includes('露营地')],
            [true, 0, true],
        );
    } finally {
        house.aTreasures = original;
    }
}
