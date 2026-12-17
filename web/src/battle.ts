import { z } from 'zod'
import { random } from './random'
import { species, standing } from './population'
import { sleeping } from './rest'
import type { Game } from './state'
import { detects } from './wild'
import { terrainAt } from './world'

export const battleSchema = z.object({
  target: z.number().int().positive(),
  range: z.number().int().nonnegative().max(200),
  round: z.number().int().positive(),
  log: z.array(z.string()).max(10),
})
export type BattleAction =
  | { type: 'engage'; id: number }
  | { type: 'combat'; target: number; round: number; move: 'withdraw' }
export function opponent(s: Game) {
  return s.population?.list.find(
    (c) => c.id === s.battle?.target && c.cell === s.player,
  )
}
export function validBattle(s: Game) {
  return (
    !s.battle ||
    (!!opponent(s) &&
      s.returnVisit !== 'pending' &&
      !sleeping(s.team.player.rest))
  )
}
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
  s.battle = {
    target: c.id,
    range: Math.floor(t.minRange + random(p) * (t.maxRange - t.minRange)),
    round: 1,
    log: ['你在' + t.name + '遇到了' + species[c.kind].public + '。'],
  }
  return true
}
export function combat(s: Game, a: Extract<BattleAction, { type: 'combat' }>) {
  const b = s.battle
  if (
    !b ||
    a.target !== b.target ||
    a.round !== b.round ||
    !opponent(s) ||
    a.move !== 'withdraw'
  )
    return false
  delete s.battle
  return true
}
