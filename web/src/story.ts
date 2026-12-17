import { alignment, eventEffect, settleEvent, storySites } from "./storyEvents";
import { pendingAllowed } from "./storyQueue";
import { sleeping } from "./rest";
import { eventTreasure } from "./scavenge";
import { campaign } from "./content.json";
import { random } from "./random";
import { inflict } from "./care";
import { layout, items } from "./inventory";
import { abilities, has, type Skill } from "./skills";
import { thermal } from "./weather";
import { memberConditions } from "./conditionState";
import { record, type Game } from "./state";
import { dist, indexAt, terrainAt, gate } from "./world";
import { scenes, effects, restaurantScene, type Edge } from "./storyData";

function eligible(s: Game, id: number) {
  const q = s.story!;
  const carriedConditions = memberConditions(s.team.player);
  return scenes[id].pre.every((f) => {
    const n = Math.abs(f);
    const present =
      n === 412 ||
      ((n === 477 || n === 488) && !!s.team.player.vehicle) ||
      n === alignment(q.morality) ||
      !!q.flags[n] ||
      carriedConditions.has(n) ||
      s.team.player.skills?.some((k) => abilities[k].ids.includes(n));
    return f > 0 ? present : !present;
  });
}
const requirements: Record<
  string,
  { name: string; required: number[]; forbidden: number[] }
> = campaign.requirements;
function requirement(s: Game, key: string) {
  if (key.startsWith("90.")) return true;
  if (key.startsWith("91.")) return has(s.team.player, key as Skill);
  const m = s.team.player,
    rule = requirements[key];
  type Carried = Pick<NonNullable<typeof m.hands>[number], "item" | "pocket">;
  const matches = (piece: Carried): boolean => {
    const def = items[piece.item];
    if (
      rule
        ? rule.required.every((p) => def.properties.includes(p)) &&
          !rule.forbidden.some((p) => def.properties.includes(p))
        : def.definition === key
    )
      return true;
    return (piece.pocket ?? []).some(matches);
  };
  return [
    ...(layout(m) ?? []),
    ...(m.hands ?? []),
    ...(m.worn ?? []),
    ...(m.vehicle ? [m.vehicle] : []),
  ].some(matches);
}
export function responses(s: Game) {
  const q = s.story!,
    groups = new Map<string, Edge[]>();
  for (const e of scenes[q.node].edges) {
    if (
      e.dest !== 1 &&
      (!eligible(s, e.dest) ||
        ([15, 24, 66].includes(e.dest) && q.visited.includes(e.dest)))
    )
      continue;
    if (!e.needs.every((k) => requirement(s, k))) continue;
    const key = e.needs.join("+");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(e);
  }
  if (!groups.size) groups.set("", [{ needs: [], dest: 1, weight: 1 }]);
  return Array.from(groups, ([key, edges]) => {
    const { dest, needs } = edges[0];
    const skills = needs
      .map((k) => abilities[k as Skill]?.name ?? requirements[k]?.name ?? "")
      .filter(Boolean)
      .join(" + ");
    const label =
      dest === 1
        ? q.flags[793]
          ? "查看结局"
          : "回到地图"
        : !key
          ? "继续"
          : scenes[dest].title;
    return { key, edges, label, skills };
  });
}
function nextPending(s: Game) {
  const q = s.story!
  if (
    q.node ||
    q.ending ||
    !s.team.player.health ||
    sleeping(s.team.player.rest) ||
    !q.pending?.length ||
    (q.pendingCells && q.pendingCells.length !== q.pending.length)
  )
    return false
  const cell = q.pendingCells?.at(-1) ?? s.player
  const id = q.pending.at(-1)!
  // Do not teleport a queued encounter to another cell or accept injected
  // non-root pages. Eligibility itself remains the enqueue-time decision.
  if (cell !== s.player || !pendingAllowed(s, id, cell)) return false
  q.pending.pop()
  q.pendingCells?.pop()
  if (!q.pending.length) delete q.pending
  if (!q.pendingCells?.length) delete q.pendingCells
  enter(s, id)
  return true
}
function enter(s: Game, id: number) {
  const q = s.story!,
    m = s.team.player;
  if (id === 1) {
    settleEvent(s);
    q.node = 0;
    if (q.flags[793]) q.ending = 2198;
    return;
  }
  const scene = scenes[id],
    first = !q.visited.includes(id);
  q.node = id;
  if (first) q.visited.push(id);
  record(s, scene.title);
  if (first && (id === 6 || id === 17)) {
    const p = s.population!;
    (p.dead ??= []).push({
      id: p.next++,
      kind: 1,
      cell: s.player,
      turn: s.turn,
    });
    record(s, "冷冻机构留下了一具狗人尸体。");
  }
  if (scene.removeLoot === 711) {
    const loose = s.survey?.cells[s.player].loose
    if (loose?.['26.14'] && --loose['26.14'] === 0) delete loose['26.14']
  }
  if ((first || id === 1911) && scene.loot !== 3 && id !== 6 && id !== 17) {
    const loot = eventTreasure(s, scene.loot, () => random(q));
    if (Object.keys(loot).length)
      record(s, "事件物资已留在脚下，打开搜刮查看。");
  }
  for (const f of scene.flags) {
    if (f < 0) {
      q.flags[-f] = Math.max(0, (q.flags[-f] ?? 0) - 1);
      continue;
    }
    const n = (q.flags[f] = (q.flags[f] ?? 0) + 1);
    if (f === 762 && n >= 5) q.flags[761] = 1;
    if (f === 743 && n >= 5) q.flags[744] = 1;
    if (f === 634) s.ground = s.ground.filter((g) => g.cell !== s.player);
    const effect = effects[f];
    eventEffect(s, f);
    if (effect.cut || effect.blunt)
      record(
        s,
        inflict(m, [effect], () => random(q)),
      );
    if (effect.heat) {
      m.core! += effect.heat;
      if (thermal(m.core).fatal) m.health = 0;
    }
    if (effect.fatal || q.flags[744]) m.health = 0;
  }
  if (!m.health) {
    q.node = 0;
    q.fatalScene = id;
    delete q.fatigue;
  }
}
export function beginStory(s: Game) {
  if (s.story || s.region !== "michigan" || s.turn !== 1) return;
  s.story = {
    seed: (s.mapSeed! ^ 0xf4c031a) >>> 0,
    node: 0,
    morality: 0,
    steps: 0,
    visited: [],
    flags: {},
  };
  s.log = ["小尾加入了队伍。"];
  enter(s, 2);
}
export function storyTrigger(s: Game) {
  const q = s.story;
  if (
    !q ||
    q.node ||
    q.ending ||
    sleeping(s.team.player.rest) ||
    s.returnVisit === "pending" ||
    s.battle ||
    s.inside
  )
    return false;
  if (q.pending?.length && nextPending(s)) return true;
  const t = terrainAt(s.player, s.mapSeed);
  const matches: number[] = [];
  for (const { id, unique, area, terrain } of campaign.triggers) {
    if ((unique && q.visited.includes(id)) || !eligible(s, id)) continue;
    const [x, y, r] = area;
    if (
      (terrain as number[]).includes(t.terrain) ||
      (area.length && dist(indexAt("michigan", x, y)!, s.player) <= r)
    )
      matches.push(id);
  }
  const root = storySites(s.mapSeed!).get(s.player);
  if (root && !q.visited.includes(root) && eligible(s, root)) matches.push(root);
  if (!matches.length) return false;
  const id = matches.pop()!;
  if (matches.length) {
    const pending = q.pending ?? [];
    const cells = q.pendingCells ?? pending.map(() => s.player);
    q.pending = [...pending, ...matches];
    q.pendingCells = [...cells, ...matches.map(() => s.player)];
  }
  enter(s, id);
  return true;
}
export function canVisitBank(s: Game) {
  return !!s.inside && !!s.story && eligible(s, 1124);
}
export type StoryAction =
  | { type: "bank" }
  | { type: "choice"; node: number; key: string }
  | { type: "cityEncounter"; id: 814 }
  | { type: "storyItem"; ref: "26.14"; cell: number };
export function progressStory(s: Game, a: StoryAction) {
  if (a.type === "cityEncounter") {
    if (
      a.id !== 814 ||
      s.player !== gate ||
      !s.inside ||
      !s.purse?.band ||
      !s.story ||
      s.story.node ||
      s.story.ending ||
      !eligible(s, 814)
    )
      return false;
    enter(s, 814);
    return true;
  }
  if (a.type === "storyItem") {
    if (
      a.ref !== "26.14" ||
      s.player !== a.cell ||
      !s.story ||
      s.story.node ||
      s.story.ending ||
      !s.survey?.cells[a.cell].loose["26.14"] ||
      !eligible(s, 2094)
    )
      return false;
    enter(s, 2094);
    return true;
  }
  if (a.type === "bank") {
    if (!canVisitBank(s)) return false;
    delete s.inside;
    enter(s, 1124);
    return true;
  }
  if (!a.node || s.story?.node !== a.node) return false;
  if (s.inside && !restaurantScene(a.node)) return false;
  const edges = responses(s).find((r) => r.key === a.key)?.edges;
  if (!edges) return false;
  // Encounter.HandleResponse rolls again at each cumulative threshold.
  // When no result wins (e.g. the blank option at 354), the original
  // self-response keeps the same page. Do not settle its effects again.
  let threshold = 0;
  for (const edge of edges) {
    threshold += edge.weight;
    if (threshold >= 1 || random(s.story) < threshold) {
      enter(s, edge.dest);
      if (!s.story!.node) nextPending(s);
      return true;
    }
  }
  return true;
}
