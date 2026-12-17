import { expect, test } from 'vitest'
import { preview } from './craft'
import { act } from './game'
import { layout, receive, receiveBottle } from './inventory'
import { updateMeters } from './metabolism'
import { companionTurn, plan } from './partner'
import { prepareWater } from './partnerWater'
import { put } from './scavenge'
import { actors, expedition, saveSchema, type Actor, type Game } from './state'
import { cryoHome, dist } from './world'

function camp(thirsty: Actor = 'ally') {
  const s = expedition(23)
  s.ally = s.player
  s.ground = []
  for (const a of actors) {
    s.team[a].bag = { kit: 0, parts: 0, food: 0, water: 0 }
    receive(s.team[a], '11.4')
  }
  s.team[thirsty].debt!.water = 24
  updateMeters(s.team[thirsty])
  s.survey!.cells[s.player].loose = { '98.2': 1 }
  s.camps!.cells[s.player].fire = { item: '97.0', life: 1 }
  put(s, s.player, '32.0')
  return s
}
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
const water = (s: Game) => s.survey!.cells[s.ally].loose['98.2']

test('repeated previews spend nothing and the companion uses her own AP and empty bottle', () => {
  const s = camp()
  s.ap = 0
  const before = structuredClone(s)
  const task = plan(s)
  expect(task.water?.recipient).toBe('ally')
  expect(task.line).toContain('0.2 AP')
  expect(prepareWater(s, task.water!, task.ap)?.remaining).toBeCloseTo(
    task.ap - 0.2,
  )
  for (let n = 0; n < 8; n++) expect(plan(s)).toEqual(task)
  expect(s).toEqual(before)
  const done = reload(companionTurn(s))
  expect(done.ap).toBe(0)
  expect(done.team.player).toEqual(s.team.player)
  expect(water(done)).toBeUndefined()
  expect(done.ground[0].durability).toBe(0.99999)
  expect(done.survey!.seed).toBe(s.survey!.seed)
  expect(done.camps).toEqual(s.camps)
  expect(done.weather).toEqual(s.weather)
  expect(layout(done.team.ally)![0].item).toBe('boiled')
  const end = reload(act(s, { type: 'end' }))
  expect(end.team.ally.debt!.water).toBe(21)
  expect(layout(end.team.ally)![0].item).toBe('11.4')
  expect(end.camps!.cells[s.ally].fire?.life).toBe(0.6)
  expect(s).toEqual(before)
})

test('boils for a thirsty neighbor, pours into their bottle and logs the gift once', () => {
  const s = camp('player')
  s.player++
  const end = reload(act(s, { type: 'end' }))
  expect(end.team.player.debt!.water).toBe(25)
  expect(layout(end.team.player)![0].item).toBe('boiled')
  expect(layout(end.team.ally)![0].item).toBe('11.4')
  expect(end.memories).toHaveLength(1)
  expect(end.memories[0].message).toContain('刚煮好')
  expect(water(end)).toBeUndefined()
  expect(plan(end).water).toBeUndefined()
})

test('the only serving is reserved for a thirsty companion when both need it', () => {
  const s = camp()
  s.team.player.debt!.water = 24
  const next = reload(act(s, { type: 'end' }))
  expect(next.team.ally.debt!.water).toBe(21)
  expect(next.team.player.debt!.water).toBe(25)
  expect(next.team.player.bag.water).toBe(0)
  expect(next.memories).toEqual([])
})

test('an old preview cannot reuse the final water or kettle after a competing player action', () => {
  const s = camp()
  const task = plan(s).water!
  const action = preview(s, 'boil').action
  const playerFirst = act(s, action)
  expect(prepareWater(playerFirst, task, task.action.ap)).toBeUndefined()
  const after = reload(act(playerFirst, { type: 'end' }))
  expect(after.ground.find((g) => g.item === '32.0')?.durability).toBe(0.99999)
  expect(water(after)).toBeUndefined()
  const allyFirst = companionTurn(s)
  expect(act(allyFirst, action)).toBe(allyFirst)
  const taken = act(s, { type: 'pickup', actor: 'player', item: '32.0' })
  expect(plan(taken).water).toBeUndefined()
  expect(prepareWater(taken, task, task.action.ap)).toBeUndefined()
  expect(water(companionTurn(taken))).toBe(1)
})

test('changing camps invalidates the selection but the new camp can still share this fire', () => {
  const s = expedition(19, 'cryo')
  const back = act(act(s, { type: 'move', id: cryoHome + 9 }), {
    type: 'move',
    id: cryoHome,
  })
  const lab = act(back, { type: 'visit', choice: 'lab' })
  lab.ally = cryoHome
  lab.team.ally.debt!.water = 24
  put(lab, cryoHome, '32.0')
  lab.camps!.cells[cryoHome].fire = { item: '97.1', life: 1 }
  const old = plan(lab).water!
  expect(old.camp).toBe(0)
  const selected = act(lab, {
    type: 'camp',
    op: 'select',
    actor: 'ally',
    cell: cryoHome,
    index: 1,
  })
  expect(prepareWater(selected, old, old.action.ap)).toBeUndefined()
  expect(plan(selected).water?.camp).toBe(1)
  const end = reload(act(selected, { type: 'end' }))
  expect(end.team.ally.debt!.water).toBe(21)
  expect(end.camps!.cells[cryoHome].fire).toBeUndefined()
})

test('orders, sleep, aid, the return trip and lack of AP take priority over cooking', () => {
  const s = camp()
  const task = plan(s).water!
  const changes: ((g: Game) => void)[] = [
    (g) => {
      g.mode = 'stay'
    },
    (g) => {
      g.mode = 'follow'
    },
    (g) => {
      g.mode = 'gather'
    },
    (g) => {
      g.support = true
    },
    (g) => {
      g.target = g.player
    },
    (g) => {
      g.team.ally.rest!.hours = 0
    },
    (g) => {
      g.team.ally.rest!.returning = true
    },
    (g) => {
      g.team.ally.debt!.moves = -100
    },
    (g) => {
      g.team.ally.health = 40
      receive(g.team.ally, 'kit')
    },
    (g) => {
      delete g.camps!.cells[g.ally].fire
    },
    (g) => {
      g.team.ally.debt!.water = 17
    },
  ]
  for (const change of changes) {
    const now = structuredClone(s)
    change(now)
    expect(plan(now).water).toBeUndefined()
    const next = companionTurn(now)
    expect(next.survey!.cells[s.ally].loose['98.2']).toBe(1)
    expect(next.ground).toEqual(now.ground)
  }
  const asleep = structuredClone(s)
  asleep.team.ally.rest!.hours = 0
  expect(prepareWater(asleep, task, task.action.ap)).toBeUndefined()
  expect(prepareWater(s, task, 0)).toBeUndefined()
})

test('no distant resources, private player inventory or inaccessible nested cookware', () => {
  const s = camp()
  s.ground[0].cell++
  receive(s.team.player, '32.0')
  expect(plan(s).water).toBeUndefined()
  s.team.ally.layout = [
    {
      item: '27.0',
      at: 0,
      count: 1,
      pocket: [{ item: '32.1', at: 0, count: 1 }],
    },
  ]
  receive(s.team.ally, '11.4')
  expect(plan(s).water).toBeUndefined()
  s.ground[0].cell = s.ally
  s.ground[0].durability = 0
  expect(plan(s).water).toBeUndefined()
  const far = camp('player')
  far.player = far.seen.find((id) => dist(id, far.ally) > 1)!
  expect(plan(far).water).toBeUndefined()
})

test('a blocked handoff or missing receiver rolls back cooking and tool damage', () => {
  const s = camp('player')
  s.team.player.layout = Array.from({ length: 100 }, (_, at) => ({
    item: '39.0',
    count: 1,
    at,
  }))
  const before = structuredClone(s)
  expect(plan(s).water).toBeUndefined()
  expect(s).toEqual(before)
  const noBottle = camp()
  delete noBottle.team.ally.layout
  expect(plan(noBottle).water).toBeUndefined()
  expect(noBottle.ground[0].durability).toBeUndefined()
})

test('a full bottle without a receiver is skipped for a rotated ground half bottle', () => {
  const s = camp()
  delete s.team.ally.layout
  receiveBottle(s.team.ally, 2)
  put(s, s.ally, 'bottle1', 1, undefined, undefined, 90)
  const task = plan(s).water!
  expect(prepareWater(s, task, task.action.ap)?.message).toContain(
    '原瓶已收进背包',
  )
  const next = reload(act(s, { type: 'end' }))
  expect(layout(next.team.ally)).toMatchObject([
    { item: 'water', count: 2 },
    { item: '11.4', angle: 90 },
  ])
  expect(next.team.ally.debt!.water).toBe(21)
  expect(water(next)).toBe(1)
  expect(
    next.ground.some((g) => g.item === 'bottle1' || g.item === 'boiled1'),
  ).toBe(false)
})

test('existing boiled water skips cooking and is drunk before untreated water', () => {
  const s = camp()
  receiveBottle(s.team.ally, 1)
  receiveBottle(s.team.ally, 1, undefined, 'boiled')
  expect(plan(s).water).toBeUndefined()
  const end = reload(act(s, { type: 'end' }))
  expect(layout(end.team.ally)!.filter((t) => t.item === 'water')).toHaveLength(
    1,
  )
  expect(layout(end.team.ally)!.some((t) => t.item === 'boiled')).toBe(false)
  expect(end.survey!.cells[s.ally].loose['98.2']).toBe(1)
})

test('autonomous boiling prefers unidentified water over a clean half bottle', () => {
  const s = camp()
  receiveBottle(s.team.ally, 1)
  const n = reload(companionTurn(s))
  expect(water(n)).toBeUndefined()
  expect(layout(n.team.ally)!.map((t) => t.item)).toEqual(['boiled', 'water'])
  expect(n.team.ally.bag.water).toBe(2)
})
