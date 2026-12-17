// Per-record source fingerprints allow comparisons even when labels and IDs stay unchanged.
// Linked definitions are not expanded recursively; a global input manifest flags those changes.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { rows } from './xml.mjs'
const digest = (s) => createHash('sha256').update(s).digest('hex')
const names = ['itemtypes','recipes','conditions','battlemoves','attackmodes','creatures','encounters','maps','encountertriggers','dmcplaces','treasuretable','ingredients']
const tables = Object.fromEntries(names.map(name => [name, rows(name)]))
const find = (table, key, value) => tables[table].find(row => String(row[key]) === String(value))
const item = key => tables.itemtypes.find(row => `${row.nGroupID}.${row.nSubgroupID}` === String(key))
const original = name => readFileSync(new URL(`../../src/${name}.as`, import.meta.url), 'utf8').replaceAll('\r\n','\n')
const sourceFor = (entry) => {
  const id = entry.id
  switch (entry.kind) {
    case 'item': case 'itemUse': case 'weapon': return item(id.split('@')[0])
    case 'creationChoice': return { item: item(id), table: find('treasuretable','id',entry.source.endsWith('587') ? 587 : 588), rules: original('GUIInventory') }
    case 'recipe': case 'reverseRecipe': return find('recipes','nID',id)
    case 'condition': case 'fatalFlag': return find('conditions','id',id)
    case 'battleMove': return find('battlemoves','id',id)
    case 'attackMode': return find('attackmodes','id',id)
    case 'creature': return find('creatures','id',id)
    case 'encounter': case 'fatalEncounter': return find('encounters','id',id)
    case 'response': return find('encounters','id',id.split(':')[0])
    case 'map': return find('maps','id',id)
    case 'trigger': return find('encountertriggers','id',id)
    case 'cityPlace': return find('dmcplaces','id',id)
    case 'behaviourMethod': case 'movementDecision': case 'battleDecision': return original('AICreature')
    case 'endingTarget': return { conditions: tables.conditions.filter(r => String(r.aEffects).includes('EndGame=' + id)), player: original('Player') }
    case 'terminal': return original('PlayState')
    default: throw Error('Unknown source unit ' + entry.kind)
  }
}
export function sourceFingerprint(entry) {
  const source = sourceFor(entry)
  if (source === undefined) throw Error('Missing source definition ' + entry.kind + '|' + entry.id)
  return digest(JSON.stringify(source))
}
export function sourceManifest() {
  const manifest = {}
  for (const [dir, extension] of [['data','xml'],['src','as']]) {
    const base = new URL(`../../${dir}/`, import.meta.url)
    for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.' + extension)) continue
      const full = entry.parentPath + '/' + entry.name
      const { relative } = path
      const name = relative(fileURLToPath(base), full).replaceAll('\\','/')
      manifest[dir + '/' + name] = digest(readFileSync(full, 'utf8').replaceAll('\r\n','\n'))
    }
  }
  return Object.fromEntries(Object.entries(manifest).sort(([a],[b]) => a.localeCompare(b, 'en')))
}
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
