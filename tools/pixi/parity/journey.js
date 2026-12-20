import { consume } from '../provisions';
import { choices, match, points } from '../story';
import {
    freshWorld,
    terrainCode,
    passable,
    ground,
    sites,
    search,
    packSize,
    fitsPack,
    moveStack,
    advance,
    terrainCost,
    limitDarkTravel,
    initializeTerrainGround,
    burden,
} from '../exploration';
import {
    seedPlot,
    beginPlace,
    placeChoices,
    resolvePlace,
    enterPlace,
    expirePlotConditions,
} from '../places';
import { ring, takeStep } from '../tracking';
import { injure } from '../medicine';

export function pathToCamp(s) {
    const queue = [[s, []]],
        seen = new Set();
    for (const [p, path] of queue) {
        if (terrainCode({ ...p, plot: s.plot }) === 35) return path;
        for (const v of ring(p, 1)) {
            const key = v.x + ',' + v.y;
            if (!seen.has(key) && passable(v.x, v.y)) {
                seen.add(key);
                queue.push([v, [...path, v]]);
            }
        }
    }
    throw Error('Grayling unreachable');
}
// Isolate the map, search and plot rules from random patrols and unrelated encounters.
export function journey(check, checkpoint, routeName = "sprint") {
    const original = Math.random;
    try {
        Math.random = () => 0.96;
        play((name, actual, expected) => check('journey/' + routeName + '/' + name, actual, expected), checkpoint, routeName);
    } finally {
        Math.random = original;
    }
}
function play(check, checkpoint, routeName) {
    const strong = routeName === 'strong', fatal = routeName === 'fatal';
    const skills = [strong ? '91.9' : fatal ? '91.3' : '91.6'],
        visited = [];
    let s = freshWorld(),
        event = 2;
    for (const target of [12, 2117, 2115, 1]) {
        const path = match(choices(event, skills, visited), event === 2 ? ['90.1'] : []);
        check('opening/' + event, path?.target, target);
        if (event === 12) injure(s, '胸部');
        visited.push(event);
        event = path.target;
        if (!s.health) throw Error('dead ' + event + ' ' + s.message);
    }
    seedPlot(s, skills, visited);
    const route = pathToCamp(s);
    check('distance', route.length, 69);
    check('budget', points(skills).left >= 0, true);
    let drinks = 0;
    for (const v of route) {
        initializeTerrainGround(s);
        if ((!s.pack.length || s.water < 78) && s.ap > 0) {
            const site = sites(s, () => 0.01).find((option) => option.key === 'Apt01');
            if (site) {
                s.site = site.key;
                // Fixed accident and loot rolls, then seeded XML treasure rolls.
                let z = 18,
                    i = 0;
                search(
                    s,
                    skills,
                    () => [0.99, 0.001][i++] ?? (z = (z * 1664525 + 1013904223) >>> 0) / 4294967296,
                );
                const tool = ground(s).find((a) => a.id === '46.0');
                if (!s.pack.length && tool && fitsPack(s, tool))
                    moveStack(tool, ground(s), s.pack, packSize(s));
            }
        }
        for (const a of [...ground(s)]) {
            if (a.id === '98.1') while (s.water < 80 && consume(s, a, ground(s))) drinks++;
        }
        if (!s.ap) {
            advance(s, 'wait', skills);
            expirePlotConditions(s);
            if (!s.health || !s.ap) throw Error('Stranded at ' + s.x + ',' + s.y);
        }
        takeStep(s, v, terrainCost({ ...v, plot: s.plot }), skills, burden(s));
        limitDarkTravel(s, skills);
    }
    check('tool', s.pack[0]?.id, '46.0');

    event = beginPlace(s);
    check('entry', event, 1907);
    const actions = {
        1908: '90.15',
        1912: '46.0',
        1929: '90.12',
        1937: strong ? '91.9' : fatal ? '90.30' : '91.6',
        1946: '90.31',
        1949: '90.31',
        1965: '90.34',
        1967: '90.68',
        1971: '90.14',
        2018: '90.9',
        2023: '90.9',
        2040: '90.10',
    };
    const targets = [
        1908, 1910, 1912, 1914, 1926, 1929, 1937, 1940, 2186, 1936, 1945, 1946, 1949, 1953, 1965, 1967, 1971,
        1979, 1982, 2018, 2023, 2024, 2025, 2026, 2027, 2040, 2185, 2051, 2068, 2069, 2072, 2077, 2080, 2198,
    ];
    if (strong) {
        targets.splice(targets.indexOf(1926), 1, 1927);
        targets.splice(targets.indexOf(1940), 2, 1941, 1944);
    }
    if (fatal) {
        targets.splice(targets.indexOf(1940), 2, 1939, 2160);
        targets.splice(targets.indexOf(1979) + 1);
    }
    checkpoint?.(
        structuredClone({
            save: { scene: 'cryo', world: s, event, skills, visited, selected: [] },
            actions,
            targets,
            route,
            skills,
        }),
    );
    for (const target of targets) {
        const path = resolvePlace(
            placeChoices(s, event, skills),
            actions[event] ? [actions[event]] : [],
            () => strong && event === 1914 ? 0.5 : 0,
        );
        check('event/' + event, path?.target, target);
        if (!path || !enterPlace(s, path.target, path)) throw Error('blocked ' + event);
        event = path.target;
        s = JSON.parse(JSON.stringify(s));
        if (fatal && event === 1979) {
            check('death/reload', [s.health, s.plot.ending, placeChoices(s,event,skills).map(p=>p.target),
                enterPlace(s,2198)], [0,0,[1],false]);
            return;
        }
        if (!s.health) throw Error('dead ' + event + ' ' + s.message);
    }
    check('end', s.plot.ending, 2198);
    check('survived', [s.health > 0, drinks > 0, s.turn], [true, true, strong ? 36 : 35]);
}
