import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
const inventory = JSON.parse(readFileSync(new URL('./source-inventory.json', import.meta.url)))
const baseline = JSON.parse(readFileSync(new URL('./coverage-baseline.json', import.meta.url)))
const content = JSON.parse(readFileSync(new URL('../src/content.json', import.meta.url)))
const review = JSON.parse(readFileSync(new URL('./reviewed-evidence.json', import.meta.url)))
const ids = (kind) => baseline.entries.filter(r => r.kind === kind)
const find = (kind, id) => ids(kind).find(r => r.id === String(id))
test('baseline is reproducible and is based on current inventory', () => {
  const directory = mkdtempSync(join(tmpdir(), 'neo-coverage-'))
  try {
    const path = join(directory, 'baseline.json')
    execFileSync(process.execPath, ['audit/build-coverage.mjs', path], { cwd: root, encoding:'utf8' })
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), baseline)
  } finally { rmSync(directory, { recursive:true, force:true }) }
})
test('every source row and response has a unique audit record', () => {
  const mapping = {item:'items',recipe:'recipes',condition:'conditions',battleMove:'battleMoves',attackMode:'attackModes',weapon:'weapons',creature:'creatures',encounter:'encounterRecords',map:'maps',trigger:'triggers',cityPlace:'cityPlaces'}
  for (const [kind, source] of Object.entries(mapping)) assert.equal(ids(kind).length,inventory[source].length,kind)
  const responses = inventory.encounterRecords.filter(e => e.id !== 1).reduce((n,e)=>n+e.responses.length,0)
  assert.equal(ids('response').length,responses)
  assert.equal(new Set(baseline.entries.map(e=>`${e.kind}|${e.id}`)).size, baseline.entries.length)
})
test('four evidence statuses account for every candidate without treating unknown as zero', () => {
  const valid = new Set(['met','partial','missing','unknown','not-applicable'])
  for (const row of baseline.entries) for (const col of ['data','logic','ui','swf']) {
    assert.ok(valid.has(row[col].status), `${row.kind} ${row.id} ${col}`)
    if (['met','partial','missing'].includes(row[col].status)) assert.ok(row[col].evidence, `${row.kind} ${row.id} ${col} missing evidence`)
  }
  for (const [kind,s] of Object.entries(baseline.summaries)) {
    if (s.candidateDenominator === null) continue
    for (const col of ['data','logic','ui','swf']) assert.equal(Object.values(s.status[col]).reduce((a,b)=>a+b,0),s.candidateDenominator,`${kind} ${col}`)
  }
})
test('sample evidence and missing classifications agree with generated data', () => {
  assert.ok(content.scavengingData.cargo['5.3'])
  assert.equal(content.items.water.definition,'98.1')
  assert.ok(content.field.skill.abilities['91.0'])
  assert.ok(content.campaign.nodes['2'].edges.some(e=>e.needs.includes('90.1')))
  assert.equal(content.crafting.plans['35'].output,'86.2')
  assert.ok(content.nutrition.food.some(e=>e.id === 2 && e.fatal))
  assert.equal(find('response','84:3').target,1753)
  assert.equal(find('response','84:3').data.status,'partial')
  assert.equal(find('response','84:5').data.status,'unknown')
  assert.ok(!content.campaign.nodes['2264'])
  assert.equal(find('encounter',2264).data.status,'unknown')
})
test('stated exclusions and unmeasured units stay explicit', () => {
  assert.deepEqual(baseline.exclusions,{ item:['0.0'], creature:['23'], encounter:['1'], trigger:['1'], condition:['1'] })
  assert.equal(baseline.summaries.behaviour.candidateDenominator,null)
  assert.equal(baseline.summaries.ending.candidateDenominator,null)
  assert.equal(baseline.summaries.response.candidateDenominator,4391)
  assert.ok(baseline.entries.every(e=>e.swf.status==='unknown'))
})

test('generated summary agrees with the coverage baseline', () => {
  execFileSync(process.execPath, ['audit/render-summary.mjs', '--check'], { cwd:root, encoding:'utf8' })
})

test('every reviewed status is retained and evidence paths resolve', () => {
  const allowed = new Set(['data','logic','ui','swf'])
  for (const [key, columns] of Object.entries(review)) {
    const split = key.indexOf('|')
    const row = find(key.slice(0, split), key.slice(split + 1))
    assert.ok(row, key)
    for (const [column, value] of Object.entries(columns)) {
      assert.ok(allowed.has(column), key)
      assert.deepEqual(row[column], value, `${key} ${column}`)
      const evidencePath = value.evidence.split(':')[0]
      assert.ok(readFileSync(new URL(`../../${evidencePath}`, import.meta.url)).length, evidencePath)
    }
  }
})
