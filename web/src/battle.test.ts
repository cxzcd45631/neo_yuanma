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
