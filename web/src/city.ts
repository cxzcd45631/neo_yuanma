import type { Game } from './state'
import { detroit } from './content.json'
import { gate } from './world'
import { normalCore } from './weather'
import { part, fractured } from './body'
import { updateMeters } from './metabolism'
import { money } from './market'
export type CityAction =
  | { type: 'city'; op: 'enter' | 'leave' }
  | { type: 'service'; id: number; balance: number }
export function serviceAllowed(s: Game, id: number) {
  const v = detroit.services.find((t) => t.id === id)
  if (!v) return false
  const flags = s.story?.flags ?? {}
  return v.pre.every((f) => (f < 0 ? !flags[-f] : !!flags[f]))
}
export function city(s: Game, a: CityAction) {
  if (s.player !== gate || !s.purse?.band) return
  if (a.type === 'city') {
    if (a.op === 'leave' && s.inside) {
      delete s.inside
      return '离开了底特律。'
    }
    if (a.op === 'enter' && !s.inside) {
      s.inside = true
      return '手环验证通过，进入底特律。'
    }
    return
  }
  const v = detroit.services.find((t) => t.id === a.id)
  if (
    !s.inside ||
    !v ||
    !serviceAllowed(s, a.id) ||
    s.purse.cents !== a.balance ||
    s.purse.cents < v.price
  )
    return
  const m = s.team.player
  switch (v.effect) {
    case 344:
    case 354:
      m.debt!.water = Number((m.debt!.water + v.water).toFixed(2))
      m.debt!.food = Number((m.debt!.food + v.food).toFixed(2))
      updateMeters(m)
      break
    case 365:
      m.core = normalCore
      break
    case 352:
      delete m.blood
      break
    case 552:
      if (!m.wounds?.length) return
      for (const w of m.wounds) {
        w.bleed = 0
        w.infection = 0
        if (part(w.id).dress && w.cut) w.dressed = true
        if (fractured(w)) w.splinted = true
      }
      break
    default:
      return
  }
  s.purse.cents -= v.price
  return v.label + '，支付 ' + money(v.price) + '。'
}
