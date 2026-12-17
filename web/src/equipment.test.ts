import { test, expect } from 'vitest'
import { expedition, saveSchema, type Game } from './state'
import { beginStory, responses } from './story'
import { put } from './scavenge'
import { act } from './game'
import { carried } from './load'
import { endurance } from './fieldwork'
import { layout, receive } from './inventory'
import {
  energy,
  handEffect,
  pocketKey,
  validPocket,
  type Stack,
  type ItemKey,
} from './grid'
import { factory, refill } from './power'
import { devices, type GearAction } from './equipment'
import { ageFood } from './freshness'
import { equipment } from './content.json'

const fresh = () => expedition(110, 'cryo', { player: ['91.0'] })
function reload(s: Game) {
  return saveSchema.parse(JSON.parse(JSON.stringify(s)))
}
function run(s: Game, a: GearAction) {
  const changed = act(s, a)
  expect(changed).not.toBe(s)
  return reload(changed)
}
const gear = (s: Game) =>
  ({ type: 'gear', actor: 'player', cell: s.player }) as const
function add(s: Game, item: ItemKey, power = 0) {
  const t: Stack = { item, count: 1, at: 0 }
  if (power) expect(refill(t, power)).toBe(0)
  expect(receive(s.team.player, item, undefined, t)).toBe(true)
  return address(s, item)
}
function address(s: Game, item: ItemKey) {
  const t = devices(s.team.player).find((d) => d.t.item === item)!.t
  return { at: t.at, item }
}
test('slot 207 accepts one vehicle, alters actual load, keeps cargo when parked and breaks once', () => {
  let s = fresh()
  const cell = s.player
  put(s, cell, '3.4', 1, 0.006)
  const a = {
    ...gear(s),
    item: '3.4',
    op: 'hitch',
    key: '',
    life: 0.006,
  } as const
  const base = carried(s.team.player)
  expect(act(s, { ...a, cell: cell + 1 })).toBe(s)
  s = run(s, a)
  expect(act(s, a)).toBe(s)
  expect(carried(s.team.player)).toMatchObject({
    weight: base.weight + 19500,
    capacity: base.capacity + 150000,
  })
  expect(endurance(s).left).toBe(0)
  expect(act(s, { type: 'run', cell })).toBe(s)
  const t = layout(s.team.player)!.find((t) => t.item === 'food')!
  const root = { vehicle: true, at: 207, item: '3.4' } as const
  s = reload(
    act(s, {
      type: 'container',
      route: { root, inside: [] },
      actor: 'player',
      item: t.item,
      at: t.at,
      to: 'pocket',
    }),
  )
  const v = s.team.player.vehicle!
  expect(v.pocket?.[0].item).toBe('food')
  const key = pocketKey(v.pocket)
  s = run(s, { ...a, key, op: 'park' })
  ageFood(s)
  expect(s.ground.find((t) => t.item === '3.4')?.durability).toBe(0.006)
  s = run(s, { ...a, key })
  ageFood(s)
  expect(s.team.player.vehicle?.durability).toBe(0.003)
  ageFood(s)
  expect(s.team.player.vehicle).toBeUndefined()
  expect(reload(s).ground.some((t) => t.item === '86.3')).toBe(true)
})
test('loaded 16x16 cargo validates the last cell, bounds and formats', () => {
  const t: Stack = { item: '39.0', at: 255, count: 1 }
  expect(validPocket('3.4', [t])).toBe(true)
  expect(validPocket('3.4', [{ ...t, at: 256 }])).toBe(false)
  expect(validPocket('3.4', [{ ...t, item: '10.3', at: 0 }])).toBe(false)
})
test('Grayling uses vehicle condition 477 before 811 and offers the fence warning', () => {
  const s = expedition(110, 'michigan')
  beginStory(s)
  s.story!.node = 1929
  const dest = () => responses(s).flatMap((e) => e.edges.map((o) => o.dest))
  expect(dest()).toContain(1937)
  s.team.player.vehicle = { at: 207, item: '3.2', count: 1 }
  expect(dest()).toContain(2092)
  expect(dest()).not.toContain(1937)
})
test('independent AA cells power hand light for two hourly ticks and retain the empty shells', () => {
  let s = fresh()
  const device = add(s, '34.0')
  const toggle = { ...gear(s), device, op: 'switch', mode: 'On' } as const
  expect(act(s, toggle)).toBe(s)
  for (let i = 0; i < 2; i++) {
    const source = add(s, '33.1', 1)
    s = run(s, { ...gear(s), device, op: 'fit', source })
  }
  s = run(s, toggle)
  s = reload(
    act(s, {
      type: 'hand',
      actor: 'player',
      cell: s.player,
      op: 'hold',
      from: 'pack',
      item: '34.1',
      at: device.at,
      durability: 1,
      slot: 20,
    }),
  )
  expect(handEffect(s.team.player, 'light')).toBe(0.8)
  s = reload(act(s, { type: 'end' }))
  expect(energy(s.team.player.hands![0])).toBe(1)
  s = reload(act(s, { type: 'end' }))
  expect(s.team.player.hands![0].item).toBe('34.0')
  expect(s.team.player.hands![0].pocket).toHaveLength(2)
  expect(handEffect(s.team.player, 'light')).toBe(0)
})
test('GPS uses charge and leaves remembered terrain, removing the battery hides software', () => {
  let s = fresh()
  const device = add(s, '8.8'),
    source = add(s, '33.3', 21)
  s = run(s, { ...gear(s), device, op: 'fit', source })
  put(s, s.player, '35.5')
  const install = { ...gear(s), device, op: 'install', module: '35.5' } as const
  expect(act(s, install)).toBe(s)
  s = run(s, { ...gear(s), device, op: 'switch', mode: 'On' })
  const on = address(s, '8.9')
  s = run(s, { ...install, device: on })
  const seen = s.seen.length
  s = run(s, { ...gear(s), device: on, op: 'launch', program: '35.5' })
  expect(s.seen.length).toBeGreaterThan(seen)
  const t = devices(s.team.player)[0].t
  expect(energy(t)).toBe(20)
  s = run(s, { ...gear(s), device: on, op: 'remove', part: t.pocket![0] })
  expect(act(s, { ...gear(s), device, op: 'remove', part: t.pocket![1] })).toBe(
    s,
  )
  expect(
    energy(devices(s.team.player).find((d) => d.t.item === '33.3')!.t),
  ).toBe(20)
})
test('legacy equipment does not roll a new battery and invalid charges are rejected', () => {
  const s = fresh()
  s.survey!.cells[s.player].loose['3.4'] = 1
  add(s, '34.0')
  const r = reload(s)
  expect(r.ground.some((t) => t.item === '3.4')).toBe(true)
  expect(energy(devices(r.team.player)[0].t)).toBe(0)
  expect(reload(r)).toEqual(r)
  expect(validPocket('33.1', [{ item: '10.3', at: 0, count: 21 }])).toBe(false)
  expect(validPocket('34.1')).toBe(false)
})
test('battery saturation, RTG regeneration and nested ground discharge', () => {
  const s = fresh()
  const lamp = factory('34.0', (id) => ({
    [id === 425 ? '33.1' : '10.3']: id === 425 ? 4 : 20,
  }))
  expect(energy(lamp)).toBe(80)
  put(s, s.player, '34.1', 1, undefined, lamp.pocket)
  const t = factory('33.6', () => ({ '10.3': 235 }))
  put(s, s.player, t.item, 1, undefined, t.pocket)
  ageFood(s)
  const r = reload(s)
  expect(energy(r.ground.find((t) => t.item === '34.1')!)).toBe(79)
  expect(energy(r.ground.find((t) => t.item === '33.6')!)).toBe(240)
})
test('all vehicle components survive a save after breakage', () => {
  for (const item of Object.keys(equipment.vehicles)) {
    const s = fresh()
    s.team.player.vehicle = {
      at: 207,
      count: 1,
      item: item as ItemKey,
      durability: 0.0001,
    }
    ageFood(s)
    expect(reload(s).team.player.vehicle).toBeUndefined()
  }
})
test('Grayling confiscates only vehicles at the current gate, preserving nested contents through reload', () => {
  let s = expedition(110, 'michigan')
  beginStory(s)
  s.story!.node = 1929
  s.story!.visited.push(1929)
  put(s, s.player, '3.4', 1, 0.42, [{ item: '39.0', count: 1, at: 255 }])
  s.team.ally.vehicle = { item: '3.2', at: 207, count: 1 }
  const key = responses(s).find((r) =>
    r.edges.some((e) => e.dest === 1937),
  )!.key
  s = reload(act(s, { type: 'choice', node: 1929, key }))
  expect(s.ground.some((g) => g.item === '3.4')).toBe(false)
  expect(s.story?.locker?.[0]).toMatchObject({
    item: '3.4',
    durability: 0.42,
    pocket: [{ item: '39.0', at: 255 }],
  })
  expect(s.team.ally.vehicle?.item).toBe('3.2')
  expect(reload(s)).toEqual(s)
})
test('laptop and phone pay separate software costs. Unknown skill and stale target cannot bypass the lock', () => {
  let s = fresh()
  s.team.player.bag = { food: 0, water: 0, kit: 0, parts: 0 }
  function start(item: ItemKey, battery: ItemKey, n: number) {
    const device = add(s, item),
      source = add(s, battery, n)
    s = run(s, { ...gear(s), device, op: 'fit', source })
    s = run(s, { ...gear(s), device, op: 'switch', mode: 'On' })
  }
  start('8.1', '33.2', 120)
  start('8.10', '33.5', 20)
  const locked = address(s, '8.3')
  const unlock = { ...gear(s), device: locked, op: 'unlock' } as const
  const novice = structuredClone(s)
  delete novice.team.player.skills
  expect(act(novice, unlock)).toBe(novice)
  s = run(s, unlock)
  const device = address(s, '8.6')
  put(s, s.player, '35.2')
  s = run(s, { ...gear(s), device, op: 'install', module: '35.2' })
  const launch = {
    ...gear(s),
    device,
    op: 'launch',
    program: '35.2',
    target: address(s, '8.11'),
  } as const
  s = run(s, launch)
  expect(act(s, launch)).toBe(s)
  const list = devices(s.team.player).map((d) => [d.t.item, energy(d.t)])
  expect(list).toEqual([
    ['8.6', 90],
    ['8.13', 17],
  ])
})
test('GPS marks Detroit once without revealing live occupants. A handheld phone can also run the lamp app', () => {
  let s = expedition(19, 'michigan')
  const device = add(s, '8.12'),
    source = add(s, '33.5', 9)
  s = run(s, { ...gear(s), device, op: 'fit', source })
  s = run(s, { ...gear(s), device, op: 'switch', mode: 'On' })
  const on = address(s, '8.13')
  for (const module of ['35.7', '35.6'] as const) {
    put(s, s.player, module)
    s = run(s, { ...gear(s), device: on, op: 'install', module })
  }
  const mark = {
    ...gear(s),
    device: on,
    op: 'launch',
    program: '35.7',
    marker: 'detroit',
  } as const
  const seen = s.seen.length
  s = run(s, mark)
  expect(s.seen).toHaveLength(seen + 1)
  expect(act(s, mark)).toBe(s)
  s = run(s, { ...gear(s), device: on, op: 'launch', program: '35.6' })
  s = reload(
    act(s, {
      type: 'hand',
      actor: 'player',
      cell: s.player,
      op: 'hold',
      from: 'pack',
      item: '8.19',
      at: on.at,
      durability: 1,
      slot: 21,
    }),
  )
  expect(handEffect(s.team.player, 'light')).toBe(0.8)
})
test('isolated battery transfer preserves units and refuses a full cell', () => {
  let s = fresh()
  const source = add(s, '33.2', 33),
    device = add(s, '33.1', 19)
  const transfer = { ...gear(s), device, op: 'transfer', source } as const
  s = run(s, transfer)
  expect(devices(s.team.player).map((d) => energy(d.t))).toEqual([32, 20])
  expect(act(s, transfer)).toBe(s)
})
test('expired RTG yields its XML debris once, without loose electricity', () => {
  const s = fresh()
  s.ground = []
  put(s, s.player, '33.6', 1, 0.0001)
  ageFood(s)
  const next = reload(s)
  expect(next.ground.map((g) => g.item).sort()).toEqual(['32.1', 'parts'])
  const parts = next.ground.find((g) => g.item === 'parts')!
  expect(parts.count).toBeGreaterThanOrEqual(8)
  expect(parts.count).toBeLessThanOrEqual(12)
})
