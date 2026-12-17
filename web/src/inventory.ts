import { type Skill } from "./skills";
import { conditionFields, type Worn } from "./clothing";
import {
  items,
  durable,
  socket,
  isWater,
  type Water,
  fits,
  slot,
  validPocket,
  pocketFields,
  type Shape,
  type Angle,
  angleFields,
  canPlace,
  setAngle,
  handItem,
  type ItemKey,
  type Stack,
} from "./grid";
export {
  items,
  stackSchema,
  fits,
  slot,
  type Stack,
  type ItemKey,
} from "./grid";
import type { Rest } from "./rest";
import type { Debt } from "./metabolism";
import { names, type Supply } from "./world";

export const supplies = ["kit", "food", "water", "parts"] as const;
export function isSupply(key: ItemKey): key is Supply {
  return Object.hasOwn(names, key);
}
function supplyKey(item: ItemKey) {
  return item === "boiled" ? "water" : isSupply(item) ? item : undefined;
}
function groundOnly(item: ItemKey) {
  const definition = items[item];
  return "groundOnly" in definition && definition.groundOnly;
}
export function itemName(key: ItemKey) {
  return isSupply(key) ? names[key] : items[key].name;
}
export type Carrier = {
  bag: Record<Supply, number>;
  layout?: Stack[];
  worn?: Worn[];
  hands?: Stack[];
  vehicle?: Stack;
  debt?: Debt;
  blood?: number;
  skills?: Skill[];
  rest?: Rest;
};
type Definition = Pick<
  typeof items.water,
  "definition" | "ignoreSubgroup" | "limit"
>;

// GUIInventory.CanStackOnItem uses the source flag but the destination limit.
export function stackRoom(
  source: Definition,
  target: Definition,
  count: number,
) {
  const [group, sub] = source.definition.split(".");
  const [other, otherSub] = target.definition.split(".");
  return group === other && (source.ignoreSubgroup || sub === otherSub)
    ? Math.max(0, target.limit - count)
    : 0;
}

// Old saves only have totals. Never discard excess from an unbounded legacy bag.
function packed(bag: Carrier["bag"]) {
  const stacks: Stack[] = [];
  for (const item of supplies) {
    let left = bag[item];
    while (left > 0) {
      const at = slot(stacks, item);
      if (at < 0) return null;
      const count = Math.min(left, items[item].limit);
      stacks.push({ item, at, count });
      left -= count;
    }
  }
  return stacks;
}

export function layout(m: Carrier) {
  return m.layout ?? packed(m.bag);
}

export function validLayout(m: Carrier) {
  if (!m.layout) return true;
  const remaining = { ...m.bag };
  const placed: Stack[] = [];
  for (const stack of m.layout) {
    const { item, count, at } = stack;
    if (groundOnly(item)) return false;
    if (stack.durability !== undefined && !durable(item)) return false;
    if (
      count > items[item].limit ||
      (socket(item) && stack.pocket && count !== 1) ||
      !validPocket(item, stack.pocket) ||
      !fits(placed, item, at, undefined, stack)
    )
      return false;
    const key = supplyKey(item);
    if (key) remaining[key] -= count;
    placed.push(stack);
  }
  return supplies.every((k) => remaining[k] === 0);
}

// Totals remain compatible with v2. Only non-default arrangements need saving.
function commit(m: Carrier, stacks: Stack[]) {
  const standard = packed(m.bag);
  if (
    standard &&
    standard.length === stacks.length &&
    standard.every(
      (s, i) =>
        s.at === stacks[i].at &&
        s.item === stacks[i].item &&
        s.count === stacks[i].count &&
        !stacks[i].angle,
    )
  )
    delete m.layout;
  else m.layout = stacks;
}

// Do not refresh an older stack by adding a fresher serving or a less worn tool.
export function destination(
  stacks: Stack[],
  item: ItemKey,
  except?: Stack,
  durability = except?.durability ?? 1,
) {
  return stacks.find(
    (s) =>
      !s.pocket &&
      s !== except &&
      s.item === item &&
      (s.durability ?? 1) === durability &&
      stackRoom(items[item], items[s.item], s.count) > 0,
  );
}

// In expeditions, one water stack is the contents of one 11.4 bottle.
// Loose water must go into a half-full or empty bottle, never the fabric pack.
function receiver(
  m: Carrier,
  stacks: Stack[],
  item: ItemKey,
  durability?: number,
) {
  return (
    destination(stacks, item, undefined, durability) ??
    (m.debt && isWater(item)
      ? stacks.find((t) => t.item === "11.4")
      : undefined)
  );
}
export function canReceive(m: Carrier, item: ItemKey, shape: Shape = {}) {
  if (groundOnly(item)) return false;
  const stacks = layout(m);
  if (!stacks) return false;
  if (!shape.pocket && receiver(m, stacks, item, shape.durability)) return true;
  return (
    !(m.debt && isWater(item)) && slot(stacks, item, undefined, shape) >= 0
  );
}
function append(
  m: Carrier,
  stacks: Stack[],
  item: ItemKey,
  count: number,
  durability?: number,
  shape: Shape = {},
) {
  const at = slot(stacks, item, undefined, shape);
  if (at < 0) return false;
  stacks.push({
    item,
    at,
    count,
    ...conditionFields(durability),
    ...pocketFields(shape.pocket),
    ...angleFields(shape.angle),
  });
  const key = supplyKey(item);
  if (key) m.bag[key] += count;
  commit(m, stacks);
  return true;
}
export function receive(
  m: Carrier,
  item: ItemKey,
  durability?: number,
  shape: Shape = {},
) {
  if (groundOnly(item)) return false;
  const stacks = layout(m);
  if (!stacks) return false;
  const target = shape.pocket
    ? undefined
    : receiver(m, stacks, item, durability);
  if (!target) {
    if (m.debt && isWater(item)) return false;
    return append(m, stacks, item, 1, durability, shape);
  }
  if (target.item === "11.4") target.item = item;
  else target.count++;
  const key = supplyKey(item);
  if (key) m.bag[key]++;
  commit(m, stacks);
  return true;
}
export function canReceiveHand(m: Carrier, item: ItemKey) {
  return handItem(item) && (m.hands?.length ?? 0) < 2;
}
export function receiveHand(
  m: Carrier,
  item: ItemKey,
  durability?: number,
  shape: Shape = {},
) {
  if (!canReceiveHand(m, item)) return false;
  const hands = m.hands ?? [];
  const at = [20, 21].find((slot) => hands.every((t) => t.at !== slot))!;
  hands.push({
    item,
    at,
    count: 1,
    ...conditionFields(durability),
    ...pocketFields(shape.pocket),
    ...angleFields(shape.angle),
  });
  m.hands = hands;
  return true;
}
export function fitsBottle(m: Carrier, angle?: Angle) {
  const stacks = layout(m);
  return !!stacks && slot(stacks, "water", undefined, { angle }) >= 0;
}
export function receiveBottle(
  m: Carrier,
  count: 1 | 2,
  angle?: Angle,
  item: Water = "water",
) {
  const stacks = layout(m);
  return (
    !!m.debt && !!stacks && append(m, stacks, item, count, undefined, { angle })
  );
}
// Moving a bottle moves all its contents. Taking the last portion instead
// leaves the same bottle at the same offset, even in a completely full bag.
export function removeBottle(m: Carrier, at: number) {
  const stacks = layout(m);
  const bottle = stacks?.find((t) => t.at === at && isWater(t.item));
  if (
    !m.debt ||
    !stacks ||
    !bottle ||
    !isWater(bottle.item) ||
    (bottle.count !== 1 && bottle.count !== 2)
  )
    return;
  if (bottle.item !== "dirty") m.bag.water -= bottle.count;
  commit(
    m,
    stacks.filter((t) => t !== bottle),
  );
  return {
    item: bottle.item,
    count: bottle.count,
    ...angleFields(bottle.angle),
  } as const;
}
function retainBottle(m: Carrier, source: Stack) {
  if (m.debt && isWater(source.item) && source.count === 0) {
    source.item = "11.4";
    source.count = 1;
  }
}
function portion(stacks: Stack[] | null, item: ItemKey, at?: number) {
  return stacks
    ?.filter((s) => s.item === item && (at === undefined || s.at === at))
    .sort((a, b) => a.count - b.count)[0];
}
export function consume(m: Carrier, item: ItemKey, at?: number) {
  return takeOne(m, item, at) !== undefined;
}
// Capture the selected instance before rebuilding the source layout.
export function takeOne(
  m: Carrier,
  item: ItemKey,
  at?: number,
  expectedDurability?: number,
) {
  if (isSupply(item) && !m.bag[item]) return;
  const stacks = layout(m);
  const source = portion(stacks, item, at);
  const hand = source
    ? undefined
    : m.hands?.find(
        (t) => t.item === item && (at === undefined || t.at === at),
      );
  if (!source && hand) {
    if (
      expectedDurability !== undefined &&
      (hand.durability ?? 1) !== expectedDurability
    )
      return;
    m.hands = m.hands!.filter((t) => t !== hand);
    if (!m.hands.length) delete m.hands;
    return {
      durability: hand.durability,
      ...pocketFields(hand.pocket),
      ...angleFields(hand.angle),
    };
  }
  if (!source && (stacks || at !== undefined || !isSupply(item))) return;
  if (
    expectedDurability !== undefined &&
    (source?.durability ?? 1) !== expectedDurability
  )
    return;
  const key = supplyKey(item);
  if (key) m.bag[key]--;
  if (stacks && source) {
    source.count--;
    retainBottle(m, source);
    commit(
      m,
      stacks.filter((s) => s.count > 0),
    );
  }
  return {
    durability: source?.durability,
    ...pocketFields(source?.pocket),
    ...angleFields(source?.angle),
  };
}

// Quick handoff pours one serving if possible. With no receiving bottle,
// only an intact single-serving bottle may be handed over this way.
function handoff(
  from: Carrier,
  to: Carrier,
  item: ItemKey,
  at?: number,
): { item: ItemKey; at?: number; whole?: boolean } | undefined {
  if (from === to) return;
  const stacks = layout(from);
  // The summary row includes both water variants. A specific slot must
  // always keep its identity, even if another bottle would be easier to give.
  if (
    item === "water" &&
    at === undefined &&
    stacks?.some((t) => t.item === "boiled")
  ) {
    for (const t of stacks) {
      if (!isWater(t.item) || t.item === "dirty") continue;
      const choice = handoff(from, to, t.item, t.at);
      if (choice) return choice;
    }
    return;
  }
  const source = portion(stacks, item, at);
  if (
    !source &&
    (stacks || at !== undefined || !isSupply(item) || !from.bag[item])
  )
    return;
  if (canReceive(to, item, source)) return { item, at: source?.at };
  if (
    isWater(item) &&
    from.debt &&
    to.debt &&
    source?.count === 1 &&
    fitsBottle(to, source.angle)
  )
    return { item, at: source.at, whole: true };
}
export function canGive(
  from: Carrier,
  to: Carrier,
  item: ItemKey,
  at?: number,
) {
  return !!handoff(from, to, item, at);
}
export function give(from: Carrier, to: Carrier, item: ItemKey, at?: number) {
  const choice = handoff(from, to, item, at);
  if (!choice) return false;
  if (choice.whole) {
    const bottle = removeBottle(from, choice.at!);
    return (
      !!bottle && receiveBottle(to, bottle.count, bottle.angle, bottle.item)
    );
  }
  const taken = takeOne(from, choice.item, choice.at);
  return !!taken && receive(to, choice.item, taken.durability, taken);
}
export function canSplit(m: Carrier, stacks: Stack[], source: Stack) {
  if (source.count <= 1) return false;
  return m.debt && isWater(source.item)
    ? stacks.some((t) => t.item === "11.4")
    : slot(stacks, source.item, undefined, source) >= 0;
}
export function split(m: Carrier, at: number) {
  const stacks = layout(m);
  const source = stacks?.find((s) => s.at === at);
  if (!stacks || !source || !canSplit(m, stacks, source)) return false;
  if (m.debt && isWater(source.item)) {
    stacks.find((t) => t.item === "11.4")!.item = source.item;
  } else {
    stacks.push({
      at: slot(stacks, source.item, undefined, source),
      item: source.item,
      count: 1,
      ...conditionFields(source.durability),
      ...angleFields(source.angle),
    });
  }
  source.count--;
  commit(m, stacks);
  return true;
}

export function merge(from: Carrier, at: number, to: Carrier, into: number) {
  const sources = layout(from);
  const targets = from === to ? sources : layout(to);
  const source = sources?.find((s) => s.at === at);
  const target = targets?.find((s) => s.at === into);
  if (
    !sources ||
    !targets ||
    !source ||
    !target ||
    source === target ||
    source.pocket ||
    target.pocket ||
    source.item !== target.item ||
    (source.durability ?? 1) !== (target.durability ?? 1)
  )
    return 0;
  const moved = Math.min(
    source.count,
    stackRoom(items[source.item], items[target.item], target.count),
  );
  if (!moved) return 0;
  target.count += moved;
  source.count -= moved;
  const key = supplyKey(source.item);
  if (key) {
    from.bag[key] -= moved;
    to.bag[key] += moved;
  }
  retainBottle(from, source);
  if (from !== to) commit(to, targets);
  commit(
    from,
    sources.filter((s) => s.count > 0),
  );
  return moved;
}

export { canPlace as canMoveStack } from "./grid";
export function reposition(
  m: Carrier,
  at: number,
  into: number,
  angle?: Angle,
) {
  const stacks = layout(m);
  const source = stacks?.find((s) => s.at === at);
  if (!stacks || !source || !canPlace(stacks, source, into, angle))
    return false;
  source.at = into;
  if (angle !== undefined) setAngle(source, angle);
  commit(m, stacks);
  return true;
}

// A 32.1 can is a container. Consuming its 101.0 soup leaves the shell
// at the same offset, including when the backpack is otherwise full.
export function emptyCan(m: Carrier, at: number) {
  const stacks = layout(m);
  const can = stacks?.find((t) => t.at === at && t.item === "food");
  if (!stacks || !can) return false;
  can.item = "32.1";
  m.bag.food--;
  commit(m, stacks);
  return true;
}
