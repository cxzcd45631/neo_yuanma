# NEO Scavenger PixiJS 稳定移植（战斗严格子集与最终审计阶段）

独立于旧 `tools/pixi/` 的新移植工程，只修改本目录；不修改旧 `tools/pixi/`，也不复制或改动
`img/`、`data/`、`assets/` 等原始资源，运行时直接读取仓库根目录原始资源。

当前覆盖：

1. **第一阶段**：Preloader 加载页、DataHandler 离线加载/回退/进度、主菜单 `MenuState` + `GUIEscMenu`。
2. **第二阶段**：Play → 新游戏技能/缺陷选择（`GUIInventory.PANEL_SKILLS`）→ 开场遭遇 2。
3. **第三阶段**：通用遭遇引擎与事件链，从事件 2 可一直交互推进到**离开盖吉斯人体冷冻机构**。
4. **第四阶段**：离开设施后进入**真实可交互世界地图**（`PlayState`/`MapUtils`/`FlxHexmap`/`Creature`/`WeatherNode`/`DM` 对应规则）：真实 `maps.xml` 地形随机化与渲染、起点/传送与事件揭露、视野/探索/时间带换图、相邻移动与非法移动、行动点/奔跑/隐匿/侦查、结束回合与日期/天气/时间推进、原版 HUD/消息窗/攻击面板/天气图标布局、跨界面状态保持；未实现的世界遭遇会**阻止继续结算并明确提示**。
5. **第五阶段**：把合并计数的物品/地面状态重构为**独立 `ItemInstance`（uid）**，实现地面/装备槽/容器容量、拾取/放下/穿卸/拖放/交换/整理、右键放下与双击自动装备、负重与非法操作安全拒绝；按 `GUIInventoryWound`/`Creature` 实现**开场伤口模型**（条件 67/69/75 的 `WoundCut`/`WoundBruise` 实际致伤、17 个身体部位、逐回合感染/愈合/流血/疼痛/失血/免疫/耐痛、条件阈值），并提供原版 `GUIInventory` 物品面板与角色/健康面板用于查看与拖放交互。
6. **第六阶段**：修复物品消耗/移除的原子性与指定 uid 语义；实现原版宝物表 `TreasureGroup.GenerateTreasure`（容器内容物、`bSuppress`/`bNested`/`bIdentify`、初始随机磨损、堆叠分组、报纸/配方提示/营地模板物品）与**地块初始地面战利品生成**、可见地块搜寻点池（`m_vScavengeItems`）刷新；实现世界地图搜寻（`btnScavenge`/E → 事件 42 选点/教程图文 → TYPE_SCAVENGE 事件及 1327 等中间普通事件 → `HandleScavengeResponse` 概率预览/工具技能加成/事故/保底与掉落/引怪提示/条件 99 扣 AP/工具放电与磨损替换 → 结果事件 → 返回地图），并提供原版坐标与 `GUITintBar` 风格搜寻条的搜寻面板。
7. **第七阶段**：在真实 `ItemInstance`、伤口与世界状态上实现**角色/健康面板医疗交互与基础物品使用**：完整 `PlayerCondition` 层数/一次性永久条件（`bPermanent` 不进 `aCurrentStates`）/计时器重置/堆叠与到期 `vIDNext` 转换/阈值与 `aEffects`（`SetImmunity`/`ChainCondition`/`ArmorWound`）与 `m_vImmunities` 免疫表；伤口槽（100–116）穿卸包扎/脏布/夹板与双侧装备条件、伤口清洗/消毒使用与槽 211 口服/全身使用严格分离；右键原版上下文菜单（Use 按 `ListUsableItems` 判定显示，Take 走拿取/放下）；部位选择、伤口状态与可用医疗操作按钮、消耗/放电/磨损/损坏替换与失败原子回滚；死亡安全阻断。
8. **第八阶段**：制作/配方基础闭环（`GUIInventory` `PANEL_CRAFT`、`Recipe`、`Ingredient`、`Player.AddRecipe`/`ItemRecipeHint`）：材料/工具区 205、产物区 206、可用材料区 210 与快速配方列表、按属性/充能工具匹配、原版 `PreSortItems` 价格排序、`m_vRecipesSorted` 复杂度降序匹配、`vAlsoTry` 备选、`m_nTempTreasureID` 临时预览产物、`bDegradeOutput` 最低消耗材料耐久传递、`m_vComponents` 真实部件生成/部件转移/`m_vDestroyed` 过滤与逆向拆解还原、`UseDegrade`/`Discharge` 工具磨损与放电及损坏替换、内容物与溢出安全落地、产物落地面、`m_fHours` 行动点扣除、配方学习与 `nHiddenID` 重定向、失败原子回滚与安全阻止未支持分支。
9. **第九阶段**：营地、睡眠/休息与时间推进闭环——`camptypes.xml`/`ItemCamp` 营地实例与随机化增益、地块 `m_vCampItems`/记忆索引 `m_dictCamps`/`IsCampTile` 标志与 `IcoCamp` 地图图标、槽位 208 当前营地与 209 `93.5` 可用营地的切换、营地/地面 `aPossessConditions` 条件（睡袋、油布、营火、警报陷阱等）、营地物品参与制作与产物地面→营地溢出、搜寻/遭遇发现营地与 `m_vRemoveTreasure` 移除营地、`PlayerSleep`/`PlayerRest` 与 `DMRUNNING` 逐时循环、`Asleep` 概率清醒与 `Resting`/条件 185、逐时 `TimeDegrade`/`EquipDegrade` 与损坏替换，以及多项原版 parity 样本精确对照。
10. **战斗预检阶段**：读取真实攻击模式及实际装备槽绑定，HUD O/L 切换并显示可核对弹药；对真实地图生物做只读侦测、战斗格内部距离/射程、AP 与充能预检。预检逻辑保留为 UI/装备/充能/可用性只读审计；地图真实点击与 `tryBattleMove` 仍安全阻断，战斗动作当前通过事务调试 API 验证。详见 `COMBAT-PREFLIGHT-PARITY.md`。
11. **战斗稳定移植与最终审计（阶段一至三十，当前）**：在严格可验证子集内实现真实同格单一 AI 的 `Battle/CombatPair` 创建、玩家 `90.33/90.41` 与 AI 基础模式 7 `90.33` 攻击（伤口/条件/武器耐久与弹药/疲劳/`BattleActor` 同步）、接近/后退/撤退移动 `90.107/90.108/90.88`、非致死停战/交谈退出 `90.104/90.7`、`0.01h` 战斗回合 `EndDMTurn`、非致死条件与 `491/496` 阵营声望/211 Threat/504、只读行动顺序/死亡预审计、战斗调试面板、确定性多回合/回滚压力测试，阶段十九的 AI 私有库存最小装备实例化事务（模板 1/2，真实 `ItemInstance`/容器/装备槽/充能物品/耐久与 `EquipBestWeapon`），阶段二十的单一 AI/单一玩家 `GetBattleMove2` 真实选招（已知近战装备/模式、士气与阵营关系、目标评分、优先级加权随机、事务抽签记录），阶段二十一按 `Battle.HandleCombatResponse` 编排的单玩家单 AI 行动交换（确认 leader、按 `m_fOrder` 升序执行玩家动作与 AI 选招/攻击、同一事务 RNG 流与完整回滚、同 order 平手/未支持 AI 动作阻断），以及阶段二十二的非致死特殊条件结算（移动/攻击配对 159 Trip 真实应用 KnockDown 143/147 并按 0.01h 回合计时到期、491/496/497 `ChangeFactionRep` 双向声望变更、137 Cover 行动后 `actor.cover` 同步与远程命中公式改用目标 `actor.cover`、未知字段/效果继续原子阻断；142 ExitBattle 已核对但仍因传送/遭遇链未结算而明确阻断），以及阶段二十三接通 `GUIInventory.ConfirmResponse` 战斗响应路径（真实可点击战斗面板选择动作、只读条件/射程/资源/阻断原因预览、Confirm 调用 `battle-response` 事务 API 原子执行 `Battle.HandleCombatResponse` 交换 + Encounter 236 追加/应用 + `EndDMTurn(0.01,true,true)`、失败保持面板/战场/快照一致），以及阶段二十四的 AI/玩家非致死多回合闭环（AI 选招执行 90.33 攻击与 90.28/90.30 接近移动、玩家攻击/后退/撤退移动、命中/未命中、伤口与非致死条件、弹药与步枪耐久、疲劳、每回合 0.01h `EndDMTurn`、BattleActor/CombatPair 同步与 `battleRoundLog` 回合日志；10 个固定种子脚本、双页同种子一致、逐步故障回滚、弹药不足与未知条件原子阻断），以及阶段二十五的死亡结算前完整只读审计升级（保留既有 death audit 字段/blockers/existingGuards，逐字段输出玩家/AI 死亡步骤、尸体掉落步骤、Battle 关闭步骤、AS3 行号、真实状态快照与 6 项 blocker 状态快照；默认仍禁用死亡结算，Math.random 零消耗与 validate 故障注入回滚），以及阶段二十六的单一 AI 死亡、尸体与掉落最小闭环（显式 `battle-ai-death` 事务按 AS3 顺序设置死亡状态→从 Battle/CreatureWorld 移除→nCorpseID 396/402 尸体 treasure 生成→AI 携带物与容器内容物导入→DropItem 地面/营地容量→玩家 376/战后条件与战场关闭→世界更新；ground 满时溢出营地、ground+camp 全满原子回滚、apply/validate 故障完整恢复与固定随机序列；玩家死亡/GameOver 与多 AI 继续阻断），以及阶段二十七的玩家死亡与 GameOver 闭环（显式 `battle-player-death` 事务按 AS3 顺序 Alive setter→Player/Creature.KillCreature→Battle 移除与剩余 AI ExitBattle=0 清理→EndTurn(0) 条件清理→UpdatePlayer/CheckPlayerDeath→EndGame/LogPlayerStats→DeleteSave(nsSGv1)→GameOverState；致命条件/血归零成功进入 GameOver 屏幕，非致命边界拒绝，apply/validate/save-delete 故障完整回滚世界与存档，GameOver 屏幕真实点击复制与返回菜单），以及阶段二十八的多 AI 战斗最小闭环（支持同格最多两个 AI 与单玩家：Battle 三战斗者/六双向 CombatPair 与 AI-AI 视野、AI GetBattleMove2 对全部 CombatPair 计算可用动作与固定抽签顺序、同阵营 ExchangeFactionInfo 声望交换且不选盟友、异阵营目标评分与并列阻断、同阵营 leader 相同阻断、多 AI 行动顺序审计、一个 AI 非致死退出/死亡后另一 AI 仍在场且战场保持、最后一个 AI 离开后关闭战场；apply/validate 故障完整回滚含 factionRep/战场/世界快照），以及阶段二十九的完整战斗 UI（战斗双方列表与多 AI 目标切换、当前距离/掩体/地面、玩家与 AI 模式/弹药/充能、可用动作与阻断原因、AI 选招状态、只读命中预览、最近伤口/条件、事务状态与回滚原因、退出战斗 90.104 与非致死交谈 90.7 真实点击入口；面板刷新/选择目标与动作不消费随机数且不改世界状态，确认响应只调用 WorldSession `battle-response` 事务 API，明确标注不是原版 SWF 像素复刻），以及阶段三十的存档/恢复与最终 parity（`save-game`/`load-game` 事务写入/读取 `nsSGv1` 的 `objSG` 端口存档：战斗进行中/未结算战斗入口/未结算遭遇原子阻断且不生成部分存档；存档只保存非战斗世界快照，包含玩家与 AI 的库存/弹药/耐久/伤口/条件/阵营声望/装备、地面与营地尸体掉落、日期/回合/触发器/消息，不持久化 Battle/CombatPair；读档恢复精确快照且不重放攻击/掉落/扣弹药/写伤口/推进时间，重复读档幂等，跨页面刷新固定种子结果一致；GameOver DeleteSave 同步清理端口存档；最终更新 `COMBAT-STAGE-PARITY.md`、`COMBAT-PREFLIGHT-PARITY.md`、`CREATURE-AI-PARITY.md` 与 README）。**未支持容器/复杂掉落链、AI 装备条件效果/复杂护甲/叠加结算、非致死特殊 BattleMove 全量（含 ExitBattle 传送链）、多 AI 全角色响应交换与完整原版 FlxSave 字段兼容仍未实现**；未支持路径全部原子拒绝/回滚，不伪造装备、掉落或死亡结果。最终审计、差异与风险见 `COMBAT-STAGE-PARITY.md` 的“新阶段三十”。
- 审核修复（沿用）：服务器路径加固；`templateItems` 准确状态；`RandomSkills` 随机数调用顺序修正；`RemoveItem` 缺陷核查与标注；`DataHandler` 行提取排除 `pma/ns0:table` 结构定义行（第四阶段）。

## 运行与测试

```sh
cd tools/pixi-port
npm install          # pixi.js / esbuild / typescript / playwright-core
npm run build        # gen.mjs -> tsc --noEmit -> dist/game.js
npm start            # 只读静态服务，默认 http://127.0.0.1:8788/tools/pixi-port/game.html
npm test             # 传统完整门禁（原始命令不变）：当前 121 文件 / 464 项（以 test/ 实际发现为准）
npm run test:full:fast  # 等价分片快速门禁：6 workers，同样 121 文件 / 464 项，开启 PNG 缓存传输与测试专用加速
npm run test:full:shard # 可调 --workers=N 的等价完整分片门禁
npm run test:fast    # 快速烟囱门禁（5 项只读检查，不等价于完整测试）
npm run test:unit    # 纯 Node 单元测试：http-security + XML/公式/事务/装备映射/存档迁移，9 文件 / 36 项
npm run test:combat  # battle-stage + combat-* 战斗浏览器套件
npm run test:ai      # creature-ai 浏览器套件
npm run test:world   # stage2–stage9 + inventory-invariants + http-security
npm run test:ui      # stage1–stage9 真实 UI 流程
npm run test:infra   # 共享 fixture 自检 + V2 verify-v2（映射/缓存/选测/分片/隔离/故障注入）
npm run soak         # 阶段 85 长流程 soak（默认 30 分钟，可 --minutes=N --runs=N --seed=S --out=文件）
npm run render-check # 阶段 86 真实渲染与截图对照（菜单/世界/战斗输出 PNG + render-results.json）
npm run parity-report # 阶段 86 生成 PARITY-FINAL-REPORT.md（--results=acceptance-results.json --soak-dir=目录）
```

> **AI/自动化会话强制约定**：任何 `npm test` / `npm run test:*`（完整、快速、分片、分类或 infra）都必须在后台启动并把输出重定向到日志，然后在同一回合内每 10 秒用 `<60s` 的短命令检查日志中的 `EXIT=` 标记，禁止调用 `wait` 等待 operation（本设备线程进入 waiting 后平台不会自动派发操作完成唤醒，只有用户消息能唤醒）。完整步骤与实测结果见 [test-fast/README.md](test-fast/README.md) 的 “Mandatory run protocol for agent/AI sessions”。

### 测试架构与数量

- 原有 31 个测试文件 / 147 项测试全部保留，未删减、未降低断言、未跳过；阶段五新增 5 个纯 Node 测试文件 / 24 项（直接导入 esbuild 打包的真实 TypeScript 模块），阶段十九新增 1 个浏览器测试文件 / 4 项（AI 私有装备实例化事务、容器/充能归属、缺失配置阻断与故障回滚），阶段二十新增 1 个浏览器测试文件 / 4 项（固定随机流选招、士气/阵营声望变化、不可用动作剔除、零权重/全不可用阻断与故障回滚），阶段二十一新增 1 个浏览器测试文件 / 6 项（玩家先手、AI 先手、AI 先手未命中后第二行动、同 order 平手与 leader 未确认阻断、AI 选招未解决/未支持动作回滚、apply/validate 故障完整回滚与资源不重复提交），阶段二十二新增 1 个浏览器测试文件 / 3 项（90.22 Trip 成功/失败与 143/147 计时到期、90.36 Trip/497 负向声望与 137 Cover 同步及故障完整回滚、range 0 移除 137 与远程命中公式使用目标 actor.cover），阶段二十三新增 1 个浏览器测试文件 / 3 项（真实战斗面板点击选择/确认与预览不消费 RNG/不改状态、不可用动作确认与 apply/validate 故障保持面板/战场/快照一致、90.104 退出后空遭遇与无战场 EndDMTurn 仍推进 0.01h），阶段二十四新增 1 个浏览器测试文件 / 3 项（10 个固定种子三回合非致死脚本、双页同种子最终状态一致、逐步故障回滚与弹药不足/未知条件原子阻断），阶段二十五新增 1 个浏览器测试文件 / 3 项（完整 AS3 死亡步骤与 blocker 状态快照、致命条件/ground/camp/treasure 真实快照且 Math.random 零消耗、validate 故障完整回滚与旧审计结果保留），阶段二十六新增 1 个浏览器测试文件 / 5 项（单一 AI 死亡 nCorpseID 尸体掉落与地图/战场移除、ground 满溢出营地、ground+camp 全满原子回滚后释放空间成功、AI 容器内容物随容器掉落、死亡预检拒绝与 apply/validate 故障固定 RNG 回滚），阶段二十七新增 1 个浏览器测试文件 / 5 项（非致命边界拒绝且零 RNG/零状态变化、致命条件成功进入 GameOver 并删除 nsSGv1 存档/清理战斗与 AI/真实点击复制与返回菜单、血量归零经条件 176 进入 GameOver、apply/validate/save-delete 故障完整回滚世界与存档后固定 RNG 重试成功、无战场死亡与无 objSG 存档保留），阶段二十八新增 1 个浏览器测试文件 / 6 项（两个 AI 同格创建 3 战斗者/6 双向 CombatPair 与多 AI 只读行动顺序审计、同阵营 ExchangeFactionInfo 声望交换且不选盟友/leader 相同阻断、异阵营目标评分/固定随机流重复一致且不复制另一 AI 结果/目标并列与阵营关系不完整阻断、一个 AI 非致死退出另一 AI 仍在场及 apply/validate 故障回滚、两个 AI 依次死亡时首个死亡保持战场/末个死亡关闭战场/目标不唯一阻断与故障回滚、同阵营 AI 选招交换故障回滚 factionRep 与完整世界快照），阶段二十九新增 1 个浏览器测试文件 / 4 项（战斗双方列表/距离掩体地面/模式弹药/AI 选招/命中预览/伤口/条件/事务历史与真实点击刷新零 RNG/零状态变化、真实点击选择动作与确认仅调用 battle-response 事务 API、多 AI 目标列表与真实点击目标切换零 RNG/零状态变化及未支持交换回滚原因展示、真实点击退出战斗 90.104 与非致死交谈 90.7 入口与事务提交），阶段三十新增 1 个浏览器测试文件 / 4 项（战斗中存档阻断且不生成部分存档、退出后保存非战斗世界快照与 write-fail/apply-throw/validate-fail 恢复旧存档、战斗动作与 AI 死亡后保存/恢复精确状态且不重复扣弹药/写伤口/生成掉落/推进时间、同一固定种子同页与页面刷新后保存/恢复结果一致、缺失/损坏/版本/战斗存档与 GameOver 清理验证），审核修复 01–05 新增 6 个浏览器测试文件 / 17 项（自然接触 6、端到端 1、生产随机流 3、致命攻击 3、探索搜刮读档 3、元数据回滚 1），第二轮审核修复 R2-01–R2-05 新增 4 个浏览器测试文件 / 11 项（`combat-r2-default-moves` 2、`combat-r2-contact` 6、`combat-r2-death` 2、`save-restore-r2-validation` 1），完整测试总数为 **58 文件 / 249 项**。
- `npm test` 保持传统完整门禁，逐文件独立启动 server/browser，未设置 `PIXI_CACHE_PNG`，作为不可变对照基准。
- `npm run test:full:fast` 由 `test-infra/run-shards.mjs` 自动发现全部 `test/*.test.mjs`，按 `test-infra/weights.json` 历史耗时均衡分片到 6 个 worker；每个 worker 只启动 1 个独立端口的 HTTP server 和 1 个 `chromium.launchServer` 浏览器，每个测试文件仍在独立 `node --test` 子进程执行并通过 CDP 连接共享浏览器。`newPage` 还会安装测试专用加速开关（`__PIXI_TEST_FAST_LOAD__` 快速加载/跳过非菜单图片校验/同步状态读取，`__PIXI_TEST_NO_RENDER__` 只跑 ticker 逻辑不绘制 WebGL）；`stage1.test.mjs` 保留原始加载节奏，`stage1`–`stage4` 保留渲染以维持像素断言，`PIXI_TEST_LEGACY=1` 可关闭全部加速做对照。完整回归从约 214s（4 workers）降到约 105s（6 workers）。
- 状态隔离：每个测试仍通过 `newPage` 创建独立 `BrowserContext`/页面，保留 `pageerror` 收集；没有可靠游戏 reset API，因此不复用 page。`newPage` 按测试文件名和页面序号设置确定性 PRNG 种子，避免随机世界地面布局导致的既有偶发失败（不改断言/生产代码）。
- 资源缓存：`test:full:fast` 默认启用已有 PNG 内存缓存 + 单次打包传输优化（`--no-cache-png` 可关闭），`stage1` 继续排除打包 fetch 覆盖以保留逐请求错误注入语义；缓存与直连图片字节由 `npm run test:infra` 验证一致。
- 性能基准、worker/文件耗时与已知限制见 [test-infra/BASELINE.md](test-infra/BASELINE.md)；快速门禁说明见 [test-fast/README.md](test-fast/README.md)。

### 测试架构 V2（V2-01..V2-16）

V2 在**保留旧命令和上方 10 秒 `EXIT=` 轮询约定**的前提下增加分层测试入口；所有 `npm run test:v2:*` 同样必须后台启动、重定向日志并每 10 秒检查 `EXIT=`，禁止 `wait`。详细设计见 [test-infra/V2-ARCHITECTURE.md](test-infra/V2-ARCHITECTURE.md)，基准见 [V2-BENCHMARK-REPORT.md](V2-BENCHMARK-REPORT.md)，交付汇总见 [V2-FINAL-REPORT.md](V2-FINAL-REPORT.md)，剩余迁移清单见 [test-infra/V2-MIGRATION-BACKLOG.md](test-infra/V2-MIGRATION-BACKLOG.md)。

| 新命令 | 层级 / 行为 |
|---|---|
| `npm run test:v2:unit` | L1：纯 Node 单元测试（9 文件 / 36 项，构建缓存 + XML 内容指纹缓存） |
| `npm run test:v2:engine` | L2：无浏览器真实引擎/事务测试（`test/v2/engine-*.test.mjs`，14 项，不启动 Chromium/fixture） |
| `npm run test:v2:affected -- --files=src/input.ts` | L3：按改动选测；支持 `--base=<git-ref>`、`--files=a,b`、`--dry-run`、`--explain`，输出改动→原因→场景 ID→模式 |
| `npm run test:v2:daily` | L4：全部逻辑测试、未完成等价迁移的原浏览器测试与新增浏览器合同（`PIXI_TEST_LEGACY=0`，明确列出未运行的真实渲染专属场景） |
| `npm run test:v2:full` | L5：全部 121 个基线文件 + `test/v2` 新增回归（`PIXI_TEST_LEGACY=1` + `PIXI_V2_REQUIRE_REAL_RENDER=1`，校验实际渲染 flags） |
| `npm run test:v2:verify` | 映射/清单模拟、缓存冷热与失效、选测、隔离、动态分片故障注入、旧 `test:infra` 与真实渲染自检（当前 21/21） |
| `npm run test:v2:bench -- --modes=unit,engine --repeat=3 --workers=2` | 同条件基准，保留每次日志/退出码/失败记录并输出 JSON 与表格 |
| `npm run test:v2:r8` | 单独运行 R8-A..R8-E 产品缺陷复现；未修复时保留非零退出与逐项原因 |
| `npm run test:v2:render` | 强制真实渲染并校验菜单/世界/战斗关键元素布局与截图（输出 `test-results/v2/render/`） |
| `npm run test:v2:render:selftest` | 真实渲染报告校验器自检（正常、偏移参考失败、缺失截图/过期时间/过期指纹/缺 test ID/pageError 拒绝） |
| `npm run test:v2:metrics -- --metrics-dir=... --result=... --events=...` | 汇总状态读取/字节、evaluate、固定等待、最慢文件/测试、worker busy/idle 与累计文件时间 |
| `npm run soak:strict` / `npm run soak:recovery` | 严格自然流程压力与恢复模式 soak（默认长跑单列，支持 `--cycles/--seconds/--fault`） |

**最小示例与单测复现**

```sh
# 纯 Node 引擎测试（无浏览器）
node --test test/v2/engine-save-inventory.test.mjs
# 单个浏览器用例（按名称过滤；真实渲染时显式开启 legacy=1）
PIXI_TEST_LEGACY=1 node --test --test-name-pattern="V2-03 death frame" test/v2/browser-query.test.mjs
# 选测依据（不运行测试）
npm run test:v2:affected -- --files=src/input.ts --explain
# 只跑选中的 L3 测试（内部不会重复跑同一批）
npm run test:v2:affected -- --files=src/input.ts
```

PowerShell 中设置环境变量可用 `$env:PIXI_TEST_LEGACY='1'; node --test ...; Remove-Item Env:PIXI_TEST_LEGACY`。新增 `test/v2/*.test.mjs` 时必须在 `test-infra/v2/equivalence-map.json` 的 `additions`（或替换基线的 `mappings`）登记文件、名称与 ID，然后运行 `node test-infra/v2/verify-manifest.mjs`；若需要进入旧分类命令，再登记 `test-infra/categories.json`、`test-infra/weights.json` 与 `test-infra/run-shards.mjs` 的期望数。**不要删除或弱化原断言**；完全等价迁移的原文件从 L4 排除、保留在 L5，并在 `migratedOriginals`/等价清单中注明 Node 目标。

**渲染切换与缓存清理**

- `PIXI_TEST_LEGACY=0`：测试快速加载/关闭 WebGL 绘制（L4 默认）；`PIXI_TEST_LEGACY=1`：真实渲染（L5 与 `test:v2:render`）。`render-v2.mjs` 自身强制 `PIXI_TEST_LEGACY=1` 与 `PIXI_V2_REQUIRE_REAL_RENDER=1`，并在页面内核对实际 flags，缺失/失败直接非零。
- 旧 `test:full:fast` 的 PNG 内存缓存仅单次运行有效，`--no-cache-png` 可关闭；V2 真实渲染层默认关闭 PNG 缓存。清理 L1 构建缓存可删除 `test-fast/unit/.build`（下次自动按内容指纹重建，无需缓存“上次通过”）；清理 V2 渲染产物/报告可删除 `test-results/v2/render`。XML 内容指纹缓存仅驻留进程内，修改 XML 会自动失效。
- **回退**：旧命令、旧 `test-infra/run-shards.mjs`、旧 `test:fast` 与 `test:infra` 全部保留，可直接运行旧流程；若需整体回退 V2，用 `git revert <V2 提交>`（不要重置工作区），回退后运行 `npm test`/`npm run test:full:fast`（必要时分别设置 `PIXI_TEST_LEGACY=0/1`）和 `npm run test:infra`。V2 对生产代码只做了可独立验证的最小边界拆分（`text`/`text-layout`/`gui-values`/`ui-kit`/`world-core`/`world-screen`/`main` 的测试边界与只读查询），不改变战斗平衡、事件、商店、随机顺序、存档规则或玩家流程。

- `PORT` 改端口，`NO_OPEN=1` 不自动打开浏览器；测试需要本机 Chrome/Chromium，可用 `CHROME_PATH` 指定。
- 浏览器控制台会有一条 `neogame.xml` 404：这是原版“整体 XML 不存在 → 回退 24 张分散 XML”路径（`DataHandler.as:440-452`）。
- 测试用真实鼠标/键盘事件驱动画布，并读取 `window.__neoPort.getState()`；不使用采集帧作为运行时实现。

## 目录与源码对应

| 文件 | 对应源码 / 作用 |
|---|---|
| `scripts/gen.mjs` | 从 `src/GUIValues.as` 提取 `m_vDicts[0..4]`，从 `src/DataHandler.as` 提取版本/版权/制作组/URL 常量，并扫描 `img/*.png` 头生成 `generated/image-sizes.json`（供物品/容器尺寸使用）；`generated/wound-slots.json` 为从 `GUIInventory.as:614-630` 提取的 17 个伤口槽数据 |
| `src/preloader.ts` | `Preloader.as` 加载页 |
| `src/data-handler.ts` | `DataHandler.as`/`DataLoader.as`/`DataSet.as`/`ResourceLoader.as` 加载队列、日志、进度、回退、图片批次、XML `tableRows`（只取 `<database>` 下直接 `<table>` 行，对应 E4X `xmlData.database.table`）；`templateItems` 访问/实现分离 |
| `src/menu.ts` | `MenuState.as`/`GUIEscMenu.as`/`GUILetterbox.as` 主菜单；Play 真实进入新游戏 |
| `src/img-button.ts` | `ImgButton.as` 四态与 OnUp |
| `src/text.ts` | `FlxText` 位图化近似 |
| `src/game-data.ts` | 从 `tableRows` 解析 gamevars / itemtypes / conditions / creatures / hextypes / maps / treasuretable / encounters / encountertriggers；`parseResponses`、`parseTreasureGroups`、`parseMinimapHexes`、`parseSpriteList`、`generateTreasure`、`validateResponseItems`、`preconditionsOk`、初始条件 |
| `src/inventory.ts` | 独立 `ItemInstance`/`InventorySystem`、16 槽与地面容器容量、移动/交换回滚/自动放置；**第六阶段新增** `consumeBlocker`/`consumeInstance`/`removeByDefIdDetailed` 原子拒绝语义、`placeManyAuto`（含原版同位置堆叠组与 `CAN_FIT_SUB` 递归尝试）、`siteContainer`（搜寻点临时容器）、`checkInvariants` |
| `src/loot.ts` | `TreasureGroup.GenerateTreasure`（参数 `param1/2/3`、`GetTreasure` 越界回退表 3、堆叠批次、内容物子放置、`bNested` 打包、7.0 头条/9.0 配方提示替换/12.x 营地随机化对应的随机消耗）与 `IsCharged`/`Discharge`/`UseDegrade`/`EquipDegrade`/`ReplaceDegradedItem` |
| `src/scavenge.ts` | `FlxHexTile.UpdateScavengeItems` 站点池刷新纯函数、`hexDmcCoefficient`、`PlayerResponse.Validate`（物品 + `Ingredient` 属性规则 + `IsCharged`）、普通 `HandleResponse` 规则解析、`HandleScavengeResponse` 预览与结果纯函数 |
| `src/scavenge-session.ts` | 搜寻会话状态机：`PlayerScavenge`（首次 42+69 教程图文）、`ConfirmResponse`（90.10 判断 `param2`、普通/搜寻响应、`EndPlayerTurn(0,false)`、`m_objScavLoc`）与 `ApplyEncounter`/`UpdateEncounterItems` 世界子集 |
| `src/scavenge-panel.ts` | 原版坐标搜寻面板（`GUIBG`、`grpAvailEncounterSlot`/`grpEncounterSlot` 网格、`txtEncounter`/`txtEncResponse`、确认/物品按钮、三条 `GUITintBar` 风格「收获:/安全:/潜行:」条），按需原图纹理绘制 |
| `src/probes.ts` | 原版 JSON 样本对照用纯函数探针（独立临时 `InventorySystem`，不污染真实世界状态） |
| `src/new-game.ts` | `DM.Initialize` + `GUIInventory.UpdateSkillItems`/`PANEL_SKILLS`：选择、点数、Ghosted 互斥、Tooltip、随机、确认校验 |
| `src/game-state.ts` | 通用遭遇引擎：初始遭遇触发器、`ApplyEncounter` 效果（含传送轨迹 `teleportTrail`、`aMinimapHexes` 揭露/标签）、`HandleResponse`、`UpdateEncounterItems` 候选/克隆、按地块保存地面物品 `groundByHex`、离开设施判定、持久状态与 `WorldSession` 宿主接口、状态摘要 |
| `src/encounter.ts` | 通用遭遇面板（任意事件动态渲染/选择/确认）；原 `OutsideScreen` 占位页已在第四阶段替换为真实世界地图 |
| `src/game-over.ts` | `GameOverState.as` 死亡结算画面：`x2_GameOver.png`、stats/log/conditions 文本、PlayAgain 返回主菜单与 CopyClipboard 统计/日志/条件文本；角色最终造型 `GetCreatureImage` 仍标记 unresolved |
| `src/world-core.ts` | 世界地图纯规则：`maps.xml` 解析与 `RandomizeTerrain`、`loadHexMap` 坐标/尺寸、`GetHexDistance`、`GetHexRing`、`GetVisibleHexes`、`GetHexUnderPoint`、`GetTimeOfDay`、`WeatherNode` 温度/降水/云量公式、条件字段修饰白名单；参考样本验证辅助 |
| `src/world-session.ts` | 世界地图运行状态与战斗事务宿主：起点/传送轨迹与 `RevealHex`、视野/迷雾、移动/AP/奔跑/隐匿/侦查、`EndPlayerTurn(1)`+`EndDMTurn`、日期/天气/时间带换图、生存债务/体温/状态阈值、触发器与未实现遭遇阻塞；新增完整战斗快照、`battle-create`/`battle-attack`/`battle-ai-attack`/`battle-turn`/`battle-movement`/`battle-exit`/只读审计/压力所需条件与声望/玩家/AI 同步及 `battleDebug` 数据 |
| `src/combat-preflight.ts` / `COMBAT-PREFLIGHT-PARITY.md` | 真正装备的 XML 模式/充能只读判定、`validatePlayerAttackMode`、战斗格内部距离与侦测/AP 预检、独立伤害公式；后续战斗阶段在严格子集内结算，预检仍用于只读审计与未支持路径拒绝，详见 parity 文档 |
| `src/battle-runtime.ts` / `src/combat-check.ts` / `src/combat-attack.ts` / `src/combat-transaction.ts` / `COMBAT-STAGE-PARITY.md` | XML `BattleMove` 条件与分组、真实同格 `Battle`/双向 `CombatPair`、命中/撤退/条件判定纯函数与配对机制分类（Attack/Discharge/ScatterMissile/ChangeFactionRep/ChangeRange）、事务边界与完整快照/RNG 回滚；阶段一至十八的严格结算子集、只读审计、阻断边界与最终风险见 parity 文档 |
| `src/ai-wounds.ts` / `src/creature-equipment.ts` | AI 版本化伤口适配（复用 `WoundSystem` 语义但不触碰玩家伤口）；AI 宝物/攻击模式/充能/耐久与 `EquipBestWeapon` 只读映射预览（不创建物品/不搬移装备） |
| `src/ai-equipment.ts` | 阶段十九 AI 私有装备最小事务：按 `AICreature.Initialize`/`TakeItem`/`EquipBestWeapon` 顺序为模板 1/2 生成真实 `ItemInstance`、容器关系、装备槽/伤口槽、充能物品与耐久，私有 UID 命名空间与静默宿主隔离玩家库存，校验缺失配置/循环/转移弹体/未放置/孤立物品并输出可快照回滚的纯 JSON 装备状态 |
| `src/ai-battle.ts` | 阶段二十 AI `GetBattleMove2` 严格子集：单一 AI/单一玩家、已知近战装备与模式、士气/隐藏士气/阵营关系/目标评分、`fChance`/`fPriority`/`fOrder`/range/视野、`GetBattleMovesAvail` 抽签与优先级加权随机、零权重/相同优先级/未支持分支原子阻断及完整抽签记录 |
| `src/world-screen.ts` | 世界地图 Pixi 界面：原版 `HexSheet*/HexBlank*/HexHilight*` 地图渲染、人物与病服外观、原版左/右/底部 HUD、7 条 `GUITintBar`、消息窗（字体/展开收起/遮罩）、攻击面板、天气图标、悬停提示 `txtHexInfo`、指针与键盘（SPACE/F1/Q/I/C/E/R/X/O/L/Esc）交互、按钮状态与布局快照；接入 `InventoryPanel`/`CraftingPanel`/`Camp` 面板与只读战斗调试面板（事务/攻击/移动/退出/审计/条件摘要） |
| `src/inventory.ts` | 独立 `ItemInstance` 模型：uid/def/耐久/内容物/父容器/偏移/槽位深度；按地块地面容器 `93.4`、装备槽允许深度与携带标记、`AcceptsItem` 格式/容量/同 ID/嵌套、`TestItemInCapBox`/`FindSpaceInCapBox`（20px 网格）、`TestItemInSocket`、穿卸/交换/自动装备/右键放下/整理/销毁；重量与负重动态计算；容量失败/未放置保留实例并报告 |
| `src/medical.ts` | `CreatureConditionEngine`（`PlayerCondition.ApplyConditionEffects`/`RemoveConditionEffects`/`Update` 的 `m_nStacked` 层数、`bPermanent` 一次性效果、`bResetTimer`/`m_objDate` 计时、`bRemoveAll`/`bStackable`、`vIDNext`/`vChanceNext` 转换游标规则、`aThresholds` 及 `aEffects`）与 `ItemUseSystem`（`ListUsableItems`、`UseItemNew` 预检 + 快照原子回滚、`UseDegrade`/`Discharge`/`ReplaceDegradedItem`、伤口槽装备/卸下/损坏替换与穿戴磨损）；`isCreatureConditionFullySupported` 预检支持集合 |
| `src/wounds.ts` | `GUIInventoryWound`/`Creature.CauseWound` 模型：17 个伤口槽定义（由 `GUIInventory.as` 生成的 `generated/wound-slots.json`）、`GetWoundLocation`、`Damage`、逐回合 `EndTurn`、阈值条件 `ApplyConditionThresholds`、流血/感染/疼痛/失血/免疫/耐痛、图像与描述索引、快照；第七阶段补充伤口自身条件包 `aCurrentStates`（`Bandaged`/`Splinted`/`Infected`/`Disinfected`/`m_fPain`/`ApplyCutDamage`/`ApplyBluntDamage`）、单部位 `Damage`/`EndTurn`、`CleanAndDress` 与衣物 `ArmorWound` 减伤/`overlap` 装备磨损 |
| `src/inventory-panel.ts` | `GUIInventory` `PANEL_ITEMS`/`PANEL_HEALTH` 界面：GUIBG 缩放背景、GUIGrid 地面/装备容器网格、按需加载的 x2 收纳/装备/伤口原图、身体槽位透明像素边界命中、拖放/双击/右键/整理按钮、物品与伤口 Tooltip、条件列表、医疗天赋健康条/警告、原版坐标快照；第七阶段健康面板注册全部 17 个互不重叠部位槽位目标、点选部位、显示选中伤口详情与可用医疗操作按钮、拖放药品到部位按 `vUseSlots`/`vEquipSlots` 分流使用或装备、右键原版上下文菜单按钮与输入消费防穿透 |
| `src/assets.ts` | 菜单/技能/遭遇/世界地图/HUD/消息窗/天气原图缓存；按需加载 `/img/*.png` 原图纹理与 alpha 边界缓存（物品/伤口/身体部件） |
| `src/ui-kit.ts` | GUIValues 访问、网格裁切、Tooltip |
| `src/main.ts` | 状态机 `loading → menu → newgame → encounter → world → menu/newgame`；测试接口 `window.__neoPort`（含 `clickWorldButton`、调试条件、`worldCore` 参考数据验证） |
| `server.mjs` / `start.mjs` | 路径规范化/白名单/realpath 校验的只读静态服务 |
| `test/http-security.test.mjs` | 3 项服务器安全测试 |
| `test/unit-*.test.mjs` | 5 个纯 Node 测试文件（24 项）：XML/GameData 解析、BattleMove/命中/撤退/CheckAttack/CheckTrip、事务状态机/RNG 回滚、AI 装备映射/EquipBestWeapon 只读预览 |
| `test-infra/` | 完整分片运行器、worker 共享 server/browser fixture、分类/权重配置、纯 Node 测试构建脚本、fixture 自检与基准文档 |
| `test/stage1.test.mjs` | 7 项加载/主菜单测试 |
| `test/stage2.test.mjs` | 7 项技能选择/遭遇 2 入口/随机测试 |
| `test/stage3.test.mjs` | 4 项冷冻机构事件链/分支/副作用/进入世界地图测试 |
| `test/stage4.test.mjs` | 7 项世界地图测试（真实地图/布局参考、原版 clock/terrainSample/sight 对照、相邻与非法移动、回合/AP/时间与未实现遭遇阻塞、侦查/奔跑/隐匿、状态传递与重置、低光条件 109） |
| `test/stage5.test.mjs` | 5 项物品/伤口测试（开场伤口对照 `actions.json` 逐回合变化、条件 75 擦伤、独立实例与拖放/穿卸/右键上下文菜单/双击/非法槽位、容器容量/叠穿/负重/交换、地面容量与未放置实例保留） |
| `test/stage7.test.mjs` | 8 项医疗/条件/健康面板交互测试（见第七阶段第 5 节） |
| `test/combat-ai-equipment.test.mjs` | 4 项阶段十九 AI 装备实例化事务测试：模板 2 固定随机序列生成真实 AI 私有 `ItemInstance`/容器/装备槽/充能/耐久与 `EquipBestWeapon` 顺序、医疗工具与弹药归属、缺失配置/转移弹体阻断、故障完整回滚、玩家库存隔离、条件 151 与 `pairRange=0` 行为 |
| `test/combat-ai-selection.test.mjs` | 4 项阶段二十 AI 选招测试：固定随机流重复选招一致与逐抽签记录、不可用/`fChance` 失败动作剔除、士气与 factionRep 改变动作、零权重/相同优先级/全部不可用阻断、apply/validate 故障完整回滚、未实例化装备/同阵营/条件 367/远程模式/条件 151 重算零抽签拒绝 |
| `test/combat-exchange-order.test.mjs` | 6 项阶段二十一行动交换测试：玩家先手移动后 AI 攻击、AI 先手攻击后玩家退出并关闭战场、AI 先手未命中仍应用失败条件并继续第二行动、同 order 平手与 leader 未确认原子阻断、AI 选招未解决/未支持动作回滚、apply/validate 故障完整回滚与随机流/时间/资源不重复提交 |
| `test/combat-special-conditions.test.mjs` | 3 项阶段二十二特殊条件测试：90.22 Trip 成功应用 KnockDown 143/147、失败不击倒与两次 0.01h `EndDMTurn` 后 143/147 计时到期；90.36 Trip 失败 + 497 负向 `ChangeFactionRep`、137 Cover 同步及 apply/validate 故障完整回滚；range 0 移除 137 后 cover 归零、远程 90.41 命中公式使用目标 `actor.cover`；142 ExitBattle 继续明确阻断 |
| `test/combat-response.test.mjs` | 3 项阶段二十三战斗响应测试：真实战斗面板点击选择/确认并原子提交交换 + Encounter 236 + `EndDMTurn(0.01,true,true)`，预览不消费 RNG/不改世界状态；不可用动作确认拒绝与 apply/validate 故障保持面板/战场/快照一致；90.104 退出关闭战场后的空遭遇与无战场 `EndDMTurn` 0.01h 推进 |
| `test/combat-round-loop.test.mjs` | 3 项阶段二十四多回合测试：10 个固定种子完成三回合非致死闭环（AI 90.28/90.33、玩家 90.41/90.88、命中/未命中、AI 伤口与 145 条件、弹药与步枪耐久、疲劳、0.01h `EndDMTurn`、回合日志）；双页同种子最终状态一致；逐步 apply/validate 故障回滚、弹药不足与未知条件 9999 原子阻断 |
| `test/combat-death-audit-detail.test.mjs` | 3 项阶段二十五死亡只读审计升级测试：玩家 9 步/AI 9 步/尸体掉落 8 步/Battle 关闭 6 步 AS3 步骤与状态快照、6 项 blocker 真实状态快照、致命条件与 ground/camp/treasure 快照且 Math.random 零消耗、validate 故障完整回滚并保留旧审计结果 |
| `test/combat-ai-death.test.mjs` | 5 项阶段二十六 AI 死亡最小闭环测试：模板 1 nCorpseID 396 尸体 16.1 落地与 AI 移除/玩家状态保持；ground 满溢出营地容量记录；ground+camp 全满原子回滚并释放空间后成功；模板 2 AI 容器内容物随容器掉落；死亡预检拒绝与 apply/validate 故障固定 RNG 完整回滚 |
| `test/combat-player-death.test.mjs` | 5 项阶段二十七玩家死亡/GameOver 测试：非致命边界拒绝且零 RNG/状态不变；致命条件成功提交 GameOver/LogPlayerStats/DeleteSave/战斗与 AI 清理及真实点击复制与返回菜单；血量归零经条件 176 进入 GameOver；apply/validate/save-delete 故障完整回滚世界与存档后固定 RNG 重试成功；无战场死亡与无 objSG 存档保留 |
| `test/combat-multi-ai.test.mjs` | 6 项阶段二十八多 AI 战斗测试：两个 AI 同格创建 3 战斗者/6 双向 CombatPair 与多 AI 行动顺序审计；同阵营 ExchangeFactionInfo 声望交换、不选盟友与 leader 相同阻断；异阵营目标评分、固定随机流重复一致、不复制另一 AI 结果、目标并列与阵营关系不完整阻断；一个 AI 非致死退出另一 AI 仍在场及故障回滚；两个 AI 依次死亡、目标不唯一阻断、掉落与战场保持/关闭；同阵营选招交换故障回滚完整世界快照 |
| `test/combat-ui.test.mjs` | 4 项阶段二十九完整战斗 UI 测试：双方列表/距离掩体地面/模式弹药/AI 选招/只读命中预览/最近伤口与条件/事务历史与真实点击刷新零 RNG、零状态变化；真实点击选择动作与确认只调用 battle-response 事务 API；多 AI 双方列表与真实点击目标切换零 RNG、零状态变化及拒绝回滚原因展示；真实点击退出战斗 90.104 与非致死交谈 90.7 入口与提交 |
| `test/combat-save.test.mjs` | 4 项阶段三十存档/恢复测试：战斗中存档原子阻断且不生成部分存档、退出后保存非战斗快照并保留 AI/库存/伤口/声望/装备及故障恢复旧存档；战斗动作与 AI 死亡后保存/恢复精确状态且不重复扣弹药/写伤口/生成掉落/推进时间与重复读档幂等；同一固定种子同页与页面刷新后保存/恢复结果一致；缺失/损坏/版本/活动战斗存档原子拒绝及 GameOver DeleteSave 清理端口存档 |
| `test/combat-natural-contact.test.mjs` | 6 项审核修复 01 自然接触测试：真实点击邻格生物移动并创建 Battle、玩家 leader 生命周期、专属遭遇原子阻断、AI 装备失败恢复未解析标志、不可通行格拒绝、AI 主动移动到玩家格经 `endTurn` 触发接触 |
| `test/combat-end-to-end.test.mjs` | 1 项正常开局端到端测试：邻格条件夹具（不写装备/leader/距离/结果/抽签）→真实点击接触→真实面板选招确认生产随机流→非致死回合→90.104 退出→关闭面板→地图移动 |
| `test/combat-production-rng.test.mjs` | 3 项审核修复 02 生产随机流测试：真实点击无注入确认、打开/切换/预览零 RNG、0.01h 与抽签一致；显式短序列严格耗尽并回滚；固定种子第二动作/EndDMTurn 失败重试与直接成功一致（含下一抽签与源调用次数） |
| `test/combat-lethal-attacks.test.mjs` | 3 项审核修复 03 致命攻击测试：从存活 AI 实际玩家攻击触发 AI 死亡掉落与故障回滚、读档不重复掉落/扣弹药；从存活玩家实际 AI 攻击触发 GameOver、故障回滚与存档字节恢复；Response 致死关闭战斗不追加 236/不重复掉落 |
| `test/save-restore-exploration.test.mjs` | 3 项审核修复 04 探索/搜刮读档测试：同页移动后读档恢复逐格探索/可见/搜刮/库存；刷新到不同随机地图后读档恢复原地图地形与探索且重复读档幂等；搜刮前后存读档校验 bScavenged/lastUpdateHour/siteUids/库存/奖励且不重复生成 |
| `test/save-restore-metadata.test.mjs` | 1 项审核修复 05 读档元数据回滚测试：两个元数据不同角色互读恢复 skills/traits/recipes/startHex/stats/conditions；损坏坐标/非法配方拒绝；apply-throw/validate-fail 保持所有字段、派生属性与原始存档字节，失败后继续游戏与再读有效存档正常 |

## 阶段十九至三十审核修复（问题 01–05）

- **01 自然接触**：真实点击相邻可通行格生物先完成移动/AP/疲劳/气味/状态与 `encounterCheck`；先核对专属遭遇（玩家条件），再懒实例化 AI 装备一次，失败原子恢复未解析标志，最后创建 Battle。AI 主动走到玩家格由 `endTurn` 检测并触发。玩家 leader 在 `WorldSession` 生命周期生成并随快照/存档持久化；移动对移动同 order 平手按战斗者顺序确定性执行并记录 `orderTie`，攻击/混合平手仍阻断；AI `90.40 爬起来` 已支持。自然对局可完成非致死回合、`90.104` 退出、关闭面板与地图移动。
- **02 生产随机流**：`WorldSession.combatRng` 持久可回放；UI 未注入序列时使用真实生产流，显式测试序列严格耗尽抛错并回滚。打开/切换/预览零 RNG；失败重试复用已抽 tape，`pointerConditions` 纳入快照保证重试状态一致。
- **03 致命伤害自动死亡**：攻击/交换/响应/EndDMTurn 实际伤害导致致命条件或血归零时自动接入既有 AI/玩家死亡结算与 GameOver/存档删除；跳过剩余动作/236/多余回合，掉落/删档各一次；`drop-fail`/`save-delete-fail`/校验失败完整回滚含存档字节与 `unsupported`。
- **04/05 存读档**：存档 v1 扩展必填 `map`、`exploredTiles`、`tileScavenge` 与角色元数据；旧 v1 缺字段明确拒绝。读档校验地图身份/地形/坐标/探索/搜刮引用/配方并恢复原地图地形与逐格探索/搜刮；失败完整回滚 `skills/traits/knownRecipeIds/startHex`、世界、消息、`unsupported` 与原始存档字节。只读 `debugMapAudit`/`debugCharacterMetadata` 供独立核对，`debugTeleportPlayerForTest` 仅测试夹具。
- **验证**：`npm test` 238/238 通过（268.1s）；`npm run test:full:fast` 238/238 通过（54 文件，200.6s）；`npm run test:fast` 5/5 通过（11.2s）；`npm run test:infra` 全部通过；`PIXI_TEST_LEGACY=1` 真实渲染 11 个文件 38/38 通过（146.5s）。新增 6 个测试文件 / 17 项（`combat-natural-contact` 6、`combat-end-to-end` 1、`combat-production-rng` 3、`combat-lethal-attacks` 3、`save-restore-exploration` 3、`save-restore-metadata` 1）。

## 本轮审核修复

### 1. `server.mjs` 路径校验（前轮已完成，保持）
- `parseRequestPath()` 在 `try/catch` 中解码，畸形百分号编码返回 400；拒绝 raw/decoded `\`、NUL/控制字符、残留 `%`（双重编码）、`.`/`..` 段、`//`、非规范路径。
- 白名单限制在 `/tools/pixi-port/...` 子树、单层 `/img|data|assets/{fonts,images,sounds}` 文件、`/getmods.php|getimages.php`；`resolve` + `realpath` 验证真实目标仍在许可目录/许可文件（Windows 大小写不敏感），`stat().isFile()`。
- 非 GET/HEAD → 405，HEAD 无 body，`/favicon.ico` 204，`/` 重定向。
- `test/http-security.test.mjs` 用原始 socket 发送 request-target 覆盖穿越/编码/反斜杠/畸形编码/双层编码/前缀绕过等。
- 未测：Windows 当前环境无法创建符号链接，realpath 符号链接逃逸分支仅实现与代码审查。

### 2. `templateItems` 状态
- 删除 `templatesUpdated`，改为 `templateItems = { stepVisited, rulesImplemented: false, note }`；`updateTemplateItems()` 只置 `stepVisited=true`，`loadLog` 记 `step visited; rule rewrite not implemented`；测试断言。

### 3. `RandomSkills` 差异核查与修复
- 原版 `GUIInventory.as:3654-3677`：
  - 缺陷循环：`if(DM.Rand(RAND_FLAT) <= 0.5 && _loc5_.Ghosted == false)` —— **先掷随机数，再判断 Ghosted**；
  - 技能循环：`if(used + Weight <= limit) { if(DM.Rand(RAND_FLAT) <= 0.5 && Ghosted == false) ... }` —— **先判预算、再掷随机数、再判 Ghosted**。
- 旧实现提前短路 `!ghosted`（技能还提前于预算），会少消耗随机数并改变后续序列。已改为与源码一致顺序，`DM.Rand(RAND_FLAT)` 即 `Math.random()`，阈值仍为 `<= 0.5`。
- 新增 `test/stage2.test.mjs` 两项：
  - 固定 15 个随机值序列（含给 ghosted 91.4 的 0.9），断言随机调用恰好 15 次、选中结果 `[96.0,96.2]` 及技能 `[91.0,91.1,91.2,91.3,91.5,91.6,91.7,91.14]`（19 用/limit 20）、`0.5` 边界选中；
  - 6 组种子重复随机，断言 16 技能/6 缺陷守恒、预算 `used<=limit`、互斥/Ghosted 对称、格子不重叠，并断言 `snapshot.newGame.unverified.randomTraitRemove` 记录在案。
- **清理已选缺陷的 `grpSkillSlot.RemoveItem` 缺陷核查**（`GUIInventory.as:3640-3648`, `GUIInventorySlot.as:293-337`）：
  - `grpSkillSlot.RemoveItem(trait,true)` 内先取 `_loc3_ = this.SocketedItem()`；但 `trait.m_objParentContainer`（93.10 容器）`bSocketed == true` 时，`_loc3_` 被替换为 trait 的父容器 93.10，随后 `vItems.indexOf`/`RemoveItem` 都作用于 93.10，**物品状态仍从正确容器移除并返回**。
  - 唯一偏差是第 334 行 `this.RemoveFromItemPanel(param1)` 调在 `grpSkillSlot` 上，而 trait 的旧显示对象属于 `grpTraitSlot.grpItemPanel`；`FlxGroup.remove` 找不到成员返回 null（`FlxGroup.as:194-211`），因此 Flash 中可能留下旧显示对象/重复显示，直到面板重建。
  - 证据不足以在无 Flash 实机环境下确认该视觉残影；本移植按正确面板移动实现（状态与源码等价），并在 `new-game.snapshot().unverified.randomTraitRemove` 和本清单中标注**尚待实机验证**。

## 第一阶段摘要（沿用已通过测试）
- 固定 1360×768、`GUITYPE_1360X768`；加载顺序/日志/进度公式/24 表回退/错误卡住/缺失贴图继续；主菜单可见元素与 `menu2.json` 对照；视差、Sparkle、设置/帮助/制作组、音量/静音/FPS/自动保存/偏好、SaveTest 失败与重试。
- 24 张表仍仅结构提取（`tableRows` 原始行）；`ParseXxx` 规则对象与 `UpdateTemplateItems` 改写未移植。

## 第二阶段摘要与基础条件修正
- 16 技能（treasure 587）、6 缺陷（treasure 588）、`nSkillPoints=15`、GUIValues 布局、点击移动、点数红绿、冲突对 Ghosted、Tooltip、确认校验（点数不足/首次未花完再确认）、SPACE 快捷键。
- **本轮修正**：玩家条件现在按 `Creatures` 行 23 的 `vBaseConditions` 初始化（151、210×2、223、224、225、**412 玩家**、420、819-822），并应用已选技能/缺陷 `aPossessConditions` 中槽 214/213 条目；因此事件 11 的前提 `412` 现在满足，`91.14 → 11` 正确出现（此前阶段把 412 当缺失，现已修正并更新测试）。另外 88.0 项链在槽 23 的 `aEquipConditions=23=136` 会赋予条件 136 戴护身符，这会抑制事件 5 的触发器前提 `-136,-17`。

## 第三阶段：通用遭遇引擎与冷冻机构事件链

### 依据的 AS3/XML 规则
- **开始遭遇**：`PlayState.StartGame` 调 `DataHandler.ReInitialize`（`DataSet.ReInitialize` 把 `m_aEncounterTriggers` 重新加入）→ `DM.EncounterCheck`（`EncounterTrigger.Triggered`：hex/date/loc 标志、`Math.random() < fChance`、目标 `PreconditionsOK`）→ `DM.NextEncounter` 从队列尾弹出。引擎按 `data/encountertriggers.xml` 评估：位置/日期/概率/前提；事件2由触发器 2（区域 20,164 半径 0，概率1）触发；触发器 8（魔迦怨灵，全标志 0）因事件5前提 `-136,-17` 中 136 已由项链装备条件赋予而不触发；触发器 3 的小时范围 22-23 与 06:00 不匹配；触发器 7（返回冷冻室，事件249）因前提 `212,-212,-568` 矛盾不触发。
- **`ApplyEncounter`**：按事件顺序应用 `ptTeleport` → `fPrice` → `aConditions`（`>1` 添加绝对值；`<-1` 移除；0/1/-1/0 是空操作）→ `UpdateEncounterItems`：
  - 移除 `nRemoveTreasureID` 生成物（本链全为空白 3）与 `bRemoveUsed` 的已选物品；
  - 构建候选池：`nItemsID` 宝物 + 玩家物品/地面物品/已选技能物品；
  - 遍历 `aResponses`：跳过含材料(ingredient)规则（记录 `unsupported`）；输出事件需通过 `aPreConditions` 与价格；用 `PlayerResponse.Validate` 的物品匹配把命中物品克隆到可选框，`strDesc` 设为输出事件名，按候选物品实例去重；
  - 生成 `aTreasureID` 奖励加入地面（初始事件 2 在 `gameState==2` 时期跳过，奖励为空）。
- **响应解析 `Encounter.HandleResponse`**：对已选回应物品校验所有规则，取最高 `complexity`；同复杂度按声明顺序用累计概率与 `Math.random()` 抽取；无命中时回退空遭遇 1。`responsePreview` 与确认共用该规则（预览随界面更新缓存，不在每帧重复掷骰）。
- **确认后推进**：`ConfirmResponse` → `DM.AppendEncounter(next)`（id 1 被忽略）→ `EndPlayerTurn(0,false)` → `DM.NextEncounter` → 非空事件立即 `ApplyEncounter` 更新面板。目标为 1（空遭遇）时离开设施，原版随后进入 `GAMESTATE_DMRUNNING → GAMEREADY` 世界地图；第四阶段起转到真实世界地图（`WorldMapScreen`），原 `OutsideScreen` 占位页已移除。
- **状态与物品**：`Creature 23` 基础条件、技能/缺陷槽 213/214 的 `aPossessConditions`、装备槽的 `aEquipConditions`（88.0→136）、事件 `aConditions` 增减；自动任务物品 `78.4` 病服、`88.0` 项链、`89.0` 手链；事件奖励宝物 `396`（16.1 狗人尸体）、`401`（1.0 监控录像 + 16.1 尸体）进入地面清单；日期/坐标来自 `gamevars`，`ptTeleport` 更新坐标（事件12/21→20,163；事件19 数据无传送，保持20,164）。

### 已覆盖的冷冻机构路径

```
窗口直接逃走（无技能/任意技能）：2 --90.1--> 12 --→ 2117 --→ 2115 --→ 1 (离开)
医疗 91.1：2 --91.1--> 7 --90.3--> 20 --→ 16 --90.1--> 19 --→ 2116 --→ 2115 --→ 1
医疗 91.1：7 --90.4--> 1320 --→ 16 ...；7 无选择 → 7 自循环
医疗+跟踪 91.1+91.5：... 16 --91.5(条件486)--> 15 --→ 16；16 --90.5--> 24(条件432) --→ 16
隐藏+跟踪 91.2+91.5（无486）：2--91.2-->8--→16--91.5(-486)-->66(条件368)--→16--90.1-->19...
隐藏 91.2：2→8→16→19→2116→2115→1
电工 91.14：2 --91.14(前提412)--> 11 --→ 16 --90.1--> 19 ...
植物 91.12：2→4(条件486)→16→19...
黑客 91.0：2→3→16→19...
机械 91.15：2→14→16→19...
运动 91.6：2 --91.6--> 21(条件212, 传送20,163) --→ 68 --→ 2115 --→ 1
强壮+近战 91.8+91.3：2 --组合规则--> 22(条件486) --→ 17(奖励1.0,16.1) --→ 16 --90.1--> 19...
近战 91.3：2→107(加67轻微割伤,75中度擦伤)→6(奖励16.1,条件486)→16→19...
强壮 91.8：2→108(加69中度割伤,75中度擦伤)→6→16→19...
```

- 离开设施后由第四阶段世界地图显示真实状态：坐标/日期/条件（含事件 67/69/75/212/486/368/432/136 等）/携带物品/地面奖励（按地块保存）/经历事件序列/已选技能缺陷均跨界面保留；世界地图的 HUD/消息窗/地图取代旧 `OutsideScreen` 占位页（第三阶段测试已同步更新为世界地图断言）。
- 每个事件界面仍使用 `GUIValues` 的 `GUIInventory` 布局：遭遇图 2x 居中、文本、两个 22×12 网格、确认按钮随回应文本高度重定位、`MOUSE_TAKE` 点击移动回应物品、SPACE 确认。

### 明确未覆盖/不支持的分支（不伪装完成）
- 事件类型非 0（战斗/搜寻/黑客等）未实现，进入时在 `unsupported` 记录；冷冻机构链全部为类型 0。
- 含合成材料(ingredient)的响应规则未实现（`hasIngredients`），记录到 `unsupported`；冷冻机构链无此类规则。
- 第三阶段开场触发评估发生在世界地图生成之前，`bHexBased` 触发器只做未判定报告（`unsupported` 聚合消息）；进入世界地图后 `EncounterCheck` 已按真实地形码 `index+1` 评估全部剩余触发器（见第四阶段）。
- 健康/伤势数值未模拟：割伤/擦伤等只记录条件状态与名称，不计算出血/疼痛/感染/愈合/死亡；条件计数用于存在性判断。
- 物品耐久/充能/堆叠/容器容量/降解/使用效果未实现；`UpdateEncounterItems` 对已用物品的充能/磨损处理跳过；奖励直接进入地面物品清单（不检查地面容量）。
- `nRemoveTreasureID`/`bRemoveUsed` 的移除逻辑已写但冷冻机构链数据全为空白/`bRemoveUsed=0`，未被实机路径覆盖；当前仅能从 inventory/ground 移除，不含装备槽/营地精细逻辑。
- `fPrice` 扣款与目标价格前提已实现，但冷冻机构链事件价格全为 0，未在路径中验证。
- 时间：`EndPlayerTurn(0,false)` 为 0 小时，`objDate` 不变；天气/回合/日期滚动未实现。
- 离开设施后的世界地图地形/视野/移动/行动点/回合/天气温度已由第四阶段实现；搜寻、营地/休息/睡眠、战斗/搜刮等非普通类型遭遇、AI 生物与完整随机事件仍未实现。
- 遭遇/技能选择界面仍无 PlayState HUD（世界地图阶段已实现 HUD/消息窗/攻击面板/天气图标）；标题转场、`cueSkillSelect` 仍缺。
- 原版技能/缺陷列表排序对等大小图标的不稳定 tie 顺序、`RandomSkills` 缺陷 `RemoveItem` 视觉残影仍待 Flash 实机确认（见上）。
- 事件 2115 的教程文本结束后本移植进入真实世界地图界面（第四阶段）。

## 第四阶段：真实可交互世界地图

### 依据的 AS3/XML 规则
- **地图定义与随机化**：`PlayState.vMapNames[1]="MapMiniMichigan.png"`、默认 `nMapStyle=0` → `MapUtils.RandomizeTerrain`。从 `maps.xml` 读取 `MapMiniMichigan.png`（60 列 × 212 行，12720 格）；只把值为 `3` 的格子按权重表 `[3,4,5,7,9,10,11,15,25,26,27]` / `[58,17,15,1,1,2,1,2,1,1,1]` 用 `uint(int(Math.random()*100))` 替换；`FlxHexmap.loadHexMap` 解析行/短行高度递减，宽从首个多列行取得。坐标：`x=col*160+(row%2?80:0)`, `y=row*20`，图宽 `160*(W-1)+100+80`、图高 `20*(H-1)+76`。地形属性全部来自 `hextypes.xml`（code = id-1）；贴图源区域 `srcX=(code*100)%1300`, `srcY=floor(code*100/1300)*152 + exploredState*76`，时间带六张表 `HEX_SHEETS` 与 `HEX_BLANKS` 与 `MapUtils.Initialize` 一致。
- **起点、事件传送、揭露**：`gamevars` 起点 `(20,164)`；`StartGame` 把全部地块 `exploredState=2`，Spawn/`AlignPlayerToHex` 在起点做第一次 `UpdateVisibility`；事件链 `ptTeleport` 逐次调用 `AlignPlayerToHex`→`UpdateVisibility`，因此保留探索痕迹。世界初始化按事件顺序重放起点+传送轨迹的可见性；`aMinimapHexes`（事件 2：`20x164=盖吉斯人体冷冻机构=1`）按 `RevealHex` 将 `2→1` 并把标签加入 `grpLabels`（世界坐标 `hex.x, hex.y+35`，宽 180，pixeltiny 16）。相机只在 `StartGame` 的起点与每次 `EndDMTurn` 的 `CenterCamera(sprPlayer.m_sprImage)` 重定位，`AlignPlayerToHex` 不重定位；与 `tools/layout/samples-fixed/map2.json` 对照：相机 `spr=(3250,3389.5)`、整数滚动 `(2570,3006)`、玩家格 `(20,163)` 屏幕 `(710,254)` 与参考完全一致。
- **视野/探索/光照**：`MapUtils.GetVisibleHexes` 严格按源码六边环顺序、父环 `i*r/(r-1)`、`i%(r-1)==r-2` 双子节点、`CanSeeHex(minLight <= lightLevels[timeOfDay])`；`UpdateVisibility` 可见半径 `max(hexLight*VisionRange,0)+nVizIncrease`、上一批可见→`exploredState=1`、新可见→`0`。当 `hexLight+LightLevel < MinLightLevel` 时添加条件 109「模糊」（-5 AP/回合）并在 `movesLeft - terrainCost > 1` 时夹到 `1+terrainCost`，恢复时移除并提示「<玩家名> 你又能看到了.」。`GetTimeOfDay` 与 `reference.json.clock` 24 小时全部一致；`WeatherNode.GetTimeOfDayString` 输出黎明/早晨/中午/下午/黄昏/夜晚。
  - **源码怪癖保留**：`GetHexRing` 只对奇数行 `Math.ceil`，偶数行中心会产生非整数 `Array` 下标（Flash 中为 `undefined`→按 `null` 处理），因此偶数行中心的环仅有部分格点。本实现用整型校验复现该行为（测试验证起点 `(20,164)` 偶数行的可见集合为当前格 + `(20,162)`）；未擅自修正为“更正确”的六边形算法。
- **移动与行动点**：`MovePlayer`：同格→`ShowItems`（未实现，记录并提示）；距离≠1 静默忽略；相邻时依次检查 `bPassable`（“这块区域不能通行.”）、条件 56（“负重过高不能移动.”）、`m_fMovesLeft<=0`（“本回合没有行动点数了.”）；通过则 `AlignPlayerToHex`（标记 visited、更新可见性、地面/条件 366 等），再 `movesLeft -= terrainCost * m_fMoveCost`、`sleepDebt += terrainCost * m_fFatigueModifier`、下限 0；奔跑条件 123 每次移动消耗 1 点预备并自动在 `<=0` 时移除；随后 `UpdateStatus`、`EncounterCheck`、`NextEncounter`。初始 `m_nMovesPerTurn=5`、`m_fMovesLeft=5`，而基础条件 210「赤脚」`fMovesPerTurnModifier=-1` → HUD `行动点: 5.00/4`（与参考 `map2.json`、`spyClick` 一致）。条件字段修饰按 `PlayerCondition.ApplyEffects` 语义累加（可堆叠×count，不可堆叠仅首次生效），支持 AP 修正/移动费用/疲劳/视野/光照/安全温度/隔热/食水消耗/预备/负重上限等；其他字段（创伤、配方、债务等副作用）记录在 `ignoredConditionFields` 与限制说明中不应用。
  - **自动行走（移植扩展）**：`Shift+点击`地图可通行目标格时，`WorldSession.autoWalkPlayer` 按地形 `nTerrainCost` 加权 Dijkstra 规划六邻格路线并逐格调用正式 `movePlayer` 事务；每步实时应用条件对 `m_fMoveCost`/`m_fFatigueModifier`/`fMovesPerTurnModifier` 的修正，遇到 `pendingWorldEncounter`、`battle`、`blocked`、AP 不足、不支持接触或非法路线立即停止并记录运行期 `lastRoute`（不写入存档）；普通点击仍保持 AS3 `MovePlayer` 单步与非邻格静默忽略，原版没有多步自动行走。
  - 按钮：`PlayerRun` 添加/移除 123；`PlayerHide` 扣 1 AP 并添加 120/121（移动费用 +1，HUD 图标切为 `btn_main_unhide*`）；`PlayerHideTracks` 减半 scent 并扣 1 AP；`PlayerSpy` 切换侦查光标，点击可见格扣 1 AP 并输出「玩家侦测 <地形>。」不移动（对照 `reference.json.spyClick`：`5.00/4 → 5.00/4 → 4.00/4`）。AP≤0 时按 `UpdatePlayerUI` 隐藏奔跑/隐匿/痕迹/侦查并把等待按钮置为 on 图标；预备为 0 时隐藏奔跑与预备文本。
- **回合推进**：`BtnEndTurn`/SPACE → `EndPlayerTurn(HOURS_PER_TURN=1)`：`UpdatePlayer()`（`EndTurn(0)`+UI+死亡检查）→ `DM.RefreshCreatures`（本移植无 AI 生物）→ `DM.NextEncounter` 空队列 → `DMRUNNING` 无生物立即 `DONE` → `EndDMTurn(1,true,true)`：日期 `+1h` → `UpdateDate`（`WeatherNode.UpdateWeather` 温度/降水/云量/天空图标、跨时间带 `SwapImage`→`UpdateVisibility`、时间变化消息「现在是 …」）→ `CenterCamera` → 消息窗 `EndTurn()` 追加 `** 回合结束 ***`（在 player.EndTurn 之前，因此之后可能再追加新的状态条件消息）→ `sprPlayer.EndTurn(1, weather)`（食/水债务、睡眠债务、`Exposure` 体温公式、AP 预备公式 `reserveRemaining+=movesLeft; min(reserve,..); movesLeft+=(movesPerTurn+modifier)*hours; clamp`、下限 1/上限 total、`UpdateStatus` 阈值条件与消息）→ 跨日仅记录 807 并标注补货未实现 → `EncounterCheck` 真实触发器检查。日期推进含月/年进位（含闰年）。
- **天气**：完整移植 `WeatherNode` 的 `GetTemperature`/`GetPrecipChance`/`GetOvercastChance`/`UpdateWeather` 公式与 `fPastWeight=0.85` 平滑（随机抖动与类型选择保持调用顺序）；温度文本沿用源码前缀循环行为（如 30F 左右落在“上冻”档）。`sprSky*` 按源码显隐：阴天/降水只显示云，`Partly`/`Snow` 英文字符串检查在中文数据下永不命中，因此降水总走雨图标；粒子特效/雨声/虫鸣未实现并标注。环境温度条阈值按 `fAdjMin/MaxSafeTemp`（含 MinSafe/MaxSafe/BodyInsulation 条件修饰与降水湿润调整）计算。
- **HUD/消息窗/攻击面板**：按 `PlayState.SetupHUD` + `SetRes` + `GUIValues` res `'2'`（1360×768）与 `map2.json` 屏幕坐标实现：
  - 左侧：`btnMenu`(0,0) 63×26；`txtMovesLeft`(0,26) 宽59 pixeltiny 16（换行高度37）；`btnMovesBG` 59×22 深色底(0,27)；7 条 `GUITintBar` y=50,80,… 标签宽118 + `GUINBar.png`/`GUINBarArrowGreen/Red.png` 及按 `UpdateBars` 公式计算的色条（初始“饱腹/润泽/精神/轻便/舒适/温度:/健康”，负重 52px 等）；`txtPlayerMoney` `$0.00`(0,260)；版本 `v1.15 1/6/2017` 左下；`txtHexInfo` (63,y) 宽400 pixelmid 32，悬停可见格时显示 `desc\n行动花费: N` 或 `desc\n不能通过` 并把 y 上移 `625-高度`（pixelmid 两行高度48→y577）。
  - 动作/界面按钮：`btnWait`(0,250)、`btnSleep`(0,270)、`btnRest`(0,290)、`btnRun`(0,310)+预备文本(63,314)、`btnHide`(0,330)、`btnHideTracks`(0,350)、`btnSpy`(0,370)、`btnScavenge`(0,390)；界面按钮 x=0 自上而下 `btnMainMap`(410, on=true/`btn_main_hexmap_on.png`)、`btnMap`(450)、`btnEncounter`(490, GAMEREADY 隐藏)、`btnSkills`(530)、`btnCraft`(570)、`btnItems`(610)、`btnConditions`(650)、`btnCamp`(690)、`btnVehicle`(730)。按钮为 `ImgButton` 四态语义；未实现面板点击会写消息并记录 `unsupported`。
  - 消息窗：`camMsg` 起点 (63,625) 宽899 高143（展开时 y=425 高343）；背景 `GUIMessageFrameBig_1360x768.png` 裁切；文本 pixelmid 32（`btnFont` 可切回 pixeltiny 16），最多保留22条，自底向上对齐并按高度-2 步进（与 `GUIMessageWindow.MessageFloaty/ScrollToBottom` 一致）；`x2_btn_up_off`/`x2_btn_dn_off` 展开收起、`x2_btn_font_up` 字体切换；点击消息区域展开/收起；新消息自动滚到底部；遮罩裁切。
  - 攻击面板：`GUIBlankBlock.png`(960,625) → `AModeFrame_1360x768.png`(960,625) → `x2_AModePunch.png`(960,636) → `x2_btn_amode_up`(960,686)、`x2_btn_amode_dn`(960,732) → 文本 `= 拳头`(1008,627)（切换战斗方式未实现）；天气图标 `x2_Sky*` 位于 (1278,0) 并带悬停 popup。
  - 地图层：`HexSheet*`/`HexBlank*` 裁切贴图、`IcoNewItems/IcoOldItems` 地面物品图标（有地面物品且已/未访问）、`HexHilight.png`（相邻+可通行+有AP）/`HexHilightInvalid.png`（其余悬停格）、`Person.png` + 装备 78.4 `vSpriteList 11=CreItmHospitalGown.png` 外观覆盖、`RevealHex` 标签；狗人等 AI 生物未生成。
- **状态传递与刷新**：`EncounterEngine` 保持条件计数、物品、金钱、日期、坐标，并新增传送轨迹 `teleportTrail`、揭露 `revealedHexes`/`mapLabels`、消耗触发器 `consumedTriggers`、消息日志与 `unsupportedWorld`；第五阶段已将物品/地面重构为独立实例与按地块地面容器（见第五阶段）。`WorldSession` 的生命周期附着于当前局，离开地图回主菜单时销毁，再开新局为全新状态。页面刷新/存档读档未实现（原版 FlxSave 存档不在本阶段范围），刷新浏览器会重新加载并从头开始。
- **触发检查与未实现遭遇的诚实阻塞**：`RandomizeEncounters` 随机放置 90 个 `me_` 触发器到非 `(x>50 && y>180)` 且 `code+1 ∈ [10,12,16]` 的地块（排除当前格），并随机赋予条件 337 或 373；`EncounterCheck` 按真实 `EncounterTrigger.Triggered`（`bHexBased` 比较 `code+1 ∈ aHexTypes`、`bLocBased` 用 `GetHexDistance`、`bDateBased` 用 0 基月份 JS Date 字段、`Math.random() < fChance`、目标 `PreconditionsOK`）评估全部剩余触发器；唯一触发器触发后从剩余列表移除。**本阶段不实现任意世界遭遇面板/战斗/搜索结算**：一旦有触发器命中，记录 `blocked={triggerIds,encounterIds,encounterId,name}`，在消息窗与 `unsupported` 输出「未实现: 世界遭遇 #id「名称」已触发，世界地图在此停止结算。」，并阻止后续移动/结束回合，不应用该事件的传送/条件/奖励/物品等任何效果。
- **DataHandler 行提取修复**：源码 `LoadDataHardcoded` 使用 E4X `xmlData.database.table`，只遍历 `<database>` 的直接 `<table>` 子节点；此前 DOM 实现用 `getElementsByTagNameNS('*','table')` 把 `<pma:structure_schemas>` 中的 `ns0:table` 建表定义也当成一行（导致每表多1条空行、触发器 133→134）。已改为只遍历 `<database>` 下的 `<table>` 子节点，触发器恢复 133 条，其他表规则数据不再含空行。

### 自动测试对照（`test/stage4.test.mjs`，7 项）
1. **真实地图/布局参考**：地图尺寸/总格数/地形计数、固定格 `(20,163)=36 平原`、`(20,164)=8 冷冻机构`、随机格在权重池内；相机滚动 `(2570,3006)`/`spr(3250,3389.5)`、玩家 `(20,163)` 世界 `(3280,3260)` 屏幕 `(710,254)`；事件标签/揭露/传送/条件/物品/日期；`行动点: 5.00/4`、预备 `1/1`、负重 0.165、`load=52px`、天气/时间带；按钮坐标/显隐/贴图、消息窗几何/字体切换/点击展开收起；`RandomizeEncounters` 90 个 `me_`、剩余 132 触发器、条件 337/373；限制说明与非零像素。
2. **原版参考数据对照**：`__neoPort.worldCore` 用 `reference.json` 的 `clock`、`terrainSample`、`sight/6|12|22` 重建可见性并与原版列表逐项相等；`sight/22` 半径0.3→uint0 但环1仍按 `CanSeeHex` 判定的源码行为一致；`hexDistance` 样例。
3. **移动/非法移动/HUD刷新**：悬停可见相邻格 `hexInfo='平坦草地\n行动花费: 1'`、y=577、绿色 `HexHilight.png`；悬停当前格 `HexHilightInvalid.png`；点击相邻 `(20,163)→(20,162)` 扣1 AP、sleepDebt+1、相机不动、visited/state.hex 更新；距离2 点击静默忽略；条件56（测试调试接口注入）拒绝并提示 `负重过高不能移动.`；移除后成功；连续移动至 `0.00/4` 后等待按钮 on/`btn_main_wait_on`、奔跑/侦查/痕迹/隐匿隐藏；AP0 再点提示 `本回合没有行动点数了.`。
4. **回合/时间/天气/阻塞**：移动后 SPACE → 小时7、AP 按公式回到 `4.00/4`、预备 `1/1`、食水债务各1、sleepDebt2、相机在 `(20,165)` 重新居中到 `(2650,3026)`、`** 回合结束 ***` 出现；到小时9 → `timeOfDay=1`/早晨/`HexSheetSummerDay.png`/消息「现在是 早晨」/视野刷新；继续回合在确定性低温天气下于小时17降到条件10「体温过低」，唯一触发器 123「体温开始过低」命中事件1072「低温车」，断言 `blocked`、消息/`unsupported`、未应用事件效果、再按 SPACE 与点击相邻格均被阻止。
5. **侦查/奔跑/隐匿/未实现按钮**：对照 `reference.json.spyClick` 三次文本；侦查切换不扣 AP、点击当前可见格扣1 AP并提示；奔跑条件123 后移动 AP `4-0.5=3.5`、sleepDebt+4（1×(1+3) 疲劳修正）、预备归零并自动移除123/隐藏奔跑按钮；隐匿扣1 AP、移动费用2、移动后 `0.5`、图标 `btn_main_unhide_on.png`、停止隐匿提示；隐藏痕迹扣1 AP 至 `-0.5`（HUD 显示 `0.00/4`）；点击物品按钮/攻击方式按钮输出未实现消息且不改变 AP/位置。
6. **状态传递/重置**：91.8+91.3 分支 2→22→17(奖励1.0/16.1)→16→90.1→19→2116→2115 进世界：坐标 `(20,164)` 冷冻机构、事件条件486/212、技能/装备、地面物品按 `20,164` 保存、标签、偶数行环可见性；移动到 `(20,162)` 后当前格 ground 空但 `groundByHex['20,164']` 与相邻格图标数据仍在；移回后 ground 恢复；点击菜单按钮回主菜单、世界快照清空、再点 Play 新局技能选择清零。
7. **低光条件 109**：确定性种子使邻居 `(21,162)` 为树林(code4, 黎明光照0.25<0.5)；不可见格悬停不改 `hexInfo`；移入树林后只移动一次即添加条件109，`movesLeft` 先夹到 `1+cost=3` 再扣 cost2 →1，总 AP `max(1,5-1-5)=1`，文本 `行动点: 1.00/1`、sleepDebt2。

### 本阶段明确未实现/不支持（不伪装结算）
- 触发器驱动的世界遭遇（战斗/剧情/对话等面板结算）未实现：触发器真实评估并在命中时**阻止继续结算**（第六阶段的地块搜寻 `btnScavenge` 是独立 `PlayerScavenge` 入口，不走 `EncounterCheck` 触发器，已单独实现，见第六阶段）。
- 健康/伤口数值：第四阶段初版仅保留条件标记；**第五阶段已补充真实伤口模型**（条件 67/69/75 的 `WoundCut`/`WoundBruise` 致伤、逐回合感染/愈合/流血/失血/疼痛及 HUD 伤势条/休养按钮）。包扎/夹板/治疗物品/手术/死亡结算仍未实现，见第五阶段。
- 代谢/体温仅实现 `Creature.EndTurn` 中的食/水/睡眠债务、`Exposure` 体温公式、AP 预备公式以及 `UpdateStatus` 的饥饿/口渴/睡眠/负重/核心温度阈值条件；（进食/饮水 `UseItem`、条件 `fFoodDebt/fWaterDebt` 等瞬时修饰与 `PlayerCondition.Update` 条件持续时间/后续转换已在第七阶段实现；死亡仅做安全阻断，EndGame 界面仍未实现。）
- 物品：第五阶段实现了独立实例、地面/装备/容器容量、拾取/放下/穿卸/拖放/交换/整理与重量；第五阶段初版未实现内容物自动生成/搜寻点生成；**第六阶段已补充宝物表 `nTreasureID` 内容物生成、搜寻工具 `Discharge`/`UseDegrade`/`EquipDegrade`/`ReplaceDegradedItem` 与地块初始地面宝物、搜寻点 `m_vScavengeItems` 刷新与搜寻面板**（详见第六阶段）。逐时 `TimeDegrade`/`EquipDegrade`（可见格地面/营地及身上装备）已在第九阶段实现；物品右键旋转/切换模式/Shop 补货（跨日仅记录 807）与拖拽堆叠合并 UI 仍未实现；地图格上的 `IcoSearch`/`IcoLoot` 小图标仍未绘制（`IcoCamp` 营地标志图标已在第九阶段实现）。
- 生物与遭遇触发后的世界系统：AI 生物 `Populate/UpdateCreatures/CreateTension`、`RestockShops`、战场/阵营/侦测生物等未实现（地图不生成狗人等生物，截图与原版 map2 的狗人差异即来源）。
- 天气粒子（雨/雪 VFX）与声音（`WeatherNode.UpdateSounds`、环境音）未实现；`SkyRain/SkySnow` 仅图标状态。
- 其他界面按钮（地图/大地图/技能/载具/战斗方式切换）未实现：点击写消息并记录 `unsupported`，不改变状态（物品/角色按钮于第五阶段、搜寻按钮于第六阶段、制作按钮与 X 键于第八阶段、营地按钮与 R 键、睡眠/休息/唤醒按钮与睡眠/休息机制于第九阶段实现）；F1/`btnMenu` 在移植版直接回主菜单（原版游戏内 ESC 菜单/存取档未移植）。
- 键盘：仅 SPACE 结束回合、F1 回主菜单；WASD/方向键镜头滚动、滚轮消息滚动、M/TAB/C/Q/E/R/X/V/数字键等未实现。
- 大地图/小地图（Minimap/M 面板）、原版地图右键按钮列表菜单（第九阶段右键地图格直接切换 `IsCampTile` 营地标志并提示，未绘制菜单按钮框）、右键拖动镜头、存档/读档/自动保存未实现；浏览器刷新从头开始。
- 条件阈值中的部分字段（如 `BaseDetectionLevel` 只存入统计但无生物侦测系统使用）不产生可观察效果。

## 第五阶段：独立物品/背包基础与开场伤口模型

### 依据的 AS3/XML 规则
- **实例身份与容器重构**：`ItemInstance.as` 每个单位拥有独立 uid、定义 `ItemDef`、耐久、独立 `desc`/`identified`、子物品 `contents`、父容器 `parentUid`、容器内像素偏移、装备槽 `slotIndex`/`slotDepth`。地面不再用合并计数数组，而是每地块懒创建 `93.4`「界面容量」容器（`aCapacities 20x29`、`aContentIDs` 格式白名单、`nFormatID 3`），地面物品作为独立子实例记录偏移；事件奖励 `generateTreasure` 的每个单位都创建独立实例并独立放置。`state.inventory` / `state.ground` 为兼容旧测试保留的派生摘要（每条 count 1），真实数据在 `items`/`slots`/`groundContainers`/`wounds`。
- **装备槽与穿卸**：按 `GUIInventory.as:444-470` 建 16 个玩家槽位与 `m_vStackAllowances`（鞋/腕/手/腿/腰/肩/头/背包/项链/左右手 [1] 或 [3]，躯干 [3,1,1,1]；携带标记 `m_bCarried=true`）、`AddSlot` 顺序 `[2,3,4,5,6,7,8,11,12,13,14,17,22,23,20,21]`。`AcceptsItem` 匹配 `vEquipSlots`/`vUseSlots`；`nSlotDepth` 决定分层（如 78.7 连帽卫衣 depth 1 叠在 78.4 病服 depth 0 之上）。`SocketItem`/`UnSocketItem` 应用/移除 `aEquipConditions`（78.4 槽11→19 穿着浅色T恤，88.0 槽23→136 戴护身符，89.0 槽5/6→681 带着冻眠腕带；78.7 槽11→37 穿着厚衬衫），与条件/世界属性/温度/视野修正保持对称。初始装备由同一 `InventorySystem.moveToSlot` 建立，不再单独手写条件。
- **容量/适配/放置**：`CapacityPixel = Item.zoom(2) * 10 = 20px`；物品收纳尺寸取 `vImageList` 对应 `vImageUsage` 的 stored 索引、经 `x2_` PNG 头部尺寸得到（如 78.4 病服 stored 60×40、1.0 录像带 20×40、16.1 尸体 280×120、78.7 卫衣容量 2×3 格=40×60）。`ItemInstance.AcceptsItem` 检查内容物格式 `aContentIDs`、禁止自嵌套、同 ID 按 `bRigidContainer`/已有内容规则拒绝。显式 drop 位置按 `CapacityPixel` 取整，`TestItemInCapBox` 拒绝越界或与其它子实例矩形重叠；自动放置 `FindSpaceInCapBox` 与源码一致以 y 外层、x 内层、步长 20 扫描首个可放置格。`TestItemInSocket` 支持空槽 `CAN_SOCKET` 与已占且未 `bSocketLocked` 的 `CAN_SOCKET_SWAP`；交换时旧装备先无损移到来源（地面/容器/槽位），放不下则完整回滚，不丢物品。容器的容量框在装备槽位显示在 `GUIInventory.Body.CapTorso` 等原版坐标（卫衣在 (490,170) 40×60 格）并支持把物品拖入。
- **拾取/放下/拖放/整理**：
  - 拖拽：从槽位/地面/容器拾起物品，跟随光标的虚影使用**收纳图像尺寸**（`UnSocketItem→SwapImage` 后如病服由 484×600 切为 60×40），落点按物品左上角计算；放入地面/容器失败（超界/重叠/格式不符/空间不足）显示明确消息并保持原槽/原偏移不变。
  - 第五阶段初版右键 `ContextTakeDrop` 简化（**已由第七阶段右键原版上下文菜单 Take 按钮取代**）：地面物品→按 `vInvCategories` 顺序自动穿/放到首个可接受且空余的槽位（`AddItemToSlot` 只接受 `CAN_SOCKET`，已占槽尝试放入该槽当前物品容量，否则保持地面）；已携带物品→自动寻找地面空位放下。
  - 双击：与右键相同的 Take/Drop 行为；`GUIInventory.update` 双击触发 `ContextTakeDrop`。
  - `CompareItems` 按 `width+height` 降序 + `FindSpaceInCapBox` 实现地面容量框整理按钮（`btn_inv_sort.png`）。
  - 所有非法操作返回 `{ok:false, reason, message}` 并通过世界消息日志提示，同时记录 `state.lastInventoryFailure`；不会删除/合并/丢失实例。
- **重量/负重**：`WeightPlusContents = Weight + Σ子物品 WeightPlusContents`，`Encumberance = 所有 `m_bCarried` 槽位中顶层物品的 WeightPlusContents` 动态计算（初始 78.4+88.0+89.0 = 0.165kg；卫衣+2 录像带等实时变化，地面物品不计）。负重变化触发 `UpdateStatus` 阈值（>25/50/100kg → 条件 54/55/56），条件 56 仍按世界阶段规则阻止移动。
- **条件字段致伤**：`Creature.WoundCut` setter → `CauseWound(0, value)`、`WoundBruise` setter → `CauseWound(value, 0)`。`addCondition/removeCondition` 按 `PlayerCondition.ApplyEffects` 规则（首次叠加或 stackable 时）对条件 67（WoundCut 0.1）、69（0.3）、75（WoundBruise 0.3）派发；负值由 `Damage(param1<0||param2<0) return` 自然忽略。
- **17 个伤口槽**：从 `GUIInventory.as:614-630` 提取 `generated/wound-slots.json`：部位名、选择概率（如头 0.1、上胸 0.25、下胸 0.35、上腹 0.3、下腹 0.25 等）、是否镜像、骨折阈值 `0.67`、擦伤/割伤/流血/感染/疼痛图像与描述对、钝击/割伤条件阈值数组（如头 0.9→194 重度脑损伤、上胸 0.9→193 心跳骤停、下胸 0.9→197 肺部出血、上胸/下胸 0.4 起→204 咳血/198 肺炎/205 肋骨等）；骨头部位（103/113/110/116）无割伤描述但仍参与钝击槽。`GetWoundLocation` 严格按源码顺序消耗随机数：先 `floor(rand*17)` 选默认槽，再按 cut≥blunt>0 在 m_vCutWoundSlots（13 个非骨头槽）按概率 0.1 逐个试选、blunt>cut>0 在 m_vBluntWoundSlots（17 槽）按概率试选，并保留条件 18 时递归选致命槽的路径。
- **伤口演化 `EndTurn`**（对照 `tools/pixi/parity/actions.json` `before`/`after`）：`infection += infection*hours*cut*0.1`；`cut -= cut*hours*HealPerHour*(1-infection)*0.5`；`blunt -= blunt*hours*_loc5_*(1-infection)*0.5`（骨折且未固定时 `_loc5_ = HealPerHour*(DM.Rand(RAND_MID)-0.5)`）；`cut<0.01→0`、`blunt<0.01→0`、`cut<=0→infection=0`；`bleed>=0.1` 时 `bleed -= 0.5*bleed*hours*HealPerHour*10` 否则 `bleed=0`；`pain=max(cut+blunt+infection)`；未固定且 `bleed>0` 时 `blood -= bleed*hours` 并添加条件 106「流血」；`immune -= infection*cut*hours`；`painLeft += (oldPain-newPain)*0.33`；`ApplyConditionThresholds` 按阈值进入/退出添加/移除条件（致命条件不移除）；`HealPerHour = m_fHealPerHour(0.1)+m_fHealPerHourMod`（92.1→53 精通医学 +0.04 => 0.14）。`Creature.EndTurn` 顺序修正为：先 `RemoveCondition(106)` → 伤口 EndTurn（重新添加 106）→ 食水债务（因此流血小时水消耗 1.5）→ 睡眠 → Exposure → 失血/免疫恢复（`blood += hours*BloodRestoreRate*max(1, 10-10*(1-(base-blood)/base))`，上限 1；`immune += hours*ImmuneRestoreRate`）→ AP 预备 → `UpdateStatus`。
  - 实测与 `actions.json` `before` 及 1 回合后 `after` **逐位一致**：左下臂 102：`cut 0.1→0.09331877283170936`、`infection 0.04508809500839561→0.04553897595847957`、`bleed 0.1→0.03`、`pain 0.1→0.13885774879018892`、`blood 1→0.97078125`、`foodDebt 0→1`、`waterDebt 0→1.5`；测试用固定随机队列精确复现感染初值。
- **界面（`InventoryPanel`，基于原版 GUIInventory 布局）**：
  - 打开方式：世界地图 `btnItems`→PANEL_ITEMS、`btnConditions`→PANEL_HEALTH、同格点击 `ShowItems()`→PANEL_ITEMS；键 Q/I/C/Esc/Tab 切换/关闭；关闭恢复 GAMEREADY（`btnMainMap` on、动作按钮恢复）。打开时隐藏动作按钮/预备文本/天空图标，界面按钮进入 PANEL_ITEMS/HEALTH 的 on 状态，PANEL_BUTTONS 处于原版 left 列位置；消息窗/攻击面板仍显示在上层。
  - `GUIBG.png` 缩放到 (63,0) 1297×625；地面容量网格 `GUIGrid.png` 裁切缩放在 (65,39) 400×580 + `btn_inv_sort.png`；地面/容器物品以原 `x2_` 收纳图像绘制；装备槽沿用原按钮图像（身体 16 部位在 (418,48) 484×564 复合、项链 (511,-12) 80×60、背包 (790,59) 120×140、左右手 (826,461)/(826,255) 56×66）；槽位命中区域采用原 `x2_btn_inv_body_*.png` alpha 边界（由浏览器画布实测）；物品命中区域采用原 PNG alpha 边界（避免透明区域误命中）。装备容器（卫衣等）显示容量网格与原偏移子物品。
  - 文本：`txtGround`(67,7,480)「此处显示地面上的物品.」、`txtCondTitle`(1136,2)「玩家状态.」与 `bDisplay=1` 条件列表（按 `nColor` 0..3 映射白/红/绿/黄，如「赤脚」红色）、无 53 时 `txtCondStatsWarning`(1126,533,240)「医疗天赋可以看到详细的健康状况.」；有 53 时显示「血液供应:/免疫系统:/耐痛阈:」三条 `GUITintBar` 风格条。
  - PANEL_HEALTH：`x2_btn_inv_body.png` 身体轮廓 + 各活动伤口槽的割伤/擦伤/流血/感染/疼痛原图叠加（疼痛图 alpha=pain，右侧槽按源码镜像）+ 手/背包/地面 + 健康条/条件；悬停活动伤口显示原版描述（轻度割伤/轻度流血/轻度疼痛…）。
  - 物品 Tooltip：描述、价值（若 >0）、耐久（<1 时显示百分比）、容器装载数/空、重量（kg，排除属性 86 的地面容器）与源码 `GUIInventory.update` 信息顺序一致。
  - 代码对旧 `OutsideScreen` 遗留的兼容性：`outside` 字段已在前一阶段移除；`EncounterEngine` 仍保留 `state.inventory`/`state.ground` 旧快照字段以兼容第三/四阶段测试，但均由实例派生。

### 自动测试对照（`test/stage5.test.mjs`，5 项）
1. **开场伤口与参考样本**：技能 91.1（条件 53），固定随机队列使条件 67 命中 102 左下臂并产生感染初值；验证伤口字段与 `actions.json before` 一致、HUD 疼痛条填充 51、休养按钮可见、消息「你的 左下臂 被 抓伤.」；EndTurn 1 小时后 `cut/infection/bleed/pain/blood/foodDebt/waterDebt` 与 `actions.json after` 逐位一致，条件 106 激活、水消耗因 106 为 1.5；第 2 小时流血归零/移除 106/继续愈合/血液恢复/水债务 2.5；条件 53 下健康面板显示三条健康条与伤口图。
2. **条件 75 擦伤**：91.3 分支事件 107 同时添加条件 67+75，实际生成割伤 0.1 与钝击伤 0.3（同槽/不同槽均按各自 Wound 字段累加），验证擦伤字段与防具未介入下的 pain≥blunt。
3. **实例身份与拖放交互**：初始 3 件独立 uid 位于槽 11/23/5，条件 19/136/681 与负重 0.165；打开 PANEL_ITEMS 验证布局/文字/条件/按钮状态；拖病服到地面 (100,520)：uid 不变、位置容器+坐标、条件 19 移除、MinSafeTemp 78.5→82、负重 0.165→0.015；拖回槽 11 恢复条件与负重；右键项链放下（136 移除、负重 0.151）并双击地面项链自动回槽 23（uid 不变、136 恢复、负重 0.165）；注入真实物品 1.0 拖到头槽被拒绝（`slot-reject` 消息、实例仍在地面原偏移）；同格点击打开 ShowItems、Esc 关闭；PANEL_HEALTH 仅显示槽 20/21/22、显示身体/伤口命中框/条件列表、无 53 警告文案、悬停伤口 Tooltip「轻度割伤」。
4. **容器容量/叠穿/交换**：注入 78.7 连帽卫衣（槽深度 1，容量 2×3 格=40×60）拖到躯干与病服叠穿（槽 11 深度 [[病服],[卫衣],[],[]]、条件 19+37、负重 0.665、容量框 (490,170,40,60)）；注入 3 张 1.0 录像带（20×40），前两张分别放入容量框 (0,0)/(20,0) 成功、第三张在 (0,20) 重叠被拒（消息、实例留原地面位置）；注入 16.1 尸体（280×120）放不进卫衣被拒；从卫衣容量框拖出一张录像带到地面 (300,500) 成功，contents 2→1、负重 0.725→0.695；注入第二件 78.4 拖到躯干槽，旧病服安全移到来源地面、新病服入 depth0、卫衣仍在 depth1、条件 19 count 保持 1、uid 各自保留、负重不变。
5. **地面容量与未放置**：4 个 16.1 依次自动占据 (0,0)/(0,120)/(0,240)/(0,360)；此时拖病服到地面任意点因重叠/空间不足被拒，仍穿在身上且条件 19 保持；再生成第 5 个 16.1 无法放置——保留为 `unplaced` 独立实例（uid、位置 `none`、进入 `items` 与 `inventory.unplaced`），消息「地面没有足够空间放置 尸体。」与 `world.unsupported` 记录，地面仍为 4 具，不合并/不丢失。

### 本阶段明确未实现/不支持（安全阻止或保留实例）
- **物品**：不实现堆叠合并/拆分（`nStackLimit>1` 的物品仍按独立实例逐个寻找空间，不合并计数）；不实现旋转（A/D/滚轮/右键旋转），所有物品 angle=0；右键上下文菜单已在第七阶段实现 Use（仅当 `ListUsableItems` 非空显示）与 Take 两个按钮，Delete/Craft/Pad 仍未实现并保持安全；不实现物品使用效果、耐久消耗、充能/放电、时间降解 `TimeDegrade`/装备降解、物品 `nTreasureID` 内容物自动生成、容器内物品自动拾取到手里（hold 槽只按槽位规则装备）、武器攻击模式链接、防具减伤/装备磨损（Damage armor/overlap 项未应用）。物品交换/放入失败一律回滚，不会丢失实例。
- **界面**：未实现 MOUSE_TAKE/MOUSE_USE/MOUSE_DELETE 光标模式与数字键 1/2/3、Shift 整体堆栈、拖拽中实时源码红/绿 tint（本实现用拖拽虚影 tint 替代）、右键菜单边框、光标图标、物品图标堆叠数量（本模型无合并堆叠）、旋转后放置、容器展开/缩放的完整原版交互细节；拖拽虚影/命中采用原图 alpha 边界近似 `pixelsOverlapPoint` 边界；容量框排序仅地面按钮可点击，装备容器容量框的排序按钮仅显示不可点（记录为未实现）。
- **伤口/医疗（以下为第五阶段初版限制，其中包扎/夹板/清洗/消毒/止痛药/抗生素/纳米箱、伤口槽装备与条件持续期已在第七阶段实现，详见第七阶段未实现清单）**：`GUIInventoryWound.Damage` 的护甲/`m_nSlotOverlap` 装备磨损未应用（armor 系数设为 0），护甲物品目前只提供装备条件修正；致命条件（194 重度脑损失/197 肺部出血等）可被阈值添加并保留，但未实现死亡判定、GameOver/End 界面与 `Alive=false` 流程；`PlayerCondition.Update` 对所有条件（含伤口条件）的持续时间/后续转换仍未实现；条件阈值 186/187/190/191 等 Crippled/KnockDown 等效果字段目前仅作为条件存在性/世界统计白名单外的提示条件，未驱动肢体残废、倒地、无法移动等行为（属后续阶段）。
- **其他**：物品内容物容量嵌套 UI 仅支持已装备/手持槽位容器的容量框；地面上的容器物品内部不展开显示；容器内物品重量计入父物品负重；无存档/读档，刷新页面状态清零；未实现 `Reset`/`RemoveAll` 等条件修饰；Sound 事件未接入。

## 第六阶段：消耗原子性修复、地面战利品生成与世界地图搜寻

### 1. 物品消耗/移除审核修复（原子拒绝与调用方安全处理）
- **原问题**：`consumeInstance` 对有内容物的容器仅记未实现就 detach+delete，子物品 `parentUid` 指向已删除实例（孤儿）；`removeByDefId({uid})` 在 uid 查找/匹配失败时回退到同 defId 的其他实例；循环未检查 `consumeInstance` 返回值。
- **修复后语义**（`src/inventory.ts`）：
  - `consumeBlocker(uid)`：物品不存在 → `missing-item`；属于 `groundContainers` 的地面容器 → `ground-container`；`contents.length > 0` → `contents-unsupported`（消息明确「内容物处理未实现，已拒绝且未修改任何状态」）。
  - `consumeInstance(uid)` 在任何 detach/delete **之前**检查 blocker，不支持时返回 `false` 并设置 `lastFailure`、写入 `unsupported`，**不改任何容器/槽位/内容物数组**；成功移除时若物品在槽位上还会调用 `commitEquipChange` 对称移除 `aEquipConditions`（防残留穿着条件）。
  - `removeByDefIdDetailed(id, {uid, ...})`：指定 uid 时只处理该 uid；uid 不存在（`missing-item`）或 `defId` 不符（`def-mismatch`）一律返回空 `removed` 与 `blocked`，**绝不回退到同 defId 其他实例**。按 defId 批量移除时先收集候选（数量上限 count）并**预校验全部候选**，任一候选不可消耗则整批拒绝；执行循环逐一核实 `consumeInstance` 返回值。保留 `removeByDefId` 兼容签名返回 `.removed`。
  - `attachContainer`/`attachSlot` 同步清理 `unplaced` 数组标志；`checkInvariants()` 检查父子双向引用、槽位深度一致、`unplaced` 一致性、地面/地块临时容器根节点有效性与重复引用。
- **调用方审核**：`EncounterEngine.enterEncounter`（`src/game-state.ts`）改用 `removeByDefIdDetailed`：
  - `selectedForRemoval` 带 uid 时调用 `{uid}` 单实例路径，失败不尝试任何其他实例。
  - 无 uid 的 `nRemoveTreasureID` 先玩家后地面；若玩家范围因「含内容物等不支持」被 `blocked`，直接记录失败并停止，**不再转而删除地面同名物品**。
  - 失败写入 `visit.failedRemovals`（含 `id, count, reason, message`）与 `unsupported`；未失败的真实移除仍计入 `removedItems`。
  - 遭遇奖励与搜寻/地面奖励统一改用真实 `generateTreasureLoot`（含内容物、`bNested` 等）后经 `placeManyAuto` 放置，不再用 `generateTreasure` 摘要生成空壳容器。

### 2. 宝物表 `TreasureGroup.GenerateTreasure` 与物品构造（`src/loot.ts`）
依据 `src/TreasureGroup.as`、`Treasure.as`、`DataHandler.as`（`GetItem`/`GetItemDef`/`GetTreasure`/`ParseCampTypes`/`ParseItemTypes`）、`ItemInstance.as`（`ItemDefinition` setter、`AcceptsItem`、`Identified` setter、`IdentifyContents`、`IsCharged`、`Discharge`、`UseDegrade`、`EquipDegrade`、`ReplaceDegradedItem`）：
- **宝物组抽样**：每个 `,` 组消耗 1 次 `DM.Rand(RAND_FLAT)`（`Math.random`）ticket；`|` 候选按累计 `fChance` 判定（`ticket < cumulative`）；`param2`（奖励保底）且该组只有 1 个候选时用 `DM.m_fRewardMult(1.5) * fChance`；命中后**总是**调用 `amountMin + Math.round(rand * (amountMax - amountMin))`（`Treasure` 构造时 `ptAmount.y = max(0, high-low)`）消耗数量随机数。嵌套宝物表（id 无 `.`）按 `amount` 次递归并以 `param3 || m_bIdentify` 传递鉴定。
- **`GetTreasure` 回退**：`id < 1` 或找不到表时回退到表 3（`0.0x0.0x0`），因此空表/3 表也会**消耗 1 次组 ticket 随机数**——不能跳过表 3 调用，否则改变后续随机序列。
- **内容物与 `bSuppress`**：`GetItem(id, !m_bSuppress)` → `ItemInstance` setter 先执行 `m_vComponents = GetTreasure(m_nComponentID).GenerateTreasure()`（第八阶段起已作为真实 `components` 子实例物化并挂到 `componentOf`，干跑预览同样消耗完全一致的随机序列而不产生临时实例），再当 `m_bContents`（`!m_bSuppress`）时生成 `GetTreasure(nTreasureID).GenerateTreasure()`（默认 `param1=false`：内容物不随机磨损）并经 `AddItemToSlot` 等价放入该物品容量框；`bSuppress=1` 不生成自有内容物（与 `search-drops` 表 412 中 32.1 无内容物一致）。装入不下的新生成内容物进入 `unplaced` 并汇总报告，不删除成孤儿。
- **磨损、鉴定与模板物品**：`param1 && m_bDegrades`（`fDegradePerHour!=0` 或 `fEquipDegradePerHour!=0` 或 `0<fDegradePerUse<1`）时 `fDurability = rand()*fDurability`；`bIdentify || param3` 时 `Identified = true`（setter 把 `strDesc` 换成 `strDescAlt` 并递归 `IdentifyContents`），`strDescAlt==''` 的物品初始即 `identified=true`。
  - `7.0`：`floor(rand*headlines.length)+1` 选头条，克隆 `7.0` 改 `nSubgroupID/strDesc`，`IDString` 为 `7.<sub>`。
  - `9.0`：`floor(rand*nRecipesLoaded)` 取子 id，不在 `bScrap` 提示物品集合中时回退为 `86.10`；构造 `ItemRecipeHint` 消耗其最多 10 次循环的 `Math.random()`；第八阶段已补充真实 `RecipeText` 正文生成与携带到随身槽位时自动学习（`ItemRecipeHint.UpdatePossessConditions`）。
  - `12.x`：按 `ParseCampTypes` 从 `camptypes.xml` 克隆 `12.1` 合成 `ItemDef`（子 id、描述、首图、容量、`nTreasureID` 与 5 项基础增益字段），`GetCamp` 的 `Randomize` 消耗 5 次 `Math.random()` 并物化为带 `camp` 属性与 `m_objCond` 修正的 `ItemCamp` 实例；第九阶段已接入营地槽位/列表/条件与营地界面（见第九阶段）。
- **`bNested` 与堆叠（独立实例承载）**：每个生成单元都是独立 `ItemInstance`（不合并计数）；同一组触发按 `nStackLimit` 分批为堆叠批次（对应 `m_vStack`）。`bNested` 从后往前遍历堆叠批次、内层从 i-1 向前尝试放入前面物品的容量框，完全放入则从顶层列表移除并 break，部分放入则带着剩余继续向更早容器尝试（与 AS3 `_loc4_[_loc11_]` 返回值语义一致）。在容器中放置时允许同种物品叠放在既有堆叠组的 `(offsetX, offsetY)` 位置（同位置即同一堆叠组），地面/容器容量放不下时放入 `unplaced` 并明确提示。

### 3. 地块初始地面宝物与搜寻点刷新（`FlxHexTile.UpdateScavengeItems`、`MapUtils.GetVisibleHexes`）
- **触发点**：原版 `MapUtils.GetVisibleHexes` 对每个可见地块调用 `UpdateScavengeItems(objDate, param4)`（`PlayState.UpdateVisibility` 传 `param4=true`）。本移植在 `WorldSession.updateVisibility` 中对可见地块调用 `updateScavengeTile(tile, true)`；玩家在视野内的每次刷新保持该入口，打开/关闭搜寻面板或背包**不会**重掷搜寻池。
- **初始地面宝物（`bScavenged`）**：地块首次可见且未 `bScavenged` 时，用 `GenerateTreasure(nTreasureID, param1=true)` 生成（带内容物与初始随机磨损）并放入该地块地面容器（原版允许列表含 `CAN_FIT_SUB`/`CAN_STACK_PARTIAL` 等，本实现用堆叠 + 直接空位 + 子容器 `allowSub` 放置）；地面容量不足的物品保留为 `unplaced` 并提示/记录，最后设 `bScavenged=true`（离开后重访不再生成）。
- **搜寻点池（`m_vScavengeItems`）**：对应地块级数据 `tileScavenge`（`siteUids` 存站点堆叠首领 uid，实例放在地块 `siteContainer` 中，保持父子不变量；不会出现在普通地面容量框里）：
  - 先**总是**抽取一次门控随机 `gate = rand()`，再判断 `param2==false || !bPassable || 池长度 >= 5(MAX_SCAVENGE_ITEMS) || gate > m_fDMCCoeff` 任一成立则直接返回（不改时间戳）。
  - `lastUpdateHour == null`（首次）：记 `nowHour` 并从 `nScavengeInitialID` 以默认参数 `GenerateTreasure` 生成站点，若当前池长度 `<5` 整批加入 `siteUids`（与源码 `concat(_loc3_)` 一致）；此时 AS3 的小时数 `_loc6_` 为 `NaN`，**不进入**每小时刷新循环。
  - 之后：计算经过小时 `elapsed = now - last`；`<1` 不动；`>=1` 时上限截到 300，`remaining = capped` 执行 `while(remaining > 0)`（**非整数小时向上多执行一次的源码语义**，例如 elapsed 1.25 循环 2 次）：每次 `rand() <= coeff` 就生成 `nScavengeItemsIDPerHour`（默认参数），且仅当池长度 `<5` 时整批 append（未入池的新生成实例安全销毁，不入库存）；循环结束后更新 `lastUpdateHour = now`（即使池已满）。
- **地区系数 `m_fDMCCoeff`**：`DM.m_ptDMC=(57,192)`、`m_nDMCRadius=20`、`DM.m_vDMCHexes=[13]`；非 DMC 地块 `min(1, GetHexDistance((57,192), hex)/20)^2`，`code/index == 13` 地块保持 1。

### 4. 世界地图搜寻交互与结算（`PlayState.PlayerScavenge`、`GUIInventory.ConfirmResponse`、`Encounter.HandleScavengeResponse`、`DM.ApplyEncounter`）
- **入口条件 `bScavenge`**（`PlayState.UpdateStatus`）：`movesLeft > 0`、当前格 `m_vScavengeItems` 非空、双臂未失能（按活跃条件字段 `Crippled` 修饰值 1/2 判定，对应条件 186/187）。满足时 `btnScavenge` 可见，点击或按 `E` 进入搜寻；否则按钮隐藏、按 E 不会伪装进入搜寻（E 在无搜寻点时对应原版 `btnEncounter` 切换，世界遭遇面板仍标记未实现）。
- **`PlayerScavenge` 与教程**：取事件 42；首次（`bScavTut` 为 false）克隆 42 并只覆盖 `m_strImg`/`m_strDesc` 为事件 69（「关于搜刮 II」）的图像和教程文案，随后设 `bScavTut=true`。`bScavTut` 仅存在会话内（FlxSave 偏好持久化差异已记录）。按 `Esc` 关闭面板直接安全返回地图，不掷随机、不移除站点、不花 AP。
- **事件 42 与中间 TYPE_NORMAL 事件（如 1327 上锁库房）**：响应池包含 `nItemsID` 宝物（42/51 等为表 92 → `90.10`「离开」令牌）、玩家递归物品、当前地面物品与已选技能（`91.x`）；事件 42 额外把当前格 `m_vScavengeItems` 站点物品加入可选框（对应 `DM.ApplyEncounter` 第 443-450 行）。响应验证支持 `Ingredient`（`m_vRequiredProps`/`m_vForbidProps` 属性匹配）与 `IsCharged` 充能检查、`PreconditionsOK`（含金钱/前后条件）、物品数量与 `complexity` 最大者及 `chance` 累计随机判定；无命中或全未通过时回退 `m_nNullEnc`（id 1）关闭回地图。
- **`HandleScavengeResponse` 概率预览**：
  - 光照缩放 `_loc6_`：若地块当前时段 `m_vLightLevels[nTimeOfDay]` `< player.MinLightLevel` 则为 `light/MinLightLevel` 否则 1（`MinLightLevel` 取 `stats.fMinLightLevel`，夜视镜装备条件 57 或技能 91.10 条件 57 会将其降到 0.1）。
  - 基础临时概率：`loot = m_fLootChance * scale`，`accident = m_fAccidentChance * (2 - scale)`，`creature = m_fCreatureChance * (2 - scale)`。
  - 遍历搜寻事件的响应：空需求自由响应（如 `=40`）设置默认结果克隆；其余规则 `Validate` 通过且未处理过时，把匹配物品的代理计入 `m_dictUsedItems`（对应规则后写覆盖），把目标 `m_aConditions` 累加进奖励条件列表；若目标**不是** `TYPE_SCAVENGE`（典型为 `90.10` → 42），转普通 `HandleResponse` 提前返回（不扣 AP、不移除站点、不加 99，三条搜寻条按预览规则仍显示或按面板类型显示）；若是 `TYPE_SCAVENGE`，累加其 `fLootChance/fAccidentChance/fCreatureChance`、`vLoot`（原始含 3）与 `vAccidents`。
  - 最后 `loot *= m_fDMCCoeff`、`creature *= m_fDMCCoeff`（`accident` 不乘系数）；**保留 AS3 原样缺陷**：第 521-523 行调用 `RangeCap(...)` 未接收返回值，存储的临时概率不被夹在 0..1（样本中存在 `creature=1.05`、`accident=-0.081`）。预览文本后缀取 `enc.name`（源码第 630 行 `_loc3_.m_strName = this.m_strName`）。
- **实际搜寻（`param2=true`，所选不含 90.10）**：
  - 保底奖励判定：`(nowMs - lastRewardMs) * dmcCoeff > DM.m_fRewardThreshold(4分钟=240000ms)`（时钟用浏览器 `performance.now()`，对应 AS3 `getTimer()`；测试可用 `nowMsOverride` 固定时刻）。保底分支直接以 `GenerateTreasure(true, true)` 生成主宝物表 `vLoot[0]` 与全部 `m_vBonusLoot` 表（原始含 3，空表消耗自身随机序列），重置 `lastRewardMs = nowMs`。
  - 否则事故：`m_vAccidents[0] !== 1` 且 `rand() < accidentChanceTemp` → 从事故池 `m_vAccidents.concat(m_vBonusAccidents)` 按 `floor(rand()*length)` 抽事件克隆作为结果，`lastRewardMs -= 30000ms`。
  - 否则掉落：`DM.Rand(RAND_FLAT) < lootChanceTemp` → `GenerateTreasure(vLoot[0], true)` 与全部 `m_vBonusLoot` 表（`param2=false`），否则 `lastRewardMs -= 30000ms`。
  - 文案规则：有预生成宝物首领时「你发现了一些东西！」（>1 个堆叠首领追加 `\n(查看物品菜单去看看它是什么)`）；无宝物时保留原描述并追加 `\n\n这次什么也没找到。`（事故克隆同样因 `m_vTreasure` 暂为空而追加该句，随后其自身 `nTreasureID` 在 Apply 时再生成）。结果名称统一改为搜寻事件名（第 630 行）。
  - 引怪判定：`rand() < creatureChanceTemp` 时追加 `\n\n你的行动可能警醒了附近的生物！`；由于 AI 生物与 `DM.CreateTension` 未实现，**不生成假生物**，同时在 `unsupportedWorld` 和消息窗明确提示「生物警觉/CreateTension 未模拟」。
  - 追加条件：`m_aConditions` 先保留结果自身条件，再 push 99（「拾荒中」）并 concat 工具加成结果的条件列表。移除地块 `m_vScavengeItems` 中的 `m_objScavLoc`（事件 42 确认时第一个所选 group==103 物品记录的实例引用，按 uid/对象身份匹配而非池序号）。
- **顺序与 AP**：`ConfirmResponse` 先运行 `EndPlayerTurn(0,false)`（小时为 0 → `playerEndTurn(0, weather)` 仅做 `UpdateStatus`/债务夹取），再 `ApplyEncounter` 结果：
  - 条件 99 的 `bPermanent=1`，原版 `PlayerCondition.ApplyConditionEffects` 不把 permanent 条件推入 `aCurrentStates`，但执行 `ApplyEffects` 给 `m_fMovesLeft` 加 `aModifiers`（-1）。本移植据此直接令 `movesLeft += -1` 而不把 99 加入 `conditions` 映射（测试核实 `activeConditionIds` 不含 99 且 AP 净减 1）。其余 `>1` 条件调用 `engine.addCondition`、`<-1` 调用 `removeCondition`。
  - 条件字段效果通用化（`src/wounds.ts`）：按条件 `aFieldNames`/`aModifiers` 派发 `WoundCut`→`CauseWound(0, delta)`、`WoundBruise`→`CauseWound(delta, 0)`、`m_fBloodLeft`/`m_fImmuneLeft`/`m_fPainLeft`→对应生命储备加减；因此事故条件 68（轻微擦伤 0.1）与 621（鼻敏感的免疫/耐痛 -0.15）等也按数据生效，不再硬编码 67/69/75。
  - 工具使用结算（`m_dictUsedItems` 且不在移除列表中的真实实例）：先 `Discharge(uses, hours, hexes)`（临时按 equipped=true 计算 `GetQuantity`，非 `bDegrade` 充能配置从内容物递归找到对应 charge 单位并逐个经安全的 `consumeInstance` 移除；`bDegrade=1` 配置仅第 32 号一项，跳过并明确记录 `unsupported`），`uses>0` 时 `UseDegrade` 扣 `fDegradePerUse`，再 `EquipDegrade(hours)` 扣 `fEquipDegradePerHour*hours`；耐久 `<=0` 时执行 `ReplaceDegradedItem(1)`（先把损坏物子物品安全移到地面，全部移出后才消耗原损坏实例，再把 `vDegradeTreasureIDs[1]` 替换物放到原父容器/地面，放不下保留 `unplaced`——绝不删除带子物品的实例留下孤儿）。
  - 物品移除与奖励生成按 `UpdateEncounterItems` 顺序：移除列表先生成/消耗、构建池与可选响应、最后把 `m_vTreasure`（若尚未生成或首领数为 0 则按 `nTreasureID` 默认参数再生成一次，对应源码第 3438 行）放入当前格地面容器。结果 id 为 1（`m_nNullEnc`）时应用完成后关闭面板回地图（对应 `AppendEncounter` 忽略 id 1 与 `NextEncounter` 空队列）。

### 5. 搜寻界面与操作（`src/scavenge-panel.ts`）
- 使用 `GUIBG.png`（(63,0) 1297×625）、`grpAvailEncounterSlot.Cap` 与 `grpEncounterSlot.Cap` 网格、`txtEncounter`（描述）、`txtEncResponse`（「目前所选的应对行动:\n…」）、`txtEncAvail`/`txtEncResponseLabel`、`btnEncConfirm` 与 `btnEncViewItems`（动态放在文本下方，坐标对应 `GUIValues`）。搜寻事件显示三条 `GUITintBar` 风格条「收获:」（`lootChanceTemp`）、「安全:」（`1-accidentChanceTemp`）、「潜行:」（`1-creatureChanceTemp`），按阈值 `[0,0.25,0.5,0.75,1]` 显示红/橙/黄/绿填充与边框。
- 物品图标与搜寻插图使用 `rawTexture` 按需加载真实 PNG（`rawX2Name` 选择 `x2_` 或原尺寸图标，如 `ItmScavenge*.png`），按 `itemSize` 布局，避免 `dh.imageMap` 对非菜单图只存占位标记而产生红叉。点击物品在可用/已选框之间移动（受容量框位置限制），Space 或确认按钮确认，Esc 返回地图，Q/I 或查看物品按钮打开背包面板（先执行 `CheckAutoCloseEncounter` 等价检查）。

### 6. 自动测试与原版样本对照
- **`test/inventory-invariants.test.mjs`（3 项）**：嵌套容器 `consumeInstance` 原子拒绝（父子/内容物/地面结构逐项快照完全不变）；`removeByDefId` 带无效 uid、`def` 不匹配、含内容物候选时批量/单个拒绝且不回退到同 def 普通物品；地面容器自身不可消耗；指定 uid 移除普通子物品与移除容器后的精确效果；玩家槽位中携带含内容物容器拒绝时不误删地面同名副本；遭遇 `bRemoveUsed`（事件 1950）调用方对含内容物选中实例与失效 uid 均记录 `failedRemovals` 而不回退；所有场景 `checkInvariants() === []`。
- **`test/stage6.test.mjs`（7 项）**：
  1. `search-refresh.json` **13/13 步逐位一致**（含不可见、不可通行、取走、1.5h 不刷、1.25h 双轮、上限 5 后仍更新时间戳、410h 截断 300h）；另验证门控随机 > 系数时不调用生成且消耗 1 次门控随机、门控通过但内层失败时不生成却更新时间戳、300 小时循环恰好 300 次生成尝试。
  2. `search-preview.json` **420/420 行全部一致**（收获/安全/潜行百分比、未截断原始三概率、`bonusLoot`/`bonusAccidents`），加 `reference.json` 的 **32 条 `search/*` 原生样本三概率全部一致**（容差 1e-12）。
  3. `search-drops.json` **25/25 组全部一致**：前 6 表 `[id, n, inside]` 嵌套结构与内层描述精确一致（如 179 罐头装 1 汤、196 瓶装 2 水、506 药瓶 20 片分成两个 10 片堆叠、508 电池包 20 个 10.3）；412 随机容器 12 个样本的物品 id、`wears` 标志与随机耐久值精确一致（通过只控制前两次抽取后统一返回值的方式验证 `m_bDegrades` 磨损公式，不硬编码组件抽取次数）；最后 7 个鉴定表 `id/identified/描述`（含 `strDescAlt` 英文描述）精确一致。全部样本额外验证**实例总数 = 单元总数**（如药瓶 21 个独立实例而非合并计数）。
  4. 世界初始地面宝物在可见格真实生成并放入地面容器、父子不变量成立；移动到相邻有战利品格再往返重访地面物品 uid 集合不变（`bScavenged` 不重掷）；低温设施旁 (20,164) 初始搜寻点生成；E 首次打开事件 42 且显示教程 69 图文，Esc 安全关闭不改搜寻池与 AP。
  5. 真实鼠标点击完整搜寻闭环：点 HUD 搜寻按钮 → 点选 103.x 站点 → 确认进入 TYPE_SCAVENGE 事件并显示三条搜寻条预览 → 固定奖励时钟触发保底掉落 → 验证结果事件、AP 恰好减 1、条件 99 不在活跃条件列表、所选站点从地块池移除、奖励实例进入当前地面容器、再确认返回地图且不变量成立。
  6. 工具与充能：撬棍 23.0 经 `Ingredient` 属性 52 匹配、预览收获概率精确增加 `0.2*dmcCoeff`；双层嵌套装填（34.1 手电 → 33.1 电池包 → 10.3 填装）通过 `IsCharged` 进入可用列表，实际搜寻后 `m_dictUsedItems` 放电消耗 1 个 10.3 单位（含跨层递归查找），耐久按 `UseDegrade(0) + EquipDegrade(0.0001/h)` 减少 0.0001；低耐久撬棍触发 `ReplaceDegradedItem` 替换后原实例移除且无孤儿。
  7. 事故与分支安全：固定随机序列命中事件 103（条件 67+68），同时产生真实切割伤与钝击擦伤（验证通用字段 68 `WoundBruise`）并扣 1 AP；引怪分支显示原版警觉文本并在 `unsupported`/消息中明确 CreateTension 未模拟；1327 为普通事件不显示搜寻条、撬棍打开 63，63（`nItemsID=3`）无 90.10 令牌而 51（`itemsId=92`）有 90.10，选 90.10 返回 42 不花 AP/不移除站点；条件 186 左臂瘫痪与 AP=0 时 `canScavenge=false`、按钮隐藏且按 E 不打开。
- **旧测试适配说明**：实现地块初始地面宝物后，可见地块地面不再恒为空，且初始宝物生成在 `RandomizeEncounters` 之前按原版 StartGame 顺序（`Spawn`→`UpdateVisibility`→`RandomizeEncounters`）消耗随机数。因此把第 3/4/5 阶段中「地面精确等于 `['1.0','16.1']`」的旧断言改为验证这些奖励物品/uid 存在且跨格保持（地面同时允许有地形初始宝物）；第 5 阶段地面容量用例先把地块已有地面物品**真实移动**到另一格容器再测量容量；第 4 阶段确定性天气/触发器流仍阻塞在同一事件 1072（触发器 123「体温开始过低」），触发小时由 17 变为 20（时段变为黄昏 `timeOfDay=4`），注释已说明随机流变化原因。

### 本阶段明确未实现/差异（均已记录或安全处理）
- **堆叠表示与拖拽差异**：宝物生成与自动放置支持同 `(offsetX,offsetY)` 位置的独立实例堆叠（用于原版 `m_vStack` 容量与 `n` 计数复现），但手动拖拽一次仍移动单个实例到非重叠空位，不提供 Shift/整体堆叠合并或拆分 UI。
- **组件与配方提示**：第八阶段起宝物生成/完整 `GetItem` 生成的物品会把 `m_vComponents` 物化为真实部件子实例（参与逆向拆解与组件转移、工具 `UseDegrade` 部件磨损）；直接裸构造（`createInstance`）的测试/调试实例不自动掷部件，需要部件的配方会安全拒绝；`9.x` 配方提示已生成真实 `RecipeText` 并在随身槽位自动学习。（`12.x` 露营地物品在第六阶段曾暂放地面并标注未移植；**第九阶段已改为真实营地发现流程**：未超 `nCampItems` 时写入地块营地列表/可用营地槽并 `RememberCamp` 并显示原版「你找到了一个露营地！」，见第九阶段。）
- **生物引怪**：`m_fCreatureChanceTemp` 命中时保留原版文本提示，但不执行 AI 生物 `m_tilHome` 修改与 `DM.CreateTension` 生物生成（明确消息与 `unsupportedWorld`）。
- **耐久/充能边界**：仅实现搜寻/遭遇使用的 `Discharge`/`UseDegrade`/`EquipDegrade` 与对应 `ReplaceDegradedItem(1)`；`bDegrade=1` 的充能配置放电（仅表 32）跳过并记录；全物品逐时 `TimeDegrade`、回合中装备自动磨损、物品右键使用/开关切换/装填仍未实现（手电 34.1 模型不会自动因时间耗尽而熄灭，除非搜寻工具扣电）。
- **教程偏好与随机细节**：`bScavTut` 只在当前会话记忆（不写 FlxSave）；`UpdateResponseText` 的普通分支预览不消耗原版在预览时也调用的 `Math.random` 平局抽样（用确定性 `roll=0` 计算预览文本，正式确认时才用真实 `Math.random` 走概率分支）。
- **触发器世界遭遇**：`EncounterCheck` 触发的非搜寻世界遭遇仍按第四阶段规则安全阻塞，不会混入搜寻会话。`Crippled` 字段已用于搜寻按钮的手臂失能判定，但肢体残废的移动/战斗行为仍属后续阶段。

## 第七阶段：角色/伤口面板与基础医疗、物品使用与条件时效

### 1. AS3 调用链与数据依据
- **伤口槽物品固定（Socket）**：`GUIInventorySlot.AcceptsItem` 接受 `vEquipSlots` 或 `vUseSlots`；`ReleaseItem`（`GUIInventory.as:2617/2637`）只在目标是 `grpUseSlot`(211) 或 `vUseSlots` 含目标槽时调用 `UseItemNew`，否则走 `SocketItem`。`GUIInventoryWound` 构造时 `bHoldSlot=false`、`m_bCarried=true`、层宽 `m_vStackAllowances=[1]`（`IsSlotDepthFree` 看 `vSocketedItems[0]`），因此绷带/夹板物品的重量计入 `Encumberance`。
  - `GUIInventoryWound.SocketItem` 先 `super.SocketItem`（对 `m_sprOwner` 角色施加匹配该槽的 `aEquipConditions`、加负重、攻击模式），再对**伤口自身** `UpdateEquipConditions(this, item)`（按 `m_nStacked` 层数对伤口 `ApplyConditionEffects`），随后 `UpdateImage`/`ValidateStats`；`UnSocketItem` 先移除角色侧条件再移除伤口侧条件。本移植在 `InventorySystem` 中把伤口槽作为 `slots` 的独立条目（槽号 100–116、深度 0、容量 1）存储真实 `ItemInstance`，通过 `onWoundSlotEquipChange` 回调同步伤口条件包，两个方向严格对称。
  - 装备条件经 `PlayerCondition.ApplyEffects` 写入 `GUIInventoryWound` 字段（`PlayerCondition.as:323-356`）：
    - `Bandaged`（条件 160，修饰 1）：getter 恒 0，setter `param==1` → `m_bStaunched`（加为 1 置 true，减为 -1 置 false）。
    - `Splinted`（条件 206，修饰 1）：同理置 `m_bSplinted`。
    - `Infected`（条件 161，修饰 0.01，`bPermanent=1`）：仅当 `m_fCutSeverity>0` 时把 `m_fInfectRate` 设为当前值+0.01（`Infected` getter 返回感染率故 `+=` 等价加 0.01）；脏布 4.0 包扎时加 +0.01 感染，脱下不再移除（永久一次性）。
    - `Disinfected`（条件 162/164，修饰 0.5/0.95）：`m_fInfectRate *= (1 - 参数)`（如 0.2 → 0.1 / 0.01）。
    - `ApplyCutDamage`/`ApplyBluntDamage`（如条件 414/415 箭头拔出伤害）：在**该伤口部位**调用 `Damage(0, p, 0, "", "", false)` / `Damage(p, 0, 0, ...)`，不随机重选部位、不因 `param6=false` 再扯掉当前固定物。
  - 典型数据：`4.2` 干净布 `vEquipSlots` 含 100,101,102,104..109,111,112,114,115（不含 4 个纯骨部位 103/110/113/116）与 `100=160` 等条件，`fEquipDegradePerHour=0.025`；`4.0` 脏布同上再加 `=161` 感染；`22.0` 自制夹板 `vEquipSlots` 含 103/110/113/116 与 `=206` 夹板条件；`98.1` 水 `vUseSlots` 含 211 与 14 个非骨部位（`211=36` 喝水 -4 水债，部位槽 `=162` 消毒 50%，`fDegradePerUse=1`）；`98.2` 脏水部位为 `=161` 感染 +0.01。

- **物品使用 `UseItemNew` 与消耗链（`GUIInventory.as:2705-2722`、`GUIInventorySlot.UseItem`/`GUIInventoryWound.UseItem`）**：
  - `ListUsableItems`（`GUIInventory.as:2136`）：若物品自身被槽 `AcceptsItem` 且 `IsCharged(1,0,0)` 则只返回 `[自身]`；否则按递归子物 `GetItems()` 在前、自身在后的顺序筛出满足条件的内部组件。
  - 目标槽的 `UseItem`：伤口槽先对**伤口**执行槽号匹配（`slot=0`/空为通配或 `==部位槽`）的 `aUseConditions` → `ApplyConditionEffects(伤口)`；随后 `super.UseItem` 对**角色**执行严格 `_loc2_[0]==nSlotIndex`（不含通配）的正加负减条件。因此水 98.1 用在部位 104 只消毒部位 104，不会触发 `211=36` 喝水；用在槽 211 则只喝水 -4 水债，不清洗伤口。
  - 每个使用单元按顺序执行 `UseItem` → `UseDegrade()`（`fDurability -= fDegradePerUse`，最低 0）→ `Discharge(1,0,0)`（按充能表 `perUse` 扣除内部充能子物，非自耗型），耐久归零者收集进 `vDegradeCleanup` 在最后统一 `ReplaceDegradedItem(1, prop82)`：查 `vDegradeTreasureIDs[1]`（如 98.1/55.3/55.4 为表 3 `0.0x0.0x0` 生成 0 个实例）并把原内容物安全移出（原版 `GetDegradedItems` 把 `vItems` 追加到替换物重放；本实现先把子物移到当前地面、放不下转受管 `unplaced`，绝不随父物删除或留孤儿），替换物依次尝试原槽（仅空位 `CAN_SOCKET` 不强换）→ 原父容器 → 地面 → `unplaced`。
  - 使用限制严格前置检查（`preflightUse`）：死亡、无效 uid、地面/搜寻容器根、非 211/伤口槽或目标不在 `vUseSlots`、充能不足（`not-charged`）、`bDegrade=1` 充能放电未实现、`q<0` 反向充能、自耗型放电、充能子物含内容物无法安全移除、角色侧 `aUseConditions` 及其 `vIDNext`/阈值链中的条件含未实现字段或 `aEffects` 方法——**任一命中都在改状态前拒绝**，不改物品、耐久、伤口或条件。

- **条件引擎 `PlayerCondition`（`PlayerCondition.as:216-365` 与 `Player.AddCondition`）**：
  - `m_nStacked` 每次 Add 加 1；`ApplyEffects` 仅在 `m_nStacked==1 || bStackable` 时运行（非堆叠条件叠到 2 层**不会重复施加属性加成**，如连吃两颗 55.3 只 `m_fPainLeft` +0.25 一次）；`bResetTimer`（XML `bResetTimer`）或首次进入非永久条件时把 `m_objDate` 设为当前游戏时间。`m_nStacked` 递减**总是发生并写回**，仅在降到 0 或 `bStackable` 时执行反向 `ApplyEffects(false)`（含 `bRemoveAll` 先压到 1 再减的逻辑与反向移除阈值分支 `m_nStacked == th-1` 的符号反转规则）。
  - **`bPermanent=1` 一次性条件**（如 36 喝水、67/69/75 创伤触发、161/162/164 消毒、99 搜寻中）：只执行一次 `ApplyEffects(true)`，**不进入 `aCurrentStates`**（故 `HasCondition` 为 false、后续 Remove 找不到实例不反向撤销一次性效果，也不在 `activeConditionIds`/`state.conditions` 中出现）。条件 99 的 `m_fMovesLeft=-1` 现在走通用字段效果扣 1 AP，删掉了搜寻模块中的特判（搜寻测试同步保持 AP-1 与 `activeConditionIds` 不含 99）。67/69/75 每次事件触发都会真实致伤而不再被残留计数抑制（第 2–5 阶段相关断言已按 XML `bPermanent` 与 AS3 行为更正，并顺带接入衣物条件 19/20/37 等 `ArmorWound` 减伤与衣物磨损）。
  - `PlayerCondition.Update`（`Creature.EndTurn` 在 `hours>0` 时先更新所有 `aCurrentStates` 条件，再移除 106、再跑各伤口 `EndTurn`；`GUIInventoryWound.EndTurn` 开头同样先跑伤口条件 `Update`）：到达 `fDuration` 小时后堆叠型逐层退、非堆叠型把层数归 1 后移除，再遍历 `m_vIDNext`（过滤掉 0）用 `Math.random() < m_vChanceNext[idx]` 判定加正/减负条件，`idx` 仅在 `chanceNext.length > idx+1` 时前进（对应 77 中毒 `idNext` 3 项共用 `chanceNext=['1']` 首项 1 的原版语义，`poison24` 样本精确复现）。伤口自身非永久条件（如嵌物条件 417）也按同样计时器在部位 `EndTurn` 推进。
  - 字段与效果覆盖：
    - 角色立即数值字段：`WoundCut`/`WoundBruise`（`CauseWound`）、`CleanAndDress`（条件 552：清该部位或全部部位的旧固定物、割伤清零→清空流血/感染后恢复原割伤、对 `blunt>=fractureMin` 部位自动创建 `22.0` 夹板装上；原版 `UnSocketItem` 返回值未引用的绷带会被 GC，本移植把旧固定物放入受管 `unplaced` 列表保留实例可追溯）、`m_fBloodLeft`/`m_fImmuneLeft`/`m_fPainLeft`（直接加减 `vitals`）、`fFoodDebt`/`fWaterDebt`/`fSleepDebt`/`fCoreTemp`（直接加减债务/体温，回合末再按原版夹 ≥0）、`m_fBloodLeftBase`/`m_fImmuneLeftBase`/`m_fPainLeftBase`（存入 `vitalsBase` 并用于 `UpdateStatus` 血/痛/免疫比例阈值与 `EndTurn` 血/免疫恢复及上限）、`m_fMovesLeft`（世界 `movesLeft`）、`Money`、`m_fMorale` 数值累加；纯属性字段交给 `computePlayerStats` 不重复应用（也不会误报未建模）。不存在于 AS3 `Creature` 的字段名（如 `m_fPain`、`Infected`、`Disinfected`、`Bandaged`、`fFatigueModifier` 等）按 `hasOwnProperty` 为 false 精确忽略。
    - `aEffects` 方法：`SetImmunity`（维护 `m_vImmunities` 列表，添加/移除时正负号按 `param2` 取反；`Player.AddCondition` 对免疫列表中的条件直接返回，如纳米箱 64 的 `SetImmunity=40,48,198,303` 在 6h 内阻止这些疾病添加、6h 到期移除免疫）、`ChainCondition`（按正负号加/减条件，移除时正负反转）、`ArmorWound`（修改对应部位 `m_fCutArmor`/`m_fBluntArmor`）。其余 XML 中出现的效果方法（`AddItemGround`、`TriggerEncounter`/`SetPlayerCondition`/`PassTime`/`EndGame` 等）在非使用路径只记一次未支持说明并安全跳过，在物品 `UseItemNew` 预检中直接阻止使用。
  - 新撕裂伤口时旧固定物：AS3 `Damage` 在 `param2>0` 且 `param6=true` 且伤口有 `SocketedItem()` 时调用 `UnSocketItem(true)` 且忽略返回值（原版即丢弃旧绷带）；本移植同样把固定物从伤口槽移除并反转 `Bandaged`/`Splinted`，但**不销毁物品实例**而是放入受管 `unplaced` 溢出列表并给出提示（差异明确说明，绝不留下无位置孤儿实例）。

### 2. 面板与交互（`src/inventory-panel.ts`、`src/world-screen.ts`）
- 角色/健康面板（`PANEL_HEALTH`）继续保留原地面网格/槽 20,21,22/身体图/伤口叠图/条件列表与医疗条；新增：
  - **17 个部位槽目标**：原版 17 个 `GUIInventoryWound` 的 `btnSlot` 都位于 `GUIInventory.Body` 同一张全身画布靠逐像素 alpha 命中；本移植使用按身体轮廓划分的 **17 个互不重叠部位子矩形**（100–116 全部在 `woundSlots` 快照中提供），使未受伤部位也能稳定点选与接受拖放（界面命中近似差异已记录）。
  - **点选部位**：左键点击未拖动的部位选择 `selectedWoundId`（拖放医疗物品到部位也会选中该部位）；右侧面板显示选中部位名称/槽号、切割/擦伤/流血/感染/疼痛三位小数、止血/固定状态与当前固定物名称，以及由真实引擎判定可执行的按钮（`取下 <固定物>`、`用于伤口: <清洗/消毒物>`（仅 `vUseSlots` 支持该部位且预检通过）与 `服用/全身: <物品>`（槽 211 可用））。
  - **拖放**：拖到部位时若物品 `vUseSlots` 含该部位 → 走 `useItemNew(uid, woundId)`（清洗/消毒并消耗）；否则走 `dressWound(uid, woundId)`（`moveToSlot` 支持已占用槽替换并把旧固定物安全放回来源或失败完整回滚）。拖拽虚影 tint 用 `preflightUse`/`fitSocketSlot` 实时判绿/红。伤口槽上的固定物图标绘制在部位中央并加入 `meta.items`，可像普通物品一样拖动卸下或查看 Tooltip。
  - **右键原版上下文菜单**：右键物品不再直接放下，而是按 `GUIInventory.as:1095-1130` 打开上下文菜单（贴图 `btn_context_use_up.png` / `btn_context_take_up.png`）：仅当 `ListUsableItems(item, grpUseSlot)` 非空（`canUseItemOnSlot(uid, 211)`）显示 **Use** 按钮（点击执行槽 211 `UseItemNew`），**Take** 按钮执行原版 Take/Drop 逻辑（地面→自动装备，携带/伤口上→放回地面并移除穿戴条件）。Delete/Craft 菜单按钮未实现不伪造。修复了点击上下文按钮/医疗按钮后 `pointerUp` 误触部位选择的穿透问题（`consumedPress`）。
  - 右键不再触发世界左侧按钮或浏览器默认菜单；死亡时显示明确提示并阻止继续医疗/移动/搜寻/回合。

### 3. 死亡安全处理
- 添加 `bFatal=1` 条件时按 AS3 `Alive=false` 标记玩家死亡（原版由 `m_bKillQueue` 在 `EndTurn` 调 `KillCreature`，本移植立即置 `alive=false` 并给出明确中文提示，`deathReason` 与 `unsupported` 记录）。由于原版 `KillCreature` 尸体结算、`PlayState.CheckPlayerDeath` 淡出与 `EndGame` 游戏结束画面**尚未移植**，本移植安全阻断后续世界移动、回合推进（日期不变）、搜寻与医疗物品使用（`reason:'dead'`），绝不伪装继续正常存活游玩。`Crippled` 手臂失能条件继续驱动 `canScavenge` 禁用手臂判断；`Crippled` 的手持物掉落/腿部移动力、`Asleep` 睡眠状态与 `KnockDown` 添加 143/147 已在第九阶段接入睡眠链路；完整倒地战斗行为未建模（`AddRecipe` 配方学习已在第八阶段实现）。

### 4. 衣物减伤与伤口装备磨损
- 因支持 `ArmorWound`，角色穿着的衣物条件（19 浅色T恤 `bluntArmor=0.01` 等、37 厚衬衫等）真实写入部位 `m_fCutArmor/m_fBluntArmor`，并在 `GUIInventoryWound.Damage` 中按原版公式减伤（`cutArmor<1` 不减切割，`cutArmor>=1` 按穿透比折算、`bluntArmor` 直接抵扣钝伤、`DefDmgMult` 默认 1），并对重叠装备槽 `m_nSlotOverlap` 物品触发 `EquipDegrade` 磨损/损坏替换。开场测试原先未计入 T 恤钝伤减免，现已改为按目标部位实际 `bluntArmor` 精确验证（如 `0.3-0.01=0.29`）。

### 5. 自动测试与原版样本对照（`test/stage7.test.mjs`，8 项）
1. **`reference.json` 医疗与条件样本**：复刻 `tools/pixi/parity/events.as.inc:608-652,771-778` 探针，**23 项全部一致**（误差 `<1e-9`，布尔精确）：`condition/{36,86,405,48,77,171,82}`（7）、`cut`、`dressing`、`wash`、`antibiotic`（`false`）、`use/{98.2,98.1,101.6,101.13,101.8,101.12,55.3,55.4}`（8）、`afterHour`（`[1,false]`：原生捕获时 429 的 `0.05,0.2` 两次 `vIDNext` 判定都未中，测试用固定 0.5 落点复现该分支，并在注释与探针记录 RNG 依赖）、`poison24`（`[false,true,true,true]`，`rng=0` 命中所有 `chance=1` 判定为确定性）、`armBlow`（`[0.75,0,0.2475]`）与 `armSplint`（`[true,0.17,0.68625]`：技能 91.1 与真实条件 72 `m_fHealPerHourMod+0.03` 共同得到 `HealPerHour=0.17`，非伪造参数）。
2. **`medical.json` 三组 6 小时演化**：`untreated`/`washed`（98.1 条件 162 把 0.1 感染降至 0.05）/`dressed`（4.2 装备使 `staunched=true`、6 小时不失血）各 `0..6` 小时共 **21 行全部在 `<1e-12` 误差内一致**（仅调单部位 `endTurnOne`，与探针注释一致不混全身回血）。
3. **止痛药**：干净条件探针验证精确 `m_fPainLeft` 算术（0.2→0.45→t2h 0.45→第二颗叠层到 2 不加成且计时重置 4h→4h 后 171 移除 -0.25 并转换 172 +0.12 得 0.32→再过 1h 172 移除回到 0.2），并用真实 `UseItemNew` 独立实例消耗与世界回合验证层数、计时器与世界 `EndTurn` 171→172 到期转换。
4. **抗生素与纳米箱**：55.4 移除 40/48 并施加 12h 的 82（843 永久标记不进 `activeConditionIds`）；94.0 无 94.1 充能时 `not-charged` 拒绝且零状态改变，装入嵌套 94.1 后成功使用（扣内部 94.1、箱自身耐久 1→0.95、加 64 提升 `HealPerHour` +0.1、赋予 40/48/198/303 免疫且期间拒绝添加 48），6h 后 64 到期移除免疫并还原治疗加成。
5. **清洗与口服分离**：98.1 用于伤口 104 感染减半、水债不变、消耗该 uid 且不生成表 3 空白幻影物品、净实例数恰好减 1；槽 211 口服水债 -4 且不改变伤口感染；98.2 脏水用于伤口按 161 加 +0.01 感染；骨槽 103 错用 `slot-reject` 与无效 uid 失败前后物品快照逐字节一致。
6. **UI 健康面板交互**：17 部位目标注册、点击选 103/104、`4.2` 拖放至 104 装备止血并隐藏流血图、右键固定物出上下文菜单 `take` 取下到地面并反转 `staunched`/条件 160（含角色侧不可见 160 移除）、再次拖放后点 `undress` 操作按钮卸下、拖 98.1 水清洗消耗实例、非用品 22.0 右键菜单只有 Take、55.3 右键菜单点 Use 消耗并加 171。
7. **夹板与新伤脱绷带**：22.0 放胸部 104 拒绝无变化、放骨槽 103 成功 `splinted=true` 且 `EndTurn` 不消耗骨折随机 roll 正常愈合；卸下后用 `rng=0.01` 精确验证未夹板骨折 `DM.Rand(RAND_MID)` 惩罚公式与恰好 1 次随机调用；重新包扎后再受切割伤按原版扯掉固定物并安全保留在 `unplaced`（不孤儿）。
8. **死亡阻断与失败原子性**：非致命用前快照在无效 uid/无效槽使用后完全不变；致命条件 194 触发 `alive=false` 并记录 EndGame 未实现说明，随后结束回合日期不推进、搜寻关闭、药品使用返回 `dead` 且不消耗。

### 6. 本阶段明确未实现/差异汇总（安全阻止或如实记录）
- **充能与耐久**：`UseItemNew` 中 `bDegrade=1` 充能配置放电（XML 仅 CP 32）与 `q<0` 反向充能、`Discharge` 自耗型在预检直接拒绝使用；`m_vComponents` 部件未独立建模（只处理内容物与充能子物）；非伤口槽装备与可见格地面/营地物品的逐时 `TimeDegrade`/回合 `EquipDegrade` 与按小时放电 `Discharge(0, hours, 0)` 已在第九阶段实现（其中 `bDegrade=1` 按耐久计量的电池放电替换仍按原有限制跳过并记录 `unsupported`）。组件模型见第八阶段（已物化的部件参与 `UseDegrade` 部件磨损与制作组件转移；医疗 `replaceDegradedInstance` 对损坏物部件迁移到地面保留，与原版 `GetDegradedItems` 部件替换宝物细节略有差异）。
- **医疗与身体复杂状态**：未实现战斗包扎/手术界面、`CleanAndDress` 之外的嵌物手术流程（嵌物条件 417/418 的计时转换本身按通用条件引擎支持）、`Crippled` 持物掉落与腿部行为、`KnockDown`/`Asleep` 复杂状态、物品右键 Delete/旋转/开关切换（`ChangeMode`）与堆叠合并/拆分（右键 `Craft` 制作入口在物品面板未单独开放，制作面板内已支持完整交互）；手动拖拽仍未做堆叠合并。
- **一次性使用条件与死亡**：`AddCondition` 的 `m_bCondQueue` 初始队列主要发生在原版新游戏初始化阶段，本引擎在角色创建后直接结算（非初始队列净额排序差异已在简单加/减顺序上一致）；死亡只做安全阻断，未移植 `KillCreature` 尸体生成与 `EndGame` 画面。
- **持久化与界面**：伤口槽固定物在 `FlxSave` 存档读写未实现（刷新即新开局）；部位命中框为互不重叠解剖子矩形而非原版逐像素 `pixelsOverlapPoint`；上下文菜单贴图加载中短暂用占位矩形回退、无原版 Tooltip 文案位置细节；药品对部位使用成功的提示为移植版清晰中文提示而非原版虚构固定文案。

## 已知差异（汇总）
1. 数据加载 POST→GET、并发上限 16、非菜单贴图释放；JSON/文本渲染近似；音效表未移植；`FlxSave`→`localStorage`。本轮修正 XML 行提取只读取 `<database>` 下直接 `<table>`。
2. 仅 1360×768；分辨率/全屏/过滤/拉伸未实现。
3. 技能选择：稳定排序非 Flash 不稳定 tie 顺序；MOUSE_TAKE 点击移动，无右键/旋转/拖拽/F1；`bUnspentNotify` 一次警告照源码不复位。
4. 遭遇：无 FlxG.fade/cueSkillSelect；遭遇画面重建而非原版同一对象更新（状态一致）；物品响应池现在基于真实实例（`inventory:uid`/`ground:uid` 键，克隆显示物品仍以 id 选中）；第三阶段开场评估时 `bHexBased` 尚未判定（世界地图阶段才按真实地形评估剩余触发器）。
5. 世界地图：地图/天气/`RandomizeEncounters` 在移植版于“离开设施打开世界地图”时生成，而原版在 StartGame 选技能期间先随机化地形/天气/商店/触发器；因此随机地形、天气、me_ 位置的具体随机序列与原版同种子运行不同（算法、权重、公式、调用结构按源码）。`RestockShops`、AI 生物与真实遭遇结算未执行，故触发器的世界遭遇被阻止而非继续。
6. 世界地图界面为像素/文本近似；消息日志保留由事件/伤口条件产生的致伤消息（如「你的 左下臂 被 抓伤.」），再追加「游戏开始.」与限制说明（仍不重建开场技能/事件的全部历史消息）；天气图标与字体等按原图裁切；`CenterCamera` 在偶数行中心的可见环受源码非整数下标怪癖影响而保持原样。
7. 物品/伤口界面：为原图+GUI 坐标近似（普通物品命中用 alpha 边界矩形，健康面板 17 部位槽因原版共享全身画布逐像素判定而采用互不重叠部位子矩形近似，非逐像素 `pixelsOverlapPoint`）、面板每次状态变化重建而非原版单一显示对象；右键菜单实现 Use/Take（Delete/Craft/Pad 未实现）、双击 TakeDrop；衣物 `ArmorWound` 减伤与受击磨损已接入，但堆叠合并/旋转、复杂手术、战斗治疗与 EndGame 死亡结算画面仍未实现；残废/倒地复杂行为未完整建模。
8. 随机工具测试通过替换 `Math.random` 固定序列/种子，只证明算法分支与调用顺序，不证明原版 Flash 随机分布。
9. 第六阶段：地图生成时机差异（第 5 条）使本地图的随机地形/触发器序列仍非原版同种子序列，但搜寻概率、刷新、宝物表抽样与伤口演化算法本身已与原生样本精确对照；搜寻交互在响应框中使用点击移动而非原版拖放；奖励时钟用浏览器 `performance.now()` 对应 `getTimer()`。

## 未验证清单
- 与原版 SWF/Flash Player 的逐像素/逐字比较、制作组/帮助黑底观感、错误文案精确值（世界地图/背包布局已对照 `map2.json`/`bag.json` 坐标与截图结构，但未做逐像素差异度量）。
- 非 1360×768、缩放/全屏/过滤/拉伸/偏好分辨率；WASD/方向键镜头平移与消息滚轮。
- MOD 加载；24 表其余 `ParseXxx` 规则对象与 `UpdateTemplateItems` 改写。
- `RandomSkills` 缺陷移除在 Flash 中的视觉残影；技能/缺陷图标原始格子排列。
- `bHexBased`/日期/位置触发器在完整游戏中的全部真实组合；多触发器同时命中队列（当前聚合报告/阻塞，不打开事件队列）；世界遭遇（战斗/搜寻/剧情）与存档读档。
- 压力测试下的 Flash 帧率/输入手感；大雨/雪粒子与音效；条件持续期（nDuration/Next）到期转换与死亡结算。
- 世界地图偶数行中心 `GetHexRing` 非整数下标行为在 Flash 播放器中的实际表现（本移植按 AS3 语义推导并以代码与参考可见性样本验证）；未在真实 Flash 环境中实拍确认。
- 物品拖拽的逐像素 alpha 命中（`pixelsOverlapPoint`）与光标视觉；物品容量/穿卸/交换行为已按 AS3 与数据路径测试，但未与真实 Flash 逐帧对照拖拽手感；宝物生成堆叠已按实例同位置复现，但手动拖拽堆叠合并未实现；地面容器内物品不在世界面板展开查看（搜寻面板不嵌套显示地面容器内容物）。
- 伤口：已对照 `actions.json` 初始伤口与 1 小时数值逐位一致；未实拍对比 Flash 的伤口图像叠加、疼痛 alpha、镜像与身体槽位精度，也未验证包扎/夹板/手术治疗与残废/倒地表现（未实现）。
- 真实浏览器音频策略与音效。

## 第八阶段：制作/配方基础闭环与工具/材料/组件/失败原子性

### 1. 原版数据与调用链依据
- **数据解析（`src/game-data.ts`）**：按 `DataHandler.ParseRecipes`（`DataHandler.as:1913-2057`）从 `recipes.xml` 解析全部 **105 个配方**：`m_strName = strType + " - " + strName`、`strTools`/`strConsumed`（`数量x材料ID` 以 `+` 分隔，映射为保持插入顺序的 `Map<ingredientId, count>`，重复键覆盖值）、`strDestroyed`（逗号分隔的纯材料 ID，非 `数量xID`）、`nTreasureID`、`nTempTreasureID`（`m_bOutputTemp = nTempTreasureID != 3`）、`fHours`、`nReverse`（0 `REVERSE_FALSE` / 1 `REVERSE_TRUE` / 2 `REVERSE_TOOLS`）、`nHiddenID`、`bIdentify`、`bTransferComponents`、`vAlsoTry`、`bDegradeOutput`、`bScrap`、`complexity`（工具数量之和 + 消耗数量之和）。`m_vRecipesSorted` 先按 `nID` 升序（`m_vRecipes[id-1]`）再按 `complexity` **降序**稳定排序（`CompareRecipe`）。材料属性匹配严格按 `Ingredient.ItemMatches`（`m_vRequiredProps` 全部存在、`m_vForbidProps` 均不存在；材料 XML 中 `&amp;` 由加载解析器还原为 `&`）。
- **核心配方匹配（`src/crafting.ts` `RecipeValidator.validate`）**：逐行对照 `Recipe.as:151-330` `Validate(param1, param2, param3, param4)`：
  - `PreSortItems` / `CompareItemsByPrice`：估值 `m_objProxy.GetTotalValue(false)`（`monetaryValue` 或已鉴定 `monetaryValueAlt` × 耐久）+ `bSocketed` 加 1000 + 不在槽 205 加 1000 + 已鉴定加 10 + `m_nUsefulness = vUseSlots.length + vEquipSlots.length` × 100，**升序**排序。
  - 消耗循环与工具循环：每种材料内层扫描游标 `_loc15_` 在该材料的所有单元间**连续推进不重置**（只换材料键才归零），跳过已在 `param4` 中的实例；消耗材料只检查 `ItemMatches` 并记录最低消耗耐久 `_loc6_`（`minDur`）；工具还要求 `m_objProxy.IsCharged(1,0,0)`。
  - 复杂度归零提前返回：表选择 `(!param2 && m_bOutputTemp) ? m_nOutputTemp : m_nOutput`，`GenerateTreasure(false,false,m_bIdentify)`；`bDegradeOutput=1` 时输出及堆叠成员的耐久设为最低消耗材料耐久；`param2=false` 工具分支返回「剩余工具预览克隆 + 产物」并附损坏工具替换预览，消耗分支提前返回只返回产物；`param2=true` 工具分支返回「产物 + 损坏工具替换预览」。**保留原版 `_loc12_`（损坏工具替换向量）是赋值而非累加的源码行为**。
  - 工具预览模拟：在克隆上模拟 `Discharge(1,0,0)` 与 `UseDegrade()`（部件递归磨损后自身扣 `fDegradePerUse`、下限 0）计算模拟耐久；模拟耐久 ≤ 0 时调用 `GetDegradedItems(1)`（部件模拟耐久 > 0 则 `Clone()` 部件并**精确消耗 `Clone` 的 `GetItem` 随机序列**，否则抽取部件自身的 `vDegradeTreasureIDs[1]` 替换宝物），否则加入剩余工具预览（排除已进消耗列表者）。
  - 失败回退：首次失败无条件缓存 `m_vTreasure = GetTreasure(m_nOutput).GenerateTreasure()`（默认 `param3=false`，缓存每引擎独立，缓存后再次失败不重复消耗这段随机），随后 `param4.length = 0`（同步清空辅助去重集合）；当 `m_nReverse != 0 && _loc14_ <= 0`（`_loc14_` 仅在 `REVERSE_TOOLS` 时累加工具需求数量）时按缓存首领 `IDString` 匹配输入物品：置 `m_bReverseTemp = true`、把该物品推入 `param4`（作为被拆解消耗物）、输出其 `m_vComponents` 克隆（`param2=false` 时前附 `_loc13_` 逆向工具克隆），否则返回空向量。

### 2. 材料池、界面状态机与配方学习（`CraftSession`）
- **可用材料来源（`UpdateCraftingItems`）**：身上 16 个随身槽位物品及递归内容物、当前格地面容器物品及递归内容物、技能槽物品（对应 `91.x` 已学技能，如捕猎技能 `91.11`、战斗技能 `91.3/91.16`）、以及**虚拟阳光 `25.5`**（天气 `bOvercast == false` 且 `timeOfDay > 0 && timeOfDay < 3` 时加入池，仅作为虚拟工具候选、从不生成到地面物品栏）。排除属性 76（`ignore in crafting screen`）的物品。**第九阶段已把营地来源 `sprPlayer.GetCamp().GetItems()`（当前营地内递归内容物，不含营地容器本身）加入材料池**，快照 `campSourceIncluded=true`，删除了原先的营地未移植提示。
- **代理暂存与实例身份**：与原版 `Clone(false)` + `m_objProxy` 一致，加入材料区 205 的物品**只登记引用候选**，真实 `ItemInstance` 在确认前保留在原地（地面格/身上槽位/背包容器内，穿着的装备不提前脱下）；205 中占位与碰撞按 93.6 容量框（660×220，格式 17）的 20px 步进计算。移出 205（拖回可用区/右键放回/拖出 205）只是取消暂存，不改变真实物品位置。可用材料视图 210 按 `m_nSize` 降序排布在 10 个 `93.8` 页（400×580）上并排除已暂存项，支持 `btnPrevCraft/btnNextCraft` 翻页。
- **`CheckRecipe` 自动匹配**：材料变化时对 `m_vRecipesSorted` 中每个配方运行 `Validate(param2=false)`（干跑宝物抽取消耗与真实 `GenerateTreasure` 完全一致的随机序列，但**不往 `inv.items` 塞临时预览实例**），每个匹配配方占一个 `93.7` 产物页（最多 10 页），并调用 `sprPlayer.AddRecipe = m_nID`（即 `learnRecipe`）自动学习；`SetYieldItems` 切换页时对非工具预览的新产物执行 `TestItemsFitGroundCamp`（第九阶段起同时检查地面容器与当前营地容器），放不下则置原版提示 `"地面/营地空间不足，无法摆放."` 并禁用确认按钮。
- **配方学习（`Player.set AddRecipe`）**：`nHiddenID > 0` 递归重定向到隐藏配方 ID（带防环）；不重复添加；`m_vKnownRecipes` 按 `m_strName` 字典序排列。已知配方来源：① `CheckRecipe` 成功匹配自动学习；② 携带配方提示物品 `9.x` 到随身槽位（或随身容器内）时 `ItemRecipeHint.UpdatePossessConditions` 学习其 `m_objRecipe.m_nID`，且 `9.x` 描述附带真实 `RecipeText`；③ 条件字段 `AddRecipe` 现在通过 `applyCreatureField` 调用 `learnRecipe`（整数截断、正 ID），不再记 `unsupported`（角色基础条件 819–822「基本配方 1–4」因此在开局即真实授予 34 个基础配方；同时按 `ParseRecipes` 在 `game-data.ts` 预生成了全部 `bScrap` 对应的 `9.<id>` 提示物品 `ItemDef` 克隆）（第 3/4 阶段相关断言已同步改为 `unsupported` 仅剩 `bHexBased` 一条）。
- **快速配方列表（`ShowQuickRecipes`/`QuickRecipe`）**：按已知配方列表分页（每页最多 `QuickRecipe.size.y = 21` 个，上一页/下一页按钮按边界显示/隐藏），悬停显示工具+材料 `RecipeText`；点击行后清理旧产物预览、保留 205 现有材料，以「未进 205 的可用材料 + 205 材料」排除属性 81（`ignore in quick recipes`）后 `PreSortItems` 排序，先 `Validate(目标配方)` 失败再按 `vAlsoTry` 顺序尝试 `id > 0` 的备选配方；成功后自动把匹配的工具（先）和消耗品（后）放入 205（放不下则跳过，与原版 `AddItemToCapBox` 行为一致），并把产物放入第 0 产物页显示，`objCurrentRecipe` 指向最终匹配到的配方（因此可能指向 `vAlsoTry` 备选配方，与原版一致）。
- **`UpdateCraftButton` 精确文案与按钮状态**：
  - `m_fMovesLeft <= 0` → `"没有足够的行动点制造."`；战斗格 → `"对战中不能制造.
"`（战斗未移植当前恒假）；商店格 → `"商店中不能制造.
"`（商店未移植当前恒假）；条件 188 → `"双手骨折不能制造.
"`；`objCurrentRecipe == null` → `"替换上方需制作的物品."`（此分支 `txtCraftMoves` 不可见，其余禁用分支可见）；地面放不下 → `"地面/营地空间不足，无法摆放."`。额外安全阻断：玩家死亡时显示 `"角色已死亡，无法制造."`，世界存在未结算阻塞遭遇（`world.blocked`）时显示未结算遭遇提示并禁止确认。
  - 可确认时 `txtCraYield` 显示 `recipe.m_strName`（逆向时追加 `" (reversed)"`），确认按钮显示、清空按钮隐藏；确认后切到清空按钮（`btnCraftClear`）显示并禁用确认，产物区保留非幽灵产物图标（真实产物实例已放地面），再按空格或点清空按钮执行 `ClearCraftYield` 并对剩余 205 材料重新 `CheckRecipe`。

### 3. `ConfirmCraft` 结算、工具保留/消耗、部件与原子性
- **入口校验**：仅当 `buttons().confirmAlive` 为真（AP > 0、无 188、有当前配方、地面空间预检通过、非死亡、无阻塞遭遇且当前产物为预览态）才执行；执行前再做内部预检。
- **双阶段事务与回滚**：先捕获 `inv.captureState()` 与引擎 `captureMedicalState()`（条件、生命、消息、未实现列表等）和 `movesLeft`，再运行 `Validate(param2=true, materialize=true)` 物化新产物。随后对工具放电目标做原子预检（`bDegrade=1` 配置、`q<=0` 之外不允许非整数异常、自耗放电、含内容物/部件的电池不可移除均整体拒绝）。`bTransferComponents` 若消耗材料缺少已生成的部件记录（例如裸 `createInstance` 生成的火把），因为原版此时会把已消耗代理塞入 `m_vComponents`（悬空引用缺陷），本移植**安全原子拒绝**并记录 `components-missing`，完整恢复快照，**不消耗材料、不改耐久、不扣 AP，且不残留任何已物化的预览产物**（测试断言回滚后 `inventory.items` 逐字节相等）。执行阶段任何未预期异常同样整体回滚。
- **工具处理（保留与磨损/放电）**：先对真实工具做 `UseDegrade`（部件递归 `UseDegrade` 后扣自身 `fDegradePerUse`），再 `Discharge(1,0,0)`（非 `bDegrade` 充能配置按 `perUse` 移除递归电池/充能单元，嵌套电池包如 `19.4 ← 33.1 ← 10.3` 正常工作）。**未损坏的工具留在原来的槽位/容器/地面位置**，耐久按数据扣减；若耐久降至 ≤ 0，损坏工具从原位置移除并销毁其原部件子树（不残留孤儿），而 `Validate` 计算的 `GetDegradedItems` 替换物已经包含在返回产物列表中统一放到地面。
- **消耗物品与内容物去向**：消耗列表按 uid 精确移除对应真实实例（绝不回退删除其他同 ID 副本）；被消耗物品（以及损坏工具）内部的**内容物真实子实例被保留并移到当前地面容器**（与原版把 `vItems` 克隆到地面效果一致，且保留原 uid；地面满时进入受管 `unplaced` 并提示，绝不删除内容物或产生指向已删父级的孤儿）。产物按 `AddItemToSlot(grpGroundSlot)` 规则**放到当前格地面槽 200**（含堆叠成员各自独立实例，`allowSub:false` 避免塞进地面其他容器），不直接塞进玩家背包。`Clone()` 对返回产物的随机序列消耗也已补齐以保持随机流一致。
- **部件转移（`bTransferComponents` 且 `nReverse != 0` 且非逆向 `m_bReverseTemp`）**：收集消耗物品的原始 `components`（有部件记录时），过滤掉匹配 `m_vDestroyed` 各材料属性的部件，再挂到第一个自身原本有 `m_vComponents` 的真实产物实例上替换其默认部件（典型如火把点燃配方 21/22：保留木枝 `13.0` 部件、烧掉易燃布 `4.0` 部件）。
- **行动点**：`m_fMovesLeft -= m_fHours`（直接扣 AP，允许扣成负数——原版只要求制造前 `m_fMovesLeft > 0`；**不推进日历小时、不触发 `EndPlayerTurn`**，与 `GUIInventory.ConfirmCraft:3866` 完全一致）。

### 4. 可交互界面（`src/crafting-panel.ts` 与世界地图接入）
- 世界 HUD 新增可用的 `btnCraft`（原贴图与 `PlayState.as:1105` 提示 `打开/关闭制作界面 (X)`）或按 **`X`** 打开/关闭制作面板；`Q/I`、`C`、`mainMap`、其他背包面板按钮在面板间切换并互斥关闭（不残留叠画面）。面板打开时隐藏天空图标与底部消息按钮、隐藏世界动作按钮并阻止地图点击/寻路，Esc/Tab/X 关闭后恢复 HUD。
- 界面按 `GUIValues` 坐标使用原资源绘制：`GUIBG.png` 外框、`GUICraftCapBG.png`、三处 `GUIGrid.png` 网格（205/206/210）、`GUIArrowDown/GUIArrowRight`、`把材料放在此处进行融合`、`txtCraYield`、`txtCraftMoves`（`0xffa800`）、确认 `btn_confirm`、清空 `btn_clear`、翻页 `btn_craft_prev/next`、列表切换 `btn_craft_recipes/btn_craft_avail` 按钮（页首/列表无内容时按原版 kill 隐藏）。
- 交互：单击可用材料（或右键可用材料执行 ContextCraft）加入 205；单击或右键 205 中材料放回；拖放可用材料到 205 指定位置、拖放 205 内材料调整位置或拖到外部放回；产物区支持上/下页按钮（`PrevYield`/`NextYield`）切换不同匹配配方；快速配方列表单击行自动配材；悬停物品显示描述、悬停配方行显示材料清单；**空格键**按 `PlayState` 规则优先触发可确认的 `ConfirmCraft`，否则触发可清空的 `ClearCraftYield`。所有显示/隐藏按钮的矩形都在 `craftUI` 快照中暴露供自动化测试与独立审核复测。

### 5. 原版样本对照（全部逐项精确相等）
- `reference.json` 的 **27 个 `recipe/*` 样本**与 **`craftedWear`** 共 **28 项 100% 一致**：由 `probes.ts` 的 `runRecipeReferenceSamples` 逐行复刻 `tools/pixi/parity/events.as.inc:486-509`（含 `86.1` 短绳数量 2 vs 3 的正向失败/成功、`13.0/4.0/13.2` 乱序 4 种组合均因价格排序产出 `18.1`、`recipe/63` 非临时预览用 `m_nOutputTemp`、尸体+刀+捕猎技能 `91.11` 产出 16 项列表、`46` 号小刀 `bDegradeOutput` 最低消耗耐久 0.6 等）。另已验证 `Validate` 逆向与失败缓存路径（测试覆盖逆向拆解与 `_loc14_` 分支）。
- `actions.json` 的 `craft.before` → `craft.after`：配方 46（小刀）`fHours = 0.05`，原版 AP 从 `5` 变为 **`4.95`**、产物 `21.0` 生成在地面（slot 200）且原地面物品保留；本移植通过真实 UI 按钮与材料点击复现，`movesLeft` 增量精确为 `-0.05`、产物 `21.0` 落地面且按两个暂存 uid 精确消耗。
- 其它附带收益：宝物生成的物品现在真实持有 `m_vComponents`（第 6 阶段 `search-drops` 的实例总数断言口径同步改为排除 `componentOf` 子实例的非部件物品数，仍严格等于独立单元数）。

### 6. 明确限制、未实现与有意差异（安全阻止或如实记录）
- **营地来源与产物营地栏（已于第九阶段接入）**：材料池已包含当前营地内容物（`GetCamp().GetItems()`）；产物与消耗物溢出内容物按原版顺序先放地面槽 200 再放 `grpCampSlot`（当前营地容器），`TestItemsFitGroundCamp` 同步检测地面与当前营地空间。组件转移原版悬空引用分支仍在下方安全阻止。
- **组件转移原版悬空引用分支**：`bTransferComponents` 下若某消耗物品自身没有 `m_vComponents`（如 `18.0` 未经完整生成流程无部件记录，或配方 90 的部分无部件小零件），原版 `ConfirmCraft` 会把已被消耗的代理本身塞进 `m_vComponents`（后续 `Clone`/磨损产生空引用/幽灵引用）。本移植**预检原子拒绝**（`components-missing`），不伪造部件或复制原 bug。非 `m_nReverse != 0` 的 `bTransferComponents` 配方（100/101）按原版本就不执行 `m_vComponents` 赋值分支，走普通生成。
- **临时/预览与抽取随机流**：`CheckRecipe` 每次材料变化像原版一样抽取预览并缓存失败 `m_vTreasure`，但由于我们的产物落地面不经过原版“生成预览实例 → 再 `Clone()` 一份放地面”的中间 UI 实例形态，已为每个最终落地物树显式消耗等价的 `Clone()` 随机序列；差异仅在于失败原子回滚时全局 `Math.random` 已前进的部分预览抽取不回退（物品/耐久/条件/消息/AP 全部回滚，符合“失败不丢物”）。
- **其他未实现制作边界**：战斗/商店格禁止分支因对应世界系统未移植暂恒不触发；`m_vComponents` 通过 UI 裸调试接口 `createInstance` 创建的物品部件列表为空（`debugSpawnFullItem` / 宝物生成 / 制作产物均有真实部件）；配方配方在 `9.x` 提示构造缺失配方时的 `"Missing Recipe"` 回退按原版处理；`FlxSave` 存档/读档与刷新后已知配方持久化未实现（仅会话内保留，重开世界后重置）；`package.json` 的 `npm test` 已加 `--test-concurrency=4` 避免 12 核并行同时启动 10 个 Chrome 实例造成主菜单资源加载超时；右键 `ContextCraft` 按钮未放进 PANEL_ITEMS 上下文菜单（制作面板内右键/拖拽/单击均可加料）；堆叠仍是同位置独立实例（不做手动合并/拆分 UI），产物页图标按堆叠首领显示 `xN` 角标、对应全部独立单元落地。

## 第九阶段：营地、睡眠/休息与时间推进闭环

### 1. 原版源码与 XML 依据
- **数据与物品定义**：`camptypes.xml`（14 类营地，克隆 `12.1` 并覆盖 `subgroup`、`strDesc`、首图、`aCapacities`（每格 × `CapacityPixel=20` 像素）与 `nTreasureID`）；`DataHandler.ParseCampTypes` 为每类营地构造 `m_nID=394` 的 `PlayerCondition`（字段 `m_fSleepAwareness, m_fVisibility, WetTempAdjustMod, m_fHealPerHourMod, fSleepQuality`），`DataHandler.GetCamp` 设 `Condition` 后调用 `ItemCamp.Randomize`：将 5 个 `m_aModifiers` 分别乘以 `0.5*(1+Math.random())`（消耗 **5 次**随机数），使每个 `ItemCamp` 实例拥有自己的 `m_objCond` 修正副本。
- **地块营地列表与默认营地**：`hextypes.xml` 的 `nDefaultCampID`（平原/海滩 517、森林 519、郊区废墟 521、城市废墟 523、小屋 525、乱石/城市废墟部分 527、延伸区棚户区 755 等）与 `nCampItems`（大多数地形上限 5，冷冻机构 2，格雷林营地 3，海洋/地铁站等为 0）。`FlxHexTile.GetCampObject`（`FlxHexTile.as:554-581`）首次调用时用 `nDefaultCampID` 宝物表 `GenerateTreasure()` 懒生成 `m_vCampItems` 并用比较器 `Math.random() > 0.5 ? 1 : -1` 排序；若列表为空回退宝物表 `517`（不再排序）；`param1=-1` 或越界时返回最后一个营地。
- **`ItemCamp.as` 属性与条件**：`set ItemDefinition` 将 `m_fVisibility` 置 1 并应用物品 `aEquipConditions` 中 `208` 条件；`Condition` setter 对自身施加/移除 5 字段效果（`GetStatsFromCondition` 保存并恢复 `m_nStacked`，因此模板条件对象不被层数污染）；`IncrementStackingStats` 遍历物品 `aPossessConditions` 中槽位为 `208` 的项，用 `m_dictConds` 缓存对应条件并 `ApplyConditionEffects/RemoveConditionEffects(this)`，**只改 ItemCamp 自身拥有的 5 个公开字段**（如条件 107 对营地只加 `fSleepQuality`/`m_fHealPerHourMod`，条件 101 `bStackable=1` 每层叠加 `m_fSleepAwareness`）；`ItemCamp.RemoveItem` 在当前营地清空内容物时把 `IsCampTile` 置 false，`IncrementStackingStats` 在槽 208 时把 `IsCampTile` 置 true。
- **角色记忆与当前营地**：`Creature.GetCamp/GetCampList/RememberCamp/SetCamp`（`Creature.as:1829-1935`）：`m_dictCamps[nMapIndex]` 存已记忆营地下标，末尾为最近使用营地；`SetCamp` 把选中下标移到末尾并设 `m_tilCurrentHex.IsCampTile=true`；`GetCamp` 优先返回当前槽 208 且属于本地块 `m_vCampItems` 的营地，否则取记忆末尾或 `GetCampObject(-1)`。
- **营地 UI 与物品进出**：`GUIInventory.UpdateCampItems`（`GUIInventory.as:3050-3084`）：当前营地进槽 `grpCampSlot`(208，`m_bCarried=false`，不计随身负重)，其它已记忆营地放入 `93.5` 容器（容量 `6x26` 格=120×520，仅格式 6 可入）展示在槽 `grpAvailCampSlot`(209)；点击/拖放 209 中营地图标（`ContextTakeDrop` 1423-1432）换槽、`RemoveCondition`/`AddCondition` 营地 `Condition` 并 `SetCamp`；`ContextTakeDrop` 在 PANEL_CAMP 下把地面物品 `AddItemToSlot` 到 208 营地容器（1326-1328）、把营地内容物放回地面槽（1419-1421）；`ContextEmpty`（1213-1271）把容器直接内容物倒到地面、放不下的放回原容器。营地属性条用 `UpdateCampStats`（3086-3093）值：隐蔽处 `1-m_fVisibility`、庇护所 `-WetTempAdjustMod/15`、睡眠 `1+fSleepQuality`、治疗 `12*m_fHealPerHourMod`（仅条件 53 显示）、警戒 `m_fSleepAwareness`（仅条件 207 显示）、隐蔽处仅条件 122 显示（`PANEL_CAMP` 5057-5068）。
- **`possessConditions` 条件**：`ItemInstance.UpdatePossessConditions`（`ItemInstance.as:505-563`）在物品进入/离开有 `Slot`（`m_sprOwner != null`）的槽位或容器时按 `entry.slot` 匹配 `Slot.nSlotIndex`（XML 槽位空/0 为通配，匹配任意槽）给角色加/减条件，递归子容器内容物；带 `m_bDischargeTime/m_bDischargeHex` 的物品自身需 `IsCharged(0,0.1,1)` 才施加自身 possess 条件。因此营火 `97.0`（`200=25,208=25`）、小营火 `97.1`（`200=70,208=70`）、睡袋 `14.0/14.1`（`200=107,208=107`）、陷阱 `2.1`（`200=101,208=101`）在**地面**或**活动营地内**都给角色对应条件，而油布棚 `15.0` 只有 `208=108`，必须放入营地才生效。槽 208 `m_sprOwner` 为角色，故物品放进活动营地时其 `208` 条件直接给角色，同时累加营地面板属性字段。

### 2. 本阶段实现（`src/camps.ts`、`src/inventory.ts`、`src/world-session.ts`、`src/game-state.ts`）
- **实例与地块结构**：`ItemInstance` 新增 `camp`（`subType`、`conditionModifiers` 5 项随机化修正、`stats` 营地 5 个面板字段、`condStacks` 条件层数表）与 `lastDegradeMs`（`m_objLastDegradeDate` 等价时间戳）。`InventorySystem` 持久记录 `tileCamps`（`m_vCampItems`）、`campHomeHex`、`campKnownIndices`（`m_dictCamps`）、`campMarkers`（`IsCampTile`）与 `93.5` 可用营地容器 uid；槽 208/209 定义加入 `SLOT_DEFS`（`carried=false`、不在 `INV_SLOT_ORDER`，不进随身负重与 `playerItemsRecursive`）。
- **`possessConditions` 通用同步**：`InventorySystem.syncPossessConditions()` 从当前真实物品位置计算每个物品的有效槽位上下文（沿容器父链递归到槽位，地面 93.4 容器根映射为槽 200、可用营地 93.5 容器为槽 209、非组件树计算），得出每个正条件 ID 的期望层数（非堆叠多次也只生效一次由条件引擎 `condEngine` 自然处理，堆叠条件按实例数叠加），对差值调用角色 `addCondition/removeCondition`，并在 `changed()` 中同步所有营地 `stats` 与槽 208 营地条件 394 的存在标志。`possessApplied` 包含在 `captureState/restoreState` 中，交换回滚、制作回滚与排序不会导致条件层数漂移。`wounds` 装备上的 possess 条件也由此覆盖，删除了医疗固定物 `possessConditions 仅部分处理` 的未实现提示。
- **营地服务 `CampService`**：实现 `GetCampObject`（含默认表懒生成、5 次 Randomize 后 `Math.random()>0.5` 比较排序、空表回退 517）、`GetCamp/GetCampList/RememberCamp/SetCamp`、`UpdateCampItems`、从 209 切换营地（`switchCampFromAvail`）、营地面板 `ContextTakeDrop`、`ContextEmpty`、营地增益 5 条属性条数据、遭遇奖励营地入栏（`tryPlaceFoundCamp`，尊重 `nCampItems` 上限）、遭遇移除宝物表中的 `ItemCamp` 移除（`removeCampByDefId`：`RememberCamp(remove)`、从地块列表移除、`m_vCampItems` 清空时按默认表重新生成且不排序、刷新 `UpdateCampItems`）、以及 `Creature.DropItem` 的“地面容器→各地块 `m_vCampItems`”溢出链。
- **搜寻与遭遇接入**：`scavenge.ts` 按 `Encounter.as:578` 条件（存在 group 12 宝物且 `m_vCampItems.length < nCampItems`）输出原版 `

你找到了一个露营地！`；`scavenge-session.ts` 奖励放置对 group 12 走 `tryPlaceFoundCamp`，移除列表对 `12.x` 走 `removeCampByDefId`；`game-state.ts` 普通遭遇 `removeTreasureId` 对 `12.x` 同样接入营地移除分支。营地容量满时无法进入地面的 group 12（格式 6 不在 `93.4` 的 `aContentIDs` 中）保留到受管 `unplaced` 并记录说明，绝不丢失。
- **制作衔接**：`CraftSession` 材料池新增 `GetCamp().GetItems()` 递归内容物（不含营地容器本身），`campSourceIncluded=true` 且不再记录营地未移植提示；`TestItemsFitGroundCamp` 用完整快照模拟真实 `placeManyAuto` 依次放入地面容器与槽 208 当前营地容器（默认 `TestItemInCapBox` 不含 `RESULT_CAN_FIT_SUB`，故 `allowSub:false` 只检直接容量框并包含可堆叠分支），模拟后完整恢复快照；`ConfirmCraft` 产物与被消耗容器内容物按原版先放地面槽 200 再回退槽 208 营地容器，仍放不下才进入受管 `unplaced` 并提示。`TestItemsFitGroundCamp` 与确认放置使用同一套放置规则，测试与实放一致。

### 3. 睡眠、休息、逐时回合与物品时间衰减
- **`Asleep` 与 `Resting`**：`WorldSession` 新增 `asleep`、`hoursSlept`、`m_bResting`（`resting`）、`dmRunning`、`detectionLevel` 等。`setAsleep` 严格按 `Creature.as:1567-1610`：入睡分支在未睡时置 `bAsleep=true`、`fHoursSlept=0`、加条件 18（`失去意识`）、`KnockDown=1`（加 143、147）并 `UpdateStatus`；清醒分支计算 `chance = 1 - fSleepQuality + max(0,(fFullyRested+8-fSleepDebt)/fFullyRested)`（`fFullyRested=7`）并掷一次 `Math.random()`，命中才 `bAsleep=false`、移除条件 18、恢复 `m_fMovesLeft = m_nMovesPerTurn + fMovesPerTurnModifier`（条件 18 移除后重算）并输出「你 难以入睡.」或「你 醒来.」，未命中输出「你: ...zzz...」且保持睡眠。`ForceAwake`（受击时 `Creature.CauseWound` 调用）也按暂存债务置 0 再走概率 setter 实现。
- **`PlayerSleep`/`PlayerRest` 入口**：原版在 `GAMESTATE_GAMEREADY` 第一次点地图 `btnSleep`/`btnRest` 只是打开营地菜单而不睡/不休；本实现复现该两段式交互（地图点按钮开营地，营地内点按钮才真正入睡/休息；营地内 `btnSleep` 按 `bSleep`（`sleepDebt>16`）显示、`btnRest` 按 `bRest`（血+痛+免疫 < 三者基数和）显示）。设置 `m_nGameState` 等价：实际入睡/休息时关闭所有面板进入 `DMRUNNING` 自动循环。
- **`DMRUNNING` 逐时循环**：`runAutoTurnLoop` 先执行一次 `EndPlayerTurn(1)` 对应的 `playerEndTurn(0, weather)`，随后逐小时执行 `PlayState` DMRUNNING 循环（`PlayState.as:405-431`）：每步先 `if (Asleep) Asleep=false`（概率清醒 roll），若仍 `Asleep || Resting` 则 `EndPlayerTurn(1)`（`EndTurn(0)`）再 `EndDMTurn(1, true, true)`；若已清醒且未休息则退出循环并做一次 `EncounterCheck`。停止条件为自然清醒/指针条件变化停止休息、触发未实现世界遭遇（`blocked`）或角色死亡；另设 720 小时安全步数上限防极端参数死循环（到上限安全暂停并记录 `unsupported`）。`Space`/`BtnEndTurn` 在休息时只停止休息不推进日期；自动醒来那一拍按原版直接返回地图、当拍不额外跑 `EndTurn`（故 143 在随后一次 `EndTurn(0)`/手动唤醒时才清除，与 `PlayState.as:408` 和 `Creature.as:1140` 一致）。
- **`Creature.EndTurn` 补齐**：`hours>0` 内补上 `bAsleep` 分支（`fHoursSlept += hours`、`fSleepDebt = fSleepDebt*(7 - fHoursSlept*fSleepQuality)/7`；若 `<=0` 归 0 并调用 `Asleep=false` setter）与非睡眠分支（`fSleepDebt` 最小 0 后 `+hours`、`fHoursSlept=0`）；`if(Resting)` 记 `恢复中...` 浮动提示字段；`hours===0` 也执行循环后的 `UpdateStatus`、`m_fDetectionLevel=0.25`、食水债下限 0 和非睡眠时移除条件 143。`UpdateStatus` 的前 8 个状态指针（休息/饥饿/口渴/负重/体温/血/痛/免疫）变化时调用 `Resting=false`（移除条件 185），道德指针分支按源码不停止休息。`m_fSleepQuality` 支持探针/原版式直接赋值后再叠加后续条件增减（内部记录赋值时的条件修正基数），保证 `survival`/`dynamic` 直接覆写睡眠质量后仍与原版逐时公式一致。
- **逐时物品磨损/腐败/营火燃烧**：实现 `ItemInstance.EquipDegrade`（含部件递归）与 `TimeDegrade`（内容物/部件递归、`m_objLastDegradeDate` 毫秒差换算小时、`fDegradePerHour` 扣耐久、`Discharge(0, hours, 0)` 时间放电）及 `ReplaceDegradedItem`/`GetDegradedItems`：
  - `Creature.EndTurn`（`hours>0`）对 `GetItems(true,true,false,true)` 对应的所有随身槽+伤口槽顶层装备：已 `<=0` 的用 `degradeTreasureIds[1]`（`prop82` 标记传入），其余先 `EquipDegrade` 再 `TimeDegrade`，破后 `ReplaceDegradedItem(0, prop83)`。
  - `EndDMTurn`（在 `EncounterCheck` 之前，与 `PlayState.as:1468-1496` 顺序一致）对所有可见格的地面直接子物与 `m_vCampItems` 内营地直接子物做 `TimeDegrade`，`<=0` 用 `degradeTreasureIds[0]` 替换（营火 `97.0` 燃尽后按宝物表 89 变为小营火/灰烬并失去 `25` 取暖条件）。
  - `AlignPlayerToHex` 按原版顺序在 `UpdateCampItems` 与 `UpdateVisibility` 后对当前格地面/营地物品做 `TimeDegrade`（`lastDegradeMs` 时间戳保证同刻不重复扣衰减）并清理制作会话。替换时原内容物与完好部件按 uid 保留迁移到新替换物/原位置（不丢物品身份），损坏部件按其自身衰减表替换；放不进原槽/容器时走 `DropItem` 地面→营地溢出链，再放不下进受管 `unplaced`。

### 4. 可交互界面（`InventoryPanel` 扩展 `mode:'camp'` 与世界地图接入）
- **入口**：HUD `btnCamp`（原贴图、tooltip「打开/关闭营地菜单 (R)」）或按 **`R`** 打开/关闭营地；`PlayerSleep`/`PlayerRest` 首点也打开营地。营地与物品/健康/制作/搜寻面板互斥；制作面板中按 `R` 切到营地，营地中按 `X` 切到制作，`Esc`/`Tab` 或再按 `R`/按钮关闭。
- **布局与贴图**（按 GUIValues res2 坐标与 `camp.png` 核对）：`GUIBG.png` (63,0) 1297×625；地面网格 (65,39) 400×580 与整理按钮；`btn_camp.png` (487,36)（居中绘制当前营地图标）与当前营地容量网格 `grpCampSlot.Cap` (487,102)（尺寸为当前营地 `aCapacities`×20，右侧放整理按钮）及营地内物品；可用营地 `93.5` 网格 (1225,102) 120×520 及非当前已记忆营地图标；文本 `此处显示地面上的物品.`/`当前使用的营地.`/`可用的营地.`；属性条按原坐标绘制并按条件 53/122/207 控制「治疗/隐蔽处/警戒」显隐。地图可见格在 `IsCampTile` 时绘制真实 `IcoCamp.png`（`(tile.x+70, tile.y+33)`，与 `FlxHexmap` 偏移一致）；在地图模式右键点击格子直接切换该格营地标志（替代原版单按钮「营地标志」菜单，见限制）。
- **交互**：单击 209 可用营地图标立即切换当前营地；拖拽营地物品在地面与当前营地容量框间移动（支持拖到 `btn_camp` 按钮区自动放入当前营地）；双击或右键上下文菜单 `Take` 在营地面板按原版 `ContextTakeDrop` 执行（地面→当前营地、营地内容物→地面、209 营地→切换）；右键菜单按原版条件显示 `Use`（槽 211 可用）、`Take`、`Empty`（`effSlot` 200/208 且非空容器，执行 `ContextEmpty`）与 `Craft`（可被制作池接收的物品，打开制作面板并按本移植暂存引用模式加入 205 候选）。

### 5. 原版样本对照（自动测试逐项断言）
- **`camps.json`**：7 组默认营地宝物表（517/519/521/523/525/527/755）用确定性中点候选票序列驱动真实 `GenerateTreasureDry`（含嵌套表、部件表 3 与内容物表的精确随机消费、每营地 5 次 Randomize），生成的 `ItemCamp` 子 id 顺序与 `ids` **7/7 完全一致**；首组 5 项装备增益（`14.0` 睡袋、`14.1` 非堆叠重复睡袋零增量、`15.0` 油布棚、`2.1` 警报陷阱两次可堆叠 `m_fSleepAwareness`）的 `camp` 五字段增量与 `changes.delta` 误差 `<1e-12`；另测多装备加减后层数清空与属性完全复原（`1e-12`）。
- **时间/衰败/睡眠生存样本**（探针在真实开场链角色上运行并用完整快照在各序列间恢复角色状态）：
  - `reference.json` `decay/{101.6,101.13,101.8,101.12,97.0}` **5/5 精确相等**（误差 `<1e-12`，含 `97.0` 一小时后耐久 `0.6`）。
  - `survival.json` `limits` 精确相等，`history` **9 行**前 4 列（食/水/睡眠债、核心体温）误差 **0**（`<1e-7` 断言）。说明：原版探针开始时角色身上带着随机营地条件 394 的初始 `fSleepQuality`（由样本首行 `0.7753840779233724` 反推），探针本身也在第 7 小时直接覆写 `fSleepQuality=0.65`；对照探针以该样本值作为初始环境输入并采用与原版一致的“赋值后再叠加条件增减”语义，后续条件（如条件 12 颤抖 `fSleepQuality -0.35`）全部走真实条件引擎。
  - `dynamic.json` `series` **100 行 × 4 列全部误差 0**（含 `0.01` 小时战斗步、条件 185 挂/摘、概率清醒强制唤醒段）。
  - `longrun.json` `series` **100 行 × 4 列全部误差 0**（第 100 小时精确为 `[52, 4.5, 100, 98.6]`）。

### 6. 明确限制、有意差异与未实现（安全阻止或如实记录）
- **实时节奏与睡眠黑屏**：原版 DMRUNNING 按真实时间约 1 秒一拍推进并在睡觉时隐藏地图显示黑底 HUD，本实现用一次同步循环跑完整个睡眠/休息段并落回地图（或阻塞/死亡状态），同时暴露 `stepAutoTurnOnce`/`debugStepAutoTurnWithRolls` 供逐拍精确测试；不做逐秒动画延时。
- **AI 生物相关唤醒/警戒部分模拟**：地图生物 AI 已有受测子集（见 `CREATURE-AI-PARITY.md`）；休息中玩家在可见格看到 AI 移动落点时会按 `AlignCreatureToHex` 停止休息（移除条件 185，不推进该拍小时），玩家睡眠时 AI 接近可见邻格仍以 `unresolved` 整回合阻断；睡眠中听声/偷窃惊醒（`AICreature.as:1386`、`CombatPair`/`BattleMove` 睡眠偷袭）及战斗中 `ForceAwake` 仍未触发；`m_fSleepAwareness` 字段本身已作为角色统计与营地「警戒」条计算（受营地、警报陷阱、睡眠状态修饰）。`CampService` 仅支持营地内已放置物品的增益，不包含 AI 寻路拾取。
- **初始营地刷新时机**：原版 `UpdateCampItems` 只在 `AlignPlayerToHex` 和营地移除后调用，从未移动的出生格在刚落地时槽 208 为空（`GetCamp()` 仍可取到默认营地供制作池）。本移植额外在打开营地界面时也执行一次 `UpdateCampItems`，避免首次打开营地面板看到空营地框；首次进入世界时的随机数序列与槽 208 未预装备状态保持不变。
- **排序随机比较器次数**：`FlxHexTile.GetCampObject` 的 `Vector.sort(Randomize)` 使用比较器内 `Math.random() > 0.5 ? 1 : -1`，本移植用 JS `Array.sort` 执行同一比较器；JS 引擎与 AVM2 排序算法调用比较器的次数不同，排序消耗的具体随机次数与洗出的排列可能与 Flash 不同（默认营地表抽出的营地类型集合与数量抽取序列不变）。已避免在奖励放置中途额外生成默认营地表，不干扰掉落抽取流。
- **损坏替换部件细节**：`GetDegradedItems` 原版对耐久>0 的 `m_vComponents` 做 `Clone()`（消耗部件克隆的构造随机并生成新部件实例），本移植为保留物品身份直接迁移原部件 uid（不额外掷 Clone 随机）；内容物同样按原实例迁移到替换物/原槽/地面而非原版部分路径的再 `Clone()`（遵守不丢物与实例身份约束，并记录此差异）。
- **放电 `bDegrade=1` 与电池耐久**：`TimeDegrade` 的 `Discharge(0,hours,0)` 沿用已有 `dischargeInstance`：普通按数量放电正常移除充能子物；`bDegrade=1`（按耐久扣减并替换电池的放电配置）仍跳过并记录 `noteWorldUnsupported`（与第六阶段以来的放电限制一致）。含时间/六边形放电属性且未充能的物品其自身 `possessConditions` 不生效。
- **持久化与其他右键项**：`FlxSave` 存档/读档与 `SaveGameHex.m_vCampItems`、`SaveGameCreature.m_dictCamps` 持久化未实现（刷新页面即重置营地列表、标志与睡眠状态；同一会话跨格移动/跨面板完全保留）；地图右键直接切换营地标志而非绘制原版按钮菜单；`Delete`/`Pad` 上下文项、手动堆叠合并/拆分/旋转、非活动营地内部物品的直接展开编辑未实现（原版营地 UI 本身也只展示当前营地内部容量框，非活动营地只显示 209 图标）。`ContextCraft` 沿用第八阶段引用暂存，不物理搬入 205 容器。
- **死亡与 EndGame**：致死饥饿/脱水/伤情条件仍置 `alive=false` 并安全阻断后续睡眠/休息/移动/回合（不播放原版淡出 `EndGame` 死亡统计界面）。

## 自动测试（`npm test`，含生物 AI 与战斗预检；具体项数以当次测试输出为准）
- `test/http-security.test.mjs`（3）：白名单/GET/HEAD/POST、原始 socket 穿越与畸形编码、非白名单目录。
- `test/stage1.test.mjs`（7）：加载页/24 表回退/2326 图、缺失 getmods/gamevars/单图、`templateItems` 状态、菜单对照与交互/偏好/SaveTest。
- `test/stage2.test.mjs`（7）：技能界面数据/布局、移动/点数/互斥/校验、随机算法（常数 0.4/0.9）、固定 15 步随机序列与 0.5 边界、6 种子重复随机守恒、事件 2 选项/预览/返回/SPACE、组合技能去重与基础条件 412。
- `test/stage3.test.mjs`（4）：无技能窗口完整链 2→12→2117→2115→世界地图（条件67/212、传送20,163、初始装备、世界标签/开始消息、按钮返回主菜单）；隐藏/电工/运动/植物/黑客/机械多分支闭环（含事件11前提412、事件21/68、事件19无传送）；医疗/跟踪分支（事件7自循环与条件486、90.3→20与90.4→1320、事件15/66按486门控、24→16与条件432、缺陷96.0条件24及世界视野 -1）；战斗/强壮分支（107/108伤口67/69/75、6→尸体16.1、22→17→监控录像1.0+尸体16.1、无伤口组合、进入世界地图）。
- `test/stage4.test.mjs`（7）：真实地图/布局/状态保持、reference.json 可见性与时钟对照、相邻/非法移动与 HUD、回合/AP/天气/未实现遭遇阻塞、侦查/奔跑/隐匿/未实现按钮、跨界面状态传递与重置、低光条件109。
- `test/stage5.test.mjs`（5）：开场条件67致伤与 `actions.json` before/after 精确对照及两回合演化、条件75擦伤、独立实例/拖放穿卸/右键放下/双击拿起/非法槽位拒绝/同格ShowItems/健康面板与悬停、卫衣容器容量/叠穿/交换/负重、地面容量与未放置实例保留。
- `test/inventory-invariants.test.mjs`（3）：含内容物容器原子拒绝消耗、无效/不匹配 uid 不回退、批量预校验、地面容器不可消耗、玩家/地面/调用方失败安全与 `checkInvariants` 不变量。
- `test/stage6.test.mjs`（7）：`search-refresh.json` 13 步与门控/300h 上限、`search-preview.json` 420 组与 `reference.json` 32 组搜寻概率、25 组 `search-drops.json` 与独立实例计数、地面初始宝物不重掷与搜寻点保持、真实点击搜寻全闭环与 AP/条件 99/站点移除、工具 Ingredient 匹配/预览加成/充能放电/磨损与损坏替换、事故 67+68 真实伤口/引怪提示差异/1327 与 90.10 分支/瘫痪与 AP 门控。
- `test/stage7.test.mjs`（8）：`reference.json` 23 项医疗/使用/条件样本与 `medical.json` 21 行逐回合演化精确对照、止痛药干净条件生命周期精确数值+世界回合联动、抗生素与纳米医疗箱充能/放电/免疫表、伤口清洗与口服分离/独立实例消耗/原子拒绝、健康面板部位选择/拖放包扎与止血/上下文菜单取下与使用/操作按钮、夹板防骨折随机与错误部位拒绝/新伤扯掉包扎、致命条件死亡安全阻断与失败状态不变。
- `test/stage8.test.mjs`（11）：`reference.json` 27 个 `recipe/*` 与 `craftedWear` 全对照、`actions.json` craft 样本真实 UI 对照（AP 5→4.95、21.0 落地面、按 uid 精确消耗、配方学习）、缺材料与未充电工具拒绝且状态零变化、充电 19.4 工具保留磨损与嵌套电池放电、工具损坏移除与部件安全、消耗容器内容物按 uid 落地与打火机保留、组件转移（`m_vDestroyed` 过滤）与逆向拆解恢复部件及按钮翻页、材料化后预检拒绝完整快照回滚与部件存在时公开 consumeInstance 原子拒绝、地面满空间提示与 AP=0/条件188 原版文案及拒绝后零变化、X/Q/Esc 面板切换与真实拖拽/右键、阳光 25.5 虚拟工具晴天可用不落地与阴天/夜晚禁用（第九阶段起同步断言 `campSourceIncluded=true`）、9.x 提示正文与手持自动学习/`nHiddenID` 重定向/名称排序。
- `test/stage9.test.mjs`（10）：`camps.json` 7 组营地表与 5 项装备堆叠增益 parity 及加减对称、`decay`/`survival`/`dynamic`/`longrun` 原版时间样本 0 误差对照与探针状态恢复、营地 R/btnCamp 开关与 GUIValues 布局/属性条显隐/面板互斥、营地发现与 `nCampItems` 上限、点击 209 切营地与 `IsCampTile`、睡袋/油布地面与营地 possess 条件差异、ContextTake/Empty/Craft 与实例身份保留、营地材料入池制作、产物地面→营地溢出与双满 `TestItemsFitGroundCamp` 原子阻止、`m_vRemoveTreasure` 营地移除与默认表补充及内容物保留、两段式睡眠与 `Asleep` 概率清醒/疲劳公式/半代谢/AP 变化与唤醒恢复、条件 185 休息与指针阈值停止休息及死亡安全阻断、营火 `EndDMTurn` 逐时 `TimeDegrade` 燃尽与取暖条件移除、跨格营地状态连续性与营地标志切换持久。
- `test/creature-ai.test.mjs`：生物生成/来源、阵营、移动/侦测/气味、接触/惊醒边界阻断；完整原版对照见 `CREATURE-AI-PARITY.md`。
- `test/combat-preflight.test.mjs`：原版 XML 模式/充能与按钮 O/L 切换、战斗格内部随机距离样本与侦测/AP/非法距离/缺弹/缺工具、真实点击或 AI 接触阻断、撤退及独立伤害数值公式；**不应用任何战斗伤口、装备损耗或掉落**，完整依据见 `COMBAT-PREFLIGHT-PARITY.md`。

## 战斗阶段十八最终审计摘要（当前有效边界）

- **已提交严格子集**：同格单一真实 AI 的 `Battle/CombatPair` 创建（3 次抽签）；玩家标准攻击 `90.33/90.41` 与 AI 模板 1 基础模式 7 `90.33` 的命中/未命中、版本化伤口、条件效果、武器耐久/弹药/疲劳/Actor 同步；`90.107/90.108/90.88` 移动与 `138/139/209`、`155→98/-137` 等条件；`90.104/90.7` 非致死退出与 500/499/376/战后清理/496 声望；`0.01h` 战斗回合 `EndDMTurn`（含事务化天气抽签）；`491` 声望与 504、`211 Threat` 士气等阶段十五效果。每次提交前故障注入可完整恢复世界快照与 RNG 游标。
- **只读审计**：行动顺序审计（`fOrder` 升序、平手/leader 未验证/AI 选招阻断）、死亡预审计（明确不结算死亡/掉落）、可用性与公式预检、装备/充能映射预览、战斗面板 `battleDebug` 摘要与最近 64 条事务日志。
- **仍阻断/未实现**：死亡/尸体/战利品掉落/`KillCreature`/`EndGame`/`GameOverState`/战后移除队列；模板 2+ AI 真实装备/护甲/容器/耐久与 `EquipBestWeapon` 实际搬移；多人同格战斗、玩家 leader 保存、AI `GetBattleMove2` 选招与真实行动交换；`90.22` 等 `159 Trip/KnockDown`、`142 ExitBattle` 传送、`497` 移动声望、`506` 后续、其他移动/退出行动、`bTransfer=1` 弹体、武器损坏替换及未支持条件判定类型；`EncounterCheck`/`NextEncounter`/真实补货、AI 天气暴露/装备耐久/搜刮存放；原版可点击战斗 UI（当前战斗动作仅通过调试 API 驱动，面板只读）与 `FlxSave` 存档/读档、战斗/事务日志持久化。
- **差异与风险**：严格子集对所有未验证分支保守原子拒绝/回滚，可能比原版更严格；AI 伤口复用 `WoundSystem` 语义但不含完整 AI 装备/护甲；玩家 leader 为 `null`、`orderVerified=false`；非致死退出无传送；死亡路径回滚使战斗无法以死亡收尾。未来优先项为 AI 真实装备/容器/护甲实例化、死亡/掉落/EndGame 事务、多人/leader/AI 选招/行动交换、玩家可交互战斗 UI 与存档持久化。完整证据见 `COMBAT-STAGE-PARITY.md`、`COMBAT-PREFLIGHT-PARITY.md`、`CREATURE-AI-PARITY.md`。
- **自动测试**：完整套件 `PIXI_CACHE_PNG=1 npm test` 最终 **147 项全部通过**；战斗新增测试包括 `combat-snapshot`、`combat-actor`、`combat-equipment`、`combat-player-validation`、`combat-move-availability`、`combat-hit-transaction`、`combat-ai-wound`、`combat-player-attack`、`combat-end-dm-turn`、`combat-ai-attack`、`combat-order-audit`、`combat-movement`、`combat-battle-exit`、`combat-death-audit`、`combat-condition-effects`、`combat-debug-panel`、`combat-stress`。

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

本轮按 `COMBAT-STAGES-19-30-FIX-R3.md` 完成 R3-01–R3-05；保留第二轮默认邻格接触、AI 主动接近、回合末失血死亡、读档可见性和角色元数据校验。完整测试总数更新为 **63 文件 / 259 项**（新增 5 个浏览器测试文件 / 10 项：`combat-r3-search-sight` 3、`combat-r3-retreat-bystanders` 2、`combat-r3-production-rng` 2、`combat-r3-default-seed-sweep` 1、`save-restore-r3-validation` 2；另更新 `combat-ai-selection` 与 `combat-exchange-order` 各 1 项旧断言）。`test-infra/run-shards.mjs` 预期项数已从 249 更新为 259，`categories.json` 与 `weights.json` 已同步。

### R3-01 · AI 同权重选招与同序行动交换
- **修复前**：`src/ai-battle.ts` 的 `chooseFrom` 遇到相同优先级直接抛错（`approach/offense 候选池存在相同优先级 0.4，排序不确定`），种子 1/3/8 首回合或接近后全部玩家动作回滚；`src/world-session.ts` 对双方 `fOrder` 同值直接回滚。
- **修复后**：按 AS3 `src/Battle.as:478-490` 的 `SortMoves`、`src/AICreature.as:506,852-874` 的 `GetBattleMove2/GetRandomMove` 与 `data/battlemoves.xml`，保留每个合法候选及权重，按排序后累计权重与 `RAND_HIGH` 一次选招，不去重、不篡改优先级、不额外随机打散；权重为 0、总权重异常或全部不可用仍原子拒绝。候选权重 `m_fPriority` 与执行顺序 `m_fOrder` 分离；同 `fOrder` 按 `battle.combatants`（leader 降序）稳定执行并记录 `orderTie.resolvedBy='combatant-order'`，保留 `runCombatTransactionOrderAudit` 的平手诊断；未确认领导力仍在抽签前拒绝。
- **依据与差异**：AS3 `src/Battle.as:230-282` 的排序/移除队列；同值 `fOrder` 的最终运行时顺序尚待原版运行验证，端口采用可重复的 `battle.combatants` 顺序并显式记录，不假定玩家永远先手。
- **测试**：`test/combat-ai-selection.test.mjs` 覆盖同权重 0.5/0.5 的两个候选分别被低/高抽签选中、0.8/0.2 不同权重边界、总权重为零和全部不可用；`test/combat-exchange-order.test.mjs` 覆盖双方 `fOrder=0.75` 提交、`orderTie`/首动作/双方动作记录以及未确认领导力拒绝。

### R3-02 · 寻找、双向视野、AI 条件 141 与 90.47 多段攻击
- **修复前**：种子 2026 两次寻找后 `debugCreatureDetect=true`，但战斗配对 `themSpotted/usSpotted` 仍为 `false`，距离 1 时 `90.33/90.41` 以 `sight` 拒绝；种子 6 AI 寻找后条件 141 阻断回合。
- **修复后**：`WorldSession` 新增只读 `actorCanSeeActor/effectivePairSight/cloneBattleWithEffectiveSight`，打开/切换/预览面板不写世界、不抽随机；`syncBattlePairSight` 在可回滚结算内缓存视野，按 AS3 `src/CombatPair.as:439-468,509-520` 与 `src/Creature.as:1542` 在未发现时重算、发现后保持到 `resetUsSpottedForActor`（按 `CombatPair.ResetUsSpotted` 语义重置 `UsSpotted`）；正反配对保持一致并保留单向发现可能。缓存写入时忽略瞬时移动可见性条件 `[98,737,738,739]`，避免在 `EndDMTurn` 前错误锁存 `true`。条件 141 按 `data/conditions.xml:3259-3280` 与 `src/PlayerCondition.as:141-189,220-248` 每层 -0.125、持续 0.05h、支持叠加/刷新计时/到期/属性重算/退出清理；`conditionCountMap` 保留重复层数，AI 141 不再阻断回合。为让进入射程后的种子继续结算，支持 AI `90.47 疯狂的近距离攻击` 多段结果（`BattleAIAttackHit`/`attacks`、pair 140 的 1–3 次攻击概率、重复 Discharge 允许）；该结构由种子扫描中种子 1/3/6 的实际 90.47 交换覆盖。
- **依据**：`src/CombatPair.as:439-468,509-520`、`src/Creature.as:1542`、`src/PlayerCondition.as:141-189,220-248`、`data/conditions.xml:3259-3280`、`data/battlemoves.xml` 90.47；新增 `debugResetUsSpotted` 测试/诊断接口。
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

本轮按 `COMBAT-STAGES-19-30-FIX-R4.md` 完成 R4-01–R4-06；保留第三轮的同权重选招、同序行动、双向视野、条件 141、未参战生物隔离、普通地图接触回滚和库存归属校验。完整测试总数更新为 **68 文件 / 272 项**（新增 5 个浏览器测试文件 / 12 项：`combat-r4-01-no-action` 3、`combat-r4-02-pounce` 4、`combat-r4-03-retreat-landing` 3、`combat-r4-04-retreat-rng` 1、`combat-r4-06-victory-loot-save` 1；`combat-r3-default-seed-sweep` 由 1 项扩展为 2 项；另更新旧 `combat-round-loop`、`combat-special-conditions` 断言以匹配战斗内 143 持续与 90.40 起身，并修复 `src/world-screen.ts` 战斗面板在 16 个按钮时确认按钮超出可视布局的问题）。`test-infra/run-shards.mjs` 预期项数已从 259 更新为 272，`categories.json` 与 `weights.json` 已同步。

### R4-01 · 恢复期间的空行动
- **修复前**：AI 条件 144 使全部 BattleMove 不可用，`validateAISelectionContext` 以“全部 BattleMove 不可用，AI 无法选招”拒绝；外层响应事务回滚，时间与条件无法推进，种子 1/3/6 卡死。
- **修复后**：按 AS3 `src/AICreature.as:532-564,842-850`、`src/Battle.as:250-282`、`src/PlayerCondition.as:141-189`、`data/battlemoves.xml:861`、`data/conditions.xml:3328`，`src/ai-battle.ts` 区分“规则允许 AI 无动作”与数据缺失/未知条件/未支持分支/装备未初始化/候选筛选错误；仅当候选池为空且所有候选仅因合法条件不可用时允许 `m_objMove=null`。`selectAIMove` 返回 `moveId:null`、`moveName:'无行动'`、`moveOrder:0.5`、`movePriority:0`、`moveChanceType:[0,0,0]` 与 `noAction:{reason,conditions,targetConditions,availableMoves,unavailable}`；损坏配置、未知条件、缺失角色、禁用全部招式和故障注入仍拒绝/回滚。
- **执行与收尾**：`src/world-session.ts` 的交换预检允许 AI 空行动，交换记录 `skipped:{actorId,moveId:null,noAction:true,reason,conditions}`，`actions` 仅包含玩家动作；正常执行玩家行动、`EndDMTurn` 时间推进 0.01h、回合与条件更新；AI 不产生虚构攻击、伤口、弹药、耐久或动作疲劳。条件 144 持续 0.011h，经过两次 0.01h 响应后到期，第三次响应 AI 恢复正常选招。失败重试不重复扣资源，双方受限但玩家可等待时仍可推进一次回合。
- **测试**：`test/combat-r4-01-no-action.test.mjs`（3 项）覆盖 144 未到期、跨过到期、恢复选招、双方受限等待、无效配置/缺失 actor/故障回滚与单次回合推进；`combat-r3-default-seed-sweep` 的种子 1/3/6 已越过原阻断点。

### R4-02 · AI 动作 90.39 扑倒目标
- **修复前**：AI 选中 `90.39 扑倒目标` 后交换以“AI 选招 90.39 在阶段二十四交换中尚未结算”回滚；`152/137/155/737/144/138/491` 配对条件、击倒、距离下限与声望未接通。
- **修复后**：按 `data/battlemoves.xml:946`、`data/conditions.xml` 中 152/137/155/737/144/138/491、AS3 `src/BattleMove.as:139-295`、`src/CombatPair.as`、`src/Creature.as` 的 `KnockDown`，补齐 `SUPPORTED_AI_MOVE_IDS` 的 `90.39`（并加入 `90.46` 攻击分派）、玩家 `90.40 爬起来`、配对机制 `change-range/change-range-all`（138/139/209）与 `KnockDown`（152→143/147）。成功与失败均应用行动者 `152,-137,155,737`；成功额外对目标应用 `152,144` 并触发 143/147；配对 138 将距离降到下限 0、归零时跨阵营移除双方 137 并同步反向配对；491 更新阵营声望并添加 504；疲劳按实际 `fFatigue * fatigueModifier` 记录。AI 使用 `90.40` 起身，玩家 143 在战斗内持续到 `90.40` 或战斗退出（`playerEndTurn` 仅在 `battle===null` 时清理 143）；144 到期后玩家可起身。
- **测试**：`test/combat-r4-02-pounce.test.mjs`（4 项）覆盖成功/失败、击倒 143/147、距离下限 0 与反向配对、掩体/声望/疲劳、下一回合 AI/玩家恢复、目标不可见 `sight`、超距 `pair-range`、第二动作失败整轮回滚、同 `fOrder` 行动顺序确定性。距离下限 0 的用例通过隔离调试接口 `skipAvailabilityCheck:true` 验证配对距离归零与 137 清理；正常 90.39 选中与执行由生产选招/响应事务覆盖。旧 `combat-round-loop` 与 `combat-special-conditions` 按战斗内 143 持续与 90.40 起身更新断言并保留原覆盖。

### R4-03 · 撤退落点的后续遭遇
- **修复前**：玩家撤退传送到 `(20,159)` 只做位置对齐，不触发落点遭遇；若落点有未参战生物，下一回合同格阻断绕过装备初始化，出现“AI 初始 treasure、装备与 EquipBestWeapon 尚未可靠实例化”。
- **修复后**：按 AS3 `src/Creature.as:1628-1654`、`src/DM.as:474-508`，`BattleLastMovement.exitBattle.landingEncounter` 记录落点遭遇结果；撤退传送后以事务随机源调用 `encounterCheck(currentHex,false,true,draw,{skipWorldTriggers:true})`。空地落点记录 `{contactFailure:false,battleCreated:false,encounterId:0,blockedKind:null,battleActorIds:[]}`，玩家可关闭面板继续地图移动/结束回合；受支持敌人落点立即建立新战场并完成新敌人装备一次初始化（模板 1 模式 7/距离 1），旧战场关闭且旧 AI 保留战后条件 98/376，新 AI 不继承旧敌人战后条件或 376；旧目标、配对、距离与动作队列不泄漏。专属遭遇 1328、模板 3 装备失败、三生物落点等不支持分支原子回滚至撤退前并保留旧战场可继续操作。
- **第四轮历史差异与限制（已被第五轮 R5-02 修正）**：第四轮落点 `encounterCheck` 曾显式跳过落点世界触发器（`skipWorldTriggers:true`）；第五轮已移除该旁路，当前行为见下文第五轮章节。落点专属遭遇/装备失败/战场初始化失败仍按不支持分支回滚，不跳过占用格或伪造装备。
- **测试**：`test/combat-r4-03-retreat-landing.test.mjs`（第四轮历史为 3 项；第五轮 R5-01/R5-02/R5-03 扩展为 8 项，见下文第五轮章节）覆盖种子 42 A/B、双 AI C、种子 9 E、真实面板选择清理与目标切换、专属遭遇/模板 3/三生物原子回滚和旧战场重试。

### R4-04 · 撤退失败重试的随机流和营地状态
- **修复前**：撤退的 `alignPlayerToHex` 未接收当前事务随机源，且嵌套 RNG 视图/包装函数未被识别为生产随机源，故障回滚后重试与直接成功产生不同随机流、营地/库存/下一场战斗差异。
- **修复后**：新增 `src/rng-production.ts` 以 WeakSet 标记生产随机源；`makeTurnRng`/`makeRngView` 传播标记，`runCombatTransaction` 的 `counted` 包装继承标记，`isProductionRoll` 识别嵌套视图；撤退选格、营地生成、可见性与搜刮、时间磨损、触发器、落点装备和新战场初始化均由同一外层事务随机流提交或恢复；失败保留已抽序列供重试复用，成功提交丢弃已提交前缀；预览与显式测试随机流保持隔离。失败注入覆盖实际抽签后的 `end-turn-fail`、`apply-throw`、`validate-fail`。
- **测试**：`test/combat-r4-04-retreat-rng.test.mjs`（1 项；第五轮 R5-02 迁移到种子 9 E 组三回合后，见下文第五轮章节）在种子 42 A 组三回合后比较直接成功与三种故障重试（历史描述）：故障均 `rolled-back` 且完整恢复旧战场/世界/消息/存档原始字节；重试后的 `debugSaveGame().save.payload.snapshot`、原始存档字节、下一场战斗世界字段（位置、参战者、距离、掩体、地面、行动者状态）及下一场首回合逐字段一致；撤退前/后/下一场生产随机调用数一致。保留 R3 普通地图接触 0/1/2 次失败重试对照测试。

### R4-05 · 有效的种子回归检查
- **修复后**：重写 `test/combat-r3-default-seed-sweep.test.mjs`，保留种子 `1、2、3、4、5、6、7、8、42、2026`，使用正常开局、仅邻格布置模板 1、真实地图点击和真实面板优先动作 `90.33 → 90.36 → 90.34 → 90.70 → 90.50`，逐回合记录可用/尝试动作、AI 选招、行动顺序、距离、回合、条件、伤害与终止原因。区分合法终态与失败：无可用按钮、所有合法动作均失败、面板不可达、状态/时间/日志未推进、事务序号复用、世界对象意外丢失、到达 60 回合上限均失败；只有验证真实死亡与 GameOver 状态后才记录玩家死亡。
- **结果**：10 个种子均到达合法 `gameover`，0 失败、0 跳过，未使用 `all-rollback` 作为通过：

| 种子 | 完成回合 | 致命条件 | 终止 |
| ---: | ---: | --- | --- |
| 1 | 11 | 197 肺部出血 | GameOver（已验证死亡） |
| 2 | 13 | 197 肺部出血 | GameOver（已验证死亡） |
| 3 | 28 | 176 低血容量性休克 | GameOver（已验证死亡） |
| 4 | 19 | 196 心跳骤停 | GameOver（已验证死亡） |
| 5 | 12 | 196 心跳骤停 | GameOver（已验证死亡） |
| 6 | 8 | 197 肺部出血 | GameOver（已验证死亡） |
| 7 | 10 | 196 心跳骤停 | GameOver（已验证死亡） |
| 8 | 5 | 197 肺部出血 | GameOver（已验证死亡） |
| 42 | 15 | 197 肺部出血 | GameOver（已验证死亡） |
| 2026 | 11 | 197 肺部出血 | GameOver（已验证死亡） |

- **独立场景**：R4-05 另有独立真实面板死亡场景（种子 8，验证 GameOver 后继状态与战斗清理）；玩家真实胜利独立场景见 R4-06，正常撤退独立场景见 R4-03 A/B。

### R4-06 · 玩家获胜、拾取与读档继续
- **可复现路径（第四轮历史：武器及双方条件夹具）**：正常角色开局（种子 2026）+ 玩家条件 25；仅邻格布置模板 1 狗人并设置条件 `[25]`、清醒；装备夹具仅通过 `debugCreateItemForTest('21.3')` 生成菜刀并放入槽 20，再通过真实攻击模式按钮切到模式 8（近战、范围 1、切割 1.2）。第五轮已明确将本场景归类为“武器及双方条件夹具”，正常条件路径见第五轮 R5-04。通过真实地图点击进入战斗、真实面板优先动作确认造成致命伤；不直接写死亡状态、不调敌人血量、不调用独立死亡接口。
- **实际结果**：32 回合后玩家以 `90.33` 击杀狗人；玩家存活、AI 从地图与战场移除、战场关闭、`battleLastAIDeath` 记录尸体 `nCorpseID=396`、七步结算顺序（death-state/remove-ai/generate-treasure/drop-items/capacity/cleanup-battle/update-world）、尸体携带物仅生成一次（`16.1` 狗人尸体，1 件掉落，地面容器归属正确，玩家获得条件 376）；回合、时钟、回合日志与消息均记录，菜刀耐久仍大于 0。
- **拾取与存读档**：通过真实物品界面双击地面尸体，原地面容器移除该 UID，玩家库存仅一份；拾取前/拾取后分别通过 `debugSaveGame` 保存，`debugLoadGameRaw` 恢复前者后再次真实双击可再次拾取，恢复后者及重复 `debugLoadGame` 不复制物品、不重复掉落、不复活敌人、不重复结算攻击；刷新页面后重新开局并 `debugLoadGame` 恢复，继续真实结束回合（等待）推进时间/回合。当前菜单存读档 UI 未接入，使用既有调试事务入口；该场景属于“仅邻格布置 + 武器及双方条件夹具”验证，与自然生成/自然装备路径分开报告。
- **测试**：`test/combat-r4-06-victory-loot-save.test.mjs`（1 项）。

### 验证与剩余限制
- 完整验证：`npm run build` 成功；`npm run test:full:fast` **272/272** 通过（68 文件、0 失败、0 跳过，281.1s）；`npm run test:fast` **5/5** 通过（6.1s）；`npm run test:infra` 全部自检通过；`npm test` **272/272** 通过（0 失败、0 跳过，约 328.4s）；`PIXI_TEST_LEGACY=1` 真实渲染 ****23/23** 通过（10 个 r3/r4 文件、0 失败、0 跳过，约 169.1s）**；`git diff --check -- tools/pixi-port` 无问题。
- 证据区分：种子扫描使用正常开局、仅邻格模板 1、真实地图/面板与生产随机流；R4-01/R4-02/R4-03/R4-04 的隔离测试按报告分别注入条件、固定抽签、故障或落点布置；R4-06 为仅邻格布置 + 武器及双方条件夹具的真实面板胜利路径；真实渲染结果来自关闭测试加速的 `PIXI_TEST_LEGACY=1` 重跑。
- 剩余限制（第四轮历史）：仍不扩展多 AI 全角色响应交换、原版二进制存档兼容、菜单存读档 UI 或原 SWF 像素级战斗 UI；第四轮落点世界触发器曾因 `skipWorldTriggers:true` 未验证（第五轮已修复）；`90.46` 仅补齐分派/基础支持，未作为本轮主验收招式；种子扫描的固定策略在 10 个默认种子中均以玩家死亡结束，玩家胜利/正常撤退由独立场景覆盖，不将胜负写入默认逻辑。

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

本轮按 `COMBAT-STAGES-19-30-FIX-R6.md` 完成 R6-01–R6-06，保留 R2–R5 的默认条件战斗、同权重选招、同序行动交换、90.39/90.40/90.46/90.47、严格种子终态、死亡结算、撤退落点与存读档校验。完整套件更新为 **72 文件 / 289 项**（新增 4 个浏览器测试文件 / 12 项：`combat-r6-01-wound-rng` 3、`combat-r6-02-ai-moves` 3、`combat-r6-03-retreat-clock` 3、`combat-r6-04-double-ai-contact` 3；`test-infra/run-shards.mjs` 预期项数 277→289，`categories.json` 增加 4 个 combat 文件，`weights.json` 增加对应权重；`test-infra/search-victory-r6.mjs` 为手动搜索脚本，不计入测试套件）。第五轮把 `90.46` 与 `90.42/90.108` 一并归为“未支持招式”的描述已纠正：`90.46` 已在 R4/R5 分派，实际是条件 68 的合法伤口效果被旧校验误判为未命中修改伤口；`90.42/90.108` 才是 AI 支持列表缺失。

### R6-01 · 90.46 拽倒、条件伤口与随机流

- **源码修复**：`src/wounds.ts` 的 `WoundHost` 回调（`worldAddCondition/worldRemoveCondition/equipDegradeInSlot/onPlayerWounded/applyCreatureField`）接受并传递事务 rng；`src/game-state.ts` 的 `removeCondition` host 透传 opts，`onPlayerWounded`、`equipDegradeInSlotForArmor`、`applyCreatureField`、`KnockDown` 143/147、`applyPointerConditionFields` 使用传入 rng；`src/medical.ts` 与 `src/ai-wounds.ts` 同步透传。`src/world-session.ts` 为条件施加增加可核验伤口来源：`CombatWoundValueSnapshot`（cut/blunt/bleed/infection/pain/staunched/splinted/healed/cutArmor/bluntArmor/conditions）、`CombatWoundChange`（slotId/slotName/before/after）与 `CombatConditionApplication`/`CombatAttackerConditionApplication` 的 `targetId`、`woundEffects`；`applyCombatConditionRaw` 记录前后伤口差异并随 `applyCombatConditionVector`/`applyCombatAttackerConditions` 写入事务记录。AI 攻击校验改为按来源集合核对：直接攻击 `woundChanges` 与已执行条件 `woundEffects` 均认可；无来源或未记录槽位变更回滚并报 `玩家伤口出现无来源变更: <slot>`；记录来源但最终无伤口变更报 `AI 命中或条件伤口未产生玩家伤口`；不豁免 90.46、不伪造直接命中。测试专用 `fault:'unrelated-wound'` 在 apply 末尾篡改槽 100 以验证校验仍有效。
- **实测成功/失败/边界**：隔离夹具（种子 2026、模板 1 条件含 143、显式抽签）中 90.46 成功：命中率 1.1175、checkRoll `[0.5]`、自身 155→98/737、目标 68 伤口效果（槽 116 `blunt 0→0.1`、`pain 0→0.1`、`healed true→false`）、152 击倒 143/147、491 声望 -5、疲劳按 `3×modifier` 记录、事务 20 次抽签且全局 `Math.random` 调用 0；失败夹具玩家条件 153 使命中率 0.6175、roll 0.99 失败，目标未获得 68/152 且伤口不变；视野不足时玩家 90.33 被 `sight` 拒绝，玩家 90.70 交换中 AI 90.46 走 `unspotted` 自动命中并保留 68 伤口来源与 152；超距 range=2 时 AI 90.46 被 `pair-range` 拒绝且正式交换选择 90.40、无 90.46 攻击；已有伤口槽 116（cut 0.02/blunt 0.05/bleed 0.01）叠加后变为 cut 0.02/blunt 0.15/bleed 0.01；无关伤口故障回滚并报 `玩家伤口出现无来源变更: 100`，状态逐字段恢复。
- **故障重试与随机流**：三组同开局对照（直接成功、apply-throw 一次后重试、连续两次后重试）均使用显式 400 抽签；每次故障在目标条件/伤口/EndDMTurn 之后抛出，记录 `rngDraws=57`、`rngCommitted=0`、`rngCursor=0`、`stateUnchanged=true`，回滚后世界检查点与故障前完全一致，显式抽签下全局 `Math.random` 调用为 0；重试后的伤口、数值、条件、行动日志、资源、回合日志及下一回合 `90.70` 结果与直接成功逐字段一致。
- **种子 14 回归**：真实面板执行 `90.32 → 90.34 → 90.34 → 90.36×7` 到第 10 回合后，分别从独立相同开局尝试 `90.33/90.36/90.70`，三者均越过原阻断点提交：AI 选 90.46、成功 normal、目标 68 伤口效果与 152 击倒（143/147）、自身 155/737、491 声望与疲劳均记录，生产随机调用增量等于事务 `rngDraws`；`90.33` 组继续真实面板 `90.40`（AI 自然选 90.42）、`90.33`、`90.33`，第 14 回合进入合法 GameOver，核对 `battleLastPlayerDeath`（致命条件 196、battle 关闭、AI 376/清理）、`gameOver.active=true`、世界清空与 GameOver 步骤，而非错误回滚或假终态。
- **测试**：`test/combat-r6-01-wound-rng.test.mjs` 3 项全部通过。

### R6-02 · 90.42 翻滚闪避与 90.108 向后爬行

- **源码修复**：`src/battle-runtime.ts` 将 `90.42` 加入 `SUPPORTED_AI_MOVE_IDS`/`SUPPORTED_PLAYER_MOVE_IDS`/`isSupportedMovementMove`，将 `90.108` 加入 `SUPPORTED_AI_MOVE_IDS`；`src/world-session.ts` 移动预检 `positionalMoves` 加入 `90.42`，正式 AI 响应复用移动事务的配对条件 `209 ChangeRangeAll`、`CheckRetreat`（类型 7）、自身条件 152/153/155/737 与 98/339、疲劳/双向距离/顺序/回滚。`test/combat-movement.test.mjs` 原“玩家 90.42 未启用”断言在能力确实变化后改为未支持动作 `90.109`，保留未支持动作负向覆盖。
- **90.42 实测**：自然种子 14 第 12 回合真实面板 `90.40` 后 AI 选 `90.42`（group `all`、groups `fallBack/retreat/position`、主判定 `always`）；配对 209 `chanceType=7`、`chance=-0.1`、roll 约 0.531、`success=false/applied=false`，双向距离保持 `[1,1]`；自身应用 152（新增 152/147）、153、155→98、737，疲劳 `3×0.5=1.5`，下回合 AI 选招合法。隔离同状态显式抽签（选择抽签 `arr[7]=0.9`、配对 roll 0.5）验证 CheckRetreat 通过：`chance=1`、`success/applied=true`、双向距离 `[1,1]→[2,2]`；隔离长距夹具（range 25、双方视野、`opponentMoveId=90.40`）验证有限概率：`chance=0.4`，roll 0.01 通过（25→26）、roll 0.99 失败（25→25）。`second-action-fail` 整轮回滚并恢复检查点；缺失 143 时 90.42 被 `condition` 拒绝且零抽签。
- **90.108 实测与自然证据缺口**：隔离合法状态（模板 1 条件含 143 与 158，`factionRep[0]=5`，显式抽签）AI 从 `fallBack` 组选 `90.108`，正式响应玩家 `90.70` 后提交：主判定 `always`、零抽签；自身 98、339 应用，配对 209 类型 0 `change-range-all` 使双向距离 `[0,0]→[1,1]`，疲劳 `1×0.5=0.5`；`98` 在 EndDMTurn 0.01h 到期，339 保留；下一回合 AI 选招合法。`second-action-fail` 整轮回滚；缺失 143 或带 144 时 `90.108` 被 `condition` 拒绝且零抽签。自然路径证据缺口：默认种子扫描 `1..8,42,2026` 与种子 14 优先策略均未自然选中 `90.108`（默认十种子均合法 GameOver）；保留可重放的合法状态/抽签隔离测试，并如实报告该缺口。
- **测试**：`test/combat-r6-02-ai-moves.test.mjs` 3 项全部通过。

### R6-03 · 超过 60 秒撤退失败重试与计时器

- **源码修复**：`CombatWorldSnapshot` 增加 `lastTensionMs` 并纳入事务 capture/restore；`WorldSession` 新增可控单调时钟（`monotonicNow`、`debugSetMonotonicNowForTest`、`debugTensionClockState`），`createTensionNow` 与 `encounterCheck` 使用该时钟并保持原版严格 `> 60_000`；`serializeCombatSnapshot` 不持久化浏览器相对的 `lastTensionMs`，`deserializeCombatSnapshot` 以当前 `monotonicNow()` 恢复，避免跨页面/刷新把旧相对时间当作绝对时间；生成成功才更新 `lastTensionMs`，生成失败不更新时间。
- **可控时钟实测**：种子 9 三回合后，`59999ms` 与恰好 `60000ms` 均不生成（事务 41 抽签、`lastTensionMs` 保持 100000、两者存档快照相同）；`60001ms` 生成模板 26 新生物 ID 2 @ `(21,160)`（事务 62 抽签、`lastTensionMs=160001`、elapsed=0）；`validate-fail` 一次/连续两次均 `rolled-back`（记录 62 抽签、状态/检查点/存档字节恢复、生成生物回滚、计时资格恢复 60001ms），面板重试后的存档快照、原始存档字节、世界/生物/地面/库存/日志/触发器/条件与直接成功逐字段一致；重试后立即再查（传送后 `debugCreatureStep`）不重复生成且计时不变；`debugSaveGame` 快照无 `lastTensionMs`，以 500000ms 测试时钟读档后恢复为 `lastTensionMs=500000,elapsed=0`。另以 66 只生物达到上限验证 elapsed=60001ms 但 `createTension` 返回 0 时 `lastTensionMs` 不更新。真实渲染 61 秒端到端对照（`PIXI_TEST_LEGACY=1`，种子 9 三回合后两组并行实际等待 61 秒）：直接组与 validate-fail 重试组均在 `(21,160)` 生成 ID 2 模板 26 生物、事务 `committed` 62 抽签、turns=4、battle/blocked 为 null、无页面错误；故障组先 `rolled-back`（62 抽签，仅保留原 AI）并恢复计时，重试后与直接组的存档快照和原始字节完全一致（`equalSnapshot=true`、`equalRaw=true`），总墙钟 70.4s。
- **测试**：`test/combat-r6-03-retreat-clock.test.mjs` 3 项全部通过。

### R6-04 · 普通地图接触双 AI 的入口保护

- **源码修复**：`encounterCheck` 在 `createBattleAtCurrentHex` 后调用共享 `battleExchangeCapabilityIssue`，不支持时清空 battle/battleEntry/blocked/pending 并返回 `contactFailure:true`，原因包含目标格、参与者与“阶段二十一仅支持单一 AI 与单一玩家的行动交换”；`movePlayer` 复用既有完整回滚。新增 `multiAIContactIssue` 供 `blockCreature`/结束回合/睡眠休息预检/自动回合路径识别同格多 AI 接触：`blockCreature` 不再创建三战斗者战场，按回滚语义输出诊断且不设置 blocked；正式移动/调试建模入口语义分离（`debugCombatTransactionCreate` 仍保留多 AI 建模能力）。
- **实测**：种子 42 首邻格 `(20,161)` 布置两只模板 1 后真实点击：`lastMove.result='rejected'`、`reason='unsupported-contact'`，诊断含 `目标格 (20,161) 参与者 [ai:1, ai:2, player]`、能力原因与“完整回滚”；battle/battleEntry/blocked 均为 null，坐标/AP/日期/生物条件/装备与物品 UID/存档字节不变，仅追加拒绝诊断；连续尝试不累积副作用，之后真实点击另一合法格 B 仍正常进入单 AI 战斗。0/1/2 次失败尝试后的 B 战场状态与首回合（AI 90.22、距离、行动、回合推进）逐字段一致。结束回合时玩家格存在两只 AI 也完整回滚（回合/日期不变、无 blocked/战场、可继续移动到另一格）。单 AI 正常接触、三 AI 拒绝、专属遭遇 1328、模板 3 装备失败负向仍原子拒绝/回滚；R5 撤退 A–E 与 R3 接触重试保留。
- **回归冲突修复**：首次 `test:full:fast` 发现 `combat-r4-03-retreat-landing.test.mjs` R5-01 C 组缺少 `撤退落点 (20,159)` 前缀（R6-04 新能力拒绝先于落点包装），源码在撤退落点对能力拒绝补回 `撤退落点 (x,y) 遭遇未结算: ...`，保留 R5 原因片段；`combat-r3-retreat-bystanders.test.mjs` 种子 30 count=1 撤退后结束回合自然出现两只 AI 同格，按 R6-04 新边界将原“允许 2–3 战斗者并推进回合”断言改为回滚断言（回合/日期不变、无 battle/blocked、含目标格/参与者/完整回滚诊断），0/2 旁观者场景保持原断言。两文件与 R6-04 定向 13/13 通过，全量复跑通过。
- **测试**：`test/combat-r6-04-double-ai-contact.test.mjs` 3 项全部通过。

### R6-05 · 偶发失败与真实界面状态同步

- **根因与修复**：`src/world-screen.ts` 的 `syncButtons` 原先在每个 ticker 帧把 `b.status` 重置为 `'up'`，若 pointerdown/pointerup 之间插入帧，`pressedButton` 已失配导致真实点击被丢弃（搜刮面板偶发不打开）；现仅重置 `b.status==='down' && b!==this.pressedButton`。`src/main.ts` 的 `getState` 原先先 sync/snapshot 再切换 GameOver，死亡当帧可能读到 world 快照且回合未变；现先检查 `phase==='world' && engine?.gameOver?.active` 并 `openGameOver()`，再 sync/snapshot，活人响应仍严格核对回合/日期/日志/roundsResolved 各推进一次，死亡仍核验真实 `battleLastPlayerDeath`/GameOver 清理。
- **测试改造**：`test/save-restore-exploration.test.mjs` 搜刮打开/选物/确认/关闭改为有限 2000ms 可观测条件等待，超时输出阶段/坐标/面板/消息现场；`test/combat-r3-default-seed-sweep.test.mjs` 每次确认后有限 2000ms 等待事务序号前进或 GameOver/世界切换，超时记录 `no-response` 现场，不无条件长延时、不重复点击、不跳过失败。
- **复测**：`save-restore-exploration.test.mjs` 单跑 3/3 独立重复均 3/3 通过（约 12.4s/次）；`combat-r3-default-seed-sweep.test.mjs` 单跑 3/3 独立重复均 2/2 通过（约 68.8/70.1/66.0s）；并发与真实渲染复测：`test:full:fast`（6 workers，72 文件 289/289）与 `npm test`（4 workers，289/289）均通过；`PIXI_TEST_LEGACY=1` 真实渲染 15 文件 43/43（含 `save-restore-exploration` 与 `combat-r3-default-seed-sweep`）通过。
- **测试**：保留上述两个既有文件，不新增 R6-05 文件。

### R6-06 · 正常条件获胜、拾取、读档与继续

- **夹具分层**：保留 `test/combat-r4-06-victory-loot-save.test.mjs` 为 **武器及双方条件夹具**（种子 2026、玩家条件 25、模板 1 条件 `[25]`、菜刀 21.3 槽 20 模式 8），不冒充正常条件路径；正常取得装备链仍未移植。
- **正常条件搜索（仅武器夹具，保留双方正常初始条件）**：使用新脚本 `test-infra/search-victory-r6.mjs`（真实地图/面板点击、生产随机流、优先级 `90.33 → 90.36 → 90.40 → 90.32 → 90.34 → 90.70 → 90.50`）与等价生产事务扫描：菜刀 `21.3` 模式 8 扫描种子 `2026,1..40`（41 个）全部合法 GameOver；扳手 `21.4` 模式 9 扫描种子 `2026,1..20`（21 个）全部合法 GameOver；没有自然胜利、撤退或 `all-rollback` 未完成样本。最接近正常条件样本（真实面板逐回合）：种子 2 持续 41 回合，AI 最低血量 0.3766、最多 7 处伤口，玩家第 41 回合死于致命条件 197（急性肺出血）；种子 21/12/37 分别为 35/34/34 回合且全部合法 GameOver。可重复命令：`node test-infra/search-victory-r6.mjs --seeds=2026,1,2,3,4,5,6,7,8,9,10 --weapon=21.3 --mode=8`。
- **结论与剩余缺口**：R6-01/R6-02 修复后正常条件对局不再卡在 90.46/90.42/90.108，双方正常条件、仅提供武器夹具下玩家仍在狗人死亡前因致命伤口/失血死亡；正常条件获胜+拾取+读档路径仍未达成，没有正常条件胜利回归可固定，未用条件夹具结果代替，未修改命中/伤害/平衡/随机顺序或按种子特判。
- **R6-06 结论**：R4-06 武器及双方条件夹具继续通过；正常条件路径按实际缺口报告。

### R6 最终验证

- `npm run build`：EXIT 0（`gen.mjs`、`tsc --noEmit`、`build.mjs`）。
- `npm run test:full:fast`：首次 72 文件 287/289（失败 `combat-r3-retreat-bystanders` 与 `combat-r4-03-retreat-landing`，见 R6-04 回归冲突修复）；修复重建后复跑 **289/289 通过**（72 文件、0 失败、0 跳过，340.2s）。
- `npm test`：**289/289 通过**（0 失败、0 跳过，403.6s）。
- `npm run test:fast`：**5/5 通过**（6.1s）。
- `npm run test:infra`：全部 fixture 自检通过（5 项）。
- `PIXI_TEST_LEGACY=1` 真实渲染（15 个 r3–r6 文件 + `save-restore-exploration`）：**43/43 通过**（0 失败、0 跳过，317.9s）。
- `git diff --check -- tools/pixi-port`：无问题。

## 阶段 31–50（COMBAT-STAGES-31-50-NEXT）

- **已完成并验证**：
  - 阶段 31–36：AI/玩家死亡预检、战场关闭、尸体与装备掉落事务、死亡条件队列与清理（新增 `test/combat-r7-death-queue.test.mjs` 3 项）。
  - 阶段 40：世界剧情触发器 12 → 遭遇 67 的真实界面/响应/快照回滚与 unique 触发器消费（新增 `test/world-story-encounter.test.mjs` 2 项）。
  - 阶段 42–43：CleanAndDress 条件 552 与夹板/绷带 UID 持久化（新增 `test/medical-fixation.test.mjs` 2 项）。
  - 阶段 44：Crippled 左右手掉落/连锁/双臂隐藏、EndTurn 143 双腿要求（新增 `test/stage-crippled.test.mjs` 3 项）。
  - 阶段 45：`GameData.barterHexes` 解析与 `WorldSession.restockShops`（清空商店地面、按 treasure 23/3/558 补货、BARTER_SELL/BUYSELL、容量失败/故障注入原子回滚、跨日条件 807 带计时、存档不重复生成；新增 `test/stage-restock-shops.test.mjs` 3 项）。
  - 阶段 46：按 AS3 `BarterHex`/`ItemInstance.GetTotalValue`/`GUIInventory` 实现真实库存面板交易（携带物拖到商店地面出售、商店地面拖入/双击购买、金钱变化、非法物品/模式/货币/容量拒绝、故障回滚、存读档 UID 与归属保持、交易不推进时间/不触发战斗；新增 `test/stage-shop-barter.test.mjs` 3 项）。仓库实际没有路线文档提到的 `Shop.as`/`shops.xml`，商店交互在 AS3 中由 `BarterHex.as` + `barterhexes.xml` + `GUIInventory.as` 的地面槽交易路径完成。
- **未完成/限制（如实报告）**：
  - 阶段 37 正常条件完整胜利仍未达成（R5/R6 已有证据：玩家在 AI 死亡前死于致命伤口/失血；未用条件夹具冒充）。
  - 阶段 38/41/47 主要依赖既有实现与既有测试（`combat-ai-equipment`、`save-restore-exploration`、`stage9` 等），本轮未新增专门覆盖或完成全部剩余持久化项。
  - 阶段 39 战斗后遭遇队列仍仅支持 Encounter 236，AI 专属遭遇/多命中世界触发器/非战斗分流未推广。
  - 阶段 48–50 的长流程组合测试、逐项 AS3 对照与真实渲染总体验收未全部完成；已执行的门禁见下方本轮验证。
- **本轮验证结果**：`npm run build` 通过；`npm run test:full:fast` **305/305**（78 文件，0 失败/0 跳过，约 336.6s）；`npm test` **305/305**（0 失败/0 跳过，约 440.2s）；`npm run test:fast` **5/5**；`npm run test:infra` 全部通过；`git diff --check -- tools/pixi-port` 无问题。真实渲染（`PIXI_TEST_LEGACY=1`）阶段 31–50 总体验收尚未完整执行。
- **旧测试适配**：阶段 40 使触发器 12 → 遭遇 67 成为受支持剧情遭遇，`test/combat-r4-03-retreat-landing.test.mjs` R5-02 从“撤退落点未结算阻断并回滚”更新为“撤退提交、打开遭遇 67、unique 触发器 12 消费、战后条件 376 应用”，其余 7 项保留。
- **本轮测试登记**：`test-infra/categories.json`（world 增加 `medical-fixation`、`stage-restock-shops`、`stage-shop-barter`）、`weights.json` 与 `run-shards.mjs` 预期项数 305；`test-fast/README.md` 与 README 轮询间隔已改为每 10 秒。


## 第七轮续作（R7-01–R7-06，当前有效边界）

本轮按 `COMBAT-STAGES-37-39-41-47-50-CONTINUE.md` 完成 R7-01–R7-06。完整套件更新为 **84 文件 / 319 项**（新增 6 个测试文件 / 14 项：`combat-r7-death-audit-consistency` 2、`world-encounter-queue` 4、`combat-r7-rewards-camps` 3、`combat-r7-normal-victory` 1、`save-persistence-audit` 2、`long-flow-r7` 2；`test-infra/run-shards.mjs` 预期项数 305→319，`categories.json` 与 `weights.json` 已同步；`test-infra/search-victory-r7.mjs` 为手动搜索脚本，不计入测试套件）。

### R7-01 · 清理死亡审计与当前实现的矛盾

- `src/world-session.ts` 的只读死亡审计 blocker 文案已更新为当前真实能力：`death audit 事务硬禁用死亡结算` 保留只读说明；`AI 死亡链尚未实现`、`尸体 treasure 尚未实现` 等改为指向真实 `applyAIDeathSettlement`/`applyPlayerDeathSettlement` 与尸体 treasure/DropItem 已实现，同时继续保留 LootHex/DepositLoot、多 AI 死亡等未支持分支的阻断；审计仍保持只读，不执行死亡结算。
- 测试：`test/combat-r7-death-audit-consistency.test.mjs`（2 项）验证诊断文案与真实死亡入口/只读语义一致，并确认真实玩家死亡仍由独立事务结算、未支持多死亡继续拒绝。

### R7-02 · 战斗后 Encounter 队列

- `src/game-state.ts` 的 `SUPPORTED_WORLD_ENCOUNTER_IDS` 扩展为 `[67, 23, 134, 1399, 2215]`，并区分战斗、搜寻、剧情和其他非战斗遭遇：`encounterKind`、`pendingWorldEncounter`、`consumePendingCombatEncounter` 与 AI/玩家死亡预检对未结算 pending 队列保持原子阻断；未支持类型不会被当作 Encounter 236 放行。
- `src/main.ts` 处理战斗后 236 队列并暴露只读 `debugEncounterKind`/`debugWorldEncounterIssue`。保留 236 既有回归。
- 测试：`test/world-encounter-queue.test.mjs`（4 项）覆盖 AI 专属遭遇 1399 排在战斗 236 前并通过真实遭遇面板响应、前置条件/XML 顺序阻断、多个世界触发器按 XML 顺序入队且唯一触发器只消费一次、混合支持与不支持触发器原子阻断且不消费唯一触发器。

### R7-03 · 搜寻、营地和遭遇奖励组合

- `src/game-state.ts` 的 `enterEncounter` 奖励放置按 AS3 `UpdateEncounterItems` 接入 group 12 营地路径（`campService.tryPlaceFoundCamp`）；世界模式地面/营地容量不足均抛错触发 `beginWorldEncounter`/`confirmWorldEncounter` 完整回滚，非世界模式保留原 unplaced 行为；`captureWorldEncounterState`/`restoreWorldEncounterState` 增加 `messages` 快照恢复。
- `src/world-screen.ts` 的 `debugMapAudit` 增加 `campItemsMax` 与 `campHomeHex`；`src/camps.ts` 复用 `tryPlaceFoundCamp`/`removeCampByDefId`。
- 测试：`test/combat-r7-rewards-camps.test.mjs`（3 项）覆盖 2215 的营地 `12.11` + 地面 `26.16` 奖励、`nCampItems`、存/读/刷新/重复读、地面与营地容量溢出完整回滚及释放后重试、搜寻与营地奖励组合在存/读/刷新/重复读及邻格重新搜寻下不复制/不丢失且不消耗触发器。保留 `save-restore-exploration` 与商店测试。

### R7-04 · 正常条件玩家胜利

- **修复的新阻断**：`src/world-session.ts` 的 `updateAICombatConditions` 允许 AI 定时条件 `idNext` 转移（按玩家条件引擎同序 roll/chanceNext/添加或移除；193 心跳骤停→196 心跳骤停而死进入既有 AI 死亡结算）；`EndDMTurn`/`CombatResponse` 提交后补发 `aiDeath.messages`/`playerDeath.messages`。
- **正常胜利路径（已重放）**：新游戏通过真实 newgame UI 选择技能 `91.3,91.8,91.9,91.5`（正常获得条件 50/51/60/72；未注入条件 25，未修改玩家生命/伤口），AI 使用自然模板 1 狗人（自然条件 `[38,50,51,52,57,60,72,81,124,149,473,492,493,577]` 与自然装备）；仅使用**武器夹具**菜刀 `21.3` 模式 8（`debugCreateItemForTest` + 槽 20，单独标记，正常取得链未移植）。种子 2026 经真实地图点击接触、真实战斗面板按 `90.33,90.36,90.40,90.32,90.34,90.70,90.50` 20 回合获胜，AI 死于定时条件 193→196。
- **完整重放**：`test/combat-r7-normal-victory.test.mjs`（1 项）覆盖真实地图点击接触、真实战斗面板、死亡断言、真实物品界面拾取狗人尸体 `16.1`、拾取前/后存读档、重复加载、页面刷新后读档、通过真实物品界面双击放下过重尸体（清除条件 56）并执行真实地图移动。未强制命中/固定伤害、未替换 AI 条件、未改生命/伤口、未调用独立死亡接口、未按种子改变运行时逻辑；`test-infra/search-victory-r7.mjs` 记录正常条件搜索方法（不计入套件）。

### R7-05 · 存档持久化审计

- **持久化补齐**：`CombatWorldSnapshot` 增加并序列化/恢复 `immunities`、`visited`、`visits`、`transitions`、`leftFacility`、`randTriggerAreas`；修复刷新到不同随机世界后随机触发器区域与事件历史/免疫状态丢失的问题。
- **校验加固**：`validateSnapshotRestoration` 增加免疫、事件历史/转移、触发器剩余/已消费/随机区域、待处理/战斗遭遇队列、战斗日志与 AI 生物/模板/坐标/条件/阵营声望/路径点/装备库存父子关系校验（复用 `validateAIInventoryPlain`）；读档预检拒绝含未结算 `blocked`、`pendingWorldEncounter`、`pendingEncounters` 或 `combatEncounterQueue` 的存档。既有保存预检继续拒绝在未结算队列/战斗中写入部分存档，损坏/非法引用原子拒绝且不污染当前世界或原存档字节。
- 测试：`test/save-persistence-audit.test.mjs`（2 项）逐字段比较保存前/加载后/刷新后/重复加载后的 AI 生物/装备/伤口/条件/死亡状态/UID、地面/营地/尸体/拾取物/容器父子关系、触发器/队列、医疗固定物/商店库存/金钱/已知配方、战斗关闭记录/最后行动日志与事件历史；活人存档的 GameOver 保持 null，含 GameOver/未结算队列的存档按契约拒绝（真实 GameOver 与存档删除由既有 `combat-player-death` 覆盖），并覆盖损坏存档、AI/玩家非法父子引用、未结算队列拒绝及真实 pending 世界遭遇保存阻断。

### R7-06 · 长流程与最终验收

- **故障注入发现并修复**：`src/game-state.ts` 的 `barterTransaction` 在失败回滚时原先只恢复库存/金钱/barter 地块，会残留出售触发的条件（过重 56→轻便 102）与消息；现改为保存并恢复完整世界快照 + 消息，使交易故障重试与直接成功一致。
- 测试：`test/long-flow-r7.test.mjs`（2 项）：
  1. 真实移动 → 真实触发器 12/遭遇 67 面板响应 → 真实搜寻面板 + 2215 营地/地面奖励（调试世界遭遇入口）→ 故障确认/故障存档重试 → 刷新/读档 → 真实地图继续移动；记录事件队列、搜寻随机抽签游标、条件、伤口、物品 UID、营地、触发器、时间与事件历史。
  2. 接触战斗（明确使用 R4-06 武器及双方条件夹具；正常条件胜利由 R7-04 独立覆盖）→ AI 死亡/尸体掉落 → 真实物品界面拾取 → 真实医疗界面（伤口与绷带为测试夹具）包扎 → 故障交易回滚后真实物品界面商店出售 → 故障存档/读档刷新 → 继续移动；记录战斗事务 RNG 游标/抽签、事件队列、条件、伤口、物品 UID、营地、触发器与时间。
- 两条流程均对主要事务做一次故障注入并与直接成功比较（故障存档回滚后重试与直接成功存档字节完全一致；故障交易/确认回滚后世界检查点不变）。

### R7 最终验证

- `npm run build` 成功；`npm run test:full:fast` **319/319**（84 文件、0 失败、0 跳过，370.9s）；`npm test` **319/319**（0 失败、0 跳过，450.1s）；`npm run test:fast` **5/5**（6.4s）；`npm run test:infra` 5 项自检全部通过；`git diff --check -- tools/pixi-port` 无问题。
- 完整 `PIXI_TEST_LEGACY=1` 真实渲染模式全量套件 **319/319**（84 文件、0 失败、0 跳过，593.7s，6 workers），覆盖路线指定的 `combat-r7-death-queue`、`world-story-encounter`、`medical-fixation`、`stage-crippled`、`stage-restock-shops`、`stage-shop-barter`、新增队列/持久化/奖励/长流程/正常胜利测试及全套其余文件。首次完整真实渲染 318/319，仅 `long-flow-r7` flow2 在 5s 医疗界面等待超时；提高该测试等待上限后单文件真实渲染 2/2（40.2s）、fast 2/2（29.3s），随后完整真实渲染复跑 **319/319**。
- 证据边界：R7-04 是正常 newgame 技能/自然狗人 + 仅武器夹具菜刀 `21.3` 模式 8 的真实面板正常条件胜利；R7-06 flow2 的战斗与双方条件使用 R4-06 夹具、医疗伤口/绷带为夹具，flow1 的 2215 通过调试世界遭遇入口，搜寻/剧情/移动/物品 UI/医疗 UI/商店 UI/存档刷新为真实操作。


## 阶段 51–86 续作（当前有效边界）

本轮按 `PIXIPORT-STAGES-51-86-NEXT.md` 开始实施阶段 51–86。当前完整套件更新为 **91 文件 / 342 项**（阶段 51 新增 2 个测试文件 / 4 项：`unit-starting-equipment` 2、`combat-s51-starting-equipment` 2；阶段 52 新增 2 个测试文件 / 8 项：`unit-loot-rng` 4、`combat-s52-loot-rng` 4；阶段 53 新增 1 个测试文件 / 2 项：`combat-s53-natural-weapon-entry` 2；阶段 54 新增 1 个测试文件 / 1 项：`combat-s54-natural-victory` 1，并更新 `combat-r7-normal-victory` 1 项；阶段 55 新增 1 个测试文件 / 8 项：`combat-s55-post-combat-encounters` 8；`test-infra/run-shards.mjs` 预期 319→342，`categories.json` 与 `weights.json` 已同步）。

### 阶段 51 · 自然武器与起始装备来源

- **起始装备事务**：新增 `src/starting-equipment.ts`，按 `DM.StartGame`（`src/DM.as:150-164`）生成 `78.4@11`、`88.0@23`、`89.0@5` 三件真实 `ItemInstance`；使用 `spawnFullItem` 等价 `DataHandler.GetItem`/`ItemInstance.ItemDefinition` setter（`src/ItemInstance.as:1405-1449`），逐件执行组件与内容物 `GetTreasure` 抽签（空表 3 每组仍抽 1 签，每件 2 抽，共 6 抽），校验槽位、耐久（均为 1）、`parentUid`/`componentOf`/`contents`/`components` 父子关系与 UID 唯一；放置时经真实 `InventorySystem.moveToSlot` 应用装备条件 19/136/681。
- **原子回滚**：缺失物品定义、槽位缺失、槽位拒绝、槽位占用在预检阶段零抽签零变更拒绝；apply/validate 故障注入恢复库存快照、`nextUid` 与条件快照，重试结果与直接成功一致。
- **自然新游戏接入**：`EncounterEngine.initState` 接入该事务并暴露只读 `debugStartingEquipmentAudit` 与隔离事务 `debugStartingEquipmentTransactionForTest`；真实 newgame 技能 `91.3,91.8,91.9,91.5` 起始携带物品仅 3 件起始装备，保存/加载/刷新/重复加载保持 UID 1/2/3、槽位、耐久与条件一致。
- **自然 AI 装备**：模板 1 狗人接触时经 `ensureNaturalAIEquipment` 实例化真实私有装备状态：treasure 3 空表 0 件物品、0 未放置、基础攻击模式 7、`earlyReturn=true`（无 151），不使用调试装备；模板 3 装备事务因不支持模板被原子拒绝（0 抽签、世界/玩家库存/日期/条件不变）。
- **测试与证据**：`test/unit-starting-equipment.test.mjs` 2 项、`test/combat-s51-starting-equipment.test.mjs` 2 项；定向组合 `unit-starting-equipment + combat-s51-starting-equipment + combat-ai-equipment + combat-r7-normal-victory + save-persistence-audit + stage1` 18/18 通过（41.8s）；`npm run build` 成功；`npm run test:full:fast` **323/323**（86 文件、0 失败、0 跳过，379.0s）；`npm run test:fast` **5/5**（6.1s）；`npm run test:infra` 5 项通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s51-starting-equipment` 2/2（14.4s）；`git diff --check -- tools/pixi-port` 无问题。
- **回归夹具修复**：新增起始装备 6 次原生抽签改变了隐式 `Math.random` 产生的玩家 leader，导致 `combat-multi-ai`、`combat-ai-death`、`combat-battle-exit` 的 player 在前顺序断言失败；三处夹具用正式 leader 调试 API 显式固定顺序，保留原断言强度，复跑全量通过。
- **已知限制**：正常起始装备按原版无武器；阶段 54 已用自然新游戏技能/缺陷/起始装备固定种子 2026 自然胜利并移除 R7 正常胜利的菜刀 `21.3` 夹具依赖（R4-06 等仍保留明确夹具，不冒充自然胜利）；自然搜刮/取得武器链尚未移植。

### 阶段 52 · 装备生成随机流 parity

- **RNG 与抽签 trace**：新增 `src/rng.ts`，实现 `DM.Rand` 的 `RAND_FLAT`/`RAND_LOW`/`RAND_MID`/`RAND_HIGH` 公式（`src/DM.as:730-746`）与 `LootRollTrace` 类型；`src/loot.ts` 的 `LootGenOptions.onRoll` 按真实顺序记录每次抽签：每个逗号 group 的 `treasure.ticket`、命中条目的 `treasure.amount`、嵌套表 `treasure.nested`、组件 `item.component:<id>`、内容物 `item.contents:<id>`、`item.headline`、`item.recipeSubgroup`、`item.recipeHint`（`try-10`→`try-1` 失败重试）、`camp.modifier`（0–4）与 `item.durability`（wear 原始值 × 定义耐久）。
- **事务日志**：`src/starting-equipment.ts` 汇总 3 件起始装备的 6 次全局序号 trace，经 `debugStartingEquipmentAudit().rollTrace` 与隔离事务结果暴露；`src/world-session.ts` 的 AI 死亡结算记录 `corpseTreasure.trace` 并在 validate 中校验序号与事务 rolls 前缀一致；`src/ai-equipment.ts` 与 AI 装备事务记录完整 `rollTrace`，并校验数量等于 `rollsConsumed`；`src/creature-world.ts` 的 detection/sleepDebt/foodDebt/waterDebt/初始伤口改用 `dmRand(DM_RAND.LOW, …)`，抽签顺序不变。
- **原版依据**：`src/TreasureGroup.as:28-110`（group 顺序、ticket、amount、嵌套与 wear）、`src/ItemInstance.as:1405-1449`（组件先于内容物、camp/recipe hint 在 setter 后）、`src/DataHandler.as:1740-1775`（XML `aTreasures` 顺序与 `ptAmount` 转换）、`src/DM.as:730-746`（RAND 变换）、`src/ItemRecipeHint.as`（最多 10 次配方提示重试）。
- **测试与证据**：`test/unit-loot-rng.test.mjs` 4 项（DM.Rand 公式；固定种子起始装备 6 抽 trace；真实表 454 XML 顺序/嵌套表/耐久与内容物父子关系；apply/validate 故障回滚后重试 trace/库存一致及 headline/camp/recipeHint 站点）；`test/combat-s52-loot-rng.test.mjs` 4 项（自然新游戏种子起始装备 trace；隔离事务显式 rolls 零全局 `Math.random` 调用与故障重试；AI 死亡事务尸体宝物 trace 与 rolls 前缀；模板 2 AI 装备事务 trace 与 `rngDraws`/`rollsConsumed` 一致）。定向 10 文件 35/35 通过（39.9s）；`npm run build` 成功；`npm run test:full:fast` **331/331 通过**（88 文件、0 失败、0 跳过，374.2s）；`npm run test:fast` **5/5**（6.2s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s52-loot-rng` 4/4（18.1s）；`git diff --check -- tools/pixi-port` 无问题。
- **已知限制**：自然 AI 接触时的 AI 装备实例化尚未把 trace 写入 `battleLast…` 世界审计字段（其抽签仍通过事务 RNG，调试 AI 装备事务已可审计完整 trace）；`RAND_HIGH` 已在 `dmRand` 与公式单元测试覆盖，当前装备/宝物生成路径没有直接使用 `RAND_HIGH` 的抽签；R7 正常胜利菜刀夹具依赖已在阶段 54 移除。

### 阶段 53 · 自然武器战斗入口

- **自然战斗状态**：`BattleActor` 增加自然装备派生的 `encumberance`、`armorCut`/`armorBlunt`、`armorResolution`；`createBattleAtCurrentHex` 与 `syncBattlePlayerActor`/`syncBattleActorFromCreature` 从真实玩家背包负重（起始 3 件 0.165kg）、玩家伤口槽护甲（条件 19 衣服的 `ArmorWound` 合计切 0.12/钝 0.06）与 AI 私有装备库存负重/护甲（模板 1 为 0、已知）同步，未解析 AI 装备/条件保持 `unresolved` 阻断。
- **面板与预检**：战斗面板 `sides` 暴露 `armorCut`/`armorBlunt`/`armorResolution`/`encumberance`，文本新增 `近战距离：配对/玩家有效/双方模式射程` 与 `护甲/负重：` 行；自然玩家基础模式 `拳头(1/0/1)`、AI 模板 1 自然模式 `爪子(7/0/1)`、无充能配置/弹药均正确显示，`90.33` 在自然配对距离未进入近战射程时保持阻断，未支持行动（如 `90.35`）不提供并保持原子拒绝。
- **测试与证据**：`test/combat-s53-natural-weapon-entry.test.mjs` 2 项（自然新游戏技能 + 自然狗人接触，无任何武器/条件夹具：自然模式/弹药/近战距离/护甲/负重、面板只读预检、未支持行动拒绝、真实点击首回合 `90.70` 响应事务提交；多 AI 接触与模板 3 未支持装备失败保持地图/世界/存档不变，随后有效接触仍可建立自然战斗）；定向 11 文件 36/36 通过（59.8s）；`npm run build` 成功；`npm run test:full:fast` **333/333 通过**（89 文件、0 失败、0 跳过，385.1s）；`npm run test:fast` **5/5**（6.2s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1` 真实渲染 `combat-s53-natural-weapon-entry` 2/2（10.8s）；`git diff --check -- tools/pixi-port` 无问题。
- **已知限制**：自然开局按原版无武器；阶段 54 已用自然技能/自然缺陷/自然起始装备固定种子 2026 自然胜利并移除 R7 正常胜利的菜刀 `21.3` 夹具依赖；模板 2+ 复杂装备/护甲继续由 `checkSettledBlankEquipment` 与 `armorResolution` 正式阻断。

### 阶段 54 · 自然条件下的胜利搜索

- **搜索工具扩展**：`test-infra/search-victory-r7.mjs` 支持 `--unarmed=true` 自然无武器校验（自然 `拳头` mode 1、`itemUid=null`）、`--skills`/`--flaws` 通过真实 newgame UI 选择、`--logFile` 输出完整逐回合行动日志；每回合记录 `committed`/`enabled`/`attempts`/`actions`（含伤口与 `aiDeath`）/`aiMove`/`range`/`playerBlood`/`aiBlood`/`aiWounds`/`playerWounds`/`playerConditions`，初始记录 `skills`/`traits`/`playerConditions`/`playerEquipment`/`playerAttackMode`/`playerWounds`。搜索脚本不调用调试武器、调试条件、调试伤口/生命/命中/伤害或 AI 条件修改。
- **固定自然胜利种子**：种子 `2026`，自然 newgame 技能 `91.3,91.8,91.9,91.6` + 自然缺陷 `96.1`（真实 UI 选择，预算 17；自然条件 50/52/58/60/72，无调试条件 25），起始装备仅 `78.4@11/88.0@23/89.0@5`、自然 `拳头` 模式 1，自然模板 1 狗人保持条件 `38,50,51,52,57,60,72,81,124,149,473,492,493,577`；真实地图点击接触、真实战斗面板按优先级 `90.33 → 90.36 → 90.40 → 90.32 → 90.34 → 90.70 → 90.50` 提交（阶段 54 基线为 24 回合、致命条件 197；阶段 71 接入 AS3 疼痛休克/昏迷与 SetImmunity 后固定日志更新为 17 回合、致命条件 194），AI 死亡结算尸体 396、掉落 `16.1` 一次，玩家存活。完整逐回合行动日志固定记录在 `test-infra/natural-victory-seed-2026.json`。
- **原版依据**：`src/DM.as:150-164`（起始装备）、`data/conditions.xml`（自然技能/缺陷条件 50/52/58/60/72 与致命条件 197）、`data/creatures.xml`（模板 1 自然条件与狗人）、`data/battlemoves.xml`（90.33/90.36/90.40/90.32/90.34/90.70/90.50）、`src/AICreature.as:1502-1503` 与 `src/TreasureGroup.as`（尸体 396 宝物）；未修改 AS3/XML/平衡、未按种子特判运行时。
- **测试**：`test/combat-s54-natural-victory.test.mjs` 1 项（固定种子 2026 独立重放三次，逐回合行动/状态日志与 `natural-victory-seed-2026.json` 一致，AI 死亡致命条件 197/尸体 396/`16.1` 掉落、自然技能/缺陷/装备/条件、无 `21.3` 夹具、无注入条件）；`test/combat-r7-normal-victory.test.mjs` 1 项更新为同一自然 build（移除菜刀 `21.3` 夹具），验证 AI 死亡、尸体、掉落、真实物品 UI 拾取、拾取前/后存读档、重复加载、页面刷新后读档、放下尸体并真实地图移动；`test/victory-helpers.mjs` 增加 `openNaturalNewGameWorld` 并允许无武器胜利校验。测试命令与结果：`npm run build` 成功；定向 `combat-s54-natural-victory` 1/1（30.1s）与 `combat-r7-normal-victory` 1/1（17.3s）；`PIXI_TEST_LEGACY=1` 真实渲染两文件 2/2（45.7s）；`npm run test:full:fast` **334/334 通过**（90 文件、0 失败、0 跳过，419.9s）；`npm run test:fast` 5/5（6.5s）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题。
- **已知限制**：自然胜利需要选择自然缺陷 `96.1`，以在 15 基础预算内同时携带 `91.6` 与 `91.3/91.8/91.9`；`R4-06` 仍明确为武器+双方条件夹具（玩家/AI 条件 25、菜刀 `21.3`），`long-flow-r7` flow2 与 `stage-crippled` 的 `21.3` 也是明确夹具，均不冒充自然胜利；自然搜刮/取得武器链尚未移植；模板 2+ 复杂装备/护甲继续阻断。


### 阶段 55 · 战斗后遭遇完整分流

- **战斗结束遭遇检查**：`src/world-session.ts` 的 `encounterCheck` 使用传入事务 RNG（不再对显式事务回退全局 `Math.random`）；玩家死亡直接跳过；待处理 `pendingWorldEncounter` 存在时不重复触发；战斗仍存活时按 `DM.EncounterCheck` 仅当 `combatEncounterQueue` 队尾不是 TYPE_COMBAT 时追加 236 并提前返回，不执行世界触发器；战斗关闭且玩家存活时按 XML 顺序结算世界触发器、唯一触发器只消费一次，支持剧情队列按 `DM.NextEncounter` 尾弹顺序打开真实面板。
- **队列分类与路由**：新增 `EncounterEngine.encounterQueueKind` 与调试只读 `debugEncounterQueueKind`，区分 `story`（67/23/134/2215）、`scavenge`（45）、`combat`（236）、`ai-exclusive`（1399 等生物模板专属）与 `unsupported`（1081/缺失/非支持条件）；保留既有 `encounterKind` 的 XML 类型返回值兼容旧测试。世界触发器批次中搜寻/战斗/未支持类型给出对应原因并保持原子阻断，不消费唯一触发器、不误开面板。
- **EndDMTurn / 战斗响应**：`runCombatTransactionEndDMTurn` 在死亡/掉落/补货与回合推进后执行战斗后 `EncounterCheck`；玩家死亡跳过，撤退落点已由 `ExitBattle` 检查时通过 `skipEncounterCheck` 跳过二次检查，响应路径通过 `managedCombatQueue` 由 `ConfirmResponse` 统一弹出 236，直接 EndDMTurn 在战场仍存活时模拟 `NextEncounter` 消费 236 一次。`runCombatTransactionCombatResponse` 在 AI 死亡关闭战场或 90.104 退出后触发世界遭遇分流（剧情进入 `pendingWorldEncounter`，保留响应 encounter 236/0 与 applied null 语义），玩家受伤存活但战场仍开时保持 236 applied 一次且不触发世界触发器，玩家死亡不路由遭遇。
- **AI 死亡与死亡后状态**：直接 `runCombatTransactionAIDeath` 在单 AI 死亡关闭战场后以事务 RNG 执行 `encounterCheck`，并把遭遇抽签追加到 `settlement.rolls/draws/rngCursor`（尸体 trace 前缀保持不变）；多 AI 死亡保留战场不提前分流。`debugGameOverAftermath` 增加 `pendingWorldEncounter`/`pendingEncounters`/`combatEncounterQueue`/`consumedTriggers`/`remainingTriggerCount`/`battleLastResponse` 供死亡入口验证。
- **原版依据**：`src/DM.as:312-361`（Prepend/Append/NextEncounter 尾弹与跳过无战场 TYPE_COMBAT）、`src/DM.as:508-610`（EncounterCheck：战斗队尾 236、生物专属、提前返回、世界触发器顺序与 unique 消费、tension 仅在无遭遇后检查）、`src/PlayState.as:1409-1485`（EndDMTurn 顺序：死亡/移除死 AI/UpdateCreatures/`DM.EncounterCheck`/`NextEncounter`）、`src/GUIInventory.as:3518-3565`（ConfirmResponse 战斗响应→AppendEncounter→EndDMTurn(0.01,true,true)）、`src/Battle.as:230-333`（HandleCombatResponse 返回 236 克隆/关闭或玩家死亡返回 null）、`src/Creature.as:1628-1655`（ExitBattle 撤退落点 EncounterCheck）、`src/Encounter.as:10-16`（类型 0/1/2/3）、`src/AICreature.as:1620-1735`；触发器数据 `data/encountertriggers.xml`（3/12/13/17/113）与 `data/encounters.xml`。
- **测试与证据**：新增 `test/combat-s55-post-combat-encounters.test.mjs` 8 项，覆盖：队列类型分类；战斗胜利（真实面板 AI 死亡）在废墟触发剧情 67、真实面板确认、唯一触发器 12 只消费一次且后续回合不重开；战后多支持触发器按 XML 顺序入队 `[23,134]` 并真实面板依次打开 134→23、唯一触发器 3/17 只消费一次；玩家受伤存活但战场仍开时 236 applied 一次且不触发/不消费废墟触发器 12；玩家死亡（真实面板 EndDMTurn 死亡）跳过遭遇路由、无 pending/不消费 12 且 GameOver 激活；直接 AI 死亡事务触发剧情 67 并把遭遇抽签计入 settlement trace；种子 42 真实撤退落点保留单一 67 队列、真实面板确认且唯一触发器 12 只消费一次；战后混合支持/不支持触发器阻断且不消费唯一触发器、不打开面板。另更新 `test/combat-r6-03-retreat-clock.test.mjs` 一处显式 rolls 夹具 400→410，以覆盖 encounterCheck 现在使用事务 RNG 的触发器 113 抽签与 tension 候选抽签；更新 `test/creature-ai.test.mjs` 两处用例的 4 个 `rngCursor` 断言，把成功回合的 6 次 EncounterCheck 触发器抽签计入事务 RNG 游标（断言仍为严格等值，未弱化）。定向回归 53/53 与 24/24 通过；`npm run build` 成功；`npm run test:full:fast` **342/342 通过**（91 文件、0 失败、0 跳过，414.1s）；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s55-post-combat-encounters.test.mjs` 8/8；`git diff --check -- tools/pixi-port` 无问题。
- **已知限制**：搜寻类型 1（45 等）仅分类并保持未接入世界队列/原子阻断，未把 `ScavengePanel` 接入 `DM.NextEncounter`；战斗类型 2 世界触发器未接入世界队列（战斗 236 仅由真实同格接触/响应产生）；AI 专属 1399 仍沿用现有真实剧情面板处理（`debugEncounterQueueKind` 标记为 `ai-exclusive`，未新增独立 AI 专属响应器）；睡眠 1542/伏击 13 的 AS3 遭遇追加分支与模板 2+ 复杂装备/护甲仍不在本阶段范围；阶段 55 战斗胜利/受伤/死亡/直接 AI 死亡测试使用明确调试夹具（废墟传送、AI 死亡伤口/条件 9、玩家伤口/生命）验证入口分流，不冒充阶段 54 的自然胜利；`R4-06` 等既有武器/条件夹具继续保留。


## 阶段 83–86（输入/窗口、存档迁移、长流程与总验收）

- **阶段 83 输入设备和窗口适配**：新增 `src/input.ts` 统一逻辑坐标换算（`clientToLogical`/`logicalToClient`）、窗口等比缩放与 letterbox、设备像素比（渲染 resolution 上限 2）、指针/键盘/滚轮计数、主指针跟踪与次触控指针拒绝；`world-screen.ts`、`inventory-panel.ts`、`crafting-panel.ts` 增加 `pointercancel`/`blur`/`visibilitychange` 中断取消；遭遇屏 `duplicate-click` 仅对鼠标生效，避免触摸快速连续点击跨屏被误拒；`getState().input` 暴露输入环境快照。测试 `test/stage83-input-window.test.mjs` 5 项。
- **阶段 84 存档版本和迁移**：`portSaveVersion` 升级为 2，新增 `src/save-migration.ts` 与 `migration` 元数据；v1→v2 补齐缺失字段默认值（消息、AI `encounterQueue/spied/immunities`、快照 `battleEntry/blocked/crippled` 等），保留 objSG 顶层/meta/map/snapshot 未知字段并在再次保存时写回；迁移失败、损坏、非法父子引用、未结算队列全部原子拒绝。测试 `test/stage84-save-migration.test.mjs` 4 项与 `test/unit-save-migration.test.mjs` 3 项。
- **阶段 85 长流程稳定性**：新增 `test-infra/soak.mjs`（`npm run soak`），循环真实地图移动/回合/搜寻/库存与正式存读档入口，以及夹具驱动的战斗/医疗/制作/商店动作，记录事件、回合、随机游标、存档字节/SHA-256、页面错误、未处理 Promise、监听器数量、对象数量与堆趋势。修复长流程内存泄漏：`FlxTextSprite` 销毁/被容器递归销毁时释放自建 canvas 纹理，`makeGridSprite` 销毁时释放网格纹理与 CanvasSource，`inventory-panel.ts` 的 `close/refresh/refreshCamp/drawContextMenu` 改用 `clearContainer` 释放旧 `staticLayer/contextLayer` 子对象，`world-screen.ts` 的 `syncMessages/syncLabels/rebuildBattlePanelButtons/rebuildTiles` 释放旧精灵。修复后 180s 冒烟堆增长 -5.37MB、Chrome 工作集约 430–450MB；三次独立 30 分钟运行（种子 9500/10500/11500，`soak-run-1/2/3.json`）共 552/638/678 周期、554/640/680 事件，动作错误/页面错误/未处理 Promise 均为 0，监听器 window 26/document 3/canvas 21 首末一致，堆增长 +9.60/+22.65/-7.57MB，Chrome 工作集约 490–535MB 稳定；跳过项仅 `scavenge:no-site` 与 `recover:blocked-load`（非错误）。实现记录见 `PIXIPORT-STAGES-51-86-NEXT.md` 阶段 85。
- **阶段 86 AS3 逐项 parity 总验收**：新增 `test-infra/parity-report.mjs`（`npm run parity-report`）与 `test-infra/render-check.mjs`（`npm run render-check`），生成 `PARITY-FINAL-REPORT.md`（59 项：已移植 42、部分移植 8、原子阻断 6、未开始 3；0 项缺失证据；3 行 soak 结果），覆盖世界/战斗/AI/医疗/物品/遭遇/存档/UI/输入/性能并分开列出自然流程、武器夹具、条件夹具、调试入口和未支持范围。真实渲染菜单/世界/战斗三屏 1360x768、非黑像素 0.8279/0.231/0.7926、唯一颜色 170/225/178、页面错误 0；`npm run build` 成功，`npm run test:fast` 5/5（7.5s），`npm run test:infra` 5/5（16.1s），泄漏修复后 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **464/464**（121 文件、0 失败、0 跳过，1229.8s）；实现记录见 `PIXIPORT-STAGES-51-86-NEXT.md` 阶段 86。
