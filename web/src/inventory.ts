import {
  conditionFields,
  durabilitySchema,
  isGarment,
  type Worn,
} from './clothing'
import { z } from 'zod'
import { items as basics, pack, scavengingData } from './content.json'
import type { Rest } from './rest'
import type { Debt } from './metabolism'
import { names, type Supply } from './world'

export const supplies = ['kit', 'food', 'water', 'parts'] as const
export const items = { ...basics, ...scavengingData.cargo }
export type ItemKey = keyof typeof items
export function isSupply(key: ItemKey): key is Supply {
  return Object.hasOwn(basics, key)
}
export function itemName(key: ItemKey) {
  return isSupply(key) ? names[key] : items[key].name
}
export const stackSchema = z.object({
  at: z
    .number()
    .int()
    .min(0)
    .max(pack.width * pack.height - 1),
  item: z.custom<ItemKey>(
    (key) => typeof key === 'string' && Object.hasOwn(items, key),
  ),
  count: z.number().int().positive(),
  durability: durabilitySchema,
})
export type Stack = z.infer<typeof stackSchema>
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

export function fits(
  stacks: Stack[],
  item: ItemKey,
  at: number,
  grid: { width: number; height: number } = pack,
) {
  const { width, height } = items[item].outer
  const x = at % grid.width,
    y = Math.floor(at / grid.width)
  if (x + width > grid.width || y + height > grid.height) return false
  return stacks.every((s) => {
    const left = s.at % grid.width,
      top = Math.floor(s.at / grid.width)
    const size = items[s.item].outer
    return (
      x + width <= left ||
      left + size.width <= x ||
      y + height <= top ||
      top + size.height <= y
    )
  })
}

export function slot(
  stacks: Stack[],
  item: ItemKey,
  grid: { width: number; height: number } = pack,
) {
  for (let at = 0; at < grid.width * grid.height; at++)
    if (fits(stacks, item, at, grid)) return at
  return -1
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
    if (count > items[item].limit || !fits(placed, item, at)) return false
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
        s.count === stacks[i].count,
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
export function canReceive(m: Carrier, item: ItemKey) {
  const stacks = layout(m)
  if (!stacks) return false
  if (receiver(m, stacks, item)) return true
  return !(m.debt && item === 'water') && slot(stacks, item) >= 0
}
function append(
  m: Carrier,
  stacks: Stack[],
  item: ItemKey,
  count: number,
  durability?: number,
) {
  const at = slot(stacks, item)
  if (at < 0) return false
  stacks.push({ item, at, count, ...conditionFields(durability) })
  if (isSupply(item)) m.bag[item] += count
  commit(m, stacks)
  return true
}
export function receive(m: Carrier, item: ItemKey, durability?: number) {
  const stacks = layout(m)
  if (!stacks) return false
  const target = receiver(m, stacks, item)
  if (!target) {
    if (m.debt && item === 'water') return false
    return append(m, stacks, item, 1, durability)
  }
  if (target.item === '11.4') target.item = 'water'
  else target.count++
  if (isSupply(item)) m.bag[item]++
  commit(m, stacks)
  return true
}
export function fitsBottle(m: Carrier) {
  const stacks = layout(m)
  return !!stacks && slot(stacks, 'water') >= 0
}
export function receiveBottle(m: Carrier, count: 1 | 2) {
  const stacks = layout(m)
  return !!m.debt && !!stacks && append(m, stacks, 'water', count)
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
  return bottle.count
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
  return { durability: source?.durability }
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
    canReceive(to, item) ||
    (item === 'water' &&
      !!from.debt &&
      !!to.debt &&
      source?.count === 1 &&
      fitsBottle(to))
  )
}
export function give(from: Carrier, to: Carrier, item: ItemKey, at?: number) {
  if (!canGive(from, to, item, at)) return false
  if (item === 'water' && from.debt && !canReceive(to, item)) {
    const source = portion(layout(from), item, at)!
    return removeBottle(from, source.at) === 1 && receiveBottle(to, 1)
  }
  const taken = takeOne(from, item, at)
  return !!taken && receive(to, item, taken.durability)
}
export function canSplit(m: Carrier, stacks: Stack[], source: Stack) {
  if (source.count <= 1) return false
  return m.debt && source.item === 'water'
    ? stacks.some((t) => t.item === '11.4')
    : slot(stacks, source.item) >= 0
}
export function split(m: Carrier, at: number) {
  const stacks = layout(m)
  const source = stacks?.find((s) => s.at === at)
  if (!stacks || !source || !canSplit(m, stacks, source)) return false
  if (m.debt && source.item === 'water') {
    stacks.find((t) => t.item === '11.4')!.item = 'water'
  } else {
    stacks.push({ at: slot(stacks, source.item), item: source.item, count: 1 })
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

export function canMoveStack(stacks: Stack[], source: Stack, at: number) {
  return (
    Number.isInteger(at) &&
    at >= 0 &&
    at !== source.at &&
    fits(
      stacks.filter((s) => s !== source),
      source.item,
      at,
    )
  )
}

export function reposition(m: Carrier, at: number, into: number) {
  const stacks = layout(m)
  const source = stacks?.find((s) => s.at === at)
  if (!stacks || !source || !canMoveStack(stacks, source, into)) return false
  source.at = into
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
