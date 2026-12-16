import { expect, test } from 'vitest'
import { act } from './game'
import { carried } from './load'
import { receive } from './inventory'
import { companionTurn, plan } from './partner'
import {
  canSleep,
  freshRest,
  restLevel,
  sleeping,
  timeToSleep,
  tryWake,
  wakeChance,
} from './rest'
import { travel } from './rules'
import { put } from './scavenge'
import {
  actors,
  expedition,
  initial,
  saveSchema,
  teamSight,
  status,
  type Game,
} from './state'
import { home, neighbors, tiles, turnBudget, visible } from './world'

function camp() {
  const s = expedition(123)
  s.mode = 'stay'
  // Fix the first camp at the XML maximum penalty (-0.26), and use
  // draws 0.502, 0.917, 0.691 to avoid accidental early wakes.
  s.camps!.cells[home].sites[0].factors[4] = 1
  s.survey!.seed = 10
  return s
}
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const end = (s: Game) => act(s, { type: 'end' })
test('XML rest levels and the sleep button use different boundaries', () => {
  for (const [debt, id] of [
    [0, 103],
    [95.99, 103],
    [96, 8],
    [144, 7],
    [288, 6],
  ])
    expect(restLevel({ debt, hours: null }).id).toBe(id)
  expect(canSleep({ debt: 16, hours: null })).toBe(false)
  expect(canSleep({ debt: 16.5, hours: null })).toBe(true)
  const s = camp()
  s.team.player.rest!.debt = 16
  expect(act(s, { type: 'sleep' })).toBe(s)
  expect(end(s).team.player.rest!.debt).toBe(17)
})
for (const actor of actors) {
  test(
    actor +
      ' pays terrain fatigue even on a last costly step; load amplifies only movement',
    () => {
      for (const [stones, multiplier] of [
        [0, 1],
        [49, 1.5],
        [99, 2],
      ]) {
        for (const cost of [1, 2]) {
          const s = camp()
          const m = s.team[actor]
          m.bag = { water: 0, food: 0, parts: 0, kit: 0 }
          for (let i = 0; i < stones; i++) expect(receive(m, '86.9')).toBe(true)
          const origin = tiles.find(
            (t) =>
              t.passable &&
              s.seen.includes(t.id) &&
              neighbors[t.id].some(
                (n) => tiles[n].cost === cost && tiles[n].passable,
              ),
          )!.id
          const dest = neighbors[origin].find(
            (i) => tiles[i].cost === cost && tiles[i].passable,
          )!
          s[actor] = origin
          expect(travel(s, actor, [dest, origin], 1)).toBe(0)
          expect(s[actor]).toBe(dest)
          expect(m.rest!.debt).toBe(cost * multiplier)
          const next = reload(end(s))
          expect(next.team[actor].rest!.debt).toBe(1 + cost * multiplier)
        }
      }
    },
  )
  test(actor + ' blacks out on a step and stops the route immediately', () => {
    const s = camp()
    const m = s.team[actor]
    m.rest!.debt = 287
    const origin = s[actor]
    const dest = neighbors[origin].find(
      (n) => tiles[n].cost === 1 && tiles[n].passable,
    )!
    expect(travel(s, actor, [dest, origin], 4)).toBe(0)
    expect(s[actor]).toBe(dest)
    expect(m.rest).toEqual({ debt: 288, hours: 0 })
    expect(travel(s, actor, [origin], 4)).toBe(0)
  })
}
test('a voluntary sleep spends one global hour and the companion remains independent', () => {
  const s = camp()
  s.team.player.rest!.debt = 35
  s.ap = 0
  // Isolate the original refill/needs assertions from exposure.
  s.weather!.temp = 99
  const nap = reload(act(s, { type: 'sleep' }))
  expect(nap.turn).toBe(2)
  expect(nap.ap).toBe(0)
  expect(nap.team.player.rest).toEqual({ debt: 31.3, hours: 1 })
  expect(nap.team.player.debt).toMatchObject({ water: 0.5, food: 0.5 })
  expect(nap.team.ally.rest!.debt).toBe(1)
  expect(nap.team.ally.debt).toMatchObject({ water: 1, food: 1 })
  expect(act(nap, { type: 'sleep' })).toBe(nap)
  expect(act(nap, { type: 'mode', mode: 'auto' })).toBe(nap)
  expect(act(nap, { type: 'pickup', actor: 'player', item: 'water' })).toBe(nap)
  expect(act(nap, { type: 'support' })).toBe(nap)
  expect(act(nap, { type: 'move', id: 70 })).toBe(nap)
  expect(end(nap).team.player.rest!.debt).toBeCloseTo(
    (31.3 * (7 - 2 * 0.74)) / 7,
  )
  expect(end(nap)).toEqual(end(reload(nap)))
  let next = nap
  while (sleeping(next.team.player.rest) && next.turn <= 8)
    next = reload(end(next))
  expect(sleeping(next.team.player.rest)).toBe(false)
  expect(next.ap).toBe(turnBudget(next.player, next.turn))
  expect(next.team.ally.rest!.debt).toBe(next.turn - 1)
})
test('exhaustion lowers capacity and increases consumption; asleep uses the current quality and rates', () => {
  const s = camp()
  s.team.player.rest!.debt = 143
  const exhausted = reload(end(s))
  expect(exhausted.team.player.debt!.food).toBe(1)
  expect(carried(exhausted.team.player).capacity).toBe(75000)
  expect(reload(end(exhausted)).team.player.debt!.food).toBe(2.25)
  const nap = reload(act(exhausted, { type: 'sleep' }))
  expect(nap.team.player.debt!.water).toBe(1.75)
  expect(nap.team.player.rest!.debt).toBeCloseTo((144 * (7 - 1.35 + 0.26)) / 7)
  expect(carried(nap.team.player).capacity).toBe(100000)
})
test('automatic blackout from an hourly tick does not also recover an hour of sleep', () => {
  const s = camp()
  s.team.player.rest!.debt = 287
  const down = reload(end(s))
  expect(down.team.player.rest).toEqual({ debt: 288, hours: 0 })
  expect(down.ap).toBe(0)
  const h = reload(end(down))
  expect(h.team.player.rest!.debt).toBeCloseTo((288 * 5.26) / 7)
  expect(h.team.player.rest!.hours).toBe(1)
})
test('low fatigue allows waking; a failed manual attempt advances time while a success does not', () => {
  const r = { debt: 11.5, hours: 3 }
  expect(wakeChance(r)).toBe(0.5)
  expect(tryWake(r, () => 0.5)).toBe(false)
  expect(tryWake(r, () => 0.499)).toBe(true)
  const s = camp()
  s.team.player.rest = { debt: 35, hours: 1 }
  s.ap = 0
  const next = act(s, { type: 'wake' })
  expect(next.turn).toBe(s.turn + 1)
  expect(next.team.player.rest!.hours).toBe(2)
  s.team.player.rest = { debt: 7, hours: 2 }
  const woke = act(s, { type: 'wake' })
  expect(woke.turn).toBe(s.turn)
  expect(woke.ap).toBe(4)
  expect(woke.team.player.rest!.hours).toBeNull()
  expect(act(woke, { type: 'wake' })).toBe(woke)
})
test('sleep cannot stop fatal dehydration and an ended save remains frozen', () => {
  const s = camp()
  s.team.player.rest!.debt = 80
  s.team.player.debt!.water = 71.5
  const lost = reload(act(s, { type: 'sleep' }))
  expect(status(lost)).toBe('lost')
  expect(end(lost)).toBe(lost)
})
test('ally sleeps at home and suspends gathering, use and handoffs until awake', () => {
  const s = camp()
  s.mode = 'auto'
  s.team.ally.rest = { debt: 145, hours: null, returning: true }
  expect(plan(s).id).toBe(home)
  const nap = reload(end(s))
  expect(nap.ally).toBe(home)
  expect(nap.team.ally.rest!.hours).toBe(1)
  expect(plan(nap).ap).toBe(0)
  const task = act(nap, { type: 'assign', id: 70 })
  put(task, home, 'kit')
  expect(act(task, { type: 'pickup', actor: 'ally', item: 'kit' })).toBe(task)
  expect(act(task, { type: 'transfer', from: 'player', item: 'water' })).toBe(
    task,
  )
  expect(companionTurn(task)).toEqual(task)
  const asleep = reload(end(task))
  expect(asleep.target).toBe(70)
  expect(asleep.ally).toBe(home)
  expect(asleep.team.ally.bag).toEqual(task.team.ally.bag)
})
test('ordinary non-nocturnal ally sleep timing preserves the exact 144 boundary', () => {
  const r = { debt: 144, hours: null }
  expect(timeToSleep(r, 6, () => 0)).toBe(false)
  expect(timeToSleep(r, 23, () => 0.624)).toBe(true)
  expect(timeToSleep(r, 23, () => 0.625)).toBe(false)
  expect(timeToSleep({ ...r, debt: 95 }, 5, () => 0)).toBe(false)
  expect(timeToSleep({ ...r, debt: 145 }, 12, () => 0.99)).toBe(true)
})
test('older survey saves start rested; mismatched or impossible rest records are rejected', () => {
  const s = camp()
  for (const a of actors) delete s.team[a].rest
  const restored = reload(s)
  expect(restored.team.ally.rest).toEqual(freshRest())
  expect(restored.ground).toEqual(s.ground)
  expect(restored.survey).toEqual(s.survey)
  expect(reload(restored)).toEqual(restored)
  s.team.player.rest = freshRest()
  expect(saveSchema.safeParse(s).success).toBe(false)
  for (const rest of [
    { debt: -1, hours: null },
    { debt: 288, hours: null },
    { debt: 20, hours: 7 },
    { debt: 20, hours: 2 },
  ]) {
    restored.team.player.rest = rest
    expect(saveSchema.safeParse(restored).success).toBe(false)
  }
  const classic = initial()
  expect(act(classic, { type: 'sleep' })).toBe(classic)
  expect(reload(classic)).toEqual(classic)
})

test('sleep pauses shared sight and sharing, leaving earlier exploration intact', () => {
  const s = camp()
  s.team.player.rest!.debt = 35
  s.team.player.bag.water = 0
  s.team.player.bag.food = 0
  s.team.player.debt!.water = 24
  s.support = true
  const nap = reload(act(s, { type: 'sleep' }))
  expect(teamSight(nap)).toEqual(new Set(visible(s.ally, nap.turn)))
  expect(nap.team.player.bag.water).toBe(0)
  expect(nap.team.ally.bag.water).toBe(s.team.ally.bag.water)
  nap.team.ally.rest = { debt: 35, hours: 1 }
  nap.survey!.seed = 10 // isolate waking from the newly observed terrain rolls
  const next = reload(end(nap))
  expect(teamSight(next).size).toBe(0)
  expect(next.seen).toEqual(nap.seen)
  next.team.player.rest!.debt = 7
  const awake = act(next, { type: 'wake' })
  expect(teamSight(awake)).toEqual(new Set(visible(s.player, next.turn)))
})
test('a probabilistic wake consumes the saved random sequence only during settlement', () => {
  const s = camp()
  s.team.player.rest = { debt: 14, hours: 0 }
  s.ap = 0
  const saved = reload(s)
  plan(s)
  plan(s)
  expect(s).toEqual(saved)
  const next = end(s)
  expect(next.survey!.seed).not.toBe(s.survey!.seed)
  expect(next).toEqual(end(saved))
})
