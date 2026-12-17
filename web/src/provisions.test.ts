import { expect, test } from 'vitest'
import { preview } from './craft'
import { ageFood, freshLabel } from './freshness'
import { act } from './game'
import {
  advanceIllness,
  exposeTo,
  extraNeed,
  resistance,
  symptoms,
} from './illness'
import { layout, merge, receive, receiveBottle, split } from './inventory'
import { updateMeters } from './metabolism'
import { put } from './scavenge'
import { actors, expedition, saveSchema, status, type Game } from './state'
import { allTiles } from './world'

function start() {
  const s = expedition(25)
  s.mode = 'stay'
  s.ally = s.player
  s.ground = []
  s.survey!.cells[s.player].loose = {}
  for (const a of actors)
    s.team[a].bag = { food: 0, water: 0, kit: 0, parts: 0 }
  return s
}
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const draw = { type: 'drawWater', actor: 'player' } as const
const end = { type: 'end' } as const
const drink = {
  type: 'use',
  item: 'dirty',
  actor: 'player',
  at: 0,
  acceptRisk: true,
} as const
function camp(s: Game) {
  s.camps!.cells[s.player].fire = { item: '97.0', life: 1 }
  put(s, s.player, '32.0')
}
test('unidentified water uses its own bottle, never a clean half, and can be poured or passed whole', () => {
  const s = start()
  s.survey!.cells[s.player].loose = { '98.2': 3 }
  receiveBottle(s.team.player, 1)
  expect(act(s, draw)).toBe(s)
  receive(s.team.player, '11.4')
  receive(s.team.ally, '11.4')
  const full = reload(act(act(s, draw), draw))
  expect(act(full, draw)).toBe(full)
  expect(full.team.player.bag.water).toBe(1)
  const at = layout(full.team.player)!.find((t) => t.item === 'dirty')!.at
  const poured = reload(
    act(full, { type: 'transfer', from: 'player', item: 'dirty', at }),
  )
  const passed = reload(act(poured, { type: 'passBottle', from: 'player', at }))
  expect(passed.team.player.bag.water).toBe(1)
  expect(passed.team.ally.bag.water).toBe(0)
  expect(layout(passed.team.ally)!.map((t) => t.item)).toEqual([
    'dirty',
    'dirty',
  ])
  expect(passed.survey!.cells[s.player].loose['98.2']).toBe(1)
})
test('split, merge, drop and recover a rotated dirty bottle without counting it as safe', () => {
  const s = start()
  const m = s.team.player
  receiveBottle(m, 2, 90, 'dirty')
  receive(m, '11.4')
  expect(split(m, 0)).toBe(true)
  expect(merge(m, layout(m)![1].at, m, 0)).toBe(1)
  const dropped = reload(
    act(s, { type: 'drop', actor: 'player', item: 'dirty', at: 0 }),
  )
  expect(dropped.ground).toMatchObject([{ item: 'dirty2', angle: 90 }])
  const back = reload(
    act(dropped, {
      type: 'pickup',
      actor: 'player',
      item: 'dirty2',
      pocketKey: '90;',
    }),
  )
  expect(layout(back.team.player)).toContainEqual({
    at: 0,
    count: 2,
    angle: 90,
    item: 'dirty',
  })
  expect(back.team.player.bag.water).toBe(0)
})
test('a full dirty bottle needs a receiver, its last serving can be boiled in place', () => {
  const s = start()
  camp(s)
  receiveBottle(s.team.player, 2, 90, 'dirty')
  const blocked = preview(s, 'boil')
  expect(blocked.error).toBeTruthy()
  expect(act(s, blocked.action)).toBe(s)
  receive(s.team.player, '11.4')
  const first = reload(act(s, preview(s, 'boil').action))
  expect(first.team.player.bag.water).toBe(1)
  expect(act(first, blocked.action)).toBe(first)
  const second = reload(act(first, preview(first, 'boil').action))
  expect(second.team.player.bag.water).toBe(2)
  expect(layout(second.team.player)![0]).toMatchObject({
    item: 'boiled',
    angle: 90,
  })
  const safe = reload(
    act(second, { ...drink, item: 'boiled', acceptRisk: false }),
  )
  expect(safe.team.player.illness).toBeUndefined()
  expect(safe.team.player.bag.water).toBe(1)
})
test('boiling a half bottle on the ground keeps its orientation and does not create a second container', () => {
  const s = start()
  camp(s)
  put(s, s.player, 'dirty1', 1, undefined, undefined, 90)
  const cooked = reload(act(s, preview(s, 'boil').action))
  expect(cooked.ground.filter((t) => t.item !== '32.0')).toEqual([
    { cell: s.player, item: 'boiled1', count: 1, angle: 90 },
  ])
  expect(layout(cooked.team.player)).toEqual([])
})
test('only a confirmed, matching drink exposes the drinker and reload never rerolls incubation', () => {
  const s = start()
  receiveBottle(s.team.player, 1, 90, 'dirty')
  s.survey!.seed = 1
  expect(act(s, { ...drink, acceptRisk: false })).toBe(s)
  expect(act(s, { ...drink, item: 'water' })).toBe(s)
  const took = act(s, drink)
  expect(took.team.player.debt!.water).toBe(-4)
  expect(layout(took.team.player)).toEqual([
    { at: 0, item: '11.4', angle: 90, count: 1 },
  ])
  expect(took.team.player.illness?.effects).toEqual([
    { id: 429, left: 1, count: 1 },
  ])
  expect(took.survey!.seed).toBe(1)
  expect(took.team.ally.illness).toBeUndefined()
  const next = act(reload(took), end)
  expect(reload(next)).toEqual(act(took, end))
  expect(next.team.player.illness?.effects).toEqual([
    { id: 48, left: 48, count: 1 },
  ])
  expect(symptoms(next.team.player.illness)).toEqual([])
})
test('independent successors keep their full first hour and repeated symptoms stack and reset', () => {
  const m = start().team.player
  exposeTo(m, [429, 429])
  const rolls = [0.049, 0.199]
  advanceIllness(m, () => rolls.shift()!)
  expect(rolls).toEqual([])
  expect(m.illness?.effects.map((t) => t.id)).toEqual([40, 48])
  for (let i = 0; i < 48; i++) advanceIllness(m, () => 0)
  expect(symptoms(m.illness)).toContainEqual({
    name: '腹泻',
    left: 4,
    count: 2,
  })
  expect(extraNeed(m.illness, 'water')).toBe(7)
  for (let i = 0; i < 3; i++) advanceIllness(m, () => 0)
  expect(symptoms(m.illness)).toContainEqual({
    name: '呕吐',
    left: 4,
    count: 2,
  })
  expect(extraNeed(m.illness, 'water')).toBe(12.5)
})
test('probability boundaries, separate outcomes and recovery after incubation', () => {
  const m = start().team.ally
  exposeTo(m, [429])
  const rolls = [0.05, 0.2]
  advanceIllness(m, () => rolls.shift()!)
  expect(m.illness).toBeUndefined()
  exposeTo(m, [48])
  const mixed = [0.5, 0.49]
  for (let i = 0; i < 48; i++) advanceIllness(m, () => mixed.shift()!)
  expect(m.illness?.effects).toEqual([{ id: 65, count: 1, left: 4 }])
  for (let i = 0; i < 4; i++) advanceIllness(m, () => 1)
  expect(m.illness).toBeUndefined()
})
test('unsafe food retains its nutritional effects, including both risks in rotten meat', () => {
  const s = start()
  receive(s.team.ally, '101.10')
  const meal = { ...drink, actor: 'ally', item: '101.10' } as const
  expect(act(s, { ...meal, acceptRisk: false })).toBe(s)
  const next = reload(act(s, meal))
  expect(next.team.ally.debt!.food).toBe(-1)
  expect(next.team.ally.illness?.effects.map((t) => t.id)).toEqual([48, 77])
  expect(next.team.player.illness).toBeUndefined()
  expect(layout(next.team.ally)).toEqual([])
})
test('poisoning resets without stacking, progresses to pain and may reduce resistance', () => {
  const s = start()
  receive(s.team.player, '101.7')
  const m = act(s, { ...drink, item: '101.7' }).team.player
  expect(m.debt).toMatchObject({ food: -2, water: -0.5 })
  advanceIllness(m, () => 0)
  exposeTo(m, [77])
  expect(m.illness?.effects).toEqual([{ id: 77, count: 1, left: 24 }])
  for (let i = 0; i < 24; i++) advanceIllness(m, () => 0)
  expect(m.illness?.effects.map((t) => t.id)).toEqual([78, 65, 607])
  for (let i = 0; i < 4; i++) advanceIllness(m, () => 0)
  expect(extraNeed(m.illness, 'food')).toBe(0.25)
  expect(resistance(m.illness).fatal).toBe(false)
  for (let i = 0; i < 20; i++) advanceIllness(m, () => 0)
  expect(m.illness?.effects.map((t) => t.id)).toEqual([79, 65, 608])
  expect(resistance(m.illness).fatal).toBe(true)
  expect(m.health).toBe(0)
})
test('sleep still ages symptoms once and a fatal water cost remains loadable', () => {
  const s = start()
  const m = s.team.player
  exposeTo(m, [65])
  m.debt!.water = 71
  updateMeters(m)
  m.rest!.debt = 80
  const asleep = act(s, { type: 'sleep' })
  expect(asleep).not.toBe(s)
  const lost = reload(asleep)
  expect(lost.team.player.debt!.water).toBe(72)
  expect(lost.team.player.illness?.effects[0].left).toBe(3)
  expect(status(lost)).toBe('lost')
})
test('invalid, duplicated and overlong timers cannot be loaded; healthy old saves need no illness data', () => {
  const s = start()
  expect(reload(s)).toEqual(s)
  for (const id of [999, 429]) {
    s.team.ally.illness = { immune: 1, effects: [{ id, left: 2, count: 1 }] }
    expect(saveSchema.safeParse(s).success).toBe(false)
  }
  const t = { id: 40, left: 1, count: 1 }
  s.team.ally.illness = { immune: 1, effects: [t, t] }
  expect(saveSchema.safeParse(s).success).toBe(false)
})
test('food in worn, nested and unvisited ground containers ages once and empty piles recombine', () => {
  const s = start()
  const away = s.seen.find((id) => id !== s.player && allTiles[id].passable)!
  const pocket = () => [
    { at: 0, item: '101.5' as const, count: 1, durability: 0.006 },
  ]
  s.team.player.layout = [
    {
      at: 0,
      item: '27.0',
      count: 1,
      pocket: [{ at: 0, item: '5.3', count: 1, pocket: pocket() }],
    },
  ]
  s.team.ally.worn = [{ slot: 4, item: '95.0', pocket: pocket() }]
  put(s, away, '5.3', 1, undefined, pocket())
  put(s, away, '5.3')
  const n = reload(act(reload(s), end))
  expect(n.team.player.layout![0].pocket![0].pocket).toBeUndefined()
  expect(n.team.ally.worn![0].pocket).toBeUndefined()
  expect(n.ground).toEqual([{ cell: away, item: '5.3', count: 2 }])
})
test('old food starts fresh, replacements get a full life and expire without an extra tick', () => {
  let s = start()
  put(s, s.player, '16.0')
  receive(s.team.player, '101.13', 0.025)
  expect(freshLabel('16.0')).toContain('12 小时')
  for (let i = 0; i < 12; i++) {
    ageFood(s)
    s = reload(s)
  }
  expect(s.ground[0]).toEqual({ cell: s.player, item: '101.10', count: 1 })
  expect(layout(s.team.player)![0]).toMatchObject({
    item: '101.8',
    durability: 0.78,
  })
  for (let i = 0; i < 50; i++) ageFood(s)
  expect(reload(s).ground).toEqual([])
  expect(layout(s.team.player)).toEqual([])
})
test('splitting and giving preserve freshness, and newer batches cannot refresh an older one', () => {
  const s = start()
  const m = s.team.player
  for (const life of [0.25, 0.25, 0.5]) receive(m, '101.5', life)
  expect(layout(m)).toHaveLength(2)
  expect(merge(m, 0, m, layout(m)![1].at)).toBe(0)
  expect(split(m, 0)).toBe(true)
  const at = layout(m)![2].at
  const n = reload(
    act(s, { type: 'transfer', from: 'player', item: '101.5', at }),
  )
  expect(layout(n.team.ally)![0].durability).toBe(0.25)
})
test('preparing and cooking meat retain ingredient freshness and only wear the tool used', () => {
  const s = start()
  camp(s)
  put(s, s.player, '16.0', 1, 0.42)
  receive(s.team.player, '86.6')
  receive(s.team.player, '86.6')
  receive(s.team.player, '13.0')
  const raw = reload(act(s, preview(s, 'meat').action))
  expect(raw.ground).toContainEqual({
    cell: s.player,
    item: '101.9',
    count: 1,
    durability: 0.42,
  })
  expect(raw.ground).toContainEqual({
    cell: s.player,
    item: '86.6',
    count: 1,
    durability: 0.75,
  })
  expect(layout(raw.team.player)![0]).toMatchObject({ item: '86.6', count: 1 })
  const roast = preview(raw, 'roast')
  const done = reload(act(raw, roast.action))
  expect(done.ap).toBeCloseTo(s.ap - 0.45)
  expect(done.ground).toContainEqual({
    cell: s.player,
    item: '101.11',
    count: 1,
    durability: 0.42,
  })
  expect(layout(done.team.player)![1].durability).toBe(0.8)
  ageFood(raw)
  expect(act(raw, roast.action)).toBe(raw)
})
test('automatic eating and sharing ignore risky supplies in either pack', () => {
  const s = start()
  for (const a of actors) {
    const m = s.team[a]
    receiveBottle(m, 2, undefined, 'dirty')
    receive(m, '101.16')
    m.debt!.water = 24
    m.debt!.food = 52
    updateMeters(m)
  }
  const after = reload(act(s, end))
  for (const a of actors) {
    expect(layout(after.team[a])).toMatchObject([
      { item: 'dirty', count: 2 },
      { item: '101.16', count: 1, durability: 0.994 },
    ])
    expect(after.team[a].illness).toBeUndefined()
    expect(after.team[a].bag.water).toBe(0)
  }
  expect(after.memories).toEqual([])
})
