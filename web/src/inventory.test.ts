import { expect, test } from 'vitest'
import { items, pack, bottle } from './content.json'
import { act } from './game'
import { layout, stackRoom, receive, consume, validLayout } from './inventory'
import { companionTurn, plan } from './partner'
import { search } from './rules'
import {
  actors,
  initial,
  other,
  saveSchema,
  type Game,
  type Actor,
} from './state'
import { tiles } from './world'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const water = (s: Game, a: Actor) =>
  layout(s.team[a])!.filter((t) => t.item === 'water')

test('base IDs, storage formats and packed sprite sizes come from XML and PNG', () => {
  expect(items.parts).toMatchObject({ id: 89, definition: '86.0', limit: 20 })
  expect(items.water).toMatchObject({
    id: 36,
    definition: '98.1',
    limit: 2,
    outer: { width: 1, height: 4 },
  })
  expect(pack.accepts).not.toContain(items.water.format)
  expect(bottle.accepts).toContain(items.water.format)
  expect(pack.accepts).toContain(items.water.outer.format)
  expect(items.kit.outer).toMatchObject({ width: 4, height: 4 })
})
test('only source property 88 bypasses subgroup, never group or target limit', () => {
  const w = items.water,
    different = { ...w, definition: '98.0', ignoreSubgroup: true }
  expect(stackRoom(w, different, 1)).toBe(0)
  expect(stackRoom(different, w, 1)).toBe(1)
  expect(stackRoom(different, w, 2)).toBe(0)
  expect(stackRoom(different, items.parts, 1)).toBe(0)
  expect(stackRoom(items.food, items.food, 1)).toBe(0)
})
for (const from of actors) {
  const to = other[from]
  test(
    from + ' partially merges 2 into 1, preserving both owners after reload',
    () => {
      const s = initial()
      s.team[from].bag.water = 2
      s.team[to].bag.water = 1
      const action = {
        type: 'merge',
        from,
        to,
        at: water(s, from)[0].at,
        into: water(s, to)[0].at,
      } as const
      const away = { ...s, player: 70 }
      expect(act(away, action)).toBe(away)
      const next = reload(act(s, action))
      expect(water(next, from)[0].count).toBe(1)
      expect(water(next, to)[0].count).toBe(2)
      expect(act(next, action)).toBe(next)
      expect(s.team[from].bag.water).toBe(2)
    },
  )
  test(
    from + ' splits, reloads and merges in place without duplicating',
    () => {
      const s = initial()
      s.team[from].bag.water = 2
      const at = water(s, from)[0].at
      const split = reload(act(s, { type: 'split', from, at }))
      expect(water(split, from).map((t) => t.count)).toEqual([1, 1])
      expect(act(split, { type: 'split', from, at })).toBe(split)
      expect(act(split, { type: 'merge', from, at, to: from, into: at })).toBe(
        split,
      )
      const merged = act(split, {
        type: 'merge',
        from,
        at,
        to: from,
        into: water(split, from)[1].at,
      })
      expect(water(reload(merged), from).map((t) => t.count)).toEqual([2])
      expect(merged.ap).toBe(s.ap)
      expect(consume(split.team[from], 'water')).toBe(true)
      expect(water(reload(split), from)).toHaveLength(1)
    },
  )
  test(
    from +
      ' cannot pick up or receive a new stack when all 100 cells are occupied',
    () => {
      const s = initial()
      // Twenty upright bottles fill eight rows. Five 2x2 stacks fill the last two.
      s.team[from].bag = { water: 40, parts: 81, kit: 0, food: 0 }
      s.player = 70
      s.ally = 70
      expect(tiles[70].loot).toBe('parts')
      expect(layout(s.team[from])).toHaveLength(25)
      expect(receive(s.team[from], 'parts')).toBe(true)
      s.team[from].bag.parts = 100
      const before = structuredClone(s)
      expect(search(s, from)).toBe(false)
      expect(s).toEqual(before)
      expect(act(s, { type: 'transfer', from: to, item: 'food' })).toBe(s)
      expect(act(s, { type: 'split', from, at: water(s, from)[0].at })).toBe(s)
      expect(reload(s)).toEqual(s)
      if (from === 'player') expect(act(s, { type: 'search' })).toBe(s)
      else {
        s.target = 70
        const next = companionTurn(s)
        expect(next.searched).toEqual([])
        expect(next.target).toBe(70)
        s.target = null
        s.mode = 'gather'
        expect(plan(s).gather).toBe(false)
      }
    },
  )
}
test('bad saved layouts fail closed, excess legacy inventory can still be used', () => {
  const s = initial(),
    m = s.team.player
  m.layout = layout(m)!
  expect(validLayout(m)).toBe(true)
  for (const patch of [{ at: 99 }, { at: m.layout[1].at }, { count: 2 }]) {
    const broken = structuredClone(s)
    Object.assign(broken.team.player.layout![0], patch)
    expect(saveSchema.safeParse(broken).success).toBe(false)
  }
  m.bag.food++
  expect(saveSchema.safeParse(s).success).toBe(false)
  delete m.layout
  m.bag.food = 1000
  const saved = reload(s).team.player
  expect(receive(saved, 'water')).toBe(false)
  expect(consume(saved, 'food')).toBe(true)
  expect(saved.bag.food).toBe(999)
})

test('moving preserves footprint after reload and rejects overlapping or off-grid destinations', () => {
  const s = initial()
  const at = water(s, 'player')[0].at
  const move = { type: 'place', from: 'player', at } as const
  for (const into of [-1, 0, 70, 1.5, Number.NaN]) {
    expect(act(s, { ...move, into })).toBe(s)
  }
  const next = reload(act(s, { ...move, into: 69 }))
  expect(water(next, 'player')[0]).toMatchObject({ at: 69, count: 2 })
  expect(next.team.player.bag).toEqual(s.team.player.bag)
})
for (const actor of actors) {
  test(
    actor + ' can leave water for a teammate on the same cell, exactly once',
    () => {
      const s = initial(),
        friend = other[actor]
      const drop = {
        type: 'drop',
        actor,
        item: 'water',
        at: water(s, actor)[0].at,
      } as const
      const next = reload(act(s, drop))
      expect(next.ground).toEqual([{ cell: s[actor], item: 'water', count: 1 }])
      const pickup = { type: 'pickup', actor: friend, item: 'water' } as const
      expect(act(next, pickup)).toBe(next)
      next[friend] = s[actor]
      const full = structuredClone(next)
      full.team[friend].bag = { water: 40, parts: 100, kit: 0, food: 0 }
      expect(act(full, pickup)).toBe(full)
      const restored = reload(act(next, pickup))
      expect(restored.team[friend].bag.water).toBe(s.team[friend].bag.water + 1)
      expect(restored.team[actor].bag.water).toBe(s.team[actor].bag.water - 1)
      expect(restored.ground).toEqual([])
      expect(act(restored, pickup)).toBe(restored)
      expect(restored.searched).toEqual([])
      expect(restored.ap).toBe(s.ap)
    },
  )
}
test('search, drop and re-pick cannot regenerate fixed loot or spend AP again', () => {
  const s = act(initial(), { type: 'search' })
  const at = layout(s.team.player)!.find((t) => t.item === 'food')!.at
  const dropped = reload(
    act(s, { type: 'drop', actor: 'player', item: 'food', at }),
  )
  expect(act(dropped, { type: 'search' })).toBe(dropped)
  const next = act(dropped, { type: 'pickup', actor: 'player', item: 'food' })
  expect(next.team.player.bag).toEqual(s.team.player.bag)
  expect(next.ap).toBe(s.ap)
  expect(
    saveSchema.safeParse({
      ...dropped,
      ground: [...dropped.ground, ...dropped.ground],
    }).success,
  ).toBe(false)
})

test('v2 without layout or ground keeps totals and assignments through its first pickup', () => {
  const { ground, ...old } = initial()
  const s = saveSchema.parse({ ...old, target: 70 })
  expect(s.ground).toEqual([])
  expect(s.team).toEqual(old.team)
  const next = reload(act(s, { type: 'search' }))
  expect(next.target).toBe(70)
  expect(next.team.player.bag.food).toBe(2)
  expect(next.team.ally).toEqual(old.team.ally)
  expect(next.seen).toEqual(old.seen)
  expect(next.ap).toBe(s.ap - 1)
  expect(act({ ...s, ap: 0 }, { type: 'search' }).searched).toEqual([])
})
test('invalid ground coordinates fail validation even when listed as seen', () => {
  const s = initial()
  expect(
    saveSchema.safeParse({
      ...s,
      seen: [...s.seen, 999],
      ground: [{ cell: 999, item: 'food', count: 1 }],
    }).success,
  ).toBe(false)
})
