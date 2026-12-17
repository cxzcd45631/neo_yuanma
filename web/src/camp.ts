import { modifier } from './skills'
import { bodyStats } from './body'
import { angleFields, angleSchema, type Angle } from './grid'
import { clothingStats } from './clothing'
import { random } from './random'
import { thermal } from './weather'
import { z } from 'zod'
import { crafting, campTypes, campGear } from './content.json'
import {
  takeOne,
  layout,
  receive,
  slot,
  fits,
  items,
  type Stack,
} from './inventory'
import { generate, put } from './scavenge'
import type { Game, Actor } from './state'
import { allTiles } from './world'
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
  gear: z
    .array(
      z.object({
        item: z.custom<Gear>((v) => typeof v === 'string' && isGear(v)),
        at: index,
        angle: angleSchema,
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
  return Object.entries(s.camps.cells).every(([key, local]) => {
    const id = Number(key),
      tile = allTiles[id]
    if (
      !tile?.passable ||
      !s.seen.includes(id) ||
      local.sites.length > tile.campLimit ||
      !local.sites[local.player] ||
      !local.sites[local.ally]
    )
      return false
    return local.sites.every((site) => {
      const grid = campTypes[site.type],
        placed: Stack[] = []
      for (const gear of site.gear) {
        if (!fits(placed, gear.item, gear.at, grid, gear)) return false
        placed.push({ ...gear, count: 1 })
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
  const finds = generate(allTiles[id].campTable, roll)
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
        allTiles[Number(id)].name +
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
    wet: def.wet * wet,
    bonus,
    alert,
    heal,
    concealment: -def.visibility * visibility - (heat?.visibility ?? 0),
    shelter: (-def.wet * wet) / 15,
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
  | {
      op: 'deploy'
      item: Gear
      from: 'ground' | 'pack'
      angle?: Angle
      at?: number
    }
  | { op: 'remove'; item: Gear; at: number; to: 'ground' | 'pack' }
)
export function campSlot(site: Camp, item: Gear, angle?: Angle) {
  return slot(
    site.gear.map((g) => ({ ...g, count: 1 })),
    item,
    campTypes[site.type],
    { angle },
  )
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
              (action.angle === undefined || (g.angle ?? 0) === action.angle),
          )
        : undefined
    const angle = source?.angle ?? pile?.angle
    const at = campSlot(site, item, angle)
    if (at < 0) return false
    if (action.from === 'ground') {
      if (!pile) return false
      if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
    } else if (!source || !takeOne(member, item, source.at)) return false
    site.gear.push({ item, at, ...angleFields(angle) })
    local.marked = true
    return '在营地放置了' + items[item].name
  }
  const i = site.gear.findIndex((g) => g.item === item && g.at === action.at)
  if (i < 0) return false
  if (action.to === 'ground')
    put(s, cell, item, 1, undefined, undefined, site.gear[i].angle)
  else if (!receive(member, item, undefined, site.gear[i])) return false
  site.gear.splice(i, 1)
  if (!local.sites.some((c) => c.gear.length)) delete local.marked
  return '从营地取出了' + items[item].name
}
