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
// Pre-rotation saves omit angle. Use degrees, clockwise from the stored sprite.
export const angleSchema = z.literal([0, 90, 180, 270]).optional()
export type Angle = NonNullable<z.infer<typeof angleSchema>>
export function angleFields(angle?: Angle) {
  return angle ? { angle } : {}
}
export function turn(angle: Angle = 0, direction: 1 | -1 = 1): Angle {
  return ((angle + direction * 90 + 360) % 360) as Angle
}
export function angleLabel(angle?: Angle) {
  return angle ? ' · ' + angle + '°' : ''
}
const baseStack = z.object({
  angle: angleSchema,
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
export type Shape = Pick<Stack, 'angle' | 'pocket'>
export function footprint({ item, pocket, angle }: Shape & { item: ItemKey }) {
  const size = (pocket && pocketOf(item)?.filled) || items[item].outer
  return angle === 90 || angle === 270
    ? { ...size, width: size.height, height: size.width }
    : size
}
// Ground piles sharing a definition and condition still differ by facing or pocket layout.
export function pocketKey(pocket?: Pocket, angle?: Angle) {
  return (
    (angle ? angle + ';' : '') +
    (pocket
      ?.map((t) =>
        [t.at, t.item, t.count, t.durability ?? 1, t.angle ?? 0].join(':'),
      )
      .sort()
      .join('|') ?? '')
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
  shape: Shape = {},
) {
  if (!Number.isInteger(at) || at < 0) return false
  const { width, height } = footprint({
    item,
    angle: shape.angle,
    pocket: shape.pocket,
  })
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
  shape: Shape = {},
) {
  for (let at = 0; at < grid.width * grid.height; at++)
    if (fits(stacks, item, at, grid, shape)) return at
  return -1
}

// Validate the whole move against the remaining stacks before changing anything.
export function canPlace(
  stacks: Stack[],
  source: Stack,
  at: number,
  angle: Angle = source.angle ?? 0,
  grid: { width: number; height: number } = pack,
) {
  return (
    (at !== source.at || angle !== (source.angle ?? 0)) &&
    angleSchema.safeParse(angle).success &&
    fits(
      stacks.filter((s) => s !== source),
      source.item,
      at,
      grid,
      { angle, pocket: source.pocket },
    )
  )
}
export function setAngle(stack: Stack, angle: Angle) {
  if (angle) stack.angle = angle
  else delete stack.angle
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
        fits(pocket.slice(0, i), s.item, s.at, grid, s),
    )
  )
}
