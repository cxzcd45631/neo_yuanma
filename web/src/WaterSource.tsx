import { canReceive } from './inventory'
import type { Actor, Game } from './state'
import type { Action } from './game'

export function WaterSource({
  game,
  actor,
  send,
}: {
  game: Game
  actor: Actor
  send: (action: Action) => void
}) {
  const count = game.survey?.cells[game[actor]]?.loose['98.2']
  if (!count) return null
  const ok = canReceive(game.team[actor], 'dirty')
  return (
    <div className="water-source">
      <span>
        未鉴定水 ×{count}
        <small>饮用有风险。可以直接在此处煮水。</small>
      </span>
      <button disabled={!ok} onClick={() => send({ type: 'drawWater', actor })}>
        {ok ? '装未鉴定水 1 份' : '需空瓶或半瓶未鉴定水'}
      </button>
    </div>
  )
}
