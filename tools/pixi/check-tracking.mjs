import assert from 'node:assert/strict';
import { distance, key, leaveTrail, fieldAction, patrol, populate, trackingState } from './tracking.ts';

const open = (x,y) => x >= 0 && y >= 0;
function world() {
    const dog = {x: 10, y: 14, home: '10,14', memory: 0, hp: 60};
    return { ...trackingState(), x:10, y:10, turn:10, ap:5, cloud:0, fires:{},
        energy:80, dogs:[dog], message:'', alerted:[], defeated:[] };
}
const s = world();
const dog = s.dogs[0];
assert.equal(distance(s,dog), 2);
patrol(s, open, false, []);
assert.equal(distance(s,dog), 1);
assert.deepEqual(s.tracks[dog.home].to, {x:10, y:12});
assert.equal(patrol(s,open,false,[]), dog);
fieldAction(s,'main_hide',[]);
fieldAction(s,'main_hidetracks',[]);
assert.equal(patrol(s,open,false,[]), undefined);
leaveTrail(s, {x:11,y:11}, []);
assert.deepEqual(s.scents, {});
s.cloud = 2;
s.dogs = [];
for (let i=0;i<2;i++) patrol(s,open,false,[]);
assert.deepEqual(s.tracks,{});

const t = world();
t.running = true;
leaveTrail(t,{x:10,y:8},[]);
t.y = 8;
t.running = false;
t.dogs[0].y = 12;
patrol(t,open,true,[]);
assert.deepEqual(t.dogs[0].target, {x:10,y:8});
assert.equal(key(t.dogs[0]), '10,10');
const u = world();
u.dogs = [];
u.x=20;
u.y=164;
populate(u,open);
const count = u.dogs.length;
assert.ok(u.dogs.some(d => d.home === '19,165'));
patrol(u,open,false,[]);
populate(u,open);
assert.equal(u.dogs.length,count);
assert.equal(new Set(u.dogs.map(key)).size,count);
