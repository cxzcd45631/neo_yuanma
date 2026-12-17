import { test, expect } from 'vitest'
import { expedition, saveSchema, teamSight, type Game } from './state'
import { sourceAt, populationHour, wildCell, type Individual } from './population'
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
import { roam, detects } from './wild'
import { dist, regions, terrainAt } from './world'
test('grazing, uninterrupted rest and movement advance identically after reload', () => {
  const s = expedition(19, 'michigan')
  const cell = regions.michigan.find(
    (t) => terrainAt(t.id, 19).terrain === 4 && wildCell(t.id),
  )!.id
  const p = s.population!
  const restCell = regions.michigan.find(
    (t) =>
      terrainAt(t.id, 19).terrain === 4 &&
      wildCell(t.id) &&
      t.id !== cell &&
      dist(t.id, s.player) > 3 &&
      dist(t.id, gate) > 3,
  )!.id
  for (const kind of [8, 1, 26])
    p.list.push({
      id: p.next++,
      kind,
      cell: kind === 1 ? restCell : kind === 26 ? gate : cell,
      born: 1,
      hunger: 6,
      fatigue: kind === 1 ? 145 : 0,
    })
  const copy = reload(s)
  roam(s)
  roam(copy)
  expect(reload(s)).toEqual(copy)
  expect(p.list[0].hunger).toBe(0)
  expect(p.list[1].nap).toBe(6)
  expect(dist(p.list[2].cell, gate)).toBeLessThanOrEqual(4)
  for (let i = 0; i < 6; i++) roam(s)
  expect(p.list[1].nap).toBeUndefined()
  expect(p.list[1].fatigue).toBe(0)
})
import { act } from './game'
import { put } from './scavenge'
test('two scavengers cannot claim the same supply, scout only reports visible occupants', () => {
  const s = expedition(16, 'michigan'),
    p = s.population!
  for (const kind of [2, 2])
    p.list.push({ id: p.next++, cell: s.player, kind, born: 1 })
  s.ground = []
  put(s, s.player, 'kit', 1)
  const look = act(s, { type: 'scout', cell: s.player, target: s.player })
  expect(look.log[0]).toContain('掠夺者')
  expect(look.population).toEqual(p)
  roam(s)
  expect(p.list.flatMap((c) => c.cargo ?? [])).toEqual(['kit'])
  expect(s.ground.some((g) => g.cell === s.player && g.item === 'kit')).toBe(
    false,
  )
  expect(reload(s)).toEqual(s)
})
import { standing, species } from './population'
test('greetings are local, affect the faction, and cannot be farmed after loading', () => {
  const s = expedition(16, 'michigan'),
    p = s.population!
  p.list.push({ id: p.next++, cell: s.player, kind: 2, born: 1 })
  const action = { type: 'greet', id: 1 } as const
  const n = reload(act(s, action))
  expect(standing(n.population!, 11)).toBe(1)
  expect(standing(n.population!, 1)).toBe(-100)
  expect(act(n, action)).toBe(n)
})
test('offscreen predation resolves once without revealing terrain', () => {
  const s = expedition(110, 'michigan'),
    p = s.population!
  for (const kind of [1, 8])
    p.list.push({ id: p.next++, cell: gate, kind, born: 1, hunger: 8 })
  roam(s)
  expect(p.list.map((c) => c.kind)).toEqual([1])
  expect(s.seen).not.toContain(gate)
  expect(reload(s)).toEqual(s)
})

test('a hostile player interrupts sleep while a neutral player leaves rest unchanged', () => {
  const s = expedition(16, 'michigan'), p = s.population!
  p.relations = { [species[1].faction]: -100 }
  p.list.push({ id: p.next++, cell: s.player, kind: 1, born: 1, fatigue: 145, nap: 7 })
  const copy = reload(s)
  roam(s)
  roam(copy)
  expect(reload(s)).toEqual(copy)
  expect(p.list[0].nap).toBeUndefined()
  expect(p.list[0].activity).not.toBe('休息')
  expect(p.list[0].fatigue).toBe(146)
  const quiet = expedition(16, 'michigan')
  quiet.population!.list.push({ id: quiet.population!.next++, cell: quiet.player, kind: 2, born: 1, fatigue: 145, nap: 7 })
  roam(quiet)
  expect(quiet.population!.list[0]).toMatchObject({ nap: 6, activity: '休息' })
})

test('a sleeping deer wakes for a colocated predator instead of resting through the encounter', () => {
  const s = expedition(110, 'michigan'), p = s.population!
  p.list.push({ id: p.next++, cell: gate, kind: 8, born: 1, fatigue: 145, nap: 7 })
  p.list.push({ id: p.next++, cell: gate, kind: 1, born: 1, hunger: 0 })
  roam(s)
  const deer = p.list.find((c) => c.kind === 8)!
  expect(deer.nap).toBeUndefined()
  expect(deer.activity).toBe('躲避')
  expect(deer.cell).not.toBe(gate)
  expect(reload(s)).toEqual(s)
})

function threatFixture(hidden: boolean, neutral = false) {
  const s = expedition(16, 'michigan'), p = s.population!
  if (!neutral) p.relations = { [species[2].faction]: -100 }
  const c: Individual = {
    id: p.next++, cell: s.player, kind: 2, born: 1,
    fatigue: neutral ? 0 : 145, hunger: 5, cargo: ['food' as const],
    ...(neutral ? {} : { nap: 7 }),
  }
  p.list.push(c)
  s.ground = []
  put(s, s.player, 'kit')
  if (hidden) {
    const local = s.camps!.cells[s.player]
    local.sites = [{ type: '2', factors: [1, 1, 1, 1, 1], gear: [] }]
  }
  return { s, c }
}

test('visible threats preempt eating and looting while hidden or neutral actors use survival actions', () => {
  const visible = threatFixture(false)
  const awake = { ...visible.c, nap: undefined }
  expect(detects(visible.s, awake, 'player')).toBe(true)
  const visibleReload = reload(visible.s)
  roam(visible.s)
  roam(visibleReload)
  expect(reload(visible.s)).toEqual(visibleReload)
  expect(visible.c.nap).toBeUndefined()
  expect(visible.c.activity).toBe('追踪')
  expect(visible.c.hunger).toBe(6)
  expect(visible.c.cargo).toEqual(['food'])
  expect(visible.s.ground.some((g) => g.item === 'kit')).toBe(true)

  const hidden = threatFixture(true)
  expect(detects(hidden.s, { ...hidden.c, nap: undefined }, 'player')).toBe(false)
  const hiddenReload = reload(hidden.s)
  roam(hidden.s)
  roam(hiddenReload)
  expect(reload(hidden.s)).toEqual(hiddenReload)
  expect(hidden.c.activity).toBe('觅食')
  expect(hidden.c.hunger).toBe(0)
  expect(hidden.c.cargo).toEqual([])
  expect(hidden.s.ground.some((g) => g.item === 'kit')).toBe(true)

  const neutral = threatFixture(false, true)
  roam(neutral.s)
  expect(neutral.c.activity).toBe('觅食')
  expect(neutral.c.hunger).toBe(0)
  expect(neutral.c.cargo).toEqual([])
  expect(neutral.s.ground.some((g) => g.item === 'kit')).toBe(true)
})

test('a visible deer is hunted before the predator eats carried food', () => {
  const s = expedition(110, 'michigan'), p = s.population!
  const predator: Individual = { id: p.next++, cell: gate, kind: 1, born: 1, hunger: 5, cargo: ['food' as const] }
  p.list.push(predator)
  p.list.push({ id: p.next++, cell: gate, kind: 8, born: 1 })
  const copy = reload(s)
  roam(s)
  roam(copy)
  expect(reload(s)).toEqual(copy)
  expect(p.list.map((c) => c.kind)).toEqual([1])
  expect(predator.activity).toBe('觅食')
  expect(predator.hunger).toBe(0)
  expect(predator.cargo).toEqual(['food'])
})
