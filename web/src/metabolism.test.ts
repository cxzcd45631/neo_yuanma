import { test, expect } from 'vitest'
import { act } from './game'
import { layout, receive, type ItemKey } from './inventory'
import { stage, nextStage, effect, updateMeters } from './metabolism'
import { generate } from './scavenge'
import {
  actors,
  expedition,
  initial,
  saveSchema,
  status,
  type Actor,
  type Game,
} from './state'

function start() {
  const s = expedition(123)
  // Isolate the original refill/needs assertions from exposure.
  s.weather!.temp = 99
  s.mode = 'stay'
  return s
}
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function setDebt(s: Game, a: Actor, food: number, water: number) {
  const m = s.team[a]
  Object.assign(m.debt!, { food, water })
  updateMeters(m)
}
function use(s: Game, actor: Actor, item: ItemKey) {
  const at = layout(s.team[actor])!.find((t) => t.item === item)!.at
  return act(s, { type: 'use', actor, item, at })
}
test('each elapsed hour advances both debts once, never spends player rations automatically', () => {
  let s = start()
  for (let i = 1; i <= 19; i++) {
    s.weather!.temp = 99
    s = act(s, { type: 'end' })
    expect(s.turn).toBe(i + 1)
    expect(s.team.player.debt).toEqual({ food: i, water: i, moves: 0 })
    expect(s.team.player.bag.water).toBe(2)
    expect(s.team.ally.debt!.water).toBe(i < 19 ? i : 15)
    expect(s.team.ally.bag.water).toBe(i < 19 ? 1 : 0)
    s = reload(s)
  }
})
test('thresholds include the boundary; the active modifiers are cumulative', () => {
  for (const [key, hours, ids] of [
    ['water', [0, 18, 24, 36, 72], [105, 62, 30, 31, 32]],
    ['food', [0, 42, 56, 84, 168], [104, 5, 4, 3, 2]],
  ] as const) {
    hours.forEach((h, i) => {
      if (i) expect(stage(key, h - 0.5).id).toBe(ids[i - 1])
      expect(stage(key, h)).toMatchObject({
        id: ids[i],
        fatal: i === 4,
        moves: [0, 0, -1, -2, 0][i],
      })
    })
  }
})
test('refill precedes status changes, persists on reload and is clamped to one point', () => {
  const s = start()
  setDebt(s, 'player', 55, 23)
  const first = reload(act(s, { type: 'end' }))
  expect(first.ap).toBe(4)
  const second = act(first, { type: 'end' })
  expect(second.ap).toBe(2)
  const drink = use(second, 'player', 'water')
  expect(drink.ap).toBe(2)
  expect(drink.team.player.debt!.moves).toBe(-2)
  expect(act(reload(drink), { type: 'end' }).ap).toBe(3)
  setDebt(s, 'player', 84, 36)
  expect(act(s, { type: 'end' }).ap).toBe(1)
})
for (const actor of actors) {
  test(
    actor + ' drinks and eats from own stacks at zero AP; soup leaves a shell',
    () => {
      const s = start()
      setDebt(s, actor, 45, 25)
      s.ap = 0
      const m = s.team[actor]
      const at = layout(m)!.find((t) => t.item === 'food')!.at
      const drink = use(s, actor, 'water')
      expect(drink.team[actor].debt!.water).toBe(21)
      expect(drink.team[actor].bag.water).toBe(m.bag.water - 1)
      const next = reload(use(drink, actor, 'food'))
      expect(next.team[actor].debt).toMatchObject({ food: 41, water: 19 })
      expect(next.team[actor].bag.food).toBe(0)
      expect(layout(next.team[actor])).toContainEqual({
        at,
        item: '32.1',
        count: 1,
      })
      expect(next.ap).toBe(0)
      expect(act(next, { type: 'use', actor, at, item: 'food' })).toBe(next)
      expect(use(next, actor, '32.1')).toBe(next)
      expect(s.team[actor].bag.food).toBe(1)
    },
  )
}
test('negative debt is clamped at turn end, not before the hourly cost', () => {
  const s = start()
  setDebt(s, 'player', 0, 3)
  const drink = reload(use(s, 'player', 'water'))
  expect(drink.team.player.debt!.water).toBe(-1)
  expect(drink.team.player.water).toBe(100)
  expect(act(drink, { type: 'end' }).team.player.debt!.water).toBe(0)
})
test('cracker adds half an hour of thirst, unconfirmed risks and non-food items do nothing', () => {
  const s = start()
  s.team.player.skills = ['91.12']
  setDebt(s, 'player', 4, 23.5)
  for (const key of ['101.1', '101.7', '101.14'] as const)
    expect(receive(s.team.player, key)).toBe(true)
  const ate = reload(use(s, 'player', '101.1'))
  expect(ate.team.player.debt).toMatchObject({ food: 3, water: 24 })
  expect(use(ate, 'player', '101.7')).toBe(ate)
  expect(use(ate, 'player', 'kit')).toBe(ate)
  expect(reload(use(ate, 'player', '101.14')).team.player.debt).toMatchObject({
    food: 2,
    water: 23.5,
  })
  expect(effect('water')?.id).toBe(36)
  expect(effect('food')?.id).toBe(33)
})
test('full can table pairs the soup with one shell, suppressed cans stay empty', () => {
  expect(generate(179, () => 0)).toEqual({ '101.0': 1 })
  expect(generate(412, () => 0.49)).toEqual({ '32.1': 1 })
  expect(generate(423, () => 0)).toEqual({ '101.0': 1 })
  const rolls = [0, 0, 0.25]
  expect(generate(423, () => rolls.shift()!)).toEqual({ '32.1': 1 })
})
test('fatal thirst or hunger ends a run at the exact hour, including after reload', () => {
  for (const [food, water] of [
    [167, 0],
    [167.5, 0],
    [0, 71],
    [0, 71.5],
  ]) {
    const s = start()
    setDebt(s, 'player', food, water)
    const dead = reload(act(s, { type: 'end' }))
    expect(status(dead)).toBe('lost')
    expect(dead.turn).toBe(2)
    expect(dead.team.player.health).toBe(0)
    expect(act(dead, { type: 'end' })).toBe(dead)
    expect(use(dead, 'player', 'water')).toBe(dead)
  }
})
test('old survey gauges migrate once, demo remains unchanged, corrupt debts are rejected', () => {
  const s = start()
  for (const a of actors) {
    delete s.team[a].debt
    s.team[a].food = 50
    s.team[a].water = 0
  }
  const restored = reload(s)
  expect(restored.team.player.debt).toEqual({ food: 84, water: 71, moves: 0 })
  expect(restored.survey).toEqual(s.survey)
  expect(reload(restored)).toEqual(restored)
  expect(reload(initial())).toEqual(initial())
  restored.team.player.debt!.water = 1.125
  expect(saveSchema.safeParse(restored).success).toBe(false)
  delete restored.team.player.debt
  expect(saveSchema.safeParse(restored).success).toBe(false)
})

test('next threshold allows at most one extra turn for surplus water', () => {
  const s = use(start(), 'player', 'water')
  expect(nextStage('water', s.team.player.debt!.water)?.remaining).toBe(19)
  expect(nextStage('water', 17.5)?.remaining).toBe(1)
  expect(nextStage('water', 18)?.remaining).toBe(6)
  expect(nextStage('water', 72)).toBeUndefined()
})

test('companion can pick and eat a berry, leaving the risky mushroom to age', () => {
  const s = start()
  s.team.ally.bag.food = 0
  s.team.player.bag.food = 0
  s.team.ally.skills = ['91.12']
  setDebt(s, 'ally', 42, 12)
  s.target = s.ally
  s.ground = [
    { cell: s.ally, item: '101.7', count: 1 },
    { cell: s.ally, item: '101.14', count: 1 },
  ]
  const next = reload(act(s, { type: 'end' }))
  expect(next.ground).toEqual([{ ...s.ground[0], durability: 0.994 }])
  expect(next.team.ally.debt).toMatchObject({ food: 42, water: 12.5 })
  expect(layout(next.team.ally)).toEqual(layout(s.team.ally))
  expect(next.team.player.bag).toEqual(s.team.player.bag)
  expect(next.target).toBeNull()
})
