import { z } from 'zod'
import { wildlife } from './content.json'
import type { Game } from './state'
import { allTiles, neighbors, michiganOffset, dist, indexAt } from './world'
import { random } from './random'
import { items, type ItemKey } from './grid'

export const species: Record<
  number,
  (typeof wildlife.types)[keyof typeof wildlife.types]
> = wildlife.types
const blocked = new Set(wildlife.blocked.map((i) => i + michiganOffset))
const safe = indexAt('michigan', 57, 194)!
blocked.add(safe)
export function wildCell(id: number) {
  const t = allTiles[id]
  return t?.region === 'michigan' && t.passable && !blocked.has(id)
}
const positive = z.number().int().positive()
const individual = z.object({
  id: positive,
  kind: positive.refine((n) => !!species[n]),
  cell: positive.refine(wildCell),
  born: positive,
  trauma: z.number().min(0).optional(),
  greeted: z.literal(true).optional(),
  cargo: z
    .array(
      z.custom<ItemKey>(
        (key) => typeof key === 'string' && Object.hasOwn(items, key),
      ),
    )
    .max(20)
    .optional(),
  goal: positive.refine(wildCell).optional(),
  fatigue: z.number().nonnegative().optional(),
  hunger: z.number().int().nonnegative().optional(),
  nap: positive.max(7).optional(),
  activity: z
    .enum(['游荡', '觅食', '追踪', '休息', '躲避', '搜索', '警戒'])
    .optional(),
})
export type Individual = z.infer<typeof individual>
export const populationSchema = z
  .object({
    seed: z.number().int().min(0).max(0xffffffff),
    next: positive,
    rounds: z.number().int().nonnegative().optional(),
    dead: z
      .array(
        z.object({
          id: positive,
          cell: positive.refine(wildCell),
          kind: positive.refine((n) => !!species[n]),
          turn: positive,
        }),
      )
      .optional(),
    relations: z
      .record(
        z.string().refine((k) => Object.hasOwn(wildlife.factions, k)),
        z.number().int(),
      )
      .optional(),
    list: z.array(individual).max(66),
  })
  .refine(
    ({ list, next }) =>
      new Set(list.map((c) => c.id)).size === list.length &&
      list.every((c) => c.id < next),
  )
export type Population = z.infer<typeof populationSchema>
export function populate(s: Game) {
  if (s.mapSeed !== undefined)
    s.population ??= { seed: (s.mapSeed ^ 0x98badcfe) >>> 0, next: 1, list: [] }
}
const sources = wildlife.sources.map((r) => ({
  ...r,
  home: indexAt('michigan', r.nX, r.nY)!,
}))
// DataHandler.GetRandomCreature. At a source centre only colocated sources compete.
export function sourceAt(id: number, roll: number) {
  const near = sources.filter((t) => t.home === id)
  const pool = (near.length ? near : sources)
    .map((t) => ({ t, w: t.fWeight / Math.max(1, dist(t.home, id) ** 2) }))
    .sort((a, b) => b.w - a.w)
  let left = roll * pool.reduce((sum, x) => sum + x.w, 0)
  for (const { t, w } of pool) if ((left -= w) < 0) return t
  return pool.at(-1)!.t
}
export function populationHour(s: Game, sight: Set<number>) {
  const p = s.population
  if (!p) return
  if (p.dead) p.dead = p.dead.filter((d) => (s.turn - d.turn) * 0.085 < 1)
  p.list = p.list.filter(
    (c) =>
      !species[c.kind].timed ||
      s.turn - c.born < wildlife.duration ||
      sight.has(c.cell) ||
      c.cell === s.player ||
      c.cell === s.ally,
  )
  if ((s.turn - 1) % 3 || p.list.length >= 66) return
  const edge = [...new Set([...sight].flatMap((i) => neighbors[i]))].filter(
    (i) =>
      wildCell(i) &&
      !sight.has(i) &&
      dist(i, safe) > 1 &&
      i !== s.player &&
      i !== s.ally,
  )
  if (!edge.length) return
  const cell = edge[Math.floor(random(p) * edge.length)]
  const src = sourceAt(cell, random(p)),
    kind = src.nCreatureID
  const local = p.list.filter(
    (c) =>
      species[c.kind].faction === species[kind].faction &&
      dist(c.cell, cell) <= 3,
  ).length
  // DM.CreateTension uses nMin + random * (nMax - nMax).
  const n = Math.min(src.nMin, 6 - local, 66 - p.list.length)
  for (let i = 0; i < n; i++)
    p.list.push({ id: p.next++, kind, cell, born: s.turn })
}

export const factions: Record<
  number,
  { name: string; standing: Record<number, number> }
> = wildlife.factions
export function standing(p: Population, kind: number, other = 0) {
  const f = species[kind].faction
  return (
    (factions[f].standing[other] ?? -100) +
    (other === 0 ? (p.relations?.[f] ?? 0) : 0)
  )
}
export function reputation(p: Population, f: number, change: number) {
  const rel = (p.relations ??= {})
  rel[f] = (rel[f] ?? 0) + change
}
export function greet(s: Game, id: number) {
  const p = s.population,
    c = p?.list.find((c) => c.id === id)
  if (
    !p ||
    !c ||
    !species[c.kind].human ||
    c.nap ||
    c.greeted ||
    c.cell !== s.player ||
    standing(p, c.kind) < 0
  )
    return
  c.greeted = true
  const f = species[c.kind].faction
  reputation(p, f, 1)
  return (
    '你和' + species[c.kind].name + '交谈。' + factions[f].name + '声望 +1。'
  )
}
