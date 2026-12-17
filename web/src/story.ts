import { campaign } from './content.json'
import { random } from './random'
import { inflict } from './care'
import { layout } from './inventory'
import { abilities, has, type Skill } from './skills'
import { thermal } from './weather'
import { record, type Game } from './state'
import { dist, indexAt, terrainAt } from './world'
import { scenes, effects, type Edge } from './storyData'

function eligible(s: Game, id: number) {
  const q = s.story!
  return scenes[id].pre.every((f) => {
    const n = Math.abs(f)
    const present =
      n === 412 ||
      !!q.flags[n] ||
      s.team.player.skills?.some((k) => abilities[k].ids.includes(n))
    return f > 0 ? present : !present
  })
}
function requirement(s: Game, key: string) {
  if (key.startsWith('90.')) return true
  if (key.startsWith('91.')) return has(s.team.player, key as Skill)
  const m = s.team.player,
    ref = key === '115' ? '46.0' : key
  return [...(layout(m) ?? []), ...(m.hands ?? [])].some(
    (i) => i.item === ref || (key === '47' && i.item.startsWith('60.')),
  )
}
export function responses(s: Game) {
  const q = s.story!,
    groups = new Map<string, Edge[]>()
  for (const e of scenes[q.node].edges) {
    if (
      e.dest !== 1 &&
      (!eligible(s, e.dest) ||
        ([15, 24, 66].includes(e.dest) && q.visited.includes(e.dest)))
    )
      continue
    if (!e.needs.every((k) => requirement(s, k))) continue
    const key = e.needs.join('+')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(e)
  }
  if (!groups.size) groups.set('', [{ needs: [], dest: 1, weight: 1 }])
  return Array.from(groups, ([key, edges]) => {
    const { dest, needs } = edges[0]
    const skills = needs
      .map(
        (k) => abilities[k as Skill]?.name ?? (k === '115' ? '多功能小刀' : ''),
      )
      .filter(Boolean)
      .join(' + ')
    const label =
      dest === 1
        ? q.flags[793]
          ? '查看结局'
          : '回到地图'
        : !key
          ? '继续'
          : scenes[dest].title
    return { key, edges, label, skills }
  })
}
function enter(s: Game, id: number) {
  const q = s.story!,
    m = s.team.player
  if (id === 1) {
    q.node = 0
    if (q.flags[793]) q.ending = 2198
    return
  }
  const scene = scenes[id],
    first = !q.visited.includes(id)
  q.node = id
  if (first) q.visited.push(id)
  record(s, scene.title)
  if (first && (id === 6 || id === 17)) {
    const p = s.population!
    ;(p.dead ??= []).push({
      id: p.next++,
      kind: 1,
      cell: s.player,
      turn: s.turn,
    })
    record(s, '冷冻机构留下了一具狗人尸体。')
  }
  for (const f of scene.flags) {
    if (f < 0) {
      q.flags[-f] = Math.max(0, (q.flags[-f] ?? 0) - 1)
      continue
    }
    const n = (q.flags[f] = (q.flags[f] ?? 0) + 1)
    if (f === 762 && n >= 5) q.flags[761] = 1
    if (f === 743 && n >= 5) q.flags[744] = 1
    if (f === 634) s.ground = s.ground.filter((g) => g.cell !== s.player)
    const effect = effects[f]
    if (effect.cut || effect.blunt)
      record(
        s,
        inflict(m, [effect], () => random(q)),
      )
    if (effect.heat) {
      m.core! += effect.heat
      if (thermal(m.core).fatal) m.health = 0
    }
    if (effect.fatal || q.flags[744]) m.health = 0
  }
  if (!m.health) q.node = 0
}
export function beginStory(s: Game) {
  if (s.story || s.region !== 'michigan' || s.turn !== 1) return
  s.story = {
    seed: (s.mapSeed! ^ 0xf4c031a) >>> 0,
    node: 0,
    visited: [],
    flags: {},
  }
  s.log = ['小尾加入了队伍。']
  enter(s, 2)
}
export function storyTrigger(s: Game) {
  const q = s.story
  if (
    !q ||
    q.node ||
    q.ending ||
    s.returnVisit === 'pending' ||
    s.battle ||
    s.inside
  )
    return false
  const t = terrainAt(s.player, s.mapSeed)
  for (const { id, unique, area, terrain } of campaign.triggers) {
    if ((unique && id !== 1907 && q.visited.includes(id)) || !eligible(s, id))
      continue
    const [x, y, r] = area
    if (
      (terrain as number[]).includes(t.terrain) ||
      (area.length && dist(indexAt('michigan', x, y)!, s.player) <= r)
    ) {
      enter(s, id)
      return true
    }
  }
  return false
}
export function canVisitBank(s: Game) {
  return !!s.inside && !!s.story && eligible(s, 1124)
}
export type StoryAction =
  { type: 'bank' } | { type: 'choice'; node: number; key: string }
export function progressStory(s: Game, a: StoryAction) {
  if (a.type === 'bank') {
    if (!canVisitBank(s)) return false
    delete s.inside
    enter(s, 1124)
    return true
  }
  if (!a.node || s.story?.node !== a.node) return false
  const edges = responses(s).find((r) => r.key === a.key)?.edges
  if (!edges) return false
  let pick =
    edges.length === 1
      ? 0
      : random(s.story) * edges.reduce((sum, e) => sum + e.weight, 0)
  const edge =
    edges.find((e) => (pick -= e.weight) < 0) ?? edges[edges.length - 1]
  enter(s, edge.dest)
  return true
}
