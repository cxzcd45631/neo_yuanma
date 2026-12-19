import assert from 'node:assert/strict';
import {
    heading,
    distance,
    key,
    leaveTrail,
    fieldAction,
    patrol,
    populate,
    trackingState,
} from './tracking.ts';

const open = (x, y) => x >= 0 && y >= 0;
function world() {
    const dog = { x: 10, y: 14, home: '10,14', memory: 0, hp: 60 };
    return {
        ...trackingState(),
        x: 10,
        y: 10,
        turn: 10,
        ap: 5,
        cloud: 0,
        fires: {},
        energy: 80,
        wounds: [],
        reserve: 1,
        dogs: [dog],
        message: '',
        alerted: [],
        defeated: [],
    };
}
const s = world();
const dog = s.dogs[0];
assert.equal(distance(s, dog), 2);
patrol(s, open, false, []);
assert.equal(distance(s, dog), 1);
assert.deepEqual(s.tracks[dog.home].to, { x: 10, y: 12 });
assert.equal(patrol(s, open, false, []), dog);
fieldAction(s, 'main_hide', []);
s.scents[key(s)] = { age: 0, strength: 8, to: { x: 10, y: 10 } };
fieldAction(s, 'main_hidetracks', []);
assert.equal(s.scents[key(s)].strength, 4);
assert.equal(patrol(s, open, false, ['91.2']), undefined);
leaveTrail(s, { x: 11, y: 11 }, []);
assert.ok(s.scents['11,11'].strength > 0);
s.cloud = 2;
s.dogs = [];
for (let i = 0; i < 2; i++) patrol(s, open, false, []);
assert.deepEqual(s.tracks, {});

const t = world();
t.running = true;
leaveTrail(t, { x: 10, y: 10 }, []);
leaveTrail(t, { x: 10, y: 8 }, []);
t.y = 8;
t.running = false;
t.dogs[0].y = 12;
patrol(t, open, true, [], undefined, () => 0.5);
assert.deepEqual(t.dogs[0].target, { x: 10, y: 10 });
assert.equal(key(t.dogs[0]), '10,10');
const u = world();
u.dogs = [];
u.x = 20;
u.y = 164;
populate(u, open);
const count = u.dogs.length;
assert.ok(u.dogs.some((d) => d.home === '19,165'));
patrol(u, open, false, []);
populate(u, open);
assert.equal(u.dogs.length, count);
assert.equal(new Set(u.dogs.map(key)).size, count);

// A high terrain cost permits one step. Open ground lets the same hunter
// close the gap and engage during the remaining movement budget.
const rules = {
    cost: () => 1,
    threat: 0.05,
    value: (item) => item.n,
    deposit: () => false,
};
const fixed = () => 0.5;
const chase = world();
assert.equal(patrol(chase, open, false, [], rules, fixed), chase.dogs[0]);
const slow = world();
assert.equal(patrol(slow, open, false, [], { ...rules, cost: () => 3 }, fixed), undefined);
assert.equal(slow.dogs[0].y, 12);
const weak = world();
weak.dogs[0].hp = 20;
assert.equal(patrol(weak, open, false, [], { ...rules, threat: 0.6, cost: () => 3 }, fixed), undefined);
assert.equal(weak.dogs[0].y, 16);
const avoided = world();
Object.assign(avoided.dogs[0], { avoid: key(avoided), avoidTurns: 2 });
patrol(avoided, open, false, [], { ...rules, cost: () => 3 }, fixed);
assert.equal(avoided.dogs[0].y, 16);

for (const [strength, roll, tracker, expected] of [
    [2, 0.2, false, false],
    [2, 0.2, true, true],
    [4, 0.85, false, false],
    [4, 0.84, false, true],
]) {
    const w = world();
    w.dogs[0].tracker = tracker;
    w.scents['10,12'] = { strength, age: 0, to: { x: 10, y: 12 } };
    patrol(w, open, true, [], undefined, () => roll);
    assert.equal(w.dogs[0].activity === '追踪', expected);
}

const herd = world();
herd.dogs = [];
const deer = { x: 10, y: 12, kind: 8, home: { x: 10, y: 12 } };
herd.roamers = [deer];
patrol(herd, open, false, [], { ...rules, cost: () => 5 }, fixed);
assert.equal(deer.y, 14);
assert.equal(deer.activity, '逃跑');

// An adjacent looter that wins its morale check engages instead of fleeing.
const bravo = world();
bravo.dogs = [];
const thug = { x: 10, y: 12, kind: 2, home: { x: 10, y: 12 }, hp: 60 };
bravo.roamers = [thug];
assert.equal(patrol(bravo, open, false, [], rules, () => 0.95), thug);
assert.equal(thug.activity, '跟踪');
const coward = world();
coward.dogs = [];
const runner = { x: 10, y: 12, kind: 2, home: { x: 10, y: 12 }, hp: 60 };
coward.roamers = [runner];
assert.equal(patrol(coward, open, false, [], rules, () => 0.5), undefined);
assert.equal(runner.activity, '逃跑');
assert.ok(distance(coward, runner) > 1);

const camp = world();
camp.dogs = [];
const npc = { x: 10, y: 18, kind: 2, home: { x: 10, y: 18 } };
camp.roamers = [npc];
const loot = { id: '86.1', n: 2 };
camp.ground = { '10,16': [loot] };
camp.scents['10,16'] = { age: 0, strength: 4, to: { x: 10, y: 16 } };
patrol(camp, open, false, [], rules, fixed);
assert.equal(camp.ground['10,16'].length, 0);
assert.equal(npc.cargo, loot);
assert.equal(key(npc), key(npc.home));
const deposited = [];
patrol(camp, open, false, [], { ...rules, deposit: (_, item) => !!deposited.push(item) }, fixed);
assert.deepEqual(deposited, [loot]);
assert.equal(npc.cargo, undefined);

// Movement stays on the hex grid, including the original western fallback.
assert.deepEqual(
    heading({ x: 5, y: 6 }, { x: 5, y: 4 }, (x, y) => y !== 4),
    { x: 4, y: 5 },
);
assert.deepEqual(
    heading({ x: 5, y: 6 }, { x: 5, y: 4 }, () => false),
    { x: 5, y: 6 },
);
