// Load the checkout's TS rules without installing a second set of dependencies.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("../../web/", import.meta.url));
const { createServer } = await import(
  createRequire(root + "package.json").resolve("vite")
);
const server = await createServer({
  root,
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const load = (name) => server.ssrLoadModule("/src/" + name + ".ts");
const { act } = await load("game");
const { expedition, saveSchema } = await load("state");
const { beginStory, responses } = await load("story");
const { endurance } = await load("fieldwork");
const { allTiles, neighbors, terrainAt, gate } = await load("world");
const { eventTreasure } = await load("scavenge");
const { clock } = await load("clock");
const { reputation, standing, species } = await load("population");
const { combatants } = await load("battle");
const { carried } = await load("load");
const { receive } = await load("inventory");
const { updateMeters } = await load("metabolism");
const { run, actions } = JSON.parse(readFileSync(0, "utf8"));
let seq = 0;
function emit(phase, data = null) {
  console.log(JSON.stringify({ run, seq: ++seq, v: 1, phase, data }));
}
function apply(s, a) {
  const next = act(s, a);
  assert.notEqual(next, s, JSON.stringify(a));
  return next;
}
function state(s) {
  const m = s.team.player;
  const { col: x, row: y } = allTiles[s.player];
  const reserve = endurance(s).left;
  return {
    ap: s.ap,
    reserve,
    running: !!s.running,
    hidden: !!s.hidden,
    debt: m.rest.debt,
    food: m.debt.food,
    water: m.debt.water,
    x,
    y,
    time: clock(s.turn).date.getTime(),
    runEnabled: s.ap > 0 && reserve > 0,
  };
}
function pile(p) {
  if (p.item === "bottle2")
    return {
      item: "11.4",
      count: 1,
      children: [{ item: "98.1", count: 2, children: [] }],
    };
  return { item: p.item, count: p.count, children: (p.pocket ?? []).map(pile) };
}
const pack = (m) => ({ item: "5.5", count: 1, children: m.layout.map(pile) });
const reload = (s) => saveSchema.parse(JSON.parse(JSON.stringify(s)));
function loot() {
  const tables = [];
  for (const [table, qty] of [
    [234, 5],
    [234, 0],
    [234, 10],
    [234, 13],
    [324, 6],
    [325, 6],
  ]) {
    let s = expedition(65);
    s.mode = "stay";
    s.ally = s.player;
    s.ground = [];
    for (const m of [s.team.player, s.team.ally]) {
      m.bag = { food: 0, water: 0, parts: 0, kit: 0 };
      m.layout = [];
    }
    const draws = [];
    const tape =
      table === 234
        ? [
            0,
            0,
            0,
            0,
            0,
            0,
            ...(qty ? [0, qty === 13 ? 0.999999 : (qty - 5) / 8] : [0.99]),
          ]
        : [0, 0, 0, 0];
    eventTreasure(s, table, () => {
      assert(tape.length);
      const value = tape.shift();
      draws.push(value);
      return value;
    });
    assert.equal(tape.length, 0);
    const row = { table, draws, piles: s.ground.map(pile) };
    tables.push(row);
    if (table === 234 && qty === 5) {
      s = reload(apply(s, { type: "pickup", actor: "player", item: "11.5" }));
      row.pickup = pack(s.team.player);
      const bottle = s.team.player.layout.find((t) => t.item === "11.5");
      s = apply(s, {
        type: "container",
        route: { root: { at: bottle.at, item: "11.5" }, inside: [] },
        actor: "player",
        item: "55.4",
        at: 0,
        to: "pack",
      });
      s = reload(apply(s, { type: "transfer", from: "player", item: "55.4" }));
      row.after = pack(s.team.player);
      row.receiver = pack(s.team.ally);
    }
  }
  return { tables };
}
function npc() {
  const p = expedition(110, "michigan").population;
  const faction = species[1].faction,
    start = standing(p, 1);
  reputation(p, faction, 7);
  const after = standing(p, 1);
  reputation(p, faction, -7);
  return { faction, start, after, restored: standing(p, 1) };
}
function battle() {
  let s = expedition(110, "michigan");
  s.population.list = [1, 2].map((id) => ({
    id,
    kind: id,
    born: 1,
    cell: s.player,
  }));
  s.population.next = 3;
  s = apply(s, { type: "engage", id: 1 });
  // Match the two independent range fixtures in labBattle.
  s.battle.ranges = { 1: 2, 2: 5 };
  s.battle.range = 2;
  const ids = combatants(s).map((c) => c.id);
  s = apply(s, { type: "target", round: 1, id: 2 });
  const next = s.battle.target === 2;
  const firstRange = s.battle.range;
  s = apply(s, { type: "target", round: 1, id: 1 });
  return {
    count: ids.length,
    both: ids.includes(1) && ids.includes(2),
    next,
    prev: s.battle.target === 1,
    ranges: [firstRange, s.battle.range],
  };
}
function city(original) {
  let s = structuredClone(original);
  s.player = gate;
  s.purse = { band: true, cents: 0 };
  s = apply(s, { type: "city", op: "enter" });
  const free = act(s, { type: "service", id: 835, balance: 0 }) !== s;
  s.purse.cents = 5000;
  const before = s.team.player.debt;
  const result = act(s, { type: "service", id: 835, balance: 5000 });
  const after = result.team.player.debt;
  original.team.player.debt = result.team.player.debt;
  return {
    free,
    paid: result !== s,
    cents: result.purse.cents,
    food: after.food - before.food,
    water: after.water - before.water,
  };
}
function main() {
  emit("hello");
  let s = expedition(110, "michigan", { player: ["91.2"] });
  s.mode = "stay";
  beginStory(s);
  for (const key of ["91.2", "", "90.1", "", "", ""]) {
    const node = s.story.node;
    assert(
      responses(s).some((r) => r.key === key),
      node + " " + key,
    );
    emit("choice", { node, key });
    s = apply(s, { type: "choice", node, key });
  }
  assert(!s.story.node);
  emit("ready", state(s));
  for (const [i, action] of actions.entries()) {
    const tag = { action, step: i + 1 };
    let extra = {};
    if (action === "disabled") s.reserve = 0;
    if (action === "partial") s.ap = 0.25;
    if (action === "overload") {
      // Mirror load.test.ts at the first overloaded refill, before AP falls to zero.
      const m = s.team.player;
      m.bag = { food: 0, water: 0, kit: 0, parts: 0 };
      m.layout = [];
      for (let n = 0; n < 19; n++) assert(receive(m, "86.9"));
      Object.assign(m.debt, { food: 84, water: 36 });
      updateMeters(m);
      s.ap = 2;
      assert.equal(carried(m).level.id, 56);
      s = reload(s);
    }
    emit("before", { ...tag, state: state(s) });
    let next = s;
    if (["run", "hide", "disabled"].includes(action)) {
      next = act(s, {
        type: action === "disabled" ? "run" : action,
        cell: s.player,
      });
    } else if (["move", "partial", "overload"].includes(action)) {
      const id = neighbors[s.player].find(
        (n) => allTiles[n].passable && terrainAt(n, s.mapSeed).cost === 1,
      );
      assert.notEqual(id, undefined, "no cost-one neighbor");
      next = act(s, { type: "move", id });
      extra = {
        cost: terrainAt(id, s.mapSeed).cost,
        arrived: next.player === id,
        overload: carried(s.team.player).level.id === 56,
      };
    } else if (action === "end") next = apply(s, { type: "end" });
    else extra = { loot, npc, battle, city }[action](s);
    if (action === "disabled" && next === s) {
      emit("rejected", { ...tag, state: state(s), reason: "disabled" });
      delete s.reserve;
      continue;
    }
    emit("accepted", tag);
    s = next;
    emit("settled", { ...tag, state: state(s), extra });
  }
  emit("done");
}
try {
  main();
} finally {
  await server.close();
}
