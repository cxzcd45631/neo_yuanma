import { expect, test } from 'vitest'
import { crafting, scavengingData } from './content.json'
import { act } from './game'
import { items } from './grid'
import { contentKey, put } from './scavenge'
import { receive } from './inventory'
import { abilities } from './skills'
import { expedition, saveSchema, type Game } from './state'
import { preview, recipes, type Recipe } from './craft'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const forward = Object.keys(crafting.genericPlans)
  .map(Number)
  .filter((id) => recipes['r' + id])
const backward = Object.keys(crafting.genericReverse)
  .map(Number)
  .filter((id) => recipes['u' + id])

function field() {
  const s = expedition(110)
  s.mode = 'stay'
  s.ground = []
  s.team.player.bag = { kit: 0, water: 0, food: 0, parts: 0 }
  s.team.player.skills = []
  s.survey!.cells[s.player].loose = {}
  delete s.camps!.cells[s.player].fire
  return s
}
function viable(ref: string) {
  return (
    Object.hasOwn(abilities, ref) ||
    ref === '97.0' ||
    ref === '97.1' ||
    ref.startsWith('98.') ||
    Object.hasOwn(scavengingData.resources, ref) ||
    ref === '26.4' ||
    Object.values(items).some((item) => item.definition === ref)
  )
}
function supply(s: Game, ref: string, count: number) {
  if (Object.hasOwn(abilities, ref)) {
    const skill = ref as keyof typeof abilities
    if (!s.team.player.skills!.includes(skill)) s.team.player.skills!.push(skill)
    return
  }
  if (ref === '97.0' || ref === '97.1') {
    s.camps!.cells[s.player].fire = { item: ref, life: 1 }
    return
  }
  if (
    ref.startsWith('98.') ||
    Object.hasOwn(scavengingData.resources, ref) ||
    ref === '26.4'
  ) {
    const loose = s.survey!.cells[s.player].loose
    loose[ref] = (loose[ref] ?? 0) + count
    return
  }
  const item = Object.keys(items).find(
    (key) => items[key as keyof typeof items].definition === ref,
  ) as keyof typeof items
  put(s, s.player, item, count)
}
function prepare(plan: (typeof crafting.genericPlans)[keyof typeof crafting.genericPlans]) {
  const s = field()
  for (const input of plan.inputs) {
    const ref = input.matches.find(viable)
    if (!ref) return { s, missing: input.name }
    supply(s, ref, input.count)
  }
  return { s, missing: undefined }
}
function confirm(s: Game, recipe: Recipe) {
  const seed = s.camps!.seed
  const p = preview(s, recipe)
  expect(p.error).toBeUndefined()
  expect(s.camps!.seed).toBe(seed)
  const next = act(s, p.action)
  expect(next).not.toBe(s)
  const checked = saveSchema.safeParse(next)
  expect(checked.success).toBe(true)
  expect(reload(next)).toEqual(next)
  if (recipes[recipe].plan.hours > 0) expect(act(next, p.action)).toBe(next)
  return next
}

test('the workshop exposes all 105 forward definitions and all 45 reverse definitions', () => {
  const ids = Object.values(recipes).map((entry) => entry.plan.id)
  expect(new Set(ids).size).toBe(105)
  expect(forward).toHaveLength(84)
  expect(backward).toHaveLength(42)
  expect(Object.keys(recipes)).toHaveLength(105 + 45)
  expect(recipes.r82.plan.inputs.some((input) => 'invalid' in input && input.invalid)).toBe(true)
  expect(recipes.r102.plan.inputs.some((input) => 'invalid' in input && input.invalid)).toBe(true)
})

test.each(forward)('forward recipe %i validates, transacts and reloads', (id) => {
  const plan = crafting.genericPlans[String(id) as keyof typeof crafting.genericPlans]
  const { s, missing } = prepare(plan)
  if (missing) {
    expect([82, 102]).toContain(id)
    expect(preview(s, 'r' + id).error).toBeTruthy()
    expect(act(s, preview(s, 'r' + id).action)).toBe(s)
    return
  }
  const next = confirm(s, 'r' + id)
  expect(next.learned).toContain(id)
})

function quantities(s: Game) {
  const counts: Record<string, number> = {}
  for (const pile of s.ground) {
    const ref = items[contentKey(pile.item)].definition
    counts[ref] = (counts[ref] ?? 0) + pile.count
  }
  for (const [ref, count] of Object.entries(s.survey!.cells[s.player].loose))
    counts[ref] = (counts[ref] ?? 0) + count
  return counts
}

test.each(backward)('reverse recipe %i returns its component table and reloads', (id) => {
  const forwardPlan = crafting.genericPlans[String(id) as keyof typeof crafting.genericPlans]
  const plan = crafting.genericReverse[String(id) as keyof typeof crafting.genericReverse]
  const s = field()
  supply(s, forwardPlan.output, 1)
  for (const input of plan.tools) {
    const ref = input.matches.find(viable)!
    supply(s, ref, input.count)
  }
  const before = quantities(s)
  const next = confirm(s, 'u' + id)
  const expected = { ...before }
  expected[forwardPlan.output]--
  for (const component of plan.parts)
    expected[component.ref] = (expected[component.ref] ?? 0) + component.count
  for (const [ref, count] of Object.entries(expected)) if (!count) delete expected[ref]
  expect(quantities(next)).toEqual(expected)
  expect(next.learned).toContain(id)
})

test('recipe 27 rolls independent alternative groups only on confirmation', () => {
  const plan = crafting.genericPlans[27]
  const { s, missing } = prepare(plan)
  expect(missing).toBeUndefined()
  const next = confirm(s, 'r27')
  const loose = next.survey!.cells[s.player].loose
  const groundWater = next.ground
    .filter((pile) => pile.item === 'boiled' || pile.item === 'dirty')
    .reduce((sum, pile) => sum + pile.count, 0)
  const total =
    Object.entries(loose)
      .filter(([ref]) => ref.startsWith('98.'))
      .reduce((sum, [, count]) => sum + count, 0) + groundWater
  expect(total).toBe(6)
  expect(next.camps!.seed).not.toBe(s.camps!.seed)
  expect(next.learned).toContain(27)
})

test('ground-only recipe objects cannot enter a pack or a forged save layout', () => {
  const key = Object.keys(scavengingData.groundItems)[0] as keyof typeof scavengingData.groundItems
  const s = field()
  put(s, s.player, key)
  expect(saveSchema.safeParse(s).success).toBe(true)
  expect(receive(s.team.player, key)).toBe(false)
  s.team.player.layout = [{ at: 0, item: key, count: 1 }]
  expect(saveSchema.safeParse(s).success).toBe(false)
})
