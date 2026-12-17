import { equipment } from './content.json'
import {
  energy,
  powered,
  socket,
  isVehicle,
  pocketKey,
  isModule,
  type Stack,
  type ItemKey,
  type Vehicle,
} from './grid'
import {
  itemName,
  layout,
  receive,
  takeOne,
  validLayout,
  type Carrier,
} from './inventory'
import { insert, drain, refill, shutdown } from './power'
import { groundPile, observe, put } from './scavenge'
import { has } from './skills'
import { random } from './random'
import { regions, dist, gate, indexAt } from './world'
import type { Game, Actor } from './state'

type Address = { at: number; item: ItemKey; held?: boolean }
export const destinations = {
  detroit: { name: '底特律', cell: gate, flag: 0 },
  saginaw: { name: '萨吉诺', cell: indexAt('michigan', 40, 108)!, flag: 714 },
  grayling: { name: '格雷林', cell: indexAt('michigan', 25, 36)!, flag: 797 },
}
export type Destination = keyof typeof destinations
export function availableMarkers(s: Game) {
  return (Object.keys(destinations) as Destination[]).filter((k) => {
    const dest = destinations[k]
    return (
      s.region === 'michigan' &&
      (!dest.flag || s.story?.flags[dest.flag]) &&
      !s.seen.includes(dest.cell)
    )
  })
}
type Operation =
  | { op: 'switch'; mode: 'On' | 'Off' | 'Open' | 'Close' }
  | { op: 'fit' | 'transfer'; source: Address }
  | { op: 'install'; module: ItemKey }
  | { op: 'remove'; part: Address }
  | { op: 'launch'; program: ItemKey; target?: Address; marker?: Destination }
  | { op: 'unlock' }
export type GearAction = { type: 'gear'; actor: Actor; cell: number } & (
  | { op: 'hitch' | 'park'; item: Vehicle; key: string; life: number }
  | ({ device: Address } & Operation)
)
export function devices(m: Carrier) {
  return [
    ...(layout(m) ?? []).map((t) => ({ t, held: false })),
    ...(m.hands ?? []).map((t) => ({ t, held: true })),
  ].filter(({ t }) => socket(t.item))
}
function locate(m: Carrier, a: Address) {
  return devices(m).find(
    ({ t, held }) => t.item === a.item && t.at === a.at && held === !!a.held,
  )?.t
}
export const targets: Partial<Record<ItemKey, ItemKey>> = {
  '35.1': '8.7',
  '35.2': '8.11',
  '35.3': '8.15',
}
const unlocked: Partial<Record<ItemKey, ItemKey>> = {
  '8.7': '8.9',
  '8.11': '8.13',
  '8.15': '8.17',
  '8.3': '8.6',
}
export function accessible(t: Stack) {
  return powered(t) && !socket(t.item)?.locked
}
function gps(s: Game, actor: Actor) {
  const known = new Set(s.seen),
    found: number[] = []
  for (const { id } of regions[s.region ?? 'demo']) {
    const radius = dist(s[actor], id)
    if (
      radius >= 1 &&
      radius < equipment.gps &&
      random(s.survey!) < 0.25 &&
      !known.has(id)
    )
      found.push(id)
  }
  s.seen.push(...found)
  observe(s, found)
  return '从 GPS 缓存中发现了 ' + found.length + ' 格新地形'
}
function operate(s: Game, actor: Actor, t: Stack, a: Operation) {
  const m = s.team[actor],
    spec = socket(t.item)!
  const name = itemName(t.item)
  switch (a.op) {
    case 'switch': {
      const next = spec.switches[a.mode]
      if (!next || !Object.hasOwn(spec.switches, a.mode)) return
      t.item = next
      if (a.mode === 'On' && !powered(t)) return
      return '切换至' + itemName(next)
    }
    case 'fit': {
      const source = locate(m, a.source)
      if (
        !source ||
        a.source.held ||
        !socket(source.item)?.battery ||
        spec.battery
      )
        return
      const part = takeOne(m, source.item, source.at)
      if (!part || !insert(t, { ...part, item: source.item, count: 1, at: 0 }))
        return
      return '给' + name + '装入了' + itemName(source.item)
    }
    case 'transfer': {
      const source = locate(m, a.source)
      if (
        !spec.battery ||
        !source ||
        !socket(source.item)?.battery ||
        source === t ||
        t.count !== 1
      )
        return
      const power = energy(source)
      const moved = power - refill(t, power)
      if (!moved) return
      drain(source, moved)
      return '转移了 ' + moved + ' 格电量'
    }
    case 'remove': {
      const part = t.pocket?.find(
        (c) => c.item === a.part.item && c.at === a.part.at,
      )
      if (!part || spec.battery) return
      if (isModule(part.item)) {
        if (
          (t.item === '8.18' && part.item === '35.4') ||
          (t.item === '8.19' && part.item === '35.6')
        )
          t.item = t.item === '8.18' ? '8.9' : '8.13'
        if (!accessible(t)) return
        put(s, s[actor], part.item)
      } else if (!receive(m, part.item, part.durability, part)) return
      t.pocket!.splice(t.pocket!.indexOf(part), 1)
      if (!t.pocket!.length) delete t.pocket
      shutdown(t)
      return '卸下了' + itemName(part.item)
    }
    case 'install': {
      if (!accessible(t) || !equipment.programs.includes(a.module)) return
      const pile = groundPile(s, s[actor], a.module)
      if (!pile || !insert(t, { item: a.module, at: 0, count: 1 })) return
      if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
      return '安装了' + itemName(a.module)
    }
    case 'unlock':
      if (t.item !== '8.3' || !powered(t) || !has(m, '91.0')) return
      t.item = '8.6'
      return '解锁了笔记本电脑'
    case 'launch': {
      if (!accessible(t) || !t.pocket?.some((c) => c.item === a.program)) return
      if (a.program === '35.4' || a.program === '35.6') {
        if (t.item !== '8.9' && t.item !== '8.13') return
        t.item = t.item === '8.9' ? '8.18' : '8.19'
        return '开启了屏幕照明'
      }
      if (a.program === '35.5' || a.program === '35.7') {
        const cost = equipment.actions[a.program].charge
        if (a.marker && !availableMarkers(s).includes(a.marker)) return
        if (energy(t) < cost) return
        drain(t, cost)
        if (a.marker) {
          const dest = destinations[a.marker]
          s.seen.push(dest.cell)
          observe(s, [dest.cell])
          if (s.story && a.marker === 'detroit') s.story.flags[798] = 1
          return '在地图上标出了' + dest.name
        }
        return gps(s, actor)
      }
      if (!a.target || !has(m, '91.0') || t.item !== '8.6') return
      const target = locate(m, a.target)
      if (!target || target.item !== targets[a.program] || !powered(target))
        return
      if (a.program !== '35.1' && a.program !== '35.2' && a.program !== '35.3')
        return
      const rule = equipment.actions[a.program]
      const next = unlocked[target.item],
        cost = rule.charge,
        other = rule.targetCharge
      if (!next || energy(t) < cost || energy(target) < other) return
      target.item = next
      drain(t, cost)
      drain(target, other)
      return '解锁了' + itemName(next)
    }
  }
}
export function useGear(s: Game, a: GearAction) {
  const m = s.team[a.actor]
  if (!s.survey || s[a.actor] !== a.cell) return
  if ('device' in a) {
    const t = locate(m, a.device)
    if (!t) return
    const result = operate(s, a.actor, t, a)
    if (!validLayout(m)) return
    return result
  }
  if (!isVehicle(a.item)) return
  if (a.op === 'park') {
    const v = m.vehicle
    if (
      !v ||
      v.item !== a.item ||
      a.life !== (v.durability ?? 1) ||
      a.key !== pocketKey(v.pocket, v.angle)
    )
      return
    put(s, a.cell, v.item, 1, v.durability, v.pocket, v.angle)
    delete m.vehicle
    return '停放了' + itemName(v.item)
  }
  const pile = groundPile(s, a.cell, a.item, a.life, a.key)
  if (a.op !== 'hitch' || m.vehicle || !pile || !(a.life > 0)) return
  const { cell, ...piece } = structuredClone(pile)
  m.vehicle = { ...piece, item: a.item, at: 207, count: 1 }
  if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
  if (a.actor === 'player') delete s.running
  return '拉起了' + itemName(a.item)
}
