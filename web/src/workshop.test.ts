import { expect, test } from 'vitest'
import { preview, type Recipe } from './craft'
import { act } from './game'
import { layout, receive, receiveBottle } from './inventory'
import { carried } from './load'
import { put } from './scavenge'
import { expedition, saveSchema, type Game } from './state'
import { ageFood } from './freshness'
import { memberConditions } from './conditionState'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))

function field() {
  const s = expedition(110)
  s.mode = 'stay'
  s.ground = []
  s.team.player.bag = { kit: 0, water: 0, food: 0, parts: 0 }
  s.survey!.cells[s.player].loose = {}
  s.camps!.cells[s.player].fire = { item: '97.0', life: 1 }
  return s
}
function make(s: Game, recipe: Recipe) {
  const p = preview(s, recipe)
  expect(p.error).toBeUndefined()
  const next = act(s, p.action)
  expect(next).not.toBe(s)
  return saveSchema.parse(JSON.parse(JSON.stringify(next)))
}
test('a pot boils two servings in the same bottle with one XML tool use and no new shells', () => {
  const s = field()
  receiveBottle(s.team.player, 2, 90, 'dirty')
  receive(s.team.player, '32.0')
  const before = structuredClone(s)
  const p = preview(s, 'boil2')
  expect(s).toEqual(before)
  expect(p.action.picks[0]).toBe(p.action.picks[1])
  const next = make(s, 'boil2')
  expect(next.ap).toBe(s.ap - 0.4)
  expect(next.team.player.bag.water).toBe(2)
  expect(next.team.player.layout).toMatchObject([
    { item: 'boiled', count: 2, angle: 90 },
    { item: '32.0', durability: 0.99999 },
  ])
  expect(carried(next.team.player).weight).toBe(carried(s.team.player).weight)
  expect(next.learned).toEqual([56])
  expect(act(next, p.action)).toBe(next)
})
test('batch and repeated single servings agree on the water, AP and bottle owners, not the number of tool uses', () => {
  const s = field()
  receiveBottle(s.team.player, 1, 0, 'dirty')
  receiveBottle(s.team.player, 1, 90, 'dirty')
  put(s, s.player, 'dirty1', 1, undefined, undefined, 270)
  put(s, s.player, '32.0')
  const once = make(s, 'boil3')
  const repeat = make(make(make(s, 'boil'), 'boil'), 'boil')
  expect(once.ap).toBe(repeat.ap)
  expect(once.team).toEqual(repeat.team)
  expect(once.ground.find((t) => t.item === 'boiled1')).toEqual(
    repeat.ground.find((t) => t.item === 'boiled1'),
  )
  expect(once.ground.find((t) => t.item === '32.0')!.durability).toBe(0.99999)
  expect(repeat.ground.find((t) => t.item === '32.0')!.durability).toBe(0.99997)
  expect(repeat.learned).toEqual([4])
})
test('loose water and a full ground bottle roll back together on missing receiver, AP or pot', () => {
  const s = field()
  put(s, s.player, 'dirty2', 1, undefined, undefined, 90)
  s.survey!.cells[s.player].loose = { '98.2': 1 }
  put(s, s.player, '32.1')
  expect(preview(s, 'boil3').error).toBeTruthy()
  put(s, s.player, '32.0', 1, 0.00001)
  const missing = preview(s, 'boil3')
  expect(missing.error).toContain('空瓶')
  expect(act(s, missing.action)).toBe(s)
  receive(s.team.player, '11.4')
  const p = preview(s, 'boil3')
  const stale = structuredClone(s)
  stale.ground = stale.ground.filter((t) => t.item !== '32.0')
  expect(act(stale, p.action)).toBe(stale)
  s.ap = 0.59
  expect(act(s, preview(s, 'boil3').action)).toBe(s)
  s.ap = 0.6
  const next = make(s, 'boil3')
  expect(next.ap).toBe(0)
  expect(next.ground.map((t) => t.item)).toEqual(['32.1', 'boiled2'])
  expect(next.ground[1].angle).toBe(90)
  expect(next.survey!.cells[s.player].loose).toEqual({})
  expect(layout(next.team.player)).toContainEqual({
    at: 0,
    item: 'boiled',
    count: 1,
  })
})
test('boiling cloth keeps the shell in the original location and consumes only one water serving', () => {
  const s = field()
  put(s, s.player, '4.0', 2)
  put(s, s.player, '32.1')
  put(s, s.player, 'dirty2', 1, undefined, undefined, 90)
  const second = make(make(s, 'wash'), 'wash')
  expect(second.ground).toContainEqual({
    cell: s.player,
    item: '11.4',
    count: 1,
    angle: 90,
  })
  expect(second.ground).toContainEqual({
    cell: s.player,
    item: '4.2',
    count: 2,
  })
  const bag = field()
  receiveBottle(bag.team.player, 1, 0, 'boiled')
  put(bag, s.player, '4.0')
  put(bag, s.player, '32.1')
  expect(layout(make(bag, 'wash').team.player)![0].item).toBe('11.4')
})
for (const [recipe, raw, product, amount] of [
  ['smoke', '101.9', '101.20', 1],
  ['smokeSteak', '101.6', '101.15', 2],
  ['steak', '101.6', '101.13', 0],
] as const) {
  test(
    recipe +
      ' preserves freshness, checks the actor and wears only the selected tool',
    () => {
      const s = field()
      put(s, s.player, raw, 1, 0.375)
      put(s, s.player, '13.0', 1, 0.5)
      if (amount) {
        put(s, s.player, '87.0', amount)
        s.team.ally.skills = ['91.11']
        expect(preview(s, recipe).error).toBeTruthy()
        s.team.player.skills = ['91.11']
      }
      const next = make(s, recipe)
      expect(next.ground.find((t) => t.item === product)?.durability).toBe(
        0.375,
      )
      expect(next.ground.find((t) => t.item === '13.0')?.durability).toBe(0.3)
      expect(next.ground).toHaveLength(2)
    },
  )
}
test('substitute tinder, discovery, disassembly and a burning torch all survive reloads', () => {
  const s = field()
  put(s, s.player, '9.0')
  put(s, s.player, '13.0')
  const torch = make(s, 'torch')
  expect(torch.learned).toEqual([19])
  const back = make(torch, 'untorch')
  expect(back.ground.map((t) => t.item).sort()).toEqual(['13.0', '4.0'])
  expect(back.learned).toEqual([19])
  const lit = make(torch, 'light')
  expect(lit.ground[0].item).toBe('18.2')
  ageFood(lit)
  expect(lit.ground[0].durability).toBe(0.5)
  ageFood(lit)
  expect(lit.ground).toEqual([])
})
test('tent accepts a compact sleeping bag in place of a tarp and uses the XML component table', () => {
  const s = field()
  put(s, s.player, '14.1')
  put(s, s.player, '13.0', 2)
  put(s, s.player, '86.2', 2)
  const next = make(s, 'tent')
  expect(next.ground).toEqual([{ cell: s.player, item: '15.0', count: 1 }])
  const split = make(next, 'untent')
  expect(split.ground.map((t) => [t.item, t.count])).toEqual([
    ['17.0', 1],
    ['86.1', 6],
    ['13.0', 2],
  ])
  expect(make(s, 'sack').ground.some((t) => t.item === '5.6')).toBe(true)
})

test('recipe 93 uses one unlit smudge and an existing fire without consuming the fire', () => {
  const s = field()
  put(s, s.player, '18.4', 2)
  const before = structuredClone(s)
  const p = preview(s, 'smudge')
  expect(s).toEqual(before)
  expect(p.error).toBeUndefined()
  expect(p.fields[1].options.some((o) => o.key.startsWith('97.0:'))).toBe(true)
  const next = make(s, 'smudge')
  expect(next.ap).toBe(s.ap - 0.1)
  expect(next.learned).toEqual([93])
  expect(next.camps!.cells[s.player].fire).toEqual({ item: '97.0', life: 1 })
  expect(next.ground).toContainEqual({ cell: s.player, item: '18.4', count: 1 })
  expect(next.ground).toContainEqual({ cell: s.player, item: '18.5', count: 1 })
  expect(act(next, p.action)).toBe(next)
  const picked = act(next, { type: 'pickup', actor: 'player', item: '18.5' })
  expect(memberConditions(picked.team.player).has(546)).toBe(true)
  expect(reload(picked)).toEqual(picked)
})

test('recipe 93 rejects wrong or missing materials and rolls back stale confirmations', () => {
  const s = field()
  put(s, s.player, '18.0')
  const wrong = preview(s, 'smudge')
  expect(wrong.error).toBeTruthy()
  expect(act(s, wrong.action)).toBe(s)
  put(s, s.player, '18.4')
  const ready = preview(s, 'smudge')
  expect(ready.error).toBeUndefined()
  const moved = act(s, {
    type: 'drop',
    actor: 'player',
    item: '18.4',
    at: 0,
  })
  // The source was on the ground already, so a second drop cannot consume it.
  expect(moved).toBe(s)
  delete s.camps!.cells[s.player].fire
  expect(act(s, ready.action)).toBe(s)
  expect(s.ground.filter((t) => t.item === '18.4')).toHaveLength(1)
})

test('recipe 93 can exhaust the selected lighter without destroying the output', () => {
  const s = field()
  delete s.camps!.cells[s.player].fire
  put(s, s.player, '18.4')
  put(s, s.player, '39.0', 1, 0.01)
  const next = make(s, 'smudge')
  expect(next.ground.some((t) => t.item === '39.0')).toBe(false)
  expect(next.ground).toContainEqual({ cell: s.player, item: '18.5', count: 1 })
  expect(next.ap).toBe(s.ap - 0.1)
  expect(reload(next)).toEqual(next)
})
