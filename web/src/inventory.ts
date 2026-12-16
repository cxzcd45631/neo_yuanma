import { conditionFields, type Worn } from './clothing'
import {
  items,
  isGarment,
  fits,
  slot,
  validPocket,
  pocketFields,
  type Shape,
  type Angle,
  angleFields,
  canPlace,
  setAngle,
  type ItemKey,
  type Stack,
} from './grid'
export {
  items,
  stackSchema,
  fits,
  slot,
  type Stack,
  type ItemKey,
} from './grid'
import type { Rest } from './rest'
import type { Debt } from './metabolism'
import { names, type Supply } from './world'

export const supplies = ['kit', 'food', 'water', 'parts'] as const
export function isSupply(key: ItemKey): key is Supply {
  return Object.hasOwn(names, key)
}
export function itemName(key: ItemKey) {
  return isSupply(key) ? names[key] : items[key].name
}
export type Carrier = {
  bag: Record<Supply, number>
  layout?: Stack[]
  worn?: Worn[]
  debt?: Debt
  rest?: Rest
}
type Definition = Pick<
  typeof items.water,
  'definition' | 'ignoreSubgroup' | 'limit'
>

// GUIInventory.CanStackOnItem uses the source flag but the destination limit.
export function stackRoom(
  source: Definition,
  target: Definition,
  count: number,
) {
  const [group, sub] = source.definition.split('.')
  const [other, otherSub] = target.definition.split('.')
  return group === other && (source.ignoreSubgroup || sub === otherSub)
    ? Math.max(0, target.limit - count)
    : 0
}

// Old saves only have totals. Never discard excess from an unbounded legacy bag.
function packed(bag: Carrier['bag']) {
  const stacks: Stack[] = []
  for (const item of supplies) {
    let left = bag[item]
    while (left > 0) {
      const at = slot(stacks, item)
      if (at < 0) return null
      const count = Math.min(left, items[item].limit)
      stacks.push({ item, at, count })
      left -= count
    }
  }
  return stacks
}

export function layout(m: Carrier) {
  return m.layout ?? packed(m.bag)
}

export function validLayout(m: Carrier) {
  if (!m.layout) return true
  const remaining = { ...m.bag }
  const placed: Stack[] = []
  for (const stack of m.layout) {
    const { item, count, at } = stack
    if (stack.durability !== undefined && !isGarment(item)) return false
    if (
      count > items[item].limit ||
      !validPocket(item, stack.pocket) ||
      !fits(placed, item, at, undefined, stack)
    )
      return false
    if (isSupply(item)) remaining[item] -= count
    placed.push(stack)
  }
  return supplies.every((k) => remaining[k] === 0)
}

// Totals remain compatible with v2. Only non-default arrangements need saving.
function commit(m: Carrier, stacks: Stack[]) {
  const standard = packed(m.bag)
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
    delete m.layout
  else m.layout = stacks
}

export function destination(stacks: Stack[], item: ItemKey, except?: Stack) {
  return stacks.find(
    (s) =>
      s !== except &&
      s.item === item &&
      stackRoom(items[item], items[s.item], s.count) > 0,
  )
}

// In expeditions, one water stack is the contents of one 11.4 bottle.
// Loose water must go into a half-full or empty bottle, never the fabric pack.
function receiver(m: Carrier, stacks: Stack[], item: ItemKey) {
  return (
    destination(stacks, item) ??
    (m.debt && item === 'water'
      ? stacks.find((t) => t.item === '11.4')
      : undefined)
  )
}
export function canReceive(m: Carrier, item: ItemKey, shape: Shape = {}) {
  const stacks = layout(m)
  if (!stacks) return false
  if (receiver(m, stacks, item)) return true
  return (
    !(m.debt && item === 'water') && slot(stacks, item, undefined, shape) >= 0
  )
}
function append(
  m: Carrier,
  stacks: Stack[],
  item: ItemKey,
  count: number,
  durability?: number,
  shape: Shape = {},
) {
  const at = slot(stacks, item, undefined, shape)
  if (at < 0) return false
  stacks.push({
    item,
    at,
    count,
    ...conditionFields(durability),
    ...pocketFields(shape.pocket),
    ...angleFields(shape.angle),
  })
  if (isSupply(item)) m.bag[item] += count
  commit(m, stacks)
  return true
}
export function receive(
  m: Carrier,
  item: ItemKey,
  durability?: number,
  shape: Shape = {},
) {
  const stacks = layout(m)
  if (!stacks) return false
  const target = receiver(m, stacks, item)
  if (!target) {
    if (m.debt && item === 'water') return false
    return append(m, stacks, item, 1, durability, shape)
  }
  if (target.item === '11.4') target.item = 'water'
  else target.count++
  if (isSupply(item)) m.bag[item]++
  commit(m, stacks)
  return true
}
export function fitsBottle(m: Carrier, angle?: Angle) {
  const stacks = layout(m)
  return !!stacks && slot(stacks, 'water', undefined, { angle }) >= 0
}
export function receiveBottle(m: Carrier, count: 1 | 2, angle?: Angle) {
  const stacks = layout(m)
  return (
    !!m.debt &&
    !!stacks &&
    append(m, stacks, 'water', count, undefined, { angle })
  )
}
// Moving a bottle moves all its contents. Taking the last portion instead
// leaves the same bottle at the same offset, even in a completely full bag.
export function removeBottle(m: Carrier, at: number) {
  const stacks = layout(m)
  const bottle = stacks?.find((t) => t.at === at && t.item === 'water')
  if (
    !m.debt ||
    !stacks ||
    !bottle ||
    (bottle.count !== 1 && bottle.count !== 2)
  )
    return
  m.bag.water -= bottle.count
  commit(
    m,
    stacks.filter((t) => t !== bottle),
  )
  return { count: bottle.count, ...angleFields(bottle.angle) } as const
}
function retainBottle(m: Carrier, source: Stack) {
  if (m.debt && source.item === 'water' && source.count === 0) {
    source.item = '11.4'
    source.count = 1
  }
}
function portion(stacks: Stack[] | null, item: ItemKey, at?: number) {
  return stacks
    ?.filter((s) => s.item === item && (at === undefined || s.at === at))
    .sort((a, b) => a.count - b.count)[0]
}
export function consume(m: Carrier, item: ItemKey, at?: number) {
  return takeOne(m, item, at) !== undefined
}
// Capture the selected instance before rebuilding the source layout.
export function takeOne(
  m: Carrier,
  item: ItemKey,
  at?: number,
  expectedDurability?: number,
) {
  if (isSupply(item) && !m.bag[item]) return
  const stacks = layout(m)
  const source = portion(stacks, item, at)
  if (!source && (stacks || at !== undefined || !isSupply(item))) return
  if (
    expectedDurability !== undefined &&
    (source?.durability ?? 1) !== expectedDurability
  )
    return
  if (isSupply(item)) m.bag[item]--
  if (stacks && source) {
    source.count--
    retainBottle(m, source)
    commit(
      m,
      stacks.filter((s) => s.count > 0),
    )
  }
  return {
    durability: source?.durability,
    ...pocketFields(source?.pocket),
    ...angleFields(source?.angle),
  }
}

// Quick handoff pours one serving if possible. With no receiving bottle,
// only an intact single-serving bottle may be handed over this way.
export function canGive(
  from: Carrier,
  to: Carrier,
  item: ItemKey,
  at?: number,
) {
  if (from === to) return false
  const stacks = layout(from)
  const source = portion(stacks, item, at)
  if (
    !source &&
    (stacks || at !== undefined || !isSupply(item) || !from.bag[item])
  )
    return false
  return (
    canReceive(to, item, source) ||
    (item === 'water' &&
      !!from.debt &&
      !!to.debt &&
      source?.count === 1 &&
      fitsBottle(to, source.angle))
  )
}
export function give(from: Carrier, to: Carrier, item: ItemKey, at?: number) {
  if (!canGive(from, to, item, at)) return false
  if (item === 'water' && from.debt && !canReceive(to, item)) {
    const source = portion(layout(from), item, at)!
    return (
      removeBottle(from, source.at)?.count === 1 &&
      receiveBottle(to, 1, source.angle)
    )
  }
  const taken = takeOne(from, item, at)
  return !!taken && receive(to, item, taken.durability, taken)
}
export function canSplit(m: Carrier, stacks: Stack[], source: Stack) {
  if (source.count <= 1) return false
  return m.debt && source.item === 'water'
    ? stacks.some((t) => t.item === '11.4')
    : slot(stacks, source.item, undefined, source) >= 0
}
export function split(m: Carrier, at: number) {
  const stacks = layout(m)
  const source = stacks?.find((s) => s.at === at)
  if (!stacks || !source || !canSplit(m, stacks, source)) return false
  if (m.debt && source.item === 'water') {
    stacks.find((t) => t.item === '11.4')!.item = 'water'
  } else {
    stacks.push({
      at: slot(stacks, source.item, undefined, source),
      item: source.item,
      count: 1,
      ...angleFields(source.angle),
    })
  }
  source.count--
  commit(m, stacks)
  return true
}

export function merge(from: Carrier, at: number, to: Carrier, into: number) {
  const sources = layout(from)
  const targets = from === to ? sources : layout(to)
  const source = sources?.find((s) => s.at === at)
  const target = targets?.find((s) => s.at === into)
  if (
    !sources ||
    !targets ||
    !source ||
    !target ||
    source === target ||
    source.item !== target.item
  )
    return 0
  const moved = Math.min(
    source.count,
    stackRoom(items[source.item], items[target.item], target.count),
  )
  if (!moved) return 0
  target.count += moved
  source.count -= moved
  if (isSupply(source.item)) from.bag[source.item] -= moved
  if (isSupply(target.item)) to.bag[target.item] += moved
  retainBottle(from, source)
  if (from !== to) commit(to, targets)
  commit(
    from,
    sources.filter((s) => s.count > 0),
  )
  return moved
}

export { canPlace as canMoveStack } from './grid'
export function reposition(
  m: Carrier,
  at: number,
  into: number,
  angle?: Angle,
) {
  const stacks = layout(m)
  const source = stacks?.find((s) => s.at === at)
  if (!stacks || !source || !canPlace(stacks, source, into, angle)) return false
  source.at = into
  if (angle !== undefined) setAngle(source, angle)
  commit(m, stacks)
  return true
}

// A 32.1 can is a container. Consuming its 101.0 soup leaves the shell
// at the same offset, including when the backpack is otherwise full.
export function emptyCan(m: Carrier, at: number) {
  const stacks = layout(m)
  const can = stacks?.find((t) => t.at === at && t.item === 'food')
  if (!stacks || !can) return false
  can.item = '32.1'
  m.bag.food--
  commit(m, stacks)
  return true
}
