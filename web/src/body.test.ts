import { expect, test } from 'vitest'
import {
  bodyParts,
  bodyStats,
  fractured,
  injury,
  woundLabels,
  type Wound,
} from './body'
import { accident, applyCare, healWounds, type CareAction } from './care'
import { campStats } from './camp'
import { preview } from './craft'
import { act } from './game'
import { advanceIllness, exposeTo, resistance } from './illness'
import { layout, receive, receiveBottle } from './inventory'
import { companionTurn, plan } from './partner'
import { put, resolveSite } from './scavenge'
import {
  actors,
  expedition,
  initial,
  saveSchema,
  status,
  type Game,
} from './state'
import { safeRange, expose } from './weather'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const end = { type: 'end' } as const
const care: CareAction = {
  type: 'care',
  from: 'ally',
  to: 'player',
  part: 102,
  item: '4.2',
}
function start() {
  const s = expedition(34)
  s.mode = 'stay'
  s.ground = []
  s.ally = s.player
  for (const a of actors)
    s.team[a].bag = { water: 0, kit: 0, food: 0, parts: 0 }
  return s
}
const wound = (id: number, props: Partial<Wound>) => ({
  ...injury(id),
  ...props,
})

test('both v2 forearms migrate once, preserving dressing, severity, blood and seed', () => {
  const s = start()
  for (const a of actors)
    Object.assign(s.team[a], {
      cut: { severity: 0.15, bleed: 0.08, dressed: a === 'ally' },
      blood: 0.9,
    })
  const n = reload(s)
  for (const a of actors) {
    expect(n.team[a]).not.toHaveProperty('cut')
    expect(n.team[a].wounds).toEqual([
      wound(102, { cut: 0.15, bleed: 0.08, dressed: a === 'ally' }),
    ])
    expect(n.team[a].blood).toBe(0.9)
  }
  expect(n.survey).toEqual(s.survey)
  expect(reload(n)).toEqual(n)
})
test('reject mixed formats, overlapping slots, invalid conditions and impossible dressings', () => {
  const s = start()
  for (const w of [
    injury(102),
    wound(102, { cut: 0.4, splinted: true }),
    wound(99, { cut: 0.1 }),
    wound(103, { cut: 0.1 }),
    wound(102, { blunt: 0.2, infection: 0.3 }),
    wound(104, { cut: 0.3, bleed: 2 }),
  ]) {
    s.team.player.wounds = [w]
    expect(saveSchema.safeParse(s).success).toBe(false)
  }
  const a = wound(102, { cut: 0.1 })
  s.team.player.wounds = [a, a]
  expect(saveSchema.safeParse(s).success).toBe(false)
  s.team.player.wounds = [a]
  Object.assign(s.team.player, {
    cut: { severity: 0.1, bleed: 0.1, dressed: false },
  })
  expect(saveSchema.safeParse(s).success).toBe(false)
  const old = initial()
  old.team.ally.wounds = [a]
  expect(saveSchema.safeParse(old).success).toBe(false)
})
test('17 slots permit 13 cut locations, and repeated injuries add without overwriting the opposite side', () => {
  expect(bodyParts).toHaveLength(17)
  expect(bodyParts.filter((p) => p.dress)).toHaveLength(13)
  const s = start()
  const m = s.team.player
  // Roof collapse causes two cuts and a blunt hit, in XML order.
  const rolls = [0, 0.6, 0.9, 0, 0.2, 0]
  accident(m, '屋顶坍塌', () => rolls.shift()!)
  expect(rolls).toHaveLength(0)
  expect(m.wounds).toMatchObject([
    { id: 100, cut: 0.1, blunt: 0.3, infection: 0.03 },
    { id: 111, cut: 0.1, blunt: 0 },
  ])
  m.wounds![0].dressed = true
  accident(m, '削掉一些碎玻璃', () => 0)
  expect(reload(s).team.player.wounds![0]).toMatchObject({
    cut: 0.2,
    bleed: 0.2,
    dressed: false,
  })
  expect(s.team.ally.wounds).toBeUndefined()
})
test('a fall in a forest affects only the searcher and does not generate loot', () => {
  const s = start()
  const site = s.survey!.nextId++
  s.survey!.cells[s.player].locations = [{ id: site, type: '103.6' }]
  const draws = [0, 0.45, 0, 0.9]
  expect(resolveSite(s, 'ally', site, 1, () => draws.shift()!)).toContain(
    '左上臂挫伤',
  )
  expect(reload(s).team.ally.wounds).toEqual([wound(100, { blunt: 0.1 })])
  expect(s.team.player.wounds).toBeUndefined()
  expect(s.ground).toEqual([])
})
test('two wounds deduct blood independently and the owner gets a single hourly recovery', () => {
  const s = start()
  s.team.player.wounds = [
    wound(102, { cut: 0.2, bleed: 0.2 }),
    wound(112, { cut: 0.3, bleed: 0.3 }),
  ]
  receive(s.team.ally, '4.2')
  const n = reload(act(s, care))
  expect(n.team.player.wounds!.map((w) => w.dressed)).toEqual([true, false])
  const m = act(n, end).team.player
  expect(m.blood).toBeCloseTo(0.85 + 0.00078125 * 1.5)
  expect(m.wounds![0].cut).toBeCloseTo(0.19)
  expect(m.wounds![1].cut).toBeCloseTo(0.285)
  expect(act(n, care)).toBe(n)
})
test('untreated fractures use RAND_MID, splinting restores ordinary healing and does not instantly remove impairment', () => {
  const s = start()
  s.team.player.wounds = [wound(110, { blunt: 0.8 })]
  receive(s.team.ally, '22.0')
  const a = { ...care, part: 110, item: '22.0' } as const
  const n = reload(act(s, a))
  expect(fractured(n.team.player.wounds![0])).toBe(true)
  expect(act(n, a)).toBe(n)
  expect(layout(n.team.ally)).toEqual([])
  healWounds(s.team.player, 0, () => 0)
  healWounds(n.team.player, 0, () => {
    throw Error('splinted fracture rolled')
  })
  expect(s.team.player.wounds![0].blunt).toBeCloseTo(0.82)
  expect(n.team.player.wounds![0].blunt).toBeCloseTo(0.76)
  expect(bodyStats(n.team.player).moves).toBe(-4)
  expect(reload(act(n, end)).ap).toBe(1)
  for (let i = 0; i < 6; i++) healWounds(n.team.player, 0, () => 0)
  expect(bodyStats(n.team.player).moves).toBe(0)
})
test('crafting a splint uses one branch and two bindings in one transaction', () => {
  const s = start()
  put(s, s.player, '13.0')
  receive(s.team.player, '4.0')
  expect(act(s, preview(s, 'splint').action)).toBe(s)
  receive(s.team.player, '86.1')
  const recipe = preview(s, 'splint')
  const made = reload(act(s, recipe.action))
  expect(made.ap).toBeCloseTo(s.ap - 0.15)
  expect(layout(made.team.player)).toEqual([])
  expect(made.ground).toEqual([{ cell: s.player, item: '22.0', count: 1 }])
  expect(act(made, recipe.action)).toBe(made)
})
test('washing uses only the selected safe water, keeps the shell and changes only the selected site', () => {
  const s = start()
  s.team.player.wounds = [
    wound(102, { cut: 0.2, infection: 0.6 }),
    wound(112, { cut: 0.4, infection: 0.3 }),
  ]
  receiveBottle(s.team.ally, 1, 90, 'dirty')
  expect(act(s, { ...care, item: 'water' })).toBe(s)
  receiveBottle(s.team.ally, 1, undefined, 'boiled')
  const n = reload(act(s, { ...care, item: 'boiled' }))
  expect(n.team.player.wounds!.map((w) => w.infection)).toEqual([0.3, 0.3])
  expect(n.team.ally.bag.water).toBe(0)
  expect(layout(n.team.ally)!.map((t) => t.item)).toEqual(['dirty', '11.4'])
  expect(n.team.player.illness).toBeUndefined()
  expect(n.team.ally.illness).toBeUndefined()
})
test('infection slows healing, reduces resistance and disappears when a cut closes', () => {
  const s = start()
  s.team.player.wounds = [
    wound(102, { cut: 0.5, infection: 0.5, dressed: true }),
  ]
  s.team.ally.wounds = [wound(102, { cut: 0.5, dressed: true })]
  const n = reload(act(s, end))
  expect(n.team.player.wounds![0].infection).toBeCloseTo(0.525)
  expect(n.team.player.wounds![0].cut).toBeGreaterThan(
    n.team.ally.wounds![0].cut,
  )
  expect(woundLabels(n.team.player.wounds![0])).toContain('伤口疼痛')
  expect(n.team.player.illness!.immune).toBeLessThan(0.8)
  const worse = reload(act(n, end))
  expect(resistance(worse.team.player.illness).name).toBe('抵抗力下降')
  const m = s.team.player
  m.wounds = [wound(102, { cut: 0.0101, blunt: 0.12, infection: 0.1 })]
  healWounds(m, 0, () => 0)
  expect(m.wounds![0]).toMatchObject({ infection: 0, cut: 0 })
})
test('immune changes affect temperature and rewarming; severe infection has a persistent end state', () => {
  const s = start()
  const healthy = campStats(s, 'player')
  const m = s.team.player
  m.illness = { immune: 0.52, effects: [] }
  const weak = campStats(s, 'player')
  expect(
    safeRange(96, false, false, weak).low -
      safeRange(96, false, false, healthy).low,
  ).toBe(5)
  const weather = { ...s.weather!, temp: 96, precip: null }
  expect(
    expose(93, weather, false, healthy) - expose(93, weather, false, weak),
  ).toBeCloseTo(1)
  m.wounds = [wound(102, { cut: 0.9, infection: 0.9 })]
  const dead = reload(act(s, end))
  expect(resistance(dead.team.player.illness).fatal).toBe(true)
  expect(status(dead)).toBe('lost')
  expect(act(dead, end)).toBe(dead)
})
test('loss of blood affects capacity, warmth and fractional food and water rates across saves', () => {
  const s = start()
  s.team.player.blood = 0.5
  const n = reload(act(s, end))
  expect(n.team.player.debt).toMatchObject({ food: 1.15, water: 1.15 })
  expect(campStats(n, 'player').min - campStats(n, 'ally').min).toBe(5)
  expect(reload(act(n, end)).team.player.debt!.water).toBe(2.3)
})
test('pain medicine resets four hours without stacking, then tapers for one', () => {
  let s = start()
  exposeTo(s.team.player, [607])
  receive(s.team.ally, '55.3')
  receive(s.team.ally, '55.3')
  const medication = { ...care, item: '55.3', part: 0 } as const
  expect(bodyStats(s.team.player).moves).toBe(-1)
  s = reload(act(s, medication))
  expect(bodyStats(s.team.player).pain).toBeCloseTo(0.05)
  s = reload(act(s, end))
  expect(s.team.player.illness?.effects.find((t) => t.id === 171)?.left).toBe(3)
  s = reload(act(s, medication))
  expect(s.team.player.illness?.effects.find((t) => t.id === 171)).toEqual({
    id: 171,
    left: 4,
    count: 1,
  })
  expect(layout(s.team.ally)!.some((t) => t.item === '55.3')).toBe(false)
  for (let i = 0; i < 4; i++) s = reload(act(s, end))
  expect(bodyStats(s.team.player).pain).toBeCloseTo(0.18)
  expect(act(s, medication)).toBe(s)
  expect(bodyStats(reload(act(s, end)).team.player).pain).toBeCloseTo(0.3)
})
test('pain shock forces rest and prevents manual waking until the pain subsides', () => {
  const s = start()
  exposeTo(s.team.player, [608])
  s.team.player.illness!.effects[0].left = 3
  const shocked = reload(act(s, end))
  expect(shocked.ap).toBe(0)
  expect(shocked.team.player.rest!.hours).not.toBeNull()
  const still = reload(act(shocked, { type: 'wake' }))
  expect(still.turn).toBe(3)
  expect(still.ap).toBe(0)
  const awake = reload(act(still, end))
  expect(awake.team.player.rest!.hours).toBeNull()
  expect(awake.ap).toBeGreaterThan(0)
})
test('a long recovery preserves both patients, their independent wounds and the RNG across reloads', () => {
  const original = start()
  put(original, original.player, '14.0')
  original.team.player.wounds = [
    wound(102, { cut: 0.035, dressed: true, infection: 0.02 }),
  ]
  original.team.ally.wounds = [wound(116, { blunt: 0.8 })]
  let continuous = original,
    resumed = reload(original)
  for (let i = 0; i < 28; i++) {
    continuous = act(continuous, end)
    resumed = reload(act(resumed, end))
  }
  expect(resumed.turn).toBe(29)
  expect(resumed).toEqual(continuous)
  expect(resumed.team.player.wounds).toBeUndefined()
  expect(resumed.team.ally.wounds).toHaveLength(1)
})
test('local care previews are pure, only one wound receives the last cloth, and transferred supplies cannot be reused', () => {
  const s = start()
  s.mode = 'auto'
  s.team.player.wounds = [wound(102, { cut: 0.3, bleed: 0.3 })]
  s.team.ally.wounds = [wound(112, { cut: 0.1, bleed: 0.1 })]
  receive(s.team.ally, '4.2')
  const before = structuredClone(s)
  expect(plan(s).care).toEqual(care)
  expect(plan(s).care).toEqual(care)
  expect(s).toEqual(before)
  const n = reload(companionTurn(s))
  expect(n.memories).toHaveLength(1)
  expect(n.team.player.wounds![0].dressed).toBe(true)
  expect(n.team.ally.wounds![0].dressed).toBe(false)
  expect(applyCare(n, { ...care, part: 112, to: 'ally' })).toBe(false)
  expect(n.ap).toBe(s.ap)
  const spent = act(s, { type: 'transfer', from: 'ally', item: '4.2' })
  expect(plan(spent).care).toBeUndefined()
  expect(layout(companionTurn(spent).team.player)![0].item).toBe('4.2')
})
test('stay, explicit orders, sleep and distance defer autonomous care; a support call can request it', () => {
  const s = start()
  s.team.player.wounds = [wound(102, { cut: 0.3, bleed: 0.3 })]
  receive(s.team.ally, '4.2')
  expect(plan(s).care).toBeUndefined()
  const support = act(s, { type: 'support' })
  expect(plan(support).care).toEqual(care)
  expect(reload(companionTurn(support)).team.player.wounds![0].dressed).toBe(
    true,
  )
  s.mode = 'auto'
  s.target = s.player
  expect(plan(s).care).toBeUndefined()
  s.target = null
  s.team.ally.rest!.hours = 0
  expect(plan(s).care).toBeUndefined()
  s.team.ally.rest!.hours = null
  s.ally = 50
  expect(plan(s).care).toBeUndefined()
})

test('lowering chest trauma removes only its own incubation risk, progression rolls once per stage', () => {
  const s = start(),
    m = s.team.player
  m.wounds = [wound(104, { blunt: 0.39 })]
  function chestHit() {
    const order = [...bodyParts].sort((a, b) => a.chance - b.chance)
    let left = order.findIndex((p) => p.id === 104)
    accident(m, '滑倒在岩石上', () => (left-- > 0 ? 0.99 : 0))
  }
  chestHit()
  expect(m.illness?.effects).toEqual([{ id: 198, left: 24, count: 1 }])
  advanceIllness(m, () => 0)
  chestHit()
  expect(m.illness?.effects).toEqual([{ id: 198, left: 23, count: 1 }])
  const n = reload(s).team.player
  for (let i = 0; i < 23; i++) advanceIllness(n, () => 0)
  expect(n.illness?.effects.map((e) => e.id)).toEqual([199, 202])
  for (let i = 0; i < 24; i++) advanceIllness(n, () => 0)
  expect(n.illness?.effects.map((e) => e.id)).toEqual([200, 203])
  expect(bodyStats(n).moves).toBe(-2) // pain and the active respiratory condition
  for (let i = 0; i < 12; i++) healWounds(m, 0, () => 0)
  expect(m.illness?.effects).toEqual([])
})
test('critical injuries keep the correct side, instant and next-hour fatal states stay distinct', () => {
  expect(woundLabels(wound(102, { blunt: 0.8 }))).toContain('左臂瘫痪')
  expect(woundLabels(wound(112, { blunt: 0.8 }))).toContain('右臂瘫痪')
  const s = start()
  s.team.player.wounds = [wound(104, { blunt: 0.91 })]
  expect(status(reload(s))).toBe('active')
  const dead = reload(act(s, end))
  expect(status(dead)).toBe('lost')
  const t = start()
  t.team.ally.wounds = [wound(101, { blunt: 0.95 })]
  expect(saveSchema.safeParse(t).success).toBe(false)
  t.team.ally.health = 0
  expect(status(reload(t))).toBe('lost')
})
