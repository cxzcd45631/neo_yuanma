import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as same } from 'node:util'
import { rows } from './xml.mjs'

const source = (name) => readFileSync(new URL('../../src/' + name + '.as', import.meta.url), 'utf8')
const list = (v) => String(v).split(',').filter(Boolean)
const byId = (name) => new Map(rows(name).map((r) => [r.id, r]))

// DM initializes only these two tables. Recover the pairs from SkillPairCheck,
// independently of the web importer's hard-coded list.
export function creationOptions(content) {
  const inventory = source('GUIInventory').split('public function SkillPairCheck(')[1]
  const pairs = new Map()
  const parse = (n) =>
    inventory
      .split('_loc' + n + '_:Vector.<int> = Vector.<int>([')[1]
      .split(']')[0]
      .split(',')
  const skills = parse(6)
  for (const [i, flaw] of parse(5).entries()) {
    const a = '91.' + skills[i],
      b = '96.' + flaw
    pairs.set(a, b)
    pairs.set(b, a)
  }
  const budget = Number(rows('gamevars').find((r) => r.strName === 'nSkillPoints').strValue)
  const tables = byId('treasuretable')
  const items = new Map(rows('itemtypes').map((r) => [r.nGroupID + '.' + r.nSubgroupID, r]))
  const conditions = byId('conditions')
  const choices = [587, 588].flatMap((table) =>
    list(tables.get(table).aTreasures).map((raw) => {
      const [key, probability, count] = raw.split('x')
      const item = items.get(key)
      const cost = item.fWeight * (table === 587 ? 1 : -1)
      const ids = list(item.aPossessConditions)
        .filter((s) => s.startsWith('214='))
        .map((s) => Number(s.slice(4)))
      const excludes = pairs.get(key) ?? null
      const ability = content.field.skill.abilities[key]
      const exact =
        Number(probability) === 1 &&
        Number(count) === 1 &&
        ids.length > 0 &&
        ids.every((id) => conditions.has(id)) &&
        budget === content.field.skill.budget &&
        ability?.name === item.strName.replace(/^(能力|技能|特质)[：:]\s*/, '') &&
        ability.cost === cost &&
        same(ability.ids, ids) &&
        ability.excludes === excludes
      return { key, table, label: item.strName, cost, ids, excludes, exact }
    }),
  )
  return { budget, choices }
}

// Slots and condition lists are separate AS3 fields. Preserve the slot even
// when there is no condition (e.g. item 25.4). Negative IDs remove conditions.
export function uses(content) {
  const conditions = byId('conditions')
  const aliases = { 98.1: 'water', 98.2: 'dirty', '101.0': 'food' }
  return rows('itemtypes').flatMap((item) => {
    const key = item.nGroupID + '.' + item.nSubgroupID
    const slots = list(item.vUseSlots).map(Number)
    const effects = list(item.aUseConditions).map((x) => x.split('=').map(Number))
    for (const [slot, id] of effects)
      if (!slots.includes(slot) || !conditions.has(Math.abs(id))) throw Error('Unresolved use at ' + key)
    return slots.map((slot) => {
      const ids = effects.filter(([s]) => s === slot).map(([, id]) => id)
      const alias = aliases[key] ?? key
      const meal = slot === 211 && content.nutrition.uses[alias]
      const matches = meal && same([meal.id, ...meal.risks].sort(), [...ids].sort())
      return { key, slot, ids, label: item.strDesc, sourceId: item.id, alias: matches ? alias : null }
    })
  })
}

export function methods() {
  const declarations = source('AICreature').matchAll(
    /^\s*(?:override )?(?:public|private|protected) (?:static )?function ((?:get |set )?\w+)\s*\(/gm,
  )
  return [...declarations].map((m) => m[1])
}

export function recipeScope(actions) {
  const ingredients = new Set(rows('ingredients').map((x) => x.nID))
  const tables = byId('treasuretable')
  return rows('recipes').map((r) => {
    const inputs = [r.strTools, r.strConsumed].flatMap((field) =>
      field ? field.split('+').map((s) => s.split('x').map(Number)) : [],
    )
    if (
      !inputs.length ||
      !tables.has(r.nTreasureID) ||
      inputs.some(([count, id]) => !(count > 0) || !ingredients.has(id))
    )
      throw Error('Unresolved recipe ' + r.nID)
    const keys = actions.filter((a) => a.id === r.nID)
    return {
      id: r.nID,
      reverse: r.nReverse,
      forward: keys.find((k) => !k.reverse)?.key,
      undo: keys.find((k) => k.reverse)?.key,
    }
  })
}

export function duplicates(records, key) {
  return Object.fromEntries(
    Object.entries(Object.groupBy(records, key))
      .filter(([, group]) => group.length > 1)
      .map(([key, group]) => [key, group.map((r) => r.id)]),
  )
}

// Decision branches between target selection and the final CanEnterHex check.
// Anchor the review to the exact Move body, not just a matching method name.
export function movementDecisions() {
  const move = source('AICreature').split('public function Move(')[1].split('private function GetHeading(')[0]
  const branches = [
    ['engage', '同格交战', '"engaging "', 'roam', '同格接敌，士气判断待查'],
    ['pursue', '接近敌人', '"following " + _loc11_', 'roam', '可见敌人追踪，目标排序待查'],
    ['flee', '避敌', '"fleeing "', 'step', '鹿可避敌，缺按士气逃离的核验'],
    ['sleep', '在家睡眠', 'Asleep = true', 'resting', '有睡眠，未按巢穴位置限制'],
    ['returnSleep', '回家睡眠', 'this.m_bHeadHomeSleep = true'],
    ['waypoint', '按路点移动并排入遭遇', 'this.m_vEncQueue.push(this.m_vWaypoints'],
    ['waitLeader', '原地等候领队', '"waiting for "'],
    ['followLeader', '跟随领队', '"following " + _loc14_'],
    ['tracks', '循迹', '"following tracks"', 'seek', '按痕迹强度取目标，条件 493 待查'],
    ['returnLoot', '送战利品回家', 'if(this.m_bHeadHomeLoot)'],
    ['seekLoot', '寻找物资', 'else if(_loc10_ != null)', 'seek', '可拾取基础物资，估价逻辑待查'],
    ['wander', '无目标时游荡', 'if(_loc13_ == null)', 'step', '随机邻格，通行限制待查'],
  ]
  return branches.map(([id, label, anchor, fn, note]) => {
    if (!move.includes(anchor)) throw Error('Review NPC decision ' + id)
    return { id, label, anchor, fn, note }
  })
}
