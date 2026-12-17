import { test, expect } from 'vitest'
import { act } from './game'
import { expedition, saveSchema, type Game, parts } from './state'
import {
  endurance,
  readTrail,
  stride,
  fieldHour,
  leaveTrail,
  personalSight,
} from './fieldwork'
import { campStats } from './camp'
import { home, terrainAt, gate, neighbors, michiganHome } from './world'
import { preview } from './craft'
import { chances, lockpicks, resolveSite, available, put } from './scavenge'
import { receive } from './inventory'
import { advanceIllness } from './illness'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const field = (player: Parameters<typeof expedition>[2] = {}) => {
  const s = expedition(110, 'demo', player)
  s.mode = 'stay'
  s.turn = 6
  return s
}
const run = { type: 'run', cell: home } as const
const hide = { type: 'hide', cell: home } as const

test('a sprint spends a reserve per hex, uses the actual terrain and regenerates from unspent AP', () => {
  const s = field()
  const id = neighbors[home].find((i) => terrainAt(i).cost === 1)!
  const ready = reload(act(s, run))
  expect(stride(ready).cost).toBe(0.5)
  expect(act(ready, run).running).toBeUndefined()
  const moved = reload(act(ready, { type: 'move', id }))
  expect(moved.ap).toBe(4.5)
  expect(moved.team.player.rest!.debt).toBe(4)
  expect(moved.running).toBeUndefined()
  expect(moved.reserve).toBe(0)
  expect(act(moved, { ...run, cell: id })).toBe(moved)
  expect(readTrail(moved, id)).toBe('你')
  moved.ap = 0.25
  const next = reload(act(moved, { type: 'end' }))
  expect(endurance(next).left).toBe(0.25)
  expect(endurance(act(next, { type: 'end' })).left).toBe(1)
})
test('fitness, load, combined hiding and running affect the moving actor only', () => {
  const s = field({ player: ['91.6', '91.2'] })
  expect(endurance(s).max).toBe(3)
  const ready = reload(act(act(s, hide), run))
  expect(ready.ap).toBe(4)
  expect(
    campStats(ready, 'player').concealment - campStats(s, 'player').concealment,
  ).toBeCloseTo(0.5)
  expect(campStats(ready, 'ally')).toEqual(campStats(s, 'ally'))
  expect(stride(ready).cost).toBe(1.5)
  expect(stride(ready, 'ally').cost).toBe(1)
  const moved = reload(act(ready, { type: 'move', id: 70 }))
  expect(moved.ap).toBe(4 - 1.5 * terrainAt(70).cost)
  expect(moved.reserve).toBe(2)
  expect(moved.running).toBe(true)
  moved.team.player.bag.food = 400
  expect(endurance(moved).max).toBe(0)
  expect(stride(moved).running).toBe(false)
  const frail = field({ player: ['96.11'] })
  expect(endurance(frail).left).toBe(0.5)
  expect(stride(act(frail, hide)).visibility).toBe(-0.25)
})
test('running through the last partial AP does not create debt or double the movement cost', () => {
  const s = field()
  s.ap = 0.1
  expect(act(s, hide)).toBe(s)
  const moved = reload(act(act(s, run), { type: 'move', id: 70 }))
  expect(moved.ap).toBe(0)
  expect(moved.reserve).toBe(0)
  expect(act(moved, { type: 'end' }).reserve).toBe(0)
})
test('only visible cells can be scouted and a stale command never spends AP or rerolls loot', () => {
  const s = expedition(31, 'michigan')
  const before = structuredClone(s.survey)
  const spy = { type: 'scout', cell: michiganHome, target: gate } as const
  expect(act(s, spy)).toBe(s)
  const target = personalSight(s, 'player').find((i) => i !== s.player)!
  const result = reload(act(s, { ...spy, target }))
  expect(result.ap).toBe(4)
  expect(result.survey).toEqual(before)
  expect(result.seen).toEqual(s.seen)
  expect(result.log[0]).toContain('侦察')
  expect(act(s, { ...spy, target, cell: home })).toBe(s)
  expect(act(s, { type: 'cover', cell: michiganHome })).toBe(s)
})
test('a weaker trail keeps the previous owner, rain doubles decay and covering uses tracking skill', () => {
  const s = field({ player: ['91.5'] })
  leaveTrail(s, 'ally', home, 3)
  leaveTrail(s, 'player', home, 1)
  const t = s.trails![home]
  expect(readTrail(s, home)).toBe('小尾')
  const covered = reload(act(s, { type: 'cover', cell: home }))
  expect(covered.ap).toBe(4)
  expect(covered.trails![home].strength).toBeCloseTo(t.strength * 0.1)
  const plain = field()
  plain.trails = structuredClone(s.trails)
  expect(
    act(plain, { type: 'cover', cell: home }).trails![home].strength,
  ).toBeCloseTo(t.strength * 0.5)
  const before = t.strength
  s.weather!.precip = '下雨'
  fieldHour(s)
  expect(t.strength).toBeCloseTo(before - 2)
  fieldHour(s)
  expect(s.trails).toBeUndefined()
  expect(saveSchema.safeParse({ ...s, trails: { [gate]: t } }).success).toBe(
    false,
  )
})
test('mechanical parts and lock skill craft a tool, actual lock picking only needs the tool', () => {
  const s = field({ player: ['91.13'] })
  s.ground = []
  put(s, home, 'parts', 8)
  const p = preview(s, 'picks')
  expect(p.error).toBeUndefined()
  const novice = structuredClone(s)
  delete novice.team.player.skills
  expect(act(novice, p.action)).toBe(novice)
  const made = reload(act(s, p.action))
  expect(made.ap).toBe(4.5)
  expect(made.ground).toEqual([{ cell: home, item: '41.0', count: 1 }])
  expect(parts(made)).toBe(0)
  const id = novice.survey!.nextId++
  novice.survey!.cells[home].locations = [{ id, type: '103.10' }]
  expect(available(novice, home)).toEqual([])
  expect(act(novice, { type: 'scavenge', site: id })).toBe(novice)
  receive(novice.team.player, '41.0', 0.1)
  const unlock = { at: lockpicks(novice, 'player')[0].at, life: 0.1 }
  const action = { type: 'scavenge', site: id, options: { unlock } } as const
  expect(
    act(novice, { ...action, options: { unlock: { ...unlock, life: 1 } } }),
  ).toBe(novice)
  const searched = reload(act(novice, action))
  expect(searched.ap).toBe(4)
  expect(lockpicks(searched, 'player')).toHaveLength(0)
  expect(searched.log[0]).toContain('撬锁器已损坏')
  expect(act(searched, action)).toBe(searched)
})
test('a booby trap cuts the actual opener, trap skill removes the risk', () => {
  const s = field({ player: ['91.11'] })
  const id = s.survey!.nextId++
  s.survey!.cells[home].locations = [{ id, type: '103.10' }]
  receive(s.team.player, '41.0')
  const unlock = { at: lockpicks(s, 'player')[0].at, life: 1 }
  const cautious = structuredClone(s)
  const options = { unlock, skills: ['91.11' as const] }
  expect(chances('103.10', home, s.turn, options).accident).toBe(0)
  expect(
    resolveSite(cautious, 'player', id, 1, () => 0, options),
  ).not.toContain('诡雷')
  expect(cautious.team.player.wounds).toBeUndefined()
  expect(resolveSite(s, 'player', id, 1, () => 0, { unlock })).toContain('诡雷')
  expect(s.team.player.wounds![0].cut).toBeCloseTo(0.3)
  expect(lockpicks(reload(s), 'player')[0].durability).toBe(0.9)
})
test('black mold affects the searcher for one hour and changes sleep quality', () => {
  const s = field()
  const quality = campStats(s, 'player').quality
  const id = s.survey!.nextId++
  s.survey!.cells[home].locations = [{ id, type: '103.7' }]
  const seq = [0, 0.99, 0.99]
  expect(resolveSite(s, 'player', id, 1, () => seq.shift()!)).toContain(
    '鼻敏感',
  )
  expect(reload(s).team.player.illness!.immune).toBeCloseTo(0.85)
  expect(campStats(s, 'player').quality).toBeCloseTo(quality - 0.35)
  expect(s.team.ally.illness).toBeUndefined()
  advanceIllness(s.team.player, () => 0.9)
  expect(s.team.player.illness).toBeUndefined()
})
test.each(['25.0', '25.1', '25.2', '25.3'])(
  'using regional resource %s leaves the source and its yield on the right tile',
  (ref) => {
    const s = field()
    const cell = s.survey!.cells[home]
    s.ground = []
    cell.loose = { [ref]: 1 }
    const collect = { type: 'gatherResource', ref, cell: home } as const
    expect(act(s, { ...collect, cell: s.ally })).toBe(s)
    expect(act(s, { ...collect, ref: '25.4' })).toBe(s)
    const next = reload(act(s, collect))
    expect(next.ap).toBe(s.ap)
    const loose = next.survey!.cells[home].loose
    expect(loose[ref]).toBe(1)
    if (ref === '25.3') {
      expect(
        next.ground
          .filter((g) => g.cell === home)
          .reduce((n, g) => n + g.count, 0),
      ).toBe(20)
      expect(loose['13.1']).toBe(1)
    } else {
      const wet = next.ground.find((t) => t.item === 'water')?.count ?? 0
      expect(wet + (loose['98.2'] ?? 0)).toBe(6)
    }
    expect(next.survey!.cells[home].locations).toEqual(cell.locations)
  },
)
