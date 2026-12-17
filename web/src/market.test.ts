import { expect, test } from 'vitest'
import { expedition, saveSchema, refreshExploration } from './state'
import { act } from './game'
import { layout, receive } from './inventory'
import { indexAt } from './world'
import { listings, price } from './market'
function start() {
  const s = expedition(17, 'michigan')
  s.player = indexAt('michigan', 57, 194)!
  s.returnVisit = 'away'
  refreshExploration(s)
  return saveSchema.parse(s)
}
test('preview is free, sell and buy back exactly one unit; reject duplicate and stale quotes', () => {
  const s = start(),
    stock = listings(s)!
  expect(stock.lots.some((t) => t.item === '89.1')).toBe(true)
  expect(s.purse).toBeUndefined()
  const sale = {
    type: 'trade',
    cell: s.player,
    item: 'kit',
    side: 'sell',
    at: layout(s.team.player)!.find((t) => t.item === 'kit')!.at,
    day: 1,
    revision: 0,
  } as const
  const n = saveSchema.parse(act(s, sale))
  expect(n.purse?.cents).toBe(2000)
  expect(act(n, sale)).toBe(n)
  const a = {
    ...sale,
    revision: 1,
    at: listings(n)!.lots.findIndex((t) => t.item === 'kit'),
    side: 'buy',
  } as const
  const back = saveSchema.parse(act(n, a))
  expect(back.purse?.cents).toBe(0)
  expect(back.team.player.bag.kit).toBe(1)
  n.turn = 19
  expect(act(n, a)).toBe(n)
  expect(listings(n)!.day).toBe(2)
})
test('cash and space both gate purchase; durability changes single-item value', () => {
  const s = start(),
    stock = listings(s)!
  const a = {
    type: 'trade',
    cell: s.player,
    item: '89.1',
    side: 'buy',
    at: stock.lots.findIndex((t) => t.item === '89.1'),
    day: 1,
    revision: 0,
  } as const
  expect(price(s, 'kit', 0.5)).toBe(1000)
  expect(act(s, a)).toBe(s)
  s.purse = { cents: 50000, stores: {} }
  const full = structuredClone(s)
  while (receive(full.team.player, 'kit')) {}
  full.purse!.stores[s.player] = {
    day: 1,
    revision: 0,
    lots: [{ item: 'kit', count: 1 }],
  }
  expect(act(full, { ...a, item: 'kit', at: 0 })).toBe(full)
  const n = saveSchema.parse(act(s, a))
  expect(n.purse).toMatchObject({ band: true, cents: 0 })
  expect(act(n, a)).toBe(n)
})
import { gate } from './world'
import { serviceAllowed } from './city'
import { beginStory } from './story'
import { detroit } from './content.json'
import { injury } from './body'
test('DMC admission, bills and treatment are atomic, survive reload and lock travel', () => {
  const s = start()
  s.player = gate
  refreshExploration(s)
  const enter = { type: 'city', op: 'enter' } as const
  expect(act(s, enter)).toBe(s)
  s.purse = { band: true, cents: 40000, stores: {} }
  s.team.player.wounds = [
    { ...injury(102), cut: 0.2, bleed: 0.2, infection: 0.1 },
  ]
  s.team.player.debt!.food = 21
  const n = saveSchema.parse(act(s, enter))
  expect(n.inside).toBe(true)
  expect(act(n, { type: 'end' })).toBe(n)
  const a = { type: 'service', id: 826, balance: 40000 } as const
  const meal = saveSchema.parse(act(n, a))
  expect(meal.team.player.debt?.food).toBe(4)
  expect(act(meal, a)).toBe(meal)
  const healed = saveSchema.parse(act(meal, { ...a, id: 865, balance: 38000 }))
  expect(healed.team.player.wounds?.[0]).toMatchObject({
    infection: 0,
    bleed: 0,
    dressed: true,
  })
  expect(healed.purse?.cents).toBe(400)
  expect(act(healed, { ...a, balance: 400 })).toBe(healed)
  expect(act(healed, { type: 'city', op: 'leave' }).inside).toBeUndefined()
})
test('restaurant ban refuses every meal atomically without blocking the clinic', () => {
  const s = start()
  s.player = gate
  refreshExploration(s)
  beginStory(s)
  s.story!.node = 0
  s.story!.flags[345] = 1
  s.purse = { band: true, cents: 40000, stores: {} }
  s.inside = true
  s.team.player.debt!.food = 21
  const meal = { type: 'service', id: 826, balance: 40000 } as const
  for (const id of [835, 826, 820]) expect(serviceAllowed(s, id)).toBe(false)
  expect(serviceAllowed(s, 864)).toBe(true)
  expect(detroit.services.filter((v) => v.effect === 344).map((v) => v.pre)).toEqual([
    [-345], [-345], [-345],
  ])
  expect(act(s, meal)).toBe(s)
  expect(s.purse.cents).toBe(40000)
  const clinic = saveSchema.parse(act(s, { ...meal, id: 864 }))
  expect(clinic.purse!.cents).toBe(21700)
  expect(clinic.team.player.debt!.food).toBeLessThan(0)
  delete s.story!.flags[345]
  const served = saveSchema.parse(act(s, meal))
  expect(served.purse!.cents).toBe(38000)
  expect(served.team.player.debt!.food).toBe(4)
  expect(act(served, meal)).toBe(served)
})
