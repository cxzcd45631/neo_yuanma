import { expect, test } from "vitest";
import { campStats } from "./camp";
import { durabilityLabel, type Worn } from "./clothing";
import { clothes } from "./content.json";
import { act } from "./game";
import { layout, receive } from "./inventory";
import { carried } from "./load";
import { companionTurn, plan } from "./partner";
import { put } from "./scavenge";
import { actors, expedition, saveSchema, type Game } from "./state";
import { settle } from "./survival";

const shirt = "78.3";
const piece = (durability?: number): Worn => ({
  item: shirt,
  slot: 11,
  durability,
});
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)));
function field() {
  const s = expedition(123);
  s.mode = "stay";
  s.ground = [];
  s.weather!.temp = 80;
  s.weather!.precip = null;
  return s;
}

for (const a of actors) {
  test(
    a +
      " wears only equipped clothing, with no reroll of legacy or stored items",
    () => {
      const s = field();
      const m = s.team[a];
      m.worn = [{ item: shirt, slot: 11 }];
      receive(m, shirt, 0.56);
      put(s, s[a], shirt, 1, 0.14);
      const loaded = reload(reload(s));
      expect(loaded).toEqual(s);
      settle(loaded);
      expect(loaded.team[a].worn).toEqual([piece(0.9993)]);
      expect(layout(loaded.team[a])).toEqual(layout(m));
      expect(loaded.ground).toEqual(s.ground);
      expect(reload(loaded)).toEqual(loaded);
    },
  );
  test(
    a + " loses protection and weight before exposure when a shirt breaks",
    () => {
      const s = field();
      const m = s.team[a];
      const weight = carried(m).weight;
      m.worn = [piece(0.0007)];
      expect(carried(m).weight).toBe(weight + 150);
      put(s, s[a], "4.0", 2);
      settle(s);
      expect(m.core).toBeLessThan(98.6);
      expect(m.worn).toBeUndefined();
      expect(carried(m).weight).toBe(weight);
      expect(campStats(s, a).min).toBe(0);
      expect(s.ground).toEqual([
        { cell: s[a], item: "4.0", count: 7 },
        { cell: s[a], item: "86.1", count: 5 },
      ]);
      const next = act(reload(s), { type: "end" });
      expect(next.ground).toEqual(s.ground);
      expect(
        next.log.filter((line) => line.includes("棕色衬衫损坏")),
      ).toHaveLength(1);
    },
  );
}

test("selecting one of two identical-looking shirts preserves its exact condition across every move", () => {
  let s = field();
  const worn = 0.51231,
    other = 0.51232;
  expect(durabilityLabel(worn)).toBe(durabilityLabel(other));
  s.team.player.worn = [piece(other), piece(worn)];
  const remove = {
    type: "remove",
    actor: "player",
    cell: s.player,
    item: shirt,
    slot: 11,
    to: "pack",
    index: 1,
    durability: worn,
  } as const;
  expect(act(s, { ...remove, index: 0 })).toBe(s);
  s = reload(act(s, remove));
  expect(s.team.player.worn).toEqual([piece(other)]);
  const at = layout(s.team.player)!.find((t) => t.item === shirt)!.at;
  expect(
    act(s, {
      type: "wear",
      actor: "player",
      cell: s.player,
      item: shirt,
      slot: 11,
      from: at,
      durability: other,
    }),
  ).toBe(s);
  s = act(s, { type: "place", from: "player", at, into: 87 });
  s = reload(act(s, { type: "transfer", from: "player", item: shirt, at: 87 }));
  const gift = layout(s.team.ally)!.find((t) => t.item === shirt)!;
  expect(gift.durability).toBe(worn);
  put(s, s.ally, shirt, 1, other);
  s = reload(act(s, { type: "drop", actor: "ally", item: shirt, at: gift.at }));
  expect(s.ground.map((g) => g.durability)).toEqual([other, worn]);
  const pickup = {
    type: "pickup",
    actor: "ally",
    item: shirt,
    durability: worn,
  } as const;
  s = reload(act(s, pickup));
  expect(act(s, pickup)).toBe(s);
  expect(layout(s.team.ally)!.find((t) => t.item === shirt)!.durability).toBe(
    worn,
  );
  s = act(s, {
    type: "wear",
    actor: "ally",
    cell: s.ally,
    item: shirt,
    slot: 11,
    from: "ground",
    durability: other,
  });
  expect(s.team.ally.worn).toEqual([piece(other)]);
  expect(s.ground).toHaveLength(0);
});
test("one layer can expire during a sleep hour without losing the other layers", () => {
  const s = field();
  s.team.player.rest!.debt = 35;
  s.team.player.worn = [piece(0.45), piece(0.0001), piece(0.3)];
  const next = act(s, { type: "sleep" });
  expect(next.team.player.worn).toEqual([
    piece(0.45 - 0.0007),
    piece(0.3 - 0.0007),
  ]);
  expect(campStats(next, "player").min).toBe(-7);
  expect(reload(next)).toEqual(next);
});
test("a broken shoe restores the barefoot penalty on this refill, and leaves shoe materials", () => {
  const s = field();
  s.team.player.worn = [
    { slot: 2, item: "50.0", durability: 0.0006 },
    { slot: 3, item: "50.5", durability: 0.8 },
  ];
  const next = act(s, { type: "end" });
  expect(next.ap).toBe(4);
  expect(next.team.player.worn).toEqual([
    { slot: 3, item: "50.5", durability: 0.799 },
  ]);
  expect(next.ground.map((g) => [g.item, g.count])).toEqual([
    ["4.4", 2],
    ["86.2", 1],
    ["86.19", 1],
  ]);
});
test("non-degrading components survive even when the main replacement table is empty", () => {
  const s = field();
  s.team.player.worn = [
    { slot: 11, item: "78.6", durability: 0.0003 },
    { slot: 2, item: "50.6", durability: 0.02 },
  ];
  s.team.ally.worn = [
    { slot: 4, item: "95.2", durability: 0.1 },
    { slot: 2, item: "50.7", durability: 0.02 },
  ];
  settle(s);
  expect(s.team.ally.worn).toEqual([
    { slot: 4, item: "95.2", durability: 0.1 - 0.0009 },
  ]);
  expect(s.ground.map((g) => [g.cell, g.item, g.count])).toEqual([
    [s.player, "4.1", 10],
    [s.player, "86.1", 20],
    [s.player, "4.0", 4],
    [s.player, "86.2", 1],
    [s.player, "86.19", 1],
    [s.ally, "86.19", 1],
  ]);
  expect(reload(s)).toEqual(s);
});
test("already broken items use the second replacement table, and small positive durability remains visible", () => {
  const s = field();
  expect(durabilityLabel(0)).toBe("耐久 0.0%");
  expect(durabilityLabel(0.00001)).toBe("耐久 0.1%");
  expect(durabilityLabel()).toBe("耐久 100.0%");
  s.team.player.worn = [piece(0)];
  settle(s);
  expect(s.ground).toEqual([]);
  expect(s.team.player.worn).toBeUndefined();
});
test("ally selects the better copy without changing the piles during planning", () => {
  const s = field();
  s.target = s.ally;
  put(s, s.ally, shirt, 1, 0.1);
  put(s, s.ally, shirt, 1, 0.8);
  const original = structuredClone(s);
  expect(plan(s).line).toContain("穿上棕色衬衫");
  expect(s).toEqual(original);
  const taken = companionTurn(s);
  expect(taken.team.ally.worn).toEqual([piece(0.8)]);
  expect(taken.ground).toEqual([s.ground[0]]);
});
test("save validation rejects invalid condition and duplicate piles, including implicit full condition", () => {
  for (const value of [-0.001, 1.001, NaN, Infinity]) {
    const s = field();
    s.team.player.worn = [piece(value)];
    expect(saveSchema.safeParse(s).success).toBe(false);
  }
  const s = field();
  put(s, s.player, shirt);
  s.ground.push({ ...s.ground[0], durability: 1 });
  expect(saveSchema.safeParse(s).success).toBe(false);
  s.ground = [{ item: "kit", cell: s.player, count: 1, durability: 0.6 }];
  expect(saveSchema.safeParse(s).success).toBe(false);
  s.ground = [];
  s.team.player.layout = layout(s.team.player)!;
  s.team.player.layout[0].durability = 0.5;
  expect(saveSchema.safeParse(s).success).toBe(false);
});
test("all imported garments follow their wear tables and leave a valid save with a full pack", () => {
  for (const [item, def] of Object.entries(clothes)) {
    const s = field();
    s.team.ally.bag = { water: 40, parts: 100, kit: 0, food: 0 };
    s.team.ally.worn = [
      {
        item: item as Worn["item"],
        slot: def.slots[0].slot,
        durability: def.wear || 1,
      },
    ];
    settle(s);
    if (def.wear) {
      expect(s.team.ally.worn).toBeUndefined();
      expect(s.ground.length > 0).toBe(def.replacements.flat().length > 0);
    } else {
      expect(s.team.ally.worn).toHaveLength(1);
      expect(s.ground).toHaveLength(0);
    }
    expect(reload(s)).toEqual(s);
  }
});
