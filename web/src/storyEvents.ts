import { campaign, nutrition, sleepRules } from './content.json'
import { random } from './random'
import { exposeTo } from './illness'
import { exert } from './rest'
import { items, layout, takeOne, removeBottle, itemName } from './inventory'
import { isWater, isVehicle, type Stack } from './grid'
import { updateMeters } from './metabolism'
import { terrainAt, regions, michiganHome } from './world'
import { record, type Game } from './state'
import { effects } from './storyData'

// DataHandler.RandomizeEncounters distributes triggers without replacement.
// Use a separate map-derived cursor so revisiting a cell or loading mid-choice
// cannot relocate an event or change the next weighted outcome.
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
export function alignment(score: number) {
  return score >= 3 ? 223 : score >= -3 ? 222 : 224
}
function forfeit(s: Game, slot: number, prop: number) {
  const m = s.team.player
  if (slot) {
    if (slot === -1 || slot === 207) delete m.vehicle
    if (slot === -1 || slot === 22) {
      m.layout = []
      m.bag = { food: 0, parts: 0, water: 0, kit: 0 }
    }
    m.worn = m.worn?.filter((w) => slot !== -1 && w.slot !== slot)
    m.hands = m.hands?.filter((t) => slot !== -1 && t.at !== slot)
    if (!m.hands?.length) delete m.hands
    if (slot === -1 && s.purse) {
      s.purse.cents = 0
      delete s.purse.band
    }
    return
  }
  const picks: { name: string; drop: () => void }[] = []
  for (const t of layout(m) ?? []) {
    if (
      !items[t.item].properties.includes(prop) &&
      !(prop === 29 && isWater(t.item))
    )
      continue
    picks.push({
      name: itemName(t.item),
      drop: () =>
        isWater(t.item) ? removeBottle(m, t.at) : takeOne(m, t.item, t.at),
    })
  }
  for (const t of m.hands ?? []) {
    if (items[t.item].properties.includes(prop))
      picks.push({ name: itemName(t.item), drop: () => forfeit(s, t.at, 0) })
  }
  for (const t of m.worn ?? []) {
    if (prop === 84 && [2, 3].includes(t.slot))
      picks.push({ name: itemName(t.item), drop: () => forfeit(s, t.slot, 0) })
  }
  if (!picks.length) return
  const pick = picks[Math.floor(random(s.story!) * picks.length)]
  pick.drop()
  record(s, '遗失了' + pick.name + '。')
}
export function eventEffect(s: Game, id: number) {
  const q = s.story!,
    m = s.team.player,
    e = effects[id]
  // Player.Confiscate(117,0,1) searches the current ground slot as well
  // as the carried slots. Keep the actual nested cargo in the locker.
  if (id === 811) {
    const held: Stack[] = []
    if (m.vehicle) {
      held.push(m.vehicle)
      delete m.vehicle
    }
    s.ground = s.ground.filter((g) => {
      if (g.cell !== s.player || !isVehicle(g.item)) return true
      const { cell, ...pile } = g
      held.push({ ...pile, item: g.item, at: 207 })
      return false
    })
    if (held.length) {
      q.locker = held
      record(s, '营地没收了栅栏旁的载具和车内物品。')
    }
  }
  q.morality += e.morality
  if (e.cash) {
    const purse = (s.purse ??= { stores: {}, cents: 0 })
    purse.cents += Math.round(e.cash * 100)
    record(s, e.name)
  }
  if (e.loss || e.clear) forfeit(s, e.clear, e.loss)
  if (e.food || e.water) {
    m.debt!.food += e.food
    m.debt!.water += e.water
    updateMeters(m)
  }
  if (Object.hasOwn(nutrition.illness, id)) exposeTo(m, [id])
  // Resolve blackout when leaving the dialogue, so the player can still
  // read the result and the two modal states never overlap.
  if (e.sleep) q.fatigue = e.sleep
}
export function settleEvent(s: Game) {
  const q = s.story!,
    rest = s.team.player.rest!
  if (!q.fatigue) return
  exert(rest, Math.min(q.fatigue, sleepRules.blackout - rest.debt))
  delete q.fatigue
  if (rest.hours !== null) s.ap = 0
}
