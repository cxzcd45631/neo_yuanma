import { clothes, wearEffects } from './content.json'
import { conditions, type Worn } from './clothing'

export type ArmorValues = { cut: number; blunt: number }
export type Hit = { cut: number; blunt: number }

// GUIInventoryWound.Damage: penetration first converts cut damage to blunt,
// then the location's blunt armor is subtracted. Cut armor below one has no
// penetration conversion in the original implementation.
export function mitigate(hit: Hit, penetration: number, armor: ArmorValues): Hit {
  let cut = hit.cut
  let blunt = hit.blunt
  if (armor.cut >= 1) {
    const ratio = penetration / armor.cut
    if (ratio <= 1) {
      blunt += ratio * cut
      cut = 0
    } else {
      const converted = (1 / ratio) * cut
      blunt += converted
      cut -= converted
    }
  }
  return { cut: Math.max(0, cut), blunt: Math.max(0, blunt - armor.blunt) }
}

export function wornArmor(worn: Worn[] = [], part: number): ArmorValues {
  const active = new Set<number>()
  const armor = { cut: 0, blunt: 0 }
  for (const piece of worn) {
    if ((piece.durability ?? 1) <= 0) continue
    for (const id of conditions(piece) ?? []) {
      const effect = wearEffects[String(id) as keyof typeof wearEffects]
      if (!effect || (!effect.stackable && active.has(id))) continue
      active.add(id)
      for (const entry of effect.armor)
        if (entry.part === part) {
          armor.cut += entry.cut
          armor.blunt += entry.blunt
        }
    }
  }
  return armor
}

export function absorbWorn(
  worn: Worn[] = [],
  part: number,
  hit: Hit,
  penetration: number,
) {
  const armor = wornArmor(worn, part)
  const result = mitigate(hit, penetration, armor)
  let hours = 0
  if (armor.cut >= 1) hours += (penetration / armor.cut) * 30
  if (armor.blunt > 0) {
    let converted = hit.blunt
    if (armor.cut >= 1) {
      const ratio = penetration / armor.cut
      converted += (ratio <= 1 ? ratio : 1 / ratio) * hit.cut
    }
    hours += Math.min(armor.blunt, converted) * 30
  }
  if (hours > 0) {
    // The wound slot damages its currently overlapped garment, not every layer.
    for (let i = worn.length - 1; i >= 0; i--) {
      const piece = worn[i]
      if ((piece.durability ?? 1) <= 0) continue
      const protects = (conditions(piece) ?? []).some((id) =>
        wearEffects[String(id) as keyof typeof wearEffects]?.armor.some(
          (entry) => entry.part === part,
        ),
      )
      if (!protects) continue
      const rate = clothes[piece.item].equip
      piece.durability = Math.max(
        0,
        Number(((piece.durability ?? 1) - rate * hours).toFixed(9)),
      )
      break
    }
  }
  return { hit: result, armor }
}
