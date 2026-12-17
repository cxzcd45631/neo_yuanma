import {
  accepts,
  items,
  powered,
  slot,
  socket,
  type ItemKey,
  type Stack,
} from './grid'

// A battery stores physical 10.3 stacks. Never merge the charge of two cells.
export function insert(t: Stack, child: Stack) {
  const g = socket(t.item)
  if (!g || !accepts(t.item, child)) return false
  const at = slot(t.pocket ?? [], child.item, g, child)
  if (at < 0) return false
  ;(t.pocket ??= []).push({ ...child, at })
  return true
}
export function refill(t: Stack, n: number) {
  const limit = items['10.3'].limit
  for (const c of t.pocket ?? []) {
    const add = Math.min(limit - c.count, n)
    c.count += add
    n -= add
  }
  while (n > 0) {
    const count = Math.min(n, limit)
    if (!insert(t, { item: '10.3', at: 0, count })) break
    n -= count
  }
  return n
}
type Unit = { item: string; pocket?: Stack[] }
export function shutdown(t: Unit) {
  const off = socket(t.item)?.switches.Off
  if (off && !powered(t)) t.item = off
}
export function drain(t: Unit, n: number) {
  for (const c of t.pocket ?? []) {
    if (!n) break
    if (c.item === '10.3') {
      const used = Math.min(c.count, n)
      n -= used
      c.count -= used
    } else if (socket(c.item)?.battery) n = drain(c, n)
  }
  if (t.pocket) {
    t.pocket = t.pocket.filter((c) => c.count)
    if (!t.pocket.length) delete t.pocket
  }
  shutdown(t)
  return n
}
export function powerHour(t: Unit) {
  const spec = socket(t.item)
  if (!spec?.hour) return
  if (spec.hour < 0) refill(t as Stack, -spec.hour)
  else drain(t, spec.hour)
}

export function factory(
  item: ItemKey,
  roll: (id: number) => Record<string, number>,
) {
  const spec = socket(item)
  const t: Stack = { item, at: 0, count: 1 }
  if (spec) {
    const loot = roll(spec.loot)
    for (const [key, n] of Object.entries(loot)) {
      if (key === '10.3') refill(t, n)
      else if (Object.hasOwn(items, key))
        for (let i = 0; i < n; i++) insert(t, factory(key as ItemKey, roll))
    }
    shutdown(t)
  }
  return t
}
