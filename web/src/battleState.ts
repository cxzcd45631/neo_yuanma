import { z } from 'zod'
import type { Game } from './state'
import { sleeping } from './rest'
export const battleSchema = z.object({
  target: z.number().int().positive(),
  range: z.number().int().nonnegative().max(200),
  round: z.number().int().positive(),
  log: z.array(z.string()).max(10),
  participants: z.array(z.number().int().positive()).min(1).max(20).optional(),
  ranges: z.record(z.string(), z.number().int().nonnegative().max(200)).optional(),
})
export function opponent(s: Game) {
  return s.population?.list.find(
    (c) => c.id === s.battle?.target && c.cell === s.player,
  )
}
export function validBattle(s: Game) {
  if (!s.battle) return true
  if (
    !opponent(s) ||
    s.returnVisit === 'pending' ||
    sleeping(s.team.player.rest)
  )
    return false
  const ids = s.battle.participants
  if (!ids) return true
  return (
    new Set(ids).size === ids.length &&
    ids.includes(s.battle.target) &&
    ids.every((id) =>
      s.population?.list.some((c) => c.id === id && c.cell === s.player),
    ) &&
    ids.every((id) => s.battle!.ranges?.[String(id)] !== undefined)
  )
}
