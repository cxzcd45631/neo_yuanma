import { readFileSync, writeFileSync } from 'node:fs'

// Source-record baseline. Unknown means insufficient evidence, never zero coverage.
const inventory = JSON.parse(readFileSync(new URL('./source-inventory.json', import.meta.url)))
const content = JSON.parse(readFileSync(new URL('../src/content.json', import.meta.url)))
const review = JSON.parse(readFileSync(new URL('./reviewed-evidence.json', import.meta.url)))
const E = (status = 'unknown', evidence = '', note = '') => ({ status, evidence, note })
const S = (data = E(), logic = E(), ui = E(), swf = E()) => ({ data, logic, ui, swf })
const partial = (evidence, note = '') => E('partial', evidence, note)
const entries = []
function add(kind, id, label, source, status, extra = {}) {
  entries.push({ kind, id: String(id), label, source, ...status, ...extra })
}
for (const r of inventory.items) {
  // Group numbers are retained as identity, not treated as proof of function.
  const group = Number(r.key.split('.')[0])
  let status = S(r.cargo || r.basic.length ? partial('web/src/content.json: scavengingData.cargo/items', '所选字段存在，完整字段与关联待核实') : E())
  add('item', r.key, r.description || r.name, `data/itemtypes.xml#id=${r.id}`, status, {sourceId:r.id, classification: r.key === '0.0' ? 'blank-candidate' : group === 90 ? 'group-90-response' : group === 91 || group === 96 ? 'group-skill-or-trait-candidate' : 'unclassified'})
}
for (const r of inventory.recipes) {
  let status = S(r.generatedPlan ? partial('web/src/content.json: crafting.plans', '未核对全部替代材料和效果') : E())
  add('recipe', r.id, r.name, `data/recipes.xml#nID=${r.id}`, status)
}
for (const r of inventory.conditions) {
  let status = S(r.selectedGeneratedFields.length ? partial('web/src/content.json: ' + r.selectedGeneratedFields.join(', '), '部分效果或派生数据存在') : E())
  add('condition', r.id, r.name, `data/conditions.xml#id=${r.id}`, status, {classification:r.id === 1 ? 'blank-candidate' : 'unclassified'})
}
for (const r of inventory.battleMoves) add('battleMove', r.id, r.name, `data/battlemoves.xml#id=${r.id}`, S(r.generatedProjection ? partial('web/src/content.json: combatData.actions', '缺少原版前置条件与效果字段') : E()))
for (const r of inventory.attackModes) add('attackMode', r.id, r.name, `data/attackmodes.xml#id=${r.id}`, S(r.generatedProjection ? partial('web/src/content.json: combatData.attacks', '只导入部分字段') : E()))
for (const r of inventory.weapons) add('weapon', r.key, r.name, `data/itemtypes.xml#id=${r.id}`, S(r.generatedWeapon ? partial('web/src/content.json: combatData.weapons', '仅选定武器和手持槽位') : E()))
for (const r of inventory.creatures) add('creature', r.id, r.name, `data/creatures.xml#id=${r.id}`, S(r.generatedProjection ? partial('web/src/content.json: wildlife.types', '非玩家类型的部分数据') : E()), {classification:r.id === 23 ? 'player-excluded' : 'non-player'})
for (const r of inventory.encounterRecords) {
  let status = S(r.generated ? partial('web/src/content.json: campaign.nodes', '节点存在，效果和边可能不完整') : E('unknown', 'web/src/content.json: campaign.nodes', '节点没有生成，可能另有其他表现'))
  if (r.id === 1) status = S()
  add('encounter', r.id, r.name, `data/encounters.xml#id=${r.id}`, status, {classification:r.id === 1 ? 'null-encounter-excluded' : 'candidate'})
  if (r.id === 1) continue
  r.responses.forEach((edge, index) => {
    let data = E()
    if (r.generated && edge.reason === 'target-not-generated') data = partial('web/import-story.mjs: target not included', '此剧情图缺失目标分支，其他实现路径待核实')
    else if (r.generated && edge.reason === 'self') data = E('unknown', 'web/import-story.mjs: self response filtered', '自循环用途待验证')
    else if (r.generated && edge.reason === 'included-by-target') data = partial('web/src/content.json: campaign.nodes edges', '目标存在，条件、概率与效果待逐条核验')
    add('response', `${r.id}:${index + 1}`, `${r.id} → ${edge.target}`, `data/encounters.xml#id=${r.id}`, S(data), {needs:edge.needs,target:edge.target,weight:edge.weight,raw:edge.source,ordinal:index+1})
  })
}
for (const r of inventory.maps) add('map', r.id, r.name, `data/maps.xml#id=${r.id}`, S(r.selectedMichiganSource ? partial('web/import-data.mjs: rows(maps)[2]', '源地图地形被读取并转换') : E()))
for (const r of inventory.triggers) add('trigger', r.id, r.name, `data/encountertriggers.xml#id=${r.id}`, S(r.selectedFixedTrigger || r.selectedRandomRoot ? partial('web/src/content.json: campaign.triggers/roots', '按遭遇号映射，原始条件需复核') : E()), {classification:r.id === 1 ? 'blank-candidate' : 'candidate', encounter:r.encounter})
for (const r of inventory.cityPlaces) add('cityPlace', r.id, r.image, `data/dmcplaces.xml#id=${r.id}`, S(r.selectedPlaceMenu || r.generatedStoryNode ? partial('web/src/content.json: detroit.places/campaign.nodes', '另有银行专用入口') : E()), {encounter:r.encounter,x:r.x,y:r.y})
// These are named AS3 methods, a reproducible method inventory rather than a
// complete count of every behaviour hidden within the large Move method.
const behaviours = [
  ['EquipBestWeapon', '选择武器'], ['TakeItem', '收纳和替换物品'],
  ['ExchangeFactionInfo', '交流派系信息'], ['GetBattleMove2', '选择战斗动作'],
  ['Move', '野外移动与决策'], ['DepositLoot', '储存战利品'],
  ['LootHex', '搜集地面物品'], ['TimeToSleep', '决定睡眠时机'],
  ['ApproachHex', '接近目标'], ['HandleEncounter', '处理遭遇'],
]
for (const [id, name] of behaviours) add('behaviourMethod', id, name, `src/AICreature.as#${id}`, S(), {classification:'method-inventory'})
add('behaviour', 'unclassified', 'NPC 行为条目尚待建立', 'src/AICreature.as', S(), {classification:'denominator-unknown'})
for (const ending of inventory.endings) add('endingTarget', ending.target, ending.encounter ?? '未找到目标遭遇', 'data/conditions.xml: EndGame; src/Player.as#EndGame', S(ending.generatedNode ? partial('web/src/content.json: campaign.nodes', '结局文本节点存在，触发路径待核验') : E()), ending)
add('ending', 'unclassified', '死亡及其他结局分类尚待建立', 'src/PlayState.as#EndGame', S(), {classification:'denominator-unknown'})
// Hand-reviewed evidence is maintained separately so a rescan never resets it.
const byId = new Map(entries.map(entry => [`${entry.kind}|${entry.id}`, entry]))
for (const [key, columns] of Object.entries(review)) {
  const entry = byId.get(key)
  if (!entry) throw new Error(`Reviewed entry no longer exists: ${key}`)
  for (const [column, value] of Object.entries(columns)) {
    if (!['data', 'logic', 'ui', 'swf'].includes(column)) throw new Error(`Unknown evidence column: ${column}`)
    if (!['met', 'partial', 'missing', 'unknown', 'not-applicable'].includes(value.status)) throw new Error(`Invalid status: ${key}`)
    if (['met', 'partial', 'missing'].includes(value.status) && !value.evidence) throw new Error(`Missing evidence: ${key}`)
    entry[column] = value
  }
}
const exclusions = { item: ['0.0'], creature: ['23'], encounter: ['1'], trigger: ['1'], condition: ['1'] }
const order = ['item','recipe','condition','battleMove','attackMode','weapon','creature','encounter','response','map','trigger','cityPlace','behaviourMethod','behaviour','endingTarget','ending']
const columns = ['data','logic','ui','swf']
const summaries = Object.fromEntries(order.map(kind => {
  const all = entries.filter(x => x.kind === kind)
  const counted = all.filter(x => !(exclusions[kind] ?? []).includes(x.id) && x.classification !== 'denominator-unknown')
  const status = Object.fromEntries(columns.map(col => [col, Object.fromEntries(['met','partial','missing','unknown','not-applicable'].map(v => [v,counted.filter(x => x[col].status === v).length]))]))
  return [kind, {sourceRecords:all.length, excluded:all.filter(x => (exclusions[kind] ?? []).includes(x.id)).map(x => x.id), candidateDenominator: kind === 'behaviour' || kind === 'ending' ? null : counted.length, status}]
}))
const result = { version:1, description:'Provisional source-record baseline, not a measured completion rate. Unknown and partial statuses are not successes.', exclusions, summaries, entries }
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify(summaries,null,2))
