import { clothes } from './content.json'
import { conditionFields, type Worn } from './clothing'
import {
  accepts,
  angleFields,
  turn,
  canPlace,
  setAngle,
  pocketOf,
  slot,
  type Stack,
  type ItemKey,
  type Garment,
} from './grid'
import { destination, itemName, layout, receive, takeOne } from './inventory'
import { put } from './scavenge'
import type { Actor, Game } from './state'

export type PocketAction = {
  type: 'pocket'
  actor: Actor
  garment: Garment
  item: ItemKey
  at: number
  to: 'pocket' | 'pack' | 'ground' | 'rotate'
  rotateFirst?: boolean
}

// SocketedItem picks the last item at the highest occupied depth, even
// when that layer has no capacity. The layers below keep their contents.
export function accessible(worn: Worn[], piece: Worn) {
  return !worn.some(
    (w, i) =>
      w.slot === piece.slot &&
      (clothes[w.item].depth > clothes[piece.item].depth ||
        (clothes[w.item].depth === clothes[piece.item].depth &&
          i > worn.indexOf(piece))),
  )
}

export function insertion(piece: Worn, source: Stack) {
  const grid = pocketOf(piece.item)
  if (source.pocket) return '请先清空内袋'
  if (!grid || !accepts(piece.item, source)) return '格式不符'
  const size = source.item === 'water' ? '水瓶过大' : '尺寸过大'
  const stacks = piece.pocket ?? []
  const target = destination(stacks, source.item)
  if (target) return { target, at: target.at }
  if (slot([], source.item, grid, source) < 0) return size
  const at = slot(stacks, source.item, grid, source)
  return at < 0 ? '空间不足' : { at }
}

export function managePocket(s: Game, action: PocketAction) {
  const { actor, garment, item, at, to } = action
  const member = s.team[actor]
  const worn = member.worn ?? []
  const piece = worn.find((w) => w.item === garment)
  if (!s.survey || !piece || !pocketOf(garment) || !accessible(worn, piece))
    return false
  if (to === 'pocket') {
    const source = layout(member)?.find((t) => t.at === at && t.item === item)
    if (!source) return false
    const angle = action.rotateFirst ? turn(source.angle) : source.angle
    const pos = insertion(piece, { ...source, angle })
    if (typeof pos === 'string') return false
    const taken = takeOne(member, item, at)
    if (!taken) return false
    if (pos.target) pos.target.count++
    else
      (piece.pocket ??= []).push({
        item,
        at: pos.at,
        count: 1,
        ...conditionFields(taken.durability),
        ...angleFields(angle),
      })
    return '把' + itemName(item) + '放进了' + itemName(garment) + '的口袋'
  }
  const stack = piece.pocket?.find((t) => t.at === at && t.item === item)
  if (!stack) return false
  if (to === 'rotate') {
    const angle = turn(stack.angle)
    if (!canPlace(piece.pocket!, stack, at, angle, pocketOf(garment)))
      return false
    setAngle(stack, angle)
    return '旋转了口袋里的' + itemName(item)
  }
  if (to === 'ground')
    put(s, s[actor], item, 1, stack.durability, undefined, stack.angle)
  else if (!receive(member, item, stack.durability, stack)) return false
  if (!--stack.count) {
    piece.pocket = piece.pocket!.filter((t) => t !== stack)
    if (!piece.pocket.length) delete piece.pocket
  }
  return (
    '从口袋取出' +
    itemName(item) +
    (to === 'ground' ? '，放在脚下' : '，收进背包')
  )
}
