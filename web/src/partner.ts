import {
  type Game,
  type Actor,
  record,
  remember,
  parts,
  together,
} from './state'
import { danger, needs, short, spare, treat } from './survival'
import { search, travel } from './rules'
import {
  turnBudget,
  dist,
  goal,
  home,
  names,
  neighbors,
  routes,
  tiles,
  visible,
} from './world'
export function plan(s: Game) {
  const route = routes(s.ally, s.seen)
  const sight = visible(s.ally, s.turn)
  const target = (
    id: number,
    line: string,
    gather = false,
    aid: Actor | null = null,
  ) => ({
    id,
    aid,
    line,
    gather,
    path: route.path(id),
  })
  // Meeting on a neighboring tile saves a movement point for first aid.
  const approach = (line: string, aid: Actor | null = null) => ({
    ...target(s.player, line, false, aid),
    path: route.path(s.player).slice(0, -1),
  })
  const { player, ally } = s.team
  if (s.support) {
    const canHeal = player.health < 100 && ally.bag.kit > 0
    const goods = needs
      .filter((k) => !player.bag[k] && spare(s, 'ally', k))
      .map((k) => names[k])
    const line = canHeal
      ? '收到，我带了急救箱，马上来帮你。'
      : goods.length
        ? '我带了' + goods.join('和') + '，这就去找你。'
        : '收到，我来和你会合。这趟没有可分的补给。'
    return approach(line, canHeal ? 'player' : null)
  }
  if (s.target !== null) {
    const t = tiles[s.target]
    const gather = !s.searched.includes(t.id)
    return target(
      t.id,
      '收到，我去' +
        t.name +
        (gather
          ? sight.includes(t.id)
            ? '搜集' + names[t.loot]
            : '搜索'
          : '会合') +
        '。',
      gather,
    )
  }
  if (s.mode === 'stay') return target(s.ally, '收到。我守在这里，等你发信号。')
  const follow = () => approach('我会跟紧你，随时准备接应。')
  if (s.mode !== 'gather' && ally.bag.kit) {
    if (ally.health <= danger && ally.health <= player.health)
      return target(s.ally, '我得先处理一下自己的伤。', false, 'ally')
    if (player.health <= danger)
      return approach('撑住，我带着急救箱来找你。', 'player')
  }
  if (s.mode === 'follow') return follow()
  const auto = s.mode === 'auto'
  if (auto && parts(s) >= goal)
    return target(home, '零件够了，我先回冷冻机构等你。')
  if (auto) {
    for (const key of needs) {
      if (short(s, 'player', key) && spare(s, 'ally', key)) {
        return approach('你需要' + names[key] + '，我会尽量赶到你身边。')
      }
      if (short(s, 'ally', key) && spare(s, 'player', key)) {
        return approach('我的' + names[key] + '用完了，我来找你补给。')
      }
    }
  }
  if (auto && dist(s.ally, s.player) > 3) return follow()
  const options = sight.filter(
    (id) => Number.isFinite(route.cost[id]) && !s.searched.includes(id),
  )
  function score(id: number) {
    const key = tiles[id].loot
    function priorityForLoot() {
      if (key === 'parts') return parts(s) < goal ? 12 : 0
      if (key === 'kit')
        return !ally.bag.kit && Math.min(player.health, ally.health) <= danger
          ? 22
          : 3
      if (short(s, 'ally', key)) return 40
      if (short(s, 'player', key)) return 32
      if (!ally.bag[key]) return 18
      if (!player.bag[key]) return 15
      return 5
    }
    const priority = priorityForLoot()
    return priority - route.cost[id] - 0.3 * dist(s.player, id)
  }
  const best = options.sort((a, b) => score(b) - score(a) || a - b)[0]
  if (best !== undefined && score(best) > 0) {
    const t = tiles[best]
    return target(
      best,
      '我去' + t.name + '找' + names[t.loot] + '，你可以先去别处。',
      true,
    )
  }
  const edge = s.seen
    .filter(
      (id) =>
        Number.isFinite(route.cost[id]) &&
        neighbors[id].some((n) => !s.seen.includes(n)),
    )
    .sort((a, b) => route.cost[a] - route.cost[b])[0]
  return edge === undefined
    ? follow()
    : target(edge, '附近物资不多了，我去探探路。')
}
export function companionTurn(state: Game) {
  const s = structuredClone(state)
  const decision = plan(s),
    before = s.ally
  const remaining = travel(s, 'ally', decision.path, turnBudget(s.ally, s.turn))
  if (s.support) {
    if (!together(s)) {
      record(s, '小尾正赶来支援，相距 ' + dist(s.player, s.ally) + ' 格。')
      return s
    }
    if (decision.aid && remaining < 1) {
      record(s, '小尾已赶到，下回合才能急救。')
      return s
    }
    if (decision.aid) treat(s, 'ally', decision.aid)
    for (const key of needs) {
      if (!s.team.player.bag[key] && spare(s, 'ally', key)) {
        s.team.ally.bag[key]--
        s.team.player.bag[key]++
        remember(s, '小尾应呼叫送来' + names[key] + ' ×1。')
      }
    }
    s.support = false
    record(s, '小尾已与你会合，支援结束。')
    return s
  }
  if (decision.aid && remaining >= 1 && treat(s, 'ally', decision.aid)) return s
  if (s.ally === decision.id && decision.gather && remaining >= 1)
    search(s, 'ally')
  else if (before !== s.ally)
    record(s, '小尾移动到了' + tiles[s.ally].name + '。')
  else record(s, s.mode === 'stay' ? '小尾在原地留守。' : '小尾在附近警戒。')
  if (s.target === s.ally && s.searched.includes(s.ally)) {
    s.target = null
    record(s, '小尾已完成指派，恢复原行动模式。')
  }
  return s
}
