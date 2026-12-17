import { nutrition } from './content.json'
import { perishable, pocketKey, type Stack } from './grid'
import { actors, record, who, type Game } from './state'

type Pile = Game['ground'][number]
export function freshLabel(item: string, life = 1) {
  if (!perishable(item)) return ''
  const time = Math.ceil(life / nutrition.decay[item].hour - 1e-9)
  return (
    '新鲜度 ' +
    Number((life * 100).toFixed(1)) +
    '% · ' +
    time +
    ' 小时后' +
    (nutrition.decay[item].replace ? '变质' : '消失')
  )
}

// ItemInstance.TimeDegrade visits nested contents even in unequipped bags.
// All supported replacements fit inside the original footprint.
function ages(t: Stack | Pile, onExpiry?: (count: number) => void): boolean {
  if (t.pocket) {
    t.pocket = t.pocket.filter((child) => ages(child, onExpiry))
    if (!t.pocket.length) delete t.pocket
  }
  if (!perishable(t.item)) return true
  const rule = nutrition.decay[t.item]
  const life = Number(((t.durability ?? 1) - rule.hour).toFixed(9))
  if (life > 0) {
    t.durability = life
    return true
  }
  onExpiry?.(t.count)
  if (!rule.replace) return false
  t.item = rule.replace as Stack['item']
  delete t.durability
  return true
}

export function ageFood(s: Game) {
  for (const a of actors) {
    const m = s.team[a]
    let expired = 0
    const keep = (t: Stack) =>
      ages(t, (n) => {
        expired += n
      })
    if (m.layout) m.layout = m.layout.filter(keep)
    for (const garment of m.worn ?? []) {
      if (!garment.pocket) continue
      garment.pocket = garment.pocket.filter(keep)
      if (!garment.pocket.length) delete garment.pocket
    }
    if (expired)
      record(s, who[a] + '携带的食物有 ' + expired + ' 份变质或过期。')
  }
  // Expired contents can turn two different ground bags into identical ones.
  const piles = new Map<string, Pile>()
  for (const t of s.ground) {
    if (!ages(t)) continue
    const key = [
      t.cell,
      t.item,
      t.durability ?? 1,
      pocketKey(t.pocket, t.angle),
    ].join(':')
    const previous = piles.get(key)
    if (previous) previous.count += t.count
    else piles.set(key, t)
  }
  s.ground = [...piles.values()]
}
