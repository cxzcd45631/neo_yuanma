import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { initial, type Game } from './state'

const clips: FakeAudio[] = []
class FakeAudio {
  paused = true
  ended = false
  loop = false
  volume = 1
  currentTime = 0
  constructor(readonly src: string) {
    clips.push(this)
  }
  play = vi.fn(() => {
    this.paused = false
    this.ended = false
    return Promise.resolve()
  })
  pause = vi.fn(() => {
    this.paused = true
  })
}
const options = {
  music: 0.35,
  effects: 0.6,
  mute: false,
  smooth: false,
  autosave: true,
  layout: 'auto' as const,
}
const move = { type: 'move', id: 2 } as const

beforeEach(() => {
  vi.resetModules()
  clips.length = 0
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('document', { hidden: false })
})
afterEach(() => vi.unstubAllGlobals())

test('one-shots restart, stop on mute or zero volume and never resume unexpectedly', async () => {
  const { cue, mix } = await import('./sound')
  mix('explore', options, true)
  const song = clips[0]
  expect(song.play).toHaveBeenCalledOnce()
  expect(song.loop).toBe(true)

  cue(options, move)
  const effect = clips[1]
  effect.currentTime = 3
  cue(options, move)
  expect(effect.currentTime).toBe(0)
  expect(effect.play).toHaveBeenCalledTimes(2)

  effect.currentTime = 4
  mix('explore', { ...options, mute: true })
  expect(song.paused).toBe(true)
  expect(effect.paused).toBe(true)
  expect(effect.currentTime).toBe(0)
  cue({ ...options, mute: true }, move)
  expect(effect.play).toHaveBeenCalledTimes(2)

  mix('explore', options)
  expect(song.play).toHaveBeenCalledTimes(2)
  expect(effect.play).toHaveBeenCalledTimes(2)
  expect(effect.paused).toBe(true)

  effect.currentTime = 2
  mix('explore', { ...options, effects: 0 })
  expect(effect.currentTime).toBe(0)
  expect(effect.paused).toBe(true)
  cue({ ...options, effects: 0 }, move)
  expect(effect.play).toHaveBeenCalledTimes(2)
})

test('hidden pages reject new effects and returning resumes only the selected music', async () => {
  const { cue, mix } = await import('./sound')
  mix('ending', options, true)
  const ending = clips[0]
  expect(ending.loop).toBe(false)
  mix('ending', { ...options, music: 0 })
  expect(ending.paused).toBe(true)

  mix('explore', options)
  const song = clips[1]
  expect(ending.paused).toBe(true)
  expect(song.loop).toBe(true)
  cue(options, move)
  const effect = clips[2]
  effect.currentTime = 2

  ;(document as unknown as { hidden: boolean }).hidden = true
  mix('explore', options)
  cue(options, move)
  expect(song.paused).toBe(true)
  expect(effect.paused).toBe(true)
  expect(effect.currentTime).toBe(0)
  expect(effect.play).toHaveBeenCalledOnce()

  ;(document as unknown as { hidden: boolean }).hidden = false
  mix('explore', options)
  expect(song.play).toHaveBeenCalledTimes(2)
  expect(effect.play).toHaveBeenCalledOnce()
  expect(effect.paused).toBe(true)
})

test('source cues cover provisions, medicine, crafting and ammunition without playing a miss as a hit', async () => {
  const { cue } = await import('./sound')
  const cases = [
    [{ type: 'use', item: 'water' }, 'cueWaterdrop1'],
    [{ type: 'use', item: 'food' }, 'cueSequenceSaltineCrackersEatingTrim01'],
    [{ type: 'care' }, 'cuePillsPillbox'],
    [{ type: 'craft', recipe: 'fire' }, 'cueSmallFire1Trim1'],
    [{ type: 'craft', recipe: 'boil' }, 'cueWaterdrop1'],
    [{ type: 'craft', recipe: 'rope' }, 'cueThreadShort'],
    [{ type: 'reload' }, 'cueAmmoPickups3'],
  ] as const
  for (const [action, source] of cases) {
    cue(options, action as never)
    const matching = clips.filter((clip) => clip.src.includes(source))
    expect(matching.length, source).toBeGreaterThan(0)
    expect(matching.at(-1)!.play).toHaveBeenCalled()
  }

  const before = initial() as Game
  before.battle = { target: 7, range: 1, round: 1, log: [] }
  before.population = { list: [{ id: 7, cell: before.player, trauma: 0.1 }] } as Game['population']
  const after = structuredClone(before)
  let count = clips.length
  cue(options, { type: 'combat' } as never, before, after)
  expect(clips.length).toBe(count)
  after.population!.list[0].trauma = 0.3
  cue(options, { type: 'combat' } as never, before, after)
  expect(clips.length).toBe(count + 1)
  expect(clips.at(-1)!.src).toContain('cueMetalClangHit2')
})
