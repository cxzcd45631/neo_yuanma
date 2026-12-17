import { stride, leaveTrail } from './fieldwork'
import { handEffect } from './grid'
import { modifier } from './skills'
import { bodyStats } from './body'
import { visitCamp } from './camp'
import { thermal } from './weather'
import { carried } from './load'
import { exert, sleeping, restName } from './rest'
import { observe } from './scavenge'
import { receive } from './inventory'
import { type Actor, type Game, record, who } from './state'
import {
  canStep,
  afterStep,
  names,
  reveal,
  allTiles,
  terrainAt,
  visible,
} from './world'
// The player and companion use the same movement, visibility and loot rules.

export function travel(s: Game, actor: Actor, path: number[], budget: number) {
  const m = s.team[actor]
  const rest = m.rest
  if (sleeping(rest)) return 0
  for (const id of path) {
    if (!canStep(s[actor], id, budget)) break
    const pace = stride(s, actor)
    leaveTrail(s, actor, id, budget)
    budget = afterStep(
      id,
      s.turn,
      budget,
      handEffect(m, 'light'),
      s.mapSeed,
      pace.cost,
    )
    s[actor] = id
    const vision = modifier(m, 'vision') + handEffect(m, 'vision')
    s.seen = reveal(s.seen, id, s.turn, vision, s.mapSeed)
    if (s.survey) observe(s, visible(id, s.turn, vision, s.mapSeed))
    if (rest) {
      visitCamp(s, id)
      const before = restName(rest)
      exert(
        rest,
        terrainAt(id, s.mapSeed).cost *
          (carried(m).level.fatigue +
            thermal(m.core).fatigue +
            bodyStats(m).fatigue +
            pace.fatigue),
      )
      if (before !== restName(rest))
        record(s, who[actor] + '的状态变为「' + restName(rest) + '」。')
      if (sleeping(rest)) return 0
    }
  }
  return budget
}
export function search(s: Game, actor: Actor) {
  const id = s[actor],
    tile = allTiles[id]
  if (s.survey || s.searched.includes(id) || !tile.passable) return false
  if (!receive(s.team[actor], tile.loot)) return false
  s.searched.push(id)
  record(s, who[actor] + '在' + tile.name + '找到' + names[tile.loot] + ' ×1。')
  return true
}
