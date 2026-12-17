import { clothes } from './content.json'
import { conditionFields, type Worn } from './clothing'
import {
  isWater,
  accepts,
  validPocket,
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
import {
  destination,
  itemName,
  layout,
  receive,
  takeOne,
  removeBottle,
  receiveBottle,
  validLayout,
  type Carrier,
} from './inventory'
import { bottleKey, put } from './scavenge'
import type { Actor, Game } from './state'

type Address = Pick<Stack, 'at' | 'item'>
export type Route = {
  root: (Address & { held?: true; vehicle?: true }) | { garment: Garment }
  inside: Address[]
}
export type PocketAction = (
  { type: 'pocket'; garment: Garment } | { type: 'container'; route: Route }
) & {
  actor: Actor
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

type Holder = Stack | Worn
function find(stacks: Stack[] | null | undefined, ref: Address) {
  return stacks?.find((t) => t.at === ref.at && t.item === ref.item)
}
export function resolveContainer(member: Carrier, { root, inside }: Route) {
  const worn = member.worn ?? []
  let holder: Holder | undefined
  if ('garment' in root) {
    const w = worn.find((t) => t.item === root.garment)
    if (!w || !accessible(worn, w)) return
    holder = w
  } else
    holder = find(
      root.vehicle
        ? member.vehicle
          ? [member.vehicle]
          : []
        : root.held
          ? member.hands
          : layout(member),
      root,
    )
  for (const ref of inside) holder = find(holder?.pocket, ref)
  return holder && pocketOf(holder.item) ? holder : undefined
}
function insertion(piece: Holder, source: Stack) {
  const grid = pocketOf(piece.item)
  if (piece.item === source.item && !accepts(piece.item, source))
    return source.pocket ? '同款只能放空袋' : '同款不能套放'
  if (!grid || !accepts(piece.item, source)) return '格式不符'
  const size = isWater(source.item) ? '水瓶过大' : '尺寸过大'
  const stacks = piece.pocket ?? []
  const target =
    source.pocket || isWater(source.item)
      ? undefined
      : destination(stacks, source.item, undefined, source.durability)
  if (target) return { target, at: target.at }
  if (slot([], source.item, grid, source) < 0) return size
  const at = slot(stacks, source.item, grid, source)
  return at < 0 ? '空间不足' : { at }
}

// Call on a draft: taking the source out can free the cells needed by
// the expanding bag. Conversely an empty bag shrinks before retrieval.
function move(member: Carrier, action: PocketAction) {
  const route =
    action.type === 'container'
      ? action.route
      : { root: { garment: action.garment }, inside: [] }
  const owner = resolveContainer(member, route)
  if (!owner) return { error: '容器不可用' }
  const { item, at, to } = action
  const name = itemName(owner.item)
  const bottle = isWater(item)
  if (to === 'pocket') {
    if ('at' in route.root && !route.root.held && route.root.at === at)
      return { error: '不能放入自身或内层' }
    const source = find(layout(member), action)
    if (!source) return { error: '物品不在原位' }
    const angle = action.rotateFirst ? turn(source.angle) : source.angle
    const pos = insertion(owner, { ...source, angle })
    if (typeof pos === 'string') return { error: pos }
    const entry: Stack = {
      item,
      at: pos.at,
      count: bottle ? source.count : 1,
      ...conditionFields(source.durability),
      ...angleFields(angle),
    }
    if (source.pocket) entry.pocket = source.pocket
    if (!(bottle ? removeBottle(member, at) : takeOne(member, item, at)))
      return { error: '无法取出' }
    if (pos.target) pos.target.count++
    else (owner.pocket ??= []).push(entry)
    if (
      !validLayout(member) ||
      (member.vehicle &&
        !validPocket(member.vehicle.item, member.vehicle.pocket)) ||
      member.hands?.some((w) => !validPocket(w.item, w.pocket)) ||
      member.worn?.some((w) => !validPocket(w.item, w.pocket))
    )
      return { error: '展开后外层放不下或不允许套放' }
    return { message: '把' + itemName(item) + '放进了' + name }
  }
  const contents = owner.pocket
  const stack = find(contents, action)
  if (!contents || !stack) return { error: '物品不在原位' }
  if (to === 'rotate') {
    const angle = turn(stack.angle)
    if (!canPlace(contents, stack, at, angle, pocketOf(owner.item)))
      return { error: '没有旋转空间' }
    setAngle(stack, angle)
    return { message: '旋转了' + name + '里的' + itemName(item) }
  }
  const count = bottle ? stack.count : 1
  if (count === stack.count) {
    contents.splice(contents.indexOf(stack), 1)
    if (!contents.length) delete owner.pocket
  } else stack.count--
  if (to === 'ground')
    return {
      message: '从' + name + '取出' + itemName(item) + '，放在脚下',
      drop: stack,
    }
  const received = bottle
    ? (count === 1 || count === 2) &&
      receiveBottle(member, count, stack.angle, item)
    : receive(member, item, stack.durability, stack)
  if (!received) return { error: '背包装不下' }
  return { message: '从' + name + '取出' + itemName(item) + '，收进背包' }
}

export function moveIssue(member: Carrier, action: PocketAction) {
  return move(structuredClone(member), action).error
}
export function managePocket(s: Game, action: PocketAction) {
  if (!s.survey) return false
  const result = move(s.team[action.actor], action)
  if (result.error) return false
  const t = result.drop
  if (t) {
    const key = isWater(t.item) ? bottleKey(t.item, t.count) : t.item
    put(s, s[action.actor], key, 1, t.durability, t.pocket, t.angle)
  }
  return result.message
}
