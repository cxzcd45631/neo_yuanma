import { readFileSync, writeFileSync } from 'node:fs'
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)))
const { summaries, details, entries } = read('coverage-baseline.json')
const inventory = read('source-inventory.json')
const labels = {
  item: '物品定义',
  condition: '状态',
  battleMove: '战斗动作',
  attackMode: '攻击模式',
  weapon: '带攻击模式物品',
  encounter: '遭遇节点',
  response: '响应记录',
  map: '地图记录',
  trigger: '遭遇触发记录',
  cityPlace: '城市设施记录',
  behaviour: 'NPC 全部行为',
  ending: '死亡和其他结局路径',
}
const rows = (kind) => entries.filter((e) => e.kind === kind)
const ids = (records) => records.map((r) => r.id).join('、') || '无'
function mark(v, s) {
  const n = s.candidateDenominator
  if (n === null) return '待统计'
  if (v['not-applicable'] === n) return '不适用'
  const ratio = s.verifiedUnit ? ' （' + ((100 * v.met) / n).toFixed(1) + '%）' : ''
  return v.met + '/' + n + ratio + ' · ' + [v.partial, v.missing, v.unknown].join(' / ')
}
const lines = [
  '# 第 61 阶段覆盖率基线',
  '',
  '由 `npm run audit:generate` 生成。每格依次为 **已满足/总数 · 部分 / 缺失 / 待核实**。仅已核定统计单位的行显示已满足比例。带星号的行保留候选分母。各行可能重叠，各列独立取证，不能相加或推算整款游戏完成度。',
  '',
  '| 原版单位 | 数据 | 逻辑 | 界面 | SWF |',
  '| --- | --- | --- | --- | --- |',
]
for (const [kind, s] of Object.entries(summaries)) {
  const label = s.verifiedUnit ?? labels[kind] + (s.candidateDenominator === null ? '' : ' ＊')
  const cells = ['data', 'logic', 'ui'].map((k) => mark(s.status[k], s))
  cells.push(
    s.candidateDenominator === null
      ? '待统计'
      : s.status.swf.unknown === s.candidateDenominator
        ? '暂缓'
        : mark(s.status.swf, s),
  )
  lines.push('| ' + [label, ...cells].join(' | ') + ' |')
}
const { graph, itemClasses: i, encounterTypes: t, responseClasses: r } = details
const responses = rows('response')
const missing = responses.filter((e) => e.classification === 'target')
const unresolved = responses.filter((e) => e.classification === 'requirement')
const verified = responses.filter((e) => e.ui.status === 'met')
const opening = verified.filter((e) => e.id.startsWith('2:'))
const bySource = Object.groupBy(missing, (e) => e.id.split(':')[0])
const encounters = new Map(inventory.encounterRecords.map((e) => [e.id, e]))
const fatal = new Set(inventory.fatalConditions.map((f) => f.id))
const gaps = (kind, col) => rows(kind).filter((e) => e[col].status === 'missing')
lines.push(
  '',
  '## 定义与排除',
  '',
  '- 基础 XML 和 AS3，不含模组。排除空宝物引用 0.0、空状态 1、空遭遇 1、零概率空触发器 1 和玩家类型 23。明细保留这五行。目标 1 仍是有效退出响应。',
  '- 物品按组号和子组号区分。90 组代理 ' +
    i.proxy +
    '，开局选项 ' +
    i.creation +
    '，其他技能或特质组 ' +
    i['other-skill-trait'] +
    '，其余定义 ' +
    i['other-definition'] +
    '。物品使用按 vUseSlots 拆分，保留同槽内效果顺序和负号。',
  '- 开局选项按宝物表 587、588 和 SkillPairCheck 核对点数、状态关联及互斥，仅评估角色创建。配方按 nID，nReverse 为 1 或 2 时另计拆解。缺失限于 crafting.plans 和 craft.ts 的相应注册动作。',
  '- 遭遇按原版 nType 分为普通 ' +
    t.normal +
    '、搜刮 ' +
    t.scavenge +
    '、战斗 ' +
    t.combat +
    '、破解 ' +
    t.hacking +
    '。响应按来源与原始序号计数，保留重复项。重复响应 ' +
    Object.values(details.duplicateResponses)
      .map((ids) => ids.join(' 与 '))
      .join('、') +
    '。同名配方与同坐标设施另见明细 details。',
  '- NPC 方法含构造与读写器。Move 只核对选择移动目标的分支。致死标记只核对 bFatal，EndGame 只核对明确目标编号。完整行为及结局路径分母待建立。',
  '',
  '## 剧情与正常入口',
  '',
  '- 从开场、银行、固定触发和随机事件共 ' +
    graph.entryIds.length +
    ' 个入口沿边遍历，忽略前置时可连接 ' +
    graph.reachable +
    ' 页。未连通 ' +
    graph.disconnected.length +
    ' 页，基本字段差异 ' +
    graph.fieldMismatches.length +
    ' 页。此结果仅用于查找孤立节点。',
  '- 逐条核对 ' +
    responses.length +
    ' 条响应。字段和关联对应 ' +
    r.matched +
    ' 条，需求未解析 ' +
    unresolved.length +
    ' 条，目标未导入 ' +
    missing.length +
    ' 条，自循环 ' +
    r.self +
    ' 条，来源未进剧情图 ' +
    r.outside +
    ' 条。自循环及图外记录保留待查。',
  '- 构造状态后经 act、读档和过期操作验证 ' +
    responses.filter((e) => ['met', 'partial'].includes(e.logic.status)).length +
    ' 条。只给纯叙事页无条件退出且无额外结算的用例完整逻辑计分。其余跳转不能证明原版消耗、概率及全部副作用一致。',
  '- 普通构建新局回放 ' +
    details.browserRoutes +
    ' 条路线，覆盖 ' +
    opening.length +
    ' 个开场首选项和全程 ' +
    verified.length +
    ' 条不同响应。已验证响应编号为 ' +
    ids(verified) +
    '。',
  '',
  '## 可复现缺口',
  '',
  '- 已生成但缺少需求关联的响应有 ' +
    (unresolved.map((e) => e.id + '（' + e.needs + '）').join('、') || '无') +
    '。' +
    (details.unprobed.length
      ? '未验证跳转的编号为 ' + details.unprobed.join('、') + '。'
      : '所有匹配项均通过跳转检查。'),
  '- 正向配方缺少操作的编号有 ' + ids(gaps('recipe', 'logic')) + '。',
  '- 拆解缺少操作的编号有 ' + ids(gaps('reverseRecipe', 'logic')) + '。',
  '- NPC 野外决策缺口包括 ' +
    gaps('movementDecision', 'logic')
      .map((e) => e.label)
      .join('、') +
    '。',
  '- 事件 555 的防护装备、节点 86 的骨灰瓮和结局所需物品 46.0 仍需核对正常取得路径。复现步骤及证据范围见[覆盖率清单](../../docs/web-coverage.md)。',
  '',
  '### 已导入来源中缺少目标的响应',
  '',
  '共 ' +
    Object.keys(bySource).length +
    ' 个来源。按 XML 原序号列出目标前置及直接致死状态。未检查触发概率与自然可达性。',
  '',
  '| 响应 | 原始需求 | 目标 | 目标前置 | 直接致死状态 |',
  '| --- | --- | --- | --- | --- |',
)
for (const e of missing) {
  const target = encounters.get(e.target)
  const death = String(target.conditions)
    .split(',')
    .map(Number)
    .filter((id) => fatal.has(id))
  lines.push(
    '| ' +
      [e.id, e.needs || '无', e.target, target.preconditions || '无', death.join(',') || '无'].join(' | ') +
      ' |',
  )
}
lines.push(
  '',
  '## 复查',
  '',
  '在 web 目录执行 `npm run audit:ui`、`npm run audit:generate`、`npm run audit:check`。网页输入变化后重新跑浏览器回放，旧指纹不能给新界面计分。[逐条证据](coverage-baseline.json)保留编号、状态、来源和说明。[人工记录](reviewed-evidence.json)与自动生成文件分开保存。',
  '',
)
const result = lines.join('\n')
const target = new URL('./coverage-summary.md', import.meta.url)
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== result) throw new Error('Coverage summary is stale')
} else writeFileSync(target, result)
