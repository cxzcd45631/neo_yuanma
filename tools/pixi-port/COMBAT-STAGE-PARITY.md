# 战斗阶段：稳定移植最终审计（阶段一至十八）

**结论：已在 `tools/pixi-port` 内完成 18 个战斗阶段的稳定移植与审计。** 当前实现的是原版战斗的**严格可验证子集**：真实同格单一 AI 的 `Battle/CombatPair` 模型、标准玩家/AI 攻击与伤口、战斗回合 `EndDMTurn` 子集、接近/后退/撤退移动、非致死停战/交谈退出、非致死条件与阵营声望、只读行动顺序/死亡预审计、调试面板和确定性压力测试。**死亡结算、尸体/战利品掉落、AI 真实装备实例化、多人战斗、AI 选招/真实行动交换、完整 UI 战斗操作与存档持久化仍未实现**；所有未支持路径保持原子拒绝/回滚，不伪造结果。本文件下方阶段五至十七保留各阶段历史记录，若与本节最终结论冲突，以本节为准。

## 新阶段十八：最终 parity 审计（当前结论）

### 已提交/可结算的严格子集

- **战斗模型创建**：`WorldSession.runCombatTransactionCreate`（`battle-create`）仅在玩家与单一真实同格 AI、模板已解析、无其他世界阻塞时创建 `Battle` 与双向 `CombatPair`，消耗 cover/ground/range 三次抽签；多人同格、模板缺失、其他阻塞与条件 500 退出期均零抽签拒绝。
- **玩家攻击**：`runCombatTransactionPlayerAttack`（`battle-attack`）支持标准 `90.33/90.41`（模板 1 空宝物表 AI、已装备/已装填且模式校验通过、武器耐久/弹药/充能配置可验证、目标初始伤口已解析且无未实例化护甲/装备）。按 `BattleMove.Execute` 顺序提交命中/未命中、AI 版本化伤口与条件、武器耐久/弹药消耗、疲劳、`battleLastCheck`/`battleLastExchange`、`BattleActor` 同步，以及阶段十五加入的 `us/them` 非致死条件、命中时 `AttackMode.ApplyConditions`（模式 2 的 211 + Threat 士气）和配对 `140/156/423/491 ChangeFactionRep`（目标 AI/同格同阵营声望）。未命中不触发 140/ApplyConditions，仍执行 156/423/491；致命伤口/死亡/掉落会回滚。
- **AI 攻击**：`runCombatTransactionAIAttack`（`battle-ai-attack`）仅支持模板 1 空宝物表、已解析唯一基础模式 7（爪子）的 `90.33` 对玩家攻击。提交 ForceAwake、命中/未命中、玩家 `WoundSystem` 伤口与条件、AI 疲劳、玩家/AI 条件效果（命中 `155→98,737`；失败 `147,155→98,737`）、配对 `140/156/491` 与 `491` 的玩家声望及可见攻击者条件 504；AI 装备/充能/远程/多模式与死亡/掉落仍拒绝。
- **战斗回合**：`runCombatTransactionEndDMTurn`（`battle-turn`）按 `0.01h` 提交日期/天气/时段/可见性、玩家战斗内 `Creature.EndTurn` 子集、AI 战斗 EndTurn 子集（定时条件、伤口/流血/愈合、食水/睡眠债、检测重置）、`roundsResolved+1`、可见格地面/营地 `TimeDegrade`、气味衰减与跨日 807；阶段十七修正 `updateDate(rng)` 使战斗天气抽签进入事务 RNG/抽签记录并随快照回滚。`EncounterCheck`/`NextEncounter`、AI 天气暴露、AI 装备耐久与死亡/掉落不结算。
- **移动**：`runCombatTransactionMovement`（`battle-movement`）严格支持 `90.107`（接近，`138`）、`90.108`（后退，`209`）、`90.88`（后退，`209,209,139 CheckRetreat`）；阶段十五先应用自身/对方条件（如 `155→98`、`-137`、`147/339/737`）并同步 Actor，再按 `ChangeRange` 更新双向距离、范围归零且跨阵营移除双方 137、提交疲劳与 `moveLast/targetLast`。`159 Trip/KnockDown`、移动中的 `491/497` 声望、`142 ExitBattle`、混合分组与其他移动仍拒绝。
- **非致死退出**：`runCombatTransactionBattleExit`（`battle-exit`）严格支持被动交谈/停战 `90.104/90.7`；要求双方获得条件 500 后按 `ExitBattle=0` 清理：添加 376、移除全部 `bRemovePostCombat` 条件、移除 AI 506、清空战斗者/配对/战场/战斗阻塞/入口，应用配对 `496 ChangeFactionRep=+1`（目标 AI 声望）与 `155→98`、`-137`、`499/500`；不传送（`ExitBattle` 距离 0 无操作）、不死亡/掉落。条件 500 阻止重新创建战场。
- **非致死条件与声望**：统一条件应用器支持 `CHANCE_ALWAYS(0)`、`CHANCE_FLAT(6)`（`roll <= param`）、`155 JustMoved → 98`、正负添加/移除、玩家真实条件存储与 AI `MapCreature` 条件/计时；`Threat` 按 `delta * CurrentAttackMode.morale` 调整士气；`ChangeFactionRep` 配对更新目标及同格同阵营 AI，目标为玩家时更新 `playerFactionRep` 并在玩家可见攻击者时给 AI 添加 504；`playerFactionRep` 已纳入快照/恢复/状态输出。
- **调试面板与压力验证**：`world.battleDebug` 与战斗面板展示事务摘要、最近移动/退出/攻击/顺序/死亡审计及按来源归类的条件应用；`test/combat-stress.test.mjs` 覆盖同种子双页确定性多回合重放（5 回合、每步前 18 次故障回滚、最终世界一致）与 48 次拒绝/回滚/只读审计不变量压力（事务日志 49 条含创建）。

### 只读审计（不提交世界结算）

- `runCombatTransactionMoveAudit`（`battle-move-audit`）、`runCombatTransactionFormula`（`battle-formula`）、`runCombatTransactionAttackCheck`（`battle-check`，仅命中判定/疲劳/簿记模型事务）以及 `battleMoveCheck`/`previewAttackCheck`/`previewTripCheck`/`validatePlayerAttackMode`/`creature-equipment` 映射与 `EquipBestWeapon` 预览：零真实随机消耗、不改核心世界状态。
- `runCombatTransactionOrderAudit`（`battle-order`）：按 `BattleMove.fOrder` 升序报告先手，平手/leader 未验证/AI 选招未解析时 `exchangeAllowed=false`；只读且记录最近审计供面板展示。
- `runCombatTransactionDeathAudit`（`battle-death-audit`）：报告玩家/AI 致命条件、生命值非正、伤口槽、alive 标志、触发原因与全部未实现结算步骤/阻断；明确 `settlementBlocked=true`、`deathSettlementEnabled=false`，不死亡、不掉落、不关战场。
- 战斗面板/世界状态中的 `battleDebug`、最近审计与事务摘要为调试只读输出；`combatTransactions` 为最近 64 条环形日志。

### 阻断、拒绝与未实现边界

- **死亡/尸体/掉落**：`Player.KillCreature`/`Creature.KillCreature`、`AICreature.KillCreature`、`GetTreasure(nCorpseID).GenerateTreasure`、`DropItem/LootHex/DepositLoot`、`PlayState.CheckPlayerDeath/EndGame/GameOverState/LogPlayerStats/DeleteSave`、`Battle.ProcessRemoveQueue/CloseBattle` 战后移除队列均未实现；致命条件/生命值非正的攻击、移动、回合、退出预检原子拒绝或回滚，死亡审计只报告不结算。
- **装备与多人**：模板 2 等非空宝物表 AI 的初始装备/护甲/容器/物品顺序未实例化，玩家攻击/受伤对 AI 护甲减伤未启用；玩家 leader 未保存（`orderVerified=false`），多人同格拒绝创建战场；AI `GetBattleMove2` 选招/真实双人行动交换未实现。
- **未支持的战斗行动/条件**：非标准攻击、`90.22` 等含 `159 Trip/KnockDown` 的移动、`90.42` 混合分组、其他移动/撤退/交谈/停战行动（如 `90.23/90.103/90.110/90.111/90.127`）、`142 ExitBattle` 撤退传送、`497` 移动声望、`506` 谈判后续、`bTransfer=1` 弹体转移、武器耐久耗尽替换/损坏、未解析充能/未知弹药/多模式 AI、条件向量的 `CHANCE_ATTACK_*`/`TRIP_*`/`MORALE` 等未支持判定类型、未支持配对效果均原子拒绝。`tryBattleMove` 与地图真实点击仍保持安全阻断，不触发上述事务。
- **世界/UI/持久化**：`EncounterCheck`/`NextEncounter`/`RestockShops` 真实结算、AI 天气暴露、AI 装备耐久、AI 搜索/存放战利品/阵营情报交换仍阻断或未实现；战斗操作目前只通过调试 API 驱动，`WorldScreen` 战斗面板是只读调试摘要而非原版 SWF 战斗界面的可点击攻击/移动/退出按钮；`FlxSave` 存档/读档、刷新后战斗与事务日志持久化未实现。

### 与原版的已知差异

- 严格子集采用保守预检：任何未实现分支在副作用前拒绝/回滚，可能比原版更严格；不生成猜测装备、掉落、尸体或随机结果。
- AI 伤口使用现有 `WoundSystem` 语义经 `AIWoundContext` 结算，未接入完整 AI 背包/护甲/装备顺序；AI 基础模式固定为模板 1 的空装备模式 7。
- 行动顺序审计保留平手/leader/AI 选招阻断，不模拟 `sortOn` 平手不稳定次序；真实交换未启用。
- 非致死退出仅覆盖 `90.104/90.7` 且无传送；`ExitBattle` 范围 0 按原版无操作处理。
- 战斗回合天气抽签现已纳入事务 RNG；普通世界回合/测试探针保持原有 `Math.random` 默认路径。
- `battleLastOrderAudit`/`battleLastDeathAudit` 随战斗快照恢复；`combatTransactions` 环形日志是调试元数据，不随世界快照回滚。

### 未来风险与优先项

1. **AI 真实装备/宝物/容器/护甲与 `EquipBestWeapon` 实例化**是扩展到模板 2+、多武器/弹药/护甲战斗、AI 选招与准确 AI 耐久的前置；未完成前大量真实遭遇会按设计阻断。
2. **死亡/掉落/EndGame 结算**涉及不可逆状态与存档，需要独立事务与完整快照审计后再启用；当前致命路径回滚会阻止战斗以死亡收尾。
3. **多人战斗、leader、AI 选招与行动顺序交换**需要补齐 `m_fLeader` 持久化、`AICreature.GetBattleMove2` 与 `Battle.HandleCombatResponse` 交换循环，才能实现真实双人回合。
4. **玩家可交互战斗 UI** 尚未接入上述事务；当前仅调试 API/只读面板，需按原版按钮/流程接入并补充真实点击回归。
5. **其余 BattleMove/条件类型/`142` 传送/`159` 绊倒/`497` 声望/`506` 后续**仍需逐项按 XML 与 AS3 审计；未支持分支应继续原子拒绝并保持文档同步。
6. **存档/读档与长局持久化**未覆盖战斗模型/条件计时/事务日志；刷新浏览器会重置会话。

### 验证

- 构建：`cd tools/pixi-port && npm run build`（生成脚本、`tsc --noEmit`、`dist/game.js`）。
- 完整测试：`cd tools/pixi-port && PIXI_CACHE_PNG=1 npm test`；最终审计时完整套件 **147 项全部通过**（含战斗状态/事务/攻击/伤口/移动/退出/条件/审计/面板/压力及既有阶段 1–9 与生物 AI/预检/安全测试）。
- 新增战斗测试文件：`combat-snapshot`、`combat-actor`、`combat-equipment`、`combat-player-validation`、`combat-move-availability`、`combat-hit-transaction`、`combat-ai-wound`、`combat-player-attack`、`combat-end-dm-turn`、`combat-ai-attack`、`combat-order-audit`、`combat-movement`、`combat-battle-exit`、`combat-death-audit`、`combat-condition-effects`、`combat-debug-panel`、`combat-stress`。

---

以下为阶段五至十七的历史记录（保留当时阶段性延后/限制描述；最终边界以本节为准）：

## 阶段五：Battle/CombatPair 只读模型加深

- **全部 63 个 `BattleMove` 字段对照**：`battlemoves.xml` 的 63 行全部由独立测试解析器逐字段比对 `strID/strName/strSuccess/strFail/strPopUp/vChanceType/vUsPreConditions/vThemPreConditions/nSeeThem/nSeeUs/bAllOutOfRange/bInAttackRange/nMinCharges/nMinRange/nMaxRange/nAttackModeType/vHexTypes/fChance/fPriority/fDetect/fOrder/fFatigue/bApproach/bFallBack/bOffense/bRetreat/bPosition/bPassive/六组条件数组`；解析器补齐 `fDetect` 与成功/失败/弹出文本。`IsAvailable` 的前置条件 `0` 改为无操作，`bAllOutOfRange` 的对手最长攻击范围按原版排除 `Asleep` 与条件 18（以及未知装备模式的 `unknown` 分支）。
- **掩体/地面/视野标志**：`Battle.fCover`（`RAND_FLAT*0.33*(vizLimiter+terrainCost)` 上限 1）、`fGround`（雨天 +0.25 再 `+RAND_FLAT` 上限 1）与同格随机距离沿用；新增 `Battle sight flags...` 用带条件 25 的照明生物 + 盲目 AI 验证 `CombatPair.ThemSpotted`/`UsSpotted` 双向镜像：玩家可见生物为真、AI 不可见玩家为假；AI 对 AI 视野仍为 `null` 未知，不伪造。
- **`CheckAttack` 完整只读分支**：新增 `previewAttackCheck`（调试 API `debugBattleAttackCheck`）覆盖原版 `CombatPair.CheckAttack`：目标睡眠时先消耗一次 `Math.random()`，严格 `>` 睡眠警觉值即自动命中（`sleep-awake`，1 次抽签）；未超过则继续，若 `UsSpotted=false` 直接自动命中（`unspotted`，已消耗的睡眠抽签保留）；否则按原公式计算并消耗命中抽签，命中判定为 `roll <= chance`（含 0.05 下限与乘数）。正常分支不睡眠时 1 次抽签，睡眠且未自动醒时 2 次抽签。仍不应用任何伤口。
- **`CheckTrip` 完整只读公式**：新增 `previewTripCheck`（调试 API `debugBattleTrip`）按 `ground/16 * multiplier` 计算，条件 52 减半、条件 370 归零，严格 `roll < chance`；直接使用真实 `Battle.fGround` 断言。
- **仍未结算**：所有战斗动作仍由 `tryBattleMove` 原子拒绝并记录原因；没有命中/伤口/死亡/掉落/时间推进。`CheckAttack`/`CheckTrip` 预览不消费真实世界随机数、不改变任何状态；`BattleMove` 的 `Execute`、AI 选招、移动/掩体效果、睡眠偷袭倍率、武器磨损/弹药消耗仍未接入。

## 阶段七：最小战斗事务框架

- **事务边界（`src/combat-transaction.ts`）**：每次事务记录 `sequence/kind/action/status/applied/reason/rngDraws/rngCommitted/rngCursor/stateUnchanged/invariantChecked/detail`；执行前捕获核心世界状态指纹与随机游标，预检通过后可应用模型操作，再校验不变量与核心状态；预检拒绝、校验失败、异常或核心状态被意外改变时恢复随机游标与模型快照并记录 `refused`/`rolled-back`。事务日志保留最近 64 条，调试 API `debugCombatTransactions` 可读取。
- **可提交模型操作（`battle-create`）**：仅当玩家与真实同格生物存在、模板已解析、无其他未结算世界事件且未死亡时，提交只读 `Battle/CombatPair` 模型；校验 `roundsResolved=0`、`hoursPerTurn=0.01`、`settlement='blocked-unresolved-equipment'`、角色数与双向 pair 数、有限随机距离。首次创建消耗且仅提交 cover/ground/range 三次抽签（`rngCommitted=3`）；已存在战场时无抽签无副作用。若同格新增生物导致旧战场角色数不匹配，校验失败后恢复旧战场并记录 `rolled-back`，核心世界状态保持不变。
- **原子拒绝动作（`battle-move`）**：`debugCombatTransactionMove` 对 `90.33/90.41/90.44/90.10` 等动作仍调用既有 `tryBattleMove` 原子拒绝并写 `battleLastAttempt`；事务记录 `refused`、`rngDraws=0`、`rngCursor=0`、`stateUnchanged=true`、`battleUnchanged=true`，不推进日期/AP、不改物品/伤口/条件/睡眠/生物位置，也不产生伤害或死亡。
- **只读公式事务（`battle-formula`）**：把 `CheckAttack`/`CheckTrip` 纯公式预览包进同一事务边界，状态 `read-only`、`applied=false`、零抽签、核心状态不变；睡眠自动命中/警觉抽签次数、`<=` 命中边界、绊倒条件 52/370 等与阶段五一致。
- **仍未结算**：没有任何战斗动作被提交为真实世界效果；伤口、死亡、掉落、武器/弹药消耗、AI 行动、`Battle.AdvanceTurns` 与 `PlayState.HOURS_PER_COMBAT_TURN=0.01` 时间推进仍未执行。框架只保证“可验证的只读模型提交 + 不可验证分支原子回滚”，不把模型事务称为战斗结算。`Combat transactions commit only verifiable battle models and roll back refusals` 覆盖提交、无副作用重复创建、校验回滚、动作拒绝与公式只读事务。

## 新阶段一：战斗状态和事务快照审计

- **完整世界快照（`WorldSession.captureCombatWorldSnapshot/restoreCombatWorldSnapshot`）**：覆盖日期/时间、回合数、玩家 AP/预备移动力/睡眠与休息标志、全部条件与生命体征/基准值、完整嵌套背包（物品实例、槽位、容器内容、地面/营地容器、未放置、nextUid）、17 槽玩家伤口（含条件映射）、地图 AI 全部字段及新增的 `vitals`/`wounds` 占位存储、Battle/CombatPair/battleEntry/battleLastAttempt、blocked/pendingEncounters、剩余/已消耗触发器、当前格与战斗模式选择；`CreatureWorld.captureState/restoreState` 深拷贝生物与 `factionRep`/`forbidden`/`nextId`。
- **事务回滚修正（`src/combat-transaction.ts`）**：预检拒绝无论是否已消耗随机数都调用完整快照恢复；`allowStateChange` 仅允许可验证的结算事务提交世界变更，模型事务仍保持核心状态不变校验；记录中 `stateUnchanged` 如实反映提交前后核心指纹。
- **审计事务（调试 API `debugCombatSnapshotAudit`）**：在事务边界内同时修改日期、AP/预备、睡眠/休息、债务、体征、条件、嵌套/地面物品耐久与描述、玩家伤口、AI 生物（含 `vitals`/`wounds` 嵌套）、Battle/CombatPair、battleEntry/battleLastAttempt、blocked/pendingEncounters 并消耗随机数；`preflight-fail`/`apply-throw`/`validate-fail` 均验证 `rolled-back`、`rngDraws=2`、`rngCommitted=0`、`rngCursor=0`、`stateUnchanged=true`，世界快照（含嵌套物品、地面物品、AI 伤口占位与战场）完全恢复；`commit` 验证 `committed`、`rngCommitted=2`、`rngCursor=2` 且全部变更保留。
- **测试**：`test/combat-snapshot.test.mjs` 单测试覆盖成功提交、预检失败、apply 抛错、validate 失败、RNG 游标恢复、嵌套物品/地面物品/玩家伤口/AI 字段与伤口占位/战场对象恢复。AI `wounds` 在本阶段仅为快照占位，**不宣称 AI 战斗伤口已结算**。

## 新阶段二：Battle 角色模型与属性审计

- **BattleActor 扩展（`src/battle-runtime.ts`）**：补齐 `visibility/light/minLight/detection/defense/sleepAwareness/morale/attDmgMult/defDmgMult/fatigueModifier/movesPerTurn/movesLeft` 以及 `cover/order/alive/exitBattle/moveId/targetId/moveLastId/targetLastId`；`makeBattle` 校验这些数值字段有限，防止 NaN 进入战斗模型。
- **属性来源（`src/world-session.ts`、`src/world-core.ts`）**：`PlayerStats` 增加 `AttDmgMult`（基础 0.5）与 `DefDmgMult`（基础 1），条件 50/60/61/71/782/847 等修正进入真实属性；玩家演员读取真实统计、`host.morale`（快照新增 morale 字段）、`detectionLevel` 与移动力；AI 演员按实际 `conditions` 计算同源统计、`m_fMorale` 条件字段、`c.vitals`/`detectionLevel` 与模板移动力，攻击模式/装备仍保持未解析 `null/false`。
- **玩家 leader 未伪造**：`player.leader=null`，`battle.orderVerified=false`，不消耗额外随机数生成玩家 `m_fLeader`。
- **多人战斗安全阻断**：玩家同格存在多个真实 AI 且尚无战场时，`createBattleAtCurrentHex` 返回 `null`，创建事务预检拒绝并记录“多个真实 AI”，零随机消耗、零世界变更；已有战场的旧冲突校验（新增生物导致角色数不匹配）保持回滚行为。
- **测试**：`test/combat-actor.test.mjs` 验证多 AI 拒绝与状态不变、玩家/AI 演员字段（含条件 25/50 的可见度/光照/防御/士气/伤害倍率）、移动力、bookkeeping 字段、`orderVerified=false` 与全部字段有限性。

## 新阶段三：敌人装备映射分类、耐久与优先级审计

- **分类模型（`src/creature-equipment.ts`）**：新增 `EquipmentResolution='known'|'unknown'|'unsupported'` 与 `EquipmentIssue`；映射根、`MappedTreasureTable`、条目、叶子物品、攻击模式、`MappedItemAttackMode`、充能配置均带 `resolution`/`issues`。表缺失但回退到表 3 标记 `unknown` + `treasure-table-missing-fallback`；表缺失且无回退、物品定义缺失（`item-missing`）、攻击模式缺失（`attack-mode-missing`）、充能配置缺失（`charge-profile-missing`）与配置物品缺失（`charge-item-missing`）标记 `unsupported`；嵌套循环/深度超限同样 `unsupported`。
- **耐久与顺序字段**：物品条目/叶子/物品攻击模式新增 `durability`（基础耐久、`degradePerUse`、`degradePerHour`、`degradePerEquipHour`、properties、socketLocked）；表条目增加 `groupIndex/entryIndex/orderIndex`，叶子物品增加首次遍历 `orderIndex`，攻击模式增加 XML 顺序 `orderIndex` 与 `attackModeIndex`；`EquipBestWeapon` 预览新增 `priorityRule`、候选 `orderIndex/treasureOrder/tieBreakOrder` 与按伤害/遍历顺序排序的 `orderedCandidates`（不改变原版“实际背包顺序未知”的不确定性声明）。
- **调试覆盖接口**：`debugCreatureEquipmentWithOverrides` 仅在克隆的 `Map` 上移除指定表/物品/模式/配置，验证缺失分支，不修改真实 `GameData`。
- **测试**：`test/combat-equipment.test.mjs` 覆盖模板 2 的 `known` 映射、60.1 步枪模式/充能/耐久/顺序字段、`orderedCandidates` 排序，以及表回退 `unknown`、无回退缺表、缺武器、缺攻击模式、缺充能配置的 `unsupported` 与 issue code；确认原数据与世界状态零变更。仍不生成装备实例、不抽随机数、不装备物品。

## 新阶段四：玩家攻击模式就绪校验

- **只读校验器（`src/combat-preflight.ts` `validatePlayerAttackMode`）**：基于真实 `InventorySystem` 实例校验当前/指定攻击模式：XML 模式定义存在、玩家模板 23 基础模式链接、物品模式必须由实际装备槽的 `itemAttacks` 链接（`item-not-equipped`/`mode-not-linked`）、物品/模式/条件引用缺失、`expectedSlots`、攻击后耐久（`UseDegrade` 一次，非近战条件 50 或远程条件 87 未满足时再减一次；`weapon-break-unresolved` 标记 `unknown`）、充能配置逐项核对（`charge-profile-missing`/`charge-item-missing`/`charge-degrade-unresolved`/`insufficient-charges`）、`chargesLeft`/`loaded` 与 `attackerConditions`。输出 `resolution='known'|'unknown'|'unsupported'` 与 `canAttack` 仅表示“就绪审计通过”，不表示命中、消耗或结算。
- **调试 API**：`debugValidatePlayerAttackMode(modeId?, overrides?)` 仅在克隆 `GameData` 上移除模式/充能配置/充能物品以验证缺失分支，不修改真实数据；调用不消耗随机数、不改世界/背包/伤口/日期。
- **测试**：`test/combat-player-validation.test.mjs` 覆盖基础模式 `known/canAttack`、装备 60.1 步枪但无 10.0 弹药（`insufficient-charges`、`loaded=false`、`chargesLeft=0`）、装入弹药后就绪、条件 87 改变 `degradeCount`、耐久 0 触发 `weapon-break-unresolved`（`unknown`）、缺充能配置/充能物品/XML 模式（`unsupported`）、卸下步枪后模式缺失，以及覆盖校验前后真实世界零变更。

## 新阶段五：BattleMove 可用性审计与随机抽签顺序

- **可用性检查轨迹（`src/battle-runtime.ts`）**：`filterBattleMoves`/`previewBattleMoves` 重构为统一 `evaluateBattleMove`，按 AS3 `IsAvailable` 顺序输出 `checks`（`actor-state → us-preconditions → them-preconditions → see-them → see-us → all-out-of-range → in-attack-range → min-charges → min-range → max-range → attack-mode-type → hex-type → chance`）、`chanceRoll`、`rngDraws`、`wouldDraw`。未知优先级保持原预检顺序：`opponent-range-unresolved → sight-unresolved → attack-mode-unresolved → attack-range-unresolved → charges-unresolved`；先决失败不抽 FLAT，抽签失败条件保持 `roll > fChance`（`==` 成功）。
- **GetCreatureOptions 范围**：新增 `battleOptionRanges(battle, actorId)`，按敌对 pair 计算 `shortestRange/longestRange/longestAttackRange`（排除睡眠与条件 18），并记录 `unknownAttackRange`（对手攻击模式未解析）；`allOutOfRange` 使用同一结果。
- **只读审计与事务**：`checkBattleMoveAvailability(battle, pair, move, { roll? })` 使用显式假设 FLAT 抽签（不消耗真实随机数）；`previewBattleMoves` 对 `fChance<1` 保持 `unknown/chance-not-committed` 且 `rngDraws=0`。新增 `runCombatTransactionMoveAudit`（`battle-move-audit`）记录只读事务，校验核心指纹/战场不变；调试 API `debugBattleOptionRanges`、`debugBattleMoveCheck`、`debugCombatTransactionMoveAudit`。
- **测试**：`test/combat-move-availability.test.mjs` 覆盖玩家 60.1 步枪模式 90.41 可用（全 13 项 pass、wouldDraw=1、预览 rngDraws=0）、90.33 类型不符在 attack-mode-type 失败且零抽签、90.10 对手范围未知、90.43 `fChance=0.75` 的预览未知/0.5 成功/0.75 边界成功/0.7500001 失败、AI 90.33 `attack-mode-unresolved`、`debugBattleOptions` 两次结果一致无随机消耗、GetCreatureOptions 范围，以及只读事务成功/拒绝/非法 roll 均不改世界。

## 新阶段六：命中/未命中判定事务

- **纯判定器（`src/combat-check.ts`）**：按 `BattleMove.Succeeds` 与 `CombatPair.CheckAttack/CheckTrip` 实现成功抽签序列，覆盖 `CHANCE_ALWAYS`、`CHANCE_MORALE`、`CHANCE_FLAT`（`roll <= fChance`）、`TRIP_NORMAL/CUSTOM`（严格 `<`，条件 52/370）、近战/远程 `CheckAttack`（睡眠警觉 `roll > m_fSleepAwareness` 自动命中、`UsSpotted=false` 自动命中、普通分支 `1-defense + light*0.25` / 远程距离比/降水/掩体/`0.05` 下限/乘数，`roll <= chance` 命中）。撤退判定 `CHANCE_RETREAT` 返回不支持并留给后续阶段。所有抽签使用调用方 RNG，校验 `[0,1)`。
- **事务（`WorldSession.runCombatTransactionAttackCheck`，`battle-check`）**：仅玩家已知模式/装备/弹药校验通过且 `checkBattleMoveAvailability` 可用时执行；`apply` 写入命中/未命中结果、`fSleepDebt += m_fFatigue * m_fFatigueModifier`、BattleActor `moveLastId/targetLastId` 与 `battleLastCheck`（含分支、chance、rolls、公式输入、疲劳前后值、pair/effective range），不应用伤口、条件、弹药放电、武器耐久、死亡或掉落。预检拒绝、apply 异常、validate 失败均恢复完整世界快照与 RNG 游标；AI 行动、撤退、`fChance<1` 未抽签行动原子拒绝。调试 API `debugCombatTransactionAttackCheck(actor, moveId, rolls, fault?)`。
- **测试**：`test/combat-hit-transaction.test.mjs` 验证玩家 90.41 普通命中/未命中/`roll==chance` 边界、仅睡眠债与 `moveLast/targetLast/battleLastCheck` 提交（弹药/耐久/伤口/条件/目标均未变）、apply/validate 故障回滚、AI/撤退/未抽签行动拒绝，以及睡眠警觉自动命中、未超过警觉后 `unspotted` 自动命中、清醒 `unspotted` 零抽签自动命中分支。

## 新阶段七：AI 战斗伤口事务

- **AI 伤口适配器（`src/ai-wounds.ts`）**：新增 `AIWoundContext`，以现有 `WoundSystem` 语义处理 AI 伤口，但宿主回调只读写 `MapCreature` 的 `conditions`、`vitals`、`sleepDebt/foodDebt/waterDebt` 与版本化 `wounds` 状态（`{version:1, slots:[...]}`），不触碰玩家 `WoundSystem`；`CauseWound` 的 `ForceAwake` 仅清除 `asleep` 并保留 `sleepDebt`；初始伤口未解析的 AI 保持阻断。
- **伤口参数透传（`src/wounds.ts`）**：`causeWound` 增加可选 `pen/param4/param5` 并透传给 `damageOnSlot`，保留现有调用默认值。
- **事务（`WorldSession.runCombatTransactionAIWound`，`kind:'battle-check'`）**：要求玩家与目标 AI 已建立同格战斗配对、玩家攻击模式校验通过且与战场记录一致、模式类型为近战/远程、目标 `initialWoundUnresolved=false`；事务内先按 `sampleWoundLevel` 抽两次 MID 等级，再通过 `AIWoundContext.causeWound` 结算部位/伤口/流血/疼痛/条件并同步 `BattleActor`；校验玩家伤口快照与目标版本化状态，记录 `rngDraws/rngCommitted/rngCursor`，拒绝零抽签，apply/validate 故障恢复完整世界快照与 RNG 游标。调试 API `debugCombatTransactionAIWound(creatureId, rolls, options?)`，`debugCreaturePatch` 支持 `initialWoundUnresolved`。
- **测试**：`test/combat-ai-wound.test.mjs` 验证 90.41 模式对真实同格 AI 的伤口事务提交、17 槽版本化状态、`BattleActor` 同步、玩家伤口/生命体征/疲劳/背包不变、睡眠目标 `ForceAwake` 保留睡眠债、`apply-throw`/`validate-fail` 回滚、初始伤口未解析与非法模式拒绝。本阶段仍不结算 AI 死亡、掉落、玩家受伤、武器耐久或弹药消耗，AI 真实攻击仍阻断。

## 新阶段八：玩家单次攻击最小闭环

- **事务（`WorldSession.runCombatTransactionPlayerAttack`，`kind:'battle-attack'`）**：仅允许玩家对真实同格、单一、初始伤口已解析且装备映射为空宝物表的 AI（模板 1 → 表 3 空白）执行标准攻击 `90.33/90.41`；要求当前攻击模式与战场记录一致、`validatePlayerAttackMode` 通过、行动可用、武器无部件且攻击后耐久仍大于 0、充能配置为无损耗 per-use 且物品内容足够。AI 行动、其他战斗行动、`bTransfer=1` 转移弹体、目标模板有未实例化装备/护甲、目标已有护甲减伤、致命状态/死亡或非法伤口状态均在零抽签预检中原子拒绝。
- **原版执行顺序（`BattleMove.Execute`/`CombatPair.Attack`/`CombatPair.Discharge`）**：攻击行动先对目标执行 `ForceAwake`（消耗 1 次 `Math.random`，保留并恢复睡眠债，清除 `asleep` 与条件 18、恢复模板移动力）；记录 `moveLast/targetLast`；按 `evaluateBattleMoveSuccess` 结算命中/未命中；选择成功/失败条件数组。阶段八只执行配对机制条件：`140 Attack`（按近战/远程设置 `UsSpotted`，远程额外抽 1 次 `<0.1`；两次 MID 伤害等级；睡眠/未发现倍率；`AIWoundContext.causeWound`；`AttackMode.ApplyConditions` 记录为延后；结尾触发 `Discharge`）、`156 Discharge`（`UseDegrade` → 移除武器内充能物品 → 未满足条件 50/87 时再次 `UseDegrade`）、`423 ScatterMissile`（`bTransfer=0` 时无转移弹体，空操作）；`491 ChangeFactionRep` 与其他 `vUs/vThem/vPair` 非致命条件效果明确延后到阶段十五，不消耗抽签。疲劳 `fSleepDebt += fFatigue * fFatigueModifier` 与原版一致。
- **抽签与状态**：所有抽签（ForceAwake、命中、Attack 的 `UsSpotted`、MID 伤口等级、部位/伤口/感染、ForceAwake 苏醒）统一通过事务 RNG；`battleLastCheck` 保存命中判定，新增 `battleLastExchange`（完整抽签序列、ForceAwake、Attack 倍率/伤口、Discharge 耐久与移除弹药、配对条件执行/延后、疲劳、Execute 末尾 `!UsSpotted` 再检查与目标最终状态），并纳入完整世界快照回滚；`BattleActor` 条件/睡眠/移动力与玩家充能数同步，玩家伤口/条件/生命体征不变。武器耐久、弹药移除、目标版本化伤口/条件/生命体征与疲劳在同一事务提交；apply/validate 故障恢复完整快照与 RNG 游标；致命伤口检测会回滚而不是结算死亡。
- **测试**：`test/combat-player-attack.test.mjs` 覆盖 90.41 命中（ForceAwake 抽签、Attack 抽签、x1 伤口、两次耐久 1→0.98、消耗 10.0、条件 211/491 延后、疲劳、battleLastExchange/actor/弹药/目标伤口同步、玩家伤口/条件/生命体征不变）、未命中（不产生伤口、`156` 放电与 `423` 空操作、耐久 0.98→0.96、消耗第二发弹药）、apply/validate 故障完整回滚、AI/非标准行动/模板 2 初始装备/致命状态零抽签拒绝，以及睡眠目标 `ForceAwake` 唤醒（保留睡眠债、移除条件 18、恢复移动力）后未发现倍率 x2 与 `unspotted` 自动命中。仍不推进战斗时间/回合、不结算 AI 行动、撤退/接近、非致命条件、死亡、掉落或战利品。

## 新阶段九：战斗回合 EndDMTurn 子集

- **事务（`WorldSession.runCombatTransactionEndDMTurn`，`kind:'battle-turn'`）**：模拟 `GUIInventory.ConfirmResponse` 对战斗遭遇调用的 `PlayState.EndDMTurn(HOURS_PER_COMBAT_TURN,true,true)` 安全子集，固定步长 `0.01h`。要求已有同格战场、玩家存活且未睡眠、单一真实 AI 目标未睡眠、初始伤口已解析、空宝物表模板（模板 1）、版本化伤口且无护甲、无致命状态/异常生命值，AI 定时条件必须有起始时间、不可叠加且无未结算效果移除，所有后续条件已定义；否则零抽签原子拒绝。
- **执行内容**：推进日期 `0.01h` 并调用 `updateDate`（天气/时段/可见性）；玩家 `Creature.EndTurn(0.01, weather)` 子集通过 `playerEndTurn(..., {inBattle:true})` 执行（条件计时、移除/重加流血 106、玩家伤口 EndTurn、装备/时间耐久、食水消耗、睡眠债 +0.01、天气暴露、血/免疫恢复、状态更新；战斗内跳过预备与移动力回填，睡眠时按原版补 147）；`Battle.AdvanceTurns` 对 AI 执行战斗 EndTurn 子集（AI 定时条件到期与 `vIDNext/vChanceNext` 抽签、移除/重加 106、`AIWoundContext` 伤口 EndTurn/流血/感染/愈合、食水消耗、睡眠债 +0.01、血/免疫恢复、战斗内跳过移动力回填、检测重置、lastFailTimer 递减）；同步双方 `BattleActor` 条件/睡眠/移动力/统计字段，`battle.roundsResolved += 1`；可见格地面/营地物品 `TimeDegrade`（使用事务 RNG）、气味衰减、跨日条件 807、`turns += 1`。
- **时钟修正**：`GameState.gameNowMs` 保留小数小时（此前 `Date.UTC` 截断导致 0.01h 计时不动），使玩家与 AI 的 0.01h 条件/伤口计时按原版推进；`onEndDMTurnTimeDegrade` 接受事务 RNG；战斗快照新增 AI `conditionStartMs`、可见格与相机、地块气味，回滚同时截断事务中产生的消息。
- **仍未结算**：`EncounterCheck`/`NextEncounter`、AI 天气暴露、AI 装备耐久（空装备模板已拒绝非空模板）、`CheckPlayerDeath`/AI 死亡与掉落、`RestockShops` 实际补货、战斗外正常回合仍保持原阻断边界；玩家/AI 致命状态会回滚整个回合。`BattleMove.Execute` 之后仍由调用方决定是否推进；阶段九提供独立事务 API `debugCombatTransactionEndDMTurn(rolls, options?)`。
- **测试**：`test/combat-end-dm-turn.test.mjs` 覆盖命中后执行两次 0.01h 战斗回合：日期/回合数/`roundsResolved`、玩家与 AI 睡眠债/食水、战斗内不补移动力与预备、AI 伤口愈合与流血/条件 106、条件 145 在 0.02h 后到期移除、可见地面 97.1 时间磨损、Actor 同步，以及 apply/validate 故障完整回滚（含消息/气味/地面物品/RNG）、无战场/睡眠 AI/致命目标零抽签拒绝。

## 新阶段十：AI 基础模式攻击事务

- **事务（`WorldSession.runCombatTransactionAIAttack`，`kind:'battle-ai-attack'`）**：仅允许已建立同格战场中的单一真实 AI 对玩家执行与其**已解析基础攻击模式**匹配的标准攻击（模板 1 空宝物表 → 基础模式 7 爪子 → `90.33`）；要求 AI 未睡眠、初始伤口已解析、版本化伤口无护甲、空装备模板、基础模式唯一且 `resolution='known'`、无装备模式、`bTransfer=0`、无充能配置、行动条件全为 `Succeeds` 类型 0、配对机制条件已知；玩家存活、未睡眠、无致命状态/异常生命值，配对视野已解析。行动不可用（含默认距离超出近战射程）、装备/充能/模式未知、错误行动、睡眠或致命目标均零抽签拒绝。`debugBattleSetRange` 仅作为测试/调试设置配对距离，不改变生产预检规则。
- **执行内容**：按 `BattleMove.Execute`/`CombatPair.Attack` 顺序：同步双方 `BattleActor` 并在提交时解析 AI 基础模式字段（`modeId/modeType/modeRange`）；攻击行动对玩家执行 `ForceAwake`（消耗 1 次抽签、保留恢复睡眠债、清除 18 与恢复移动力）；解析 `CombatPair.UsSpotted`（玩家是否看见 AI，必要时按 `CanSeeCreature` 重算并写双向 pair）；`evaluateBattleMoveSuccess` 计算命中/未命中；命中时 `Attack` 执行远程 `UsSpotted` 抽签（近战必为 true）、两次 MID 伤口等级、睡眠/未发现倍率、玩家 `WoundSystem.causeWound`（含现有护甲减伤/装备耐久钩子与玩家伤口条件）、记录 AI `attackerConditions` 延后；`Discharge` 对无物品基础模式为空操作；配对 `491` 与非致命条件延后；AI 疲劳 `fSleepDebt += fFatigue * fFatigueModifier`（90.33 为 3）；执行末尾 `!UsSpotted` 抽签/惊醒检查；同步玩家 `BattleActor`。`battleLastAIAttack` 记录完整抽签、ForceAwake、Attack/伤口、配对条件、疲劳、目标最终状态，并纳入快照回滚；玩家死亡/致命状态会回滚而非结算死亡。玩家已有护甲值由现有 `WoundSystem` 减伤/装备耐久钩子处理，不再整支拒绝；AI 护甲仍阻断。
- **测试**：`test/combat-ai-attack.test.mjs` 覆盖 AI 模式 7 近战 90.33 命中（ForceAwake 抽签、MID 伤口、玩家伤口/条件/生命体征变化、AI 条件/伤口不变、AI 疲劳 +3、Actor 模式与状态同步、`battleLastAIAttack`）、miss（玩家高防御时 `156` 空放电/`491` 延后、不产生玩家伤口、AI 疲劳仍 +3）、apply/validate 故障完整快照/消息/RNG 回滚、错误行动/AI 睡眠/超距/模板 2 初始装备零抽签拒绝。AI 选招 `GetBattleMove2`（士气/目标/优先级）、AI 远程装备/充能、玩家睡眠目标与 AI 死亡掉落仍未结算。


## 新阶段十一：行动顺序与交换审计

- **只读顺序审计（`WorldSession.runCombatTransactionOrderAudit`，`kind:'battle-order'`）**：要求已有战场、玩家与 AI 双向配对存在、双方行动均在 `battlemoves.xml` 定义且 `fOrder` 有限。按原版 `Battle.HandleCombatResponse` 的 `_loc8_.sortOn("m_fOrder")` 升序报告先手（数值小者先行动）；输入玩家/AI 两个假设行动，输出 `playerOrder/aiOrder`、`sorted`、`tie/tieActors`、`nextActor`、`originalCombatantOrder`。审计为只读事务：`status='read-only'`、`applied=false`、零抽签、核心状态与战场不变；未定义行动或无战场零抽签拒绝。
- **真实交换阻断**：标准攻击 `90.33/90.41` 的 `fOrder` 同为 `0.75`，原版 `sortOn` 对相同字段值的相对次序未作保证，因此平手时 `tie=true`、`nextActor=null`、阻断原因 `order-tie-unresolved`；玩家 `m_fLeader` 未保存、`battle.orderVerified=false`，记录 `leader-unverified`；AI 真实选招 `AICreature.GetBattleMove2`（士气/目标/优先级加权）仍未解析，审计中的 AI 行动是显式假设，记录 `ai-move-selection-unresolved`。因此 `exchangeAllowed=false`，不伪造双人行动交换、不写 `BattleActor.moveId/targetId`、不推进回合或消耗随机数。
- **调试 API**：`debugCombatTransactionOrderAudit(playerMoveId, aiMoveId)`，事务日志记录完整审计详情与 `battleUnchanged/stateUnchanged`。
- **测试**：`test/combat-order-audit.test.mjs` 覆盖 `90.33/90.41` 平手与三项阻断、`90.52`（0.15）对 `90.41`（0.75）玩家先手、`90.33` 对 `90.52` AI 先手、未定义行动拒绝、无战场拒绝、零随机消耗及世界/战场完全不变。真实顺序交换仍等待 leader/AI 选招解析与后续阶段。


## 新阶段十二：接近/后退/撤退移动与 ChangeRange 配对机制

- **事务（`WorldSession.runCombatTransactionMovement`，`kind:'battle-movement'`）**：按 `BattleMove.Execute` 的移动子集结算单一对手战斗中的移动行动；行动必须只属于 `bApproach/bFallBack/bRetreat` 分组、主判定为 `CHANCE_ALWAYS(0)` 或 `CHANCE_RETREAT(7)`、所有配对条件仅引用 `ChangeRange` 条件 `138/139/209`（类型 `0/6/7`），且至少含一个距离条件；自身/对方条件仅接受 `CHANCE_ALWAYS(0)` 并记录为延后。当前通过该严格子集的移动为 `90.107`（接近，配对 `[138]`）、`90.108`（后退，配对 `[209]`）、`90.88`（后退，配对 `[209,209,139 CheckRetreat]`）；`90.107/90.108` 的 XML 前置条件 143、`90.88` 的 390 由现有条件状态提供（测试显式设置），行动不可用时按 `checkBattleMoveAvailability` 轨迹零抽签拒绝。含 `159 Trip`、`491/497` 声望或混合 `position/passive` 分组的其他移动仍拒绝。
- **原版机制**：按 `BattleMove.Execute` 先结算主 `Succeeds`，再依次执行所选成功/失败条件数组中的配对条件；`138` 对当前 pair 执行 `ChangeRange -1`（范围下限 0），`139` 执行 `ChangeRange +1`，`209` 执行 `ChangeRangeAll +1`（对行动者所有配对逐次 +1，并同步反向 pair）；`range <= 0` 且双方阵营不同时移除双方条件 137；条件 `7` 调用 `CombatPair.CheckRetreat` 公式（`range/min/max`、双方移动力、对手当前行动是否 `approach/offense/position`、对手是否看见行动者、双方条件 143/144/145/146/477，严格 `<` 抽签），`6` 为 `roll <= chance` 的 FLAT 抽签；`CheckRetreat` 的对手当前行动可由 `options.opponentMoveId` 作为显式假设传入（默认读取 BattleActor.moveId；未设置时按原版 `m_objMove == null` 分支处理并记录 `opponentMoveAssumed/opponentEngages`）。疲劳 `fSleepDebt += fFatigue * fFatigueModifier` 写入玩家或 AI，`moveLastId/targetLastId` 与双方 `BattleActor` 条件/睡眠同步，新增 `battleLastMovement` 纳入完整快照回滚与调试状态输出。
- **仍未结算**：自身/对方/失败条件（如 98/340/339/147/155/737/739、`-137` 等）只记录到 `usConditionsDeferred/themConditionsDeferred/...`，不应用条件效果，留待阶段十五；`159 Trip`/`KnockDown`（143+147）、`491/497` 声望、`142 ExitBattle`、`496` 等配对条件拒绝；移动不结算 AI 选招、时间推进、死亡/掉落、战后退出或真实双人顺序交换。事务故障 `apply-throw`/`validate-fail` 恢复完整快照、消息与 RNG 游标。
- **调试 API 与测试**：`debugCombatTransactionMovement(actor, moveId, rolls, options?)`；`test/combat-movement.test.mjs` 覆盖 `90.107` 范围 2→1、`90.108` 范围 1→2、`90.88` 两次 `209` 与 `139 CheckRetreat` 抽签失败（范围 2→4）、`90.107` 到范围 0 移除双方条件 137、AI `90.108` 疲劳与范围同步、apply/validate 故障回滚（含 1 次抽签与 RNG 游标恢复）、非移动行动/`159` 条件/混合分组/未知行动/无战场拒绝及世界状态不变。


## 新阶段十三：非致死停战/交谈战斗



































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































退出

- **事务（`WorldSession.runCombatTransactionBattleExit`，`kind:'battle-exit'`）**：按 `Battle.HandleCombatResponse` 的“所有活跃战斗者均获得条件 500 后执行 `ExitBattle=0`”非致死退出路径，严格支持被动交谈/停战行动 `90.104`（要求停战）与 `90.7`（同意交谈）；要求已有单一对手战场、双向配对视野已解析、双方存活且未睡眠/无致命状态/异常生命值、主判定为 `CHANCE_ALWAYS(0)`、失败条件数组为空；自身条件仅允许 `-137/155/499/500`、对方仅允许 `499/500`、配对仅允许 `496`（记录为延后）。`90.104/90.7` 的 XML 前置条件（如玩家/AI 151、AI 498 或 506）由现有条件状态提供，行动不可用时按 `checkBattleMoveAvailability` 轨迹零抽签拒绝；其他交谈/撤退行动、失败条件或未解析条件原子拒绝。
- **条件与退出清理**：按 `BattleMove.Execute` 顺序应用自身/对方条件：`-137` 移除条件 137，`155 JustMoved` 按 `Creature.JustMoved` setter 添加条件 98（不持久存 155），`499/500` 添加并记录计时；AI 使用 `MapCreature.conditions/conditionStartMs`，玩家使用真实 `conditionStore` 与 `conditionStartMs`（战斗快照新增玩家条件起始时间，保证回滚完整）。双方均含条件 500 后，按 `Battle.HandleCombatResponse` 对每个战斗者执行 `ExitBattle=0` 清理：清除 `moveId/targetId/moveLastId/targetLastId`、添加条件 376、移除所有 `bRemovePostCombat=1` 条件（137/141/143/144/145/146/147/148/403/404/498/737/738/739/740/741/847/848），AI 额外移除 506；`TeleportRange(0)` 为无操作，不伪造地图传送。随后清空 `Battle.combatants/pairs`、`battle=null`、清除战斗 `blocked` 与 `battleEntry`；`battleLastExit` 记录完整条件效果、配对延后、退出动作与前后状态并纳入完整快照回滚与调试状态输出。
- **重入保护与未结算**：创建战斗事务预检新增 `DM.EncounterCheck` 风格的条件 500 检查，玩家或同格 AI 处于条件 500 时零抽签拒绝重新创建战场。配对条件 `496 ChangeFactionRep` 明确延后到阶段十五；`90.23/90.103`（未使双方均获 500）、`90.110/90.111/90.127` 等含 `142 ExitBattle` 的撤退传送、`506` 谈判后续分支、死亡/掉落/尸体/战利品均不结算；非致死退出不修改玩家背包、玩家伤口、AI 位置/伤口/生命体征，也不推进时间或回合。
- **调试 API 与测试**：`debugCombatTransactionBattleExit(actor, moveId, rolls, options?)`；`test/combat-battle-exit.test.mjs` 覆盖 `90.104` 双方条件 500、`-137`/`155→98`、条件 376、双方战后条件移除（AI 含 498/506）、关闭战场与清除阻断、条件 500 重入拒绝、`90.7` 的 499/500 与 AI 506 移除、apply/validate 故障完整回滚、非退出行动/未满足前置/无战场零抽签拒绝及世界状态不变。


## 新阶段十四：战斗死亡预审计（仅只读）

- **只读死亡审计（`WorldSession.runCombatTransactionDeathAudit`，`kind:'battle-death-audit'`）**：要求已有玩家与单一真实 AI 的战场配对；分别审计玩家与 AI 的活跃条件、`bFatal` 条件列表/名称、生命值（`blood` 是否非正）、伤口槽计数、`alive` 标志（玩家 `host.alive`，AI 无持久 alive 标志记为 `null`）、是否满足死亡触发（`alive-flag-false`、`fatal-condition:<id>`、`blood-nonpositive`）及各自未实现的原版结算步骤。审计为只读事务：`status='read-only'`、`applied=false`、零抽签、核心状态与战场完全不变；无战场零抽签拒绝。
- **明确不结算死亡**：审计始终输出 `settlementBlocked=true`、`deathSettlementEnabled=false`、`readOnly=true`，阻断列表包含 `death-settlement-disabled`、`player-killcreature-endgame-unresolved`、`ai-killcreature-corpse-loot-unresolved`、`corpse-treasure-drop-unresolved`、`post-death-condition-cleanup-unresolved`、`battle-remove-queue-close-unresolved`；并记录现有事务守卫（玩家/AI 致命条件与生命值非正均拒绝）。本阶段不修改 `KillCreature`、不删除 AI/不生成尸体宝物、不执行 `DropItem/LootHex/DepositLoot`、不删除存档或切换 GameOver/EndState，也不清除 `blocked`。
- **原版依据**：`Player.KillCreature`/`Creature.KillCreature`（`m_bAlive=false`、`RemoveCreature`、地面/营地物品转移）、`AICreature.KillCreature`（`GetTreasure(m_nCorpseID).GenerateTreasure`、`DropItem`、`LootHex`）、`PlayState.UpdatePlayer/CheckPlayerDeath/EndGame/GameOverState/LogPlayerStats`、`Creature.Alive` setter 与 `PlayerCondition.bFatal` 的 `Alive=false` 路径。这些步骤仍全部未实现，审计仅用于提前暴露触发条件与风险。
- **调试 API 与测试**：`debugCombatTransactionDeathAudit()`；`test/combat-death-audit.test.mjs` 覆盖健康双方只读审计与全部阻断/未实现步骤、玩家致命条件 9（`alive-flag-false` 与 `fatal-condition:9`）、AI 致命条件 9、玩家/AI 生命值归零触发、审计前后完整世界快照不变（不死亡、不掉落、不关战场）及无战场拒绝。


## 新阶段十五：非致死条件效果与阵营声望

- **条件结算机制**：按 `BattleMove.Execute` 的 `Succeeds`/`AddCondition`/`RemoveCondition` 与 `AttackMode.ApplyConditions` 顺序，新增统一非致死条件应用器：`CHANCE_ALWAYS(0)` 无条件应用、`CHANCE_FLAT(6)` 抽一次并比较 `roll <= param`、其他判定类型原子拒绝；`155 JustMoved` 按 `Creature.JustMoved` setter 转为条件 98，正数添加、负数移除，玩家走真实 `conditionStore` 与计时，AI 走 `MapCreature.conditions/conditionStartMs`。`Threat` 字段按 `Creature.Threat` setter 以 `delta * CurrentAttackMode.m_fMorale` 调整士气；`ChangeFactionRep` 条件解析为配对机制 `faction-rep`。
- **配对声望与 504**：`491 ChangeFactionRep=-5` 在玩家攻击 `90.41`、AI 攻击 `90.33` 的命中/未命中配对中逐条应用；`496 ChangeFactionRep=1` 在非致死退出 `90.104/90.7` 中应用。目标为 AI 时更新目标及同格同阵营 AI 的 `factionRep`；目标为玩家时更新 `playerFactionRep` 及同格同阵营 AI，且当玩家能看到攻击者（`pair.usSpotted`）时为该 AI 添加条件 504（后续重复 491 不重复添加）。玩家 `playerFactionRep` 已纳入战斗快照、恢复、世界状态序列化与 `battleLastExit`/`battleLastAttack` 记录。
- **玩家/AI 攻击事务**：`90.41` 命中时按 `AttackMode.ApplyConditions` 以 `roll < chance` 应用 `attackerConditions`（模式 2 的 `211x1.0`，未命中不应用）；`90.33` 成功应用自身 `155→98`、`737`，失败应用 `147`（类型 0）、`155→98`、`737`。`usConditionsApplied`/`themConditionsApplied`/`attackerConditionsApplied` 记录完整判定与结果，旧延后数组保持为空；校验器改为校验玩家/AI `BattleActor` 条件同步，而不再要求条件不变；死亡、掉落与致命状态守卫保持不变。
- **移动与退出事务**：`90.107/90.108/90.88` 移动在配对前先应用自身/对方条件（如 `90.88` 的 `-137/147/155→98/339/737`）并同步 Actor，再按严格子集结算 `138/139/209` 配对距离；移动配对条件 159/497 仍保持未启用。`90.104/90.7` 退出应用配对 496 声望（`pairConditionsApplied` 记录详情、`pairConditionsDeferred` 为空），继续执行双方条件 500、`ExitBattle=0` 清理、条件 376、战后条件移除与条件 500 重入阻断；无死亡、掉落或传送。
- **原版依据**：`BattleMove.Succeeds/Execute`、`AttackMode.ApplyConditions`、`CombatPair.ChangeFactionRep`、`Creature.ChangeFactionRep/Threat/JustMoved`、`Creature.AddCondition/RemoveCondition`、`PlayerCondition` 的 `bChangeFactionRep` 与条件 211/491/496/504 数据。
- **调试 API 与测试**：沿用 `debugCombatTransactionPlayerAttack`/`debugCombatTransactionAIAttack`/`debugCombatTransactionMovement`/`debugCombatTransactionBattleExit`；更新 `test/combat-player-attack.test.mjs`、`test/combat-ai-attack.test.mjs`、`test/combat-movement.test.mjs`、`test/combat-battle-exit.test.mjs` 以断言实际条件/声望效果，并新增 `test/combat-condition-effects.test.mjs` 覆盖 211 与 Threat 士气（模式 2 士气 0.4）、491 目标/玩家声望与 504、攻击/移动/退出故障完整回滚、`155→98`、`-137` 移除与 AI 条件不变。


## 新阶段十六：战斗调试面板与事务摘要

- **世界状态摘要**：世界快照新增 `battleLastOrderAudit`、`battleLastDeathAudit`（并纳入战斗快照捕获/恢复），只读顺序/死亡审计成功后保留最近结果，失败或拒绝不覆盖上次结果。世界状态输出新增 `battleDebug`，包含事务总数、最近事务（`sequence/kind/action/status/applied/reason/rngDraws/rngCommitted/rngCursor/stateUnchanged`）、最近 8 条事务摘要、最近移动/退出/顺序审计/死亡审计摘要，以及按来源（`player-attack`/`ai-attack`/`movement`/`battle-exit`）归类的条件应用记录（自身/对方/攻击者/配对）。
- **战斗面板（`WorldScreen.syncBattlePanel`）**：面板扩大为 700×420、字号 18，保留原战斗入口只读说明，并追加最近事务状态、最近玩家攻击/AI 攻击的命中与自身/对方/攻击者/配对条件 ID、最近移动的距离变化与条件应用、最近退出的退出原因与条件应用及战场关闭状态、最近顺序审计的先手/交换许可/阻断、最近死亡审计的触发/结算阻断摘要；非致死退出清空战场与入口后，面板保持打开以显示最近退出记录，按 E 或地图按钮关闭。
- **测试**：新增 `test/combat-debug-panel.test.mjs`，覆盖战斗创建后打开面板、顺序审计与死亡审计摘要、玩家攻击 90.41 的 211/491 条件应用、移动 90.107 的 98/340 与 138、AI 攻击 90.33 的 155/737 与 491/504、非致死退出 90.104 后面板保持打开并显示 137/155/500/496 与战场关闭状态。


## 新阶段十七：确定性多回合与回滚不变量压力测试

- **确定性多回合重放（`test/combat-stress.test.mjs`）**：两个独立页面以相同种子生成初始世界（避免地图/地面容器/物品 uid 的初始随机差异），在相同战斗条件下执行同一脚本：接近 `90.107`（距离 2→1）、玩家 `90.41` 命中、第二发弹药创建并装入后玩家 `90.41` 未命中（使用命中判定 chance+0.01）、两次 `EndDMTurn` 使条件 145 到期、AI `90.33` 命中、两次 `EndDMTurn`、最后一次 `EndDMTurn`（共 5 个战斗回合），随后执行顺序审计与死亡审计。每次状态提交事务前都先执行 `apply-throw` 与 `validate-fail` 故障注入，验证 `rolled-back`、`applied=false`、`stateUnchanged=true`、`rngCommitted=0`、`rngCursor=0` 且完整世界快照（含消息/条件/伤口/背包/战场/最近记录）逐字节恢复；18 次故障注入全部通过，所有真实提交状态/抽签数/游标一致，两页最终世界状态（含 `battleDebug`、最后检查/交换/AI 攻击/移动/审计记录、事务日志摘要）完全一致。
- **不变量压力（`test/combat-stress.test.mjs`）**：同一页面重复 6 轮共 48 次操作：18 次零抽签拒绝（未支持攻击 `90.43`、未支持移动 `90.22`、不可用退出 `90.104`）、18 次带抽签或校验故障回滚（玩家攻击、AI 攻击、EndDMTurn）、12 次只读顺序/死亡审计；每次操作后验证核心世界快照不变、RNG 提交/游标为 0、只读审计不改核心状态、事务日志累计 49 条（含创建战斗）且不超上限、战场配对双向距离有限非负、玩家与 AI `BattleActor` 条件/睡眠同步、玩家与 AI 均存活且生命值非正状态未出现。
- **确定性修复（`WorldSession.updateDate`）**：压力测试发现战斗回合 `EndDMTurn` 调用 `updateDate()` 时天气重算默认使用全局 `Math.random()`，未纳入事务 RNG/抽签记录，导致相同脚本在不同页面可能得到不同天气与派生温度阈值。现将 `updateDate(rng = Math.random)` 的 RNG 透传给 `WeatherSim.updateWeather`，战斗回合显式传入事务 `draw`，使天气抽签计入 `summary.rolls`/`rngDraws`/`rngCommitted` 并随完整快照与 RNG 游标一起回滚；普通世界回合与测试探针保持默认 `Math.random` 行为不变。
- **测试范围**：`test/combat-stress.test.mjs` 已纳入完整 `npm test`；压力测试覆盖多回合重放、每步故障回滚、拒绝/只读/回滚不变量以及天气事务确定性。


## 新阶段十九：AI 装备实例化的最小事务

- **模板与顺序**：按 `AICreature.Initialize`（`src/AICreature.as:74-213`）、`TakeItem`（415-466）、`EquipBestWeapon`（253-413）与 `ItemInstance`/`TreasureGroup.GenerateTreasure` 核对后，阶段十九在模板 1（空 treasure 表 3）之外选择真实非空模板 **2 掠夺者**（`nTreasureID=70`，基础条件含 `151=1`、`535=1`）。事务严格按 `GenerateTreasure(HasCondition(535))`（`param1=HasCondition(535)`、`param2=false`、`param3=false`）→ 逐个顶层生成物 `TakeItem`（先按 `vEquipSlots` 顺序尝试装备槽、占用时按 `GetTotalValue()` 严格更高值替换并递归安置被替换物品；再按 `vInvCategories` 顺序尝试 `AddItemToSlot`，槽内无匹配时落入槽中容器 `AddItemToCapBox`）→ `EquipBestWeapon`（条件 151 未满足立即返回；当前模式未装填退回基础模式；按 `GetItems` 槽位与内容物遍历顺序检查物品 `aAttackModes`，远程 `pairRange==0` 跳过，仅严格更高伤害才替换；未装填时按首个 charge profile 的 itemId 从 `GetItems(true,true,true,false,group,sub)` 取弹药搬入武器容器，失败时退回原槽位；选中后按首个匹配攻击模式槽位移动装备、锁定目标槽位并重新安置被腾出物品，最后 `ChangeAttackMode`）。
- **AI 私有库存与隔离**：新增 `src/ai-equipment.ts`，为每个 AI 创建独立 `InventorySystem`（`uidStart = 1e9 + creatureId*1e6` 私有 UID 区间；AI 槽位允许深度 `2..23` 与 AddWound 顺序的伤口槽 `100..116`；`11=[3,1,1,1]`、`17=[1,1,1]`、`23=[3]`、20/21 hold slot），静默宿主仅记录条件事件/消息，不触碰玩家条件、玩家背包、日期或世界消息。`InventorySystem` 新增可选槽位/UID 构造参数、`isSlotDepthFree`、`socketItemNoSwap`、`unsocketItem` 与纯 JSON `capturePlainState`/`restorePlainState`；AI 装备状态以纯 JSON 存入 `MapCreature.equipment`，并纳入 `CreatureWorld.captureState/restoreState` 与战斗核心指纹，支持完整快照回滚。
- **真实实例化内容**：模板 2 固定随机序列测试验证真实 `ItemInstance`（含初始磨损随机耐久）、容器关系（`parentUid`/contents/contents 反向引用）、装备槽（含槽位深度、移动与替换）、嵌套容器（裤子/背包/步枪容器）、充能物品归属（`60.4` 内 `10.1` 弹药、`94.0` 医疗工具内 `94.1` 充能物、`30.1` 手枪从裤子容器转移 `10.10` 弹药）、`EquipBestWeapon` 顺序/严格更高伤害/并列先到先得/远程 0 距离跳过/条件 151 早退、以及 AI 与玩家库存 UID 完全不相交。
- **阻断与回滚**：事务 `WorldSession.runCombatTransactionAIEquipment`（`kind:'battle-equipment'`）预检支持模板白名单 1/2、treasure 表存在且非 fallback、映射全部 known、无缺失 item/attack mode/charge profile/charge item、基础模式非转移弹体；生成后再次校验所有生成物品无缺失配置、无 `bTransfer` 转移弹体、无未放置物品、`TakeItem` 无孤立/无法安置物品与库存不变量（唯一 UID、容器/组件对称、无环、无孤儿、无 unplaced）。缺失配置在预检零抽签 `refused`；转移弹体、生成/安置失败或 `apply-throw`/`validate-fail` 故障在事务内抛出并恢复完整世界快照与 RNG 游标（`rolled-back`、`rngCommitted=0`、`rngCursor=0`）。已实例化 AI 或已创建战斗时拒绝重复/中途生成。
- **明确未结算**：`equipment.unresolved` 固定标记 `conditionEffects/possessConditionEffects/stacking/armor/tileValueRecalculation/battleSettlement=true`；装备槽的 `aEquipConditions` 仅记录 `conditionEvents` 不应用，`aPossessConditions`/复杂护甲/叠加/地图格价值重算与真实战斗结算继续延后。仅模板 1/2 通过本阶段；模板 3/4 等其他模板、未知/循环 treasure、缺失配置、转移弹体、复杂替换分支继续原子阻断。`AICreature.GetBattleMove2` 真实选招、行动交换、死亡/掉落与多生物战斗仍保持未实现。
- **调试 API 与测试**：新增 `debugCombatTransactionAIEquipment(creatureId, rolls, options?)`（支持 `pairRange`、`fault` 与 `overrides.removeTreasures/removeItem/removeMode/removeProfile/markTransferMode`）、`debugCreatureEquipmentState(id)`；新增 `test/combat-ai-equipment.test.mjs`（4 项）覆盖固定 LCG 随机序列的真实实例化/嵌套容器/充能归属/EquipBestWeapon 顺序、医疗工具与弹药转移归属、缺失配置与转移弹体阻断、apply/validate 故障完整回滚与重试、AI/玩家库存互不污染、条件 151 早退与 `pairRange=0` 远程跳过。完整测试总数更新为 **37 文件 / 175 项**。


## 新阶段二十：AICreature.GetBattleMove2 真实选招

- **单一 AI / 单一玩家严格子集**：对照 `AICreature.as:506-874` 与 `Battle.GetCreatureOptions`（`Battle.as:344-398`），新增 `src/ai-battle.ts` 实现 `GetCreatureOptions`/`GetBattleMovesAvail`/`BattleMove.IsAvailable` 排序与 `GetBattleMove2` 目标评分/士气分支/优先级加权随机选招。只支持单一 AI 对单一玩家、双向配对视野与对手攻击模式已知、阶段十九已实例化且已同步到 `BattleActor` 的近战模式（当前为模板 1 模式 7 爪子：`type=0`、无 charge profile、无转移弹体）。`createBattleAtCurrentHex` 与 `syncBattleActorFromCreature` 现会从已解析 `equipment.equippedAttackMode` 填充 AI 的 `modeId/modeType/modeRange/modeItemUid/equipped/modeMorale/modeChargeProfiles`，并同步 `moraleHidden`；未实例化装备的 AI 仍保持 mode 未解析以保留既有测试/阻断语义。
- **选招算法与抽签记录**：按 XML 顺序对每个静态可用动作抽一次 FLAT（`fChance` 失败的动作进入 `unavailable` 且不进入权重池；静态不可用动作不抽签）；对 `vAllMoves/vApproachMoves/vFallBackMoves/vOffenseMoves/vRetreatMoves/vPositionMoves/vPassiveMoves` 按 `fPriority` 升序排序；随后按 `GetBattleMove2` 精确顺序抽 `DM.Rand(RAND_MID)` 计算隐藏士气抖动、抽 `DM.Rand(RAND_FLAT)` 判定 `GetFactionRep > 0.5 - roll` 的跳过分支、必要时抽近战对峙 FLAT，最后按目标组（position/retreat/fallBack/approach/offense/passive/all）用 `DM.Rand(RAND_HIGH)` 与优先级总和倒序扣减选招。每次抽签记录在 `selection.draws`（`label/raw/value`），事务 `rngDraws/rngCommitted/rngCursor` 与记录长度一致。
- **士气与阵营关系**：使用 `conditionFieldTotal` 计算的 `m_fMorale`/`m_fMoraleHidden`、当前模式 `fMorale`、目标 `morale`/模式士气、AI 对玩家阵营的 `factionRep` 与配对距离，复现 `m_fMoraleSitu`/`m_fMoraleSituHidden`、目标评分 `morale/range`、跳过目标后 `opponents--` 与被动撤退分支；相同固定随机流下不同士气/阵营声望会改变选招组与动作，并记录 `flags/group/moraleSituHidden/targetScore/factionRepRoll`。
- **事务与状态提交**：新增 `WorldSession.runCombatTransactionAISelection`（`kind:'battle-ai-selection'`，支持 `fault:'apply-throw'|'validate-fail'` 与测试用 `overrides.movePriorities/removeMoves/disableAllMoves`）。成功仅提交 `battleLastAISelection`、AI `BattleActor.moveId/targetId/order`、`MapCreature.activity='?'` 与 forward 分支的 `lastFail/lastFailTimer=2`；不执行攻击、不推进时间/AP/回合、不应用伤口/条件/掉落。校验确认日期、玩家背包/伤口/条件、AI 条件/移动力/装备与非选招 Actor 字段均未改变。失败或故障恢复完整世界快照（含 `battleLastAISelection`）与 RNG 游标。
- **继续原子阻断**：多 AI/多角色目标选择、同阵营互通信息与 leader 比较、睡眠/条件 18 分支、条件 367/464/109 与目标 401 的士气分支、低光 109 添加/移除、条件 151 下 `EquipBestWeapon` 可能重算（非基础模式或已提供 `pairRange`）、未实例化/不同步的 AI 装备与模式、远程攻击模式/弹药/charge profile/转移弹体、对手攻击模式未解析、全部动作不可用、候选池总优先级为零、候选池相同优先级导致排序不确定，均在预检或提交前原子拒绝/回滚，不消耗已提交随机流与世界状态。
- **调试 API 与测试**：新增 `debugCombatTransactionAISelection(creatureId, rolls, options?)`，`debugCreaturePatch` 扩展 `factionRep/faction` 测试字段，世界状态输出新增 `battleLastAISelection`；新增 `test/combat-ai-selection.test.mjs`（4 项）覆盖固定 LCG 随机流重复选招一致与逐抽签记录、不可用动作不进入权重池、士气与 factionRep 改变动作、`fChance` 失败剔除、零权重/相同优先级/全部不可用原子阻断、apply/validate 故障完整回滚、未实例化装备/同阵营/条件 367/远程模式/条件 151 重算拒绝且零抽签。完整测试总数更新为 **38 文件 / 179 项**。

## 新阶段二十一：Battle.HandleCombatResponse 交换编排

- **单玩家 / 单 AI 行动交换**：对照 `Battle.as:230-333` 的 `HandleCombatResponse`，新增 `WorldSession.runCombatTransactionExchange(playerMoveId, rolls, options?)`（事务 `kind:'battle-exchange'`）。预检要求战场存在且恰好 2 名战斗者/2 个双向配对、`battle.orderVerified` 且玩家/AI `leader` 均已确认（否则零抽签 `refused`，原因 `leader 未确认（leader-unverified）`）、玩家存活且未睡眠、AI 装备已实例化、玩家行动属于严格白名单 `90.33/90.41/90.107/90.108/90.88/90.104/90.7`、`fOrder` 有限、双向配对视野已解析、`validateAISelectionContext` 通过，以及玩家行动在响应开始时按 `checkBattleMoveAvailability` 可用。
- **同事务 AI 选招与顺序执行**：提交阶段使用同一事务 RNG 调用 `selectAIMove`（阶段二十 `GetBattleMove2`）并记录完整 `aiSelection`；当前仅结算 AI 选招结果为 `90.33`，其他 AI 动作明确抛出并完整回滚。比较玩家与 AI `m_fOrder`，同 order（差值 <= 1e-9）抛出 `同 order 平手顺序未解决` 并完整回滚；否则按 `m_fOrder` 升序生成两条行动条目，每条行动最多执行一次：玩家按动作类型复用既有 `battle-movement`/`battle-attack`/`battle-exit` 事务，AI 复用 `battle-ai-attack` 事务，内层事务均抑制独立事务记录并共享外层随机流；每次内层行动消耗的抽签数回写外层 RNG 游标并计入 `result.draws`/`result.rolls`（仅保存已消耗前缀）。
- **Execute 不重检 IsAvailable**：按 `BattleMove.Execute` 实际行为（`Execute` 不调用 `IsAvailable`，仅 GUI 选招时检查），交换内层行动在响应开始时已由外层预检确认可用，第一行动改变条件/距离后第二行动仍执行其已选动作；因此 AI 先手命中并给玩家添加条件 145（晕眩，使 `90.104` 在此时不可用）后，玩家已选择的 `90.104` 仍按 `Execute` 应用双方条件 500 并关闭战斗；AI 先手未命中时仍应用失败条件数组并继续第二行动。若内层行动事务本身失败/异常（未支持分支、校验失败等），外层整体抛出并回滚，第二行动不会执行。
- **修复 Awake ForceAwake 误重置 AP**：对照 `Creature.as:1567-1610` 的 `Asleep` setter 与 `ForceAwake`，只有角色实际持有条件 18 时醒来才移除条件 18、重算移动力并输出醒来消息；此前 `setAsleep(false)` 对未睡眠角色也重置 `movesLeft`，导致 AI 攻击 `ForceAwake` 在交换中意外改写玩家 AP。现按 AS3 仅在有条件 18 时重置 AP/移除条件/发消息，未睡眠时保留原 AP（AI 攻击仍按 AS3 抽一次判定并记录 `forceAwake`）。
- **状态提交与校验**：成功仅提交外层 `battleLastExchangeOrder`（包含玩家/AI 行动、顺序、leader、`aiSelection`、`actions`、`removalQueue`、`rolls/draws`、时间前后快照与 `unsupported`），以及内层行动各自的实际状态（伤口/条件/疲劳/距离/耐久/退出清理等）；日期、回合数、AP、战斗回合数不因交换推进，双方睡眠债按各自行动疲劳各加一次，内层动作不产生重复事务记录。校验确认行动恰好两条、角色唯一且按 order 升序、状态均 committed、总抽签数 = AI 选招抽签数 + 各行动 `rngDraws`、`rolls` 长度与游标一致、无内层事务记录、日期/turns/AP/rounds 未变、玩家/AI 睡眠债只增加一次、退出行动关闭战场并清除 `battleEntry`、非退出行动保留战场。
- **失败恢复**：`apply-throw`/`validate-fail`、order tie、AI 选招未解决、未支持 AI 动作与未支持玩家动作均恢复完整战斗世界快照（含 `battleLastExchangeOrder`/`battleLastAISelection`/`battleLastMovement`/`battleLastAIAttack`/`battleLastExit`、条件、伤口、背包、AI、战斗者/配对、消息数组截断）与 RNG 游标（`rngCommitted=0`、`rngCursor=0`）。
- **继续阻断**：多 AI / 多战斗者、未确认 leader、order tie、睡眠/死亡/致命状态/生命值异常、AI 选招失败或选择未支持动作（如 `90.28`）、玩家动作不在白名单、未实例化/未同步 AI 装备、远程弹药/特殊武器/未知 ExitBattle、AI 动作执行前条件分支未确认等继续原子拒绝/回滚。当前交换不处理多 AI、复杂同时死亡、掉落/尸体与死亡结算。
- **调试 API 与测试**：新增 `debugBattleSetLeader(playerLeader, aiLeader?)`（设置双方 leader、重算 `battle.orderVerified` 并按 leader 排序）与 `debugCombatTransactionExchange(playerMoveId, rolls, options?)`，世界状态输出新增 `battleLastExchangeOrder`；新增 `test/combat-exchange-order.test.mjs`（6 项）覆盖玩家先手移动→AI 攻击、AI 先手攻击→玩家退出关闭战场、AI 先手未命中仍继续第二行动、同 order 平手与 leader 未确认阻断、AI 选招未解决/未支持动作回滚、apply/validate 故障完整回滚（含退出关闭战场恢复）、固定随机流/时间/资源不重复提交。完整测试总数更新为 **39 文件 / 185 项**。

## 新阶段二十二：非致死特殊条件与配对效果

- **核对依据**：逐项对照 `Battle.as:230-333`（行动后 `sprUs.m_fCover = m_fCover` 同步，286-293）、`CombatPair.as`（`ChangeFactionRep` 245、`Trip` 259-271、`ChangeRange` 476、`ChangeRangeAll` 500）、`BattleMove.as:139-295`（`Execute`/`Succeeds`）、`Creature.as:1657-1666`（`KnockDown` 应用 143/147）与 `PlayerCondition.as:216-355`（条件字段/效果/计时）；对应 XML 为 `data/battlemoves.xml` 90.22/90.36/90.29/90.35/90.28/90.30 等及 `data/conditions.xml` 137/143/147/159/491/496/497。
- **Trip 与 KnockDown 真实结算**：`PairConditionMechanic` 新增 `'trip'`（条件字段 `Trip`），移动配对条件允许 159（chanceType `[0,3,4,6]`，type 3/4 通过 `previewTripCheck` 按 `battle.ground`、type 4 乘 `vec[2]`、行动者条件抽签）；成功后对行动者实际应用条件 143 与 147（玩家经 `worldAddCondition`，AI 写入 `MapCreature.conditions/conditionStartMs` 并同步 `BattleActor`），记录 `detail { knockedDown, added, message }` 并写入行动消息；失败不击倒。攻击配对条件中的 159 同样执行 `applyTripKnockdown`，不再作为 deferred 记录。
- **阵营声望配对条件**：移动配对条件允许 491/496/497（chanceType 0），通过既有 `applyCombatFactionRepCondition` 实际修改目标 AI 的 `factionRep` 并记录 `detail { targetId, actorFaction, delta, before, after }`；491/496 的既有攻击/退出路径与 497 负向变化均真实提交，失败或未支持分支不写声望。
- **137 Cover 同步与远程命中公式修正**：行动结束后按 AS3 `Battle.HandleCombatResponse` 同步行动者 `actor.cover = conditions.includes(137) ? battle.cover : 0`；移动配对距离变为 0 并移除双方 137 后，双方 `actor.cover` 归零。`evaluateBattleMoveSuccess` 的远程攻击公式由 `battle.cover` 改为目标 `them.cover`（对应 `CombatPair.CheckAttack` 使用 `sprThem.m_fCover`），近战公式不乘 cover；既有近战固定序列结果保持通过。
- **条件计时到期**：143（无持续时间，由玩家 `EndTurn` 在清醒时移除）与 147（`fDuration=.011`）在 Trip 后按 `0.01h` 战斗回合 `EndDMTurn` 逐次到期：第一次移除 143、147 保留；第二次移除 147 并恢复 `m_fDefense` 修正。条件应用预检新增 `combatConditionApplicationIssue`，校验条件存在、字段白名单、stat modifier 字段、155 JustMoved 特例及 `SetImmunity/ChainCondition/ArmorWound` 效果；未知字段/效果（包括 142 `ExitBattle`、`KnockDown` 字段、deferred 配对条件）返回明确原因并原子阻断。
- **继续阻断**：142 `ExitBattle` 的 `RemoveCreature`/`TeleportRange`/376/战后清理与传送后遭遇链尚未实现，移动 90.38/90.37/90.50 等仍以 `条件 142 字段 ExitBattle 未结算` 零抽签拒绝；90.10/90.127 等攻击/退出含 142 的路径保持阻断。`ScatterMissile` 仍维持既有 `chargesUsed:0` 记录行为；死亡/尸体/掉落、多 AI、特殊武器与远程弹药分支继续延后。
- **失败恢复与测试**：移动 90.36 的 apply-throw/validate-fail 在 Trip 成功添加 143/147、497 修改声望并同步 cover 后完整恢复世界快照（条件、声望、`BattleActor.cover`、消息、`battleLastMovement`）与 RNG 游标；新增 `test/combat-special-conditions.test.mjs`（3 项）覆盖 90.22 Trip 成功/失败与 143/147 计时到期、90.36 Trip/497/cover 与故障回滚、range 0 移除 137 与远程 90.41 使用目标 `actor.cover`，并保留 142 阻断断言；既有 `test/combat-movement.test.mjs` 的 90.22 不可用与 90.38 阻断断言同步更新。完整测试总数更新为 **40 文件 / 188 项**。

## 新阶段二十三：GUIInventory.ConfirmResponse 战斗响应与 Encounter 链

- **核对依据**：对照 `GUIInventory.as:3518-3565`（`ConfirmResponse` 对 `Encounter.TYPE_COMBAT` 调 `HandleResponse` → `DM.AppendEncounter` → `PlayState.EndDMTurn(0.01,true,true)`）、`GUIBattleScreen.as:406-418`、`Encounter.as:443-445`、`Battle.as:230-333`（返回 Encounter 236 克隆或空遭遇 0，关闭战场时 `CloseBattle`）、`DM.as:326-361`（`AppendEncounter`/队列消费/战斗遭遇在无战场时跳过）与 `PlayState.as:1409-1485`（`EndDMTurn` 时间、玩家/AI EndTurn、遭遇检查、NextEncounter）。
- **真实可点击战斗面板**：`world-screen.ts` 战斗面板保留既有只读审计行与 `战斗入口（只读；未结算）` 标题（避免破坏既有面板断言），新增 `battlePanel.buttons`（支持动作 `90.33/90.41/90.107/90.108/90.88/90.104/90.7` 及确认按钮）与真实鼠标点击命中；面板显示双方条件、玩家模式/弹药充能、距离、战场/双方掩体、地面、可用动作、阻断原因、已选动作完整检查列表、最近事务阻断原因与最近响应摘要。面板打开/选择只调用 `WorldSession.battleOptions`（只读 `previewBattleMoves`），不消耗随机数、不修改世界状态。
- **Confirm 事务 API**：新增 `WorldSession.runCombatTransactionCombatResponse` / `confirmBattleResponse`（`kind:'battle-response'`），预检复用 `combatExchangePreflight` 并额外拒绝复杂战斗响应物品、非战斗 pending/队列遭遇；提交时先用同一事务随机流执行 `Battle.HandleCombatResponse` 行动交换（内层抑制独立事务记录），成功后按 AS3 追加战斗遭遇 236（战场关闭时为空遭遇 0 不追加），再执行 `EndDMTurn(0.01,true,true)` 子集（允许战场已关闭时只推进时间/玩家回合），最后消费队列中的 236（`NextEncounter` 战斗遭遇应用），任一内层失败整体抛出并回滚。
- **响应记录与回合日志**：成功提交 `battleLastResponse`（`moveId/encounter/appendedEncounterId/encounterApplied/combatEncounterQueueAfter/exchange/endDmTurn/rolls/draws/exchangeDraws/endTurnDraws/battleClosed/messages/unsupported`）并追加 `battleRoundLog`（回合号、双方行动者、AI 选招、抽签分解、日期/回合/战斗回合前后、玩家/AI 伤口数、遭遇、是否关闭战场）；校验确认内层事务不重复记录、抽签总数与游标一致、回合与日期推进、战场关闭/保留状态与遭遇队列一致。
- **失败恢复**：不可用动作确认由预检零抽签 `refused` 并保留战斗面板/战场/世界快照；`apply-throw`/`validate-fail` 恢复完整快照（含 `battleLastResponse`、`battleRoundLog`、遭遇队列、消息、RNG 游标）。退出响应 90.104 关闭战场后仍执行无战场 `EndDMTurn` 推进 0.01h/1 回合，空遭遇不追加。
- **继续阻断**：非战斗遭遇链、战斗响应物品、多 AI/多回合完整 UI（阶段二十五继续只读死亡审计升级、阶段二十八/二十九继续扩展）、死亡/掉落与 ExitBattle 传送链仍未实现；未支持路径保持原子拒绝/回滚。
- **调试 API 与测试**：新增 `debugCombatTransactionResponse(playerMoveId, rolls, options?)`、`debugSetCombatUiRolls(rolls)`；世界状态输出新增 `battleLastResponse`、`battleRoundLog`、`combatEncounterQueue`、`battlePanel.selectedMoveId/buttons`。新增 `test/combat-response.test.mjs`（3 项）覆盖真实面板点击选择/确认与预览不消费 RNG/不改状态、不可用动作确认与故障完整回滚、90.104 退出后空遭遇与无战场 EndDMTurn。完整测试总数更新为 **41 文件 / 191 项**。

## 新阶段二十四：AI 与玩家非致死多回合闭环

- **多回合扩展**：在阶段二十三 `battle-response` 事务上继续扩展 AI 选招执行子集：AI `90.33` 攻击（battle-ai-attack）与 AI `90.28`/`90.30` 接近移动（battle-movement，使用同一事务 RNG 流与 `opponentMoveId` 假设玩家行动）。玩家支持 `90.41` 远程攻击、`90.88` 撤退移动与既有 `90.33/90.107/90.108/90.104/90.7`；行动顺序仍按 `fOrder` 升序且同 order 平手原子回滚，AI 选招 `90.29/90.47` 等未支持动作继续明确回滚。
- **真实多回合状态**：每回合事务原子提交 `Battle.HandleCombatResponse` 交换、Encounter 236 追加/应用与 `EndDMTurn(0.01,true,true)`，覆盖玩家攻击命中/未命中、AI 伤口（`AIWoundState`）、AI 攻击未命中与失败条件、玩家/ AI 疲劳睡眠债、步枪弹药消耗与耐久下降、条件 145/147/155/737/340/858 等非致死条件、BattleActor 与 MapCreature 同步、CombatPair 距离变化以及 `battleRoundLog` 回合日志（回合号、双方行动者、AI 选招、抽签分解、日期/回合/战斗回合前后、玩家/AI 伤口数、遭遇与战场关闭状态）。
- **修复玩家攻击模式同步**：`syncBattlePlayerActor` 现在从 `currentAttackMode` 刷新 `modeId/modeType/modeRange/chargesLeft/equipped/modeItemUid/modeMorale/modeChargeProfiles`，使 EndDMTurn/回合间重新装填弹药后 `BattleActor.chargesLeft` 与真实库存一致；解决重新装填后响应可用性仍读旧 `chargesLeft=0` 的问题。
- **阻断与回滚**：交换预检新增玩家/AI 未定义条件（如 9999）零抽签拒绝；弹药不足（`charges`）与未知条件均保持世界/战场/回合日志快照不变。每一步 `apply-throw`/`validate-fail` 均恢复完整战斗世界快照、消息、回合日志与 RNG 游标；内层行动不产生重复事务记录。
- **测试与确定性**：新增 `test/combat-round-loop.test.mjs`（3 项）：10 个固定种子完成三回合脚本（每回合重新装填前验证资源不足阻断），双页使用相同初始 PRNG 种子运行同一脚本最终状态逐字段一致（含物品 UID），逐步故障回滚与未知条件阻断。既有 `test/combat-exchange-order.test.mjs` 的未支持 AI 动作夹具由已支持的 90.28 更新为 90.29，保持原子回滚断言不变。完整测试总数更新为 **42 文件 / 194 项**。


## 新阶段二十五：死亡结算前的完整只读审计升级

- **核对依据**：逐字段对照 `Creature.as:2279`（`Alive` setter）、`Creature.as:761`（`KillCreature`）、`Player.as:147`（`Player.KillCreature`）、`AICreature.as:1498`（`AICreature.KillCreature`）、`AICreature.as:1502-1505`（`GetItems` + `GetTreasure(m_nCorpseID).GenerateTreasure` + `DropItem`）、`Creature.as:1937`（`DropItem`）、`GUIInventory.as:2031`（`AddItemToCapBox`）、`Creature.as:784`（ground/camp socketed transfer）、`AICreature.as:1285`（`LootHex`）、`AICreature.as:1262`（`DepositLoot`）、`Battle.as:77,200,322`（`RemoveCreature`/`ProcessRemoveQueue`/`CloseBattle`）、`CombatPair.as:482`（137 清理）、`PlayState.as:1302,1329,1340,1366,1373`（`EndGame`/`DeleteSave`/`LogPlayerStats`/`UpdatePlayer`/`CheckPlayerDeath`）、`DataHandler.as:1631,2767,3265`、`TreasureGroup.as:28` 与 `GameOverState.as:35`。
- **结构化步骤审计**：`CombatDeathAudit` 保留既有 `player/ai/blockers/existingGuards/settlementBlocked/deathSettlementEnabled/readOnly` 字段与原有 `unresolvedSteps` 文本不变，新增 `auditVersion:2` 与 `steps.player/ai/corpseLoot/battleClose`。每组步骤包含 `id/as3/method/requiredForMinimalDeath/implemented:false/status:'unresolved'/blocker/rollback:'full-world-snapshot'/detail/state`：玩家 9 步覆盖 Alive setter→Player.KillCreature→Creature.KillCreature→CheckPlayerDeath→EndGame→LogPlayerStats→DeleteSave→GameOverState→post-death conditions；AI 9 步覆盖 Alive setter→AICreature.KillCreature→Creature.KillCreature→nCorpseID treasure→DropItem→ground/camp socketed transfer→ProcessRemoveQueue→CloseBattle→post-death conditions；尸体掉落 8 步覆盖 `m_nCorpseID`、`GenerateTreasure`、`GetItems(true,true,false,true)`、`DropItem`、ground/camp socketed transfer、`LootHex`、`DepositLoot`、ground/camp 容量溢出；Battle 关闭 6 步覆盖 `RemoveCreature`、`ProcessRemoveQueue`、`CloseBattle`、配对/137 清理、post-death conditions 与 `UpdatePlayer` 世界更新。
- **真实状态与 blocker 快照**：新增 `stateSnapshot`（战场坐标/战斗者/配对数/回合数、玩家 alive/blood/conditions/fatal/wounds/库存数、AI id/template/faction/blood/conditions/fatal/wounds/asleep/corpseId/treasure 表结构、ground 物品 uid/defId、camp 数量/容量/内容物数、existing guards）与 `blockerSnapshots`（逐项列出 6 个 blocker 的 `active/status/detail/snapshot`，按当前真实未实现步骤数计算）。模板 1 的 `corpseId=396` 与 treasure 表存在性、组数/条目数/候选物品 ID 均来自真实 `GameData`，不执行 `GenerateTreasure`、不消耗随机数。
- **只读与失败恢复**：死亡审计事务仍为 `read-only`、`applied=false`、`rngDraws=0`、`rngCommitted=0`，不修改世界/战场/背包/条件/ground/camp，不写 `battleLastDeathAudit` 失败结果；`Math.random` 固定序列探针验证零调用；新增可选 `{ fault:'validate-fail' }` 故障注入，校验失败时恢复完整战斗世界快照与 RNG 游标并保留旧审计结果。默认仍不开放死亡结算，所有步骤保持 `implemented:false/status:'unresolved'`；任何未来步骤若不能完整回滚必须继续保持只读阻断。
- **继续阻断**：阶段二十五只升级只读审计，不实现玩家/AI 死亡、尸体生成、掉落、EndGame/GameOverState 或 Battle 死亡关闭；阶段二十六只有在上述审计字段全部核对后才可开始最小 AI 死亡闭环。新增 `test/combat-death-audit-detail.test.mjs`（3 项），完整测试总数更新为 **43 文件 / 197 项**。


## 新阶段二十六：单一 AI 死亡、尸体与掉落最小闭环

- **核对依据**：`Creature.as:761,784,1628,2279`（`KillCreature`/ground-camp socketed 转交/`ExitBattle` setter/`Alive` setter）、`AICreature.as:1498-1515`（`AICreature.KillCreature`、`GetItems(true,true,false,1)`、`GetTreasure(m_nCorpseID).GenerateTreasure().concat(items)`、`DropItem`）、`Creature.as:1937`（`DropItem`）、`GUIInventory.as:2031`（`AddItemToCapBox`）、`Battle.as:77,200,322`（`RemoveCreature`/`ProcessRemoveQueue`/`CloseBattle`）、`PlayState.as:1366` 与 `DataHandler.as:1631,2767`。模板 1 `nCorpseID=396`（treasure 396 → 16.1）、模板 2 `nCorpseID=402`（treasure 402 → 16.2）。
- **显式死亡事务**：新增 `WorldSession.runCombatTransactionAIDeath(rolls, options)`（`kind:'battle-ai-death'`）与 `debugCombatTransactionAIDeath(rolls, options)`。预检要求：战场存在且恰好 2 名战斗者/2 配对；玩家存活、无致命条件、blood>0、条件已定义；地图仅有单一 AI；AI 已处于死亡状态（存在致命条件或 `vitals.blood<=0`）；模板与 `nCorpseID` treasure 表存在；AI 装备/初始 treasure 已实例化且 `validateAIInventoryPlain` 通过；无其他 AI；无未实现遭遇（仅允许空或 236）；无 AI 携带未支持容器（12.x/93.4/93.5）；营地容器存在。玩家攻击/EndDMTurn 遇到已致命或血归零 AI 的既有守卫仍保持原子拒绝，不伪造自动死亡。
- **AS3 七步顺序**：事务内按 `steps` 输出并校验 `death-state → remove-ai → generate-treasure → drop-items → capacity → cleanup-battle → update-world`。①记录死亡状态（致命条件/blood）；②从 Battle 战斗者/双向配对与 CreatureWorld 移除 AI；③用事务 RNG 调用 `generateTreasureLoot(corpseId, {roll: txRng, inPlayState:true})` 生成尸体 treasure，拒绝未支持分支/未放置内容物；④按 `corpse treasure 全部顶层 uid → AI GetItems 槽位顺序根物品` 导入并逐个 DropItem；⑤先尝试地面 93.4，再按 `tileCamps` 顺序尝试营地容器，记录 ground/camp 前后数量与内容物数量；⑥清理剩余玩家 `ExitBattle=0`、添加条件 376、移除 `bRemovePostCombat` 条件、清空战场/战斗阻断/`battleEntry`；⑦写入 `battleLastAIDeath`、AI 移除与掉落后的世界状态。日期/回合/AP/玩家伤口/玩家生命体征保持不变。
- **AI 容器内容物**：新增 `InventorySystem.adoptPlainItems(plain, resolveDef, rootUids)`，将 AI 私有 `PlainInventoryState` 的槽位根物品及其容器内容物/部件导入世界库存（保持 AI 私有 UID 命名空间、拒绝未放置/缺失定义/孤儿父链/未包含内容物），根物品以 loose 状态进入 DropItem；模板 2 的 95.1 等容器掉落时内容物仍留在容器内，不作为独立根掉落。
- **容量与回滚**：ground 满时尸体可溢出到有空间的营地（记录 `placedIn:'camp'` 与容量前后值）；ground 与营地均满时抛出 `AI 死亡掉落失败：地面与营地空间不足...`，事务恢复完整战斗世界快照、AI/战场/库存/条件/消息/unsupported 与 RNG 游标（`rngCommitted=0`、`rngCursor=0`），不留下半组掉落或半尸体。`apply-throw`/`validate-fail` 同样完整回滚并保留旧 `battleLastAIDeath`。与 AS3 的差异：原版 DropItem 容量不足只调用 `CalculateValue` 并留下剩余物品/未放置；本阶段按任务要求改为原子失败回滚。
- **测试**：新增 `test/combat-ai-death.test.mjs`（5 项）覆盖模板 1 尸体 16.1 落地与 AI 从战场/地图移除、玩家状态保持与固定随机序列/Math.random 零调用；ground 满溢出营地；ground+camp 全满原子回滚后释放一个地面槽位成功；模板 2 AI 容器内容物随容器掉落；死亡预检拒绝（AI 未死亡零抽签）与 apply/validate 故障固定 RNG 完整回滚。完整测试总数更新为 **44 文件 / 202 项**。
- **继续阻断**：玩家死亡/GameOver（阶段二十七）、多 AI 战斗（阶段二十八）、完整战斗 UI（阶段二十九）、存档恢复（阶段三十）、未支持容器/未实现遭遇/攻击自动触发死亡事务等仍保持阻断或延后。


## 新阶段二十七：玩家死亡与 GameOver 边界

- **核对依据**：`Creature.as:761,1628,2279`（`KillCreature`/`ExitBattle` setter/`Alive` setter）、`Player.as:147`（`Player.KillCreature`）、`PlayState.as:1302,1329,1340,1366,1373`（`EndGame`/`DeleteSave`/`LogPlayerStats`/`UpdatePlayer`/`CheckPlayerDeath`）、`DataHandler.as:3265`（`DeleteSave` 绑定 `nsSGv1`，仅当存在 `objSG` 时 erase）、`GameOverState.as:35,163,186,192,198`（create/CalculateMorality/PlayAgain/CopyClipboard/NewGame）、`Creature.as:1000-1155`（`EndTurn(0)` 的 `UpdateStatus`/143 清理/`killQueue`）与 `PlayerCondition.as:232`（fatal 条件触发 `Alive=false`）。
- **显式玩家死亡事务**：新增 `WorldSession.runCombatTransactionPlayerDeath(rolls, options)`（`kind:'battle-player-death'`）与 `debugCombatTransactionPlayerDeath`。预检要求：玩家存在已定义条件且处于致命条件或 `vitals.blood<=0` 死亡状态（非致命边界原子拒绝）；未结算过 GameOver；若有战场则必须为单玩家单 AI 的 2 战斗者/2 配对，战场地块等于当前地块，AI 为真实 CreatureWorld 生物且未同时死亡；无未实现遭遇（仅允许空/236）；存档读取失败明确拒绝。
- **AS3 12 步顺序**：事务内输出并校验 `alive-setter → player-killcreature → creature-killcreature → remove-battle → post-death-conditions → update-player → check-player-death → end-game → log-stats → delete-save → game-over → update-world`。①Alive=false 与 deathReason；②Player.KillCreature 条件队列语义；③Creature.KillCreature 从 Battle/hex 移除（玩家 ground/camp 槽位不转交，socketedTransferred=0）；④Battle.RemoveCreature/ProcessRemoveQueue/CloseBattle：移除玩家战斗者与配对，剩余 AI 执行 `ExitBattle=0`（添加 376、移除 bRemovePostCombat 条件与 506、清空动作），清空战场/战斗阻断/battleEntry，AI 仍留在地图；⑤ProcessConditionQueue 在 Alive=false 直接返回，`EndTurn(0)` 执行 `UpdateStatus` 与无战场 143 清理，致命条件保留；⑥UpdatePlayer 不推进日期/回合/AP；⑦CheckPlayerDeath 置 bFading 并回调 EndGame；⑧EndGame 创建 GameStats/FlxG.scores；⑨LogPlayerStats 计算存活小时、道德、displayGameOver 条件文本（`<us>` 替换玩家名）、死因（含致命条件描述与 `\n\n最后行动:`）与消息尾部；⑩DataHandler.DeleteSave 仅在 `nsSGv1` 存在 `objSG` 时删除，无 `objSG` 的存档保持原样；⑪GameOverState 生成 statsText/logText/conditionsText/clipboardText；⑫写入 `battleLastPlayerDeath` 与最终世界状态。全程不消耗随机数（`draws=0`、`rngCursor=0`，传入的固定 rolls 仅记录在 `rollsSupplied`），Math.random 零调用。
- **GameOver 屏幕与真实交互**：新增 `src/game-over.ts`（`x2_GameOver.png`、stats/log/conditions 文本、PlayAgain 返回主菜单、CopyClipboard 生成 stats+log+conditions 文本）；`main.ts` 在事务提交后由 ticker 切换到 `gameover` phase，快照暴露 `gameOver`/`gameOverPending`/`debugGameOverAftermath`。真实鼠标点击复制按钮写入 clipboard 记录，点击 PlayAgain 返回主菜单并清空 engine/gameOver。角色最终造型 `GetCreatureImage` 仍未渲染，`gameStats.playerImage` 明确记录 `'unresolved'`。
- **失败回滚与存档保护**：`apply-throw`、`validate-fail`、`save-delete-fail` 故障注入均完整恢复世界快照（含 alive/deathReason/gameStats/gameOver/战场/AI 条件/消息/unsupported）与 `nsSGv1` 存档原文；validate 在删除存档后失败时也会恢复存档。回滚后玩家仍保留既有致命守卫状态（alive=false 且世界操作被阻断），不会进入假 GameOver，也不会继续游戏；随后同一固定 rolls 重试成功提交并删除存档。非致命边界与无 `objSG` 存档保留均有测试覆盖。
- **测试**：新增 `test/combat-player-death.test.mjs`（5 项）覆盖非致命边界拒绝、致命条件成功路径与真实点击复制/返回菜单、血量归零经条件 176 进入 GameOver、apply/validate/save-delete 故障完整回滚与固定 RNG 重试、无战场死亡与无 objSG 存档保留。完整测试总数更新为 **45 文件 / 207 项**。
- **继续阻断与差异**：AS3 `EndGame` 的致命条件描述在原始代码中追加到局部 `_loc1_` 后仅用于 `MessageFloaty`；端口将同一致命条件描述并入 `causeOfDeath` 以便 GameOver 统计显示死因，并保留 `fatalDescriptionText`/`floatyText` 字段。`LogPlayerStats` 的 `m_bmpPlayer` 最终角色造型未渲染。多 AI 战斗/多死亡顺序（阶段二十八）、完整战斗 UI（阶段二十九）、存档持久化与恢复（阶段三十）、战斗中存档阻断仍待后续阶段；死亡审计（阶段二十五）仍保持只读，不冒充结算。


## 新阶段二十八：多 AI 战斗

- **核对依据**：`Battle.as:35-58,68-80,200-225,322-392`（`AddCreature`/`ProcessAddQueue`/`RemoveCreature`/`ProcessRemoveQueue`/`CloseBattle`/`GetOptions`/`GetCreatureOptions`/`NumberOpponents`）、`AICreature.as:498-504,506-860`（`ExchangeFactionInfo`、`GetBattleMove2` 对全部 `m_dictCombatPairs` 计算选项、同阵营信息交换与 leader 判定、异阵营 `GetFactionRep > 0.5 - Rand(FLAT)` 跳过与目标评分、`GetRandomMove` 优先级加权）、`Creature.as:2102,2216`（`ChangeFactionRep`/`GetFactionRep`）、`CombatPair.as:44-62,439-468`（双向距离/视野 getter/setter）、`Creature.as:1542`（`CanSeeCreature`）与 `data/factions.xml`/`DataSet.m_dictFactions`（外层阵营 id 1..14，内层声望键含 0..14）。
- **Battle 三战斗者模型**：`createBattleAtCurrentHex` 与 `battle-create` 事务支持同格 1–2 个真实 AI 与单一玩家（最多 3 名战斗者、6 个双向 `CombatPair`）；超过两个 AI 仍原子拒绝（原因包含“超过两个真实 AI”，`rngDraws=0`、状态不变）。每个 pair 必须引用真实角色、距离与视野双向对称，AI-AI 视野由双方 `BattleActor` 的 detection/minLight 与目标 visibility/light 在当前格与当前时段用 `canDetect` 计算，不再返回未解析 `null`。`debugBattleSetAllLeaders` 可显式设置全部战斗者 leader 并触发 `orderVerified` 排序；`debugBattleSetPairRange` 可设置任意两名战斗者双向距离。
- **AI 选招与 GetCreatureOptions 全角色**：`ai-battle.ts` 将 `AISelectionContext`/`validateAISelectionContext` 扩展为 2–3 名战斗者；对行动 AI 的每个对手 pair 分别计算 `checkBattleMoveAvailability` 与可用动作列表（`pairOptions`），多对手时抽签标签为 `availability:<themId>:<moveId>` / `faction-rep-flat:<themId>` / `melee-standoff-flat:<themId>`，单对手保持原标签与抽签顺序以兼容既有测试。同阵营 AI 且未睡眠时 `moraleSituHidden += 0.5`，用实时 `MapCreature.factionRep` 按 `(actorRep*actorLeader + oppRep*oppLeader)/(actorLeader+oppLeader)` 对 `DataSet.m_dictFactions` 外层阵营键（1..14）求平均并写回对手 MapCreature（faction 0 等内层额外键保持不动），行动者自身声望不变；同阵营 AI 不被选为攻击目标；leader 非有限、权重和为零或 leader 相同（行动顺序不唯一）均原子拒绝。异阵营目标按 `themSpotted`、条件 151、`usSpotted`、pairRange 评分，最高分严格 `>` 选择，评分差 `<=1e-12` 时以“目标选择不唯一”回滚；`targets`、`pairOptions`、`sameFactionExchanges` 与完整 `draws` 均进入事务结果和 `battleLastAISelection`。
- **多 AI 行动顺序**：`runCombatTransactionOrderAudit` 在 3 战斗者时以玩家 `playerMoveId` 与各 AI 假设的 `aiMoveId` 生成 3 条 `sorted` 记录（`multi:true`、`aiOrders` 记录每个 AI 的 order/leader），任意同 order 平手即 `tie=true`、`tieActors` 列出平手角色、`nextActor=null`，`leaderVerified` 要求 `orderVerified` 且所有战斗者 leader 非空；审计保持只读且 `rngDraws=0`。单 AI 审计输出保持原字段与断言。
- **多 AI 退出顺序（RemoveQueue 部分语义）**：`battle-exit` 支持 3 战斗者时单个 AI 的非致死退出。目标按 `options.targetId` → `actor.targetId` → 唯一 pair → 唯一玩家 pair 解析，无法解析时拒绝“退出目标不唯一/退出目标不存在”。退出只对退出 AI 执行 `ExitBattle=0`、添加 376、移除 `bRemovePostCombat` 条件与 506，并从 `Battle.combatants`/`pairs` 移除该 AI 与相关双向配对；剩余玩家与另一 AI 继续留在开启的战场（`battleClosed:false`、`exitReason:'actor-condition-500-partial'`、保留 `battleEntry`），不提前给玩家添加 376。单 AI 原全量退出并关闭战场路径保持不变。与 AS3 的差异：原版 `Battle.HandleCombatResponse` 仅在所有活跃战斗者满足 500/`ExitBattle` 条件时统一清理，端口按阶段二十八要求实现单 AI 部分退出并明确记录该差异。
- **多 AI 死亡顺序**：`battle-ai-death` 支持 2 个 AI 战场，`options.creatureId` 可指定死亡目标；未指定时仅在恰好一个 AI 满足致命条件或 `blood<=0` 时结算，否则以“AI 死亡目标不唯一”拒绝（零 RNG、状态不变）。`applyAIDeathSettlement` 仍按七步顺序移除死亡 AI、生成尸体 treasure、导入携带物并 DropItem 到地面/营地；若移除后仍有玩家+另一 AI 两名战斗者，则保留战场、`battleEntry` 与剩余 2 个双向配对，不添加玩家 376、不清理玩家战后条件，`battleAfter.closed=false`；最后一个 AI 死亡时沿用阶段二十六关闭战场、添加玩家 376、清理战后条件与 `battleEntry` 的路径。`validate` 按 `battleAfter.closed` 分支校验剩余战斗者/配对、死亡 AI 配对清理、玩家条件与掉落完整性。
- **事务回滚与指纹**：`combatCoreFingerprint` 纳入每个 `MapCreature.factionRep`；AI 选招事务快照全部 AI 条件/移动力/装备/activity/lastFail/leader 与 factionRep，仅允许同阵营交换声明中对手的声望按记录变化，并在 validate 校验行动者自身、未交换 AI 与交换前后记录一致；`apply-throw`/`validate-fail` 完整恢复世界快照与 RNG 游标。多 AI 死亡/退出/选招的故障注入测试均验证完整回滚。
- **测试**：新增 `test/combat-multi-ai.test.mjs`（6 项）覆盖两个 AI 同格创建 3 战斗者/6 双向配对与多 AI 只读行动顺序审计、同阵营 ExchangeFactionInfo 声望交换/不选盟友/leader 相同阻断、异阵营目标评分与固定随机流重复一致且不复制另一 AI 结果/目标并列与阵营关系不完整阻断、一个 AI 非致死退出另一 AI 仍在场及故障回滚、两个 AI 依次死亡（首个保持战场/末个关闭战场/目标不唯一阻断/掉落与故障回滚）、同阵营选招交换故障回滚 factionRep 与完整世界快照。既有 `test/combat-actor.test.mjs` 的多 AI 拒绝用例改为 3 AI 场景（仍验证零 RNG/状态不变）。完整测试总数更新为 **46 文件 / 213 项**。
- **继续阻断与差异**：超过两个 AI、玩家在多 AI 战斗中的单独退出、多 AI `HandleCombatResponse` 全角色动作交换（当前仅支持选招/顺序审计/退出/死亡）、同阵营玩家信息交换、条件 401/367/464 分支、复杂装备/容器与未支持掉落链仍保持原子阻断。阶段二十九的完整战斗 UI 与阶段三十的存档恢复/最终 parity 尚未实现。


## 新阶段二十九：完整战斗 UI

- **目标与边界**：在阶段二十八多 AI 数据/事务稳定后扩展 `src/world-screen.ts` 的战斗面板，使其显示真实 `WorldSession` 状态而不冒充原版 SWF 像素复刻。面板背景/文本布局扩大为 1000×700、字号 13、按钮层位于 y=440，新增目标按钮与更完整的只读信息区；所有既有 `battlePanel` 文本匹配与按钮 key（`move:<id>`、`confirm`）保持兼容。
- **双方列表与多 AI 目标**：`battlePanel.sides` 与面板文本“战斗者列表”逐个列出玩家与每个真实 AI：角色 id、名称、阵营、leader（未定显示“未定”）、当前模式（id/type/range）、弹药/充能（玩家 `chargesLeft`/充能配置数；AI `modeChargeProfiles`/装备物品 uid）、条件、伤口摘要、掩体与士气。多 AI 战场为每个 AI 生成 `target:<creatureId>` 按钮，真实点击只更新 `battleSelectedTargetId` 与面板选中状态，不调用事务、不消费随机数、不改世界状态；`battlePanel.selectedTargetId`/`hitPreview`/`sides` 等在快照中结构化暴露。
- **距离/掩体/地面与模式弹药**：保留原有“距离 …；掩体 战场… 玩家… AI…；地面…”文本并新增“配对距离”列出全部战斗者双向 pair 距离与“模式与弹药”列出玩家/每个 AI 的当前模式与充能信息。
- **可用动作与退出/交谈**：面板继续按选中目标计算玩家 `battleOptions`（只读 `previewBattleMoves`，不消费 RNG），列出可用动作与不可用阻断原因及检查轨迹；90.104 标注“退出战斗”、90.7 标注“非致死交谈”，可用时选择后通过 `confirm` 调用 `WorldSession.confirmBattleResponse`（`battle-response` 事务）真实提交；多 AI 场景下未支持的全角色响应由事务原子拒绝并在面板显示最近事务阻断/回滚原因。
- **AI 选招状态**：显示 `battleLastAISelection` 的行动者、目标、动作、分组、`moveOrder`、`moraleSituHidden`、配对距离、各目标评分与选中标记、同阵营交换次数及抽签数量；尚未执行时明确显示“尚未执行”。
- **只读命中预览**：新增 `WorldSession.battleHitPreview(actor, targetId?)`，按当前 `BattleActor` 模式、pair 距离/有效距离、目标防御/掩体/光照、玩家/目标 sleep/unspotted 分支使用 `attackHitChance` 计算，返回 `branch`、`chance`、`formula`、`reason` 与 `readOnly:true`；不调用 `Math.random`、不写 `battleLastCheck`、不修改任何世界状态。面板显示玩家→选中目标与每个 AI→玩家的命中预览，快照暴露 `battlePanel.hitPreview`。
- **最近伤口/条件/事务**：玩家伤口来自 `engine.woundsSnapshot()`（切/钝/出血/感染 >0 的槽位），AI 伤口来自真实 `MapCreature.wounds.slots`；条件列出玩家与每个 AI 当前条件 id；事务区保留“事务 #…”与“最近事务阻断/回滚：status reason”，并新增最近 3 条事务历史（`battlePanel.lastTransactions`）。
- **刷新与点击语义**：面板打开/刷新、目标切换、动作选择均只读同步，测试用 `Math.random` 计数器验证零随机消耗、用完整世界核心 checkpoint 验证零世界变化、用 `battleDebug.transactionCount` 验证不产生事务；只有真实点击 `confirm` 才调用 `WorldSession` 事务 API。面板明确显示“本面板不是原版 SWF 像素复刻”和“只读刷新不消费随机数/确认响应才调用事务 API”。
- **测试**：新增 `test/combat-ui.test.mjs`（4 项）覆盖双方列表/距离掩体地面/模式弹药/AI 选招/命中预览/伤口/条件/事务历史与真实点击刷新零 RNG、零状态变化；真实点击选择动作与确认只调用 `battle-response` 事务 API；多 AI 目标列表与真实点击目标切换零 RNG、零状态变化及拒绝回滚原因展示；真实点击退出战斗 90.104 与非致死交谈 90.7 入口与提交。完整测试总数更新为 **47 文件 / 217 项**。
- **仍阻断与差异**：面板不是原版 SWF 像素/贴图复刻；多 AI 全角色 `HandleCombatResponse` 动作交换、玩家在多 AI 战斗中的单独退出、复杂物品/装备响应与未支持 BattleMove 仍由事务原子阻断并显示原因；阶段三十存档/恢复与最终 parity 尚未实现。


## 新阶段三十：存档、恢复和最终 parity

- **核对依据**：`DataHandler.as:3088-3214`（`SaveGame` 字段：`m_fHours`/角色/玩家/事件队列/触发器/存活 AI `SaveData`/配方/已探索格与标签，**不保存 `Battle`/`CombatPair`**）、`DataHandler.as:3216-3231`（`LoadGame` 以 `m_objSG` 新建 `PlayState`）、`PlayState.as:3450-3560`（`LoadGame` 分阶段恢复日期/触发器/事件队列/生物/地块/物品）、`PlayState.as:419`（自动存档时机）、`GUIEscMenu.as:998-1020`（存档/读档入口）、`Creature.as:2669-2842` 与 `AICreature.as:1798-1830`（`SaveData` 含条件/伤口/物品/阵营声望/装备数据）以及 `DataHandler.as:3265-3277`（`DeleteSave` 仅在 `objSG` 存在时删除 `nsSGv1`）。
- **端口存档事务**：新增 `WorldSession.runCombatTransactionSave(options)`（`kind:'save-game'`）与 `runCombatTransactionLoad(rawOverride?, options)`（`kind:'load-game'`），并暴露 `debugSaveGame`、`debugLoadGame`、`debugLoadGameRaw`、`debugReadSaveGameRaw`、`debugDeleteSaveGame`。存档写入 `nsSGv1` 的 `{ objSG: { portSaveVersion: 1, savedAt, meta, snapshot, messages, unsupportedWorld } }`，与既有 `DeleteSave` 的 `objSG` 检查兼容；`meta` 记录玩家名、技能/缺陷、已知配方与起始格，`snapshot` 为 JSON 安全化的完整非战斗世界快照。
- **战斗中的存档阻断**：`save-game` 预检在以下任一情况下原子拒绝且不写入任何部分存档：`battle` 存在、`battleEntry` 存在、战斗 `blocked`、任意未结算世界事件 `blocked`、`combatEncounterQueue`/`pendingEncounters` 非空、玩家死亡或 `gameOver`。拒绝时 `rngDraws=0`、`rngCursor=0`、`stateUnchanged=true`、`save=null`，既有 `nsSGv1` 原样保留；`write-fail` 故障注入先写入截断 JSON 再抛出，事务恢复既有存档（原无存档则移除），证明不会留下半成品存档。`apply-throw`/`validate-fail` 同样恢复旧存档与完整世界快照。
- **保存范围（真实快照）**：非战斗存档保存玩家日期/回合/AP/睡眠/条件/生命体征/库存（含真实 `ItemInstance` 定义 id、耐久、弹药/充能、容器、地面与营地容器、营地标记、未放置与槽位）/玩家伤口（含条件与计时）/AI 生物（位置、条件、伤口、生命体征、阵营声望、装备与私有库存、leader、寻路、休眠与债务）/玩家声望/战斗与回合日志/触发器与消耗/天气/当前格/地图版本/可见格/相机/气味，以及 `messages`/`unsupportedWorld`；**明确不持久化 `Battle`/`CombatPair`**，读档后 `battle`/`battleEntry` 必须为空。
- **读档恢复与幂等**：`load-game` 在活动战斗/战斗阻断/战斗遭遇队列存在时拒绝（避免覆盖未保存战斗状态）；缺失/损坏 JSON/缺少 `objSG`/版本不符/含非空 `Battle` 或 `battleEntry`/死亡或 GameOver 快照/结构不完整均原子拒绝且不改变世界。成功读档仅恢复序列化快照、消息、技能/缺陷/配方/起始格等元数据，不重放任何攻击、移动、条件、伤口、掉落或回合；因此不会重复扣弹药、重复写伤口、重复生成掉落或重复推进时间。`validate` 重新序列化当前世界与存档快照逐字段比较，确保读档结果精确一致；重复读档幂等且不改写存档槽。
- **同固定种子一致性**：测试验证在战斗前保存，执行固定随机序列（创建战斗→玩家 90.41 响应→AI 致命→AI 死亡掉落）得到结果 A；读档后以同一固定随机序列重跑得到结果 B，`A===B`；再 `page.reload()` 重新进入世界并读档，世界快照恢复到保存点，同一固定序列重跑结果仍与 A 一致。存档槽在整个读档/重跑过程中保持不变。
- **GameOver 存档清理**：端口存档含 `objSG`，因此阶段二十七玩家死亡事务的 `DeleteSave` 会删除 `nsSGv1`，同时保留其他 localStorage 键；死亡后读档以“未找到可读取的存档”原子拒绝。既有无 `objSG` 存档保留行为不变。
- **测试**：新增 `test/combat-save.test.mjs`（4 项）覆盖战斗中存档阻断与零部分存档、退出后保存非战斗快照与三类保存故障恢复旧存档、战斗动作与 AI 死亡后保存/恢复精确状态及不重复扣弹药/写伤口/生成掉落/推进时间、同固定种子同页与页面刷新后保存/恢复结果一致、缺失/损坏/版本/活动战斗存档拒绝与 GameOver 清理。完整测试总数更新为 **58 文件 / 249 项**。

### 最终 parity 分类（阶段一至三十）

- **已真实结算（严格受测子集）**：真实同格 1–2 个 AI 与单玩家的 `Battle`/双向 `CombatPair` 创建（含 AI-AI `canDetect` 视野与多 AI 行动顺序审计）；玩家基础近战/远程攻击与 AI 基础模式 7 攻击（命中/未命中、伤口、条件、弹药/充能消耗、武器耐久/疲劳、`BattleActor` 同步）；接近/后退/撤退移动；非致死停战/交谈退出（单 AI 关闭战场与多 AI 单 AI 部分退出）；`0.01h` 战斗回合 `EndDMTurn`；`159 Trip`/`143/147 KnockDown` 与 `491/496/497 ChangeFactionRep`/`137 Cover`/211 Threat/504 等已核对条件；AI 私有库存与 `EquipBestWeapon` 实例化（模板 1/2）；AI `GetBattleMove2` 选招（单/双对手、全部 pair 可用动作、同阵营 `ExchangeFactionInfo`、异阵营目标评分与平手阻断、固定抽签流）；`Battle.HandleCombatResponse` 单玩家单 AI 行动交换与 Encounter 236 + `EndDMTurn` 响应；AI 死亡（七步顺序、尸体 treasure 生成、携带物/容器掉落、地面/营地容量、单 AI 关闭/多 AI 保持战场）；玩家死亡与 GameOver（12 步顺序、致命条件/血归零、GameStats/LogPlayerStats/DeleteSave/GameOverState 与真实点击）；完整战斗面板只读状态/命中预览/真实点击选择与确认；非战斗端口存档/读档事务与 GameOver 存档清理。
- **只读审计/预览**：`battleMoveCheck`/`runCombatTransactionMoveAudit`/`Formula`、`previewAttackCheck`/`previewTripCheck`、`previewCombat`、`mapCreatureEquipmentReadOnly`/`previewEquipBestWeaponReadOnly`、行动顺序审计（单/多 AI）、死亡预审计（阶段二十五，明确 `settlementBlocked`）、战斗面板刷新/目标与动作选择/`battleHitPreview`、`debugCreatureDetect` 等；均不消费真实随机数、不写世界状态。
- **原子阻断（明确原因、零副作用/完整回滚）**：超过两个 AI、同阵营玩家信息交换、条件 367/464/401 等未实现分支、远程 AI 弹药/充能武器、复杂装备/容器与未支持掉落链、未支持 BattleMove 条件判定类型/失败数组/`ExitBattle` 传送链、多 AI 全角色 `HandleCombatResponse` 交换与玩家在多 AI 战斗中的单独退出、非战斗外未结算世界遭遇、活动战斗中的存档、活动战斗中的读档、损坏/版本不符/含 Battle 的存档、死亡或 GameOver 后保存；所有事务失败恢复完整世界快照与 RNG 游标。
- **尚未实现**：原版 `FlxSave` 完整字段与 AS3 存档二进制兼容（端口为版本化 JSON 存档）、原版菜单存档/读档 UI（当前通过 WorldSession 事务与调试 API 验证）、原版 SWF 像素级战斗 UI/角色造型、复杂物品/装备响应、AI 天气暴露/搜刮存放/商店、完整遭遇触发与补货、未支持容器与复杂战利品链、多 AI 全角色动作交换与玩家多 AI 退出、AI 复杂护甲/装备条件效果/叠加结算、非致死特殊 BattleMove 全量（含 `142 ExitBattle` 传送链）。
- **与 AS3 仍有差异**：端口在战斗中存档直接原子阻断而原版 `SaveGame` 会保存部分非 Battle 状态（端口按任务要求避免部分存档）；端口 `LoadGame` 从版本化 JSON 快照精确恢复且拒绝含 Battle/GameOver 的存档，原版 `LoadGame` 通过 `PlayState` 分阶段重建且不持久化 Battle；端口多 AI 单角色退出/死亡保持剩余战场，原版 `Battle.HandleCombatResponse` 仅在全活跃战斗者满足 500/`ExitBattle` 条件时统一清理；端口玩家死亡 `causeOfDeath` 合并致命描述、GameOver 角色最终造型未渲染；端口 AI 同阵营 `ExchangeFactionInfo` 只更新 `DataSet.m_dictFactions` 外层阵营键（1..14）并保留 faction 0 内层键；端口 `EquipBestWeapon` 的 `pairRange`/条件 151 重算与模板 2 复杂装备仍保守阻断；部分失败/溢出按原子回滚而非原版残留物品。
- **未来风险**：原版存档格式与外部/旧存档兼容性未验证；未支持条件/装备/容器分支在真实遭遇中可能被原子阻断；多 AI 全角色响应与复杂战斗行动尚未闭环；端口存档依赖浏览器 localStorage 容量与可用性（写入失败已回滚但容量上限未压测）；跨版本 `portSaveVersion` 迁移未实现；测试依赖固定随机序列与本地 Chrome/Chromium，真实 SWF 逐帧 parity 仍需人工/运行时采样确认。

## 阶段十九至三十审核修复（问题 01–05，当前有效边界）

本轮按 `COMBAT-STAGES-19-30-FIX.md` 修复 01–05；以下为当前权威边界，早期阶段摘要中“玩家 leader 未保存 / 接触一律阻断 / 死亡尚未启用 / 存档不含探索”等描述已被本节更新。完整测试总数更新为 **58 文件 / 249 项**（第一轮新增 6 个文件 / 17 项，第二轮新增 4 个文件 / 11 项）。

### 01 · 自然接触进入战斗、玩家领导力与 AI 装备
- **自然玩家接触**：玩家真实点击相邻可通行格并移动后，`movePlayer` 先完成真实移动、AP、疲劳、气味、状态与 `encounterCheck(target)`；`encounterCheck` 对同格真实生物先检查专属遭遇 `findNaturalExclusiveEncounter`（按 AS3 `Encounter.PreconditionsOK(player)` 核对玩家条件），再懒实例化 AI 装备 `ensureNaturalAIEquipment`（模板 1/2 受支持；成功一次后清 `equipmentUnresolved/startingTreasureUnresolved`，失败原子恢复并给出含 `EquipBestWeapon` 的原因），最后 `createBattleAtCurrentHex()` 创建真实 Battle。专属遭遇/装备失败/不可通行格保持原子阻断且不生成 Battle。
- **AI 主动接触**：`planTurn` 允许 AI 移动到玩家格并在到达玩家格时停止；`endTurn` 在 `plan.steps.some(step.to === currentHex)` 时调用 `encounterCheck(currentHex,true)`，若创建 Battle 则立即返回，不继续执行 `endDMTurn`。
- **玩家领导力**：`WorldSession` 构造时以 `Math.random()` 生成 `playerLeader`（对应 `Creature.as:351` 的 `m_fLeader = Math.random()`），随快照、存档与读档恢复；`world-screen` 暴露 `player.leader` 与顶层 `playerLeader`。不再写死或保持未解析；旧测试中“leader 未确认”分支通过 `debugBattleSetLeader(null, ...)` 显式清空后继续覆盖。
- **顺序与 90.40**：保留攻击/混合平手原子回滚（`同 order 平手顺序未解决`）；当双方都是非攻击移动时（例如自然远距离对局玩家 `90.107/90.108/90.88` 与 AI `90.28/90.30` 同为 order 0.5），按 `battle.combatants` 顺序（leader 降序）确定性执行并在结果记录 `orderTie:{actors,resolvedBy:'combatant-order',order}`，不伪造攻击顺序。支持 AI `90.40 爬起来`（无配对条件，自身条件 `-143/155`、疲劳 1、order 0.25），避免 `90.30` 自绊倒 143 后下一回合被未支持动作阻断。
- **自然退出与地图操作**：自然对局 `90.107` 非致死回合保持战斗开启；`90.104` 退出关闭战场并清空 `battleEntry/blocked`，面板按既有测试保持只读摘要（用 `mainMap` 地图按钮关闭）；之后地图移动正常。世界 AI 的简单定时条件（无 stackable/effects/idNext，如战斗后 340）在 `CreatureWorld.endTurn` 按 `gameNowMs` 到期移除，`planTurn` 不再因这类简单到期条件阻断整回合；复杂定时条件仍阻断。
- **测试**：新增 `test/combat-natural-contact.test.mjs`（6 项）覆盖自然玩家接触、自然玩家 leader 生命周期、专属遭遇阻断、装备失败恢复未解析标志、不可通行格、AI 主动接触；新增 `test/combat-end-to-end.test.mjs`（1 项）从正常开局 + 邻格条件夹具（不写装备/leader/距离/结果/抽签）经真实点击接触、真实面板确认生产随机流、非致死回合、90.104 退出、关闭面板与地图移动。

### 02 · UI 生产随机流与回滚重试
- `WorldSession` 使用 `makeTurnRng(() => Math.random())` 建立持久可回放 `combatRng`；`battle-response`、`battle-exchange`、`endDMTurn` 与内部动作共享同一视图/有序流。UI 未显式注入 `battleUiRolls` 时调用 `confirmBattleResponse(moveId)` 使用生产流；显式测试序列仍走 `makeArrayRng`，耗尽时抛出 `测试随机序列耗尽: 需要第 N 个抽签，仅提供 M 个`，不再用固定 0.5 掩盖。
- 回滚恢复 RNG 游标但保留已抽 tape，重试复用已抽结果；`effectiveDraws` 计入共享流根 `drawCount` 增量，修复嵌套事务回滚后外层 `rngDraws` 归零。`CombatWorldSnapshot` 增加 `pointerConditions`（饥饿/口渴/休息/负重/体温/血液/疼痛/感染/道德）捕获/恢复，保证失败重试与直接成功一致。
- 打开面板、切换目标、预览不消耗生产随机数；真实确认仅结算一次。固定种子 `second-action-fail`/`end-turn-fail` 失败重试与直接成功的 checkpoint、下一抽签、源调用次数一致。
- **测试**：新增 `test/combat-production-rng.test.mjs`（3 项）覆盖真实点击无注入确认、严格耗尽回滚、固定种子失败重试对照。

### 03 · 致命伤害自动死亡结算
- `runCombatTransactionPlayerAttack` / `runCombatTransactionAIAttack` / `runCombatTransactionExchange` / `runCombatTransactionCombatResponse` / `runCombatTransactionEndDMTurn` 在实际伤害后检测目标致命条件或 `blood<=0`，接入既有 `applyAIDeathSettlement` / `applyPlayerDeathSettlement`（`drop-fail`、`save-delete-fail` 故障注入）；死亡后跳过剩余动作、不追加 236、不执行多余 `EndDMTurn`/回合推进，玩家死亡自动进入 GameOver 且删除存档一次；AI 死亡从地图/战场移除、尸体/携带物掉落一次、关闭战斗后玩家 376/战后条件清理。
- 死亡事务与伤害、库存、地面、时间、随机流、存档原始字节处于同一回滚边界；捕获/恢复 `unsupportedBefore`、`engineUnsupported`（`WorldHost.captureUnsupported/restoreUnsupported`）避免回滚泄漏“玩家死亡已发生”等记录。无法可靠结算的分支保留阻断。
- **测试**：新增 `test/combat-lethal-attacks.test.mjs`（3 项）从存活 AI/玩家实际攻击触发 AI 死亡掉落/玩家 GameOver、故障回滚含存档字节、Response 致死关闭战斗不重复 236/掉落。

### 04 · 探索与搜刮读档恢复
- `PortSaveGameV1` 保持版本 1 但扩展必填 `map:{name,width,height,codes}`；快照新增/持久化 `exploredTiles`、`tileScavenge`（`bScavenged/lastUpdateHour/siteUids/site/ground`）、`skills/traits/knownRecipeIds/startHex/playerLeader/pointerConditions/engineUnsupported`。旧 v1 缺少地图/探索/搜刮字段会被明确拒绝（例如“存档缺少地图身份/地形状态”“旧版或不完整存档缺少探索状态”），不做静默部分恢复。
- `load-game` 预检校验地图名/尺寸/地形码、`currentHex`、leader、visible/explored、搜刮 `siteUids` 引用、`meta.knownRecipeIds` 配方存在且与快照一致、messages/unsupported 结构；apply 先恢复地图地形再恢复快照/meta/messages；validate 比较 snapshot/map/meta/messages；rollback 恢复 `mapBefore/snapshotBefore/messages/unsupported`、原始存档与派生属性。重复读档幂等，不提前刷新/重复生成/丢失搜刮物。
- 新增只读 `debugMapAudit()` 与 `debugCharacterMetadata()` 供独立读取逐格探索/搜刮/角色元数据；`debugTeleportPlayerForTest(x,y)` 仅测试夹具用于布置不可通行邻格负向场景。完整地图只在 save/load 持久化，不复制进每个战斗子事务。
- **测试**：新增 `test/save-restore-exploration.test.mjs`（3 项）覆盖同页移动后读档、刷新到不同随机地图后读档恢复原地图、搜刮前后存读档与重复读档幂等。

### 05 · 读档失败完整回滚角色元数据
- 读档提交前验证坐标、元数据、物品与引用；apply 修改的 `skills/traits/knownRecipeIds/startHex` 与派生属性、宿主对象、世界、消息、`unsupported`、原始存档字节在 `apply-throw`/`validate-fail` 下完整恢复。失败后仍可移动并再次读取有效存档。
- **测试**：新增 `test/save-restore-metadata.test.mjs`（1 项）用两个元数据不同角色验证正常读档、损坏坐标拒绝、apply-throw/validate-fail 不泄漏 `skills/traits/knownRecipeIds/startHex/stats/derivedStats` 与存档字节。

### 验证结果
- `npm run build` 成功；`npm test` 238/238 通过（268.1s，0 失败/跳过）；`npm run test:full:fast` 238/238 通过（54 文件，200.6s）；`npm run test:fast` 5/5 通过（11.2s）；`npm run test:infra` 全部通过；`PIXI_TEST_LEGACY=1` 真实渲染 11 个文件（combat-ui/response/ai-death/player-death/save + 6 个新增套件）38/38 通过（146.5s）；`git diff --check -- tools/pixi-port` 无问题。

### 仍存在限制
- 多 AI 全角色 `HandleCombatResponse` 交换、战斗中存读档、菜单存档/读档 UI、原版二进制存档兼容、复杂装备/护甲/容器与未支持 BattleMove（如 `142 ExitBattle` 传送、`90.22` 以外的特殊条件）仍不在本次扩展范围，继续原子阻断并给出原因。
- AI `90.40` 仅作为受支持移动结算（无配对条件、自身 `-143/155`）；玩家 90.40 仍不在 `supportedPlayerMoves`。自然对局中 AI 可随机追击；条件 500 到期后若 AI 与玩家同格，`EndDMTurn` 的 `encounterCheck` 可能合法地再次触发战斗。
- 自然对局端到端测试使用条件夹具布置邻格模板 1 生物并固定世界种子；不写装备、leader、距离、行动结果或确认抽签数组，但并非从零随机遭遇开始的完整长局。
- 生产随机流为可回放 `combatRng` 而非原版 Flash 的逐次全局 `Math.random` 序列；显式测试序列严格耗尽。

## 阶段十九至三十第二轮审核修复（R2-01–R2-05，当前有效边界）

本轮按 `COMBAT-STAGES-19-30-FIX-R2.md` 完成 R2-01–R2-05；保留上一轮生产随机流、玩家领导力、AI 装备、直接攻击死亡、探索/搜刮恢复与元数据回滚。完整测试总数更新为 **58 文件 / 249 项**（新增 4 个浏览器测试文件 / 11 项：`combat-r2-default-moves` 2、`combat-r2-contact` 6、`combat-r2-death` 2、`save-restore-r2-validation` 1）。

### R2-01 · 默认条件战斗面板与四个动作
- `src/battle-runtime.ts` 统一 `SUPPORTED_PLAYER_MOVE_IDS`、`SUPPORTED_AI_MOVE_IDS`、`isSupportedPlayerMove`、`isSupportedAIMove`、`isSupportedMovementMove`；`world-screen.ts` 面板过滤、`world-session.ts` 交换/移动预检与执行共用同一支持范围。补齐玩家 `90.70 等待`、`90.50 没有方向的撤退`、`90.34 寻找`、`90.32 寻找掩体`，并保留/接入已有 `90.36 沿着掩体前进`、`90.38 潜行撤退` 与 AI `90.22 潜行前进` 等受支持动作。
- `90.70` 真实推进战斗回合（AI 抽签、EndDMTurn 0.01h、turns+1）；`90.32` 应用 `137/98/339/738` 且 137 持久、actor.cover 与 battle.cover 同步；`90.34` 应用 141；`90.50` 成功经 `CheckRetreat` 判定后 `142 ExitBattle=0` 清理退出者与剩余者（376、移除 `bRemovePostCombat`/506、清空动作、传送 ring1 可通行邻格并消耗 draw、关闭战场/清 blocked 与 battleEntry），失败保留战场并应用 `-137/147/155→98/737` 与 `209/138/159` 失败配对。条件 142 `bPermanent=1` 按 `PlayerCondition.ApplyConditionEffects` 不进入 `aCurrentStates`，由 `usConditionsApplied` 的 `effect:'exit-battle'` 记录验证。
- 依据：`data/battlemoves.xml` 90.70/90.50/90.34/90.32/90.36/90.38/90.22，`src/Battle.as:230,335-461`、`src/CombatPair.as`、`src/AICreature.as:506`、`src/PlayerCondition.as:220-238`、`data/conditions.xml` 142。
- 测试：`test/combat-r2-default-moves.test.mjs`（2 项）使用种子 2026/42、仅布置邻格模板 1 的默认条件真实点击面板，验证四动作、打开/切换/预览零 RNG 与只读、连续等待/掩体/搜索、可复现成功撤退后关闭面板地图移动与结束回合；另测 90.50 失败分支。`test/combat-r2-contact.test.mjs` 验证自然发现后四动作仍可操作。

### R2-02 · 默认 AI 发现玩家不再阻断
- `src/creature-world.ts` `planTurn` 按 `AICreature.as:876-1150` 实现 `DM.Rand(RAND_MID)` 抽签、同阵营/正负声望/敌对计数、目标评分（玩家士气或 AI 条件 151 下的玩家模式士气、玩家看不见 -1、距离修正）、`moraleSituHidden - targetScore >= 0` 决定接近/同格 engaging 或 flee（`stepToward` 反向，必要时随机邻格）；367/464 按 AS3 过滤其他 AI 并按玩家 136/461/睡眠条件决定特殊目标；删除“发现敌对玩家即阻断”和“可见玩家专属遭遇即阻断”。默认结束回合时 AI 真实走到玩家格并进入可操作战斗，时间/回合/AP/气味/装备/战场只结算一次。
- 负向：未发现（高 detectionLevel 且无追踪条件）、464 忽略清醒玩家、不可通行邻格点击拒绝均不进入战斗、不留全局阻断。
- 测试：`test/combat-r2-contact.test.mjs`（6 项含 R2-03）；旧 `test/creature-ai.test.mjs` 两处“发现即阻断/预检零状态变化”断言按 R2-02 更新为新行为并保留 AP/时间/装备/条件/睡眠覆盖；旧 `test/combat-preflight.test.mjs` 真实接触测试同步验证真实 Battle 与重复调用幂等。

### R2-03 · 接触失败事务回滚
- `WorldSession.encounterCheck` 接受可选 rng 并返回 `EncounterCheckOutcome.contactFailure`；专属遭遇、装备失败、战场创建失败都成为可恢复的接触失败。`movePlayer` 捕获完整世界快照/存档原始字节/消息/unsupported/RNG，移动后发现失败恢复位置、AP、疲劳、奔跑储备、气味、视野、探索、相机、条件、AI 坐标与装备、遭遇队列、战场、时间与随机游标，返回 `rejected`（`reason:'unsupported-contact'`）并保留诊断消息，不留下无入口 blocked。`endTurn`/`stepAutoTurnOnce` 对 AI 主动移动接触失败整回合回滚并恢复 RNG 游标。
- 装备与战场距离/掩体/地面抽签使用传入 rng（不再直接 `Math.random`），固定生产种子与显式 rolls 均可回放。
- 测试：`test/combat-r2-contact.test.mjs` 覆盖模板 3 装备拒绝、模板 2 专属遭遇 1328、3 个 AI 装备生成后战场创建失败、AI 主动移动进入玩家格失败与同 rolls 重放、种子回放装备/距离一致；旧 `test/combat-natural-contact.test.mjs` 两处失败场景断言改为 rejected/完整回滚并验证后续合法移动。

### R2-04 · 回合末失血死亡完整响应
- `BattleEndDmTurnSummary` 增加可选 `playerDeath/aiDeath`；`runCombatTransactionCombatResponse` 区分行动中直接死亡（hours=0、不推进）与 EndDMTurn 死亡（hours=0.01、turns+1、roundsAfter=null、已排队 236 但 `encounterApplied=null` 丢弃）；外层 validate 校验死亡标记、AI 移除/尸体/掉落唯一、战斗关闭、时间/回合与 236 队列，保留严格校验。玩家死亡只生成一次 GameStats/死因/GameOver/存档清理；AI 死亡只移除一次。
- 回滚补强：`CombatWorldSnapshot` 新增 `weatherLast`（`WeatherSim.last`）与 `unsupportedWorld` 捕获/恢复；移除持久 `unmodeledFieldsNoted` 缓存，使故障重试与直接成功产生相同世界、诊断、存档字节与抽签。
- 测试：`test/combat-r2-death.test.mjs`（2 项）使用伤口/初始血量条件夹具覆盖玩家与 AI 回合末失血完整响应、`save-delete-fail`/`drop-fail`/`validate-fail` 回滚世界与原始存档字节、GameOver/存档清理/掉落唯一、重试结果与独立直接成功逐字段一致。

### R2-05 · 损坏存档读档前校验
- `validateSnapshotRestoration` 校验 `visibleTiles` 索引集合与 `exploredState===0` 集合双向完全相等（拒绝重复、遗漏、越界）；`validateLoadMeta` 新增 `validateSkillTraitMeta`（创建列表存在性、组别、重复、冲突表 0/1/2/3/11↔4/7/8/9/6、点数预算）并校验元数据/快照一致；`validateInventoryRaw` 校验 UID 唯一与 `state.uid`、父子/组件双向、槽位与层级、unplaced、ground/site/availCamp 根容器、tileCamps/campHomeHex/campKnownIndices/campMarkers、循环、无归属、nextUid、possessApplied 与 scavenge `siteUids`。损坏数据在写入当前世界前拒绝并指出具体字段或 UID，原世界与原始存档字节不变。
- 测试：`test/save-restore-r2-validation.test.mjs`（1 项 20 个独立坏档用例：R2 四例 + 不存在特质/技能类别互换/重复/冲突/预算 + 重复 UID/槽位/循环/组件/地面/站点/营地/unplaced/nextUid/搜刮引用），随后成功读取合法存档；保留 `test/save-restore-metadata.test.mjs` 跨角色与 apply/validate 回滚覆盖。

### 验证与剩余限制
- 完整验证：`npm run build` 成功；`npm run test:full:fast` 249/249 通过（58 文件、0 失败、0 跳过，约 214.9s）；`npm test` 249/249 通过（0 失败、0 跳过，294.6s）；`npm run test:fast` 5/5 通过（6.2s）；`npm run test:infra` 5/5 自检通过；`PIXI_TEST_LEGACY=1` 真实渲染关键路径（含本轮新增测试）28/28 通过（0 失败、0 跳过，132.4s）；`git diff --check -- tools/pixi-port` 无问题。
- 证据区分：正常开局 + 仅邻格模板 1 布置证明默认接触与面板流程；90.50 失败分支、90.36/90.38、R2-04 伤口/血量、R2-05 坏档为显式条件/夹具测试；R2-03 失败场景使用明确失败接触（模板 3/模板 2/3 AI/不支持接触）并验证原子回滚；真实渲染结果来自关闭测试加速的 `PIXI_TEST_LEGACY=1` 重跑。
- 剩余限制：仍不扩展多 AI 全角色 `HandleCombatResponse` 交换、复杂装备/护甲/容器、原版二进制存档兼容、原版 SWF 像素级战斗 UI 或菜单存读档 UI；`90.38` 仍受原版可见/前置条件约束，未满足时明确拒绝；AI 默认决策仅按当前受测规则结算，不强制追击或固定侦测；未支持动作/条件继续原子阻断并给出原因；自然流程未从零随机长局跑到终局，相关范围以固定种子/夹具如实标注。


## 阶段十九至三十第三轮审核修复（R3-01–R3-05，当前有效边界）

本轮按 `COMBAT-STAGES-19-30-FIX-R3.md` 修复 R3-01–R3-05；以下为当前权威边界，早期阶段摘要中“同权重选招阻断 / 寻找后配对视野不同步 / 旁观者参与撤退清理 / 失败接触消耗生产随机数 / 重复归属坏档可提交”等描述已被本节更新。完整测试总数更新为 **63 文件 / 259 项**（新增 5 个浏览器测试文件 / 10 项：`combat-r3-search-sight` 3、`combat-r3-retreat-bystanders` 2、`combat-r3-production-rng` 2、`combat-r3-default-seed-sweep` 1、`save-restore-r3-validation` 2；另更新 `combat-ai-selection` 与 `combat-exchange-order` 各 1 项旧断言）。

### R3-01 · AI 同权重选招与同序行动交换
- **修复前**：`chooseFrom` 将重复优先级视为错误，`approach/offense 候选池存在相同优先级 0.4，排序不确定` 使种子 1/3/8 首回合或接近后的玩家动作全部回滚；同 `fOrder` 双方行动直接回滚。
- **修复后**：`src/ai-battle.ts` 保留每个合法候选及权重，按排序后累计权重和一次 `RAND_HIGH` 选招，允许同权重候选；零总权重、全部不可用仍原子拒绝。`src/world-session.ts` 将候选 `m_fPriority` 与执行顺序 `m_fOrder` 分离；同 `fOrder` 按 `battle.combatants`（leader 降序）稳定执行并记录 `orderTie.resolvedBy='combatant-order'`，保留 `runCombatTransactionOrderAudit` 的平手诊断与未确认领导力抽签前拒绝。
- **AS3/XML 依据**：`src/Battle.as:478-490`（`SortMoves`）、`src/AICreature.as:506,852-874`（`GetBattleMove2/GetRandomMove`）、`src/Battle.as:230-282`（排序/移除队列）、`data/battlemoves.xml`。
- **差异**：同值 `fOrder` 的最终运行时顺序无法从源码完全确定，端口采用可重复的 `battle.combatants` 顺序并显式记录，仍待原版运行验证；不假定玩家永远先手。
- **测试**：`test/combat-ai-selection.test.mjs`（同权重两个候选均可被选中、不同权重边界、零总权重/全不可用）；`test/combat-exchange-order.test.mjs`（双方 `fOrder=0.75` 提交、`orderTie`/首动作/双方动作、未确认领导力拒绝）。

### R3-02 · 寻找、双向视野、AI 条件 141 与 90.47 多段攻击
- **修复前**：种子 2026 两次寻找后 `debugCreatureDetect=true`，但战斗配对 `themSpotted/usSpotted` 仍为 `false`，距离 1 时 `90.33/90.41` 以 `sight` 拒绝；种子 6 AI 寻找后条件 141 阻断回合。
- **修复后**：`WorldSession` 新增只读 `actorCanSeeActor/effectivePairSight/cloneBattleWithEffectiveSight`，打开/切换/预览面板不写世界、不抽随机；`syncBattlePairSight` 在可回滚结算内缓存视野；`resetUsSpottedForActor` 按 `CombatPair.ResetUsSpotted` 语义重置 `UsSpotted`。按 AS3 `CombatPair` getter 语义，未发现时重算、发现后保持到显式重置，正反配对一致且保留单向发现可能。缓存写入忽略瞬时移动可见性条件 `[98,737,738,739]`，避免在 `EndDMTurn` 前错误锁存 `true`。条件 141 每层 -0.125、持续 0.05h、支持叠加/刷新计时/到期/属性重算/退出清理；`conditionCountMap` 保留重复层数，AI 141 不再阻断回合。为让进入射程后的种子继续结算，支持 AI `90.47` 多段结果（`BattleAIAttackHit`/`attacks`、pair 140 的 1–3 次攻击概率、重复 Discharge 允许），由种子 1/3/6 的实际 90.47 交换覆盖。
- **AS3/XML 依据**：`src/CombatPair.as:439-468,509-520`、`src/Creature.as:1542`、`src/PlayerCondition.as:141-189,220-248`、`data/conditions.xml:3259-3280`、`data/battlemoves.xml` 90.47；新增 `debugResetUsSpotted` 测试/诊断接口。
- **测试**：`test/combat-r3-search-sight.test.mjs` 3 项覆盖种子 2026 两次寻找后实际侦测与双方配对同步、攻击仍受武器/范围限制；141 叠加/刷新/到期/视野重置与失败重试；种子 6 AI 寻找应用可叠加 141 且 0.05h 后到期。

### R3-03 · 撤退只校验本场参战者
- **修复前**：撤退退出清理遍历整个 `this.ai.creatures`，未参战旁观者被要求获得条件 376，导致“撤退退出后 AI 2 未获得条件 376”回滚。
- **修复后**：按 AS3 `src/Battle.as:200-229,322-334`、`src/Creature.as:1628-1654`、`src/DM.as:474-506`，只对本场战斗退出前成员和实际清理记录验证/清理；旁观者不获得 376/506、不改位置和条件。
- **测试**：`test/combat-r3-retreat-bystanders.test.mjs` 2 项覆盖 0/1/2 个旁观者时真实点击撤退成功、关闭战场/面板、玩家落点、下一合法地图移动与结束回合；固定抽签失败分支保留战场且不清理旁观者，随后固定抽签成功仍正确收尾。

### R3-04 · 失败接触不改变后续生产随机结果
- **修复前**：每次地图/自动回合操作把 `Math.random` 包装成临时 `TurnRng` 后丢弃；失败的 A 格接触虽回滚状态却消耗生产随机数，使 B 格战斗的装备、距离、掩体、地面和首回合结果随 A 失败次数变化；`updateCampItems`、`onMoveTimeDegrade`、触发器和可见性搜寻抽签还直接使用 `Math.random`。
- **修复后**：按 `src/creature-world.ts:160-219` 与现有战斗随机流，`WorldSession` 使用共享可回放 `productionTape` 与 `makeRngView`，生产操作（地图移动、AI 主动接触、自动回合、触发器、装备/战场初始化、营地更新、时间衰减、可见性搜寻）共享同一有效序列；成功提交调用 `commit` 丢弃已提交前缀，失败保留缓存供重试复用；显式测试随机流保持隔离并保留 `makeArrayRng` 耗尽检查。修复 `updateCampItems` 的 rng 传递链（`world-session.ts`→`world-core.ts`→`game-state.ts`→`camps.ts`）。
- **测试**：`test/combat-r3-production-rng.test.mjs` 2 项覆盖 A 格被拒 0/1/2 次后 B 格战场状态与首回合逐字段一致（诊断消息单独比较）；模板 3 先实际抽签后失败，重试复用已抽结果并与无失败基线一致；`test/creature-ai.test.mjs` 与 `test/combat-r2-contact.test.mjs` 继续通过显式随机流断言。

### R3-05 · 物品重复归属和混合循环
- **修复前**：损坏存档可同时声明已装备槽位与 `unplaced`，或让 `parentUid/contents` 与 `componentOf/components` 形成混合循环，读档仍返回 `committed`。
- **修复后**：`validateInventoryRaw` 按 `src/inventory.ts` 真实库存规则，将槽位、父容器、组件宿主、未放置状态和合法根节点放入统一归属关系，按 `componentOf` 优先否则 `parentUid` 的同一 owner 边检查循环与可达性；在应用前拒绝重复归属和混合循环并指出冲突 UID/字段，同时保留合法营地、地面、站点、嵌套容器与组件结构。保留 R2 坏档校验；`inventory.ts checkInvariants` 未改动。
- **测试**：`test/save-restore-r3-validation.test.mjs` 2 项覆盖已装备+`unplaced` 冲突、两件与三件混合父容器/组件循环在应用前拒绝并比较世界/角色/库存/原始存档字节不变，随后正常加载有效存档并验证合法嵌套容器与组件保存/恢复往返。

### 种子连续操作复测（真实地图接触 + 真实面板确认，20 回合上限）

| 种子 | 完成回合 | 实际攻防与结束原因 |
| ---: | ---: | --- |
| 1 | 3 | 距离 2→1；第 3 回合玩家 `90.33` 与 AI `90.47` 真实攻防；第 4 回合全部 `BattleMove` 不可用、AI 无法选招，`all-rollback` |
| 2 | 13 | 第 9 回合距离 1，第 10–13 回合真实攻防（AI/玩家 `90.33`）；GameOver |
| 3 | 6 | 第 5 回合距离 0，第 6 回合玩家 `90.33` 与 AI `90.47` 真实攻防；第 7 回合 AI 无法选招，`all-rollback` |
| 4 | 14 | 第 14 回合距离 1；第 15 回合 AI 选招 `90.39` 尚未结算，事务回滚 |
| 5 | 12 | 第 9 回合距离 1，第 10–12 回合真实攻防；GameOver |
| 6 | 4 | 第 3 回合距离 1，第 4 回合玩家 `90.34` 与 AI `90.47` 真实攻防；第 5 回合 AI 无法选招，`all-rollback` |
| 7 | 10 | 第 8 回合距离 0，第 9 回合玩家/AI `90.33` 攻防，第 10 回合 AI `90.33` 攻击；GameOver |
| 8 | 5 | 第 3 回合距离 0，第 4–5 回合真实攻防；GameOver |
| 42 | 15 | 第 12 回合距离 0，第 13–15 回合真实攻防；GameOver |
| 2026 | 11 | 第 11 回合距离 0；该记录未出现 `attack` 字段，随后进入 GameOver |

### 验证与剩余限制
- 完整验证：`npm run build` 成功；`npm run test:full:fast` **259/259** 通过（63 文件、0 失败、0 跳过，约 245.4s）；`npm test` **259/259** 通过（0 失败、0 跳过，288.8s）；`npm run test:fast` **5/5** 通过（6.5s）；`npm run test:infra` **5/5** 自检通过；`PIXI_TEST_LEGACY=1` 真实渲染 15 个文件 **44/44** 通过（含 5 个 R3 新文件、4 个 R2 关键文件和 6 个战斗关键路径，0 失败、0 跳过，254.5s）；`git diff --check -- tools/pixi-port` 无问题。
- 证据区分：种子复测使用正常开局、仅布置邻格模板 1 生物和真实地图/面板点击；R3-01 同权重/不同权重选招、R3-02 条件 141/失败重试、R3-03 固定抽签失败、R3-04 模板 3 抽签后失败、R3-05 坏档为显式条件/故障/夹具测试；真实渲染结果来自 `PIXI_TEST_LEGACY=1` 关闭测试加速后的重跑。
- 剩余限制：种子 1/3/6 在 AI 使用 `90.47` 后，下一回合因 AI 条件 `144`（恢复中，0.011h）使全部 `BattleMove` 不可用，而当前交换未实现“AI 无可用动作时仅玩家行动/跳过”分支，故以 `全部 BattleMove 不可用，AI 无法选招` 停止；种子 4 在第 15 回合因 AI 选择 `90.39` 尚未结算而回滚；`90.39` 等其他特殊 AI 招式仍明确阻断；`combatExchangePreflight` 仍只支持单 AI 交换；同值 `fOrder` 的运行时顺序仍待原版验证；`syncBattlePairSight` 对瞬时移动条件 `[98,737,738,739]` 的忽略是明确差异；本轮不扩展多 AI 全行动交换或原版存档格式。

## 阶段十九至三十第四轮审核修复（R4-01–R4-06，第四轮历史基线；当前有效边界见第五轮）

本轮按 `COMBAT-STAGES-19-30-FIX-R4.md` 修复 R4-01–R4-06；以下为当前权威边界。完整测试总数更新为 **68 文件 / 272 项**（新增 5 个浏览器测试文件 / 12 项：`combat-r4-01-no-action` 3、`combat-r4-02-pounce` 4、`combat-r4-03-retreat-landing` 3、`combat-r4-04-retreat-rng` 1、`combat-r4-06-victory-loot-save` 1；`combat-r3-default-seed-sweep` 由 1 项扩展为 2 项；另更新 `combat-round-loop`、`combat-special-conditions` 断言与 `world-screen.ts` 面板布局）。`test-infra/run-shards.mjs` 预期 272 项，`categories.json`/`weights.json` 已同步。

### R4-01 · AI 条件 144 恢复期间空行动
- **修复前**：条件 144 使全部 BattleMove 不可用，`validateAISelectionContext` 以“全部 BattleMove 不可用，AI 无法选招”拒绝；外层响应回滚，时间和条件不推进。
- **修复后**：按 AS3 `src/AICreature.as:532-564,842-850`、`src/Battle.as:250-282`、`src/PlayerCondition.as:141-189`、`data/battlemoves.xml:861`、`data/conditions.xml:3328`，区分规则允许 `m_objMove=null` 与配置损坏/未知条件/未支持分支/装备未初始化/筛选错误。`selectAIMove` 返回 `moveId:null`、`moveName:'无行动'`、`moveOrder:0.5`、`movePriority:0`、`moveChanceType:[0,0,0]`、`noAction:{reason,conditions,targetConditions,availableMoves,unavailable}`；`validateAISelectionContext` 仅保留 `movesEffective.length===0`/`disableAllMoves` 等真实拒绝。交换记录 `skipped:{actorId,moveId:null,noAction:true,reason,conditions}`，`actions` 仅玩家动作；仍执行玩家行动、`EndDMTurn` 0.01h、回合/条件更新与回合末检查；AI 无虚构攻击、伤口、弹药、耐久或动作疲劳。
- **验证**：144 持续 0.011h，两次 0.01h 响应后到期，第三次响应恢复 AI 选招；双方受限但玩家可等待仍单次推进；无效配置/缺失 actor/故障注入拒绝或回滚且不重复扣资源。测试 `test/combat-r4-01-no-action.test.mjs`（3 项）；种子 1/3/6 已越过原阻断点。

### R4-02 · AI 90.39 扑倒目标
- **修复前**：AI 选中 90.39 后在阶段二十四交换中因未结算回滚。
- **修复后**：按 `data/battlemoves.xml:946`、`data/conditions.xml` 152/137/155/737/144/138/491、AS3 `src/BattleMove.as:139-295`、`src/CombatPair.as`、`src/Creature.as` `KnockDown`，加入 AI `90.39`（并补齐 `90.46` 分派）、玩家 `90.40 爬起来`、配对 `change-range/change-range-all`（138/139/209）与 `KnockDown`（152→143/147）。成功/失败均应用行动者 `152,-137,155,737`；成功额外对目标应用 `152,144` 并产生 143/147；138 将距离降至下限 0，归零时跨阵营移除双方 137 并同步反向配对；491 更新声望并添加 504；疲劳按实际 `fFatigue * fatigueModifier`。AI 用 `90.40` 起身；玩家战斗内 143 持续到 `90.40` 或退出，`playerEndTurn` 仅在 `battle===null` 清理 143；144 到期后玩家可起身。`src/world-screen.ts` 战斗面板按钮列数改为按数量均分两列，确保新增 90.40 后确认按钮仍在可视布局内。
- **验证**：`test/combat-r4-02-pounce.test.mjs`（4 项）覆盖成功/失败、击倒、距离下限 0 与反向配对、声望/疲劳、下一回合恢复、目标不可见 `sight`、超距 `pair-range`、第二动作失败整轮回滚、同 `fOrder` 顺序。距离下限用例通过隔离调试接口 `skipAvailabilityCheck:true`；正常 90.39 选中/执行由生产选招和响应事务覆盖。旧 `combat-round-loop`/`combat-special-conditions` 断言按战斗内 143 持续与 90.40 起身更新。

### R4-03 · 撤退落点后续遭遇
- **修复前**：撤退只做位置对齐，落点已有未参战生物时未立即遭遇，下一回合同格阻断绕过装备初始化。
- **修复后**：按 AS3 `src/Creature.as:1628-1654`、`src/DM.as:474-508`，新增 `BattleLastMovement.exitBattle.landingEncounter`；撤退传送后以事务随机源调用 `encounterCheck(currentHex,false,true,draw,{skipWorldTriggers:true})`。空地落点记录 `{contactFailure:false,battleCreated:false,encounterId:0,blockedKind:null,battleActorIds:[]}`，可继续地图移动/结束回合；受支持敌人落点立即创建新战场并仅初始化一次装备（模板 1 模式 7/距离 1），旧战场关闭、旧 AI 保留战后 98/376，新 AI 不继承旧战后条件/376，旧目标/配对/距离/队列不残留；专属遭遇 1328、模板 3 装备失败、三生物落点原子回滚并保留旧战场可操作。
- **第四轮历史差异与限制（已被第五轮 R5-02 修正）**：第四轮落点 `encounterCheck` 曾跳过世界触发器（`skipWorldTriggers:true`）；第五轮移除旁路，当前行为见下文第五轮章节；不支持落点仍不跳过占用格、不伪造装备。
- **验证**：`test/combat-r4-03-retreat-landing.test.mjs`（第四轮历史 3 项；第五轮 R5-01/R5-02/R5-03 扩展为 8 项，见下文第五轮章节）覆盖种子 42 A/B、双 AI C、种子 9 E、面板选择清理/目标切换、三类不支持落点回滚与旧战场重试。

### R4-04 · 撤退失败重试随机流与营地状态
- **修复前**：撤退的 `alignPlayerToHex` 未传事务随机源，嵌套 RNG 视图/包装未被识别为生产源；故障重试与直接成功的随机流、营地/库存和下一场战斗不同。
- **修复后**：新增 `src/rng-production.ts`（WeakSet 标记）；`makeTurnRng`/`makeRngView` 传播标记，`runCombatTransaction` 的 `counted` 继承标记，`isProductionRoll` 识别嵌套视图；撤退选格、营地生成、可见性/搜刮、时间磨损、触发器、落点装备与新战场初始化共享同一外层事务随机流，失败保留已抽序列供重试，成功提交丢弃前缀；预览与显式测试随机流隔离。故障注入覆盖实际抽签后的 `end-turn-fail`、`apply-throw`、`validate-fail`。
- **验证**：`test/combat-r4-04-retreat-rng.test.mjs`（1 项）比较直接成功与三种故障重试：故障均回滚并恢复旧战场/世界/消息/存档原始字节；重试后的 `save.payload.snapshot`、原始存档字节、下一场战斗世界字段及首回合逐字段一致；撤退前/后/下一场生产调用数一致。保留 R3 普通地图接触 0/1/2 次失败重试测试。

### R4-05 · 种子回归有效性
- 重写 `test/combat-r3-default-seed-sweep.test.mjs`（2 项）：保留 10 个种子，正常开局、仅邻格模板 1、真实地图点击与真实面板 `90.33→90.36→90.34→90.70→90.50`，逐回合记录可用/尝试动作、AI 选招、顺序、距离、回合、条件、伤害与终止原因。无可用按钮、全部合法动作失败、面板不可达、状态/时间/日志未推进、事务序号复用、世界意外丢失、60 回合上限均失败；仅在验证真实死亡与 GameOver 后才记录死亡，不再接受 `all-rollback`。
- **实测**：10 个种子均合法 `gameover`，完成回合依次为 1=11、2=13、3=28、4=19、5=12、6=8、7=10、8=5、42=15、2026=11；致命条件分别为 197（1/2/6/8/42/2026）、176（3）、196（4/5/7）。独立真实面板死亡场景使用种子 8；玩家胜利独立场景见 R4-06，正常撤退独立场景见 R4-03。

### R4-06 · 玩家真实获胜、拾取与读档继续
- **路径**：正常角色开局种子 2026 + 玩家条件 25；仅邻格布置模板 1 狗人（条件 25、清醒）；仅用 `debugCreateItemForTest('21.3')` 生成菜刀放入槽 20 并真实切换攻击模式 8（近战、范围 1、切割 1.2）；真实地图点击、真实面板优先动作确认造成致命伤，不直接写死亡/血量/独立死亡接口。
- **结果**：32 回合后玩家以 `90.33` 击杀狗人；玩家存活、AI 从地图/战场移除、战场关闭、尸体 `nCorpseID=396`、七步结算顺序、`16.1` 狗人尸体掉落一次并归属地面容器、玩家获得 376；回合/时钟/日志/消息、菜刀耐久均核对。
- **拾取与存读档**：真实物品界面双击地面尸体，原地面容器移除该 UID、库存仅一份；拾取前/后 `debugSaveGame`，`debugLoadGameRaw` 恢复前者后可再次真实双击拾取，恢复后者及重复 `debugLoadGame` 不复制/不重复掉落/不复活/不重复结算；刷新页面重新开局后 `debugLoadGame` 恢复并真实结束回合推进时间/回合。菜单存读档 UI 仍未接入，使用既有调试事务入口；该路径为仅邻格布置 + 装备夹具验证。
- **验证**：`test/combat-r4-06-victory-loot-save.test.mjs`（1 项）。

### 验证与剩余限制
- `npm run build` 成功；`npm run test:full:fast` **272/272** 通过（68 文件、0 失败、0 跳过，281.1s）；`npm run test:fast` **5/5**（6.1s）；`npm run test:infra` 全部通过；`npm test` **272/272** 通过（0 失败、0 跳过，约 328.4s）；`PIXI_TEST_LEGACY=1` 真实渲染 ****23/23** 通过（10 个 r3/r4 文件、0 失败、0 跳过，约 169.1s）**；`git diff --check -- tools/pixi-port` 无问题。
- 证据区分（第四轮历史；第五轮已修正 R4-03 落点世界触发器与 R4-06 夹具性质）：种子扫描使用生产随机流与真实点击；R4-01/02/03/04 的隔离测试分别使用条件/固定抽签/故障/落点布置；R4-06 为仅邻格布置 + 武器及双方条件夹具（玩家条件 25、AI 条件 [25]）的真实面板胜利路径；真实渲染来自 `PIXI_TEST_LEGACY=1`。当前证据与计数见下文第五轮章节。
- 仍有限制：不扩展多 AI 全角色响应交换、原版二进制存档兼容、菜单存读档 UI 或原 SWF 像素级 UI；落点世界触发器未验证（`skipWorldTriggers:true`）；`90.46` 仅补齐分派/基础支持；默认 10 种子固定策略均以玩家死亡结束，玩家胜利/撤退由独立场景覆盖。

## 阶段十九至三十第五轮审核修复（R5-01–R5-04，第五轮历史边界；当前有效边界见第六轮）

本轮按 `COMBAT-STAGES-19-30-FIX-R5.md` 完成 R5-01–R5-04，保留 R2/R3/R4 的默认条件战斗、同权重选招、同序行动交换、144 恢复空行动、90.39 扑倒、90.40 起身、严格种子检查、死亡结算与读档校验。完整套件更新为 **68 文件 / 277 项**（R4-03 由 3 项扩展为 8 项，净增 5 项；新增 `test/victory-helpers.mjs` 为公共测试辅助，不是新测试文件；`test-infra/run-shards.mjs` 预期项数 272→277；`weights.json` 更新 R4-03=30000、R4-04=20000、R4-06=22000；`categories.json` 无需改动）。本轮没有新增 R5-04 正常条件胜利测试文件，也未用条件夹具冒充正常条件路径。

### R5-01 · 撤退落点双 AI 新战场无法处理时整次回滚

- **修复前**：种子 42 落点布置 2 只狗人（C 组）时，撤退先提交并替换为 `[ai:2, ai:3, player]` 新战场；面板列出两个目标，但所有可用动作都返回“阶段二十一仅支持单一 AI 与单一玩家的行动交换”，世界回合停在 4、玩家已离开原战场。
- **修复后**：`src/world-session.ts` 抽出只读的 `battleExchangeCapabilityIssue`，复用既有结构校验（双战斗者/双配对、leader 确认、玩家存活/清醒、AI 生物与装备实例化、条件定义、双向 CombatPair 与视野标志），区分“可建模”与“可由当前正式行动交换处理”，不执行 AI 选招、不消耗玩家动作。撤退落点创建新战场后、外层事务提交前调用该检查；不满足时抛出包含落点、实际参与者 `[ai:2, ai:3, player]` 与不支持原因的失败，外层整次 `rolled-back`，保留原战场 `[ai:1, player]`、第 3 回合、旧 AI 条件与装备；落点两只生物没有新增装备、战后条件 98/376 或重复实例。原面板随后用真实点击 `90.70` 提交成功，只推进一次。
- **B/D 保留**：单 AI 落点（B）按原版战场优先顺序进入新战场并可真实操作；三只生物（D）继续由 `Battle 初始化失败：同格地形/角色范围无效` 回滚，不跳过占用格、不自动移走敌人。

### R5-02 · 恢复撤退后的原版世界触发器检查

- **AS3/XML 依据**：`src/Creature.as:1628–1654`、`src/DM.as:474–508,523–606` 在玩家传送后调用 `EncounterCheck`，先处理同格生物、战斗与专属遭遇，已有战场或仅检查生物时提前返回，其余继续检查世界触发器；`data/encountertriggers.xml:196–208` 触发器 12 为“第一次抵达废墟，搜索教程”，`fChance=1`、唯一触发、地形类型 `8,10,12,16`，对应 `data/encounters.xml:1939–1940` 遭遇 67“第一片废墟”。
- **修复前（第四轮历史）**：撤退落点调用 `encounterCheck(..., { skipWorldTriggers: true })`，无条件跳过世界触发器；A 组因此跳过触发器 12/遭遇 67 并提交。
- **修复后**：移除撤退专用 `skipWorldTriggers`，按原版分支顺序复用正式接触/触发器流程；保留已有战场时的提前返回，不在 B 组新战场建立后重复执行空地剧情，也不执行两遍触发器检查。A 组（种子 42，落点 0 只）外层 `rolled-back`，诊断含落点 `(20,159)`、触发器 `#12`、遭遇 `#67`、名称“第一片废墟”与原因；旧战场、原坐标、第 3 回合、触发器剩余 132、已消费列表 `[2]`、动态禁区、待处理队列、阻断与旧 AI 状态恢复，再次尝试同一撤退得到一致结果，之后仍可真实改选 `90.70`。
- **E 组空地成功**：种子 9，真实面板执行 `90.70/90.32/90.34` 后 `90.50` 撤退，落点 `(21,162)`（地形 code 3、无主、无适用世界遭遇/阻断），事务 `committed`、战场与阻断为 `null`、世界回合 4；随后关闭面板真实地图移动并结束回合。种子 15 的 `(21,160)`（code 5）也可达同分支。未删除触发器、未预写消费标志、未改地图或固定抽签。
- **R4-04 同步迁移**：`test/combat-r4-04-retreat-rng.test.mjs` 改为种子 9 E 组三回合后对照直接成功与三种故障重试（`end-turn-fail`、`apply-throw`、`validate-fail`），每种故障均先到达预期故障正则，再比较存档快照/原始存档字节、下一场战斗与首回合字段及生产随机提交数/游标；R3 普通地图接触 0/1/2 次失败重试保留。
- **R5-01/R5-02 共用回滚清单**：`test/r4-helpers.mjs` 的 `worldCheckpoint` 扩展 `battleLastExit`、`randTriggerAreas`、`remainingTriggerCount`、`consumedTriggers`，逐字段比较玩家坐标/AP/日期/世界与战场回合/旧战场成员/距离/双向配对/条件/伤口/装备/弹药/掉落与 UID/营地/探索/触发器/消息/队列/既有存档；允许事务序号与失败诊断更新并单独核对。随机流同时核对已抽取、已提交与可回放逻辑游标，而非只看底层调用次数。

### R5-03 · 切换战场清空旧选择，确认按钮与动作可用性同步

- **修复前**：种子 42 B 组新战场只有等待与寻找掩体可用，`battlePanel.selectedMoveId` 仍残留旧战场 `90.50`，确认按钮可点击并报“玩家行动不可用: sight”。
- **修复后**：`src/world-screen.ts` 新增逻辑战场身份键 `battleIdentityKey`（`tile.x,tile.y|combatants|entry.creatureId`）、目标解析 `battlePanelTargetId`、可用选项 `battlePanelOptionsFor` 与确认动作判定 `currentBattleConfirmMove`。身份键或目标改变时清理 `battleSelectedMoveId` 与 `battleUiRolls`；同一战场内目标改变或已选动作不再 `available` 时也清空；确认按钮和点击处理共用当前目标/身份/`available` 判定，旧战场被同事务替换为新战场时同样清理，回滚恢复原战场时不会误清可用选择。
- **B 组真实面板验收**：新战场首次渲染目标属于新战场、`selectedMoveId` 为 `null`、确认禁用；真实点击禁用按钮区域不新增事务、不抽签、不推进时间；随后真实点击等待与确认，提交一次并核对行动者/目标、装备只初始化一次、日志、时钟与回合。另测同场动作 `90.33` 经 `debugBattleSetRange(id,4)` 变为不可用后清空选择、多 AI 目标切换清空选择，以及旧动作 `90.70` 在新战场恰好仍可用时通过 `debugCombatTransactionResponse('90.50')` 验证身份键清空；原专属遭遇 1328、模板 3 装备失败与三生物负向回滚保留。
- **既有测试适配**：`combat-response` 的不可用 `90.41` 不再被选中且确认禁用，改用 `debugCombatTransactionResponse('90.41', undefined)` 保留事务拒绝覆盖；`combat-ui` 的 `90.104/90.7` 改为创建战斗前传入条件，多 AI 目标切换后改选当前可用动作再确认 refused；`combat-r2/r3` 迁移到真实空地落点并允许 `wait` 后旧 AI 自然接触形成合法战斗。行为变更处更新断言但保留覆盖，未删除负向场景。

- **对第四轮结论的核对**：第四轮“落点跳过世界触发器并提交”是 `skipWorldTriggers` 旁路造成的历史行为，当前已移除并由 A 组回滚取代；“旧动作未泄漏”在换场/换目标/动作失效场景下不成立，当前由战场身份键与 `available` 判定修复；“仅武器夹具”实为武器及双方条件夹具，已明确改名并保留。

### R5-04 · 正常条件胜利路径的实际范围

- **夹具分层与已跑通项**：
  - **武器及双方条件夹具（已跑通，保留 R4-06）**：`test/combat-r4-06-victory-loot-save.test.mjs` 明确标为 `weapon+conditions fixture`，复用 `test/victory-helpers.mjs`；种子 2026、玩家条件 25、邻格模板 1 狗人条件 `[25]` 且强制清醒、菜刀 `21.3` 槽 20 模式 8，真实面板获胜 32 回合击杀狗人，尸体 `nCorpseID=396`/`16.1` 掉落一次，真实物品界面拾取、拾取前/后存读档、恢复前者再拾取、恢复后者重复读档、刷新后载入并继续结束回合均通过，无复制/复活/重复掉落/重复结算。
  - **仅武器夹具（未获胜）**：保留双方正常条件，仅额外通过 `debugCreateItemForTest('21.3')` 提供菜刀并切模式 8。种子 12 布置后/接触前证据：玩家正常条件 `[19,136,151,210,212,223,224,225,373,412,420,681,862]`、睡眠债 0、清醒、血量 1、左下臂切伤 0.1/流血 0.1、自然装备 78.4 槽 11、88.0 槽 23、89.0 槽 5；模板 1 狗人条件 `[38,50,51,52,57,60,72,81,124,149,473,492,493,577]`、清醒、血量 1、无伤口、接触前装备为 `null`（接触时自然实例化）。不修改阵营、领导力、能见度、距离、AI 选招、伤口、血量或死亡标志，生产随机流连续。
  - **正常取得链**：未移植完整取得/装备链，未宣称自然取得武器路径跑通。
- **正常条件尝试范围与失败证据**：种子 `1..126`（含 26/92 复跑）默认优先动作真实面板均未获胜：多数为合法 GameOver；部分种子因 AI 选用 `90.42/90.108`（第五轮 AI 支持列表缺失）或 `90.46`（已分派，但条件 68 的合法伤口效果被旧校验误判为未命中修改伤口）出现 `all-rollback`；90.46 不是未支持招式，R6-01 已修复来源追踪与随机流，90.42/90.108 已由 R6-02 补齐正式响应。种子 12 最接近：33 回合均 `committed`，第 34 回合执行 `90.40` 后进入合法 GameOver；第 33 回合末玩家血量约 0.2583、AI 血量约 0.7867，属于持续战斗后玩家死亡而非实现错误。种子 2026 保留菜刀/原策略去掉条件补丁后复现第 17 回合 `90.40` 后 GameOver（与审核一致，不写成永久断言）。额外探索 seed 2026/12/3/5 的寻找掩体等待、扳手 `21.4` 模式 9、棍棒 `21.1` 模式 57、步枪 `60.1+10.0`、霰弹 `60.7+10.11` 均以 GameOver 或未支持招式回滚结束，未找到正常条件胜利种子。因此 R5-04 的“正常条件获胜+拾取+读档”未达成，按实际范围报告，不用条件夹具结果代替；没有强制命中、注入确认抽签、篡改平衡数据、按种子分支运行时或调用独立死亡接口。
- **十种子回归**：`1,2,3,4,5,6,7,8,42,2026` 均合法 GameOver，完成回合分别为 **11、13、28、19、12、8、10、5、15、11**，无 `all-rollback`、无上限/丢失世界，与 R4 一致。
- **验证**：`npm run build` 成功；`npm run test:full:fast` **277/277** 通过（68 文件、0 失败、0 跳过，285.0s）；`npm run test:fast` **5/5**（5.8s）；`npm run test:infra` 全部通过；`npm test` **277/277** 通过（0 失败、0 跳过，约 330.9s）；`PIXI_TEST_LEGACY=1` 真实渲染 R3/R4/R5 共 **10 文件 / 28 项**全部通过（0 失败、0 跳过，约 180.9s）；`git diff --check -- tools/pixi-port` 无问题。
- **证据区分**：种子扫描与 A–E 使用正常开局、仅邻格模板 1 布置、真实地图/面板和生产随机流；隔离测试按需注入固定抽签、故障、伤口/条件/武器夹具或落点布置，均在上文分别列出；R4-06 是武器及双方条件夹具，不是正常条件胜利；真实渲染结果来自关闭测试加速的 `PIXI_TEST_LEGACY=1` 重跑。
- **剩余限制**：仍不扩展多 AI 全角色行动交换（R5-01 改为整次回滚而非支持双 AI 交换）、原版二进制存档兼容、菜单存读档 UI 或原 SWF 像素级战斗 UI；落点普通世界遭遇（如触发器 12/遭遇 67）无法安全结算时回滚而非执行剧情引擎；R5-04 正常条件胜利路径未跑通。

## 阶段十九至三十第六轮审核修复（R6-01–R6-06，当前有效边界）

本轮按 `COMBAT-STAGES-19-30-FIX-R6.md` 完成 R6-01–R6-06，保留 R2–R5 的严格子集、90.39/90.40/90.46/90.47、撤退 A–E、十种子终态、存读档与死亡/胜利夹具。完整套件更新为 **72 文件 / 289 项**（新增 4 个浏览器测试文件 / 12 项：`combat-r6-01-wound-rng` 3、`combat-r6-02-ai-moves` 3、`combat-r6-03-retreat-clock` 3、`combat-r6-04-double-ai-contact` 3；`test-infra/run-shards.mjs` 277→289，`categories.json` 加 4 个 combat 文件，`weights.json` 加权重；`test-infra/search-victory-r6.mjs` 为手动搜索脚本，不计入套件）。第五轮将 `90.46` 与 `90.42/90.108` 并称“未支持招式”已纠正：`90.46` 已分派，实际是条件 68 伤口效果被旧校验误判；`90.42/90.108` 才是支持列表缺失。

### R6-01 · 90.46 拽倒、条件伤口和事务随机流

- **依据**：`data/battlemoves.xml:608-646`（90.46 成功目标 68/152，失败目标空；自身 155/737，配对 491）、`data/conditions.xml:1580-1585`（68 WoundBruise 修正 0.1）、`src/Battle.as:230`、`src/BattleMove.as:167-235,262-295`、`src/Creature.as:1662-1666,1815-1818`、`src/wounds.ts`、`src/game-state.ts`。
- **修复**：`WoundHost` 回调与条件/伤口选位/装备磨损/递归效果链全部接受并透传事务 rng（`wounds.ts`、`game-state.ts`、`medical.ts`、`ai-wounds.ts`、`world-session.ts`）；条件应用记录 `targetId` 与 `woundEffects`（`CombatWoundValueSnapshot` 前后 cut/blunt/bleed/infection/pain/staunched/splinted/healed/cutArmor/bluntArmor/conditions 与 `CombatWoundChange`），AI 攻击校验按来源集合认可直接攻击 `woundChanges` 与条件 `woundEffects`，拒绝无来源/未记录槽位变更（`玩家伤口出现无来源变更: <slot>`）及有来源但无实际伤口变化；保留 90.46 分派，不伪造直接命中。测试故障 `unrelated-wound` 篡改槽 100 验证校验有效。
- **实测**：隔离夹具成功分支（槽 116 68 伤口 `blunt 0→0.1/pain 0→0.1/healed true→false`、152→143/147、155→98/737、491 -5、疲劳、20 抽签、全局 Math.random 0）；失败分支（玩家条件 153、chance 0.6175、roll 0.99、目标无条件/伤口）；视野不足（玩家 90.33 被 sight 拒绝、90.70 下 AI 90.46 unspotted 自动命中并带来源）；超距 range=2（90.46 pair-range 拒绝、正式交换选 90.40 无攻击）；已有伤口槽 116（0.02/0.05/0.01 → 0.02/0.15/0.01）；无关伤口故障回滚。三组同开局对照（直接、apply-throw 一次、连续两次）显式抽签下均 57 抽签、故障后状态逐字段恢复、重试与直接成功的伤口/条件/日志/资源/回合日志及下一回合结果一致、全局 Math.random 0。种子 14 第 10 回合后 90.33/90.36/90.70 三候选均提交且 AI 90.46 成功（68 伤口效果、152 击倒 143/147、155/737、491/疲劳，生产抽签增量等于记录 draws）；90.33 组继续 `90.40`（自然 AI 90.42）、`90.33`、`90.33` 于第 14 回合进入合法 GameOver（致命条件 196、battle 关闭、AI 376/清理、GameOver 步骤）。
- **测试**：`test/combat-r6-01-wound-rng.test.mjs` 3 项通过。

### R6-02 · 90.42 与 90.108 的 AI 响应

- **依据**：`data/battlemoves.xml:565-605,2255-2295`、`src/AICreature.as:506`、`src/BattleMove.as:14-28,167-235,262-295`、`src/CombatPair.as`（CheckRetreat/ChangeRangeAll）。
- **修复**：`battle-runtime.ts` 支持列表加入 `90.42`（AI/玩家/移动）与 `90.108`（AI）；`world-session.ts` movement 预检 `positionalMoves` 加入 `90.42`；复用移动事务的 209 类型 7 CheckRetreat、类型 0 change-range-all、自身 152/153/155/737 与 98/339、疲劳、双向距离、顺序与完整回滚；未支持动作负向覆盖改为 `90.109`。
- **实测**：自然种子 14 第 12 回合 AI 90.42（group all、主判定 always）配对 209 chance -0.1、roll≈0.531 失败、双向距离保持 [1,1]；自身 152（+152/147）、153、155→98、737 与疲劳 1.5 应用，下回合选招合法。隔离同状态 CheckRetreat 通过（chance 1、roll 0.5、success/applied true、双向距离 [1,1]→[2,2]）；长距夹具有限概率 chance 0.4（roll 0.01 通过 25→26、roll 0.99 失败 25→25）；second-action-fail 整轮回滚；缺 143 拒绝 condition。90.108 隔离合法状态（143+158、factionRep[0]=5、显式抽签）从 fallBack 选中并正式提交：主判定 always、零抽签、自身 98/339、配对 209 类型 0 双向距离 [0,0]→[1,1]、疲劳 0.5、98 到期而 339 保留、下回合选招合法；second-action-fail 回滚；缺 143/带 144 拒绝 condition。自然 90.108 未在默认十种子与种子 14 优先策略中捕获，保留合法状态/抽签隔离测试并报告缺口。
- **测试**：`test/combat-r6-02-ai-moves.test.mjs` 3 项通过。

### R6-03 · 超过 60 秒撤退失败重试与计时器

- **依据**：`src/DM.as:90,146,235-310,609-611`、`src/creature-world.ts:485`、`src/world-session.ts` encounterCheck/createTensionNow。
- **修复**：`CombatWorldSnapshot` 纳入 `lastTensionMs` 并随事务 capture/restore；新增可控单调时钟 `monotonicNow`/`debugSetMonotonicNowForTest`/`debugTensionClockState`，保持严格 `> 60_000`；`serializeCombatSnapshot` 不持久化 `lastTensionMs`，反序列化以当前 `monotonicNow()` 恢复；只有实际生成成功才更新 `lastTensionMs`。
- **实测**：种子 9 三回合后，59999/60000ms 均不生成（41 抽签、lastTensionMs 保持 100000、快照相同）；60001ms 生成模板 26 ID 2 @(21,160)（62 抽签、lastTensionMs=160001、elapsed=0）；validate-fail 一次/两次均 rolled-back（62 抽签、检查点/存档字节/生成生物回滚、计时恢复），面板重试后的存档快照/原始字节/世界与生物/地面/库存/日志/触发器与直接成功逐字段一致；重试后立即再查不重复生成；存档无 lastTensionMs，500000ms 读档后恢复为当前单调时钟；66 生物上限下 elapsed=60001ms 但生成 0 时 lastTensionMs 不变。真实渲染 61 秒端到端对照（`PIXI_TEST_LEGACY=1`，两组并行实际等待 61 秒）：直接组与 validate-fail 重试组均生成 ID 2 模板 26 生物 @(21,160)、committed 62 抽签、turns=4、battle/blocked null、无页面错误；故障组先 rolled-back（62 抽签，仅保留原 AI）并恢复计时，重试后存档快照与原始字节和直接组完全一致（equalSnapshot/equalRaw true），总墙钟 70.4s。
- **测试**：`test/combat-r6-03-retreat-clock.test.mjs` 3 项通过。

### R6-04 · 普通地图接触双 AI 的入口保护

- **依据**：`src/world-session.ts` encounterCheck/blockCreature/movePlayer/endTurn/autoTurn 路径；`battleExchangeCapabilityIssue`。
- **修复**：`encounterCheck` 建场后检查正式响应能力，不支持时清空 battle/battleEntry/blocked/pending 并返回 contactFailure，movePlayer 整次回滚；新增 `multiAIContactIssue`，blockCreature 对同格多 AI 接触按回滚语义输出诊断且不创建三战斗者战场、不设置 blocked，结束回合/睡眠休息/自动回合路径返回 `unsupported-contact` 并保持可继续操作；调试建模入口语义不变。
- **实测**：种子 42 双 AI `(20,161)` 普通移动 rejected/unsupported-contact，诊断含目标格/参与者 `[ai:1, ai:2, player]`/能力原因/完整回滚；battle/battleEntry/blocked null，世界与 UID/存档不变，仅追加诊断；连续尝试无副作用，之后 B 单 AI 战斗正常；0/1/2 次失败后 B 战场与首回合逐字段一致；玩家格双 AI 结束回合回滚且不 blocked、可移动另一格；单 AI 正常接触、三 AI、专属 1328、模板 3 装备失败仍原子拒绝/回滚。
- **回归冲突修复**：首次全量发现 `combat-r4-03-retreat-landing.test.mjs` R5-01 C 组缺少 `撤退落点 (20,159)` 前缀，源码在撤退落点对能力拒绝补回 `撤退落点 (x,y) 遭遇未结算: ...`；`combat-r3-retreat-bystanders.test.mjs` 种子 30 count=1 结束回合自然出现两只 AI 同格，按 R6-04 新边界改为回滚断言（回合/日期不变、无 battle/blocked、含完整诊断），0/2 场景保留；定向 13/13 通过。
- **测试**：`test/combat-r6-04-double-ai-contact.test.mjs` 3 项通过。

### R6-05 · 偶发失败与真实界面状态同步

- **根因与修复**：`world-screen.ts` `syncButtons` 不再在 ticker 帧重置当前按下按钮（仅重置 `down` 且非 `pressedButton`），修复 pointerdown/up 间帧导致真实点击丢失（搜刮面板偶发不打开）；`main.ts` `getState` 在 sync/snapshot 前先检查 `gameOver.active` 并 `openGameOver()`，修复死亡当帧读到 world 快照/回合未推进。
- **测试改造**：`save-restore-exploration.test.mjs` 与 `combat-r3-default-seed-sweep.test.mjs` 改为有限 2000ms 可观测条件等待并输出失败现场（搜刮面板/选择/次数/关闭；事务序号前进或 GameOver 切换），保留严格推进一次/真实死亡核验，不无条件长延时或重复点击。
- **复测**：两文件单跑各 3 次独立重复均通过（搜刮存档 3/3×3 约 12.4s；十种子 2/2×3 约 68.8/70.1/66.0s）；并发与真实渲染复测：`test:full:fast` 289/289（72 文件，340.2s）、`npm test` 289/289（403.6s）、真实渲染 15 文件 43/43（317.9s，含两文件）均通过。
- **测试**：保留两个既有文件，不新增 R6-05 测试文件。

### R6-06 · 正常条件获胜、拾取、读档与继续

- **夹具分层**：R4-06 保留并明确为武器及双方条件夹具（玩家条件 25、AI 条件 [25]、菜刀 21.3 模式 8）；正常取得链未移植。
- **正常条件搜索**：`test-infra/search-victory-r6.mjs`（真实地图/面板、生产随机流、优先动作 `90.33 → 90.36 → 90.40 → 90.32 → 90.34 → 90.70 → 90.50`）；菜刀 21.3 模式 8 种子 `2026,1..40`（41）全部合法 GameOver；扳手 21.4 模式 9 种子 `2026,1..20`（21）全部合法 GameOver；无自然胜利/撤退/未完成。最接近正常条件样本（真实面板逐回合）：种子 2 持续 41 回合，AI 最低血量 0.3766、最多 7 处伤口，玩家第 41 回合死于致命条件 197（急性肺出血）；种子 21/12/37 分别为 35/34/34 回合且全部合法 GameOver。可重复命令：`node test-infra/search-victory-r6.mjs --seeds=2026,1,2,3,4,5,6,7,8,9,10 --weapon=21.3 --mode=8`。
- **结论**：R6-01/R6-02 修复后正常条件不再卡死，但玩家在狗人死亡前因致命伤口/失血死亡；正常条件获胜+拾取+读档仍未达成，未用夹具冒充、未改平衡/命中/随机顺序。
- **测试**：R4-06 保留并继续通过；无新增正常条件胜利测试。

### R6 最终验证

- `npm run build` 成功；`npm run test:full:fast` 首次 287/289（两处回归见 R6-04 回归冲突修复），修复重建后 **289/289 通过**（72 文件、0 失败、0 跳过，340.2s）；`npm test` **289/289 通过**（0 失败、0 跳过，403.6s）；`npm run test:fast` **5/5**（6.1s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1` 真实渲染 15 个 r3–r6 文件 + `save-restore-exploration` **43/43 通过**（0 失败、0 跳过，317.9s）；`git diff --check -- tools/pixi-port` 无问题。

## 阶段 31–50 对照记录（COMBAT-STAGES-31-50-NEXT）

- **阶段 31–36 / 44**：`src/AICreature.as`（KillCreature/GetItems/RemoveCreature）、`src/Creature.as`（ProcessConditionQueue/DropItem）、`src/Player.as`、`src/PlayState.as` kill/despawn 队列；实现位于 `src/world-session.ts`、`src/game-state.ts`、`src/world-core.ts`、`src/world-screen.ts`、`src/medical.ts`。测试：`test/combat-r7-death-queue.test.mjs`、`test/stage-crippled.test.mjs`，并沿用 `combat-ai-death`、`combat-player-death`、`combat-death-audit*`。
- **阶段 40**：`data/encountertriggers.xml` 触发器 12、`data/encounters.xml` 遭遇 67、`src/DM.as`（EncounterCheck/NextEncounter）、`src/Encounter.as`；实现 `beginWorldEncounter/confirmWorldEncounter` 与 `pendingWorldEncounter` 输入阻断/快照回滚。测试：`test/world-story-encounter.test.mjs` 2 项（真实点击触发器 12→67、故障回滚、unique 消费、存档阻断与确认后持久化）。
- **阶段 42–43**：`src/GUIInventoryWound.as`、`src/Creature.as`、`src/Wound.as`、`data/conditions.xml` 552；`test/medical-fixation.test.mjs` 2 项（CleanAndDress 清洗/去敷料/自动夹板，夹板与绷带 UID 经保存、重复读档、页面刷新保持）。
- **阶段 45**：`src/DM.as:195-233 RestockShops`、`src/DM.as:609-616 EncounterCheck`、`src/BarterHex.as`、`data/barterhexes.xml`（id1 57,194 buys1 treasure23；id2 58,192 buys0 treasure3；id3 26,102 buys1 treasure558）。实现 `GameData.barterHexes` 与 `WorldSession.restockShops`：清空三个商店格地面、递归销毁旧物、`generateTreasureLoot` 事务随机源生成并自动放置、容量不足/注入故障完整回滚、设置 BARTER_SELL(2)/BARTER_BUYSELL(1)，跨日调用并给条件 807 设置真实 2 小时计时。测试：`test/stage-restock-shops.test.mjs` 3 项（商品/清空/非商店不动、故障回滚、跨日/条件 807/存读档/次日再补货）。
- **阶段 46**：`src/GUIInventory.as:1050-1120,1225-1325,2760-2815`（地面槽买卖与 BARTER_SELL 限制）、`src/ItemInstance.as:260-300,390-420,613-642 GetTotalValue`、`src/Creature.as:2520-2560`；实现 `EncounterEngine.barterModeAtCurrentHex/itemTotalValue/sellItemToShop/buyItemFromShop` 与 `InventoryPanel` 真实拖拽/双击交易入口；金钱、库存、UID 与地面状态纳入回滚；测试 `test/stage-shop-barter.test.mjs` 3 项（价格/买卖/存读档、非法/模式/容量/故障回滚、真实库存面板拖拽买卖且不推进时间/不触发战斗）。说明：仓库无 `Shop.as`/`shops.xml`，实际 AS3 商店由 BarterHex + 库存面板地面槽实现。
- **旧测试适配**：`test/combat-r4-03-retreat-landing.test.mjs` R5-02 原断言触发 12→遭遇 67 未支持并回滚；阶段 40 实现遭遇 67 后更新为提交、打开遭遇 67、触发器 12 消费与战后条件 376 应用（其余 R5 场景保留）。
- **阶段 37/38/39/41/47/48–50 缺口**：阶段 37 正常条件胜利未达成（未用夹具冒充）；阶段 38/41/47 沿用既有覆盖，未新增专门测试；阶段 39 战斗后遭遇队列仍仅支持 236；阶段 48 长流程组合、阶段 49 逐项真实游玩/像素音效对照、阶段 50 真实渲染总验收未全部完成。

### 阶段 31–50 本轮验证

- `npm run build` 通过；`npm run test:full:fast` 305/305（78 文件，336.6s）；`npm test` 305/305（440.2s）；`npm run test:fast` 5/5；`npm run test:infra` 全部通过；`git diff --check -- tools/pixi-port` 无问题。
- 首次 `test:full:fast` 仅 `combat-r4-03-retreat-landing.test.mjs` R5-02 旧断言失败（阶段 40 已使遭遇 67 受支持），已按新能力更新为提交/打开遭遇 67/触发器 12 消费/条件 376 应用并复跑全量通过。


## 第七轮续作对照（R7-01–R7-06，当前有效边界）

- **R7-01 死亡审计清理**：`src/world-session.ts` 只读死亡审计 blocker detail 更新为与真实 `applyAIDeathSettlement`/`applyPlayerDeathSettlement`、尸体 treasure/DropItem 一致，保留 LootHex/DepositLoot、多 AI 死亡等未支持阻断；`combat-r7-death-audit-consistency.test.mjs` 2 项验证诊断/真实入口一致与只读语义。
- **R7-02 战斗后 Encounter 队列**：`SUPPORTED_WORLD_ENCOUNTER_IDS=[67,23,134,1399,2215]`；`encounterKind`/`pendingWorldEncounter`/`consumePendingCombatEncounter` 与死亡预检对未结算队列原子阻断；战斗/搜寻/剧情/其他非战斗遭遇明确区分，未支持类型不按 236 放行；`world-encounter-queue.test.mjs` 4 项覆盖 AI 专属 1399 在 236 前入队并经真实遭遇面板响应、前置条件 XML 顺序、多个世界触发器 XML 顺序与唯一消费、混合不支持原子阻断。
- **R7-03 搜寻/营地/遭遇奖励**：`enterEncounter` 接入 group 12 营地奖励（`tryPlaceFoundCamp`），地面/营地溢出完整回滚，非世界保留 unplaced；世界遭遇快照恢复 messages；`debugMapAudit` 增加 `campItemsMax`/`campHomeHex`；`combat-r7-rewards-camps.test.mjs` 3 项覆盖 2215 双奖励、容量溢出/重试、搜寻组合存读刷新重复读与邻格重新搜寻。
- **R7-04 正常条件胜利**：修复 AI 定时条件 `idNext` 转移与 `EndDMTurn`/`CombatResponse` 死亡消息补发；正常 newgame 技能 `91.3,91.8,91.9,91.5` + 自然模板 1 狗人 + 仅武器夹具菜刀 `21.3` 模式 8，种子 2026 真实面板 20 回合获胜（AI 193→196）；`combat-r7-normal-victory.test.mjs` 1 项完整重放真实地图/面板/物品 UI 拾取/前后存档/刷新读档/放下过重尸体/地图移动；未用条件 25 注入、AI 条件替换、生命伤口修改、强制命中、固定伤害或独立死亡接口。
- **R7-05 存档持久化审计**：`CombatWorldSnapshot` 新增 `immunities/visited/visits/transitions/leftFacility/randTriggerAreas` 持久化与恢复；校验新增事件/免疫/触发器/队列/AI 生物与 AI 装备库存父子关系；读档预检拒绝 blocked/未结算队列，保存预检保持拒绝；`save-persistence-audit.test.mjs` 2 项覆盖逐字段保存前/加载/刷新/重复加载、损坏与非法父子引用拒绝、pending 世界遭遇保存阻断；活人存档 GameOver 保持 null，GameOver 存档按契约拒绝（真实 GameOver/存档删除仍由既有 `combat-player-death` 覆盖）。
- **R7-06 长流程**：修复 `barterTransaction` 故障回滚未恢复条件/消息的问题（完整世界快照 + 消息恢复）；`long-flow-r7.test.mjs` 2 项覆盖世界剧情/搜寻/营地/存档刷新继续移动，以及 R4-06 夹具战斗/AI 死亡尸体/真实拾取/真实医疗 UI/真实商店交易/存档刷新继续移动，记录事件队列、RNG 游标、条件、伤口、UID、营地、触发器、时间，并做故障重试与直接成功比较。
- **测试登记**：新增 6 个测试文件 / 14 项，完整套件 **84 文件 / 319 项**；`categories.json`、`weights.json`、`run-shards.mjs` 预期 319 同步；`search-victory-r7.mjs` 为手动搜索脚本，不计入测试。
- **最终验证**：`npm run build` 成功；`npm run test:full:fast` **319/319**（84 文件，370.9s）；`npm test` **319/319**（450.1s）；`npm run test:fast` **5/5**（6.4s）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题；完整 `PIXI_TEST_LEGACY=1` 真实渲染模式 **319/319**（84 文件，593.7s，首次 318/319 仅 `long-flow-r7` flow2 5s 医疗界面等待超时，提高等待上限后复跑通过）。证据边界：R7-04 为正常条件胜利（仅武器夹具菜刀 21.3）；R7-06 flow2 为 R4-06 武器/双方条件夹具与医疗夹具；flow1 的 2215 为调试世界遭遇入口。


## 阶段 51–86 续作对照（当前有效边界）

### 阶段 51 · 自然武器与起始装备来源

- **实现**：新增 `src/starting-equipment.ts`，按 `DM.as:150-164` 生成玩家起始装备 `78.4@11`、`88.0@23`、`89.0@5`，通过 `spawnFullItem`（`ItemInstance.as:1405-1449`、`DataHandler.as:2671-2696`）执行组件/内容物 treasure 抽签并校验槽位、耐久、UID 与父子关系；`EncounterEngine.initState` 接入，失败时恢复库存快照、`nextUid` 与条件快照。
- **测试**：`unit-starting-equipment.test.mjs` 2 项、`combat-s51-starting-equipment.test.mjs` 2 项；定向 18/18 通过（41.8s）；`npm run test:full:fast` **323/323**（86 文件、0 失败、0 跳过，379.0s）；`npm run test:fast` 5/5（6.1s）；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s51-starting-equipment` 2/2（14.4s）。首次全量有 3 项既有战斗测试因隐式 leader 随机值改变导致顺序断言失败，已在夹具中显式固定 leader 后复跑通过。
- **边界**：阶段 54 已用自然技能/自然缺陷/自然起始装备固定种子 2026 自然胜利并移除 R7 正常胜利的菜刀 `21.3` 夹具依赖；R4-06 等仍保留明确夹具；自然武器取得链未移植；AI 模板 1 自然装备无物品仅基础模式 7，模板 3+ 继续阻断。

### 阶段 52 · 装备生成随机流 parity

- **实现**：新增 `src/rng.ts`（`DM_RAND`/`dmRand` 对应 `DM.as:730-746`、`LootRollTrace`）；`loot.ts` 通过 `onRoll` 记录 treasure ticket/amount、nested、component/contents、headline、recipeSubgroup/recipeHint 重试、camp 5 项 modifier 与 wear durability，抽签顺序与原版一致；起始装备 6 抽带全局序号 trace 并暴露到审计与隔离事务；AI 死亡结算 `corpseTreasure.trace` 经 validate 校验为事务 rolls 前缀；AI 装备实例化/事务返回完整 trace 并校验 trace 长度与 `rollsConsumed` 一致；`creature-world.ts` 使用 `dmRand(RAND_LOW)` 保持 detection/sleep/food/water/伤口数值和抽签顺序。
- **原版依据**：`src/TreasureGroup.as:28-110`、`src/ItemInstance.as:1405-1449`、`src/DataHandler.as:1740-1775`、`src/DM.as:730-746`、`src/ItemRecipeHint.as`。
- **测试**：`unit-loot-rng.test.mjs` 4 项、`combat-s52-loot-rng.test.mjs` 4 项；定向 10 文件 35/35 通过（39.9s）；`npm run test:full:fast` **331/331**（88 文件、0 失败、0 跳过，374.2s）；`npm run test:fast` 5/5（6.2s）；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s52-loot-rng` 4/4（18.1s）。
- **边界**：自然 AI 接触的世界审计字段尚未附带 AI 装备 trace（调试 AI 装备事务可审计完整 trace）；R7 正常胜利菜刀夹具依赖已在阶段 54 移除。

### 阶段 53 · 自然武器战斗入口

- **实现**：`BattleActor` 增加自然装备派生的负重与护甲字段（`encumberance`/`armorCut`/`armorBlunt`/`armorResolution`），创建战场与同步玩家/AI 演员时从真实起始装备/伤口槽护甲（条件 19 `ArmorWound`）和 AI 私有装备库存计算；战斗面板 `sides` 与文本新增近战/有效距离及护甲/负重行，自然玩家基础 `拳头(1/0/1)`、模板 1 狗人 `爪子(7/0/1)`、无充能/弹药正确显示，未支持行动保持正式阻断。
- **测试**：`combat-s53-natural-weapon-entry.test.mjs` 2 项（无武器夹具自然新游戏+自然狗人接触/面板预检/首回合响应事务；多 AI 与模板 3 失败接触保持地图与存档不变）；定向 11 文件 36/36 通过（59.8s）；`npm run test:full:fast` **333/333**（89 文件、0 失败、0 跳过，385.1s）；`npm run test:fast` 5/5（6.2s）；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s53-natural-weapon-entry` 2/2（10.8s）。
- **边界**：R7 正常胜利菜刀夹具依赖已在阶段 54 移除；模板 2+ 复杂装备/护甲继续原子阻断。

### 阶段 54 · 自然条件下的胜利搜索

- **实现**：`test-infra/search-victory-r7.mjs` 扩展 `--unarmed=true` 自然无武器校验（`拳头` mode 1、`itemUid=null`）、真实 newgame `--skills`/`--flaws` 选择、`--logFile` 完整逐回合行动日志（`committed`/`enabled`/`attempts`/`actions` 含伤口与 `aiDeath`/`aiMove`/`range`/双方血量/双方伤口/玩家条件，初始 `skills`/`traits`/`conditions`/`equipment`/`attackMode`/`playerWounds`）；`test/victory-helpers.mjs` 新增 `openNaturalNewGameWorld`，`verifyVictoryLootSaveContinuation` 在无 `weaponUid` 时校验自然起始装备 `78.4/88.0/89.0` 保留且无 `21.3` 夹具；`test/combat-r7-normal-victory.test.mjs` 移除菜刀 `21.3` 夹具改用自然 build。
- **固定自然胜利**：种子 `2026`，自然技能 `91.3,91.8,91.9,91.6` + 自然缺陷 `96.1`（真实 UI 选择，自然条件 50/52/58/60/72），自然起始装备 `78.4@11/88.0@23/89.0@5`、`拳头` 模式 1，自然模板 1 狗人条件不变；真实地图/面板 24 回合，第 24 回合 `90.33` 命中下胸部造成致命条件 197，AI 死亡、尸体 396、掉落 `16.1` 一次；完整逐回合行动日志记录于 `test-infra/natural-victory-seed-2026.json`（阶段 71 按 AS3 疼痛休克/昏迷与 SetImmunity 更新为 17 回合、致命条件 194，见阶段 71）。未调用调试武器/条件/伤口/生命/命中/伤害/AI 条件修改，未改 XML/AS3/平衡。
- **原版依据**：`src/DM.as:150-164`（起始装备）、`data/conditions.xml`（50/52/58/60/72 与致命 197）、`data/creatures.xml`（模板 1 狗人自然条件）、`data/battlemoves.xml`（90.33/90.36/90.40/90.32/90.34/90.70/90.50）、`src/AICreature.as:1502-1503` 与 `src/TreasureGroup.as`（尸体 396）。
- **测试与结果**：`test/combat-s54-natural-victory.test.mjs` 1 项（固定种子 2026 独立重放三次，逐回合行动/状态日志与记录一致，AI 死亡致命条件 197/尸体 396/`16.1` 掉落、自然技能/缺陷/装备/条件、无 `21.3` 夹具/无注入条件）；`test/combat-r7-normal-victory.test.mjs` 1 项更新为自然 build 并验证 AI 死亡/尸体/掉落/真实物品 UI 拾取/前后存档/重复加载/刷新读档/放下尸体/真实地图移动；定向 `combat-s54-natural-victory` 1/1（30.1s）、`combat-r7-normal-victory` 1/1（17.3s）；`PIXI_TEST_LEGACY=1` 真实渲染两文件 2/2（45.7s）；`npm run test:full:fast` **334/334**（90 文件、0 失败、0 跳过，419.9s）；`npm run test:fast` 5/5（6.5s）；`npm run test:infra` 5 项自检通过；`npm run build` 成功；`git diff --check -- tools/pixi-port` 无问题。
- **边界**：自然胜利依赖自然缺陷 `96.1`（真实 UI 选择）以在 15 基础预算内同时选择 `91.6` 与 `91.3/91.8/91.9`；`R4-06` 仍为明确的武器+双方条件夹具（玩家/AI 条件 25、菜刀 `21.3`），`long-flow-r7` flow2 与 `stage-crippled` 的 `21.3` 亦为明确夹具；自然搜刮/取得武器链与模板 2+ 复杂装备/护甲仍未移植。


### 阶段 55 · 战斗后遭遇完整分流

- **实现**：`src/world-session.ts` 的 `encounterCheck` 改为始终使用传入事务 RNG（显式事务不再回退全局 `Math.random`），玩家死亡跳过、`pendingWorldEncounter` 存在时不重复触发；战场存活时按 `DM.EncounterCheck` 仅在 `combatEncounterQueue` 队尾非 TYPE_COMBAT 时追加 236 并提前返回；战场关闭且玩家存活时按 XML 顺序结算世界触发器、消费 unique 一次并生成真实剧情队列。`worldEncounterQueueKind` / `EncounterEngine.encounterQueueKind` 区分剧情/搜寻/战斗/AI 专属/未支持类型，世界触发器对搜寻/战斗/未支持类型给出原因并原子阻断且不消费 unique。`runCombatTransactionEndDMTurn` 接入战斗后 `EncounterCheck`（死亡跳过、撤退落点 `skipEncounterCheck` 防重复、响应 `managedCombatQueue` 统一消费 236、直接 EndDMTurn 模拟 `NextEncounter` 消费 236 一次）；`runCombatTransactionCombatResponse` 在 AI 死亡关闭战场或退出战斗后分流世界剧情队列并保持 236/0 响应语义；直接 `runCombatTransactionAIDeath` 单 AI 关闭战场后执行遭遇检查并把遭遇抽签追加到 settlement rolls/draws/rngCursor（尸体 trace 前缀不变）。`debugEncounterQueueKind` 暴露分类，`debugGameOverAftermath` 暴露 pending/queue/trigger/response 供死亡入口检查。
- **原版依据**：`src/DM.as:312-361`（队列尾弹/跳过战斗 236）、`src/DM.as:508-610`（EncounterCheck 战斗队尾 236/生物专属/提前返回/世界触发器顺序与 unique/tension）、`src/PlayState.as:1409-1485`（EndDMTurn 顺序）、`src/GUIInventory.as:3518-3565`（ConfirmResponse）、`src/Battle.as:230-333`（HandleCombatResponse）、`src/Creature.as:1628-1655`（ExitBattle 落点检查）、`src/Encounter.as:10-16`（类型）、`src/AICreature.as:1620-1735`、`data/encountertriggers.xml`（3/12/13/17/113）与 `data/encounters.xml`。
- **测试与结果**：新增 `test/combat-s55-post-combat-encounters.test.mjs` 8 项（分类；战斗胜利 AI 死亡在废墟触发 67、真实面板、unique 12 一次且后续回合不重开；战后多支持触发器 XML 顺序 `[23,134]` 依次打开 134→23、unique 3/17 一次；玩家受伤存活战场仍开 236 applied 一次且不触发废墟 12；玩家死亡跳过遭遇且 GameOver/无 pending/12 未消费；直接 AI 死亡触发 67 并计入 settlement trace；种子 42 撤退落点单队列 67、真实面板、unique 12 一次；混合支持/不支持触发器阻断且不消费 unique/不开面板）；更新 `test/combat-r6-03-retreat-clock.test.mjs` 一处显式 rolls 400→410 以匹配 encounterCheck 事务 RNG 抽签，并更新 `test/creature-ai.test.mjs` 两处用例 4 个 `rngCursor` 断言计入 6 次 EncounterCheck 触发器抽签（断言保持严格等值）；定向 53/53、24/24 通过；`npm run build` 成功；`npm run test:full:fast` **342/342**（91 文件、0 失败、0 跳过，414.1s）；`npm run test:fast` 5/5；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s55-post-combat-encounters` 8/8；`git diff --check -- tools/pixi-port` 无问题。
- **边界**：搜寻类型 1（45）仅分类/阻断，未接入 `ScavengePanel` 世界队列；战斗类型 2 世界触发器未接入；AI 专属 1399 仍由真实剧情面板处理（分类为 `ai-exclusive`，无独立响应器）；睡眠 1542/伏击 13 与模板 2+ 复杂装备/护甲未在本阶段扩展；阶段 55 胜利/受伤/死亡/AI 死亡用例使用明确调试夹具验证入口分流，不冒充阶段 54 自然胜利。


### 阶段 56 · 战斗奖励和宝物归属

- **实现**：`InventorySystem.ownershipAudit()` 统一审计 UID 唯一性、`nextUid > maxUid`、父子/容器/槽位/组件引用、地面与营地主容器引用和未放置列表；`debugRewardOwnershipAudit` 进一步校验 `battleLastAIDeath` 的 `drops` 与 `corpseTreasure.generatedUids`/`aiItems.rootUids` 一一对应、父容器 `contents` 与 `parentUid` 一致、耐久有限。修复 `adoptPlainItems` 导入 AI 私有库存（其 UID 从 1001000000 起）后 `nextUid` 未推进导致 `nextUid <= maxUid` 的真实归属缺陷；容量失败回滚后 `nextUid` 与生成物完整恢复，重试不会重复 UID/物品。
- **原版依据**：`src/AICreature.as:1498-1505`（KillCreature/GetItems/GetTreasure/DropItem）、`src/Creature.as:761,1937`（死亡与 DropItem）、`src/TreasureGroup.as:28-110`、`src/GUIInventory.as:2031`（ground/camp 容量与溢出）、`src/DM.as` ApplyEncounter 奖励放置。
- **测试与结果**：新增 `test/combat-s56-reward-ownership.test.mjs` 2 项：模板 2 AI 死亡（尸体 402 + 嵌套容器 + AI 装备）后审计无重复 UID/断链、子物品归属容器且不单独掉落、耐久有限，存档/重复读档/刷新读档归属一致；地面与营地全满时 `nextUid` 和归属审计完全回滚，释放空间后用同一随机流重试，掉落 UID 唯一且审计通过。`npm run build` 成功；定向 2/2；`npm run test:fast`、`npm run test:infra`、`PIXI_TEST_LEGACY=1` 定向通过。
- **边界**：AI LootHex/DepositLoot 搜刮仍不在范围；模板 2+ 复杂装备/护甲继续阻断；自然胜利沿用阶段 54 夹具边界。

### 阶段 57 · 完整伤口队列

- **实现**：`WoundSystem` 增加可审核日志（`WoundAuditEntry`/`auditLog`/`captureAuditState`/`restoreAuditState`/`recordExternalMutation`），覆盖 `damage`（切割/钝击/流血/疼痛/感染与重复伤口）、`condition-add`/`condition-remove`（伤口条件）、`creature-condition-add`/`remove`（阈值条件链 204/198/205/189/186 等）、`use-item`（清洗/药物）、`clean-and-dress`、`armor-wound`、`end-turn`（愈合/失血/免疫/疼痛）及调试字段写入；每条记录含 seq、时间、owner、woundId、前后字段与条件差异。日志纳入 `captureMedicalState`/`restoreMedicalState` 与 `CombatWorldSnapshot`，失败事务回滚同时恢复日志；`debugWoundAudit`/`debugClearWoundAudit` 暴露审计。
- **原版依据**：`src/Wound.as`、`src/Creature.as` ProcessConditionQueue/CauseWound、`src/GUIInventoryWound.as` Damage/UseItem/EndTurn、`data/conditions.xml` 与 `generated/wound-slots.json`。
- **测试与结果**：新增 `test/combat-s57-wound-audit.test.mjs` 2 项：切割/钝击/重复伤口/流血/疼痛/感染/绷带 160/夹板/清洗/EndTurn 审计及 seq 递增；双页同种子伤口字段、RNG 调用计数、审计完全一致，`EndDMTurn` validate 故障回滚伤口与审计日志、提交后追加审计。`npm run build` 成功；定向 2/2；`stage7`+`medical-fixation` 10/10；`PIXI_TEST_LEGACY=1` 2/2；`npm run test:fast`、`npm run test:infra` 通过。
- **边界**：审计日志仅在运行期与事务快照中保留，不写入 `nsSGv1` 存档；AI 伤口日志仍由 `ai-wounds` 独立路径记录。

### 阶段 58 · 医疗用品使用规则

- **实现**：`ItemUseSystem.useItemNew` 增加 `apply-throw`/`validate-fail` 故障注入并在失败时完整恢复库存、伤口、医疗状态与伤口审计日志；`debugUseItemNew` 透传故障选项。核对 `GUIInventoryWound.UseItem`/`GUIInventorySlot.UseItem` 无时间或 AP 消耗，清洗/包扎/夹板/止血/药物使用均按 XML `vUseConditions`、`vUseSlots`、`vEquipSlots`、耐久与充能材料校验。
- **原版依据**：`src/GUIInventoryWound.as:837-855`（UseItem 无时间消耗）、`src/GUIInventorySlot.as:643-672`、`src/GUIInventory.as` UseItemNew/ReleaseItem、`data/itemtypes.xml`（98.1/4.2/22.0/94.0/94.1）与 `data/conditions.xml`。
- **测试与结果**：新增 `test/combat-s58-medical-panel.test.mjs` 2 项：真实健康面板选择 104、拖拽 4.2 包扎（staunched/160/槽位）且日期/回合/AP 不变；拖拽 98.1 到非法部位 103 拒绝且无消耗/无状态变化；94.0 缺 94.1 充能材料不提供动作且 `not-charged` 原子拒绝；0 AP 下点击真实医疗动作清洗伤口成功、定时条件 82 剩余时长不变；apply/validate 故障注入完整回滚库存/伤口/条件/审计后正常重试成功。`npm run build` 成功；定向 2/2；`stage7`+`medical-fixation` 10/10；`PIXI_TEST_LEGACY=1` 2/2；`npm run test:fast`、`npm run test:infra` 通过。
- **边界**：AS3 医疗面板本身无时间消耗，故“时间不足”按原版无时间门槛 + 0 AP/定时条件边界验证；复杂手术/战斗医疗与 AI 自救仍不在范围。

### 阶段 59 · 睡眠与惊醒结算

- **实现**：`creature-world.ts` 不再将睡眠玩家邻格接近整回合阻断，而在 AI 计划步标记 `wakesSleepingPlayer` 并在该步后停止后续移动；玩家所在格仍保持 `combat` 阻断。`world-session.ts` 的 `stepAutoTurnOnce` 在应用 AI 计划后按 `PlayState GASESTATE_DMRUNNING DONE` 语义调用 `Asleep=false` 自动惊醒，成功时输出“附近有生物，你惊醒了。”、移除睡眠条件 18、恢复 AP 并结束自动睡眠且不推进小时；失败则继续原有睡眠回合。零遭遇路径点（encounterId 0）到达后消费路径点，不再误阻断。AI 睡眠仍与玩家睡眠区分并保持原子 unresolved 阻断。
- **原版依据**：`src/PlayState.as:390-412`（MoveCreatures DONE 自动 `Asleep=false`）、`src/Creature.as:1567-1610`（Asleep setter 概率/AP/条件 18）、`src/AICreature.as:1130-1142`（路径点到达入队）、`src/Creature.as:1001-1077`（EndTurn 睡眠债/饥饿/口渴/时间）。
- **测试与结果**：新增 `test/combat-s59-sleep-wake.test.mjs` 3 项：睡眠固定时钟推进 3 小时、睡眠债下降、饥饿/口渴增加、AP 恢复、跨午夜日期递增；睡眠质量 0.5 vs 1.0 睡眠债衰减公式精确差异、睡眠状态/条件/日期存读档重复加载一致并可继续醒来；同格战斗阻断睡眠、AI 睡眠独立原子阻断。更新 `test/creature-ai.test.mjs` 邻近惊醒用例为新语义（AI 落邻格、玩家醒来、条件 18 移除、AP 恢复、时间不推进）并保留严格断言。`npm run build` 成功；定向 3/3；`creature-ai.test.mjs` 30/30；`PIXI_TEST_LEGACY=1` 3/3；`npm run test:fast`、`npm run test:infra` 通过。
- **边界**：AI 睡眠/清醒 EndTurn 仍为原子 unresolved 阻断；战斗内睡眠与睡眠中偷窃惊醒仍由既有战斗/遭遇边界处理。

### 阶段 60 · 饥饿、口渴和消耗品

- **实现**：消耗品继续统一走 XML `aUseConditions`（如 98.1 水 36、98.2 脏水 36/429、101.6 生肉 48/405、101.10 变质肉 48/84/77），永久条件只应用字段效果、非永久条件进入条件队列；食物/饮水腐坏走 `ItemInstance.TimeDegrade`（`fDegradePerHour`）与 `ReplaceDegradedItem`/`vDegradeTreasureIDs`（101.9 生肉条经表 54 变质为 101.10，101.6 经 397 变质为 101.8）。新增 `debugTimeDegradeWorld` 暴露 `EndDMTurn` 真实地面/营地时间腐坏钩子，便于固定时间测试。
- **原版依据**：`data/itemtypes.xml`（98.1/98.2/101.6/101.9/101.10/101.8 等 `aUseConditions`/`fDegradePerHour`/`vDegradeTreasureIDs`）、`data/conditions.xml`（33/36/48/77/78/84/405/429 及 poison 链）、`data/treasuretable.xml`（54/397）、`src/ItemInstance.as:984-1148`、`src/Creature.as:1001-1077`。
- **测试与结果**：新增 `test/combat-s60-food-water-consumables.test.mjs` 3 项：不同时段/重复使用水与生肉、债务按 XML 精确变化、地面容器保留且不变量通过；生肉 5h 未腐坏、21h 经真实时间腐坏钩子替换为 101.10，食用变质肉只减 1 食物债并施加 48/77，24h 后 77 按 chanceNext 转为 78/65/607，脏水 429 1h 后转为 40/48；apply/validate 故障注入完整回滚食物/饮水/库存后重试成功。`npm run build` 成功；定向 3/3；`stage7` 8/8；`PIXI_TEST_LEGACY=1` 3/3；`npm run test:fast`、`npm run test:infra` 通过。
- **边界**：无独立“保质期”字段，腐坏按 XML 耐久/替换表实现；生食/脏水随机疾病仍使用条件 `vIDNext`/`vChanceNext` 与事务/生产 RNG；容器内容物腐坏仅在可见地面/营地 EndDMTurn 与角色装备/携带物路径触发。

### 阶段 61 · 死亡与 GameOver 细节

- **实现**：`WorldSession.updateStatus` 的指针状态（饥饿 2、脱水 32、体温 9/15、失血 176、感染 184 等）在写入致命条件时调用 `WorldHost.onFatalCondition`，经 `EncounterEngine.markPlayerDead` 置 `alive=false` 并记录含条件 ID/描述的死因与死亡消息；正式 `EndTurn`/`EndDMTurn`、睡眠/休息自动回合在玩家死亡后自动执行 `runCombatTransactionPlayerDeath`，完成 EndGame、GameStats、DeleteSave、GameOver 与战斗/队列清理；`BattlePlayerDeathSettlement` 死因统一取致命条件描述，GameOver 的 stats/log/conditions/clipboard 与死亡当帧快照一致。
- **原版依据**：`src/Creature.as:1001-1150,1287-1455,2279-2291`（EndTurn/UpdateStatus 阈值 AddCondition 与 Alive setter）、`src/PlayerCondition.as:214-239`（bFatal 置 Alive=false）、`src/Creature.as:761-790`（KillCreature 移除与消息）、`src/Player.as:147-151`（KillCreature 后 UpdatePlayer）、`src/PlayState.as:1302-1378`（EndGame/LogPlayerStats/CheckPlayerDeath）、`src/GameOverState.as:35-190`（GameOver 文本/复制/返回菜单）。
- **测试与结果**：新增 `test/combat-s61-death-causes.test.mjs` 6 项：真实 `wait` 回合使食物债越过 168 触发致命条件 2 并自动 GameOver（UI/地图/队列/日志/存档删除/复制/重开一致）；真实 `wait` 使水债越过 72 触发 32；真实 `wait` 的伤口感染免疫损失触发 184；真实 `wait` 的未包扎流血触发 176；真实 `wait` 使条件 193 到期链入 196；真实战斗面板 `90.70` 确认让 AI `90.33` 命中头部越过 0.9 触发 194 并自动清理战斗/AI。`npm run build` 成功；定向 6/6；死亡/睡眠/医疗相关回归 26/26；`PIXI_TEST_LEGACY=1` 定向 6/6；`npm run test:fast`、`npm run test:infra` 通过。
- **边界**：`debugWorldAddCondition` 直接夹具仍保持显式死亡事务（兼容既有窄范围阻断测试）；AI 的饥饿/口渴/感染指针阈值尚未接入 AI EndTurn；玩家无尸体实体，AI 尸体继续走 `nCorpseID` treasure 与地面/营地掉落事务。


### 阶段 62 · 普通世界事件目录

- **实现**：`SUPPORTED_WORLD_ENCOUNTER_IDS` 扩展为 `[67,23,134,1399,2215,70,2250,65,2262,2263,840,841,869,2251,2252]`，新增 10 个普通剧情遭遇：70（XML L2036）→2250（L66927）、65（L1876）→2262（L67304）/2263（L67330）、840（L25169）→841（L25195）/869（L25989）、2251（L66955）→2252（L66989）；修复 `WorldSession.setPendingWorldEncounterCurrent` 以响应目标替换 `pendingWorldEncounter.encounterIds` 当前顶部条目，保证链式响应正确出队并保留同格后续触发器。
- **目录**：新增 `WORLD-ENCOUNTER-CATALOG.md`，扫描 encounters 2264 条（type 0=2228、type 1=29、type 2=1、type 3=6）、encountertriggers 133 条（loc112/date10/hex19/unique107/repeat25）、127 个被引用遭遇全部 type 0、forbiddenhexes 16 条、barterhexes 3 条；按 XML 行号、触发器、前置条件、响应目标/物品/概率、奖励/移除 treasure 分类列出并标注支持状态。
- **原版依据**：`data/encounters.xml`（65/70/840/841/869/2250/2251/2252/2262/2263 行号见目录）、`data/encountertriggers.xml`（trigger 11 L180、13 L210、112 L1695、118 L1785 等）、`data/treasuretable.xml`（764 含 90.12/90.119）、`data/conditions.xml`（342 使用犬人诱饵）、`src/DM.as` EncounterCheck/NextEncounter 与 `src/Encounter.as`。
- **测试与结果**：新增 `test/world-s62-story-encounters.test.mjs` 4 项：真实触发器 13 进入 70→2250、真实触发器 11 进入 65 并分支 90.12→2262/90.119→2263、真实触发器 118 进入 2251→2252（同格 13 时处理 70→2250）、真实触发器 112（夜晚条件 342）进入 840 并分支 0.25→841/0.75→869，均验证 XML 行号、真实 `wait`/遭遇面板点击及响应后存读档持久化。`npm run build` 成功；定向 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；既有世界/存档回归 10/10；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过。
- **边界**：当前支持 15 个世界剧情遭遇；目录中其余触发遭遇（如 27→84、135→138/136/137、26 底特律大门、249→237 等）仍为未支持状态，留给后续阶段按前置条件/响应目标/奖励补全。


### 阶段 63 · 搜寻系统完整分支

- **实现**：`WorldSession.currentGameHour` 修正为 `Date.UTC(year, month-1, day) + hour*3600000` 连续小时（支持小数小时，匹配 AS3 `Date.getTime()` 的 `UpdateScavengeItems` 刷新计算）；`ScavengeSession.buildPool` 按 `Creature.GetCamp().GetItems()` 递归加入当前营地内容物并允许 `GetCamp()` 懒创建默认营地；`Encounter.HandleScavengeResponse` 生物警觉改为真实行为：扫描当前格+半径 1–4 的 `AICreature`，对 `m_fMoraleHidden >= 0` 者设置 `m_tilHome = 玩家当前格`，否则调用 `CreateTension`（每个生成生物扣减 `m_fLastReward` 30s，写入 `lastRewardMs` 并同步 `ScavengeSession.rewardClockMs`）；`scavTutorialSeen`（`bScavTut`）写入 `CombatWorldSnapshot`、序列化与校验并在读档恢复。
- **原版依据**：`src/PlayState.as:1954-1974`（PlayerScavenge/42/69/bScavTut）、`src/Encounter.as:448-635`（HandleScavengeResponse 生物警觉与奖励时钟）、`src/DM.as:235-305`（CreateTension 生成与 30s 扣减）、`src/org/flixel/FlxHexTile.as:449-512`（UpdateScavengeItems 时间刷新）、`src/MapUtils.as:245-350`（GetVisibleHexes 触发刷新）、`src/GUIInventory.as:3370-3500`（UpdateEncounterItems 池包含 `GetCamp().GetItems()`）、`src/PlayState.as:3470-3500` 与 `src/SaveGameData.as`（bScavTut 存读档）。
- **测试与结果**：新增 `test/world-s63-scavenge-branches.test.mjs` 4 项：真实 UI 重复搜寻耗尽 5 站点、跨日刷新后重新生成并重复搜寻、存读档恢复教程标记/站点/地面物品且新页面不再显示教程；营地物品进入搜寻 51 响应池与预览加成、昼夜光照对预览条比例；地面满容量时保底奖励 26.4 保留为未放置并提示；AI 警觉重定向 `home` 到玩家格与负 `m_fMoraleHidden` 触发 `CreateTension` 生成真实生物并扣减奖励时钟。`npm run build` 成功；定向 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；相关既有回归 29/29；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过。
- **边界**：搜寻沿用原版无事务流程；CreateTension 生成生物的装备/营地/战斗初始化仍记录为未实现；搜寻不使用独立天气分支（仅地块 `lightLevels`/时间片、DMC 系数与玩家 MinLightLevel）；`long-flow-r7` 因 `GetCamp()` 懒创建默认营地 12.1 更新为严格断言默认营地+奖励营地 12.11 两个条目。


### 阶段 64 · 世界触发器优先级

- **实现**：`game-data.ts` 的 `encountertriggers` 布尔列改为与 AS3 `DataHandler.StrToBoolean` 一致的 `!== '0'` 语义（`bUnique='2'` 的触发器 6 正确解析为 unique）；`WorldSession.encounterCheck` 日期条件按 AS3 `Date.hours` 整数小时（`Math.floor(date.hour)`）比较，`game-state.ts` 开场触发器同样使用整数小时；`conditionsSatisfiedBy` 仅在 `price > 0` 时比较金钱；`EncounterCheck` 的 `creatures=true` 参数在生物/同格接触后提前返回，不再运行世界触发器（对齐 `DM.EncounterCheck` 与 `PlayState.as:425`）；无遭遇 tension 判断跟踪循环内最后触发遭遇（包含 encounter id 1 的 null 遭遇），与 AS3 `_loc4_.m_nID == m_nNullEnc` 一致。
- **分离审计**：`WorldSession.lastTriggerScreening` 记录本次筛选的格子/地形/日期（含 `jsMonth` 与 `dateCheckHour`）、`remainingTriggerIds`，以及每个候选触发器的 `locBased/dateBased/hexBased/unique/aiPassable`、区域、生效的 `hexTypes`/`dateMin/dateMax`、`chance`、逐步 `checks`（`hex`/`date`/`location`/`chance`/`preconditions`，未到达步骤为 `null`）、`roll`、`triggered/queued/uniqueConsumed` 与失败原因；`lastEncounterQueueAudit` 独立记录队列 `outcome`（`queued`/`blocked`/`empty`/`skipped`）、触发/遭遇顺序、unique 匹配与消费、每个遭遇的 `kind/supported/issue`、队列前后快照（`pendingWorldEncounter`/`pendingEncounters`/`combatEncounterQueue`/`blocked`/剩余与已消费触发器）、不支持批次回滚结果和 tension 时钟检查。两个审计字段通过世界状态快照与 `debugLastTriggerScreening`/`debugLastEncounterQueueAudit` 暴露；仅运行期记录，不进入 `nsSGv1` 存档，快照回滚时清空。
- **顺序/唯一/回滚**：保持 `remainingTriggers` XML 顺序与 `DM.NextEncounter` 尾弹；同格多个触发器按顺序全部入队，unique 仅在支持队列/空遭遇路径消费并移除动态禁区；不支持批次保持原子阻断，恢复 `remainingTriggers`/`consumedTriggers`、不消费 unique、不移除 forbidden，并保留已抽取的筛选随机数（符合 AS3 抽签顺序及 AI 死亡 settlement 游标契约）。原版 `EncounterTrigger` 无独立冷却字段，冷却类门槛由 unique 一次性消费、60 秒 tension spacing 与跨日商店补货条件 807 实现。
- **原版依据**：`src/DM.as:508-630`（EncounterCheck 战斗/生物专属/世界触发器顺序/unique 移除/tension/RestockShops）、`src/EncounterTrigger.as:49-79`（hex/date/loc/chance/preconditions）、`src/DataHandler.as:1330-1370,2102-2105,2980-3095`（触发器解析、StrToBoolean、Add/Remove/ResetEncounterTriggers 与禁区环）、`src/PlayState.as:425`（creatures-only 检查）、`data/encountertriggers.xml`（133 条；触发器 3/4/6/12/13/17/111/112/113 等）。
- **测试与结果**：新增 `test/world-s64-trigger-priority.test.mjs` 4 项：筛选记录与前置条件失败、`bUnique=2` 触发器 6 唯一匹配并在不支持遭遇 1737 上原子回滚；同格废墟三个支持 unique 触发器 3/12/17 按 XML 顺序入队 `[23,67,134]` 并真实面板 134→67→23 出队、筛选与队列审计分离、消费后不再触发并记录 tension 时钟；同格 3/4/13 含不支持 26 时阻断并记录队列顺序 `[23,26,70]` 与回滚前后快照；creatures-only `stepAutoTurnOnce` 跳过世界触发器。`npm run build` 成功；定向 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；相关回归 11 文件 70/70（含 `combat-s55`、`combat-r4-03`、`combat-r6-03`、`creature-ai`、`long-flow-r7`、`save-*`、`world-*` 与阶段 64）。
- **夹具调整**：`combat-r6-03-retreat-clock` 的回合日期为 6.03h，按 AS3 整数小时触发器 112（0–6 点）现在参与抽签，严格预期 `rngDraws` 41→43、62→63（含故障重试 62→63）；`combat-s55-post-combat-encounters` 混合批次夹具改到 `43,118`（触发器 3 支持 + 唯一触发器 6 不支持 1737，阶段 62 已使原废墟触发器 13/遭遇 70 受支持）；`creature-ai` 低光 109 夹具改用 `debugAdvanceDateHours` + `debugSetSunlightEnv` 设置 20h/黎明，避免 14 小时 `playerEndTurn` 在阶段 61 死亡结算下冻死玩家。完整套件 `test:full:fast` 372/372（100 文件、0 失败）通过；另暴露三个阶段 61 遗留夹具并按其正确死亡语义更新：`combat-r4-06` 在继续等待前止血并恢复基础生命/免疫与饥渴（避免失血致命条件 176 致死）；`combat-death-audit` 断言血量 0 触发 `UpdateStatus` 致命条件 176 与 `alive=false`，同时审计仍不结算 GameOver；`combat-s60` 在 24h 中毒时序推进前加条件 25 并清零饥渴债务，避免致命条件 9/32 干扰。断言强度不变。
- **边界**：触发器审计为运行期诊断，不写入存档；未支持的触发器遭遇仍原子阻断而非模拟；tension 生成生物的装备/营地初始化仍为既有未实现边界；`RestockShops` 跨日补货仍沿用阶段 45 的 EndDMTurn 调用点。


### 阶段 65 · 禁区和特殊地图格

- **实现**：`game-data.ts` 过滤 `hextypes.vCondIDs` 的空值/0，仅保留 `n > 0` 的地形条件；`creature-world.ts` 的 `spawn` 按 AS3 `Creature.Spawn`/`PlayState.AddCreature` 仅拒绝缺失模板、空/不可通行地形和玩家模板 23，不再在生成阶段拒绝可通行的 barter/forbidden 格（AI 寻路由 `canCreatureEnter` 继续拒绝禁区/商店）；`createTension` 候选按 `DM.as:261` 使用 `exploredState > 0 && type.passable && forbidden <= 0`，不再排除 barter 商店格；新增 `alignCreatureToTile(c, oldTile, newTile, nowMs)` 移除旧地形 `condIds`、添加/重置新地形 `condIds`、在非隐匿（120/121）时添加并重置 JustMoved 98 计时，并按对齐前属性/AP 留气味；`applyPlan(plan, nowMs)` 记录旧格并在非 `noAlign` 步骤调用对齐，世界休息/自动回合/EndTurn 及战斗落点传入 `gameNowMs()`；`restoreMapTerrain` 读档时按 `barterHexes` 重新设置 `barterTile`；`alignPlayerToHex` 处理旧/新地形 `condIds` 与 JustMoved 98（非 120/121）后再更新营地/可见性；战斗退出 `cleanupActor` 落点改为对完整 6 格 `getHexRing`（含越界 null）按 `floor(draw()*ring.length)` 抽签并向后扫描合法且非当前格的落点，玩家与 AI 落点均调用对齐逻辑。
- **原版依据**：`src/DM.as:261`（CreateTension 候选与禁区/商店）、`src/Creature.as:1628-1655`（ExitBattle/TeleportRange 完整 GetHexRing）、`src/AICreature.as:898`（移动后 AlignCreatureToHex/CanEnterHex）、`src/PlayState.as`（AlignCreatureToHex/AlignPlayerToHex/AddCreature）、`src/DataHandler.as`（forbiddenhexes/barterhexes/hextypes 解析）、`data/forbiddenhexes.xml`、`data/barterhexes.xml`、`data/hextypes.xml`（hextype 15/29 的 `vCondIDs` 457/618）。
- **测试与结果**：新增 `test/world-s65-map-rules.test.mjs` 5 项：禁区/商店格拒绝 AI 但玩家可进入并重置 JustMoved 98；玩家移动拒绝覆盖非邻格/不可通行/超重/无 AP 以及睡眠时地图点击忽略；特殊地形条件 457/618、营地 394、JustMoved 98 随真实移动/自动回合/存读档保持并在离开时移除，商店触发 70→2250/65→2263 与离开商店触发 118→2251→2252 均经真实遭遇面板结算；AI 自动回合跟随气味进入 hextype 29 并附加 618/98，定时条件 618 的 `vIDNext` 使 AI EndTurn 保持原子拒绝并记录 `unsupported`，存读档恢复 AI 地形条件/禁区/商店模式；边界 (0,192) 战斗面板 90.50 撤退落点按完整 ring 抽签（draw 0.2）跳过 null 落到 (0,194)，关闭战场并应用战后条件 376。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 真实渲染定向 5/5；`npm run test:fast` 5/5（6280ms）；`npm run test:infra` 5 项自检通过；完整套件结果见最终验证。
- **夹具调整**：阶段 65 正确在真实移动入战后附加 JustMoved 98，导致 `combat-r3-search-sight` 的检测基线 0.5→0.75 与 seed 6 玩家可见性变化；两处用例在进入默认战斗夹具后显式移除瞬时条件 98（并在 seed 6 用例调用 `debugResetUsSpotted('player')` 重算缓存视野），保留原严格断言并验证 141 叠加/到期与未见目标阻断。`combat-r4-02-pounce` 的 seed 6 未见目标夹具同样移除瞬时 98 并重算视野；断言强度不变。完整套件 `test:full:fast` **377/377**（101 文件、0 失败）通过。
- **边界**：AI 营地条件 394 依赖 `AICreature` 自身营地槽/`GetCamp` 随机流，暂记录为边界并沿用既有玩家营地 394 机制；不改变 spawn 初始 JustMoved 对齐以保持既有 AI 夹具；AI 定时条件 `vIDNext` 未实现前 EndTurn 继续原子拒绝；边界战斗落点测试使用明确 AI 视野/随机数夹具（条件 556、detectionLevel 999、显式 rolls）验证面板入口，不冒充自然战斗胜利；不支持遭遇（如 1190/26）继续原子阻断并阻断存档。


### 阶段 66 · 天气、昼夜和视野

- **实现**：`world-core.ts` 的 `getTimeOfDayHour` 与 `WeatherSim.temperature` 使用 `Math.floor(date.hour)` 对齐 AS3 `Date.getHours()` 的整数小时；`world-session.ts` 的 `alignPlayerToHex` 直接使用传入事务 `roll` 执行营地物品、可见性与移动时间腐坏（移除未注入时的 `Math.random` 回退），`updateDate(rng)` 的天气更新与跨时段 `updateVisibility` 搜刮刷新统一消耗传入事务 RNG，`endDMTurn` 调用 `updateDate(rng)`，使天气/昼夜/可见性抽签进入事务 rolls 并在失败时随世界快照与 RNG 原子回滚；存档校验新增 `validateWeatherRaw`（`weather`/`weatherLast` 的温度/降水/阴云数值有限及布尔/字符串字段类型）及 `timeOfDay`/`sheetIndex`/`prevTimeOfDay` 0..5 整数校验；`game-state.ts` 的 `debugAdvanceDateHoursForTest` 保留小时小数（年/月/日/小时+分钟/秒/毫秒），用于真实跨时段夹具。
- **原版依据**：`src/WeatherNode.as:279-305`（`GetTimeOfDay` 使用 `param1.getHours()` 整数小时）、`src/WeatherNode.as:373-467`（`UpdateWeather` 温度/降水/阴云/天空随机顺序与旧天气权重）、`src/WeatherNode.as:681-693`（`GetTemperature` 使用 `param1.getHours()`）、`src/PlayState.as:1781-1793`（`UpdateDate`：更新天气→时段消息→`SwapImage`→`UpdateVisibility`）、`src/PlayState.as:1796`（`UpdateVisibility` 刷新视野/搜刮/光照）、`src/PlayState.as:2131-2146`（`AlignPlayerToHex`：`UpdateCampItems`→`UpdateVisibility`）。
- **测试与结果**：新增 `test/world-s66-weather-visibility.test.mjs` 4 项：小数小时时段分桶与天气公式/抽签流逐值匹配 AS3；跨 9 点换时段事务将可见性/搜刮抽签纳入 rolls、`validate-fail` 原子回滚日期/时段/图块/天气/可见性并重试成功；昼夜光照、模糊 109/AP 钳制、AI 可见格/侦测公式、隐蔽 120 与战斗面板命中预览随光照/天气变化；真实 `wait` 跨到 22.5h 夜晚打开真实首次黄昏遭遇 23、经真实遭遇面板结算后保存/刷新读档恢复天气/时段/图块/条件、损坏天气存档被原子拒绝。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 4/4；定向回归 24/25 后按新增事务天气抽签将 `combat-r6-03-retreat-clock` 显式抽签夹具 410→411 并复跑 3/3；`npm run test:fast` 5/5（5931ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **381/381**（102 文件、0 失败、0 跳过，454.9s）通过。
- **夹具调整**：`combat-r6-03-retreat-clock` 的 `createTension` 无生成场景原先显式提供 410 个抽签，阶段 66 将 `endDMTurn` 的 `updateDate(rng)` 天气抽签纳入事务 RNG 后需第 411 个，夹具扩为 411（断言保持严格等值）；`creature-ai` 5 处既有 AI 回合夹具因天气/跨时段可见性抽签进入显式 RNG 流而调整：TimeToSleep 用例 `rngCursor` 10→16、9→15、8→117（含 6 次天气抽签与 103 次跨 9 点可见性搜刮抽签），EndTurn 用例 6→12（6 次天气抽签），其余 3 处提供足够显式抽签序列并保留原 AI 行为断言；阶段 66 存档测试使用 `Math.random=()=>0.5` 固定真实 `wait` 天气抽签，并通过真实遭遇面板解决夜晚触发器 3 的遭遇 23，再验证存读档；不冒充自然流程之外的战斗/遭遇。
- **边界**：天气粒子/雨雪音效与天气视觉特效仍留给阶段 82；`advanceTurnForTest` 探针保留显式 `Math.random` 语义（非正式用户入口）；不支持遭遇继续原子阻断并阻断存档。


### 阶段 67 · 地图移动成本和路线

- **实现**：`world-core.ts` 新增 `getHexNeighbors`（按 `MapUtils.GetHexDistance` 的 odd-r 偏移返回 N/NE/SE/S/SW/NW 六邻格）与 `findHexRoute`（仅可通行格、地形 `nTerrainCost` 为边权的最小成本 Dijkstra，等权按固定方向顺序）；`world-session.ts` 新增 `planPlayerRoute` 与 `autoWalkPlayer`：Shift+点击地图触发，逐格调用正式 `movePlayer` 事务，保留每步地形/负重/受伤条件对 `m_fMoveCost`、`m_fFatigueModifier`、`fMovesPerTurnModifier` 的实时修正、JustMoved/可见性/触发器/战斗接触与失败回滚；遇 `pendingWorldEncounter`、`battle`、`blocked`、`no-ap`、`unsupported-contact` 或非法路线停止并记录运行期 `lastRoute`（planned/completed/plannedCost/totalCost/steps/reason），普通点击仍保持 AS3 `MovePlayer` 单步/非邻格静默忽略语义；`world-screen.ts` 接入 Shift+pointer 点击并输出 `lastRoute`，`main.ts` 暴露只读 `debugPlayerRoute`/`debugPlayerNeighbors`。
- **原版依据**：`src/MapUtils.as:81-96`（GetHexDistance 六邻格距离）、`src/PlayState.as:2193-2238`（MovePlayer 相邻检查/负重 56/AP/地形成本/疲劳/奔跑预备/EncounterCheck）、`src/PlayState.as:2131-2146`（AlignPlayerToHex）、`src/Creature.as:391-395`（负重 54/55/56/102 阈值）、`data/hextypes.xml`（nTerrainCost/bPassable）、`data/conditions.xml`（54/55/56/120/121/123/175/179 的移动/疲劳/AP 修饰）。原版没有多步自动行走；Shift+点击路线为移植扩展，复用相同单步事务，不改变普通点击和平衡。
- **测试与结果**：新增 `test/world-s67-movement-route.test.mjs` 5 项：地形/奇偶六邻格成本、条件 54 负重/179 重伤疼痛/56 过重阻断与单步 AP/疲劳精确算术；加权路线规划与 Shift+点击连续移动、普通远格点击仍忽略；路线踏入底特律触发器队列 11/13（遭遇 65/70）中断并打开真实面板；AP 初始/途中不足、不可通行与同格 ShowItems 边界；模板 2 专属遭遇 1328 使首个路线步骤原子回滚且世界/AP/日期/存档字节不变，清除条件后同路线重试在战斗接触处中断。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 5/5；相关回归 29/29（stage4/stage65/stage66/存档审计/自然接触）；`npm run test:fast` 5/5（6101ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **386/386**（103 文件、0 失败、0 跳过，451.8s）通过。
- **边界**：路线只按地形成本选路，不避开 AI/触发器/商店格，遇到交互按正式入口停止；自动行走不跨遭遇/战斗自动推进；多步路线不是单一整段事务，每步独立提交/回滚，失败步骤保留之前已提交步骤；`lastRoute` 为运行期状态，不写入存档。


### 阶段 68 · AI 目标选择

- **实现**：`creature-world.ts` 的 `planTurn` 按 AS3 `AICreature.Move` 重写可见格/占用者顺序扫描：367/464 强制玩家目标（136/460/461 过滤）、同阵营计数与可见高领袖选择及继承 `m_tilHome`、无可见同阵营时按 `this.creatures` 顺序回退 3 格内记录高领袖、条件 495 禁止跟随；敌对 AI/玩家目标用 `canDetect` 双向可见判定、友好声望/敌对计数、目标 `m_fMorale`（条件 151 改取当前攻击模式 morale）、目标看不见观察者时 -1、距离修正与符号翻转计分，并按“更高分且为 AI 或首个目标”替换候选；`tileHostileScore <= 0` 时才按可见格顺序抽气味追踪（最后一个通过 0.85 判定的格生效）；`moraleSituHidden = morale + modeMorale + sameFactionCount*0.2 + positiveRep*0.1 - hostileRep*0.1 + moraleHidden + (midRoll-0.5)*0.5` 决定 `engaging`/`following`/`fleeing`，目标不可接近时按 AS3 再抽随机可通行格；条件 494 按可见格地面总价值选择最高价值非巢穴格并接近，`EncounterEngine.groundTotalValue` 通过 `itemTotalValue` 递归汇总地面物品价值；`heading` 改用原始 `getHexRing`（保留 null 槽）匹配 AS3 `GetHeading` 索引；保留暗处条件 109/AP 钳制、`lastFail` 门控与 494 搜刮/回巢阻断边界。
- **原版依据**：`src/AICreature.as:898-1260`（Move 活动抽签、低光 109、可见格/占用者循环、367/464/151/495 条件、目标计分与候选替换、气味追踪、领袖选择/回退、`TimeToSleep`、路径点/跟随/逃离/搜寻/回巢与 `GetHeading`）、`src/AICreature.as:1410-1437`、`src/Creature.as:1542-1560`（CanSeeCreature 严格小于）、`src/DataHandler.as`（creatures/conditions/factions XML）、`data/conditions.xml`（34/50/60/72/109/151/367/392/460/461/464/493/494/495）。
- **测试与结果**：新增 `test/creature-s68-ai-targeting.test.mjs` 5 项：固定随机流验证敌对目标计分替换（高 morale 第二占用者替换）与等分保留首个占用者顺序（`rngCursor=14`）；低士气目标逃离（`rngCursor=14`）与暗处森林格可见集排除远目标并添加条件 109（`rngCursor=15`）；可见多领袖按最高 leader 选择并继承其 home、条件 495 禁止跟随且保留自身 home（`rngCursor=14/15`）；气味追踪按可见格顺序由后通过格替换前候选（两方向均 `rngCursor=16`）；条件 494 按地面总价值接近（`rngCursor=14`）并在踏入地面搜刮格时整回合 `unresolved` 原子阻断（`rngCursor=0`、世界/日期/回合不变）。既有 `creature-ai.test.mjs` 30/30 通过。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 5/5；`npm run test:fast` 5/5（6063ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **391/391**（104 文件、0 失败、0 跳过，472.9s）通过。
- **夹具调整**：`creature-ai.test.mjs` 的 `Other-faction AI detection blocks only when CanSeeCreature succeeds` 原先只验证侦测阻断；按 AS3 目标计分后观察者无士气加成会逃离而非接触，因此给观察者夹具增加条件 392（+0.6 morale）使 `moraleSituHidden >= targetScore` 并继续走向接触；阻断断言保持严格，未删除或弱化任何断言。新增测试使用明确固定随机序列和显式视野/条件夹具，不冒充自然流程之外的战斗结算。
- **边界**：条件 494 实际搜刮物品、离巢存取、回巢 `DepositLoot`/装备容量与物品所有权仍未移植，遇到地面/回巢以整回合 `unresolved` 原子阻断；AI 营地条件 394/`GetCamp` 随机流、`AICreature.Spawn -> Move(false)` 的完整出生瞬间流程、`HandleEncounter`/商店/战斗结算仍为既有边界；目标选择中玩家作为目标时使用传入 `playerInfo` 或世界条件汇总的 morale/modeMorale/detection，不创建战斗；暗处条件测试使用森林格（type 5）与显式随机序列验证 109/可见集，不替代阶段 66 的完整昼夜测试。


### 阶段 69 · AI 路径和阻挡

- **实现**：`creature-world.ts` 的 `planTurn` 可见格占用者扫描改用计划位置表 `positions`（含本回合先前排序 AI 已规划的落点），不再用静态 `this.at(tile)`，使多 AI 同回合的领袖选择、敌对目标/占用者扫描与动态占位符合 AS3 `DM.MoveCreatures` 逐个生物移动后 `AlignCreatureToHex` 更新占位者的顺序；保留单步 `stepToward`/`ApproachHex` 六方向顺序与地形 `nTerrainCost` 扣费/疲劳、`canCreatureEnter` 对不可通行/商店 `barterTile`/动态禁区 `forbidden`/`lastFail` 的拒绝、`lastFailTimer` 倒计时与 `applyPlan` 在计时 `<0` 时清除 `lastFail`、其他阵营占用格整回合 `combat` 阻断、多 AI 接触在正式 `wait`/`endTurn` 经 `multiAIContactIssue`/`encounterCheck` 原子回滚且旁观者不被修改；玩家已消耗触发器 2 的中心格动态解禁并可进入。
- **原版依据**：`src/AICreature.as:898-1260`（Move 单步/多步循环、`ApproachHex` 方向与 `CanEnterHex` 禁区/商店/`m_tilLastFail` 门控、`AlignCreatureToHex` 后其他阵营占位停止）、`src/AICreature.as:1440-1496`（ApproachHex/CanEnterHex）、`src/DM.as:625-733`（UpdateCreatures 同格其他阵营战斗与 MoveCreatures 顺序）、`src/PlayState.as:405-431`（DMRUNNING）、`src/MapUtils.as:81-96,116-260`（GetHexDistance/GetHexRing）、`src/DataHandler.as:2970-3022`、`data/forbiddenhexes.xml`、`data/barterhexes.xml`、`data/encountertriggers.xml`（触发器 2 动态禁区环）。
- **测试与结果**：新增 `test/creature-s69-path-blocking.test.mjs` 5 项：单 AI 六方向路径与地形消耗（6 个同阵营 AI 从奇数行中心按 N/NE/SE/S/SW/NW 方向各移动一格，`rngCursor=24`；地形成本 2 的路径点配 `movesLeft=2` 只走一步并停住，`rngCursor=14`）；动态禁区/商店格门控与已消耗触发器 2 格开放（`canCreatureEnterFor` 与移动结果，`rngCursor=18`）；多 AI 计划占位更新（高领袖先移出可见范围，后行动 AI 不再看到旧位置的可见领袖且不跟随，`rngCursor=21`；同阵营占位格可进入 `rngCursor=14`；其他阵营旁观者占位格整回合阻断 `rngCursor=0` 且世界/旁观者不变）；`lastFail` 计时器跨回合倒计时与负计时清除后重试进入（游标 15/14/193/14）；正式 `wait` 下两名 AI 与玩家同格接触整回合回滚，地图/旁观者/存档字节不变并记录阻断消息。`npm run build` 成功；`PIXI_TEST_LEGACY=1` 定向 5/5；`npm run test:fast` 5/5（5828ms）；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **396/396**（105 文件、0 失败、0 跳过，475.3s）通过。
- **夹具调整**：无既有测试断言修改；阶段 69 新测试使用显式固定随机序列、条件/视野/位置夹具验证路径与阻断，不冒充自然战斗结算。
- **边界**：AI 仍按 AS3 `GetHexRing`/`ApproachHex` 单步方向移动（偶数行保留原版非整数坐标产生的空槽行为），不复用玩家阶段 67 的加权多步路线；`planTurn` 仍整回合先预检后应用，接触/禁区/`lastFail` 任一阻断不提交部分步骤；条件 500 停战占位、`HandleEncounter`、搜刮/存放、商店买卖与战斗结算保持既有边界；动态禁区只反映当前触发器状态，触发器新增/消耗流程沿用阶段 64/65 正式入口。

### 阶段 70 · AI 装备和战利品

- **实现**：`inventory.ts` 新增手持槽 20/21 整组同 defId 堆叠与 `socketStackNoSwap`/`unsocketStack`；`ai-equipment.ts` 重写为堆叠组感知的 `TakeItem`、EquipBestWeapon（`runEquipBestWeaponAI`）、`aiEquipmentModeChargesLeft` 与 `splitDroppedAIInventory`，无法安置的初始/位移物品按 AS3 `DropItem` 记录 dropped 根并交由世界地面/营地接收；`world-session.ts` 新增 `adoptAIEquipmentDrops`、`reequipAIForSelection`、AI 装备/条件 `ArmorWound` 护甲汇总，AI 攻击按真实装备模式/充能物品放电/耐久磨损结算并在耐久耗尽时原子拒绝，AI 死亡复用尸体 402 与装备掉落；`battle-runtime.ts` 支持 AI 远程 `90.41`；`world-screen.ts` AI 面板弹药显示 `充能配置N/chargesLeft 物品uid`。
- **原版依据**：`src/AICreature.as:1498-1505`（GetItems/EquipBestWeapon/DropItem）、`src/Creature.as:761,1937,2080`（死亡/ArmorWound）、`data/itemtypes.xml`、`data/attackmodes.xml`、`data/conditions.xml`。
- **测试与结果**：新增 `test/combat-s70-ai-equipment-loot.test.mjs` 4 项（自然种子 9 模板 2 面板/模式/弹药/护甲/负重/初始掉落/战斗存档拒绝；自然种子 9 AI 90.41 消耗弹药 10.0 与耐久、故障回滚、面板弹药更新；自然种子 2026 玻璃瓶耐久耗尽原子拒绝；自然种子 9 AI 死亡 402 尸体+6 件装备掉落、真实物品 UI 拾取、存读档/刷新归属）。`PIXI_TEST_LEGACY=1` 定向 4/4；`npm run build` 成功；定向回归 `combat-ai-equipment` 4/4、`combat-ai-attack` 1/1、`combat-ai-selection` 4/4、`combat-s53-natural-weapon-entry` 2/2；`npm run test:fast`、`npm run test:infra` 通过；完整套件 `test:full:fast` **400/400**（106 文件、0 失败、0 跳过）。
- **夹具调整**：`combat-ai-selection` 条件 151/远程拒绝断言更新为实际 pairRange 20 重算装备并提交 90.41 的严格断言，保留未解析装备/同阵营/367 拒绝；`combat-s53` 模板 1 自然条件 38 外套护甲按真实 ArmorWound 汇总由 0 更新为 3/1。
- **边界**：AI 武器/部件攻击后耐久耗尽（损坏替换分支）与玩家一致保持原子拒绝；自然模板 2 无夹具接触常因 AI 未发现玩家选择 90.61/90.38，真实面板交换对 90.61/90.38 仍阻断，远程攻击证据由正式 AI 攻击事务 API 驱动自然生成装备；AI 初始掉落容量全满原子回滚；玩家攻击模板 2/AI 护甲减伤仍未开放。

### 阶段 71 · AI 伤口和医疗行为

- **实现**：`ai-wounds.ts` 新增 AI 条件/状态引擎：stackable 条件计数与缺失起始时间预检、定时条件到期移除及 `idNext`/`chanceNext` 抽签（仅非 0 nextId 抽签）、字段立即副作用（睡眠/饥渴债务、核心体温、血液、免疫、疼痛、移动力、Asleep、KnockDown；stat modifier 由 `computePlayerStats` 派生，Crippled 仅占位）、条件阈值与 `ChainCondition`/`SetImmunity`、状态指针条件分组（休息/饥饿/口渴/负重/体温/血液/疼痛/感染/道德）；`MapCreature` 新增 `immunities`，`addAICondition` 拒绝免疫条件、`SetImmunity` 增删免疫并随快照/存档校验恢复；`AIWoundContext` host add/removeCondition 与 onOwnerUpdateStatus 改用新引擎，构造支持 encumberance 提供者；`setAIAsleep(false)` 按 AS3 Asleep setter 抽签并在移除条件 18 后用移除后的 stats 恢复移动力。`creature-world.ts` 的 `planTurn` 回巢生成 `sleepAtHome` step，`applyPlan` 调用 `setAIAsleep(true)`；`endTurn` 成为完整 AI EndTurn（预检未解析项 → 定时条件 → 移除 106 → `AIWoundContext.endTurn` → 食物/水债务 → 睡眠/清醒与醒来 setter → 移动力补充/储备 → 血液/免疫恢复 → `updateAIStatus` → detection/lastFailTimer），`aiEncumberance` 递归汇总装备负重；`unresolvedEndTurn` 不再阻断 asleep，仍阻断初始伤口、stackable 缺起始时间与不支持的条件链（如 529→530 的 Despawn）。`ai-battle.ts` 不再拒绝睡眠 AI，`selectAIMove` 按 `GetBattleMove2` 先抽 Asleep=false setter 签并记录 `sleep` 元数据：仍昏迷返回 `activity: 'Unconscious'`、`moveId: null`、`moveOrder: 0.5`、movesLeft=0 的无行动选择；醒来则移除条件 18、恢复移动力并重新校验继续正常选招。`world-session.ts` 接入 `ai.nowMsProvider`，战斗内 AI EndTurn 复用定时条件/伤口/睡眠/状态逻辑并允许睡眠 AI 结算（`aiCombatantEndTurn` 处理 sleepDebt/hoursSlept/醒来/AP 钳制），`runCombatTransactionEndDMTurn` 预检改用 `validateAITimedConditions`（保留玩家睡眠与致命目标拒绝），`runCombatTransactionAISelection` 校验睡眠 setter 的条件/移动力/睡眠债务变化与故障回滚，`endDMTurn` 传入小时、天气、时间戳与事务 RNG。
- **原版依据**：`src/AICreature.as:468-472`（EndTurn super 与 lastFailTimer）、`src/AICreature.as:533-538,900-905`（GetBattleMove2/Move 的 Asleep/Unconscious 分支）、`src/Creature.as:1001-1100`（EndTurn 条件 Update/移除 106/伤口 EndTurn/食物水债务/睡眠与醒来/血液免疫恢复）、`src/Creature.as:1287-1455`（UpdateStatus 状态指针）、`src/Creature.as:1524-1595`（ForceAwake 与 Asleep setter）、`src/Creature.as:2162-2190`（SetImmunity）、`src/PlayerCondition.as:141-230`（条件 Update/阈值/链式条件）、`src/GUIInventoryWound.as:356-405,743-786,872-878`（伤口 EndTurn、疼痛系数 0.33、疼痛钳制）、`src/PlayState.as:1409`（EndDMTurn）。
- **测试与结果**：新增 `test/combat-s71-ai-wounds-medical.test.mjs` 4 项：真实战斗 AI 伤口事务后经 90.104 退出并在世界地图 EndTurn 结算伤口愈合/失血/条件 106/默认状态指针（血液 1→0.6279 选 174、疼痛 0.677 选 178、疼痛 vital 按 `(oldPain-newPain)*0.33` 0.7525→0.6771878125）；战斗 EndDMTurn 血液 0.05 触发 UpdateStatus 致命条件 176、尸体 396 掉落 16.1 与死亡审计，以及 apply-throw/drop-fail/validate-fail 全量回滚；疼痛 0.4 选指针 179 将 3 AP 限为 1、疼痛 0.2 选指针 180 触发 Asleep 与条件 18/143/147 链；战斗 GetBattleMove2 睡眠 AI 抽 `sleep-wake` 签，失败时返回 Unconscious（order 0.5/movesLeft 0/activity Unconscious）并校验 apply 故障回滚，sleepDebt=0 醒来时移除条件 18、恢复 3 AP 并继续正常选招。`combat-end-dm-turn` 2/2；`creature-ai` 30/30；`combat-s54-natural-victory`、`combat-r7-normal-victory` 2/2；`combat-s59-sleep-wake` 3/3；`world-s65-map-rules` 5/5；`npm run build` 成功；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；完整套件 `test:full:fast` **404/404**（107 文件、0 失败、0 跳过）通过。
- **夹具调整**：`combat-s54-natural-victory` 与 `test-infra/natural-victory-seed-2026.json`、`combat-r7-normal-victory` 按 AS3 疼痛休克/昏迷与 SetImmunity 重新生成并严格断言 17 回合、致命条件 194（原 24/197），保留尸体 396、掉落 `16.1`、无 rolled-back 与三次重放一致；`combat-s59-sleep-wake` 更新为睡眠 AI EndTurn 债务结算/保持 asleep/movesLeft=0/指针/rngCursor 14；`world-s65-map-rules` 更新为定时 618/98 到期、支持 618→609→SetImmunity 链无阻断与存读档条件一致；`combat-end-dm-turn` 睡眠 AI 改为 EndDMTurn 提交结算；`combat-r2-contact` 与 `combat-r4-01-no-action` 条件数组补入默认状态指针（R4-01 含 load 102）；`creature-ai` Default AI discovery 条件数组补入默认指针，headHomeSleep/Sleep debt >144/EndTurn safe subset 更新为严格 AS3 睡眠/醒来/EndTurn 断言。无断言弱化。
- **边界**：AS3 `AICreature` 无 UseItem/自救医疗逻辑，本阶段只补 Creature.EndTurn 自然愈合/失血/疼痛/状态；初始伤口 `initialWoundUnresolved` 保持既有原子阻断，未实现实际 AddWound；条件 529→530（Despawn）等非 ChainCondition/ArmorWound/SetImmunity 效果链仍原子阻断；玩家睡眠中的战斗 EndDMTurn 仍拒绝；AI 搜刮/存放、AI 营地 394、损坏替换等既有边界保持。
