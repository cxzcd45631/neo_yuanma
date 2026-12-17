import { expect, test } from 'vitest'
import { act } from './game'
import { bodyStats } from './body'
import { exposeTo } from './illness'
import { receive } from './inventory'
import { eventTreasure, pickupIssue } from './scavenge'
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

test('prescription pain medicine resets both XML timers without stacking effects', () => {
  let s = start()
  exposeTo(s.team.player, [607])
  receive(s.team.ally, '55.1')
  receive(s.team.ally, '55.1')
  const action = dose('55.1')
  s = reload(act(s, action))
  expect(s.team.player.illness?.effects.map((t) => t.id)).toEqual([607, 169, 171])
  expect(bodyStats(s.team.player).pain).toBe(0)
  s = reload(act(s, end))
  expect(s.team.player.illness?.effects.slice(1).map((t) => t.left)).toEqual([3, 3])
  s = reload(act(s, action))
  expect(s.team.player.illness?.effects.slice(1)).toEqual([
    { id: 169, left: 4, count: 1 },
    { id: 171, left: 4, count: 1 },
  ])
  expect((s.team.ally.layout ?? []).some((t) => t.item === '55.1')).toBe(false)
  for (let i = 0; i < 4; i++) s = reload(act(s, end))
  expect(s.team.player.illness?.effects.map((t) => t.id)).toEqual([607, 170, 172])
  expect(act(s, action)).toBe(s)
  s = reload(act(s, end))
  expect(s.team.player.illness?.effects.map((t) => t.id)).toEqual([607])
  expect(bodyStats(s.team.player).pain).toBeCloseTo(0.3)
})

test('antibiotic cures listed infections and a repeated dose resets twelve hours', () => {
  let continuous = start()
  exposeTo(continuous.team.player, [40, 48, 198])
  receive(continuous.team.ally, '55.4')
  receive(continuous.team.ally, '55.4')
  continuous = reload(act(continuous, dose('55.4')))
  expect(continuous.team.player.illness?.effects).toEqual([
    { id: 82, left: 12, count: 1 },
  ])
  expect(continuous.team.player.illness?.immune).toBe(1)
  let resumed = reload(continuous)
  for (let i = 0; i < 3; i++) {
    continuous = act(continuous, end)
    resumed = reload(act(resumed, end))
  }
  expect(resumed).toEqual(continuous)
  expect(continuous.team.player.illness?.effects[0].left).toBe(9)
  continuous = reload(act(continuous, dose('55.4')))
  resumed = reload(act(resumed, dose('55.4')))
  expect(continuous.team.player.illness?.effects).toEqual([
    { id: 82, left: 12, count: 1 },
  ])
  expect(continuous.team.player.illness?.immune).toBe(1)
  expect((continuous.team.ally.layout ?? []).some((t) => t.item === '55.4')).toBe(false)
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

test('mixed table 234 nests water and 0 or 5 to 13 antibiotic doses without duplicates', () => {
  for (const count of [0, 5, 10, 13]) {
    const s = start()
    const rolls = count
      ? [0, 0, 0, 0, 0, 0, 0, (count - 5) / 8]
      : [0.99]
    const finds = eventTreasure(s, 234, () => (count ? rolls.shift() ?? 0 : 0.99))
    expect(finds).toEqual({ bottle2: 1, '11.5': 1 })
    expect(s.ground).toHaveLength(2)
    expect(s.ground.find((t) => t.item === 'bottle2')?.count).toBe(1)
    const bottle = s.ground.find((t) => t.item === '11.5')
    expect(bottle?.pocket?.reduce((n, t) => n + t.count, 0) ?? 0).toBe(count)
    if (count === 13)
      expect(bottle?.pocket).toEqual([
        { at: 0, item: '55.4', count: 10 },
        { at: 1, item: '55.4', count: 3 },
      ])
    expect(s.ground.some((t) => t.item === '55.4' || t.item === 'water')).toBe(false)
    expect(s.survey!.cells[s.player].loose['55.4']).toBeUndefined()
    expect(s.survey!.cells[s.player].loose['98.1']).toBeUndefined()
    expect(reload(s)).toEqual(s)
  }
  expect(scavengingData.suppressed).toContain(234)
  expect(scavengingData.filledBottles).toContain(234)
  expect(scavengingData.medicinePacks[234]).toEqual({ bottle: '11.5', dose: '55.4' })
})

test('a nested 13-dose bottle survives extraction, transfer, use and reloads', () => {
  let s = start()
  const rolls = [0, 0, 0, 0, 0, 0, 0, 1]
  eventTreasure(s, 234, () => rolls.shift() ?? 0)
  expect(pickupIssue(s, 'player', '11.5')).toBeUndefined()
  s = reload(act(s, { type: 'pickup', actor: 'player', item: '11.5' }))
  let bottle = s.team.player.layout!.find((t) => t.item === '11.5')!
  expect(bottle.pocket?.reduce((n, t) => n + t.count, 0)).toBe(13)
  s = reload(
    act(s, {
      type: 'container',
      route: { root: { at: bottle.at, item: '11.5' }, inside: [] },
      actor: 'player',
      item: '55.4',
      at: 0,
      to: 'pack',
    }),
  )
  bottle = s.team.player.layout!.find((t) => t.item === '11.5')!
  expect(bottle.pocket?.reduce((n, t) => n + t.count, 0)).toBe(12)
  expect(s.team.player.layout!.some((t) => t.item === '55.4')).toBe(true)
  s = reload(act(s, { type: 'transfer', from: 'player', item: '55.4' }))
  s = reload(act(s, { type: 'care', from: 'ally', to: 'player', part: 0, item: '55.4' }))
  expect(s.team.player.illness?.effects).toEqual([{ id: 82, left: 12, count: 1 }])
  expect((s.team.ally.layout ?? []).some((t) => t.item === '55.4')).toBe(false)
  bottle = s.team.player.layout!.find((t) => t.item === '11.5')!
  expect(bottle.pocket?.reduce((n, t) => n + t.count, 0)).toBe(12)
  expect(s.ground.some((t) => t.item === '55.4')).toBe(false)
})

test('medicine projections and ordinary bottle loot remain source-driven', () => {
  expect(field.medicine['55.4']).toEqual({
    add: [82],
    cures: [40, 41, 42, 48, 49, 198, 199, 200],
    active: [82],
    reset: [true],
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
