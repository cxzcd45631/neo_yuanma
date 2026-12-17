import { angleFields, handItem, type HandItem, type Stack } from './grid'
import { layout, itemName, receive, takeOne } from './inventory'
import { groundPile, put } from './scavenge'
import { conditionFields } from './clothing'
import type { Actor, Game } from './state'

export type HandAction = {
  type: 'hand'
  actor: Actor
  cell: number
  slot: 20 | 21
  item: HandItem
} & (
  | { op: 'hold'; from: 'ground'; durability: number; key: string }
  | { op: 'hold'; from: 'pack'; at: number; durability: number }
  | { op: 'ground' | 'pack' }
)

export function useHand(s: Game, a: HandAction) {
  const { item, slot, actor, cell } = a
  if (
    !s.survey ||
    cell !== s[actor] ||
    !handItem(item) ||
    (slot !== 20 && slot !== 21)
  )
    return false
  const m = s.team[actor],
    held = m.hands ?? []
  const current = held.find((t) => t.at === slot)
  if (a.op === 'hold') {
    if (current || !(a.durability > 0)) return false
    let source
    if (a.from === 'ground') {
      const pile = groundPile(s, cell, item, a.durability, a.key)
      if (!pile) return false
      source = structuredClone(pile)
      if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
    } else {
      if (!layout(m)?.some((t) => t.item === item && t.at === a.at))
        return false
      source = takeOne(m, item, a.at, a.durability)
      if (!source) return false
    }
    const piece: Stack = {
      item,
      at: slot,
      count: 1,
      ...angleFields(source.angle),
      ...conditionFields(source.durability),
    }
    if (source.pocket) piece.pocket = source.pocket
    m.hands = [...held, piece]
    return '拿起了' + itemName(item)
  }
  if (current?.item !== item) return false
  if (a.op === 'ground')
    put(s, cell, item, 1, current.durability, current.pocket, current.angle)
  else if (!receive(m, item, current.durability, current)) return false
  held.splice(held.indexOf(current), 1)
  if (!held.length) delete m.hands
  return '放下了' + itemName(item)
}
