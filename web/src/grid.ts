import { z } from 'zod'
import {
  equipment,
  items as basics,
  nutrition,
  crafting,
  pack,
  scavengingData,
  pockets,
  clothes,
} from './content.json'
// The identified variant has the same XML definition and bottle footprint.
export const items = {
  ...basics,
  ...scavengingData.cargo,
  ...scavengingData.groundItems,
  dirty: { ...basics.water, definition: '98.2', name: '未鉴定水' },
  boiled: { ...basics.water, name: basics.water.description },
}
export type Water = 'water' | 'boiled' | 'dirty'
export function isWater(key?: string): key is Water {
  return key === 'water' || key === 'boiled' || key === 'dirty'
}
export function isTool(key: string): key is keyof typeof crafting.tools {
  return Object.hasOwn(crafting.tools, key)
}
export function perishable(key: string): key is keyof typeof nutrition.decay {
  return Object.hasOwn(nutrition.decay, key)
}
export type Vehicle = keyof typeof equipment.vehicles
export function isVehicle(key: string): key is Vehicle {
  return Object.hasOwn(equipment.vehicles, key)
}
export function traction(m: { vehicle?: Stack }) {
  const key = m.vehicle?.item
  return key && isVehicle(key)
    ? equipment.vehicles[key]
    : { capacity: 0, reserve: 0, visibility: 0, scent: 0 }
}
type Socket = {
  width: number
  height: number
  accepts: number[]
  battery: boolean
  locked: boolean
  loot: number
  hour: number
  switches: Partial<Record<'On' | 'Off' | 'Open' | 'Close', ItemKey>>
}
export function socket(key: string): Socket | undefined {
  if (!Object.hasOwn(equipment.sockets, key)) return
  const spec = equipment.sockets[
    key as keyof typeof equipment.sockets
  ] as Socket
  // Two AA pairs. Store each cell independently so charges never average.
  return key.startsWith('34.')
    ? { ...spec, width: spec.width * items['33.1'].limit }
    : spec
}
export function isModule(key: string) {
  return equipment.programs.includes(key) || key === '10.3'
}
export function energy(t: { item: string; pocket?: Stack[] }): number {
  return (t.pocket ?? []).reduce(
    (n, c) =>
      n +
      (c.item === '10.3' ? c.count : socket(c.item)?.battery ? energy(c) : 0),
    0,
  )
}
export function powered(t: { item: string; pocket?: Stack[] }) {
  const rate = socket(t.item)?.hour ?? 0
  return rate > 0 && energy(t) >= Math.ceil(rate / 10)
}
export type HandItem = keyof typeof crafting.hand
export function handItem(key: string): key is HandItem {
  return Object.hasOwn(crafting.hand, key)
}
export function aging(key: string) {
  return Object.hasOwn(crafting.aging, key)
    ? crafting.aging[key as keyof typeof crafting.aging]
    : undefined
}
export function handEffect(
  member: { hands?: Stack[] } | undefined,
  stat: 'light' | 'vision' | 'visibility',
) {
  // Equipped optics share condition 34, lit torches share 110. Neither stacks.
  return Math.max(
    0,
    ...(member?.hands ?? []).map((t) =>
      handItem(t.item) ? crafting.hand[t.item][stat] : 0,
    ),
  )
}
export function durable(key: string) {
  return (
    !!aging(key) ||
    perishable(key) ||
    isGarment(key) ||
    (crafting.durables as string[]).includes(key) ||
    (isTool(key) && crafting.tools[key].use > 0)
  )
}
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
    .max(
      Math.max(
        pack.width * pack.height,
        ...Object.values(pockets).map((g) => g.width * g.height),
      ) - 1,
    ),
  item: z.custom<ItemKey>(
    (key) => typeof key === 'string' && Object.hasOwn(items, key),
  ),
  count: z.number().int().positive(),
  durability: durabilitySchema,
})

export type Stack = z.infer<typeof baseStack> & { pocket?: Stack[] }
export type Pocket = Stack[] | undefined
// Parse each level separately so cyclic or malformed payloads cannot recurse
// into the weight, layout or ground-key calculations.
const entrySchema = baseStack
  .extend({ pocket: z.unknown().optional() })
  .strict()
const contentsSchema = z.array(entrySchema).min(1)
export const pocketSchema = z
  .transform((value, ctx): Stack[] => {
    const result: Stack[] = []
    const pending = [{ raw: value, output: result }]
    const seen = new Set<unknown>()
    while (pending.length) {
      const { raw, output } = pending.pop()!
      const parsed = contentsSchema.safeParse(raw)
      if (!parsed.success || seen.has(raw)) {
        ctx.issues.push({
          code: 'custom',
          message: 'Invalid container contents',
          input: raw,
        })
        return z.NEVER
      }
      seen.add(raw)
      for (const { pocket, ...entry } of parsed.data) {
        const stack: Stack = entry
        if (pocket !== undefined) {
          stack.pocket = []
          pending.push({ raw: pocket, output: stack.pocket })
        }
        output.push(stack)
      }
    }
    return result
  })
  .optional()
export const stackSchema = baseStack.extend({ pocket: pocketSchema })
export function pocketOf(item: string) {
  return Object.hasOwn(pockets, item)
    ? pockets[item as keyof typeof pockets]
    : undefined
}
export type Shape = Pick<Stack, 'angle' | 'pocket' | 'durability'>
export function footprint({ item, pocket, angle }: Shape & { item: ItemKey }) {
  const size = (pocket && pocketOf(item)?.filled) || items[item].outer
  return angle === 90 || angle === 270
    ? { ...size, width: size.height, height: size.width }
    : size
}
// Ground piles sharing a definition and condition still differ by facing or pocket layout.
function contentsKey(stacks: Stack[]): string {
  return [...stacks]
    .sort((a, b) => a.at - b.at)
    .map(
      (t) =>
        [t.at, t.item, t.count, t.durability ?? 1, t.angle ?? 0].join(':') +
        (t.pocket ? '[' + contentsKey(t.pocket) + ']' : ''),
    )
    .join('|')
}
export function pocketKey(pocket?: Pocket, angle?: Angle) {
  return (angle ? angle + ';' : '') + (pocket ? contentsKey(pocket) : '')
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
  if (grid === pack && !pack.accepts.includes(items[item].outer.format))
    return false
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

export function expands(item: ItemKey) {
  const filled = pocketOf(item)?.filled
  const empty = items[item].outer
  return (
    !!filled && (filled.width > empty.width || filled.height > empty.height)
  )
}
export function accepts(owner: string, stack: Stack) {
  const grid = socket(owner) ?? pocketOf(owner)
  if (!grid?.accepts.includes(items[stack.item].outer.format)) return false
  // AcceptsItem allows a matching definition only for empty, flexible copies.
  return owner !== stack.item || (!stack.pocket && expands(stack.item))
}
export function validPocket(owner: string, pocket?: Pocket): boolean {
  const port = socket(owner)
  if (port && port.hour > 0 && !powered({ item: owner, pocket })) return false
  if (!pocket) return true
  const grid = port ?? pocketOf(owner)
  return (
    !!grid &&
    pocket.every(
      (s, i) =>
        accepts(owner, s) &&
        (!socket(s.item) || !s.pocket || s.count === 1) &&
        (!port ||
          (port.battery
            ? s.item === '10.3'
            : (socket(s.item)?.battery ||
                equipment.programs.includes(s.item)) &&
              s.count === 1)) &&
        (s.durability === undefined || durable(s.item)) &&
        s.count <= items[s.item].limit &&
        fits(pocket.slice(0, i), s.item, s.at, grid, s) &&
        validPocket(s.item, s.pocket),
    )
  )
}
