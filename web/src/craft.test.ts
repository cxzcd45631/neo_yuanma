import { expect, test } from 'vitest'
import { preview, type Recipe } from './craft'
import { act } from './game'
import { campStats, fireAt } from './camp'
import { carried } from './load'
import { layout, receive, receiveBottle } from './inventory'
import { put } from './scavenge'
import { actors, expedition, saveSchema, type Game } from './state'
import { neighbors } from './world'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function field() {
  const s = expedition(123)
  s.mode = 'stay'
  s.ground = []
  for (const actor of actors)
    s.team[actor].bag = { kit: 0, parts: 0, food: 0, water: 0 }
  s.survey!.cells[s.player].loose = {}
  return s
}
function confirm(s: Game, recipe: Recipe, choices?: string[]) {
  const p = preview(s, recipe, choices)
  expect(p.error).toBeUndefined()
  const next = act(s, p.action)
  expect(next).not.toBe(s)
  return reload(next)
}
function fire() {
  const s = field()
  put(s, s.player, '39.0')
  put(s, s.player, '13.2')
  put(s, s.player, '13.0')
  return confirm(s, 'fire')
}
const pack = (s: Game) => layout(s.team.player)!
test('rope preview is pure, spans piles and rejects duplicate or outdated confirmation', () => {
  const s = field()
  s.ap = 1
  receive(s.team.player, '86.1')
  put(s, s.player, '86.1', 2)
  const before = structuredClone(s)
  const { action } = preview(s, 'rope')
  expect(s).toEqual(before)
  const moved = act(s, {
    type: 'transfer',
    from: 'player',
    at: 0,
    item: '86.1',
  })
  expect(moved).not.toBe(s)
  expect(act(moved, action)).toBe(moved)
  expect(act(s, { ...action, picks: Array(3).fill(action.picks[0]) })).toBe(s)
  const made = confirm(s, 'rope')
  expect(made.ap).toBe(0.99)
  expect(made.ground).toEqual([{ item: '86.2', cell: s.player, count: 1 }])
  expect(act(made, action)).toBe(made)
  const taken = act(made, { type: 'pickup', actor: 'player', item: '86.2' })
  const undone = confirm(reload(taken), 'undo')
  expect(undone.ground).toEqual([{ item: '86.1', cell: s.player, count: 3 }])
  expect(undone.ap).toBe(0.98)
  expect(undone.survey?.seed).toBe(s.survey?.seed)
  expect(act(undone, { type: 'move', id: neighbors[s.player][0] }).ap).toBe(0)
  expect(act(undone, { type: 'end' }).ap).toBeGreaterThan(0)
})
test('wrong materials, insufficient balance, full grid, repeated crafting and old integer saves', () => {
  const s = reload(field())
  put(s, s.player, '86.2')
  put(s, s.player, '86.1', 2)
  expect(act(s, preview(s, 'rope').action)).toBe(s)
  put(s, s.player, '86.1', 4)
  s.team.player.layout = Array.from({ length: 100 }, (_, at) => ({
    at,
    item: '39.0',
    count: 1,
  }))
  s.ap = 0.02
  const done = confirm(confirm(s, 'rope'), 'rope')
  expect(done.ap).toBe(0)
  expect(done.ground[0].count).toBe(3)
  expect(act(done, preview(done, 'undo').action)).toBe(done)
  expect(saveSchema.safeParse({ ...done, ap: 0.001 }).success).toBe(false)
})
test('found ropes survive stacking and handoff and use the same component table', () => {
  const s = field()
  receive(s.team.player, '86.2')
  receive(s.team.player, '86.2')
  const given = act(s, { type: 'transfer', from: 'player', item: '86.2' })
  const back = act(reload(given), {
    type: 'transfer',
    from: 'ally',
    item: '86.2',
  })
  expect(pack(back)[0].count).toBe(2)
  const result = confirm(back, 'undo')
  expect(pack(result)[0].count).toBe(1)
  expect(result.ground[0].count).toBe(3)
})
test('only the selected lighter wears, including breakage and stale condition', () => {
  const s = field()
  put(s, s.player, '13.2')
  receive(s.team.player, '39.0', 0.51231)
  receive(s.team.player, '39.0', 0.51232)
  const before = structuredClone(s)
  const p = preview(s, 'spark')
  const picks = [p.action.picks[0], p.fields[1].options[1].key]
  const after = confirm(s, 'spark', picks)
  expect(s).toEqual(before)
  expect(pack(after).map((x) => x.durability)).toEqual([0.51231, 0.50232])
  expect(pack(act(after, { type: 'end' }))).toEqual(pack(after))
  pack(s)[0].durability = 0.01
  expect(act(s, p.action)).toBe(s)
  expect(pack(confirm(s, 'spark')).map((x) => x.durability)).toEqual([0.51232])
})
test('tool condition in nested storage, ground grouping, pickup and handoff', () => {
  const s = field()
  s.team.player.layout = [
    {
      item: '27.0',
      count: 1,
      at: 0,
      pocket: [
        {
          item: '5.3',
          count: 1,
          at: 0,
          pocket: [{ item: '39.0', at: 0, count: 1, durability: 0.631 }],
        },
      ],
    },
  ]
  const dropped = act(reload(s), {
    type: 'container',
    actor: 'player',
    route: { root: { item: '27.0', at: 0 }, inside: [{ item: '5.3', at: 0 }] },
    item: '39.0',
    at: 0,
    to: 'ground',
  })
  expect(dropped.ground[0].durability).toBe(0.631)
  put(dropped, s.player, '39.0', 2, 0.632)
  put(dropped, s.player, '13.2')
  const lit = confirm(dropped, 'spark')
  expect(
    lit.ground
      .filter((g) => g.item === '39.0')
      .map((g) => g.durability)
      .sort(),
  ).toEqual([0.621, 0.632])
  const got = act(lit, {
    type: 'pickup',
    actor: 'player',
    item: '39.0',
    durability: 0.621,
  })
  const given = act(got, { type: 'transfer', from: 'player', item: '39.0' })
  expect(layout(reload(given).team.ally)![0].durability).toBe(0.621)
})
test('ground fire affects both occupants, decays once per hour even while away, and yields ash', () => {
  let s = fire()
  s.ally = s.player
  const cell = s.player
  const cold = structuredClone(s)
  delete cold.camps!.cells[cell].fire
  for (const actor of actors)
    expect(campStats(s, actor).min).toBe(campStats(cold, actor).min - 40)
  const end = (game: Game) => reload(act(game, { type: 'end' }))
  s = end(s)
  expect(fireAt(s, cell)?.life).toBe(0.6)
  const without = end(cold)
  for (const actor of actors)
    expect(s.team[actor].core!).toBeGreaterThan(without.team[actor].core!)
  const away = act(s, { type: 'move', id: neighbors[cell][0] })
  expect(away.player).not.toBe(cell)
  expect(fireAt(away, away.player)).toBeUndefined()
  s = end(away)
  expect(fireAt(s, cell)?.life).toBe(0.2)
  s = act(s, { type: 'move', id: cell })
  expect(fireAt(s, s.player)?.life).toBe(0.2)
  s = end(s)
  expect(fireAt(s, cell)?.item).toBe('97.1')
  expect(campStats(s, 'player').min).toBe(-10)
  expect(s.ground.find((x) => x.item === '87.0')?.count).toBe(4)
  s = end(s)
  expect(fireAt(s, cell)).toBeUndefined()
  expect(s.ground.find((x) => x.item === '87.0')?.count).toBe(6)
  expect(campStats(s, 'player').min).toBe(0)
})
test('boiling rejects missing tools, extinguished heat and lack of receiver without spending', () => {
  const s = fire()
  receiveBottle(s.team.player, 2)
  expect(preview(s, 'boil').error).toContain('容器')
  put(s, s.player, '32.0')
  const before = structuredClone(s)
  const p = preview(s, 'boil')
  expect(p.error).toContain('空瓶')
  expect(act(s, p.action)).toBe(s)
  expect(s).toEqual(before)
  receive(s.team.player, '11.4')
  const ready = preview(s, 'boil')
  delete s.camps!.cells[s.player].fire
  expect(act(s, ready.action)).toBe(s)
  expect(preview(s, 'boil').error).toContain('热源')
})
test('full and half bottles, splitting, handoff, drinking and weight conservation', () => {
  const s = fire()
  receiveBottle(s.team.player, 2, 90)
  receive(s.team.player, '11.4')
  put(s, s.player, '32.0')
  const weight = carried(s.team.player).weight
  const first = confirm(s, 'boil')
  expect(first.ap).toBe(4.55)
  expect(first.ground.find((g) => g.item === '32.0')?.durability).toBe(0.99999)
  expect(pack(first).map((t) => t.item)).toEqual(['water', 'boiled'])
  const second = confirm(first, 'boil')
  expect(pack(second)[0]).toMatchObject({ item: 'boiled', angle: 90 })
  expect(carried(second.team.player).weight).toBe(weight)
  expect(second.team.player.bag.water).toBe(2)
  const [a, b] = pack(second)
  const merged = act(second, {
    type: 'merge',
    from: 'player',
    to: 'player',
    at: a.at,
    into: b.at,
  })
  expect(pack(merged)[0].item).toBe('11.4')
  const split = act(reload(merged), { type: 'split', from: 'player', at: b.at })
  expect(pack(split)).toEqual(pack(second))
  const passed = act(split, { type: 'passBottle', from: 'player', at: a.at })
  expect(passed.team.ally.bag.water).toBe(1)
  const bottle = layout(passed.team.ally)![0]
  expect(bottle.item).toBe('boiled')
  const drank = reload(
    act(passed, { type: 'use', actor: 'ally', item: 'boiled', at: bottle.at }),
  )
  expect(drank.team.ally.bag.water).toBe(0)
  expect(drank.team.ally.debt!.water).toBeLessThan(0)
  expect(layout(drank.team.ally)!.map((t) => t.item)).toEqual(['11.4'])
})
test('loose water and ground bottles retain provenance through pickup and quick transfer', () => {
  const s = fire()
  put(s, s.player, '32.1')
  s.survey!.cells[s.player].loose['98.2'] = 1
  receive(s.team.player, '11.4')
  const boiled = confirm(s, 'boil')
  expect(boiled.survey!.cells[s.player].loose).toEqual({})
  expect(pack(boiled)[0].item).toBe('boiled')
  const shared = act(boiled, {
    type: 'transfer',
    from: 'player',
    item: 'water',
  })
  expect(layout(shared.team.ally)![0].item).toBe('boiled')
  put(shared, s.player, 'bottle1')
  const treated = confirm(shared, 'boil')
  expect(treated.ground.some((g) => g.item === 'boiled1')).toBe(true)
  const picked = act(treated, {
    type: 'pickup',
    actor: 'player',
    item: 'boiled1',
  })
  const drop = reload(
    act(picked, { type: 'drop', actor: 'player', at: 0, item: 'boiled' }),
  )
  expect(drop.ground).toEqual(treated.ground)
  expect(drop.team.player.bag.water).toBe(0)
})
test('aid and site costs retain hundredths and enforce the one point threshold', () => {
  const s = field()
  receive(s.team.player, 'kit')
  s.team.player.health = 60
  const site = s.survey!.nextId++
  s.survey!.cells[s.player].locations = [{ id: site, type: '103.8' }]
  s.ap = 2
  put(s, s.player, '86.1', 3)
  const made = confirm(s, 'rope')
  const aid = { type: 'aid', to: 'player' } as const
  const search = { type: 'scavenge', site } as const
  const healed = reload(act(made, aid))
  expect(healed.ap).toBe(0.99)
  expect(act(healed, search)).toBe(healed)
  const searched = reload(act(made, search))
  expect(searched.ap).toBe(0.99)
  expect(act(searched, aid)).toBe(searched)
})
test('full ground bottle uses one receiver and keeps its original shell and direction', () => {
  const s = fire()
  put(s, s.player, '32.1')
  put(s, s.player, 'bottle2', 1, undefined, undefined, 90)
  expect(preview(s, 'boil').error).toContain('空瓶')
  receiveBottle(s.team.player, 1, undefined, 'boiled')
  const result = confirm(s, 'boil')
  expect(pack(result)).toMatchObject([{ item: 'boiled', count: 2 }])
  expect(result.ground.find((t) => t.item === 'bottle1')).toMatchObject({
    count: 1,
    angle: 90,
  })
  const next = confirm(result, 'boil')
  expect(next.ground.find((t) => t.item === 'boiled1')).toMatchObject({
    count: 1,
    angle: 90,
  })
  expect(next.ground.some((t) => t.item === '11.4')).toBe(false)
})
test('treated water keeps its identity inside a bag, cannot mix, and supports automatic drinking', () => {
  const s = field()
  receiveBottle(s.team.player, 1, undefined, 'boiled')
  receiveBottle(s.team.player, 1)
  receive(s.team.player, '5.3')
  const [hot, cold, bag] = pack(s)
  expect(
    act(s, {
      type: 'merge',
      from: 'player',
      to: 'player',
      at: hot.at,
      into: cold.at,
    }),
  ).toBe(s)
  const route = { root: bag, inside: [] }
  const stow = reload(
    act(s, {
      type: 'container',
      actor: 'player',
      item: 'boiled',
      route,
      at: hot.at,
      to: 'pocket',
    }),
  )
  expect(stow.team.player.bag.water).toBe(1)
  expect(carried(stow.team.player).weight).toBe(carried(s.team.player).weight)
  const back = reload(
    act(stow, {
      type: 'container',
      actor: 'player',
      item: 'boiled',
      route,
      at: 0,
      to: 'pack',
    }),
  )
  const passed = act(back, {
    type: 'passBottle',
    from: 'player',
    at: pack(back).find((t) => t.item === 'boiled')!.at,
  })
  passed.team.ally.debt!.water = 20
  const next = reload(act(passed, { type: 'end' }))
  expect(next.team.ally.bag.water).toBe(0)
  expect(layout(next.team.ally)!.map((t) => t.item)).toEqual(['11.4'])
})
