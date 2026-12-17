import { expect, test } from 'vitest'
import { act } from './game'
import { campStats, currentCamp } from './camp'
import { accident, healWounds } from './care'
import { carried } from './load'
import { layout, receive } from './inventory'
import { plan, companionTurn } from './partner'
import { chances, lights, searchAllowed, resolveSite, put } from './scavenge'
import { expedition, saveSchema, status, type Game } from './state'
import {
  allTiles,
  baseFor,
  canStep,
  cryoHome,
  dist,
  home,
  indexAt,
  neighbors,
  regions,
  routes,
  visible,
} from './world'
const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function setup() {
  const s = expedition(15, 'demo', { player: 'strong', ally: 'frail' })
  s.survey!.seed = 191
  s.mode = 'stay'
  s.ground = []
  const site = s.survey!.nextId++
  s.survey!.cells[s.player].locations = [{ type: '103.9', id: site }]
  return { s, site }
}
const here = (col: number, row: number) => indexAt('cryo', col, row)!
const move = (s: Game, id: number) => act(s, { type: 'move', id })
test('builds are exclusive and apply only to their own actor and valid sites', () => {
  const { s, site } = setup()
  expect(carried(s.team.player).capacity).toBe(150000)
  expect(carried(s.team.ally).capacity).toBe(55000)
  expect(reload(s).team).toEqual(s.team)
  expect(
    saveSchema.safeParse({
      ...s,
      team: {
        ...s.team,
        player: { ...s.team.player, build: ['strong', 'frail'] },
      },
    }).success,
  ).toBe(false)
  expect(searchAllowed(s, 'player', '103.9', { strong: true })).toBe(true)
  expect(searchAllowed(s, 'ally', '103.9', { strong: true })).toBe(false)
  expect(searchAllowed(s, 'player', '103.8', { strong: true })).toBe(false)
  delete s.team.player.skills
  expect(act(s, { type: 'scavenge', site, options: { strong: true } })).toBe(s)
  expect(act(s, { type: 'scavenge', site }).ap).toBe(4)
})
test('the companion uses its own strength only in gather mode and only on supported sites', () => {
  const { s } = setup()
  s.ally = s.player
  s.target = s.player
  s.mode = 'gather'
  s.team.ally.skills = ['91.8']
  delete s.team.player.skills
  const before = structuredClone(s)
  plan(s)
  expect(s).toEqual(before)
  const result = companionTurn(s)
  expect(result.log.join('')).toContain('粗暴搜刮')
  expect(result.survey!.cells[s.player].locations).toHaveLength(0)
})
test('search preview applies light before bonuses and conserves the RNG; invalid tools do not spend', () => {
  const { s, site } = setup()
  receive(s.team.player, '39.0', 0.47)
  receive(s.team.player, '39.0', 0.01)
  const [first, second] = lights(s, 'player')
  const before = structuredClone(s)
  const options = { strong: true, light: { at: second.at, life: 0.01 } }
  const base = chances('103.9', s.player, 1)
  const odds = chances('103.9', s.player, 1, options)
  expect(odds.loot).toBeCloseTo(base.loot + 0.4)
  expect(odds.accident).toBe(0)
  expect(odds.alert).toBeCloseTo(base.alert + 0.3)
  expect(chances('103.9', s.player, 18, options).loot).toBeCloseTo(
    chances('103.9', s.player, 18).loot + 0.4,
  )
  expect(s).toEqual(before)
  const action = { type: 'scavenge', site, options } as const
  const next = reload(act(s, action))
  expect(next.ap).toBe(4)
  expect(lights(next, 'player')).toEqual([first])
  expect(act(next, action)).toBe(next)
  second.durability = 0
  expect(act(s, action)).toBe(s)
  second.durability = 0.49
  expect(act(s, action)).toBe(s)
  options.light.life = 0.49
  expect(lights(act(s, action), 'player')[1].durability).toBe(0.48)
})
test('same seed yields a glass cut unassisted and prevents it with a working light', () => {
  const { s, site } = setup()
  receive(s.team.player, '39.0')
  const at = lights(s, 'player')[0].at
  const bare = act(s, { type: 'scavenge', site })
  expect(bare.team.player.wounds?.[0]).toMatchObject({
    cut: 0.1,
    bleed: 0.1,
    dressed: false,
  })
  expect(bare.log[0]).toContain('碎玻璃')
  const lit = act(s, {
    type: 'scavenge',
    site,
    options: { light: { at, life: 1 } },
  })
  expect(lit.team.player.wounds).toBeUndefined()
  expect(lights(lit, 'player')[0].durability).toBe(0.99)
  expect(s.survey!.seed).toBe(191)
})
test('forearm dressing requires a clean cloth and the correct patient; first aid is independent', () => {
  const { s, site } = setup()
  const injury = reload(act(s, { type: 'scavenge', site }))
  const care = {
    type: 'care',
    item: '4.2',
    part: injury.team.player.wounds![0].id,
    from: 'ally',
    to: 'player',
  } as const
  receive(injury.team.ally, '4.0')
  expect(act(injury, care)).toBe(injury)
  receive(injury.team.ally, '4.2')
  expect(act(injury, { ...care, to: 'ally' })).toBe(injury)
  const far = structuredClone(injury)
  far.ally = 50
  expect(act(far, care)).toBe(far)
  injury.team.player.health = 60
  const aid = act(injury, { type: 'aid', to: 'player' })
  expect(aid.team.player.wounds).toEqual(injury.team.player.wounds)
  const fixed = reload(act(aid, care))
  expect(fixed.team.player.wounds?.[0].dressed).toBe(true)
  expect(layout(fixed.team.ally)?.some((t) => t.item === '4.2')).toBe(false)
  expect(act(fixed, care)).toBe(fixed)
  const after = reload(act(fixed, { type: 'end' }))
  expect(after.team.player.blood).toBeUndefined()
  expect(after.team.player.wounds?.[0].cut).toBeCloseTo(0.095)
  const untreated = reload(act(injury, { type: 'end' }))
  expect(untreated.team.player.blood).toBeCloseTo(0.95078125)
  expect(
    reload(act(untreated, { type: 'end' })).team.player.wounds?.[0].bleed,
  ).toBe(0)
})
test('sleep, camp recovery, clotting, removal and shock', () => {
  const { s } = setup()
  const m = s.team.player
  accident(m, '削掉一些碎玻璃', () => 0)
  m.rest!.hours = 0
  healWounds(m, 0.04, () => 0)
  expect(m.wounds?.[0].cut).toBeCloseTo(0.0905)
  expect(m.wounds?.[0].bleed).toBeCloseTo(0.005)
  for (let i = 0; i < 60; i++) healWounds(m, 0, () => 0)
  expect(m.wounds).toBeUndefined()
  expect(m.blood).toBeUndefined()
  m.blood = 0.11
  accident(m, '削掉一些碎玻璃', () => 0)
  m.rest!.hours = null
  healWounds(m, 0, () => 0)
  expect(status(s)).toBe('lost')
})
test('only the injured character receives the selected accident', () => {
  const { s, site } = setup()
  s.ally = home
  const draws = [0.01, 0.65, 0.99, 0.99, 0.99, 0, 0.6, 0.99]
  expect(resolveSite(s, 'ally', site, 1, () => draws.shift()!)).toContain(
    '左下臂',
  )
  expect(s.team.ally.wounds?.[0].cut).toBe(0.1)
  expect(s.team.player.wounds).toBeUndefined()
  expect(resolveSite(s, 'ally', site, 1)).toBeNull()
})
test('Michigan coordinates, blocked rays, borders and disjoint map routing', () => {
  expect(regions.cryo).toHaveLength(81)
  expect(allTiles[cryoHome]).toMatchObject({ terrain: 9, col: 20, row: 164 })
  expect(allTiles[here(19, 163)]).toMatchObject({
    terrain: 5,
    cost: 2,
    blocksSight: true,
  })
  expect(allTiles[here(19, 165)]).toMatchObject({ terrain: 8, passable: true })
  expect(allTiles[here(20, 162)].terrain).toBe(37)
  expect(indexAt('cryo', 15, 160)).toBeUndefined()
  expect(neighbors[here(16, 160)]).toHaveLength(2)
  expect(neighbors[cryoHome]).toHaveLength(6)
  expect(canStep(cryoHome, home, 5)).toBe(false)
  expect(dist(home, cryoHome)).toBe(Infinity)
  expect(routes(home, [home, cryoHome]).cost[cryoHome]).toBe(Infinity)
  expect(visible(here(20, 164), 6)).toContain(here(19, 163))
  expect(visible(here(20, 164), 6)).not.toContain(here(18, 163))
  expect(visible(here(20, 164), 6)).toContain(here(22, 164))
})
test('old saves stay on demo and no forged region can mix indexes', () => {
  const old = expedition(13)
  delete old.region
  expect(reload(old)).toEqual(old)
  expect(saveSchema.safeParse({ ...old, region: 'cryo' }).success).toBe(false)
  const s = expedition(13, 'cryo')
  expect(saveSchema.safeParse({ ...s, seen: [...s.seen, home] }).success).toBe(
    false,
  )
  expect(saveSchema.safeParse({ ...s, region: undefined }).success).toBe(false)
  expect(reload(s)).toEqual(s)
})
test('separate exploration, local loot, companion return and radio goal on imported map', () => {
  const s = expedition(71, 'cryo')
  const site = here(19, 165)
  const away = move(s, here(20, 165))
  const moved = move(away, site)
  expect(moved.player).toBe(site)
  expect(moved.seen.every((id) => baseFor(id) === cryoHome)).toBe(true)
  expect(moved.survey!.cells[site].locations.length).toBeGreaterThan(0)
  expect(currentCamp(moved, 'player')).toBeDefined()
  put(moved, site, '86.1', 3)
  moved.target = here(22, 164)
  const next = reload(act(moved, { type: 'end' }))
  expect(next.ally).toBe(here(22, 164))
  expect(next.ground.filter((g) => g.cell === site)).toEqual(
    moved.ground.filter((g) => g.cell === site),
  )
  next.target = null
  next.team.player.bag.parts = 5
  expect(plan(next).id).toBe(cryoHome)
  next.player = cryoHome
  next.ally = cryoHome
  expect(status(next)).toBe('won')
})
for (const choice of ['lab', 'leave'] as const)
  test('return choice persists once: ' + choice, () => {
    const start = expedition(8, 'cryo')
    const action = { type: 'visit', choice } as const
    expect(act(start, action)).toBe(start)
    const away = reload(move(start, here(20, 163)))
    expect(away.returnVisit).toBe('away')
    expect(act(away, action)).toBe(away)
    const pending = reload(move(away, cryoHome))
    expect(pending.returnVisit).toBe('pending')
    expect(act(pending, { type: 'end' })).toBe(pending)
    const result = reload(act(pending, action))
    expect(result.returnVisit).toBe(choice === 'lab' ? 'lab' : 'left')
    const sites = result.camps!.cells[cryoHome].sites
    expect(sites.filter((site) => site.type === '8')).toHaveLength(
      choice === 'lab' ? 1 : 0,
    )
    expect(result.survey!.seed).toBe(pending.survey!.seed)
    expect(act(result, action)).toBe(result)
    const again = reload(move(move(result, here(20, 163)), cryoHome))
    expect(again.returnVisit).toBe(result.returnVisit)
    expect(again.camps!.cells[cryoHome].sites).toEqual(sites)
    if (choice === 'lab') {
      const selected = act(again, {
        type: 'camp',
        actor: 'player',
        cell: cryoHome,
        index: 1,
        op: 'select',
      })
      expect(currentCamp(selected, 'player')?.type).toBe('8')
      expect(campStats(selected, 'player').heal).toBeGreaterThan(0)
    }
  })
