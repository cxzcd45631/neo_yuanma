import { random } from './random'
import { clock } from './clock'
import { field, terrains, items, movement } from './content.json'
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
export type Region = 'demo' | 'cryo' | 'michigan'
function tile(
  id: number,
  kind: string,
  terrain: number,
  col: number,
  row: number,
  region: Region,
) {
  const offset = region === 'cryo' ? field.region : { left: 0, top: 0 }
  return {
    id,
    kind,
    region,
    col: col + offset.left,
    row: row + offset.top,
    x: region === 'michigan' ? col * 160 + (row % 2) * 80 : col * 80,
    y: region === 'michigan' ? row * 20 : row * 40 + (col % 2) * 20,
    terrain,
    ...terrains[String(terrain) as keyof typeof terrains],
    loot: resources[kind] ?? 'food',
  }
}
// Preserve all legacy ids and the public demo grid. The second grid uses
// disjoint ids so no operation can reinterpret a saved demo cell as Michigan.
export const tiles = layout.flatMap((line, row) =>
  Array.from(line, (kind, col) =>
    tile(row * width + col, kind, ids[kind], col, row, 'demo'),
  ),
)
const regionWidth = field.region.grid[0].length
const cryo = field.region.grid.flatMap((line, row) =>
  line.map((terrain, col) =>
    tile(tiles.length + row * regionWidth + col, '', terrain, col, row, 'cryo'),
  ),
)
// FlxHexmap.nMapIndex is row * 60 + column. Keep the first 250 ids
// reserved for the two legacy boards with their original geometry.
const full = field.michigan
export const michiganOffset = tiles.length + cryo.length
const michigan = full.base
  .split(',')
  .map((code, index) =>
    tile(
      michiganOffset + index,
      '',
      Number(code),
      index % full.width,
      Math.floor(index / full.width),
      'michigan',
    ),
  )
export const allTiles = [...tiles, ...cryo, ...michigan]
export const regions = { demo: tiles, cryo, michigan }
export const cryoHome = cryo.find(
  (t) => t.col === field.region.x && t.row === field.region.y,
)!.id
export const michiganHome =
  michiganOffset + field.region.y * full.width + field.region.x
export const gate = michiganOffset + 192 * full.width + 57
export function baseFor(id: number) {
  const region = allTiles[id].region
  return region === 'michigan'
    ? michiganHome
    : region === 'cryo'
      ? cryoHome
      : home
}
export function regionAt(id: number) {
  return regions[allTiles[id].region]
}
// Terrain is an immutable projection of a saved seed. Cache only the two
// most recent boards, never share a mutable "current world" between saves.
const boards = new Map<number, typeof michigan>()
export function terrainAt(id: number, seed?: number) {
  const base = allTiles[id]
  if (seed === undefined || base?.region !== 'michigan' || base.terrain !== 4)
    return base
  let board = boards.get(seed)
  if (!board) {
    const cursor = { seed }
    board = michigan.map((t) => {
      if (t.terrain !== 4) return t
      const terrain = full.pool[Math.floor(random(cursor) * full.pool.length)]
      return {
        ...t,
        terrain,
        ...terrains[String(terrain) as keyof typeof terrains],
      }
    })
    if (boards.size >= 2) boards.delete(boards.keys().next().value!)
    boards.set(seed, board)
  }
  return board[id - michiganOffset]
}
export function indexAt(region: Region, col: number, row: number) {
  if (!Number.isInteger(col) || !Number.isInteger(row)) return
  if (region === 'cryo') {
    col -= field.region.left
    row -= field.region.top
  }
  const cols =
    region === 'michigan' ? full.width : region === 'cryo' ? regionWidth : width
  if (col < 0 || col >= cols || row < 0) return
  return regions[region][row * cols + col]?.id
}
// All boards share the same doubled pixel lattice. Only the mapping to
// persisted row/column coordinates differs.
function lattice(region: Region, x: number, y: number) {
  return region === 'michigan'
    ? indexAt(region, Math.floor(x / 2), y)
    : indexAt(region, x, Math.floor(y / 2))
}
export function bounds(id: number) {
  const region = allTiles[id].region
  if (region === 'michigan')
    return { x: (2 * full.width - 1) * 80, y: (full.height - 1) * 20 }
  const n = region === 'demo' ? width : regionWidth
  return { x: (n - 1) * 80, y: (n - 1) * 40 + 20 }
}
export function viewport(
  id: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
  seed?: number,
) {
  const region = allTiles[id].region
  const offset = region === 'cryo' ? field.region : { left: 0, top: 0 }
  const out: typeof tiles = []
  const limit = bounds(id)
  for (
    let y = Math.max(0, Math.ceil(top / 20));
    y <= Math.min(bottom, limit.y) / 20;
    y++
  ) {
    let x = Math.max(0, Math.ceil(left / 80))
    if (x % 2 !== y % 2) x++
    for (; x <= Math.min(right, limit.x) / 80; x += 2) {
      const key = lattice(region, x + offset.left, y + 2 * offset.top)
      if (key !== undefined) out.push(terrainAt(key, seed))
    }
  }
  return out
}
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
  const t = allTiles[origin]
  let col = t.region === 'michigan' ? t.x / 80 : t.col
  let y =
    (t.region === 'michigan' ? t.row : 2 * t.row + (t.col % 2)) - 2 * radius
  const ids: number[] = []
  for (const [dx, dy] of directions) {
    for (let i = 0; i < radius; i++) {
      ids.push(lattice(t.region, col, y) ?? -1)
      col += dx
      y += dy
    }
  }
  return ids
}
export const neighbors = allTiles.map((t) =>
  ring(t.id, 1)
    .filter((i) => i >= 0)
    .sort((a, b) => a - b),
)
export const minLight = 0.5,
  vision = 2
export function dark(id: number, turn: number, light = 0, seed?: number) {
  return terrainAt(id, seed).light[clock(turn).period] + light < minLight
}
// MapUtils.GetVisibleHexes always checks the immediate ring, even at range 0.
// At each outer ring the last ray on each side splits into two.
export function visible(
  origin: number,
  turn: number,
  bonus = 0,
  seed?: number,
) {
  const period = clock(turn).period,
    tile = terrainAt(origin, seed)
  const range = Math.floor(
    tile.light[period] * (vision + bonus) + tile.visionBonus,
  )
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
        terrainAt(id, seed).light[period] < minLight
      )
        return false
      result.push(id)
      return !terrainAt(id, seed).blocksSight
    })
  }
  return result
}
export function reveal(
  visited: number[],
  origin: number,
  turn: number,
  bonus = 0,
  seed?: number,
) {
  return [...new Set([...visited, ...visible(origin, turn, bonus, seed)])]
}
export function turnBudget(
  origin: number,
  turn: number,
  modifier = 0,
  light = 0,
  seed?: number,
) {
  // Creature.EndTurn gives zero moves below -50, otherwise at least one.
  const budget =
    AP + modifier + (dark(origin, turn, light, seed) ? movement.dark : 0)
  return budget < -50 ? 0 : Math.max(1, budget)
}
export function canStep(origin: number, id: number, ap: number) {
  return ap > 0 && neighbors[origin].includes(id) && allTiles[id].passable
}
// XML recipe times are in hundredths. Subtract integer units before
// converting back to the number stored in both new and legacy saves.
export function remainingAP(balance: number, cost: number) {
  return Math.max(0, Math.round(balance * 100) - Math.round(cost * 100)) / 100
}
export function afterStep(
  id: number,
  turn: number,
  budget: number,
  light = 0,
  seed?: number,
  multiplier = 1,
) {
  // PlayState.MovePlayer calls AlignPlayerToHex (including UpdateVisibility)
  // before subtracting the cost. A positive balance permits a last expensive step.
  const cost = terrainAt(id, seed).cost
  const available = dark(id, turn, light, seed)
    ? Math.min(budget, 1 + cost)
    : budget
  return remainingAP(available, cost * multiplier)
}
export function dist(a: number, b: number) {
  if (allTiles[a].region !== allTiles[b].region) return Infinity
  const dx = Math.abs(allTiles[a].x - allTiles[b].x) / 80,
    dy = Math.abs(allTiles[a].y - allTiles[b].y)
  return Math.max(dx, dx / 2 + dy / 40)
}
// Integer terrain costs allow a stable bucket queue. Never inspect unknown
// terrain or allocate a cost vector proportional to the full world per plan.
export function routes(origin: number, seen: number[], seed?: number) {
  const allowed = new Set(seen)
  const cost: Record<number, number> = Object.create(null)
  const prev: Record<number, number> = Object.create(null)
  for (const id of allowed) cost[id] = Infinity
  cost[origin] = 0
  const queue: number[][] = [[origin]]
  for (let d = 0; d < queue.length; d++) {
    for (const at of queue[d] ?? []) {
      if (cost[at] !== d) continue
      for (const id of neighbors[at]) {
        if (!allowed.has(id)) continue
        const t = terrainAt(id, seed),
          next = d + t.cost
        if (t.passable && next < cost[id]) {
          cost[id] = next
          prev[id] = at
          ;(queue[next] ??= []).push(id)
        }
      }
    }
  }
  function path(id: number) {
    const steps: number[] = []
    while (prev[id] !== undefined) {
      steps.push(id)
      id = prev[id]
    }
    return steps.reverse()
  }
  return { cost, path }
}
