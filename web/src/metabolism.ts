import { z } from 'zod'
import { nutrition, loadRules, climateRules, movement } from './content.json'
import type { ItemKey } from './inventory'

export const needs = ['water', 'food'] as const
export type Need = (typeof needs)[number]
export const limit = {
  food: nutrition.food[4].at,
  water: nutrition.water[4].at,
}
const uses: Partial<Record<ItemKey, typeof nutrition.uses.dirty>> =
  nutrition.uses
export function effect(item: ItemKey) {
  if (item === 'boiled') return uses.water
  return Object.hasOwn(uses, item) ? uses[item] : undefined
}
export function risk(item: ItemKey) {
  const ids = effect(item)?.risks
  if (!ids?.length) return ''
  if (item === 'dirty')
    return '未鉴定水可能引起霍乱或肠胃炎。可先在营火旁煮沸。'
  return (
    '食用可能导致' +
    ids.map((id) => (id === 77 ? '中毒' : '肠胃炎')).join('、') +
    '。'
  )
}
// A meal can temporarily reduce debt below zero. EndTurn floors it only
// after adding the hourly cost. Blood loss adds 0.15h, other effects include quarter-hours.
const hours = z.number().multipleOf(0.05)
// Retain the combination used to refill AP even if the actor unloads or
// eats before the next save. Only accept modifiers supported by the XML.
const refills = new Set(
  nutrition.food.flatMap((food) =>
    nutrition.water.flatMap((water) =>
      loadRules.levels.flatMap((load) =>
        climateRules.levels.flatMap((t) => {
          const n = food.moves + water.moves + load.moves + t.moves
          // Up to 5 for both legs, 2 for pain, 1 each for concussion, pneumonia and blood loss.
          return Array.from({ length: 11 }, (_, loss) => [
            n - loss,
            n - movement.barefoot - loss,
          ]).flat()
        }),
      ),
    ),
  ),
)
export const debtSchema = z.object({
  food: hours.max(limit.food + 1),
  water: hours.max(limit.water + 2),
  // The AP refill uses active modifiers before the new status is applied.
  moves: z
    .number()
    .int()
    .refine((v) => refills.has(v)),
})
export type Debt = z.infer<typeof debtSchema>
type Meters = { food: number; water: number; health: number; debt?: Debt }
export function stage(key: Need, hours: number) {
  const levels = nutrition[key]
  for (let i = levels.length - 1; i > 0; i--)
    if (hours >= levels[i].at) return levels[i]
  return levels[0]
}
export function nextStage(key: Need, hours: number, rate = 1) {
  const next = nutrition[key].find((level) => level.at > Math.max(0, hours))
  // Even a large surplus is cleared at the next hourly update.
  if (next && rate > 0)
    return {
      ...next,
      remaining: Math.ceil((next.at - Math.max(-rate, hours)) / rate),
    }
}
export function needsSupply(key: Need, hours: number) {
  return hours >= nutrition[key][1].at
}
export function penalty(debt: Debt) {
  return stage('water', debt.water).moves + stage('food', debt.food).moves
}
export function updateMeters(m: Meters) {
  const d = m.debt!
  for (const key of needs) {
    const fatal = stage(key, d[key]).fatal
    m[key] = fatal
      ? 0
      : Math.max(1, Math.round(100 * (1 - Math.max(0, d[key]) / limit[key])))
    if (fatal) m.health = 0
  }
}
export function initDebt(m: Meters) {
  function convert(key: Need) {
    // An old empty demo gauge did not mean instant death.
    return Math.min(
      limit[key] - 1,
      Math.round(((100 - m[key]) * limit[key]) / 100),
    )
  }
  m.debt = { food: convert('food'), water: convert('water'), moves: 0 }
  updateMeters(m)
}
