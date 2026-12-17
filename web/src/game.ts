import { progressStory, storyTrigger, type StoryAction } from './story'
import { city, type CityAction } from './city'
import { trade, type Trade } from './market'
import {
  harvest,
  combat,
  contact,
  switchTarget,
  reloadWeapon,
  unloadWeapon,
  type BattleAction,
} from './battle'
import { roam } from './wild'
import { populationHour, greet } from './population'
import { teamSight } from './state'
import { type FieldAction, fieldAction, fieldHour } from './fieldwork'
import { useGear, type GearAction } from './equipment'
import { useHand, type HandAction } from './hand'
import { handEffect } from './grid'
import { type Discovery, investigations } from './skills'
import { bodyStats } from './body'
import { applyCare, careText, type CareAction } from './care'
import { craft, type CraftAction } from './craft'
import { managePocket, type PocketAction } from './pocket'
import { isWater, type Pocket, type Angle } from './grid'
import { dress, type DressAction } from './dress'
import { random } from './random'
import { weatherAt } from './weather'
import {
  discoverLab,
  advanceFires,
  campStats,
  manageCamp,
  type CampAction,
} from './camp'
import {
  type SearchOptions,
  bottleKey,
  cost,
  resolveSite,
  investigate,
  drawWater,
  gatherResource,
  pickup,
  put,
  groundName,
  type GroundKey,
} from './scavenge'
import {
  type Game,
  type Mode,
  type Actor,
  record,
  status,
  refreshExploration,
  together,
  who,
} from './state'
import {
  split,
  merge,
  reposition,
  takeOne,
  removeBottle,
  receiveBottle,
  itemName,
  type ItemKey,
} from './inventory'
import { search, travel } from './rules'
import { canSleep, sleeping, fallAsleep, tryWake } from './rest'
import {
  settle,
  transfer,
  treat,
  useProvision,
  refillModifier,
} from './survival'
import { clock } from './clock'
import {
  baseFor,
  terrainAt,
  remainingAP,
  canStep,
  turnBudget,
  routes,
} from './world'
import { companionTurn } from './partner'
export type Action =
  | GearAction
  | StoryAction
  | CityAction
  | Trade
  | BattleAction
  | { type: 'greet'; id: number }
  | FieldAction
  | CraftAction
  | PocketAction
  | DressAction
  | CampAction
  | { type: 'move' | 'assign'; id: number }
  | { type: 'visit'; choice: 'lab' | 'leave' | Discovery }
  | CareAction
  | HandAction
  | { type: 'gatherResource'; cell: number; ref: string }
  | { type: 'scavenge'; site: number; options?: SearchOptions }
  | { type: 'mode'; mode: Mode }
  | { type: 'transfer'; from: Actor; item: ItemKey; at?: number }
  | { type: 'drop'; actor: Actor; item: ItemKey; at: number }
  | { type: 'drawWater'; actor: Actor }
  | {
      type: 'use'
      actor: Actor
      item: ItemKey
      at: number
      acceptRisk?: boolean
    }
  | {
      type: 'pickup'
      actor: Actor
      item: GroundKey
      durability?: number
      pocketKey?: string
    }
  | { type: 'passBottle'; from: Actor; at: number }
  | { type: 'place'; from: Actor; at: number; into: number; angle?: Angle }
  | { type: 'split'; from: Actor; at: number }
  | { type: 'merge'; from: Actor; at: number; to: Actor; into: number }
  | { type: 'aid'; to: Actor }
  | { type: 'search' | 'end' | 'support' | 'sleep' | 'wake' }
// Trigger 7 leads to 249, whose XML both requires and excludes 212.
// Use the observable departure (212) and first return (237) on this map.
function triggerReturn(s: Game) {
  if (
    (s.region === 'cryo' || s.region === 'michigan') &&
    s.returnVisit === 'away' &&
    s.player === baseFor(s.player) &&
    !sleeping(s.team.player.rest) &&
    status(s) === 'active'
  )
    s.returnVisit = 'pending'
}
export function act(state: Game, action: Action): Game {
  if (!!state.story?.node !== (action.type === 'choice')) return state
  if (
    state.inside &&
    action.type !== 'bank' &&
    action.type !== 'choice' &&
    action.type !== 'cityEncounter' &&
    action.type !== 'service' &&
    action.type !== 'city'
  )
    return state
  if (
    !!state.battle !==
    (action.type === 'combat' ||
      action.type === 'target' ||
      action.type === 'reload' ||
      action.type === 'unload')
  )
    return state
  if (status(state) !== 'active') return state
  if ((state.returnVisit === 'pending') !== (action.type === 'visit'))
    return state
  if (
    sleeping(state.team.player.rest) &&
    action.type !== 'end' &&
    action.type !== 'wake'
  )
    return state
  if (
    sleeping(state.team.ally.rest) &&
    (('actor' in action && action.actor === 'ally') ||
      ('from' in action && action.from === 'ally') ||
      action.type === 'transfer' ||
      action.type === 'passBottle' ||
      (action.type === 'merge' && action.to === 'ally'))
  )
    return state
  const s = structuredClone(state)
  switch (action.type) {
    case 'choice':
    case 'cityEncounter':
    case 'storyItem':
    case 'bank':
      if (!progressStory(s, action)) return state
      if (!s.story?.node && status(s) === 'active') contact(s)
      return s
    case 'city':
    case 'service': {
      const note = city(s, action)
      if (!note) return state
      record(s, note)
      break
    }
    case 'trade': {
      const note = trade(s, action)
      if (!note) return state
      record(s, note)
      break
    }
    case 'engage':
      return contact(s, action.id) ? s : state
    case 'harvest':
      return harvest(s, action.id) ? s : state
    case 'target':
      return switchTarget(s, action) ? s : state
    case 'reload':
      return reloadWeapon(s, action) ? s : state
    case 'unload':
      return unloadWeapon(s, action) ? s : state
    case 'combat': {
      if (!combat(s, action)) return state
      if (!s.battle && (s.population?.rounds ?? 0) >= 100) {
        s.population!.rounds! -= 100
        return act(s, { type: 'end' })
      }
      return s
    }
    case 'greet': {
      const message = greet(s, action.id)
      if (!message) return state
      record(s, message)
      break
    }
    case 'run':
    case 'hide':
    case 'cover':
    case 'scout': {
      const message = fieldAction(s, action)
      if (!message) return state
      record(s, message)
      break
    }
    case 'visit': {
      if (
        (s.region !== 'cryo' && s.region !== 'michigan') ||
        s.player !== baseFor(s.player)
      )
        return state
      if (action.choice === 'lab') {
        if (!discoverLab(s)) return state
        s.returnVisit = 'lab'
        record(s, '你穿过走廊，发现了17号实验室。可以在营地中选用。')
      } else if (action.choice === 'leave') {
        s.returnVisit = 'left'
        record(s, '你放弃了调查冷冻室的机会。')
      } else {
        if (!investigate(s, action.choice)) return state
        const { event } = investigations[action.choice]
        record(s, event.label + (event.table !== 3 ? '物品已放在脚下。' : ''))
      }
      break
    }
    case 'gear':
    case 'hand': {
      const result =
        action.type === 'gear' ? useGear(s, action) : useHand(s, action)
      if (!result) return state
      record(s, who[action.actor] + result + '。')
      refreshExploration(s)
      break
    }
    case 'care': {
      if (!applyCare(s, action)) return state
      record(s, careText(action))
      break
    }
    case 'craft': {
      const message = craft(s, action)
      if (!message) return state
      record(s, message)
      break
    }
    case 'container':
    case 'pocket': {
      const result = managePocket(s, action)
      if (!result) return state
      record(s, who[action.actor] + result + '。')
      break
    }
    case 'wear':
    case 'remove': {
      const result = dress(s, action)
      if (!result) return state
      record(s, who[action.actor] + result + '。')
      break
    }
    case 'camp': {
      const result = manageCamp(s, action)
      if (!result) return state
      if (sleeping(state.team.ally.rest) && !sleeping(s.team.ally.rest))
        refreshExploration(s)
      record(s, who[action.actor] + result + '。')
      break
    }
    case 'scavenge': {
      const result = resolveSite(
        s,
        'player',
        action.site,
        s.ap,
        undefined,
        action.options,
      )
      if (!result) return state
      s.ap = remainingAP(s.ap, cost)
      record(s, '你' + result)
      break
    }
    case 'gatherResource': {
      const list = gatherResource(s, action.cell, action.ref)
      if (!list) return state
      record(s, '你收集了' + list + '，已留在脚下。')
      break
    }
    case 'drawWater':
      if (!drawWater(s, action.actor)) return state
      record(s, who[action.actor] + '装入了 1 份未鉴定水。建议煮沸后再喝。')
      break
    case 'use':
      if (
        !useProvision(
          s,
          action.actor,
          action.item,
          action.at,
          action.acceptRisk,
        )
      )
        return state
      break
    case 'passBottle': {
      const { from, at } = action
      const to = from === 'player' ? 'ally' : 'player'
      if (!s.survey || !together(s)) return state
      const bottle = removeBottle(s.team[from], at)
      if (
        !bottle ||
        !receiveBottle(s.team[to], bottle.count, bottle.angle, bottle.item)
      )
        return state
      record(
        s,
        who[from] +
          '把水瓶连同 ' +
          bottle.count +
          ' 份水递给了' +
          who[to] +
          '。',
      )
      break
    }
    case 'drop':
    case 'pickup': {
      const { actor } = action
      if (action.type === 'drop') {
        let item: GroundKey = action.item
        let durability: number | undefined,
          pocket: Pocket,
          angle: Angle | undefined
        if (s.survey && isWater(item)) {
          const bottle = removeBottle(s.team[actor], action.at)
          if (!bottle || bottle.item !== item) return state
          angle = bottle.angle
          item = bottleKey(item, bottle.count)
        } else {
          const taken = takeOne(s.team[actor], item, action.at)
          if (!taken) return state
          durability = taken.durability
          pocket = taken.pocket
          angle = taken.angle
        }
        put(s, s[actor], item, 1, durability, pocket, angle)
        record(s, who[actor] + '放下了' + groundName(item) + ' ×1。')
      } else {
        if (
          !pickup(
            s,
            actor,
            action.item,
            false,
            action.durability,
            action.pocketKey,
          )
        )
          return state
        record(s, who[actor] + '捡起了' + groundName(action.item) + ' ×1。')
      }
      break
    }
    case 'place':
      if (
        !reposition(s.team[action.from], action.at, action.into, action.angle)
      )
        return state
      break
    case 'split':
      if (!split(s.team[action.from], action.at)) return state
      record(s, who[action.from] + '拆出了 1 件物资。')
      break
    case 'merge': {
      const { from, at, to, into } = action
      if (from !== to && !together(s)) return state
      const moved = merge(s.team[from], at, s.team[to], into)
      if (!moved) return state
      record(
        s,
        who[from] +
          '将 ' +
          moved +
          ' 件物资并入了' +
          (from === to ? '自己' : who[to]) +
          '的物品堆。',
      )
      break
    }
    case 'transfer':
      if (!transfer(s, action.from, action.item, action.at)) return state
      break
    case 'aid':
      if (s.ap < 1 || !treat(s, 'player', action.to)) return state
      s.ap = remainingAP(s.ap, 1)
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
      if (!Number.isFinite(routes(s.ally, s.seen, s.mapSeed).cost[action.id]))
        return state
      s.support = false
      s.target = action.id
      record(s, '你指派小尾前往' + terrainAt(action.id, s.mapSeed).name + '。')
      break
    }
    case 'move': {
      if (!canStep(s.player, action.id, s.ap)) return state
      s.ap = travel(s, 'player', [action.id], s.ap)
      if (s.story) s.story.steps++
      if (
        (s.region === 'cryo' || s.region === 'michigan') &&
        !s.returnVisit &&
        s.player !== baseFor(s.player)
      )
        s.returnVisit = 'away'
      record(s, '你抵达了' + terrainAt(s.player, s.mapSeed).name + '。')
      triggerReturn(s)
      if (status(s) === 'active' && !storyTrigger(s)) contact(s)
      break
    }
    case 'search':
      if (s.ap < 1 || !search(s, 'player')) return state
      s.ap = remainingAP(s.ap, 1)
      break
    case 'sleep':
    case 'wake':
    case 'end': {
      const rest = s.team.player.rest
      if (action.type === 'sleep') {
        if (!rest || !canSleep(rest)) return state
        fallAsleep(rest)
        s.ap = 0
        record(s, '你躺下睡觉了。')
      }
      if (action.type === 'wake') {
        if (!rest || !sleeping(rest)) return state
        if (
          !bodyStats(s.team.player).shock &&
          tryWake(rest, () => random(s.survey!), campStats(s, 'player').quality)
        ) {
          const moves = refillModifier(s, 'player')
          s.team.player.debt!.moves = moves
          s.ap = turnBudget(
            s.player,
            s.turn,
            moves,
            handEffect(s.team.player, 'light'),
            s.mapSeed,
          )
          refreshExploration(s)
          triggerReturn(s)
          record(s, '你醒来了。')
          return s
        }
        record(s, '你没能醒来，又睡了一小时。')
      }
      const result = companionTurn(s)
      if (status(result) === 'won') return result
      if (result.survey) {
        fieldHour(result)
        result.turn++
        result.weather = weatherAt(result.turn, result.weather!)
      }
      settle(result)
      advanceFires(result)
      if (sleeping(result.team.player.rest)) result.ap = 0
      if (status(result) === 'lost') return result
      if (!result.survey) result.turn++
      result.ap = sleeping(result.team.player.rest)
        ? 0
        : turnBudget(
            result.player,
            result.turn,
            result.team.player.debt?.moves,
            handEffect(result.team.player, 'light'),
            result.mapSeed,
          )
      refreshExploration(result)
      roam(result)
      populationHour(result, teamSight(result))
      triggerReturn(result)
      if (status(result) === 'active') contact(result)
      const time = clock(result.turn)
      if (time.period !== clock(s.turn).period)
        record(result, '现在是' + time.label + '。')
      record(
        result,
        '第 ' +
          result.turn +
          ' 回合 · ' +
          (sleeping(result.team.player.rest)
            ? '你仍在睡眠中。'
            : '队伍完成休整。'),
      )
      return result
    }
  }
  return s
}
