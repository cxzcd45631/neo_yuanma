import { modifier } from './skills'
import {
  bodyParts,
  bodyStats,
  fatalInjury,
  fractured,
  injury,
  part,
  type Wound,
} from './body'
import { bloodState } from './blood'
import { absorbWorn } from './armor'
import { field } from './content.json'
import { exposeTo, removeConditions, resistance } from './illness'
import { layout, takeOne } from './inventory'
import { sleeping } from './rest'
import { dist } from './world'
import type { Actor, Game } from './state'

type Member = Game['team'][Actor]
const rules = field.wound
const medicine = field.medicine
type Medicine = keyof typeof medicine
const oral = (item: string): item is Medicine => Object.hasOwn(medicine, item)
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const accidents: Record<string, { cut: number; blunt: number }[]> =
  rules.accidents
// Creature.GetWoundLocation tries eligible slots in order and falls back to the last.
const bluntSlots = [...bodyParts].sort((a, b) => a.chance - b.chance)
const cutSlots = bluntSlots.filter((p) => p.dress)
// Each crossed chest threshold contributes one layer of hidden condition 198.
// Rechecking an existing wound (or loading it) must never restart its timer.
function chestRisks(w: Wound) {
  const slot = part(w.id)
  let count = 0
  for (const kind of ['cut', 'blunt'] as const) {
    for (const [at, ...effects] of slot[kind])
      if (w[kind] >= at && effects.includes(198)) count++
  }
  return count
}
export function accident(m: Member, name: string, roll: () => number) {
  return inflict(m, accidents[name] ?? [], roll)
}
export function inflict(
  m: Member,
  hits: { cut: number; blunt: number }[],
  roll: () => number,
  penetration = 0,
) {
  const notes: string[] = []
  for (const hit of hits) {
    const slots = hit.cut ? cutSlots : bluntSlots
    const p = slots.find((p) => roll() <= p.chance) ?? slots[slots.length - 1]
    const absorbed = absorbWorn(m.worn, p.id, hit, penetration)
    const actual = absorbed.hit
    const wounds = m.wounds ?? []
    let w = wounds.find((w) => w.id === p.id)
    if (!w && (actual.cut || actual.blunt)) {
      w = injury(p.id)
      wounds.push(w)
      m.wounds = wounds
    }
    if (w) {
      const previous = chestRisks(w)
      w.blunt = clamp(w.blunt + actual.blunt * (1 + modifier(m, 'damage')))
      w.cut = clamp(w.cut + actual.cut * (1 + modifier(m, 'damage')))
      for (let i = previous; i < chestRisks(w); i++) exposeTo(m, [198])
      if (actual.cut) {
        w.dressed = false
        w.infection = clamp(w.infection + 0.05 * roll())
        w.bleed = Math.max(w.bleed, w.cut)
      } else if (p.dress && actual.blunt > 0.5)
        w.bleed = clamp(w.bleed + actual.blunt - 0.5)
    }
    notes.push(
      !actual.cut && !actual.blunt && (absorbed.armor.cut || absorbed.armor.blunt)
        ? p.name + '护甲几乎不受影响'
        : p.name + (actual.cut ? '割伤' : w && fractured(w) ? '骨折' : '挫伤'),
    )
  }
  if (fatalInjury(m.wounds)) m.health = 0
  return notes.length ? notes.join('、') + '。可在背包查看身体状况。' : ''
}
export const treatments = {
  '4.2': '干净的布包扎',
  '22.0': '夹板固定',
  water: '普通水清洗',
  boiled: '煮沸水清洗',
  '55.1': '使用处方止痛药',
  '55.3': '使用止痛药',
  '55.4': '使用抗生素',
} as const
type Supply = keyof typeof treatments
export type CareAction = {
  type: 'care'
  from: Actor
  to: Actor
  part: number
  item: Supply
}
export function careIssue(s: Game, a: CareAction) {
  const { from, to, item } = a
  const patient = s.team[to],
    helper = s.team[from]
  if (!s.survey || !patient.health || !helper.health) return '无法照护'
  if (sleeping(helper.rest)) return '正在睡眠'
  if (from !== to && dist(s.player, s.ally) > 1) return '需要靠近'
  if (oral(item)) {
    if (a.part !== 0 || sleeping(patient.rest)) return '伤员需清醒'
    const rule = medicine[item]
    const active = patient.illness?.effects.some((t) => rule.active.includes(t.id))
    if (active && rule.reset.some((reset) => !reset)) return '药效尚在'
    if (item !== '55.4' && !bodyStats(patient).pain && !active)
      return '没有疼痛'
  } else {
    const w = patient.wounds?.find((w) => w.id === a.part)
    if (!w) return '没有这处伤'
    if (item === '22.0') {
      if (!fractured(w) || w.splinted) return '无需固定'
    } else if (item === '4.2') {
      if (!part(w.id).dress || w.dressed || !(w.cut || w.bleed))
        return '无需包扎'
    } else if (item === 'water' || item === 'boiled') {
      if (!w.cut || !w.infection) return '无需清洗'
    } else return '用品不适用'
  }
  if (!layout(helper)?.some((t) => t.item === item)) return '背包缺少用品'
}
export function applyCare(s: Game, a: CareAction) {
  if (careIssue(s, a) || !takeOne(s.team[a.from], a.item)) return false
  const m = s.team[a.to]
  if (oral(a.item)) {
    const rule = medicine[a.item]
    removeConditions(m, rule.cures)
    exposeTo(m, rule.add)
  } else {
    const w = m.wounds!.find((w) => w.id === a.part)!
    if (a.item === '22.0') w.splinted = true
    else if (a.item === '4.2') w.dressed = true
    else w.infection *= 1 - rules.disinfect
  }
  return true
}
export function careText(a: CareAction, preview = false) {
  const helper = preview ? '我会先' : a.from === 'ally' ? '小尾' : '你'
  const patient = a.from === a.to ? '自己' : a.to === 'ally' ? '小尾' : '你'
  if (oral(a.item))
    return (
      helper +
      '为' +
      patient +
      (preview ? '使用' : '使用了') +
      treatments[a.item].replace(/^使用/, '') +
      '。'
    )
  const verb = a.item === '4.2' ? '包扎' : a.item === '22.0' ? '固定' : '清洗'
  return (
    helper +
    verb +
    (preview ? '' : '了') +
    patient +
    '的' +
    part(a.part).name +
    '。'
  )
}
// One local intervention per automatic turn. Never spend the player's supplies.
export function planCare(s: Game): CareAction | undefined {
  if (!s.survey || (!s.support && (s.mode !== 'auto' || s.target !== null)))
    return
  const actions: { score: number; action: CareAction }[] = []
  for (const to of ['ally', 'player'] as const) {
    if (s.support && to !== 'player') continue
    const m = s.team[to]
    const offer = (item: Supply, id: number, score: number) => {
      const action: CareAction = {
        type: 'care',
        from: 'ally',
        to,
        part: id,
        item,
      }
      if (!careIssue(s, action)) actions.push({ score, action })
    }
    for (const w of m.wounds ?? []) {
      if (w.bleed) offer('4.2', w.id, 4 + w.bleed)
      if (fractured(w)) offer('22.0', w.id, 3 + w.blunt)
      if (w.infection >= 0.25 && s.team.ally.bag.water > 1) {
        offer('boiled', w.id, 2 + w.infection)
        offer('water', w.id, 2 + w.infection)
      }
    }
    if (bodyStats(m).pain >= 0.25) offer('55.3', 0, 1)
  }
  return actions.sort((a, b) => b.score - a.score)[0]?.action
}

// GUIInventoryWound.EndTurn processes every wound, then the owner restores blood once.
export function healWounds(m: Member, campHeal: number, roll: () => number) {
  // 193 progresses to fatal 196 in less than one world hour.
  if (fatalInjury(m.wounds, true)) {
    m.health = 0
    return []
  }
  const asleep = sleeping(m.rest)
  const before = bloodState(m.blood),
    immune = resistance(m.illness)
  const heal =
    0.1 +
    modifier(m, 'heal') +
    before.heal +
    immune.heal +
    campHeal +
    (asleep ? rules.sleepHeal : 0)
  const healed: string[] = []
  let blood = m.blood ?? 1,
    loss = 0
  function keep(w: Wound) {
    const previous = chestRisks(w)
    const factor = fractured(w) && !w.splinted ? 0.5 * (2 * roll() - 1) ** 3 : 1
    w.infection = clamp(w.infection * (1 + w.cut * 0.1))
    const rate = 0.5 * heal * (1 - w.infection)
    w.cut = clamp(w.cut * (1 - rate))
    w.blunt = clamp(w.blunt * (1 - rate * factor))
    if (w.cut < 0.01) {
      w.cut = 0
      w.infection = 0
    }
    if (w.blunt < 0.01) w.blunt = 0
    w.bleed = w.bleed < 0.1 ? 0 : clamp(w.bleed * (1 - 5 * heal))
    if (previous && m.illness) {
      const risk = m.illness.effects.find((t) => t.id === 198)
      if (risk) {
        risk.count -= previous - chestRisks(w)
        if (risk.count <= 0)
          m.illness.effects = m.illness.effects.filter((t) => t !== risk)
      }
    }
    if (!w.dressed) blood -= w.bleed
    loss += w.infection * w.cut
    if (w.cut || w.blunt) return true
    healed.push(part(w.id).name)
    return false
  }
  if (m.wounds) {
    m.wounds = m.wounds.filter(keep)
    if (!m.wounds.length) delete m.wounds
  }
  if (loss) {
    const state = (m.illness ??= { immune: 1, effects: [] })
    state.immune = clamp(state.immune - loss / (1 + modifier(m, 'immune')))
  }
  if (blood < 1) {
    const restore =
      0.00078125 +
      modifier(m, 'blood') +
      bodyStats(m).restore +
      immune.restore +
      (asleep ? rules.sleepBlood : 0)
    blood = clamp(blood + restore * Math.max(1, 10 * (1 - blood)))
    if (blood >= 1) delete m.blood
    else m.blood = blood
    if (bloodState(blood).fatal) m.health = 0
  }
  return healed
}
