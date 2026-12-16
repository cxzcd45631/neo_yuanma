import { test, expect } from 'vitest'
import { act } from './game'
import { carried, loadLevel, stackGrams } from './load'
import { layout, receive, type ItemKey } from './inventory'
import {
  actors,
  expedition,
  other,
  saveSchema,
  type Game,
  type Actor,
} from './state'
import { generate, pickupIssue, put } from './scavenge'
import { companionTurn, plan } from './partner'
import { updateMeters } from './metabolism'
import { start } from './world'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function camp() {
  const s = expedition(123)
  s.ally = s.player = start
  s.mode = 'stay'
  s.ground = []
  s.survey!.cells[start].locations = []
  return s
}
function at(s: Game, a: Actor, key: ItemKey) {
  return layout(s.team[a])!.find((t) => t.item === key)!.at
}
const total = (s: Game) =>
  actors.reduce((n, a) => n + carried(s.team[a]).weight, 0)
test('XML weights include shell, contents, stacks and one cloth pack', () => {
  expect(stackGrams({ item: 'water', count: 2 })).toBe(550)
  expect(stackGrams({ item: 'water', count: 1 })).toBe(300)
  expect(stackGrams({ item: '11.4', count: 1 })).toBe(50)
  expect(stackGrams({ item: 'food', count: 1 })).toBe(420)
  expect(stackGrams({ item: '32.1', count: 1 })).toBe(70)
  expect(stackGrams({ item: '86.8', count: 10 })).toBe(500)
  const s = camp()
  expect(carried(s.team.player).weight).toBe(2070)
  expect(carried(s.team.ally).weight).toBe(1820)
  expect(total(reload(s))).toBe(total(s))
})
test('load levels include exact thresholds with no rounding near the boundary', () => {
  for (const [kg, id, moves] of [
    [0, 102, 0],
    [25, 54, -1],
    [50, 55, -3],
    [100, 56, -100],
  ]) {
    expect(loadLevel(kg * 1000, 100000)).toMatchObject({ id, moves })
    if (kg) expect(loadLevel(kg * 1000 - 1, 100000).id).not.toBe(id)
  }
})
for (const actor of actors) {
  test(
    actor +
      ' drinks the last serving in place, then refills without adding a bottle',
    () => {
      const s = camp()
      s.team[actor].bag.water = 1
      s.ap = 0
      const pos = at(s, actor, 'water')
      const action = { type: 'use', actor, item: 'water', at: pos } as const
      const dry = reload(act(s, action))
      expect(at(dry, actor, '11.4')).toBe(pos)
      expect(total(dry)).toBe(total(s) - 250)
      expect(act(dry, action)).toBe(dry)
      put(dry, start, 'water', 3)
      const fill = { type: 'pickup', actor, item: 'water' } as const
      const wet = reload(act(act(dry, fill), fill))
      expect(wet.team[actor].bag.water).toBe(2)
      expect(at(wet, actor, 'water')).toBe(pos)
      expect(wet.ground[0].count).toBe(1)
      expect(act(wet, fill)).toBe(wet)
      expect(wet.ap).toBe(0)
    },
  )
  test(
    actor +
      ' splits only into an empty bottle, recombines, and keeps both containers',
    () => {
      const s = camp()
      s.team[actor].bag.water = 2
      const pos = at(s, actor, 'water')
      const split = { type: 'split', from: actor, at: pos } as const
      expect(act(s, split)).toBe(s)
      receive(s.team[actor], '11.4')
      const into = at(s, actor, '11.4')
      const two = reload(act(s, split))
      expect(
        layout(two.team[actor])!
          .filter((t) => t.item === 'water')
          .map((t) => t.count),
      ).toEqual([1, 1])
      expect(total(two)).toBe(total(s))
      const one = reload(
        act(two, { type: 'merge', from: actor, to: actor, at: pos, into }),
      )
      expect(at(one, actor, '11.4')).toBe(pos)
      expect(at(one, actor, 'water')).toBe(into)
      expect(one.team[actor].bag.water).toBe(2)
      expect(total(one)).toBe(total(s))
    },
  )
  test(
    actor +
      ' passes an intact bottle or drops and retrieves it without changing total mass',
    () => {
      const s = camp()
      const pos = at(s, actor, 'water')
      const n = s.team[actor].bag.water
      const drop = { type: 'drop', actor, item: 'water', at: pos } as const
      const ground = reload(act(s, drop))
      expect(ground.ground).toEqual([
        { cell: start, item: n === 1 ? 'bottle1' : 'bottle2', count: 1 },
      ])
      expect(ground.team[actor].bag.water).toBe(0)
      expect(act(ground, drop)).toBe(ground)
      const picked = reload(
        act(ground, {
          type: 'pickup',
          actor: other[actor],
          item: ground.ground[0].item,
        }),
      )
      const passed = reload(
        act(s, { type: 'passBottle', from: actor, at: pos }),
      )
      expect(picked.team).toEqual(passed.team)
      expect(total(passed)).toBe(total(s))
      expect(picked.ground).toEqual([])
      expect(passed.team[other[actor]].bag.water).toBe(3)
    },
  )
}
test('one-serving handoff cannot invent a bottle and pouring leaves the donor shell', () => {
  const s = camp()
  s.team.ally.bag.water = 0
  const send = { type: 'transfer', from: 'player', item: 'water' } as const
  expect(act(s, send)).toBe(s)
  receive(s.team.ally, '11.4')
  const first = reload(act(s, send))
  const last = reload(act(first, send))
  expect(total(last)).toBe(total(s))
  expect(last.team.ally.bag.water).toBe(2)
  expect(at(last, 'player', '11.4')).toBe(at(s, 'player', 'water'))
})
test('table 196 pairs one bottle and two servings, table 413 rolls contents once', () => {
  expect(generate(196, () => 0)).toEqual({ bottle2: 1 })
  const draws = [0.5, 0, 0.15]
  expect(generate(413, () => draws.shift()!)).toEqual({ '11.4': 1 })
  expect(draws).toEqual([])
  const filled = [0.5, 0, 0.149, 0]
  expect(generate(413, () => filled.shift()!)).toEqual({ bottle2: 1 })
  expect(filled).toEqual([])
})
function loaded(count: number) {
  const s = camp()
  const m = s.team.player
  m.bag = { water: 0, food: 0, kit: 0, parts: 0 }
  for (let i = 0; i < count; i++) expect(receive(m, '86.9')).toBe(true)
  return s
}
test('load changes refill only, and dropping weight does not restore current AP', () => {
  const s = loaded(49)
  // Isolate the original refill/needs assertions from exposure.
  s.weather!.temp = 99
  expect(carried(s.team.player).weight).toBe(25000)
  const first = reload(act(s, { type: 'end' }))
  expect(first.ap).toBe(3)
  const drop = reload(
    act(first, { type: 'drop', actor: 'player', item: '86.9', at: 0 }),
  )
  expect(drop.ap).toBe(3)
  expect(carried(drop.team.player).level.id).toBe(102)
  expect(act(drop, { type: 'end' }).ap).toBe(4)
  expect(act(loaded(99), { type: 'end' }).ap).toBe(1)
})
test('thirst and hunger lower capacity after refill, overload stops movement until unloaded', () => {
  const s = loaded(19)
  s.team.ally.bag = { water: 0, food: 0, kit: 0, parts: 0 }
  const m = s.team.player
  Object.assign(m.debt!, { water: 35, food: 83 })
  updateMeters(m)
  expect(carried(m).capacity).toBe(50000)
  const first = reload(act(s, { type: 'end' }))
  expect(first.ap).toBe(2)
  expect(carried(first.team.player)).toMatchObject({
    weight: 10000,
    capacity: 10000,
    level: { id: 56 },
  })
  const stuck = reload(act(first, { type: 'end' }))
  expect(stuck.ap).toBe(0)
  expect(act(stuck, { type: 'move', id: 84 })).toBe(stuck)
  const lighter = act(stuck, {
    type: 'drop',
    actor: 'player',
    item: '86.9',
    at: 0,
  })
  expect(lighter.ap).toBe(0)
  expect(act(lighter, { type: 'end' }).ap).toBe(1)
})
test('AI rejects reaching its exact limit and can pick below it', () => {
  const s = loaded(18)
  s.team.ally = s.team.player
  s.team.player = camp().team.player
  Object.assign(s.team.ally.debt!, { food: 84, water: 36 })
  updateMeters(s.team.ally)
  s.target = start
  put(s, start, 'bottle2')
  expect(pickupIssue(s, 'ally', 'bottle2', true)).toContain('负重')
  expect(plan(s).line).toContain('负重')
  expect(companionTurn(s).ground).toEqual(s.ground)
  s.ground = []
  put(s, start, 'bottle1')
  expect(companionTurn(s).team.ally.bag.water).toBe(1)
  s.ground = []
  put(s, start, '86.9')
  expect(pickupIssue(s, 'ally', '86.9', true)).toContain('负重')
  expect(pickupIssue(s, 'ally', '86.9')).toBeUndefined()
})

test('a thirsty companion collects an empty bottle first and fills it on the next visit', () => {
  const s = camp()
  s.mode = 'gather'
  for (const a of actors)
    s.team[a].bag = { food: 0, kit: 0, water: 0, parts: 0 }
  s.team.ally.debt!.water = 24
  updateMeters(s.team.ally)
  put(s, start, 'water')
  put(s, start, '11.4')
  expect(plan(s).line).toContain('空水瓶')
  const first = reload(act(s, { type: 'end' }))
  expect(first.team.ally.debt!.water).toBe(25)
  expect(first.ground).toEqual([s.ground[0]])
  const second = reload(act(first, { type: 'end' }))
  expect(second.team.ally.debt!.water).toBe(22)
  expect(second.ground).toEqual([])
  expect(layout(second.team.ally)).toEqual([{ at: 0, item: '11.4', count: 1 }])
})
test('an intact bottle can neither cross distance nor fit into an occupied slot', () => {
  const s = camp()
  const pass = {
    type: 'passBottle',
    from: 'player',
    at: at(s, 'player', 'water'),
  } as const
  s.ally = 70
  expect(act(s, pass)).toBe(s)
  s.ally = start
  s.team.ally.bag = { water: 39, parts: 100, kit: 0, food: 0 }
  expect(act(s, pass)).toBe(s)
  const ground = reload(
    act(s, { type: 'drop', actor: 'player', item: 'water', at: pass.at }),
  )
  expect(act(ground, { type: 'pickup', actor: 'ally', item: 'bottle2' })).toBe(
    ground,
  )
  expect(ground.ground[0].count).toBe(1)
})
test('old expedition totals retain bottle weight on reload, invalid refill penalties are rejected', () => {
  const s = camp()
  expect(s.team.player.layout).toBeUndefined()
  expect(carried(reload(s).team.player).weight).toBe(2070)
  s.team.player.debt!.moves = -50
  expect(saveSchema.safeParse(s).success).toBe(false)
})
