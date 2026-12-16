import { expect, test } from 'vitest'
import { act } from './game'
import {
  footprint,
  pocketKey,
  pocketOf,
  type Pocket,
  type Garment,
  type ItemKey,
} from './grid'
import { canMoveStack, layout, receive } from './inventory'
import { carried, stackGrams } from './load'
import {
  actors,
  expedition,
  parts,
  saveSchema,
  type Actor,
  type Game,
} from './state'
import { put } from './scavenge'
import { companionTurn, plan } from './partner'
import { settle } from './survival'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const soup: Pocket = [{ at: 0, item: 'food', count: 1 }]
function field() {
  const s = expedition(42)
  s.ground = []
  s.mode = 'stay'
  return s
}
function stow(s: Game, actor: Actor, item: ItemKey, garment: Garment = '95.0') {
  const at = layout(s.team[actor])!.find((t) => t.item === item)!.at
  return act(s, { type: 'pocket', actor, item, garment, at, to: 'pocket' })
}
for (const actor of actors) {
  test(
    actor +
      ' fills jeans with a can, rejects an oversized kit and a full pocket without losing anything',
    () => {
      let s = field()
      s.team[actor].worn = [{ item: '95.0', slot: 4 }]
      receive(s.team[actor], '86.8')
      const weight = carried(s.team[actor]).weight
      expect(stow(s, actor, 'kit')).toBe(s)
      expect(stow(s, actor, 'water')).toBe(s)
      s = reload(stow(s, actor, 'food'))
      expect(s.team[actor].bag.food).toBe(0)
      expect(s.team[actor].worn![0].pocket).toEqual(soup)
      expect(carried(s.team[actor]).weight).toBe(weight)
      expect(stow(s, actor, '86.8')).toBe(s)
      const take = {
        type: 'pocket',
        actor,
        item: 'food',
        garment: '95.0',
        at: 0,
        to: 'pack',
      } as const
      s = act(s, take)
      expect(s.team[actor].bag.food).toBe(1)
      expect(s.team[actor].worn![0].pocket).toBeUndefined()
      expect(carried(s.team[actor]).weight).toBe(weight)
      expect(act(s, take)).toBe(s)
    },
  )
  test(
    actor +
      ' drops contents at the correct cell on breakage and removes their weight exactly once',
    () => {
      const s = field()
      const m = s.team[actor]
      const before = carried(m).weight
      m.worn = [{ item: '95.0', slot: 4, pocket: soup, durability: 0.0007 }]
      expect(carried(m).weight).toBe(before + 920)
      settle(s)
      expect(m.worn).toBeUndefined()
      expect(carried(m).weight).toBe(before)
      expect(reload(s).ground.filter((g) => g.item === 'food')).toEqual([
        { cell: s[actor], item: 'food', count: 1 },
      ])
    },
  )
}
test('only the top torso layer is accessible regardless of equip order', () => {
  let s = field()
  s.team.player.worn = [
    { slot: 11, item: '78.6' },
    { slot: 11, item: '78.7', pocket: soup },
  ]
  const take = {
    type: 'pocket',
    actor: 'player',
    item: 'food',
    garment: '78.7',
    at: 0,
    to: 'ground',
  } as const
  expect(act(s, take)).toBe(s)
  s = reload(
    act(s, {
      type: 'remove',
      actor: 'player',
      cell: s.player,
      item: '78.6',
      slot: 11,
      to: 'ground',
    }),
  )
  expect(act(s, take).ground.at(-1)?.item).toBe('food')
})
test('packed cargo pants expand, transfer intact and retain the exact inner garment condition', () => {
  let s = field()
  const d = 0.51231
  s.team.player.worn = [{ slot: 4, item: '95.1', durability: 0.4 }]
  receive(s.team.player, '78.3', d)
  const weight = carried(s.team.player).weight
  const allyWeight = carried(s.team.ally).weight
  s = stow(s, 'player', '78.3', '95.1')
  s = reload(
    act(s, {
      type: 'remove',
      actor: 'player',
      cell: s.player,
      slot: 4,
      item: '95.1',
      to: 'pack',
    }),
  )
  const packed = layout(s.team.player)!.find((t) => t.item === '95.1')!
  expect(footprint(packed)).toMatchObject({ width: 3, height: 4 })
  expect(pocketOf(packed.item)?.image).toMatch(/^data:image/)
  expect(canMoveStack([packed], packed, 70)).toBe(false)
  expect(carried(s.team.player).weight).toBe(weight)
  const gift = {
    type: 'transfer',
    from: 'player',
    item: '95.1',
    at: packed.at,
  } as const
  const full = structuredClone(s)
  full.team.ally.bag = { food: 0, parts: 0, water: 40, kit: 0 }
  expect(act(full, gift)).toBe(full)
  s = reload(act(s, gift))
  expect(carried(s.team.player).weight).toBe(weight - stackGrams(packed))
  expect(carried(s.team.ally).weight).toBe(allyWeight + stackGrams(packed))
  const at = layout(s.team.ally)!.find((t) => t.item === '95.1')!.at
  s = act(s, {
    type: 'wear',
    actor: 'ally',
    cell: s.ally,
    from: at,
    slot: 4,
    item: '95.1',
  })
  s = act(s, {
    type: 'pocket',
    actor: 'ally',
    item: '78.3',
    garment: '95.1',
    at: 0,
    to: 'pack',
  })
  expect(layout(s.team.ally)!.find((t) => t.item === '78.3')?.durability).toBe(
    d,
  )
  expect(s.team.ally.worn).toEqual([{ item: '95.1', slot: 4, durability: 0.4 }])
})
test('equal garments with distinct contents remain selectable, no shared references between copies', () => {
  let s = field()
  put(s, s.player, '95.0', 1, 0.5)
  put(s, s.player, '95.0', 2, 0.5, soup)
  s = reload(s)
  expect(s.ground).toHaveLength(2)
  const take = {
    actor: 'player',
    item: '95.0',
    durability: 0.5,
    pocketKey: pocketKey(soup),
  } as const
  s = act(s, { ...take, type: 'wear', from: 'ground', slot: 4, cell: s.player })
  s = act(s, {
    type: 'pocket',
    actor: 'player',
    item: 'food',
    garment: '95.0',
    at: 0,
    to: 'pack',
  })
  expect(s.ground[1].pocket).toEqual(soup)
  s = act(s, { ...take, type: 'pickup' })
  expect(layout(s.team.player)!.find((t) => t.item === '95.0')?.pocket).toEqual(
    soup,
  )
  s = act(s, {
    type: 'drop',
    actor: 'player',
    at: layout(s.team.player)!.find((t) => t.item === '95.0')!.at,
    item: '95.0',
  })
  expect(reload(s).ground[1].pocket).toEqual(soup)
})
test('parts merge in a pocket and count toward the task only while carried', () => {
  let s = field()
  s.team.player.worn = [{ item: '95.0', slot: 4 }]
  s.team.player.bag.parts = 2
  for (let i = 0; i < 2; i++) s = stow(s, 'player', 'parts')
  expect(parts(s)).toBe(2)
  expect(s.team.player.worn![0].pocket).toEqual([
    { at: 0, item: 'parts', count: 2 },
  ])
  s = act(s, {
    type: 'remove',
    actor: 'player',
    item: '95.0',
    slot: 4,
    to: 'ground',
    cell: s.player,
  })
  expect(parts(s)).toBe(0)
  expect(reload(s).ground[0].pocket![0].count).toBe(2)
})
test('reject malformed pockets in saves, including nested and overlapping stacks', () => {
  const s = field()
  for (const pocket of [
    [],
    [...soup, ...soup],
    [{ ...soup[0], at: 1 }],
    [{ ...soup[0], count: 2 }],
    [{ ...soup[0], pocket: soup }],
    [{ ...soup[0], item: '10.4' }],
    [{ ...soup[0], durability: 0.2 }],
  ]) {
    expect(
      saveSchema.safeParse({
        ...s,
        ground: [{ cell: s.player, item: '95.0', count: 1, pocket }],
      }).success,
    ).toBe(false)
  }
  s.team.player.worn = [{ slot: 11, item: '78.3', pocket: soup }]
  expect(saveSchema.safeParse(s).success).toBe(false)
  delete s.team.player.worn
  s.team.player.layout = [
    ...layout(s.team.player)!,
    { item: '95.1', at: 70, count: 1, pocket: soup },
  ]
  expect(saveSchema.safeParse(s).success).toBe(false)
})
test('ally picks the correct instance and considers pocket weight before equipping', () => {
  const s = field()
  s.target = s.ally
  put(s, s.ally, '95.0', 1, 0.8, soup)
  put(s, s.ally, '95.0', 1, 0.8)
  expect(companionTurn(s).team.ally.worn![0].pocket).toEqual(soup)
  const m = s.team.ally
  m.bag = { food: 0, kit: 0, parts: 0, water: 0 }
  s.player = s.ally // Keep the team away from the radio while carrying surplus parts.
  m.bag.parts = Math.floor((carried(m).capacity - carried(m).weight - 700) / 50)
  const original = structuredClone(s)
  expect(plan(s).line).toContain('穿上')
  expect(s).toEqual(original)
  const next = companionTurn(s)
  expect(next.team.ally.worn![0].pocket).toBeUndefined()
  expect(next.ground).toEqual([s.ground[0]])
})

test('a full backpack refuses retrieval but still allows dropping a pocket item', () => {
  const s = field()
  const m = s.team.player
  m.bag = { water: 40, parts: 0, kit: 0, food: 0 }
  for (let i = 0; i < 20; i++) expect(receive(m, '33.0')).toBe(true)
  expect(receive(m, '33.0')).toBe(false)
  m.worn = [{ item: '95.0', slot: 4, pocket: soup }]
  const action = {
    type: 'pocket',
    actor: 'player',
    item: 'food',
    garment: '95.0',
    at: 0,
  } as const
  expect(act(s, { ...action, to: 'pack' })).toBe(s)
  const next = reload(act(s, { ...action, to: 'ground' }))
  expect(next.ground).toEqual([{ cell: s.player, item: 'food', count: 1 }])
  expect(next.team.player.worn![0].pocket).toBeUndefined()
  expect(carried(m).weight - carried(next.team.player).weight).toBe(420)
})
test('shorts accept two small stacks, reject incompatible formats and respect stack limits', () => {
  let s = field()
  const m = s.team.player
  m.worn = [{ item: '95.4', slot: 4 }]
  for (let i = 0; i < 3; i++) receive(m, '33.1')
  receive(m, '86.8')
  receive(m, '10.4')
  expect(stow(s, 'player', '10.4', '95.4')).toBe(s)
  for (let i = 0; i < 3; i++) s = stow(s, 'player', '33.1', '95.4')
  expect(reload(s).team.player.worn![0].pocket).toEqual([
    { at: 0, item: '33.1', count: 2 },
    { at: 1, item: '33.1', count: 1 },
  ])
  expect(stow(s, 'player', '86.8', '95.4')).toBe(s)
})
