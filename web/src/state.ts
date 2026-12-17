import { storySchema, restaurantScene } from './storyData'
import { validPending } from './storyQueue'
import { purseSchema } from './market'
import { battleSchema, validBattle } from './battleState'
import { populate, populationSchema } from './population'
import {
  has,
  skillList,
  legacySkills,
  modifier,
  type Skill,
  discoveries,
  investigations,
} from './skills'
import { fatalInjury, injury, woundsSchema } from './body'
import {
  items,
  handItem,
  isVehicle,
  isModule,
  handEffect,
  durable,
  type Pocket,
  angleSchema,
  pocketSchema,
  pocketKey,
  validPocket,
} from './grid'
import { durabilitySchema, isGarment, wornSchema, clothingStats } from './clothing'
import { normalCore, thermal, weatherAt, weatherSchema } from './weather'
import { campsSchema, validCamps, visitCamp } from './camp'
import { restSchema, freshRest, sleeping } from './rest'
import { debtSchema, initDebt, updateMeters } from './metabolism'
import { surveySchema, validSurvey, observe, groundKey, put } from './scavenge'
import { stackSchema, validLayout } from './inventory'
import { crafting, movement } from './content.json'
import { illnessSchema, resistance } from './illness'
import { bloodState } from './blood'
import { z } from 'zod'
import {
  gate,
  baseFor,
  cryoHome,
  michiganHome,
  indexAt,
  type Region,
  dist,
  goal,
  home,
  visible,
  start,
  allTiles,
} from './world'

export const modes = ['auto', 'follow', 'gather', 'stay'] as const
export type Mode = (typeof modes)[number]
export const actors = ['player', 'ally'] as const
export type Actor = (typeof actors)[number]
export const who = { player: '你', ally: '小尾' }
export const other = { player: 'ally', ally: 'player' } as const
const count = z.number().int().nonnegative()
const gauge = count.max(100)
const cell = count.max(allTiles.length - 1)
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
    illness: illnessSchema.optional(),
    skills: skillList.optional(),
    build: z.enum(['strong', 'frail']).optional(),
    wounds: woundsSchema.optional(),
    cut: z
      .object({
        severity: z.number().min(0.01).max(1),
        bleed: z.number().min(0).max(1),
        dressed: z.boolean(),
      })
      .optional(),
    blood: z.number().min(0).max(1).optional(),
    health: gauge,
    core: z.number().finite().optional(),
    debt: debtSchema.optional(),
    rest: restSchema.optional(),
    food: gauge,
    water: gauge,
    bag: oldBag.extend({ kit: count }),
    layout: z.array(stackSchema).optional(),
    worn: wornSchema.optional(),
    vehicle: stackSchema
      .refine(
        (t) =>
          t.at === 207 &&
          t.count === 1 &&
          isVehicle(t.item) &&
          (t.durability ?? 1) > 0 &&
          validPocket(t.item, t.pocket),
      )
      .optional(),
    hands: z
      .array(stackSchema)
      .min(1)
      .max(2)
      .refine(
        (ts) =>
          new Set(ts.map((t) => t.at)).size === ts.length &&
          ts.every(
            (t) =>
              (t.at === 20 || t.at === 21) &&
              handItem(t.item) &&
              t.count === 1 &&
              (t.durability ?? 1) > 0 &&
              validPocket(t.item, t.pocket),
          ),
      )
      .optional(),
  })
  .refine(validLayout)
  .refine((m) => !(m.cut && m.wounds), 'Conflicting injury records')
  .refine((m) => !(m.build && m.skills), 'Conflicting skill records')
  .transform(({ cut, build, ...m }) => {
    if (build) m.skills = [legacySkills[build]]
    if (cut)
      m.wounds = [
        {
          ...injury(102),
          cut: cut.severity,
          bleed: cut.bleed,
          dressed: cut.dressed,
        },
      ]
    return m
  })
const current = shared.extend({
  battle: battleSchema.optional(),
  purse: purseSchema.optional(),
  story: storySchema.optional(),
  inside: z.literal(true).optional(),
  population: populationSchema.optional(),
  learned: z
    .array(
      z
        .number()
        .int()
        .refine(
          (id) =>
            Object.hasOwn(crafting.plans, id) ||
            Object.hasOwn(crafting.genericPlans, id),
        ),
    )
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
  version: z.literal(2),
  region: z.enum(['demo', 'cryo', 'michigan']).optional(),
  mapSeed: count.max(0xffffffff).optional(),
  running: z.literal(true).optional(),
  hidden: z.literal(true).optional(),
  reserve: z.number().min(0).max(3).optional(),
  trails: z
    .record(
      z.string().regex(/^(0|[1-9]\d*)$/),
      z.object({
        actor: z.enum(actors),
        strength: z.number().positive().finite(),
      }),
    )
    .optional(),
  discoveries: z
    .array(z.enum(discoveries))
    .min(1)
    .refine((list) => new Set(list).size === list.length)
    .optional(),
  returnVisit: z.enum(['away', 'pending', 'lab', 'left']).optional(),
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
function validVisit(s: Game) {
  if (
    s.discoveries?.some((d) => {
      const skill = investigations[d].skill
      if (!s.survey) return true
      if (d === 'medicine' || d === 'eagle')
        return !actors.some((a) => has(s.team[a], skill!))
      return (
        !s.returnVisit ||
        s.returnVisit === 'away' ||
        (!!skill && !has(s.team.player, skill))
      )
    })
  )
    return false
  if (s.region !== 'cryo' && s.region !== 'michigan') return !s.returnVisit
  const base = s.region === 'cryo' ? cryoHome : michiganHome
  if (
    Object.entries(s.camps?.cells ?? {}).some(
      ([id, cell]) =>
        Number(id) !== base && cell.sites.some((site) => site.type === '8'),
    )
  )
    return false
  if (!s.survey || !s.camps?.cells[base] || !s.seen.includes(base)) return false
  const labs = s.camps.cells[base].sites.filter((t) => t.type === '8').length
  if (labs !== Number(s.returnVisit === 'lab')) return false
  if (s.returnVisit === 'pending')
    return (
      s.player === base &&
      s.camps.cells[base].sites.length < allTiles[base].campLimit &&
      !sleeping(s.team.player.rest)
    )
  return !!s.returnVisit || s.player === base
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
              !s.team[a].illness &&
              !s.team[a].skills &&
              !s.team[a].wounds &&
              s.team[a].blood === undefined &&
              !s.team[a].debt &&
              !s.team[a].rest &&
              !s.team[a].hands &&
              !s.team[a].vehicle &&
              !s.team[a].worn &&
              Number.isInteger(s.ap) &&
              !s.team[a].layout?.some(
                (t) => t.pocket || t.item === 'boiled' || t.item === 'dirty',
              ),
          )) &&
      (!s.population ||
        (s.region === 'michigan' &&
          s.population.list.every((c) => c.born <= s.turn))) &&
      (!s.learned || !!s.survey) &&
      (s.region === 'michigan') === (s.mapSeed !== undefined) &&
      (!!s.survey ||
        (!s.trails && !s.hidden && !s.running && s.reserve === undefined)) &&
      (!s.running || (s.reserve !== 0 && !s.team.player.vehicle)) &&
      (s.reserve ?? 0) <= 1 + modifier(s.team.player, 'reserve') &&
      Object.keys(s.trails ?? {}).every(
        (k) => s.seen.includes(+k) && allTiles[+k]?.passable,
      ) &&
      (!s.weather || !!s.survey) &&
      actors.every((a) => {
        const { core, health, rest } = s.team[a]
        if (resistance(s.team[a].illness)?.fatal && health !== 0) return false
        if (fatalInjury(s.team[a].wounds) && health !== 0) return false
        if (bloodState(s.team[a].blood)?.fatal && health !== 0) return false
        if ((rest?.hours ?? 0) > s.turn) return false
        return core === undefined
          ? !s.weather
          : !!s.weather && (!thermal(core).fatal || health === 0)
      }) &&
      s.seen.every((id) => allTiles[id]?.region === (s.region ?? 'demo')) &&
      (!s.population?.dead ||
        s.population.dead.every(
          (d, i, list) =>
            d.turn <= s.turn &&
            d.id < s.population!.next &&
            s.seen.includes(d.cell) &&
            !s.population!.list.some((c) => c.id === d.id) &&
            list.findIndex((o) => o.id === d.id) === i,
        )) &&
      (!s.story ||
        (s.region === 'michigan' &&
          (!s.story.fatalScene || s.team.player.health === 0) &&
          !!s.population &&
          (!s.story.node ||
            ((!s.inside || restaurantScene(s.story.node)) &&
              !s.battle &&
              s.returnVisit !== 'pending' &&
              !sleeping(s.team.player.rest))))) &&
      (!s.purse || s.region === 'michigan') &&
      (!s.inside ||
        (s.player === gate &&
          !!s.purse?.band &&
          !s.battle &&
          !sleeping(s.team.player.rest))) &&
      validVisit(s) &&
      validBattle(s) &&
      validSurvey(s) &&
      validCamps(s) &&
      validPending(s) &&
      actors.every((a) => allTiles[s[a]]?.passable && s.seen.includes(s[a])) &&
      s.ground.every(
        (g) =>
          (g.durability === undefined || (!!s.survey && durable(g.item))) &&
          (!!s.survey || !g.pocket) &&
          validPocket(g.item, g.pocket) &&
          s.seen.includes(g.cell) &&
          allTiles[g.cell]?.passable &&
          (s.survey ||
            ![
              'bottle1',
              'bottle2',
              'boiled',
              'boiled1',
              'boiled2',
              'dirty',
              'dirty1',
              'dirty2',
            ].includes(g.item)),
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
        (s.seen.includes(s.target) && allTiles[s.target]?.passable)),
  )
  .transform((s) => {
    if (s.survey) {
      populate(s)
      // Older surveys kept clothing and hand gear in loose finds. Transfer them
      // once without rolling new loot or changing the survey cursor.
      for (const [cell, area] of Object.entries(s.survey.cells)) {
        for (const [key, count] of Object.entries(area.loose)) {
          if (
            !Object.hasOwn(items, key) ||
            (!isGarment(key) &&
              !handItem(key) &&
              !isVehicle(key) &&
              !isModule(key))
          )
            continue
          put(s, Number(cell), key as keyof typeof items, count)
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
  s: Pick<Game, 'player' | 'ally' | 'turn' | 'mapSeed'> & {
    team?: Game['team']
  },
) {
  return new Set(
    actors.flatMap((a) =>
      sleeping(s.team?.[a].rest)
        ? []
        : visible(
            s[a],
            s.turn,
            modifier(s.team?.[a], 'vision') +
              handEffect(s.team?.[a], 'vision') +
              clothingStats(s.team?.[a].worn).vision,
            s.mapSeed,
          ),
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
    for (const piece of [
      ...(m.worn ?? []),
      ...(m.layout ?? []),
      ...(m.hands ?? []),
      ...(m.vehicle ? [m.vehicle] : []),
    ])
      n += storedParts(piece.pocket)
    return n
  }, 0)
}
export function together(s: Game) {
  return dist(s.player, s.ally) <= 1
}
export function status(s: Game) {
  if (actors.some((a) => s.team[a].health === 0)) return 'lost'
  if (s.story) return s.story.ending ? 'won' : 'active'
  if (parts(s) >= goal && s.player === baseFor(s.player) && together(s))
    return 'won'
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

export type Builds = Partial<Record<Actor, Skill[] | keyof typeof legacySkills>>
export function expedition(
  seed: number,
  region: Region = 'demo',
  builds: Builds = {},
): Game {
  const s = initial()
  s.region = region
  if (region !== 'demo') {
    if (region === 'michigan') s.mapSeed = seed >>> 0
    s.player = region === 'michigan' ? michiganHome : cryoHome
    s.ally =
      region === 'michigan'
        ? indexAt(
            'michigan',
            allTiles[michiganHome].col,
            allTiles[michiganHome].row - 1,
          )!
        : cryoHome + 1
    s.log.unshift('密歇根 · 冷冻机构。离开后再回来，可以调查走廊。')
  }
  for (const a of actors) {
    const choice = builds[a]
    if (choice) {
      const selected = skillList.parse(
        Array.isArray(choice) ? choice : [legacySkills[choice]],
      )
      if (selected.length) s.team[a].skills = selected
    }
  }
  s.seen = [...teamSight(s)]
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
  populate(s)
  observe(s, s.seen)
  return s
}
