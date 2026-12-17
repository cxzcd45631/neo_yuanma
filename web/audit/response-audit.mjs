// DataHandler.ParseResponse and PlayerResponse constructor. Keep multiplicity,
// order and charges even when the web importer drops them.
import { isDeepStrictEqual as same } from 'node:util'
import { rows } from './xml.mjs'

export function decode(raw) {
  const [left, right] = raw.split('=')
  const inputs = left ? left.split('+').map((part) => part.split('x')) : []
  const [dest, weight, ...charges] = right.split('x').map(Number)
  if (
    !Number.isInteger(dest) ||
    !Number.isFinite(weight) ||
    charges.length !== 3 ||
    charges.some((n) => !Number.isFinite(n)) ||
    inputs.some(([key, amount]) => !key || !(Number(amount) > 0))
  )
    throw Error('Invalid response ' + raw)
  return {
    needs: inputs.map(([key]) => key),
    amounts: inputs.map(([, amount]) => Number(amount)),
    dest,
    weight,
    charges,
  }
}

export function matchEdges(record, node, nodes) {
  let cursor = 0
  const results = record.responses.map(({ source }) => {
    const edge = decode(source)
    if (!node) return { edge, reason: 'outside' }
    if (edge.dest === record.id) return { edge, reason: 'self' }
    if (edge.dest !== 1 && !nodes[edge.dest]) return { edge, reason: 'target' }
    // Indexed comparison deliberately fails on reorder or duplicated/absent edges.
    const web = node.edges[cursor++]
    if (!web || web.dest !== edge.dest || web.weight !== edge.weight || !same(web.needs, edge.needs))
      return { edge, reason: 'mismatch' }
    if (edge.amounts.some((n) => n !== 1) || edge.charges.some(Boolean)) return { edge, reason: 'lossy' }
    return { edge, reason: 'matched' }
  })
  if (node && node.edges.length > cursor) throw Error('Unaccounted edges at ' + record.id)
  return results
}

const numbers = (list) =>
  String(list)
    .split(',')
    .map(Number)
    .filter((n) => n && n !== 1)
const props = (list) => String(list).split(',').map(Number).filter(Boolean)
const index = (name, key) => new Map(rows(name).map((row) => [row[key], row]))

export function auditGraph(inventory, content) {
  const { nodes, roots, triggers, pictures, requirements } = content.campaign
  const xml = index('encounters', 'id')
  const ingredients = index('ingredients', 'nID')
  const items = new Map(inventory.items.map((r) => [r.key, r]))
  const flags = new Set(inventory.conditions.map((r) => r.id))
  function supported(key) {
    if (!key.includes('.')) {
      const input = ingredients.get(Number(key)),
        rule = requirements[key]
      return (
        input &&
        rule &&
        same(rule.required, props(input.strRequiredProps)) &&
        same(rule.forbidden, props(input.strForbidProps))
      )
    }
    const item = items.get(key)
    if (!item) return false
    if (key.startsWith('90.')) return true
    if (key.startsWith('91.')) return !!content.field.skill.abilities[key]
    return item.cargo || item.basic.length
  }

  // Only genuine entry hooks in story.ts. Ignoring conditions yields an upper bound.
  const starts = new Set([
    2,
    1124,
    ...roots,
    ...triggers.filter((t) => t.area.length || t.terrain.length).map((t) => t.id),
  ])
  const reached = new Set(starts)
  for (const id of reached) for (const { dest } of nodes[id].edges) if (dest !== 1) reached.add(dest)
  const scenes = new Map(),
    responses = new Map()
  for (const record of inventory.encounterRecords) {
    const id = record.id
    if (id === 1) continue
    const source = xml.get(id),
      node = nodes[id]
    const matches = matchEdges(record, node, nodes)
    for (const [i, match] of matches.entries()) {
      const { edge } = match
      const target = xml.get(edge.dest)
      if (!target) throw Error('Unknown encounter ' + edge.dest)
      const pre = numbers(target.aPreConditions)
      if (match.reason === 'matched') {
        match.unresolved = edge.needs.filter((k) => !supported(k))
        if (match.unresolved.length) match.reason = 'requirement'
        else if (
          edge.dest !== 1 &&
          (target.fPrice > 0 || !same(pre, nodes[edge.dest].pre) || pre.some((f) => !flags.has(Math.abs(f))))
        )
          match.reason = 'precondition'
      }
      responses.set(id + ':' + (i + 1), { ...match, id, pre })
    }
    if (!node) continue
    const body = String(source.strDesc)
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&')
    const exact =
      node.title === source.strName &&
      node.body === body &&
      node.pic === source.strImg &&
      (!node.pic || node.pic === 'EncBlank.png' || !!pictures[node.pic]) &&
      same(node.pre, numbers(source.aPreConditions)) &&
      same(node.flags, numbers(source.aConditions)) &&
      node.loot === source.nTreasureID
    // Only plain narrative pages. Exclude all optional gameplay fields, including
    // implicit proxies, non-empty loot, conditions, movement and entity creation.
    const plain =
      exact &&
      source.nType === 0 &&
      source.nItemsID === 3 &&
      source.nTreasureID === 3 &&
      source.nRemoveTreasureID === 3 &&
      !node.flags.length &&
      !node.pre.length &&
      !source.aMinimapHexes &&
      !source.bRemoveCreatures &&
      !source.bRemoveUsed &&
      !source.nCreatureID &&
      source.ptTeleport === '0,0' &&
      !source.fPrice &&
      !source.fLootChance &&
      !source.fAccidentChance &&
      !source.fCreatureChance &&
      source.vAccidents === 1 &&
      source.vLoot === 3 &&
      matches.length === 1 &&
      matches[0].reason === 'matched' &&
      !matches[0].edge.needs.length &&
      matches[0].edge.weight === 1
    scenes.set(id, { exact, plain })
  }
  const graph = {
    entryIds: [...starts],
    reachable: reached.size,
    disconnected: [...scenes.keys()].filter((id) => !reached.has(id)),
    fieldMismatches: [...scenes.keys()].filter((id) => !scenes.get(id).exact),
  }
  return { graph, scenes, responses }
}
