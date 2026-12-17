import { bodyStats, type Body } from './body'
import { extraNeed } from './illness'
import { thermal } from './weather'
import { z } from 'zod'
import { field, sleepRules as rules } from './content.json'
import type { Need } from './metabolism'

// hours is null while awake. Keep the exact fractional debt between hours,
// since the AS3 sleep formula uses the previous result on every iteration.
export const restSchema = z
  .object({
    debt: z
      .number()
      .finite()
      .nonnegative()
      // A final sprint onto two-cost terrain can add six extra fatigue.
      .max(rules.blackout + 11 + 2 * field.fieldwork.fatigue),
    // Shivering can extend sleep beyond the seven-hour baseline.
    hours: z.number().int().nonnegative().nullable(),
    returning: z.literal(true).optional(),
  })
  .refine(
    (r) =>
      (r.hours !== null || r.debt < rules.blackout) &&
      (!r.returning || r.hours === null),
  )
export type Rest = z.infer<typeof restSchema>
export function freshRest(): Rest {
  return { debt: 0, hours: null }
}
export function sleeping(r?: Rest) {
  return r?.hours != null
}
export function canSleep(r?: Rest) {
  return !!r && r.hours === null && r.debt > rules.minimum
}
export function restLevel(r?: Rest) {
  const debt = r?.debt ?? 0
  for (let i = rules.levels.length - 1; i > 0; i--)
    if (debt >= rules.levels[i].at) return rules.levels[i]
  return rules.levels[0]
}
export function restName(r: Rest) {
  const level = restLevel(r)
  if (level.id === 6) return '昏厥'
  return sleeping(r) ? '睡眠中' : level.name
}
export function hourlyNeed(
  r: Rest | undefined,
  k: Need,
  core?: number,
  member?: Body,
) {
  return Math.max(
    0,
    1 +
      restLevel(r)[k] +
      extraNeed(member?.illness, k) +
      (member ? bodyStats(member)[k] : 0) +
      thermal(core)[k] +
      (sleeping(r) ? rules.asleep[k] : 0),
  )
}
export function fallAsleep(r: Rest) {
  r.hours = 0
  delete r.returning
}
export function exert(r: Rest, amount: number) {
  if (sleeping(r)) return
  r.debt += amount
  if (r.debt >= rules.blackout) fallAsleep(r)
}
// Creature.Asleep: attempt a normal wake, not the scripted ForceAwake.
export function wakeChance(r: Rest, quality = restLevel(r).quality) {
  return Math.min(
    1,
    Math.max(
      0,
      1 - quality + Math.max(0, (rules.rested + 8 - r.debt) / rules.rested),
    ),
  )
}
// AS3 uses one draw for both the attempt and the first-hour message.
export function wake(r: Rest, roll: () => number, quality: number) {
  if (!sleeping(r)) return
  const p = wakeChance(r, quality)
  if (p <= 0) return
  const draw = p < 1 || (r.hours === 1 && quality < 1) ? roll() : 0
  if (draw >= p) return
  const restless = r.hours === 1 && quality < 1 && draw <= 1 - quality
  r.hours = null
  return restless ? '难以入睡' : '醒来了'
}
export function tryWake(
  r: Rest,
  roll: () => number,
  quality = restLevel(r).quality,
) {
  return !!wake(r, roll, quality)
}
// Creature.EndTurn clears sleep before exposure when debt reaches zero.
// Otherwise the ordinary wake attempt follows the temperature change.
export function tickRest(r: Rest, quality = restLevel(r).quality) {
  if (r.hours === null) {
    exert(r, 1)
    return
  }
  r.hours++
  r.debt = Math.max(
    0,
    (r.debt * (rules.rested - r.hours * quality)) / rules.rested,
  )
  if (r.debt === 0) r.hours = null
}
// AICreature.TimeToSleep for a non-nocturnal actor.
export function timeToSleep(r: Rest, hour: number, roll: () => number) {
  if (r.debt > rules.levels[2].at) return true
  if (r.debt < rules.levels[1].at) return false
  const p = hour < 6 ? 0.75 + hour / 8 : hour > 22 ? 0.5 + (hour - 22) / 8 : 0
  return p >= 1 || (p > 0 && roll() < p)
}
