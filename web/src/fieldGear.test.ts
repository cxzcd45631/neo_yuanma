import { expect, test } from 'vitest'
import { act } from './game'
import { currentCamp, campStats, gearPlacement } from './camp'
import { carried } from './load'
import { layout, receive, receiveBottle } from './inventory'
import { handEffect, pocketKey, type HandItem, type Stack } from './grid'
import { ageFood } from './freshness'
import { put } from './scavenge'
import {
  actors,
  expedition,
  parts,
  saveSchema,
  teamSight,
  type Game,
} from './state'
import { home, turnBudget, dark } from './world'
import { fallAsleep } from './rest'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const here = { type: 'camp', actor: 'player', cell: home, index: 0 } as const
const stack = (item: Stack['item'], at = 0): Stack => ({ item, at, count: 1 })
function field() {
  const s = expedition(12)
  s.ground = []
  s.mode = 'stay'
  s.ally = s.player
  for (const actor of actors)
    s.team[actor].bag = { kit: 0, food: 0, water: 0, parts: 0 }
  return s
}
function hold(s: Game, item: HandItem, slot: 20 | 21 = 20) {
  const pile = s.ground.find((g) => g.item === item)!
  return act(s, {
    type: 'hand',
    actor: 'player',
    cell: home,
    slot,
    item,
    op: 'hold',
    from: 'ground',
    key: pocketKey(pile.pocket, pile.angle),
    durability: pile.durability ?? 1,
  })
}
const site = (s: Game) => currentCamp(s, 'player')!
test('binoculars update exploration once and neither double vision nor disappear when the hand is occupied', () => {
  let s = field()
  s.turn = 6
  put(s, home, '100.0', 2)
  const before = teamSight(s).size
  const base = carried(s.team.player).weight
  s = reload(hold(s, '100.0'))
  const seen = teamSight(s).size
  expect(seen).toBeGreaterThan(before)
  expect(carried(s.team.player).weight).toBe(base + 880)
  expect(hold(s, '100.0')).toBe(s)
  s = reload(hold(s, '100.0', 21))
  expect(teamSight(s).size).toBe(seen)
  expect(handEffect(s.team.player, 'vision')).toBe(1)
  s = reload(act(s, { type: 'end' }))
  expect(s.team.player.hands?.map((t) => t.durability)).toEqual([
    0.9999, 0.9999,
  ])
  const swap = {
    type: 'hand',
    actor: 'player',
    op: 'pack',
    slot: 20,
    item: '100.0',
    cell: home,
  } as const
  s = reload(act(s, swap))
  expect(layout(s.team.player)![0].durability).toBe(0.9999)
  expect(act(s, swap)).toBe(s)
})
test('a lit torch offsets darkness only for its holder and burns out even on the ground', () => {
  let s = field()
  s.turn = Array.from({ length: 24 }, (_, i) => i + 1).find((i) =>
    dark(home, i),
  )!
  put(s, home, '18.2')
  put(s, home, '18.3')
  expect(receive(s.team.player, '18.2')).toBe(false)
  s = reload(hold(s, '18.2'))
  const { player, ally } = s.team
  expect(
    turnBudget(home, s.turn, 0, handEffect(player, 'light')),
  ).toBeGreaterThan(turnBudget(home, s.turn, 0, handEffect(ally, 'light')))
  ageFood(s)
  expect(player.hands![0].durability).toBe(0.5)
  ageFood(s)
  expect(player.hands).toBeUndefined()
  expect(reload(s).ground[0]).toMatchObject({ item: '18.3', durability: 0.5 })
})
test('a handheld backpack can store a packed bag, keep nested parts and spill intact contents on breakage', () => {
  let s = field()
  const pocket = [stack('parts')]
  const bag = { ...stack('5.3'), pocket }
  s.team.player.layout = [bag]
  put(s, home, '5.2', 1, 0.0012)
  expect(receive(s.team.player, '5.2')).toBe(false)
  s = reload(hold(s, '5.2'))
  const before = carried(s.team.player).weight
  const route = {
    root: { item: '5.2', at: 20, held: true },
    inside: [],
  } as const
  s = reload(
    act(s, {
      type: 'container',
      route: { ...route, inside: [] },
      actor: 'player',
      to: 'pocket',
      item: '5.3',
      at: 0,
    }),
  )
  expect(s.team.player.hands![0].pocket).toEqual([bag])
  expect(parts(s)).toBe(1)
  expect(carried(s.team.player).weight).toBe(before)
  ageFood(s)
  expect(parts(s)).toBe(0)
  expect(s.team.player.hands).toBeUndefined()
  expect(reload(s).ground).toContainEqual({
    cell: home,
    item: '5.3',
    count: 1,
    pocket,
  })
  expect(s.ground.find((t) => t.item === '4.0')?.count).toBe(5)
})
test('old loose carry bags migrate without re-rolling the survey, copies are independent', () => {
  const s = field()
  s.survey!.cells[home].loose = { '5.6': 2 }
  const next = reload(s)
  expect(next.survey!.seed).toBe(s.survey!.seed)
  expect(reload(next).ground).toEqual([{ cell: home, item: '5.6', count: 2 }])
  const held = reload(hold(next, '5.6'))
  expect(held.ground[0].count).toBe(1)
  held.team.player.hands!.push({ ...held.team.player.hands![0] })
  expect(saveSchema.safeParse(held).success).toBe(false)
})
test('tent can be turned into a narrow site, only deployed facilities affect occupants and wear once per hour', () => {
  let s = field()
  site(s).type = '4'
  const base = campStats(s, 'player')
  put(s, home, '15.0', 1, 0.0004)
  expect(campStats(s, 'player')).toEqual(base)
  expect(gearPlacement(site(s), '15.0')).toMatchObject({ angle: 90 })
  const deploy = {
    ...here,
    op: 'deploy',
    item: '15.0',
    from: 'ground',
    durability: 0.0004,
  } as const
  s = reload(act(s, deploy))
  expect(act(s, deploy)).toBe(s)
  const current = campStats(s, 'player')
  expect(current.wet).toBeCloseTo(base.wet - 7)
  expect(current.quality).toBeCloseTo(base.quality + 0.03)
  expect(current.concealment).toBeCloseTo(base.concealment - 0.2)
  expect(campStats(s, 'ally').wet).toBeCloseTo(current.wet)
  s = reload(act(s, { type: 'end' }))
  expect(site(s).gear[0].durability).toBe(0.0002)
  const take = {
    ...here,
    op: 'remove',
    item: '15.0',
    at: 0,
    to: 'ground',
  } as const
  expect(reload(act(s, take)).ground).toContainEqual({
    cell: home,
    item: '15.0',
    angle: 90,
    count: 1,
    durability: 0.0002,
  })
  s = reload(act(s, { type: 'end' }))
  expect(site(s).gear).toEqual([])
  expect(s.ground.find((g) => g.item === '86.1')?.count).toBe(6)
})
test('stash shares geometry with gear and forbids overlapping saves, stored quest parts are not carried', () => {
  let s = field()
  s.team.player.layout = [
    { ...stack('5.3'), angle: 90, pocket: [stack('parts')] },
  ]
  s = reload(act(s, { ...here, op: 'store', item: '5.3', at: 0 }))
  expect(parts(s)).toBe(0)
  put(s, home, '14.1')
  s = reload(act(s, { ...here, op: 'deploy', item: '14.1', from: 'ground' }))
  expect(site(s).gear[0].at).not.toBe(0)
  const invalid = structuredClone(s)
  site(invalid).gear[0].at = 0
  expect(saveSchema.safeParse(invalid).success).toBe(false)
  const take = {
    ...here,
    op: 'retrieve',
    actor: 'ally',
    item: '5.3',
    at: 0,
    to: 'pack',
  } as const
  s = reload(act(s, take))
  expect(s.team.ally.layout![0]).toMatchObject({
    item: '5.3',
    angle: 90,
    pocket: [stack('parts')],
  })
  expect(parts(s)).toBe(1)
  expect(act(s, take)).toBe(s)
})
test('water stays packaged and remote stored food ages as the player leaves and returns', () => {
  let s = field()
  receiveBottle(s.team.player, 2, 90, 'dirty')
  receive(s.team.player, '101.11', 0.025)
  const at = layout(s.team.player)!.find((t) => t.item === '101.11')!.at
  s = act(s, { ...here, op: 'store', at: 0, item: 'dirty' })
  s = reload(act(s, { ...here, op: 'store', at, item: '101.11' }))
  const take = {
    ...here,
    op: 'retrieve',
    at: 0,
    item: 'dirty',
    to: 'ground',
  } as const
  s = act(s, { type: 'move', id: 85 })
  expect(act(s, take)).toBe(s)
  s = reload(act(s, { type: 'end' }))
  s = reload(act(s, { type: 'move', id: home }))
  expect(site(s).stash![1].item).toBe('101.10')
  expect(reload(act(s, take)).ground).toContainEqual({
    cell: home,
    item: 'dirty2',
    angle: 90,
    count: 1,
  })
  const full = structuredClone(s)
  full.team.player.bag.water = 40
  full.team.player.layout = undefined
  for (let i = 0; i < 20; i++)
    expect(receive(full.team.player, '33.0')).toBe(true)
  expect(act(full, { ...take, to: 'pack' })).toBe(full)
})
test('a shared alarm can wake a resting teammate only on a committed retrieval', () => {
  let s = field()
  receive(s.team.player, '33.0')
  put(s, home, '2.1', 4)
  s.turn = 6
  s.team.ally.hands = [stack('100.0', 20)]
  fallAsleep(s.team.ally.rest!)
  s = reload(act(s, { ...here, op: 'store', at: 0, item: '33.0' }))
  const seed = s.camps!.seed
  expect(s.team.ally.rest!.hours).toBe(0)
  const take = {
    ...here,
    op: 'retrieve',
    item: '33.0',
    to: 'pack',
    at: 0,
  } as const
  expect(act(s, { ...take, index: 9 })).toBe(s)
  const next = reload(act(s, take))
  expect(next.team.ally.rest!.hours).toBeNull()
  expect(teamSight(next).size).toBeGreaterThan(teamSight(s).size)
  expect([...teamSight(next)].every((id) => next.seen.includes(id))).toBe(true)
  expect(next.camps!.seed).not.toBe(seed)
  expect(act(next, take)).toBe(next)
})
