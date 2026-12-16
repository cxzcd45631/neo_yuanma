import {
  actors,
  type Actor,
  type Game,
  other,
  record,
  remember,
  together,
  who,
} from './state'
import { names, type Supply } from './world'

export const drain = { water: 30, food: 20 }
export const needs = ['water', 'food'] as const
export type Need = (typeof needs)[number]
export const aidAmount = 35
export const danger = 50
export function due(s: Game, a: Actor, key: Need) {
  return s.team[a][key] <= drain[key]
}
export function short(s: Game, a: Actor, key: Need) {
  return due(s, a, key) && s.team[a].bag[key] === 0
}
// A donor keeps one portion if they will need it this turn.
export function spare(s: Game, a: Actor, key: Need) {
  return s.team[a].bag[key] > Number(due(s, a, key))
}
export function transfer(s: Game, from: Actor, key: Supply) {
  const to = other[from]
  if (!together(s) || !s.team[from].bag[key]) return false
  s.team[from].bag[key]--
  s.team[to].bag[key]++
  record(s, who[from] + '递给' + who[to] + names[key] + ' ×1。')
  return true
}
export function treat(s: Game, from: Actor, to: Actor) {
  const patient = s.team[to]
  if (
    (from !== to && !together(s)) ||
    !s.team[from].bag.kit ||
    patient.health === 100
  )
    return false
  s.team[from].bag.kit--
  const amount = Math.min(aidAmount, 100 - patient.health)
  patient.health += amount
  const line =
    who[from] +
    '为' +
    (from === to ? '自己' : who[to]) +
    '使用了急救箱，生命 +' +
    amount +
    '。'
  if (from === to) record(s, line)
  else remember(s, line)
  return true
}
export function settle(s: Game) {
  // Decide transfers before eating so the actor iteration order cannot change the outcome.
  if (together(s)) {
    for (const key of needs)
      for (const a of actors) {
        const donor = other[a]
        if (short(s, a, key) && spare(s, donor, key)) {
          s.team[donor].bag[key]--
          s.team[a].bag[key]++
          remember(
            s,
            who[donor] + '把备用的' + names[key] + '分给了' + who[a] + '。',
          )
        }
      }
  }
  for (const a of actors) {
    const m = s.team[a]
    let missing = 0
    for (const key of needs) {
      m[key] = Math.max(0, m[key] - drain[key])
      if (m[key] > 0) continue
      if (m.bag[key]) {
        m.bag[key]--
        m[key] = key === 'water' ? 90 : 80
        record(s, who[a] + (key === 'water' ? '喝了水。' : '吃了一份罐头。'))
      } else {
        missing++
        record(s, who[a] + '缺少' + names[key] + '，生命 −20。')
      }
    }
    m.health = missing
      ? Math.max(0, m.health - 20 * missing)
      : Math.min(100, m.health + 5)
  }
}
