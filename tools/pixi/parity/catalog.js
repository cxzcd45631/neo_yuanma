import { consume } from '../provisions';
import { insertFound, prepareTester, units, tickDevices, toggle, storeInside } from '../devices';
import { book, kinds, freshWorld, ground, insert, planRecipe, craft } from '../exploration';
import { reverseRecipe } from '../crafting';

function totals(rows) {
    const quantities = new Map();
    for (const [id, n] of rows) quantities.set(id, (quantities.get(id) ?? 0) + n);
    return [...quantities.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function checkCatalog(samples, check) {
    const item = (id, n = 1) => ({ id, n, x: 0, y: 0 });
    const torch = item('34.0'),
        aa = item('33.1'),
        cell = item('10.3', 2);
    const loose = [aa, cell];
    check(
        'power/wrong-slot',
        [storeInside(torch, cell, loose), toggle(torch), loose.length],
        [false, false, 2],
    );
    check(
        'power/load',
        [storeInside(aa, cell, loose), storeInside(torch, aa, loose), toggle(torch), loose.length],
        [true, true, true, 0],
    );
    tickDevices([torch]);
    check('power/first-hour', [torch.id, units(torch)], ['34.1', 1]);
    tickDevices([torch]);
    check('power/empty', [torch.id, units(torch), torch.inside.length], ['34.0', 0, 1]);
    const rtg = item('33.6');
    tickDevices([rtg]);
    check('power/rtg', units(rtg), 10);
    const found = [];
    insertFound(found, '19.4', 1, () => 0);
    check('power/search', [found[0].inside[0].n, units(found[0])], [2, 2]);
    const world = freshWorld();
    const snacks = [item('101.1'), item('101.16')];
    consume(world, snacks[0], snacks);
    check('food/crackers', [world.food, world.water], [80 + 100 / 168, 80 - 50 / 72]);
    consume(world, snacks[0], snacks);
    check('food/berries', [world.poison, snacks.length], [24, 0]);
    const items = samples.filter((r) => !r.recipe);
    const runs = samples.filter((r) => r.recipe);
    check('catalog/items', Object.keys(kinds).sort(), items.map((r) => r.id).sort());
    check('catalog/recipes', book.map((r) => r.id).sort(), runs.map((r) => r.id).sort());
    if (
        items.length !== 537 ||
        runs.length !== 105 ||
        items.some((r) => !r.type || r.failure) ||
        runs.some((r) => r.failure)
    )
        throw Error('Incomplete original catalog');
    for (const row of runs) {
        const recipe = book.find((r) => r.id === row.id);
        const s = freshWorld();
        s.gear = {};
        const skills = [];
        // Reproduce the native probe's inventory, including a charged tester.
        for (const id of row.ids) {
            if (id.startsWith('91.')) skills.push(id);
            else if (!insert(ground(s), id, 1, false)) throw Error('No room for ' + id + ' in ' + row.id);
        }
        if (row.ids.includes('19.4')) prepareTester(ground(s).find((a) => a.id === '19.4'));
        const plan = planRecipe(s, recipe, skills);
        const prefix = 'catalog/' + row.id;
        if (row.missing.length) {
            check(prefix + '/blocked', [!!plan, row.outputs.length], [false, 0]);
            continue;
        }
        if (row.id === '79' && plan) {
            const empty = structuredClone(s);
            ground(empty).find((a) => a.id === '19.4').inside = [];
            insert(ground(empty), '10.3', 1, false);
            const before = JSON.stringify(empty);
            check(
                'catalog/no-power',
                !planRecipe(empty, recipe, skills) &&
                    !!craft(empty, recipe, plan, skills) &&
                    JSON.stringify(empty) === before,
                true,
            );
        }
        if (row.id === '90' && plan) {
            const tired = structuredClone(s);
            tired.ap = 0;
            const before = JSON.stringify(tired);
            check(
                'catalog/no-ap',
                !!craft(tired, recipe, plan, skills) && JSON.stringify(tired) === before,
                true,
            );
        }
        const error = plan ? craft(s, recipe, plan, skills) : 'no plan';
        check(prefix + '/cost', error || 5 - s.ap, row.hours);
        if (error) continue;
        const outputs = ground(s).map((a) => [a.id, a.n]);
        for (const fire of Object.values(s.fires)) outputs.push([fire < 0.1 ? '97.1' : '97.0', 1]);
        const expected = row.outputs.slice();
        // Tools are returned, counted once per instance, not once per requirement.
        // Preserve spare duplicates when the same multitool serves several slots.
        const spare = row.ids.filter((id) => !id.startsWith('91.'));
        recipe.parts.forEach((p, i) => {
            if (!p.tool) for (const id of plan[i]) spare.splice(spare.indexOf(id), 1);
        });
        for (const id of spare) expected.push([id, 1]);
        if (row.id === '27')
            check(
                prefix + '/water',
                outputs.filter(([id]) => id.startsWith('98.')).reduce((a, [, n]) => a + n, 0),
                6,
            );
        else if (row.id === '91') {
            const n = new Map(totals(outputs)).get('86.12');
            check(prefix + '/salvage', n >= 1 && n <= 3, true);
        } else check(prefix + '/items', totals(outputs), totals(expected));
        if (recipe.reverse) {
            const product = ground(s).find((a) => a.id === recipe.output);
            const reverse = product && reverseRecipe(product);
            const undo = reverse && planRecipe(s, reverse, skills);
            check(prefix + '/undo', !!undo && !craft(s, reverse, undo, skills), true);
        }
    }
}
