import { modifier, type Profile } from './skills'
import { z } from 'zod'
import { field } from './content.json'
import { bloodState } from './blood'
import { illnessMoves, painRelief, resistance, type Illness } from './illness'

const rules = field.wound
export const bodyParts = rules.parts
export const part = (id: number) => bodyParts.find((p) => p.id === id)!
const fraction = z.number().min(0).max(1)
const wound = z
  .object({
    id: z.number().int(),
    cut: fraction,
    blunt: fraction,
    bleed: fraction,
    infection: fraction,
    dressed: z.boolean(),
    splinted: z.boolean(),
  })
  .strict()
  .refine((w) => {
    const p = part(w.id)
    return (
      !!p &&
      (w.cut >= 0.01 || w.blunt >= 0.01) &&
      (!w.cut || (p.dress && w.cut >= 0.01)) &&
      (!w.blunt || w.blunt >= 0.01) &&
      (!w.bleed || p.dress) &&
      (!w.infection || !!w.cut) &&
      (!w.dressed || p.dress) &&
      (!w.splinted || p.splint)
    )
  })
export type Wound = z.infer<typeof wound>
export const woundsSchema = z
  .array(wound)
  .min(1)
  .max(bodyParts.length)
  .refine((ws) => new Set(ws.map((w) => w.id)).size === ws.length)
export type Body = Profile & {
  wounds?: Wound[]
  illness?: Illness
  blood?: number
}
export function injury(id: number): Wound {
  return {
    id,
    cut: 0,
    blunt: 0,
    bleed: 0,
    infection: 0,
    dressed: false,
    splinted: false,
  }
}
export function fractured(w: Wound) {
  const threshold = part(w.id).fracture
  return threshold !== null && w.blunt >= threshold
}
const signs: Record<number, (typeof rules.signs)[186]> = rules.signs
export function complications(w: Wound) {
  const ids = new Set<number>()
  for (const kind of ['blunt', 'cut'] as const)
    for (const [min, ...effects] of part(w.id)[kind])
      if (w[kind] >= min)
        for (const id of effects) {
          // The two forearm events in GUIInventory use the opposite arm's condition.
          if (id === 186 || id === 187)
            ids.add(part(w.id).name.startsWith('左') ? 186 : 187)
          else if (signs[id]) ids.add(id)
        }
  if (w.infection >= 0.25)
    ids.add(w.infection >= 0.75 ? 221 : w.infection >= 0.5 ? 220 : 219)
  return [...ids]
}
export function fatalInjury(wounds?: Wound[], afterHour = false) {
  for (const w of wounds ?? []) {
    if (!part(w.id)) continue
    for (const id of complications(w))
      if (signs[id].fatal || (afterHour && id === 193)) return signs[id].name
  }
  return ''
}
export function woundLabels(w: Wound) {
  return [
    ...(fractured(w) ? ['骨折'] : []),
    ...complications(w).map((id) => signs[id].name),
  ]
}
// Derived effects are recomputed from the remaining injuries, never reapplied on load.
export function bodyStats(m: Body) {
  const active = new Set<number>()
  let pain = 0
  for (const w of m.wounds ?? []) {
    pain += 0.33 * Math.min(1, w.cut + w.blunt + w.infection)
    for (const id of complications(w)) active.add(id)
  }
  // The two leg conditions combine for movement. Keep their sprint
  // limitation when the combined condition replaces the separate ones.
  const reserve = [...active].reduce((n, id) => n + signs[id].reserve, 0)
  const scent = [...active].reduce((n, id) => n + signs[id].scent, 0)
  if (active.has(190) && active.has(191)) {
    active.delete(190)
    active.delete(191)
    active.add(192)
  }
  const blood = bloodState(m.blood)
  let moves = blood.moves,
    water = blood.water + modifier(m, 'water'),
    restore = 0
  for (const id of active) {
    const sign = signs[id]
    moves += sign.moves
    pain -= sign.pain
    water += sign.water
    restore += sign.restore
  }
  pain = Math.max(
    0,
    Math.min(1, (pain - painRelief(m.illness)) / (1 + modifier(m, 'pain'))),
  )
  const level = rules.pain.find((p) => 1 - pain >= p.at)!
  const immune = resistance(m.illness)
  return {
    pain,
    level,
    moves: moves + level.moves + illnessMoves(m.illness),
    water,
    food: blood.food + modifier(m, 'food'),
    restore,
    reserve,
    scent,
    canCover: !(active.has(186) && active.has(187)),
    shock: level.id === 180 || active.has(193),
    min: blood.min + immune.min,
    max: immune.max,
    rewarm: blood.rewarm + immune.rewarm,
    fatigue: blood.fatigue + immune.fatigue + modifier(m, 'fatigue'),
  }
}
