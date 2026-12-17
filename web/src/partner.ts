import { useGear } from "./equipment";
import { managePocket, moveIssue, type PocketAction } from "./pocket";
import { modifier, has, unknownPlant } from "./skills";
import { applyCare, careText, planCare, type CareAction } from "./care";
import { handEffect, energy, pocketKey, type Shape } from "./grid";
import {
  sites,
  available,
  cost,
  pickup,
  resolveSite,
  siteSkills,
  skillAvailable,
  pickupIssue,
  tooHeavy,
  groundName,
  contentKey,
  type GroundKey,
} from "./scavenge";
import {
  type Game,
  type Actor,
  record,
  remember,
  parts,
  together,
} from "./state";
import { canReceive, canGive, give, isSupply, type ItemKey } from "./inventory";
import { danger, needs, relief, short, spare, treat } from "./survival";
import { search, travel } from "./rules";
import {
  turnBudget,
  dark,
  dist,
  goal,
  baseFor,
  names,
  neighbors,
  routes,
  allTiles,
  terrainAt,
  visible,
} from "./world";
import { fallAsleep, sleeping } from "./rest";
import { effect, risk } from "./metabolism";
import { clothes } from "./content.json";
import { campStats } from "./camp";
import { safeRange } from "./weather";
import { fitsLayer, isGarment, clothingStats, type Garment } from "./clothing";
import { dress } from "./dress";
import { recipes } from "./craft";
import { planWater, prepareWater, type WaterTask } from "./partnerWater";

// The web companion looks for mission supplies and food with modeled effects.
// Original AICreature checks visibility before targeting and inventory fit
// when taking an item. Re-evaluate the piles on arrival and after a search.
function priority(s: Game, item: ItemKey) {
  const { ally, player } = s.team;
  if (item === "parts") return !s.story && parts(s) < goal ? 12 : 0;
  if (item === "kit")
    return !ally.bag.kit && Math.min(player.health, ally.health) <= danger
      ? 22
      : 3;
  const key = item === "water" || item === "boiled" ? "water" : "food";
  for (const a of ["ally", "player"] as const) {
    const base = a === "ally" ? 40 : 32;
    if (!s.survey) {
      if (short(s, a, key)) return base;
      continue;
    }
    for (const need of needs) {
      const amount = relief(s, a, item, need);
      if (amount && short(s, a, need)) return base + amount;
    }
  }
  if (!ally.bag[key]) return 18;
  if (!player.bag[key]) return 15;
  return 5;
}
// The companion can use a free clothing slot directly (AICreature.TakeItem).
// Keep the player's outfit choices and skip mismatched shoes (condition 715).
function ownSlot(s: Game, item: Garment) {
  const m = s.team.ally;
  if (!s.weather || !s.survey) return;
  const { low, high } = safeRange(
    m.core!,
    !!s.weather.precip,
    false,
    campStats(s, "ally"),
  );
  for (const { slot, ids: rawIds } of clothes[item].slots) {
    const ids: number[] = rawIds;
    if (ids.includes(715) || !fitsLayer(m.worn, { item, slot })) continue;
    const effect = clothingStats([{ item, slot }]);
    if (s.weather.temp >= high + effect.max) continue;
    if (ids.includes(-210) || (effect.min < 0 && s.weather.temp < low))
      return slot;
  }
}
function takeTask(item: GroundKey) {
  return (isGarment(item) ? "穿上" : "捡起") + groundName(item);
}
function findLoot(s: Game, id: number) {
  let shape: Shape = {};
  let item: GroundKey | undefined, blocked: GroundKey | undefined;
  let rank = -1,
    durability: number | undefined;
  for (const pile of s.ground) {
    if (pile.cell !== id) continue;
    const key = pile.item;
    const contents = contentKey(key);
    if (
      unknownPlant(s.team.ally, contents) ||
      risk(contents) ||
      pile.durability === 0
    )
      continue;
    const empty =
      key === "11.4" &&
      !canReceive(s.team.ally, "water") &&
      s.ground.some((g) => g.cell === id && g.item === "water");
    const garment = isGarment(key);
    if (garment) {
      if (ownSlot(s, key) === undefined) continue;
    } else if (!empty && !isSupply(contents) && !effect(contents)) continue;
    if (
      garment
        ? tooHeavy(s.team.ally, key, pile.pocket)
        : pickupIssue(s, "ally", key, true, pile)
    ) {
      blocked ??= key;
      continue;
    }
    const value = garment
      ? 5
      : empty
        ? priority(s, "water") - 1
        : priority(s, contents);
    // Prefer higher condition among copies that pass the load check.
    const betterCopy =
      key === item && (pile.durability ?? 1) > (durability ?? 1);
    if (
      value > rank ||
      (value === rank && item && (key < item || betterCopy))
    ) {
      shape = pile;
      durability = pile.durability ?? 1;
      item = key;
      rank = value;
    }
  }
  return { item, blocked, rank, durability, shape };
}

// Try each gift in delivery order. Both might fit separately but compete
// for the same space. Planning must leave the real inventories untouched.
function supportGoods(s: Game) {
  if (sleeping(s.team.player.rest)) return [];
  const { player: receiver, ally: donor } = structuredClone(s.team);
  return needs.filter(
    (key) =>
      !receiver.bag[key] && spare(s, "ally", key) && give(donor, receiver, key),
  );
}

function refusal(s: Game, id: GroundKey) {
  const reason = isGarment(id)
    ? "会达到负重上限"
    : pickupIssue(s, "ally", id, true);
  if (reason === "会达到负重上限")
    return "拿上" + groundName(id) + "会达到负重上限";
  if (reason === "需空瓶或半瓶水") return "背包装不下饮用水，需要空瓶或半瓶水";
  return "背包装不下" + groundName(id);
}
// Preview and execution share the same inventory rules. No remote ground
// queries or random draws are allowed during this preparation step.
function prepareEquipment(s: Game) {
  const m = s.team.ally;
  if (!s.survey || sleeping(m.rest) || s.mode !== "auto") return [];
  const lines: string[] = [];
  const v = m.vehicle;
  if (v?.pocket) {
    for (const need of needs) {
      if (!short(s, "ally", need)) continue;
      for (const piece of v.pocket ?? []) {
        if (!relief(s, "ally", piece.item, need) || piece.durability === 0)
          continue;
        const action: PocketAction = {
          type: "container",
          actor: "ally",
          route: { root: { vehicle: true, at: 207, item: v.item }, inside: [] },
          to: "pack",
          item: piece.item,
          at: piece.at,
        };
        if (moveIssue(m, action)) continue;
        const result = managePocket(s, action);
        if (result) lines.push(result);
        break;
      }
    }
  }
  const night = dark(s.ally, s.turn, 0, s.mapSeed);
  const lamp = m.hands?.find(
    (t) => t.item === (night ? "34.0" : "34.1") && (!night || energy(t) > 0),
  );
  if (lamp && (!night || !handEffect(m, "light"))) {
    const result = useGear(s, {
      type: "gear",
      actor: "ally",
      cell: s.ally,
      op: "switch",
      mode: night ? "On" : "Off",
      device: { held: true, at: lamp.at, item: lamp.item },
    });
    if (result) lines.push(night ? "打开手电筒" : "关掉手电筒节省电量");
  }
  return lines;
}
export function plan(s: Game) {
  const ally = s.team.ally;
  if (
    s.mode !== "auto" ||
    (!ally.vehicle && !ally.hands?.some((t) => t.item.startsWith("34.")))
  )
    return decide(s);
  const draft = { ...s, team: { ...s.team, ally: structuredClone(ally) } };
  const prep = prepareEquipment(draft);
  const next = decide(draft);
  if (prep.length) next.line = "我先" + prep.join("，再") + "。" + next.line;
  return next;
}
function decide(s: Game) {
  const home = baseFor(s.player);
  const route = routes(s.ally, s.seen, s.mapSeed);
  const sight = visible(
    s.ally,
    s.turn,
    modifier(s.team.ally, "vision") + handEffect(s.team.ally, "vision"),
    s.mapSeed,
  );
  const ap = turnBudget(
    s.ally,
    s.turn,
    s.team.ally.debt?.moves,
    handEffect(s.team.ally, "light"),
    s.mapSeed,
  );
  const target = (
    id: number,
    line: string,
    gather = false,
    aid: Actor | null = null,
    water?: WaterTask,
    care?: CareAction,
  ) => ({
    care,
    water,
    id,
    aid,
    line,
    gather,
    path: route.path(id),
    ap,
  });
  // Meeting on a neighboring tile saves a movement point for first aid.
  const approach = (line: string, aid: Actor | null = null) => ({
    ...target(s.player, line, false, aid),
    path: route.path(s.player).slice(0, -1),
  });
  const { player, ally } = s.team;
  if (sleeping(ally.rest))
    return { ...target(s.ally, "小尾正在睡觉，醒后会继续原计划。"), ap: 0 };
  if (s.support) {
    const canHeal = player.health < 100 && ally.bag.kit > 0;
    const care = !canHeal && planCare(s);
    if (care) return { ...approach(careText(care, true)), care };
    const goods = supportGoods(s).map((k) => names[k]);
    const line = canHeal
      ? "收到，我带了急救箱，马上来帮你。"
      : goods.length
        ? "我带了" + goods.join("和") + "，这就去找你。"
        : "收到，我来和你会合。这趟没有可分的补给。";
    return approach(line, canHeal ? "player" : null);
  }
  if (s.target !== null) {
    const t = terrainAt(s.target, s.mapSeed);
    if (s.survey) {
      // An order can use a remembered route, never remote loot information.
      if (sight.includes(t.id)) {
        const { item, blocked } = findLoot(s, t.id);
        if (item)
          return target(
            t.id,
            "收到，我去" + t.name + takeTask(item) + "。",
            true,
          );
        if (blocked) {
          const task = available(s, t.id).length
            ? "我会去搜刮，发现的物品可以留在地上。"
            : "可以先帮我整理背包。";
          return target(
            t.id,
            "我这边" + refusal(s, blocked) + "。" + task,
            true,
          );
        }
      }
      return target(t.id, "收到，我去" + t.name + "查看地面和搜刮点。", true);
    }
    const gather = !s.searched.includes(t.id);
    return target(
      t.id,
      "收到，我去" +
        t.name +
        (gather
          ? sight.includes(t.id)
            ? "搜集" + names[t.loot]
            : "搜索"
          : "会合") +
        "。",
      gather,
    );
  }
  if (s.mode === "stay")
    return target(s.ally, "收到。我守在这里，等你发信号。");
  const follow = () => approach("我会跟紧你，随时准备接应。");
  if (s.mode !== "gather" && ally.bag.kit) {
    if (ally.health <= danger && ally.health <= player.health)
      return target(s.ally, "我得先处理一下自己的伤。", false, "ally");
    if (player.health <= danger)
      return approach("撑住，我带着急救箱来找你。", "player");
  }
  if (s.mode === "follow") return follow();
  if (ally.rest?.returning)
    return target(
      home,
      s.ally === home
        ? "我需要在冷冻机构睡一觉。"
        : "我有些累了，先回冷冻机构睡一觉。",
    );
  const auto = s.mode === "auto";
  if (auto && !s.story && parts(s) >= goal)
    return target(home, "零件够了，我先回冷冻机构等你。");
  if (auto) {
    const care = planCare(s);
    if (care) return { ...target(s.ally, careText(care, true)), care };
    const water = planWater(s, ap);
    if (water) {
      const reason =
        water.recipient === "ally"
          ? "我渴了，先在这里煮水喝。"
          : "你缺水了，我煮一份水给你。";
      return target(
        s.ally,
        reason + "需要 " + recipes.boil.plan.hours + " AP。",
        false,
        null,
        water,
      );
    }
  }
  if (auto && !sleeping(player.rest)) {
    for (const key of needs) {
      if (
        short(s, "player", key) &&
        spare(s, "ally", key) &&
        canGive(ally, player, key)
      ) {
        return approach("你需要" + names[key] + "，我会尽量赶到你身边。");
      }
      if (
        short(s, "ally", key) &&
        spare(s, "player", key) &&
        canGive(player, ally, key)
      ) {
        return approach("我的" + names[key] + "用完了，我来找你补给。");
      }
    }
  }
  if (auto && dist(s.ally, s.player) > 3) return follow();
  let best: { id: number; score: number; item?: GroundKey } | undefined;
  for (const id of sight) {
    if (!Number.isFinite(route.cost[id])) continue;
    let item: GroundKey | undefined, rank: number;
    if (s.survey) {
      const loot = findLoot(s, id);
      if (!loot.item && !available(s, id).length) continue;
      item = loot.item;
      rank = item ? loot.rank : 5;
    } else {
      item = allTiles[id].loot;
      if (s.searched.includes(id) || !canReceive(ally, item)) continue;
      rank = priority(s, item);
    }
    const score = rank - route.cost[id] - 0.3 * dist(s.player, id);
    if (
      score > 0 &&
      (!best || score > best.score || (score === best.score && id < best.id))
    )
      best = { id, score, item };
  }
  if (best) {
    const { id, item } = best;
    const task = s.survey
      ? item
        ? takeTask(item)
        : "查看搜刮点"
      : "找" + names[allTiles[id].loot] + "，你可以先去别处";
    return target(
      id,
      "我去" + terrainAt(id, s.mapSeed).name + task + "。",
      true,
    );
  }
  const known = new Set(s.seen);
  const edge = s.seen
    .filter(
      (id) =>
        Number.isFinite(route.cost[id]) &&
        neighbors[id].some((n) => !known.has(n)),
    )
    .sort((a, b) => route.cost[a] - route.cost[b])[0];
  return edge === undefined
    ? follow()
    : target(edge, "附近物资不多了，我去探探路。");
}
// Strong companions opt into the extra risk only when explicitly sent gathering.
function allyBuild(s: Game, type: string) {
  return (
    s.mode === "gather" &&
    has(s.team.ally, "91.8") &&
    !!sites[type].strong &&
    !s.team.ally.wounds
  );
}
export function companionTurn(state: Game) {
  const s = structuredClone(state);
  const home = baseFor(s.player);
  for (const line of prepareEquipment(s)) record(s, "小尾" + line + "。");
  const decision = decide(s),
    before = s.ally;
  const rest = s.team.ally.rest;
  if (sleeping(rest)) return s;
  const remaining = travel(s, "ally", decision.path, decision.ap);
  if (sleeping(rest)) return s;
  if (
    rest?.returning &&
    s.ally === home &&
    decision.id === home &&
    !s.support &&
    s.target === null &&
    !decision.aid &&
    (s.mode === "auto" || s.mode === "gather")
  ) {
    fallAsleep(rest);
    record(s, "小尾在冷冻机构睡下了。");
    return s;
  }
  if (s.support) {
    if (!together(s)) {
      record(s, "小尾正赶来支援，相距 " + dist(s.player, s.ally) + " 格。");
      return s;
    }
    if (decision.aid && remaining >= 1) treat(s, "ally", decision.aid);
    if (!decision.aid) {
      const care = planCare(s);
      if (care && applyCare(s, care)) remember(s, careText(care));
    }
    for (const key of supportGoods(s)) {
      if (give(s.team.ally, s.team.player, key)) {
        remember(s, "小尾应呼叫送来" + names[key] + " ×1。");
      }
    }
    if (decision.aid && remaining < 1) {
      record(s, "小尾已赶到，下回合才能急救。");
      return s;
    }
    s.support = false;
    record(s, "小尾已与你会合，支援结束。");
    return s;
  }
  if (decision.care) {
    if (applyCare(s, decision.care)) remember(s, careText(decision.care));
    return s;
  }
  if (decision.water) {
    const prepared = prepareWater(s, decision.water, remaining);
    if (!prepared) return s;
    const { next, message } = prepared;
    record(next, "小尾煮水完成，" + message + "。");
    if (decision.water.recipient === "player")
      remember(next, "小尾把刚煮好的水递给了你。");
    return next;
  }
  if (decision.aid && remaining >= 1 && treat(s, "ally", decision.aid))
    return s;
  if (s.survey && s.ally === decision.id && decision.gather) {
    const loc = available(s, s.ally)[0];
    let loot = findLoot(s, s.ally);
    if (!loot.item && loc) {
      if (remaining < cost) {
        record(s, "小尾已到达，行动点不足，下回合再搜刮。");
        return s;
      }
      const result = resolveSite(s, "ally", loc.id, remaining, undefined, {
        strong: allyBuild(s, loc.type),
        skills: siteSkills(loc.type).filter(
          (k) =>
            skillAvailable(s, "ally", loc.type, k) &&
            (k !== "91.2" || s.mode !== "gather"),
        ),
      });
      if (result) record(s, "小尾" + result);
      if (sleeping(rest) || !s.team.ally.health) return s;
      loot = findLoot(s, s.ally);
    }
    const { item, blocked } = loot;
    if (item && isGarment(item)) {
      const slot = ownSlot(s, item);
      if (
        slot !== undefined &&
        !tooHeavy(s.team.ally, item, loot.shape.pocket)
      ) {
        const result = dress(s, {
          type: "wear",
          actor: "ally",
          cell: s.ally,
          item,
          slot,
          from: "ground",
          durability: loot.durability,
          pocketKey: pocketKey(loot.shape.pocket, loot.shape.angle),
        });
        if (result) record(s, "小尾" + result + "。");
      }
    } else if (
      item &&
      pickup(
        s,
        "ally",
        item,
        true,
        loot.durability,
        pocketKey(loot.shape.pocket, loot.shape.angle),
      )
    )
      record(s, "小尾捡起了" + groundName(item) + " ×1。");
    else if (blocked)
      record(s, "小尾" + refusal(s, blocked) + "，物品留在原地。");
    else if (!loc) record(s, "小尾没有找到可以带走的物品。");
    if (s.target === s.ally) s.target = null;
    return s;
  }
  if (s.ally === decision.id && decision.gather && remaining >= 1) {
    if (!search(s, "ally")) record(s, "小尾的背包装不下，物资留在原处。");
  } else if (before !== s.ally)
    record(s, "小尾移动到了" + terrainAt(s.ally, s.mapSeed).name + "。");
  else record(s, s.mode === "stay" ? "小尾在原地留守。" : "小尾在附近警戒。");
  if (s.target === s.ally && s.searched.includes(s.ally)) {
    s.target = null;
    record(s, "小尾已完成指派，恢复原行动模式。");
  }
  return s;
}
