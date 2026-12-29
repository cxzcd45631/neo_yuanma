# 生物 AI 阶段：原版对照与安全边界

此阶段只维护 `tools/pixi-port` 的独立移植。基线 AS3 与 XML 是仓库原件，**没有**提交、暂存或修改原版资料。以下“通过”指自动测试覆盖的规则，不等于完整战斗/医疗/装备 AI 已移植。

| 原版依据 | 地图移植判据 | 自动测试 |
|---|---|---|
| `src/DM.as:78-98,168-191` | `m_nStartingCreatureCount=0`；非零起始生成保留位置去重、通行与安全区 >10 检查；组数按 `int(min + roll*max)` 截断 | `creature-ai.test.mjs`：开局 0、生物来源组 13 数量/坐标 |
| `src/DataHandler.as:1681-1711,2822-2869` + `data/creaturesources.xml` | 事件专用坐标 -1 排除；地图来源按 `weight/distance²` 降序轮盘；源位置距离 0 的 `Infinity/Infinity` 回退到随机模板，排除 id 5；来源值从 XML 逐行读取 | 4 组固定位置/随机数与 XML 独立公式比对，零距离回退 |
| `src/DataHandler.as:1559-1595,1597-1675` + `data/creatures.xml`, `factions.xml`, `attackmodes.xml` | 生物模板、基础攻击模式、阵营字典/初始关系、基础条件独立抽签、来源/生物实例 ID；阵营缺省关系按 `Creature.as:2216-2227` 的 151/默认 -100 | 阵营关系方向、模板/位置/数量/来源与 XML 比对；攻击表只解析，**不驱动战斗结算** |
| `src/AICreature.as:180-211`, `src/Creature.as:364-380`, `src/DM.as:730-747` + `data/creatures.xml` | 初始 `detectionLevel=RAND_LOW²`、leader 抽签、基础条件逐项抽签（重复项也耗签）；条件 473 的睡眠/饥饿/口渴债按 `RAND_LOW² * 96(492 翻倍)/56/24`；`Math.random()>0.95` 初始伤口分支再消耗 2 次 `RAND_LOW` | `AICreature.Initialize survival debts and initial-wound branch...` 用来源 14 两名成员校验抽签位置与各债务公式 |
| `src/DM.as:235-310` | `CreateTension` 从可见格外缘的已探索可通行非禁用格抽位置；安全区 >1、局部同阵营上限 6、全局 66；原版 `max-max` 固定为最小组数 | 代码对照 + 来源权重测试；外缘随机生成未覆盖全地图统计分布 |
| `src/AICreature.as:876-1250,1440-1496`, `src/MapUtils.as:81-345` | 地图生物按 `m_fLeader` 逆序预检；按地形消耗行动点；路径点、跟随同阵营领袖、气味目标、无目标巡逻；六方向顺序和视野使用已有地图规则；不能进入商店/禁止/不可通行格 | 巡逻推进一小时、邻格距离、不可通行/商店/禁格、路径点事件阻断 |
| `src/DataHandler.as:2970-3022`, `data/encountertriggers.xml`, `forbiddenhexes.xml`, `barterhexes.xml` | `bAIPassable=0` 的未消耗位置型触发器动态禁用**环**，消耗后减计数；商店格 `BUYSELL=1`/`SELL=2`；XML 基础禁格 | 禁格/商店样例，剩余触发器代码路径（动态环解除尚待单项回归） |
| `src/Creature.as:1542-1559,2216-2227`, `src/PlayState.as:2046-2129,1409-1455`, `src/DM.as:1456-1475` | 侦测判据严格小于，不是小于等于；气味强度、所有者、雨天每小时 -2 / 晴天 -1；地图悬停需要痕迹 > 阈值；`EndDMTurn` 推进 1 小时、气味衰减、`m_fDetectionLevel=0.25`、`m_nMovesPerTurn` 行动点回补 | 严格不等号/睡眠观察者；固定轨迹追踪、晴雨衰减；`EndDMTurn AI clock` 校验移动消耗、回补、侦测重置与气味算术 |
| `src/AICreature.as:1410-1437`, `src/Creature.as:1524-1530,1567-1610`, `src/DM.as:508-608`, `src/PlayState.as:405-431` | 睡眠债 >144 的回巢睡眠分支、同格接触、敌对侦测、路径点遭遇触发预检；睡眠中生物接近至可见邻格会触发惊醒/战斗边界；不能准确结算则记录生物 id/模板/位置/原因，世界阻断，不扣玩家 AP、不推进时钟、不改物品与睡眠状态 | 睡眠债边界、玩家睡眠前战斗阻断、接触阻断、`Sleeping player: adjacent AI approach` 惊醒边界与物品/日期/AP 对照 |

## 明确未移植/近似项

- 生物 **真实起始装备、宝物归属、容器容量、医疗/伤口/死亡与战后掉落** 未实现。`equipmentUnresolved=true` 显式保留此事实；不会生成假敌人或硬编码战利品。中断时保留的 `InventorySystem.releaseItemToUnplaced` 暂不用于 AI 搜刮，以免制造无法核对的所有权转移。
- `Battle`、`CombatPair`、AI 攻击/撤退士气、同阵营互通阵营情报、疾病与睡眠条件的全量效果、`AICreature.LootHex/DepositLoot/HandleEncounter` 没有完整移植。`tryBattleMove` 对任何动作原子阻断、记录 creature id/模板/动作/坐标/原因，且不推进时钟、不扣 AP/弹药、不产生伤口或尸体；不宣称已结算任何战斗回合。`COMBAT-STAGE-PARITY.md` 与 `COMBAT-PREFLIGHT-PARITY.md` 详列只读模型边界。
- `planTurn` 为整回合先预检、再应用：若后续任一步需要未实现系统，则该**整个**回合不提交。这比原版的逐生物、逐步即时结算保守，旨在保证不可逆状态不丢失；随机抽签顺序在这些未实现分支不保证逐掷 parity。
- 睡眠期间 AI 接近玩家并可能导致惊醒、终止休息或开始战斗时，若该边界无法准确结算则停在当前 tick 前，并在 `blocked` 中记录；不会自动计算出一个假的睡眠/战斗结局。
- `CreateTension` 真实时钟门槛为 60 秒、需无已触发世界遭遇；生成后只创建地图生物实例。原版随机奖励/紧张关系、商店补货及涉及生物的遭遇事件还未完整结算。已有世界事件触发仍沿用阻断机制。
- 起始生物默认 0。`spawnStarting(nonzero)` 与调试生成用于规则检验，但非零开局对装备/禁格/地图上限不作完整 parity 声明。原版 `DataHandler.GetRandomCreature` 的零距离 NaN 路径在此显式回退；禁止用本来应为随机的源伪装成确定的近点生物。
- 本阶段暂未增加 AS3 运行时采样回执；对照依据是源码行、原版 XML 行和确定性测试，不等同于对原 SWF 的逐帧实测。

## 核验命令（仓库根目录）

```powershell
npm --prefix tools/pixi-port run build
node --test tools/pixi-port/test/creature-ai.test.mjs
npm --prefix tools/pixi-port test
```
