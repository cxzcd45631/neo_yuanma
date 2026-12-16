import { expect, test } from 'vitest'
import { act } from './game'
import { companionTurn, plan } from './partner'
import { initial, saveSchema, parts, status } from './state'
import { settle } from './survival'
import { home, reveal } from './world'

test('v1 migration conserves all supplies and preserves orders, health and exploration', () => {
  const { team, memories, ...rest } = initial()
  const legacy = {
    ...rest,
    version: 1,
    turn: 7,
    target: 70,
    health: 42,
    bag: { water: 5, food: 3, parts: 4 },
  }
  const s = saveSchema.parse(legacy)
  expect(s).toMatchObject({
    version: 2,
    turn: 7,
    seen: legacy.seen,
    target: 70,
    log: legacy.log,
  })
  expect(s.team.player).toMatchObject({
    health: 42,
    bag: { water: 3, food: 2, parts: 4, kit: 0 },
  })
  expect(s.team.ally).toMatchObject({
    health: 42,
    bag: { water: 2, food: 1, parts: 0, kit: 0 },
  })
  expect(saveSchema.parse(s)).toEqual(s)
  expect(
    saveSchema.safeParse({
      ...s,
      team: { ...s.team, ally: { ...s.team.ally, water: 101 } },
    }).success,
  ).toBe(false)
})
test('a handoff is reversible, local and does not increase mission progress', () => {
  const s = initial()
  s.team.player.bag.parts = 3
  const pass = act(s, { type: 'transfer', from: 'player', item: 'parts' })
  expect(pass.team.ally.bag.parts).toBe(1)
  expect(parts(pass)).toBe(3)
  expect(
    act(pass, { type: 'transfer', from: 'ally', item: 'parts' }).team,
  ).toEqual(s.team)
  const away = act(pass, { type: 'move', id: 70 })
  expect(act(away, { type: 'transfer', from: 'ally', item: 'parts' })).toBe(
    away,
  )
  expect(s.team.player.bag.parts).toBe(3)
})
test('remote actors consume only their own supplies and only the hungry lose health', () => {
  const s = initial()
  s.player = 70
  s.team.player.food = 20
  s.team.player.bag.food = 0
  settle(s)
  expect(s.team.player.health).toBe(80)
  expect(s.team.ally.health).toBe(100)
  expect(s.team.ally.bag.food).toBe(1)
  expect(s.memories).toHaveLength(0)
})
test('automatic sharing reserves the donor portion regardless of settlement order', () => {
  for (const donor of ['player', 'ally'] as const)
    for (const portions of [1, 2]) {
      const recipient = donor === 'player' ? 'ally' : 'player'
      const s = initial()
      s.team.player.water = s.team.ally.water = 30
      s.team[donor].bag.water = portions
      s.team[recipient].bag.water = 0
      settle(s)
      expect(s.team[donor].water).toBe(90)
      expect(s.team[donor].bag.water).toBe(0)
      expect(s.team[recipient].health).toBe(portions === 2 ? 100 : 80)
      expect(s.memories.length).toBe(portions - 1)
    }
})
test('companion chooses a relief trip instead of scavenging and remembers it', () => {
  const s = initial()
  s.player = 70
  s.team.player.water = 20
  s.team.player.bag.water = 0
  expect(plan(s).id).toBe(s.player)
  const next = act(s, { type: 'end' })
  expect(next.team.player.water).toBe(90)
  expect(next.team.ally.bag.water).toBe(0)
  expect(saveSchema.parse(next).memories[0].message).toContain('小尾把备用')
})
test('aid requires one action and a kit and respects distance, max health and end state', () => {
  const s = initial()
  const aid = { type: 'aid', to: 'ally' } as const
  expect(act(s, aid)).toBe(s)
  s.team.ally.health = 81
  s.player = 70
  expect(act(s, aid)).toBe(s)
  s.player = home
  s.ap = 0
  expect(act(s, aid)).toBe(s)
  s.ap = 1
  const next = act(s, aid)
  expect(next.ap).toBe(0)
  expect(next.team.ally.health).toBe(100)
  expect(next.team.player.bag.kit).toBe(0)
  s.team.ally.health = 0
  expect(status(s)).toBe('lost')
  expect(act(s, aid)).toBe(s)
})
test('a companion can rescue the player but must respect orders and the movement budget', () => {
  const s = initial()
  s.team.player.health = 40
  expect(plan(s).aid).toBe('player')
  expect(companionTurn(s).team.player.health).toBe(75)
  expect(companionTurn({ ...s, mode: 'stay' }).team.player.health).toBe(40)
  expect(plan({ ...s, target: 70 }).id).toBe(70)
  s.player = 33
  s.seen = reveal(s.seen, 33, 4)
  expect(companionTurn(s).team.player.health).toBe(75)
  s.player = 20
  s.seen = reveal(s.seen, 20, 4)
  const first = companionTurn(s)
  expect(first.team.player.health).toBe(40)
  expect(first.team.ally.bag.kit).toBe(1)
  expect(companionTurn(first).team.player.health).toBe(75)
})
test('radio assistance follows a moving player, then resumes the previous task', () => {
  const s = initial()
  s.player = 70
  s.team.player.health = 80
  s.team.player.bag.food = 0
  const ordered = act(s, { type: 'assign', id: 98 })
  const call = act(ordered, { type: 'support' })
  const moved = act(call, { type: 'move', id: home })
  expect(plan(moved).id).toBe(home)
  const next = act(saveSchema.parse(moved), { type: 'end' })
  expect(next.team.player.health).toBe(100)
  expect(next.team.player.bag.food).toBe(1)
  expect(next.team.ally.bag.food).toBe(0)
  expect(next.team.ally.bag.kit).toBe(0)
  expect(next.memories).toHaveLength(2)
  expect(next.support).toBe(false)
  expect(plan(next).id).toBe(98)
  expect(act(call, { type: 'support' }).support).toBe(false)
  expect(act(call, { type: 'mode', mode: 'stay' }).support).toBe(false)
})
