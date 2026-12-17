import { modifier } from './skills'
import { bloodState } from './blood'
import { isWater, traction } from './grid'
import { bottle, loadRules, pack } from './content.json'
import { items, layout, supplies, type Carrier, type Stack } from './inventory'
import { restLevel } from './rest'
import { needs, stage } from './metabolism'

// All imported weights are exact to the gram. Sum integers so the threshold
// comparison is independent of item order and fractional stack weights.
const grams = (kg: number) => Math.round(kg * 1000)
export function stackGrams({
  item,
  count,
  pocket,
}: Pick<Stack, 'item' | 'count' | 'pocket'>): number {
  const contents = item === 'food' ? grams(loadRules.soupWeight) : 0
  const shell = isWater(item) ? grams(bottle.weight) : 0
  return (
    (pocket ?? []).reduce((g, t) => g + stackGrams(t), 0) +
    shell +
    count * (grams(items[item].weight) + contents)
  )
}
export function loadLevel(weight: number, capacity: number) {
  for (let i = loadRules.levels.length - 1; i > 0; i--) {
    const level = loadRules.levels[i]
    if (weight >= capacity * level.fraction) return level
  }
  return loadRules.levels[0]
}
export function carried(m: Carrier) {
  const d = m.debt
  const capacity = Math.max(
    0,
    grams(
      loadRules.capacity +
        traction(m).capacity +
        bloodState(m.blood).capacity +
        modifier(m, 'capacity') +
        restLevel(m.rest).capacity +
        (d ? needs.reduce((sum, k) => sum + stage(k, d[k]).capacity, 0) : 0),
    ),
  )
  const stacks = layout(m)
  // An old totals-only save may have more stacks than the grid can hold.
  const packedWeight = stacks
    ? stacks.reduce((n, t) => n + stackGrams(t), grams(pack.weight))
    : supplies.reduce((n, item) => {
        const count = m.bag[item]
        if (item === 'water')
          return (
            n +
            Math.ceil(count / items.water.limit) * grams(bottle.weight) +
            count * grams(items.water.weight)
          )
        return n + stackGrams({ item, count })
      }, grams(pack.weight))
  const weight =
    packedWeight +
    (m.vehicle ? stackGrams(m.vehicle) : 0) +
    (m.hands ?? []).reduce((sum, t) => sum + stackGrams(t), 0) +
    (m.worn ?? []).reduce((g, w) => g + stackGrams({ ...w, count: 1 }), 0)
  const level = loadLevel(weight, capacity)
  return { weight, capacity, level }
}
export function kilos(g: number) {
  return (g / 1000).toFixed(g % 10 === 0 ? 2 : 3)
}
