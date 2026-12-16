import { fitsLayer, isGarment, type Worn } from './clothing'
import { consume, items, receive } from './inventory'
import { sleeping } from './rest'
import { put } from './scavenge'
import type { Game, Actor } from './state'

export type DressAction = Worn & { actor: Actor; cell: number } & (
    | { type: 'wear'; from: 'ground' | number }
    | { type: 'remove'; to: 'ground' | 'pack' }
  )

export function dress(s: Game, action: DressAction) {
  const { actor, item, slot, cell } = action
  const member = s.team[actor]
  if (
    !s.survey ||
    cell !== s[actor] ||
    sleeping(member.rest) ||
    !isGarment(item)
  )
    return false
  const worn = member.worn ?? []
  if (action.type === 'wear') {
    if (!fitsLayer(worn, action)) return false
    if (action.from === 'ground') {
      const pile = s.ground.find((g) => g.cell === cell && g.item === item)
      if (!pile) return false
      if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
    } else if (
      !Number.isInteger(action.from) ||
      !consume(member, item, action.from)
    )
      return false
    worn.push({ item, slot })
    member.worn = worn
    return '穿上了' + items[item].name
  }
  const i = worn.findIndex((w) => w.item === item && w.slot === slot)
  if (i < 0) return false
  if (action.to === 'ground') put(s, cell, item)
  else if (!receive(member, item)) return false
  worn.splice(i, 1)
  if (!worn.length) delete member.worn
  return (
    '脱下了' +
    items[item].name +
    (action.to === 'ground' ? '，放在脚下' : '，收进背包')
  )
}
