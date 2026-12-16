import {
  type Game,
  type Mode,
  type Actor,
  record,
  status,
  refreshExploration,
} from './state'
import { search, travel } from './rules'
import { settle, transfer, treat } from './survival'
import { clock } from './clock'
import { canStep, turnBudget, type Supply, routes, tiles } from './world'
import { companionTurn } from './partner'
export type Action =
  | { type: 'move' | 'assign'; id: number }
  | { type: 'mode'; mode: Mode }
  | { type: 'transfer'; from: Actor; item: Supply }
  | { type: 'aid'; to: Actor }
  | { type: 'search' | 'end' | 'support' }
export function act(state: Game, action: Action): Game {
  if (status(state) !== 'active') return state
  const s = structuredClone(state)
  switch (action.type) {
    case 'transfer':
      if (!transfer(s, action.from, action.item)) return state
      break
    case 'aid':
      if (s.ap < 1 || !treat(s, 'player', action.to)) return state
      s.ap--
      break
    case 'support':
      s.support = !s.support
      record(s, s.support ? '你通过电台呼叫小尾支援。' : '你取消了支援呼叫。')
      break
    case 'mode':
      s.support = false
      s.mode = action.mode
      s.target = null
      break
    case 'assign': {
      if (!Number.isFinite(routes(s.ally, s.seen).cost[action.id])) return state
      s.support = false
      s.target = action.id
      record(s, '你指派小尾前往' + tiles[action.id].name + '。')
      break
    }
    case 'move': {
      if (!canStep(s.player, action.id, s.ap)) return state
      s.ap = travel(s, 'player', [action.id], s.ap)
      record(s, '你抵达了' + tiles[s.player].name + '。')
      break
    }
    case 'search':
      if (s.ap < 1 || !search(s, 'player')) return state
      s.ap--
      break
    case 'end': {
      const result = companionTurn(s)
      if (status(result) === 'won') return result
      settle(result)
      if (status(result) === 'lost') return result
      result.turn++
      result.ap = turnBudget(result.player, result.turn)
      refreshExploration(result)
      const time = clock(result.turn)
      if (time.period !== clock(s.turn).period)
        record(result, '现在是' + time.label + '。')
      record(result, '第 ' + result.turn + ' 回合 · 队伍完成休整。')
      return result
    }
  }
  return s
}
