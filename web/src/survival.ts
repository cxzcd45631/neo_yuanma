import { unknownPlant } from "./skills";
import { bodyStats } from "./body";
import { bloodState } from "./blood";
import { isWater } from "./grid";
import { clothes, field } from "./content.json";
import { healWounds } from "./care";
import { ageFood } from "./freshness";
import { advanceIllness, exposeTo, symptoms, resistance } from "./illness";
import { put, bottleKey } from "./scavenge";
import { clothingStats } from "./clothing";
import { syncEquipmentConditions } from "./conditionState";
import { random } from "./random";
import { thermal, expose } from "./weather";
import { campStats } from "./camp";
import { clock } from "./clock";
import {
  fallAsleep,
  hourlyNeed,
  sleeping,
  tickRest,
  wake,
  timeToSleep,
  restName,
} from "./rest";
import { carried } from "./load";
import {
  actors,
  type Actor,
  type Game,
  other,
  record,
  remember,
  together,
  who,
} from "./state";
import {
  consume,
  emptyCan,
  layout,
  give,
  itemName,
  type ItemKey,
} from "./inventory";
import { names } from "./world";
import {
  effect,
  limit,
  needs,
  needsSupply,
  penalty,
  stage,
  updateMeters,
  type Debt,
  type Need,
} from "./metabolism";
export { needs, type Need } from "./metabolism";
export const drain = { water: 30, food: 20 };
export const aidAmount = 35;
export const danger = 50;
export function due(s: Game, a: Actor, key: Need) {
  const d = s.team[a].debt;
  return d ? needsSupply(key, d[key]) : s.team[a][key] <= drain[key];
}
export function short(s: Game, a: Actor, key: Need) {
  return (
    due(s, a, key) &&
    (s.survey ? !provision(s, a, key) : s.team[a].bag[key] === 0)
  );
}
// A donor keeps one portion if they will need it this turn.
export function spare(s: Game, a: Actor, key: Need) {
  const count = s.team[a].bag[key];
  if (!count) return false;
  if (!s.survey) return count > Number(due(s, a, key));
  // A can may be the donor's only drink as well as their only meal.
  const reserved = needs.filter((need) => {
    const item = provision(s, a, need)?.item;
    return (
      due(s, a, need) && (item === key || (key === "water" && isWater(item)))
    );
  }).length;
  return count > reserved;
}
export function transfer(s: Game, from: Actor, key: ItemKey, at?: number) {
  const to = other[from];
  if (!together(s) || !give(s.team[from], s.team[to], key, at)) return false;
  record(s, who[from] + "递给" + who[to] + itemName(key) + " ×1。");
  return true;
}
export function treat(s: Game, from: Actor, to: Actor) {
  const patient = s.team[to];
  if (
    (from !== to && !together(s)) ||
    patient.health === 100 ||
    !consume(s.team[from], "kit")
  )
    return false;
  const amount = Math.min(aidAmount, 100 - patient.health);
  patient.health += amount;
  const line =
    who[from] +
    "为" +
    (from === to ? "自己" : who[to]) +
    "使用了急救箱，生命 +" +
    amount +
    "。";
  if (from === to) record(s, line);
  else remember(s, line);
  return true;
}
function reportChanges(s: Game, a: Actor, previous: Debt) {
  const m = s.team[a],
    d = m.debt!;
  updateMeters(m);
  for (const key of needs) {
    const after = stage(key, d[key]);
    if (after.id !== stage(key, previous[key]).id)
      record(s, who[a] + "的状态变为「" + after.name + "」。");
  }
}
export function useProvision(
  s: Game,
  a: Actor,
  item: ItemKey,
  at: number,
  acceptRisk = false,
) {
  const m = s.team[a],
    d = m.debt,
    change = effect(item);
  if (!s.survey || !d || !change || m.health === 0 || sleeping(m.rest))
    return false;
  if ((change.risks.length || unknownPlant(m, item)) && !acceptRisk)
    return false;
  const stack = layout(m)?.find((t) => t.at === at);
  if (!stack || stack.item !== item || stack.durability === 0) return false;
  const lastDrink =
    isWater(item) && layout(m)?.some((t) => t.at === at && t.count === 1);
  if (item === "food" ? !emptyCan(m, at) : !consume(m, item, at)) return false;
  const previous = { ...d };
  exposeTo(m, change.risks);
  for (const key of needs)
    d[key] = Math.min(limit[key], Number((d[key] + change[key]).toFixed(6)));
  reportChanges(s, a, previous);
  record(
    s,
    who[a] +
      "使用了" +
      itemName(item) +
      " ×1。" +
      (change.risks.length ? "请留意接下来的身体变化。" : "") +
      (item === "food"
        ? "空罐留在包里。"
        : lastDrink
          ? "空水瓶留在包里。"
          : ""),
  );
  return true;
}

// Use the same eligibility and XML effects when choosing food on the
// ground and in a pack. Do not aggravate an existing thirst with crackers.
export function relief(s: Game, a: Actor, item: ItemKey, key: Need) {
  const use = effect(item);
  if (
    !use ||
    unknownPlant(s.team[a], item) ||
    use.risks.length ||
    use[key] >= 0 ||
    (use.water > 0 && due(s, a, "water"))
  )
    return 0;
  return -use[key];
}
function provision(s: Game, a: Actor, key: Need) {
  const stacks = layout(s.team[a]);
  let best,
    amount = 0;
  for (const stack of stacks ?? []) {
    if (stack.durability === 0) continue;
    const value = relief(s, a, stack.item, key);
    if (
      value > amount ||
      (value > 0 && value === amount && stack.item === "boiled")
    ) {
      amount = value;
      best = stack;
    }
  }
  return best;
}
export function refillModifier(s: Game, a: Actor) {
  const m = s.team[a];
  return (
    bodyStats(m).moves +
    penalty(m.debt!) +
    carried(m).level.moves +
    thermal(m.core).moves +
    clothingStats(m.worn).moves
  );
}
// Creature.EndTurn processes equipment before exposure and AP recovery.
// None of these materials can occupy the broken garment's slot, so
// ReplaceDegradedItem falls back to the owner's current ground cell.
function wearDown(s: Game, a: Actor) {
  const member = s.team[a];
  if (!member.worn) return;
  member.worn = member.worn.filter((piece) => {
    const def = clothes[piece.item];
    const filter = "filter" in def ? def.filter : undefined;
    const cartridge = filter
      ? piece.pocket?.find((t) => t.item === filter.item)
      : undefined;
    if (filter && cartridge) {
      const life = Number(
        ((cartridge.durability ?? 1) - filter.hour).toFixed(9),
      );
      if (life > 0) cartridge.durability = life;
      else {
        cartridge.item = filter.depleted as ItemKey;
        delete cartridge.durability;
        record(s, who[a] + "的XM54滤芯已耗尽，面具防护失效。");
      }
    }
    const before = piece.durability ?? def.durability;
    piece.durability = Math.max(0, before - def.wear);
    if (piece.durability > 0) return true;
    // Index 1 is reserved for items already broken at the start of the hour.
    const remains = def.replacements[before <= 0 ? 1 : 0];
    const drops = remains.map((part) => {
      const key = part.item as ItemKey;
      put(s, s[a], key, part.count);
      return itemName(key) + " ×" + part.count;
    });
    for (const t of piece.pocket ?? []) {
      if (isWater(t.item))
        put(
          s,
          s[a],
          bottleKey(t.item, t.count),
          1,
          undefined,
          undefined,
          t.angle,
        );
      else put(s, s[a], t.item, t.count, t.durability, t.pocket, t.angle);
      drops.push(itemName(t.item) + " ×" + t.count);
    }
    record(
      s,
      who[a] +
        "的" +
        itemName(piece.item) +
        "损坏了。" +
        (drops.length ? "脚下留下了" + drops.join("、") + "。" : ""),
    );
    return false;
  });
  if (!member.worn.length) delete member.worn;
}
function settleNeeds(s: Game) {
  const roll = () => random(s.survey!);
  for (const key of needs) {
    if (sleeping(s.team.ally.rest) || !due(s, "ally", key)) continue;
    const serving = provision(s, "ally", key);
    if (serving) useProvision(s, "ally", serving.item, serving.at);
  }
  for (const a of actors) {
    const d = s.team[a].debt!;
    const previous = { ...d };
    const rest = s.team[a].rest!;
    const before = restName(rest);
    const asleep = sleeping(rest);
    // The previous temperature condition applies to this refill and hour of sleep.
    const member = s.team[a];
    wearDown(s, a);
    const stats = campStats(s, a);
    const previousLevel = resistance(member.illness);
    const previousPain = bodyStats(member).level;
    const previousBlood = bloodState(member.blood);
    const healed = healWounds(member, stats.heal, roll);
    if (healed.length)
      record(s, who[a] + "的" + healed.join("、") + "伤势已愈合。");
    const last = thermal(member.core);
    d.moves = refillModifier(s, a);
    for (const key of needs)
      d[key] = Math.min(
        limit[key],
        Math.max(
          0,
          Number(
            (d[key] + hourlyNeed(rest, key, member.core, member)).toFixed(6),
          ),
        ),
      );
    if (member.illness) {
      const beforeNames = symptoms(member.illness).map((t) => t.name);
      advanceIllness(
        member,
        roll,
        previousBlood.recovery + (asleep ? field.wound.sleepImmune : 0),
      );
      const afterNames = symptoms(member.illness).map((t) => t.name);
      for (const name of beforeNames)
        if (!afterNames.includes(name))
          record(s, who[a] + "的「" + name + "」结束了。");
      for (const name of afterNames)
        if (!beforeNames.includes(name))
          record(s, who[a] + "出现了「" + name + "」。");
      const level = resistance(member.illness);
      if (level !== previousLevel) {
        const blood = Math.max(
          0,
          Math.min(1, (member.blood ?? 1) + level.blood - previousLevel.blood),
        );
        if (blood < 1) member.blood = blood;
        else delete member.blood;
        if (bloodState(blood).fatal) member.health = 0;
        record(s, who[a] + "的免疫状态变为「" + level.name + "」。");
      }
    }
    const body = bodyStats(member);
    if (body.level !== previousPain)
      record(s, who[a] + "的疼痛状态变为「" + body.level.name + "」。");
    tickRest(rest, Math.max(0, stats.quality));
    if (body.shock && !sleeping(rest)) fallAsleep(rest);
    member.core = expose(
      member.core!,
      s.weather!,
      asleep && sleeping(rest),
      stats,
    );
    const current = thermal(member.core);
    if (current.id !== last.id)
      record(s, who[a] + "的体温状态变为「" + current.name + "」。");
    if (current.fatal) member.health = 0;
    const woke =
      asleep && sleeping(rest) && !body.shock && !current.fatal
        ? wake(rest, roll, campStats(s, a).quality)
        : undefined;
    reportChanges(s, a, previous);
    if (asleep && !sleeping(rest)) {
      d.moves = refillModifier(s, a);
      record(s, who[a] + (woke ?? "醒来了") + "。");
    } else if (before !== restName(rest))
      record(s, who[a] + "的状态变为「" + restName(rest) + "」。");
    if (
      a === "ally" &&
      !sleeping(rest) &&
      !rest.returning &&
      timeToSleep(rest, clock(s.turn).hour, roll)
    )
      rest.returning = true;
  }
}

export function settle(s: Game) {
  for (const a of actors) syncEquipmentConditions(s.team[a]);
  // Decide transfers before eating so the actor iteration order cannot change the outcome.
  if (together(s) && !actors.some((a) => sleeping(s.team[a].rest))) {
    for (const key of needs)
      for (const a of actors) {
        const donor = other[a];
        if (
          short(s, a, key) &&
          spare(s, donor, key) &&
          give(s.team[donor], s.team[a], key)
        ) {
          remember(
            s,
            who[donor] + "把备用的" + names[key] + "分给了" + who[a] + "。",
          );
        }
      }
  }
  if (s.survey) {
    settleNeeds(s);
    ageFood(s);
    return;
  }
  for (const a of actors) {
    const m = s.team[a];
    let missing = 0;
    for (const key of needs) {
      m[key] = Math.max(0, m[key] - drain[key]);
      if (m[key] > 0) continue;
      if (consume(m, key)) {
        m[key] = key === "water" ? 90 : 80;
        record(s, who[a] + (key === "water" ? "喝了水。" : "吃了一份罐头。"));
      } else {
        missing++;
        record(s, who[a] + "缺少" + names[key] + "，生命 −20。");
      }
    }
    m.health = missing
      ? Math.max(0, m.health - 20 * missing)
      : Math.min(100, m.health + 5);
  }
}
