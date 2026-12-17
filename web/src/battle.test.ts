import { expect, test } from 'vitest'
import { expedition, saveSchema, type Game } from './state'
import { act } from './game'
const load = (g: Game) => saveSchema.parse(JSON.parse(JSON.stringify(g)))
function start(kind = 2) {
  const s = expedition(110, 'michigan')
  const p = s.population!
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
test('range and stale rounds guard all costs, repeated actions agree after reload', () => {
  const s = start(),
    a = { type: 'combat', target: 1, round: 1, move: 'punch' } as const
  expect(act(s, a)).toBe(s)
  const step = act(s, { ...a, move: 'advance' })
  expect(step.battle!.range).toBe(s.battle!.range - 1)
  expect(act(load(step), a)).toEqual(step)
  expect(act(load(s), { ...a, move: 'advance' })).toEqual(step)
})
test('ranged shots consume the correct loose round and wear down the held weapon', () => {
  const s = start()
  const m = s.team.player
  m.hands = [{ at: 20, item: '30.1', count: 1 }]
  const action = { type: 'combat', target: 1, round: 1, move: '20-41' } as const
  expect(act(s, action)).toBe(s)
  expect(receive(m, '10.10')).toBe(true)
  expect(options(s).find((o) => o.key === '20-41')?.reason).toBeUndefined()
  const n = load(act(s, action))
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
