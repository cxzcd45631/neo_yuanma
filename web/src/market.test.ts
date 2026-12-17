import { expect, test } from 'vitest'
import { expedition, saveSchema, refreshExploration } from './state'
import { act } from './game'
import { layout } from './inventory'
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
  const n = saveSchema.parse(act(s, a))
  expect(n.purse).toMatchObject({ band: true, cents: 0 })
  expect(act(n, a)).toBe(n)
})
