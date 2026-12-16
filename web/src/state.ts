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
  ap: count.max(movement.base),
  mode: z.enum(modes),
  target: cell.nullable().default(null),
  seen: z.array(cell),
  searched: z.array(cell),
  log: z.array(z.string()).max(30),
})
const oldBag = z.object({ food: count, water: count, parts: count })
const survivor = z.object({
  health: gauge,
  food: gauge,
  water: gauge,
  bag: oldBag.extend({ kit: count }),
})
const current = shared.extend({
  version: z.literal(2),
  support: z.boolean().default(false),
  team: z.object({ player: survivor, ally: survivor }),
  memories: z
    .array(z.object({ turn: count.min(1), message: z.string() }))
    .max(20),
})
const legacy = shared.extend({
  version: z.literal(1),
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
      actors.every((a) => tiles[s[a]]?.passable && s.seen.includes(s[a])) &&
      s.searched.every((id) => s.seen.includes(id)) &&
      (s.target === null ||
        (s.seen.includes(s.target) && tiles[s.target]?.passable)),
  )
export function teamSight(s: Pick<Game, 'player' | 'ally' | 'turn'>) {
  return new Set([...visible(s.player, s.turn), ...visible(s.ally, s.turn)])
}
export function refreshExploration(s: Game) {
  s.seen = [...new Set([...s.seen, ...teamSight(s)])]
}
export function initial(): Game {
  return {
    version: 2,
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
export function parts(s: Game) {
  return s.team.player.bag.parts + s.team.ally.bag.parts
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
