import { expect, test } from 'vitest'
import { act } from './game'
import { plan } from './partner'
import { expedition, saveSchema, teamSight, type Game } from './state'
import { put, observe, siteRate, sites, generate } from './scavenge'
import { visitCamp } from './camp'
import { layout } from './inventory'
import {
  allTiles,
  baseFor,
  canStep,
  cryoHome,
  dist,
  gate,
  home,
  indexAt,
  michiganHome,
  michiganOffset,
  neighbors,
  regions,
  routes,
  terrainAt,
  viewport,
  visible,
} from './world'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const at = (x: number, y: number) => indexAt('michigan', x, y)!
test('original row-major indexes and the two legacy boards never overlap', () => {
  expect(michiganOffset).toBe(250)
  expect(regions.michigan).toHaveLength(12720)
  expect(at(20, 164) - michiganOffset).toBe(9860)
  expect(at(59, 211) - michiganOffset).toBe(12719)
  expect(at(60, 0)).toBeUndefined()
  expect(at(-1, 211)).toBeUndefined()
  expect(at(0, 212)).toBeUndefined()
  expect(at(0, 0)).toBe(michiganOffset)
  expect(at(57, 192)).toBe(gate)
  expect(allTiles[gate].terrain).toBe(17)
  expect(allTiles[at(25, 36)].terrain).toBe(36)
  expect(allTiles[at(14, 163)].terrain).toBe(31)
  expect(canStep(michiganHome, cryoHome, 5)).toBe(false)
  expect(baseFor(cryoHome)).toBe(cryoHome)
  expect(baseFor(at(15, 40))).toBe(michiganHome)
  expect(dist(home, michiganHome)).toBe(Infinity)
})
test('odd rows shift by 80 pixels, northeast and due north have different XML offsets', () => {
  expect(neighbors[michiganHome]).toEqual([
    at(20, 162),
    at(19, 163),
    at(20, 163),
    at(19, 165),
    at(20, 165),
    at(20, 166),
  ])
  expect(neighbors[at(0, 0)]).toEqual([at(0, 1), at(0, 2)])
  expect(neighbors[at(59, 211)]).toEqual([at(59, 209), at(59, 210)])
  expect(dist(michiganHome, at(21, 164))).toBe(2)
  expect(dist(michiganHome, at(21, 163))).toBe(3)
  expect(
    regions.michigan.every((t) =>
      neighbors[t.id].every(
        (i) => dist(t.id, i) === 1 && neighbors[i].includes(t.id),
      ),
    ),
  ).toBe(true)
  expect(visible(michiganHome, 6)).toContain(at(20, 162))
  expect(visible(michiganHome, 6)).not.toContain(at(18, 162))
  expect(canStep(at(57, 192), at(57, 190), 5)).toBe(false)
})
test('render windows and point picking stay local and agree on every board', () => {
  for (const id of [
    home,
    cryoHome,
    michiganHome,
    at(0, 0),
    at(59, 211),
    at(57, 191),
  ]) {
    const t = allTiles[id]
    const view = viewport(id, t.x - 400, t.y - 220, t.x + 400, t.y + 220, 1)
    expect(view.length).toBeLessThan(130)
    expect(view.map((v) => v.id)).toContain(id)
    expect(view.every((v) => v.region === t.region)).toBe(true)
    expect(viewport(id, t.x, t.y, t.x, t.y, 1).map((v) => v.id)).toEqual([id])
  }
})
test('randomization touches only template plains and is independent of survey rolls and other games', () => {
  const a = expedition(0, 'michigan'),
    b = expedition(110, 'michigan')
  const ids = regions.michigan.map((t) => t.id)
  const map = (seed: number) => ids.map((i) => terrainAt(i, seed).terrain)
  const initial = map(0)
  expect(initial).not.toEqual(map(110))
  expect(
    ids.every(
      (i, k) => allTiles[i].terrain === 4 || initial[k] === allTiles[i].terrain,
    ),
  ).toBe(true)
  expect(new Set(initial).size).toBe(30)
  expect(map(reload(a).mapSeed!)).toEqual(initial)
  expect(a.survey!.seed).not.toBe(a.mapSeed)
  expect(reload(b)).toEqual(b)
  expect(saveSchema.safeParse({ ...a, mapSeed: undefined }).success).toBe(false)
  expect(saveSchema.safeParse({ ...a, seen: [...a.seen, home] }).success).toBe(
    false,
  )
  expect(
    saveSchema.safeParse({ ...expedition(0, 'cryo'), mapSeed: 0 }).success,
  ).toBe(false)
})
test.each(['demo', 'cryo', 'michigan'] as const)(
  'camp stores, orders and floor ownership survive reloading %s',
  (region) => {
    let s = expedition(110, region)
    const origin = s.player
    put(s, origin, '33.0', 2)
    const id = s.seen.find(
      (i) =>
        i !== s.ally &&
        Number.isFinite(routes(s.ally, s.seen, s.mapSeed).cost[i]),
    )!
    s = act(s, { type: 'assign', id })
    s = act(s, {
      type: 'camp',
      actor: 'player',
      cell: origin,
      index: s.camps!.cells[origin].player,
      op: 'store',
      at: layout(s.team.player)!.find((t) => t.item === 'water')!.at,
      item: 'water',
    })
    expect(s.camps!.cells[origin].sites.some((c) => c.stash?.length)).toBe(true)
    const saved = reload(s)
    expect(saved.target).toEqual(id)
    expect(saved).toEqual(s)
    expect(plan(saved)).toEqual(plan(s))
    expect(saved.ground).toContainEqual({
      item: '33.0',
      cell: origin,
      count: 2,
    })
  },
)
test('the full map has its own one-time return and remembered route', () => {
  const s = expedition(110, 'michigan')
  const moved = reload(act(s, { type: 'move', id: at(20, 162) }))
  expect(moved.returnVisit).toBe('away')
  expect(
    routes(moved.player, moved.seen, moved.mapSeed).path(michiganHome),
  ).toEqual([michiganHome])
  expect(act(moved, { type: 'assign', id: gate })).toBe(moved)
  const pending = reload(act(moved, { type: 'move', id: michiganHome }))
  expect(pending.returnVisit).toBe('pending')
  const lab = reload(act(pending, { type: 'visit', choice: 'lab' }))
  expect(
    lab.camps!.cells[michiganHome].sites.filter((c) => c.type === '8'),
  ).toHaveLength(1)
  expect(lab.camps!.cells[cryoHome]).toBeUndefined()
  expect(act(lab, { type: 'visit', choice: 'lab' })).toBe(lab)
})
test('known routes scale to the full board, respect the walls and never cross unseen cells', () => {
  const seen = regions.michigan.map((t) => t.id)
  const route = routes(michiganHome, seen, 110)
  const path = route.path(gate)
  expect(path.at(-1)).toBe(gate)
  expect(path.reduce((total, id) => total + terrainAt(id, 110).cost, 0)).toBe(
    route.cost[gate],
  )
  expect(
    path.every((id, i) => canStep(path[i - 1] ?? michiganHome, id, 1)),
  ).toBe(true)
  expect(route.cost[at(57, 190)]).toBe(Infinity)
  expect(routes(michiganHome, [michiganHome, gate], 110).cost[gate]).toBe(
    Infinity,
  )
})
test('all generated terrain variants with camps and initial finds produce valid saves', () => {
  const s = expedition(110, 'michigan')
  const sample = new Map<number, number>()
  for (const t of regions.michigan) {
    const actual = terrainAt(t.id, s.mapSeed)
    if (actual.passable) sample.set(actual.terrain, t.id)
  }
  for (const id of sample.values()) {
    if (!s.seen.includes(id)) s.seen.push(id)
    visitCamp(s, id)
    observe(s, [id])
    expect(s.camps!.cells[id].sites.length).toBeGreaterThan(0)
  }
  expect(reload(s)).toEqual(s)
  expect(Object.keys(sites)).toHaveLength(15)
  expect(generate(581, () => 0)).toMatchObject({ '103.12': 1, '103.13': 1 })
  expect(generate(580, () => 0)).toMatchObject({ '103.7': 1 })
})
test('DMC suppression gates location rolls but not ground generation; failed checks do not advance the refresh date', () => {
  const s = expedition(5, 'michigan')
  expect(siteRate(gate)).toBe(0)
  expect(siteRate(michiganHome)).toBe(1)
  const id = at(52, 192)
  expect(siteRate(id)).toBe(0.25)
  expect(teamSight(s).has(id)).toBe(false)
  s.seen.push(id)
  observe(s, [id], () => 0.99)
  const first = s.survey!.cells[id]
  const original = structuredClone(s.ground)
  expect(first.pending).toBe(true)
  observe(s, [id], () => 0)
  expect(first.pending).toBeUndefined()
  expect(s.ground).toEqual(original)
  first.locations = []
  s.turn = 12
  observe(s, [id], () => 0.9)
  expect(first.updated).toBe(1)
  let count = 0
  observe(s, [id], () => (++count === 1 ? 0 : 0.9))
  expect(count).toBe(12)
  expect(first.updated).toBe(12)
  expect(first.locations).toHaveLength(0)
  expect(reload(s)).toEqual(s)
})
