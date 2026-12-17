import { clock } from './clock'
import { type Individual, species, wildCell } from './population'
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
export function roam(s: Game) {
  const p = s.population
  if (!p) return
  for (const c of p.list) {
    c.hunger = (c.hunger ?? 0) + 1
    if (resting(s, c)) continue
    c.fatigue = (c.fatigue ?? 0) + 1
    c.activity = '游荡'
    let ap = species[c.kind].moves
    while (ap > 0) {
      if (forage(s, c)) break
      const sight = visible(c.cell, s.turn, 0, s.mapSeed)
      const deer = c.kind === 8
      const target = p.list.find(
        (o) =>
          o !== c &&
          sight.includes(o.cell) &&
          (deer ? o.kind !== 8 : o.kind === 8 && (c.hunger ?? 0) >= 6),
      )
      if (target) c.activity = deer ? '躲避' : '追踪'
      if (target && !deer && target.cell === c.cell) break
      const id = step(s, c, target?.cell, deer)
      if (id === undefined) break
      c.cell = id
      c.fatigue += terrainAt(id, s.mapSeed).cost
      ap = afterStep(id, s.turn, ap, 0, s.mapSeed)
    }
  }
}
