import { z } from 'zod'
import { commerce, field } from './content.json'
import { random } from './random'
import { clock } from './clock'
import {
  isVehicle,
  isModule,
  items,
  isWater,
  durable,
  type ItemKey,
} from './grid'
import { itemName, layout, takeOne, receive, canReceive } from './inventory'
import { describe, has, type Skill } from './skills'
import { generate, put } from './scavenge'
import { indexAt } from './world'
import type { Game } from './state'
const shops = commerce.shops
  .filter((t) => t.nRestockTreasureID !== 3)
  .map((r) => ({ ...r, cell: indexAt('michigan', r.nX, r.nY)! }))
export function marketAt(s: Game) {
  return shops.find((shop) => shop.cell === s.player)
}
type Product = ItemKey | '89.1'
function sellable(k: string): k is Product {
  return (
    k === '89.1' || (Object.hasOwn(items, k) && !isWater(k) && k !== '101.0')
  )
}
const count = z.number().int().positive()
const stock = z
  .object({
    item: z.custom<Product>((v) => typeof v === 'string' && sellable(v)),
    count,
    life: z.number().positive().max(1).optional(),
  })
  .refine((t) => t.life === undefined || durable(t.item))
type Lot = z.infer<typeof stock>
const store = z.object({
  day: count,
  lots: z.array(stock),
  revision: z.number().int().nonnegative(),
})
export const purseSchema = z.object({
  cents: z.number().int().nonnegative(),
  band: z.literal(true).optional(),
  stores: z.record(
    z.string().refine((k) => shops.some((shop) => String(shop.cell) === k)),
    store,
  ),
})
export function money(cents: number) {
  return '$' + (cents / 100).toFixed(2)
}
export function productName(s: Game, key: Product) {
  return key === '89.1'
    ? '底特律大都市追踪手环'
    : describe(s.team.player, key, itemName(key))
}
const prices: Record<string, number[]> = commerce.prices
export function price(s: Game, k: Product, life = 1) {
  const ref = k === '89.1' ? k : k === 'food' ? '101.0' : items[k].definition
  const ability = field.skill.identify[ref as keyof typeof field.skill.identify]
  const base =
    prices[ref]?.[
      ability && has(s.team.player, ability.skill as Skill) ? 1 : 0
    ] ?? 0
  return Math.max(0, Math.round(base * life * 100))
}
function add(lots: Lot[], item: Product, count: number, life?: number) {
  const prev = lots.find((t) => t.item === item && t.life === life)
  if (prev) prev.count += count
  else lots.push({ item, count, ...(life !== undefined ? { life } : {}) })
}
export function listings(s: Game) {
  const shop = marketAt(s)
  if (!shop) return
  const day = clock(s.turn).day
  const saved = s.purse?.stores[s.player]
  if (saved?.day === day) return saved
  const cursor = {
    seed: (s.mapSeed! ^ s.player ^ Math.imul(day, 0x9e3779b9)) >>> 0,
  }
  const finds = generate(shop.nRestockTreasureID, () => random(cursor))
  const lots: Lot[] = []
  const mapped: Record<string, string> = {
    '86.0': 'parts',
    '94.2': 'kit',
    '101.0': 'food',
  }
  for (const [ref, n] of Object.entries(finds)) {
    const key = mapped[ref] ?? ref
    if (n > 0 && sellable(key) && price(s, key) > 0) add(lots, key, n)
  }
  return { lots, day, revision: 0 }
}
export type Trade = {
  type: 'trade'
  cell: number
  day: number
  revision: number
  item: Product
  at: number
  side: 'buy' | 'sell'
}
export function tradeIssue(s: Game, a: Trade) {
  const shop = marketAt(s),
    stock = listings(s)
  if (
    !stock ||
    !shop ||
    s.player !== a.cell ||
    stock.day !== a.day ||
    stock.revision !== a.revision ||
    !sellable(a.item)
  )
    return '交易已变更'
  if (a.side === 'buy') {
    const offer = stock.lots[a.at]
    if (!offer || offer.item !== a.item) return '已售出'
    if ((s.purse?.cents ?? 0) < price(s, a.item, offer.life)) return '余额不足'
    if (a.item === '89.1') return s.purse?.band ? '已有手环' : undefined
    if (
      !isVehicle(a.item) &&
      !isModule(a.item) &&
      !canReceive(s.team.player, a.item, { durability: offer.life })
    )
      return '背包装不下'
  } else {
    if (!shop.bBuys || a.item === '89.1') return '不收购'
    const t = layout(s.team.player)?.find(
      (t) => t.at === a.at && t.item === a.item,
    )
    if (!t || t.pocket?.length || t.angle || !price(s, t.item, t.durability))
      return '请先清空或转正'
  }
}
export function trade(s: Game, a: Trade) {
  if (tradeIssue(s, a)) return
  const stock = listings(s)!
  const purse = (s.purse ??= { cents: 0, stores: {} })
  const name = productName(s, a.item)
  let delta: number
  if (a.side === 'buy') {
    const lot = stock.lots[a.at]
    if (a.item === '89.1') purse.band = true
    else if (isVehicle(a.item) || isModule(a.item))
      put(s, s.player, a.item, 1, lot.life)
    else if (!receive(s.team.player, a.item, lot.life)) return
    delta = -price(s, a.item, lot.life)
    if (!--lot.count) stock.lots.splice(a.at, 1)
  } else {
    if (a.item === '89.1') return
    const t = takeOne(s.team.player, a.item, a.at)
    if (!t) return
    delta = price(s, a.item, t.durability)
    add(stock.lots, a.item, 1, t.durability)
  }
  purse.cents += delta
  stock.revision++
  purse.stores[s.player] = stock
  return (
    (delta > 0 ? '卖出' : '购入') + name + '，余额 ' + money(purse.cents) + '。'
  )
}
