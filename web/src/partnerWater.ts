import { fireAt } from './camp'
import { boilForAlly, recipes, slots, type CraftAction } from './craft'
import { give, layout } from './inventory'
import { carried } from './load'
import { sleeping } from './rest'
import { together, type Actor, type Game } from './state'
import { due, short } from './survival'

export type WaterTask = {
  action: CraftAction
  camp: number
  recipient: Actor
}

function recipient(s: Game) {
  const { ally, player } = s.team
  if (
    !s.survey ||
    s.mode !== 'auto' ||
    s.target !== null ||
    s.support ||
    sleeping(ally.rest) ||
    ally.rest?.returning ||
    !fireAt(s, s.ally) ||
    layout(ally)?.some((stack) => stack.item === 'boiled')
  )
    return
  if (due(s, 'ally', 'water')) return 'ally'
  if (together(s) && !sleeping(player.rest) && short(s, 'player', 'water'))
    return 'player'
}

// Test the complete transaction, including the destination of the serving.
// A failed pickup or handoff must leave the pot, water and bottles untouched.
export function prepareWater(s: Game, task: WaterTask, budget: number) {
  if (
    recipient(s) !== task.recipient ||
    s.camps?.cells[s.ally]?.ally !== task.camp
  )
    return
  const next = structuredClone(s)
  const result = boilForAlly(next, task.action, budget)
  if (!result) return
  const { ally, player } = next.team
  const { weight, capacity } = carried(ally)
  if (weight >= capacity) return
  if (task.recipient === 'player' && !give(ally, player, 'boiled')) return
  return { next, message: result.message, remaining: result.remaining }
}

export function planWater(s: Game, ap: number): WaterTask | undefined {
  if (ap < recipes.boil.plan.hours) return
  const to = recipient(s)
  const local = s.camps?.cells[s.ally]
  if (!to || !local?.sites[local.ally]) return
  const fields = slots(s, 'boil', 'ally')
  if (fields.some((field) => !field.options.length)) return
  const picks = fields.map((field) => field.options[0].key)
  const water = fields.findIndex((f) => !f.tool)
  // Try a different bottle if a full one would require a missing receiver.
  const candidates = fields[water].options
    .slice()
    .sort((a, b) => Number(b.ref === '98.2') - Number(a.ref === '98.2'))
  for (const source of candidates) {
    const chosen = picks.slice()
    chosen[water] = source.key
    const task: WaterTask = {
      action: {
        type: 'craft',
        recipe: 'boil',
        cell: s.ally,
        turn: s.turn,
        ap,
        picks: chosen,
      },
      camp: local.ally,
      recipient: to,
    }
    if (prepareWater(s, task, ap)) return task
  }
}
