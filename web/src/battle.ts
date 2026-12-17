import { put } from './scavenge'
import { has } from './skills'
import { combatData as data, movement } from './content.json'
import { reputation } from './population'
import { clock } from './clock'
import { aging, handEffect } from './grid'
import { layout, itemName, receive, type ItemKey } from './inventory'
import {
  ammoTypes,
  canDischarge,
  discharge,
  loaded,
  loadIssue,
  reload,
  weaponModes,
} from './ammunition'
import { mitigate } from './armor'
import { bodyParts } from './body'
import { inflict } from './care'
import { exert } from './rest'
import { modifier } from './skills'
import { record } from './state'
import { opponent } from './battleState'
import { random } from './random'
import { species, standing } from './population'
import { sleeping } from './rest'
import type { Game } from './state'
import { detects } from './wild'
import { terrainAt } from './world'

export type BattleAction =
  | { type: 'engage'; id: number }
  | { type: 'harvest'; id: number }
  | { type: 'target'; id: number; round: number }
  | { type: 'reload'; slot: number; ammo: ItemKey; round: number }
  | { type: 'unload'; slot: number; round: number }
  | { type: 'combat'; target: number; round: number; move: string }
export function contact(s: Game, id?: number) {
  const p = s.population
  if (
    !p ||
    s.battle ||
    s.returnVisit === 'pending' ||
    sleeping(s.team.player.rest)
  )
    return false
  const c = p.list.find(
    (c) =>
      c.cell === s.player &&
      (id !== undefined
        ? c.id === id
        : c.kind !== 8 && standing(p, c.kind) < 0 && detects(s, c, 'player')),
  )
  if (!c) return false
  const t = terrainAt(s.player, s.mapSeed)
  const others = p.list.filter(
    (o) =>
      o.id !== c.id &&
      o.cell === s.player &&
      o.kind !== 8,
  )
  const participants = [c.id, ...others.map((o) => o.id)]
  const ranges = Object.fromEntries(
    participants.map((id) => [
      String(id),
      Math.floor(t.minRange + random(p) * (t.maxRange - t.minRange)),
    ]),
  )
  s.battle = {
    target: c.id,
    range: ranges[String(c.id)],
    round: 1,
    log: ['你在' + t.name + '遇到了' + species[c.kind].public + '。'],
    ...(participants.length > 1 ? { participants, ranges } : {}),
  }
  return true
}

export function combatants(s: Game) {
  const ids = s.battle?.participants ?? [s.battle?.target]
  return (s.population?.list ?? []).filter(
    (c) => c.cell === s.player && ids.includes(c.id),
  )
}

export function switchTarget(
  s: Game,
  a: Extract<BattleAction, { type: 'target' }>,
) {
  const b = s.battle
  if (
    !b ||
    b.round !== a.round ||
    a.id === b.target ||
    !b.participants?.includes(a.id) ||
    !combatants(s).some((c) => c.id === a.id)
  )
    return false
  b.ranges![String(b.target)] = b.range
  b.target = a.id
  b.range = b.ranges![String(a.id)]
  return true
}
export function magazines(s: Game) {
  return (s.team.player.hands ?? [])
    .filter((weapon) => weaponModes(weapon).length > 0)
    .map((weapon) => ({
      slot: weapon.at,
      item: weapon.item,
      loaded: loaded(weapon),
      loads: ammoTypes(weapon).map((ammo) => ({
        ammo,
        name: itemName(ammo),
        count: loaded(weapon, ammo),
        reason: loadIssue(s.team.player, weapon.at, ammo),
      })),
    }))
}
export function reloadWeapon(
  s: Game,
  a: Extract<BattleAction, { type: 'reload' }>,
) {
  const b = s.battle
  if (!b || b.round !== a.round || !reload(s.team.player, a.slot, a.ammo))
    return false
  b.log.unshift('第 ' + b.round + ' 轮 · 装填' + itemName(a.ammo) + '一发')
  b.log.length = Math.min(10, b.log.length)
  return true
}
export function unloadWeapon(
  s: Game,
  a: Extract<BattleAction, { type: 'unload' }>,
) {
  const b = s.battle,
    m = s.team.player
  const weapon = m.hands?.find((stack) => stack.at === a.slot)
  if (!b || b.round !== a.round || !weapon?.pocket) return false
  const contents = weapon.pocket
  delete weapon.pocket
  let count = 0
  for (const stack of contents)
    for (let i = 0; i < stack.count; i++) {
      if (!receive(m, stack.item, stack.durability, stack))
        put(s, s.player, stack.item, 1, stack.durability)
      count++
    }
  b.log.unshift('第 ' + b.round + ' 轮 · 退出 ' + count + ' 发弹药；优先放回背包，其余在脚下')
  b.log.length = Math.min(10, b.log.length)
  return true
}
const attacks: Record<
  number,
  (typeof data.attacks)[keyof typeof data.attacks]
> = data.attacks
const moves: Record<number, (typeof data.actions)[keyof typeof data.actions]> =
  data.actions
type Option = {
  key: string
  id: number
  mode?: number
  slot?: number
  label: string
  reason?: string
}
export function options(s: Game) {
  const b = s.battle!,
    m = s.team.player,
    c = opponent(s)!
  const list: Option[] = []
  function add(key: string, id: number, mode?: number, slot?: number) {
    const move = moves[id],
      w = mode === undefined ? undefined : attacks[mode],
      held = slot === undefined ? undefined : m.hands?.find((t) => t.at === slot)
    const reason =
      b.range < move.min
        ? '距离太近'
        : (move.max >= 0 && b.range > move.max) || (w && b.range > w.range)
          ? '超出范围'
          : w?.charges.length && (!held || !canDischarge(held, w.charges))
            ? '弹匣缺少' + (w.ammo ? itemName(w.ammo as ItemKey) : '弹药')
            : undefined
    list.push({
      key,
      id,
      mode,
      slot,
      label: w ? w.name + ' · ' + w.range + ' 格' : move.name,
      reason,
    })
  }
  for (const t of m.hands ?? [])
    for (const id of weaponModes(t))
      add(t.at + '-' + id, attacks[id].ranged ? 17 : 2, id, t.at)
  add('punch', 2, 1)
  add('advance', 7)
  if (!m.vehicle) add('charge', 10)
  add('back', 24)
  if (!m.vehicle) add('run', 6)
  add('block', 11)
  add('dodge', 26)
  if (species[c.kind].human) add('truce', 47)
  add('withdraw', 21)
  return list
}
function skill(s: Game, stat: 'attack' | 'defense') {
  return s.team.player.skills?.reduce((n, k) => n + data.skill[k][stat], 0) ?? 0
}
function damage(roll: () => number, w: (typeof attacks)[number], mult: number) {
  const mid = (base: number) =>
    base ? Math.max(0.01, base * (0.5 + 0.5 * (2 * roll() - 1) ** 3) * mult) : 0
  return { cut: mid(w.cut), blunt: mid(w.blunt) }
}
export function combat(s: Game, a: Extract<BattleAction, { type: 'combat' }>) {
  const b = s.battle,
    p = s.population,
    c = opponent(s)
  if (!b || !p || !c || b.target !== a.target || b.round !== a.round)
    return false
  const option = options(s).find((o) => o.key === a.move)
  if (!option || option.reason) return false
  const m = s.team.player,
    t = terrainAt(s.player, s.mapSeed),
    kind = species[c.kind],
    move = moves[option.id],
    roll = () => random(p)
  const participantIds = b.participants ?? [c.id]
  const rangeOf = (id: number) =>
    id === c.id ? b.range : (b.ranges?.[String(id)] ?? b.range)
  const setRange = (id: number, range: number) => {
    const value = Math.max(0, range)
    if (b.participants) b.ranges![String(id)] = value
    if (b.target === id) b.range = value
  }
  const light = t.light[clock(s.turn).period] - 0.5
  const foe = attacks[kind.attack]
  const hostile = standing(p, c.kind) < 0 && c.kind !== 8 && !c.nap
  const anyHostile = participantIds.some((id) => {
    const other = p.list.find((o) => o.id === id)
    return (
      other &&
      other.kind !== 8 &&
      !other.nap &&
      standing(p, other.kind) < 0
    )
  })
  const notes = [move.name]
  let defense = skill(s, 'defense'),
    exit = '',
    down = false,
    left = false
  const chance =
    Math.max(0, b.range - t.minRange) / Math.max(1, t.maxRange - t.minRange) +
    0.1 * (movement.base + (m.debt?.moves ?? 0) - kind.moves)
  switch (a.move) {
    case 'withdraw':
      if (!anyHostile || roll() < chance) exit = '你撤离了遭遇。'
      else notes.push('对方紧追不舍')
      break
    case 'advance':
      setRange(c.id, b.range - 1)
      break
    case 'charge':
      setRange(c.id, b.range - 2)
      reputation(p, kind.faction, -1)
      break
    case 'back':
      setRange(c.id, b.range + 1)
      break
    case 'run':
      setRange(c.id, b.range + 2)
      break
    case 'block':
    case 'dodge':
      if (roll() < move.chance)
        defense += a.move === 'block' ? data.block : data.dodge
      else notes.push('防御失败')
      break
    case 'truce':
      if (standing(p, c.kind) >= -1) {
        if (!c.greeted) {
          reputation(p, kind.faction, 1)
          c.greeted = true
        }
        const remaining = participantIds.filter((id) => id !== c.id)
        if (b.participants && remaining.length) {
          b.participants = remaining
          delete b.ranges![String(c.id)]
          const next =
            remaining.find((id) => {
              const other = p.list.find((o) => o.id === id)
              return other && standing(p, other.kind) < 0 && other.kind !== 8
            }) ?? remaining[0]
          b.target = next
          b.range = b.ranges![String(next)]
          notes.push('与当前对象停战，其他参战者仍在')
          left = true
        } else exit = '双方停战。'
      } else notes.push('对方拒绝停战')
      break
    default: {
      const w = attacks[option.mode!]
      const held = m.hands?.find((t) => t.at === option.slot)
      if (w.charges.length && (!held || !discharge(held, w.charges)))
        return false
      const selfAmmo =
        held && w.charges.some((charge) => charge.item === held.item)
      const thrown = selfAmmo && held ? structuredClone(held) : undefined
      if (held) {
        const loss = aging(held.item)?.use ?? 0
        held.durability = Number(((held.durability ?? 1) - loss).toFixed(9))
        if (held.durability <= 0 || selfAmmo) {
          m.hands = m.hands!.filter((t) => t !== held)
          if (!m.hands.length) delete m.hands
          if (held.durability <= 0) notes.push('武器损坏')
        }
      }
      reputation(p, kind.faction, -10)
      const fraction = b.range / (w.range + 1)
      const hit = w.ranged
        ? (1 + fraction * (light - (s.weather?.precip ? 0.15 : 0))) *
          (1 - fraction)
        : 1 + light * 0.25
      if (c.nap || roll() <= Math.max(0.05, hit)) {
        const raw = damage(
          roll,
          w,
          (w.ranged ? 1 : 0.5 + skill(s, 'attack')) * (c.nap ? 3 : 1),
        )
        const slots = bodyParts
          .filter((part) => !raw.cut || part.dress)
          .sort((a, b) => a.chance - b.chance)
        const location = slots.find((part) => roll() <= part.chance) ?? slots.at(-1)!
        const armor = kind.armor
          .filter((entry) => entry.part === location.id)
          .reduce(
            (sum, entry) => ({
              cut: sum.cut + entry.cut,
              blunt: sum.blunt + entry.blunt,
            }),
            { cut: 0, blunt: 0 },
          )
        const wound = mitigate(raw, w.penetration, armor)
        c.trauma = (c.trauma ?? 0) + wound.blunt + wound.cut
        if (w.transfer)
          for (const charge of w.charges) {
            if (thrown) {
              ;(c.cargo ??= []).push(thrown.item)
              break
            }
            ;(c.cargo ??= []).push(charge.item as ItemKey)
          }
        notes.push(
          !wound.cut && !wound.blunt && (armor.cut || armor.blunt)
            ? w.name + '被' + location.name + '护甲挡住'
            : w.name + '命中' + location.name,
        )
      } else notes.push('未命中')
      delete c.nap
      if ((c.trauma ?? 0) >= 1) {
        down = true
        notes.push(kind.name + '倒下了，遗留物在脚下')
        for (const item of c.cargo ?? []) put(s, c.cell, item)
        ;(p.dead ??= []).push({
          cell: c.cell,
          turn: s.turn,
          kind: c.kind,
          id: c.id,
        })
        p.list = p.list.filter((o) => o.id !== c.id)
        const remaining = participantIds.filter((id) => id !== c.id)
        if (b.participants && remaining.length) {
          b.participants = remaining
          delete b.ranges![String(c.id)]
          b.target = remaining[0]
          b.range = b.ranges![String(remaining[0])]
          notes.push('目标转为' + species[opponent(s)!.kind].name)
        } else exit = kind.name + '倒下了。遗留物在脚下。'
      }
    }
  }
  exert(m.rest!, move.fatigue * (1 + modifier(m, 'fatigue')))
  if (sleeping(m.rest)) {
    s.ap = 0
    exit = '你因疲劳昏厥。'
  }
  if (!exit && !down && !left) {
    if (c.kind === 8) {
      setRange(c.id, b.range + 2)
      notes.push('鹿正在逃离')
    } else if (!c.nap && standing(p, c.kind) < 0) {
      if (b.range > foe.range) {
        setRange(c.id, b.range - Math.min(2, b.range))
        notes.push('对方逼近')
      } else if (
        roll() <=
        Math.max(0.05, 1 - defense + (light + handEffect(m, 'light')) * 0.25)
      ) {
        const wound = damage(roll, foe, 0.5)
        notes.push(
          '对方用' +
            foe.name +
            '击中你，' +
            inflict(m, [wound], roll, foe.penetration).split('。')[0],
        )
        if (!m.health) exit = '你倒下了。'
      } else notes.push('对方未能击中你')
    }
  }
  if (!exit)
    for (const id of participantIds) {
      if (id === c.id) continue
      const other = p.list.find((o) => o.id === id && o.cell === s.player)
      if (!other || other.nap || standing(p, other.kind) >= 0) continue
      const otherKind = species[other.kind]
      const otherFoe = attacks[otherKind.attack]
      const range = rangeOf(id)
      if (range > otherFoe.range) {
        setRange(id, range - Math.min(2, range))
        notes.push('另一名' + otherKind.name + '逼近')
      } else if (
        roll() <=
        Math.max(0.05, 1 - defense + (light + handEffect(m, 'light')) * 0.25)
      ) {
        const wound = damage(roll, otherFoe, 0.5)
        notes.push(
          '另一名' + otherKind.name + '用' + otherFoe.name + '击中你，' +
            inflict(m, [wound], roll, otherFoe.penetration).split('。')[0],
        )
        if (!m.health) {
          exit = '你倒下了。'
          break
        }
      } else notes.push('另一名' + otherKind.name + '未能击中你')
    }
  if (!exit && b.range > t.maxRange + 4) {
    const escaped = b.target
    const remaining = (b.participants ?? []).filter((id) => id !== escaped)
    if (remaining.length) {
      notes.push(species[opponent(s)!.kind].name + '离开了战斗')
      b.participants = remaining
      delete b.ranges![String(escaped)]
      b.target = remaining[0]
      b.range = b.ranges![String(remaining[0])]
    } else exit = '双方拉开了距离。'
  }
  b.log.unshift('第 ' + b.round + ' 轮 · ' + notes.join('，'))
  b.log.length = Math.min(10, b.log.length)
  p.rounds = (p.rounds ?? 0) + 1
  b.round++
  if (exit) {
    record(s, b.log[0] + '。' + exit)
    delete s.battle
  }
  return true
}

import { wildlife } from './content.json'
export function harvest(s: Game, id: number) {
  const p = s.population,
    d = p?.dead?.find((d) => d.id === id && d.cell === s.player)
  if (!p || !d || s.ap < 1) return false
  const m = s.team.player
  const sharp = ['86.6', '21.0', '21.3', '46.0']
  const tool = [...(m.hands ?? []), ...(layout(m) ?? [])].find((t) =>
    sharp.includes(t.item),
  )
  if (!tool) return false
  const expert = has(m, '91.11')
  const recipe: Record<string, number> = {
    '16.1': expert ? 400 : 403,
    '16.3': expert ? 408 : 407,
    '16.4': 399,
    '16.9': expert ? 763 : 762,
  }
  const table = recipe[species[d.kind].corpse]
  if (!table) return false
  const life = 1 - 0.085 * (s.turn - d.turn)
  if (life <= 0) return false
  for (const { ref, count } of wildlife.yields[
    String(table) as keyof typeof wildlife.yields
  ]) {
    if (ref === '101.9' || ref === '101.6') put(s, s.player, ref, count, life)
    if (ref === '4.4') put(s, s.player, ref, count)
  }
  s.ap = Number((s.ap - 1).toFixed(2))
  p.dead = p.dead!.filter((o) => o !== d)
  record(s, '你处理了' + species[d.kind].name + '的遗体，产物放在脚下。')
  return true
}
