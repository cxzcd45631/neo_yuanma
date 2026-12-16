import { test, expect } from 'vitest'
import { act } from './game'
import { expedition, saveSchema, refreshExploration, type Game } from './state'
import {
  available,
  chances,
  generate,
  observe,
  resolveSite,
  sites,
  put,
} from './scavenge'
import { tiles, home, visible, routes, AP } from './world'
import { plan, companionTurn } from './partner'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const plain = tiles.find((t) => t.terrain === 4)!.id
const forest = tiles.find((t) => t.terrain === 5)!.id
function stream(...values: number[]) {
  return () => {
    if (!values.length) throw Error('unexpected draw')
    return values.shift()!
  }
}
test('terrain 4 and encounter 42 reference the correct XML tables and encounter', () => {
  expect(tiles[plain]).toMatchObject({
    groundTable: 1,
    initialTable: 579,
    hourlyTable: 29,
  })
  expect(sites['103.8']).toMatchObject({ id: 57, loot: 48, chance: 0.15 })
  expect(generate(579, () => 0.1)).toEqual({})
  expect(generate(579, () => 0.099)).toEqual({ '103.8': 1 })
  expect(generate(29, () => 0.001)).toEqual({})
  expect(generate(29, () => 0.0009)).toEqual({ '103.8': 1 })
})
test('comma groups are independent, pipe alternatives exclusive, nested amounts rounded', () => {
  expect(generate(1, stream(0.17))).toEqual({})
  expect(generate(1, stream(0.1, 0.5, 0.01, 0, 0.02, 0.9))).toEqual({
    '7.0': 1,
    '9.0': 2,
  })
  expect(generate(45, stream(0.2, 0.9, 0.1, 0.2, 0.2))).toEqual({ '98.1': 2 })
  expect(generate(727, () => 0)).toEqual({ '103.2': 2 })
  expect(generate(727, () => 0.999)).toEqual({ '103.10': 5 })
})
test('first visibility, repeated visits, hourly catch-up, cap and save do not regenerate ground', () => {
  const s = expedition(1)
  s.seen.push(plain)
  observe(s, [plain], stream(0.01, 0, 0.9, 0, 0, 0))
  const c = s.survey!.cells[plain]
  expect(c.locations).toHaveLength(1)
  expect(s.ground.filter((g) => g.cell === plain)).toEqual([
    { cell: plain, item: 'water', count: 1 },
  ])
  const saved = reload(s)
  observe(s, [plain], stream())
  expect(s).toEqual(saved)
  s.turn++
  observe(s, [plain], () => 0)
  expect(c.locations).toHaveLength(2)
  s.turn += 350
  let rolls = 0
  observe(s, [plain], () => {
    rolls++
    return 0.8
  })
  expect(rolls).toBe(300)
  s.turn += 10
  observe(s, [plain], () => 0)
  expect(c.locations).toHaveLength(5)
  expect(s.ground).toEqual(saved.ground)
  expect(reload(s)).toEqual(s)
})
test('site IDs prevent double spending, out-of-cell, missing AP and demo search are rejected', () => {
  const s = expedition(55)
  const site = available(s, home)[0].id
  const action = { type: 'scavenge', site } as const
  const moved = act(s, { type: 'move', id: 70 })
  expect(act(moved, action)).toBe(moved)
  const exhausted = { ...s, ap: 0 }
  expect(act(exhausted, action)).toBe(exhausted)
  expect(act(s, { type: 'search' })).toBe(s)
  const next = act(s, action)
  expect(next.ap).toBe(s.ap - 1)
  expect(next.survey!.cells[home].loose['26.4']).toBe(1)
  expect(next).toEqual(act(reload(s), action))
  const saved = reload(next)
  expect(act(saved, action)).toBe(saved)
  expect(available(s, home)).toHaveLength(1)
})
test('night light scales loot down and hazards up', () => {
  const day = chances('103.6', forest, 6),
    night = chances('103.6', forest, 18)
  expect(day).toEqual({ loot: 0.5, accident: 0.15, alert: 0.25 })
  expect(night.loot).toBeLessThan(day.loot)
  expect(night.accident).toBeGreaterThan(day.accident)
  expect(night.alert).toBeGreaterThan(day.alert)
})
test('accident, miss and success each consume just the selected forest location', () => {
  const s = expedition(10)
  s.player = forest
  s.turn = 6
  refreshExploration(s)
  const cell = s.survey!.cells[forest]
  const attempt = (...values: number[]) => {
    const id = s.survey!.nextId++
    cell.locations.push({ id, type: '103.6' })
    const n = cell.locations.length
    const result = resolveSite(s, 'player', id, 1, stream(...values))
    expect(cell.locations).toHaveLength(n - 1)
    return result
  }
  expect(attempt(0, 0, 0)).toContain('意外')
  expect(attempt(0.9, 0.5, 0.9)).toContain('没有')
  const before =
    s.ground.find((g) => g.cell === forest && g.item === 'water')?.count ?? 0
  expect(attempt(0.9, 0.49, 0.2, 0.9, 0.9, 0.9, 0.9, 0.9)).toContain(
    '饮用水 ×2',
  )
  expect(
    s.ground.find((g) => g.cell === forest && g.item === 'water')?.count,
  ).toBe(before + 2)
  expect(s.team.player.bag.water).toBe(2)
  expect(reload(s)).toEqual(s)
})
test('locked location cannot consume AP and stale or duplicate locations fail save validation', () => {
  const s = expedition(9)
  const c = s.survey!.cells[home]
  c.locations[0].type = '103.10'
  expect(act(s, { type: 'scavenge', site: c.locations[0].id })).toBe(s)
  c.locations.push({ ...c.locations[0] })
  expect(saveSchema.safeParse(s).success).toBe(false)
  c.locations.pop()
  c.updated++
  expect(saveSchema.safeParse(s).success).toBe(false)
})
test('local planning is pure, cannot see remote supplies and assignment uses the same site once', () => {
  const s = expedition(4)
  s.seen = tiles.filter((t) => t.passable).map((t) => t.id)
  observe(s, s.seen)
  const id = s.seen.find(
    (i) =>
      !visible(s.ally, s.turn).includes(i) &&
      Number.isFinite(routes(s.ally, s.seen).cost[i]),
  )!
  const before = plan(s)
  put(s, id, 'parts', 3)
  const snapshot = structuredClone(s)
  expect(plan(s)).toEqual(before)
  expect(s).toEqual(snapshot)
  s.target = home
  const next = companionTurn(s)
  expect(next.ap).toBe(s.ap)
  expect(next.target).toBeNull()
  expect(available(next, home)).toEqual([])
  expect(next.survey!.cells[home].loose['26.4']).toBe(1)
  expect(reload(next)).toEqual(next)
})
test('companion keeps assignment when movement used the full turn budget', () => {
  const s = expedition(7)
  s.seen = tiles.filter((t) => t.passable).map((t) => t.id)
  observe(s, s.seen)
  const target = s.seen.find(
    (i) => routes(s.ally, s.seen).cost[i] === AP && available(s, i).length,
  )!
  expect(target).toBeDefined()
  s.ground = []
  s.target = target
  const first = companionTurn(s)
  expect(first.target).toBe(target)
  expect(first.ally).toBe(target)
  expect(available(first, target)).toEqual(available(s, target))
  expect(available(companionTurn(first), target).length).toBe(
    available(s, target).length - 1,
  )
})

test('ordinary XML drops stack, transfer and stay on the ground after dropping and reloading', () => {
  const s = expedition(20)
  const item = '86.6'
  const total = s.ground.find((g) => g.cell === home && g.item === item)!.count
  expect(total).toBeGreaterThanOrEqual(5)
  let next = s
  for (let i = 0; i < total; i++)
    next = act(next, { type: 'pickup', actor: 'player', item })
  expect(act(next, { type: 'pickup', actor: 'player', item })).toBe(next)
  const stacks = next.team.player.layout!.filter((t) => t.item === item)
  expect(stacks[0].count).toBe(5)
  expect(stacks.length).toBe(Math.ceil(total / 5))
  expect(next.team.player.bag).toEqual(s.team.player.bag)
  const pass = reload(
    act(next, { type: 'transfer', from: 'player', item, at: stacks[0].at }),
  )
  expect(
    pass.team.player.layout!.find((t) => t.at === stacks[0].at)?.count,
  ).toBe(4)
  const at = pass.team.ally.layout!.find((t) => t.item === item)!.at
  const drop = reload(act(pass, { type: 'drop', actor: 'ally', item, at }))
  expect(
    drop.ground.find((g) => g.cell === s.ally && g.item === item)?.count,
  ).toBe(
    (s.ground.find((g) => g.cell === s.ally && g.item === item)?.count ?? 0) +
      1,
  )
  expect(drop.team.ally).toEqual(s.team.ally)
  expect(
    drop.team.player
      .layout!.filter((t) => t.item === item)
      .reduce((sum, t) => sum + t.count, 0),
  ).toBe(total - 1)
})
test('all supported terrain drops remain valid across many seeded starts and turns', () => {
  for (let seed = 0; seed < 12; seed++) {
    const s = expedition(seed)
    s.seen = tiles.filter((t) => t.passable).map((t) => t.id)
    observe(s, s.seen)
    expect(reload(s)).toEqual(s)
    const next = act(s, { type: 'end' })
    expect(next.turn).toBe(2)
    expect(reload(next)).toEqual(next)
  }
})
