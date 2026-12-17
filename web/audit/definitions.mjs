// Denominators refer to parsed records and explicitly named AS3 branches.
// Their cardinality is independent of the subset selected by the web importer.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { rows } from './xml.mjs'
import { decode } from './response-audit.mjs'

const original = (name) => readFileSync(new URL('../../src/' + name + '.as', import.meta.url), 'utf8')
export const units = {
  item: '物品定义键',
  creationChoice: '开局可选项',
  itemUse: '物品与使用槽组合',
  recipe: '正向配方定义',
  reverseRecipe: '可拆解配方定义',
  condition: '状态定义',
  battleMove: '战斗动作定义',
  attackMode: '攻击模式定义',
  weapon: '引用攻击模式的物品',
  creature: '非玩家生物定义',
  encounter: '非空遭遇记录',
  response: '原始响应序号',
  map: '地图模板',
  trigger: '非空遭遇触发记录',
  cityPlace: '城市设施入口记录',
  behaviourMethod: 'AICreature 方法声明',
  movementDecision: 'Move 目标选择分支',
  battleDecision: 'GetBattleMove2 选招分支',
  endingTarget: 'EndGame 目标编号',
  fatalFlag: '致死标记',
  fatalEncounter: '直接施加致死状态的遭遇',
  terminal: 'EndGame 生死分支',
}
export function validateDefinitions(source) {
  const keys = (list, key) => {
    const set = new Set(list.map((r) => r[key]))
    assert.equal(set.size, list.length, 'duplicate ' + key)
    assert.ok(!set.has(undefined))
    return set
  }
  const items = keys(source.items, 'key')
  const ingredients = keys(rows('ingredients'), 'nID')
  const conditions = keys(source.conditions, 'id')
  const encounters = keys(source.encounterRecords, 'id')
  const modes = keys(source.attackModes, 'id')
  keys(source.items, 'id')
  for (const list of [source.battleMoves, source.triggers, source.cityPlaces, source.maps, source.creatures])
    keys(list, 'id')
  for (const w of source.weapons) {
    assert.ok(items.has(w.key))
    for (const entry of w.attackModes.split(',')) assert.ok(modes.has(Number(entry.split('=')[1])))
  }
  for (const r of [...source.triggers, ...source.cityPlaces]) assert.ok(encounters.has(r.encounter))
  for (const r of source.encounterRecords) {
    for (const list of [r.conditions, r.preconditions])
      for (const id of String(list).split(',').map(Number)) if (id) assert.ok(conditions.has(Math.abs(id)))
    assert.equal(r.responses.map((e) => e.source).join(','), r.sourceResponses)
    for (const e of r.responses) {
      const { needs, dest } = decode(e.source)
      assert.ok(encounters.has(dest))
      for (const k of needs) assert.ok(k.includes('.') ? items.has(k) : ingredients.has(Number(k)), k)
    }
  }
  const blanks = source.triggers.filter((t) => t.encounter === 1)
  assert.ok(blanks.every((t) => t.name === 'blank'))
  return {
    item: ['0.0'],
    creature: ['23'],
    encounter: ['1'],
    trigger: blanks.map((r) => String(r.id)),
    condition: ['1'],
  }
}

// Each non-null assignment in AICreature.GetBattleMove2 is a distinct selection site.
export function battleDecisions() {
  const body = original('AICreature')
    .split('public function GetBattleMove2(')[1]
    .split('private function GetRandomMove(')[0]
  const review = {
    '90.110': ['条件 367 的特殊撤离'],
    Passive: ['被动动作'],
    Position: ['调整站位'],
    Retreat: ['撤离'],
    FallBack: ['后撤', '鹿能后退，未按原版士气和行动池选择'],
    Approach: ['接近', '敌人会接近目标，距离和行动池待核对'],
    Offense: ['进攻', '有攻击判定，选招规则待核对'],
    All: ['从剩余候选中抽取'],
  }
  return [...body.matchAll(/\bm_objMove = ([^;]+);/g)]
    .filter((m) => m[1] !== 'null')
    .map(([, expr]) => {
      const match =
        expr.match(/^this.GetRandomMove\(m_objPair.v(\w+)Moves\)$/) ??
        expr.match(/^DataHandler.GetBattleMove\("([\d.]+)"\)$/)
      assert.ok(match && review[match[1]], expr)
      const [label, note] = review[match[1]]
      return { id: match[1], label, note, expr }
    })
}

export function terminalBranches() {
  const body = original('PlayState')
    .split('public function EndGame()')[1]
    .split('public function LogPlayerStats')[0]
  assert.ok(body.includes('sprPlayer.Alive == false') && body.includes('bFatal'))
  return [...body.matchAll(/FlxG.switchState\(new (\w+)\(\)\)/g)].map((m) => m[1])
}

export function dependencies(inventory, content) {
  const items = new Map(rows('itemtypes').map((t) => [t.nGroupID + '.' + t.nSubgroupID, t]))
  const tables = rows('treasuretable')
  const keys = [
    '18.4',
    '18.5',
    '11.3',
    '102.6',
    '4.0',
    '4.2',
    '102.1',
    '102.4',
    '91.17',
    '60.2',
    '60.3',
    '60.5',
    '100.0',
    '100.1',
    '46.0',
  ]
  return keys.map((key) => {
    const item = items.get(key)
    const direct = tables
      .filter((t) =>
        String(t.aTreasures)
          .split(/[,|]/)
          .some((p) => p.startsWith(key + 'x')),
      )
      .map((t) => t.id)
    return {
      key,
      label: item.strDesc,
      direct,
      recipes: inventory.recipes.filter((r) => direct.includes(r.treasure)).map((r) => r.id),
      encounters: inventory.encounterRecords.filter((r) => direct.includes(r.treasure)).map((r) => r.id),
      possess: item.aPossessConditions,
      face: String(item.aEquipConditions)
        .split(',')
        .filter((t) => t.startsWith('17='))
        .map((t) => Number(t.slice(3))),
      cargo: !!content.scavengingData.cargo[key],
      clothes: !!content.clothes[key],
      skill: !!content.field.skill.abilities[key],
    }
  })
}
