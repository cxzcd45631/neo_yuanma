import type { Actor, Game } from './state'
import { bloodState } from './blood'
import { field } from './content.json'
import { layout, takeOne } from './inventory'
import { sleeping } from './rest'
import { dist } from './world'

type Member = Game['team'][Actor]
// Encounter 104 -> condition 67. Keep this slice to the left forearm (102).
export function glassCut(m: Member) {
  const severity = Math.min(1, (m.cut?.severity ?? 0) + field.wound.cut)
  m.cut = {
    severity,
    bleed: Math.max(m.cut?.bleed ?? 0, severity),
    dressed: m.cut?.dressed ?? false,
  }
}
export function dressingIssue(s: Game, from: Actor, to: Actor) {
  const cut = s.team[to].cut
  if (!s.survey || !cut) return '没有割伤'
  if (cut.dressed) return '已经包扎'
  if (sleeping(s.team[from].rest)) return '正在睡眠'
  if (from !== to && dist(s.player, s.ally) > 1) return '需要靠近'
  if (!layout(s.team[from])?.some((t) => t.item === '4.2')) return '缺干净的布'
}
export function dressCut(s: Game, from: Actor, to: Actor) {
  if (dressingIssue(s, from, to) || !takeOne(s.team[from], '4.2')) return false
  s.team[to].cut!.dressed = true
  return true
}

// GUIInventoryWound.EndTurn: decay the cut, then bleeding, then deduct
// blood unless staunched. The existing first-aid health meter is separate.
export function healCut(m: Member, campHeal: number) {
  const asleep = sleeping(m.rest)
  const heal =
    0.1 +
    bloodState(m.blood).heal +
    campHeal +
    (asleep ? field.wound.sleepHeal : 0)
  const cut = m.cut
  let blood = m.blood ?? 1
  if (cut) {
    cut.severity *= 1 - 0.5 * heal
    cut.bleed = cut.bleed < 0.1 ? 0 : Math.max(0, cut.bleed * (1 - 5 * heal))
    if (!cut.dressed) blood = Math.max(0, blood - cut.bleed)
    if (cut.severity < 0.01) delete m.cut
  }
  if (blood < 1) {
    const restore = 0.00078125 + (asleep ? field.wound.sleepBlood : 0)
    blood += restore * Math.max(1, 10 * (1 - blood))
    if (bloodState(blood).fatal) m.health = 0
    if (blood >= 1) delete m.blood
    else m.blood = blood
  }
  return !!cut && !m.cut
}
