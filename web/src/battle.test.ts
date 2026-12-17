import { expect, test } from 'vitest'
import { expedition, saveSchema, type Game } from './state'
import { act } from './game'
const load = (g: Game) => saveSchema.parse(JSON.parse(JSON.stringify(g)))
function start(kind = 2, count = 1) {
  const s = expedition(110, 'michigan')
  const p = s.population!
  for (let i = 0; i < count; i++)
    p.list.push({ id: p.next++, cell: s.player, kind, born: 1 })
  return act(s, { type: 'engage', id: 1 })
}
test('contact locks exploration, survives reload and rejects dangling combatants', () => {
  const s = start()
  expect(s.battle!.range).toBeGreaterThanOrEqual(3)
  expect(s.battle!.range).toBeLessThan(10)
  expect(load(s)).toEqual(s)
  expect(act(s, { type: 'end' })).toBe(s)
  const exit = {
    type: 'combat',
    move: 'withdraw',
    target: 1,
    round: 1,
  } as const
  expect(act(s, { ...exit, target: 2 })).toBe(s)
  const n = load(act(s, exit))
  expect(n.battle).toBeUndefined()
  expect(act(n, exit)).toBe(n)
  s.population!.list = []
  expect(saveSchema.safeParse(s).success).toBe(false)
})
import { receive, layout } from './inventory'
import { options } from './battle'
import { species } from './population'
test('range and stale rounds guard all costs, repeated actions agree after reload', () => {
  const s = start(),
    a = { type: 'combat', target: 1, round: 1, move: 'punch' } as const
  expect(act(s, a)).toBe(s)
  const step = act(s, { ...a, move: 'advance' })
  expect(step.battle!.range).toBe(s.battle!.range - 1)
  expect(act(load(step), a)).toEqual(step)
  expect(act(load(s), { ...a, move: 'advance' })).toEqual(step)
})
test('ranged shots consume a loaded round, not loose backpack ammo, and wear the held weapon', () => {
  const s = start()
  const m = s.team.player
  m.hands = [{ at: 20, item: '30.1', count: 1 }]
  const action = { type: 'combat', target: 1, round: 1, move: '20-41' } as const
  expect(act(s, action)).toBe(s)
  expect(receive(m, '10.10')).toBe(true)
  expect(options(s).find((o) => o.key === '20-41')?.reason).toContain('弹匣')
  const loaded = load(act(s, { type: 'reload', slot: 20, ammo: '10.10', round: 1 }))
  expect(loaded.team.player.hands![0].pocket).toEqual([{ item: '10.10', at: 0, count: 1 }])
  expect(options(loaded).find((o) => o.key === '20-41')?.reason).toBeUndefined()
  const n = load(act(loaded, action))
  expect(n.team.player.hands![0].pocket).toBeUndefined()
  expect(layout(n.team.player)?.some((t) => t.item === '10.10')).toBe(false)
  expect(n.team.player.hands![0].durability).toBe(0.99)
})
test('defeat moves cargo once, harvest is local and single use', () => {
  const s = start(8)
  s.ground = []
  const c = s.population!.list[0]
  c.trauma = 0.999
  c.nap = 1
  c.cargo = ['parts']
  s.battle!.range = 1
  const n = load(act(s, { type: 'combat', move: 'punch', target: 1, round: 1 }))
  expect(n.battle).toBeUndefined()
  expect(n.population!.list).toHaveLength(0)
  expect(n.ground.map((g) => g.item)).toEqual(['parts'])
  const a = { type: 'harvest', id: 1 } as const
  expect(act(n, a)).toBe(n)
  expect(receive(n.team.player, '86.6')).toBe(true)
  const g = load(act(n, a))
  expect(g.ground.find((t) => t.item === '101.6')?.count).toBe(3)
  expect(act(g, a)).toBe(g)
})
test('combat time rolls into world time exactly once at 100 rounds', () => {
  const s = start()
  s.population!.rounds = 99
  const n = load(
    act(s, { type: 'combat', move: 'withdraw', target: 1, round: 1 }),
  )
  expect(n.turn).toBe(2)
  expect(n.population!.rounds).toBe(0)
})

test('multiple enemies retain independent ranges and target switches do not spend a round', () => {
  const s = start(2, 2)
  expect(s.battle?.participants).toEqual([1, 2])
  const first = s.battle!.range
  const second = s.battle!.ranges!['2']
  const change = { type: 'target', id: 2, round: 1 } as const
  const n = load(act(s, change))
  expect(n.battle).toMatchObject({ target: 2, range: second, round: 1 })
  expect(n.battle!.ranges!['1']).toBe(first)
  expect(act(n, change)).toBe(n)
  expect(act(n, { ...change, round: 2 })).toBe(n)
  const back = load(act(n, { type: 'target', id: 1, round: 1 }))
  expect(back.battle).toMatchObject({ target: 1, range: first, round: 1 })
  back.population!.list = back.population!.list.filter((c) => c.id === 1)
  expect(saveSchema.safeParse(back).success).toBe(false)
})

test('other hostiles approach on their own range without moving the current target', () => {
  const s = start(2, 2)
  s.population!.list[0].nap = 1
  s.population!.relations = { [species[2].faction]: -100 }
  s.battle!.ranges!['2'] = 8
  const n = load(act(s, { type: 'combat', move: 'dodge', target: 1, round: 1 }))
  expect(n.battle!.ranges!['2']).toBe(6)
  expect(n.battle!.log[0]).toContain('另一名')
  expect(n.battle!.target).toBe(1)
})

test('defeating one of several enemies drops its cargo once and continues with the next', () => {
  const s = start(2, 2)
  s.ground = []
  for (const c of s.population!.list) {
    c.trauma = 0.999
    c.nap = 1
    c.cargo = [c.id === 1 ? 'parts' : 'kit']
  }
  s.battle!.range = 1
  s.battle!.ranges!['2'] = 1
  const n = load(act(s, { type: 'combat', move: 'punch', target: 1, round: 1 }))
  expect(n.battle).toMatchObject({ target: 2, range: 1, round: 2 })
  expect(n.population!.list.map((c) => c.id)).toEqual([2])
  expect(n.ground.map((g) => g.item)).toEqual(['parts'])
  const done = load(act(n, { type: 'combat', move: 'punch', target: 2, round: 2 }))
  expect(done.battle).toBeUndefined()
  expect(done.population!.list).toHaveLength(0)
  expect(done.ground.map((g) => g.item)).toEqual(['parts', 'kit'])
  expect(act(done, { type: 'combat', move: 'punch', target: 2, round: 2 })).toBe(done)
})

test.each([20, 21, 66])('a valid %i-person battle remains serializable without dropping anyone', (count) => {
  const s = start(2, count)
  expect(s.battle?.participants).toHaveLength(count)
  expect(s.population!.list).toHaveLength(count)
  expect(load(s)).toEqual(s)
})

test('current-target range and its independent record stay synchronized and old dual values migrate once', () => {
  const s = start(2, 2)
  s.battle!.range = 8
  s.battle!.ranges!['1'] = 8
  const n = load(act(s, { type: 'combat', move: 'advance', target: 1, round: 1 }))
  expect(n.battle!.ranges!['1']).toBe(n.battle!.range)
  expect(load(n)).toEqual(n)
  n.battle!.ranges!['1'] = n.battle!.range + 2
  const repaired = load(n)
  expect(repaired.battle!.ranges!['1']).toBe(repaired.battle!.range)
  expect(load(repaired)).toEqual(repaired)
})

test('a truce with one neutral combatant does not bypass the remaining hostile', () => {
  const s = expedition(110, 'michigan')
  const p = s.population!
  p.list.push(
    { id: 1, cell: s.player, kind: 1, born: 1 },
    { id: 2, cell: s.player, kind: 2, born: 1 },
  )
  p.next = 3
  p.relations = { [species[1].faction]: -100, [species[2].faction]: 0 }
  const engaged = act(s, { type: 'engage', id: 1 })
  const neutral = act(engaged, { type: 'target', id: 2, round: 1 })
  const n = load(act(neutral, { type: 'combat', move: 'truce', target: 2, round: 1 }))
  expect(n.battle).toBeDefined()
  expect(n.battle).toMatchObject({ target: 1, participants: [1], round: 2 })
  expect(n.battle!.ranges!['1']).toBe(n.battle!.range)
  expect(n.population!.list.map((c) => c.id)).toEqual([1, 2])
  expect(n.battle!.log[0]).toContain('其他参战者仍在')
  expect(load(n)).toEqual(n)
})
