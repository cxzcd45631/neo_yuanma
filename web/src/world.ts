import { clock } from './clock'
import { terrains, items, movement } from './content.json'
export type Supply = keyof typeof items
export const names = {
  food: items.food.name,
  water: '饮用水',
  parts: '电台零件',
  kit: '急救箱',
}
export const width = 13,
  home = 84,
  start = 85,
  AP = movement.base + movement.barefoot,
  goal = 5
const layout = [
  '~~..^f...ff..',
  '~~w.f..r..f..',
  '~~.ff^f..w.fr',
  '~..r..f..ff..',
  '~w.f...r..^.f',
  '..ff.r..f.r..',
  '.^.rw.B..f.f.',
  'ff..f..r..w..',
  '.rf..r..ff..r',
  '...w..^..r.ff',
  'ff..r.f...w.~',
  '.f...w..f..~~',
  '...^rf..ff.~~',
]
const ids: Record<string, number> = {
  '~': 1,
  '.': 4,
  '^': 6,
  f: 5,
  w: 28,
  r: 12,
  B: 9,
}
const resources: Record<string, Supply> = {
  r: 'parts',
  f: 'food',
  w: 'water',
  B: 'food',
  '.': 'food',
  '^': 'kit',
}
export const tiles = layout
  .join('')
  .split('')
  .map((kind, id) => {
    const terrain = ids[kind]
    const col = id % width,
      row = Math.floor(id / width)
    // The original sheet uses flat hexes with a 20px stagger.
    return {
      id,
      kind,
      col,
      row,
      x: col * 80,
      y: row * 40 + (col % 2) * 20,
      terrain,
      ...terrains[String(terrain) as keyof typeof terrains],
      loot: resources[kind],
    }
  })
export const neighbors = tiles.map((a) =>
  tiles
    .filter(
      (b) =>
        a !== b &&
        ((a.x === b.x && Math.abs(a.y - b.y) === 40) ||
          (Math.abs(a.x - b.x) === 80 && Math.abs(a.y - b.y) === 20)),
    )
    .map((b) => b.id),
)
// MapUtils.GetHexRing, expressed in this map's staggered columns.
// Start north, clockwise. Retain off-map slots so obstruction rays line up.
const directions = [
  [1, 1],
  [0, 2],
  [-1, 1],
  [-1, -1],
  [0, -2],
  [1, -1],
]
function ring(origin: number, radius: number) {
  let { col, row } = tiles[origin]
  let y = 2 * row + (col % 2) - 2 * radius
  const ids: number[] = []
  for (const [dx, dy] of directions) {
    for (let i = 0; i < radius; i++) {
      const row = Math.floor(y / 2)
      const id = row * width + col
      ids.push(col >= 0 && col < width && tiles[id] ? id : -1)
      col += dx
      y += dy
    }
  }
  return ids
}
export const minLight = 0.5,
  vision = 2
export function dark(id: number, turn: number) {
  return tiles[id].light[clock(turn).period] < minLight
}
// MapUtils.GetVisibleHexes always checks the immediate ring, even at range 0.
// At each outer ring the last ray on each side splits into two.
export function visible(origin: number, turn: number) {
  const period = clock(turn).period,
    tile = tiles[origin]
  const range = Math.floor(tile.light[period] * vision + tile.visionBonus)
  const result = [origin]
  let rays = [true]
  for (let r = 1; r <= Math.max(1, range); r++) {
    const previous = rays
    rays = ring(origin, r).map((id, i) => {
      const side = Math.floor(i / r)
      const parent = side * (r - 1) + Math.min(i % r, r - 2)
      if (
        id < 0 ||
        (r > 1 && !previous[parent]) ||
        tiles[id].light[period] < minLight
      )
        return false
      result.push(id)
      return !tiles[id].blocksSight
    })
  }
  return result
}
export function reveal(visited: number[], origin: number, turn: number) {
  return [...new Set([...visited, ...visible(origin, turn)])]
}
export function turnBudget(origin: number, turn: number, modifier = 0) {
  // Creature.EndTurn gives zero moves below -50, otherwise at least one.
  const budget = AP + modifier + (dark(origin, turn) ? movement.dark : 0)
  return budget < -50 ? 0 : Math.max(1, budget)
}
export function canStep(origin: number, id: number, ap: number) {
  return ap > 0 && neighbors[origin].includes(id) && tiles[id].passable
}
// XML recipe times are in hundredths. Subtract integer units before
// converting back to the number stored in both new and legacy saves.
export function remainingAP(balance: number, cost: number) {
  return Math.max(0, Math.round(balance * 100) - Math.round(cost * 100)) / 100
}
export function afterStep(id: number, turn: number, budget: number) {
  // PlayState.MovePlayer calls AlignPlayerToHex (including UpdateVisibility)
  // before subtracting the cost. A positive balance permits a last expensive step.
  const cost = tiles[id].cost
  const available = dark(id, turn) ? Math.min(budget, 1 + cost) : budget
  return remainingAP(available, cost)
}
export function dist(a: number, b: number) {
  const dx = Math.abs(tiles[a].col - tiles[b].col),
    dy = Math.abs(tiles[a].y - tiles[b].y)
  return Math.max(dx, dx / 2 + dy / 40)
}
export function routes(origin: number, seen: number[]) {
  const allowed = new Set(seen)
  const cost = tiles.map(() => Infinity),
    prev = tiles.map(() => -1)
  const queue = new Set([origin])
  cost[origin] = 0
  while (queue.size) {
    const at = [...queue].reduce((a, b) => (cost[a] <= cost[b] ? a : b))
    queue.delete(at)
    for (const id of neighbors[at]) {
      const t = tiles[id],
        next = cost[at] + t.cost
      if (allowed.has(id) && t.passable && next < cost[id]) {
        cost[id] = next
        prev[id] = at
        queue.add(id)
      }
    }
  }
  function path(id: number) {
    const steps: number[] = []
    while (prev[id] >= 0) {
      steps.unshift(id)
      id = prev[id]
    }
    return steps
  }
  return { cost, path }
}
