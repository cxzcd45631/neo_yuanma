import {
  durable,
  type Pocket,
  angleSchema,
  pocketSchema,
  pocketKey,
  validPocket,
} from './grid'
import { durabilitySchema, isGarment, wornSchema } from './clothing'
import { normalCore, thermal, weatherAt, weatherSchema } from './weather'
import { campsSchema, validCamps, visitCamp } from './camp'
import { restSchema, freshRest, sleeping } from './rest'
import { debtSchema, initDebt, updateMeters } from './metabolism'
import { surveySchema, validSurvey, observe, groundKey, put } from './scavenge'
import { stackSchema, validLayout } from './inventory'
import { movement } from './content.json'
import { z } from 'zod'
import { dist, goal, home, visible, start, tiles } from './world'

export const modes = ['auto', 'follow', 'gather', 'stay'] as const
export type Mode = (typeof modes)[number]
export const actors = ['player', 'ally'] as const
export type Actor = (typeof actors)[number]
export const who = { player: '你', ally: '小尾' }
export const other = { player: 'ally', ally: 'player' } as const
const count = z.number().int().nonnegative()
const gauge = count.max(100)
const cell = count.max(tiles.length - 1)
const shared = z.object({
  turn: count.min(1),
  player: cell,
  ally: cell,
  ap: z.number().min(0).max(movement.base).multipleOf(0.01),
  mode: z.enum(modes),
  target: cell.nullable().default(null),
  seen: z.array(cell),
  searched: z.array(cell),
  log: z.array(z.string()).max(30),
})
const oldBag = z.object({ food: count, water: count, parts: count })
const survivor = z
  .object({
    health: gauge,
    core: z.number().finite().optional(),
    debt: debtSchema.optional(),
    rest: restSchema.optional(),
    food: gauge,
    water: gauge,
    bag: oldBag.extend({ kit: count }),
    layout: z.array(stackSchema).optional(),
    worn: wornSchema.optional(),
  })
  .refine(validLayout)
const current = shared.extend({
  version: z.literal(2),
  survey: surveySchema.optional(),
  camps: campsSchema.optional(),
  weather: weatherSchema.optional(),
  ground: z
    .array(
      z.object({
        cell,
        item: groundKey,
        count: count.min(1),
        durability: durabilitySchema,
        pocket: pocketSchema,
        angle: angleSchema,
      }),
    )
    .default([]),
  support: z.boolean().default(false),
  team: z.object({ player: survivor, ally: survivor }),
  memories: z
    .array(z.object({ turn: count.min(1), message: z.string() }))
    .max(20),
})
const legacy = shared.extend({
  version: z.literal(1),
  ap: count.max(movement.base),
  health: gauge,
  bag: oldBag,
})
export type Game = z.infer<typeof current>
export const legacyKey = 'neo.radio.v1'
export const saveKey = 'neo.radio.v2'
function member(
  food: number,
  water: number,
  parts: number,
  kit: number,
  health = 100,
) {
  return { health, food: 60, water: 60, bag: { food, water, parts, kit } }
}
function upgrade({ health, bag, ...rest }: z.infer<typeof legacy>): Game {
  const food = Math.floor(bag.food / 2),
    water = Math.floor(bag.water / 2)
  return {
    ...rest,
    version: 2,
    ground: [],
    support: false,
    memories: [],
    team: {
      player: member(bag.food - food, bag.water - water, bag.parts, 0, health),
      ally: member(food, water, 0, 0, health),
    },
  }
}
export const saveSchema = z
  .union([current, legacy.transform(upgrade)])
  .refine(
    (s) =>
      (s.survey
        ? !!s.team.player.debt === !!s.team.ally.debt &&
          !!s.team.player.rest === !!s.team.ally.rest &&
          !s.team.player.rest?.returning &&
          (!sleeping(s.team.player.rest) || s.ap === 0)
        : actors.every(
            (a) =>
              !s.team[a].debt &&
              !s.team[a].rest &&
              !s.team[a].worn &&
              Number.isInteger(s.ap) &&
              !s.team[a].layout?.some((t) => t.pocket || t.item === 'boiled'),
          )) &&
      (!s.weather || !!s.survey) &&
      actors.every((a) => {
        const { core, health, rest } = s.team[a]
        if ((rest?.hours ?? 0) > s.turn) return false
        return core === undefined
          ? !s.weather
          : !!s.weather && (!thermal(core).fatal || health === 0)
      }) &&
      validSurvey(s) &&
      validCamps(s) &&
      actors.every((a) => tiles[s[a]]?.passable && s.seen.includes(s[a])) &&
      s.ground.every(
        (g) =>
          (g.durability === undefined || (!!s.survey && durable(g.item))) &&
          (!g.pocket || (!!s.survey && validPocket(g.item, g.pocket))) &&
          s.seen.includes(g.cell) &&
          tiles[g.cell]?.passable &&
          (s.survey ||
            !['bottle1', 'bottle2', 'boiled', 'boiled1', 'boiled2'].includes(
              g.item,
            )),
      ) &&
      new Set(
        s.ground.map(
          (g) =>
            g.cell +
            ':' +
            g.item +
            ':' +
            (g.durability ?? 1) +
            ':' +
            pocketKey(g.pocket, g.angle),
        ),
      ).size === s.ground.length &&
      s.searched.every((id) => s.seen.includes(id)) &&
      (s.target === null ||
        (s.seen.includes(s.target) && tiles[s.target]?.passable)),
  )
  .transform((s) => {
    if (s.survey) {
      // Older surveys stored clothing among non-portable finds. Transfer it
      // once without rolling new loot or changing the survey cursor.
      for (const [cell, area] of Object.entries(s.survey.cells)) {
        for (const [key, count] of Object.entries(area.loose)) {
          if (!isGarment(key)) continue
          put(s, Number(cell), key, count)
          delete area.loose[key]
        }
      }
      s.weather ??= weatherAt(s.turn, s.survey.seed)
      for (const a of actors) {
        const m = s.team[a]
        visitCamp(s, s[a])
        m.core ??= normalCore
        m.rest ??= freshRest()
        if (m.debt) updateMeters(m)
        else initDebt(m)
      }
    }
    return s
  })
export function teamSight(
  s: Pick<Game, 'player' | 'ally' | 'turn'> & { team?: Game['team'] },
) {
  return new Set(
    actors.flatMap((a) =>
      sleeping(s.team?.[a].rest) ? [] : visible(s[a], s.turn),
    ),
  )
}
export function refreshExploration(s: Game) {
  for (const a of actors) visitCamp(s, s[a])
  const sight = teamSight(s)
  s.seen = [...new Set([...s.seen, ...sight])]
  observe(s, sight)
}
export function initial(): Game {
  return {
    version: 2,
    ground: [],
    support: false,
    turn: 1,
    player: home,
    ally: start,
    ap: movement.base,
    mode: 'auto',
    target: null,
    team: { player: member(1, 2, 0, 1), ally: member(1, 1, 0, 1) },
    memories: [],
    seen: [...teamSight({ player: home, ally: start, turn: 1 })],
    searched: [],
    log: ['小尾加入了队伍。', '在冷冻机构发现损坏的电台。'],
  }
}
function storedParts(pocket: Pocket): number {
  return (pocket ?? []).reduce(
    (sum, t) =>
      sum + (t.item === 'parts' ? t.count : 0) + storedParts(t.pocket),
    0,
  )
}
export function parts(s: Game) {
  return actors.reduce((sum, a) => {
    const m = s.team[a]
    let n = sum + m.bag.parts
    for (const piece of [...(m.worn ?? []), ...(m.layout ?? [])])
      n += storedParts(piece.pocket)
    return n
  }, 0)
}
export function together(s: Game) {
  return dist(s.player, s.ally) <= 1
}
export function status(s: Game) {
  if (actors.some((a) => s.team[a].health === 0)) return 'lost'
  if (parts(s) >= goal && s.player === home && together(s)) return 'won'
  return 'active'
}
export function record(s: Game, text: string) {
  s.log.unshift(text)
  s.log.length = Math.min(s.log.length, 30)
}
export function remember(s: Game, message: string) {
  record(s, message)
  s.memories.unshift({ turn: s.turn, message })
  s.memories.length = Math.min(s.memories.length, 20)
}

export function expedition(seed: number): Game {
  const s = initial()
  s.weather = weatherAt(s.turn, seed)
  s.survey = { seed: seed >>> 0, nextId: 1, cells: {} }
  for (const a of actors) {
    const m = s.team[a]
    visitCamp(s, s[a])
    m.core = normalCore
    m.rest = freshRest()
    m.food = m.water = 100
    initDebt(m)
  }
  observe(s, s.seen)
  return s
}
