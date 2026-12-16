import { expect, test } from 'vitest'
import { act } from './game'
import { footprint, turn, pocketKey, type Angle, type Stack } from './grid'
import { layout, receive, canReceive } from './inventory'
import { carried } from './load'
import { actors, expedition, saveSchema, type Game } from './state'
import { put } from './scavenge'
import { companionTurn, plan } from './partner'
import { currentCamp } from './camp'
import { settle } from './survival'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const shirt = { item: '78.3', count: 1, at: 0, durability: 0.51231 } as const
function field() {
  const s = expedition(12)
  s.mode = 'stay'
  s.ground = []
  for (const actor of actors)
    s.team[actor].bag = { food: 0, kit: 0, parts: 0, water: 0 }
  return s
}
const move = (s: Game, at: number, angle: Angle, into = at) =>
  act(s, { type: 'place', from: 'player', at, angle, into })
for (const actor of actors) {
  test(
    actor +
      ' turns a shirt into jeans and keeps its angle and condition on retrieval',
    () => {
      let s = field()
      s.team[actor].layout = [shirt]
      s.team[actor].worn = [{ item: '95.0', slot: 4 }]
      const weight = carried(s.team[actor]).weight
      const stow = {
        type: 'pocket',
        actor,
        garment: '95.0',
        item: '78.3',
        at: 0,
        to: 'pocket',
      } as const
      expect(act(s, stow)).toBe(s)
      const direct = act(s, { ...stow, rotateFirst: true })
      s = reload(
        act(s, { type: 'place', from: actor, at: 0, into: 0, angle: 90 }),
      )
      expect(footprint(layout(s.team[actor])![0])).toMatchObject({
        width: 2,
        height: 3,
      })
      s = reload(act(s, stow))
      expect(direct.team).toEqual(s.team)
      expect(s.team[actor].worn![0].pocket).toEqual([{ ...shirt, angle: 90 }])
      expect(act(s, { ...stow, to: 'rotate' })).toBe(s)
      expect(carried(s.team[actor]).weight).toBe(weight)
      s = reload(act(s, { ...stow, to: 'pack' }))
      expect(s.team[actor].layout).toEqual([{ ...shirt, angle: 90 }])
      expect(carried(s.team[actor]).weight).toBe(weight)
      expect(s.ap).toBe(5)
    },
  )
}
test('rotation checks neighbours and boundaries, permits combined movement, and rejects invalid angles', () => {
  const s = field()
  s.team.player.layout = [shirt, { item: '33.0', at: 20, count: 1 }]
  expect(move(s, 0, 90)).toBe(s)
  expect(move(s, 0, 90, 9)).toBe(s)
  expect(move(s, 0, 270, 80)).toBe(s)
  expect(move(s, 0, 45 as Angle)).toBe(s)
  const rotated = reload(move(s, 0, 270, 78))
  expect(rotated.team.player.layout![0]).toEqual({
    ...shirt,
    at: 78,
    angle: 270,
  })
  expect(move(rotated, 78, 0)).toBe(rotated)
  expect(move(rotated, 78, 0, 0).team).toEqual(s.team)
})
test('quarter turns cycle on a totals-only legacy layout, including square items', () => {
  let s = field()
  s.team.player.bag.food = 1
  const original = reload(s)
  for (const angle of [90, 180, 270, 0] as const) {
    const from = layout(s.team.player)![0].angle
    expect(turn(from)).toBe(angle)
    expect(turn(angle, -1)).toBe(from ?? 0)
    s = reload(move(s, 0, angle))
    expect(layout(s.team.player)![0].angle ?? 0).toBe(angle)
    expect(footprint(layout(s.team.player)![0]).width).toBe(angle % 180 ? 3 : 2)
  }
  expect(s).toEqual(original)
  s.team.player.bag = { food: 0, kit: 1, parts: 0, water: 0 }
  expect(reload(move(s, 0, 90)).team.player.layout![0].angle).toBe(90)
})
test('packed cargo pants use the filled size while the internal grid stays independent', () => {
  let s = field()
  const pocket = [{ ...shirt, angle: 90 as const }]
  s.team.player.layout = [{ item: '95.1', at: 0, count: 1, pocket }]
  s = reload(move(s, 0, 90, 76))
  expect(footprint(s.team.player.layout![0])).toMatchObject({
    width: 4,
    height: 3,
  })
  const blocked = structuredClone(s)
  // Only three columns remain free, even though the area would suffice upright.
  blocked.team.ally.layout = Array.from({ length: 70 }, (_, i) => ({
    item: '33.0',
    count: 1,
    at: (i % 7) + Math.floor(i / 7) * 10,
  }))
  const give = {
    type: 'transfer',
    from: 'player',
    item: '95.1',
    at: 76,
  } as const
  expect(canReceive(blocked.team.ally, '95.1', { pocket })).toBe(true)
  expect(act(blocked, give)).toBe(blocked)
  s = reload(act(s, give))
  expect(s.team.ally.layout).toEqual([
    { item: '95.1', count: 1, at: 0, pocket, angle: 90 },
  ])
  const wear = { actor: 'ally', item: '95.1', slot: 4, cell: s.ally } as const
  s = reload(act(s, { ...wear, type: 'wear', from: 0 }))
  s = reload(
    act(s, {
      type: 'pocket',
      actor: 'ally',
      garment: '95.1',
      item: '78.3',
      at: 0,
      to: 'rotate',
    }),
  )
  s = reload(act(s, { ...wear, type: 'remove', to: 'ground' }))
  expect(s.ground[0]).toMatchObject({
    angle: 90,
    pocket: [{ ...shirt, angle: 180 }],
  })
})
test('ground piles distinguish both outer and inner rotation, including after breakage', () => {
  let s = field()
  const inner = [{ ...shirt, angle: 90 as const }]
  put(s, s.player, '95.0', 1, 0.0007, inner)
  put(s, s.player, '95.0', 1, 0.0007, inner, 90)
  put(s, s.player, '95.0', 1, 0.0007, [{ ...shirt, angle: 270 }], 90)
  s = reload(s)
  expect(s.ground).toHaveLength(3)
  s = act(s, {
    type: 'wear',
    actor: 'player',
    cell: s.player,
    slot: 4,
    item: '95.0',
    from: 'ground',
    pocketKey: pocketKey(inner, 90),
  })
  expect(s.team.player.worn![0]).toMatchObject({ angle: 90, pocket: inner })
  settle(s)
  expect(reload(s).ground.find((t) => t.item === '78.3')).toMatchObject({
    angle: 90,
    durability: shirt.durability,
  })
})
test('bottle handoff, drop, pickup and drinking retain shell rotation', () => {
  let s = field()
  s.team.player.bag.water = 2
  s = act(move(s, 0, 270), { type: 'passBottle', from: 'player', at: 0 })
  expect(s.team.ally.layout![0].angle).toBe(270)
  s = reload(act(s, { type: 'drop', actor: 'ally', at: 0, item: 'water' }))
  expect(s.ground[0]).toMatchObject({ item: 'bottle2', angle: 270 })
  s = act(s, { type: 'pickup', actor: 'ally', item: 'bottle2' })
  for (let i = 0; i < 2; i++)
    s = act(s, { type: 'use', actor: 'ally', item: 'water', at: 0 })
  expect(reload(s).team.ally.layout).toEqual([
    { item: '11.4', count: 1, at: 0, angle: 270 },
  ])
})
test('split copies the source angle and merging keeps the receiving angle', () => {
  let s = field()
  s.team.player.layout = [{ item: '7.0', at: 0, count: 3, angle: 90 }]
  s = act(s, { type: 'split', from: 'player', at: 0 })
  expect(s.team.player.layout![1]).toMatchObject({ at: 2, angle: 90 })
  s = move(s, 2, 180)
  s = act(s, { type: 'merge', from: 'player', at: 0, to: 'player', into: 2 })
  expect(reload(s).team.player.layout).toEqual([
    { item: '7.0', count: 3, angle: 180, at: 2 },
  ])
})
test('ally plans and retrieves the same orientation when only a horizontal space remains', () => {
  const s = field()
  s.target = s.ally
  put(s, s.ally, 'food')
  put(s, s.ally, 'food', 1, undefined, undefined, 90)
  // Leave a 3 by 2 rectangle in the first two rows.
  s.team.ally.layout = Array.from({ length: 100 }, (_, at): Stack => ({
    item: '33.0',
    count: 1,
    at,
  })).filter((t) => t.at % 10 >= 3 || t.at >= 20)
  const original = structuredClone(s)
  expect(plan(s).line).toContain('罐头')
  expect(s).toEqual(original)
  const next = reload(companionTurn(s))
  expect(next.ground).toEqual([s.ground[0]])
  expect(next.team.ally.layout!.at(-1)).toMatchObject({
    item: 'food',
    angle: 90,
  })
})
test('camp deployment and removal preserve the selected gear orientation', () => {
  let s = field()
  receive(s.team.player, '14.1')
  s = move(s, 0, 90)
  const camp = {
    type: 'camp',
    actor: 'player',
    item: '14.1',
    cell: s.player,
    index: 0,
    at: 0,
  } as const
  s = reload(act(s, { ...camp, op: 'deploy', from: 'pack' }))
  expect(currentCamp(s, 'player')!.gear[0].angle).toBe(90)
  s = reload(act(s, { ...camp, op: 'remove', to: 'pack' }))
  expect(s.team.player.layout![0].angle).toBe(90)
})
test('invalid angles and overlaps in saved grids fail validation', () => {
  const s = field()
  for (const angle of [-90, 45, 360, '90', null]) {
    expect(
      saveSchema.safeParse({
        ...s,
        ground: [{ cell: s.player, item: 'food', count: 1, angle }],
      }).success,
    ).toBe(false)
  }
  s.team.player.layout = [
    { ...shirt, angle: 90 },
    { item: '33.0', at: 20, count: 1 },
  ]
  expect(saveSchema.safeParse(s).success).toBe(false)
  delete s.team.player.layout
  s.team.player.worn = [
    { slot: 4, item: '95.0', pocket: [{ ...shirt, angle: 180 }] },
  ]
  expect(saveSchema.safeParse(s).success).toBe(false)
})

test('a completely packed grid can stow a rotated shirt directly without moving neighbours', () => {
  const s = field()
  const m = s.team.player
  const other = Array.from({ length: 100 }, (_, at): Stack => ({
    at,
    item: '33.0',
    count: 1,
  })).filter((t) => t.at % 10 >= 3 || t.at >= 20)
  m.layout = [shirt, ...other]
  m.worn = [{ slot: 4, item: '95.0' }]
  expect(move(s, 0, 90)).toBe(s)
  const next = reload(
    act(s, {
      type: 'pocket',
      actor: 'player',
      item: '78.3',
      at: 0,
      garment: '95.0',
      to: 'pocket',
      rotateFirst: true,
    }),
  )
  expect(next.team.player.layout).toEqual(other)
  expect(next.team.player.worn![0].pocket).toEqual([{ ...shirt, angle: 90 }])
  expect(carried(next.team.player)).toEqual(carried(m))
})
