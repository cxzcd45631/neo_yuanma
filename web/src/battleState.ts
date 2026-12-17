import { z } from 'zod'
import type { Game } from './state'
import { sleeping } from './rest'
export const battleSchema = z.object({
  target: z.number().int().positive(),
  range: z.number().int().nonnegative().max(200),
  round: z.number().int().positive(),
  log: z.array(z.string()).max(10),
})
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
