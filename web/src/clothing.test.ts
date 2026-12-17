import { expect, test } from "vitest";
import { campStats } from "./camp";
import { clothingStats, type Garment, type Worn } from "./clothing";
import { clothes } from "./content.json";
import { act } from "./game";
import { items, layout, receive } from "./inventory";
import { carried } from "./load";
import { plan, companionTurn } from "./partner";
import { fallAsleep } from "./rest";
import { put } from "./scavenge";
import {
  actors,
  expedition,
  initial,
  saveSchema,
  type Actor,
  type Game,
} from "./state";
import { settle } from "./survival";
import { safeRange } from "./weather";

const shirt = "78.3";
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)));
function field() {
  const s = expedition(123);
  s.mode = "stay";
  s.ground = [];
  s.weather!.temp = 80;
  s.weather!.precip = null;
  return s;
}
function wear(
  s: Game,
  actor: Actor,
  item: Garment = shirt,
  slot = 11,
  from: number | "ground" = "ground",
) {
  return act(s, { type: "wear", actor, item, slot, cell: s[actor], from });
}
function remove(
  s: Game,
  actor: Actor,
  item: Garment = shirt,
  slot = 11,
  to: "pack" | "ground" = "pack",
) {
  return act(s, { type: "remove", actor, item, slot, cell: s[actor], to });
}
function range(s: Game, a: Actor) {
  return safeRange(s.team[a].core!, false, false, campStats(s, a));
}
test("a real apartment search yields wearable face cloth with its stored dimensions", () => {
  // Each generated garment consumes one random draw (TreasureGroup).
  const rag = "4.0";
  const start = expedition(500282233);
  const durability = 0.4281742167659104;
  const city = act(start, { type: "move", id: 70 });
  const s = act(city, { type: "scavenge", site: 5 });
  expect(s.survey!.cells[70].loose[rag]).toBeUndefined();
  expect(s.ground).toContainEqual({
    cell: 70,
    item: rag,
    count: 1,
    durability,
  });
  expect(items[rag]).toMatchObject({
    name: "肮脏的布",
    outer: { width: 3, height: 2 },
    weight: 0.15,
  });
  expect(clothes[rag].slots).toMatchObject([{ slot: 17, ids: [734] }]);
  expect(
    act(s, {
      type: "wear",
      actor: "player",
      item: rag,
      slot: 17,
      cell: s.player,
      from: "ground",
      durability,
    }).team.player.worn,
  ).toEqual([{ slot: 17, item: rag, durability }]);
});

for (const a of actors) {
  test(
    a +
      " only gets condition 19 while wearing the shirt, including after reload",
    () => {
      let s = field();
      const weight = carried(s.team[a]).weight;
      put(s, s[a], shirt);
      s = act(s, { type: "pickup", actor: a, item: shirt });
      expect(carried(s.team[a]).weight).toBe(weight + 150);
      expect(range(s, a)).toEqual({ low: 82, high: 110 });
      const at = layout(s.team[a])!.find((t) => t.item === shirt)!.at;
      expect(wear(s, a, shirt, 11, at + 1)).toBe(s);
      const dressed = wear(s, a, shirt, 11, at);
      expect(wear(dressed, a, shirt, 11, at)).toBe(dressed);
      expect(layout(dressed.team[a])).not.toContainEqual(
        expect.objectContaining({ item: shirt }),
      );
      expect(carried(dressed.team[a]).weight).toBe(weight + 150);
      expect(dressed.ap).toBe(s.ap);
      expect(dressed.team[a].core).toBe(98.6);
      s = reload(reload(dressed));
      expect(s).toEqual(dressed);
      expect(range(s, a)).toEqual({ low: 78.5, high: 107 });
      expect(4 + campStats(s, a).insulation).toBe(3.5);
      const off = remove(s, a);
      expect(range(off, a)).toEqual({ low: 82, high: 110 });
      expect(carried(off.team[a]).weight).toBe(weight + 150);
      expect(remove(off, a)).toBe(off);
      settle(s);
      settle(off);
      expect(s.team[a].core).toBe(98.6);
      expect(off.team[a].core).toBeLessThan(98.6);
    },
  );
  test(
    a + " can dress directly with a full pack and refuses a lossy removal",
    () => {
      let s = field();
      s.team[a].bag = { water: 40, parts: 100, kit: 0, food: 0 };
      s.player = 70;
      s.ap = 0;
      put(s, s[a], shirt, 2);
      const before = carried(s.team[a]).weight;
      s = wear(s, a);
      expect(s.ground).toEqual([{ cell: s[a], item: shirt, count: 1 }]);
      expect(remove(s, a)).toBe(s);
      expect(s.team[a].worn).toHaveLength(1);
      expect(carried(s.team[a]).weight).toBe(before + 150);
      const dropped = reload(remove(s, a, shirt, 11, "ground"));
      expect(carried(dropped.team[a]).weight).toBe(before);
      expect(dropped.ground).toEqual([{ cell: s[a], item: shirt, count: 2 }]);
      expect(dropped.ap).toBe(0);
    },
  );
}
test("all imported slots round-trip and return the same garment to its cell", () => {
  expect(Object.keys(clothes)).toHaveLength(35);
  for (const item of Object.keys(clothes) as Garment[]) {
    for (const { slot } of clothes[item].slots) {
      const s = field();
      put(s, s.player, item);
      const on = reload(wear(s, "player", item, slot));
      expect(on.team.player.worn).toEqual([{ item, slot }]);
      const off = remove(on, "player", item, slot, "ground");
      expect(off.team).toEqual(s.team);
      expect(off.ground).toEqual(s.ground);
    }
  }
});
test("three stackable shirts, hoodie, coat and trousers have independent limits", () => {
  let s = field();
  put(s, s.player, shirt, 4);
  for (let n = 0; n < 3; n++) s = wear(s, "player");
  expect(wear(s, "player")).toBe(s);
  expect(range(s, "player")).toEqual({ low: 71.5, high: 101 });
  for (const item of ["78.7", "78.6", "95.0"] as const) {
    put(s, s.player, item, 2);
    const slot = item === "95.0" ? 4 : 11;
    s = wear(s, "player", item, slot);
    expect(wear(s, "player", item, slot)).toBe(s);
  }
  expect(range(s, "player")).toEqual({ low: 14, high: 71 });
  expect(range(remove(s, "player"), "player").low).toBe(17.5);
  expect(range(s, "ally").low).toBe(82);
});
test("a sleeping bag still applies once and is independent of equipped clothing", () => {
  let s = field();
  put(s, s.player, shirt);
  s = wear(s, "player");
  expect(campStats(s, "player").bonus).toBe(0);
  put(s, s.player, "14.1", 2);
  expect(campStats(s, "player")).toMatchObject({
    min: -48.5,
    insulation: -3,
    bonus: 0.1,
  });
  expect(campStats(remove(s, "player"), "player").min).toBe(-45);
});
test("only both feet cancel barefoot, at next refill for each member", () => {
  let s = field();
  for (const a of actors) {
    put(s, s[a], "50.0");
    put(s, s[a], "50.1");
    s = wear(s, a, "50.0", 2);
    expect(wear(s, a, "50.1", 2)).toBe(s);
    expect(clothingStats(s.team[a].worn)).toMatchObject({ min: -1, moves: 0 });
  }
  s = act(s, { type: "end" });
  expect(s.ap).toBe(4);
  for (const a of actors) s = wear(s, a, "50.1", 3);
  expect(s.ap).toBe(4);
  expect(plan(s).ap).toBe(4);
  s = reload(act(s, { type: "end" }));
  expect(s.ap).toBe(5);
  expect(plan(s).ap).toBe(5);
  s = reload(remove(s, "player", "50.0", 2));
  expect(s.ap).toBe(5);
  expect(act(s, { type: "end" }).ap).toBe(4);
});
test("unequip then hand over: no thermal bonus in transit and only the wearer gains it", () => {
  let s = field();
  put(s, s.player, shirt);
  s = remove(wear(s, "player"), "player");
  const at = layout(s.team.player)!.find((t) => t.item === shirt)!.at;
  s = act(s, { type: "transfer", from: "player", item: shirt, at });
  expect(range(s, "ally").low).toBe(82);
  const received = layout(s.team.ally)!.find((t) => t.item === shirt)!.at;
  s = wear(s, "ally", shirt, 11, received);
  expect(range(s, "player").low).toBe(82);
  expect(range(s, "ally").low).toBe(78.5);
});
test("old loose finds migrate exactly once with original counts and cursor", () => {
  const s = field(),
    cursor = s.survey!.seed;
  s.survey!.cells[70].loose[shirt] = 3;
  const migrated = reload(s);
  expect(migrated.survey!.cells[70].loose[shirt]).toBeUndefined();
  expect(migrated.survey!.seed).toBe(cursor);
  expect(migrated.ground).toEqual([{ cell: 70, item: shirt, count: 3 }]);
  expect(reload(migrated)).toEqual(migrated);
  expect(wear(migrated, "player")).toBe(migrated);
});
test("reject stale actions, sleeping members, wrong slots and invalid save layouts", () => {
  const s = field();
  put(s, s.ally, shirt);
  expect(wear(s, "ally", shirt, 4)).toBe(s);
  expect(
    act(s, {
      type: "wear",
      actor: "ally",
      item: shirt,
      slot: 11,
      from: "ground",
      cell: s.player,
    }),
  ).toBe(s);
  fallAsleep(s.team.ally.rest!);
  expect(wear(s, "ally")).toBe(s);
  for (const worn of [
    [{ item: "kit", slot: 11 }],
    [{ item: "95.1", slot: 11 }],
    Array(4).fill({ item: shirt, slot: 11 }),
    Array(2).fill({ item: "50.1", slot: 2 }),
  ]) {
    const bad = field();
    bad.team.player.worn = worn as Worn[];
    expect(saveSchema.safeParse(bad).success).toBe(false);
  }
  const demo = initial();
  demo.team.player.worn = [{ item: shirt, slot: 11 }];
  expect(saveSchema.safeParse(demo).success).toBe(false);
  expect(wear(demo, "player")).toBe(demo);
});
test("ally previews cold-weather dressing without mutation and respects hold, warmth and available slots", () => {
  const s = field();
  for (const cell of Object.values(s.survey!.cells)) cell.locations = [];
  put(s, s.ally, shirt);
  expect(companionTurn(s).ground).toEqual(s.ground);
  s.mode = "gather";
  const original = structuredClone(s);
  expect(plan(s).line).toContain("穿上棕色衬衫");
  expect(s).toEqual(original);
  const next = companionTurn(s);
  expect(next.team.ally.worn).toEqual([{ item: shirt, slot: 11 }]);
  expect(next.ground).toEqual([]);
  s.weather!.temp = 90;
  expect(companionTurn(s).team.ally.worn).toBeUndefined();
  s.weather!.temp = 60;
  s.team.ally.worn = Array(3).fill({ item: shirt, slot: 11 });
  const full = companionTurn(s);
  expect(full.ground).toContainEqual({ cell: s.ally, item: shirt, count: 1 });
  expect(full.team.ally.worn).toEqual(s.team.ally.worn);
});

test("ally considers only visible clothing and uses the correct foot", () => {
  const s = field();
  s.mode = "gather";
  for (const cell of Object.values(s.survey!.cells)) cell.locations = [];
  const before = plan(s);
  put(s, 70, shirt);
  expect(plan(s)).toEqual(before);
  put(s, s.ally, "50.1");
  const dressed = companionTurn(s);
  expect(dressed.team.ally.worn).toEqual([{ item: "50.1", slot: 3 }]);
  expect(dressed.ground).toEqual([{ cell: 70, item: shirt, count: 1 }]);
});
test("ally can wear with no grid space but refuses to reach the weight limit", () => {
  const s = field();
  s.target = s.ally;
  const m = s.team.ally;
  m.bag = { water: 40, parts: 100, kit: 0, food: 0 };
  put(s, s.ally, "50.0");
  expect(companionTurn(s).team.ally.worn).toHaveLength(1);
  m.bag = { water: 0, parts: 0, kit: 0, food: 0 };
  Object.assign(m.debt!, { food: 84, water: 36 });
  for (let n = 0; n < 17; n++) expect(receive(m, "86.9")).toBe(true);
  expect(carried(m)).toMatchObject({ weight: 9000, capacity: 10000 });
  expect(plan(s).line).toContain("负重");
  expect(companionTurn(s).ground).toEqual(s.ground);
  expect(wear(s, "ally", "50.0", 2).team.ally.worn).toHaveLength(1);
});
