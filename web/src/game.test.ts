import { expect, test } from 'vitest'
import { act } from './game'
import { initial, saveSchema, status, parts } from './state'
import { companionTurn, plan } from './partner'
import { dist, tiles, home, neighbors, routes, AP, goal } from './world'
test('map, XML terrain and movement costs agree', () => {
  const s = initial()
  expect(tiles).toHaveLength(169)
  expect(tiles[home].name).toBe('冷冻机构')
  expect(neighbors[home]).toHaveLength(6)
  expect(tiles[0].passable).toBe(false)
  expect(
    routes(
      home,
      tiles.map((t) => t.id),
    ).cost[0],
  ).toBe(Infinity)
  const next = act(s, { type: 'move', id: 70 })
  expect(s.ap).toBe(5)
  expect(next.ap).toEqual(s.ap - 1)
  expect(next.seen.length).toBeGreaterThan(s.seen.length)
  expect(act(next, { type: 'move', id: 0 })).toBe(next)
  expect(act(s, { type: 'move', id: 900 })).toBe(s)
  expect(s.player).toBe(home)
})
test('shared searches cannot be duplicated', () => {
  const s = initial()
  const first = act(s, { type: 'search' })
  expect(first.team.player.bag.food).toBe(s.team.player.bag.food + 1)
  expect(act(first, { type: 'search' })).toBe(first)
  const next = companionTurn(act(first, { type: 'assign', id: home }))
  expect(next.team).toEqual(first.team)
  expect(next.target).toBeNull()
})
test('local AI pursues supplies when low, otherwise seeks radio parts', () => {
  const s = initial()
  const first = companionTurn(s)
  expect(first.team.ally.bag.parts).toBe(1)
  expect(first.ap).toBe(s.ap)
  const nearWater = companionTurn(act(s, { type: 'assign', id: 70 }))
  nearWater.team.ally.bag.water = 0
  expect(tiles[plan(nearWater).id].loot).toBe('water')
  expect(companionTurn(nearWater).team.ally.bag.water).toBe(1)
})
test('hold, follow and autonomous return', () => {
  const s = act(initial(), { type: 'move', id: 70 })
  const hold = act(s, { type: 'mode', mode: 'stay' })
  expect(companionTurn(hold).ally).toBe(s.ally)
  const f = companionTurn(act(s, { type: 'mode', mode: 'follow' }))
  expect(dist(f.player, f.ally)).toBe(1)
  s.team.ally.bag.parts = goal
  expect(companionTurn(s).ally).toBe(home)
})
test('orders persist, are cancellable and restore the old mode', () => {
  const s = act(initial(), { type: 'mode', mode: 'stay' })
  const task = act(s, { type: 'assign', id: 70 })
  expect(act(task, { type: 'mode', mode: 'follow' }).target).toBeNull()
  const reload = saveSchema.parse(JSON.parse(JSON.stringify(task)))
  const next = act(reload, { type: 'end' })
  expect(next.ally).toBe(70)
  expect(next.team.ally.bag.parts).toBe(1)
  expect(next.mode).toBe('stay')
  expect(next.target).toBeNull()
  expect(saveSchema.safeParse({ ...s, player: 6789 }).success).toBe(false)
  expect(saveSchema.safeParse({ ...s, version: 88 }).success).toBe(false)
})
test('an order that uses the whole movement budget finishes next turn', () => {
  const s = initial()
  s.seen = tiles.map((t) => t.id)
  const id = s.seen.find((i) => routes(s.ally, s.seen).cost[i] === AP)!
  expect(id).toBeDefined()
  const first = act(act(s, { type: 'assign', id }), { type: 'end' })
  expect(first.ally).toBe(id)
  expect(first.target).toBe(id)
  const second = act(first, { type: 'end' })
  expect(second.searched).toContain(id)
  expect(second.target).toBeNull()
})
test('depletion ends the game and freezes actions', () => {
  let s = act(initial(), { type: 'mode', mode: 'stay' })
  for (let i = 0; i < 12; i++) s = act(s, { type: 'end' })
  expect(status(s)).toBe('lost')
  expect(act(s, { type: 'search' })).toBe(s)
})
test('team can repair radio from a fresh save through normal actions', () => {
  let s = initial()
  function walk(...ids: number[]) {
    for (const id of ids) {
      s = act(s, { type: 'move', id })
      expect(s.player).toBe(id)
    }
  }
  function dispatch(id: number) {
    s = act(s, { type: 'assign', id })
    expect(s.target).toBe(id)
    s = act(s, { type: 'end' })
  }
  walk(70)
  s = act(s, { type: 'search' })
  walk(84, 72, 59)
  dispatch(98)
  expect(parts(s)).toBe(2)
  s = act(s, { type: 'search' })
  walk(46, 33, 20)
  dispatch(110)
  expect(parts(s)).toBe(3)
  s = act(s, { type: 'search' })
  walk(33, 46, 59)
  dispatch(109)
  expect(parts(s)).toBe(goal)
  walk(72, home)
  s = act(s, { type: 'end' })
  expect(status(s)).toBe('won')
})
