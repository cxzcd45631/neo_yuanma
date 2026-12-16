import { z } from 'zod'
import {
  items as basics,
  pack,
  scavengingData,
  pockets,
  clothes,
} from './content.json'
export const items = { ...basics, ...scavengingData.cargo }
export type ItemKey = keyof typeof items
export type Garment = keyof typeof clothes
export function isGarment(key: string): key is Garment {
  return Object.hasOwn(clothes, key)
}

// Saves before stage 10 have no durability. Missing means factory condition.
// Store the raw fraction; display rounding must never change the next tick.
export const durabilitySchema = z.number().min(0).max(1).optional()
const baseStack = z.object({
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

// One layer of contents. Reject nested pockets instead of stripping them on load.
export const pocketSchema = z.array(baseStack.strict()).min(1).optional()
export type Pocket = z.infer<typeof pocketSchema>
export const stackSchema = baseStack.extend({ pocket: pocketSchema })
export type Stack = z.infer<typeof stackSchema>
export function pocketOf(item: string) {
  return Object.hasOwn(pockets, item)
    ? pockets[item as keyof typeof pockets]
    : undefined
}
export function footprint({ item, pocket }: Pick<Stack, 'item' | 'pocket'>) {
  return (pocket && pocketOf(item)?.filled) || items[item].outer
}
export function pocketKey(pocket?: Pocket) {
  return (
    pocket
      ?.map((t) => [t.at, t.item, t.count, t.durability ?? 1].join(':'))
      .sort()
      .join('|') ?? ''
  )
}
export function pocketFields(pocket?: Pocket) {
  return pocket ? { pocket } : {}
}
export function fits(
  stacks: Stack[],
  item: ItemKey,
  at: number,
  grid: { width: number; height: number } = pack,
  pocket?: Pocket,
) {
  const { width, height } = footprint({ item, pocket })
  const x = at % grid.width,
    y = Math.floor(at / grid.width)
  if (x + width > grid.width || y + height > grid.height) return false
  return stacks.every((s) => {
    const left = s.at % grid.width,
      top = Math.floor(s.at / grid.width)
    const size = footprint(s)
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
  pocket?: Pocket,
) {
  for (let at = 0; at < grid.width * grid.height; at++)
    if (fits(stacks, item, at, grid, pocket)) return at
  return -1
}

export function accepts(owner: string, stack: Stack) {
  const grid = pocketOf(owner)
  if (
    !grid ||
    stack.pocket ||
    !grid.accepts.includes(items[stack.item].outer.format)
  )
    return false
  // AcceptsItem disallows a rigid copy of the same container.
  const size = items[stack.item].outer
  return (
    owner !== stack.item ||
    grid.filled.width > size.width ||
    grid.filled.height > size.height
  )
}
export function validPocket(owner: string, pocket?: Pocket) {
  if (!pocket) return true
  const grid = pocketOf(owner)
  return (
    !!grid &&
    pocket.every(
      (s, i) =>
        accepts(owner, s) &&
        (s.durability === undefined || isGarment(s.item)) &&
        s.count <= items[s.item].limit &&
        fits(pocket.slice(0, i), s.item, s.at, grid),
    )
  )
}
