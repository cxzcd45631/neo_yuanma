import { z } from 'zod'
import { field, nutrition } from './content.json'

export const { abilities, budget } = field.skill
export type Skill = keyof typeof abilities
export type Profile = { skills?: Skill[] }
export const choices = Object.keys(abilities) as Skill[]
export const legacySkills = { strong: '91.8', frail: '96.2' } as const
export function has(m: Profile, skill: Skill) {
  return !!m.skills?.includes(skill)
}
export function balance(skills: Skill[]) {
  return skills.reduce((n, k) => n - abilities[k].cost, budget)
}
export function conflict(skills: Skill[], key: Skill) {
  return skills.find((k) => abilities[key].excludes === k)
}
export const skillList = z
  .array(z.enum(choices))
  .max(choices.length)
  .refine(
    (skills) =>
      new Set(skills).size === skills.length &&
      !skills.some((k) => conflict(skills, k)) &&
      balance(skills) >= 0,
  )
export function randomSkills(roll: () => number) {
  const picked: Skill[] = []
  for (const flaws of [true, false]) {
    for (const key of choices) {
      const cost = abilities[key].cost
      if (
        (flaws ? cost < 0 : cost > 0) &&
        roll() < 0.5 &&
        !conflict(picked, key) &&
        balance(picked) >= cost
      )
        picked.push(key)
    }
  }
  return picked
}
type Stat = Exclude<
  keyof (typeof abilities)[Skill],
  'name' | 'cost' | 'excludes' | 'ids'
>
export function modifier(m: Profile | undefined, stat: Stat) {
  return m?.skills?.reduce((n, k) => n + abilities[k][stat], 0) ?? 0
}

// Knowledge follows the observer. Never replace a stack's actual item definition.
function identification(item: string) {
  if (!Object.hasOwn(field.skill.identify, item)) return
  return field.skill.identify[item as keyof typeof field.skill.identify]
}
export function unknownPlant(m: Profile, item: string) {
  return identification(item)?.skill === '91.12' && !has(m, '91.12')
}
const translations: Record<string, string> = {
  '11.10': '左甲状腺氨酸（人造甲状腺激素）',
  '30.0': 'Cathcart North “Detective” .38 左轮枪',
  '30.1': 'Deltec “1911” .45 半自动手枪',
  '10.0': '.308 全被甲步枪弹',
  '10.1': '.308 软尖步枪弹',
  '10.7': '.38 全被甲手枪弹',
  '10.8': '.38 被甲空尖手枪弹',
  '10.9': '.45 全被甲手枪弹',
  '10.10': '.45 被甲空尖手枪弹',
  '10.11': '12 号 00 鹿弹',
  '10.12': '12 号独头弹',
  '11.6': '氢可酮（处方止痛药）',
  '11.9': '华法林（处方抗凝剂）',
  '33.0': '军用微型电池',
  '10.4': '宽头箭',
  '10.5': '简易穿刺箭',
  '10.6': '简易宽头箭',
}
export function describe(m: Profile, item: string, name: string) {
  const def = identification(item)
  if (!def) return name
  const known = has(m, def.skill as Skill)
  if (def.skill === '91.12')
    return (
      name +
      (!known
        ? '（未鉴定）'
        : nutrition.uses[item as keyof typeof nutrition.uses].risks.length
          ? '（有毒）'
          : '（可食用）')
    )
  if (!known) return name
  return translations[item] ?? def.alt
}

export const discoveries = ['medicine', 'eagle', 'tracks', 'records'] as const
export type Discovery = (typeof discoveries)[number]
export const investigations: Record<
  Discovery,
  { skill?: Skill; event: (typeof field.story.branches)[239] }
> = {
  medicine: { skill: '91.1', event: field.story.branches[239] },
  eagle: { skill: '91.4', event: field.story.branches[242] },
  tracks: { skill: '91.5', event: field.story.branches[1319] },
  records: { event: field.story.branches[243] },
}
// The same medical cabinet and knife can be found by searching the site.
export function rewardFor(skill: Skill) {
  return skill === '91.1' ? 'medicine' : skill === '91.4' ? 'eagle' : undefined
}
