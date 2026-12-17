import { readFileSync, writeFileSync } from "node:fs";

import {
  units,
  validateDefinitions,
  battleDecisions,
  terminalBranches,
  dependencies,
} from "./definitions.mjs";
import { auditGraph } from "./response-audit.mjs";
import { probe } from "./probe.mjs";
import {
  creationOptions,
  uses,
  recipeScope,
  methods,
  duplicates,
  movementDecisions,
} from "./scope.mjs";
import { hasProof } from "./opening-proof.mjs";
import { sourceFingerprint, sourceManifest } from "./source-fingerprints.mjs";

// Source-record baseline. Unknown means insufficient evidence, never zero coverage.
const inventory = JSON.parse(
  readFileSync(new URL("./source-inventory.json", import.meta.url)),
);
const content = JSON.parse(
  readFileSync(new URL("../src/content.json", import.meta.url)),
);
const review = JSON.parse(
  readFileSync(new URL("./reviewed-evidence.json", import.meta.url)),
);
const E = (status = "unknown", evidence = "", note = "") => ({
  status,
  evidence,
  note,
});
const S = (data = E(), logic = E(), ui = E(), swf = E()) => ({
  data,
  logic,
  ui,
  swf,
});
const partial = (evidence, note = "") => E("partial", evidence, note);
const met = (evidence, note) => E("met", evidence, note);
const missing = (evidence, note) => E("missing", evidence, note);
const exclusions = validateDefinitions(inventory);
const creation = creationOptions(content);
const audit = auditGraph(inventory, content);
const runtime = await probe(audit, creation, content);
const browser = hasProof();
const recipes = recipeScope(runtime.actions);
const entries = [];
function add(kind, id, label, source, status, extra = {}) {
  if (runtime.battle[kind]?.has(id))
    status.logic = partial(
      "web/audit/probe.mjs: battleProbe",
      kind === "creature"
        ? "构造同格接敌与读档"
        : "构造战斗并执行，校验错误目标和过期操作",
    );
  const entry = { kind, id: String(id), label, source, ...status, ...extra };
  entry.sourceFingerprint = sourceFingerprint(entry);
  entries.push(entry);
}
const starting = new Set(creation.choices.map((r) => r.key));
const referenced = new Set(
  [...audit.responses.values()]
    .filter((r) => r.reason === "matched")
    .flatMap((r) => r.edge.needs),
);
for (const r of inventory.items) {
  const group = Number(r.key.split(".")[0]);
  const classification =
    r.key === "0.0"
      ? "blank"
      : group === 90
        ? "proxy"
        : starting.has(r.key)
          ? "creation"
          : [91, 96].includes(group)
            ? "other-skill-trait"
            : "other-definition";
  const data =
    r.cargo || r.basic.length
      ? partial("web/src/content.json: scavengingData.cargo/items", "物品字段")
      : starting.has(r.key)
        ? partial("web/src/content.json: field.skill.abilities", "开局选择")
        : referenced.has(r.key)
          ? partial("web/src/content.json: campaign.nodes", "响应引用")
          : E();
  add(
    "item",
    r.key,
    r.description || r.name,
    "data/itemtypes.xml#id=" + r.id,
    S(data),
    {
      sourceId: r.id,
      classification,
    },
  );
}
for (const {
  key,
  table,
  label,
  cost,
  ids,
  excludes,
  exact,
} of creation.choices) {
  const data = exact
    ? met(
        "web/audit/scope.mjs: creationOptions",
        "选项名、点数、214 槽状态与互斥",
      )
    : E();
  const logic = exact
    ? met("web/audit/probe.mjs: skillList", "选点、重复、互斥、超支与存读档")
    : E();
  const ui =
    exact && browser
      ? met(
          "web/audit/verify_openings.py: check_skills",
          "选择、剩余点数、互斥及取消",
        )
      : E();
  add(
    "creationChoice",
    key,
    label,
    "data/treasuretable.xml#id=" + table,
    S(data, logic, ui),
    {
      cost,
      ids,
      excludes,
    },
  );
}
for (const { key, slot, ids, label, sourceId, alias } of uses(content)) {
  const data = alias
    ? partial(
        "web/src/content.json: nutrition.uses." + alias,
        "主效果和风险编号对应，顺序及其他效果待核实",
      )
    : E();
  add(
    "itemUse",
    key + "@" + slot,
    label,
    "data/itemtypes.xml#id=" + sourceId,
    S(data),
    { slot, ids, alias },
  );
}
for (const [i, r] of inventory.recipes.entries()) {
  const { id, reverse, forward, undo } = recipes[i];
  if (r.id !== id) throw Error("Stale inventory for recipe " + id);
  const generic = content.crafting.genericPlans[id];
  const genericUndo = content.crafting.genericReverse[id];
  const data = r.generatedPlan
    ? partial(
        generic
          ? "web/src/content.json: crafting.genericPlans." + id
          : "web/src/content.json: crafting.plans." + id,
        "输入、工具、产出和组件表已导入；原版实机对照暂缓",
      )
    : missing("web/import-data.mjs: workshop", "crafting.plans 无此原版配方");
  const logic = forward || generic
    ? partial(
        "web/src/craft.ts: recipes." + (forward || "r" + id),
        generic
          ? "recipeCatalog.test.ts 逐项验证事务、产物和存读档"
          : "动作注册，材料与结算待核实",
      )
    : missing("web/src/craft.ts: recipes", "无此配方的正向操作，其他系统另查");
  const source = "data/recipes.xml#nID=" + id;
  add("recipe", id, r.name, source, S(data, logic));
  if (reverse)
    add(
      "reverseRecipe",
      id,
      r.name,
      source,
      S(
        content.crafting.plans[id]?.reverse === reverse || genericUndo
          ? partial(
              genericUndo
                ? "web/src/content.json: crafting.genericReverse." + id
                : "web/src/content.json: crafting.plans." + id,
              "反向标志、工具和组件表对应",
            )
          : missing("web/import-data.mjs: workshop", "未保留反向标记"),
        undo || genericUndo
          ? partial(
              "web/src/craft.ts: recipes." + (undo || "u" + id),
              genericUndo
                ? "recipeCatalog.test.ts 逐项核对组件数量、工具与存读档"
                : "已注册拆解",
            )
          : missing("web/src/craft.ts: recipes", "无显式拆解动作"),
      ),
      { reverse },
    );
}
for (const r of inventory.conditions) {
  let status = S(
    r.selectedGeneratedFields.length
      ? partial(
          "web/src/content.json: " + r.selectedGeneratedFields.join(", "),
          "部分效果或派生数据存在",
        )
      : E(),
    String(r.effects).includes("ArmorWound")
      ? partial(
          "web/src/armor.ts; web/src/armor.test.ts",
          "按部位、贯穿顺序、装备损耗和存读档验证",
        )
      : E(),
  );
  add("condition", r.id, r.name, `data/conditions.xml#id=${r.id}`, status, {
    classification: r.id === 1 ? "blank-candidate" : "unclassified",
  });
}
for (const r of inventory.battleMoves)
  add(
    "battleMove",
    r.id,
    r.name,
    `data/battlemoves.xml#id=${r.id}`,
    S(
      r.generatedProjection
        ? partial(
            "web/src/content.json: combatData.actions",
            "缺少原版前置条件与效果字段",
          )
        : E(),
    ),
  );
for (const r of inventory.attackModes)
  add(
    "attackMode",
    r.id,
    r.name,
    `data/attackmodes.xml#id=${r.id}`,
    S(
      r.generatedProjection
        ? partial("web/src/content.json: combatData.attacks", "只导入部分字段")
        : E(),
    ),
  );
for (const r of inventory.weapons)
  add(
    "weapon",
    r.key,
    r.name,
    `data/itemtypes.xml#id=${r.id}`,
    S(
      r.generatedWeapon
        ? partial(
            "web/src/content.json: combatData.weapons",
            "仅选定武器和手持槽位",
          )
        : E(),
    ),
  );
for (const r of inventory.creatures)
  add(
    "creature",
    r.id,
    r.name,
    `data/creatures.xml#id=${r.id}`,
    S(
      r.generatedProjection
        ? partial(
            "web/src/content.json: wildlife.types",
            "非玩家类型的部分数据",
          )
        : E(),
    ),
    { classification: r.id === 23 ? "player-excluded" : "non-player" },
  );
const responseEvidence = "web/audit/response-audit.mjs: matchEdges";
for (const r of inventory.encounterRecords) {
  const source = "data/encounters.xml#id=" + r.id;
  const scene = audit.scenes.get(r.id);
  const data = scene?.plain
    ? met(
        "web/audit/response-audit.mjs: auditGraph",
        "纯叙事页及唯一无需求响应",
      )
    : scene
      ? partial(
          "web/src/content.json: campaign.nodes",
          "节点存在，效果和边可能不完整",
        )
      : r.id === 1
        ? E()
        : E(
            "unknown",
            "web/src/content.json: campaign.nodes",
            "节点没有生成，可能另有其他表现",
          );
  const classification =
    r.id === 1
      ? "null-encounter-excluded"
      : ["normal", "scavenge", "combat", "hacking"][r.encounterType];
  add("encounter", r.id, r.name, source, S(data), { classification });
  if (r.id === 1) continue;
  r.responses.forEach((edge, index) => {
    const id = r.id + ":" + (index + 1);
    const { reason, unresolved } = audit.responses.get(id);
    let data = E();
    if (reason === "target")
      data = missing(
        "web/import-story.mjs: target not included",
        "该响应的目标未导入剧情图",
      );
    else if (reason === "self")
      data = E(
        "unknown",
        "web/import-story.mjs: self response filtered",
        "自循环用途待验证",
      );
    else if (reason === "matched")
      data = met(
        responseEvidence,
        "需求、数量、目标、顺序、权重、充能和前置对应",
      );
    else if (reason === "requirement")
      data = partial(responseEvidence, "需求未解析 " + unresolved.join("+"));
    else if (reason !== "outside")
      data = partial(responseEvidence, "响应字段不完整");
    const result = runtime.results.get(id);
    const evidence = "web/audit/probe.mjs: seed " + result?.seed;
    const logic = result?.met
      ? met(evidence, "普通无条件退出，非法、过期、读档及副作用检查")
      : result
        ? partial(evidence, "构造来源与条件，验证跳转及读档，成本与效果待查")
        : E();
    add("response", id, r.id + " → " + edge.target, source, S(data, logic), {
      needs: edge.needs,
      target: edge.target,
      weight: edge.weight,
      raw: edge.source,
      ordinal: index + 1,
      classification: reason,
    });
  });
}
const fieldEvidence = "web/audit/field-audit.mjs: fieldProbe";
for (const r of inventory.maps) {
  add(
    "map",
    r.id,
    r.name,
    "data/maps.xml#id=" + r.id,
    r.selectedMichiganSource
      ? S(
          met(
            "web/audit/field-audit.mjs: mapAudit",
            "完整模板、行列、编号与随机地形权重对应",
          ),
          partial(fieldEvidence, "验证两种种子的地形替换范围，路径与视野另查"),
          browser
            ? partial(
                "web/audit/verify_openings.py: walk",
                "通过地图移动至多处触发格",
              )
            : E(),
        )
      : S(missing("web/import-data.mjs: rows(maps)[2]", "未导入此地图模板")),
  );
}
for (const r of inventory.triggers) {
  const check = runtime.field.checked.get(r.id);
  const excluded = exclusions.trigger.includes(String(r.id));
  const data = check
    ? partial(
        fieldEvidence,
        "已核对触发位置或随机根及前置，AI 通行和时间等字段未完整导入",
      )
    : excluded
      ? E()
      : missing(
          "web/import-story.mjs: triggers/roots",
          "未在剧情触发表注册，独立系统另查",
        );
  const logic = check
    ? partial(
        fieldEvidence,
        check.uniqueMismatch
          ? "原版唯一，网页允许重复触发"
          : check.shadow
            ? "同格其他事件优先，标为已访问后可触发"
            : "构造命中格、其他格、前置和重访",
      )
    : E();
  add(
    "trigger",
    r.id,
    r.name,
    "data/encountertriggers.xml#id=" + r.id,
    S(data, logic),
    {
      classification: excluded
        ? "null-target"
        : check?.randomized
          ? "random"
          : check
            ? "fixed"
            : "outside",
      encounter: r.encounter,
      check,
    },
  );
}
for (const r of inventory.cityPlaces)
  add(
    "cityPlace",
    r.id,
    r.image,
    `data/dmcplaces.xml#id=${r.id}`,
    S(
      r.selectedPlaceMenu || r.generatedStoryNode
        ? partial(
            "web/src/content.json: detroit.places/campaign.nodes",
            "另有银行专用入口",
          )
        : E(),
    ),
    { encounter: r.encounter, x: r.x, y: r.y },
  );
// These are named AS3 methods, a reproducible method inventory rather than a
// complete count of every behaviour hidden within the large Move method.
const behaviours = new Map([
  ["EquipBestWeapon", "选择武器"],
  ["TakeItem", "收纳和替换物品"],
  ["ExchangeFactionInfo", "交流派系信息"],
  ["GetBattleMove2", "选择战斗动作"],
  ["Move", "野外移动与决策"],
  ["DepositLoot", "储存战利品"],
  ["LootHex", "搜集地面物品"],
  ["TimeToSleep", "决定睡眠时机"],
  ["ApproachHex", "接近目标"],
  ["HandleEncounter", "处理遭遇"],
]);
for (const id of methods())
  add(
    "behaviourMethod",
    id,
    behaviours.get(id) ?? id,
    `src/AICreature.as#${id}`,
    S(),
    {
      classification: "method-inventory",
    },
  );
for (const { id, label, anchor, fn, note } of movementDecisions()) {
  const logic = fn
    ? partial("web/src/wild.ts: " + fn, note)
    : missing(
        "web/src/wild.ts: roam",
        "野外决策未实现该分支，参见 population.ts 的个体状态",
      );
  add(
    "movementDecision",
    id,
    label,
    "src/AICreature.as#Move",
    S(E("not-applicable", "", "原版代码分支，无独立数据行"), logic),
    { anchor },
  );
}
for (const { id, label, note, expr } of battleDecisions()) {
  const logic = note
    ? partial("web/src/battle.ts: combat", note)
    : missing("web/src/battle.ts: combat", "NPC 回应中未发现此选招逻辑");
  add(
    "battleDecision",
    id,
    label,
    "src/AICreature.as#GetBattleMove2",
    S(E("not-applicable", "", "代码选招分支"), logic),
    { expr },
  );
}
for (const ending of inventory.endings)
  add(
    "endingTarget",
    ending.target,
    ending.encounter ?? "未找到目标遭遇",
    "data/conditions.xml: EndGame; src/Player.as#EndGame",
    S(
      ending.generatedNode
        ? partial(
            "web/src/content.json: campaign.nodes",
            "结局文本节点存在，触发路径待核验",
          )
        : E(),
    ),
    ending,
  );
for (const fatal of inventory.fatalConditions) {
  const { id, name, directEncounters } = fatal;
  const found =
    content.campaign.effects[id]?.fatal ||
    ["food", "water"].some((k) =>
      content.nutrition[k].some((c) => c.id === id && c.fatal),
    );
  const data = found
    ? met(
        "web/src/content.json: campaign.effects / nutrition.food / nutrition.water",
        "该编号的致死标志一致",
      )
    : E();
  const logic = [2, 32].includes(id)
    ? partial(
        "web/src/metabolism.test.ts: fatal thirst or hunger",
        "债务阈值与读档",
      )
    : E();
  add("fatalFlag", id, name, "data/conditions.xml#id=" + id, S(data, logic), {
    directEncounters,
  });
}
for (const r of inventory.encounterRecords) {
  const fatalIds = inventory.fatalConditions
    .filter((f) => f.directEncounters.includes(r.id))
    .map((f) => f.id);
  if (!fatalIds.length) continue;
  const flags = content.campaign.nodes[r.id]?.flags;
  const data = fatalIds.every(
    (id) => flags?.includes(id) && content.campaign.effects[id]?.fatal,
  )
    ? met("web/src/content.json: campaign.nodes / effects", "直接致死关联完整")
    : missing(
        "web/import-story.mjs: nodes / effects",
        "剧情图中没有此直接致死关联",
      );
  const logic = runtime.deaths.has(r.id)
    ? partial("web/audit/probe.mjs: deaths", "进入、死亡、读档及拒绝继续操作")
    : E();
  add(
    "fatalEncounter",
    r.id,
    r.name,
    "data/encounters.xml#id=" + r.id,
    S(data, logic),
    { fatalIds },
  );
}
for (const id of terminalBranches()) {
  const dead = id === "GameOverState";
  const logic = dead
    ? runtime.deaths.size
      ? partial(
          "web/audit/probe.mjs: deaths",
          "剧情致死进入失败状态，原作清档行为另查",
        )
      : E()
    : partial(
        "web/audit/field-audit.mjs: branchProbe",
        "确认 2198 后进入胜利状态并拒绝重复提交",
      );
  add(
    "terminal",
    id,
    dead ? "玩家死亡" : "存活结局",
    "src/PlayState.as#EndGame",
    S(E("not-applicable", "", "由代码按角色生死分流"), logic),
  );
}
const byId = new Map(
  entries.map((entry) => [`${entry.kind}|${entry.id}`, entry]),
);
// These save/transition checks run even without a current browser proof.
for (const [key, index] of runtime.ui) {
  if (key.startsWith("encounter|"))
    byId.get(key).logic = partial(
      "web/audit/probe.mjs: openings.json #" + index,
      "新局到达、操作与读档，其他效果另查",
    );
}
for (const [index, route] of runtime.field.routes.entries()) {
  for (const node of route.nodes)
    byId.get("encounter|" + node).logic = partial(
      "web/audit/field-audit.mjs: journeys.json #" + (index + 1),
      "新局步行到达并验证选择，其他效果另查",
    );
  if (route.nodes.includes(86)) {
    const urn = byId.get("item|11.3");
    if (content.scavengingData.labels["11.3"] === urn.label)
      urn.data = partial(
        "web/src/content.json: scavengingData.cargo[11.3]",
        "原表 13 与携带定义、图片、重量、尺寸已导入",
      );
    urn.logic = met(
      fieldEvidence + "; web/src/specialItems.test.ts",
      "正常路线拾取并读档；转交、放下、重复拾取失败和非法 gatherResource 均已测试",
    );
  }
}
// Hand-reviewed evidence is maintained separately so a rescan never resets it.
for (const [key, columns] of Object.entries(review)) {
  const entry = byId.get(key);
  if (!entry) throw new Error(`Reviewed entry no longer exists: ${key}`);
  for (const [column, value] of Object.entries(columns)) {
    if (!["data", "logic", "ui", "swf"].includes(column))
      throw new Error(`Unknown evidence column: ${column}`);
    if (
      !["met", "partial", "missing", "unknown", "not-applicable"].includes(
        value.status,
      )
    )
      throw new Error(`Invalid status: ${key}`);
    if (["met", "partial", "missing"].includes(value.status) && !value.evidence)
      throw new Error(`Missing evidence: ${key}`);
    entry[column] = value;
  }
}
// A successful browser replay upgrades only the action actually taken.
// Keep the earlier reviewed evidence intact in reviewed-evidence.json.
if (browser)
  for (const [key, route] of runtime.ui) {
    const entry = byId.get(key);
    const proof = "web/audit/verify_openings.py: openings.json #" + route;
    if (
      entry.kind === "response" &&
      ["unknown", "partial"].includes(entry.ui.status)
    ) {
      if (entry.ui.evidence) entry.previousUI = entry.ui;
      entry.ui = met(proof, "新局点击并观察目标，回到地图后刷新");
    } else if (entry.ui.status === "unknown")
      entry.ui = partial(proof, "从新局到达，其他分支待核实");
  }
if (browser)
  for (const [index, route] of runtime.field.routes.entries()) {
    const proof = "web/audit/verify_openings.py: journeys.json #" + (index + 1);
    const record = (key, evidence) => {
      const row = byId.get(key);
      if (row.ui.status === "unknown") row.ui = evidence;
    };
    for (const id of route.nodes)
      record(
        "encounter|" + id,
        partial(proof, "从新局步行到达并选择，其他分支另查"),
      );
    for (const id of route.responses)
      record(
        "response|" + id,
        met(proof, "从新局步行到达，执行选择并核对目标"),
      );
    record(
      "trigger|" + route.trigger,
      met(proof, "新局移动至目标格并触发，离开后刷新读档"),
    );
    if (route.nodes.includes(86))
      record(
        "item|11.3",
        met(
          proof,
          "新局步行到达节点 86，回地图点击拾取骨灰瓮，刷新后核对背包与地面",
        ),
      );
  }
const order = Object.keys(units);
if (entries.some((e) => !units[e.kind]))
  throw Error("Unregistered source unit");
const columns = ["data", "logic", "ui", "swf"];
const summaries = Object.fromEntries(
  order.map((kind) => {
    const all = entries.filter((x) => x.kind === kind);
    const counted = all.filter((x) => !(exclusions[kind] ?? []).includes(x.id));
    const status = Object.fromEntries(
      columns.map((col) => [
        col,
        Object.fromEntries(
          ["met", "partial", "missing", "unknown", "not-applicable"].map(
            (v) => [v, counted.filter((x) => x[col].status === v).length],
          ),
        ),
      ]),
    );
    return [
      kind,
      {
        verifiedUnit: units[kind] ?? null,
        sourceRecords: all.length,
        excluded: all
          .filter((x) => (exclusions[kind] ?? []).includes(x.id))
          .map((x) => x.id),
        denominator: counted.length,
        status,
      },
    ];
  }),
);
const classificationCounts = (kind) =>
  Object.fromEntries(
    Object.entries(
      Object.groupBy(
        entries.filter((e) => e.kind === kind),
        (e) => e.classification,
      ),
    ).map(([k, v]) => [k, v.length]),
  );
const responseRows = entries.filter((e) => e.kind === "response");
const details = {
  fieldRoutes: browser ? runtime.field.routes : [],
  map: runtime.field.map,
  branches: runtime.branches,
  dependencies: dependencies(inventory, content),
  browserRoutes: browser ? runtime.routeCount : 0,
  graph: audit.graph,
  itemClasses: classificationCounts("item"),
  encounterTypes: classificationCounts("encounter"),
  responseClasses: classificationCounts("response"),
  unprobed: responseRows
    .filter((e) => e.data.status === "met" && e.logic.status === "unknown")
    .map((e) => e.id),
  duplicateResponses: duplicates(responseRows, (e) => e.source + " " + e.raw),
  sharedRecipeNames: duplicates(inventory.recipes, (r) => r.name),
  sharedCityCoordinates: duplicates(inventory.cityPlaces, (r) =>
    [r.x, r.y].join(","),
  ),
};
const result = {
  version: 3,
  sourceManifest: sourceManifest(),
  description:
    "Source units and scoped evidence. Counts do not measure overall gameplay parity.",
  exclusions,
  summaries,
  details,
  entries,
};
if (process.argv[2])
  writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + "\n");
console.table(
  Object.entries(summaries).map(([kind, s]) => ({
    kind,
    total: s.denominator,
    ...Object.fromEntries(columns.map((k) => [k, s.status[k].met])),
  })),
);
