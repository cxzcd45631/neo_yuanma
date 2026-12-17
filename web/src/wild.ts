import { campStats } from './camp'
import { handEffect } from './grid'
import { record, type Actor } from './state'
import { clock } from './clock'
import { type Individual, species, standing, wildCell } from './population'
import { random } from './random'
import type { Game } from './state'
import { afterStep, neighbors, terrainAt, dist, visible } from './world'

function resting(s: Game, c: Individual) {
  const hour = clock(s.turn).hour
  const tired = c.fatigue ?? 0
  const chance = species[c.kind].nocturnal
    ? hour > 5 && hour < 21
      ? 0.5 + (hour - 5) / 8
      : 0
    : hour < 6
      ? 0.75 + hour / 8
      : hour > 22
        ? 0.5 + (hour - 22) / 8
        : 0
  if (
    !c.nap &&
    (tired > 144 || (tired >= 96 && chance > random(s.population!)))
  )
    c.nap = 7
  if (!c.nap) return false
  c.activity = '休息'
  c.fatigue = Math.max(0, (tired * (c.nap - 1)) / 7)
  if (!--c.nap) delete c.nap
  return true
}
function step(s: Game, c: Individual, goal?: number, away = false) {
  const options = neighbors[c.cell].filter(wildCell)
  if (!options.length) return
  const choice = Math.floor(random(s.population!) * options.length)
  if (goal === undefined) return options[choice]
  const score = (i: number) => dist(i, goal) * (away ? -1 : 1)
  return options.reduce(
    (best, i) => (score(i) < score(best) ? i : best),
    options[choice],
  )
}
function forage(s: Game, c: Individual) {
  if (
    c.kind !== 8 ||
    (c.hunger ?? 0) < 6 ||
    ![4, 5, 11, 28].includes(terrainAt(c.cell, s.mapSeed).terrain)
  )
    return false
  c.hunger = 0
  c.activity = '觅食'
  return true
}
export function detects(s: Game, c: Individual, a: Actor) {
  if (c.nap || !visible(c.cell, s.turn, 0, s.mapSeed).includes(s[a]))
    return false
  const light =
    terrainAt(s[a], s.mapSeed).light[clock(s.turn).period] +
    handEffect(s.team[a], 'light')
  return light - campStats(s, a).concealment > 0.5
}
function resource(s: Game, cell: number) {
  return s.ground.find(
    (g) =>
      g.cell === cell &&
      !g.pocket &&
      !g.angle &&
      g.durability === undefined &&
      ['food', 'parts', 'kit', '4.2'].includes(g.item),
  )
}
function seek(s: Game, c: Individual, sight: number[]) {
  const cargo = c.cargo ?? []
  if ((c.hunger ?? 0) >= 6 && cargo.includes('food')) {
    cargo.splice(cargo.indexOf('food'), 1)
    c.hunger = 0
    c.activity = '觅食'
    return true
  }
  if (cargo.length < 3) {
    const goal = sight.find((i) => wildCell(i) && resource(s, i))
    if (goal !== undefined) c.goal = goal
    const pile = resource(s, c.cell)
    if (pile) {
      const key = pile.item
      if (key === 'food' || key === 'parts' || key === 'kit' || key === '4.2') {
        c.cargo = [...cargo, key]
        if (!--pile.count) s.ground.splice(s.ground.indexOf(pile), 1)
        c.activity = '搜索'
        delete c.goal
        if (c.cell === s.player || c.cell === s.ally)
          record(s, species[c.kind].public + '拿走了一件地面物资。')
        return true
      }
    }
  }
  if (c.cell === c.goal) delete c.goal
  if (c.goal === undefined)
    c.goal = sight.find(
      (i) => wildCell(i) && i !== c.cell && (s.trails?.[i]?.strength ?? 0) > 3,
    )
  if (c.goal !== undefined) c.activity = '追踪'
  return false
}
function immediateThreat(s: Game, c: Individual) {
  const p = s.population!
  if (c.cell === s.player && standing(p, c.kind) < 0) return true
  return p.list.some(
    (o) =>
      o !== c &&
      o.cell === c.cell &&
      standing(p, c.kind, species[o.kind].faction) < 0,
  )
}
export function roam(s: Game) {
  const p = s.population
  if (!p) return
  const caught = new Set<number>()
  for (const c of p.list) {
    if (caught.has(c.id)) continue
    c.hunger = (c.hunger ?? 0) + 1
    if (immediateThreat(s, c)) {
      if (c.nap) {
        delete c.nap
        c.activity = '警戒'
      }
    } else if (resting(s, c)) continue
    c.fatigue = (c.fatigue ?? 0) + 1
    c.activity = '游荡'
    let ap = species[c.kind].moves
    while (ap > 0) {
      const sight = visible(c.cell, s.turn, 0, s.mapSeed)
      const human = species[c.kind].human
      const playerThreat = detects(s, c, 'player') && standing(p, c.kind) < 0
      const deer = c.kind === 8
      const target = p.list.find(
        (o) =>
          o !== c &&
          !caught.has(o.id) &&
          standing(p, c.kind, species[o.kind].faction) < 0 &&
          sight.includes(o.cell) &&
          (deer
            ? o.kind !== 8
            : o.kind === 8
              ? (c.hunger ?? 0) >= 6
              : species[o.kind].faction !== species[c.kind].faction),
      )
      // A visible fight or prey takes precedence over autonomous eating and
      // looting. Hidden/neutral occupants still use the ordinary survival branch.
      if (!playerThreat && !target) {
        if (forage(s, c)) break
        if (human && seek(s, c, sight)) break
      }
      if (playerThreat) {
        if (deer) c.activity = '躲避'
        else {
          c.activity = '追踪'
          if (c.cell === s.player) break
        }
        if (wildCell(s.player)) c.goal = s.player
      } else if (c.cell === c.goal) delete c.goal
      if (target) c.activity = deer ? '躲避' : '追踪'
      if (target && !deer && target.cell === c.cell) {
        if (target.kind === 8) {
          caught.add(target.id)
          c.hunger = 0
          c.activity = '觅食'
        } else {
          const retreat = step(s, target, c.cell, true)
          if (retreat !== undefined) {
            target.cell = retreat
            target.activity = '躲避'
          }
        }
        break
      }
      const id = step(s, c, c.goal ?? target?.cell, deer)
      if (id === undefined) break
      c.cell = id
      c.fatigue += terrainAt(id, s.mapSeed).cost
      ap = afterStep(id, s.turn, ap, 0, s.mapSeed)
    }
  }
  p.list = p.list.filter((c) => !caught.has(c.id))
}
