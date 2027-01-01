# 生物 AI 阶段：原版对照与安全边界

此阶段只维护 `tools/pixi-port` 的独立移植。基线 AS3 与 XML 是仓库原件，**没有**提交、暂存或修改原版资料。以下“通过”指自动测试覆盖的规则，不等于完整战斗/医疗/装备 AI 已移植。

| 原版依据 | 地图移植判据 | 自动测试 |
|---|---|---|
| `src/DM.as:78-98,168-191` | `m_nStartingCreatureCount=0`；非零起始生成保留位置去重、通行与安全区 >10 检查；组数按 `int(min + roll*max)` 截断 | `creature-ai.test.mjs`：开局 0、生物来源组 13 数量/坐标 |
| `src/DataHandler.as:1681-1711,2822-2869` + `data/creaturesources.xml` | 事件专用坐标 -1 排除；地图来源按 `weight/distance²` 降序轮盘；源位置距离 0 的 `Infinity/Infinity` 回退到随机模板，排除 id 5；来源值从 XML 逐行读取 | 4 组固定位置/随机数与 XML 独立公式比对，零距离回退 |
| `src/DataHandler.as:1559-1595,1597-1675` + `data/creatures.xml`, `factions.xml`, `attackmodes.xml` | 生物模板、基础攻击模式、阵营字典/初始关系、基础条件独立抽签、来源/生物实例 ID；阵营缺省关系按 `Creature.as:2216-2227` 的 151/默认 -100 | 阵营关系方向、模板/位置/数量/来源与 XML 比对；攻击表只解析，**不驱动战斗结算** |
| `src/AICreature.as:22-48,74-212,246-251,876-905`, `src/Creature.as:287-380,814-903`, `src/GUIInventoryWound.as:141-260,651-791` + `data/creatures.xml`, `data/conditions.xml` | 初始 `detectionLevel=RAND_LOW²`、`m_fLeader=Math.random()`、活动表 `vActivities`、`m_nLastFailTimer=2`、`m_bHeadHomeSleep/Loot=false`、`m_fScent=4`、`m_fMovesLeft=nMovesPerTurn`；基础条件逐项抽签（重复项如 210 也耗签）；条件 473 的睡眠/饥饿/口渴债按 `RAND_LOW² * 96(492 翻倍)/56/24`；`Math.random()>0.95` 初始伤口分支按 `CauseWound(RAND_LOW,RAND_LOW)` 记录 `unresolved`，并重放 `GetWoundLocation`（全槽抽签 + 按概率升序的切割/钝击循环）与 `Damage` 感染率抽签次数，但不创建伤口/条件；`AICreature.Spawn -> Move(false)` 首个活动抽签 `Math.floor(RAND_FLAT * activities.length)`；`AlignCreatureToHex` 气味按条件修正后的 `m_fScent` 与 `max(1, nMovesPerTurn+fMovesPerTurnModifier)` 计算 | `AICreature.Initialize survival debts...`、`AICreature.Initialize non-combat state...`、`AICreature.Initialize duplicate base-condition draws...`、`AICreature.Initialize initial wound branch...` 用来源 14/13/模板 1/2 校验抽签位置、重复条件耗签、债务公式、活动抽签、lastFail 门控、初始伤口重放与阻断、气味算术 |
| `src/DM.as:235-310` | `CreateTension` 从可见格外缘的已探索可通行非禁用格抽位置；安全区 >1、局部同阵营上限 6、全局 66；原版 `max-max` 固定为最小组数 | 代码对照 + 来源权重测试；外缘随机生成未覆盖全地图统计分布 |
| `src/AICreature.as:876-1250,1252-1260,1410-1496`, `src/MapUtils.as:81-345` | 地图生物按 `m_fLeader` 逆序预检；按地形消耗行动点；暗处加条件 109 并把 `m_fMovesLeft` 限到 `1+terrainCost`，亮处移除 109；`TimeToSleep` 使用 `>144/<96` 与时辰门槛；可见同阵营高 leader 优先，无可见时才在 3 格内回退，条件 495 禁止跟随，跟随继承 `m_tilHome` 与 `waiting for`；`ApproachHex` 六方向顺序与 `GetHeading` 的 `vDirections`；`CanEnterHex` 的 `m_tilLastFail/m_nLastFailTimer` 门控；不能进入商店/禁止/不可通行格 | 巡逻推进一小时、邻格距离、不可通行/商店/禁格、路径点事件阻断；`low-light blur 109`、`leader adoption` 固定序列测试 |
| `src/DataHandler.as:2970-3022`, `data/encountertriggers.xml`, `forbiddenhexes.xml`, `barterhexes.xml` | `bAIPassable=0` 的位置型触发器动态禁用**环**（半径 0 为中心），消耗后减计数；商店格 `BUYSELL=1`/`SELL=2`；XML 基础禁格 | `Dynamic forbidden rings...` 逐项核对 XML 活动触发器环、起始触发器 2 消耗后的计数归零、禁格与商店格 |
| `src/Creature.as:1001-1155,1542-1559,2216-2227`, `src/PlayState.as:2046-2129,1409-1455`, `src/DM.as:625-730,1456-1475` | 侦测判据严格小于，不是小于等于；气味强度、所有者、雨天每小时 -2 / 晴天 -1；`Creature.EndTurn` 按条件修正的 `fFoodConsumptionRate/fWaterConsumptionRate/fSleepQuality/fMovesPerTurnModifier` 结算饥饿/口渴/睡眠债与行动点回补（cap < -50 归零），并重置 `m_fDetectionLevel=0.25`、`m_nLastFailTimer--`；`EndDMTurn` 推进 1 小时与气味衰减 | 严格不等号/睡眠观察者；固定轨迹追踪、晴雨衰减；`EndDMTurn AI clock` 与 `Creature.EndTurn safe subset` 校验消费率、债、回补、定时/睡眠阻断与随机游标 |
| `src/AICreature.as:1410-1437`, `src/Creature.as:1524-1530,1567-1610`, `src/DM.as:508-608`, `src/PlayState.as:405-431` | 睡眠债 >144 的回巢睡眠分支、同格接触、敌对侦测、路径点遭遇触发预检；睡眠中生物接近至可见邻格会触发惊醒/战斗边界；不能准确结算则记录生物 id/模板/位置/原因，世界阻断，不扣玩家 AP、不推进时钟、不改物品与睡眠状态 | 睡眠债边界、玩家睡眠前战斗阻断、接触阻断、`Sleeping player: adjacent AI approach` 惊醒边界与物品/日期/AP 对照 |

## 阶段一初始化审计补充

- **抽签顺序（`AICreature.Initialize` + `Spawn`）**：`Creature.Initialize` 先消耗 1 次 `RAND_LOW` 得 `m_fDetectionLevel`、1 次 `Math.random()` 得 `m_fLeader`；`AICreature.Initialize` 再按 `vBaseConditions` XML 行顺序逐项抽签（含重复项，负值走移除分支但当前 XML 无负值）；随后条件 473 依次 3 次 `RAND_LOW` 债务抽签、1 次 `Math.random()>0.95` 伤口分支判定；若命中，再消耗两次 `RAND_LOW` 参数，并继续重放 `GetWoundLocation`/`Damage` 的实际随机消耗（全槽 1 次、按 `SortWounds` 概率升序的切割/钝击循环若干次、切割严重度>0 时感染率 1 次）；最后 `AICreature.Spawn -> Move(false)` 消耗 1 次活动抽签（`AICreature.as:250,898`），因此出生后 `activity` 即为该次抽取结果，而不是构造初值。
- **初始伤口阻断**：命中时只写入 `initialWound`（槽位、分支、严重度、感染率抽签、抽签次数、未解析原因）与 `initialWoundUnresolved=true`，不创建 `GUIInventoryWound`、不应用伤口阈值条件；`planTurn`/`endTurn` 在任何状态提交前返回 `unresolved` 并保持随机游标与整个世界不变（整组先检查初始伤口，任何生物都不先消耗移动抽签）。
- **明确未重放**：`AICreature.Initialize` 的 `GetTreasure(nTreasureID).GenerateTreasure()`、`TakeItem`/`DropItem` 尚未创建真实实例，也不消耗其随机数；`startingTreasureUnresolved=true` 保留该事实。`Move(false)` 除活动抽签外的 `RAND_MID`、`TimeToSleep`、可见格扫描与目标随机在阶段二/三继续补齐。`SortWounds` 对相同概率槽位的稳定排序假设只影响记录的槽位 id，不影响抽签次数。
- 复核修正：来源 14 双成员测试使用 `0.95`（不命中）与 `0.950001`（命中）验证严格 `>` 阈值与第二名成员的抽签位置；`data/creatures.xml:41` 中两个 `81` 与模板 2 的两个 `210` 都各自消耗抽签。

## 阶段二：地图移动与 EndDMTurn

- **单步移动抽签顺序（`AICreature.Move` `src/AICreature.as:876-1250`）**：活动抽签 → 暗处条件 109 与 `m_fMovesLeft = min(m_fMovesLeft, 1+terrainCost)` 钳制 → 可见格 → `DM.Rand(RAND_MID)` → 可见格气味追踪扫描（所有可见格都按顺序判定，不依赖条件 493；`Math.random()<0.85`）→ 同阵营领袖选择（367/464 观察者过滤）与 3 格回退 → `TimeToSleep`（`>144` 直接 true、`<96` 直接 false、`96..144` 即使时辰概率为 0 也消耗一次 `Math.random()`）→ 路径点 → `waiting for`/跟随 → 追踪/随机目标。随机目标不可进入时按 AS3 再抽一次并回退当前格。
- **地形消耗与疲劳**：移动按目标格 `nTerrainCost` 扣 `m_fMovesLeft`，并把 `cost * m_fFatigueModifier` 加到 `fSleepDebt`（`src/AICreature.as:1216-1217`）；`AlignCreatureToHex` 在扣费后写气味。`waiting for` 分支（`src/AICreature.as:1150-1154`）设 `m_fMovesLeft=0` 并立即返回，不扣地形、不写气味、不重新对齐；`applyPlan` 仅在非 waiting 步骤清 `lastFail`（`m_nLastFailTimer<0`）。
- **EndTurn 行动点回补（`src/Creature.as:1087-1126`）**：先把负 AP 钳到 0，再累加 `m_fMoveReserveRemaining`（上限 `m_fMoveReserve`）、按 `(nMovesPerTurn + fMovesPerTurnModifier) * hours / HOURS_PER_TURN` 回补并封顶；`< -50` 归 0、`< 1` 归 1；条件 376 跳过回补。条件 376 的 `fDuration=0.011` 会被现有定时条件预检阻断，不会偷偷跳过结算。`detectionLevel=0.25`、`lastFailTimer--`、食水债与睡眠债沿用 `Creature.EndTurn` 顺序；`EndDMTurn` 仍按雨天 -2/晴天 -1 每小时衰减气味并推进日期。
- **测试**：`AI passability...non-combat patrol`、`EndDMTurn AI clock...`、`AICreature.Move terrain cost, fatigue, waiting-for stop and EndTurn AP clamp/refill/reserve`、`AICreature.Move TimeToSleep draw gate and random target order follow AS3`；阻断时随机游标与整个世界快照保持不变的断言沿用 `Blocked AI contact...`、`Creature.EndTurn safe subset...` 与 `Sleeping player...`。
- **仍未覆盖**：`AICreature.Spawn -> Move(false)` 目前只重放首个活动抽签；其后的 `RAND_MID`、可见格气味扫描、`TimeToSleep`、目标随机抽签与出生即入睡分支仍待后续阶段补齐。AI 的 `UpdateStatus` 阈值条件、天气暴露 `Exposure`、同阵营 `ExchangeFactionInfo`、`LootHex`/`DepositLoot`（494 遇到地面/回巢时整回合阻断）、商店/战斗等仍明确阻断或不宣称 parity。

## 阶段三：领袖、路径点、禁格与阻断边界

- **领袖与观察者（`AICreature.Move` `src/AICreature.as:1060-1160`）**：可见同阵营高 leader 优先（按 `m_fLeader` 降序），观察者带条件 367 不观察、带条件 464 只观察睡眠目标；没有可见同阵营时才在 3 格内回退找高 leader，条件 495 完全禁止跟随。跟随者继承 `m_tilHome`；同格等待写 `waiting for <名字>.` 且不移动。`Visible same-faction leader priority selects the highest leader` 与既有 `leader adoption...condition 495` 覆盖。
- **路径点（`src/AICreature.as:1030-1060`）**：路径点在移动目标选择中优先；走向路径点的中间步正常提交；真正踏入路径点格时整回合以 `encounter` 阻断并携带 `encounterId`，不推进时间/AP/位置；路径点在地图外或已在路径点上仍按原阻断保留。`Waypoint arrival after movement blocks its encounter atomically; intermediate approach does not` 校验随机游标与整个世界快照不变。
- **回巢睡眠/存放战利品（`src/AICreature.as:1120-1230`, 条件 494）**：`headHomeSleep` 或 `TimeToSleep` 命中后向巢穴移动并标记 `headHomeSleep`，到巢穴仍阻断 `unresolved`（`生物回巢睡眠/条件结算未移植`）；`headHomeLoot` 只向巢穴接近，到巢穴因 `DepositLoot` 未移植阻断（`生物回巢存放战利品；物品所有权/装备容量结算未移植`）。494 的离巢存取、目标格地面搜刮、到达巢穴存取仍整回合阻断；不创建物品所有权或假战利品。`headHomeLoot approach...` 与 `headHomeSleep approach...` 覆盖。
- **lastFail 门控与重试计时（`src/AICreature.as:1252-1260`, `Creature.EndTurn`）**：`m_nLastFailTimer >= 0` 时 `CanEnterHex` 排除 `m_tilLastFail` 格；`EndTurn` 递减计时；`applyPlan` 在非 waiting 步骤且计时 `< 0` 时清除 `lastFail`。`lastFail tile gate and retry timer follow AICreature.Move` 验证。
- **XML 禁格与商店格（`src/DataHandler.as:2970-3022`, `forbiddenhexes.xml`, `barterhexes.xml`）**：`Dynamic forbidden rings...` 逐行核对全部 `forbiddenhexes.xml`（`forbidden >= 1` 且不可进入）与全部 `barterhexes.xml`（`bBuys=1 -> 1`，其余 `2` 且不可进入），并保留活动触发器环与起始触发器 2 消耗断言。
- **测试命令**：`node --test --test-name-pattern="Waypoint arrival|headHomeLoot approach|headHomeSleep approach|lastFail tile gate|Visible same-faction leader priority|Dynamic forbidden rings" tools/pixi-port/test/creature-ai.test.mjs`。
- **仍未覆盖**：`AICreature.Spawn -> Move(false)` 目前仍只重放首个活动抽签；`Move` 后续 `RAND_MID`/气味扫描/`TimeToSleep`/目标随机在 `planTurn` 已覆盖，但出生瞬间的完整 `Move(false)` 流程、`ExchangeFactionInfo`、`HandleEncounter`、`LootHex`/`DepositLoot`、商店买卖与战斗结算仍明确阻断或不宣称 parity。

## 阶段四：侦测、气味与睡眠/休息边界

- **其他阵营侦测（`AICreature.Move` `src/AICreature.as:986-1035`, `Creature.CanSeeCreature` `src/Creature.as:1542-1560`）**：只有目标所在格在观察者可见列表内且 `CanSeeCreature` 成立（严格 `<`：`BaseDetectionLevel + detectionLevel < 目标 m_fVisibility + 地块光照 + 目标 LightLevel - 观察者 MinLightLevel`）才判定发现敌对 AI；`factionRep > 0` 的友好阵营不阻断。观察者带条件 367 时跳过全部 AI 目标（玩家带 136 也跳过）；带条件 464 时只观察带 460 且睡眠的 AI 目标（玩家侧要求带 461 且睡眠）。`Other-faction AI detection blocks only when CanSeeCreature succeeds` 与 `Blind AI and observer conditions 367/464 skip hostile detection` 覆盖；后者用固定安全随机目标避免盲目移动恰好撞入敌对格。
- **气味追踪所有者（`src/AICreature.as:1044-1058`, `src/PlayState.as:1409-1452,2044-2127`）**：`scentOwner == null` 仍可被追踪，活动文本为无后缀 `following tracks`；同阵营所有者的气味被排除；玩家所有者输出 `following tracks of <玩家名>`，AI 所有者输出 `following tracks of <模板公开名>`；追踪扫描对所有可见格按顺序抽签，最后一个通过 `scent >= m_fTrackingThreshold` 且 `Math.random() < 0.85` 的格生效。雨天每小时 -2、晴天 -1 的衰减沿用阶段二测试；`Scent tracking owner null allows generic tracks and same-faction owner is excluded` 覆盖所有者分支。
- **休息中 AI 接近（`src/PlayState.as:2078-2108`）**：`stepAutoTurnOnce` 在应用 AI 计划前按 `AlignCreatureToHex` 语义检查每个移动步骤的落点；若玩家正在 `Resting`、落点 `exploredState === 0` 且玩家 `CanSeeCreature` 对移动后的生物成立（含本步 109 模糊增删后的条件），则提交 AI 移动、`setResting(false)` 移除条件 185、写浮动提示 `停止休息: 附近有生物.`，以 `rest-stopped` 停止自动循环且不推进小时（`advanced:false`）。`Resting stops when an AI moves onto a visible tile the player can see` 校验日期、条件 185、AI 落点与 `headHomeSleep`。
- **睡眠边界**：玩家睡眠时 AI 接近可见邻格仍以 `unresolved` 整回合阻断（`Sleeping player: adjacent AI approach...`）；AI 自身 `asleep=true` 的 EndTurn/睡眠条件结算仍未移植并在 `unresolvedEndTurn` 阻断，因此 464 观察睡眠 AI 目标（带 460）在计划阶段会先被该睡眠阻断拦截，不宣称可观察。
- **测试命令**：`node --test --test-name-pattern="Other-faction AI detection|Blind AI and observer|Scent tracking owner null|Resting stops when|Creature.CanSeeCreature" tools/pixi-port/test/creature-ai.test.mjs`。

## 阶段六：装备/弹药只读映射

- **`creature-equipment.ts` 只读映射**：按模板 `nTreasureID` 递归读取 `treasuretable.xml` 的逗号分组/竖线候选（无小数点 id 作为嵌套宝物表递归，缺失表回退 3，深度 >16 或循环标记 `unresolvedReason`），叶子物品映射 `itemtypes.xml` 的 `aAttackModes`（`槽位=模式ID`）、物品 `strChargeProfiles`、`attackmodes.xml` 模式数值与 `chargeprofiles.xml` 的 `strItemID/fPerUse/fPerHour/fPerHourEquipped/fPerHex/bDegrade`，并检查被引用弹药物品是否存在于物品表。同时映射模板 `vAttackModes` 基础模式。全程 `itemsCreated=0`、`rollsConsumed=0`、`equipmentUnresolved=true`；不调用 `GenerateTreasure`、不创建 `ItemInstance`、不装备、不改变世界状态。
- **`EquipBestWeapon` 只读规则**：`previewEquipBestWeaponReadOnly` 复现条件 151 门槛（模板 1 无 151 → 立即返回；模板 2 基础条件 `151=1` 必定满足）、基础模式 0 为当前模式、远程模式在 `pairRange===0` 时跳过、候选按 `damageCut+damageBlunt` 严格大于当前伤害才替换；候选标注 `no-charge-profiles` / `assumed-loaded` / `unknown-ammo`。当更高伤害候选需要未实例化弹药或最高伤害并列（背包顺序未知）时返回 `deterministic=false`、`deterministicWinnerModeId=null`，不猜赢家。`AI equipment read-only mapping covers treasure, attack modes, charge profiles and EquipBestWeapon` 校验模板 1/2 与 XML 行、嵌套 60.1 步枪/30.0 手枪/21.0 刀具、4 号充能配置、`pairRange=0` 跳过与假定装填分支，并断言调用前后世界快照不变。
- **仍未实例化**：真实 `GenerateTreasure(HasCondition(535))` 随机装备、`TakeItem`/`DropItem` 背包顺序、弹药堆叠数量、容器/槽位占用、护甲与 `EquipBestWeapon` 实际搬移物品仍未执行；`tryBattleMove` 继续在副作用前原子拒绝，不因映射存在而宣称装备或战斗可结算。

## 阶段八：AI 目标选择（阶段 68）

- **目标选择与计分（`AICreature.Move` `src/AICreature.as:958-1120`）**：按可见格及格内占用者顺序扫描；367 观察者强制玩家目标（带 136 跳过），464 只观察带 460/461 的睡眠目标；同阵营占用者计入 `sameFactionCount` 并选可见最高 leader，条件 495 禁止跟随；敌对 AI/玩家用双向 `canDetect`、友好声望 `factionRep>0` 计数与 `m_fMorale`（条件 151 用当前攻击模式 morale）计分，目标看不见观察者时 -1，距离修正 `1+max(3-dist,0)/3` 且负分翻转符号，仅当 `score>targetScore` 且为 AI 或首个目标时替换候选；`moraleSituHidden = morale + modeMorale + sameFactionCount*0.2 + positiveRep*0.1 - hostileRep*0.1 + moraleHidden + (midRoll-0.5)*0.5`，与 `targetScore` 比较决定 engaging/following/fleeing，不可接近时再抽随机可通行格。
- **气味与搜寻（`src/AICreature.as:1044-1058`）**：仅当 `tileHostileScore<=0` 才扫描气味，按可见格顺序对 `scent>=m_fTrackingThreshold` 且非本阵营所有者抽 `<0.85`，最后通过格成为追踪目标；条件 494 选择可见格中非巢穴且地面总值最高者并接近，`EncounterEngine.groundTotalValue` 用 `itemTotalValue` 递归汇总地面物品；494 踏入搜刮格/离巢/回巢仍整回合 `unresolved` 原子阻断。
- **领袖回退与方向**：无可见同阵营时按 `this.creatures` 顺序在 3 格内选记录高 leader 并继承 `m_tilHome`；`GetHeading` 用原始 `getHexRing`（含 null 槽）匹配 `vDirections` 索引；低光 109/AP 钳制与 `lastFail` 门控沿用阶段二/三。
- **测试**：`test/creature-s68-ai-targeting.test.mjs` 5 项固定随机流覆盖目标计分替换/等分顺序、逃离/暗处可见集与 109、领袖优先级/495、气味候选顺序、494 地面总值接近与原子阻断；`creature-ai.test.mjs` 30/30 保持通过。测试使用显式视野/条件夹具，不冒充自然战斗结算。

## 阶段九：AI 路径和阻挡（阶段 69）

- **动态占位（`AICreature.Move` `src/AICreature.as:975-1066`, `DM.as:625-733`）**：`planTurn` 的可见格占用者扫描使用本回合计划位置 `positions`，先按 `m_fLeader` 降序处理的 AI 落点会立即被后续 AI 的领袖/目标/占用扫描看到；不再用静态 `this.at(tile)` 读取旧坐标。`stage 69 multiple AI planned occupancy...` 验证高领袖移出可见范围后，后行动 AI 不会跟随旧位置领袖，且同阵营占位格可进入、其他阵营旁观者占位格整回合原子阻断。
- **路径与门控（`src/AICreature.as:898-1260,1440-1496`, `src/MapUtils.as:116-260`）**：单步 `ApproachHex` 保持 `GetHexRing` 六方向顺序（含偶数行非整数坐标空槽）与地形成本/疲劳；`CanEnterHex` 拒绝不可通行、`barterTile` 商店、动态 `forbidden` 环与 `lastFail` 目标格；`lastFailTimer` 在 `Creature.EndTurn` 递减，`m_nLastFailTimer<0` 时 `applyPlan` 在非等待移动后清除 `m_tilLastFail`。触发器 2 消耗后的中心格动态解禁可进入。`stage 69 single AI...`、`stage 69 dynamic forbidden...`、`stage 69 lastFail timer...` 覆盖。
- **多 AI 接触与旁观者**：正式 `wait`/`endTurn` 检测同格多 AI 与玩家时以 `multiAIContactIssue`/`encounterCheck` 回滚整回合，地图/旁观者/存档字节不变；单 AI 与旁观者规则沿用既有战斗/撤退测试。`stage 69 multiple AI contact with bystander...` 覆盖。
- **测试命令**：`PIXI_TEST_LEGACY=1 node --test test/creature-s69-path-blocking.test.mjs`。

## 明确未移植/近似项

- 生物 **真实起始装备、宝物归属、容器容量、医疗/伤口/死亡与战后掉落** 未实现。`equipmentUnresolved=true` 与 `startingTreasureUnresolved=true` 显式保留此事实；不会生成假敌人或硬编码战利品。初始伤口只保留 `initialWound` 未解析记录并阻断，不创建真实伤口实例。中断时保留的 `InventorySystem.releaseItemToUnplaced` 暂不用于 AI 搜刮，以免制造无法核对的所有权转移。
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

在 Linux 双核环境执行浏览器测试时可选用 `PIXI_SERIAL=1` 串行启动浏览器套件，已有 X11 显示时可用 `PIXI_X11=1`。可选的 `PIXI_CACHE_PNG=1` 在测试服务内存中缓存原图，加载套件仍逐个请求，其余套件将 fetch 用的 PNG 合并传输后逐张解码。安全测试直接使用原服务。三项开关均不进入游戏构建。

## 阶段十八最终审计补充（当前有效边界）

- **装备映射仍为只读**：`creature-equipment.ts` 对模板 `nTreasureID`、攻击模式、充能配置、耐久与 `EquipBestWeapon` 的映射/预览不创建真实物品、不消耗随机数、不搬移装备；`equipmentUnresolved=true` 与 `startingTreasureUnresolved=true` 仍保留。模板 1 空宝物表 AI 是当前战斗结算唯一允许的 AI 装备形态，模板 2+ 的初始装备/护甲/容器/物品顺序仍阻断。
- **生物 AI 与战斗的衔接**：地图生物移动/侦测/气味/睡眠边界与阻断规则保持原有受测子集；同格接触可建立真实 `Battle/CombatPair`（单一真实 AI），随后通过战斗事务严格子集执行玩家/AI 基础攻击、伤口、移动、非致死退出与 `0.01h` 战斗回合（详见 `COMBAT-STAGE-PARITY.md` 新阶段十八）。地图 UI 的真实点击/`tryBattleMove` 仍安全阻断，不自动推进战斗或伪造回合。
- **仍阻断/未实现**：`AICreature.KillCreature` 尸体 `nCorpseID` 宝物生成、`DropItem/LootHex/DepositLoot`、`Battle.ProcessRemoveQueue` 战后移除；AI 真实起始装备与 `EquipBestWeapon` 实际搬移、AI 护甲减伤、AI 装备耐久/充能消耗、AI `GetBattleMove2` 士气/目标/优先级选招、AI 天气暴露、`ExchangeFactionInfo`、`HandleEncounter` 与商店买卖；多人同格战斗、玩家 leader 持久化与行动顺序交换；`EncounterCheck`/`NextEncounter` 真实世界遭遇结算、真实补货与 AI 搜刮存放；`FlxSave` 存档读档与战斗/事务日志持久化。
- **已实现严格子集**：AI 模板 1 基础模式 7 `90.33` 对玩家攻击（玩家伤口/条件、AI 疲劳、条件 155→98/737/147、配对 491 玩家声望与 504、失败/故障完整回滚）；AI 移动 `90.108/90.88` 与玩家移动子集；AI 在 `EndDMTurn` 子集的定时条件/伤口/流血/愈合/食水睡眠债/检测重置；AI 在 `90.104/90.7` 非致死退出的 500/376/506 清理与 496 声望；死亡只读预审计。
- **差异与风险**：原版 AI 选招/装备/尸体掉落仍未移植，因此真实遭遇可能在装备未解析、多人、死亡、掉落或未支持行动处按设计拒绝/阻断；严格子集不生成猜测装备、战利品、尸体或死亡结果。未来优先完成 AI 真实装备/容器/护甲实例化、死亡/掉落事务、AI 选招与行动交换，再接入可交互战斗 UI 与存档持久化。完整证据与 147 项测试结果见 `COMBAT-STAGE-PARITY.md` 与 `README.md`。

## 阶段三十最终审计补充（当前有效边界）

- **已真实结算**：阶段十九至三十补齐 AI 私有装备/容器/充能与 `EquipBestWeapon` 实例化、单/多 AI 目标选择与同阵营 `ExchangeFactionInfo`、AI 非致死攻击/移动/退出、AI 死亡七步顺序与尸体/携带物掉落、AI 与玩家在战斗面板中的真实交互，以及非战斗端口存档/读档事务；地图 AI 移动/侦测/气味/睡眠边界仍保持原受测子集。
- **只读审计**：AI 装备只读映射/`previewEquipBestWeaponReadOnly`、死亡预审计、`debugCreatureDetect`、战斗面板 AI 模式/伤口/条件/选招展示与 `battleHitPreview` 不消费随机数、不改变 AI/世界状态。
- **原子阻断**：AI 睡眠/条件 367/464/401、远程 AI 弹药/充能、复杂装备/护甲/容器、超过两个 AI、多 AI 全角色响应交换、未实现遭遇、活动战斗存档/读档、损坏/版本不符存档、AI 初始伤口/复杂搜刮存放等均原子拒绝/回滚，不伪造装备、掉落或死亡。
- **尚未实现**：`AICreature.LootHex`/`DepositLoot`/商店买卖、AI 天气暴露与装备耐久全量、复杂护甲/装备条件效果/叠加、AI 复杂远程弹药/充能、`HandleEncounter` 真实遭遇、原版 `FlxSave` 字段兼容与菜单存档/读档 UI、原 SWF 像素级战斗 UI/角色造型。
- **与 AS3 差异与未来风险**：端口多 AI 死亡/退出保持剩余战场（原版按统一 `ExitBattle` 清理）、同阵营声望交换只更新外层阵营键 1..14、`causeOfDeath` 合并致命描述、GameOver 角色造型未渲染、掉落溢出按原子回滚而非原版残留；端口存档为版本化 JSON 并阻断战斗内存档，跨版本迁移与 localStorage 容量未压测。完整分类矩阵见 `COMBAT-STAGE-PARITY.md`“新阶段三十”。
- **核验**：`cd tools/pixi-port && npm run build`；`npm test`；`npm run test:infra`；最终完整套件 58 文件 / 249 项（见最终执行日志）。


## 阶段十九至三十审核修复补充（当前有效边界）

- **自然接触与 AI 装备**：地图玩家真实点击邻格生物先完成真实移动/AP/疲劳/气味与 `encounterCheck`；专属遭遇先核对玩家条件并原子阻断，受支持模板懒实例化 AI 装备一次并清未解析标志，随后创建 Battle。AI 主动移动到玩家格由 `endTurn` 检测并触发接触。
- **AI 行动**：AI 选招/交换新增 `90.40 爬起来`（无配对条件，自身 `-143/155`、疲劳 1、order 0.25），自然 `90.30` 自绊倒后可起身；移动对移动同 order 平手按战斗者顺序确定性执行并记录 `orderTie`，攻击/混合平手仍回滚。
- **世界定时条件**：`CreatureWorld.endTurn` 对无 stackable/effects/idNext 的简单定时条件按 `gameNowMs` 到期移除（如战斗后 340），`planTurn` 不再因这类简单条件阻断整回合；复杂定时条件/睡眠/搜刮存放等仍阻断。
- **死亡与存档**：致命攻击/回合效果自动接入既有 AI/玩家死亡结算；AI 死亡尸体/携带物掉落一次且失败完整回滚；存档恢复地图探索/搜刮与角色元数据，旧 v1 缺字段明确拒绝。
- **仍阻断**：AI `LootHex`/`DepositLoot`/商店、复杂护甲/装备条件/叠加、多 AI 全角色响应交换、战斗中存读档、菜单存档 UI、原版 `FlxSave` 二进制兼容仍不在本次范围。

## 第二轮审核修复补充（R2-02/R2-03，当前有效边界）

- `planTurn` 按 `AICreature.as:876-1150` 接入 `RAND_MID`、同阵营/声望/敌对计数、目标士气评分与接近/同格 engaging/flee 分支；默认模板 1 发现玩家不再返回全局阻断，而是按规则移动并在同格通过 `EncounterCheck` 创建可操作 Battle；367/464 对玩家与其他 AI 的过滤按 AS3 语义处理。
- 接触失败（装备拒绝、专属遭遇、Battle 创建失败、AI 主动移动失败）通过 `encounterCheck` 返回 `contactFailure`，由 `movePlayer`/`endTurn`/`stepAutoTurnOnce` 恢复完整世界快照、原始存档字节、消息/诊断与 RNG 游标；装备与距离抽签使用传入 rng 可回放。
- 仍保持原版边界：未发现/忽略玩家/不可通行不进入战斗；复杂条件/睡眠/搜刮存放/多 AI 全角色交换等未支持分支继续原子阻断；自然长局不从零随机跑通，测试区分默认邻格布置与条件夹具。


## 第三轮审核修复补充（R3-02/R3-03/R3-04，当前有效边界）

- **AI 条件 141 与属性层数**：`CreatureWorld` 使用 `conditionCountMap` 保留重复条件层数参与属性计算；AI 可叠加定时条件 141（每层 -0.125，持续 0.05h，刷新计时、到期清理并重算属性），不再因 AI 寻找阻断回合。
- **AI 接触与配对视野**：AI 与玩家配对视野按 `CombatPair` getter 语义在未发现时重算、发现后保持到 `ResetUsSpotted`；只读面板/预览不写世界、不抽随机，实际写入只在可回滚结算中。
- **AI 随机流**：地图 AI 移动、主动接触、自动回合、触发器与装备/战场初始化共享可回放生产随机流，失败回滚保留已抽序列供重试复用；显式测试随机流保持隔离和耗尽检查。
- **AI 90.47 与撤退边界**：AI `90.47 疯狂的近距离攻击` 支持 1–3 次多段攻击与重复 Discharge；撤退清理只处理本场参战者，旁观 AI 不被补 376/506。
- **验证与限制**：`npm run test:full:fast` / `npm test` 均 63 文件 / 259 项通过；种子 1/3/6 在 AI 使用 90.47 后因 AI 条件 144 使下一回合全部 BattleMove 不可用，种子 4 因 AI 选择 90.39 未结算回滚；90.39 等特殊 AI 招式、多 AI 全角色交换、AI 复杂装备/搜刮仍不在本轮范围。

## 第四轮审核修复补充（R4-01–R4-06，第四轮历史基线；当前有效边界见第五轮）

- **AI 条件 144 空行动**：`src/ai-battle.ts` 区分规则允许 `m_objMove=null` 与配置/未知条件/未支持/装备未初始化错误；条件 144 导致候选池全部不可用时返回明确 `noAction` 记录，交换跳过 AI 动作但正常推进玩家行动、`EndDMTurn` 0.01h、回合与条件更新，不生成虚构 AI 伤口/弹药/耐久/疲劳；144 到期后恢复正常选招。依据 `AICreature.as:532-564,842-850`、`Battle.as:250-282`、`PlayerCondition.as:141-189`、`battlemoves.xml:861`、`conditions.xml:3328`。
- **AI 90.39/90.46 与击倒**：按 `battlemoves.xml:946`、`BattleMove.as:139-295`、`CombatPair.as`、`Creature.as` `KnockDown`，AI 90.39 成功/失败完整应用行动者 `152,-137,155,737`、目标成功 `152,144`→143/147、配对 138 距离下限 0 与 137 清理、491 声望/504、疲劳；AI 可用 90.40 起身；并补齐 90.46 分派/基础支持。目标不可见 `sight`、超距 `pair-range`、第二动作失败回滚与同 `fOrder` 顺序均有回归。
- **撤退落点与随机流（第四轮历史；第五轮 R5-02 已移除 `skipWorldTriggers` 并恢复世界触发器检查）**：撤退传送后 `encounterCheck` 统一处理落点遭遇，受支持敌人立即进入新战斗并只初始化一次装备，旧战场/旧 AI 战后条件不污染新敌人；空地落点可继续地图操作；专属遭遇 1328、模板 3 装备失败与三生物落点原子回滚。生产随机源标记传播到嵌套 RNG 视图/事务包装，撤退故障重试与直接成功的存档快照/原始字节、下一场战斗及首回合一致。
- **验证**：`npm run test:full:fast` 272/272（68 文件、0 失败、0 跳过，281.1s）；10 个固定种子全部合法 GameOver（完成回合 11/13/28/19/12/8/10/5/15/11），不再接受 `all-rollback`；独立玩家胜利 R4-06（32 回合击杀、尸体/拾取/存读档/刷新继续）与独立死亡/撤退场景通过。`npm test` **272/272** 通过（0 失败、0 跳过，约 328.4s）；`PIXI_TEST_LEGACY=1` ****23/23** 通过（10 个 r3/r4 文件、0 失败、0 跳过，约 169.1s）**。

## 第五轮审核修复补充（R5-01–R5-04，第五轮历史边界；当前有效边界见第六轮）

- **R5-01 落点双 AI 保护**：撤退落点新战场先通过共享 `battleExchangeCapabilityIssue` 校验；双 AI 等当前正式响应不支持的参与者导致整次撤退回滚，原战场、旧 AI 状态与随机流恢复，落点敌人不获得装备或战后条件；单 AI 落点按战场优先顺序进入新战斗，三生物初始化失败保留原保护。
- **R5-02 触发器与随机流**：移除撤退 `skipWorldTriggers` 旁路，按原版 `EncounterCheck` 顺序处理同格生物/战斗/专属遭遇与世界触发器；种子 42 A 组触发触发器 12/遭遇 67“第一片废墟”并回滚，唯一触发未消费、剩余 132 与队列/禁区恢复；种子 9 E 组落点 `(21,162)` 空地成功并可继续移动/结束回合；R4-04 种子 9 三种故障重试与直接成功在存档快照、原始字节、下一场战斗和首回合一致，随机源核对提交数与逻辑游标。十种子 `1,2,3,4,5,6,7,8,42,2026` 均合法 GameOver（回合 11/13/28/19/12/8/10/5/15/11）。
- **R5-03 面板与选择**：`battleIdentityKey`/`battlePanelTargetId`/`battlePanelOptionsFor`/`currentBattleConfirmMove` 统一清理与确认判定；换场、换目标或动作变为不可用时清空旧选择，确认按钮禁用且点击无副作用，真实面板完成 B 组新战场首回合；旧战场回滚恢复可用选择。
- **R5-04 夹具与未达成范围**：R4-06 为武器及双方条件夹具；仅武器保留正常条件的种子 1..126 真实面板均未获胜（多数合法 GameOver，部分 AI 招式 `90.46`（旧校验误判条件伤口，非未支持招式）与 `90.42/90.108`（当时未支持）回滚），最接近种子 12 完成 33 回合、第 34 回合 `90.40` GameOver（第 33 回合玩家血量约 0.2583、AI 约 0.7867），种子 2026 去条件补丁第 17 回合 `90.40` GameOver；正常条件获胜+拾取+读档未跑通，正常取得武器链未移植，均如实记录而未用夹具替代。
- **验证**：`npm run test:full:fast` **277/277**（68 文件、0 失败、0 跳过，285.0s）；`npm test` **277/277**（0 失败、0 跳过，约 330.9s）；`npm run test:fast` 5/5（5.8s）；`npm run test:infra` 全部通过；`PIXI_TEST_LEGACY=1` 真实渲染 r3/r4/r5 10 文件 **28/28**（0 失败、0 跳过，约 180.9s）；`git diff --check -- tools/pixi-port` 无问题。

## 第六轮审核修复补充（R6-01–R6-06，当前有效边界）

- **R6-01 AI 90.46 与条件伤口来源**：AI 90.46 成功目标 68 的 `WoundBruise` 效果通过 `woundEffects` 记录目标/槽位/前后伤口并获校验认可，失败分支无目标条件；条件/伤口/装备磨损/递归效果使用同一事务 rng，显式抽签零全局 `Math.random`；种子 14 第 11 回合 90.46 正常结算并继续到第 14 回合合法 GameOver，隔离成功/失败/视野不足/超距/已有伤口/无关伤口故障与一/二次故障重试均通过。
- **R6-02 AI 90.42/90.108**：AI 支持列表补齐 90.42（翻滚闪避）与 90.108（向后爬行）；90.42 自然种子 14 第 12 回合提交（209 CheckRetreat 失败保持距离 1、152/153/155/737、疲劳 1.5），隔离验证 CheckRetreat 通过（1→2）、有限概率 0.4、second-action-fail 回滚、缺 143 拒绝；90.108 合法状态 fallBack 正式交换（98/339、209 change-range-all 0→1、疲劳 0.5、下回合合法），second-action-fail 回滚、缺 143/带 144 拒绝；自然 90.108 未捕获，已报告证据缺口。
- **R6-03 AI 紧张度生成计时**：`createTensionNow`/`encounterCheck` 使用可控单调时钟，严格 >60000ms；事务快照含 `lastTensionMs`，生成失败/回滚恢复计时，生成成功才更新；存档不持久化相对时间，读档按当前单调时钟恢复；种子 9 60001ms 生成模板 26 @(21,160)，validate-fail 一/两次重试与直接成功逐字段一致；生成 0 不更新时间；真实 61 秒对照：两组并行实际等待 61 秒后均生成 ID 2 模板 26 生物 @(21,160)、committed 62 抽签；故障组先 rolled-back（62 抽签，仅保留原 AI）并恢复计时，重试后与直接组存档快照/原始字节完全一致，总墙钟 70.4s。
- **R6-04 双 AI 接触保护**：普通地图移动进入双 AI 格在 `encounterCheck` 能力预检后整次回滚（诊断含目标格/参与者/原因），之后另一合法格仍可战斗；`blockCreature`/结束回合/睡眠休息/自动回合对同格多 AI 接触不创建三战斗者战场、不设置 blocked，按回滚语义输出诊断；三 AI/专属/装备失败/单 AI 与 R5 撤退 A–E 保留。
- **R6-05 界面状态同步**：`syncButtons` 不再在 ticker 帧重置当前按下按钮，修复搜刮面板偶发点击丢失；`getState` 在 sync/snapshot 前切换 GameOver，修复死亡帧间 world 快照；两测试有限 2000ms 可观测等待与失败现场，单跑 3 次重复均通过，并发/真实渲染复测：`test:full:fast` 289/289、`npm test` 289/289、真实渲染 15 文件 43/43 均通过。
- **R6-06 范围**：R4-06 武器及双方条件夹具保留；正常条件仅武器夹具菜刀 21.3 种子 2026,1..40、扳手 21.4 种子 2026,1..20 全部合法 GameOver，无自然胜利；正常条件获胜/拾取/读档缺口如实记录；`test-infra/search-victory-r6.mjs` 为可重复搜索脚本。
- **计数与验证**：72 文件 / 289 项；`run-shards.mjs` 预期 289，`categories.json`/`weights.json` 已同步；最终 `npm run build`、`test:full:fast` 289/289（首次 287/289，修复两处回归后复跑）、`npm test` 289/289、`test:fast` 5/5、`test:infra` 5 项、真实渲染 15 文件 43/43、`git diff --check` 全部通过。


## 第七轮续作补充（R7-01–R7-06，当前有效边界）

- **R7-01 死亡审计**：只读死亡审计文案与真实 AI/玩家死亡事务、尸体 treasure/DropItem 对齐，保留 LootHex/DepositLoot、多 AI 死亡等阻断；`combat-r7-death-audit-consistency.test.mjs` 2 项。
- **R7-02 遭遇队列**：AI 专属 1399 等受支持世界遭遇按 XML 顺序入队，与战斗 236、剧情 67、搜寻/其他非战斗分流；未支持类型原子阻断；`world-encounter-queue.test.mjs` 4 项。
- **R7-03 奖励**：2215 营地 group 12/地面奖励与容量回滚；`combat-r7-rewards-camps.test.mjs` 3 项。
- **R7-04 AI 定时条件与正常胜利**：AI 定时条件 `idNext` 转移已实现（193→196 死亡结算）；正常 newgame 技能 + 自然狗人 + 仅武器夹具菜刀 21.3 模式 8 种子 2026 真实面板 20 回合玩家胜利；`combat-r7-normal-victory.test.mjs` 1 项。
- **R7-05 AI 持久化审计**：快照持久化/恢复免疫、事件历史、随机触发器区域；校验 AI 生物模板/坐标/条件/阵营声望/路径点/装备模板与 AI 装备库存父子关系（`validateAIInventoryPlain`）；`save-persistence-audit.test.mjs` 2 项（活人存档 GameOver 保持 null，GameOver 存档按契约拒绝，真实 GameOver/存档删除由既有 `combat-player-death` 覆盖）。
- **R7-06 长流程**：世界剧情/搜寻/营地/存档刷新继续移动与夹具战斗/AI 死亡/尸体/医疗/商店/存档刷新继续移动两条长流程；交易故障回滚修复（完整世界快照 + 消息）；`long-flow-r7.test.mjs` 2 项。
- **套件与最终验证**：新增 6 文件 / 14 项，完整 **84 文件 / 319 项**；`search-victory-r7.mjs` 为手动搜索脚本。`npm run build` 成功；`npm run test:full:fast` **319/319**（370.9s）；`npm test` **319/319**（450.1s）；`npm run test:fast` **5/5**；`npm run test:infra` 5 项通过；完整 `PIXI_TEST_LEGACY=1` 真实渲染模式 **319/319**（593.7s）；`git diff --check` 无问题。证据边界：正常条件胜利仅限 R7-04（自然狗人 + 仅武器夹具菜刀 21.3），R7-06 flow2 使用 R4-06 武器/双方条件夹具与医疗夹具。


## 阶段 51–86 续作补充（当前有效边界）

- **阶段 51 起始装备与自然 AI 装备**：玩家起始装备事务按 `DM.as:150-164`/`ItemInstance.as:1405-1449` 生成并校验 UID/槽位/耐久/父子关系与 6 次抽签；`combat-s51-starting-equipment.test.mjs` 验证自然模板 1 狗人接触时 0 件装备、基础模式 7、`earlyReturn=true`，模板 3 装备事务原子拒绝且世界不变；`unit-starting-equipment.test.mjs` 覆盖预检/故障回滚与 UID 游标恢复。R7 正常胜利菜刀夹具依赖留待阶段 54 移除。
- **阶段 51 验证**：`npm run test:full:fast` **323/323**（86 文件、0 失败、0 跳过，379.0s）；`npm run test:fast` 5/5（6.1s）；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s51-starting-equipment` 2/2（14.4s）。新增起始装备抽签改变了隐式玩家 leader，三处既有战斗夹具已显式固定 leader 并保留原顺序断言。
- **阶段 52 随机流 trace 与 RAND_LOW**：`creature-world.ts` 的 detection/sleepDebt/foodDebt/waterDebt/初始伤口 severity 使用 `dmRand(DM_RAND.LOW, raw)`，与原版 `DM.Rand(RAND_LOW)` 一致且保持抽签顺序；AI 装备实例化/事务返回完整 `rollTrace` 并校验 trace 长度等于 `rollsConsumed`；`unit-loot-rng.test.mjs` 4 项与 `combat-s52-loot-rng.test.mjs` 4 项覆盖固定种子、XML 顺序、嵌套、耐久、故障重试与零全局 `Math.random` 隐式调用；定向 35/35 通过（39.9s）；`npm run test:full:fast` **331/331**（88 文件、0 失败、0 跳过，374.2s）；`npm run test:fast` 5/5（6.2s）；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s52-loot-rng` 4/4（18.1s）。
- **阶段 53 自然战斗入口**：自然模板 1 狗人接触后以真实私有装备状态（空库存、基础模式 7 爪子、0 负重、0 护甲、已知）进入 BattleActor；自然玩家以起始 3 件装备（0.165kg、条件 19 护甲切 0.12/钝 0.06、基础模式 1 拳头）进入；面板显示双方模式/弹药/近战距离/护甲/负重；`combat-s53-natural-weapon-entry.test.mjs` 2 项覆盖无武器夹具自然接触、预检、首回合事务与失败接触回滚，定向 11 文件 36/36 通过（59.8s）；`npm run test:full:fast` **333/333**（89 文件、0 失败、0 跳过，385.1s）；`npm run test:fast` 5/5（6.2s）；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s53-natural-weapon-entry` 2/2（10.8s）。
- **阶段 54 自然条件胜利搜索**：`test-infra/search-victory-r7.mjs` 支持 `--unarmed=true` 自然无武器校验、真实 newgame `--skills`/`--flaws`、`--logFile` 完整逐回合行动日志；固定自然种子 `2026`（自然技能 `91.3,91.8,91.9,91.6` + 自然缺陷 `96.1`、起始装备 `78.4/88.0/89.0`、无武器、自然模板 1 狗人条件不变）24 回合击败狗人，第 24 回合 `90.33` 造成致命条件 197，尸体 396 掉落 `16.1` 一次；完整日志见 `test-infra/natural-victory-seed-2026.json`（阶段 71 接入 AS3 疼痛休克/昏迷与 SetImmunity 后更新为 17 回合、致命条件 194）；`combat-s54-natural-victory.test.mjs` 1 项重放三次一致；`combat-r7-normal-victory.test.mjs` 1 项移除菜刀 `21.3` 夹具并继续覆盖 AI 死亡/尸体/掉落/拾取/存读档/刷新/移动；定向 2 文件 2/2 通过，真实渲染 2/2（45.7s），`npm run test:full:fast` **334/334**（90 文件、0 失败、0 跳过，419.9s）；`R4-06` 等保留明确夹具，不冒充自然胜利。
- **阶段 55 战斗后遭遇完整分流**：`encounterCheck` 使用事务 RNG、玩家死亡跳过、战场存活时队尾非 TYPE_COMBAT 追加 236 并提前返回、关闭后按 XML 顺序结算世界触发器并消费 unique 一次；`encounterQueueKind`/`debugEncounterQueueKind` 区分剧情/搜寻/战斗/AI 专属/未支持类型；EndDMTurn/战斗响应/撤退落点/直接 AI 死亡按 AS3 分流，撤退落点不重复检查，响应统一消费 236 一次，直接 AI 死亡把遭遇抽签计入 settlement trace；`debugGameOverAftermath` 暴露死亡后队列/触发器/响应状态。新增 `combat-s55-post-combat-encounters.test.mjs` 8 项覆盖战斗胜利、玩家受伤存活、玩家死亡、AI 死亡、撤退、多队列顺序、unique 消费一次与不支持混合阻断；`combat-r6-03-retreat-clock.test.mjs` 显式 rolls 夹具 400→410（断言不变），`creature-ai.test.mjs` 两处用例 4 个 `rngCursor` 断言计入 6 次 EncounterCheck 触发器抽签（断言保持严格等值）；定向 53/53、24/24 通过；`npm run test:full:fast` **342/342**（91 文件、0 失败、0 跳过，414.1s）；`npm run test:fast` 5/5；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 8/8。边界：搜寻 45/战斗类型 2 世界触发器未接入，AI 专属 1399 仍由现有剧情面板处理，睡眠 1542/伏击 13 未扩展，阶段 55 使用明确调试夹具验证入口分流。

## 阶段十：AI 装备和战利品（阶段 70）

- **当前实现**：自然接触模板 2 通过真实 `AICreature.GetItems`/EquipBestWeapon 实例化私有装备（手持槽 20/21 整组堆叠、条件 151 按实际 `pairRange` 重算、普通 transfer 物品可作为背包/战利品）；无法安置的初始/位移物品按 `DropItem` 落到生物所在格地面容器 93.4（次选营地），容量不足原子回滚；AI 攻击按真实装备模式/弹药充能配置/耐久磨损结算，远程 `90.41` 与 `aiEquipmentModeChargesLeft` 已接入，武器/部件耐久耗尽（损坏替换）保持原子拒绝；AI 死亡复用尸体 402 与全部装备掉落；`ArmorWound` 汇总 AI 当前装备条件与自然条件护甲；面板显示 `充能配置N/chargesLeft 物品uid`。
- **证据**：`test/combat-s70-ai-equipment-loot.test.mjs` 4 项（自然种子 9 模板 2 无调试装备、自然种子 2026 近战玻璃瓶拒绝、自然种子 9 AI 远程攻击与故障回滚、自然种子 9 死亡掉落/真实拾取/存读档/刷新）；`combat-ai-selection` 4/4、`combat-ai-equipment` 4/4、`combat-ai-attack` 1/1、`combat-s53` 2/2；完整套件 `test:full:fast` **400/400**（106 文件）。
- **夹具调整**：`combat-ai-selection` 条件 151/远程断言按新支持行为更新；`combat-s53` 自然条件 38 护甲 0→3/1。
- **边界**：自然模板 2 无夹具接触的 AI 常选 90.61/90.38 被动/撤退，真实面板交换仍不支持这两个动作；AI 损坏替换、AI 搜刮/存放与 AI 营地 394 继续为未支持边界。

## 阶段十一：AI 伤口和状态（阶段 71）

- **当前实现**：`ai-wounds.ts` 新增 AI 条件/状态引擎（stackable 计数、定时条件到期与 `idNext`/`chanceNext` 抽签、字段立即副作用、阈值/`ChainCondition`/`SetImmunity`、状态指针分组、`setAIAsleep`、`updateAIStatus`），`MapCreature` 新增 `immunities` 并随快照/存档校验恢复；`AIWoundContext` 接入新引擎并按 encumberance 计算负重指针；`creature-world.ts` 的 `planTurn` 回巢生成 `sleepAtHome`，`applyPlan` 调用 Asleep setter，`endTurn` 完整执行 AI EndTurn（条件 Update、移除 106、伤口愈合/失血/疼痛系数 0.33、食物/水债务、睡眠/清醒、移动力、血液/免疫恢复、UpdateStatus、detection/lastFailTimer），`aiEncumberance` 递归汇总装备负重；`ai-battle.ts` 的 `selectAIMove` 按 AS3 `GetBattleMove2` 处理睡眠 AI（Asleep=false setter 抽签，仍昏迷返回 `Unconscious` 无行动，醒来继续正常选招），`world-session.ts` 接入 `gameNowMs` 并让战斗内 AI EndTurn 复用相同逻辑且允许睡眠 AI 结算，保留玩家睡眠与致命目标拒绝。
- **证据**：`test/combat-s71-ai-wounds-medical.test.mjs` 4 项（真实战斗 AI 伤口退出后地图 EndTurn 失血/愈合/条件 106/状态指针、战斗 EndDMTurn 血阈值致命 176/尸体 396/掉落 16.1 与故障回滚、疼痛 0.4 限 AP 与疼痛 0.2 昏迷 Asleep 链、战斗 GetBattleMove2 睡眠 AI 唤醒/Unconscious/回滚）；`combat-end-dm-turn` 2/2、`creature-ai` 30/30、`combat-s54-natural-victory`/`combat-r7-normal-victory` 2/2、`combat-s59-sleep-wake` 3/3、`world-s65-map-rules` 5/5；`npm run build` 成功；`npm run test:fast` 5/5；`npm run test:infra` 5 项；完整套件 `test:full:fast` **404/404**（107 文件）。
- **夹具调整**：`combat-s54-natural-victory`/`natural-victory-seed-2026.json`/`combat-r7-normal-victory` 更新为 AS3 疼痛休克与 SetImmunity 后的 17 回合/致命 194；`combat-s59-sleep-wake` 更新为睡眠 AI EndTurn 债务结算；`world-s65-map-rules` 更新为定时 618/98 到期与 SetImmunity 链支持；`combat-end-dm-turn` 睡眠 AI 改为结算；`combat-r2-contact`/`combat-r4-01` 条件数组补入状态指针；`creature-ai` Default AI discovery/headHomeSleep/Sleep debt >144/EndTurn safe subset 更新为严格 AS3 断言。
- **边界**：AS3 `AICreature` 无 UseItem/自救医疗逻辑，本阶段只补自然愈合/失血/状态；初始伤口未解析仍原子阻断；条件 529→530 Despawn 等不支持效果链仍阻断；玩家睡眠中战斗 EndDMTurn 仍拒绝；AI 搜刮/存放、AI 营地 394、损坏替换未接入。
