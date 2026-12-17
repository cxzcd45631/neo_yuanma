import { species } from './population'
import { field, movement } from './content.json'
import { handEffect, traction } from './grid'
import { bodyStats } from './body'
import { illnessScent } from './illness'
import { carried } from './load'
import { has, modifier } from './skills'
import { dist, remainingAP, terrainAt, visible } from './world'
import { sleeping } from './rest'
import type { Actor, Game } from './state'

const effects = field.fieldwork
export type FieldAction =
  | { type: 'run' | 'hide' | 'cover'; cell: number }
  | { type: 'scout'; cell: number; target: number }

export function endurance(s: Game) {
  const m = s.team.player
  const max = Math.max(
    0,
    1 +
      modifier(m, 'reserve') +
      traction(m).reserve +
      bodyStats(m).reserve +
      carried(m).level.reserve,
  )
  return { max, left: Math.min(s.reserve ?? max, max) }
}
export function stride(s: Game, actor: Actor = 'player') {
  const running = actor === 'player' && s.running && endurance(s).left > 0
  const hiding = actor === 'player' && s.hidden
  return {
    running,
    cost: 1 + (running ? effects.run : 0) + (hiding ? effects.sneak : 0),
    fatigue: running ? effects.fatigue : 0,
    visibility: hiding
      ? effects.visibility[Number(has(s.team.player, '91.2'))]
      : 0,
  }
}
export function personalSight(s: Game, a: Actor) {
  const m = s.team[a]
  return sleeping(m.rest)
    ? []
    : visible(
        s[a],
        s.turn,
        modifier(m, 'vision') + handEffect(m, 'vision'),
        s.mapSeed,
      )
}
export function readTrail(s: Game, id: number) {
  const trail = s.trails?.[id]
  if (!trail || dist(s.player, id) > 1 || !s.seen.includes(id)) return
  const threshold =
    3 +
    modifier(s.team.player, 'tracking') +
    (stride(s).running ? effects.tracking : 0)
  if (trail.strength > threshold)
    return trail.actor === 'player' ? '你' : '小尾'
}
// AlignCreatureToHex uses AP before paying for terrain. A weaker scent
// must not replace the previous owner's stronger trail.
export function leaveTrail(s: Game, a: Actor, id: number, budget: number) {
  if (!s.survey) return
  const m = s.team[a],
    running = stride(s, a).running
  const strength =
    4 +
    modifier(m, 'scent') +
    traction(m).scent +
    bodyStats(m).scent +
    illnessScent(m.illness) +
    (m.wounds?.some((w) => w.bleed > 0) ? effects.bleed : 0) +
    (running ? effects.scent : 0) +
    (handEffect(m, 'light') ? effects.torch : 0) -
    budget / Math.max(1, movement.base + (m.debt?.moves ?? 0))
  if (strength > (s.trails?.[id]?.strength ?? 0)) {
    ;(s.trails ??= {})[id] = { actor: a, strength }
  }
  if (a === 'player' && s.running) {
    s.reserve = Math.max(0, endurance(s).left - 1)
    if (!s.reserve) delete s.running
  }
}
export function fieldHour(s: Game) {
  if (!s.survey) return
  if (s.reserve !== undefined) {
    const { left, max } = endurance(s)
    s.reserve = Math.min(max, Math.round((left + s.ap) * 100) / 100)
    if (!s.reserve) delete s.running
  }
  if (s.trails) {
    for (const [id, t] of Object.entries(s.trails)) {
      t.strength -= s.weather?.precip ? 2 : 1
      if (t.strength <= 0) delete s.trails[+id]
    }
    if (!Object.keys(s.trails).length) delete s.trails
  }
}
export function fieldAction(s: Game, a: FieldAction) {
  if (!s.survey || s.player !== a.cell) return
  if (a.type === 'run') {
    if (s.running) {
      delete s.running
      return '你停止了奔跑。'
    }
    if (s.ap <= 0 || !endurance(s).left) return
    s.running = true
    return '你开始奔跑。'
  }
  if (a.type === 'hide' && s.hidden) {
    delete s.hidden
    return '你停止了隐匿。'
  }
  if (s.ap < 1) return
  let result: string
  if (a.type === 'hide') {
    s.hidden = true
    result = '你开始隐匿。'
  } else if (a.type === 'cover') {
    const trail = s.trails?.[s.player]
    if (!trail || !bodyStats(s.team.player).canCover) return
    trail.strength *= has(s.team.player, '91.5') ? 0.1 : 0.5
    result = '你掩盖了脚下的痕迹。'
  } else {
    if (a.type !== 'scout' || !personalSight(s, 'player').includes(a.target))
      return
    const tile = terrainAt(a.target, s.mapSeed)
    const occupant =
      a.target === s.ally && !sleeping(s.team.ally.rest)
        ? '发现了小尾'
        : '未发现清醒的同伴'
    const trail = readTrail(s, a.target)
    result =
      '侦察' +
      tile.name +
      '（' +
      tile.col +
      '，' +
      tile.row +
      '），' +
      occupant +
      '。' +
      (s.population?.list
        .filter((c) => c.cell === a.target)
        .map(
          (c) => species[c.kind].name + ' · ' + (c.activity ?? '警戒') + '。',
        )
        .join('') ?? '') +
      (trail ? '辨认出' + trail + '的痕迹。' : '')
  }
  s.ap = remainingAP(s.ap, 1)
  return result
}
