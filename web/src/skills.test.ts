import { expect, test } from 'vitest'
import { act } from './game'
import { expedition, initial, saveSchema, teamSight, type Game } from './state'
import {
  abilities,
  balance,
  choices,
  describe,
  randomSkills,
  skillList,
  unknownPlant,
  type Skill,
} from './skills'
import { chances, put, resolveSite, searchAllowed } from './scavenge'
import { itemName, layout, receive } from './inventory'
import { bodyStats, injury } from './body'
import { accident, healWounds } from './care'
import { campStats } from './camp'
import { advanceIllness } from './illness'
import { hourlyNeed } from './rest'
import { nextStage } from './metabolism'
import { preview, slots } from './craft'
import { plan, companionTurn } from './partner'
import { allTiles, cryoHome, home, indexAt, visible } from './world'
import { random } from './random'

const reload = (s: Game) => saveSchema.parse(JSON.parse(JSON.stringify(s)))
function site(s: Game, type: string) {
  const id = s.survey!.nextId++
  s.survey!.cells[s.player].locations = [{ type, id }]
  return id
}
test('creation uses the two source tables, separate budgets and five bidirectional exclusions', () => {
  expect(choices).toHaveLength(22)
  expect(choices).not.toContain('91.10')
  expect(balance([])).toBe(15)
  const full: Skill[] = ['91.8', '91.1', '91.12', '91.5']
  expect(balance(full)).toBe(0)
  expect(skillList.safeParse([...full, '91.4']).success).toBe(false)
  expect(balance([...full, '91.4', '96.1'])).toBe(0)
  expect(choices.filter((k) => abilities[k].excludes)).toHaveLength(10)
  for (const key of choices) {
    const opposite = abilities[key].excludes
    if (opposite)
      expect(skillList.safeParse([opposite, key]).success).toBe(false)
  }
  const seed = { seed: 110 }
  for (let n = 0; n < 100; n++)
    expect(skillList.parse(randomSkills(() => random(seed)))).toBeDefined()
  const s = expedition(42, 'demo', { player: full, ally: full })
  full.pop()
  expect(s.team.player.skills).toHaveLength(4)
  expect(reload(s)).toEqual(s)
  expect(() => expedition(42, 'demo', { player: ['91.9', '96.3'] })).toThrow()
})
test('old builds migrate without touching the world, incompatible and corrupt profiles fail closed', () => {
  const s = expedition(10, 'cryo')
  const old = {
    ...s,
    team: {
      player: { ...s.team.player, build: 'strong' },
      ally: { ...s.team.ally, build: 'frail' },
    },
  }
  expect(saveSchema.parse(old)).toEqual(
    expedition(10, 'cryo', { player: ['91.8'], ally: ['96.2'] }),
  )
  for (const skills of [
    ['91.0', '91.0'],
    ['91.10'],
    ['__proto__'],
    ['91.8', '91.12', '91.1', '91.4'],
    ['91.4', '96.0'],
  ]) {
    expect(
      saveSchema.safeParse({
        ...s,
        team: { ...s.team, ally: { ...s.team.ally, skills } },
      }).success,
    ).toBe(false)
  }
  expect(
    saveSchema.safeParse({
      ...old,
      team: { ...old.team, ally: { ...old.team.ally, skills: ['91.1'] } },
    }).success,
  ).toBe(false)
  const classic = initial()
  classic.team.player.skills = ['91.1']
  expect(saveSchema.safeParse(classic).success).toBe(false)
})
test('each actor sees and explores through their own vision, sleep removes the contribution', () => {
  const s = expedition(9, 'demo', { player: ['91.4'], ally: ['96.0'] })
  expect(s.seen).toEqual([...teamSight(s)])
  s.turn = 4
  s.ally = home
  expect(visible(home, 4, 1).length).toBeGreaterThan(visible(home, 4).length)
  expect(visible(home, 4, -1).length).toBeLessThan(visible(home, 4).length)
  expect(teamSight(s)).toEqual(new Set(visible(home, 4, 1)))
  s.team.player.rest!.hours = 1
  expect(teamSight(s)).toEqual(new Set(visible(home, 4, -1)))
})
test('metabolism, sleep quality and terrain exertion are personal and persist exactly', () => {
  const s = expedition(42, 'cryo', {
    player: ['91.6', '91.7', '96.5'],
    ally: ['96.1', '96.11'],
  })
  const { player, ally } = s.team
  expect(hourlyNeed(player.rest, 'water', player.core, player)).toBe(0.5)
  expect(hourlyNeed(ally.rest, 'food', ally.core, ally)).toBe(1.25)
  expect(campStats(s, 'player').quality).toBeCloseTo(
    campStats(expedition(42, 'cryo'), 'player').quality - 0.35,
  )
  expect(nextStage('water', 3, 0)).toBeUndefined()
  const id = indexAt('cryo', 20, 163)!
  const moved = reload(act(s, { type: 'move', id }))
  expect(moved.team.player.rest!.debt).toBe(allTiles[id].cost * 0.5)
  moved.mode = 'stay'
  const result = reload(act(moved, { type: 'end' }))
  expect(result.team.player.debt).toMatchObject({ food: 0.75, water: 0.5 })
  expect(result.team.ally.debt).toMatchObject({ food: 1.25, water: 1.5 })
})
test('pain, injury severity, healing and normalized immune recovery use the patient profile', () => {
  const s = expedition(21, 'demo', { player: ['91.1', '91.9'], ally: ['96.3'] })
  const { player, ally } = s.team
  for (const m of [player, ally]) {
    accident(m, '滑倒在岩石上', () => 0.7)
    m.illness = { immune: 0.9, effects: [] }
    advanceIllness(m, () => 1)
  }
  expect(player.wounds![0].blunt).toBe(0.1)
  expect(ally.wounds![0].blunt).toBeCloseTo(0.15)
  expect(bodyStats(ally).pain).toBeGreaterThan(bodyStats(player).pain)
  expect(player.illness!.immune).toBeCloseTo(0.9 + 0.007 / 1.33, 5)
  expect(ally.illness!.immune).toBeCloseTo(0.9 + 0.0055 / 0.75, 5)
  for (const m of [player, ally]) {
    m.wounds = [{ ...injury(102), cut: 0.3, dressed: true }]
    m.blood = 0.95
    healWounds(m, 0, () => 1)
  }
  expect(player.wounds![0].cut).toBeLessThan(ally.wounds![0].cut)
  expect(player.blood!).toBeGreaterThan(ally.blood!)
  expect(reload(s)).toEqual(s)
})
test('unknown plants require consent even when safe and retain their identity after a handoff', () => {
  const s = expedition(12, 'demo', { ally: ['91.12'] })
  const { player, ally } = s.team
  expect(describe(player, '101.5', '蘑菇')).toBe(
    describe(player, '101.7', '蘑菇'),
  )
  expect(describe(ally, '101.5', '蘑菇')).toContain('可食用')
  expect(describe(ally, '101.7', '蘑菇')).toContain('有毒')
  expect(receive(player, '101.14', 0.75)).toBe(true)
  const at = layout(player)!.find((t) => t.item === '101.14')!.at
  const use = { type: 'use', actor: 'player', at, item: '101.14' } as const
  expect(act(s, use)).toBe(s)
  expect(
    act(s, { ...use, acceptRisk: true }).team.player.illness,
  ).toBeUndefined()
  const sent = reload(
    act(s, { type: 'transfer', from: 'player', at, item: '101.14' }),
  )
  const got = layout(sent.team.ally)!.find((t) => t.item === '101.14')!
  expect(got.durability).toBe(0.75)
  expect(unknownPlant(sent.team.ally, got.item)).toBe(false)
  const ate = act(sent, { ...use, actor: 'ally', at: got.at })
  expect(ate).not.toBe(sent)
  expect(ate.team.ally.illness).toBeUndefined()
})
test('medical labels, cells and weapon descriptions reflect only the observer', () => {
  const { player, ally } = expedition(34, 'demo', {
    player: ['91.1', '91.14', '91.16'],
  }).team
  for (const key of ['11.5', '33.0', '28.1'] as const) {
    const base = itemName(key)
    expect(describe(player, key, base)).not.toBe(base)
    expect(describe(ally, key, base)).toBe(base)
  }
})
test('untrained companion skips both kinds of wild fruit even if the player knows botany', () => {
  const s = expedition(3, 'demo', { player: ['91.12'] })
  s.ground = []
  s.survey!.cells[s.ally].locations = []
  s.target = s.ally
  put(s, s.ally, '101.14')
  put(s, s.ally, '101.16')
  expect(companionTurn(s).ground).toEqual(s.ground)
  s.team.ally.skills = ['91.12']
  expect(companionTurn(s).ground.map((t) => t.item)).toEqual(['101.16'])
})
test('recipe 9 needs a personal skill and tool, yields pelt and meat without refreshing the carcass', () => {
  const s = expedition(3, 'demo', { ally: ['91.11'] })
  s.ground = []
  put(s, s.player, '16.0', 1, 0.62)
  put(s, s.player, '86.6')
  expect(slots(s, 'skin', 'ally')[2].options).toHaveLength(1)
  expect(preview(s, 'skin').error).toBeTruthy()
  expect(preview(s, 'meat').error).toBeUndefined()
  s.team.player.skills = ['91.11']
  const { action, error } = preview(s, 'skin')
  expect(error).toBeUndefined()
  const after = reload(act(s, action))
  expect(after.ap).toBe(4.75)
  expect(after.ground.find((g) => g.item === '101.9')?.durability).toBe(0.62)
  expect(after.ground.find((g) => g.item === '4.1')?.count).toBe(1)
  expect(after.team.player.skills).toEqual(['91.11'])
  delete s.team.player.skills
  expect(act(s, action)).toBe(s)
})
test('search combines supported skills after lighting, rejects borrowed or repeated choices before rolling', () => {
  const s = expedition(42, 'demo', {
    player: ['91.12', '91.2'],
    ally: ['91.15'],
  })
  const id = site(s, '103.8')
  const before = structuredClone(s)
  for (const skills of [['91.15'], ['91.12', '91.12'], ['91.1']] as Skill[][]) {
    expect(act(s, { type: 'scavenge', site: id, options: { skills } })).toBe(s)
  }
  const options = { skills: ['91.12', '91.2'] as Skill[] }
  const odds = chances('103.8', s.player, 4, options)
  expect(odds.loot).toBeCloseTo(0.2)
  expect(odds.alert).toBe(0)
  expect(s).toEqual(before)
  s.ground = []
  expect(resolveSite(s, 'player', id, 1, () => 0, options)).toContain(
    '精通植物',
  )
  expect(
    s.ground.filter((t) => t.item === '101.5').reduce((n, t) => n + t.count, 0),
  ).toBeGreaterThanOrEqual(3)
  expect(reload(s)).toEqual(s)
  expect(resolveSite(s, 'player', id, 1, () => 0, options)).toBeNull()
})
test('mechanics reduces building risk only for the trained searcher and companion planning is pure', () => {
  const s = expedition(42, 'demo', { ally: ['91.15'] })
  const type = '103.9',
    opts = { skills: ['91.15'] as Skill[] }
  expect(searchAllowed(s, 'ally', type, opts)).toBe(true)
  expect(searchAllowed(s, 'player', type, opts)).toBe(false)
  expect(chances(type, s.player, 4, opts).accident).toBe(0)
  s.target = s.ally = s.player
  s.ground = []
  site(s, type)
  const before = structuredClone(s)
  plan(s)
  expect(s).toEqual(before)
  expect(companionTurn(s).log.join('')).toContain('擅长机械')
})
test('cryo investigation shares one-time skill loot with the site and preserves the ordinary exit', () => {
  const s = expedition(15, 'cryo', { player: ['91.1', '91.4'], ally: ['91.5'] })
  s.ground = []
  const id = site(s, '103.11')
  const away = act(s, { type: 'move', id: indexAt('cryo', 20, 163)! })
  const back = reload(act(away, { type: 'move', id: cryoHome }))
  expect(back.returnVisit).toBe('pending')
  expect(act(back, { type: 'visit', choice: 'tracks' })).toBe(back)
  const investigate = { type: 'visit', choice: 'medicine' } as const
  const found = reload(act(back, investigate))
  expect(found.ground.some((t) => t.item === 'kit')).toBe(true)
  expect(act(found, investigate)).toBe(found)
  const read = reload(act(found, { type: 'visit', choice: 'records' }))
  expect(read.survey!.seed).toBe(found.survey!.seed)
  const left = reload(act(read, { type: 'visit', choice: 'leave' }))
  expect(searchAllowed(left, 'player', '103.11', { skills: ['91.1'] })).toBe(
    false,
  )
  expect(
    resolveSite(left, 'player', id, 1, () => 0, { skills: ['91.4'] }),
  ).toBeTruthy()
  expect(left.ground.filter((t) => t.item === '46.0')).toHaveLength(1)
  expect(reload(left).discoveries).toEqual(['medicine', 'records', 'eagle'])
  expect(
    saveSchema.safeParse({ ...left, discoveries: ['records', 'records'] })
      .success,
  ).toBe(false)
})
test('site first: both special rewards appear once even on return and continuing to the lab', () => {
  const s = expedition(17, 'cryo', { player: ['91.1', '91.4', '91.5'] })
  s.ground = []
  resolveSite(s, 'player', site(s, '103.11'), 1, () => 0, {
    skills: ['91.1', '91.4'],
  })
  expect(s.ground.map((t) => t.item)).toEqual(
    expect.arrayContaining(['kit', '46.0']),
  )
  const away = act(reload(s), { type: 'move', id: indexAt('cryo', 20, 163)! })
  const back = act(away, { type: 'move', id: cryoHome })
  expect(act(back, { type: 'visit', choice: 'medicine' })).toBe(back)
  expect(act(back, { type: 'visit', choice: 'eagle' })).toBe(back)
  const tracks = reload(act(back, { type: 'visit', choice: 'tracks' }))
  expect(tracks.discoveries).toContain('tracks')
  expect(act(tracks, { type: 'visit', choice: 'lab' }).returnVisit).toBe('lab')
})
