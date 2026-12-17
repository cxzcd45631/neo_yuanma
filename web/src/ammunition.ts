import { combatData } from './content.json'
import { items, pocketOf, slot, validPocket, type ItemKey, type Stack } from './grid'
import { itemName, layout, takeOne, type Carrier } from './inventory'

type Charge = (typeof combatData.attacks)[keyof typeof combatData.attacks]['charges'][number]

export function weaponModes(weapon: Stack) {
  const modes = combatData.weaponModes[
    weapon.item as keyof typeof combatData.weaponModes
  ]
  return modes?.[String(weapon.at) as keyof typeof modes] ?? []
}

export function ammoTypes(weapon: Stack): ItemKey[] {
  return [
    ...new Set(
      weaponModes(weapon).flatMap((id) =>
        combatData.attacks[String(id) as keyof typeof combatData.attacks].charges
          .filter((charge) => charge.item !== items[weapon.item].definition)
          .map((charge) => charge.item),
      ),
    ),
  ] as ItemKey[]
}

export function loaded(weapon: Stack, ammo?: ItemKey) {
  return (weapon.pocket ?? [])
    .filter(
      (stack) =>
        !ammo || items[stack.item].definition === items[ammo].definition,
    )
    .reduce((sum, stack) => sum + stack.count, 0)
}

function nextContents(weapon: Stack, ammo: ItemKey) {
  const contents = structuredClone(weapon.pocket ?? [])
  const existing = contents.find(
    (stack) => stack.item === ammo && stack.count < items[ammo].limit,
  )
  if (existing) {
    existing.count++
    return contents
  }
  const container = pocketOf(weapon.item)
  if (!container) return
  const at = slot(contents, ammo, container)
  if (at < 0) return
  contents.push({ item: ammo, at, count: 1 })
  return contents
}

export function loadIssue(m: Carrier, at: number, ammo: ItemKey) {
  const weapon = m.hands?.find((stack) => stack.at === at)
  if (!weapon || !ammoTypes(weapon).includes(ammo)) return '弹药与武器不符'
  if (!pocketOf(weapon.item)) return '该武器没有弹匣'
  const contents = nextContents(weapon, ammo)
  if (!contents || !validPocket(weapon.item, contents)) return '弹匣已满，请先退弹'
  if (!layout(m)?.some((stack) => stack.item === ammo))
    return '背包缺少' + itemName(ammo)
}

export function reload(m: Carrier, at: number, ammo: ItemKey) {
  if (loadIssue(m, at, ammo)) return false
  const weapon = m.hands!.find((stack) => stack.at === at)!
  const contents = nextContents(weapon, ammo)!
  if (!takeOne(m, ammo)) return false
  weapon.pocket = contents
  return true
}

function available(weapon: Stack, charge: Charge) {
  if (charge.item === items[weapon.item].definition) return 1
  return (weapon.pocket ?? [])
    .filter((stack) => items[stack.item].definition === charge.item)
    .reduce(
      (sum, stack) =>
        sum + (charge.degrade ? (stack.durability ?? 1) : stack.count),
      0,
    )
}

// AttackMode.Discharge: every profile must be satisfied from the weapon's
// contents. Loose backpack rounds are never an implicit second magazine.
export function canDischarge(weapon: Stack, charges: Charge[]) {
  return charges.every((charge) => available(weapon, charge) + 1e-9 >= charge.count)
}

export function discharge(weapon: Stack, charges: Charge[]) {
  if (!canDischarge(weapon, charges)) return false
  for (const charge of charges) {
    if (charge.item === items[weapon.item].definition) continue
    let left = charge.count
    for (const stack of [...(weapon.pocket ?? [])]) {
      if (items[stack.item].definition !== charge.item) continue
      if (charge.degrade) {
        const used = Math.min(left, stack.durability ?? 1)
        stack.durability = Number(((stack.durability ?? 1) - used).toFixed(9))
        left -= used
      } else {
        const used = Math.min(left, stack.count)
        stack.count -= used
        left -= used
      }
      if (stack.count <= 0 || (charge.degrade && (stack.durability ?? 1) <= 0))
        weapon.pocket!.splice(weapon.pocket!.indexOf(stack), 1)
      if (left <= 1e-9) break
    }
  }
  if (weapon.pocket && !weapon.pocket.length) delete weapon.pocket
  return true
}
