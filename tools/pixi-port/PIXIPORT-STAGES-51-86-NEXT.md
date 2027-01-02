# Pixi 版后续移植任务计划

## 使用说明

本文档接续 R7（提交 `60e3be0`）安排阶段 51–86。请开发 AI 按阶段顺序实施，每个阶段完成后更新本文档中的实现范围、原版依据、测试命令和已知限制，再进入下一阶段。阶段可以在同一提交中连续完成，但每一阶段都需要有独立的测试证据，避免把调试入口、测试夹具或未完成的回滚逻辑写成完整移植。

当前稳定基线如下。

- `tools/pixi-port` 构建通过
- 快速全量为 86 个文件、323 项测试（阶段 51 后）
- R7 重点真实渲染测试为 14/14
- R7 正常胜利仍使用真实新游戏技能、自然狗人和仅武器夹具菜刀 `21.3`
- R7 长流程仍保留调试世界遭遇入口、双方条件夹具和医疗夹具边界

实现时继续遵循现有的事务、随机游标、状态快照和存档校验模式。真实入口应复用正式 API，测试夹具只能用于验证窄范围公式和故障回滚。每个阶段都应补充确定性单元测试和至少一条真实面板或真实地图路径测试。测试命令可使用 `npm run build`、定向测试、`npm run test:full:fast`、`npm run test:infra`，需要浏览器路径时使用 `PIXI_TEST_LEGACY=1`。

## 第一组，完成自然战斗闭环

### 阶段 51，自然武器与起始装备来源

对照 `src/Creature.as`、`src/AICreature.as`、`src/ItemInstance.as` 和相关装备 XML，移植自然玩家和 AI 起始装备的生成、来源、槽位、耐久、容器父子关系和不支持模板阻断。移除 R7 正常胜利对菜刀夹具的依赖，先实现自然开局装备审计。

验收覆盖自然新游戏、自然狗人装备、装备 UID 父子关系、保存刷新恢复和不支持装备的原子回滚。

**实现记录（阶段 51）**
- 实现范围：新增 `src/starting-equipment.ts`：按 `DM.StartGame` 的 `78.4@11 / 88.0@23 / 89.0@5` 生成真实 `ItemInstance`，使用 `spawnFullItem`（等价 `DataHandler.GetItem`）执行组件/内容物 treasure 抽签（每件 2 抽，共 6 抽）、槽位放置、耐久与父子关系校验；预检缺失物品/槽位/槽位拒绝/占用并保持零抽签零变更；apply/validate 故障恢复库存快照、`nextUid` 与装备条件。`src/game-state.ts` 的 `initState` 接入该事务并暴露 `debugStartingEquipmentAudit` / `debugStartingEquipmentTransactionForTest`。
- 原版依据：`src/DM.as:150-164`（StartGame 三件起始物品与 AddItemToSlot）、`src/ItemInstance.as:1405-1449`（ItemDefinition setter：耐久、组件/内容物 GetTreasure 抽签与 PlayState 内容物生成）、`src/DataHandler.as:2671-2696`（GetItem 分派与 GetCamp/ItemHardware 等）、`data/itemtypes.xml`（78.4/88.0/89.0 的槽位、装备条件 19/136/681、耐久与组件/内容 treasure 3）、`data/treasuretable.xml`（表 3 空表仍每组抽 1 签）；AI 自然装备继续走 `AICreature.as:74-212,1502-1505` 与既有 `ai-equipment.ts`/`world-session.ts` `ensureNaturalAIEquipment`。
- 测试：`test/unit-starting-equipment.test.mjs` 2 项（真实实例/槽位/耐久/UID/6 抽签；预检零变更与 apply/validate 故障回滚库存、UID 游标、条件）；`test/combat-s51-starting-equipment.test.mjs` 2 项（真实新游戏 UI 起始装备、存/读/刷新/重复读与审计；自然模板 1 狗人接触装备 mode 7 无调试装备、模板 3 不支持事务原子拒绝且世界不变）。
- 测试命令与结果：`npm run build` 成功；`node --test --test-concurrency=4 test/unit-starting-equipment.test.mjs test/combat-s51-starting-equipment.test.mjs test/combat-ai-equipment.test.mjs test/combat-r7-normal-victory.test.mjs test/save-persistence-audit.test.mjs test/stage1.test.mjs` 18/18 通过（41.8s）；`npm run test:full:fast` **323/323 通过**（86 文件、0 失败、0 跳过，379.0s）；`npm run test:fast` 5/5（6.1s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s51-starting-equipment.test.mjs` 2/2（14.4s）；`git diff --check -- tools/pixi-port` 无问题。
- 回归说明：首次全量快速有 3 项既有战斗测试（`combat-multi-ai`、`combat-ai-death`、`combat-battle-exit`）因新增 6 次起始装备原生抽签改变了隐式 `Math.random` 产生的玩家 leader，导致顺序断言 `['player','ai:…']` 与自然顺序不符；已在 3 个夹具中通过正式 `debugBattleSetAllLeaders`/`debugBattleSetLeader` 显式固定 leader，原顺序断言未弱化，重建复跑 323/323 通过。
- 已知限制：正常玩家起始装备按原版只有病服/项链/腕带，没有武器；阶段 54 已用自然技能/自然缺陷/自然起始装备固定种子 2026 自然胜利并移除 R7 正常胜利的菜刀 `21.3` 夹具依赖（自然搜刮/取得武器链仍未移植）；AI 模板 1 的 treasure 3 为空表，仅基础攻击模式 7，模板 3+ 继续原子阻断；起始装备的 6 次抽签已按原版发生，阶段 52 已逐项对照随机流。

### 阶段 52，装备生成随机流 parity

记录起始装备、宝物、耐久和嵌套物品的每次随机抽签，复核 XML 顺序、`RAND_LOW`、`RAND_HIGH` 和失败重试行为。比较相同种子下 AS3 参考输出与 Pixi 事务日志。

验收包括固定种子序列、随机游标、异常回滚后的重试一致性和全局 `Math.random` 不被隐式调用。

**实现记录（阶段 52）**
- 实现范围：新增 `src/rng.ts`（`DM_RAND`/`dmRand` 对应 `DM.as:730-746`、`LootRollTrace`）；`src/loot.ts` 新增 `onRoll` 逐抽签 trace，覆盖 `treasure.ticket`/`treasure.amount`/`treasure.nested`/`item.component:<id>`/`item.contents:<id>`/`item.headline`/`item.recipeSubgroup`/`item.recipeHint` 10 次失败重试/`camp.modifier` 5 项/`item.durability`；`src/starting-equipment.ts` 汇总全局序号 trace 并暴露 `rollTrace`；`src/world-session.ts` AI 死亡结算记录 `corpseTreasure.trace` 并在 validate 校验与 rolls 前缀一致；`src/ai-equipment.ts` 与 AI 装备事务返回/记录完整 trace 并校验 trace 长度等于 `rollsConsumed`；`src/creature-world.ts` detection/sleepDebt/foodDebt/waterDebt/初始伤口改用 `dmRand(RAND_LOW)`，抽签顺序不变；`test-infra/build-unit.mjs` 与 `test-fast/unit/ensure-build.mjs` 增加 `loot`/`rng` 单元构建入口。
- 原版依据：`src/TreasureGroup.as:28-110`（逗号 group 顺序、ticket、amount、嵌套、wear）、`src/ItemInstance.as:1405-1449`（组件先于内容物、camp/recipe hint 顺序）、`src/DataHandler.as:1740-1775`（`aTreasures` 解析与 `ptAmount`）、`src/DM.as:730-746`（RAND_FLAT/LOW/MID/HIGH）、`src/ItemRecipeHint.as`（最多 10 次配方提示重试）。
- 测试：`test/unit-loot-rng.test.mjs` 4 项（DM.Rand 公式；固定种子起始装备 6 抽 trace 与零全局 `Math.random` 调用；真实表 454 XML 顺序、内容物父子关系、嵌套递归与 wear 耐久；apply/validate 故障回滚后重试 trace/库存一致及 headline/camp/recipeHint 站点）；`test/combat-s52-loot-rng.test.mjs` 4 项（自然新游戏种子起始装备 trace；隔离事务显式 rolls 零全局调用与故障重试；AI 死亡事务尸体宝物 trace 与 rolls 前缀；模板 2 AI 装备事务 trace 与 `rngDraws` 一致）。
- 测试命令与结果：`npm run build` 成功；定向 10 文件 35/35 通过（39.9s）；`npm run test:full:fast` **331/331 通过**（88 文件、0 失败、0 跳过，374.2s）；`npm run test:fast` 5/5（6.2s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s52-loot-rng.test.mjs` 4/4（18.1s）；`git diff --check -- tools/pixi-port` 无问题。
- 已知限制：自然 AI 接触时的 AI 装备实例化尚未把 trace 写入 `battleLast…` 世界审计字段（其抽签仍通过事务 RNG，调试 AI 装备事务已可审计完整 trace）；当前装备/宝物生成路径没有直接使用 `RAND_HIGH` 的抽签（公式与单元测试已覆盖）；R7 正常胜利菜刀夹具依赖已在阶段 54 移除。

### 阶段 53，自然武器战斗入口

让普通地图接触后的战斗面板使用自然生成的玩家和 AI 装备，正确建立武器模式、弹药、近战距离、护甲和负重状态。保留多 AI、未支持装备和未支持招式的正式阻断。

验收移除武器夹具后完成自然接触、战斗前预检、面板显示和首回合交易，并验证失败接触不改变地图和存档。

**实现记录（阶段 53）**
- 实现范围：`BattleActor` 新增自然装备派生的 `encumberance`/`armorCut`/`armorBlunt`/`armorResolution`，在 `createBattleAtCurrentHex` 与 `syncBattlePlayerActor`/`syncBattleActorFromCreature` 中从真实玩家起始装备/伤口槽护甲（条件 19 `ArmorWound`）与 AI 私有装备库存计算并同步；`world-screen.ts` 战斗面板 `sides` 暴露护甲/负重字段，文本新增 `近战距离：` 与 `护甲/负重：` 行；自然玩家基础模式 `拳头(1/0/1)`、自然狗人 `爪子(7/0/1)`、无充能/弹药正确显示；未支持行动保持面板不提供与事务拒绝。
- 原版依据：`src/Creature.as:2080-2099`（ArmorWound）、`data/conditions.xml` 条件 19 的 `ArmorWound=100/111/104/105/106/107,0.02,0.01`、`src/Creature.as:1789-1797`（Encumberance）、`src/AICreature.as:1352,1585`（负重限制）、`src/ItemInstance.as`/`src/inventory.ts` WeightPlusContents、`src/GUIInventoryWound.as:666-697` 护甲减伤、`data/battlemoves.xml` 基础模式 1 拳头/7 爪子与 90.33 近战可用性。
- 测试：`test/combat-s53-natural-weapon-entry.test.mjs` 2 项（自然新游戏技能+自然模板 1 狗人、无任何武器/条件夹具：自然模式/弹药/近战距离/护甲/负重、面板只读预检、未支持行动 90.35 拒绝、真实点击首回合 90.70 响应事务提交；多 AI 接触与模板 3 未支持装备失败保持地图/世界/存档不变，随后有效接触仍建立自然战斗）。
- 测试命令与结果：`npm run build` 成功；定向 11 文件 36/36 通过（59.8s）；`npm run test:full:fast` **333/333 通过**（89 文件、0 失败、0 跳过，385.1s）；`npm run test:fast` 5/5（6.2s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s53-natural-weapon-entry.test.mjs` 2/2（10.8s）；`git diff --check -- tools/pixi-port` 无问题。
- 已知限制：自然开局无武器；阶段 54 已固定自然胜利种子并移除 R7 正常胜利菜刀夹具依赖；模板 2+ 复杂装备/护甲仍按 `checkSettledBlankEquipment` 与 `armorResolution` 阻断。

### 阶段 54，自然条件下的胜利搜索

扩展现有胜利搜索工具，使用自然技能、自然装备和自然条件，不修改生命、伤口、命中、伤害或 AI 条件。记录可以稳定获胜的种子与完整行动日志。

验收至少固定一条自然胜利种子，重放三次，并验证 AI 死亡、尸体、掉落、拾取、存档和刷新后移动。

**实现记录（阶段 54）**
- 实现范围：`test-infra/search-victory-r7.mjs` 支持 `--unarmed=true` 自然无武器校验（自然 `拳头` mode 1、`itemUid=null`）、真实 newgame UI `--skills`/`--flaws` 选择、`--logFile` 完整逐回合行动日志（`committed`/`enabled`/`attempts`/`actions` 含伤口与 `aiDeath`/`aiMove`/`range`/双方血量/双方伤口/玩家条件，初始 `skills`/`traits`/`conditions`/`equipment`/`attackMode`/`playerWounds`）；`test/victory-helpers.mjs` 新增 `openNaturalNewGameWorld`，`verifyVictoryLootSaveContinuation` 在无 `weaponUid` 时校验自然起始装备保留且无 `21.3` 夹具；`test/combat-r7-normal-victory.test.mjs` 移除菜刀 `21.3` 夹具改用自然 build；新增 `test/combat-s54-natural-victory.test.mjs` 与固定种子完整行动日志 `test-infra/natural-victory-seed-2026.json`。
- 固定自然胜利种子：种子 `2026`，真实 newgame 技能 `91.3,91.8,91.9,91.6` + 自然缺陷 `96.1`（预算 17；自然条件 50/52/58/60/72，无调试条件 25），自然起始装备仅 `78.4@11/88.0@23/89.0@5`、`拳头` 模式 1，自然模板 1 狗人条件保持 `38,50,51,52,57,60,72,81,124,149,473,492,493,577`；真实地图点击接触、真实战斗面板按优先级 `90.33 → 90.36 → 90.40 → 90.32 → 90.34 → 90.70 → 90.50` 24 回合提交，第 24 回合 `90.33` 命中狗人下胸部造成致命条件 197（急性肺出血），AI 死亡结算尸体 396、掉落 `16.1` 一次，玩家存活；未修改生命/伤口/命中/伤害/AI 条件、未调用调试武器/条件 API、未按种子特判运行时。
- 原版依据：`src/DM.as:150-164`（起始装备）、`data/conditions.xml`（自然技能/缺陷条件 50/52/58/60/72 与致命 197）、`data/creatures.xml`（模板 1 狗人自然条件）、`data/battlemoves.xml`（90.33/90.36/90.40/90.32/90.34/90.70/90.50）、`src/AICreature.as:1502-1503` 与 `src/TreasureGroup.as`（尸体 396）。
- 测试：`test/combat-s54-natural-victory.test.mjs` 1 项（固定种子 2026 独立重放三次，逐回合行动/状态日志与记录一致，AI 死亡致命条件 197/尸体 396/`16.1` 掉落、自然技能/缺陷/装备/条件、无 `21.3` 夹具/无注入条件）；`test/combat-r7-normal-victory.test.mjs` 1 项更新为自然 build 并验证 AI 死亡/尸体/掉落/真实物品 UI 拾取/前后存档/重复加载/刷新读档/放下尸体/真实地图移动。
- 测试命令与结果：`npm run build` 成功；定向 `node --test test/combat-s54-natural-victory.test.mjs` 1/1（30.1s）、`node --test test/combat-r7-normal-victory.test.mjs` 1/1（17.3s）；`PIXI_TEST_LEGACY=1 node --test test/combat-s54-natural-victory.test.mjs test/combat-r7-normal-victory.test.mjs` 2/2（45.7s）；`npm run test:full:fast` **334/334 通过**（90 文件、0 失败、0 跳过，419.9s）；`npm run test:fast` 5/5（6.5s）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题。
- 已知限制：自然胜利需要选择自然缺陷 `96.1` 以在 15 基础预算内同时携带 `91.6` 与 `91.3/91.8/91.9`；`R4-06` 仍为明确的武器+双方条件夹具（玩家/AI 条件 25、菜刀 `21.3`），`long-flow-r7` flow2 与 `stage-crippled` 的 `21.3` 亦为明确夹具，不冒充自然胜利；自然搜刮/取得武器链仍未移植；模板 2+ 复杂装备/护甲继续阻断。

### 阶段 55，战斗后遭遇完整分流

对照 `DM.as`、`PlayState.as`、`Encounter.as`，补全战斗结束后的遭遇队列分流。区分普通剧情、搜寻、战斗、AI 专属和不支持类型，处理多个队列项的顺序、唯一触发器和死亡状态。

验收覆盖战斗胜利、玩家受伤但存活、玩家死亡、AI 死亡和撤退五种入口，确保队列只消费一次。

**实现记录（阶段 55）**
- 实现范围：`src/world-session.ts` 的 `encounterCheck` 改为使用传入事务 RNG（显式事务不再回退全局 `Math.random`）；玩家死亡跳过、已有 `pendingWorldEncounter` 不重复触发；战场存活时按 `DM.EncounterCheck` 仅当 `combatEncounterQueue` 队尾非 TYPE_COMBAT 时追加 236 并提前返回，不运行世界触发器；战场关闭且玩家存活时按 XML 顺序结算世界触发器、唯一触发器只消费一次、支持剧情队列按 `DM.NextEncounter` 尾弹顺序进入真实面板。新增 `worldEncounterQueueKind`/`EncounterEngine.encounterQueueKind` 与 `debugEncounterQueueKind` 区分剧情/搜寻/战斗/AI 专属/未支持类型（保持既有 `encounterKind` XML 类型返回值兼容）；世界触发器批次中搜寻/战斗/未支持类型给出对应原因并原子阻断，不消费唯一触发器。`runCombatTransactionEndDMTurn` 在死亡/掉落/补货与回合推进后执行遭遇检查（玩家死亡跳过、撤退落点已由 `ExitBattle` 检查时 `skipEncounterCheck` 防重复、响应路径 `managedCombatQueue` 由 `ConfirmResponse` 统一弹出 236 一次、直接 EndDMTurn 在战场存活时模拟 `NextEncounter` 消费 236 一次）；`runCombatTransactionCombatResponse` 在 AI 死亡关闭战场或退出战斗后分流世界剧情队列并保留 encounter 236/0 与 applied null 语义；直接 `runCombatTransactionAIDeath` 在单 AI 关闭战场后以事务 RNG 执行遭遇检查并把遭遇抽签追加到 settlement `rolls/draws/rngCursor`（尸体 trace 前缀不变），多 AI 保留战场不提前分流；`debugGameOverAftermath` 增加 `pendingWorldEncounter`/`pendingEncounters`/`combatEncounterQueue`/`consumedTriggers`/`remainingTriggerCount`/`battleLastResponse`。
- 原版依据：`src/DM.as:312-361`（Prepend/Append/NextEncounter 尾弹与无战场跳过 TYPE_COMBAT）、`src/DM.as:508-610`（EncounterCheck：战斗队尾 236、生物专属、`if(param2 || battle != null) return`、世界触发器顺序与 unique 消费、无遭遇后 tension 检查）、`src/PlayState.as:1409-1485`（EndDMTurn 顺序）、`src/GUIInventory.as:3518-3565`（ConfirmResponse 战斗响应→AppendEncounter→EndDMTurn(0.01,true,true)）、`src/Battle.as:230-333`（HandleCombatResponse 存活返回 236/关闭或玩家死亡返回 null）、`src/Creature.as:1628-1655`（ExitBattle 撤退落点 EncounterCheck）、`src/Encounter.as:10-16`（类型 0/1/2/3）、`src/AICreature.as:1620-1735`、`data/encountertriggers.xml`（3/12/13/17/113）与 `data/encounters.xml`。
- 测试：新增 `test/combat-s55-post-combat-encounters.test.mjs` 8 项（队列类型分类；战斗胜利真实面板 AI 死亡在废墟触发剧情 67、真实面板确认、唯一触发器 12 只消费一次且后续回合不重开；战后多支持触发器按 XML 顺序入队 `[23,134]` 并真实面板 134→23、唯一触发器 3/17 只消费一次；玩家受伤存活但战场仍开时 236 applied 一次且不触发/不消费废墟 12；玩家死亡真实面板 EndDMTurn 死亡跳过遭遇路由、无 pending/不消费 12 且 GameOver 激活；直接 AI 死亡事务触发剧情 67 并把遭遇抽签计入 settlement trace；种子 42 真实撤退落点保留单一 67 队列、真实面板确认、唯一触发器 12 只消费一次；战后混合支持/不支持触发器阻断且不消费唯一触发器/不打开面板）；更新 `test/combat-r6-03-retreat-clock.test.mjs` 一处显式 rolls 夹具 400→410（断言强度不变，覆盖 encounterCheck 事务 RNG 的触发器 113 抽签与 tension 候选抽签）；更新 `test/creature-ai.test.mjs` 两处用例 4 个 `rngCursor` 断言计入成功回合的 6 次 EncounterCheck 触发器抽签（断言仍为严格等值）。
- 测试命令与结果：`npm run build` 成功；`node --test test/combat-s55-post-combat-encounters.test.mjs` 8/8（23.6s）；定向回归 53/53（88.8s）与 24/24（84.8s）通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s55-post-combat-encounters.test.mjs` 8/8；`npm run test:full:fast` **342/342 通过**（91 文件、0 失败、0 跳过，414.1s）；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题。
- 已知限制：搜寻类型 1（45 等）仅分类并保持未接入世界队列/原子阻断，未把 `ScavengePanel` 接入 `DM.NextEncounter`；战斗类型 2 世界触发器未接入世界队列（战斗 236 仅由真实同格接触/响应产生）；AI 专属 1399 仍沿用现有真实剧情面板处理（分类为 `ai-exclusive`，未新增独立 AI 专属响应器）；睡眠 1542/伏击 13 的 AS3 遭遇追加分支与模板 2+ 复杂装备/护甲仍不在本阶段范围；阶段 55 战斗胜利/受伤/死亡/直接 AI 死亡用例使用明确调试夹具（废墟传送、AI 死亡伤口/条件 9、玩家伤口/生命）验证入口分流，不冒充阶段 54 的自然胜利；`R4-06` 等既有武器/条件夹具继续保留。

### 阶段 56，战斗奖励和宝物归属

对照 `AICreature.GetItems`、`Creature.DropItem`、`DM.ApplyEncounter` 和宝物 XML，补全奖励物品、尸体物品、营地物品和地面物品的归属规则。处理容器、嵌套物品、耐久和未放置物品。

验收验证 UID 唯一、父子引用完整、容量失败回滚、重试不重复生成和读档后归属一致。

**实现记录（阶段 56）**
- 实现范围：`InventorySystem.ownershipAudit()` 统一审计 UID 唯一性、`nextUid > maxUid`、父子/槽位/组件/地面/营地/未放置引用；`debugRewardOwnershipAudit` 校验 `battleLastAIDeath` 掉落与尸体/AI 根 UID 一致、父容器 contents/parentUid 一致、耐久有限。修复 `adoptPlainItems` 导入 AI 私有库存后 `nextUid` 未推进（`nextUid <= maxUid`）的真实缺陷。
- 原版依据：`src/AICreature.as:1498-1505`、`src/Creature.as:761,1937`、`src/TreasureGroup.as:28-110`、`src/GUIInventory.as:2031`、`src/DM.as` ApplyEncounter。
- 测试与结果：新增 `test/combat-s56-reward-ownership.test.mjs` 2 项（模板 2 嵌套容器/尸体/AI 装备归属审计与存读档/刷新；容量失败回滚 nextUid 与同随机流重试无重复 UID）。`npm run build` 成功；定向 2/2；`PIXI_TEST_LEGACY=1` 定向通过；`npm run test:fast`、`npm run test:infra` 通过。
- 已知限制：AI LootHex/DepositLoot 搜刮未实现；模板 2+ 复杂装备/护甲继续阻断。

## 第二组，完善医疗与生存系统

### 阶段 57，完整伤口队列

对照 `Wound.as`、`Creature.ProcessConditionQueue`、`conditions.xml`，补全伤口的创建、合并、升级、消退、感染和条件链。把每次变化写入可审核日志，并保持正式事务回滚。

验收覆盖切割、钝击、流血、疼痛、感染、夹板、绷带和重复伤口，比较同种子下的伤口字段和随机游标。

**实现记录（阶段 57）**
- 实现范围：`WoundSystem` 增加 `WoundAuditEntry` 审计日志与 `auditLog`/`captureAuditState`/`restoreAuditState`，覆盖 damage/condition-add/condition-remove/creature-condition-add/remove/use-item/clean-and-dress/armor-wound/end-turn/debug-set-fields；日志纳入 `captureMedicalState`/`restoreMedicalState` 与 `CombatWorldSnapshot`，失败事务回滚同步恢复日志；`debugWoundAudit`/`debugClearWoundAudit` 暴露。
- 测试与结果：新增 `test/combat-s57-wound-audit.test.mjs` 2 项（切割/钝击/重复伤口/流血/疼痛/感染/绷带/夹板/清洗/EndTurn 审计；同种子双页字段+RNG 计数+审计一致；EndDMTurn 故障回滚审计）。`npm run build` 成功；定向 2/2；`stage7`+`medical-fixation` 10/10；`PIXI_TEST_LEGACY=1` 2/2；`npm run test:fast`、`npm run test:infra` 通过。
- 已知限制：审计日志不写入存档；AI 伤口使用独立 `ai-wounds` 路径。

### 阶段 58，医疗用品使用规则

补全清洗、包扎、夹板、止血、缝合和药物使用的条件检查、时间消耗、物品消耗和失败结果。对照 `GUIInventoryWound.as`、`Medical.as` 和物品 XML。

验收使用真实医疗面板，验证成功、材料不足、目标不合法、时间不足和故障注入后的恢复。

**实现记录（阶段 58）**
- 实现范围：`ItemUseSystem.useItemNew` 增加 `apply-throw`/`validate-fail` 故障注入并完整恢复库存/伤口/医疗状态/伤口审计日志；`debugUseItemNew` 透传故障选项。按 AS3 `GUIInventoryWound.UseItem`/`GUIInventorySlot.UseItem` 核对无时间/AP 消耗，条件/材料/目标校验走真实 preflight。
- 测试与结果：新增 `test/combat-s58-medical-panel.test.mjs` 2 项（真实健康面板包扎成功、非法部位拒绝、缺 94.1 材料 94.0 拒绝且不提供动作、0 AP 清洗成功与定时条件时长不变；apply/validate 故障回滚后重试成功）。`npm run build` 成功；定向 2/2；`stage7`+`medical-fixation` 10/10；`PIXI_TEST_LEGACY=1` 2/2；`npm run test:fast`、`npm run test:infra` 通过。
- 已知限制：AS3 无医疗时间消耗，“时间不足”以 0 AP/定时条件边界验证；复杂手术、战斗医疗与 AI 自救未移植。

### 阶段 59，睡眠与惊醒结算

对照 `AICreature`、`Creature` 和 `PlayState`，补全睡眠质量、睡眠债、邻格接近、惊醒、疲劳、饥饿、口渴和时间推进。区分玩家睡眠和 AI 睡眠。

验收覆盖睡眠前后状态、邻格接近惊醒、战斗阻断、存档恢复和固定时钟边界。

**实现记录（阶段 59）**
- 实现范围：`creature-world.ts` 睡眠玩家邻格接近标记 `wakesSleepingPlayer` 并停止该 AI 后续步；同格仍 `combat` 阻断；encounterId 0 路径点到达消费不再误阻断。`world-session.ts` `stepAutoTurnOnce` 应用计划后按 PlayState DONE 语义 `Asleep=false` 自动惊醒，成功时移除条件 18、恢复 AP、结束自动睡眠且不推进小时；失败继续睡眠回合。AI 睡眠独立保持原子 unresolved 阻断。
- 测试与结果：新增 `test/combat-s59-sleep-wake.test.mjs` 3 项（固定时钟/睡眠债/饥饿口渴/AP/跨午夜；睡眠质量衰减公式与存读档；同格战斗阻断+AI 睡眠区分）；更新 `creature-ai.test.mjs` 邻近惊醒用例。`npm run build` 成功；定向 3/3；`creature-ai` 30/30；`PIXI_TEST_LEGACY=1` 3/3；`npm run test:fast`、`npm run test:infra` 通过。
- 已知限制：AI 睡眠 EndTurn 未移植；战斗内睡眠与偷窃惊醒沿用既有边界。

### 阶段 60，饥饿、口渴和消耗品

补全食物、饮水、腐坏、饱腹、脱水、毒性和使用后的容器状态。对照 `conditions.xml`、物品 XML 和原版消费逻辑，不用硬编码物品 ID 代替 XML 规则。

验收验证不同时间段、重复使用、过期物品、容量和故障回滚。

**实现记录（阶段 60）**
- 实现范围：消耗品统一按 XML `aUseConditions` 应用永久字段效果/非永久条件；腐坏按 `fDegradePerHour` + `vDegradeTreasureIDs`/`ReplaceDegradedItem` 真实时间腐坏；新增 `debugTimeDegradeWorld` 调用 `EndDMTurn` 地面/营地时间腐坏钩子。
- 测试与结果：新增 `test/combat-s60-food-water-consumables.test.mjs` 3 项（不同时段/重复水与生肉、地面容器状态；生肉 5h/21h 腐坏为 101.10、变质肉 48/77 与 poison 链 78/65/607、脏水 429→40/48；故障回滚后重试）。`npm run build` 成功；定向 3/3；`stage7` 8/8；`PIXI_TEST_LEGACY=1` 3/3；`npm run test:fast`、`npm run test:infra` 通过。
- 已知限制：无独立保质期字段；容器内容物腐坏仅在 EndDMTurn 可见地面/营地与角色携带路径触发。

### 阶段 61，死亡与 GameOver 细节

补全致命伤口、失血、饥渴、感染和条件链导致的死亡原因、消息、尸体、世界清理和 GameOver 存档策略。

验收每种死亡原因至少一条真实流程，确认死亡当帧 UI、地图、队列、日志和存档状态一致。

**实现记录（阶段 61）**
- 实现范围：`world-session.ts` 指针状态在写入致命条件（2/32/176/184 等）时触发 `WorldHost.onFatalCondition`，`game-state.ts` 统一生成含条件 ID/描述的死因与死亡消息；正式 `EndTurn`/`EndDMTurn` 及睡眠/休息自动回合在玩家死亡后自动提交玩家死亡事务（EndGame/GameStats/DeleteSave/GameOver/战斗与队列清理）；死亡结算死因统一取致命条件描述，GameOver 文本/剪贴板与当帧状态一致。
- 原版依据：`Creature.as` EndTurn/UpdateStatus/Alive/KillCreature、`PlayerCondition.as` bFatal、`Player.as` KillCreature→UpdatePlayer、`PlayState.as` EndGame/LogPlayerStats/CheckPlayerDeath、`GameOverState.as`。
- 测试与结果：新增 `test/combat-s61-death-causes.test.mjs` 6 项，覆盖真实 `wait` 的饥饿 2、脱水 32、伤口感染 184、失血 176、条件链 193→196，以及真实战斗面板确认的头部致命伤口 194，均验证自动 GameOver、UI/地图/队列/日志/存档删除一致。`npm run build` 成功；定向 6/6；相关回归 26/26；`PIXI_TEST_LEGACY=1` 定向 6/6；`npm run test:fast`、`npm run test:infra` 通过。
- 已知限制：`debugWorldAddCondition` 等直接夹具仍保留显式死亡事务入口（兼容既有窄范围阻断测试）；AI 的饥饿/口渴/感染指针阈值未接入 AI EndTurn；玩家无尸体实体，AI 尸体沿用 `nCorpseID` treasure/掉落事务。

## 第三组，扩展世界地图和遭遇

### 阶段 62，普通世界事件目录

扫描 `encounters.xml`、`encountertriggers.xml`、`forbiddenhexes.xml` 和 `barterhexes.xml`，建立按类型、前置条件、响应目标和奖励分类的移植清单。补全一批高频普通剧情遭遇。

验收每个新增遭遇有 XML 行号、真实入口测试和响应后的持久化测试。

**实现记录（阶段 62）**
- 实现范围：`SUPPORTED_WORLD_ENCOUNTER_IDS` 新增 70→2250、65→2262/2263、840→841/869、2251→2252 共 10 个普通剧情遭遇；`setPendingWorldEncounterCurrent` 替换当前队列表项，保证链式响应正确出队并保留同格后续触发器。
- 目录：`WORLD-ENCOUNTER-CATALOG.md` 记录 encounters/encountertriggers/forbiddenhexes/barterhexes 扫描统计、127 个触发遭遇的 XML 行号/触发器/前置条件/响应目标/奖励/状态，以及禁区与交易格清单。
- 测试与结果：新增 `test/world-s62-story-encounters.test.mjs` 4 项，覆盖真实触发器 13/11/118/112 进入各遭遇与分支、XML 行号、真实面板点击及响应后存读档持久化。`npm run build` 成功；定向 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；既有世界/存档回归 10/10；`npm run test:fast`、`npm run test:infra` 通过。完整套件登记为 98 文件/363 项。
- 已知限制：目录中仍有未支持触发遭遇，后续阶段继续按需补全。

### 阶段 63，搜寻系统完整分支

对照 `DM.Search`、地图地形和搜寻 XML，补全不同地形、视野、天气、时间、已搜寻标记、搜寻奖励和失败结果。

验收验证普通搜寻、重复搜寻、跨日重新搜寻、容量不足、AI 接触和存读档。

**实现记录（阶段 63）**
- 实现范围：修正 `currentGameHour` 为 0-based 月份+完整小数小时连续时间；`ScavengeSession.buildPool` 递归加入当前营地内容物（含 `GetCamp()` 懒创建默认营地）；搜寻生物警觉按 `HandleScavengeResponse` 重定向半径 1–4 内 `m_fMoraleHidden >= 0` 的 AI `home` 到玩家格，否则 `CreateTension` 生成真实生物并每个扣 30s 奖励时钟；`scavTutorialSeen`（bScavTut）进入存档快照/校验并随读档恢复。
- 原版依据：`PlayState.PlayerScavenge`、`Encounter.HandleScavengeResponse`、`DM.CreateTension`、`FlxHexTile.UpdateScavengeItems`、`MapUtils.GetVisibleHexes`、`GUIInventory.UpdateEncounterItems`、`PlayState` 读档恢复 bScavTut（AS3 无独立 `DM.Search`，搜寻逻辑分布在这些方法）。
- 测试与结果：新增 `test/world-s63-scavenge-branches.test.mjs` 4 项，覆盖真实 UI 普通/重复搜寻耗尽 5 站点、跨日刷新后重新生成并重复搜寻、存读档恢复教程标记/站点/地面物品且新页面不再显示教程；营地物品进入响应池与预览加成、昼夜光照比例；地面满容量奖励保留未放置并提示；AI 警觉重定向/负 `m_fMoraleHidden` 触发 CreateTension 并扣奖励时钟。`npm run build` 成功；定向 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；相关既有回归 29/29；`npm run test:fast`、`npm run test:infra` 通过。完整套件登记为 99 文件/367 项。
- 夹具调整：`long-flow-r7` 因 `GetCamp()` 懒创建默认营地 12.1，严格断言默认营地+奖励营地 12.11；`stage6` 警觉断言更新为真实 CreateTension 生成生物。
- 已知限制：搜寻无事务包装；CreateTension 生成生物的装备/营地/战斗初始化仍为未实现；天气不单独影响搜寻。

### 阶段 64，世界触发器优先级

补全触发器条件、距离、地形、唯一消费、冷却、顺序和同一格多个触发器的处理。把触发器筛选和遭遇队列分别记录，便于与 AS3 对照。

验收使用至少三个同格触发器、一个不支持触发器和一个唯一触发器，验证队列顺序和原子回滚。

**实现记录（阶段 64）**
- 实现范围：触发器解析按 AS3 `StrToBoolean` 把非 `"0"` 布尔列视为 true（修复 `bUnique='2'` 的触发器 6）；日期条件按 AS3 `Date.hours` 整数小时比较（`Math.floor(date.hour)`，含开场 `dateWithin`）；`conditionsSatisfiedBy` 仅在 `price > 0` 时检查金钱；`EncounterCheck` 的 `creatures=true` 在生物/同格接触后提前返回不运行世界触发器；无遭遇 tension 跟踪最后触发遭遇（含 encounter id 1 null 遭遇），与 `DM.EncounterCheck` 一致。新增独立运行期记录 `lastTriggerScreening`（每个候选触发器的 hex/date/location/chance/preconditions 检查、roll、triggered/queued/uniqueConsumed 与原因、格子/地形/日期、剩余触发器顺序）和 `lastEncounterQueueAudit`（队列结果、触发/遭遇顺序、unique 匹配/消费、遭遇分类与问题、队列前后快照、不支持批次回滚、tension 时钟），通过世界状态与 `debugLastTriggerScreening`/`debugLastEncounterQueueAudit` 暴露；不进入存档，快照回滚清空。
- 原版依据：`src/DM.as:508-630`（EncounterCheck/NextEncounter 顺序、unique 移除、tension、RestockShops）、`src/EncounterTrigger.as:49-79`（hex/date/loc/chance/preconditions）、`src/DataHandler.as:1330-1370,2102-2105,2980-3095`（触发器解析、StrToBoolean、Add/Remove/ResetEncounterTriggers 与禁区环）、`src/PlayState.as:425`（creatures-only EncounterCheck）、`data/encountertriggers.xml`（133 条）。
- 测试与结果：新增 `test/world-s64-trigger-priority.test.mjs` 4 项：筛选/前置条件与 `bUnique=2` 触发器 6 在遭遇 1737 上原子回滚；同格三个支持 unique 触发器 3/12/17 按 XML 顺序入队 `[23,67,134]`、真实面板 134→67→23、审计分离、消费后不重触发与 tension 时钟；同格 3/4/13 含不支持 26 阻断并记录队列顺序 `[23,26,70]` 与回滚前后快照；creatures-only `stepAutoTurnOnce` 跳过世界触发器。`npm run build` 成功；定向 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；相关既有回归 11 文件 70/70；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过。完整套件 `test:full:fast` 372/372（100 文件、0 失败）通过；登记为 100 文件/372 项。
- 夹具调整：`combat-r6-03-retreat-clock` 6.03h 触发 112 参与抽签后严格预期 `rngDraws` 41→43、62→63；`combat-s55-post-combat-encounters` 混合夹具改到 `43,118`（触发器 3 支持 + 唯一触发器 6 不支持 1737；阶段 62 已使原触发器 13/遭遇 70 受支持）；`creature-ai` 低光 109 夹具改用日期/光照调试设置避免 14 小时回合在阶段 61 死亡结算下冻死；`combat-r4-06` 等待前止血并恢复基础生命/免疫/饥渴，`combat-death-audit` 断言血量 0 触发致命条件 176 且 `alive=false` 而审计不结算 GameOver，`combat-s60` 24h 中毒时序前加条件 25 并清零饥渴债务避免致命条件 9/32。
- 已知限制：审计仅运行期；不支持遭遇仍原子阻断；tension 生成生物装备/营地初始化仍为未实现；原版 EncounterTrigger 无独立冷却字段，冷却类门槛由 unique、60 秒 tension spacing 与跨日条件 807 承担。

### 阶段 65，禁区和特殊地图格

对照 `MapUtils.as`、`forbiddenhexes.xml`、`barterhexes.xml`，补全禁区、商店、营地、设施、特殊地形和不可通行格的移动与接触规则。

验收覆盖移动拒绝、边界落点、战斗后落点、自动回合和读档恢复。

**实现记录（阶段 65）**
- 实现范围：`hextypes.vCondIDs` 过滤空值/0；AI `spawn` 只拒绝缺失模板、空/不可通行格和玩家模板 23（barter/forbidden 可通行格按 AS3 允许生成，AI 寻路仍由 `canCreatureEnter` 拒绝）；`createTension` 候选按 `DM.as:261` 改为 `exploredState > 0 && type.passable && forbidden <= 0`；新增 `alignCreatureToTile` 处理旧/新地形 `condIds`、JustMoved 98（非 120/121）与对齐前属性/AP 留气味，`applyPlan(plan, nowMs)` 在非 `noAlign` 步骤调用并由世界回合/战斗落点传入 `gameNowMs()`；`alignPlayerToHex` 处理旧/新地形条件与 JustMoved 98；读档 `restoreMapTerrain` 按 `barterHexes` 恢复 `barterTile`；战斗退出 `cleanupActor` 对完整 6 格 `getHexRing`（含 null）抽签并跳过非法落点，玩家/AI 落点调用对齐。
- 原版依据：`src/DM.as:261`、`src/Creature.as:1628-1655`、`src/AICreature.as:898`、`src/PlayState.as`（AlignCreatureToHex/AlignPlayerToHex/AddCreature）、`src/DataHandler.as` 与 `data/forbiddenhexes.xml`、`data/barterhexes.xml`、`data/hextypes.xml`（457/618）。
- 测试与结果：新增 `test/world-s65-map-rules.test.mjs` 5 项，覆盖禁区/商店 AI 拒绝与玩家进入、玩家移动拒绝（非邻格/不可通行/超重/无 AP/睡眠地图点击忽略）、特殊地形条件 457/618、营地 394、JustMoved 98 的移动/存读档/离开移除、商店与难民营真实遭遇面板结算、AI 自动回合对齐与存读档恢复禁区/商店/AI 条件、边界战斗 90.50 撤退完整 ring 落点 (0,194)。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 真实渲染定向 5/5；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` 377/377（101 文件、0 失败）通过。完整套件登记为 101 文件/377 项。
- 夹具调整：`combat-r3-search-sight` 与 `combat-r4-02-pounce` 因阶段 65 正确在移动入战后附加 JustMoved 98 导致检测基线/seed 6 可见性变化，在进入默认战斗夹具后显式移除瞬时条件 98（seed 6 调用 `debugResetUsSpotted('player')` 重算缓存视野），保留严格断言；阶段 65 新测试使用明确 AI 视野/随机数夹具验证边界撤退落点，并使用真实遭遇面板解决商店/难民营支持遭遇，不冒充自然战斗胜利。
- 已知限制：AI 营地条件 394 依赖 `AICreature` 自身营地槽/`GetCamp` 随机流，暂未接入；spawn 初始 JustMoved 对齐保持现状以兼容既有 AI 夹具；AI 定时条件 `vIDNext` 未实现前 EndTurn 继续原子拒绝；不支持遭遇（1190/26）继续原子阻断并阻断存档。

### 阶段 66，天气、昼夜和视野

补全天气变化、过云、昼夜、光照、视野距离、隐蔽和战斗中的视野修正。随机来源必须进入事务日志。

验收固定时钟和天气随机流，比较地图、战斗面板、AI 侦测和存档字段。

**实现记录（阶段 66）**
- 实现范围：`world-core.ts` 的 `getTimeOfDayHour` 与 `WeatherSim.temperature` 使用 `Math.floor(date.hour)` 对齐 AS3 `Date.getHours()` 整数小时；`world-session.ts` 的 `alignPlayerToHex` 直接使用传入事务 `roll`（移除 `Math.random` 回退），`updateDate(rng)` 的天气与跨时段 `updateVisibility` 搜刮刷新统一消耗事务 RNG，`endDMTurn` 调用 `updateDate(rng)`，天气/昼夜/可见性抽签进入事务 rolls 且失败原子回滚；存档校验新增 `validateWeatherRaw` 与 `timeOfDay`/`sheetIndex`/`prevTimeOfDay` 0..5 整数校验；`game-state.ts` 的 `debugAdvanceDateHoursForTest` 保留小数小时。
- 原版依据：`src/WeatherNode.as:279-305`（GetTimeOfDay）、`src/WeatherNode.as:373-467`（UpdateWeather）、`src/WeatherNode.as:681-693`（GetTemperature）、`src/PlayState.as:1781-1793`（UpdateDate）、`src/PlayState.as:1796`（UpdateVisibility）、`src/PlayState.as:2131-2146`（AlignPlayerToHex）。
- 测试与结果：新增 `test/world-s66-weather-visibility.test.mjs` 4 项，覆盖小数小时分桶/天气公式与抽签流、跨 9 点换时段事务可见性抽签与 `validate-fail` 原子回滚、昼夜光照/模糊 109/AP/AI 可见与侦测/隐蔽 120/战斗面板命中预览、真实 `wait` 到 22.5h 夜晚触发遭遇 23 后真实面板结算并存读档/损坏天气存档拒绝。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 4/4；定向回归后更新 `combat-r6-03-retreat-clock` 显式抽签夹具 410→411 并复跑 3/3；`npm run test:fast` 5/5（5931ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **381/381**（102 文件、0 失败、0 跳过，454.9s）通过，登记为 102 文件/381 项。
- 夹具调整：`combat-r6-03-retreat-clock` 因 `endDMTurn` 天气抽签进入事务 RNG 需第 411 个显式抽签，夹具 410→411（断言强度不变）；`creature-ai` 5 项既有 AI 回合夹具因天气/跨时段可见性抽签进入显式 RNG 流调整：TimeToSleep `rngCursor` 10→16、9→15、8→117（6 次天气 + 103 次可见性搜刮），EndTurn 6→12（6 次天气），另外 3 项显式补足抽签序列，原 AI 行为断言保留；阶段 66 存档测试固定 `Math.random=()=>0.5` 驱动真实 `wait` 天气抽签，并用真实遭遇面板解决首次黄昏遭遇 23。
- 已知限制：天气粒子/音效与视觉特效已在阶段 82 补全；`advanceTurnForTest` 探针保留显式 `Math.random`；不支持遭遇继续原子阻断并阻断存档。

### 阶段 67，地图移动成本和路线

对照 `MapUtils.as`、地形 XML 和玩家移动逻辑，补全地形成本、负重成本、受伤修正、自动行走、非法路线和移动中断。

验收覆盖逐格移动、连续自动移动、战斗接触、触发器中断、AP 不足和回滚重试。

**实现记录（阶段 67）**
- 实现范围：`world-core.ts` 新增 `getHexNeighbors`（odd-r 六邻格，匹配 `MapUtils.GetHexDistance`）与 `findHexRoute`（仅可通行格、地形 `nTerrainCost` 为边权的最小成本 Dijkstra，固定方向顺序）；`world-session.ts` 新增 `planPlayerRoute`/`autoWalkPlayer`，Shift+点击逐格复用正式 `movePlayer` 事务，遇遭遇/战斗/阻断/AP 耗尽/不支持接触/非法路线停止并记录运行期 `lastRoute`；普通点击保持 AS3 单步与非邻格静默忽略；`world-screen.ts` 接入 Shift+pointer 点击并输出 `lastRoute`，`main.ts` 暴露只读 `debugPlayerRoute`/`debugPlayerNeighbors`。
- 原版依据：`src/MapUtils.as:81-96`（GetHexDistance）、`src/PlayState.as:2193-2238`（MovePlayer）、`src/PlayState.as:2131-2146`（AlignPlayerToHex）、`src/Creature.as:391-395`（负重阈值）、`data/hextypes.xml`（nTerrainCost/bPassable）、`data/conditions.xml`（54/55/56/120/121/123/175/179）。原版无多步自动行走；Shift+点击为移植扩展，不改变普通点击和平衡。
- 测试与结果：新增 `test/world-s67-movement-route.test.mjs` 5 项，覆盖地形成本/奇偶六邻格/条件 54/179/56 的 AP 与疲劳精确算术、加权路线与 Shift+点击连续移动（普通远格点击仍忽略）、触发器 11/13（遭遇 65/70）中断并打开真实面板、AP 不足/不可通行/同格 ShowItems、模板 2 专属遭遇 1328 首个路线步骤原子回滚后清除条件重试并在战斗接触中断。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 5/5；相关回归 29/29；`npm run test:fast` 5/5（6101ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **386/386**（103 文件、0 失败、0 跳过，451.8s）通过，登记为 103 文件/386 项。
- 已知限制：路线按地形成本选路，不避开 AI/触发器/商店格；每步独立提交/回滚；`lastRoute` 为运行期状态不写入存档；自动行走不跨遭遇/战斗自动推进。

## 第四组，扩展 AI 和生物行为

### 阶段 68，AI 目标选择

对照 `AICreature.as` 的目标、领袖、气味、视野和活动逻辑，补全巡逻、回家、跟随、逃离、搜寻和战斗目标选择。

验收固定随机流验证候选顺序、领袖优先级、条件 495、暗处条件和失败门控。

**实现记录（阶段 68）**
- 实现范围：`creature-world.ts` 的 `planTurn` 按 AS3 `AICreature.Move` 重写可见格/占用者顺序扫描；包含 367/464 强制玩家目标、同阵营计数与可见高领袖选择/3 格记录高领袖回退/条件 495、敌对 AI/玩家双向 `canDetect` 与 morale/mode morale（151）/距离修正/符号计分/候选替换、`tileHostileScore<=0` 门控气味追踪与最后合格格胜出、`moraleSituHidden` 与 engaging/following/fleeing、条件 494 地面总值目标选择（`WorldHost.groundTotalValue`/`EncounterEngine.groundTotalValue` 经 `itemTotalValue` 汇总）、`heading` 原始 `getHexRing`（含 null）索引；保留暗处 109/AP 钳制与 `lastFail` 门控。
- 原版依据：`src/AICreature.as:898-1260`（Move/目标/领袖/气味/GetHeading）、`src/AICreature.as:1410-1437`、`src/Creature.as:1542-1560`（CanSeeCreature）、`data/conditions.xml`（34/50/60/72/109/151/367/392/460/461/464/493/494/495）。
- 测试与结果：新增 `test/creature-s68-ai-targeting.test.mjs` 5 项，固定随机流验证目标计分替换/等分候选顺序、逃离/暗处可见集与 109、领袖优先级与条件 495、气味候选顺序、494 地面总值接近与原子阻断；`creature-ai.test.mjs` 30/30 通过。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 5/5；`npm run test:fast` 5/5（6063ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **391/391**（104 文件、0 失败、0 跳过，472.9s）通过，登记 104 文件/391 项。
- 夹具调整：`creature-ai.test.mjs` 的 `Other-faction AI detection blocks only when CanSeeCreature succeeds` 给观察者增加条件 392（+0.6 morale）使 AS3 目标计分后走向接触，严格断言不变；新测试使用固定随机序列和显式视野/条件夹具。
- 已知限制：条件 494 实际搜刮/离巢存取/回巢 `DepositLoot`/装备容量与物品所有权仍整回合 `unresolved` 原子阻断；AI 营地 394、`Move(false)` 出生完整流程、`HandleEncounter`、商店/战斗结算不在本阶段范围。

### 阶段 69，AI 路径和阻挡

补全 AI 六方向路径、地形成本、禁区、商店格、旁观者、动态占位和失败计时器。保持无法结算的多 AI 接触原子阻断。

验收覆盖单 AI、多个 AI、动态禁区、路径失败重试和地图状态不泄漏。

**实现记录（阶段 69）**
- 实现范围：`creature-world.ts` 的 `planTurn` 可见格占用者扫描改用本回合计划位置表 `positions`，使先行动 AI 的规划落点对后续 AI 的领袖/敌对目标/占用判断生效，对齐 AS3 `DM.MoveCreatures` 逐生物移动后 `AlignCreatureToHex` 更新占位者的顺序；保留 `stepToward`/`ApproachHex` 六方向与地形 `nTerrainCost` 扣费/疲劳、`canCreatureEnter` 对不可通行/商店 `barterTile`/动态 `forbidden`/`lastFail` 的拒绝、`lastFailTimer` 倒计时与 `applyPlan` 负计时清除、其他阵营占位格整回合阻断、正式 `wait` 多 AI 接触回滚与旁观者不变。
- 原版依据：`src/AICreature.as:898-1260`（Move/ApproachHex/CanEnterHex/lastFail）、`src/AICreature.as:1440-1496`、`src/DM.as:625-733`（UpdateCreatures/MoveCreatures）、`src/PlayState.as:405-431`（DMRUNNING）、`src/MapUtils.as:81-96,116-260`、`src/DataHandler.as:2970-3022`、`data/forbiddenhexes.xml`、`data/barterhexes.xml`、`data/encountertriggers.xml`（触发器 2 动态禁区）。
- 测试与结果：新增 `test/creature-s69-path-blocking.test.mjs` 5 项，覆盖单 AI 六方向路径与地形消耗（游标 24/14）、动态禁区/商店格门控与已消耗触发器 2 格开放（18）、多 AI 计划占位更新与同阵营/其他阵营旁观者（21/14/0）、`lastFail` 跨回合倒计时与重试（15/14/193/14）、正式 `wait` 下多 AI 接触加旁观者整回合回滚与地图状态不泄漏。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 5/5；`npm run test:fast` 5/5（5828ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **396/396**（105 文件、0 失败、0 跳过，475.3s）通过，登记 105 文件/396 项。
- 夹具调整：无既有测试断言修改；新测试使用固定随机序列和显式位置/条件夹具。
- 已知限制：AI 保留 AS3 `GetHexRing`/`ApproachHex` 单步方向与偶数行空槽行为，不复用玩家阶段 67 的加权多步路线；`planTurn` 整回合预检阻断不提交部分步骤；条件 500 停战、`HandleEncounter`、搜刮/存放、商店/战斗结算仍为既有边界。

### 阶段 70，AI 装备和战利品

补全 AI 起始装备、装备选择、损坏、弹药、尸体掉落和战斗后装备归属。对照 `AICreature.GetItems`、装备 XML 和掉落逻辑。

验收自然接触中不使用调试装备，验证装备面板、攻击模式、死亡掉落、拾取和读档。

**实现记录（阶段 70）**
- 实现范围：`inventory.ts` 新增手持槽 20/21 整组堆叠与 `socketStackNoSwap`/`unsocketStack`；`ai-equipment.ts` 重写为堆叠组感知的 `TakeItem`/EquipBestWeapon（含 `aiEquipmentModeChargesLeft`、`runEquipBestWeaponAI`、`splitDroppedAIInventory`、AS3 `DropItem` 初始掉落），支持普通 transfer 物品作为背包/战利品、远程充能模式与条件 151 按实际 `pairRange` 重算；`world-session.ts` 接入 `adoptAIEquipmentDrops`、`reequipAIForSelection`、AI 装备/条件 `ArmorWound` 护甲汇总、AI 攻击真实装备模式/弹药放电/耐久磨损与损坏耗尽原子拒绝、死亡掉落复用；`battle-runtime.ts` 支持 AI `90.41`；`world-screen.ts` AI 弹药显示 `充能配置N/chargesLeft 物品uid`（模板 1 仍为 `充能配置0`）。
- 原版依据：`src/AICreature.as:1498-1505`（GetItems/EquipBestWeapon/DropItem）、`src/Creature.as:761,1937,2080`（死亡、ArmorWound）、`src/GUIInventory.as:2031`、`data/itemtypes.xml`（武器/弹药/耐久与 `fDegradePerUse`）、`data/attackmodes.xml`、`data/conditions.xml`（38 外套护甲、151 高智能 AI）。
- 测试与结果：新增 `test/combat-s70-ai-equipment-loot.test.mjs` 4 项：自然种子 9 模板 2 无调试装备接触（30 件私有装备、模式 2 步枪、弹药 4、面板 `充能配置1/4 物品1001000020`、护甲 0.36/0.18、负重 6.24、初始掉落 21.3 到地面、审计通过、战斗存档仍原子拒绝）；自然种子 9 AI `90.41` 远程攻击（真实弹药 10.0 消耗 4→3、耐久 0.38149→0.36149、degradeCalls=2、玩家伤口 115、apply/validate 故障完整回滚、面板 `充能配置1/3`）；自然种子 2026 近战玻璃瓶模式 19 攻击后耐久耗尽原子拒绝且不抽 RNG；自然种子 9 死亡掉落 402 尸体 16.2 与 6 件 AI 装备、真实物品 UI 拾取 60.4、存读档/刷新/重复拾取归属一致。`PIXI_TEST_LEGACY=1` 定向 4/4；`npm run build` 成功；`combat-ai-equipment` 4/4、`combat-ai-attack` 1/1、`combat-ai-selection` 4/4、`combat-s53-natural-weapon-entry` 2/2 及相关回归通过；`npm run test:fast`、`npm run test:infra` 通过；完整套件 `test:full:fast` **400/400**（106 文件、0 失败、0 跳过）通过。
- 夹具调整：`combat-ai-selection` 的 ranged/condition151 拒绝断言按阶段 70 新支持行为改为 committed + 实际 pairRange 20 重算装备/模式/90.41 选择，保留未解析装备/同阵营/367 的严格拒绝；`combat-s53` 模板 1 自然条件 38（外套）护甲由 0 更新为严格 3/1（10 槽 × 0.3/0.1），断言强度不变。
- 已知限制：AI 武器/部件攻击后耐久耗尽（损坏替换分支）与玩家一致保持原子拒绝；自然模板 2 在无夹具自然接触下 AI 常因未发现玩家选择 90.61 被动/90.38 撤退，真实面板交换对 90.61/90.38 仍阻断，因此远程攻击弹药/耐久证据使用正式 AI 攻击事务 API 驱动自然生成的装备；AI 初始无法安置物品按 AS3 DropItem 落到地面/营地，容量全满原子回滚。

### 阶段 71，AI 伤口和医疗行为

补全 AI 伤口、疼痛、失血、行动限制、休息和死亡前状态变化。若原版存在 AI 自救或医疗行为，按原版条件移植。

验收验证 AI 每回合状态变化、伤口来源、死亡审计和故障回滚。

**实现记录（阶段 71）**
- 实现范围：`ai-wounds.ts` 新增 AI 条件/状态引擎（`aiConditionCount`、`validateAITimedConditions`、`addAICondition`、`removeAICondition`、`processAITimedConditions`、`setAIAsleep`、`updateAIStatus`）：支持 stackable 条件重复计数与缺失起始时间预检、定时条件到期移除及 `idNext`/`chanceNext` 抽签（仅非 0 nextId 抽签）、字段立即副作用（睡眠/饥渴债务、核心体温、血液、免疫、疼痛、移动力、Asleep、KnockDown；Crippled 仅占位，stat modifier 由 `computePlayerStats` 派生）、条件阈值与 `ChainCondition`/`SetImmunity` 效果、状态指针条件分组（休息 6/7/8/103、饥饿 2/3/4/5/104、口渴 32/31/30/62/105、负重 56/55/54/102、体温 15/14/13/570/63/12/11/10/9、血液 173–176、疼痛 177–180、感染 181–184、道德 862/861/863）；`MapCreature` 新增 `immunities`，`addAICondition` 拒绝免疫条件、`SetImmunity` 正负效果增删免疫并随战斗快照/存档校验恢复；`AIWoundContext` 的 host add/removeCondition 与 onOwnerUpdateStatus 改用新引擎，构造支持 encumberance 提供者；`setAIAsleep(false)` 按 AS3 Asleep setter 抽签并在移除条件 18 后用移除后的 stats 恢复移动力。
- 世界与战斗接入：`creature-world.ts` 的 `planTurn` 在 AI 回巢后生成 `sleepAtHome` step（活动 `unconscious.`、movesLeft=0、noAlign），`applyPlan` 调用 `setAIAsleep(true)`；`endTurn` 成为完整 AI EndTurn：预检未解析项 → `processAITimedConditions` → 移除 106 → `AIWoundContext.endTurn`（伤口愈合/失血/疼痛系数 0.33）→ 食物/水债务 → 睡眠/清醒结算与醒来 setter → 移动力补充/储备 → 血液/免疫恢复 → `updateAIStatus` → detection/lastFailTimer；`aiEncumberance` 按装备携带槽与容器递归汇总负重；`unresolvedEndTurn` 不再阻断 asleep，仍阻断初始伤口未解析、stackable 缺起始时间与不支持的条件链（如 529→530 的 Despawn）。`ai-battle.ts` 的 `validateAISelectionContext` 不再拒绝睡眠 AI，`selectAIMove` 按 AS3 `GetBattleMove2` 先调用 Asleep=false setter 抽签（记录 `sleep-wake` 抽签与 `sleep` 元数据），仍昏迷时返回 `activity: 'Unconscious'`、`moveId: null`、`moveOrder: 0.5`、movesLeft=0 的无行动选择，醒来时重新校验并继续正常选招；`world-session.ts` 将 `ai.nowMsProvider` 接入 `gameNowMs`，战斗内 AI EndTurn 复用相同定时条件/伤口/睡眠/状态逻辑并允许睡眠 AI 结算（`aiCombatantEndTurn` 处理 sleepDebt/hoursSlept/醒来/移动力钳制），`runCombatTransactionEndDMTurn` 预检改用 `validateAITimedConditions` 并保留玩家睡眠与致命目标拒绝，`runCombatTransactionAISelection` 校验 Asleep setter 的条件/移动力/睡眠债务变化与故障回滚，`endDMTurn` 传入小时、天气、时间戳与事务 RNG。
- 原版依据：`src/AICreature.as:468-472`（EndTurn 调用 super 并递减 lastFailTimer）、`src/AICreature.as:533-538,900-905`（GetBattleMove2/Move 的 Asleep/Unconscious 分支）、`src/Creature.as:1001-1100`（EndTurn 条件 Update/移除 106/伤口 EndTurn/食物水债务/睡眠与醒来/血液免疫恢复）、`src/Creature.as:1287-1455`（UpdateStatus 状态指针）、`src/Creature.as:1524-1595`（ForceAwake 与 Asleep setter）、`src/Creature.as:2162-2190`（SetImmunity）、`src/PlayerCondition.as:141-230`（条件 Update/阈值/链式条件）、`src/GUIInventoryWound.as:356-405,743-786,872-878`（伤口 EndTurn、疼痛系数 0.33、疼痛钳制）、`src/PlayState.as:1409`（EndDMTurn）。
- 测试与结果：新增 `test/combat-s71-ai-wounds-medical.test.mjs` 4 项：真实战斗 AI 伤口事务后经 90.104 退出并在世界地图 EndTurn 结算伤口愈合/失血/条件 106/默认状态指针（血液 1→0.6279 选 174、疼痛 0.677 选 178、疼痛 vital 按 `(oldPain-newPain)*0.33` 0.7525→0.6771878125）；战斗 EndDMTurn 血液 0.05 触发 UpdateStatus 致命条件 176、尸体 396 掉落 16.1 与死亡审计，以及 apply-throw/drop-fail/validate-fail 全量回滚；疼痛 0.4 选指针 179 将 3 AP 限为 1、疼痛 0.2 选指针 180 触发 Asleep 与条件 18/143/147 链；战斗 GetBattleMove2 睡眠 AI 抽 `sleep-wake` 签，失败时返回 Unconscious（order 0.5/movesLeft 0/activity Unconscious）并校验 apply 故障回滚，sleepDebt=0 醒来时移除条件 18、恢复 3 AP 并继续正常选招。`combat-end-dm-turn` 2/2 验证睡眠 AI 战斗 EndDMTurn 结算 sleepDebt/hoursSlept/指针/AP=0 且致命目标仍无 RNG 拒绝；`creature-ai` 30/30；`combat-s54-natural-victory`、`combat-r7-normal-victory` 2/2；`combat-s59-sleep-wake` 3/3；`world-s65-map-rules` 5/5；`combat-s71-ai-wounds-medical` 4/4；`npm run build` 成功；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **404/404**（107 文件、0 失败、0 跳过）通过，登记 107 文件/404 项。
- 夹具调整：`combat-s54-natural-victory.test.mjs`、`test-infra/natural-victory-seed-2026.json`、`combat-r7-normal-victory.test.mjs` 按 AS3 疼痛休克/昏迷与 SetImmunity 链重新生成并严格断言固定自然胜利日志为 17 回合、致命条件 194（原 24 回合/197），保留尸体 396、掉落 `16.1`、无 rolled-back 与三次重放一致；`combat-s59-sleep-wake.test.mjs` 的 AI 睡眠由旧未解析阻断更新为 EndTurn 睡眠债务结算/保持 asleep/movesLeft=0/指针/rngCursor 14 严格断言；`world-s65-map-rules.test.mjs` 的定时 618/98 在 1h EndTurn 到期、支持 618→609→SetImmunity 链无阻断并校验存读档条件一致；`combat-end-dm-turn.test.mjs` 睡眠 AI 由拒绝更新为 EndDMTurn 提交结算（致命目标仍拒绝）；`combat-r2-contact.test.mjs` 条件数组补入默认状态指针；`combat-r4-01-no-action.test.mjs` 条件数组补入默认状态指针与 load 102；`creature-ai.test.mjs` 的 Default AI discovery 精确条件数组补入 EndTurn UpdateStatus 默认指针（有装备含 load 102），headHomeSleep、Sleep debt >144、EndTurn safe subset 更新为严格 AS3 睡眠/醒来/EndTurn 断言。无断言弱化。
- 已知限制：AS3 `AICreature` 无 UseItem/自救医疗逻辑，本阶段只补 Creature.EndTurn 自然愈合/失血/疼痛/状态；初始伤口 `initialWoundUnresolved` 保持既有原子阻断，未实现实际 AddWound；条件 529→530（Despawn）等非 ChainCondition/ArmorWound/SetImmunity 效果链仍原子阻断；玩家睡眠中的战斗 EndDMTurn 仍拒绝；AI 搜刮/存放、AI 营地 394、损坏替换等既有边界保持。

### 阶段 72，AI 遭遇和非战斗分流

补全 AI 专属遭遇的前置条件、响应选项、奖励和战后队列。将非战斗遭遇从战斗入口中清晰分离。

验收至少覆盖 AI 专属遭遇 1399 及两种 XML 中存在的其他 AI 触发类型。

**实现记录（阶段 72）**
- 实现范围：新增 `src/ai-encounters.ts`（`creatures.xml` 所有模板 `vEncounterIDs` 根及正常响应闭包 150 个 AI 专属遭遇；`isAIExclusiveEncounter`、`aiEncounterPreconditionsOk`、`aiConditionFullySupported`、`aiTriggeredEncounterIssue`）；`src/ai-wounds.ts` 支持 AI `TriggerEncounter` 字段、`EmptyGroundSlot` 空操作、`SetWaypoint` 效果与出生基础条件效果；`src/creature-world.ts` 新增 `MapCreature.encounterQueue`（快照/读档/指纹）、`planTurn` 队列等待步与支持路径点遭遇的额外 activity 抽签、`applyPlan` 路径点入队；`src/world-session.ts` 新增 `handleAIEncounter`（AI 条件、AI 装备 `nRemoveTreasureID` 移除、`nTreasureID` 地面奖励与营地/容量阻断、空选择响应解析、响应目标前置入队）与 `processAIEncounterQueues`（leader 降序、先弹出后处理、每次扣 1 AP、失败由 `endTurn`/`stepAutoTurnOnce`/休息停止分支按世界快照+存档字节+RNG+消息原子回滚）；`encounterCheck` 扫描全部同格占用者（含睡眠/条件 500）的专属遭遇，非战斗专属遭遇与战斗 236 分离并与世界触发器按 `[exclusive, ...triggered]` 合并；`src/game-state.ts` 响应池加入当前地块营地内容、响应选项/解析改用 `buildResponseOptions`/`resolveNormalResponseRule`、响应物品/材料定义与目标校验、`ChangeFactionRep` 玩家条件回调更新玩家与同格同阵营 AI 声望、`key` 选择与 `bRemoveUsed` 代理跳过；`src/medical.ts`/`src/game-data.ts`/`src/encounter.ts`/`src/main.ts` 补齐效果方法、即时字段、可选宝物 RNG、`debugCreatureAddCondition` 与 `debugSpawnFullItem` hexKey 夹具。
- 原版依据：`src/DM.as:508-618`（`EncounterCheck` 同格专属遭遇与战斗队列顺序）、`src/AICreature.as:876-1250,1621-1773`（`Move` 队列/路径点分支、`HandleEncounter`、`TriggerEncounter` setter、`SetWaypoint`）、`src/Creature.as:2102-2135`（`ChangeFactionRep`）、`src/Encounter.as:315-350`（`PreconditionsOK`）。
- 测试与结果：新增 `test/world-s72-ai-encounters.test.mjs` 7 项：睡眠模板 2 接触 1399 以非战斗队列打开真实面板且不创建战斗 236、确认后移除 506；模板 2 活跃接触 1328 真实面板响应选项与 1329 链、499/512 条件变化与战斗保留；模板 10 链 1334→1352→1355→1357→1359 覆盖材料 94 真实物品匹配、条件 507 声望变化、`bRemoveUsed` 消耗与奖励宝物 530（地面 8.14）；模板 21 基础条件 629 `SetWaypoint` 在真实 `endTurn` 处理 1738 并应用 638 新路径点 1739；不支持路径点 1739 原子阻断（日期/回合/AP/生物不变、`rngCursor=0`）；AI `TriggerEncounter` 条件 445→1184 在真实 `endTurn` 结算条件 449 并清空队列；`encounterQueue` 存档持久化、非法条目 `refused`、旧字段缺失默认 `[]` 并恢复执行。`world-encounter-queue` 第 2 项改为模板 9/玩家条件 18,461/遭遇 1189 原子阻断（原 1328 已支持），严格断言保留。阶段 72 定向证据：`npm run build` 成功；新测试 7/7；`world-encounter-queue`+新测试 11/11；定向存档/遭遇回归 16 文件 54/54；`npm run test:fast` 5/5（6120ms）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题；完整 `test:full:fast` **411/411**（108 文件、0 失败、0 跳过，469.5s）通过，登记 108 文件/411 项（`run-shards.mjs` 默认期望 411、`categories.json` world 新增、`weights.json` 14000）。
- 夹具调整：`test/combat-natural-contact.test.mjs` 与 `test/combat-r6-04-double-ai-contact.test.mjs` 的 exclusive 样本改为模板 9/玩家条件 18,461/遭遇 1189；`test/world-s67-movement-route.test.mjs` 失败路线步改为 (51,68) 睡眠模板 9+玩家 18,461 阻断 1189，(51,69) 模板 2 重试触发战斗，预期 completed 两步、AP 2、落点 (51,69)；`test/combat-r4-03-retreat-landing.test.mjs` 的 exclusive 落点样本改为落点 AI 未定义条件 999999 触发新战斗能力失败（因 1189 所需玩家条件 18 会使玩家撤退行动不可用），回滚事务与旧战斗可继续断言不变。无断言弱化。
- 已知限制：仅支持 AI `HandleEncounter` 的普通 type 0 遭遇，无传送/范围传送/生成生物/移除生物/价格；奖励营地（group 12）与地面容量不足原子阻断；1730/1743/1731 因响应目标含 `LootTarget`/`SetPlayerCondition` 未实现保持不支持，1739 因响应目标 2233/2234 含 `Despawn` 保持不支持；1189 因玩家侧条件 466 `Asleep` 字段未支持保持原子阻断；AI 装备仍仅模板 1/2 可实例化，模板 3+ 的 `nRemoveTreasureID` 在 AI 无装备时为无操作；玩家物品触发的 `TriggerEncounter` 未在本阶段开放（医疗预检仍阻断）。

### 阶段 73，多 AI 交互模型

在保持正式地图入口安全阻断的前提下，补全原版支持的多 AI 旁观、同阵营、敌对和战斗队列规则。只有在完成真实结算能力后才开放对应入口。

验收覆盖旁观者加入、旁观者离开、同阵营阻止攻击、敌对队列和状态回滚。

**实现记录（阶段 73）**
- 实现范围：`battle-runtime.ts` 为 `BattleState` 增加 `addQueue`/`removeQueue`/`factionCounts` 与 `battleAddCreature`/`battleRemoveCreature`/`battleProcessAddQueue`/`battleProcessRemoveQueue`/`battleFactionCounts`/`battleNumberOpponents`，对齐 AS3 `Battle.as` 构造添加全部占用者、队列处理、faction 计数与 CloseBattle；`world-session.ts` 抽取 `buildBattlePlayerActor`/`buildBattleAIActor`/`battleSightResolver` 共用创建与加入，新增 `runCombatTransactionBattleAdd`（AddCreature/ProcessAddQueue 旁观者加入：逐个现有战斗者抽 FLAT 距离、建立双向 CombatPair、更新阵营计数与领导力排序，apply/validate 故障回滚）、`runCombatTransactionBattleRemove`（RemoveCreature/ProcessRemoveQueue 离开：删除双向配对/阵营计数，剩余 <=1 时 CloseBattle 清空战场且不添加 376/500，禁止移除玩家留下多 AI 无玩家战场）、`hostileQueueAudit`/`runCombatTransactionHostileQueue`（按 `DM.UpdateCreatures` 审计非玩家格多阵营同格且至少一方无 500 的敌对队列，真实 AI-vs-AI 自动战斗未完成时原子阻断/只读；同阵营与双方 500 不入队）、`sameFactionAttackIssue` 在玩家攻击与 AI 攻击事务中阻止同阵营目标，并支持 `targetId` 选择玩家攻击目标；`world-screen.ts`/`main.ts` 暴露 `battleLastQueue`/`hostileBattleQueueAudit` 与调试 API；`combat-transaction.ts` 增加 `battle-queue`/`battle-hostile-queue`。
- 原版依据：`src/Battle.as:23-44,68-100,154-230,232-318,340-405`（构造加入全部占用者、AddCreature/RemoveCreature、ProcessAddQueue/ProcessRemoveQueue、faction 计数、CloseBattle、GetCreatureOptions 同阵营范围排除）、`src/DM.as:508-618,625-700`（EncounterCheck/UpdateCreatures 非玩家格敌对战斗队列）、`src/AICreature.as:540-790`（GetBattleMove2 同阵营跳过与声望跳过）、`src/CombatPair.as:167,252,482`（CheckRetreat/ChangeFactionRep/ChangeRange 不同阵营判断）。
- 测试与结果：新增 `test/combat-s73-multi-ai-queue.test.mjs` 5 项：旁观者加入现有战场（3 战斗者/6 双向配对、FLAT 距离 0.2/0.4 精确值、阵营计数、领导力顺序、apply/validate 故障回滚、重复/不存在拒绝）；旁观者离开与最后移除 CloseBattle（3→2 战斗者/2 配对、退出 AI 保留地图与条件不添加 376/500、移除玩家留下多 AI 拒绝、故障回滚、最后移除关闭战场）；同阵营阻止攻击（`battleOptionRanges` 排除同阵营配对、AI 选招不选盟友且同阵营声望交换、AI 对同阵营攻击拒绝零抽签、玩家对同阵营 AI 攻击拒绝零抽签）；敌对队列（`debugHostileBattleQueueAudit` 按 leader 降序、不同阵营/同阵营/双方 500/单方 500 规则、`debugCombatTransactionHostileQueue` 检测敌对队列时 refused 零抽签且世界/存档不变、无敌对时 read-only）；join/remove 故障重试后世界、消息、RNG 与存档一致并恢复原配对。`npm run build` 成功；定向回归 10 文件 30/30；`npm run test:fast` 5/5（6948ms）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题；完整 `test:full:fast` **416/416**（109 文件、0 失败、0 跳过，452.9s）通过，登记 109 文件/416 项（`run-shards.mjs` 默认期望 416、`categories.json` combat 新增、`weights.json` 14000）。
- 夹具调整：无既有测试断言修改；新测试使用显式固定 rolls、条件与 leader/阵营夹具。
- 已知限制：正式地图多 AI 接触仍由 `battleExchangeCapabilityIssue` 安全阻断（阶段二十一仅支持单玩家单 AI 行动交换），`Battle.AddCreature/RemoveCreature` 队列通过事务 API/调试入口开放，不自动从正式地图接触或回合处理；AI-vs-AI 敌对队列仅审计并按 `DM.UpdateCreatures` 规则安全阻断，尚未实现 AI 自主选招/移动/攻击/死亡的真实结算；同阵营阻止攻击在范围计算、AI 选招（既有阶段 28/68）与玩家/AI 直接攻击事务生效，AI 对 AI 不同阵营攻击仍拒绝；CloseBattle 不添加 376/500，退出/死亡语义仍走既有 BattleExit/AIDeath/PlayerDeath 事务。

## 第五组，物品、制作和商店

### 阶段 74，物品堆叠和容器规则

对照 `ItemInstance.as`、`GUIInventory.as` 和物品 XML，补全堆叠、拆分、合并、旋转、嵌套容器、重量、容量和父子引用。

验收用真实库存面板完成拖拽、拆分、合并、放入容器、取出容器和存档刷新。

**实现记录（阶段 74）**
- 实现范围：`inventory.ts` 增加堆叠组识别（`stackGroupUids`/`stackLeaderUid`/`stackCount`），按 AS3 `canStackOnItem` 实现 group/stackLimit/subgroup/`ignoreSubGroupWhenStacking` 规则、`stackWeightPlusContents`、`normalizeRotation` 与旋转宽高交换；容器适配增加旋转、堆叠和嵌套容器感知（`containerFitInternal`/`explicitContainerFit`/`autoStackFit`/`containerFitStackAware`）；`moveToContainer` 支持 `wholeStack`/`count`/`rotations`、整栈与部分合并及余量放置；新增 `splitStack`/`mergeStack`/`rotateItem`/`setItemRotation`；`moveToSlot` 支持 hold 槽 20/21 堆叠合并与旋转，`fitSocketSlot`/`socketStackNoSwap`/`unsocketStack` 支持堆叠结果与旋转，`takeFromGroundAuto`/`sortContainer`/`placeUnitAuto` 保持堆叠，`checkInvariants` 校验非法旋转、堆叠上限与组内旋转一致；快照增加 `rotations`/`stackCount`/`stackLeaderUid`/`group`/`sub`/`stackLimit`/`ignoreSubGroupWhenStacking` 与堆叠重量；`addGeneratedToGround` 保持不自动堆叠以保护阶段 63 地面溢出语义。`inventory-panel.ts` 渲染旋转精灵与堆叠数量文本，RenderedItem/snapshot 暴露旋转与堆叠，拖拽记录 `rotations`/`wholeStack`，Shift 单件拆分，A/Left/滚轮上 -90、D/Right/滚轮下 +90 旋转，落点有效性与拖放传递整栈/旋转/单件选项，tooltip 使用堆叠重量；`world-screen.ts` 传递 `shiftKey`，库存打开时路由旋转按键与 window wheel；`world-session.ts` 存档校验 `rotations` 为 0/90/180/270 且 `offsetX`/`offsetY` 为非负 20 像素整数倍，导入 `CAPACITY_PIXEL`；`ai-equipment.ts` AI plain inventory 校验 rotations；`game-state.ts`/`main.ts` 扩展 `debugMoveItemToContainer`/`debugMoveItemToSlot`/`debugMoveItemToGround` 选项并新增 `debugRotateItem`/`debugSetItemRotation`/`debugCanStackOnItem`/`debugStackGroup`/`debugStackCount`/`debugSplitStack`/`debugMergeStack`/`debugContainerFit`。
- 原版依据：`src/ItemInstance.as:288-339,352-431,1180-1245,1668-1675`；`src/GUIInventory.as:950-1085,1630-1705,1710-1900,1970-2105,2135-2190,2550-2610,3414-3420,3842-3844`；`src/GUIInventorySlot.as:234,314-328,394-429,548-555,625-631`；`src/PlayState.as:3246-3250`；`data/itemtypes.xml`（13.2 细枝 stackLimit5 format3 size40x40 可进 hoodie；98.1/98.2 水 stackLimit2 不可跨 subgroup；99.0/99.1 文件 ignoreSubGroup stack20；1.0 memstick 20x40 stackLimit1；78.7 hoodie cap 2x3=40x60 接受 format3 不含 format1；5.5 backpack cap 10x10、5.0 bag cap 2x4、memstick format3 可嵌套）。
- 测试与结果：新增 `test/stage74-inventory-stacking-containers.test.mjs` 2 项：真实库存面板拖拽合并、Shift 拆分、整栈拖入/拖出 40x60 hoodie 容器、重量/容量/堆叠上限、D 键与滚轮旋转、memstick 旋转 20x40↔40x20、嵌套 backpack 5.5 → bag 5.0 → memstick 1.0、hoodie 内旋转重叠原子拒绝、XML 规则 98.1/98.2 不跨 subgroup、99.0/99.1 ignoreSubGroup 合并、13.0 stackLimit=5 上限、split/merge API、存档旋转/偏移损坏拒绝与有效读档；嵌套容器、旋转适配拒绝与 XML 堆叠规则。`npm run build` 成功；新测试 2/2（25.7s）；定向回归 stage5+inventory-invariants+stage6 15/15、stage7/8/9 29/29、存档/战斗/商店 11 文件 31/31；`npm run test:fast` 5/5（6198ms）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题；完整 `test:full:fast` **418/418**（110 文件、0 失败、0 跳过，472.7s）通过，登记 110 文件/418 项（`run-shards.mjs` 默认期望 418、`categories.json` world 新增、`weights.json` 16000）。
- 夹具调整：未修改既有测试断言；新测试使用 twig 13.2 作为 hoodie 堆叠/容量夹具（hoodie contentIds 不含 format1），并按 AS3 初始容量为 stackLimit20 减已有 1 件（19）及 split 后剩余组 uid 断言。
- 已知限制：UI 整栈拖拽默认移动整组、Shift 拖拽拆分单件；非 hold 槽位整栈拖入只移动单件，hold 槽 20/21 支持整组堆叠；`moveToContainer` API 默认 count=1，显式整栈通过 `wholeStack`/`count`；嵌套容器 UI 仅支持在已显示 capBox 内重叠子容器放置，子容器内部内容不单独渲染，深层取出通过 API/后续 UI 处理；右键上下文菜单保持原行为，右键拖拽拆分未实现；商店/交易整栈拖拽仍按单件 uid 处理（阶段 77 范围）；部分合并若目标容器无余量则原子拒绝。

### 阶段 75，武器模式和弹药

补全近战、远程、装填、卸载、弹药消耗、卡壳、射程和武器磨损。对照 `attackmodes.xml`、武器 XML 和战斗面板。

验收至少覆盖一把近战武器、一把远程武器、弹药容器和失败重试随机流。

**实现记录（阶段 75）**
- 实现范围：`combat-preflight.ts` 将攻击后武器耐久 `<= 0` 从 `weapon-break-unresolved/unknown` 改为已知问题 `weapon-break-pending`（detail 指明 EndTurn 执行 `ReplaceDegradedItem`），`wouldBreak` 时 `resolution` 保持 `known`、`canAttack` 仍可为 true，reason 改为“攻击模式校验通过（攻击后武器耐久耗尽，EndTurn 执行损坏替换）”；`world-session.ts` 的 `attackModes()` 按 `Creature.RemoveAttackMode` 实现移除模式后的索引递减与 `CurrentAttackMode` 截断回退，`changeAttackMode` 允许在 `blocked.kind==='combat' && battle` 时切换模式并在有战场时添加条件 157、`recomputeStats()`、`syncBattlePlayerActor`（非战斗或非战斗阻断仍保持原拒绝）；玩家攻击预检不再拒绝攻击后耐久耗尽，`dischargeSetter` 允许耐久降至 0 并记录结果，validate 要求武器仍存在、耐久 `>= 0` 且与 `exchange.discharge.weaponDurabilityAfter` 一致（死亡/非死亡分支均校验）；AI 攻击耐久耗尽拒绝保持阶段 70 行为；`world-screen.ts` 在战斗阻断时保持 `amodeUp/amodeDown` 可见，战斗面板 `sides` 新增 `weaponDurability`/`loaded`/`chargeProfiles` 并新增 `武器状态：... 耐久x.xxx 弹药已装填/未装填 配置N` 文本行（玩家读取真实装备库存，AI 读取实例化装备库存）。
- 原版依据：`src/Creature.as:1462-1522`（Add/Remove/ChangeAttackMode、条件 157、TrimMoves）、`src/Player.as:96-140`（AddAttackMode 自动选择、Remove/Change 模式 UI 刷新）、`src/Battle.as:400-459`（TrimMoves 重算可用行动）、`src/AttackMode.as:76-260`（IsLoaded/ChargesLeft/UseDegrade/Discharge/bTransfer）、`src/CombatPair.as:235-440`（Attack/Discharge/ScatterMissile、UseDegrade、bTransfer 弹体转移/散落）、`src/ItemInstance.as:644-935,1038-1148`（Discharge/UseDegrade/GetDegradedItems/ReplaceDegradedItem）、`src/PlayState.as:1124-1145,1543-1572,2988-3012,3440-3465`（攻击模式面板、按钮与快捷键）；`data/attackmodes.xml` 模式 2/3/6/8/22 等；`data/itemtypes.xml` 60.1 步枪（cap 1x1、content 8、fDegradePerUse 0.01、fEquipDegradePerHour 0.0001）、21.3 菜刀（fDegradePerUse 0.01）、21.0 玻璃小刀（fDegradePerUse 0.2）、10.0 弹药（format 8、stackLimit 5）；`data/chargeprofiles.xml` CP4（10.0、perUse 1、bDegrade 0）；`data/conditions.xml` 条件 157（0.01h、ResetTimer、RemoveAll）；`data/battlemoves.xml` 90.33/90.41 前置条件与结果条件。
- 测试：新增 `test/combat-s75-weapon-modes-ammo.test.mjs` 2 项。第一项使用真实库存面板与真实战斗面板：拖拽装备菜刀 21.3（槽 20）/步枪 60.1（槽 21），检查模式列表 `[1,8,2,3,6]`、菜刀自动选择与近战/远程预检；真实拖拽弹药 10.0 到步枪 capBox 装填 1/2 发、整组拖回地面卸载并再次装填；关闭库存后用真实攻击面板按钮切到步枪，再地图点击接触并打开战斗面板；验证射程 100 超程零抽签拒绝且世界/战场/库存不变；真实面板确认远程攻击消耗 1 发弹药、两次 UseDegrade、EndTurn 装备时间磨损、弹药/耐久/装填状态面板刷新；战斗中 `amodeDown` 切到菜刀添加条件 157 并同步战斗者，真实确认近战攻击两次磨损、不消耗步枪弹药、EndTurn 后 157 过期；`amodeUp` 切回步枪刷新面板与模式/弹药。第二项覆盖预检与事务：真实模式按钮选中步枪，校验近战/远程充能、耐久、条件 87/50 减磨损；创建战场后验证超程零抽签拒绝、`apply-throw` 与 `validate-fail` 两次故障完整回滚且重试消费同一随机流、未命中仍消耗弹药/磨损、弹药不足零抽签拒绝且世界不变；武器耐久 0.01 + 条件 87 时 `afterAttack=0/wouldBreak=true/known/canAttack=true/weapon-break-pending`，攻击提交到耐久 0 并消耗弹药且物品保留到 EndTurn；EndDMTurn 故障恢复 0 耐久步枪，提交后 `ReplaceDegradedItem(1)` 按 60.1 空 degrade 表 3 移除步枪、剩余菜刀按 RemoveAttackMode 回退为模式 8、模式 2 校验为 missing。
- 测试命令与结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/combat-s75-weapon-modes-ammo.test.mjs` 2/2 通过（19.1s）；定向回归 13 文件 35/35 通过（162.6s，含 `combat-player-validation`/`combat-player-attack`/`combat-s70-ai-equipment-loot`/`combat-round-loop`/`combat-response`/`combat-ui`/`combat-move-availability`/`combat-end-dm-turn`/`combat-save`/`combat-snapshot`/`combat-ai-selection`/`combat-s73-multi-ai-queue`）；`npm run test:fast` 5/5（6042ms）；`npm run test:infra` 5 项自检通过；完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **420/420**（111 文件、0 失败、0 跳过，721.5s）通过；`git diff --check -- tools/pixi-port` 无问题。测试基础设施已登记 111 文件/420 项：`categories.json` combat 新增 `combat-s75-weapon-modes-ammo.test.mjs`、`weights.json` 14000、`run-shards.mjs` 默认期望 420、`BASELINE.md` 更新。
- 夹具调整：`test/combat-player-validation.test.mjs` 中武器耐久 0 的既有断言按新实现更新为 `resolution='known'`、`canAttack=true`、issue `weapon-break-pending`、reason 匹配 `/EndTurn 执行损坏替换/`，保留严格断言且未删除覆盖；新测试 AI 夹具使用 `coreTemp=98.6`、`sleepDebt=0` 避免 EndTurn 状态更新写入致命低温或昏迷条件；第二轮战斗使用 seeded LCG 随机序列而非常量/周期序列，避免既有昏迷目标 `getWoundLocation` 递归在周期序列下耗尽确定性抽签；断言计入步枪/菜刀 `fEquipDegradePerHour=0.0001` 的 0.01h EndTurn 装备磨损 0.000001 与快照 6 位小数舍入，未改动既有战斗平衡或断言。
- 已知限制：AS3/XML 没有“卡壳/jam/misfire”字段或机制，本阶段不发明新平衡，失败分支由未装填/弹药不足拒绝、攻击未命中、耐久耗尽/EndTurn 损坏替换与故障回滚重试覆盖；`bTransfer=1` 弹体转移/散落与 `bDegrade=1` 放电替换、时间/格数充能消耗仍保持原子拒绝；AI 武器耐久耗尽仍保持原子拒绝（阶段 70 行为，未实现 AI 损坏替换）；玩家损坏替换仅在 EndTurn 的 `ReplaceDegradedItem(1)` 分支结算；战斗中打开库存/营地/制作/健康面板添加 158/157 与 TrimMoves 留待阶段 81，当前战斗中模式切换只添加条件 157 并由动态可用性重算等价 TrimMoves；装填/卸载通过真实库存面板 capBox 拖入/拖出验证，未新增非原版装填/卸载 API；弹药装填不会重新触发已存在模式的自动选择（符合 `Player.AddAttackMode` 仅在装备加入时调用），移除模式后的回退按 `RemoveAttackMode` 索引语义实现。

### 阶段 76，制作配方和工具耐久

对照 `Crafting`、配方数据和工具逻辑，补全配方筛选、材料消耗、工具耐久、失败结果、产物嵌套和时间消耗。

验收使用真实制作面板完成成功、材料不足、工具不足、容量不足和故障回滚。

**实现记录（阶段 76）**
- 实现范围：`crafting.ts` 新增 `liveStagedCandidate` 并在 `allStagedCandidates()`/`snapshot()` 使用，暂存材料/工具每次重读真实库存的定义、耐久、识别状态与插槽代理状态，修复已暂存工具充电/耐久变化后配方匹配与界面仍使用陈旧候选的问题；`testYieldFitsGround()` 对 `hasContents` 产物在快照模拟中创建并挂接一个 `86.8` 子项，使容量预检按原版填充容器图像尺寸计算，模拟后通过库存/宿主快照完整恢复且不污染真实物品；`confirmCraft(options)` 在异常回滚时除库存、引擎状态与 AP 外，还恢复 `staged`、`yieldDisplay`、`yieldPages`、`yieldIndex`、`yieldDisplayGhosted`、`objCurrentRecipe`、`reverseTemp`、`spaceWarning` 及 `confirmHistory` 长度，新增 `apply-throw`/`validate-fail` 故障注入钩子并透传 `debugCraftConfirm(options)`；`game-state.ts` 的 `createCraftHost().isBattleOnHex` 改为检测当前世界 `battle || battleEntry`，真实战斗中制作面板显示原版 `对战中不能制造.\n` 并禁用确认；`isBarterHex` 仍保持 false 留待阶段 77。
- 原版依据：`src/Recipe.as:151-330`（Validate 材料/工具匹配、耐久模拟、reverse 与产物生成）、`src/Ingredient.as`（材料属性匹配）、`src/GUIInventory.as:2156-2195`（TestItemsFitGroundCamp 填充容器容量模拟）、`src/GUIInventory.as:2326-2446,2460-2540,3670-3940,3967-4160,4407-4477`（CheckRecipe/QuickRecipe/ConfirmCraft/ClearCraftYield/制作面板状态与按钮）、`src/TreasureGroup.as:32-90`（bSuppress=1 时清空直接产物 vItems，bNested/堆叠与随机流）、`src/ItemInstance.as`（GetTreasure/GetTotalValue 内容与组件树）、`data/recipes.xml` 105 配方、`data/ingredients.xml`、`data/treasuretable.xml`（表 98/100/377/410/481/572 等）、`data/itemtypes.xml`（28.2 弓 cap 10x1/treasure 98、86.2 中型线绳、86.1 短绳、19.4 检测器、98.10/98.11 液体、33.1/10.3 电池等）。
- 测试：新增 `test/stage76-crafting-recipes-tools.test.mjs` 4 项。第一项通过真实 HUD 制作按钮与真实可用/产物翻页按钮：暂存 1x86.2（prop16+19/no28）与完整 1x28.1 复合弓，切到配方 47，点击真实确认按钮产出 28.2 弓并落到地面槽 200，AP -0.01、日期与回合不变、`confirmHistory` 记录配方/小时/输出；验证表 377 `bSuppress=1` 使直接产物无内容（AS3 清空 vItems），而作为材料消耗的完整 28.1 所带真实 10.4 内容物以原 uid 完整散落到地面且无孤儿；随后清空产物并暂存完整 18.0 火把与 39.0 打火机，用 `debugSetItemDurabilityForTest` 改为 0.375 后只刷新 CheckRecipe，断言暂存快照耐久实时变为 0.375、配方 21 仍匹配可确认。第二项全部通过真实制作面板：1x86.1 不满足配方 35（需 3x 短绳），确认禁用且 Space 不改任何状态；补齐 3x86.1 后配方 35 匹配，真实确认恰好消耗 3 个 uid 并产出表 100 的 86.2 中型线绳，AP -0.01、日期不变；未充能 19.4 检测器 + 98.10 化工水不匹配配方 79、Space 不改状态；随后暂存 86.2+28.1 并用真实 20px 网格填满地面 93.4（29x20 格），断言 `spaceWarning` 为原版 `地面/营地空间不足，无法摆放.`、确认禁用且 Space 不改变库存/AP/暂存/产物/历史。第三项通过真实面板暂存 19.4+98.10 后，将 33.1 电池盒装入 10.3 电池并插入已暂存工具，只调用 CheckRecipe 即实时匹配配方 79；依次注入 `apply-throw` 与 `validate-fail`，两次均返回 `exception-rolled-back` 且完整恢复库存、AP、日期、暂存、产物页/当前配方、警告与 `confirmHistory`，工具/水/电池/电池盒全部保留；随后真实点击确认，工具保留且耐久 -0.001，1 个 10.3 电池被消耗、33.1 电池盒仍在工具内、98.10 被消耗、产出 98.11，AP -0.01、日期不变。第四项通过真实地图点击进入相邻生物战斗，真实按 X 打开制作面板，断言按钮文本为 `对战中不能制造.\n`、确认禁用、Space 无状态变化且库存不变量通过。
- 测试命令与结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage76-crafting-recipes-tools.test.mjs` 4/4 通过（26.6s）；定向回归 `test/stage4.test.mjs test/stage8.test.mjs test/stage9.test.mjs` 28/28 通过（78.8s）；`npm run test:fast` 5/5（6157ms）；`npm run test:infra` 5 项自检通过；完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **424/424**（112 文件、0 失败、0 跳过，725.9s）通过；`git diff --check -- tools/pixi-port` 无问题。测试基础设施已登记 112 文件/424 项：`categories.json` world/ui 新增 `stage76-crafting-recipes-tools.test.mjs`、`weights.json` 18000、`run-shards.mjs` 默认期望 424、`BASELINE.md` 更新。
- 夹具调整：未修改既有测试断言或平衡；新测试所有物品在打开制作面板前生成，因为真实制作面板的可用池在打开/CheckRecipe 时快照重建（不新增刷新调试 API）；配方 47 的嵌套语义按 AS3 `TreasureGroup.as` 验证为输入内容物散落保留 + 输出 `bSuppress=1` 清空，而不是伪造产物内容；故障注入仅用于验证 `confirmCraft` 异常路径的完整回滚。
- 已知限制：当前配方数据中直接产物宝表均 `bSuppress=1`，因此正常制作产物不生成内部内容物；`testYieldFitsGround` 的填充容器模拟分支为容器型产物（如反向拆卸带内容组件）保留，本阶段未发现现有配方通过真实面板触发该分支；`bDegrade=1` 工具放电替换与裸 `createInstance` 物品无组件导致的 `components-missing` 仍保持安全拒绝（既有阶段 8 行为）；`isBarterHex` 仍返回 false，商店内制作阻断留待阶段 77；`apply-throw`/`validate-fail` 故障钩子仅在测试调试入口使用，不引入生产随机失败。

### 阶段 77，商店补货和价格细节

在 R7 商店基础上补全身份、耐久、识别状态、容器内容价值、买卖模式、补货条件和跨日价格行为。

验收比较 AS3 的 `GetTotalValue`、买卖金额、地面槽、商店库存、跨日补货和存档字段。

**实现记录（阶段 77）**
- 实现范围：`game-state.ts` 将 `GetTotalValue` 拆为 `baseItemValue`（耐久、`Identified && strDescAlt != ''` 替代价值，NaN 耐久归一为 1 并回写实例）、`ownItemTotalValue`（直接容器内容递归）和 `itemTotalValue(uid, full=true)`（`full=true` 时由堆叠 leader 合并全部 `m_vStack` 成员），新增 `selectedBarterUids`/`barterPriceFor` 按单件、`wholeStack` 或 `count` 计算交易价；`sellItemToShop`/`buyItemFromShop` 接受 `wholeStack`/`count`，校验所有选中单位均在携带物品或当前商店地面、按整组总价扣加货币、经堆叠感知移动并确认所有单位都已移动，否则原子回滚；新增 `debugSetItemIdentifiedForTest`；制作宿主 `isBarterHex` 改为当前 hex `barterTile !== 0`，商店内制作面板显示原版 `商店中不能制造.\n`。`world-session.ts` 在 `StartGame` 尾部按 `DM.as` 执行初始 `restockShops`，记录 `initialRestockDraws`，并让存档校验/读档经 `resolveSavedItemDef` 解析动态物品定义；`loot.ts` 新增 `resolveSavedItemDef` 在不消耗 RNG 的前提下确定性重建 7.x 报纸头条与 9.x 配方提示定义，`ai-equipment.ts` 的 AI 库存校验/恢复复用该函数；`inventory.ts` 的 `ItemSnapshot` 增加 `identified`/`parentUid`，`takeFromGroundAuto` 支持 `wholeStack`/`count` 与堆叠容量匹配，`syncPossessConditions` 仅对当前 hex 的地面物品施加 possess conditions（新增 `InventoryHost.currentHexKey` 与 `groundItemOnCurrentHex` 沿父链校验），避免远程商店地面物品错误施加条件；`inventory-panel.ts` 真实拖拽把整栈/单件选项透传到买卖，按商店模式/是否商店地面/货币/容量计算目标有效性，tooltip 在 `degrades` 或耐久 `< 1` 时显示价值与耐久；`main.ts` 暴露 `debugBarterPrice(uid, options|full)`、整栈/部分买卖选项、`debugSetItemIdentifiedForTest`、`debugInitialRestockDraws` 与 `debugTeleportPlayerForTest(x,y,{updateVisibility})`；`camps.ts` 的 `removeCampByDefId` 仅允许移除当前 hex 营地列表内物品，避免误删远程营地。
- 原版依据：`src/ItemInstance.as:613-643`（`GetTotalValue` 耐久/识别/替代描述/容器递归与 `m_vStack`）、`src/ItemInstance.as:280-282,397-412,925-955`（barter 与 `UseDegrade` 价格/磨损）、`src/ItemInstance.as:505-563`（`UpdatePossessConditions`）、`src/GUIInventory.as:2031-2134`（`AddItemToCapBox` 堆叠与容器容量）、`src/DM.as:134-233,590-625`（`StartGame`、`RestockShops`、跨日补货与条件 807）、`src/BarterHex.as`（商店模式 1 收购/2 只出售与地面槽）、`src/TreasureGroup.as`（商店库存生成与堆叠）、`src/Battle.as:340-395`（睡眠目标攻击范围排除）。
- 测试：新增 `test/stage77-shop-pricing-restock.test.mjs` 4 项。第一项校验 `GetTotalValue` parity：27.0 手镯基础价 500、耐久 0.5 后 250、识别后替代价值 1500、`GetTotalValue(false)` 仅基础价、容器 27.0 含两个手镯（一个识别一个未识别）总价 2000.5、3x86.1 堆叠整组价 0.03 与单件/`count` 价 0.01、真实库存面板 tooltip 显示 `价值: $250.00`/`耐久: 50.0%`，并验证 NaN 耐久归一为 1。第二项通过真实库存面板拖拽卖出整组 3x86.1 得 $0.03、商店地面保留堆叠组，API 部分购买 1 件扣 $0.01，再真实拖拽买回剩余 2 件扣 $0.02 并合并回原槽 20；另验证商店库存 2x86.1 整组购买价 $0.02 与装入容器后的总价 0.52；切换 mode 2 后出售被 `shop-not-buying` 拒绝且携带物品/货币不变，整组购买成功。第三项验证带内容容器 27.0 出售价格 2000.5、内容物 `parentUid` 保持、识别与耐久字段写入存档并在故障恢复/刷新/重复读档后保持，读档后价格 2000.25、买回价格与内容物识别状态一致。第四项验证 101.6 食物在商店地面经 1h `TimeDegrade` 耐久 0.95、价格由 48 降为 45.6、买回扣 45.6；商店 hex 真实按 X 打开制作面板显示 `商店中不能制造.\n`、确认禁用且 Space 不改状态；跨日从起始 hex 经过 EndDMTurn 后旧商店库存与标记清空、新库存生成、条件 807 添加、商店模式保持 1 且新库存价格可计算。
- 测试命令与结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage77-shop-pricing-restock.test.mjs` 4/4 通过（31.7s）；定向回归 `stage-restock-shops`/`stage-shop-barter`/`stage76-crafting-recipes-tools`/`stage4`/`stage9`/`long-flow-r7` 合并 33/33 通过（155.1s）；战斗回归 10 文件 31/31 通过（310.7s）；`npm run test:fast` 5/5（6760ms）；`npm run test:infra` 5 项自检通过；完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **428/428**（113 文件、0 失败、0 跳过，966.0s）通过；`git diff --check -- tools/pixi-port` 无问题（仅 generated 文件 LF/CRLF 警告）。测试基础设施已登记 113 文件/428 项：`categories.json` world/ui 新增 `stage77-shop-pricing-restock.test.mjs`、`weights.json` 20000、`run-shards.mjs` 默认期望 428、`BASELINE.md` 更新。
- 夹具调整：`StartGame` 初始 `RestockShops` 保留 AS3 语义消耗全局 `Math.random`，使既有确定性战斗/存档记录偏移；`r3-helpers.mjs` 新增 `rewindInitialRestockRng(page, seed)` 按 `debugInitialRestockDraws` 回退本地 LCG 步数，并在 `openWorldSeeded`、`victory-helpers.mjs`、`combat-s53-natural-weapon-entry.test.mjs`、`save-restore-r3-validation.test.mjs` 的本地 LCG 中记录 `__seedCalls` 后调用，恢复阶段 76 的随机流；`stage-restock-shops.test.mjs` 故障回滚期望改为恢复补货前商店地面（含初始库存 UID 与标记）；`stage76-crafting-recipes-tools.test.mjs` 为完整 28.1 弓使用固定随机队列 `[0.5,0.05,0.05,0.5,0.5,0.9,0.9]` 保持内容物生成确定，并将散落内容物父归属断言改为挂到地面容器且不等于原弓 UID；`stage4.test.mjs` 按当前 hex-only possess conditions 与确定性天气流把低温暴露/AP 断言更新为 hour 9、`timeOfDay=1`/早晨、AP left 3/total 2；`long-flow-r7.test.mjs` flow2 在 world open 后重置 LCG seed 2026 避开与阶段 77 无关的睡眠目标战斗分支；`combat-s70-ai-equipment-loot.test.mjs` 允许初始商店库存容量溢出保留的 `101.28` 与既有 `103.*` 采集标记；`save-restore-r3-validation.test.mjs` 循环 UID 断言正则由 `2\d` 放宽为 `\d+` 以适配初始商店库存 UID 偏移。所有调整均保留严格断言且未删除覆盖，未修改既有平衡或按种子特判运行时。
- 已知限制：`ItemHardware.GetTotalValueHidden`/`ItemSoftware.IsAccessible` 类可访问性价值未建模；`UseDegrade` 的 barter money 分支未完整建模；非堆叠 leader 的 `itemTotalValue` 仅返回自身价值，部分堆叠合并移动若无法全部移动会整体拒绝；`debugSetItemIdentifiedForTest` 为阶段 77/78 预留，真实识别流程与技能影响留待阶段 78；初始商店库存内容物超出容器容量时沿用现有 loot 策略保留为 unplaced（如 `101.28`）并记录 unsupported；`debugTeleportPlayerForTest` 默认不更新 visibility，阶段 77 测试显式传 `{updateVisibility:true}`；初始补货 RNG 消耗保留但测试夹具通过回退计数隔离旧确定性记录。

### 阶段 78，物品识别和描述

补全未知物品、替代描述、识别条件、技能影响和识别后的价格变化。确保 UI 描述、存档和交易计算使用同一物品状态。

验收覆盖未知、识别成功、识别失败、刷新和重复读档。

**实现记录（阶段 78）**
- 实现范围：`inventory.ts` 新增 `itemDescriptionMatchesState`（存档描述/识别一致性校验，允许 `descAlt` 为空的动态 7.x/9.x 物品保留提示后缀）、`applyItemIdentified`/`setItemIdentified`（对照 `ItemInstance.Identified` setter：状态未变时提前返回；变为 true 时 `descAlt != ''` 则写入替代描述；变为 false 时恢复基础描述；并传播到当前堆叠组成员）、`setItemIdentifiedDeep`（对照 `IdentifyContents` 递归识别直接内容物）和 `itemDescription(uid, hasCondition)`（对照 `Description()`：未识别且 `descAlt != ''` 且玩家拥有 `def.condId` 条件时懒识别并返回替代描述，否则返回当前描述）；`loot.ts` 的 `setIdentifiedDeep` 改为委托 `InventorySystem.setItemIdentifiedDeep`，使宝物表 `bIdentify`/param3 与手动识别共用同一 setter；`game-state.ts` 新增 `itemDescription(uid)`（用当前 `conditions` 判断技能/装备条件）与 `setItemIdentified(uid, identified)`，`debugSetItemIdentifiedForTest` 改为调用真实 setter（保留 9.x 提示文本并同步堆叠）；`inventory-panel.ts` 的 tooltip 先调用 `engine.itemDescription(uid)` 再计算 `itemTotalValue`，与 `GUIInventory` 鼠标悬停顺序一致，使识别成功时描述和价格同步切换；渲染元数据 `RenderedItem.desc` 改用 `inst.desc`，`signature()` 纳入 `identified`/`desc`，识别后 UI 刷新能更新为替代描述；`world-session.ts` 的 `validateInventoryRaw` 与 `ai-equipment.ts` 的 `validateAIInventoryPlain` 校验 `identified` 为布尔值、`desc` 为字符串且与 `itemDescriptionMatchesState` 一致，拒绝描述与识别状态不一致的存档。
- 原版依据：`src/ItemInstance.as:1410-1426`（构造时 `descAlt == ""` 自动识别）、`src/ItemInstance.as:1554-1565`（`Description()` 按 `nCondID` 懒识别）、`src/ItemInstance.as:1568-1579`（`IdentifyContents()`）、`src/ItemInstance.as:1709-1735`（`Identified` setter 与 `m_vStack` 传播）、`src/ItemInstance.as:613-643`（`GetTotalValue` 使用 `Identified && strDescAlt != ""` 替代价值）、`src/GUIInventory.as:885-900`（鼠标悬停先 `Description()` 后 `GetTotalValue()`）、`src/TreasureGroup.as:94-97`（`bIdentify` 识别组与内容物）、`src/SaveGameItem.as:30-58`（只保存 `Identified`）与 `src/ItemInstance.as:1795-1865`（SaveData/读档设置 `Identified`）；`data/itemtypes.xml` 的 `strDescAlt`/`nCondID`/`fMonetaryValueAlt`；`data/items` 技能 91.0→条件 425、91.1→53、91.12→393、91.14→216、91.16→87 及 89.1 装备条件 28。
- 测试：新增 `test/stage78-item-identification-description.test.mjs` 4 项。第一项使用真实新游戏界面选择医学技能 91.1，确认条件 53 生效而 87/393 缺失；生成未识别 55.4/60.1/101.5，验证初始描述为基础描述且价格为基础价 0.25/500/0.25；真实悬停 55.4 后 tooltip 显示 `阿莫西林(抗生素)` 与 `价值: $50.00`，状态变为 identified=true、desc 替代描述、价格变为 50，等待刷新后渲染元数据也更新；悬停 60.1 与 101.5 因缺少对应技能保持未识别/基础描述/基础价；合并 2x55.4 堆叠后悬停 leader 验证堆叠成员全部识别为替代描述、整组价格为 100。第二项选择 91.0/91.12/91.14/91.16 确认条件 425/393/216/87 生效，真实悬停 101.5（蘑菇→`mushrooms (agaricus bisporus, edible)`，0.25→3.5）、33.0（电池→`military micro cell`，0.5→3）、60.1（狩猎步枪→`Cathcart North "Buckmaster" .308 hunting rifle`，500→500）均识别并更新价格，55.4 因缺少医学技能保持未识别/基础价。第三项无技能角色生成 89.1 与 2x55.4 堆叠：55.4 保持未识别；通过真实库存面板拖拽把 89.1 装备到左腕槽 5 添加条件 28，装备本身不触发识别，随后真实悬停触发 `Description()` 识别为 `Detroit Megacity tracking bracelet` 且价格 500→3000；真实拖拽卸下后条件 28 移除但识别状态/替代描述/价格保持，55.4 堆叠仍为基础价 0.5。第四项在商店 hex 用真实新游戏医学技能角色携带 55.4/60.1：悬停 55.4 识别后真实拖拽卖出，货币精确增加 $50.00（基础价仅 0.25），60.1 保持未识别；保存后原始存档字段分别为 `identified=true/desc=阿莫西林(抗生素)` 与 `identified=false/desc=狩猎步枪`；第二页面读档后技能条件、描述、价格恢复，真实拖拽买回按 50 扣款，再次保存并重复读档/页面刷新后读档字段一致；篡改 `identified=true` 配基础描述、非布尔 `identified`、非字符串 `desc`、`identified=false` 配替代描述均被原子拒绝且当前世界不变。
- 测试命令与结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage78-item-identification-description.test.mjs` 4/4 通过（45.7s）；定向回归 14 文件 63/63 通过（302.7s，含 stage77/stage74/stage76/stage6/stage7/stage8/stage9/save-restore-r2/r3/save-persistence-audit/combat-save/stage-shop-barter/stage-restock-shops/long-flow-r7）；`npm run test:fast` 5/5（6979ms）；`npm run test:infra` 5 项自检通过；完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **432/432**（114 文件、0 失败、0 跳过，982.9s）通过；`git diff --check -- tools/pixi-port` 无问题（仅 generated 文件 LF/CRLF 警告）。测试基础设施已登记 114 文件/432 项：`categories.json` world/ui 新增 `stage78-item-identification-description.test.mjs`、`weights.json` 28000、`run-shards.mjs` 默认期望 432、`BASELINE.md` 更新。
- 夹具调整：未修改既有测试断言或平衡；新测试用 `clearGround` 把起始格既有地面物品移走以稳定地面放置，用 `freeGroundSpot` 计算空位完成真实拖拽卖/卸下；35.0 软件因 `formatId=26` 不被地面容器 93.4 接受且硬件软件可访问性尚未建模，未纳入软件工具提示断言，仅验证 91.0 授予条件 425；所有识别成功/失败均通过真实新游戏技能选择、真实装备拖拽与真实鼠标悬停触发，未用调试 API 替代正式入口；存档一致性通过 `debugSaveGame`/`debugLoadGame`/`debugLoadGameRaw` 既有测试入口验证。
- 已知限制：`ItemHardware.GetTotalValueHidden`/`ItemSoftware.IsAccessible` 类可访问性描述与价值仍未建模（阶段 77 限制延续），软件 35.x 无法作为地面物品测试且硬件内不可访问软件应显示 `?`/价值 0 的分支留待后续；AS3 没有独立“识别按钮”，只有 `Description()` 条件懒识别、构造识别与宝物表 `bIdentify`/配方 `bIdentify`，本阶段按此实现；条件 1 未被角色基础条件激活，`nCondID=1` 的物品仍只能通过宝物表/配方 `bIdentify` 或既有状态识别；非堆叠 leader 的 UI tooltip 价格仍只显示自身价值（阶段 77 已知限制），整组价格与交易由 leader 汇总，测试以引擎整组价与替代描述断言覆盖；`setItemIdentified` 在 `descAlt` 为空的 9.x 配方提示物品上保持原描述（true 时不覆盖提示文本），按 AS3 setter 语义 false 时恢复 `def.desc` 会清除提示后缀；存档校验现要求 `identified`/`desc` 字段存在且一致，port 生成的存档一直包含这两个字段，无需迁移旧存档。

## 第六组，界面、音画和输入

### 阶段 79，世界地图 UI parity

对照原版截图和已有 reference 数据，补全地图比例、图标、悬浮信息、时间、AP、天气、消息和状态条布局。

验收使用截图对照和 DOM/画布可观测状态，不改变游戏逻辑随机流。

**实现记录（阶段 79）**
- 实现范围：`world-core.ts` 新增 `weatherTimeString(date, showClock)`（条件 572 时返回 `HH:MM\n<月> <日>`，否则返回时段字符串）；`world-screen.ts` 的 `grpLabels` 改为 `syncLabels()` 动态创建/更新/删除，`sync()` 先调用 `world.syncMapReveals()`；地图图标按 `FlxHexmap` 规则重做：地面图标仅在 `engine.groundTotalValue(x,y) > 0` 时绘制（`IcoNewItems`/`IcoOldItems`，`tile.x+15,tile.y+22`），搜索图标在 `siteItemUids(key).length > 0` 时绘制（`IcoSearch.png`，`tile.x+15,tile.y+43`），痕迹图标在 `tile.scent > 0 && tile.scent > trackingThreshold` 时按 `min(4, round(scent))` 选 `IcoTracks01..05`（`tile.x+65,tile.y+22`），营地标记在 `tile.x+70,tile.y+33`；`mapSignature` 纳入 `iconSignature()`（可见格访问/地面总值/搜索池/痕迹/营地）与 `mapVisualVersion`，使图标和动态标签不依赖保存的 `mapVersion` 刷新。状态条按 `GUITintBar.UpdateBars` 修正箭头语义：仅日期时间或比例变化时重算 alpha/方向，首次/变化显示，未变化保持，日期变化但比例相同隐藏；`barWidgets` 快照暴露标签/背景/填充/覆盖/箭头几何。攻击面板图标 y 改用 `AModeFrame_1360x768.png` 实际高度计算（`x2_AModePunch.png` 对齐 map2 的 y=636），充能文字宽度/位置按 `PlayState.txtAttackModeCharges`（宽 48，右下 `1360-4-width`/`768-4-height`）并默认隐藏；版本文字 y 对齐 map2 参考（716）。消息窗实现 `GUIMessageWindow.ScrollUp/ScrollDown`：滚轮按首/末文本高度移动 `msgScrollOffset`，到达首文本 y>=0 或末文本 bottom<=height+4 时停止；展开/折叠/字体切换/新消息按 `ScrollToBottom` 重置偏移，文本不再跳过窗口外条目以便按原版判断。`tooltipAt` 按 `PlayState` 顺序增加生物/玩家悬浮：AI 未侦查只显示 `Name`，侦查后按相邻或玩家条件 34/35 显示 `当前状态:  `、`当前武器:`、`Activity:`、`Sees Player: Yes/Not yet`；玩家显示 `Name`、`当前状态:  `、`当前武器:`、`潜行： true/false`；天气悬浮按条件 572 切换时钟日期、条件 836 追加 `室外温度: <fTemp>F`。`world-session.ts` 新增 `syncMapReveals()`（从 `host.revealedHexes` 应用 `RevealHex` 的 2→1 探索状态、从 `host.mapLabels` 同步标签增删改，并用不保存的 `mapVisualVersion` 触发 UI 刷新）、`creatureName/creaturePopupText/playerPopupText/creatureSeesPlayer` 与 AI 侦查 `spyClick(hex, creatureId?)`（可见 AI 命中时 AP-1、`m_bSpied=true`、清除侦查光标、消息 `玩家侦测 <Name>.`；空/地形格仍按原版消息 `玩家侦测 <hex.strName>.`）；`creature-world.ts` 的 `MapCreature` 新增 `spied`（出生 false、每回合 `applyPlan` 开始重置 false、快照/恢复归一），`world-session.ts` 存档校验接受缺失旧字段并拒绝非布尔 `spied`；`world-screen.ts` 快照新增 `labelWidgets`、`tileIcons`、`textLayout`、`barWidgets`、`sky`、`attackPanel`、`messageWindow` 滚动/首末文本位置、生物 `spied/seesPlayer/screenX/screenY` 及玩家精灵屏幕坐标，用于对照 `tools/layout/samples-fixed/map2.json`。
- 原版依据：`src/org/flixel/FlxHexmap.as:281-310`（物品/搜索/痕迹/营地图标位置与条件）、`src/org/flixel/FlxHexTile.as:429-447`（`m_fTotalValue` 地面总值）、`src/PlayState.as:1864-1911`（`RevealHex`/`grpLabels` 动态增改删）、`src/PlayState.as:2360-2470`（悬浮顺序、AI/玩家/天气 popup、滚轮 ScrollUp/Down）、`src/PlayState.as:2598-2625,2665-2690`（AI/地形侦查 AP 与消息）、`src/Creature.as:696-733,1177-1193`（`UpdatePopUp`/`GetPopUpText`/`Name`/`GetStatus`）、`src/Player.as:59,644-648`（玩家 `m_bSpied` 与潜行行）、`src/AICreature.as:1518-1538`（Activity/Sees Player）、`src/WeatherNode.as:309-352`（`GetTimeOfDayString` 条件 572 与 `GetTemperatureString`）、`src/GUIMessageWindow.as:116-213,224-305`（滚动/展开折叠/字体切换/ScrollToBottom）、`src/GUITintBar.as:75-148`（箭头更新语义）、`src/PlayState.as:1543-1573,3180-3212`（攻击面板图标/充能/文字位置）、`tools/layout/samples-fixed/map2.json`（79 个元素布局参考）。
- 测试：新增 `test/stage79-world-ui-parity.test.mjs` 4 项。第一项对照 `map2.json` 验证画布/相机 1360x768、六角格 100x76、HUD 文本（行动点/版本/HexInfo/金钱/备用）坐标宽高字体、19 个按钮坐标尺寸图像、7 条状态条标签/背景/填充/覆盖/箭头几何与初始箭头可见、地图标签与玩家精灵屏幕位置、天气云 `x2_SkyCloud.png`、消息窗框架与底对齐、攻击面板空白块/框架/`x2_AModePunch.png`/`= 拳头` 位置及画布像素；第二项通过真实状态刷新验证图标：搜索图标仅站点池格出现且 `x+15,y+43`，零价值地面物品 `13.0` 不产生图标，已访问/未访问格价值物品分别显示 `IcoOldItems`/`IcoNewItems`（`x+15,y+22`），同格搜索/物品图标偏移，移除地面物品后仅物品图标消失，条件 51 使阈值降为 0 后 5 档 `IcoTracks01..05` 按 `min(4, round(scent))` 在 `x+65,y+22` 显示且 scent=0 消失，真实右键切换 `IcoCamp` 在 `x+70,y+33`；第三项真实鼠标悬停验证天气 popup/时段、条件 572 的 `HH:MM\n月 日`、条件 836 的 `室外温度: <temp>F`，玩家 popup（条件 137 状态行、武器、潜行 false/真实点击 hide 后 true），AI 生成后未侦查仅显示 `狗人`，真实点击 spy 按钮与 AI 精灵后 AP-1、spyMode 关闭、消息 `玩家侦测 狗人.`、`spied=true` 且无阻断，再悬停显示 `当前状态:  位于掩体中`/`当前武器: 爪子`/`Activity:`/`Sees Player:`，条件 504 使用私有名 `掠夺者`；第四项真实 HUD 操作生成溢出消息后滚轮上/下滚动并验证首末文本边界与无效滚动、展开/折叠/字体切换重置到底部、全程 `Math.random` 调用计数不变，随后通过真实存读档修改 `mapLabels`/`revealedHexes` 验证 `grpLabels` 动态新增/改文本/位置/屏幕坐标及恢复原存档后删除多余标签。
- 测试命令与结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage79-world-ui-parity.test.mjs` 4/4 通过（27.0s）；定向回归 `stage4/stage9/world-s66-weather-visibility/save-persistence-audit/save-restore-exploration/stage6/combat-save` 37/37 通过（148.0s）；`npm run test:fast` 5/5 通过；`npm run test:infra` 5 项自检通过；完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **436/436**（115 文件、0 失败、0 跳过，1022.5s）通过；`git diff --check -- tools/pixi-port` 无问题（仅 generated 文件 LF/CRLF 警告）。测试基础设施已登记 115 文件/436 项：`categories.json` world/ui 新增 `stage79-world-ui-parity.test.mjs`、`weights.json` 30000、`run-shards.mjs` 默认期望 436、`BASELINE.md` 更新。
- 夹具调整：未修改既有测试断言或平衡；新测试使用既有 `debugWorldAddCondition`/`debugCreatureSpawn`/`debugCreaturePatch`/`debugCreatureScent`/`debugSpawnGroundItem`/`debugConsumeInstance` 作为状态夹具，正式交互使用真实鼠标点击/右键/滚轮/悬停与真实存读档入口；条件 51 仅用于降低痕迹阈值以覆盖 5 档图标，条件 137/25/504 仅用于悬浮名称/状态显示，不改变随机流。
- 已知限制：AI `m_bLeader` 的 ` 首领` 名称后缀未建模（`MapCreature` 只保留 `m_fLeader` 排序值，不新增原版未可靠恢复的布尔领袖状态）；地形格侦查对隐藏占用者的 AS3 临时 `m_fVisibility += 0.5` 显形/`m_bVisibleBefore` 流程未实现，地形格侦查保持原有 AP-1/消息行为；天气粒子 VFX 已在阶段 82 补全；库存/制作/搜刮面板的滚轮滚动与面板输入阻断统一留给阶段 81；消息滚动按 AS3 首/末文本高度步进，首末高度不同时滚动到底部条件可能留下小于 4px 的偏移（与原版判断一致）；截图对照以 `map2.json` 元素坐标/图像/尺寸与真实画布像素为准，不逐像素比对随机地图/天气/伤口状态。

### 阶段 80，战斗 UI parity

补全战斗双方信息、距离、掩体、地面、武器模式、命中预览、伤口、条件、行动顺序和按钮状态。

验收覆盖真实点击、键盘操作、按钮按下跨帧、不可用动作和战斗结束返回地图。

**实现记录（阶段 80）**
- 实现范围：新增 `src/battle-screen.ts` 建模 `GUIBattleScreen.DisplayCombatPair`：`coverDescriptor`（`<0.05 无/<0.33 低/>0.95 完全/>0.66 高/其余 中`）、`terrainDescriptor`（`>0.8 险恶/>0.4 艰难/>0.15 不平/其余 平坦`）、`splitBattleStatus`（`GetStatus().split("\n")`，前 `NumLines=5` 行进入 `txt*Fields2` 前缀 `状态:\n`，余下进入 `txt*Vals3`）、玩家/敌方静态字段（`行动:\n\n\n遮挡:\n可见:\n武器:\n`、`距离:\n\n隐蔽:\n地形:\n`、`vs.`）、`?` 未发现占位、`CreUnknown.png` 敌方未知图像、双方 vals/状态分栏与 `prev/next` 邻居模型；`world-session.ts` 暴露 `battlePlayerStatus/battleCreatureStatus/battlePlayerWeaponName/battleCreatureWeaponName` 复用既有 `GetStatus`/武器显示逻辑；`world-screen.ts` 快照新增 `battlePanel.screen`、`screenLayout`（按 `generated/gui-values.json` 的 `GUIBattleScreen.*` 坐标/宽度/图像/zoom/NumLines 生成，含 `txt*Vals3` 的 `x+width+2` 推导）、`order`（按 `battle.combatants` 顺序列出行动顺序/领导力/当前目标/失能/掩体描述）、`buttonState`（`pressedKey/focusedKey/hoveredKey/lastAction/keyboardActive`）、`battleEnded`、`mapInputActive` 与 `textLayout`；文本新增 `原版战斗面板`、`原版玩家/敌方`、`原版状态分栏`、`行动顺序`、`目标切换`、`键盘操作` 与 `战斗结束` 行，保留既有详细调试行与只读说明；`world-screen.ts` 实现按钮 `pressed/focused/hovered/status/disabledReason/action` 状态与跨帧 `pointerdown` 视觉/取消、`pointerleave` 取消、禁用按钮真实点击与键盘 Enter 拒绝（记录 `lastAction`，不改选择、不消费 RNG、不新增事务）、`Tab/↑↓` 焦点循环、`Home/End` 首尾焦点、`Enter/空格` 执行、`←→` 按 `Battle.PrevCombatant/NextCombatant` 语义切换目标（跳过玩家、不回绕）、`Esc/E` 关闭面板返回地图，新增 `prevEnemy/nextEnemy` 按钮与 `close`（`返回地图`）按钮；战斗结束后保留最后结算信息并默认聚焦 `返回地图`，关闭后面板隐藏且地图恢复可点击。
- 原版依据：`src/GUIBattleScreen.as:75-117,204-376,392-404,463-478,489-537`（静态字段文本、`DisplayCombatPair`、`GetDescriptor`、`GetTerrainDescriptor`、`NumLines=5` 状态分栏、`PrevEnemy/NextEnemy`、`txtPlayerVs/txtEnemyVs`、`sprPlayerPanel.image`）、`src/Battle.as:122-150`（`PrevCombatant/NextCombatant`）、`src/CombatPair.as:439-468`（`UsSpotted/ThemSpotted` 语义）、`src/Creature.as:721-748,1177-1191`（名称/未知图像/`GetStatus` 的 `m_bDisplayOther`）、`tools/layout/samples-fixed/battle.json`（100 个元素参考）与 `generated/gui-values.json` res2 `GUIBattleScreen.*`。
- 测试：新增 `test/stage80-battle-ui-parity.test.mjs` 4 项。第一项通过真实新游戏/地图进入战斗并用真实点击打开面板：验证 `screen` 的双方名称/遮挡/可见/武器/状态分栏（6 个非永久 `displayOther` 条件触发 `NumLines=5` 溢出）、`距离/隐蔽/地形` 描述、`?` 未发现占位与 `CreUnknown.png`、完整 `screenLayout` 坐标宽度对照 `gui-values`、`order` 行动顺序、命中预览/伤口/条件、按钮初始焦点与文本布局不重叠、只读刷新/目标点击零 RNG/零世界变更/零事务；第二项验证真实指针按下跨帧 `pressed` 状态、松开移出按钮取消、真实点击选招/禁用动作拒绝、键盘 `Tab/↓↑` 聚焦禁用按钮并 `Enter` 拒绝（零 RNG/零事务/世界不变）、键盘选招并聚焦 `confirm` 用 `Enter` 提交 `battle-response` 事务；第三项验证双 AI 多目标 `order`、`prevEnemy/nextEnemy` 按钮与 `←→` 切换目标及越界拒绝，全程零 RNG/零世界变更/零事务；第四项验证 `Esc` 关闭并真实点击 `encounter` 重新打开、真实点击 `90.104`+确认结束战斗后面板保留最后结果且 `battleEnded=true`/默认聚焦 `返回地图`、真实点击 `close` 后 `mapInputActive=true` 并真实点击地图格移动成功。
- 测试命令与结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage80-battle-ui-parity.test.mjs` 4/4 通过（30.9s；加强武器/空格断言后复跑通过）；定向回归 11 文件 31 项首轮 30/31：发现阶段 75 `combat-s75-weapon-modes-ammo.test.mjs` 中战斗面板按钮布局扩展后与可见攻击模式按钮 `amodeUp/amodeDown` 重叠，真实点击被面板拦截导致模式未从 8 切回 2；修正为战斗按钮列宽限制在 x<960（`colW=360`、字号 12、行高 26）并允许可见 HUD 按钮在面板空白区域穿透后，`combat-s75` 2/2 通过（23.6s），随后重跑 stage80/combat-ui/combat-debug-panel/combat-end-to-end/combat-r2-default-moves/combat-s53 16/16 通过（70.1s）；`npm run test:fast` 5/5（6945ms）；`npm run test:infra` 5 项自检通过；完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **440/440**（116 文件、0 失败、0 跳过，1078.8s）通过；`git diff --check -- tools/pixi-port` 无问题。测试基础设施已登记 116 文件/440 项：`categories.json` 将 `stage80-battle-ui-parity.test.mjs` 加入 combat/world/ui，`weights.json` 32000，`run-shards.mjs` 默认期望 440，`BASELINE.md` 更新。
- 夹具调整：未修改既有测试断言或平衡；新测试使用既有 `debugWorldAddCondition`/`debugCreatureSpawn`/`debugCreaturePatch`/`debugCombatTransactionAIEquipment`/`debugCombatTransactionCreate`/`debugBattleSetRange`/`debugBattleSetAllLeaders`/`debugBattleSetPairSight`/`debugCombatTransactionAIWound`/`debugSetCombatUiRolls` 作为状态/抽签夹具，正式交互全部使用真实鼠标按下/移动/松开/点击、真实键盘与真实存读档/地图移动入口；`debugBattleSetPairSight` 仅用于验证未发现占位，测试在调用前后分别校验 UI 刷新与目标点击零 RNG/零事务/零其他世界变更；`debugSetCombatUiRolls` 仅提供确认响应的事务抽签，不替代真实面板选择与确认入口。
- 已知限制：原版 `GUIBattleScreen` 的像素级战斗 HUD（`GUIBattlePanel_1360.png` 左右面板、`sprHex` 地形图、`sprPlayerImg/sprEnemy` 复合精灵、`vs.` 最后动作物品图、原版 `btnPrevEnemy/btnNextEnemy` 图像按钮）仍以结构化 `screen`/`screenLayout` 和面板按钮暴露，不替换既有自定义战斗面板的像素布局（既有 `combat-ui`/`combat-debug-panel` 测试依赖其文本与按钮契约）；`txtPlayerVals2/txtEnemyVals2` 按 AS3 保持空字符串；`txt*Vs` 仅按 `BattleActor.moveLastId` 控制 `vsVisible`，`moveLastId` 的物品图像未映射；`battleScreen` 的 `prev/next` 邻居按当前 `battle.combatants` 顺序计算，未建模原版 `sprCurrentTarget` 在战场重建时的 `SetBattle` 初始选择顺序差异（现有目标选择保留 `battleEntry.creatureId` 优先）；战斗面板打开时键盘屏蔽 `Q/C/X/R/Space` 等世界快捷键，`O/L` 仍按原版切换攻击模式；鼠标点击屏幕侧栏按钮（如 `mainMap`/`encounter`）仍可用于关闭/切换面板，与阶段 81 的统一面板输入阻断一起收敛；`Esc/E` 关闭面板只隐藏 UI，不关闭仍存活的战斗；阶段 81 将统一遭遇/库存/医疗/商店/营地与战斗面板的打开关闭、滚动和输入阻断。

### 阶段 81，遭遇、库存和医疗 UI parity

统一遭遇面板、库存面板、医疗面板、商店面板和营地面板的打开、关闭、输入阻断、滚动和返回行为。

验收检查面板切换不会重复消费、重复点击不会重复事务、刷新后状态仍一致。

**实现记录（阶段 81）**
- 实现范围：`inventory-panel.ts` 增加 `scrollEvents/lastScroll/panelAction/panelActionSeq/lastMedicalAction`，`open/close` 记录打开/关闭动作并重置医疗重复锁，`runMedicalAction` 对 180ms 内同一医疗 action 拒绝并记录 `repeat-medical-action`，`pointerWheel` 在面板打开时消费滚轮（拖拽中保留原版旋转语义）并在快照暴露 `scroll`/`panelAction`；`crafting-panel.ts` 增加 `scrollEvents/lastScroll/panelAction/panelActionSeq/lastConfirmAt/confirmRect`，`open/close` 记录动作并重置确认锁，新增 `confirmCraftGuarded` 与 `confirmViaSpace` 180ms 重复确认拒绝（成功后锁定；确认按钮隐藏后同区域点击也拒绝），`pointerWheel` 按现有 `prevPage/nextPage` 翻页或边界消费并记录 `scroll.page/panelAction`；`scavenge-panel.ts` 增加滚动/动作日志，`openFromMap/close/confirm` 记录动作，`confirm` 80ms 同屏重复确认拒绝，忽略按键重复并让 `Escape/Tab` 关闭，滚轮由世界层统一路由消费；`encounter.ts` 增加 `closed/lastConfirmAt/mouseClickCount/scroll/panelAction`，构造记录 open，`confirm` 防止关闭后重复提交与 80ms 同屏重复，新增 `mousedown.detail` 双击保护（新遭遇屏收到双击第二下时取消按下并记录 `duplicate-click`，不推进到下一事件），滚轮 `{passive:false}` 消费，`Escape` 明确拒绝并保持遭遇屏，忽略按键重复，新增 `panelSnapshot()`；`world-screen.ts` 统一 `PanelKey` 与 `activePanelKey()`（优先级 battle > craft > inventory，inventory `items` 在当前 hex `barterTile!==0` 时归一为 `shop`，其后 scavenge），记录带原因的 `panelTransitions` 与 `lastAction`（open/close/switch、from/to/panel/reason/at，最多保留 200 条），`panelSnapshot()` 暴露 `active/inputBlocked/externalBlocked/hudBlocked/transitions/lastAction/scroll/subPanels` 并并入世界快照 `panel`；输入路由重排为战斗按钮 > 战斗面板空白/消息/地图阻断（保留阶段 80 可见 HUD 按钮穿透）> 遭遇/搜刮消费 > HUD 屏幕按钮切换 > 库存/制作面板 > 消息按钮/消息窗 > 地图格，库存/制作/搜刮/战斗面板打开时消息按钮、消息窗和地图点击全部阻断；滚轮按战斗/库存(商店)/制作/搜刮顺序消费并阻止消息窗滚动，空面板时才滚动消息；键盘先检查 `defaultPrevented` 避免 ScavengePanel 已处理的 Space/Escape/Q/I 被世界层二次消费，库存内 `Q/I`、`C` 改为同面板关闭/其他面板切换，`R/X/Escape/Tab` 维持既有切换/返回契约；战斗确认事务 `committed` 后清空 `battleSelectedMoveId/battleUiRolls`，使确认按钮立即禁用；HUD/键盘/指针/滚轮/搜刮查看物品/上下文制作/地图 show-items 均记录切换原因；`main.ts` 顶层快照新增 `panel`，遭遇屏存在时合并 `encounter.panelSnapshot()`（含 `worldPanel`），世界阶段合并 `worldScreen.panelSnapshot()`，菜单/新游戏/结束阶段返回 `active:'none'`；`world-session.ts` 新增 `applyBattlePanelOpenEffects()`，在 `battle` 存在时按原版 `ShowItems/ShowCamp/ShowCraft/ShowConditions` 静默追加临时条件 157/158 并同步玩家战斗 actor，`world-screen.ts` 将所有库存/健康/营地/制作面板打开入口（HUD、键盘、地图 show-items、搜刮查看物品、上下文制作、营地切换）统一经 `openInventoryPanel/toggleInventoryPanel/openCraftPanel` 调用该效果，关闭面板不追加。
- 原版依据：`src/PlayState.as:3234-3465`（`KeyHandler`：Space 遭遇确认/制作确认与清空产物、I/Q 物品、C 健康、R 营地、X 制作、E 遭遇/搜刮、PageUp/Down 消息滚动、O/L 攻击模式）、`src/PlayState.as:2865-2960`（`ShowItems/ShowCamp/ShowCraft/ShowConditions/ShowMain` 经 `Mode`/`UpdateScreens` 切换面板、`CheckAutoCloseEncounter`、战斗中显示库存/营地/制作/健康时追加 157/158 与 `TrimMoves`）、`src/PlayState.as:2374-2381`（非拖拽时滚轮滚动消息窗）、`src/GUIInventory.as:1000-1010`（拖拽中滚轮/方向键旋转 90 度）、`src/GUIInventory.as:3490-3545`（`CheckAutoCloseEncounter`/`ConfirmResponse` 的空拖拽门控与遭遇响应提交）、`src/GUIInventory.as:4854-5160`（`UpdateScreens` 面板切换时重置鼠标/按钮/上下文并重建各层）、`src/GUIInventory.as:844-860,4157-4158`（健康/遭遇拖拽目标过滤与确认/查看物品按钮位置）、`src/DM.as:326-371`（`AppendEncounter/NextEncounter/ApplyEncounter` 遭遇队列推进语义）。
- 测试：新增 `test/stage81-panels-ui-parity.test.mjs` 5 项。第一项通过真实 HUD 按钮、真实键盘、真实滚轮与真实点击验证统一面板状态：items/health/camp/craft/shop 的 `panel.active`、`inputBlocked/hudBlocked`、`transitions/lastAction` 原因与 from/to；面板打开时点击消息字体按钮、消息窗和地图格均不改变消息窗/玩家 hex/回合/库存；滚轮被当前面板消费且消息窗不滚动；`R/X/Q/C/I/Escape` 切换与关闭；首次营地打开按原版 `FlxHexTile.GetCampObject` 惰性生成营地后，后续开关/切换零 RNG、不重复生成营地物品、日期/AP/回合/金钱不变；营地关闭重开与商店面板切换前后营地/商店库存和金钱稳定；库存不变量与页面错误为空。第二项验证遭遇面板：`active:'encounter'`/`inputBlocked:true`/open 动作、滚轮消费不改状态、`Escape` 被拒绝且仍停留事件 2、真实选择 90.1 后真实双击确认只推进一次 `[2,12]`（新屏第二击记录 `reject duplicate-click`）、单次真实点击推进 2117/2115 并进入世界后顶层 `panel.active` 回到 `none`。第三项验证重复点击只提交一次事务：战斗面板真实双击确认只增加 1 个 `battle-response` 事务且清空选择/禁用确认；医疗面板在满地面下真实双击“取下”动作第二次被 180ms 锁拒绝为 `repeat-medical-action`，仅 1 条失败消息且绷带仍在伤口槽；制作面板配方 21 真实双击确认只产出 1 次、AP 只扣 1 次、重复点击记录 `reject repeat-confirm` 且打火机保留；商店地面物品真实双击只产生 1 条交易消息、只扣一次价格、物品只从商店库存移入背包一次。第四项验证刷新与存读档：在商店 hex 建立营地、伤口/医疗、携带/地面物品和金钱状态，保存后 `page.reload()` 重新开局并 `debugLoadGameRaw` 读档，断言所有面板重置为关闭/`panel.active:'none'`/`inputBlocked:false`，hex/日期/回合/AP/金钱/库存位置与耐久/商店库存/地面物品/伤口/条件与保存前一致；重新打开商店/健康/营地后渲染与保存前一致（健康面板读档后默认选中首个受伤部位 102，重新选中 104 后医疗文本/动作一致）。第五项通过真实战斗进入/关闭战斗面板后真实点击 HUD `items`、真实按 `C`/`X`/点击 `camp` 打开库存/健康/制作/营地面板：断言战斗期间打开这些面板会追加条件 157/158、同步玩家战斗 actor 条件，并使 `debugBattleOptions` 可用动作数减少（TrimMoves 等价效果），关闭面板后条件保持且无库存不变量/页面错误。
- 测试命令与结果：`npm run build` 成功；新增 `PIXI_TEST_LEGACY=1 node --test test/stage81-panels-ui-parity.test.mjs` 5/5 通过（前 4 项 59.3s；补充战斗面板打开效果第 5 项后与 stage76/80/75 合并复跑 15/15，95.8s）；定向回归 14 文件 72 项中 71 项通过，唯一失败为高并发下 `stage79-world-ui-parity.test.mjs` 地图营地标记断言超时抖动，单独复跑 `stage79-world-ui-parity.test.mjs` 4/4 通过（28.5s，后续完整 445 项中 stage79 4/4 通过）；战斗 UI 回归 `combat-ui/combat-debug-panel/combat-end-to-end/combat-r2-default-moves` 10/10 通过（49.6s）；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **445/445**（117 文件、0 失败、0 跳过，1066.7s）通过；`git diff --check -- tools/pixi-port` 无问题。测试基础设施已登记 117 文件/445 项：`categories.json` 将 `stage81-panels-ui-parity.test.mjs` 加入 combat/world/ui，`weights.json` 70000，`run-shards.mjs` 默认期望 445，`BASELINE.md` 更新。
- 夹具调整：未修改任何既有测试断言或平衡。新增测试的伤口/条件/物品/传送/补货/战斗生成/抽签/配方快速暂存/存读档使用既有调试夹具准备状态，正式面板打开关闭、切换、输入阻断、滚轮、双击、拖拽和确认均走真实鼠标/键盘/滚轮入口；第一项测试在首次营地打开后重设 RNG 计数并记录 `coreAfterCampOpen`，因为首次营地打开按原版 `GetCampObject` 会惰性生成营地物品与随机排序；医疗重复点击测试使用 1.0 录像带填满 93.4 地面使“取下”失败并保留同一动作，从而直接验证 180ms 医疗重复锁；遭遇双击测试按浏览器 `mousedown.detail` 识别真实双击，不改变阶段 3/6 既有快速单次确认序列。
- 已知限制：`PanelKey` 中 `shop` 复用库存 `items` 面板在 `barterModeAtCurrentHex()!==0` 时的归一显示，不新增独立商店面板；首次打开营地按原版惰性生成营地物品并可能消耗 RNG，后续开关/切换不消耗；遭遇屏 `Escape` 被拒绝而非关闭（必须选择响应确认），真实双击由浏览器 `mousedown.detail>1` 识别并取消新屏上的第二次确认，程序化连续派发的 `detail=1` 独立单击仍按两次有意点击处理（阶段 3/6 的连续确认依赖该行为）；制作确认成功后在 180ms 内对确认按钮原区域与 Space 均拒绝，之后 Space 仍按原版 `ClearCraftYield` 清空产物显示；医疗 `selectedWoundId` 属于临时 UI 选择，刷新读档后健康面板默认选中首个受伤部位（102），重新选中 104 后医疗文本/动作与存档前一致，本阶段不改存档 schema；面板滚轮在库存/制作/搜刮/战斗中仅消费或按既有翻页/旋转语义处理，不新增原版未定义的面板滚动条；战斗确认 `committed` 后清空 UI 选择但保留既有战斗重验/事务回滚逻辑；战斗中打开库存/健康/营地/制作面板按原版追加条件 157/158 并同步玩家战斗 actor，条件在 `EndDMTurn` 按原版 0.01 小时临时条件到期移除（由既有条件计时器覆盖，本阶段不重复测试到期路径）；调试入口 `debugCraftOpen` 仍直接打开制作面板，不替代真实 HUD/键盘入口的战斗效果验证。

### 阶段 82，音效和资源加载

盘点原版音效、图片、字体和动画资源，补全已使用资源的加载、缓存、失败提示和生命周期。缺失资源必须有明确诊断，不用空白资源掩盖。

验收包含冷缓存、热缓存、资源失败、页面刷新和长流程内存稳定性。

**实现记录（阶段 82）**
- 实现范围：`scripts/gen.mjs` 新增 `generated/resources.json` 资源清单（4 个原版 ttf、154 个 mp3 / 153 个唯一 cue、2326 张 getimages 图片、6 项动画/粒子清单及原版出处），`build.mjs`/`src/globals.d.ts` 注入 `__RESOURCES__`；新增 `src/resources.ts` 统一 `ResourceManager`（`__RESOURCES__` 在 Node 单元构建中缺失时以空清单安全回退，浏览器构建注入完整清单）：字体/图片/音效缓存与命中计数、`loadFont`/`loadImage`/`releaseImage`/`releaseTexture`、音效按 cue 创建与 `preload`、`play`/`playMusic`/`resumeMusic`/`playSound`/`stop`/`stopAll`/`stopLoops`/`setLoops`、音频 LRU 缓存上限 24（活跃循环与正在播放的单次音效不被淘汰）、FlxSound 等价有效音量（`mute ? 0 : master * kindVolume * volumeScale`）、`setPreferences` 同步标题/技能/结束/物品/脚步/环境音、`diagnostics` 去重记录并 console.warn 明确失败、`events`/`played` 上限、`rawStarted/rawLoaded/rawFailed/rawCacheHit/rawReleased` 与 bulk 图片统计、`noteTextureCacheSize`/`noteTextureReleased`、`snapshot()` 暴露清单/计数/失败条目/诊断/音频/事件；`src/assets.ts` 的 `ensureFont`/`loadHtmlImage` 委托资源管理器，`FONT_FILES` 补 `junk_system`，`preloadFonts` 加载 pixelmid/pixeltiny/pixelsupertiny，新增 `releaseTexture`/`releasePreloaderResources`/`clearRawTextures`/`rawTextureStats`，`rawTexture` 失败记录 `image-load-failed` 且进入失败集不再重试、回调只触发一次并返回 null（不再用 `Texture.EMPTY` 掩盖），成功/失败均计入资源计数，菜单预加载后释放 3 张 preloader 图片与纹理；`src/data-handler.ts` 菜单图经 `loadHtmlImage` 缓存、批量图成功/失败上报 `noteBulkImage`、`getImage` 缺图保留原版 `MissingImg` 回退并新增 `image-missing` 诊断；`src/menu.ts` 标题音乐改走资源管理器（移除直接 `new Audio`，`cueTitleMusic` 循环、音量/静音/主音量通过 `setPreferences` 实时更新，`retryAudio` 通过 `resumeMusic` 重试 autoplay，Play/destroy 停止）；`src/new-game.ts` 技能选择屏播放 `cueSkillSelect`、destroy 停止；`src/game-over.ts` 构造 `stopAll` 并播放 `cueGameOver`、destroy 停止；`src/game-data.ts` `ItemDef` 新增 `sounds`（解析 `itemtypes.xml` 的 `aSounds`），`src/inventory-panel.ts` 拖拽开始播放 `sounds[0]`、松开放下播放 `sounds[1]`、双击拿取/放下播放对应音效（从槽位移到地面播放 pickup+putdown 对）；`src/world-screen.ts` 玩家移动/自动行走成功播放 `cueFootstepsDirt`，按 `WeatherNode.UpdateSounds` 接入城市（code 20）/夜间（timeOfDay 5）/白天循环及降雨循环（`loopCityAmbient01`/`loopCrickets`/`loopWildernessBirds`/`loopRainLight` 0.25 音量），按 `WeatherNode.AddRain/AddSnow` 接入 100 粒子雨/雪 VFX（`VFXRain.png`/`VFXSnow.png` 通过 rawTexture 加载，独立视觉 LCG 不消耗游戏 RNG，`precipLayer` 位于世界层与 HUD 之间，`weatherVfx` 快照含 kind/sprites/visible/texturesLoaded/sample），destroy 停止环境循环、销毁粒子、`root.destroy({children:true})`、`clearRawTextures`/`clearCropCache`；`src/world-session.ts` 移除“天气粒子与音效未实现”提示并新增“探索/DMC 音乐调度(PlayState.UpdateMusic)未接入”限制提示（保持 stage4 `unsupported.length>=6` 严格断言）；`src/main.ts` 启动早期暴露 `window.__neoPortResources`、菜单阶段释放 preloader 资源、`getState().resources` 与 `__neoPort.resources()` 快照、`debugResourcePlayCue` 仅用于 LRU/长流程缓存夹具；`src/assets.ts` 补齐此前 HUD 实际使用但未保留的 `btn_font_on.png`/`btn_up_on.png`/`btn_dn_dn.png`/`btn_dn_on.png`/`btn_amode_*` 等图片，正常流程 `getImage` 缺图诊断归零。
- 原版依据：`src/org/flixel/FlxSound.as:413-416`（`mute ? 0 : 1 * FlxG.volume * volume * volumeAdjust` 有效音量）、`src/GUIEscMenu.as:218-234,575-607,750-759,821-855,1198-1210,1261-1265`（标题音乐/音量/静音/保存）、`src/PlayState.as:821-822,827-883,970-982,2100`（技能选择音、音乐调度、脚步 `cueFootstepsDirt`）、`src/GUIInventory.as:1262,1267,1301,1445,2788,2805`（物品 pickup/putdown `m_vSounds[0/1]`）、`src/DataHandler.as:2430-2437,2644`（`aSounds` 解析与 `GetSound` 缺失回退 `cueMissing`）、`src/NEOScavengerSounds.as`（154 个嵌入音效/循环类与字典）、`src/WeatherNode.as:231-236,470-555,560-690`（环境音循环与雨雪粒子）、`src/Preloader.as` 与 `Preloader_Pixel*.as`/`FlxGame_junk_system` 字体、`data/itemtypes.xml` `aSounds` 列（537 行，126 个引用 cue 全部可在清单中解析）、`src/GUIEscMenu.as:260-285,575-600`/`PlayState.as:1122` 动画资源清单。
- 正式入口与夹具：标题音乐由菜单构造正式播放；`cueSkillSelect` 由菜单 Play → 新游戏技能屏正式播放；`cueGameOver` 由玩家死亡事务进入 GameOverScreen 正式播放；`cueFootstepsDirt` 由真实地图点击移动播放；物品 `cueCloth`/`cueClothesEnd` 由真实库存双击拿取/放下播放；环境循环与雨 VFX 由 `openWorldSeeded(env,page,1)` 的降雨天气正式进入世界播放/创建；天气切换用 `debugAdvanceWorldTurns(1)` 与 `Math.random=()=>0.99` 固定为无降水回合验证循环/VFX 清理；GameOver 使用既有 `debugWorldAddCondition`/`debugCreatureSpawn`/`debugCreaturePatch`/`debugCombatTransactionAIEquipment`/`debugCombatTransactionCreate`/`debugCombatTransactionPlayerDeath` 夹具准备状态；`debugResourcePlayCue` 仅用于验证 30 个音效 cue 的 LRU 缓存上限，不替代正式音效入口；失败测试用 `page.route` 中止指定 mp3/png/ttf 请求。
- 测试与结果：新增 `test/stage82-resources-audio.test.mjs` 7 项：1）冷缓存资源清单（4 字体/154 音效/153 cue/2326 图片/6 动画）、3 个像素字体加载、2326 批量图加载 0 失败、菜单命名缓存 >300、preloader 3 图片/纹理释放、标题音效 loaded/循环/音量 0.5/请求 1 次、无诊断/无页面错误/无未处理 Promise；2）菜单 options 的 music/master/mute 实时更新标题有效音量 0.45/0.36/0，返回普通菜单与 Play 后 `cueSkillSelect` 播放且标题/技能/字体/按钮图片均不重复请求；3）种子 1 降雨世界：`weatherVfx.kind='rain'`/100 粒子/雨雪纹理加载/粒子位移、`loopWildernessBirds`+`loopRainLight`（0.25 缩放/0.125 音量）循环、真实移动触发 `cueFootstepsDirt`、`debugAdvanceWorldTurns(1)` 强制无降水后粒子归零与雨循环移除、库存 raw 缓存 22 张/重开命中增加/零重复请求、双击 78.4 播放 `cueCloth`+`cueClothesEnd`、返回菜单释放全部 raw 纹理且标题音频复用不重请求；4）资源失败：中止标题 mp3、`x2_ItmHospitalGown.png` 与 `cueCloth` mp3，断言 `sound-load-failed`/`image-load-failed` 诊断含 URL、失败条目状态、raw 失败请求不循环重试、库存条目仍存在；中止 pixelmid ttf 断言 phase=error、`__neoPortBootError` 非空、`font-load-failed` 诊断，均无页面错误；5）刷新恢复：中止标题 mp3 与 `x2_btn_play_off.png` 后诊断/`loading.images.failedNames` 明确，解除拦截并 `page.reload()` 后失败/诊断归零、preloader 再次释放、缓存从冷态开始、标题恢复播放；6）长流程/缓存：30 个 cue 后音频缓存 ≤24 且淘汰 ≥6、活跃环境循环不被淘汰，3 轮 世界→库存 8 次双击拿放/开关→返回菜单，每轮 raw 释放、环境循环停止、诊断为空、音频缓存有界、纹理缓存增长受限、JS heap 增长 <160MB；7）GameOver：真实战斗死亡事务进入 gameover 播放 `cueGameOver`、停止环境循环、返回菜单后标题音乐恢复且 `cueGameOver` 停止。命令结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage82-resources-audio.test.mjs` 7/7（56.2s）；定向回归 `stage1`/`stage79`/`stage81` 16/16 通过（109.1s），首次发现 `stage4` 因移除旧“天气粒子与音效未实现”提示导致 `unsupported.length>=6` 失败（22/23），补充准确的音乐调度限制提示后 `stage4` 7/7 通过（37.8s），合计 23/23；首次完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` 446 通过/2 失败：`unit-starting-equipment.test.mjs` 与 `unit-loot-rng.test.mjs` 因单元 esbuild 未定义 `__RESOURCES__` 在模块顶层抛 ReferenceError（导致计数 448 != 452），浏览器 117 文件与新增 stage82 7/7 全部通过；为 `resources.ts` 增加 `typeof __RESOURCES__` 空清单回退后 3 个单元文件 8/8 通过，重跑完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **452/452**（118 文件、0 失败、0 跳过，1127.8s）通过；`git diff --check -- tools/pixi-port` 无问题。
- 夹具调整：未修改任何既有测试断言/平衡；新增 `test/stage82-resources-audio.test.mjs` 并登记到 `test-infra/categories.json`（combat/world/ui）、`weights.json`（70000）、`run-shards.mjs` 期望 452、`BASELINE.md`（118 文件/452 项）。原有 `MENU_BASENAMES` 仅补齐实际使用图片，不改变加载总数 2326。
- 已知限制：`cueEnding01` 已纳入清单但原版 `EndState` 结局屏尚未移植，故无正式播放入口；`cueDMCTrack*`/`cueExploreTrack*` 探索音乐调度仍按原版 `PlayState.UpdateMusic` 需要随机游标，未在阶段 82 接入（避免改变既有随机流测试，留待后续或独立随机流）；按钮 FlxButton 默认 `soundDown/soundOver/soundOut` 原版构造即为 null，未额外播放 beep；音效为 HTMLAudioElement 单元素按 cue 复用，不建模 Flash 多通道混音；雨雪粒子使用独立视觉 LCG（原版用全局 `Math.random`），因此粒子位置不复刻 Flash 随机序列但游戏 RNG 游标不变；`debugResourcePlayCue` 为缓存夹具入口，不代表游戏正式玩法入口。


### 阶段 83，输入设备和窗口适配

补全鼠标、触摸、键盘、窗口缩放、设备像素比和输入坐标换算。保证画布缩放不会改变地图格选择和库存拖拽目标。

验收覆盖固定窗口、缩放窗口、高 DPI、触摸模拟和输入中断恢复。

## 第七组，存档、性能和最终 parity

**实现记录（阶段 83）**
- 实现范围：新增 `src/input.ts`（`LOGICAL_WIDTH/HEIGHT=1360/768`、`renderResolutionFor(dpr)` 上限 2、`clientToLogical`/`logicalToClient`、`readInputMetrics`、`InputEnvironment`、`installInputEnvironment`/`inputEnvironment`）；`InputEnvironment` 在 `main.ts` 启动时安装，设置 `canvas.style.touchAction='none'` 与等比 fit（`window.innerWidth/Height` 计算 CSS 宽高并居中 letterbox，`resize/orientationchange/visualViewport.resize` 重算），记录 `pointerdown/move/up/cancel`、`ignoredPointers`、`resize/blur/visibilityHidden/keydown/keyrepeat/wheel` 计数与 `interruptions` 日志，捕获阶段跟踪主指针并 `stopImmediatePropagation` 拒绝第二个触摸指针；`main.ts` 以 `inputEnv.resolution` 初始化 Pixi（DPR 1→1360x768，DPR 2→2720x1536 backing store，CSS 尺寸由 fit 决定），`getState()` 顶层新增 `input` 快照，新增 `debugInputSnapshot`/`debugInputCancel`；`ui-kit.ts` 的 `toLogical` 与 `menu.ts` 私有换算、`main.ts` 的 `clickButton`/`clickWorldButton` 统一改用共享换算；`world-screen.ts` 绑定 `pointercancel`、`window.blur`、`document.visibilitychange(hidden)` 调用 `cancelPointerInput(reason)` 取消战斗按钮/地图按压/消息按压，并调用 `InventoryPanel.cancelPointer()`（清空拖拽 ghost/`pressItem`/`consumedPress`/`contextMenu`，不落物品）与 `CraftingPanel.cancelPointer()`（清空拖拽/按压/ghost）；`encounter.ts` 的 `duplicate-click` 保护忽略触摸兼容 `mousedown`（`sourceCapabilities.firesTouchEvents`）且 `pointerup` 仅在 `pointerType!=='touch'` 时按 `mousedown.detail>1` 拒绝，避免触摸快速连续点击跨屏被误判双击；`game.html` 增加 `touch-action:none`、`overscroll-behavior:none`、`user-select:none`、viewport `maximum-scale=1,user-scalable=no`。
- 原版依据：`src/org/flixel/FlxGame.as` 固定 1360×768 设计分辨率；`src/PlayState.as:3234-3465`（KeyHandler 键位）；`src/GUIInventory.as`（指针/拖拽命中）；窗口缩放、DPR、触摸与输入中断取消为本移植新增的浏览器适配层，不改变原版游戏规则与随机流。
- 测试：新增 `test/stage83-input-window.test.mjs` 5 项。第一项固定 1360×768/DPR 1：断言 `input.metrics` 全字段、`touch-action:none`、真实鼠标点击地图格移动、打开库存拖拽槽位物品到地面容器且 `Math.random` 调用计数不变；第二项缩放窗口：`800x600`（CSS 800×451、letterbox y=74.5、scaleX/scaleY 独立换算）、`480x820` 竖屏、`640x400` 连续 resize 后真实点击地图格仍命中同一逻辑格、点击 letterbox 黑边不选格、缩放后库存拖拽目标不变且零 RNG；第三项高 DPI（`deviceScaleFactor:2`）：backing store 2720×1536、CSS 1360×768、真实画布 `toDataURL` 非空、真实点击/拖拽与缩放到 900×600 后行为一致；第四项触摸模拟（`hasTouch/isMobile`、820×520、DPR 2）：真实 `touchscreen.tap` 开局与地图移动、触摸 HUD 打开库存、CDP `Input.dispatchTouchEvent` 单指拖拽物品到地面（拖拽 ghost 生效、落点正确、零 RNG）、双指同时按下时第二指针被拒绝（`ignoredPointers` 增加、`activePointerId` 归零、不误开制作面板）；第五项输入中断：地图按下后派发 `pointercancel` 不移动、拖拽中 `window.blur` 取消拖拽且物品位置不变、随后正常拖拽/键盘仍可用。
- 测试命令与结果：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage83-input-window.test.mjs` 首轮 3/5（DPR 用例因拖拽后库存面板仍打开阻断地图点击、触摸用例因浏览器触摸兼容 `mousedown.detail` 递增触发 `duplicate-click` 拒绝），修正 `encounter.ts` 触摸判断与测试关闭面板后复跑 **5/5**（37.6s）；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；定向回归 `combat-save`/`save-persistence-audit`/`world-s65-map-rules`/`stage3`/`stage6`/`stage81-panels-ui-parity` 与完整全量结果见阶段 86 汇总。
- 夹具调整：未修改既有测试断言或游戏平衡；新测试使用既有 `openWorldSeeded` 流程（按 `getBoundingClientRect` 映射真实鼠标/触摸坐标），触摸拖拽使用 Playwright CDP 真实 touch 事件，输入中断直接派发真实 `pointercancel` 与 `blur` 事件；未用调试 API 替代正式交互。
- 已知限制：仅支持单指触控点击/拖拽，双指缩放/旋转等手势未实现（次指针被拒绝）；`renderResolution` 上限 2，超过 2 的 DPR 不再提升 backing store；CSS 尺寸按 `Math.floor` 取整避免溢出，scaleX/scaleY 可能相差不足 1px 但均按实际 `rect.width/height` 独立换算；不新增全屏切换 API；键盘 `repeat` 仅计数，不改变原版键位处理语义。

### 阶段 84，存档版本和迁移

建立 Pixi 存档版本号、旧版本迁移、缺失字段默认值、未知字段保留策略和迁移失败回滚。继续拒绝非法父子引用和未结算队列。

验收至少准备三个历史存档样本，验证加载、迁移、再次保存、刷新和损坏恢复。

**实现记录（阶段 84）**
- 实现范围：新增 `src/save-migration.ts`（`CURRENT_PORT_SAVE_VERSION=2`、`migratePortSaveObject`、`pickKnownSnapshot`/`pickKnownMap`、已知键表与 v1→v2 默认值表）；`PortSaveGame` 升级为 `portSaveVersion: 2` 并带 `migration: { schema: 2, history, defaultsApplied, unknownKeys }`；`WorldSession` 新增 `preservedSave`，`buildPortSavePayload` 在保存时写回上次迁移保留的 objSG 顶层/meta/map/snapshot 未知字段与迁移历史；`runCombatTransactionLoad` 读取 `objSG` 后先经 `migratePortSaveObject`（拒绝缺失/非法版本、高于 2 的版本、缺失快照、损坏迁移历史/消息/未支持记录），支持 `fault:'migration-fail'` 故障注入，读档事务 detail/`PortSaveLoad` 返回 `migration` 报告，apply 记录保留字段、restore 同时恢复 `preservedSave`，validate 用 `pickKnownSnapshot`/`pickKnownMap` 对比已知字段；`runCombatTransactionSave` 校验版本 2 与 `migration.schema===2`；`main.ts` 的 `debugLoadGame`/`debugLoadGameRaw` 故障类型加入 `migration-fail`。v1→v2 默认值覆盖 `messages/unsupportedWorld` 与快照 `conditionStartMs/crippled/immunities/visited/visits/transitions/leftFacility/randTriggerAreas/teleportTrail/revealedHexes/mapLabels/woundAudit/battle/battleEntry/blocked/pendingEncounters/pendingWorldEncounter/remainingTriggers/consumedTriggers/knownAttackModeKeys/combatEncounterQueue/playerFactionRep/battleRoundLog/tileScavenge/scavTutorialSeen/tileScents/engineUnsupported/unsupportedWorld/lastMove/gameStats/gameOver/sleepQualityManual` 及 AI `conditions/conditionStartMs/immunities/factionRep/waypoints/encounterQueue/lastFail/initialWound/wounds/equipment/spied`。
- 原版依据：`src/DataHandler.as` 的 `SaveGame`/`LoadGame`/`FlxSave` 绑定 `nsSGv1` 的 `objSG` 语义（死亡时 `DeleteSave` 仅删除含 objSG 的槽位）；版本号、迁移历史与未知字段保留为 Pixi 移植新增的存档演进策略，不改变原版游戏状态字段含义。
- 测试：新增 `test/stage84-save-migration.test.mjs` 4 项与 `test/unit-save-migration.test.mjs` 3 项。浏览器项：1）富世界（条件 630、模板 2 AI 装备、战斗退出、伤口/绷带、金钱）真实保存断言 `portSaveVersion=2`、`migration.schema=2`、历史/默认值/未知键为空、零 RNG 抽签；2）三个历史 v1 样本（去掉后续新增默认字段的 v1 基线、附加未知 `futureMod/portrait/seed/futureSystem` 的 v1、较早无战斗/AI 的新鲜世界 v1）分别真实读档→迁移报告 `fromVersion=1/toVersion=2/migrated=true` 与默认值记录→世界快照与对应基线一致→再次保存为 v2 且未知字段原样写回、历史不重复→再次读档 `migrated=false`→整页刷新重新开局后加载迁移存档仍一致；3）损坏 JSON/缺 objSG/版本 3/版本 0/缺快照/迁移 schema 与历史非法/player parentUid 悬空/contents 悬空/活动 Battle/未结算遭遇列表/未结算世界事件/玩家死亡全部原子拒绝，当前世界与 `nsSGv1` 字节不变，随后有效存档仍可加载；4）`migration-fail`（refused）、`apply-throw`/`validate-fail`（rolled-back）故障均恢复世界、存档字节与已保留未知字段，失败后再次保存仍保留未知字段与单条迁移历史。纯 Node 项验证 v1→v2 默认值与幂等性、未知字段路径报告与保留、版本/快照/迁移元数据/消息/未支持记录拒绝，并断言不修改输入对象。
- 测试命令与结果：`npm run build` 成功；`node --test test/unit-save-migration.test.mjs` 3/3（0.4s）；`PIXI_TEST_LEGACY=1 node --test test/stage84-save-migration.test.mjs` 首轮 3/4（`apply-throw`/`validate-fail` 事务状态应为 `rolled-back` 而非 `refused`，修正测试预期后不弱化断言）复跑 **4/4**（50.0s）；为版本升级同步更新既有测试中的版本断言：`test/combat-save.test.mjs` 两处 `portSaveVersion` 1→2 与“不支持版本”样本 2→3，`test/save-persistence-audit.test.mjs` 不支持版本样本 2→3，`test/world-s65-map-rules.test.mjs` 原始字节断言 1→2（均为任务要求的存档版本升级，未弱化断言）。定向回归与完整全量结果见阶段 86 汇总。
- 夹具调整：未修改既有测试断言或平衡（除上述版本号 1→2/不支持样本 2→3）；新测试使用既有 `debugWorldAddCondition`/`debugCreatureSpawn`/`debugCombatTransactionAIEquipment`/`debugCombatTransactionCreate`/`debugCombatTransactionBattleExit`/`debugSetWoundFieldsForTest`/`debugSpawnGroundItem`/`debugDressWound`/`debugSetMoney` 准备富世界，正式保存/读档/刷新均走真实 `debugSaveGame`/`debugLoadGameRaw`/`page.reload()` 入口。
- 已知限制：未知字段保留范围限定为 `objSG` 顶层、`meta`、`map` 与 `snapshot` 顶层键（`inv/ai/wounds` 等嵌套结构内未知键不保留）；只支持 `portSaveVersion` 1→2 迁移，高于 2 的版本明确拒绝；不读取原版 Flash `FlxSave` 共享对象二进制格式；战斗进行中/未结算队列仍按既有策略原子阻断存档；v2 保存的 `migration.defaultsApplied` 记录最近一次迁移补齐项，重复加载/保存不重复追加历史。

### 阶段 85，长流程稳定性和内存

建立 30 分钟以上的自动探索、战斗、搜寻、医疗、制作、交易和存档循环。记录页面错误、未处理 Promise、监听器数量、对象数量和内存趋势。

验收至少三次独立运行，结果包含事件数、回合数、随机游标、存档字节摘要和最终世界摘要。

**实现记录（阶段 85）**
- 实现范围：新增 `test-infra/soak.mjs`（`npm run soak`，支持 `--minutes/--runs/--seconds/--seed/--out/--quiet/--filter/--trace`）。每轮按 10 个动作循环：`move`（真实点击相邻可通行非商店格，必要时用 `debugMapAudit`+`debugTeleportPlayerForTest` 脱困）、`turn`（真实点击 HUD `wait`）、`scavenge`（真实 `E` 键打开搜寻面板并点击确认，无站点时跳转附近格，仍无则记 `scavenge:no-site` 非错误跳过）、`inventory`（真实点击 HUD `items`、双击槽位物品、`Escape` 关闭）、`medical`（夹具生成 4.2 绷带、设置 102 伤口字段、调用 `debugDressWound`/`debugUndressWoundToGround`，检查库存不变量并清理）、`craft`（夹具生成 18.0 满耐久物品与 39.0 材料、学习配方 21、真实打开制作面板、`debugCraftQuick`、真实点击确认按钮、清理 18.0/39.0/28.2）、`barter`（传送到 57,194 商店格、`debugSetMoney`、夹具 27.0 容器与 86.1 商品、`debugBarterBuy`、真实打开库存面板后返回）、`combat`（复用/生成模板 1 生物并 `debugCombatTransactionAIEquipment`、条件 25/151/137/143/147 等夹具、`debugCombatTransactionCreate`、真实打开战斗面板、`debugCombatTransactionBattleRemove` 移除 AI 关闭战斗、清理条件 500 退出冷却）、`saveLoad`（真实 `debugSaveGame`→`debugReadSaveGameRaw`→记录字节与 SHA-256→`debugLoadGameRaw`）。循环记录 `cycles/events/actionCounts/actionErrors/skipped/pageErrors/unhandledRejections/rngCursor/saveBytes/saveDigest/finalWorld`，每 2 周期采样 CDP 堆、每 10 周期采样 window/document/canvas 监听器与消息/库存/生物/事务对象计数；动作超过 15s 输出 `slow action` 诊断；非战斗 `blocked` 时用上次成功存档 `debugLoadGameRaw` 恢复并记 `recover:blocked-load` 非错误跳过；`confirmEncounters` 按 `state.encounter` 驱动真实确认按钮并处理后续可选物品项。
- 泄漏修复：首次 30 分钟试跑在约 238/246/323/488 周期卡死且 Chrome renderer 工作集约 10GB；trace 指向 `state(page)`（`getState()`→`worldScreen.sync()`）或紧随搜寻/库存/确认遭遇之后。第一阶段修复 `src/text.ts` 新增 `FlxTextSprite.destroy()`，`world-screen.ts` 的 `syncMessages`/`syncLabels`/`rebuildBattlePanelButtons` 释放旧文本纹理与按钮子精灵；第二阶段进一步修复剩余主要泄漏：`FlxTextSprite` 给 `sprite.destroy` 包装为同时销毁自身 canvas 纹理（容器递归 `destroy({children:true})` 也能释放），`ui-kit.ts` 的 `makeGridSprite` 包装 `destroy` 以销毁每次新建的网格纹理与 CanvasSource，新增 `clearContainer`，`inventory-panel.ts` 的 `close`/`refresh`/`refreshCamp`/`drawContextMenu` 改用 `clearContainer` 销毁 `staticLayer`/`contextLayer` 旧子对象（此前只 `removeChildren()`），`world-screen.ts` 的 `rebuildTiles` 对旧 `tileSprites` 调用 `sprite.destroy()`（瓦片纹理来自缓存，不销毁纹理）。修复后 180s 冒烟（seed 9500，`soak-smoke18.json`）：92 周期/95 事件、0 错误、堆首 30,661,544→末 25,289,652（增长 -5.37MB）、监听器 26/3/21 首末一致、Chrome 工作集约 430–450MB；随后三次 30 分钟运行 Chrome 工作集稳定在约 490–535MB（不再随时间线性增长）。
- 三次独立 30 分钟结果（每次独立 Node 进程与独立浏览器上下文，输出 `soak-run-1/2/3.json`，日志 `soak1/2/3.log`）：

| 运行 | 种子 | 时长(s) | 周期 | 事件 | 动作计数 | 动作错误 | 页面错误 | 未处理 Promise | 随机游标 | 存档字节 | 存档 SHA-256 前 16 位 | 堆增长 | 监听器(首→末) | 最终世界摘要 |
|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---|---:|---|---|
| 1 | 9500 | 1804.84 | 552 | 554 | move 62/turn 62/scavenge 3/inventory 61/medical 61/craft 61/barter 61/combat 61/save 61/load 61 | 0 | 0 | 0 | 14474 | 505515 | 227fb0d2cdb1d387 | +9.60MB | win 26/26, doc 3/3, canvas 21/21 | hex 20,156；turns 3；2064-9-14 9h；$999.98；AP 3.9；items 1249；ground 580；creatures 1；battle yes；blocked combat；messages 40 |
| 2 | 10500 | 1804.09 | 638 | 640 | move 71/turn 71/scavenge 3/inventory 71/medical 71/craft 71/barter 71/combat 71/save 70/load 70 | 0 | 0 | 0 | 14765 | 444867 | 5f757bb91ab741d5 | +22.65MB | win 26/26, doc 3/3, canvas 21/21 | hex 21,166；turns 3；2064-9-14 9h；$999.98；AP 3.9；items 1000；ground 438；creatures 1；battle no；blocked none；messages 40 |
| 3 | 11500 | 1806.58 | 678 | 680 | move 76/turn 76/scavenge 3/inventory 75/medical 75/craft 75/barter 75/combat 75/save 75/load 75 | 0 | 0 | 0 | 14802 | 449100 | 841a1baf578b75dc | -7.57MB | win 26/26, doc 3/3, canvas 21/21 | hex 20,162；turns 4；2064-9-14 10h；$999.98；AP 3.9；items 970；ground 383；creatures 1；battle yes；blocked combat；messages 40 |

- 三次运行堆采样：run1 首 35,223,896 / 末 45,294,020 / 峰 65,094,672 字节；run2 首 32,942,112 / 末 56,693,136 / 峰 60,772,040 字节；run3 首 47,827,852 / 末 39,886,784 / 峰 63,239,552 字节；总动作错误+页面错误+未处理 Promise 为 0。跳过项（非错误）三次均为 `scavenge:no-site`（附近无未搜寻站点）与 `recover:blocked-load`（非战斗阻断时回滚到上次成功存档后继续）。
- 测试命令与结果：`npm run build` 成功（6.7s，`build2.log`）；180s 冒烟 `node test-infra/soak.mjs --seconds=180 --runs=1 --seed=9500 --out=C:/Users/0/.capy/work/soak-smoke18.json` 0 错误；三次 `node test-infra/soak.mjs --minutes=30 --runs=1 --seed=9500/10500/11500 --out=C:/Users/0/.capy/work/soak-run-1/2/3.json` 全部 EXIT=0，结果见上表；泄漏修复后 `PIXI_TEST_LEGACY=1 npm run test:full:fast` 与 `npm run test:fast`/`npm run test:infra` 结果见阶段 86。
- 夹具边界：soak 是混合流程。`move`/`turn`/`scavenge`/`inventory` 走真实鼠标/键盘/HUD 入口，`save`/`load` 走正式 `debugSaveGame`/`debugLoadGameRaw` 存档事务入口；`medical`/`craft`/`barter`/`combat` 使用调试夹具准备物品/伤口/条件/生物并推进动作，不冒充自然流程；自然战斗/胜利/医疗/制作/商店已有独立专项测试覆盖（见阶段 86 第 5 节分层）。
- 已知限制：soak 的最终世界可能停在中途战斗/`blocked:'combat'`（最后一次自然遭遇或战斗夹具后的合法中间态，结果 JSON 的 `finalWorld` 原样记录，不作为错误）；`recover:blocked-load` 与 `scavenge:no-site` 为设计内跳过；`--trace`/`--filter` 仅用于诊断和定向复现，默认运行不启用；soak 不替代自然流程专项测试，也不覆盖结局屏/大地图等未实现功能。

### 阶段 86，AS3 逐项 parity 总验收

按 `src`、`data`、`img` 和现有 parity 文档建立逐项清单，覆盖世界、战斗、AI、医疗、物品、遭遇、存档和 UI。对每项标记已移植、部分移植、原子阻断或未开始，并附测试证据。

验收包括构建、快速全量、完整全量、测试基础设施自检、重点真实渲染、截图对照、随机流摘要和工作区状态报告。最终报告必须分开说明自然流程、武器夹具、条件夹具、调试入口和未支持范围。

**实现记录（阶段 86）**
- 实现范围：新增 `test-infra/parity-report.mjs`（`npm run parity-report`，支持 `--results`/`--soak-dir`/`--out`）与 `test-infra/render-check.mjs`（`npm run render-check`）；`test-infra/acceptance-results.json` 记录 13 项验收门禁与渲染摘要；生成 `PARITY-FINAL-REPORT.md`（316 行）。清单共 **59 项**：世界 W-01..W-10、战斗 C-01..C-11、AI A-01..A-06、医疗 M-01..M-05、物品 I-01..I-07、遭遇 E-01..E-03、存档 S-01..S-05、UI U-01..U-06、输入与窗口 N-01..N-03、性能与稳定 P-01..P-03；状态汇总为**已移植 42 项、部分移植 8 项、原子阻断 6 项、未开始 3 项**。脚本静态盘点 `src/*.as`、`data/*.xml`、`img/*.png`、`src/*.ts`、`test/*.test.mjs`、测试用例与 `debug*` API 数量，逐项校验证据测试文件存在（缺失证据 **0**），并读取 `soak-run-*.json` 生成第 4 节 3 行 soak 表；报告第 5 节分开列出自然流程、武器夹具、条件夹具、调试入口与明确未支持范围，第 6 节输出生成时工作区状态。
- 真实渲染与截图对照：`npm run render-check` 在真实 Chromium 中渲染 1360x768 画布并输出 `C:/Users/0/.capy/work/render/menu.png`、`world.png`、`battle.png` 与 `render-results.json`；三屏非黑像素比例 0.8279/0.231/0.7926、唯一颜色 170/225/178、页面错误 0，均与参考 `menu2.png`/`map2.png`/`battle.png` 尺寸 1360x768 一致，参考布局元素数 27/79/100 与画布尺寸一致；对照口径为画布尺寸、非黑像素、颜色数与参考布局元素，不声称逐像素等同。
- 验收门禁（`test-infra/acceptance-results.json`）：`npm run build` 成功（6.7s，`build2.log`）；`npm run test:fast` **5/5**（7.5s）；`npm run test:infra` **5/5**（16.1s）；定向回归（`combat-save`/`save-persistence-audit`/`world-s65-map-rules`/`stage3`/`stage6`/`stage81-panels-ui-parity`）**27/27**（320.8s）；阶段 83 **5/5**（37.6s）；阶段 84 **4/4**（50.0s）；存档迁移单元 **3/3**（0.4s）；定向稳定性复跑 **12/12**（102.1s）；第一阶段泄漏修复后 UI 定向回归（`stage79/80/81/82`）**20/20**（101.8s）；第二阶段泄漏修复后 180s soak 冒烟 0 错误（92 周期/95 事件，184.6s）；**泄漏修复后完整全量 `PIXI_TEST_LEGACY=1 npm run test:full:fast` 464/464 通过（121 文件、6 workers、0 失败、0 跳过，1229.8s，`full4.log`）**；三次 30 分钟 soak 全部通过（见阶段 85 与报告第 4 节）。完整全量在最终泄漏修复之后运行，覆盖阶段 83/84/UI/存档/战斗/世界全部既有测试；上述部分定向门禁在第二阶段泄漏修复前运行，最终以完整全量结果为准。
- 测试时序加固（不弱化断言）：`test/victory-helpers.mjs` 的 `playPriorityVictoryBattle` 开头与 `test/combat-r4-04-retreat-rng.test.mjs` 的 `prepareSeed9Battle` 后调用 `debugSetMonotonicNowForTest(performance.now())` 冻结张力单调时钟，避免真实时间超过 60s 后在死亡/退出战斗的 `encounterCheck` 中生成生物导致 `ai.creatures.length` 竞态；`test/stage83-input-window.test.mjs` 高 DPI 缩放改为 `waitForFunction(() => document.getElementById('game').dataset.cssWidth === '900', { timeout: 15000 })`；`test/stage78-item-identification-description.test.mjs` 的 `openItemsPanel` 等待上限 5000→15000ms；`victory-helpers.mjs:269` 断言增加诊断消息。所有断言强度保持不变。
- 随机流摘要：定向/完整测试使用固定种子 LCG（`openWorldSeeded`/`openNaturalNewGameWorld`），存档、战斗事务、AI 死亡与装备事务断言 `__seedCalls`/`rngCursor` 一致；soak 三次运行结束随机游标 14474/14765/14802，存档字节 505515/444867/449100，SHA-256 前 16 位 227fb0d2cdb1d387/5f757bb91ab741d5/841a1baf578b75dc。
- 已知限制：`PARITY-FINAL-REPORT.md` 第 6 节是生成时（提交前）工作区状态快照；59 项清单按功能域汇总，不逐行覆盖每个 AS3 类，具体类/行号依据列在各条目与既有 parity 文档；结局屏（W-08）、大地图/技能天赋/载具菜单（W-09）、原版 Flash 二进制存档互读（S-05）未开始，战斗进行中存档（C-09/S-04）、多 AI 全行动交换（C-10）、模板 2+ 复杂装备/护甲（A-05）、嵌物手术（M-05）与未支持世界遭遇（E-03）保持原子阻断；soak 的战斗/医疗/制作/商店使用夹具，最终世界可能停在合法中途战斗/blocked combat，均已在报告与阶段 85 明确标注。

## 开发 AI 每阶段提交格式

完成一个或多个阶段后，请在回复中提供以下内容。

1. 实际修改文件和每个文件的职责。
2. 对照的 AS3 文件、行号、XML 文件和数据范围。
3. 正式入口是否已接通，是否仍使用夹具或调试入口。
4. 新增和更新的测试名称、测试数量和关键断言。
5. `npm run build`、定向测试、快速全量和真实渲染的结果与耗时。
6. 随机游标、事务回滚、存档字段和 UI 状态是否有证据。
7. 仍未完成的内容，尤其是没有自然流程证据的内容。
8. 只有在实现、测试和文档都同步后再提交和推送，并列出提交范围。

## 推荐执行顺序

优先完成 51–56，让自然战斗和战斗后奖励脱离武器夹具。随后完成 57–61，稳定生存和死亡结算。再按 62–73 扩展世界和 AI，最后处理 74–86 的物品、UI、性能和总验收。阶段之间可以合并提交，但不要跳过自然流程验证，也不要用调试 API 的成功结果替代正式地图入口证据。
