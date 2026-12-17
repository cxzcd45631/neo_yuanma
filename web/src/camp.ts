import { stride } from './fieldwork'
import { modifier } from './skills'
import { bodyStats } from './body'
import {
  handEffect,
  traction,
  durable,
  stackSchema,
  isWater,
  validPocket,
  turn,
  type ItemKey,
  angleFields,
  angleSchema,
  type Angle,
} from './grid'
import { clothingStats, conditionFields, durabilitySchema } from './clothing'
import { illnessSleep } from './illness'
import { random } from './random'
import { thermal } from './weather'
import { z } from 'zod'
import { crafting, campTypes, campGear, sleepRules } from './content.json'
import {
  takeOne,
  removeBottle,
  receiveBottle,
  itemName,
  layout,
  receive,
  slot,
  fits,
  items,
  type Stack,
} from './inventory'
import { generate, put, bottleKey } from './scavenge'
import type { Game, Actor } from './state'
import { allTiles, terrainAt } from './world'
import { sleeping, restLevel } from './rest'

type Gear = keyof typeof campGear
export function isGear(key: string): key is Gear {
  return Object.hasOwn(campGear, key)
}
const index = z.number().int().nonnegative()
const scale = z.number().min(0.5).max(1)
const siteSchema = z.object({
  type: z.custom<keyof typeof campTypes>(
    (v) => typeof v === 'string' && Object.hasOwn(campTypes, v),
  ),
  factors: z.tuple([scale, scale, scale, scale, scale]),
  stash: z
    .array(stackSchema.extend({ at: index }))
    .min(1)
    .optional(),
  gear: z
    .array(
      z.object({
        item: z.custom<Gear>((v) => typeof v === 'string' && isGear(v)),
        at: index,
        angle: angleSchema,
        durability: durabilitySchema,
      }),
    )
    .max(Math.max(...Object.values(campTypes).map((t) => t.width * t.height))),
})
export type Camp = z.infer<typeof siteSchema>
const localSchema = z.object({
  fire: z
    .object({
      item: z.enum(['97.0', '97.1']),
      life: z.number().positive().max(1),
    })
    .optional(),
  sites: z.array(siteSchema).min(1).max(5),
  player: index,
  ally: index,
  marked: z.literal(true).optional(),
})
export const campsSchema = z.object({
  seed: index.max(0xffffffff),
  cells: z.record(z.string().regex(/^(0|[1-9]\d*)$/), localSchema),
})
export function validCamps(s: Game) {
  if (!s.camps) return true
  if (!s.survey) return false
  const seen = new Set(s.seen)
  return Object.entries(s.camps.cells).every(([key, local]) => {
    const id = Number(key),
      tile = terrainAt(id, s.mapSeed)
    if (
      !tile?.passable ||
      !seen.has(id) ||
      local.sites.length > (tile.campLimit || 5) ||
      !local.sites[local.player] ||
      !local.sites[local.ally]
    )
      return false
    return local.sites.every((site) => {
      const grid = campTypes[site.type],
        placed: Stack[] = []
      for (const gear of site.gear) {
        if (
          (gear.durability !== undefined &&
            (!durable(gear.item) || !gear.durability)) ||
          !fits(placed, gear.item, gear.at, grid, gear)
        )
          return false
        placed.push({ ...gear, count: 1 })
      }
      for (const t of site.stash ?? []) {
        if (
          !storable(t) ||
          t.count > (isWater(t.item) ? 2 : 1) ||
          !validPocket(t.item, t.pocket) ||
          (t.durability !== undefined && !durable(t.item)) ||
          !fits(placed, t.item, t.at, grid, t)
        )
          return false
        placed.push(t)
      }
      return true
    })
  })
}
function makeCamp(type: Camp['type'], roll: () => number): Camp {
  const factor = () => 0.5 * (1 + roll())
  return {
    type,
    factors: [factor(), factor(), factor(), factor(), factor()],
    gear: [],
  }
}
// Treasure 157 grants camp 12.8. The existing shelter and its contents
// remain intact and both actors can independently choose the new site.
export function discoverLab(s: Game) {
  const camps = s.camps,
    local = camps?.cells[s.player]
  if (
    !camps ||
    !local ||
    local.sites.length >= allTiles[s.player].campLimit ||
    local.sites.some((site) => site.type === '8')
  )
    return false
  local.sites.push(makeCamp('8', () => random(camps)))
  local.marked = true
  return true
}
// FlxHexTile.GetCampObject and ItemCamp.Randomize. Store the actual rolls
// once per tile, independent of loot rolls and UI reads.
export function visitCamp(s: Game, id: number) {
  if (!s.survey) return
  const camps = (s.camps ??= {
    seed: (s.survey.seed ^ 0x9e3779b9) >>> 0,
    cells: {},
  })
  if (camps.cells[id]) return
  const roll = () => random(camps)
  const finds = generate(terrainAt(id, s.mapSeed).campTable, roll)
  const sites: Camp[] = []
  if (!Object.keys(finds).length) Object.assign(finds, generate(517, roll))

  for (const [ref, n] of Object.entries(finds)) {
    const type = ref.slice(3) as Camp['type']
    for (let i = 0; i < n; i++) sites.push(makeCamp(type, roll))
  }
  for (let i = sites.length - 1; i > 0; i--) {
    const j = Math.floor(roll() * (i + 1))
    ;[sites[i], sites[j]] = [sites[j], sites[i]]
  }
  camps.cells[id] = { sites, player: sites.length - 1, ally: sites.length - 1 }
}
export function currentCamp(s: Game, a: Actor) {
  const local = s.camps?.cells[s[a]]
  return local?.sites[local[a]]
}
// One ground fire per hex. Both occupants benefit before its single hourly
// tick, even in separate camps. Unoccupied hexes also age while away.
export function fireAt(s: Game, cell: number) {
  return s.camps?.cells[cell]?.fire
}
export function fireLabel(s: Game, cell: number) {
  const fire = fireAt(s, cell)
  if (!fire) return '无营火'
  const def = crafting.fires[fire.item]
  return (
    def.name +
    ' · 剩余 ' +
    Math.ceil(fire.life / def.hour) +
    (fire.item === '97.0' ? ' 回合后减弱' : ' 回合后熄灭') +
    ' · 安全温度下限变化 ' +
    def.min +
    ' °F'
  )
}
export function advanceFires(s: Game) {
  if (!s.camps) return
  for (const [id, local] of Object.entries(s.camps.cells)) {
    const fire = local.fire
    if (!fire) continue
    const def = crafting.fires[fire.item]
    fire.life = Math.round((fire.life - def.hour) * 1e6) / 1e6
    if (fire.life > 0) continue
    delete local.fire
    for (const part of def.remains) {
      if (part.ref === '97.1') local.fire = { item: part.ref, life: 1 }
      if (part.ref === '87.0') put(s, Number(id), part.ref, part.count)
    }
    if (Number(id) === s.player || Number(id) === s.ally) {
      s.log.unshift(
        terrainAt(Number(id), s.mapSeed).name +
          '的营火' +
          (local.fire ? '减弱了。' : '熄灭了。'),
      )
      s.log.length = Math.min(30, s.log.length)
    }
  }
}
export function campStats(s: Game, a: Actor, site = currentCamp(s, a)) {
  const rest = restLevel(s.team[a].rest)
  const body = bodyStats(s.team[a])
  const baseQuality =
    modifier(s.team[a], 'quality') +
    illnessSleep(s.team[a].illness) +
    rest.quality +
    thermal(s.team[a].core).quality +
    body.level.quality
  let { min, max, insulation } = clothingStats(s.team[a].worn)
  min += body.min
  max += body.max
  if (!site)
    return {
      rewarm: body.rewarm,
      quality: Math.max(0, baseQuality),
      wet: 0,
      min,
      max,
      insulation,
      alert: 0,
      concealment: 0,
      shelter: 0,
      heal: 0,
      bonus: 0,
    }
  const fire = fireAt(s, s[a])
  const heat = fire && crafting.fires[fire.item]
  min += heat?.min ?? 0
  max += heat?.max ?? 0
  const def = campTypes[site.type]
  const [awareness, visibility, wet, recovery, sleep] = site.factors
  let alert = def.alert * awareness,
    heal = def.heal * recovery,
    exposure = def.wet * wet,
    seen =
      def.visibility * visibility +
      stride(s, a).visibility +
      traction(s.team[a]).visibility +
      handEffect(s.team[a], 'visibility'),
    bonus = 0
  // Ground slot 200 and active camp 208 affect the owner. Condition 107
  // is non-stackable even with two different sleeping bag definitions.
  const used = new Set<number>()
  function add(item: Gear, count: number) {
    const effect = campGear[item]
    if (!effect.stackable) {
      if (used.has(effect.id)) return
      used.add(effect.id)
      count = 1
    }
    min += effect.min * count
    max += effect.max * count
    insulation += effect.insulation * count
    exposure += effect.wet * count
    seen += effect.visibility * count
    bonus += effect.quality * count
    alert += effect.alert * count
    heal += effect.heal * count
  }
  for (const g of site.gear) add(g.item, 1)
  for (const g of s.ground)
    if (g.cell === s[a] && isGear(g.item) && campGear[g.item].ground)
      add(g.item, g.count)
  return {
    rewarm: body.rewarm,
    quality: Math.max(0, baseQuality + def.quality * sleep + bonus),
    min,
    max,
    insulation,
    wet: exposure,
    bonus,
    alert,
    heal,
    concealment: -seen - (heat?.visibility ?? 0),
    shelter: -exposure / 15,
  }
}
export type CampAction = {
  type: 'camp'
  actor: Actor
  cell: number
  index: number
} & (
  | { op: 'select' }
  | { op: 'mark' }
  | { op: 'store'; at: number; item: ItemKey }
  | { op: 'retrieve'; at: number; item: ItemKey; to: 'pack' | 'ground' }
  | {
      op: 'deploy'
      item: Gear
      from: 'ground' | 'pack'
      durability?: number
      angle?: Angle
      at?: number
    }
  | { op: 'remove'; item: Gear; at: number; to: 'ground' | 'pack' }
)
function occupied(site: Camp): Stack[] {
  return [...site.gear.map((g) => ({ ...g, count: 1 })), ...(site.stash ?? [])]
}
function storable(t: Stack) {
  return (
    !isGear(t.item) &&
    crafting.campFormats.includes(items[t.item].outer.format) &&
    !handEffect({ hands: [t] }, 'light')
  )
}
export function stashSlot(site: Camp, t: Stack) {
  return storable(t)
    ? slot(occupied(site), t.item, campTypes[site.type], t)
    : -1
}
export function campSlot(site: Camp, item: Gear, angle?: Angle) {
  return slot(occupied(site), item, campTypes[site.type], { angle })
}
export function gearPlacement(site: Camp, item: Gear, angle?: Angle) {
  const at = campSlot(site, item, angle)
  if (at >= 0 || item !== '15.0') return { at, angle }
  const sideways = turn(angle)
  return { at: campSlot(site, item, sideways), angle: sideways }
}
function unmarkEmpty(local: z.infer<typeof localSchema>) {
  if (!local.sites.some((c) => c.gear.length || c.stash?.length))
    delete local.marked
}
// Adapt AICreature's sleep-awareness check to a teammate opening the same
// shelter's stores. Never wake an unconscious companion or reroll on preview.
function storageNoise(s: Game, actor: Actor, site: Camp) {
  const m = s.team.ally,
    rest = m.rest
  if (
    actor !== 'player' ||
    s.player !== s.ally ||
    site !== currentCamp(s, 'ally') ||
    !rest ||
    !sleeping(rest) ||
    rest.debt >= sleepRules.blackout ||
    bodyStats(m).shock
  )
    return ''
  const chance = Math.min(1, Math.max(0, 0.1 + campStats(s, 'ally').alert))
  if (random(s.camps!) >= chance) return ''
  rest.hours = null
  return '，取物声惊醒了小尾'
}
export function manageCamp(s: Game, action: CampAction) {
  const { actor, cell, index } = action
  const local = s.camps?.cells[cell],
    member = s.team[actor]
  if (
    !local ||
    s[actor] !== cell ||
    sleeping(member.rest) ||
    !Number.isInteger(index)
  )
    return false
  const site = local.sites[index]
  if (!site) return false
  if (action.op === 'select') {
    if (local[actor] === index) return false
    local[actor] = index
    local.marked = true
    return '选用了' + campTypes[site.type].name
  }
  if (index !== local[actor]) return false
  if (action.op === 'mark') {
    if (local.marked) {
      delete local.marked
      return '取消了营地标记'
    }
    local.marked = true
    return '在地图标记了营地'
  }
  const { item } = action
  if (action.op === 'store') {
    const source = layout(member)?.find(
      (t) => t.at === action.at && t.item === item,
    )
    if (!source) return false
    const at = stashSlot(site, source)
    if (at < 0) return false
    const stored = { ...source, at, count: isWater(item) ? source.count : 1 }
    if (
      !(isWater(item)
        ? removeBottle(member, source.at)
        : takeOne(member, item, source.at))
    )
      return false
    ;(site.stash ??= []).push(stored)
    local.marked = true
    return '寄存了' + itemName(item)
  }
  if (action.op === 'retrieve') {
    const stash = site.stash
    const entry = stash?.find((t) => t.at === action.at && t.item === item)
    if (!stash || !entry) return false
    if (action.to === 'ground') {
      put(
        s,
        cell,
        isWater(item) ? bottleKey(item, entry.count) : item,
        1,
        entry.durability,
        entry.pocket,
        entry.angle,
      )
    } else if (isWater(item)) {
      if (
        (entry.count !== 1 && entry.count !== 2) ||
        !receiveBottle(member, entry.count, entry.angle, item)
      )
        return false
    } else if (!receive(member, item, entry.durability, entry)) return false
    stash.splice(stash.indexOf(entry), 1)
    if (!stash.length) delete site.stash
    unmarkEmpty(local)
    return '取回了' + itemName(item) + storageNoise(s, actor, site)
  }
  if (!isGear(item)) return false
  if (action.op === 'deploy') {
    const source =
      action.from === 'pack'
        ? layout(member)?.find(
            (t) =>
              t.item === item &&
              (action.at === undefined || action.at === t.at),
          )
        : undefined
    const pile =
      action.from === 'ground'
        ? s.ground.find(
            (g) =>
              g.cell === cell &&
              g.item === item &&
              (action.durability === undefined ||
                (g.durability ?? 1) === action.durability) &&
              (action.angle === undefined || (g.angle ?? 0) === action.angle),
          )
        : undefined
    const durability = source?.durability ?? pile?.durability
    if (
      !((durability ?? 1) > 0) ||
      (action.durability !== undefined &&
        action.durability !== (durability ?? 1))
    )
      return false
    const { at, angle } = gearPlacement(
      site,
      item,
      source?.angle ?? pile?.angle,
    )
    if (at < 0) return false
    if (action.from === 'ground') {
      if (!pile) return false
      if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
    } else if (!source || !takeOne(member, item, source.at)) return false
    site.gear.push({
      item,
      at,
      ...angleFields(angle),
      ...conditionFields(durability),
    })
    local.marked = true
    return '在营地放置了' + items[item].name
  }
  const i = site.gear.findIndex((g) => g.item === item && g.at === action.at)
  if (i < 0) return false
  if (action.to === 'ground')
    put(
      s,
      cell,
      item,
      1,
      site.gear[i].durability,
      undefined,
      site.gear[i].angle,
    )
  else if (!receive(member, item, site.gear[i].durability, site.gear[i]))
    return false
  site.gear.splice(i, 1)
  unmarkEmpty(local)
  return '从营地取出了' + items[item].name
}
