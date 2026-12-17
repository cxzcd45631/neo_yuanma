import { test, expect } from 'vitest'
import { plan, companionTurn } from './partner'
import { act } from './game'
import { saveSchema, expedition, status, type Game } from './state'
import { dark, neighbors, terrainAt, dist, baseFor } from './world'
import { energy } from './grid'
import { factory } from './power'
import { updateMeters } from './metabolism'
import { options } from './battle'
const reload = (g: Game) => saveSchema.parse(JSON.parse(JSON.stringify(g)))
test('小尾 checks the charge in her own hand, previews without spending and pays once per hour', () => {
  const s = expedition(121, 'cryo')
  while (!dark(s.ally, s.turn)) s.turn++
  const lamp = factory('34.0', (id) => ({
    [id === 425 ? '33.1' : '10.3']: id === 425 ? 1 : 3,
  }))
  s.team.ally.hands = [{ ...lamp, at: 21 }]
  const before = structuredClone(s)
  expect(plan(s).line).toContain('打开手电筒')
  expect(s).toEqual(before)
  const next = reload(act(s, { type: 'end' }))
  expect(next.team.ally.hands![0].item).toBe('34.1')
  expect(energy(next.team.ally.hands![0])).toBe(2)
  expect(energy(lamp)).toBe(3)
  s.mode = 'stay'
  expect(companionTurn(s).team.ally.hands![0].item).toBe('34.0')
})
test('小尾 takes food from her own cart and keeps a parked order untouched', () => {
  const s = expedition(110, 'cryo')
  const m = s.team.ally
  m.debt!.food = 75
  updateMeters(m)
  m.bag.food = 0
  m.vehicle = {
    item: '3.4',
    count: 1,
    at: 207,
    pocket: [{ item: 'food', count: 1, at: 0 }],
  }
  const start = reload(s)
  expect(plan(start).line).toContain('超市购物车')
  const next = reload(companionTurn(start))
  expect(next.team.ally.vehicle!.pocket).toBeUndefined()
  expect(next.team.ally.bag.food).toBe(1)
  expect(start.team.ally.bag.food).toBe(0)
  start.mode = 'stay'
  expect(companionTurn(start).team.ally.vehicle!.pocket).toHaveLength(1)
})
test('contact with a cart removes run and charge from player options across reload', () => {
  const s = expedition(110, 'michigan')
  s.team.player.vehicle = { at: 207, item: '3.4', count: 1 }
  const p = s.population!
  p.list.push({ id: p.next++, cell: s.player, kind: 8, born: 1 })
  const b = reload(act(s, { type: 'engage', id: 1 }))
  expect(b.battle).toBeDefined()
  expect(options(b).filter((t) => ['run', 'charge'].includes(t.key))).toEqual(
    [],
  )
  expect(act(b, { type: 'combat', round: 1, target: 1, move: 'run' })).toBe(b)
})
test('long Michigan expedition stays deterministic after reloading every step with a loaded sled', () => {
  function trip(load: boolean) {
    let s = expedition(110, 'michigan')
    s.team.player.vehicle = {
      at: 207,
      item: '3.2',
      count: 1,
      pocket: [{ at: 0, count: 1, item: '39.0' }],
    }
    s.mode = 'follow'
    const home = baseFor(s.player)
    const visited = new Set([home])
    for (let i = 0; i < 65 && status(s) === 'active'; i++) {
      const exits = neighbors[s.player]
        .filter((id) => terrainAt(id, s.mapSeed).passable && !visited.has(id))
        .sort((a, b) => dist(b, home) - dist(a, home))
      const next = s.battle
        ? act(s, {
            type: 'combat',
            round: s.battle.round,
            target: s.battle.target,
            move: 'withdraw',
          })
        : s.ap && exits.length
          ? act(s, { type: 'move', id: exits[0] })
          : act(s, { type: 'end' })
      expect(next).not.toBe(s)
      s = load ? reload(next) : next
      visited.add(s.player)
    }
    expect(visited.size).toBeGreaterThan(20)
    return s
  }
  expect(trip(true)).toEqual(trip(false))
})
