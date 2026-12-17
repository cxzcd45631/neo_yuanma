import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rows } from './xml.mjs'
import { decode, matchEdges } from './response-audit.mjs'
import { hasProof } from './opening-proof.mjs'
const root = fileURLToPath(new URL('../', import.meta.url))
const inventory = JSON.parse(readFileSync(new URL('./source-inventory.json', import.meta.url)))
const baseline = JSON.parse(readFileSync(new URL('./coverage-baseline.json', import.meta.url)))
const content = JSON.parse(readFileSync(new URL('../src/content.json', import.meta.url)))
const review = JSON.parse(readFileSync(new URL('./reviewed-evidence.json', import.meta.url)))
const ids = (kind) => baseline.entries.filter((r) => r.kind === kind)
const find = (kind, id) => ids(kind).find((r) => r.id === String(id))
test('baseline is reproducible and is based on current inventory', () => {
  const directory = mkdtempSync(join(tmpdir(), 'neo-coverage-'))
  try {
    const path = join(directory, 'baseline.json')
    execFileSync(process.execPath, ['audit/build-coverage.mjs', path], { cwd: root, encoding: 'utf8' })
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), baseline)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
test('every source row and response has a unique audit record', () => {
  const mapping = {
    item: 'items',
    recipe: 'recipes',
    condition: 'conditions',
    battleMove: 'battleMoves',
    attackMode: 'attackModes',
    weapon: 'weapons',
    creature: 'creatures',
    encounter: 'encounterRecords',
    map: 'maps',
    trigger: 'triggers',
    cityPlace: 'cityPlaces',
  }
  for (const [kind, source] of Object.entries(mapping))
    assert.equal(ids(kind).length, inventory[source].length, kind)
  const responses = inventory.encounterRecords
    .filter((e) => e.id !== 1)
    .reduce((n, e) => n + e.responses.length, 0)
  assert.equal(ids('response').length, responses)
  assert.equal(new Set(baseline.entries.map((e) => `${e.kind}|${e.id}`)).size, baseline.entries.length)
})
test('four evidence statuses account for every candidate without treating unknown as zero', () => {
  const valid = new Set(['met', 'partial', 'missing', 'unknown', 'not-applicable'])
  for (const row of baseline.entries)
    for (const col of ['data', 'logic', 'ui', 'swf']) {
      assert.ok(valid.has(row[col].status), `${row.kind} ${row.id} ${col}`)
      if (['met', 'partial', 'missing'].includes(row[col].status))
        assert.ok(row[col].evidence, `${row.kind} ${row.id} ${col} missing evidence`)
    }
  for (const [kind, s] of Object.entries(baseline.summaries)) {
    if (s.candidateDenominator === null) continue
    for (const col of ['data', 'logic', 'ui', 'swf'])
      assert.equal(
        Object.values(s.status[col]).reduce((a, b) => a + b, 0),
        s.candidateDenominator,
        `${kind} ${col}`,
      )
  }
})
test('sample evidence and missing classifications agree with generated data', () => {
  assert.ok(content.scavengingData.cargo['5.3'])
  assert.equal(content.items.water.definition, '98.1')
  assert.ok(content.field.skill.abilities['91.0'])
  assert.ok(content.campaign.nodes['2'].edges.some((e) => e.needs.includes('90.1')))
  assert.equal(content.crafting.plans['35'].output, '86.2')
  assert.ok(content.nutrition.food.some((e) => e.id === 2 && e.fatal))
  assert.equal(find('response', '84:3').target, 1753)
  assert.equal(find('response', '84:3').data.status, 'missing')
  assert.equal(find('response', '84:5').data.status, 'unknown')
  assert.ok(!content.campaign.nodes['2264'])
  assert.equal(find('encounter', 2264).data.status, 'unknown')
})
test('stated exclusions and unmeasured units stay explicit', () => {
  assert.deepEqual(baseline.exclusions, {
    item: ['0.0'],
    creature: ['23'],
    encounter: ['1'],
    trigger: ['1'],
    condition: ['1'],
  })
  assert.equal(baseline.summaries.behaviour.candidateDenominator, null)
  assert.equal(baseline.summaries.ending.candidateDenominator, null)
  assert.equal(baseline.summaries.response.candidateDenominator, 4391)
  assert.ok(baseline.entries.every((e) => e.swf.status === 'unknown'))
})

test('generated summary agrees with the coverage baseline', () => {
  execFileSync(process.execPath, ['audit/render-summary.mjs', '--check'], { cwd: root, encoding: 'utf8' })
})

test('every reviewed status is retained and evidence paths resolve', () => {
  const allowed = new Set(['data', 'logic', 'ui', 'swf'])
  for (const [key, columns] of Object.entries(review)) {
    const split = key.indexOf('|')
    const row = find(key.slice(0, split), key.slice(split + 1))
    assert.ok(row, key)
    for (const [column, value] of Object.entries(columns)) {
      assert.ok(allowed.has(column), key)
      assert.deepEqual(
        column === 'ui' && row.previousUI ? row.previousUI : row[column],
        value,
        `${key} ${column}`,
      )
      const evidencePath = value.evidence.split(':')[0]
      assert.ok(readFileSync(new URL(`../../${evidencePath}`, import.meta.url)).length, evidencePath)
    }
  }
})

test('excluded rows are still identifiable placeholders or the player', () => {
  assert.equal(find('item', '0.0').label, '空白')
  assert.equal(rows('treasuretable').find((r) => r.id === 3).aTreasures, '0.0x0.0x0')
  const blank = inventory.conditions.find((c) => c.id === 1)
  assert.ok(!blank.fields && !blank.effects && !blank.fatal && !blank.next)
  const empty = inventory.triggers.find((c) => c.id === 1)
  assert.equal(empty.chance, 0)
  assert.equal(empty.encounter, 1)
  assert.equal(find('creature', 23).classification, 'player-excluded')
  assert.equal(find('encounter', 1).classification, 'null-encounter-excluded')
  assert.deepEqual(baseline.details.itemClasses, {
    'other-definition': 373,
    proxy: 131,
    creation: 22,
    'other-skill-trait': 10,
    blank: 1,
  })
  assert.ok(
    rows('itemtypes')
      .filter((r) => r.nGroupID === 90)
      .every((r) => r.vProperties === 86),
  )
  assert.deepEqual(baseline.details.sharedCityCoordinates, { '162,267': [4, 5, 6] })
})

test('starting choices agree with DM, both tables and the signed point costs', () => {
  const dm = readFileSync(new URL('../../src/DM.as', import.meta.url), 'utf8')
  assert.match(dm, /UpdateSkillItems\(DataHandler.GetTreasure\(587\).*DataHandler.GetTreasure\(588\)/)
  const choices = ids('creationChoice')
  assert.deepEqual(choices.map((r) => r.id).sort(), Object.keys(content.field.skill.abilities).sort())
  assert.equal(choices.length, 22)
  assert.equal(choices.filter((r) => r.cost < 0).length, 6)
  assert.equal(choices.filter((r) => r.excludes).length, 10)
  assert.ok(!find('creationChoice', '91.10'))
  assert.equal(find('creationChoice', '91.8').excludes, '96.2')
  assert.equal(find('creationChoice', '96.2').cost, -4)
  assert.ok(choices.every((r) => [r.data, r.logic, r.ui].every((x) => x.status === 'met')))
  assert.notEqual(find('item', '91.2').logic.status, 'met')
})

test('use slots preserve ordered and negative effects and do not collapse aliases', () => {
  const source = rows('itemtypes').filter((i) => i.vUseSlots)
  assert.equal(source.length, 75)
  assert.equal(ids('itemUse').length, 166)
  for (const x of source)
    for (const slot of String(x.vUseSlots).split(',')) {
      const r = find('itemUse', x.nGroupID + '.' + x.nSubgroupID + '@' + slot)
      assert.deepEqual(
        r.ids,
        String(x.aUseConditions)
          .split(',')
          .filter((s) => s.startsWith(slot + '='))
          .map((s) => Number(s.split('=')[1])),
      )
    }
  assert.deepEqual(find('itemUse', '25.4@211').ids, [])
  assert.equal(find('itemUse', '98.1@211').alias, 'water')
  assert.equal(find('itemUse', '98.2@211').alias, 'dirty')
  assert.deepEqual(find('itemUse', '101.9@211').ids, [48, 83])
  assert.equal(find('itemUse', '101.0@211').alias, 'food')
  assert.equal(find('itemUse', '32.1@211'), undefined)
})

test('forward and reverse recipes have separate registration and data checks', () => {
  const reverse = rows('recipes').filter((r) => r.nReverse)
  assert.equal(reverse.length, 45)
  assert.equal(reverse.filter((r) => r.nReverse === 2).length, 20)
  assert.deepEqual(
    ids('reverseRecipe').map((r) => [Number(r.id), r.reverse]),
    reverse.map((r) => [r.nID, r.nReverse]),
  )
  assert.deepEqual(
    ids('reverseRecipe')
      .filter((r) => r.logic.status === 'partial')
      .map((r) => r.id),
    ['18', '19', '35'],
  )
  assert.equal(find('reverseRecipe', 15).data.status, 'partial')
  assert.equal(find('reverseRecipe', 15).logic.status, 'missing')
  assert.equal(find('recipe', 3).data.status, 'missing')
  assert.equal(baseline.summaries.recipe.status.logic.missing, 85)
  assert.deepEqual(baseline.details.sharedRecipeNames['分析过的水'], [79, 80, 81, 82])
})

test('order, multiplicity, quantity, weights and charges cannot pass by destination alone', () => {
  const a = { needs: ['91.0'], dest: 3, weight: 1 }
  const b = { needs: ['90.1'], dest: 3, weight: 0.25 }
  const run = (raw, edges) =>
    matchEdges({ id: 2, responses: raw.map((source) => ({ source })) }, { edges }, { 3: {} }).map(
      (r) => r.reason,
    )
  const raw = ['91.0x1=3x1x0x0x0', '90.1x1=3x0.25x0x0x0']
  assert.deepEqual(run(raw, [a, b]), ['matched', 'matched'])
  assert.deepEqual(run(raw, [b, a]), ['mismatch', 'mismatch'])
  assert.deepEqual(run(raw, [a, { ...b, weight: 1 }]), ['matched', 'mismatch'])
  assert.deepEqual(run([raw[0], raw[0]], [a]), ['matched', 'mismatch'])
  assert.throws(() => run([raw[0]], [a, a]), /Unaccounted/)
  assert.deepEqual(run(['91.0x2=3x1x0x0x0'], [a]), ['lossy'])
  assert.deepEqual(run(['91.0x1=3x1x0x0.1x0'], [a]), ['lossy'])
  assert.throws(() => decode('=3xNaNx0x0x0'), /Invalid/)
})

test('account for every ordered edge, including duplicate, self, exit and unresolved requirements', () => {
  assert.deepEqual(baseline.details.responseClasses, {
    matched: 1149,
    self: 130,
    outside: 3039,
    target: 69,
    requirement: 4,
  })
  assert.deepEqual(Object.values(baseline.details.duplicateResponses), [
    ['1127:1', '1127:2'],
    ['1653:1', '1653:2'],
  ])
  assert.deepEqual(baseline.details.graph.disconnected, [])
  assert.deepEqual(baseline.details.graph.fieldMismatches, [])
  assert.equal(baseline.details.graph.reachable, 718)
  assert.deepEqual(baseline.details.unprobed, [])
  assert.equal(find('response', '938:3').data.status, 'partial')
  assert.equal(find('response', '938:3').logic.status, 'unknown')
  assert.equal(find('response', '555:1').logic.status, 'partial')
  assert.equal(find('response', '1912:4').logic.status, 'partial')
  assert.equal(find('response', '1912:4').ui.status, 'unknown')
  assert.equal(find('response', '2:12').classification, 'self')
  const exits = ids('response').filter((e) => e.logic.status === 'met')
  assert.equal(exits.length, 35)
  assert.ok(
    exits.every((e) => e.raw === '=1x1x0x0x0' && find('encounter', e.id.split(':')[0]).data.status === 'met'),
  )
})

test('only successful fresh-start replay paths receive UI credit', () => {
  assert.ok(hasProof(), 'Replay the current build with npm run audit:ui')
  const paths = JSON.parse(readFileSync(new URL('./openings.json', import.meta.url)))
  const visited = new Set(paths.flatMap(([, p]) => p.slice(0, -1).map((s, i) => s + ' → ' + p[i + 1])))
  const confirmed = ids('response').filter((r) => r.ui.status === 'met')
  assert.equal(baseline.details.browserRoutes, 12)
  assert.equal(confirmed.length, 39)
  assert.deepEqual(confirmed.map((r) => r.label).sort(), [...visited].sort())
  assert.equal(confirmed.filter((e) => e.id.startsWith('2:')).length, 11)
  assert.equal(find('response', '2:3').previousUI.status, 'partial')
  assert.equal(find('encounter', 555).ui.status, 'unknown')
})

test('combat fixtures and Move branches stay distinct from UI and full NPC behaviour', () => {
  for (const [kind, n] of Object.entries({ battleMove: 10, attackMode: 15, weapon: 9, creature: 27 })) {
    assert.equal(baseline.summaries[kind].status.logic.partial, n)
    assert.ok(ids(kind).every((e) => e.ui.status === 'unknown'))
  }
  assert.equal(ids('movementDecision').length, 12)
  assert.equal(find('movementDecision', 'returnLoot').logic.status, 'missing')
  assert.equal(find('movementDecision', 'tracks').logic.status, 'partial')
  assert.equal(ids('fatalFlag').length, 49)
  assert.equal(baseline.summaries.fatalFlag.status.data.met, 12)
  assert.ok(find('fatalFlag', 112).directEncounters.includes(1766))
  assert.equal(find('fatalFlag', 112).data.status, 'unknown')
})
