// Inventory of source records and selected generated-data fields. This does not
// classify gameplay, reachability, or original-SWF equivalence.
import { readFileSync, writeFileSync } from 'node:fs'
import { XMLParser } from 'fast-xml-parser'
const parser = new XMLParser({ ignoreAttributes: false, processEntities: false })
const content = JSON.parse(readFileSync(new URL('../src/content.json', import.meta.url)))
function rows(name) {
  const file = new URL(`../../data/${name}.xml`, import.meta.url)
  const tables = parser.parse(readFileSync(file, 'utf8')).pma_xml_export.database.table
  return tables.map(t => Object.fromEntries(t.column.map(c => [c['@_name'], c['#text'] ?? ''])))
}
const names = ['itemtypes', 'recipes', 'conditions', 'battlemoves', 'attackmodes', 'creatures', 'encounters', 'maps', 'encountertriggers', 'dmcplaces']
const counts = Object.fromEntries(names.map(name => [name, rows(name).length]))
const items = rows('itemtypes').map(r => {
  const key = `${r.nGroupID}.${r.nSubgroupID}`
  const basic = Object.entries(content.items).filter(([, v]) => v.definition === key).map(([k]) => k)
  return { id: r.id, key, name: r.strName, description: r.strDesc, basic, cargo: key in content.scavengingData.cargo, price: key in content.commerce.prices }
})
const encounters = rows('encounters').map(r => {
  const node = content.campaign.nodes[r.id]
  const sourceResponses = String(r.aResponses ?? '')
  const responses = sourceResponses.split(',').filter(entry => entry.includes('=')).map(entry => {
    const [needs, result] = entry.split('=')
    const [rawTarget, rawWeight] = result.split('x')
    const target = Number(rawTarget)
    const reason = target === Number(r.id) ? 'self' : target !== 1 && !(target in content.campaign.nodes) ? 'target-not-generated' : 'included-by-target'
    return { source: entry, needs, target, weight: Number(rawWeight), reason }
  })
  return { id: r.id, name: r.strName, preconditions: r.aPreConditions, conditions: r.aConditions, encounterType: r.nType, price: r.fPrice, treasure: r.nTreasureID, generated: !!node, sourceResponses, generatedEdges: node?.edges.length ?? null, responses }

})
// Presence of selected generated projections is intentionally separate from
// the four evidence-based coverage statuses in the hand-reviewed register.
const recipes = rows('recipes').map(r => ({
  id: r.nID, name: r.strName, tools: r.strTools, consumed: r.strConsumed,
  destroyed: r.strDestroyed, treasure: r.nTreasureID, hours: r.fHours,
  generatedPlan: Object.hasOwn(content.crafting.plans, String(r.nID)),
}))
const battleMoves = rows('battlemoves').map(r => ({
  id: r.id, name: r.strName, generatedProjection: Object.hasOwn(content.combatData.actions, String(r.id)),
  sourcePreconditions: r.vUsPreConditions, targetPreconditions: r.vThemPreConditions,
  successEffects: r.vUsConditions, targetEffects: r.vThemConditions,
}))
const attackModes = rows('attackmodes').map(r => ({
  id: r.id, name: r.strName, generatedProjection: Object.hasOwn(content.combatData.attacks, String(r.id)),
  penetration: r.nPenetration, attackerConditions: r.vAttackerConditions, chargeProfiles: r.strChargeProfiles,
}))
const creatures = rows('creatures').map(r => ({
  id: r.id, name: r.strName, baseConditions: r.vBaseConditions,
  generatedProjection: Object.hasOwn(content.wildlife.types, String(r.id)),
}))
const conditions = rows('conditions').map(r => {
  const key = String(r.id)
  const sources = []
  if (Object.hasOwn(content.campaign.effects, key)) sources.push('campaign.effects')
  if (Object.hasOwn(content.nutrition.illness, key)) sources.push('nutrition.illness')
  if (Object.hasOwn(content.wearEffects, key)) sources.push('wearEffects')
  for (const type of ['food', 'water'])
    if (content.nutrition[type].some(v => v.id === r.id)) sources.push(`nutrition.${type}`)
  if (Object.values(content.nutrition.uses).some(v => v.id === r.id)) sources.push('nutrition.uses')
  return { id: r.id, name: r.strName, fields: r.aFieldNames, modifiers: r.aModifiers,
    effects: r.aEffects, next: r.vIDNext, duration: r.fDuration, fatal: !!r.bFatal,
    selectedGeneratedFields: sources }
})
const maps = rows('maps').map(r => {
  const lines = String(r.strDef).trim().split(/\r?\n/)
  return { id: r.id, name: r.strName, rows: lines.length,
    widths: [...new Set(lines.map(line => line.split(',').length))],
    selectedMichiganSource: r.id === 2 }
})
const triggers = rows('encountertriggers').map(r => ({
  id: r.id, name: r.strName, encounter: r.nEncounterID, chance: r.fChance,
  unique: !!r.bUnique, locationBased: !!r.bLocBased, area: r.aArea,
  terrainBased: !!r.bHexBased, terrain: r.aHexTypes, dateBased: !!r.bDateBased,
  dateMin: r.dateMin, dateMax: r.dateMax,
  selectedFixedTrigger: content.campaign.triggers.some(t => t.id === r.nEncounterID),
  selectedRandomRoot: content.campaign.roots.includes(r.nEncounterID),
}))
const cityPlaces = rows('dmcplaces').map(r => ({
  id: r.id, encounter: r.nEncounterID, image: r.strImg, x: r.nX, y: r.nY,
  selectedPlaceMenu: content.detroit.places.some(p => p.id === r.nEncounterID),
  generatedStoryNode: Object.hasOwn(content.campaign.nodes, String(r.nEncounterID)),
}))
// EndGame effects identify live-ending targets. Multiple source conditions can
// point to the same target, and death has a separate condition-driven route.
const endingConditions = conditions.flatMap(c => String(c.effects ?? '').split(';').flatMap(effect => {
  const match = /^EndGame=(\d+)$/.exec(effect.trim())
  return match ? [{ condition: c.id, target: Number(match[1]) }] : []
}))
const endings = [...new Set(endingConditions.map(e => e.target))].map(target => ({
  target, conditions: endingConditions.filter(e => e.target === target).map(e => e.condition),
  encounter: encounters.find(e => e.id === target)?.name ?? null,
  directSources: encounters.filter(e => String(e.conditions ?? '').split(',').some(c => endingConditions.some(e => e.target === target && e.condition === Number(c)))).map(e => e.id),
  generatedNode: Object.hasOwn(content.campaign.nodes, String(target)),
}))
const fatalConditions = conditions.filter(c => c.fatal).map(c => ({
  id: c.id, name: c.name,
  directEncounters: encounters.filter(e => String(e.conditions ?? '').split(',').some(id => Number(id) === c.id)).map(e => e.id),
}))
const weapons = rows('itemtypes').filter(r => String(r.aAttackModes ?? '').trim()).map(r => {
  const key = `${r.nGroupID}.${r.nSubgroupID}`
  return { id: r.id, key, name: r.strName, attackModes: r.aAttackModes,
    generatedWeapon: Object.hasOwn(content.combatData.weapons, key) }
})
function duplicates(values) {
  const counts = new Map()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return Object.fromEntries([...counts].filter(([, n]) => n > 1))
}
const report = {
  note: 'Raw XML records and generated data presence only. Neither valid-definition denominators nor coverage.',
  counts,
  itemKeys: { unique: new Set(items.map(x => x.key)).size, duplicates: duplicates(items.map(x => x.key)), cargo: items.filter(x => x.cargo).length, basic: items.filter(x => x.basic.length).length, either: items.filter(x => x.cargo || x.basic.length).length, prices: items.filter(x => x.price).length },
  encounters: { uniqueIds: new Set(encounters.map(x => String(x.id))).size, duplicateIds: duplicates(encounters.map(x => String(x.id))), generated: encounters.filter(x => x.generated).length },
  omittedTargets: encounters.filter(x => x.generated).flatMap(x => x.responses.filter(r => r.reason === 'target-not-generated').map(r => ({ sourceId: x.id, sourceName: x.name, ...r }))),
  recipes, battleMoves, attackModes, creatures, weapons, conditions, maps, triggers, cityPlaces, endings, fatalConditions,
  items, encounterRecords: encounters,
}
const output = process.argv[2]
if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify({counts, itemKeys: report.itemKeys, encounters: report.encounters, omittedTargetEdges: report.omittedTargets.length, omittedSourceNodes: new Set(report.omittedTargets.map(x => x.sourceId)).size, projections: { recipes: recipes.filter(x => x.generatedPlan).length, battleMoves: battleMoves.filter(x => x.generatedProjection).length, attackModes: attackModes.filter(x => x.generatedProjection).length, creatures: creatures.filter(x => x.generatedProjection).length, weaponRecords: weapons.length, weapons: weapons.filter(x => x.generatedWeapon).length, conditionSelected: conditions.filter(x => x.selectedGeneratedFields.length).length, fixedTriggerRows: triggers.filter(x => x.selectedFixedTrigger).length, randomRootRows: triggers.filter(x => x.selectedRandomRoot).length, cityMenuRows: cityPlaces.filter(x => x.selectedPlaceMenu).length, endGameTargets: endings.length }}, null, 2))
