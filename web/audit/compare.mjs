// Compare evidence per ID. Changes in the row set or a response definition
// are not progress or regressions in the game itself.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function counted(baseline) {
  const result = new Map()
  for (const row of baseline.entries) {
    if (row.classification === 'denominator-unknown' || baseline.exclusions[row.kind]?.includes(row.id))
      continue
    result.set(row.kind + '|' + row.id, row)
  }
  return result
}

export function compare(previous, current) {
  const before = counted(previous),
    after = counted(current)
  const added = [],
    removed = [],
    changedSource = [],
    changes = {},
    lostEvidence = [],
    unknownSource = []
  for (const [key, row] of after) {
    const old = before.get(key)
    if (!old) {
      added.push(key)
      continue
    }
    if (row.source !== old.source || row.raw !== old.raw ||
        (row.sourceFingerprint && old.sourceFingerprint && row.sourceFingerprint !== old.sourceFingerprint)) {
      changedSource.push(key)
      continue
    }
    if (!row.sourceFingerprint || !old.sourceFingerprint) unknownSource.push(key)
    for (const axis of ['data', 'logic', 'ui', 'swf']) {
      const from = old[axis].status,
        to = row[axis].status
      if (from === to) continue
      const group = [row.kind, axis, from + '→' + to].join(' ')
      ;(changes[group] ??= []).push(row.id)
      if (from === 'met' || (from === 'partial' && to !== 'met')) lostEvidence.push(key + ' ' + axis)
    }
  }
  for (const key of before.keys()) if (!after.has(key)) removed.push(key)
  const oldManifest = previous.sourceManifest, newManifest = current.sourceManifest
  const changedSourceFiles = oldManifest && newManifest
    ? [...new Set([...Object.keys(oldManifest), ...Object.keys(newManifest)])].sort()
        .filter(file => oldManifest[file] !== newManifest[file])
    : null
  return { added, removed, changedSource, unknownSource, changedSourceFiles, changes, lostEvidence }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ref = process.argv[2] ?? 'HEAD'
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/~^-]*$/.test(ref)) throw Error('Expected a Git revision')
  const cwd = new URL('../../', import.meta.url)
  const previous = execFileSync('git', ['show', ref + ':web/audit/coverage-baseline.json'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const current = readFileSync(new URL('./coverage-baseline.json', import.meta.url))
  console.log(JSON.stringify(compare(JSON.parse(previous), JSON.parse(current)), null, 2))
}
