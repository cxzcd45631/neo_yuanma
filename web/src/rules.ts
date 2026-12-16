import { type Actor, type Game, record, who } from './state'
import { canStep, afterStep, names, reveal, tiles } from './world'
// The player and companion use the same movement, visibility and loot rules.

export function travel(s: Game, actor: Actor, path: number[], budget: number) {
  for (const id of path) {
    if (!canStep(s[actor], id, budget)) break
    budget = afterStep(id, s.turn, budget)
    s[actor] = id
    s.seen = reveal(s.seen, id, s.turn)
  }
  return budget
}
export function search(s: Game, actor: Actor) {
  const id = s[actor],
    tile = tiles[id]
  if (s.searched.includes(id) || !tile.passable) return false
  s.searched.push(id)
  s.team[actor].bag[tile.loot]++
  record(s, who[actor] + '在' + tile.name + '找到' + names[tile.loot] + ' ×1。')
  return true
}
