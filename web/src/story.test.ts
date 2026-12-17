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
import { gate, indexAt } from './world'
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
  const last = route(terminal, 2185, 2051, 2068, 2069, 2072, 2077, 2080, 2198)
  expect(status(last)).toBe('active')
  const end = route(last, 1)
  expect(status(end)).toBe('won')
  expect(act(end, { type: 'end' })).toBe(end)
})
test('defense system death locks the world', () => {
  const s = route(base(), 1948)
  expect(status(s)).toBe('lost')
  expect(s.story!.flags[744]).toBe(1)
})
