import { expect, test } from 'vitest'
import { act } from './game'
import {
  accepts,
  footprint,
  pocketKey,
  pocketOf,
  type ItemKey,
  type Stack,
} from './grid'
import { carried, stackGrams } from './load'
import { moveIssue, type Route, type PocketAction } from './pocket'
import { put } from './scavenge'
import {
  actors,
  expedition,
  saveSchema,
  parts,
  type Actor,
  type Game,
} from './state'
import { settle } from './survival'

const stack = (item: ItemKey, at = 0): Stack => ({ item, at, count: 1 })
const box: Route = { root: stack('27.0'), inside: [] }
const bag: Route = { root: stack('5.3'), inside: [] }
const inner: Route = { ...box, inside: [stack('5.3')] }
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function field(layout: Stack[], actor: Actor = 'player') {
  const s = expedition(12)
  s.ground = []
  s.mode = 'stay'
  for (const a of actors)
    s.team[a].bag = { food: 0, water: 0, parts: 0, kit: 0 }
  const m = s.team[actor]
  m.layout = layout
  for (const t of layout) {
    if (
      t.item === 'food' ||
      t.item === 'water' ||
      t.item === 'parts' ||
      t.item === 'kit'
    )
      m.bag[t.item] += t.count
  }
  return reload(s)
}
function move(
  route: Route,
  item: ItemKey,
  at = 0,
  to: PocketAction['to'] = 'pocket',
  actor: Actor = 'player',
): PocketAction {
  return { type: 'container', actor, route, item, at, to }
}
for (const actor of actors) {
  test(
    actor +
      ' packs a bag inside a box and hands off the whole tree across a save',
    () => {
      let s = field([stack('27.0'), stack('5.3', 6), stack('food', 7)], actor)
      const other = actor === 'player' ? 'ally' : 'player'
      const before = carried(s.team[actor]).weight
      const empty = carried(s.team[other]).weight
      s = act(s, move(box, '5.3', 6, 'pocket', actor))
      s = reload(act(s, move(inner, 'food', 7, 'pocket', actor)))
      const packed = s.team[actor].layout![0]
      expect(packed.pocket![0].pocket).toEqual([stack('food')])
      expect(stackGrams(packed)).toBe(530)
      expect(carried(s.team[actor]).weight).toBe(before)
      expect(s.team[actor].bag.food).toBe(0)
      s = reload(act(s, { type: 'transfer', from: actor, item: '27.0', at: 0 }))
      expect(carried(s.team[actor]).weight).toBe(empty)
      expect(carried(s.team[other]).weight).toBe(before)
      expect(s.team[other].layout).toEqual([packed])
      s = reload(act(s, move(inner, 'food', 0, 'pack', other)))
      expect(s.team[other].bag.food).toBe(1)
      expect(s.team[other].layout![0].pocket).toEqual([stack('5.3')])
      expect(carried(s.team[other]).weight).toBe(before)
    },
  )
}
test('the source frees its cells before expansion, other occupied cells and the pack edge block it', () => {
  const start = [stack('5.3'), stack('food', 1)]
  const action = move(bag, 'food', 1)
  const s = field([...start, stack('33.0', 30)])
  expect(act(s, action)).toBe(s)
  const next = reload(act(field(start), action))
  expect(footprint(next.team.player.layout![0])).toMatchObject({
    width: 4,
    height: 6,
  })
  const sideways = field([{ ...stack('5.3', 6), angle: 90 }, stack('food')])
  expect(
    act(sideways, move({ root: stack('5.3', 6), inside: [] }, 'food')),
  ).toBe(sideways)
})
test('inner expansion cannot cover an adjacent battery, even if the root dimensions stay constant', () => {
  const s = field([
    { ...stack('27.0'), pocket: [stack('5.3'), stack('33.0', 1)] },
    stack('food', 6),
  ])
  const before = structuredClone(s)
  const a = move(inner, 'food', 6)
  expect(moveIssue(s.team.player, a)).toContain('外层')
  expect(act(s, a)).toBe(s)
  expect(s).toEqual(before)
  const next = reload(act(act(s, move(box, '33.0', 1, 'pack')), a))
  expect(next.team.player.layout![0].pocket![0].pocket).toEqual([stack('food')])
})
test('only the last removal shrinks a shopping bag and makes room in a full pack', () => {
  const full = [{ ...stack('5.3'), pocket: [stack('food'), stack('33.0', 2)] }]
  const rest = Array.from({ length: 100 }, (_, i) => stack('33.0', i)).filter(
    (t) => t.at % 10 >= 4 || t.at >= 60,
  )
  const s = field([...full, ...rest])
  const take = move(bag, 'food', 0, 'pack')
  expect(act(s, take)).toBe(s)
  const next = reload(act(act(s, move(bag, '33.0', 2, 'ground')), take))
  expect(next.team.player.layout![0]).toEqual(stack('5.3'))
  expect(next.team.player.layout!.at(-1)).toEqual(stack('food', 1))
})
test('only empty flexible duplicates fit, never the root, an ancestor or a stale address', () => {
  expect(accepts('27.0', stack('27.0'))).toBe(false)
  let s = field([stack('5.3'), stack('5.3', 1), stack('food', 4)])
  expect(act(s, move(bag, '5.3'))).toBe(s)
  s = reload(act(s, move(bag, '5.3', 1)))
  expect(s.team.player.layout![0].pocket).toEqual([stack('5.3')])
  const child = { ...bag, inside: [stack('5.3')] }
  expect(act(s, move(child, '5.3'))).toBe(s)
  expect(act(s, move(child, 'food', 4))).toBe(s)
  expect(act(s, move(inner, 'food', 4))).toBe(s)
  expect(act(s, move({ ...bag, inside: [stack('5.4')] }, 'food', 4))).toBe(s)
})
test('chip bag has its own usable space and switches stored dimensions on the first and last item', () => {
  const route = { root: stack('5.4'), inside: [] }
  let s = field([stack('5.4'), stack('food', 2), stack('kit', 6)])
  expect(pocketOf('5.4')).toMatchObject({ width: 3, height: 5 })
  expect(act(s, move(route, 'kit', 6))).toBe(s)
  s = reload(act(s, move(route, 'food', 2)))
  expect(footprint(s.team.player.layout![0])).toMatchObject({
    width: 4,
    height: 6,
  })
  s = reload(act(s, move(route, 'food', 0, 'ground')))
  expect(footprint(s.team.player.layout![0])).toMatchObject({
    width: 2,
    height: 2,
  })
})
for (const count of [1, 2]) {
  test(
    'water travels with its own bottle and angle, servings = ' + count,
    () => {
      let s = field([
        stack('5.3'),
        { ...stack('water', 1), count },
        stack('11.4', 8),
      ])
      const before = carried(s.team.player).weight
      s = reload(act(s, move(bag, 'water', 1)))
      expect(s.team.player.bag.water).toBe(0)
      expect(carried(s.team.player).weight).toBe(before)
      s = reload(act(s, move(bag, 'water', 0, 'rotate')))
      const next = reload(act(s, move(bag, 'water', 0, 'pack')))
      expect(next.team.player.layout).toContainEqual({
        ...stack('water', 1),
        count,
        angle: 90,
      })
      expect(next.team.player.bag.water).toBe(count)
      expect(carried(next.team.player).weight).toBe(before)
      const dropped = reload(act(s, move(bag, 'water', 0, 'ground')))
      expect(dropped.ground).toEqual([
        { cell: s.player, item: 'bottle' + count, count: 1, angle: 90 },
      ])
      expect(carried(dropped.team.player).weight).toBe(
        before - 50 - 250 * count,
      )
    },
  )
}
test('three storage levels count mission parts once and separate ground piles by the innermost item', () => {
  let s = field([
    {
      ...stack('27.0'),
      pocket: [{ ...stack('5.3'), pocket: [stack('95.0')] }],
    },
    { ...stack('parts', 6), count: 2 },
  ])
  const route = { ...inner, inside: [...inner.inside, stack('95.0')] }
  for (let i = 0; i < 2; i++) s = reload(act(s, move(route, 'parts', 6)))
  expect(s.team.player.bag.parts).toBe(0)
  expect(parts(s)).toBe(2)
  const bagContents = s.team.player.layout![0].pocket
  s = reload(act(s, { type: 'drop', actor: 'player', item: '27.0', at: 0 }))
  expect(parts(s)).toBe(0)
  put(s, s.player, '27.0', 1, undefined, [
    {
      ...stack('5.3'),
      pocket: [{ ...stack('95.0'), pocket: [stack('food')] }],
    },
  ])
  expect(s.ground).toHaveLength(2)
  s = reload(
    act(s, {
      type: 'pickup',
      actor: 'player',
      item: '27.0',
      pocketKey: pocketKey(bagContents),
    }),
  )
  expect(parts(s)).toBe(2)
  expect(s.ground[0].pocket![0].pocket![0].pocket).toEqual([stack('food')])
})
test('a broken outer garment releases intact jeans with condition, angle and contents', () => {
  let s = field([
    { ...stack('95.0'), angle: 90, durability: 0.51231 },
    stack('food', 3),
  ])
  s.team.player.worn = [{ item: '95.1', slot: 4, durability: 0.0001 }]
  const root: Route = { root: { garment: '95.1' }, inside: [] }
  s = act(s, move(root, '95.0'))
  s = reload(act(s, move({ ...root, inside: [stack('95.0')] }, 'food', 3)))
  const before = carried(s.team.player).weight
  const jeans = s.team.player.worn![0].pocket![0]
  expect(stackGrams(jeans)).toBe(920)
  settle(s)
  expect(s.team.player.worn).toBeUndefined()
  expect(carried(s.team.player).weight).toBe(before - 920 - 350)
  expect(reload(s).ground.filter((g) => g.item === '95.0')).toEqual([
    {
      cell: s.player,
      item: '95.0',
      count: 1,
      durability: 0.51231,
      angle: 90,
      pocket: [stack('food')],
    },
  ])
})
test('a covered pocket cannot be bypassed via its nested bag', () => {
  const s = field([])
  s.team.player.worn = [
    { item: '78.6', slot: 11 },
    { item: '78.7', slot: 11, pocket: [stack('5.3')] },
  ]
  const route: Route = { root: { garment: '78.7' }, inside: [] }
  expect(act(s, move(route, '5.3', 0, 'pack'))).toBe(s)
})
test('reject cyclic contents, illegal nesting and damaged inner layouts without altering the input', () => {
  const s = field([stack('27.0')])
  const cycle: Stack[] = [stack('5.3')]
  cycle[0].pocket = cycle
  for (const pocket of [
    cycle,
    [{ ...stack('5.3'), pocket: [stack('food', 3)] }],
    [{ ...stack('5.3'), pocket: [stack('food'), stack('food')] }],
    [
      {
        ...stack('5.3'),
        pocket: [{ ...stack('5.3'), pocket: [stack('food')] }],
      },
    ],
    [{ ...stack('95.0'), pocket: [{ ...stack('food'), count: 0 }] }],
  ]) {
    s.team.player.layout![0].pocket = pocket
    expect(saveSchema.safeParse(s).success).toBe(false)
  }
})
