import type { Action } from './game'
import type { Game } from './state'

export function woundSeverity(game: Game) {
  return (game.team.player.wounds ?? []).reduce(
    (total, wound) => total + wound.cut + wound.blunt + wound.bleed,
    0,
  )
}
function trauma(game: Game, id?: number) {
  return game.population?.list.find((creature) => creature.id === id)?.trauma ?? 0
}
export function battleImpact(before: Game | undefined, after: Game | undefined) {
  if (!before || !after) return { enemy: 0, player: 0 }
  const target = before.battle?.target
  return {
    enemy: Math.max(0, trauma(after, target) - trauma(before, target)),
    player: Math.max(0, woundSeverity(after) - woundSeverity(before)),
  }
}
export function actionFeedback(action: Action) {
  switch (action.type) {
    case 'craft':
      return '制作完成'
    case 'care':
    case 'aid':
      return '药物已使用'
    case 'use':
    case 'drawWater':
      return '补给已使用'
    case 'reload':
    case 'unload':
      return '弹匣已更新'
    case 'gear':
    case 'wear':
    case 'remove':
      return '装备已更新'
    case 'scavenge':
      return '搜刮物品已更新'
    case 'pickup':
    case 'drop':
    case 'hand':
    case 'transfer':
    case 'trade':
    case 'place':
    case 'pocket':
    case 'split':
    case 'merge':
    case 'passBottle':
      return '物品已更新'
    default:
      return undefined
  }
}
