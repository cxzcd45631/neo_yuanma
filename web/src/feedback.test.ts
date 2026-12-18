import { expect, test } from 'vitest'
import { actionFeedback, battleImpact, woundSeverity } from './feedback'
import { initial, type Game } from './state'
import { injury } from './body'

function battleFixture() {
  const game = initial() as Game
  game.battle = { target: 7, range: 1, round: 1, log: [] }
  game.population = { list: [{ id: 7, cell: game.player, trauma: 0.1 }] } as Game['population']
  return game
}

test('battle impact separates actual enemy trauma from player wounds and misses', () => {
  const before = battleFixture()
  const after = structuredClone(before)
  expect(battleImpact(before, after)).toEqual({ enemy: 0, player: 0 })
  after.population!.list[0].trauma = 0.35
  after.team.player.wounds = [{ ...injury(1), cut: 0.2, bleed: 0.05 }]
  expect(woundSeverity(after)).toBeCloseTo(0.25)
  const impact = battleImpact(before, after)
  expect(impact.enemy).toBeCloseTo(0.25)
  expect(impact.player).toBeCloseTo(0.25)
})

test('visual action feedback names the changed system without treating combat buttons as hits', () => {
  expect(actionFeedback({ type: 'craft', recipe: 'fire' } as never)).toBe('制作完成')
  expect(actionFeedback({ type: 'use' } as never)).toBe('补给已使用')
  expect(actionFeedback({ type: 'reload' } as never)).toBe('弹匣已更新')
  expect(actionFeedback({ type: 'pickup' } as never)).toBe('物品已更新')
  expect(actionFeedback({ type: 'combat' } as never)).toBeUndefined()
})
