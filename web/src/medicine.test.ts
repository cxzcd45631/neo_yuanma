import { expect, test } from 'vitest'
import { act } from './game'
import { bodyStats } from './body'
import { exposeTo } from './illness'
import { receive } from './inventory'
import { eventTreasure } from './scavenge'
import { expedition, saveSchema, type Game } from './state'
import { field, scavengingData } from './content.json'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const end = { type: 'end' } as const
function start() {
  const s = expedition(65)
  s.mode = 'stay'
  s.ally = s.player
  s.ground = []
  return s
}
function dose(item: '55.1' | '55.3' | '55.4') {
  return { type: 'care', from: 'ally', to: 'player', part: 0, item } as const
}

test('prescription pain medicine stacks its two XML effects, then tapers after four hours', () => {
  let s = start()
  exposeTo(s.team.player, [607])
  receive(s.team.ally, '55.1')
  receive(s.team.ally, '55.1')
  const action = dose('55.1')
  s = reload(act(s, action))
  expect(s.team.player.illness?.effects.map((t) => t.id)).toEqual([607, 169, 171])
  expect(bodyStats(s.team.player).pain).toBe(0)
  expect(act(s, action)).toBe(s)
  expect(s.team.ally.layout!.find((t) => t.item === '55.1')?.count).toBe(1)
  for (let i = 0; i < 4; i++) s = reload(act(s, end))
  expect(s.team.player.illness?.effects.map((t) => t.id)).toEqual([607, 170, 172])
  expect(act(s, action)).toBe(s)
  s = reload(act(s, end))
  expect(s.team.player.illness?.effects.map((t) => t.id)).toEqual([607])
  expect(bodyStats(s.team.player).pain).toBeCloseTo(0.3)
})

test('antibiotic removes only listed infections, restores their immune debt and lasts twelve hours', () => {
  let continuous = start()
  exposeTo(continuous.team.player, [40, 48, 198])
  receive(continuous.team.ally, '55.4')
  receive(continuous.team.ally, '55.4')
  continuous = reload(act(continuous, dose('55.4')))
  expect(continuous.team.player.illness?.effects).toEqual([
    { id: 82, left: 12, count: 1 },
  ])
  expect(continuous.team.player.illness?.immune).toBe(1)
  expect(act(continuous, dose('55.4'))).toBe(continuous)
  expect(continuous.team.ally.layout!.find((t) => t.item === '55.4')?.count).toBe(1)
  let resumed = reload(continuous)
  for (let i = 0; i < 12; i++) {
    continuous = act(continuous, end)
    resumed = reload(act(resumed, end))
  }
  expect(resumed).toEqual(continuous)
  expect(resumed.team.player.illness).toBeUndefined()
})

test('original nested tables 324 and 325 keep six doses inside each bottle', () => {
  const s = start()
  expect(eventTreasure(s, 324, () => 0)).toEqual({ '11.5': 1 })
  expect(eventTreasure(s, 325, () => 0)).toEqual({ '11.6': 1 })
  expect(s.ground).toHaveLength(2)
  expect(s.ground).toContainEqual({
    cell: s.player,
    item: '11.5',
    count: 1,
    pocket: [{ at: 0, item: '55.4', count: 6 }],
  })
  expect(s.ground).toContainEqual({
    cell: s.player,
    item: '11.6',
    count: 1,
    pocket: [{ at: 0, item: '55.1', count: 6 }],
  })
  expect(s.ground.some((t) => t.item === '55.1' || t.item === '55.4')).toBe(false)
  expect(reload(s)).toEqual(s)
})

test('medicine projections and ordinary bottle loot remain source-driven', () => {
  expect(field.medicine['55.4']).toEqual({
    add: [82],
    cures: [40, 41, 42, 48, 49, 198, 199, 200],
    active: [82],
  })
  expect(scavengingData.containerLoot).toMatchObject({
    '11.5': 21,
    '11.6': 146,
    '11.7': 145,
  })
  expect(scavengingData.cargo['55.1'].name).toBe('橙色药片')
  expect(scavengingData.cargo['55.4'].name).toBe('白色药片')
  expect(scavengingData.possessions['18.5']).toEqual([546])
})
