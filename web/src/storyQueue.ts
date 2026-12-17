import { campaign } from './content.json'
import { random } from './random'
import { terrainAt, regions, michiganHome, dist, indexAt } from './world'

// DataHandler.RandomizeEncounters distributes triggers without replacement.
// Keep placement independent from saves, dialogue rendering and queue order.
const placements = new Map<number, ReadonlyMap<number, number>>()
export function storySites(seed: number) {
  const previous = placements.get(seed)
  if (previous) return previous
  const cursor = { seed: (seed ^ 0x9634fe67) >>> 0 }
  const pool = regions.michigan.filter(
    (t) =>
      t.id !== michiganHome &&
      !(t.col > 50 && t.row > 180) &&
      [10, 12, 16].includes(terrainAt(t.id, seed).terrain),
  )
  const result = new Map<number, number>()
  for (const root of campaign.roots) {
    if (!pool.length) break
    const [cell] = pool.splice(Math.floor(random(cursor) * pool.length), 1)
    result.set(cell.id, root)
  }
  if (placements.size >= 2) placements.delete(placements.keys().next().value!)
  placements.set(seed, result)
  return result
}

type QueueState = {
  player: number
  mapSeed?: number
  seen: number[]
  story?: {
    pending?: number[]
    pendingCells?: number[]
    visited: number[]
  }
}
function fixedRoot(seed: number, cell: number, id: number) {
  const terrain = terrainAt(cell, seed).terrain
  return campaign.triggers.some(({ id: root, area, terrain: kinds }) => {
    if (root !== id) return false
    const [x, y, r] = area
    return (
      (kinds as number[]).includes(terrain) ||
      (area.length && dist(indexAt('michigan', x, y)!, cell) <= r)
    )
  })
}
function oneShot(seed: number, cell: number, id: number) {
  return (
    storySites(seed).get(cell) === id ||
    campaign.triggers.some((t) => t.id === id && t.unique)
  )
}
// Eligibility is deliberately captured at enqueue time. This check only proves
// the root and source cell, and rejects one-shot events that were already used.
export function pendingAllowed(s: QueueState, id: number, cell: number) {
  if (s.mapSeed === undefined || !s.seen.includes(cell)) return false
  const randomRoot = storySites(s.mapSeed).get(cell) === id
  if (!randomRoot && !fixedRoot(s.mapSeed, cell, id)) return false
  return !oneShot(s.mapSeed, cell, id) || !s.story!.visited.includes(id)
}
export function validPending(s: QueueState) {
  const q = s.story
  if (!q?.pending && !q?.pendingCells) return true
  if (!q?.pending?.length || q.pendingCells && q.pendingCells.length !== q.pending.length)
    return false
  const once = new Set<number>()
  for (let i = 0; i < q.pending.length; i++) {
    const id = q.pending[i]
    const cell = q.pendingCells?.[i] ?? s.player
    if (!pendingAllowed(s, id, cell)) return false
    if (!oneShot(s.mapSeed!, cell, id)) continue
    if (once.has(id)) return false
    once.add(id)
  }
  return true
}
