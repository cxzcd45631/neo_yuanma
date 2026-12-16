import { readFileSync, writeFileSync } from 'node:fs'
import { XMLParser } from 'fast-xml-parser'
const parser = new XMLParser({
  ignoreAttributes: false,
  processEntities: false,
})
function rows(table) {
  const source = readFileSync('../data/' + table + '.xml', 'utf8')
  const tables = parser.parse(source).pma_xml_export.database.table
  return Object.fromEntries(
    tables.map((t) => {
      const row = Object.fromEntries(
        t.column.map((c) => [c['@_name'], c['#text']]),
      )
      return [row.id ?? row.strName, row]
    }),
  )
}
const hex = rows('hextypes')
const item = rows('itemtypes')
const terrains = Object.fromEntries(
  Object.entries(hex).map(([id, r]) => [
    id,
    {
      name: r.strName,
      cost: r.nTerrainCost,
      passable: !!r.bPassable,
      light: r.vLightLevels.split(',').map(Number),
      blocksSight: r.nVizLimiter !== 0,
      visionBonus: r.nVizIncrease,
    },
  ]),
)
const items = Object.fromEntries(
  Object.entries({ food: 4, water: 36, parts: 89, kit: 216 }).map(
    ([key, id]) => {
      const r = item[id]
      return [
        key,
        {
          id,
          name: key === 'water' ? r.strDesc : r.strName,
          description: r.strDescAlt || r.strDesc,
          weight: r.fWeight,
        },
      ]
    },
  ),
)
const vars = rows('gamevars')
const startDate = Object.fromEntries(
  ['Year', 'Month', 'Day', 'Hour'].map((key) => [
    key,
    Number(vars['nStartDate' + key].strValue),
  ]),
)
// Player.as constructs the player from creature 23. Its two barefoot entries
// apply one movement penalty because condition 210 is not stackable.
const player = rows('creatures')[23]
const conditions = rows('conditions')
function movesModifier(id) {
  const c = conditions[id]
  const i = c.aFieldNames.split(',').indexOf('fMovesPerTurnModifier')
  if (i < 0) throw new Error('Missing movement modifier for condition ' + id)
  return Number(String(c.aModifiers).split(',')[i])
}
const bareFeet = player.vBaseConditions
  .split(',')
  .filter((entry) => entry === '210=1').length
const movement = {
  base: player.nMovesPerTurn,
  barefoot:
    movesModifier(210) *
    (conditions[210].bStackable ? bareFeet : Math.min(1, bareFeet)),
  dark: movesModifier(109),
}
if (
  Object.values(terrains).some(
    (t) => t.light.length !== 6 || !t.light.every(Number.isFinite),
  ) ||
  ![...Object.values(startDate), ...Object.values(movement)].every(
    Number.isFinite,
  )
)
  throw new Error('Invalid game clock, movement or lighting data')
writeFileSync(
  'src/content.json',
  JSON.stringify({ terrains, items, startDate, movement }, null, 2),
)
