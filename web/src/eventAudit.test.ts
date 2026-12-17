import { test, expect } from 'vitest'
import { expedition, saveSchema, refreshExploration, type Game } from './state'
import { act } from './game'
import { scenes } from './storyData'
import { beginStory, responses, storyTrigger } from './story'
import { storySites } from './storyEvents'
test('all 90 random event sites accept a qualifying character, and every offered outcome loads', () => {
  const start = expedition(110, 'michigan')
  beginStory(start)
  start.story!.node = 0
  // Mark nearby one-shot landmark introductions as seen so they do not take priority.
  start.story!.visited.push(27, 70, 134)
  start.returnVisit = 'away'
  const seen = new Set<number>()
  const queue: Game[] = []
  for (const [cell, id] of storySites(start.mapSeed!)) {
    const game = structuredClone(start)
    game.player = cell
    refreshExploration(game)
    const q = game.story!
    q.morality = scenes[id].pre.includes(223)
      ? 3
      : scenes[id].pre.includes(224)
        ? -4
        : 0
    for (const f of scenes[id].pre) if (f > 224) q.flags[f] = 1
    expect(storyTrigger(game)).toBe(true)
    expect(q.node).toBe(id)
    seen.add(id)
    queue.push(game)
    // At 555 two substitute responses require mask/filter conditions.
    // The equipment is not yet playable. Inject flags only for the page test.
    if (id === 555)
      for (const flag of [605, 736]) {
        const protectedGame = structuredClone(game)
        protectedGame.story!.flags[flag] = 1
        queue.push(protectedGame)
      }
  }
  for (const game of queue) {
    const q = game.story!,
      id = q.node
    for (const action of responses(game)) {
      const missing = new Set(action.edges.map((e) => e.dest))
      for (let seed = 0; seed < 128 && missing.size; seed++) {
        q.seed = seed
        const result = act(game, { type: 'choice', node: id, key: action.key })
        expect(result).not.toBe(game)
        const dest = result.story!.fatalScene ?? (result.story!.node || 1)
        if (!missing.delete(dest)) continue
        if (dest !== 1 && !seen.has(dest) && result.story!.node)
          queue.push(result)
        seen.add(dest)
        const parsed = saveSchema.safeParse(result)
        if (!parsed.success)
          throw Error('Failed ' + id + ' to ' + dest, { cause: parsed.error })
      }
      expect([...missing], 'unreached outcome at ' + id).toEqual([])
    }
  }
  const expected = new Set(storySites(start.mapSeed!).values())
  for (const i of expected)
    if (i !== 1) for (const e of scenes[i].edges) expected.add(e.dest)
  expect([...expected].filter((i) => !seen.has(i))).toEqual([])
}, 20000)
