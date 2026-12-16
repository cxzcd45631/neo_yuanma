import { expect, test } from 'vitest'
import { act } from './game'
import { campStats, currentCamp } from './camp'
import { receive } from './inventory'
import { plan } from './partner'
import { put } from './scavenge'
import { settle } from './survival'
import {
  expedition,
  initial,
  saveSchema,
  status,
  refreshExploration,
  type Game,
} from './state'
import {
  expose,
  safeRange,
  sampleWeather,
  temperatureBand,
  thermal,
  weatherAt,
  type Weather,
} from './weather'

function field() {
  const s = expedition(12)
  s.mode = 'stay'
  return s
}
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const dry: Weather = {
  temp: 75,
  precipChance: 25,
  cloudChance: 40,
  sky: '晴朗',
  precip: null,
  seed: 1,
}
const wet: Weather = { ...dry, sky: '多云', precip: '下雨' }

test('January midnight and July noon use the XML extrema, not browser local time', () => {
  const sample = (month: number, hour: number) =>
    sampleWeather(new Date(Date.UTC(2064, month, 1, hour)), () => 0.5)
  expect(sample(0, 0)).toMatchObject({
    temp: 8,
    precipChance: 50,
    cloudChance: 80,
    sky: '多云',
    precip: null,
  })
  expect(sample(0, 12).temp).toBe(25)
  expect(sample(6, 0).temp).toBe(58)
  expect(sample(6, 12)).toMatchObject({
    temp: 80,
    precipChance: 30,
    cloudChance: 20,
    sky: '少部多云',
    precip: null,
  })
  expect([5, 32, 60, 75, 85, 95, 96].map(temperatureBand)).toEqual([
    '极寒',
    '上冻',
    '寒冷',
    '凉爽',
    '温暖',
    '炎热',
    '炙热',
  ])
})
test('only changed sky flags reroll after 85% smoothing, precipitation forces cloud', () => {
  const rolls = [0.5, 0.5, 0.5, 0.1, 0.9, 0.2, 0.2, 0.5, 0.5]
  const result = sampleWeather(
    new Date(Date.UTC(2064, 6, 1, 12)),
    () => rolls.shift()!,
    dry,
  )
  expect(rolls).toHaveLength(0)
  expect(result).toEqual({
    temp: 75.75,
    precipChance: 25.75,
    cloudChance: 37,
    sky: '多云',
    precip: '下毛毛细雨',
  })
  const winter = sampleWeather(new Date(Date.UTC(2064, 0, 1)), () => 0.1)
  expect(winter.precip).toBe('下冰雹')
})
test('75 F with dry, rain and -5 shelter reproduces three distinct hourly results', () => {
  const shelter = { wet: -5, min: 0, max: 0, insulation: 0 }
  expect(safeRange(98.6, false, false, shelter)).toEqual({ low: 82, high: 110 })
  expect(safeRange(98.6, true, false)).toEqual({ low: 97, high: 125 })
  expect(safeRange(98.6, true, false, shelter)).toEqual({ low: 92, high: 120 })
  expect(expose(98.6, dry, false)).toBeCloseTo(97.835015, 5)
  expect(expose(98.6, wet, false)).toBeCloseTo(95.666988, 5)
  expect(expose(98.6, wet, false, shelter)).toBeCloseTo(96.481638, 5)
  expect(expose(98.6, dry, false, shelter)).toBe(expose(98.6, dry, false))
})
test('exposure caps cooling threshold at current core, recovery stops at normal unless overheated', () => {
  expect(expose(74, dry, false)).toBeCloseTo(76.16)
  expect(expose(98, { ...dry, temp: 82 }, false)).toBe(98.6)
  expect(expose(98.6, { ...dry, temp: 110 }, false)).toBeCloseTo(100.76)
  expect(expose(101, { ...dry, temp: 125 }, false)).toBeCloseTo(102.16)
  expect(safeRange(94, false, true).low).toBe(92)
  expect(
    [68, 68.1, 82.1, 90.1, 96.1, 100, 102, 106, 108.6].map(
      (t) => thermal(t).id,
    ),
  ).toEqual([9, 10, 11, 12, 63, 570, 13, 14, 15])
})
test('actual camp switch changes only its occupant and cannot reroll weather or retroactively change core', () => {
  const s = field()
  s.player = s.ally = 73
  refreshExploration(s)
  s.weather = wet
  s.camps!.cells[73] = {
    player: 0,
    ally: 0,
    sites: ['1', '4'].map((type) => ({
      type: type as '1' | '4',
      factors: [1, 1, 1, 1, 1],
      gear: [],
    })),
  }
  const next = act(s, {
    type: 'camp',
    op: 'select',
    actor: 'player',
    index: 1,
    cell: 73,
  })
  expect(next.weather).toEqual(wet)
  expect(next.team).toEqual(s.team)
  const t = reload(next)
  settle(t)
  expect(t.team.player.core).toBeCloseTo(96.481638, 5)
  expect(t.team.ally.core).toBeCloseTo(95.666988, 5)
  expect(thermal(t.team.ally.core).id).toBe(12)
  expect(t.log.join('')).toContain('小尾的体温状态变为「颤抖」')
})
test('a ground or deployed sleeping bag protects once, does not follow a moving actor', () => {
  const s = field()
  put(s, s.player, '14.0')
  put(s, s.player, '14.1')
  const t = act(s, {
    type: 'camp',
    op: 'deploy',
    actor: 'player',
    cell: s.player,
    index: 0,
    item: '14.1',
    from: 'ground',
  })
  const gear = campStats(t, 'player')
  expect(gear).toMatchObject({ min: -45, insulation: -2.5 })
  expect(safeRange(98.6, false, true, gear).low).toBe(52)
  expect(expose(98.6, { ...dry, temp: 12 }, true, gear)).toBeCloseTo(
    98.6 + 1.5 * (1 - Math.E),
  )
  expect(campStats(act(t, { type: 'move', id: 85 }), 'player').min).toBe(0)
})
test('one global hour samples one weather reading for both actors, preview and reload do not advance it', () => {
  const s = field(),
    before = structuredClone(s)
  plan(s)
  campStats(s, 'player')
  expect(s).toEqual(before)
  const next = act(s, { type: 'end' })
  expect(next.weather).toEqual(weatherAt(2, s.weather!))
  expect(next.team.player.core).toBe(
    expose(98.6, next.weather!, false, campStats(s, 'player')),
  )
  expect(next.team.ally.core).toBe(next.team.player.core)
  expect(act(reload(next), { type: 'end' })).toEqual(act(next, { type: 'end' }))
})
test('new cold level modifies the next refill for both actors; shivering changes fatigue and sleep', () => {
  const s = field()
  s.weather = { ...dry, temp: 42 }
  s.team.player.core = s.team.ally.core = 90.2
  const quality = campStats(s, 'player').quality
  const walk = act(s, { type: 'move', id: 72 })
  expect(walk.team.player.rest!.debt).toBe(1.25)
  const cold = act(s, { type: 'end' })
  expect(thermal(cold.team.player.core).id).toBe(11)
  expect(campStats(cold, 'player').quality - quality).toBeCloseTo(0.35)
  expect(cold.ap).toBe(4)
  expect(plan(cold).ap).toBe(4)
  const next = reload(act(cold, { type: 'end' }))
  expect(next.ap).toBe(3)
  expect(plan(next).ap).toBe(3)
})
test('sleeping exposure, extra thirst in heat, critical cold and lethal outcomes persist', () => {
  const s = field()
  s.weather = dry
  s.team.player.rest = { debt: 35, hours: 0 }
  s.ap = 0
  s.team.ally.core = 101
  settle(s)
  expect(s.team.player.core).toBeCloseTo(95.666988)
  expect(s.team.ally.debt!.water).toBe(1.25)
  for (const [core, temp] of [
    [68.2, 30],
    [108, 130],
  ]) {
    const t = field()
    t.weather = { ...dry, temp }
    t.team.ally.core = core
    settle(t)
    expect(status(reload(t))).toBe('lost')
    expect(t.team.player.health).toBe(100)
    expect(t.team.ally.health).toBe(0)
    expect(act(t, { type: 'end' })).toBe(t)
  }
})
test('legacy survey migration creates weather without consuming survey or camp draws; classic is unchanged', () => {
  const s = field()
  delete s.weather
  delete s.team.player.core
  delete s.team.ally.core
  const t = reload(s)
  expect(t.team.player.core).toBe(98.6)
  expect(t.team.ally.core).toBe(98.6)
  expect(t.survey).toEqual(s.survey)
  expect(t.camps).toEqual(s.camps)
  expect(reload(t)).toEqual(t)
  expect(reload(initial())).toEqual(initial())
  expect(
    saveSchema.safeParse({ ...t, weather: wet, team: s.team }).success,
  ).toBe(false)
  expect(
    saveSchema.safeParse({ ...t, weather: { ...wet, sky: '晴朗' } }).success,
  ).toBe(false)
  expect(
    saveSchema.safeParse({ ...t, weather: { ...wet, temp: 30 } }).success,
  ).toBe(false)
  expect(currentCamp(t, 'player')).toEqual(currentCamp(s, 'player'))
})

test('cold AP penalties stack with weight and thirst and recede on warming', () => {
  const s = field()
  s.team.player.core = 81
  s.team.player.debt!.water = 24
  for (let i = 0; i < 36; i++) expect(receive(s.team.player, '86.9')).toBe(true)
  s.team.ally.core = 81
  s.weather = { ...dry, temp: 93 }
  settle(s)
  expect(s.team.player.debt!.moves).toBe(-4)
  expect(s.team.ally.debt!.moves).toBe(-2)
  expect(s.team.ally.core).toBeCloseTo(83.16)
  settle(s)
  expect(s.team.ally.debt!.moves).toBe(-1)
})
test('shivering can prolong sleep; fully rested actors wake before exposure', () => {
  const s = field()
  s.turn = 10
  s.ap = 0
  s.weather = { ...dry, temp: 85 }
  s.team.player.rest = { hours: 7, debt: 1 }
  s.team.player.core = 92
  const restored = reload(s)
  expect(restored.team.player.rest!.hours).toBe(7)
  restored.team.player.core = 98.6
  restored.team.player.rest!.hours = 6
  currentCamp(restored, 'player')!.type = '12'
  settle(restored)
  expect(restored.team.player.rest!.hours).toBeNull()
  expect(restored.team.player.core).toBe(98.6)
})
