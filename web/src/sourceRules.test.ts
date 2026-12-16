import { expect, test } from 'vitest'
import { clock, periodAt } from './clock'
import { act } from './game'
import { companionTurn, plan } from './partner'
import { type Game, initial, saveSchema, refreshExploration } from './state'
import { visible, home, turnBudget, tiles } from './world'

test('ordinary turns advance one hour from the XML start date and roll over at midnight', () => {
  expect(clock(1).date.toISOString()).toBe('2064-09-14T06:00:00.000Z')
  expect(clock(18)).toMatchObject({ day: 1, hour: 23 })
  expect(clock(19)).toMatchObject({ day: 2, hour: 0, label: '夜晚' })
  expect(clock(25).date.toISOString()).toBe('2064-09-15T06:00:00.000Z')
  expect(Array.from({ length: 24 }, (_, h) => periodAt(h))).toEqual([
    5, 5, 5, 5, 5, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 4, 5, 5,
  ])
})
test('the two barefoot entries apply one penalty after the initial turn', () => {
  const s = initial()
  expect(s.ap).toBe(5)
  expect(act(s, { type: 'end' })).toMatchObject({ turn: 2, ap: 4 })
})
test('one remaining move allows an expensive adjacent step but never a jump or an ocean crossing', () => {
  const s = { ...initial(), player: 72, turn: 4, ap: 1 }
  expect(tiles[73].cost).toBe(2)
  expect(act(s, { type: 'move', id: 70 })).toBe(s)
  const forest = act(s, { type: 'move', id: 73 })
  expect(forest).toMatchObject({ ap: 0, player: 73 })
  expect(act(forest, { type: 'move', id: 72 })).toBe(forest)
  const coast = { ...s, player: 2 }
  expect(act(coast, { type: 'move', id: 1 })).toBe(coast)
})
test('ring visibility uses target light, terrain obstructions and map boundaries', () => {
  expect(visible(home, 1)).toEqual([84, 71, 72, 85, 97, 83, 70])
  expect(visible(home, 4)).toEqual([
    84, 71, 72, 85, 97, 83, 70, 58, 59, 73, 86, 99, 98, 110, 96, 95, 82,
  ])
  expect(visible(home, 17)).toEqual([84, 70])
  expect(visible(0, 4)).toEqual([0, 1, 13, 15, 14, 26])
})
test('entering an unlit forest limits movement until daylight, including on a new turn', () => {
  const s = act(initial(), { type: 'move', id: 72 })
  expect(s.seen).not.toContain(73)
  const dark = act(s, { type: 'move', id: 73 })
  expect(dark).toMatchObject({ player: 73, ap: 1 })
  expect(dark.seen).toContain(73)
  expect(act(dark, { type: 'end' }).ap).toBe(1)
  expect(act({ ...dark, turn: 3 }, { type: 'end' }).ap).toBe(4)
  expect(act({ ...s, turn: 4 }, { type: 'move', id: 73 }).ap).toBe(2)
})
test('the team remembers explored terrain after nightfall and reload', () => {
  let s: Game = { ...initial(), turn: 13, mode: 'stay' }
  refreshExploration(s)
  expect(s.seen).toContain(58)
  for (let i = 0; i < 4; i++) s = act(s, { type: 'end' })
  const restored = saveSchema.parse(JSON.parse(JSON.stringify(s)))
  expect(restored.turn).toBe(17)
  expect(restored.seen).toContain(58)
  expect(visible(restored.player, restored.turn)).not.toContain(58)
  expect(restored.ap).toBe(1)
})
test('the companion cannot identify supplies out of sight and stops after spending the last point', () => {
  const s = { ...initial(), turn: 4 }
  refreshExploration(s)
  s.team.ally.bag.water = 0
  expect(s.seen).toContain(82)
  s.turn = 17
  expect(turnBudget(s.ally, s.turn)).toBe(1)
  expect(plan(s).id).not.toBe(82)
  const ordered = act(s, { type: 'assign', id: 82 })
  expect(ordered.target).toBe(82)
  expect(plan(ordered).line).not.toContain('饮用水')
  const moved = companionTurn(ordered)
  expect(moved.ally).toBe(home)
  expect(moved.target).toBe(82)
  expect(moved.searched).toHaveLength(0)
})
