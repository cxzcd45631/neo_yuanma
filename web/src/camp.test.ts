import { expect, test } from 'vitest'
import { campStats, currentCamp, visitCamp, type CampAction } from './camp'
import { act } from './game'
import { campTypes } from './content.json'
import { layout, receive } from './inventory'
import { carried } from './load'
import { tickRest, wakeChance } from './rest'
import { put } from './scavenge'
import {
  expedition,
  initial,
  refreshExploration,
  saveSchema,
  type Game,
} from './state'
import { home, tiles } from './world'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function start() {
  const s = expedition(12)
  s.mode = 'stay'
  s.survey!.seed = 10
  return s
}
const here = { type: 'camp', actor: 'player', cell: home, index: 0 } as const
const deploy: CampAction = { ...here, op: 'deploy', item: '14.1', from: 'pack' }
const take: CampAction = {
  ...here,
  op: 'remove',
  item: '14.1',
  at: 0,
  to: 'pack',
}

test('terrain camp tables roll independently of ordinary treasure and persist on return', () => {
  const s = start()
  const seed = s.survey!.seed
  for (const t of tiles.filter((t) => t.passable)) {
    visitCamp(s, t.id)
    const { sites, player, ally } = s.camps!.cells[t.id]
    expect(player).toBe(sites.length - 1)
    expect(ally).toBe(player)
    const ids = sites.map((c) => c.type)
    if (t.terrain === 5) {
      expect([2, 3]).toContain(ids.length)
      expect(ids.every((i) => ['1', '3', '4'].includes(i))).toBe(true)
    } else if (t.terrain === 12) {
      expect(ids).toHaveLength(2)
      expect(ids.every((i) => ['1', '7', '9'].includes(i))).toBe(true)
    } else expect(ids).toEqual(['1'])
    const prev = structuredClone(s.camps!.cells[t.id])
    visitCamp(s, t.id)
    expect(s.camps!.cells[t.id]).toEqual(prev)
  }
  expect(s.survey!.seed).toBe(seed)
})
test('baseline, randomized camp and XML maximum produce different recovery', () => {
  const r = { debt: 35, hours: 0 }
  tickRest(r)
  expect(r.debt).toBe(30)
  const s = start(),
    site = currentCamp(s, 'player')!
  expect(campTypes[site.type].name).toBe('区域的暗处')
  expect(campStats(s, 'player').quality).toBeGreaterThan(0.74)
  expect(campStats(s, 'player').quality).toBeLessThan(0.87)
  site.factors[4] = 1
  s.team.player.rest!.debt = 35
  const nap = reload(act(s, { type: 'sleep' }))
  expect(nap.team.player.rest).toEqual({ debt: 31.3, hours: 1 })
  expect(wakeChance(nap.team.player.rest!, 0.74)).toBeCloseTo(0.26)
  expect(act(nap, { type: 'end' })).toEqual(act(reload(nap), { type: 'end' }))
})
test('poor sleep can immediately wake either actor, with one hour spent', () => {
  const s = start()
  s.survey!.seed = 7
  // Isolate the original refill/needs assertions from exposure.
  s.weather!.temp = 99
  s.team.player.rest!.debt = 35
  s.team.ally.rest = { debt: 35, hours: 0 }
  const next = reload(act(s, { type: 'sleep' }))
  expect(next.turn).toBe(2)
  expect(next.ap).toBe(4)
  expect(next.team.player.rest!.hours).toBeNull()
  expect(next.team.ally.rest!.hours).toBeNull()
  expect(next.log).toContain('你难以入睡。')
  expect(next.log).toContain('小尾难以入睡。')
})
test('selection is remembered per actor per hex, including identical camp definitions', () => {
  const s = start()
  const forest = tiles.find((t) => t.terrain === 5)!
  s.player = s.ally = forest.id
  s.turn = 6
  refreshExploration(s)
  const old = currentCamp(s, 'ally')!
  const change = { ...here, cell: forest.id, op: 'select' } as const
  const changed = act(s, change)
  expect(changed.ap).toBe(s.ap)
  expect(currentCamp(changed, 'player')).toEqual(
    s.camps!.cells[forest.id].sites[0],
  )
  expect(currentCamp(changed, 'ally')).toEqual(old)
  expect(act(changed, change)).toBe(changed)
  expect(act(changed, { ...change, index: 9 })).toBe(changed)
  expect(act(changed, deploy)).toBe(changed)
  const quality = campStats(changed, 'player').quality
  const away = act(changed, { type: 'move', id: forest.id + 1 })
  expect(away.player).not.toBe(forest.id)
  expect(currentCamp(away, 'player')).not.toEqual(
    currentCamp(changed, 'player'),
  )
  const back = act(reload(away), { type: 'move', id: forest.id })
  expect(back.player).toBe(forest.id)
  expect(campStats(back, 'player').quality).toBe(quality)
  expect(reload(back).camps).toEqual(away.camps)
})
test('camp gear leaves pack weight, stays on its tile, applies once and can be reclaimed', () => {
  const s = start()
  const before = campStats(s, 'player').quality
  const empty = carried(s.team.player).weight
  expect(receive(s.team.player, '14.1')).toBe(true)
  const placed = reload(act(s, deploy))
  expect(carried(placed.team.player).weight).toBe(empty)
  expect(act(placed, deploy)).toBe(placed)
  expect(campStats(placed, 'player').quality).toBeCloseTo(before + 0.1)
  const away = act(placed, { type: 'move', id: 85 })
  expect(away.player).toBe(85)
  expect(campStats(away, 'player').bonus).toBe(0)
  expect(act(away, take)).toBe(away)
  const back = act(reload(away), { type: 'move', id: home })
  expect(campStats(back, 'player').bonus).toBe(0.1)
  const packed = reload(act(back, take))
  expect(campStats(packed, 'player').quality).toBe(before)
  expect(layout(packed.team.player)!.some((g) => g.item === '14.1')).toBe(true)
  expect(act(packed, take)).toBe(packed)
})
test('ground and camp share nonstackable sleep condition 107, alarms stack', () => {
  const s = start()
  put(s, home, '14.0')
  put(s, home, '14.1')
  put(s, home, '2.1', 2)
  expect(campStats(s, 'player')).toMatchObject({ bonus: 0.1, alert: 0.6 })
  const next = act(s, { ...deploy, from: 'ground' })
  expect(next.ground.some((g) => g.item === '14.1')).toBe(false)
  expect(campStats(reload(next), 'player')).toMatchObject({
    bonus: 0.1,
    alert: 0.6,
  })
  const ground = act(next, { ...take, to: 'ground' })
  expect(ground.ground.find((g) => g.item === '14.1')?.count).toBe(1)
})
test('a full pack or sleeping character cannot retrieve gear, bad saves are rejected', () => {
  const s = start()
  receive(s.team.player, '14.1')
  const full = act(s, deploy)
  while (receive(full.team.player, 'parts')) {
    /* fill grid */
  }
  expect(act(full, take)).toBe(full)
  full.team.player.rest!.debt = 35
  const nap = act(full, { type: 'sleep' })
  expect(act(nap, { ...take, to: 'ground' })).toBe(nap)
  const site = currentCamp(full, 'player')!
  site.gear.push({ ...site.gear[0] })
  expect(saveSchema.safeParse(full).success).toBe(false)
  site.gear.pop()
  site.factors[1] = 1.01
  expect(saveSchema.safeParse(full).success).toBe(false)
})
test('old saves migrate without shifting loot or hunger, classic stays unchanged', () => {
  const s = start()
  delete s.camps
  const restored = reload(s)
  expect(restored.survey).toEqual(s.survey)
  expect(restored.team).toEqual(s.team)
  expect(currentCamp(restored, 'player')?.type).toBe('1')
  expect(reload(restored)).toEqual(restored)
  const classic = initial()
  expect(act(classic, deploy)).toBe(classic)
  expect(reload(classic)).toEqual(classic)
})
test('same-name camps keep independent gear and map marks survive a reload', () => {
  const s = start()
  s.player = 73
  s.turn = 6
  s.camps!.seed = 370
  refreshExploration(s)
  const cell = s.camps!.cells[73]
  expect(cell.sites.map((c) => c.type)).toEqual(['4', '4', '4'])
  expect(new Set(cell.sites.map((c) => c.factors[4])).size).toBe(3)
  const action = { ...here, cell: 73, op: 'select' } as const
  const selected = act(s, action)
  expect(selected.camps!.cells[73].marked).toBe(true)
  expect(receive(selected.team.player, '14.1')).toBe(true)
  const placed = act(selected, { ...deploy, cell: 73 })
  const other = act(placed, { ...action, index: 1 })
  expect(campStats(other, 'player').bonus).toBe(0)
  const back = act(reload(other), action)
  expect(campStats(back, 'player').bonus).toBe(0.1)
  const cleared = reload(act(back, { ...action, op: 'mark' }))
  expect(cleared.camps!.cells[73].marked).toBeUndefined()
  expect(cleared.ap).toBe(s.ap)
  expect(currentCamp(cleared, 'player')!.gear).toHaveLength(1)
})
test('manual wake and ally recovery use the current camp even after a reload', () => {
  const s = start()
  s.camps!.cells[home].sites[0].factors[4] = 1
  s.team.player.rest = { debt: 35, hours: 1 }
  s.ap = 0
  s.survey!.seed = 7
  const awake = act(reload(s), { type: 'wake' })
  expect(awake.turn).toBe(s.turn)
  expect(awake.team.player.rest!.hours).toBeNull()
  awake.ally = home
  awake.team.ally.rest = { debt: 35, hours: 0 }
  awake.survey!.seed = 10
  const next = act(awake, { type: 'end' })
  expect(next.team.ally.rest).toEqual({ debt: 31.3, hours: 1 })
})
