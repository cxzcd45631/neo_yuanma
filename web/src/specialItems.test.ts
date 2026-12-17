import { expect, test } from "vitest";
import { act } from "./game";
import { beginStory, responses } from "./story";
import { eventTreasure, put } from "./scavenge";
import { layout } from "./inventory";
import { memberConditions } from "./conditionState";
import { expedition, saveSchema, teamSight, refreshExploration, type Game } from "./state";
import { advanceIllness } from "./illness";
import { clothingStats } from "./clothing";
import { scavengingData as data } from "./content.json";
import type { Garment } from "./clothing";

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)));
function stream(...values: number[]) {
  return () => {
    if (!values.length) throw Error("unexpected draw");
    return values.shift()!;
  };
}
function wearGround(s: Game, item: Garment, durability?: number) {
  return act(s, {
    type: "wear",
    actor: "player",
    item,
    slot: 17,
    cell: s.player,
    from: "ground",
    durability,
  });
}
function eventBranch(s: Game, key: string) {
  return (
    responses(s)
      .find((r) => r.key === key)
      ?.edges.map((e) => e.dest) ?? []
  );
}

test("node 86 treasure is portable, transferable, droppable and save-stable", () => {
  const s = expedition(110, "michigan");
  expect(eventTreasure(s, 13, stream(0, 0))).toEqual({ "11.3": 1 });
  expect(s.survey!.cells[s.player].loose["11.3"]).toBeUndefined();
  const picked = act(s, { type: "pickup", actor: "player", item: "11.3" });
  expect(picked).not.toBe(s);
  expect(picked.ground.some((t) => t.item === "11.3")).toBe(false);
  const stack = layout(picked.team.player)!.find((t) => t.item === "11.3")!;
  expect(stack.count).toBe(1);
  expect(act(picked, { type: "pickup", actor: "player", item: "11.3" })).toBe(
    picked,
  );
  expect(reload(picked)).toEqual(picked);
  const passed = act(picked, {
    type: "transfer",
    from: "player",
    item: "11.3",
    at: stack.at,
  });
  const allyStack = layout(passed.team.ally)!.find((t) => t.item === "11.3")!;
  const dropped = act(passed, {
    type: "drop",
    actor: "ally",
    item: "11.3",
    at: allyStack.at,
  });
  expect(dropped.ground).toContainEqual({
    cell: dropped.ally,
    item: "11.3",
    count: 1,
  });
  expect(reload(dropped)).toEqual(dropped);
});

test("real table 415 creates an XM54 with valid table 595 contents", () => {
  let draw = 0;
  for (const entry of data.groups[415][0]) {
    if (entry.ref === "102.6") {
      draw += entry.chance / 2;
      break;
    }
    draw += entry.chance;
  }
  const s = expedition(110, "michigan");
  s.ground = [];
  expect(eventTreasure(s, 415, stream(draw, 0, 0.5))["102.6"]).toBe(1);
  const mask = s.ground.find((t) => t.item === "102.6")!;
  expect(mask.durability).toBe(0.5);
  for (const filter of mask.pocket ?? [])
    expect(["40.0", "40.1"]).toContain(filter.item);
  expect(reload(s)).toEqual(s);
});

test("face depths stack independently and live conditions follow removal", () => {
  const s = expedition(63, "michigan");
  s.ground = [];
  put(s, s.player, "4.0");
  put(s, s.player, "102.4");
  put(s, s.player, "102.5");
  put(s, s.player, "102.6", 1, undefined, [{ at: 0, item: "40.0", count: 1 }]);
  let on = wearGround(s, "4.0");
  expect(on).not.toBe(s);
  // Both items use depth zero; the second one must not silently replace it.
  expect(wearGround(on, "102.4")).toBe(on);
  on = wearGround(on, "102.6");
  on = wearGround(on, "102.5");
  expect(on.team.player.worn).toHaveLength(3);
  const active = memberConditions(on.team.player);
  expect(active.has(605)).toBe(true);
  expect(active.has(734)).toBe(true);
  expect(active.has(736)).toBe(true);
  expect(reload(on)).toEqual(on);
  const off = act(on, {
    type: "remove",
    actor: "player",
    item: "102.6",
    slot: 17,
    cell: on.player,
    to: "ground",
  });
  expect(memberConditions(off.team.player).has(605)).toBe(false);
  expect(memberConditions(off.team.player).has(736)).toBe(true);
});

test("XM54 without a cartridge has no 605; an exhausted cartridge becomes 40.1", () => {
  const empty = expedition(64, "michigan");
  empty.ground = [];
  put(empty, empty.player, "102.6");
  const unprotected = wearGround(empty, "102.6");
  expect(memberConditions(unprotected.team.player).has(605)).toBe(false);

  const s = expedition(65, "michigan");
  s.ground = [];
  put(s, s.player, "102.6", 1, undefined, [
    { at: 0, item: "40.0", count: 1, durability: 0.08 },
  ]);
  const picked = act(s, { type: "pickup", actor: "player", item: "102.6" });
  const at = layout(picked.team.player)!.find((t) => t.item === "102.6")!.at;
  const worn = act(picked, {
    type: "wear",
    actor: "player",
    item: "102.6",
    slot: 17,
    cell: picked.player,
    from: at,
  });
  expect(memberConditions(worn.team.player).has(605)).toBe(true);
  const ended = act(worn, { type: "end" });
  const mask = ended.team.player.worn!.find((t) => t.item === "102.6")!;
  expect(mask.pocket).toEqual([{ at: 0, item: "40.1", count: 1 }]);
  expect(memberConditions(ended.team.player).has(605)).toBe(false);
  expect(ended.log.some((message) => message.includes("XM54滤芯已耗尽"))).toBe(
    true,
  );
  expect(reload(ended)).toEqual(ended);
});

test("lit smudge provides 546 while carried and loses it after burning out", () => {
  const s = expedition(66, "michigan");
  s.mode = "stay";
  s.ground = [];
  put(s, s.player, "18.5");
  const picked = act(s, { type: "pickup", actor: "player", item: "18.5" });
  expect(memberConditions(picked.team.player).has(546)).toBe(true);
  expect(reload(picked)).toEqual(picked);
  const once = act(picked, { type: "end" });
  expect(memberConditions(once.team.player).has(546)).toBe(true);
  const twice = act(once, { type: "end" });
  expect(memberConditions(twice.team.player).has(546)).toBe(false);
  expect(twice.team.player.hands?.some((t) => t.item === "18.5")).not.toBe(
    true,
  );
  expect(reload(twice)).toEqual(twice);
});

test("a hand-only item fails cleanly when both hands are occupied", () => {
  const s = expedition(660, "michigan");
  s.ground = [];
  s.team.player.hands = [
    { at: 20, item: "18.4", count: 1 },
    { at: 21, item: "18.4", count: 1 },
  ];
  put(s, s.player, "18.5");
  expect(act(s, { type: "pickup", actor: "player", item: "18.5" })).toBe(s);
  expect(s.ground).toEqual([{ cell: s.player, item: "18.5", count: 1 }]);
});

test("XM54 applies vision and detection only with a live cartridge and preserves explored history", () => {
  const s = expedition(65, "michigan");
  s.turn = 4;
  s.ground = [];
  s.team.ally.rest!.hours = 3;
  expect(teamSight(s).size).toBe(13);
  put(s, s.player, "102.6");
  const empty = wearGround(s, "102.6");
  expect(teamSight(empty).size).toBe(13);
  expect(clothingStats(empty.team.player.worn)).toMatchObject({ vision: 0, detection: 0 });

  const valid = expedition(65, "michigan");
  valid.turn = 4;
  valid.ground = [];
  valid.team.ally.rest!.hours = 3;
  put(valid, valid.player, "102.6", 1, undefined, [{ at: 0, item: "40.0", count: 1, durability: 0.08 }]);
  const on = wearGround(valid, "102.6");
  expect(teamSight(on).size).toBe(7);
  expect(clothingStats(on.team.player.worn)).toMatchObject({ vision: -1, detection: 0.125 });
  refreshExploration(on);
  const explored = new Set(on.seen);
  expect(reload(on)).toEqual(on);
  const off = act(on, { type: "remove", actor: "player", item: "102.6", slot: 17, cell: on.player, to: "ground" });
  expect(teamSight(off).size).toBe(13);
  expect(clothingStats(off.team.player.worn)).toMatchObject({ vision: 0, detection: 0 });
  expect([...explored].every((id) => off.seen.includes(id))).toBe(true);

  const depleted = act(on, { type: "end" });
  expect(depleted.team.player.worn!.find((t) => t.item === "102.6")?.pocket).toEqual([
    { at: 0, item: "40.1", count: 1 },
  ]);
  const unequipped = structuredClone(depleted);
  delete unequipped.team.player.worn;
  expect(teamSight(depleted).size).toBe(teamSight(unequipped).size);
  expect([...explored].every((id) => depleted.seen.includes(id))).toBe(true);
});

test("coarse filter chains 735 and 736 by source time and successor rolls without render draws", () => {
  const s = expedition(67, "michigan");
  s.ground = [];
  put(s, s.player, "4.0");
  const on = wearGround(s, "4.0");
  expect(on.team.player.illness?.effects).toEqual([
    { id: 735, left: 0.01, count: 1 },
    { id: 736, left: 0.01, count: 1 },
  ]);
  beginStory(on);
  on.story!.node = 555;
  on.story!.visited = [2, 555];
  on.story!.flags[223] = 1;
  expect(eventBranch(on, "90.69")).toContain(2045);

  const kept = structuredClone(on);
  advanceIllness(kept.team.player, stream(0, 0));
  expect(kept.team.player.illness?.effects).toEqual([
    { id: 735, left: 0.01, count: 1 },
    { id: 736, left: 0.01, count: 1 },
  ]);
  const expired = structuredClone(on);
  advanceIllness(expired.team.player, stream(0, 0.5));
  expect(expired.team.player.illness?.effects).toEqual([{ id: 735, left: 0.01, count: 1 }]);
  expect(memberConditions(expired.team.player).has(736)).toBe(false);
  expect(eventBranch(expired, "90.69")).toEqual([556, 557]);
  const before = JSON.stringify(expired);
  expect(eventBranch(expired, "90.69")).toEqual([556, 557]);
  expect(JSON.stringify(expired)).toBe(before);
  const resumed = reload(expired);
  advanceIllness(resumed.team.player, stream(0, 0));
  expect(memberConditions(resumed.team.player).has(736)).toBe(true);
  resumed.story!.node = 0;
  const off = act(resumed, { type: "remove", actor: "player", item: "4.0", slot: 17, cell: resumed.player, to: "ground" });
  expect(memberConditions(off.team.player).has(734)).toBe(false);
  expect(memberConditions(off.team.player).has(735)).toBe(false);
  expect(memberConditions(off.team.player).has(736)).toBe(false);

  const ticking = structuredClone(on);
  ticking.story!.node = 0;
  const continuous = act(ticking, { type: "end" });
  const reread = act(reload(ticking), { type: "end" });
  expect(reread).toEqual(continuous);
  expect(continuous.team.player.illness?.effects.some((t) => t.id === 735 && t.left === 0.01)).toBe(true);
  expect(reload(continuous)).toEqual(continuous);
});

test("event 555 changes from unprotected outcomes when real face cloth is worn", () => {
  const s = expedition(67, "michigan");
  s.ground = [];
  put(s, s.player, "4.0");
  const protectedState = wearGround(s, "4.0");
  for (const state of [s, protectedState]) {
    beginStory(state);
    state.story!.node = 555;
    state.story!.visited = [2, 555];
    state.story!.flags[223] = 1;
  }
  const unprotected = eventBranch(s, "90.69");
  expect(unprotected).toEqual(expect.arrayContaining([556, 557]));
  expect(unprotected).not.toContain(2045);
  const branch = eventBranch(protectedState, "90.69");
  expect(branch).toContain(2045);
  expect(branch).not.toContain(556);
});

test("all three rifle definitions satisfy their real encounter requirements only while carried", () => {
  for (const item of ["60.2", "60.3", "60.5"] as const) {
    const s = expedition(68, "michigan");
    s.ground = [];
    put(s, s.player, item);
    const picked = act(s, { type: "pickup", actor: "player", item });
    const stack = [
      ...(layout(picked.team.player) ?? []),
      ...(picked.team.player.hands ?? []),
    ].find((t) => t.item === item)!;
    const dropped = act(picked, {
      type: "drop",
      actor: "player",
      item,
      at: stack.at,
    });
    for (const state of [picked, dropped]) {
      beginStory(state);
      state.story!.node = 938;
      state.story!.visited = [2, 938];
    }
    expect(eventBranch(picked, item).length).toBeGreaterThan(0);
    expect(reload(picked)).toEqual(picked);
    expect(eventBranch(dropped, item)).toHaveLength(0);
  }
});
