import { readFileSync, writeFileSync } from "node:fs";
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const { summaries, details, entries } = read("coverage-baseline.json");
const inventory = read("source-inventory.json");
const rows = (kind) => entries.filter((e) => e.kind === kind);
const ids = (records) => records.map((r) => r.id).join("、") || "无";
function mark(v, s) {
  const n = s.denominator;
  if (v["not-applicable"] === n) return "不适用";
  const ratio = "（" + ((100 * v.met) / n).toFixed(1) + "%）";
  return (
    v.met +
    "/" +
    n +
    ratio +
    " · " +
    [v.partial, v.missing, v.unknown].join(" / ")
  );
}
const lines = [
  "# 第 61 阶段覆盖率基线",
  "",
  "由 `npm run audit:generate` 生成。每格依次为 **已满足/总数 · 部分 / 缺失 / 待核实**。分母限于行内定义的 XML 记录或 AS3 分支。0% 表示尚无逐项达标证据。各行可能重叠，各列独立取证，不能相加或推算整款游戏完成度。",
  "",
  "| 原版单位 | 数据 | 逻辑 | 界面 | SWF |",
  "| --- | --- | --- | --- | --- |",
];
for (const [kind, s] of Object.entries(summaries)) {
  const label = s.verifiedUnit;
  const cells = ["data", "logic", "ui"].map((k) => mark(s.status[k], s));
  cells.push(
    s.status.swf.unknown === s.denominator ? "暂缓" : mark(s.status.swf, s),
  );
  lines.push("| " + [label, ...cells].join(" | ") + " |");
}
const {
  graph,
  itemClasses: i,
  encounterTypes: t,
  responseClasses: r,
} = details;
const responses = rows("response");
const missing = responses.filter((e) => e.classification === "target");
const unresolved = responses.filter((e) => e.classification === "requirement");
const verified = responses.filter((e) => e.ui.status === "met");
const opening = verified.filter((e) => e.id.startsWith("2:"));
const bySource = Object.groupBy(missing, (e) => e.id.split(":")[0]);
const encounters = new Map(inventory.encounterRecords.map((e) => [e.id, e]));
const fatal = new Set(inventory.fatalConditions.map((f) => f.id));
const gaps = (kind, col) =>
  rows(kind).filter((e) => e[col].status === "missing");
lines.push(
  "",
  "## 定义与排除",
  "",
  "- 基础 XML 和 AS3，不含模组。排除空宝物引用 0.0、空状态 1、空遭遇 1、空目标触发记录 1、120、121、122 和玩家类型 23。明细保留这八行。目标 1 仍是有效退出响应。",
  "- 物品按组号和子组号区分。90 组代理 " +
    i.proxy +
    "，开局选项 " +
    i.creation +
    "，其他技能或特质组 " +
    i["other-skill-trait"] +
    "，其余定义 " +
    i["other-definition"] +
    "。物品使用按 vUseSlots 拆分，保留同槽内效果顺序和负号。",
  "- 开局选项按宝物表 587、588 和 SkillPairCheck 核对点数、状态关联及互斥，仅评估角色创建。配方按 nID，nReverse 为 1 或 2 时另计拆解。缺失限于 crafting.plans 和 craft.ts 的相应注册动作。",
  "- 遭遇按原版 nType 分为普通 " +
    t.normal +
    "、搜刮 " +
    t.scavenge +
    "、战斗 " +
    t.combat +
    "、破解 " +
    t.hacking +
    "。响应按来源与原始序号计数，保留重复项。重复响应 " +
    Object.values(details.duplicateResponses)
      .map((ids) => ids.join(" 与 "))
      .join("、") +
    "。同名配方与同坐标设施另见明细 details。",
  "- NPC 方法含构造与读写器。Move 只核对移动目标，GetBattleMove2 按非空选招赋值点登记。致死标记只核对 bFatal，EndGame 只核对明确目标编号。直接致死遭遇按来源 ID 去重。生死分支按 PlayState.EndGame 切换的状态统计。多步行为和组合路线没有另计。",
  "",
  "## 剧情与正常入口",
  "",
  "- 从开场、银行、固定触发和随机事件共 " +
    graph.entryIds.length +
    " 个入口沿边遍历，忽略前置时可连接 " +
    graph.reachable +
    " 页。未连通 " +
    graph.disconnected.length +
    " 页，基本字段差异 " +
    graph.fieldMismatches.length +
    " 页。此结果仅用于查找孤立节点。",
  "- 逐条核对 " +
    responses.length +
    " 条响应。字段和关联对应 " +
    r.matched +
    " 条，需求未解析 " +
    unresolved.length +
    " 条，目标未导入 " +
    missing.length +
    " 条，自循环 " +
    r.self +
    " 条，来源未进剧情图 " +
    r.outside +
    " 条。自循环及图外记录保留待查。",
  "- 构造状态后经 act、读档和过期操作验证 " +
    responses.filter((e) => ["met", "partial"].includes(e.logic.status))
      .length +
    " 条。只给纯叙事页无条件退出且无额外结算的用例完整逻辑计分。其余跳转不能证明原版消耗、概率及全部副作用一致。",
  "- 普通构建新局回放 " +
    details.browserRoutes +
    " 条开局路线和 " +
    details.fieldRoutes.length +
    " 条全图路线，覆盖 " +
    opening.length +
    " 个开场首选项和全程 " +
    verified.length +
    " 条不同响应。已验证响应编号为 " +
    ids(verified) +
    "。",
  "",
  "### 全图回放与触发条件",
  "",
  "原图 2 共 " +
    details.map.cells +
    " 格，其中 " +
    details.map.randomized +
    " 格参与随机地形替换。网页格号为原图行号 × 60 ＋ 列号 ＋ 250。以下路线只指定随机种子，角色选择、移动、结束回合和响应均通过界面操作。",
  "",
  "| 触发记录 | 种子 | 网页格号 | 移动步数 | 到达回合 | 路线 |",
  "| --- | --- | --- | --- | --- | --- |",
  ...details.fieldRoutes.map(
    (r) =>
      "| " +
      [r.trigger, r.seed, r.cell, r.steps, r.turn, r.nodes.join(" → ")].join(
        " | ",
      ) +
      " |",
  ),
  "",
  "以下为构造状态的规则检查。原版 DM 逐项 push、从队尾 pop；网页保存同样的 LIFO pending 队列。",
  "",
  ...rows("trigger")
    .filter((e) => e.check?.queued)
    .map(
      (e) =>
        "- 种子 110，格 " +
        e.check.cell +
        " 首先触发 " +
        e.encounter +
        "，待触发队列为 " +
        e.check.queued.join("、") +
        "。",
    ),
  ...rows("trigger")
    .filter((e) => e.check?.uniqueMismatch)
    .map(
      (e) =>
        "- 触发记录 " +
        e.id +
        " 的唯一性与网页重访判定不同，目标 " +
        e.encounter +
        "。",
    ),
  "",
  "### 同一操作的条件分流",
  "",
  "以下固定在来源页测试，原版列按目标前置筛选，尚未按权重抽取。事件 555 的入口本身要求没有 605。",
  "",
  "| 来源 | 操作 | 额外标记 | XML 候选 | 网页候选 |",
  "| --- | --- | --- | --- | --- |",
  ...details.branches.conditions.map(
    (r) =>
      "| " +
      [
        r.node,
        r.key,
        ...[r.flags, r.expected, r.actual].map((a) => a.join("、") || "无"),
      ].join(" | ") +
      " |",
  ),
  "",
  "### 关键物品来源",
  "",
  "仅跟踪直接引用的表，不递归推断嵌套掉落。网页列限于携带定义、衣物和开局技能三张映射表。",
  "",
  "| 键 | 物品 | 直接宝物表 | 配方 | 遭遇 | 网页映射 |",
  "| --- | --- | --- | --- | --- | --- |",
  ...details.dependencies.map(
    (r) =>
      "| " +
      [
        r.key,
        r.label,
        ...[r.direct, r.recipes, r.encounters].map((a) => a.join("、") || "无"),
        [r.cargo && "携带", r.clothes && "衣物", r.skill && "开局技能"]
          .filter(Boolean)
          .join("、") || "未见",
      ].join(" | ") +
      " |",
  ),
  "",
  "## 可复现缺口",
  "",
  "- 已生成但缺少需求关联的响应有 " +
    (unresolved.map((e) => e.id + "（" + e.needs + "）").join("、") || "无") +
    "。" +
    (details.unprobed.length
      ? "未验证跳转的编号为 " + details.unprobed.join("、") + "。"
      : "所有匹配项均通过跳转检查。"),
  "- 正向配方缺少操作的编号有 " + ids(gaps("recipe", "logic")) + "。",
  "- 拆解缺少操作的编号有 " + ids(gaps("reverseRecipe", "logic")) + "。",
  "- NPC 野外决策缺口包括 " +
    gaps("movementDecision", "logic")
      .map((e) => e.label)
      .join("、") +
    "。",
  "- NPC 战斗选招缺口包括 " +
    gaps("battleDecision", "logic")
      .map((e) => e.label)
      .join("、") +
    "。",
  "- 未进剧情触发表的记录有 " +
    ids(gaps("trigger", "data")) +
    "。独立的城市、返程与商店系统另查。",
  "- 未进剧情图的直接致死关联来自遭遇 " +
    ids(gaps("fatalEncounter", "data")) +
    "。",
  "- 事件 555 的防护装备和格雷林所需物品 46.0 仍需核对正常取得路径。节点 86 的骨灰瓮已通过正常路线拾取并刷新读档；60.2、91.17 的正常取得来源仍未核实，构造装备分支测试不算自然入口证据。详见[覆盖率清单](../../docs/web-coverage.md)。",
  "",
  "### 已导入来源中缺少目标的响应",
  "",
  "共 " +
    Object.keys(bySource).length +
    " 个来源。按 XML 原序号列出目标前置及直接致死状态。未检查触发概率与自然可达性。",
  "",
  "| 响应 | 原始需求 | 目标 | 目标前置 | 直接致死状态 |",
  "| --- | --- | --- | --- | --- |",
);
for (const e of missing) {
  const target = encounters.get(e.target);
  const death = String(target.conditions)
    .split(",")
    .map(Number)
    .filter((id) => fatal.has(id));
  lines.push(
    "| " +
      [
        e.id,
        e.needs || "无",
        e.target,
        target.preconditions || "无",
        death.join(",") || "无",
      ].join(" | ") +
      " |",
  );
}
lines.push(
  "",
  "## 复查",
  "",
  "在 web 目录执行 `npm run audit:ui`、`npm run audit:generate`、`npm run audit:check`。网页输入变化后重新跑浏览器回放，旧指纹不能给新界面计分。[逐条证据](coverage-baseline.json)保留编号、状态、来源和说明。[人工记录](reviewed-evidence.json)与自动生成文件分开保存。",
  "",
);
const result = lines.join("\n");
const target = new URL("./coverage-summary.md", import.meta.url);
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== result)
    throw new Error("Coverage summary is stale");
} else writeFileSync(target, result);
