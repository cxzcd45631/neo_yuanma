// Compare deterministic measurements from complete console action pairs.
// Never infer a random hit, target or loot roll from the expected outcome.
import { advance, book, craft, freshWorld, ground, insert, kinds, planRecipe } from '../exploration';
import { encounter, resolve } from '../combat';

function load(before) {
    const p = before.player;
    const s = freshWorld();
    Object.assign(s, {
        x: p.x,
        y: p.y,
        ap: p.ap,
        blood: p.blood * 100,
        food: 100 - p.foodDebt / 1.68,
        water: 100 - p.waterDebt / 0.72,
        core: p.temperatureF,
        front: before.weather.temperatureF,
        turn: (before.hour + 19) % 24,
        cloud: before.weather.precipitation ? 2 : Number(before.weather.cloud),
    });
    s.wounds = Object.values(p.wounds)
        .filter((w) => w.cut || w.blunt || w.bleeding)
        .map((w) => ({
            site: w.name,
            cut: w.cut,
            blunt: w.blunt,
            infection: w.infection,
            bleed: w.bleeding,
            dressed: w.staunched,
        }));
    return s;
}

function crafting(s, before, after, test) {
    const recipe = book.find((r) => r.id === String(before.recipe));
    if (!recipe || !before.inputs) {
        test('supportedRecipe', before.recipe ?? 'missing', 'supported standard recipe');
        return;
    }
    for (const { type, count, durability } of Object.values(before.inputs)) {
        if (
            !kinds[type] ||
            !insert(ground(s), type, count, false, undefined, undefined, { condition: durability })
        ) {
            test('ingredient/' + type, false, true);
            return;
        }
    }
    const plan = planRecipe(s, recipe);
    if (plan) craft(s, recipe, plan);
    test('ap', s.ap - before.player.ap, after.player.ap - before.player.ap);
    const total = (data) =>
        Object.values(data.ground)
            .filter((i) => i.type === recipe.output)
            .reduce((sum, i) => sum + i.count, 0);
    test(
        'yield/' + recipe.output,
        ground(s)
            .filter((i) => i.id === recipe.output)
            .reduce((n, i) => n + i.n, 0),
        total(after) - total(before),
    );
}

function measure(action, before, after, test) {
    const s = load(before);
    if (action === 'craft') return crafting(s, before, after, test);
    const p = before.player,
        q = after.player;
    const skills = p.conditions['53'] ? ['91.1'] : [];
    const start = s.turn,
        water = s.water,
        food = s.food;
    if (action === 'turn') {
        advance(s, p.sleep ? 'sleep' : p.rest ? 'rest' : 'wait', skills);
    } else {
        // Only compare round costs. A neutral action avoids simulating an unknown attack.
        s.fight = { ...encounter([p.x, p.y]), range: p.range ?? 1, choice: 'wait' };
        resolve(s, skills, () => 0.99);
    }
    test('blood', s.blood / 100, q.blood);
    test('seconds', (s.turn - start) * 3600 + s.combatSeconds, (after.date - before.date) / 1000);
    test('foodDebt', (food - s.food) * 1.68, q.foodDebt - p.foodDebt);
    test('waterDebt', (water - s.water) * 0.72, q.waterDebt - p.waterDebt);
    test('ap', s.ap, q.ap);
    for (const [slot, w] of Object.entries(p.wounds)) {
        if (!w.cut && !w.bleeding) continue;
        const result = s.wounds.find((v) => v.site === w.name);
        test('bleeding/' + slot, result?.bleed ?? 0, q.wounds[slot].bleeding);
        test('cut/' + slot, result?.cut ?? 0, q.wounds[slot].cut);
    }
}

export function replay(stages, check) {
    const starts = new Map();
    let pairs = 0;
    for (const { label, data } of stages) {
        if (label === 'error') throw Error(data.message);
        const [action, phase] = label.includes('.') ? label.split('.') : ['turn', label];
        if (!['turn', 'combat', 'craft'].includes(action)) continue;
        if (phase === 'before') starts.set(action, data);
        if (phase !== 'after' || !starts.has(action)) continue;
        const name = 'lab/' + ++pairs + '/' + action + '/';
        measure(action, starts.get(action), data, (field, actual, expected) =>
            check(name + field, actual, expected),
        );
        starts.delete(action);
    }
    if (!pairs) throw Error('没有完整的回合、战斗或合成采样对');
}
