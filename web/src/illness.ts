import { modifier, type Profile } from './skills'
import { z } from 'zod'
import { nutrition } from './content.json'

type Condition = Omit<(typeof nutrition.illness)[429], 'next'> & {
  next: { to: number; chance: number }[]
}
const conditions: Record<number, Condition> = nutrition.illness
const symptom = z
  .object({
    id: z.number().int(),
    left: z.number().int().positive(),
    count: z.number().int().positive(),
  })
  .refine(({ id, left, count }) => {
    const def = conditions[id]
    return !!def && left <= def.hours && (def.stack || count === 1)
  })
export const illnessSchema = z.object({
  immune: z.number().min(0).max(1),
  effects: z
    .array(symptom)
    .max(Object.keys(conditions).length)
    .refine((e) => new Set(e.map((v) => v.id)).size === e.length),
})
export type Illness = z.infer<typeof illnessSchema>
type Patient = Profile & { illness?: Illness; health: number }

export function resistance(state?: Illness) {
  return nutrition.resistance.find((level) => (state?.immune ?? 1) >= level.at)!
}
export function extraNeed(state: Illness | undefined, key: 'food' | 'water') {
  if (!state) return 0
  const symptoms =
    key === 'water'
      ? state.effects.reduce((n, t) => n + conditions[t.id].water * t.count, 0)
      : 0
  return resistance(state)[key] + symptoms
}
export function illnessMoves(state?: Illness) {
  return (
    state?.effects.reduce((v, t) => v + conditions[t.id].moves * t.count, 0) ??
    0
  )
}
export function illnessScent(state?: Illness) {
  return (
    state?.effects.reduce((n, t) => n + conditions[t.id].scent * t.count, 0) ??
    0
  )
}
export function illnessSleep(state?: Illness) {
  return (
    state?.effects.reduce((n, t) => n + conditions[t.id].sleep * t.count, 0) ??
    0
  )
}
export function painRelief(state?: Illness) {
  return (
    state?.effects.reduce((v, t) => v + conditions[t.id].pain * t.count, 0) ?? 0
  )
}
export function symptoms(state?: Illness) {
  return (state?.effects ?? []).flatMap((t) => {
    const def = conditions[t.id]
    return def.visible ? [{ name: def.name, left: t.left, count: t.count }] : []
  })
}

// PlayerCondition.ApplyConditionEffects: a second dose may reset a timer
// without stacking. Hidden incubation states are never listed as diagnoses.
export function exposeTo(m: Patient, ids: number[]) {
  if (!ids.length) return
  const state: Illness = (m.illness ??= { immune: 1, effects: [] })
  for (const id of ids) {
    const def = conditions[id]
    const current = state.effects.find((t) => t.id === id)
    if (current) {
      if (def.reset) current.left = def.hours
      if (!def.stack) continue
      current.count++
    } else state.effects.push({ id, left: def.hours, count: 1 })
    state.immune = Math.max(
      0,
      state.immune + def.immune / (1 + modifier(m, 'immune')),
    )
  }
  if (resistance(state).fatal) m.health = 0
}

export function removeConditions(m: Patient, ids: number[]) {
  const state = m.illness
  if (!state) return
  for (const effect of state.effects) {
    if (!ids.includes(effect.id)) continue
    const def = conditions[effect.id]
    state.immune -=
      (def.immune * effect.count) / (1 + modifier(m, 'immune'))
  }
  state.effects = state.effects.filter((t) => !ids.includes(t.id))
  state.immune = Math.max(0, Math.min(1, state.immune))
  if (!state.effects.length && state.immune === 1) delete m.illness
}

// The current hour uses the old modifiers. Roll each successor separately,
// then schedule all new effects together so they keep their full duration.
export function advanceIllness(m: Patient, roll: () => number, bonus = 0) {
  const state = m.illness
  if (!state) return
  const recovery =
    0.006 +
    bonus +
    resistance(state).recovery +
    state.effects.reduce((n, t) => n + conditions[t.id].recovery * t.count, 0)
  if (state.immune < 1)
    state.immune +=
      (recovery + modifier(m, 'recovery')) / (1 + modifier(m, 'immune'))
  const add: number[] = []
  state.effects = state.effects.filter((t) => {
    if (--t.left > 0) return true
    const def = conditions[t.id]
    state.immune -= (def.immune * t.count) / (1 + modifier(m, 'immune'))
    for (const { to, chance } of def.next) if (roll() < chance) add.push(to)
    return false
  })
  state.immune = Math.max(0, Math.min(1, Number(state.immune.toFixed(6))))
  exposeTo(m, add)
  if (resistance(state).fatal) m.health = 0
  if (!state.effects.length && state.immune === 1) delete m.illness
}
