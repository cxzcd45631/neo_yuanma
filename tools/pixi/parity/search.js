import timeline from './search-refresh.json';
import { refreshPool, refreshVisibleSearch, drawLoot, sites } from '../exploration';
import searchCatalog from './search-catalog.json';
import searchDrops from './search-drops.json';
import { identifyFinds, itemName, generateFinds, minimumLight } from '../devices';
import searchPreview from './search-preview.json';
import {
    equip,
    removeGear,
    searchResultText,
    rollGroups,
    moveStack,
    kinds,
    searchEffects,
    treasureRules,
    searchStats,
    insert,
    search,
} from '../exploration';

export function checkSearch(world, check) {
    const pool = { sites: [] };
    if (timeline.length !== 13) throw Error('Missing search refresh samples');
    for (const [index, row] of timeline.entries()) {
        const { hour, visible = true, passable = true, take = 0 } = row.step;
        pool.sites.splice(0, take);
        refreshPool(pool, hour, visible, passable, 1, (initial) =>
            drawLoot(initial ? '575' : '69').map(([id]) => id),
        );
        check(
            'refresh/native/' + index,
            [pool.sites.slice(), pool.updated ?? null],
            [row.sites, row.updated],
        );
    }
    const overdue = { sites: [], updated: 1 };
    let calls = 0;
    refreshPool(overdue, 401, true, true, 1, () => {
        calls++;
        return [];
    });
    check('refresh/300-hours', [calls, overdue.updated], [300, 401]);
    const skipped = { sites: [], updated: 3 };
    refreshPool(
        skipped,
        5,
        true,
        true,
        0.2,
        () => ['103.0'],
        () => 0.7,
    );
    check('refresh/no-roll', [skipped.sites.length, skipped.updated], [0, 3]);
    const seen = world();
    refreshVisibleSearch(seen, [], () => 0.5);
    const origin = '20,164';
    check('refresh/visible', Object.keys(seen.searchLocations).length > 1, true);
    seen.ground[origin] = [];
    seen.searchLocations[origin] = [];
    const restored = JSON.parse(JSON.stringify(seen));
    refreshVisibleSearch(restored, [], () => {
        throw Error('Reload rerolled loot');
    });
    check('refresh/reload', [restored.ground[origin], sites(restored).length], [[], 0]);
    restored.y--;
    refreshVisibleSearch(restored, [], () => 0.5);
    restored.y++;
    refreshVisibleSearch(restored, [], () => 0.5);
    check('refresh/return', [restored.ground[origin], sites(restored).length], [[], 0]);
    const old = world();
    old.searchLocations[origin] = [];
    check('refresh/legacy-empty', sites(old).length, 0);
    const duplicate = world();
    duplicate.site = 'House01';
    duplicate.siteIndex = 2;
    duplicate.searchLocations[origin] = ['103.0', '103.11', '103.0'];
    search(duplicate, [], () => 0.99);
    check('refresh/selection', duplicate.searchLocations[origin], ['103.0', '103.11']);
    const tile = '20,164';
    if (searchPreview.length !== 420) throw Error('Incomplete search preview samples');
    for (const row of searchPreview) {
        const site = {
            45: 'Apt01',
            50: 'Apt02',
            51: 'House01',
            52: 'House02',
            53: 'Office01',
            54: 'Office02',
            55: 'Forest01',
            56: 'Forest02',
            57: 'Grass01',
            58: 'Garage01',
            61: 'Cryo01',
            1725: 'GBS01',
            1726: 'CrashForest',
            1727: 'CrashSwamp',
        }[row.encounter];
        if (!site) throw Error('Missing location ' + row.encounter);
        const sample = world();
        sample.site = site;
        const skills = row.items.filter((id) => id.startsWith('91.'));
        sample.tools = row.items.filter((id) => !skills.includes(id));
        for (const id of sample.tools) {
            if (id === '34.1' || id === '102.3') {
                const slot = id === '34.1' ? '照明' : '眼部';
                sample.gear[slot] = id;
                sample.loaded[slot] = [
                    {
                        id: id === '34.1' ? '33.1' : '33.0',
                        n: 1,
                        x: 0,
                        y: 0,
                        inside: [{ id: '10.3', n: 1, x: 0, y: 0 }],
                    },
                ];
            } else sample.pack.push({ id, n: 1, x: 0, y: 0 });
        }
        const stats = searchStats(sample, skills, row.light, undefined, row.coefficient);
        const percent = (n) => Math.min(100, Math.max(0, Math.round(n * 100)));
        check(
            `search-preview/${row.encounter}/${row.period}/${row.items.join('+') || 'none'}`,
            [
                stats.loot,
                stats.safe,
                stats.quiet,
                minimumLight(sample, skills),
                stats.lootChance,
                stats.accidentChance,
                stats.creatureChance,
            ],
            [
                ...[row.loot, 1 - row.accident, 1 - row.creature].map(percent),
                row.minimum,
                row.loot,
                row.accident,
                row.creature,
            ],
        );
        const effects = searchEffects(sample, skills);
        check(
            'search-bonus/' + row.encounter + '/' + row.period + '/' + (row.items.join('+') || 'none'),
            [effects.loot.map(Number), effects.accidents],
            [row.bonusLoot.filter((id) => id !== 3 && id !== 0), row.bonusAccidents.filter((id) => id > 1)],
        );
    }
    function contents(items) {
        return items.map((a) => [a.id, a.n, contents(a.inside ?? [])]);
    }
    if (searchDrops.length !== 25) throw Error('Incomplete search drop samples');
    // Replay the native choice and wear draw without assuming matching RNG seeds.
    const choices = treasureRules
        .get('412')
        .aTreasures.split('|')
        .map((r) => r.split('x'));
    for (const [i, row] of searchDrops.slice(6, 18).entries()) {
        const original = row.items[0];
        let ticket = 0;
        for (const [id, chance] of choices) {
            if (id === original.id) {
                ticket += Number(chance) / 2;
                break;
            }
            ticket += Number(chance);
        }
        const rolls = [ticket, 0.5, original.condition];
        const items = generateFinds(row.table, () => rolls.shift() ?? 0.5);
        check(
            'found/wear/' + i,
            [contents(items), items[0]?.condition !== undefined, items[0]?.condition ?? 1],
            [contents(row.items), original.wears, original.condition],
        );
    }
    for (const row of searchDrops.slice(0, 6)) {
        const generated = generateFinds(row.table, () => 0.5);
        check('found/' + row.table, contents(generated), contents(row.items));
        check(
            'identify/contents/' + row.table,
            generated.flatMap((a) => a.inside?.map(itemName) ?? []),
            row.items.flatMap((a) => a.inside.map((b) => b.description)),
        );
    }
    for (const row of searchDrops.slice(18)) {
        const items = generateFinds(row.table, () => 0.5);
        check(
            'identify/table/' + row.table,
            items.map((a) => [a.id, !!a.identified, itemName(a)]),
            row.items.map((a) => [a.id, a.identified, a.description]),
        );
    }
    const unknown = generateFinds('45', () => 0);
    const fungus = unknown.find((a) => a.id === '101.7');
    const pill = { id: '55.4', n: 1, x: 0, y: 0 };
    const bottle = { id: '11.5', inside: [pill] };
    identifyFinds([...unknown, bottle], ['91.1']);
    check(
        'identify/medical',
        [itemName(fungus), itemName(pill), !!bottle.identified],
        ['蘑菇', '阿莫西林(抗生素)', true],
    );
    identifyFinds(unknown, ['91.12']);
    check('identify/botany', [!!fungus.identified, itemName(unknown[0])], [true, '水']);
    const moved = [{ id: '55.4', n: 1, x: 0, y: 0 }];
    moveStack(pill, bottle.inside, moved, true);
    check('identify/move', JSON.parse(JSON.stringify(moved)).map(itemName), ['白色药片', '阿莫西林(抗生素)']);
    const shooter = world();
    const floor = (shooter.ground[origin] = [{ id: '60.1', n: 1, x: 0, y: 0 }]);
    identifyFinds(floor, ['91.16']);
    check(
        'identify/equip',
        [
            equip(shooter, floor[0]),
            removeGear(shooter, '手持', false),
            !!shooter.ground[origin][0]?.identified,
        ],
        [true, true, true],
    );
    const group = (id, ticket, reward) => [...rollGroups(id, () => ticket, reward)].map((a) => a[0]);
    check(
        'rare/house',
        [false, true].map((reward) => group('40', 0.025, reward).includes('414')),
        [false, true],
    );
    check('rare/alternative', group('411', 0.07, true), ['101.1']);
    check('rare/boundary', group('16', 0.15, false), []);
    const incident = world();
    incident.site = 'House01';
    incident.searchLocations[origin] = ['103.0'];
    const before = incident.searchRewardClock;
    search(incident, [], () => 0);
    const text = searchResultText(incident);
    check(
        'event/accident',
        [
            incident.searchEvent,
            before - incident.searchRewardClock,
            text.includes('指节受伤'),
            text.includes('这次什么也没找到'),
            text.includes('警醒'),
        ],
        [100, 30000, true, true, true],
    );
    const reward = world();
    reward.site = 'House01';
    reward.searchLocations[origin] = ['103.0'];
    reward.searchRewardClock = Date.now() - 3600000;
    const started = Date.now();
    search(reward, [], () => 0.5);
    check(
        'rare/reward-clock',
        [reward.searchEvent, reward.searchRewardClock >= started, reward.found.length > 0],
        [0, true, true],
    );
    // Exercise all referenced tables with low, middle and high RNG draws.
    function valid(a) {
        return (
            Number.isInteger(a.n) &&
            a.n > 0 &&
            a.n <= kinds[a.id].max &&
            (a.condition === undefined || (a.condition >= 0 && a.condition <= 1)) &&
            (!a.notes || a.notes.length === a.n) &&
            (a.inside ?? []).every(valid)
        );
    }
    for (const id of Object.keys(searchCatalog.treasureTables)) {
        check(
            'found/table/' + id,
            treasureRules.has(id) &&
                [0, 0.5, 0.999].every((value) => generateFinds(id, () => value).every(valid)),
            true,
        );
    }
    const house = world();
    house.site = 'House01';
    house.searchLocations[tile] = ['103.0'];
    // No accident, win loot, select only the container group, then a worn bag.
    const tickets = [0.99, 0, 0.99, 0.99, 0.99, 0.99, 0.99, 0.01, 0, 0.1, 0, 0.37];
    const error = search(house, [], () => tickets.shift() ?? 0.99);
    check(
        'found/ground',
        [
            !error,
            house.foundDetails[0]?.condition,
            house.ground[tile]?.find((a) => a.id === '5.3')?.condition,
        ],
        [true, 0.37, 0.37],
    );
    const lamp = world();
    lamp.site = 'House01';
    lamp.searchLocations[tile] = ['103.0'];
    lamp.gear['照明'] = '34.1';
    lamp.loaded['照明'] = [{ id: '33.1', n: 1, x: 0, y: 0, inside: [{ id: '10.3', n: 1, x: 0, y: 0 }] }];
    const unselected = searchStats(lamp);
    lamp.tools = ['34.1'];
    check('search/lamp-bonus', searchStats(lamp).lootChance - unselected.lootChance, 0.2);
    search(lamp, [], () => 0.99);
    check('search/lamp-empty', [lamp.gear['照明'], lamp.loaded['照明'][0].inside.length], ['34.0', 0]);
    for (const [ticket, id] of [
        [0.015, '7.0'],
        [0.025, '9.0'],
    ]) {
        const seq = [ticket, 0, 0.011];
        const item = generateFinds('417', () => seq.shift() ?? 0.5)[0];
        const saved = [];
        insert(saved, item.id, item.n, false, undefined, undefined, item);
        check(
            'search/notes/' + id,
            [item.id, !!item.notes?.[0], saved[0].notes?.[0]],
            [id, true, item.notes?.[0]],
        );
    }
}
