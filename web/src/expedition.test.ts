import { expect, test } from 'vitest'
import { currentCamp, fireAt } from './camp'
import { preview } from './craft'
import { act, type Action } from './game'
import { layout, receive } from './inventory'
import { updateMeters } from './metabolism'
import { plan } from './partner'
import { put } from './scavenge'
import { expedition, parts, saveSchema, status, type Game } from './state'
import { cryoHome, indexAt } from './world'

// Only the crew and their supplies are staged. Seed 110 actually rolls one
// portion of 98.2 at the forest site, which is the sole water on this route.
function trip(reload: boolean, choice: 'lab' | 'leave') {
  let s = expedition(110, 'cryo', { player: 'strong', ally: 'frail' })
  const forest = indexAt('cryo', 19, 163)!
  const { player, ally } = s.team
  player.bag = { food: 0, water: 0, kit: 0, parts: 3 }
  ally.bag = { food: 0, water: 0, kit: 0, parts: 0 }
  player.debt!.water = 17
  updateMeters(player)
  for (const item of ['39.0', '13.2', '13.0', '32.0', '11.4'] as const)
    expect(receive(player, item)).toBe(true)
  expect(receive(ally, '11.4')).toBe(true)
  put(s, cryoHome, 'parts', 2)
  const states: Game[] = []
  function step(action: Action) {
    const next = act(s, action)
    expect(next, action.type).not.toBe(s)
    s = reload ? saveSchema.parse(JSON.parse(JSON.stringify(next))) : next
    states.push(s)
  }
  step({ type: 'move', id: forest })
  const area = s.survey!.cells[forest]
  expect(area.loose['98.2']).toBeUndefined()
  step({
    type: 'scavenge',
    site: area.locations.find((l) => l.type === '103.6')!.id,
  })
  expect(s.survey!.cells[forest].loose['98.2']).toBe(1)
  step({ type: 'assign', id: forest })
  step({ type: 'end' })
  expect(s.ally).toBe(forest)
  expect(s.target).toBeNull()
  step(preview(s, 'fire').action)
  expect(plan(s).water).toBeUndefined()
  step({ type: 'transfer', from: 'player', item: '32.0' })
  expect(plan(s).water?.recipient).toBe('player')
  step({ type: 'end' })
  expect(fireAt(s, forest)?.life).toBe(0.6)
  expect(s.survey!.cells[forest].loose['98.2']).toBeUndefined()
  expect(s.memories).toHaveLength(1)
  const bottle = layout(s.team.player)!.find((t) => t.item === 'boiled')!
  const before = s.team.player.debt!.water
  step({ type: 'use', actor: 'player', item: 'boiled', at: bottle.at })
  expect(s.team.player.debt!.water).toBe(before - 4)
  step({ type: 'transfer', from: 'ally', item: '32.0' })
  expect(
    layout(s.team.player)!.find((t) => t.item === '32.0')?.durability,
  ).toBe(0.99999)
  step({ type: 'move', id: cryoHome })
  expect(s.returnVisit).toBe('pending')
  step({ type: 'visit', choice })
  if (choice === 'lab') {
    step({
      type: 'camp',
      op: 'select',
      actor: 'player',
      cell: cryoHome,
      index: 1,
    })
    expect(currentCamp(s, 'player')?.type).toBe('8')
  } else expect(s.camps!.cells[cryoHome].sites).toHaveLength(1)
  expect(parts(s)).toBe(3)
  step({ type: 'pickup', actor: 'player', item: 'parts' })
  expect(status(s)).toBe('active')
  step({ type: 'pickup', actor: 'player', item: 'parts' })
  expect(parts(s)).toBe(5)
  expect(status(s)).toBe('won')
  expect(s.turn).toBe(3)
  return states
}

for (const choice of ['lab', 'leave'] as const)
  test(
    'seed 110: reloading after every action preserves both people, all inventories, the mission and all RNGs / ' +
      choice,
    () => {
      const uninterrupted = trip(false, choice)
      const restored = trip(true, choice)
      expect(restored).toEqual(uninterrupted)
    },
  )
