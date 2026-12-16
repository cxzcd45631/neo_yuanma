import { readFileSync, writeFileSync } from 'node:fs'
import { XMLParser } from 'fast-xml-parser'
const parser = new XMLParser({
  ignoreAttributes: false,
  processEntities: false,
})
function rows(table, primary = 'id') {
  const source = readFileSync('../data/' + table + '.xml', 'utf8')
  const tables = parser.parse(source).pma_xml_export.database.table
  return Object.fromEntries(
    tables.map((t) => {
      const row = Object.fromEntries(
        t.column.map((c) => [c['@_name'], c['#text']]),
      )
      return [row[primary] ?? row.strName, row]
    }),
  )
}
const hex = rows('hextypes')
const item = rows('itemtypes')
const camps = rows('camptypes')
const terrains = Object.fromEntries(
  Object.entries(hex).map(([id, r]) => [
    id,
    {
      name: r.strName,
      cost: r.nTerrainCost,
      groundTable: r.nTreasureID,
      campTable: r.nDefaultCampID,
      campLimit: r.nCampItems,
      initialTable: r.nScavengeInitialID,
      hourlyTable: r.nScavengeItemsIDPerHour,
      passable: !!r.bPassable,
      light: r.vLightLevels.split(',').map(Number),
      blocksSight: r.nVizLimiter !== 0,
      visionBonus: r.nVizIncrease,
    },
  ]),
)
// GUIInventorySlot.nCapacityPixel is 10 at 1x. Use the packed sprite.
const formats = rows('containertypes')
function container(id) {
  const row = item[id]
  const [width, height] = row.aCapacities.split('x').map(Number)
  const accepts = row.aContentIDs.split(',').map(Number)
  if (!accepts.every((n) => formats[n]) || !(width > 0 && height > 0))
    throw new Error('Invalid container ' + id)
  return { id, width, height, accepts, weight: row.fWeight }
}
const pack = container(42)
const bottle = container(35)
function footprint(row) {
  const image = row.vImageList.split(',')[0]
  const png = readFileSync('../img/' + image)
  const width = png.readUInt32BE(16) / 10
  const height = png.readUInt32BE(20) / 10
  if (![width, height].every((n) => Number.isInteger(n) && n > 0))
    throw new Error('Invalid dimensions for ' + image)
  return { width, height, format: row.nFormatID }
}
const items = Object.fromEntries(
  Object.entries({ food: 4, water: 36, parts: 89, kit: 216 }).map(
    ([key, id]) => {
      const r = item[id]
      const size = footprint(r)
      const outer = key === 'water' ? footprint(item[bottle.id]) : size
      if (
        key === 'water' &&
        (!bottle.accepts.includes(size.format) ||
          size.width > bottle.width ||
          size.height > bottle.height)
      )
        throw new Error('Water does not fit bottle')
      if (
        !pack.accepts.includes(outer.format) ||
        !Number.isInteger(r.nStackLimit) ||
        r.nStackLimit < 1
      )
        throw new Error('Invalid pack item ' + id)
      return [
        key,
        {
          id,
          definition: r.nGroupID + '.' + r.nSubgroupID,
          limit: r.nStackLimit,
          ignoreSubgroup: String(r.vProperties).split(',').includes('88'),
          format: size.format,
          outer,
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
// GUIInventory and AICreature both use slots 2/3 (feet), 4 (legs)
// and 11 (torso). Hand slots on the same items do not apply clothing effects.
const clothes = {}
const pockets = {}
const garmentImages = {}
const wearEffects = {}
function importContainer(row, definition) {
  if (row.nStackLimit !== 1)
    throw new Error('Stackable container ' + definition)
  const [empty, full] = row.vImageUsage.split(',').map(Number)
  const png = readFileSync('../img/' + row.vImageList.split(',')[full])
  const width = png.readUInt32BE(16) / 10
  const height = png.readUInt32BE(20) / 10
  if (!Number.isInteger(width) || !Number.isInteger(height))
    throw new Error('Invalid filled container ' + definition)
  pockets[definition] = {
    ...container(row.id),
    filled: { width, height, format: row.nFormatID },
    image:
      empty === full ? '' : 'data:image/png;base64,' + png.toString('base64'),
  }
}
// Ordinary storage only. Equipment sockets, liquids and food have separate rules.
const portableContainers = new Set(['5.3', '5.4', '27.0'])
function clothing(row, definition) {
  const slots = String(row.vEquipSlots)
    .split(',')
    .map((v) => Number(v.split('=')[0]))
    .filter((n) => [2, 3, 4, 11].includes(n))
  if (!slots.length) return false
  if (row.nStackLimit !== 1 || row.bSocketLocked)
    throw new Error('Unsupported garment ' + definition)
  // Every wearable slot in these tables points at image zero.
  if (
    String(row.vEquipSlots)
      .split(',')
      .some((v) => {
        const [slot, index] = v.split('=').map(Number)
        return slots.includes(slot) && index !== 0
      })
  )
    throw new Error('Unsupported worn image ' + definition)
  const conditionsBySlot = String(row.aEquipConditions)
    .split(',')
    .map((v) => v.split('=').map(Number))
  const image = row.vImageList.split(',')[0]
  garmentImages[image] ??=
    'data:image/png;base64,' +
    readFileSync('../img/' + image).toString('base64')
  if (row.aCapacities) importContainer(row, definition)
  clothes[definition] = {
    image,
    mirrored: !!row.bMirrored,
    depth: row.nSlotDepth,
    slots: slots.map((slot) => {
      const ids = conditionsBySlot
        .filter(([n]) => n === slot)
        .map(([, id]) => id)
      for (const id of ids) {
        if (id === -210) continue
        if (!conditions[id]) throw new Error('Unknown wear effect ' + id)
        wearEffects[id] = {
          stackable: !!conditions[id].bStackable,
          ...bounds(id),
          insulation: modifier(id, 'BodyInsulation'),
        }
      }
      return { slot, ids }
    }),
  }
  return true
}
// DataHandler.ParseTreasureTypes: independent groups, cumulative alternatives.
// Only traverse tables used by terrain and encounters on this web map.
function scavenging() {
  const tables = rows('treasuretable')
  const encounters = rows('encounters')
  const byDefinition = new Map(
    Object.values(item).map((r) => [r.nGroupID + '.' + r.nSubgroupID, r]),
  )
  const groups = {},
    labels = {},
    sites = {}
  const visiting = new Set()
  function visit(id) {
    if (groups[id]) return
    if (visiting.has(id) || !tables[id])
      throw new Error('Bad treasure reference ' + id)
    visiting.add(id)
    groups[id] = tables[id].aTreasures.split(',').map((group) =>
      group.split('|').map((entry) => {
        const [ref, probability, amount] = entry.split('x')
        const [min, max = min] = amount.split('-').map(Number)
        const chance = Number(probability)
        if (
          !Number.isFinite(chance) ||
          chance < 0 ||
          !Number.isInteger(min) ||
          !Number.isInteger(max) ||
          min < 0 ||
          max < min
        )
          throw new Error('Bad treasure amount ' + entry)
        if (ref.includes('.')) {
          const r = byDefinition.get(ref)
          if (ref.startsWith('12.')) {
            if (!camps[ref.slice(3)]) throw new Error('Unknown camp ' + ref)
          } else {
            if (!r) throw new Error('Unknown item ' + ref)
            labels[ref] = r.strDesc || r.strName
          }
        } else visit(Number(ref))
        return { ref, chance, min, max }
      }),
    )
    visiting.delete(id)
  }
  for (const id of [4, 5, 6, 9, 12, 28]) {
    const t = terrains[id]
    for (const table of [
      t.groundTable,
      t.initialTable,
      t.hourlyTable,
      t.campTable,
    ])
      visit(table)
  }
  // Cans may be empty (suppressed contents), nested with soup,
  // or roll its own contents on item creation.
  const contents = item[items.food.id].nTreasureID
  visit(contents)
  const bottleContents = item[bottle.id].nTreasureID
  visit(bottleContents)
  const responses = encounters[42].aResponses.split(',')
  for (const key of Object.keys(labels).filter((k) => k.startsWith('103.'))) {
    const response = responses.find((s) => s.startsWith(key + 'x1='))
    const id = Number(response.split('=')[1].split('x')[0])
    const r = encounters[id]
    const loot = r.nType === 1 ? Number(String(r.vLoot).split(',')[0]) : null
    if (loot !== null) visit(loot)
    sites[key] = {
      id,
      name: labels[key],
      image: r.strImg,
      loot,
      chance: r.fLootChance,
      accident: r.fAccidentChance,
      alert: r.fCreatureChance,
      accidents: String(r.vAccidents ?? '')
        .split(',')
        .filter((v) => v && v !== '1')
        .map((v) => encounters[v].strName),
    }
  }
  // Current clothing tables have fixed, non-degrading components. AS3
  // returns those components in addition to the selected breakage table.
  function remnants(table) {
    visit(table)
    return groups[table].flatMap((group) => {
      const [part] = group
      if (group.length !== 1 || tables[table].bNested)
        throw new Error('Unsupported replacement table ' + table)
      if (part.ref === '0.0' && !part.chance) return []
      const row = byDefinition.get(part.ref)
      if (
        !row ||
        part.chance !== 1 ||
        part.max !== part.min ||
        row.fDurability !== 1 ||
        row.fEquipDegradePerHour ||
        row.fDegradePerHour ||
        row.fDegradePerUse
      )
        throw new Error('Unsupported garment component ' + part.ref)
      return [{ item: part.ref, count: part.min }]
    })
  }
  for (const key of Object.keys(labels)) {
    const row = byDefinition.get(key)
    if (!clothing(row, key)) continue
    if (
      row.fDurability !== 1 ||
      row.fDegradePerHour !== 0 ||
      !(row.fEquipDegradePerHour > 0)
    )
      throw new Error('Unsupported garment durability ' + key)
    const [hourly, broken] = row.vDegradeTreasureIDs.split(',').map(Number)
    const components = remnants(row.nComponentID)
    Object.assign(clothes[key], {
      durability: row.fDurability,
      wear: row.fEquipDegradePerHour,
      replacements: [hourly, broken].map((id) => [
        ...remnants(id),
        ...components,
      ]),
    })
  }
  const suppressed = Object.keys(groups)
    .filter((id) => tables[id].bSuppress)
    .map(Number)
  function nestedTables(shell, contents, count) {
    return Object.keys(groups)
      .filter((id) => {
        const entries = groups[id]
        return (
          tables[id].bNested &&
          entries.length === 2 &&
          [shell, contents].every((ref, i) => {
            const [entry] = entries[i]
            const n = i === 0 ? 1 : count
            return (
              entries[i].length === 1 &&
              entry.ref === ref &&
              entry.chance === 1 &&
              entry.min === n &&
              entry.max === n
            )
          })
        )
      })
      .map(Number)
  }
  const soupCans = nestedTables('32.1', '101.0', 1)
  const filledBottles = nestedTables('11.4', '98.1', 2)
  const c = conditions[99]
  if (c.aFieldNames !== 'm_fMovesLeft' || c.aModifiers >= 0)
    throw new Error('Invalid scavenging AP cost')
  // Carry ordinary finds only when their format and unrotated footprint
  // are supported. Specialized items remain on the ground under their ID.
  labels['87.0'] = byDefinition.get('87.0').strDesc
  const cargo = {}
  const basic = new Set(Object.values(items).map((item) => item.definition))
  basic.delete(items.food.definition)
  for (const [definition, name] of Object.entries(labels)) {
    const r = byDefinition.get(definition)
    if (
      definition === '0.0' ||
      basic.has(definition) ||
      sites[definition] ||
      !pack.accepts.includes(r.nFormatID) ||
      !r.vImageList ||
      r.nStackLimit < 1
    )
      continue
    // DataHandler.dictImageUsage[0][0] is the stored, unrotated sprite.
    const wearable = clothes[definition]
    if (portableContainers.has(definition)) importContainer(r, definition)
    const index =
      wearable || pockets[definition]
        ? Number(r.vImageUsage.split(',')[0])
        : definition === '11.4'
          ? 1
          : 0
    const image = r.vImageList.split(',')[index]
    const png = readFileSync('../img/' + image)
    if (!Number.isFinite(r.fWeight) || r.fWeight < 0)
      throw new Error('Invalid weight ' + definition)
    const width = png.readUInt32BE(16) / 10,
      height = png.readUInt32BE(20) / 10
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width > pack.width ||
      height > pack.height
    ) {
      if (wearable) throw new Error('Invalid clothing footprint ' + definition)
      continue
    }
    cargo[definition] = {
      name:
        definition === items.food.definition
          ? '空罐头'
          : definition === '11.4'
            ? '空水瓶'
            : name,
      weight: r.fWeight,
      definition,
      limit: r.nStackLimit,
      ignoreSubgroup: String(r.vProperties).split(',').includes('88'),
      outer: { width, height, format: r.nFormatID },
      image: 'data:image/png;base64,' + png.toString('base64'),
    }
  }
  for (const [key, def] of Object.entries(clothes)) {
    if (
      !cargo[key] ||
      def.replacements.flat().some((part) => !cargo[part.item])
    )
      throw new Error('Unmapped clothing or replacement ' + key)
  }
  return {
    groups,
    labels,
    sites,
    cargo,
    contents,
    bottleContents,
    filledBottles,
    suppressed,
    soupCans,
    cost: -c.aModifiers,
  }
}
const scavengingData = scavenging()
// Creature constructor: zero starting debt, one unit/hour, thresholds at
// 1/4, 1/3, 1/2 and the full 168/72 hours. Condition effects come from XML.
function modifier(id, field) {
  const c = conditions[id]
  const index = String(c.aFieldNames ?? '')
    .split(',')
    .indexOf(field)
  if (index < 0) return 0
  const value = Number(String(c.aModifiers).split(',')[index])
  if (!Number.isFinite(value))
    throw new Error('Invalid condition ' + id + ' ' + field)
  return value
}
function stages(hours, ids) {
  return ids.map((id, i) => ({
    id,
    at: hours * [0, 1 / 4, 1 / 3, 1 / 2, 1][i],
    name: conditions[id].strName,
    fatal: !!conditions[id].bFatal,
    moves: modifier(id, 'fMovesPerTurnModifier'),
    capacity: modifier(id, 'm_fEncumberanceLimit'),
  }))
}
// Creature.aLoadStates and m_fEncumberanceLimit, in kilograms.
const loadRules = {
  capacity: 100,
  soupWeight: item[39].fWeight,
  levels: [102, 54, 55, 56].map((id, i) => ({
    id,
    name: conditions[id].strName,
    fraction: [0, 0.25, 0.5, 1][i],
    fatigue: 1 + modifier(id, 'm_fFatigueModifier'),
    moves: modifier(id, 'fMovesPerTurnModifier'),
  })),
}
// Creature.aRestedStates, fFullyRested and PlayState.UpdatePlayerUI.
const blackout = 288
const rates = (id) => ({
  food: modifier(id, 'fFoodConsumptionRate'),
  water: modifier(id, 'fWaterConsumptionRate'),
})
// WeatherNode.Initialize and Creature.aCoreTempStates. Store all temperatures
// in the original Fahrenheit units. Numeric condition fields are additive.
function climate(key) {
  const value = Number(vars[key].strValue)
  if (!Number.isFinite(value)) throw new Error('Invalid weather value ' + key)
  return value
}
function season(month) {
  return {
    high: climate('nTemp' + month + 'High'),
    low: climate('nTemp' + month + 'Low'),
    variation: climate('nTemp' + month + 'Var'),
    precip: climate('fPrecipChance' + month),
    cloud: climate('fCloudChance' + month),
  }
}
function bounds(id) {
  return { min: modifier(id, 'MinSafeTemp'), max: modifier(id, 'MaxSafeTemp') }
}
const climateRules = {
  jan: season('Jan'),
  july: season('July'),
  precipVar: climate('fPrecipChanceVar'),
  cloudVar: climate('fCloudChanceVar'),
  asleep: bounds(18),
  levels: [15, 14, 13, 570, 63, 12, 11, 10, 9].map((id, i) => ({
    id,
    at: [108.6, 106, 102, 100, 96.1, 90.1, 82.1, 68.1, 0.1][i],
    name: conditions[id].strName,
    fatal: !!conditions[id].bFatal,
    moves: modifier(id, 'fMovesPerTurnModifier'),
    quality: modifier(id, 'fSleepQuality'),
    fatigue: modifier(id, 'm_fFatigueModifier'),
    rewarm: modifier(id, 'fPassiveRewarmPerHour'),
    ...bounds(id),
    ...rates(id),
  })),
}
// DataHandler.ParseCampTypes clones 12.1. Each instance rolls five
// independent modifiers, in the order of condition 394.
const campTypes = Object.fromEntries(
  Object.values(camps).map((r) => {
    const [width, height] = r.aCapacities.split('x').map(Number)
    const png = readFileSync('../img/' + r.vImageList)
    return [
      r.id,
      {
        name: r.strDesc,
        width,
        height,
        image: 'data:image/png;base64,' + png.toString('base64'),
        alert: r.m_fAlertness,
        visibility: r.m_fVisibility,
        wet: r.WetTempAdjustMod,
        heal: r.m_fHealPerHourMod,
        quality: r.fSleepQuality,
      },
    ]
  }),
)
const campGear = {}
for (const r of Object.values(item)) {
  const key = r.nGroupID + '.' + r.nSubgroupID
  if (!scavengingData.cargo[key]) continue
  const slots = String(r.aPossessConditions ?? '').split(',')
  const field = slots.find((v) => v.startsWith('208='))
  if (!field) continue
  const id = Number(field.split('=')[1])
  if (!String(item[151].aContentIDs).split(',').includes(String(r.nFormatID)))
    throw new Error('Invalid camp item ' + key)
  campGear[key] = {
    id,
    stackable: !!conditions[id].bStackable,
    ...bounds(id),
    insulation: modifier(id, 'BodyInsulation'),
    ground: slots.includes('200=' + id),
    quality: modifier(id, 'fSleepQuality'),
    alert: modifier(id, 'm_fSleepAwareness'),
    heal: modifier(id, 'm_fHealPerHourMod'),
  }
}
const sleepRules = {
  minimum: 16,
  rested: 7,
  blackout,
  asleep: { ...rates(18), moves: modifier(18, 'fMovesPerTurnModifier') },
  levels: [103, 8, 7, 6].map((id, i) => ({
    id,
    at: [0, blackout / 3, blackout / 2, blackout][i],
    name: conditions[id].strName,
    capacity: modifier(id, 'm_fEncumberanceLimit'),
    quality: 1 + modifier(id, 'fSleepQuality'),
    ...rates(id),
  })),
}
const nutrition = {
  food: stages(168, [104, 5, 4, 3, 2]),
  water: stages(72, [105, 62, 30, 31, 32]),
  uses: {},
}
for (const row of Object.values(item)) {
  const ref = row.nGroupID + '.' + row.nSubgroupID
  const key = ref === '101.0' ? 'food' : ref === '98.1' ? 'water' : ref
  if (!(key in scavengingData.cargo || key === 'water' || key === 'food'))
    continue
  const ids = String(row.aUseConditions ?? '')
    .split(',')
    .filter((x) => x.startsWith('211='))
    .map((x) => Number(x.slice(4)))
  // Only one-use food/drink with fully modeled immediate conditions.
  if (ids.length !== 1 || row.fDegradePerUse !== 1 || ids[0] <= 0) continue
  const id = ids[0]
  const food = modifier(id, 'fFoodDebt'),
    water = modifier(id, 'fWaterDebt')
  if (food < 0 || water < 0)
    nutrition.uses[key] = { id, food, water, name: conditions[id].strName }
}
if (!nutrition.uses.food || !nutrition.uses.water)
  throw new Error('Missing soup/water use effects')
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
// Only deterministic yields are supported by the workshop. Do not roll loot
// when the player opens a preview or when a save is loaded.
function workshop() {
  const recipes = rows('recipes', 'nID')
  const ingredients = rows('ingredients', 'nID')
  const tables = rows('treasuretable')
  const defs = Object.fromEntries(
    Object.values(item).map((r) => [r.nGroupID + '.' + r.nSubgroupID, r]),
  )
  function fixed(id) {
    return tables[id].aTreasures.split(',').flatMap((entry) => {
      const [ref, chance, range] = entry.split('x')
      if (+chance === 0) return []
      const [count, max = count] = range.split('-').map(Number)
      if (
        +chance !== 1 ||
        !defs[ref] ||
        count !== max ||
        !Number.isInteger(count)
      )
        throw new Error('Unsupported workshop yield ' + entry)
      return [{ ref, count }]
    })
  }
  // Whitelist portable inputs with implemented semantics. Ingredient.ItemMatches
  // still requires every required property and rejects any forbidden property.
  const supported = [
    '86.1',
    '86.2',
    '39.0',
    '13.2',
    '13.0',
    '4.0',
    '4.2',
    '7.0',
    '9.0',
    '32.0',
    '32.1',
    '97.0',
    '97.1',
    '98.1',
    '98.2',
  ]
  const props = (v) =>
    v == null
      ? []
      : String(v)
          .split(/&amp;|&/)
          .map(Number)
  function inputs(str, tool) {
    if (!str) return []
    return str.split('+').map((pair) => {
      const [count, id] = pair.split('x').map(Number)
      const r = ingredients[id]
      const matches = supported.filter((key) => {
        const p = defs[key].vProperties.split(',').map(Number)
        return (
          props(r.strRequiredProps).every((x) => p.includes(x)) &&
          !props(r.strForbidProps).some((x) => p.includes(x))
        )
      })
      if (!matches.length) throw new Error('No material for ' + pair)
      return { id, count, tool, name: r.strName, matches }
    })
  }
  const plans = Object.fromEntries(
    [35, 1, 2, 4].map((id) => {
      const r = recipes[id]
      const output = fixed(r.nTreasureID)
      if (r.strDestroyed || output.length !== 1 || output[0].count !== 1)
        throw new Error('Unsupported recipe ' + id)
      return [
        id,
        {
          name: r.strName,
          hours: r.fHours,
          reverse: r.nReverse,
          identify: !!r.bIdentify && !!tables[r.nTreasureID].bIdentify,
          degradeOutput: !!r.bDegradeOutput,
          output: output[0].ref,
          inputs: [
            ...inputs(r.strConsumed, false),
            ...inputs(r.strTools, true),
          ],
        },
      ]
    }),
  )
  const components = fixed(defs[plans[35].output].nComponentID)
  if (
    !plans[35].reverse ||
    components.length !== 1 ||
    components[0].ref !== '86.1' ||
    components[0].count !== plans[35].inputs[0].count ||
    plans[35].output !== '86.2' ||
    !plans[4].identify ||
    plans[4].output !== '98.1' ||
    plans[1].output !== '97.0' ||
    plans[2].output !== '97.1'
  )
    throw new Error('Workshop definitions changed')
  function wear(key) {
    const r = defs[key]
    return {
      use: r.fDegradePerUse,
      hour: r.fDegradePerHour,
      equip: r.fEquipDegradePerHour,
      remains: fixed(r.vDegradeTreasureIDs.split(',')[0]),
    }
  }
  const tools = Object.fromEntries(
    ['39.0', '32.0', '32.1'].map((key) => {
      const w = wear(key)
      if (
        !scavengingData.cargo[key] ||
        defs[key].nStackLimit !== 1 ||
        w.hour ||
        w.equip ||
        w.remains.length
      )
        throw new Error('Unsupported tool ' + key)
      return [key, w]
    }),
  )
  const fires = Object.fromEntries(
    ['97.0', '97.1'].map((key) => {
      const r = defs[key]
      const id = Number(
        r.aPossessConditions
          .split(',')
          .find((x) => x.startsWith('200='))
          .slice(4),
      )
      const w = wear(key)
      if (!w.hour || w.remains.some((x) => !['87.0', '97.1'].includes(x.ref)))
        throw new Error('Invalid fire ' + key)
      return [
        key,
        {
          ...w,
          name: r.strDesc,
          ...bounds(id),
          visibility: modifier(id, 'm_fVisibility'),
        },
      ]
    }),
  )
  return { plans, components: components[0], tools, fires }
}
const crafting = workshop()
writeFileSync(
  'src/content.json',
  JSON.stringify(
    {
      terrains,
      crafting,
      items,
      pack,
      bottle,
      startDate,
      movement,
      scavengingData,
      nutrition,
      loadRules,
      sleepRules,
      climateRules,
      campTypes,
      campGear,
      clothes,
      wearEffects,
      garmentImages,
      pockets,
    },
    null,
    2,
  ),
)
