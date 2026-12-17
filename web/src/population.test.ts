import { test, expect } from 'vitest'
import { expedition, saveSchema, teamSight, type Game } from './state'
import { sourceAt, populationHour, wildCell } from './population'
import { indexAt, michiganHome, gate } from './world'
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
test('population migrates once, follows weighted sources and spawns outside sight', () => {
  const s = expedition(110, 'michigan')
  delete s.population
  const a = reload(s),
    b = reload(a)
  expect(sourceAt(indexAt('michigan', 28, 2)!, 0.9).nCreatureID).toBe(1)
  expect(sourceAt(gate, 0).nCreatureID).toBe(14)
  expect(wildCell(indexAt('michigan', 26, 102)!)).toBe(false)
  for (const g of [a, b]) {
    g.turn = 4
    populationHour(g, teamSight(g))
  }
  expect(a.population!.list.length).toBeGreaterThan(0)
  expect(
    a.population!.list.every(
      (c) => !teamSight(a).has(c.cell) && wildCell(c.cell),
    ),
  ).toBe(true)
  expect(reload(a)).toEqual(b)
  a.population!.list.push(a.population!.list[0])
  expect(saveSchema.safeParse(a).success).toBe(false)
  expect(expedition(110, 'cryo').population).toBeUndefined()
})
test('timed patrols stay in sight and expire offscreen without reusing ids', () => {
  const s = expedition(0, 'michigan')
  const p = s.population!
  p.list.push({ id: p.next++, cell: michiganHome, kind: 14, born: 1 })
  s.turn = 9
  populationHour(s, teamSight(s))
  expect(p.list).toHaveLength(1)
  p.list[0].cell = gate
  populationHour(s, teamSight(s))
  expect(p.list).toHaveLength(0)
  expect(reload(s).population!.next).toBe(2)
})
