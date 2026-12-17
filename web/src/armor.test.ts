import { expect, test } from 'vitest'
import { absorbWorn, mitigate, wornArmor } from './armor'
import { bodyParts } from './body'
import type { Worn } from './clothing'
import { inflict } from './care'
import { wildlife } from './content.json'
import { expedition, saveSchema, type Game } from './state'

const load = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function rollsFor(partId: number, cut: boolean) {
  const slots = bodyParts
    .filter((part) => !cut || part.dress)
    .sort((a, b) => a.chance - b.chance)
  const index = slots.findIndex((part) => part.id === partId)
  return [...Array(index).fill(1), 0, 0]
}

test('penetration converts cut damage before blunt armor, matching the original order', () => {
  expect(mitigate({ cut: 1, blunt: 0.5 }, 1, { cut: 4, blunt: 1 })).toEqual({ cut: 0, blunt: 0 })
  expect(mitigate({ cut: 1, blunt: 0.5 }, 8, { cut: 4, blunt: 1 })).toEqual({ cut: 0.5, blunt: 0 })
  expect(mitigate({ cut: 1, blunt: 0.5 }, 1, { cut: 0.5, blunt: 0.25 })).toEqual({ cut: 1, blunt: 0.25 })
  expect(mitigate({ cut: 0.2, blunt: 0.4 }, 0, { cut: 4, blunt: 1 })).toEqual({ cut: 0, blunt: 0 })
})

test('the tactical helmet protects only the head and takes the original equip wear', () => {
  const worn: Worn[] = [{ item: '102.5' as const, slot: 17 }]
  expect(wornArmor(worn, 101)).toEqual({ cut: 4, blunt: 1 })
  expect(wornArmor(worn, 100)).toEqual({ cut: 0, blunt: 0 })
  const result = absorbWorn(worn, 101, { cut: 1, blunt: 0.2 }, 1)
  expect(result.hit).toEqual({ cut: 0, blunt: 0 })
  expect(worn[0].durability).toBeCloseTo(1 - 0.00001 * 21, 9)
  // Ordinary cloth's sub-one cut armor does not invoke penetration conversion.
  expect(wornArmor([{ item: '78.1', slot: 11 }], 100)).toEqual({ cut: 0.04, blunt: 0.02 })
})

test('a fully blocked hit creates no invalid empty wound, while penetration and uncovered parts still injure', () => {
  const s = expedition(110, 'michigan')
  const m = s.team.player
  m.worn = [{ item: '102.5', slot: 17 }]
  const blockedRolls = rollsFor(101, true)
  const blocked = inflict(m, [{ cut: 1, blunt: 0 }], () => blockedRolls.shift()!, 1)
  expect(blocked).toContain('护甲几乎不受影响')
  expect(m.wounds).toBeUndefined()
  expect(load(s)).toEqual(s)

  const headRolls = rollsFor(101, true)
  inflict(m, [{ cut: 1, blunt: 0 }], () => headRolls.shift()!, 8)
  expect(m.wounds).toHaveLength(1)
  expect(m.wounds![0]).toMatchObject({ id: 101, cut: 0.5 })
  expect(load(s)).toEqual(s)

  const torsoRolls = rollsFor(100, true)
  inflict(m, [{ cut: 0.2, blunt: 0 }], () => torsoRolls.shift()!, 1)
  expect(m.wounds!.some((wound) => wound.id === 100 && wound.cut === 0.2)).toBe(true)
})

test('creature base armor is imported by body location and mitigates ranged damage', () => {
  const entries = wildlife.types[5].armor.filter((entry) => entry.part === 100)
  const armor = entries.reduce(
    (sum, entry) => ({ cut: sum.cut + entry.cut, blunt: sum.blunt + entry.blunt }),
    { cut: 0, blunt: 0 },
  )
  expect(armor).toEqual({ cut: 4.3, blunt: 1.1 })
  expect(mitigate({ cut: 1.2, blunt: 0.2 }, 1, armor).cut).toBe(0)
  expect(entries.length).toBe(2)
})
