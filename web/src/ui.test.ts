import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  browserCompatibleFont,
  format4Overflows,
} from '../font-compat.mjs'
import {
  automaticProfile,
  interfaceCommand,
  interfaceProfiles,
  mapPanDelta,
  selectedProfile,
} from './ui'
import { defaults } from './storage'
import { initial } from './state'
import { reportText, survivalLabel } from './report'

test('GUIValues profiles retain the three explicit layouts and two camera-zoom descendants', () => {
  expect(interfaceProfiles.map((p) => p.id)).toEqual([
    '800',
    '1024',
    '1360',
    '1600',
    '2400',
  ])
  expect(interfaceProfiles[0]).toMatchObject({
    bodyFont: 'pixeltiny',
    bodySize: 16,
    mapZoom: 1,
  })
  expect(interfaceProfiles[1]).toMatchObject({
    bodyFont: 'pixelmid',
    bodySize: 32,
    labelFont: 'pixeltiny',
  })
  expect(interfaceProfiles[2]).toMatchObject({
    bodyFont: 'pixelmid',
    labelFont: 'pixelmid',
    uiZoom: 2,
  })
  expect(interfaceProfiles[3]).toMatchObject({
    bodyFont: 'pixeltiny',
    labelFont: 'pixeltiny',
    bodySize: 16,
    labelSize: 16,
    tinySize: 16,
    uiZoom: 1,
    mapZoom: 2,
  })
  expect(interfaceProfiles[4]).toMatchObject({
    bodyFont: 'pixeltiny',
    labelFont: 'pixeltiny',
    bodySize: 16,
    labelSize: 16,
    tinySize: 16,
    uiZoom: 1,
    mapZoom: 3,
  })
  expect(selectedProfile('1024', 2000, 1200).id).toBe('1024')
  expect(defaults.layout).toBe('auto')
})

test('automatic layout follows GUIEscMenu order including mixed resolution fits', () => {
  for (const [w, h, id] of [
    [800, 450, '800'],
    [800, 600, '800'],
    [1024, 768, '1024'],
    [1280, 720, '800'],
    [1280, 960, '1024'],
    [1366, 768, '1360'],
    [1440, 900, '1360'],
    [1600, 900, '1600'],
    [1600, 1200, '1024'],
    [1920, 1200, '1600'],
    [2400, 1350, '2400'],
    [2560, 1600, '2400'],
  ] as const)
    expect(automaticProfile(w, h), `${w}x${h}`).toBe(id)
  expect(automaticProfile(390, 844)).toBe('800')
  expect(automaticProfile(10000, 500)).toBe('800')
})

test('PlayState keyboard bindings retain distinct panel, confirmation and pan commands', () => {
  expect(interfaceCommand('F1')).toBe('menu')
  expect(interfaceCommand('i')).toBe('packs')
  expect(interfaceCommand('Q')).toBe('packs')
  expect(interfaceCommand('c')).toBe('conditions')
  expect(interfaceCommand('m')).toBe('map')
  expect(interfaceCommand('r')).toBe('camp')
  expect(interfaceCommand('x')).toBe('craft')
  expect(interfaceCommand('e')).toBe('scavenge')
  expect(interfaceCommand(' ')).toBe('end')
  expect(interfaceCommand('Enter')).toBeUndefined()
  expect(mapPanDelta('w')).toEqual({ x: 0, y: 8 })
  expect(mapPanDelta('ArrowLeft', true)).toEqual({ x: 32, y: 0 })
  expect(mapPanDelta('d')).toEqual({ x: -8, y: 0 })
  expect(mapPanDelta('x')).toBeUndefined()
})

test('browser font copy repairs only out-of-table cmap references and is deterministic', () => {
  const source = readFileSync(
    new URL(
      '../../assets/fonts/179_Preloader_PixelMid_pixelmid.ttf',
      import.meta.url,
    ),
  )
  expect(format4Overflows(source).length).toBeGreaterThan(0)
  const fixed = browserCompatibleFont(source)
  expect(format4Overflows(fixed)).toEqual([])
  expect(fixed.length).not.toBe(source.length)
  expect(
    Buffer.from(browserCompatibleFont(fixed)).equals(Buffer.from(fixed)),
  ).toBe(true)
  expect(Buffer.from(fixed.subarray(0, 4))).toEqual(
    Buffer.from(source.subarray(0, 4)),
  )
})

test('end-state report preserves source day/hour formatting, cause and recent log', () => {
  expect(survivalLabel(0)).toBe('0.00 小时')
  expect(survivalLabel(49.126)).toBe('2 天, 1.13 小时')
  const game = initial()
  game.turn = 50
  game.team.player.health = 0
  game.log = ['最后一次行动', '此前记录', ...game.log]
  const text = reportText(game, '你因失血倒下了')
  expect(text).toContain('队伍失去联系\n生存时间: 2 天, 1.00 小时')
  expect(text).toContain('你因失血倒下了')
  expect(text.indexOf('最后一次行动')).toBeLessThan(text.indexOf('此前记录'))
})
