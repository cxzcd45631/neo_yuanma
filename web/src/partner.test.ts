import { expect, test } from 'vitest'
import { act } from './game'
import { layout, itemName, canReceive, canGive, receive } from './inventory'
import { updateMeters } from './metabolism'
import { companionTurn, plan } from './partner'
import { put, observe, available } from './scavenge'
import {
  actors,
  expedition,
  other,
  saveSchema,
  type Actor,
  type Game,
} from './state'
import { settle } from './survival'
import { dist, routes, tiles, visible, start } from './world'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function camp() {
  const s = expedition(123)
  s.player = s.ally = start
  s.ground = []
  for (const cell of Object.values(s.survey!.cells)) cell.locations = []
  return s
}
function empty(s: Game, a: Actor) {
  s.team[a].bag = { water: 0, food: 0, parts: 0, kit: 0 }
}
function thirst(s: Game, a: Actor) {
  s.team[a].debt!.water = 24
  updateMeters(s.team[a])
}
function waterSlot(s: Game, a: Actor) {
  return layout(s.team[a])!.find((t) => t.item === 'water' && t.count === 1)!.at
}
function full(s: Game, a: Actor, water = 40) {
  // 20 upright bottles occupy 8 rows; five stacks of parts fill the rest.
  s.team[a].bag = { water, parts: 100, kit: 0, food: 0 }
}

for (const actor of actors) {
  const friend = other[actor]
  test(
    actor +
      ' fills the final bottle in a packed bag, leaves the excess, then drinks at zero AP',
    () => {
      const s = camp()
      full(s, actor, 39)
      s.ap = 0
      thirst(s, actor)
      put(s, start, 'water', 2)
      const at = waterSlot(s, actor)
      const pickup = { type: 'pickup', actor, item: 'water' } as const
      const first = reload(act(s, pickup))
      expect(first.team[actor].bag.water).toBe(40)
      expect(first.ground).toEqual([{ cell: start, item: 'water', count: 1 }])
      expect(act(first, pickup)).toBe(first)
      expect(
        act(first, { type: 'transfer', from: friend, item: 'water' }),
      ).toBe(first)
      const drink = reload(
        act(first, { type: 'use', actor, item: 'water', at }),
      )
      expect(drink.team[actor].debt!.water).toBe(20)
      expect(waterSlot(drink, actor)).toBe(at)
      expect(drink.ap).toBe(0)
      expect(drink.team[friend]).toEqual(s.team[friend])
      const last = reload(act(drink, pickup))
      expect(last.ground).toEqual([])
      expect(last.team[actor].bag.water).toBe(40)
      expect(act(last, pickup)).toBe(last)
    },
  )
  test(
    actor + ' cannot hand off or merge from afar, or reuse a vacated slot',
    () => {
      const s = camp()
      s.team[actor].bag.water = 1
      s.team[friend].bag.water = 1
      const at = waterSlot(s, actor)
      const send = { type: 'transfer', from: actor, item: 'water', at } as const
      s[friend] = s.seen.find(
        (id) => tiles[id].passable && dist(start, id) > 1,
      )!
      expect(dist(s[friend], start)).toBeGreaterThan(1)
      expect(act(s, send)).toBe(s)
      expect(
        act(s, {
          type: 'merge',
          from: actor,
          at,
          to: friend,
          into: waterSlot(s, friend),
        }),
      ).toBe(s)
      s[friend] = start
      const after = reload(act(s, send))
      expect(after.team[friend].bag.water).toBe(2)
      expect(act(after, send)).toBe(after)
      expect(act(after, { type: 'use', actor, item: 'water', at })).toBe(after)
    },
  )
  test(
    actor + ' keeps the last soup when it is the only way to relieve thirst',
    () => {
      const s = camp()
      empty(s, friend)
      s.team[actor].bag.water = 0
      thirst(s, actor)
      s.team[friend].debt!.food = 42
      settle(s)
      expect(s.memories).toEqual([])
      expect(s.team[actor].debt!.water).toBe(actor === 'ally' ? 23 : 25)
      expect(s.team[actor].bag.food).toBe(actor === 'ally' ? 0 : 1)
    },
  )
}

test('rank the items on the same tile by need, independent of pile order and preview count', () => {
  const s = camp()
  empty(s, 'ally')
  empty(s, 'player')
  thirst(s, 'ally')
  put(s, start, 'kit')
  put(s, start, '101.1')
  // Loose water requires a bottle in expedition mode.
  receive(s.team.ally, '11.4')
  put(s, start, 'water')
  const original = structuredClone(s)
  const preview = plan(s)
  expect(preview.line).toContain('饮用水')
  expect(plan(s)).toEqual(preview)
  expect(s).toEqual(original)
  const next = reload(act(s, { type: 'end' }))
  expect(next.team.ally.debt!.water).toBe(21)
  expect(next.ground).toEqual(s.ground.slice(0, 2))
  s.ground.reverse()
  expect(plan(s)).toEqual(preview)
  expect(act(s, { type: 'end' }).team).toEqual(next.team)
})

test('hydrating food is a valid choice when thirsty, even with no bottled water', () => {
  const s = camp()
  empty(s, 'ally')
  empty(s, 'player')
  thirst(s, 'ally')
  put(s, start, '101.1')
  s.team.ally.skills = ['91.12']
  put(s, start, '101.14')
  expect(plan(s).line).toContain(itemName('101.14'))
  expect(act(s, { type: 'end' }).team.ally.debt!.water).toBe(24.5)
})

test('assigned pickup checks capacity again and explains a refusal without changing the ground', () => {
  const s = camp()
  full(s, 'ally', 39)
  s.mode = 'stay'
  s.target = start
  put(s, start, 'water', 2)
  const first = reload(companionTurn(s))
  expect(first.team.ally.bag.water).toBe(40)
  expect(first.ground[0].count).toBe(1)
  first.target = start
  const next = reload(companionTurn(first))
  expect(next.log[0]).toContain('装不下')
  expect(next.ground).toEqual(first.ground)
  expect(next.team).toEqual(first.team)
  expect(next.target).toBeNull()
})

test('player sight and a remote assignment never disclose piles or sites to the companion', () => {
  const s = camp()
  s.mode = 'gather'
  s.player = 70
  const id = visible(s.player, s.turn).find(
    (i) => tiles[i].passable && !visible(start, s.turn).includes(i),
  )!
  s.seen = tiles.filter((t) => t.passable).map((t) => t.id)
  observe(s, s.seen)
  expect(visible(s.player, s.turn)).toContain(id)
  const clean = plan(s)
  const assigned = plan({ ...s, target: id })
  put(s, id, 'water')
  s.survey!.cells[id].locations.push({ id: s.survey!.nextId++, type: '103.8' })
  expect(plan(s)).toEqual(clean)
  expect(plan({ ...s, target: id })).toEqual(assigned)
  expect(plan({ ...s, target: id }).line).not.toContain('饮用水')
})

test('no AP left on arrival still permits picking up, but a search must wait, including after save', () => {
  const s = camp()
  s.seen = tiles.filter((t) => t.passable).map((t) => t.id)
  observe(s, s.seen)
  const route = routes(start, s.seen)
  const id = s.seen.find((i) => route.cost[i] === 2)!
  s.ground = []
  s.target = id
  s.team.ally.debt!.moves = -2
  s.survey!.cells[id].locations = [{ id: s.survey!.nextId++, type: '103.8' }]
  put(s, id, 'water')
  const first = reload(companionTurn(s))
  expect(first.ally).toBe(id)
  expect(first.team.ally.bag.water).toBe(2)
  expect(first.target).toBeNull()
  s.ground = []
  const waiting = reload(companionTurn(s))
  expect(waiting.target).toBe(id)
  expect(available(waiting, id)).toEqual(available(s, id))
  const searched = reload(companionTurn(waiting))
  expect(available(searched, id)).toEqual([])
  expect(searched.target).toBeNull()
  expect(searched.ap).toBe(s.ap)
})

test('visible assignment preview follows inventory changes without touching the pile', () => {
  const s = camp()
  s.target = start
  full(s, 'ally')
  put(s, start, 'water')
  expect(plan(s).line).toContain('装不下饮用水')
  const at = layout(s.team.ally)!.find((t) => t.item === 'water')!.at
  const near = act(s, { type: 'use', actor: 'ally', item: 'water', at })
  expect(plan(near).line).toContain('捡起饮用水')
  expect(near.ground).toEqual(s.ground)
  const next = companionTurn(near)
  expect(next.team.ally.bag.water).toBe(40)
  expect(next.ground).toEqual([])
})

test('radio handoff is free even when reaching the patient spends the last AP, aid waits', () => {
  const s = camp()
  s.seen = tiles.filter((t) => t.passable).map((t) => t.id)
  observe(s, s.seen)
  const route = routes(start, s.seen)
  s.player = s.seen.find((id) => route.path(id).length === 2)!
  s.team.ally.debt!.moves = -3
  s.team.player.bag.water = 0
  s.team.player.health = 30
  s.target = start
  s.support = true
  const arrived = reload(companionTurn(s))
  expect(dist(arrived.player, arrived.ally)).toBe(1)
  expect(arrived.support).toBe(true)
  expect(arrived.team.player.health).toBe(30)
  expect(arrived.team.player.bag.water).toBe(1)
  expect(arrived.team.ally.bag.water).toBe(0)
  expect(arrived.team.ally.bag.kit).toBe(1)
  const helped = reload(companionTurn(arrived))
  expect(helped.team.player.health).toBe(65)
  expect(helped.team.ally.bag.kit).toBe(0)
  expect(helped.team.player.bag.water).toBe(1)
  expect(helped.support).toBe(false)
  expect(helped.target).toBe(start)
  expect(helped.memories).toHaveLength(2)
})

test('radio support never promises or consumes an item the player cannot carry', () => {
  const s = camp()
  full(s, 'player')
  s.support = true
  const before = structuredClone(s.team)
  expect(plan(s).line).not.toContain('我带了罐头')
  const next = reload(companionTurn(s))
  expect(next.team).toEqual(before)
  expect(next.memories).toEqual([])
  expect(next.support).toBe(false)
})

test('support preview accounts for the combined footprint of both gifts', () => {
  const s = camp()
  s.support = true
  const player = s.team.player
  // The last free 2x4 column fits either a bottle or a can, never both.
  player.bag = { kit: 4, water: 0, food: 0, parts: 180 }
  player.layout = layout(player)!.filter((t) => t.at !== 8 && t.at !== 28)
  player.bag.parts -= 40
  expect(canGive(s.team.ally, player, 'water')).toBe(true)
  expect(canReceive(player, 'food')).toBe(true)
  const original = reload(s)
  expect(plan(s).line).toContain('饮用水')
  expect(plan(s).line).not.toContain('罐头')
  expect(s).toEqual(original)
  const arrived = reload(companionTurn(s))
  expect(arrived.team.player.bag).toMatchObject({ water: 1, food: 0 })
  expect(arrived.team.ally.bag).toMatchObject({ water: 0, food: 1 })
  expect(arrived.memories).toHaveLength(1)
})
