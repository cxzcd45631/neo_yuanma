// Chromium's OpenType Sanitizer rejects the extracted PixelMid format-4
// cmap: its declared length omits glyph references that Flash still reads.
// Preserve the original asset and convert those actual mappings to a Unicode
// format-12 browser copy, then rebuild all SFNT checksums.
const u16 = (b, p) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(p)
const u32 = (b, p) => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(p)
const put16 = (b, p, v) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint16(p, v)
const put32 = (b, p, v) => new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(p, v, false)
const align4 = (n) => (n + 3) & ~3
function checksum(bytes) {
  let sum = 0
  for (let i = 0; i < bytes.length; i += 4) {
    const v =
      (bytes[i] ?? 0) * 0x1000000 +
      (bytes[i + 1] ?? 0) * 0x10000 +
      (bytes[i + 2] ?? 0) * 0x100 +
      (bytes[i + 3] ?? 0)
    sum = (sum + v) >>> 0
  }
  return sum
}
function tables(source) {
  if (source.length < 12 || u32(source, 0) !== 0x00010000)
    throw Error('Expected a TrueType SFNT font')
  const count = u16(source, 4)
  return Array.from({ length: count }, (_, i) => {
    const p = 12 + 16 * i
    return {
      tag: String.fromCharCode(...source.slice(p, p + 4)),
      offset: u32(source, p + 8),
      length: u32(source, p + 12),
    }
  })
}
function unicodeCmap(source) {
  const view = new DataView(source.buffer, source.byteOffset, source.byteLength)
  const read16 = (p) => view.getUint16(p)
  const count = read16(2)
  if (count !== 1) throw Error('Expected one PixelMid cmap encoding record')
  const offset = view.getUint32(8)
  if (read16(offset) !== 4) throw Error('Expected a format-4 source cmap')
  const segCount = read16(offset + 6) / 2
  const rangeOffsets = offset + 16 + 6 * segCount
  const groups = []
  let group
  function emit(code, glyph) {
    if (code >= 0xffff) return
    if (!glyph) {
      group = undefined
      return
    }
    if (
      group &&
      group.end + 1 === code &&
      group.glyph + (code - group.start) === glyph
    ) {
      group.end = code
      return
    }
    group = { start: code, end: code, glyph }
    groups.push(group)
  }
  for (let i = 0; i < segCount; i++) {
    const start = read16(offset + 16 + 2 * segCount + 2 * i)
    const end = read16(offset + 14 + 2 * i)
    const delta = read16(offset + 16 + 4 * segCount + 2 * i)
    const range = read16(rangeOffsets + 2 * i)
    if (end < start) continue
    for (let code = start; code <= end; code++) {
      let glyph = (code + delta) & 0xffff
      if (range) {
        const at = rangeOffsets + 2 * i + range + 2 * (code - start)
        // The extracted Flash font declares a short format-4 length but its
        // cmap directory contains the referenced glyph data. Read only bytes
        // actually present in that directory, never bytes from other tables.
        if (at + 2 > source.length) throw Error('Cmap glyph data is truncated')
        glyph = (read16(at) + delta) & 0xffff
      }
      emit(code, glyph)
    }
    if (end === 0xffff) break
  }
  const tableLength = 16 + groups.length * 12
  const output = new Uint8Array(12 + tableLength)
  put16(output, 0, 0)
  put16(output, 2, 1)
  put16(output, 4, 3)
  put16(output, 6, 10)
  put32(output, 8, 12)
  put16(output, 12, 12)
  put16(output, 14, 0)
  put32(output, 16, tableLength)
  put32(output, 20, 0)
  put32(output, 24, groups.length)
  groups.forEach((g, i) => {
    const p = 28 + i * 12
    put32(output, p, g.start)
    put32(output, p + 4, g.end)
    put32(output, p + 8, g.glyph)
  })
  return output
}
export function format4Overflows(input) {
  const source = input instanceof Uint8Array ? input : new Uint8Array(input)
  const cmap = tables(source).find((t) => t.tag === 'cmap')
  if (!cmap) throw Error('Missing cmap table')
  const count = u16(source, 2 + cmap.offset)
  const unique = [...new Set(Array.from({ length: count }, (_, i) => u32(source, cmap.offset + 8 + i * 8)))]
  const issues = []
  for (const relative of unique) {
    const offset = cmap.offset + relative
    if (u16(source, offset) !== 4) continue
    const length = u16(source, offset + 2)
    const segCount = u16(source, offset + 6) / 2
    const rangeOffsets = offset + 16 + 6 * segCount
    for (let i = 0; i < segCount; i++) {
      const start = u16(source, offset + 16 + 2 * segCount + 2 * i)
      const end = u16(source, offset + 14 + 2 * i)
      const range = u16(source, rangeOffsets + 2 * i)
      if (!range || end < start) continue
      const last = rangeOffsets + 2 * i + range + 2 * (end - start) + 2
      if (last - offset > length) issues.push({ offset: relative, segment: i, needed: last - offset, length })
    }
  }
  return issues
}
export function browserCompatibleFont(input) {
  const source = input instanceof Uint8Array ? input : new Uint8Array(input)
  const original = tables(source)
  if (!format4Overflows(source).length) return source.slice()
  const cmapTable = original.find((t) => t.tag === 'cmap')
  const cmap = unicodeCmap(source.slice(cmapTable.offset, cmapTable.offset + cmapTable.length))
  const header = 12 + original.length * 16
  const length = original.reduce((n, t) => n + align4(t.tag === 'cmap' ? cmap.length : t.length), header)
  const output = new Uint8Array(length)
  output.set(source.slice(0, 12))
  let cursor = header
  for (const [i, table] of original.entries()) {
    let body = table.tag === 'cmap' ? cmap : source.slice(table.offset, table.offset + table.length)
    if (table.tag === 'head') {
      body = body.slice()
      put32(body, 8, 0)
    }
    output.set(body, cursor)
    const p = 12 + i * 16
    output.set(source.slice(p, p + 4), p)
    put32(output, p + 4, checksum(body))
    put32(output, p + 8, cursor)
    put32(output, p + 12, body.length)
    cursor += align4(body.length)
  }
  const head = original.findIndex((t) => t.tag === 'head')
  const adjustment = (0xb1b0afba - checksum(output)) >>> 0
  put32(output, u32(output, 12 + head * 16 + 8) + 8, adjustment)
  return output
}
