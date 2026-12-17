import { expect, test } from 'vitest'
import {
  expedition,
  saveSchema,
  status,
  refreshExploration,
  type Game,
} from './state'
import { act } from './game'
import { receive } from './inventory'
import { gate, indexAt, neighbors, allTiles } from './world'
import { beginStory, responses, storyTrigger, canVisitBank } from './story'
import type { Skill } from './skills'
function start(player: Skill[] = []) {
  const s = expedition(110, 'michigan', { player })
  beginStory(s)
  return saveSchema.parse(s)
}
function route(s: Game, ...ids: number[]) {
  for (const id of ids) {
    const option = responses(s).find((o) => o.edges.some((e) => e.dest === id))
    expect(option, 'from ' + s.story!.node + ' to ' + id).toBeDefined()
    const a = { type: 'choice', node: s.story!.node, key: option!.key } as const
    const next = act(s, a)
    expect(next).not.toBe(s)
    s = saveSchema.parse(JSON.parse(JSON.stringify(next)))
    expect(act(s, a)).toBe(s)
  }
  return s
}
test('cryo choices use only player skills and do not rerun effects on load', () => {
  const s = start()
  expect(responses(s)).toHaveLength(1)
  expect(act(s, { type: 'end' })).toBe(s)
  expect(act(s, { type: 'choice', node: 2, key: '91.2' })).toBe(s)
  expect(
    saveSchema.safeParse({ ...s, story: { ...s.story, node: 100000 } }).success,
  ).toBe(false)
  const escaped = route(s, 12, 2117, 2115, 1)
  expect(escaped.team.player.wounds).toHaveLength(1)
  expect(escaped.story!.node).toBe(0)
  const fight = route(
    start(['91.8', '91.3']),
    22,
    17,
    16,
    24,
    16,
    19,
    2116,
    2115,
    1,
  )
  expect(fight.population!.dead).toHaveLength(1)
  expect(fight.story!.flags[432]).toBe(1)
})
test('the account clue opens the bank once in Detroit', () => {
  const s = route(start(['91.0']), 3, 16, 24, 16, 19, 2116, 2115, 1)
  expect(act(s, { type: 'bank' })).toBe(s)
  s.player = gate
  s.returnVisit = 'away'
  refreshExploration(s)
  s.purse = { cents: 0, band: true, stores: {} }
  s.inside = true
  expect(canVisitBank(s)).toBe(true)
  const out = route(act(s, { type: 'bank' }), 1106, 1122, 1120, 1114, 1173, 1)
  expect(out.story!.flags[434]).toBe(1)
  out.inside = true
  expect(canVisitBank(out)).toBe(false)
})
function base() {
  const s = route(start(['91.2', '91.6']), 8, 16, 19, 2116, 2115, 1)
  s.player = indexAt('michigan', 25, 36)!
  s.returnVisit = 'away'
  refreshExploration(s)
  expect(storyTrigger(s)).toBe(true)
  const n = route(s, 1908, 1910, 1912)
  expect(responses(n).some((r) => r.key === '115')).toBe(false)
  expect(receive(n.team.player, '46.0')).toBe(true)
  const entry = route(n, 1914, 1926, 1929, 1937, 1940)
  return route(entry, entry.story!.flags[749] ? 1944 : 2186, 1936, 1945, 1946)
}
test('Grayling branches resume mid-query and the final page must be acknowledged once', () => {
  const terminal = route(
    base(),
    1949,
    1953,
    1965,
    1967,
    1971,
    1979,
    1982,
    2018,
    2023,
    2024,
    2025,
    2026,
    2027,
    2040,
    2028,
    2041,
    2040,
  )
  expect(terminal.story!.flags[762]).toBe(1)
  const locked = route(
    terminal,
    2031,
    2041,
    2040,
    2031,
    2041,
    2040,
    2031,
    2041,
    2040,
    2031,
    2041,
    2042,
  )
  expect(locked.story!.flags[761]).toBe(1)
  expect(responses(locked).map((o) => o.edges[0].dest)).toEqual([2050])
  const last = route(terminal, 2185, 2051, 2068, 2069, 2072, 2077, 2080, 2198)
  expect(status(last)).toBe('active')
  const end = route(last, 1)
  expect(status(end)).toBe('won')
  expect(act(end, { type: 'end' })).toBe(end)
})
test('Grayling inventory check opens original table 456 once and returns across saves', () => {
  const s = route(base(), 1949, 1953, 1965, 1967, 1971, 1979, 1982, 2018)
  expect(responses(s).some((r) => r.key === '90.66' && r.edges.some((e) => e.dest === 1916))).toBe(true)
  const checked = route(s, 1916)
  const marker = (g: Game) => g.survey!.cells[g.player].loose['90.70'] ?? 0
  expect(checked.story!.node).toBe(1916)
  expect(campaign.nodes['1916'].loot).toBe(456)
  expect(marker(checked)).toBe(marker(s) + 1)
  expect(checked.story!.visited.filter((id) => id === 1916)).toHaveLength(1)
  const again = route(route(checked, 2018), 1916)
  expect(again.ground).toEqual(checked.ground)
  expect(marker(again)).toBe(marker(checked))
  expect(again.story!.visited.filter((id) => id === 1916)).toHaveLength(1)
})
test('Grayling discovery honors the original unique trigger after reloading', () => {
  const s = route(start(['91.2', '91.6']), 8, 16, 19, 2116, 2115, 1)
  s.player = indexAt('michigan', 25, 36)!
  s.returnVisit = 'away'
  refreshExploration(s)
  expect(campaign.triggers.find((t) => t.id === 1907)?.unique).toBe(true)
  expect(storyTrigger(s)).toBe(true)
  expect(s.story!.node).toBe(1907)
  const revisit = saveSchema.parse(JSON.parse(JSON.stringify(s)))
  revisit.story!.node = 0
  expect(storyTrigger(revisit)).toBe(false)
  expect(revisit.story!.visited.filter((id) => id === 1907)).toHaveLength(1)
  expect(storyTrigger(revisit)).toBe(false)
})
test('Grayling return consumes and replenishes one 26.14 without repeating first-visit rewards', () => {
  let s = route(start(['91.2', '91.6']), 8, 16, 19, 2116, 2115, 1)
  s.player = indexAt('michigan', 25, 36)!
  s.returnVisit = 'away'
  refreshExploration(s)
  expect(storyTrigger(s)).toBe(true)
  s = route(s, 1908, 1911, 1)
  const cell = s.player
  expect(s.survey!.cells[cell].loose['26.14']).toBe(1)
  expect(s.story!.visited.filter((id) => id === 1907 || id === 1911)).toHaveLength(2)
  expect(storyTrigger(s)).toBe(false)

  const away = structuredClone(s)
  away.player++
  expect(act(away, { type: 'storyItem', ref: '26.14', cell })).toBe(away)
  const locked = structuredClone(s)
  locked.story!.flags[812] = 1
  expect(act(locked, { type: 'storyItem', ref: '26.14', cell })).toBe(locked)

  const neighbor = neighbors[cell].find(
    (id) => s.seen.includes(id) && allTiles[id]?.passable,
  )
  expect(neighbor).toBeDefined()
  const moved = act(s, { type: 'move', id: neighbor! })
  expect(moved.player).toBe(neighbor)
  expect(moved.story!.node).toBe(0)
  const back = act(saveSchema.parse(moved), { type: 'move', id: cell })
  expect(back.player).toBe(cell)
  expect(back.story!.node).toBe(0)
  s = saveSchema.parse(back)
  const use = { type: 'storyItem', ref: '26.14', cell } as const
  const returned = act(s, use)
  expect(returned.story!.node).toBe(2094)
  expect(returned.survey!.cells[cell].loose['26.14']).toBeUndefined()
  expect(act(returned, use)).toBe(returned)
  s = route(returned, 1911, 1)
  expect(s.survey!.cells[cell].loose['26.14']).toBe(1)
  expect(s.story!.visited.filter((id) => id === 1911)).toHaveLength(1)

  const second = act(s, use)
  expect(second.story!.node).toBe(2094)
  expect(second.survey!.cells[cell].loose['26.14']).toBeUndefined()
  s = route(second, 1911, 1)
  expect(s.survey!.cells[cell].loose['26.14']).toBe(1)
  expect(s.story!.visited.filter((id) => id === 1907)).toHaveLength(1)
  expect(s.story!.visited.filter((id) => id === 1911)).toHaveLength(1)
})
test('defense system death locks the world', () => {
  const s = route(base(), 1948)
  expect(status(s)).toBe('lost')
  expect(s.story!.flags[744]).toBe(1)
})

import { storySites, alignment } from './storyEvents'
import { terrainAt } from './world'
import { campaign } from './content.json'
function atEvent(s: Game, root: number) {
  const map = storySites(s.mapSeed!)
  s.player = [...map].find(([, id]) => id === root)![0]
  s.returnVisit = 'away'
  refreshExploration(s)
  return storyTrigger(s)
}
test('90 triggers are assigned distinct terrain sites and honor earlier encounters and alignment', () => {
  const s = route(start(), 12, 2117, 2115, 1)
  const map = storySites(s.mapSeed!)
  expect(map.size).toBe(90)
  expect(storySites(111)).not.toEqual(map)
  for (const cell of map.keys())
    expect([10, 12, 16]).toContain(terrainAt(cell, s.mapSeed).terrain)
  expect(atEvent(s, 256)).toBe(false)
  expect(atEvent(s, 250)).toBe(true)
  expect(responses(s)).toHaveLength(4)
  const n = route(s, 252, 1)
  expect(n.story!.morality).toBe(1)
  expect(storyTrigger(n)).toBe(false)
  expect(atEvent(n, 256)).toBe(true)
  expect([3, 2, -3, -4].map(alignment)).toEqual([223, 222, 222, 224])
  const a = route(n, 257, 1)
  expect(route(saveSchema.parse(n), 257, 1)).toEqual(a)
})
test('simultaneous fixed and random encounters retain their LIFO queue across saves', () => {
  const s = route(
    start(['91.0', '91.4', '91.5', '91.11', '91.12']),
    3, 16, 19, 2116, 2115, 1,
  )
  s.player = 9089
  s.returnVisit = 'away'
  refreshExploration(s)
  expect(storySites(s.mapSeed!).get(9089)).toBe(295)
  // Node 295 requires the earlier Blue Frog clue. Inject only that original flag;
  // the normal no-flag journey continues to prove encounter 134 alone.
  s.story!.flags[235] = 1
  expect(storyTrigger(s)).toBe(true)
  expect(s.story!.node).toBe(295)
  expect(s.story!.pending).toEqual([134])
  expect(s.story!.pendingCells).toEqual([9089])
  const legacy = JSON.parse(JSON.stringify(s))
  delete legacy.story.pendingCells
  const restored = saveSchema.parse(legacy)
  expect(saveSchema.safeParse({ ...s, story: { ...s.story, pending: [100000] } }).success).toBe(false)
  expect(saveSchema.safeParse({ ...s, story: { ...s.story, pending: [134, 134], pendingCells: [9089, 9089] } }).success).toBe(false)
  const queued = route(restored, 300, 1)
  expect(queued.story!.node).toBe(134)
  expect(queued.story!.pending).toBeUndefined()
  expect(queued.story!.pendingCells).toBeUndefined()
  expect(queued.story!.visited).toEqual(expect.arrayContaining([295, 300, 134]))
  const closed = route(queued, 1)
  expect(closed.story!.node).toBe(0)
  expect(storyTrigger(closed)).toBe(false)
})
test('the second colocated root and sleep recovery retain source cells and LIFO order', () => {
  const s = route(start(), 12, 2117, 2115, 1)
  s.player = 11526
  s.returnVisit = 'away'
  refreshExploration(s)
  expect(storySites(s.mapSeed!).has(11526)).toBe(false)
  expect(storyTrigger(s)).toBe(true)
  expect(s.story!.node).toBe(2251)
  expect(s.story!.pending).toEqual([70])
  expect(s.story!.pendingCells).toEqual([11526])
  const restored = saveSchema.parse(JSON.parse(JSON.stringify(s)))
  const city = route(restored, 2252, 1)
  expect(city.story!.node).toBe(70)
  expect(city.story!.pending).toBeUndefined()
  expect(city.story!.pendingCells).toBeUndefined()
  const closed = route(city, 2250, 1)
  expect(closed.story!.node).toBe(0)
  expect(storyTrigger(closed)).toBe(false)

  const sleeping = route(start(['91.0', '91.4', '91.5', '91.11', '91.12']), 3, 16, 19, 2116, 2115, 1)
  sleeping.player = 9089
  sleeping.returnVisit = 'away'
  refreshExploration(sleeping)
  sleeping.story!.flags[235] = 1
  expect(storyTrigger(sleeping)).toBe(true)
  sleeping.story!.node = 0
  sleeping.ap = 0
  sleeping.team.player.rest!.hours = 1
  expect(saveSchema.parse(JSON.parse(JSON.stringify(sleeping)))).toEqual(sleeping)
  expect(storyTrigger(sleeping)).toBe(false)
  expect(sleeping.story!.pending).toEqual([134])
  sleeping.team.player.rest!.hours = null
  sleeping.ap = 5
  expect(storyTrigger(sleeping)).toBe(true)
  expect(sleeping.story!.node).toBe(134)
  expect(sleeping.story!.pending).toBeUndefined()
})

test('pending queues reject ending pages, duplicate one-shots and roots from another cell', () => {
  const s = route(start(), 12, 2117, 2115, 1)
  s.story!.pending = [2198]
  s.story!.pendingCells = [s.player]
  expect(saveSchema.safeParse(s).success).toBe(false)
  const moved = act(s, { type: 'move', id: 10170 })
  expect(moved.story!.node).not.toBe(2198)
  expect(moved.story!.ending).toBeUndefined()
  expect(status(moved)).not.toBe('won')

  const queued = route(start(['91.0', '91.4', '91.5', '91.11', '91.12']), 3, 16, 19, 2116, 2115, 1)
  queued.player = 9089
  queued.returnVisit = 'away'
  refreshExploration(queued)
  queued.story!.pending = [295]
  queued.story!.pendingCells = [11526]
  expect(saveSchema.safeParse(queued).success).toBe(false)
  queued.story!.pending = [134, 134]
  queued.story!.pendingCells = [9089, 9089]
  expect(saveSchema.safeParse(queued).success).toBe(false)

  const plain = route(start(), 12, 2117, 2115, 1)
  plain.player = 9089
  plain.returnVisit = 'away'
  refreshExploration(plain)
  expect(storyTrigger(plain)).toBe(true)
  expect(plain.story!.node).toBe(134)
  expect(plain.story!.pending).toBeUndefined()
  expect(plain.story!.pendingCells).toBeUndefined()
})

test('a treasure outcome, cash and fatal result each survive reloading without double settlement', () => {
  const s = route(start(), 12, 2117, 2115, 1)
  expect(atEvent(s, 311)).toBe(true)
  const loot = route(s, 313)
  expect(
    loot.ground
      .filter((g) => g.cell === s.player && g.item === '101.3')
      .reduce((n, g) => n + g.count, 0),
  ).toBeGreaterThanOrEqual(4)
  const n = route(loot, 1)
  expect(n.ground).toEqual(loot.ground)
  expect(storyTrigger(n)).toBe(false)
  n.story!.morality = 3
  expect(atEvent(n, 461)).toBe(true)
  n.story!.seed = 0
  const paid = route(n, 462, 1)
  expect(paid.purse!.cents).toBe(10000)
  expect(storyTrigger(paid)).toBe(false)
  const death = route(start(), 12, 2117, 2115, 1)
  death.story!.flags[248] = 1
  expect(atEvent(death, 402)).toBe(true)
  const lost = route(death, 403)
  expect(status(lost)).toBe('lost')
  expect(lost.story!.fatalScene).toBe(403)
})
test('every response has a destination and every imported page offers a way forward', () => {
  for (const scene of Object.values(campaign.nodes)) {
    expect(scene.edges.length).toBeGreaterThan(0)
    for (const edge of scene.edges)
      expect(edge.dest === 1 || Object.hasOwn(campaign.nodes, edge.dest)).toBe(
        true,
      )
  }
})
test('event item loss clears only the player, fatigue waits for the last page', () => {
  const s = route(start(), 12, 2117, 2115, 1)
  s.story!.flags[243] = 1
  expect(atEvent(s, 364)).toBe(true)
  const stripped = route(s, 368, 1)
  expect(stripped.team.player.bag).toEqual({
    food: 0,
    water: 0,
    parts: 0,
    kit: 0,
  })
  expect(stripped.team.ally).toEqual(s.team.ally)
  expect(atEvent(stripped, 268)).toBe(true)
  stripped.team.player.rest!.debt = 280
  const tired = route(stripped, 269)
  expect(tired.team.player.rest!.hours).toBeNull()
  const blackedOut = route(tired, 1)
  expect(blackedOut.ap).toBe(0)
  expect(blackedOut.team.player.rest!.hours).toBe(0)
})
