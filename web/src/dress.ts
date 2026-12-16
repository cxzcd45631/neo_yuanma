import { pocketFields, type Pocket } from './grid'
import { conditionFields, fitsLayer, isGarment, type Worn } from './clothing'
import { takeOne, items, receive } from './inventory'
import { sleeping } from './rest'
import { groundPile, put } from './scavenge'
import type { Game, Actor } from './state'

export type DressAction = Omit<Worn, 'pocket'> & {
  actor: Actor
  cell: number
} & (
    | { type: 'wear'; pocketKey?: string; from: 'ground' | number }
    | { type: 'remove'; to: 'ground' | 'pack'; index?: number }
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
    let durability: number | undefined, pocket: Pocket
    if (action.from === 'ground') {
      const pile = groundPile(
        s,
        cell,
        item,
        action.durability,
        action.pocketKey,
      )
      if (!pile) return false
      durability = pile.durability
      pocket = structuredClone(pile.pocket)
      if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
    } else {
      if (!Number.isInteger(action.from)) return false
      const taken = takeOne(member, item, action.from, action.durability)
      if (!taken) return false
      durability = taken.durability
      pocket = taken.pocket
    }
    worn.push({
      item,
      slot,
      ...conditionFields(durability),
      ...pocketFields(pocket),
    })
    member.worn = worn
    return '穿上了' + items[item].name
  }
  const i = worn.findIndex(
    (w, index) =>
      w.item === item &&
      w.slot === slot &&
      (action.index === undefined || index === action.index) &&
      (action.durability === undefined ||
        (w.durability ?? 1) === action.durability),
  )
  if (i < 0) return false
  const { durability, pocket } = worn[i]
  if (action.to === 'ground') put(s, cell, item, 1, durability, pocket)
  else if (!receive(member, item, durability, pocket)) return false
  worn.splice(i, 1)
  if (!worn.length) delete member.worn
  return (
    '脱下了' +
    items[item].name +
    (action.to === 'ground' ? '，放在脚下' : '，收进背包')
  )
}
