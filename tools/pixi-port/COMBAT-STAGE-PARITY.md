# 战斗阶段：已验证模型与未结算边界

**结论：尚未实现玩家与 AI 的真实攻击闭环。** 本阶段新增 XML 驱动的 Battle/CombatPair 状态模型、同格只读入口、战斗格距离与行动筛选、独立命中/撤退公式；现有地图接触仍整回合阻断。攻击、AI 攻击、伤口、弹药、耐久、死亡和掉落**没有实际结算**，不能作为完整战斗移植验收。只有真实 `CreatureWorld` 生物与玩家同格时才可创建模型；邻格接触不会把玩家暗中移动到生物格。

| 类别 | 已验证范围 | 原版依据与局限 |
|---|---|---|
| 公式已验证 | `Battle` 的掩体、地面和同格随机距离；双向 pair 同值；`EffectiveRange`（远程无 87 翻倍）；`CheckAttack` 普通觉醒目标的命中率表达式；双人 `CheckRetreat` 概率表达式；固定滚动下命中/未命中仅作为独立公式样本。 | `src/Battle.as:23-45,154-198`；`src/CombatPair.as:79-92,105-214`。没有把命中判据连接伤口；睡眠/未发现的自动命中分支尚未结算。 |
| 运行时行为已验证 | 运行时解析 63 个 BattleMove 的名称、条件/视野/距离/充能/概率门槛、分类与优先级；自动测试抽取 90.33/90.41/90.44/90.43/90.10 的 XML 字段对照，未逐项核对全部 63 个解析值；同格模型创建、实生物 id/模板/位置、按钮只读入口（E 键已接入但未单独做浏览器交互断言）；邻格接触与未实现动作无 AP/日期/物品/伤口/条件/睡眠变化，`battleLastAttempt` 记录目标、动作和原因。 | `src/DataHandler.as:2452-2523,2597-2632`；`src/Battle.as:344-487`；`src/BattleMove.as:297-378`；`data/battlemoves.xml`。随机可用性 `fChance < 1` 在界面阶段只报未知，不提交随机数；AI 缺装的模式、充能、对手攻击范围及 AI 对 AI 视野报未知。当前只读筛选不是原版运行时对整个字典的随机调用轨迹。 |
| 尚未验证 | 玩家 `m_fLeader` 未保存，真实排序不宣称与原版相同；AI `GetBattleMove2`（士气、选目标、随机加权）、`BattleMove.Execute` 的成功/失败条件及先后手、格挡/闪避/冲锋/撤退后的 `ChangeRange`、`ExitBattle`；战斗时间 `0.01` 仅作为模型常量，没有推进。 | `src/AICreature.as:506-874`；`src/Battle.as:230-333`；`src/BattleMove.as:139-295`；`src/CombatPair.as:476-493`；`src/PlayState.as:20,1409-1499`。 |
| 尚未验证 | 敌人 `nTreasureID` 生成后 `TakeItem/EquipBestWeapon` 与其真实背包、护甲、17 槽伤口/条件引擎未打通；`AttackMode.ApplyConditions/Discharge`、`ItemInstance.UseDegrade/ReplaceDegradedItem` 及转移弹体、死亡 `KillCreature`、`nCorpseID`/`LootHex`/`DepositLoot`。 | `src/AICreature.as:74-213,253-466,1262-1408,1498-1516`；`src/Creature.as:761-903`；`src/CombatPair.as:278-437`；`src/ItemInstance.as:644-850,915-1147`；`data/creatures.xml`、`itemtypes.xml`、`attackmodes.xml`、`conditions.xml`。不能生成猜测装备/尸体掉落。 |

注意：`WoundSystem` 已实现切割、钝击、护甲、流血、疼痛、感染等非战斗医疗数据结构，**本阶段未将战斗命中连接到它**；骨折、失血与死亡分支也未验收。`COMBAT-PREFLIGHT-PARITY.md` 是先前阶段的只读预检说明。`tools/pixi/parity/reference.json` / `actions.json` 中未发现战斗动作样本；`medical.json` 提供非战斗医疗样本，不能冒充战斗运行时实测。

安全限制：没有 AI 实例装备或能够可靠创建真实伤口/掉落时，`tryBattleMove` 在任何副作用前返回 `ok:false`，记录 creature id、模板 id、XML 动作、格坐标和阻断原因；当前地图 `blocked` 继续阻止推进。战场模型本身只是内存中的只读入口，不代表实际发生战斗。真实世界状态未变，但建立同格战场模型会消耗 cover/ground/range 的随机数，故仅明确进入战场时建立；邻格接触不抽样。按钮布局是新加的保守只读面板，并非 SWF 战斗界面像素复刻。

核验：`npm --prefix tools/pixi-port run build`；`node --test tools/pixi-port/test/battle-stage.test.mjs`；`npm --prefix tools/pixi-port test`。不要把公式测试或动作阻断测试称为真实攻防成功测试。
