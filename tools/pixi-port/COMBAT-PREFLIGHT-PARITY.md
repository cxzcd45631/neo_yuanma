# 战斗预检阶段：原版对照、只读判据与安全边界

> **阶段十八最终说明**：本文档记录早期战斗预检阶段的只读判据与安全阻断；后续阶段已在严格子集内实现真实攻击、AI 攻击、伤口、移动、非致死退出、战斗回合与条件效果，最终有效边界见 `COMBAT-STAGE-PARITY.md` 的“新阶段十八”和本文末尾补充。预检逻辑仍用于 UI/装备/充能/可用性只读审计与未支持路径的原子拒绝。

本阶段的闭环是**真实 XML 武器模式/充能读取 → 切换 → 对地图真实生物做只读预检 → 遇不可结算战斗整回合阻断**。没有以预览冒充攻击命中或战斗结果；`settled` 恒为 `false`。原版 `src/`、`data/` 等只读，没有修改。

| 原版依据 | 本阶段可验证的判据 | 测试 |
|---|---|---|
| `src/Creature.as:425-427,1462-1522`、`src/Player.as:96-116`、`src/GUIInventorySlot.as:471-483,802-809`、`data/creatures.xml:360-371`、`data/itemtypes.xml:2633-2670` | 玩家 23 的基础模式先加入；只有物品在 `aAttackModes` 指定的实际装备槽中才获得模式。新增更强且已装填的模式才自动优选，按实例 uid 保持手动选择；移除装备后退回可用模式。 | 浏览器测试从原版 XML 独立取行核对 1 与 60.1 步枪 20 槽 2/3/6，裸物品不授予模式。 |
| `src/PlayState.as:1533-1574,2997-3006,3455-3462`、`src/Creature.as:1497-1519` | HUD 上/下按钮及 O/L 按原版方向循环、越界回绕，模式名称与贴图来自 `attackmodes.xml`，有充能配置显示 `xN`（未可证配置 `x?`）；地图非战斗切换不扣 AP。 | 浏览器按钮/键盘及玩家状态快照。 |
| `src/AttackMode.as:76-106,119-175`、`src/ChargeProfile.as:35-45`、`data/attackmodes.xml:34-65`、`data/chargeprofiles.xml:70-89`、`data/conditions.xml:4869-4877` | `.308` 模式 2 的 profile 4 要求 `10.0` 装在实际武器内；`ChargesLeft` 按可用单元除每次使用量。**211 武器上膛是攻击命中后 `ApplyConditions` 的条件，不是弹药门槛**。复杂/不可证充能标记未知而不推断成功。 | 无弹药/有一枚弹药预检、充能数量与 211 的后果字段断言。 |
| `src/Battle.as:154-197`、`src/CombatPair.as:79-92`、`src/BattleMove.as:297-378`、`data/battlemoves.xml:95-135,737-778` | 同格战斗 `nRange=int(min + RAND_FLAT*(max-min))` 为**战斗格内部随机距离**，不是两地块间距；远程无条件 87 时距离翻倍。只读预检给确定性抽样或区间 `in/out/unknown`，普通远程攻击另需距离至少 1、已见目标与 `nMinCharges`，并逐项检查 90.33/90.41 的玩家禁用条件。未知距离不私自抽真战场随机数。 | 同一地图生物不同样本距离、真实侦测优先、越界与未装备模式检查。 |
| `src/DM.as:508-558`、`src/PlayState.as:2494-2497,2806-2817`、`src/Battle.as:230-319`、`src/AICreature.as:506-850` | 同格接触只有具备真实 Battle/CombatPair/AI 行动/装备才可结算；预检仅作为生成真实 `blocked` 记录的附属信息，保留生物 id/模板与原因。撤退必须经过 AI 顺序和 `CheckRetreat`，一律安全阻断。**不消耗 AP、不推进时间、不改物品/伤口/睡眠**。 | 地图真实生物接触与重复阻断快照，退却预检无副作用。 |
| `src/AttackMode.as:109-117`、`src/DM.as:730-745`、`src/Creature.as:826-900`、`src/CombatPair.as:273-378` | 独立采样 `DM.Rand(MID)` 两次（先 cut 后 blunt），近战乘攻击者 `AttDmgMult`；这是可证明的**伤害数值公式样本**，不是把伤口应用到敌人。 | XML 原值 + 固定随机数的数值公式对照、全玩家伤口快照不变。 |

## 明确未完成与保守阻断

- `MapCreature.equipmentUnresolved=true`；敌人的 `nTreasureID` 装备、容器归属与 `EquipBestWeapon` 尚无可靠实例，敌方防御/伤口/士气、死亡与尸体 `nCorpseID` 掉落不能精确结算。因此没有实际命中、击杀、战利品、战斗进展、AP/日期变化或虚假敌人；**最小伤口只到独立公式采样**，非战斗致伤仍使用原有 `WoundSystem`。
- `BattleMove` 的成功/失败/条件/先后手、`CombatPair.CheckAttack` 命中率、偷袭/睡眠、转移弹丸、`ItemInstance` 武器磨损与 `AttackMode.ApplyConditions` 实际副作用尚未连入战斗；已读源码但未声称对原 SWF 逐帧实测。对动态射程先给区间未知，不把未知误报为非法。
- 地图 AP 只用于现有接触入口的门控；**战斗回合按原版 `PlayState.HOURS_PER_COMBAT_TURN=0.01` 小时推进而不是花费 1 点地图 AP**。预检中的 `combatHoursIfResolved` 是信息值，阻断时仍不推进。
- 调试 API 的 `pairRoll` / `canSeeTarget` / `requestedModeId` 是明确的**假设条件只读样本**，仅用于确定性测试；实际接触没有强制视野/装备或采样并写回战场。非本阶段世界事件依旧走已有阻断，绝不绕过。
- 已知局限：初始武器列表在装备创建后通过实时物品槽同步，添加多个新武器同一次同步时的自动优选顺序依赖槽遍历而非用户装备的逐次时间顺序；若出现不能确认的复杂电池配置仅显示 `x?`。

核验（仓库根目录）：`npm --prefix tools/pixi-port run build`；`node --test tools/pixi-port/test/combat-preflight.test.mjs`；`npm --prefix tools/pixi-port test`。本阶段具体通过数以执行日志为准。

## 阶段十八最终审计补充（当前有效边界）

- **预检/只读判据仍有效**：`validatePlayerAttackMode`、`previewAttackCheck`/`previewTripCheck`、`battleMoveCheck`、`runCombatTransactionMoveAudit`/`Formula` 与 `creature-equipment` 只读映射不消耗真实随机数、不改变世界状态；战斗面板显示其摘要。
- **已实现严格结算子集**：真实同格单一 AI 的 `Battle/CombatPair` 创建；玩家 `90.33/90.41` 与 AI 基础模式 7 `90.33` 攻击（模板 1 空宝物表、已装备/装填且可验证的玩家模式）；AI/玩家版本化伤口与 `BattleActor` 同步；移动 `90.107/90.108/90.88`（`138/139/209` 与 `155→98/-137` 等条件）；非致死退出 `90.104/90.7`（500/499/376/战后条件清理与 496 声望）；`0.01h` 战斗回合 `EndDMTurn` 子集；`491/496` 阵营声望与 211 Threat/504 等非致死条件。
- **只读审计**：行动顺序审计（`fOrder` 升序、平手/leader/AI 选招阻断）、死亡预审计（致命条件/生命值非正/未实现结算步骤，明确不结算死亡）、可用性/公式审计与调试面板摘要。
- **仍阻断/未实现**：死亡/尸体/战利品掉落/`KillCreature`/`EndGame`/`GameOverState`/战后移除队列；模板 2+ AI 真实装备/护甲/容器/耐久与 `EquipBestWeapon` 实际搬移；多人同格战斗、玩家 leader 保存、AI `GetBattleMove2` 选招与真实行动交换；`90.22` 等 `159 Trip/KnockDown`、`142 ExitBattle` 传送、`497` 移动声望、`506` 谈判后续、其他移动/退出行动、`bTransfer=1` 弹体、武器损坏替换及未支持条件判定类型；`EncounterCheck`/`NextEncounter`/真实补货、AI 天气暴露/装备耐久/搜刮存放、可点击原版战斗 UI 与 `FlxSave` 存档读档。
- **差异与风险**：预检阶段原文“没有实际命中/伤口”仅适用于当时；现在严格子集内已有真实命中、伤口、弹药/耐久消耗、条件与声望提交，但所有未验证分支仍保守原子拒绝/回滚。未来优先补齐 AI 装备实例化、死亡/掉落事务、多人/选招/行动交换与玩家可交互战斗 UI；详细证据、测试与风险见 `COMBAT-STAGE-PARITY.md`。
- **核验**：`cd tools/pixi-port && npm run build`；`PIXI_CACHE_PNG=1 npm test`；最终完整套件 147 项通过。

## 阶段三十最终审计补充（当前有效边界）

- **已真实结算**：阶段十九至三十在严格子集内完成 AI 私有装备实例化、单/多 AI `GetBattleMove2` 选招、行动交换/响应、非致死条件、AI/玩家死亡与 GameOver、完整战斗面板真实点击与端口存档/读档事务；预检阶段的只读公式继续作为 UI 预览与事务前置校验。审核修复 01–05 已接通自然接触→真实 Battle/leader/AI 装备、UI 生产随机流、致命攻击自动死亡、探索/搜刮读档恢复与读档失败元数据完整回滚；详见 `COMBAT-STAGE-PARITY.md` 的“阶段十九至三十审核修复”。
- **只读审计**：`validatePlayerAttackMode`、`previewAttackCheck`/`previewTripCheck`、`previewCombat`、`battleMoveCheck`/`MoveAudit`/`Formula`、行动顺序审计、死亡预审计、`battleHitPreview` 与战斗面板刷新不消耗真实随机数、不改变世界状态；死亡预审计不冒充死亡结算。
- **原子阻断**：装备/模式/充能/可用性未解析、复杂/未支持物品与条件、未实现遭遇、超过两个 AI、多 AI 全角色响应交换、活动战斗中的存档/读档、损坏/版本不符/含 Battle 或 GameOver 的存档均以明确原因拒绝或回滚，恢复完整快照与 RNG 游标。
- **尚未实现**：原版 `FlxSave` 完整字段/二进制兼容、菜单存档/读档 UI、原 SWF 像素级战斗 UI/角色造型、复杂装备/容器/护甲/弹药类型、非致死特殊 BattleMove 全量（含 `142 ExitBattle` 传送链）与完整遭遇/补货系统。
- **与 AS3 差异与未来风险**：端口在战斗中存档直接阻断而原版保存部分非 Battle 状态；端口读档拒绝 Battle/GameOver 并精确恢复版本化 JSON 快照；多 AI 单角色退出/死亡保持剩余战场与 AS3 统一清理不同；`causeOfDeath` 合并致命描述、GameOver 角色造型未渲染；端口存档依赖 localStorage 且跨版本迁移未实现。完整分类矩阵与测试证据见 `COMBAT-STAGE-PARITY.md`“新阶段三十”。
- **核验**：`cd tools/pixi-port && npm run build`；`npm test`；`npm run test:infra`；最终完整套件 58 文件 / 249 项（见最终执行日志）。

## 第二轮审核修复补充（R2-01–R2-05）

- 预检阶段曾标注未实现的 `142 ExitBattle` 退出传送链、玩家 `90.70/90.50/90.34/90.32`（并保留 `90.36/90.38`）及 AI `90.22` 已接入统一支持名单；面板/交换预检/移动执行共用 `battle-runtime.ts` 判断。90.38 仍按原版 sight/前置条件判定可用性，不可用时原子拒绝。
- 默认 AI 发现玩家不再作为全局预检阻断，改为按 `AICreature.Move` 规则行动/进入真实可操作 Battle；接触失败（模板 3 装备、模板 2 专属遭遇 1328、战场创建失败、AI 主动移动失败）在事务边界完整回滚并保留地图可操作性。
- 只读预检/公式/预览仍不消耗真实随机数、不改变世界状态；`test/combat-preflight.test.mjs` 的真实接触断言已同步为真实 Battle 并保留重复调用幂等覆盖。


## 第三轮审核修复补充（R3-01–R3-05）

- **选招与顺序**：AI 选招不再把同权重候选视为错误，保留每个合法候选和权重按累计 `RAND_HIGH` 抽取；候选优先级与行动 `fOrder` 分离，同 `fOrder` 按战斗者顺序稳定执行并记录 `orderTie`，未确认领导力仍拒绝。
- **视野与条件 141**：只读预检/面板使用 `effectivePairSight`，不写世界、不抽随机；`syncBattlePairSight` 只在可回滚结算内更新配对缓存，发现后保持到 `ResetUsSpotted`；条件 141 支持叠加/刷新/到期/属性重算，AI 141 不阻断回合；新增 AI `90.47` 多段攻击支持。
- **撤退与随机流**：撤退清理只验证本场参战者和实际清理记录，旁观者不补 376/506；生产操作共享可回放 `productionTape`，失败接触保留已抽序列供重试复用，成功提交丢弃前缀；显式测试随机流保持隔离和耗尽检查。
- **坏档校验**：`validateInventoryRaw` 统一槽位/父容器/组件/未放置/根节点归属关系，按 `componentOf` 优先否则 `parentUid` 检查循环和可达性，在应用前拒绝重复归属与混合循环。
- **验证与限制**：`npm run test:full:fast` 与 `npm test` 均为 63 文件 / 259 项通过（0 失败、0 跳过）；`PIXI_TEST_LEGACY=1` 真实渲染 15 个文件 44/44 通过。种子 1/3/6 在 AI `90.47` 后因 AI 条件 144 导致下一回合全部 BattleMove 不可用，种子 4 因 AI `90.39` 未结算回滚；`90.39` 等特殊 AI 招式、多 AI 全行动交换、同值 `fOrder` 原版运行时顺序仍待后续。

## 第四轮审核修复补充（R4-01–R4-06，当前有效边界）

- **R4-01 空行动**：AI 条件 144 使候选池全部不可用时，按 AS3 `AICreature.as:532-564,842-850`/`Battle.as:250-282`/`PlayerCondition.as:141-189` 允许 `m_objMove=null` 并记录 `skipped`；只执行玩家行动与正常 `EndDMTurn` 0.01h/条件更新，不伪造动作、伤口、弹药、耐久或疲劳；数据损坏、未知条件、缺失角色与故障注入仍拒绝/回滚。
- **R4-02 90.39 与配对距离**：支持 AI `90.39`（并补齐 `90.46` 分派）、玩家 `90.40`、配对 138/139/209 `ChangeRange` 与 152 `KnockDown`→143/147；成功/失败按 XML 应用行动者/目标/配对条件，距离下限 0 移除双方 137 并同步反向配对，491 声望与 504、实际疲劳修正均提交；战斗内 143 持续到 90.40 或退出。面板按钮布局改为两列均分，确保新增动作后确认按钮仍在可视区域。
- **R4-03/04 撤退落点与随机流**：落点 `encounterCheck` 统一处理空地/受支持新遭遇/不支持回滚；`exitBattle.landingEncounter` 记录结果，新敌人装备只初始化一次，旧战场清理不污染新战场。生产随机源通过 `rng-production.ts` WeakSet 标记并传播到嵌套视图/事务计数包装，撤退全链路共享同一事务随机流；故障重试后的存档快照/原始字节、下一场战斗及首回合与直接成功逐字段一致。
- **R4-05/06 验证**：10 个固定种子全部合法 GameOver（完成回合 11/13/28/19/12/8/10/5/15/11），不再接受 `all-rollback`；独立死亡场景（种子 8）、独立正常撤退（R4-03 A/B）与真实面板玩家胜利（R4-06 种子 2026 + 邻格布置 + 菜刀夹具）分别覆盖三种终态。玩家胜利 32 回合击杀狗人，尸体 `nCorpseID=396`/`16.1` 掉落一次，真实物品界面拾取、拾取前/后存读档、刷新后继续结束回合均通过。
- **验证与限制**：`npm run test:full:fast` 272/272（68 文件、0 失败、0 跳过，281.1s）；`npm test` **272/272** 通过（0 失败、0 跳过，约 328.4s）；`PIXI_TEST_LEGACY=1` ****23/23** 通过（10 个 r3/r4 文件、0 失败、0 跳过，约 169.1s）**。落点世界触发器因 `skipWorldTriggers:true` 未验证；多 AI 全角色交换、菜单存读档 UI、原版二进制存档与 SWF 像素级 UI 仍不在范围。
