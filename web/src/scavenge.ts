import { exposeTo } from "./illness";
import { factory } from "./power";
import { handItem, isModule, isVehicle, pocketOf, slot, socket } from "./grid";
import {
  has,
  rewardFor,
  abilities,
  investigations,
  type Skill,
  type Discovery,
} from "./skills";
import { bodyStats } from "./body";
import { fallAsleep } from "./rest";
import {
  isWater,
  perishable,
  type Water,
  type Shape,
  type Angle,
  angleFields,
  pocketFields,
  pocketKey,
  type Pocket,
  type Stack,
} from "./grid";
import { isGarment, conditionFields, type Garment } from "./clothing";
import { random } from "./random";
import { z } from "zod";
import { accident } from "./care";
import {
  field,
  crafting,
  clothes,
  scavengingData as data,
} from "./content.json";
import { clock } from "./clock";
import { minLight, allTiles, gate, dist, terrainAt } from "./world";
import type { Game, Actor } from "./state";
import {
  receive,
  layout,
  takeOne,
  canReceive,
  canReceiveHand,
  receiveHand,
  receiveBottle,
  fitsBottle,
  stackSchema,
  items,
  itemName,
  type ItemKey,
} from "./inventory";

import { carried, stackGrams } from "./load";
export const groundKey = z.union([
  stackSchema.shape.item,
  z.enum(["bottle1", "bottle2", "boiled1", "boiled2", "dirty1", "dirty2"]),
]);
export type GroundKey = z.infer<typeof groundKey>;
export function bottleKey(item: Water, count: number) {
  if (item === "dirty") return count === 1 ? "dirty1" : "dirty2";
  return item === "boiled"
    ? count === 1
      ? "boiled1"
      : "boiled2"
    : count === 1
      ? "bottle1"
      : "bottle2";
}
function packagedWater(key: GroundKey) {
  return (
    key === "dirty1" ||
    key === "dirty2" ||
    key === "bottle1" ||
    key === "bottle2" ||
    key === "boiled1" ||
    key === "boiled2"
  );
}
export function contentKey(key: GroundKey): ItemKey {
  if (key === "dirty1" || key === "dirty2") return "dirty";
  if (key === "boiled1" || key === "boiled2") return "boiled";
  return key === "bottle1" || key === "bottle2" ? "water" : key;
}
export function groundName(key: GroundKey) {
  if (key === "dirty1" || key === "dirty2")
    return key === "dirty1" ? "半瓶未鉴定水" : "整瓶未鉴定水";
  if (key === "boiled1" || key === "boiled2")
    return key === "boiled1" ? "半瓶煮沸水" : "整瓶煮沸水";
  return key === "bottle1"
    ? "半瓶饮用水"
    : key === "bottle2"
      ? "整瓶饮用水"
      : itemName(key);
}
type Entry = { ref: string; chance: number; min: number; max: number };
const groups: Record<string, Entry[][]> = data.groups;
export const labels: Record<string, string> = data.labels;
type Bonus = {
  extra: number;
  label: string;
  loot: number;
  accident: number;
  alert: number;
  uses: number;
  hours: number;
  risks: string[];
};
export const sites: Record<
  string,
  {
    name: string;
    image: string;
    locked: boolean;
    loot: number | null;
    chance: number;
    accident: number;
    alert: number;
    accidents: string[];
    skills: Partial<Record<Skill, Bonus>>;
    strong: Bonus | null;
    light: Bonus | null;
  }
> = data.sites;
export const cost = data.cost;
const portable = new Map<string, GroundKey>(
  (Object.keys(items) as ItemKey[]).map((k) => [items[k].definition, k]),
);
// Ordinary loot is unidentified. Only the boiling recipe identifies water.
portable.set("98.1", "water");
// Keep loose 98.2 in its original survey cell for old saves and direct boiling.
portable.delete("98.2");
// The 20-cell pole still uses the resource pile, including broken travois.
portable.delete("13.1");
// Keep the existing "food" key for a filled can. A bare shell is cargo.
portable.set("32.1", "32.1");
portable.set("101.0", "food");
portable.set("bottle2", "bottle2");
const positive = z.number().int().positive();
const location = z.object({
  id: positive,
  type: z.string().refine((k) => Object.hasOwn(sites, k)),
});
export type Location = z.infer<typeof location>;
const area = z.object({
  updated: positive,
  pending: z.literal(true).optional(),
  locations: z.array(location).max(5),
  // Keep unsupported finds on the ground by definition.
  loose: z.record(
    z
      .string()
      .refine(
        (k) =>
          Object.hasOwn(labels, k) &&
          (!portable.has(k) ||
            handItem(k) ||
            isModule(k) ||
            isVehicle(k) ||
            isGarment(k) ||
            k === "101.0") &&
          !Object.hasOwn(sites, k),
      ),
    positive,
  ),
});
type Area = z.infer<typeof area>;
export const surveySchema = z.object({
  seed: z.number().int().min(0).max(0xffffffff),
  nextId: positive,
  cells: z.record(z.string().regex(/^(0|[1-9]\d*)$/), area),
});

export function validSurvey(s: Game) {
  if (!s.survey) return true;
  const { cells, nextId } = s.survey;
  const ids = new Set<number>();
  const seen = new Set(s.seen);
  return (
    !s.searched.length &&
    s.seen.every((id) => !allTiles[id]?.passable || cells[id]) &&
    Object.entries(cells).every(
      ([id, cell]) =>
        seen.has(Number(id)) &&
        allTiles[Number(id)]?.passable &&
        cell.updated <= s.turn &&
        (!cell.pending ||
          (s.region === "michigan" && !cell.locations.length)) &&
        cell.locations.every((loc) => {
          if (ids.has(loc.id) || loc.id >= nextId) return false;
          ids.add(loc.id);
          return true;
        }),
    )
  );
}

type Roll = () => number;
type Finds = Record<string, number>;
// TreasureGroup.GenerateTreasure: one cumulative draw per pipe group,
// independent comma groups, recursive table IDs and inclusive rounded counts.
export function generate(
  table: number,
  roll: Roll,
  finds: Finds = {},
  onGarment?: (key: Garment, durability: number) => void,
): Finds {
  for (const group of groups[table]) {
    const draw = roll();
    let threshold = 0;
    for (const { ref, chance, min, max } of group) {
      threshold += chance;
      if (draw >= threshold) continue;
      const n = min + Math.round(roll() * (max - min));
      if (ref.includes(".")) {
        if (
          ref === "11.4" ||
          (ref === "98.1" && data.filledBottles.includes(table))
        ) {
          // Table 196 contains a bottle and two servings as a single find.
          // Its explicit water entry must not also become loose water.
          if (ref === "11.4")
            for (let i = 0; i < n; i++) {
              const filled =
                data.filledBottles.includes(table) ||
                (!data.suppressed.includes(table) &&
                  generate(data.bottleContents, roll)["98.1"] === 2);
              const key = filled ? "bottle2" : "11.4";
              finds[key] = (finds[key] ?? 0) + 1;
            }
        } else if (ref === "32.1") {
          // Table 179 explicitly nests one soup, so its 101.0 entry
          // represents the whole filled can. Other cans may roll table 17.
          if (!data.soupCans.includes(table))
            for (let i = 0; i < n; i++) {
              const filled =
                !data.suppressed.includes(table) &&
                generate(data.contents, roll)["101.0"];
              const key = filled ? "101.0" : "32.1";
              finds[key] = (finds[key] ?? 0) + 1;
            }
        } else if (n > 0 && ref !== "0.0") {
          finds[ref] = (finds[ref] ?? 0) + n;
          // GenerateTreasure(true) rolls once per garment before the next group.
          if (onGarment && isGarment(ref))
            for (let i = 0; i < n; i++)
              onGarment(ref, roll() * clothes[ref].durability);
        }
      } else
        for (let i = 0; i < n; i++)
          generate(Number(ref), roll, finds, onGarment);
      break;
    }
  }
  return finds;
}

// Group identical copies only. Different conditions remain selectable even
// when their percentages round to the same text.
export function groundPile(
  s: Game,
  cell: number,
  item: GroundKey,
  durability?: number,
  key?: string,
) {
  return s.ground.find(
    (g) =>
      g.cell === cell &&
      g.item === item &&
      (key === undefined || pocketKey(g.pocket, g.angle) === key) &&
      (durability === undefined || (g.durability ?? 1) === durability),
  );
}
export function put(
  s: Game,
  cell: number,
  item: GroundKey,
  count = 1,
  durability?: number,
  pocket?: Pocket,
  angle?: Angle,
) {
  const pile = groundPile(
    s,
    cell,
    item,
    durability ?? 1,
    pocketKey(pocket, angle),
  );
  if (pile) pile.count += count;
  else
    s.ground.push({
      cell,
      item,
      count,
      ...conditionFields(durability),
      ...pocketFields(pocket),
      ...angleFields(angle),
    });
}
// The weight check in AICreature applies to autonomous collection.
// Manual inventory actions are allowed to overload a character.
export function pickupIssue(
  s: Game,
  actor: Actor,
  item: GroundKey,
  automatic = false,
  shape: Shape = {},
) {
  const m = s.team[actor];
  const packaged = packagedWater(item);
  if (
    packaged
      ? !m.debt || !fitsBottle(m, shape.angle)
      : !canReceive(m, item, shape) && !canReceiveHand(m, item)
  )
    return isWater(item) && m.debt
      ? "需空瓶或半瓶水"
      : handItem(item)
        ? "背包和双手都放不下"
        : "背包装不下";
  if (automatic && m.debt && tooHeavy(m, item, shape.pocket))
    return "会达到负重上限";
}
export function tooHeavy(
  m: Game["team"][Actor],
  item: GroundKey,
  pocket?: Pocket,
) {
  const { weight, capacity } = carried(m);
  const added = isWater(item)
    ? Math.round(items.water.weight * 1000)
    : stackGrams({
        item: contentKey(item),
        pocket,
        count:
          item === "bottle2" || item === "boiled2" || item === "dirty2" ? 2 : 1,
      });
  return weight + added >= capacity;
}
export function pickup(
  s: Game,
  actor: Actor,
  item: GroundKey,
  automatic = false,
  durability?: number,
  key?: string,
) {
  const pile = groundPile(s, s[actor], item, durability, key);
  if (!pile || pickupIssue(s, actor, item, automatic, pile)) return false;
  const m = s.team[actor];
  const taken = packagedWater(item)
    ? receiveBottle(
        m,
        item.endsWith("1") ? 1 : 2,
        pile.angle,
        item.startsWith("boiled")
          ? "boiled"
          : item.startsWith("dirty")
            ? "dirty"
            : "water",
      )
    : receive(m, item, pile.durability, structuredClone(pile)) ||
      receiveHand(m, item, pile.durability, structuredClone(pile));
  if (!taken) return false;
  if (--pile.count === 0) s.ground.splice(s.ground.indexOf(pile), 1);
  return true;
}
export function drawWater(s: Game, actor: Actor) {
  const loose = s.survey?.cells[s[actor]]?.loose;
  if (!loose?.["98.2"] || !receive(s.team[actor], "dirty")) return false;
  if (!--loose["98.2"]) delete loose["98.2"];
  return true;
}
export function eventTreasure(s: Game, table: number, roll: Roll) {
  const cell = s.survey!.cells[s.player];
  return deposit(s, s.player, cell, table, roll);
}
function deposit(s: Game, id: number, cell: Area, table: number, roll: Roll) {
  // Separate age/container rolls preserve existing seeded site sequences.
  const cells = { seed: s.survey!.seed ^ id ^ table ^ 0x4c169bbb };
  const age = { seed: s.survey!.seed ^ id ^ table ^ 0x51aef00d };
  function initialPocket(item: ItemKey) {
    const loot = data.containerLoot[item as keyof typeof data.containerLoot];
    const grid = pocketOf(item);
    if (!loot || !grid || data.suppressed.includes(table)) return undefined;
    const pocket: Stack[] = [];
    for (const [ref, count] of Object.entries(
      generate(loot, () => random(cells)),
    )) {
      const key = portable.get(ref);
      if (!key) {
        cell.loose[ref] = (cell.loose[ref] ?? 0) + count;
        continue;
      }
      if (!Object.hasOwn(items, key)) {
        put(s, id, key, count);
        continue;
      }
      const content = key as ItemKey;
      for (let i = 0; i < count; i++) {
        const stacked = pocket.find(
          (t) => t.item === content && t.count < items[content].limit,
        );
        if (stacked) {
          stacked.count++;
          continue;
        }
        const at = slot(pocket, content, grid);
        if (at < 0) put(s, id, content, 1);
        else pocket.push({ item: content, at, count: 1 });
      }
    }
    return pocket.length ? pocket : undefined;
  }
  const finds = generate(table, roll, {}, (item, durability) =>
    put(s, id, item, 1, durability, initialPocket(item)),
  );
  const soup = data.soupPacks[String(table) as keyof typeof data.soupPacks];
  if (soup && !data.soupCans.includes(table)) {
    const filled = Math.min(finds[soup.shell] ?? 0, finds[soup.contents] ?? 0);
    const empty = (finds[soup.shell] ?? 0) - filled;
    if (empty > 0) finds[soup.shell] = empty;
    else delete finds[soup.shell];
  }
  const pack = data.medicinePacks[String(table) as keyof typeof data.medicinePacks];
  if (pack) {
    const bottles = finds[pack.bottle] ?? 0;
    let remaining = finds[pack.dose] ?? 0;
    const fixed = "count" in pack ? pack.count : undefined;
    if (fixed !== undefined && remaining !== bottles * fixed)
      throw new Error("Unexpected nested medicine pack " + table);
    const dose = pack.dose as ItemKey;
    const grid = pocketOf(pack.bottle);
    if (!grid) throw new Error("Missing medicine bottle pocket " + pack.bottle);
    for (let i = 0; i < bottles; i++) {
      const pocket: Stack[] = [];
      let left = fixed ?? remaining;
      const wanted = left;
      while (left > 0) {
        const stacked = pocket.find(
          (t) => t.item === dose && t.count < items[dose].limit,
        );
        if (stacked) {
          const n = Math.min(left, items[dose].limit - stacked.count);
          stacked.count += n;
          left -= n;
          continue;
        }
        const at = slot(pocket, dose, grid);
        if (at < 0) break;
        const count = Math.min(left, items[dose].limit);
        pocket.push({ item: dose, at, count });
        left -= count;
      }
      remaining -= wanted - left;
      put(s, id, pack.bottle as ItemKey, 1, undefined, pocket.length ? pocket : undefined);
    }
    if (remaining) finds[pack.dose] = remaining;
    else delete finds[pack.dose];
  }
  const whiskey = data.whiskeyPacks[String(table) as keyof typeof data.whiskeyPacks];
  if (whiskey) {
    const bottles = finds[whiskey.bottle] ?? 0;
    let remaining = finds[whiskey.dose] ?? 0;
    const dose = whiskey.dose as ItemKey;
    const grid = pocketOf(whiskey.bottle);
    if (!grid) throw new Error("Missing whiskey bottle pocket " + whiskey.bottle);
    for (let i = 0; i < bottles; i++) {
      const pocket: Stack[] = [];
      let left = Math.min(remaining, whiskey.capacity);
      const wanted = left;
      while (left > 0) {
        const at = slot(pocket, dose, grid);
        if (at < 0) break;
        const count = Math.min(left, items[dose].limit);
        pocket.push({ item: dose, at, count });
        left -= count;
      }
      remaining -= wanted - left;
      put(s, id, whiskey.bottle as ItemKey, 1, undefined, pocket.length ? pocket : undefined);
    }
    if (remaining) finds[whiskey.dose] = remaining;
    else delete finds[whiskey.dose];
  }
  for (const [ref, n] of Object.entries(finds)) {
    if ((pack && ref === pack.bottle) || (whiskey && ref === whiskey.bottle)) continue;
    const item = portable.get(ref);
    if (item && socket(item) && !data.suppressed.includes(table)) {
      for (let i = 0; i < n; i++) {
        const t = factory(item as ItemKey, (table) =>
          generate(table, () => random(cells)),
        );
        put(s, id, t.item, 1, undefined, t.pocket);
      }
      continue;
    }
    if (item && Object.hasOwn(data.containerLoot, item) && !isGarment(item)) {
      for (let i = 0; i < n; i++)
        put(s, id, item, 1, undefined, initialPocket(item as ItemKey));
      continue;
    }
    if (item && perishable(item)) {
      for (let i = 0; i < n; i++)
        put(s, id, item, 1, Math.max(0.000001, random(age)));
      continue;
    }
    if (item && isGarment(item)) continue;
    if (item) put(s, id, item, n);
    else cell.loose[ref] = (cell.loose[ref] ?? 0) + n;
  }
  return finds;
}

// MapUtils.GetVisibleHexes -> FlxHexTile.UpdateScavengeItems.
// DMC uses a twenty-hex radius. The shanty towns (atlas index
// 13) are exempt. Ground generation precedes the location rolls.
export function siteRate(id: number) {
  const t = allTiles[id];
  return t.region === "michigan" && t.terrain !== 14
    ? Math.min(1, dist(id, gate) / 20) ** 2
    : 1;
}
export function observe(s: Game, visible: Iterable<number>, roll?: Roll) {
  const survey = s.survey;
  if (!survey) return;
  const draw = roll ?? (() => random(survey));
  for (const id of visible) {
    const t = terrainAt(id, s.mapSeed);
    if (!t.passable) continue;
    let cell = survey.cells[id];
    function add(table: number) {
      for (const [type, n] of Object.entries(generate(table, draw))) {
        for (let i = 0; i < n && cell.locations.length < 5; i++)
          cell.locations.push({ id: survey!.nextId++, type });
      }
    }
    if (!cell) {
      cell = survey.cells[id] = { updated: s.turn, locations: [], loose: {} };
      deposit(s, id, cell, t.groundTable, draw);
      cell.pending = true;
    }
    if (
      cell.locations.length >= 5 ||
      (!cell.pending && cell.updated === s.turn)
    )
      continue;
    const rate = siteRate(id);
    if (rate < 1 && draw() > rate) continue;
    if (cell.pending) {
      delete cell.pending;
      cell.updated = s.turn;
      add(t.initialTable);
    } else {
      const hours = Math.min(300, s.turn - cell.updated);
      for (let i = 0; i < hours && cell.locations.length < 5; i++)
        if (rate === 1 || draw() <= rate) add(t.hourlyTable);
      cell.updated = s.turn;
    }
  }
}
export const resources: Record<string, { table: number; label: string }> =
  data.resources;
export function gatherResource(s: Game, cell: number, ref: string) {
  const survey = s.survey;
  const area = survey?.cells[cell];
  if (
    !survey ||
    !area ||
    s.player !== cell ||
    !area.loose[ref] ||
    !Object.hasOwn(resources, ref)
  )
    return;
  const found = deposit(s, cell, area, resources[ref].table, () =>
    random(survey),
  );
  return Object.entries(found)
    .map(([key, n]) => (key === "98.2" ? "未鉴定水" : labels[key]) + " ×" + n)
    .join("、");
}
export function investigate(s: Game, key: Discovery) {
  if (
    s.returnVisit !== "pending" ||
    !s.survey ||
    !Object.hasOwn(investigations, key) ||
    s.discoveries?.includes(key)
  )
    return false;
  const { skill, event } = investigations[key];
  if (skill && !has(s.team.player, skill)) return false;
  const survey = s.survey;
  if (event.table !== 3)
    deposit(s, s.player, survey.cells[s.player], event.table, () =>
      random(survey),
    );
  (s.discoveries ??= []).push(key);
  return true;
}
export type SearchOptions = {
  skills?: Skill[];
  unlock?: { at: number; life: number };
  strong?: boolean;
  light?: { at: number; life: number };
};
export function lockpicks(s: Game, actor: Actor) {
  return (layout(s.team[actor]) ?? []).filter(
    (t) => t.item === "41.0" && (t.durability ?? 1) > 0,
  );
}
export function lights(s: Game, actor: Actor) {
  return (layout(s.team[actor]) ?? []).filter(
    (t) => t.item === "39.0" && (t.durability ?? 1) > 0,
  );
}
export function lightWear(type: string) {
  const bonus = sites[type].light;
  const wear = crafting.tools["39.0"];
  return bonus ? bonus.uses * wear.use + bonus.hours * wear.equip : 0;
}
export function siteSkills(type: string) {
  return Object.keys(sites[type].skills) as Skill[];
}
export function skillAvailable(s: Game, actor: Actor, type: string, k: Skill) {
  const reward = rewardFor(k);
  return (
    Object.hasOwn(sites[type].skills, k) &&
    has(s.team[actor], k) &&
    !(reward && s.discoveries?.includes(reward))
  );
}
function bonuses(type: string, options: SearchOptions) {
  const site = sites[type];
  return [
    options.strong && site.strong,
    options.light && site.light,
    ...siteSkills(type)
      .filter((k) => options.skills?.includes(k))
      .map((k) => site.skills[k]),
  ].filter((mod): mod is Bonus => !!mod);
}
export function searchAllowed(
  s: Game,
  actor: Actor,
  type: string,
  options: SearchOptions,
) {
  const site = sites[type];
  if (!site || site.loot === null) return false;
  const key = options.unlock;
  if (
    site.locked !== !!key ||
    (key &&
      !lockpicks(s, actor).some(
        (t) => t.at === key.at && (t.durability ?? 1) === key.life,
      ))
  )
    return false;
  const selected = options.skills ?? [];
  if (
    !Array.isArray(selected) ||
    new Set(selected).size !== selected.length ||
    !selected.every((k) => skillAvailable(s, actor, type, k))
  )
    return false;
  if (options.strong && (!site.strong || !has(s.team[actor], "91.8")))
    return false;
  const lamp = options.light;
  return (
    !lamp ||
    (!!site.light &&
      lights(s, actor).some(
        (t) => t.at === lamp.at && (t.durability ?? 1) === lamp.life,
      ))
  );
}
export function chances(
  type: string,
  id: number,
  turn: number,
  options: SearchOptions = {},
  seed?: number,
) {
  const site = sites[type];
  const light = Math.min(
    1,
    terrainAt(id, seed).light[clock(turn).period] / minLight,
  );
  const mods = bonuses(type, options);
  function adjust(key: "loot" | "accident" | "alert", base: number) {
    return Math.min(
      1,
      Math.max(
        0,
        mods.reduce((n, m) => n + m[key], base),
      ),
    );
  }
  return {
    loot: adjust("loot", site.chance * light),
    accident: adjust("accident", site.accident * (2 - light)),
    alert: adjust("alert", site.alert * (2 - light)),
  };
}
export function available(s: Game, id: number, actor: Actor = "ally") {
  return (
    s.survey?.cells[id]?.locations.filter(
      (loc) =>
        sites[loc.type].loot !== null &&
        (!sites[loc.type].locked ||
          (actor === "player" && lockpicks(s, actor).length > 0)),
    ) ?? []
  );
}
// Encounter.HandleScavengeResponse, apply the chosen actor’s modifiers.
// Callers own the actor's AP budget. A confirmed attempt consumes one site.
export function resolveSite(
  s: Game,
  actor: Actor,
  siteId: number,
  budget: number,
  roll?: Roll,
  options: SearchOptions = {},
) {
  const survey = s.survey,
    id = s[actor],
    cell = survey?.cells[id];
  const loc = cell?.locations.find((l) => l.id === siteId);
  if (!survey || !cell || !loc || budget < cost) return null;
  const site = sites[loc.type];
  if (site.loot === null || !searchAllowed(s, actor, loc.type, options))
    return null;
  let tool = "";
  if (options.light && site.light) {
    const source = lights(s, actor).find((t) => t.at === options.light!.at)!;
    const life = Number(
      (options.light.life - lightWear(loc.type)).toPrecision(15),
    );
    if (life <= 0) {
      if (!takeOne(s.team[actor], "39.0", source.at)) return null;
      tool = "打火机已损坏。";
    } else source.durability = life;
  }
  const draw = roll ?? (() => random(survey));
  if (options.unlock) {
    const { at, life } = options.unlock;
    const pick = lockpicks(s, actor).find((t) => t.at === at)!;
    const left = Number((life - crafting.tools["41.0"].use).toFixed(9));
    if (left <= 0) {
      takeOne(s.team[actor], "41.0", at);
      tool += "撬锁器已损坏。";
    } else pick.durability = left;
  }
  const odds = chances(loc.type, id, s.turn, options, s.mapSeed);
  cell.locations.splice(cell.locations.indexOf(loc), 1);
  let result = "没有发现物品。";
  const mods = bonuses(loc.type, options);
  const risks = [...site.accidents, ...mods.flatMap((m) => m.risks)];
  if (risks.length && draw() < odds.accident) {
    const index = Math.floor(draw() * risks.length);
    result = "遭遇意外：" + risks[index] + "。";
    if (risks[index] === field.fieldwork.mold) {
      exposeTo(s.team[actor], [field.fieldwork.moldCondition]);
      result += "鼻敏感，持续一小时。";
    } else result += accident(s.team[actor], risks[index], draw);
    const m = s.team[actor];
    if (m.rest && bodyStats(m).shock) {
      fallAsleep(m.rest);
      if (actor === "player") s.ap = 0;
      result += "疼痛导致休克。";
    }
  } else if (draw() < odds.loot) {
    const finds = deposit(s, id, cell, site.loot, draw);
    for (const mod of mods) {
      if (!mod.extra) continue;
      for (const [key, n] of Object.entries(
        deposit(s, id, cell, mod.extra, draw),
      ))
        finds[key] = (finds[key] ?? 0) + n;
    }
    for (const k of options.skills ?? []) {
      const reward = rewardFor(k);
      if (reward) (s.discoveries ??= []).push(reward);
    }
    const list = Object.entries(finds).map(([key, n]) => {
      const item = portable.get(key);
      return (item ? groundName(item) : labels[key]) + " ×" + n;
    });
    if (list.length) result = "发现 " + list.join("、") + "，已留在地面。";
  }
  if (draw() < odds.alert) result += "动静可能惊动了附近的生物。";
  return (
    (options.skills?.length
      ? "运用" + options.skills.map((k) => abilities[k].name).join("、") + "，"
      : "") +
    (options.strong ? "粗暴" : "") +
    (options.light ? "借光" : "") +
    "搜刮了" +
    site.name +
    "。" +
    result +
    tool
  );
}
