import { readFileSync } from 'node:fs'
import { XMLParser } from 'fast-xml-parser'
const parser = new XMLParser({ ignoreAttributes: false, processEntities: false })
export function rows(name) {
  const file = new URL(`../../data/${name}.xml`, import.meta.url)
  const tables = parser.parse(readFileSync(file, 'utf8')).pma_xml_export.database.table
  return tables.map((t) => Object.fromEntries(t.column.map((c) => [c['@_name'], c['#text'] ?? ''])))
}
