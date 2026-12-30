# 战斗阶段：已验证模型与未结算边界

**结论：尚未实现玩家与 AI 的真实攻击闭环。** 本阶段新增 XML 驱动的 Battle/CombatPair 状态模型、同格只读入口、战斗格距离与行动筛选、独立命中/撤退公式；现有地图接触仍整回合阻断。攻击、AI 攻击、伤口、弹药、耐久、死亡和掉落**没有实际结算**，不能作为完整战斗移植验收。只有真实 `CreatureWorld` 生物与玩家同格时才可创建模型；邻格接触不会把玩家暗中移动到生物格。

| 类别 | 已验证范围 | 原版依据与局限 |
|---|---|---|
| 公式已验证 | `Battle` 的掩体、地面和同格随机距离；双向 pair 同值；`EffectiveRange`（远程无 87 翻倍）；`CheckAttack` 普通觉醒目标的命中率表达式；双人 `CheckRetreat` 概率表达式；固定滚动下命中/未命中仅作为独立公式样本。 | `src/Battle.as:23-45,154-198`；`src/CombatPair.as:79-92,105-214`。没有把命中判据连接伤口；睡眠/未发现的自动命中分支尚未结算。 |
| 运行时行为已验证 | 运行时解析 63 个 BattleMove 的名称、条件/视野/距离/充能/概率门槛、分类与优先级；自动测试抽取 90.33/90.41/90.44/90.43/90.10 的 XML 字段对照，未逐项核对全部 63 个解析值；同格模型创建、实生物 id/模板/位置、按钮只读入口（E 键已接入但未单独做浏览器交互断言）；邻格接触与未实现动作无 AP/日期/物品/伤口/条件/睡眠变化，`battleLastAttempt` 记录目标、动作和原因。 | `src/DataHandler.as:2452-2523,2597-2632`；`src/Battle.as:344-487`；`src/BattleMove.as:297-378`；`data/battlemoves.xml`。随机可用性 `fChance < 1` 在界面阶段只报未知，不提交随机数；AI 缺装的模式、充能、对手攻击范围及 AI 对 AI 视野报未知。当前只读筛选不是原版运行时对整个字典的随机调用轨迹。 |
| 尚未验证 | 玩家 `m_fLeader` 未保存，真实排序不宣称与原版相同；AI `GetBattleMove2`（士气、选目标、随机加权）、`BattleMove.Execute` 的成功/失败条件及先后手、格挡/闪避/冲锋/撤退后的 `ChangeRange`、`ExitBattle`；战斗时间 `0.01` 仅作为模型常量，没有推进。 | `src/AICreature.as:506-874`；`src/Battle.as:230-333`；`src/BattleMove.as:139-295`；`src/CombatPair.as:476-493`；`src/PlayState.as:20,1409-1499`。 |
| 尚未验证 | 阶段六已加入 `creature-equipment.ts` 的只读宝物/攻击模式/充能配置映射与 `EquipBestWeapon` 规则预览（见 `CREATURE-AI-PARITY.md`），但仍未实例化真实物品或执行装备搬移；敌人 `nTreasureID` 生成后 `TakeItem/EquipBestWeapon` 与其真实背包、护甲、17 槽伤口/条件引擎未打通；`AttackMode.ApplyConditions/Discharge`、`ItemInstance.UseDegrade/ReplaceDegradedItem` 及转移弹体、死亡 `KillCreature`、`nCorpseID`/`LootHex`/`DepositLoot`。 | `src/AICreature.as:74-213,253-466,1262-1408,1498-1516`；`src/Creature.as:761-903`；`src/CombatPair.as:278-437`；`src/ItemInstance.as:644-850,915-1147`；`data/creatures.xml`、`itemtypes.xml`、`attackmodes.xml`、`conditions.xml`。不能生成猜测装备/尸体掉落。 |

注意：`WoundSystem` 已实现切割、钝击、护甲、流血、疼痛、感染等非战斗医疗数据结构，**本阶段未将战斗命中连接到它**；骨折、失血与死亡分支也未验收。`COMBAT-PREFLIGHT-PARITY.md` 是先前阶段的只读预检说明。`tools/pixi/parity/reference.json` / `actions.json` 中未发现战斗动作样本；`medical.json` 提供非战斗医疗样本，不能冒充战斗运行时实测。

安全限制：没有 AI 实例装备或能够可靠创建真实伤口/掉落时，`tryBattleMove` 在任何副作用前返回 `ok:false`，记录 creature id、模板 id、XML 动作、格坐标和阻断原因；当前地图 `blocked` 继续阻止推进。战场模型本身只是内存中的只读入口，不代表实际发生战斗。真实世界状态未变，但建立同格战场模型会消耗 cover/ground/range 的随机数，故仅明确进入战场时建立；邻格接触不抽样。按钮布局是新加的保守只读面板，并非 SWF 战斗界面像素复刻。

核验：`npm --prefix tools/pixi-port run build`；`node --test tools/pixi-port/test/battle-stage.test.mjs`；`npm --prefix tools/pixi-port test`。不要把公式测试或动作阻断测试称为真实攻防成功测试。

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
