import { powerHour } from "./power";
import { random } from "./random";
import { nutrition, equipment } from "./content.json";
import {
  aging,
  isWater,
  perishable,
  pocketKey,
  type Stack,
  type ItemKey,
} from "./grid";
import { generate, put, bottleKey } from "./scavenge";
import { itemName } from "./inventory";
import { actors, record, who, type Game } from "./state";

type Pile = Game["ground"][number];
export function freshLabel(item: string, life = 1) {
  if (!perishable(item)) return "";
  const time = Math.ceil(life / nutrition.decay[item].hour - 1e-9);
  return (
    "新鲜度 " +
    Number((life * 100).toFixed(1)) +
    "% · " +
    time +
    " 小时后" +
    (nutrition.decay[item].replace ? "变质" : "消失")
  );
}

// ItemInstance.TimeDegrade visits nested contents even in unequipped bags.
// All supported replacements fit inside the original footprint.
type Drop = () => void;
type Wearable = {
  item: string;
  durability?: number;
  count?: number;
  pocket?: Stack[];
};
// No new drops are inserted during the traversal. A broken bag's contents
// have already had their one hourly tick, including nested food and tools.
function survives(
  s: Game,
  cell: number,
  t: Wearable,
  held: boolean,
  drops: Drop[],
) {
  const spec = aging(t.item);
  if (!spec) return true;
  const loss = spec.hour + (held ? spec.equip : 0);
  if (!loss) return true;
  t.durability = Number(((t.durability ?? 1) - loss).toFixed(9));
  if (t.durability > 0) return true;
  drops.push(() => {
    const copies = t.count ?? 1;
    if (t.item === "33.6" && s.survey) {
      const debris = generate(equipment.rtgRemains, () => random(s.survey!));
      for (const [id, n] of Object.entries(debris))
        put(s, cell, id === "86.0" ? "parts" : (id as ItemKey), n * copies);
    }
    for (const part of spec.remains) {
      if (part.ref === "13.1") {
        const loose = s.survey!.cells[cell].loose;
        loose[part.ref] = (loose[part.ref] ?? 0) + copies * part.count;
        continue;
      }
      put(
        s,
        cell,
        part.ref === "86.0" ? "parts" : (part.ref as ItemKey),
        copies * part.count,
      );
    }
    for (const inner of t.pocket ?? []) {
      if (inner.item === "10.3") continue;
      if (isWater(inner.item))
        put(
          s,
          cell,
          bottleKey(inner.item, inner.count),
          copies,
          undefined,
          undefined,
          inner.angle,
        );
      else
        put(
          s,
          cell,
          inner.item,
          copies * inner.count,
          inner.durability,
          inner.pocket,
          inner.angle,
        );
    }
    if (cell === s.player || cell === s.ally)
      record(
        s,
        itemName(t.item as ItemKey) +
          (t.item === "18.2" || t.item === "18.3" || t.item === "18.5"
            ? "燃尽了。"
            : "损坏了，剩余物品留在脚下。"),
      );
  });
  return false;
}
function ages(
  s: Game,
  cell: number,
  t: Stack | Pile,
  drops: Drop[],
  onExpiry?: (count: number) => void,
  held = false,
): boolean {
  if (t.pocket) {
    t.pocket = t.pocket.filter((child) =>
      ages(s, cell, child, drops, onExpiry),
    );
    if (!t.pocket.length) delete t.pocket;
  }
  powerHour(t);
  if (!perishable(t.item)) return survives(s, cell, t, held, drops);
  const rule = nutrition.decay[t.item];
  const life = Number(((t.durability ?? 1) - rule.hour).toFixed(9));
  if (life > 0) {
    t.durability = life;
    return true;
  }
  onExpiry?.(t.count);
  if (!rule.replace) return false;
  t.item = rule.replace as Stack["item"];
  delete t.durability;
  return true;
}

export function ageFood(s: Game) {
  const drops: Drop[] = [];
  for (const [cell, local] of Object.entries(s.camps?.cells ?? {})) {
    for (const site of local.sites) {
      if (site.stash) {
        site.stash = site.stash.filter((t) => ages(s, Number(cell), t, drops));
        if (!site.stash.length) delete site.stash;
      }
      site.gear = site.gear.filter((t) =>
        survives(s, Number(cell), t, false, drops),
      );
    }
  }
  for (const a of actors) {
    const m = s.team[a];
    let expired = 0;
    const count = (n: number) => {
      expired += n;
    };
    const keep = (t: Stack) => ages(s, s[a], t, drops, count);
    if (m.vehicle && !ages(s, s[a], m.vehicle, drops, count, true))
      delete m.vehicle;
    if (m.hands) {
      m.hands = m.hands.filter((t) => ages(s, s[a], t, drops, count, true));
      if (!m.hands.length) delete m.hands;
    }
    if (m.layout) m.layout = m.layout.filter(keep);
    for (const garment of m.worn ?? []) {
      if (!garment.pocket) continue;
      garment.pocket = garment.pocket.filter(keep);
      if (!garment.pocket.length) delete garment.pocket;
    }
    if (expired)
      record(s, who[a] + "携带的食物有 " + expired + " 份变质或过期。");
  }
  // Expired contents can turn two different ground bags into identical ones.
  const piles = new Map<string, Pile>();
  for (const t of s.ground) {
    if (!ages(s, t.cell, t, drops)) continue;
    const key = [
      t.cell,
      t.item,
      t.durability ?? 1,
      pocketKey(t.pocket, t.angle),
    ].join(":");
    const previous = piles.get(key);
    if (previous) previous.count += t.count;
    else piles.set(key, t);
  }
  s.ground = [...piles.values()];
  for (const drop of drops) drop();
}
