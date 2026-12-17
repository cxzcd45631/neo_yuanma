import { expect, test } from 'vitest'
import { expedition, saveSchema, type Game } from './state'
import { act } from './game'
import { loaded, loadIssue, weaponModes } from './ammunition'
import { options } from './battle'
import { layout, receive, type ItemKey } from './inventory'

const load = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function start(item: ItemKey = '30.1', at = 20) {
  const s = expedition(110, 'michigan')
  s.population!.list.push({ id: 1, cell: s.player, kind: 2, born: 1 })
  s.population!.next = 2
  const engaged = act(s, { type: 'engage', id: 1 })
  engaged.team.player.hands = [{ at, item, count: 1 }]
  engaged.team.player.bag = { kit: 0, water: 0, food: 0, parts: 0 }
  engaged.team.player.layout = []
  return engaged
}
function give(s: Game, item: '10.10' | '10.0' | '10.11', count: number) {
  for (let i = 0; i < count; i++) expect(receive(s.team.player, item)).toBe(true)
}
function reload(s: Game, ammo: '10.10' | '10.0' | '10.11', slot = 20) {
  return act(s, { type: 'reload', slot, ammo, round: 1 })
}

test('a seven-round magazine tops up one at a time, rejects the eighth and fires only its contents', () => {
  let s = start()
  give(s, '10.10', 9)
  for (let i = 1; i <= 7; i++) {
    s = load(reload(s, '10.10'))
    expect(loaded(s.team.player.hands![0], '10.10')).toBe(i)
    expect(s.battle!.round).toBe(1)
  }
  expect(loadIssue(s.team.player, 20, '10.10')).toContain('弹匣已满')
  expect(reload(s, '10.10')).toBe(s)
  expect(layout(s.team.player)!.find((t) => t.item === '10.10')?.count).toBe(2)
  const shot = load(act(s, { type: 'combat', target: 1, round: 1, move: '20-41' }))
  expect(loaded(shot.team.player.hands![0], '10.10')).toBe(6)
  expect(layout(shot.team.player)!.find((t) => t.item === '10.10')?.count).toBe(2)
  expect(load(shot)).toEqual(shot)
})

test('unloading returns rounds to the pack and repeated or wrong-ammunition actions are atomic', () => {
  let s = start()
  give(s, '10.10', 3)
  give(s, '10.11', 1)
  expect(reload(s, '10.11')).toBe(s)
  expect(s.team.player.hands![0].pocket).toBeUndefined()
  for (let i = 0; i < 3; i++) s = load(reload(s, '10.10'))
  const empty = structuredClone(s)
  empty.team.player.hands![0].pocket = [{ item: '10.11', at: 0, count: 1 }]
  expect(saveSchema.safeParse(empty).success).toBe(false)
  const n = load(act(s, { type: 'unload', slot: 20, round: 1 }))
  expect(n.team.player.hands![0].pocket).toBeUndefined()
  expect(layout(n.team.player)!.find((t) => t.item === '10.10')?.count).toBe(3)
  expect(act(n, { type: 'unload', slot: 20, round: 1 })).toBe(n)
})

test('attack modes follow the actual hand slot and consume the matching rifle cartridge', () => {
  const left = start('30.1', 21)
  give(left, '10.10', 1)
  const armed = load(reload(left, '10.10', 21))
  expect(weaponModes(armed.team.player.hands![0])).toEqual([40, 41, 39])
  expect(options(armed).some((o) => o.key === '21-40')).toBe(true)
  expect(options(armed).some((o) => o.key === '21-41')).toBe(true)
  expect(options(armed).some((o) => o.key === '20-41')).toBe(false)
  const fired = load(act(armed, { type: 'combat', target: 1, round: 1, move: '21-41' }))
  expect(loaded(fired.team.player.hands![0])).toBe(0)

  let rifle = start('60.3')
  give(rifle, '10.0', 1)
  rifle = load(reload(rifle, '10.0'))
  expect(options(rifle).find((o) => o.key === '20-4')?.reason).toBeUndefined()
  const rifleShot = load(act(rifle, { type: 'combat', target: 1, round: 1, move: '20-4' }))
  expect(loaded(rifleShot.team.player.hands![0], '10.0')).toBe(0)
})
