import { test, expect } from 'vitest'
import { backupKey, currentRaw, decode, persist } from './storage'
import { saveKey, legacyKey, expedition, initial } from './state'
function memory() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v)
    },
  }
}
test('v1 migrates without deleting the old key, replacement preserves the previous run byte for byte', () => {
  const db = memory()
  const { team, ground, support, memories, ...s } = initial()
  const raw = JSON.stringify({
    ...s,
    version: 1,
    bag: { food: 2, water: 3, parts: 1 },
    health: 90,
  })
  db.setItem(legacyKey, raw)
  const migrated = decode(currentRaw(db)!)
  expect(migrated.version).toBe(2)
  expect(migrated.team.ally.health).toBe(90)
  persist(db, migrated)
  expect(db.getItem(legacyKey)).toBe(raw)
  const previous = db.getItem(saveKey)
  persist(db, expedition(2, 'michigan'), true)
  expect(db.getItem(backupKey)).toBe(previous)
})
test('invalid web archives, Flash objects and mod metadata do not overwrite progress', () => {
  const db = memory()
  persist(db, initial())
  const raw = db.getItem(saveKey)
  for (const file of [
    '\0TCSO',
    JSON.stringify({ ...initial(), mods: ['extra'] }),
    JSON.stringify({ ...initial(), mod: { id: 'extra' } }),
    JSON.stringify({ ...initial(), modList: ['extra'] }),
    JSON.stringify({ ...initial(), objSG: { m_strVersion: '1.0' } }),
    JSON.stringify({ ...initial(), version: 3 }),
    '{',
  ])
    expect(() => decode(file)).toThrow()
  expect(currentRaw(db)).toBe(raw)
})
test('top-level Flash and mod keys reject falsy values without changing current or backup bytes', () => {
  const db = memory()
  persist(db, initial())
  const current = db.getItem(saveKey)
  const backup = '{"keep":"exact backup"}'
  db.setItem(backupKey, backup)
  for (const key of ['mods', 'mod', 'modList', 'objSG'])
    for (const value of [false, 0, '', null])
      expect(() => decode(JSON.stringify({ ...initial(), [key]: value }))).toThrow(
        /不支持 Flash 或模组存档/,
      )
  expect(currentRaw(db)).toBe(current)
  expect(db.getItem(backupKey)).toBe(backup)
})

test('a full browser store cannot destroy the original during recovery', () => {
  const db = memory()
  db.setItem(saveKey, 'broken')
  const next = expedition(1)
  expect(() =>
    persist(
      {
        ...db,
        setItem: () => {
          throw Error('quota')
        },
      },
      next,
      true,
    ),
  ).toThrow()
  expect(currentRaw(db)).toBe('broken')
  persist(db, next, true)
  expect(db.getItem(backupKey)).toBe('broken')
  expect(decode(currentRaw(db)!)).toEqual(next)
})
