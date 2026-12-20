# 原版事件对照

`reference.json` 是用仓库 AS3 源码构建的测试 SWF 在 Ruffle 中的一次运行记录。构建脚本只在临时副本开放指定成员并注入 `events.as.inc`。开场破窗和走出冷冻机构后，脚本通过鼠标点击侦查按钮和目标，读取行动点。其余事件由探针设置输入、调用原版方法并记录结果。部分用药、饮食和移动事件共用同一个角色，不能当作独立新游戏。

| 功能 | 样本键 | 具体比较 |
| --- | --- | --- |
| 部位与骨折 | woundSlots、armBlow、armSplint | 17 个伤口槽的顺序、命中概率和骨折阈值，左臂 0.75 钝击的出血、疼痛以及夹板固定一小时后的伤势 |
| 疼痛和休克 | shock | 逐步下调耐痛余量至 24%，验证原版状态 178、179、180、18，再回调至 90%，检查失去意识仍保留 |
| 士气 | morale、shock | 对比五种攻击模式的士气值和轻重疼痛的士气修正。另检查同一对手在勇敢与普通状态的撤退选择 |
| 近战创伤 | strike | 拳头、爪子、撬棍、玻璃小刀每种用 GetWoundLevel 抽样 3000 次，比较射程及切割、钝击均值，绝对容差 0.015 |
| 格挡、闪避 | guard | 在目标上分别施加 154 和 153，核对防御增量与 2000 次近战判定的命中率，容差 5 个百分点 |
| 敌人动作 | decision | 分别提供前进与冲锋、闪避与格挡两组候选动作。比较优先级、疲劳值、GetRandomMove 抽样 2000 次的选择比例，容差 5 个百分点 |
| 搜寻掉落 | drops | 公寓、办公室、树林、仓库各抽取 40 次，校验事件关联的表号以及原版样本中已支持的物品能否从移植版抽到 |
| 弹弓射程和命中 | sling、trained、discharge | 攻击模式 34 在六个距离的射程判定，分别调用 CheckAttack 2000 次，频率容差 5 个百分点。另验有无射击技能时的磨损 |
| 搜寻 | search | 公寓、办公室、森林和车库，白天和夜间分别空手、带撬棍、带双筒望远镜和两者同时使用，核对收获、安全和安静三项百分比 |
| 装备和负重 | gear、pack | 七件装备的重量、使用一次及装备一小时后的耐久，含撬棍的背包总重 |
| 快速合成 | recipe/19、20、26、35、36、37、39、46、51，craftedWear | 九个配方的消耗时间和产物，含缺料、混合材料和低耐久输入 |
| 昼夜和视野 | clock、sight | 24 个小时的时段和 6、12、22 时可见坐标集合，使用原版地形样本 |
| 天气、体温、保暖 | weather、cold、hot、rewarm | 强制 20°F 和 55°F 降水，比较冷暖降水分类。45°F 下分别对照基础、外套、营火、淋雨，再检查高温和复温 |
| 生火和添柴 | recipe/1、2、33，decay/97.0 | 无火源、两种火、给小火或中火添柴、燃烧一小时后的剩余比例 |
| 伤病、止血和感染 | window、cut、dressing、wash | 破窗初伤，指定伤口过一回合后的伤势、感染和失血，包扎后的止血及清洗 |
| 伤口逐时变化 | medical.json 的 untreated、washed、dressed | 三组各七个时间点，检查愈合率、切伤、出血率、感染、止血标记、剩余血量和免疫 |
| 止痛和抗生素 | condition/171、82，antibiotic、use | 耐痛变化、药效时长、免疫恢复增量和肠胃炎状态 |
| 进食、饮水、腐败和疾病 | base、use、decay、condition/48、77、poison24、afterHour | 消耗率、食物补给量、每小时损耗、连续进食后用药、中毒满 24 小时的后继状态 |
| 净水、烤肉、分割 | recipe/3、4、76、6、63、60、61 | 对比配方校验的产物、数量和耗时，含缺锅、缺树枝以及有无陷阱技能 |
| 搜寻和击杀 | loot/45、52、153、396 | 每表抽取 20 次，比较已支持的水、莓果、木材和尸体种类。另检查林地物资能放入地面 |
| 隐匿、奔跑、掩盖和侦查 | hide、run、mask、step、spyClick | 可见度、移动倍率、储备、抵达气味、掩盖前后强度。侦查的行动点依次为 5、5、4 |
| 追踪、巡逻、伏击 | scentRain、scentDry、move、chase、ambush、detected | 雨天和干燥时气味从 8 到 6 再到 5，AI 单步距离及通行、指定相邻目标的追击落点、两个侦测阈值及未被察觉时近战命中 |
| 掠夺者战斗 | combatant/1、combatant/2、loot/402 | 狗人与掠夺者的基础攻击方式（爪子/拳头）、射程、切割与钝击、士气、高智能标志、尸体表号和产物；移植版据此校验战斗参数、尸体掉落、攻击名、空手与持撬棍时的攻击模式选择，以及人形尸体分割产物 |

检查数含运行完成标记和辅助断言。随机样本不能证明概率分布。近战只核对护甲结算前的创伤，换算成生命值、护甲减伤和伤口部位仍然简化。敌人用剩余生命估计疼痛，综合武器、距离、勇敢和晕眩判断士气。尚未验证整棵决策树。掉落会跳过未接入的物品，尚未处理保底、初始随机耐久及全部事故。冷冻机构和草地仍沿用简化物资。弹弓命中试验使用无掩体目标，超出射程时仅检验独立的 CheckAttack 公式，游戏会先检查射程。移植版战斗仍简化了敌人防御和掩体。掠夺者按 treasure 70 抽取随身装备并在近战中选择最强攻击模式，尚未模拟需要装填的远程攻击模式。搜寻对照使用开场位置的地区系数，未覆盖底特律附近的地块。冷降水统一显示为雪，未区分冰雹和雨夹雪。地形样本没有验证整张地图。其他搜寻物、完整疾病链、更多攻击模式、敌人种类及长期巡逻决策仍有简化。原版 AI 样本取自地图上的活动生物，无法据此确认狗人专属策略。原版验证配方使用 Recipe.PreSortItems 和 Recipe.Validate，未重放每次背包拖放。

## 重跑已有样本

在 tools/pixi 下使用 Node 22.6+、Python Playwright 和 /usr/bin/chromium。

```sh
npm ci
npm run build
python parity/check.py
node --experimental-strip-types check-climate.mjs
node --experimental-strip-types check-tracking.mjs
python check-game.py
```

## 重新采集

在仓库根目录按 tools/layout 的构建环境准备 Java、Flex SDK 及 Ruffle 网页文件。本次使用 flex-sdk@4.6.0-0 和 @ruffle-rs/ruffle@0.8.0。先设置 FLEX_HOME 和 RUFFLE_DIR 为绝对路径。

```sh
EVENTS=1 PROBE_OUT=/tmp/events.swf bash tools/layout/build.sh
bash tools/layout/serve.sh
```

另开终端，在仓库根目录执行以下命令。采集会替换样本，复核随机掉落、天气、伤口和 AI 记录的变化后再提交。

```sh
PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py
python tools/pixi/parity/check.py
```


## 实机截图

两列为独立运行的截图。原版通过 Ruffle 运行仓库 AS3 场景构建，互动版通过临时存档定位到相同界面。战斗选用树林中的未发现目标，搜寻结果选用原版事件 105，医疗面板选用左臂骨折。两边的附带伤势、装备、消息和天气不完全相同。互动版保留快捷提示与夹板按钮。

| 界面 | AS3 | Pixi |
| --- | --- | --- |
| 战斗 | ![原版战斗](screens/as3-battle.png) | ![移植版战斗](screens/pixi-battle.png) |
| 首次搜寻 | ![原版首次搜寻](screens/as3-forest.png) | ![移植版首次搜寻](screens/pixi-forest.png) |
| 准备工具 | ![原版准备工具](screens/as3-forestPrep.png) | ![移植版准备工具](screens/pixi-forestPrep.png) |
| 岩石滑倒 | ![原版岩石滑倒](screens/as3-forestResult.png) | ![移植版岩石滑倒](screens/pixi-forestResult.png) |
| 左臂骨折 | ![原版左臂骨折](screens/as3-body.png) | ![移植版左臂骨折](screens/pixi-body.png) |

重拍时按上文启动本地服务，在仓库根目录执行以下命令。图片保存在 /tmp 下，文件名前缀分别为 as- 和 port-。搜寻事故和敌人所在的地形会随新档变化。

```sh
SCENARIOS=1 PROBE_OUT=/tmp/visual.swf bash tools/layout/build.sh
PROBE_OUT=/tmp/visual.swf python tools/pixi/parity/screens.py
INJURY=1 PROBE_OUT=/tmp/visual.swf python tools/pixi/parity/screens.py
python tools/pixi/parity/port_screens.py
```

## 用控制台导出记录做回归检查

在仓库根目录执行。需要 tools/pixi 的 npm 依赖、Python Playwright 和 /usr/bin/chromium。

```bash
python3 tools/pixi/parity/check.py --report /tmp/parity.json
python3 tools/pixi/parity/check.py --lab ~/Downloads/neo-lab.json --report /tmp/live.json
```

默认同时检查 reference.json 和 actions.json。后者为原版调试 SWF 的实际操作记录，保留回放所需字段。传入 --lab 后使用指定采样替换 actions.json。报告中的 lab/序号/操作/字段 列出实际值 actual 和原版值 expected。发现差异、缺失完整采样或探针报错会以非零状态退出。

用[调试控制台](../../layout/console/README.md)运行 trace on，完成一次操作后用 export 导出。合成采样需要重新构建带有 recipe 和 inputs 字段的探针。只处理 stages 中配对成功的采样点，历史窗口两端可能只有半个操作。

- 普通回合使用 advance，按原始负债小时换算饱腹和水分，比较行动点、时间、食物、水分、血量、割伤和出血。
- 战斗使用 resolve 的等待动作，比较每轮时间和代谢、旧伤等变化。随机命中、新伤及不同动作的附加效果会引入差异。未逐招复现 AI 决策。
- 合成使用 planRecipe 和 craft，核对行动点消耗和地面产物数量。只支持快捷合成表中的标准配方，缺少材料定义或配方会单列失败。烹饪等特殊配方仍由 reference.json 检查。

回放采用固定随机值和默认装备、营地，仅恢复已映射的玩家字段及医务技能。报告适合定位差异，未涵盖所有状态和 NPC。比较其他存档时需留意技能、环境和负重差异。

## 地图生物

原版事件探针的 heading 样本记录了六个方向的目标、相邻通行情况以及追击和逃跑时的实际落点。species 样本记录狗人、掠夺者和鹿的初始行动点、追踪阈值、追踪及搜刮能力。新控制台导出的 actors 还包含当前活动、营地和情境士气。用 --lab 传入含这些字段的回合记录，可以按实例核对行动点上限、追踪阈值和行为条件。

运行 `node --experimental-strip-types tools/pixi/check-tracking.mjs` 可单独检查地形耗时、追踪概率边界、受伤逃跑、鹿的避让、掠夺者搬运物品和掠夺者拦截。测试中的随机数固定。游戏仍按简化规则选择出生点和侦测范围。掠夺者发现玩家后会跟踪并走入玩家所在格，同格才进入战斗（士气不足时逃跑）；走进其所在格同样触发战斗。鹿仍只在地图上避让，战斗界面不处理鹿。

actions.json 的最后一组回合来自开局逃离后生成一只鹿和一名掠夺者，再执行 turn。对已锁定玩家的追击或逃跑行为，direction 用回合开始时的意图预测距离变化方向，与同一实例的实际距离变化比较。此项假定前方通行，不验证随机终点，也不验证 AI 是否会主动选中玩家。地图保留开局保护，实际触发遭遇的时间可能不同。

## 全量合成对照

`python tools/pixi/parity/check.py` 会同时读取 [原版样本](catalog.json) 和 catalog.js。样本来自 [调试控制台](../../layout/console/README.md) 的批量验证。核对 537 个物品 ID、105 条配方、103 组可执行输入的行动点和产出，以及两条原版冲突条件。随机配方 27 检查水的总量，91 检查回收数量范围。可逆成品再测试拆解，额外检查电量不足、行动点不足时库存不变。这些是直接调用规则的测试。check-game.py 另外用鼠标操作翻页、搜索、备料、制作 60.10 和取物，并检查普通存档未改动。


### 单独采集伤口

沿用上面的 EVENTS 构建与服务，执行 `MEDICAL=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py`，只写入 medical.json。每组将切伤、出血率、感染率设为 0.2、0.2、0.1，血量和免疫均为 1。按未处理、使用 98.1、套入 4.2 顺序运行，包扎放在最后。每行按上表列出的字段顺序保存，首行为处理后的初值。只结算伤口槽，不含角色整体再生。medical.js 另外检查移植版药效、存档、战斗和疾病逻辑，这些断言不计作原版实测事件。

### 生存与装载对照

使用同一份 EVENTS 构建和服务，执行 `SURVIVAL=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py`，结果单独写入 survival.json。打开地图后直接调用原版方法，不推进地图 AI 和日历。

- limits 依次记录饥饿、脱水、昏厥和充分睡眠的小时参数。初值为食物欠债 24、水分欠债 12、睡眠欠债 12、体温 98.6°F，保留破窗伤口。前三小时为 60°F 降雨，之后为 90°F 无雨。第 4、5 小时挂休息状态，第 6 小时恢复正常，第 7 小时起睡眠，入睡时将含颤抖惩罚的睡眠质量固定为 0.65，以隔离随机营地差异。
- history 逐行记录三种欠债、体温、本次结算前的睡眠质量及结束时的安全温度下限。前四列用于数值对照，末两列辅助定位。移植版调用实际消耗、疲劳和体温函数，单独模拟首小时出血。
- bag/ 前缀记录原版网格宽高（每格 10 原版单位）、重量及 AcceptsItem 对 4.2、98.1、5.3、13.0、5.5 的结果。载具拖放、损坏保护、食物变质及衣物口袋为移植版自测。

### 地图剧情对照

使用上文 EVENTS 构建和本地服务，执行 `STORY=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py`。写入 story.json 和 /tmp/as3-place.png。

- trigger 键依次为触发器编号、坐标、零基地形编号、小时。原版 EncounterTrigger.Triggered 返回真时记录事件号，否则记 0。使用开场破窗后角色，直接传入测试地点和日期。
- route 键为事件编号及应答物品。原版 Encounter.HandleResponse 返回下一事件及其奖励表编号。这里核对分支选择，不代表原版逐条发放和领取了全部奖励。
- 脚本最后通过 Player.TriggerEncounter 打开事件 135。见[原版截图](screens/as3-zom.png)及[移植版截图](screens/pixi-zom.png)。移植版从相邻地块进入。底部日志和背包状态不同。
- parity/places.js 另测排队、技能条件、概率边界、扣费、重复进入、传送、实验室及奖励保护。check-game.py 测实际移动、选项、读档及场景切换。

补充样本使用 `STORY_MORE=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py`，写入 story-more.json。探针在开场后读取条件 222、223、224、225、412、420，并以该角色直接调用事件 219 的应答逻辑。该角色有医务技能，100 次选择 90.6 均进入 223。空 94.0 医疗箱返回 219，装入 94.1 后返回 222。工具实际扣除、跨地块待领取奖励和随机坐标由移植版测试覆盖，未在原版完整界面实测。

使用 `STORY_EFFECTS=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py` 采集 story-effects.json。探针依次增加条件 64 和 198，移除 64 后再次增加 198，记录免疫生效和解除。另读取角色来源 23、29 的生物和数量参数，以及 (30,100) 周围第 2 个一格位置。人物生成和存档、矿山连续分支属于移植版自测，尚未在原版完整剧情中验证。

本轮新增的条件状态机、地形权重、装备/持有条件、底特律入口与敌对人物检查主要是**源码推导 + 移植版逻辑/浏览器自测**，没有新增原版完整流程录像。`places.js` 覆盖：11 类随机地形边界、一次性动作重放（309 金钱、68 伤口）、叠层阈值与回退（743→750/751/744、671→672、785→783→91.18/781）、计时常量与重置（198、64）、洗伤/重置体温、触发遭遇（424→1080）、势力声望回退、丢失物品、PassTime、装备 89.1 解锁底特律选项 30、102.6 的 605 免疫、事件自带 103.8/103.9 选项、传送目的地触发入队、底特律市中心入口和 2209/5 的敌对人物接触与战斗清理。`check-game.py` 增加市中心餐厅/诊所/离城入口、56,193 的延伸区事件和腕部槽位实际点击；1805 项总数为 `parity/check.py` 的检查数。原版新行为仍需后续用 `tools/layout/console` 或真实存档补证。

### 天赋与载具

按上文编译并启动 EVENTS=1 探针后，用 `TRAITS=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py` 更新 traits.json。traits.js 中的 fields 与 events.as.inc 中 stats 顺序一致。19 条 trait 样本为原版逐个 AddCondition 的属性差值。5 组 vehicle 和 drop 样本通过 207 槽 SocketItem 和条件 489 记录属性差值、488 标记与空槽。条件 781 的气味缺少对应修正，原版 NaN 序列化为 null，采集下一组前重置气味，移植版保留原有气味。

组合效果、货物保存、地面满时取消弃车属于移植端回归。check-game.py 另测剧情技能读档及未看清敌人时点击弃车。页面对照使用 samples-fixed 中的 traits 和 vehicle 原图，未将属性采样当作逐帧战斗对照。

### NPC、阵营和战斗

用 EVENTS=1 编译并启动事件探针，执行 `ACTORS=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py` 更新 actors.json。原版样本包括：

- actor 记录 27 个非玩家模板的阵营、移动点、候选对话和面向玩家及 14 个阵营的关系。
- talk 记录添加 499 和 506 后 17 个角色按顺序通过 PreconditionsOK 的第一项。rep/604 记录蓝蛙教声望从 -3 变为 1，再回到 -3。
- action 记录 19 种行动的最小和最大距离、优先级、疲劳与概率。参数采样不表示所有动作都已可玩。

移植端另测声望共享、同出生点身份、阵营交战、消耗弹药、鹿撤离与尸体、掩体和连续攻击恢复。check-game.py 通过第二行交谈按钮进入掠夺者对话并读档。战斗画面对照使用 samples-fixed/battle.png，双方目标和可见状态不同，仅比较布局。

### 交易与经济

编译并启动 EVENTS=1 探针后，用 `SHOPS=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py` 更新 shops.json。探针实际调用 DM.RestockShops，记录坐标、交易模式、补货表和一次随机抽样的物品数量。随机库存仅比较有无商品。另测 9 种物品的原价、62.5% 耐久及鉴定后价格。

trade 样本在原版地面槽出售半耐久且装有干净布的背包，验证售价、现金不足拒绝及付款取回。pill 和 device 分别测试未鉴定药片及含软件的手机。移植端另测部分堆叠、背包和载具、地面满、跨日补货、腐败、禁止合成和剧情现金。check-game.py 验证三个剧情入口，以及售出、读档和买回。

## 连续 100 回合与跨系统回归

在仓库根目录准备上述 Flex 和 Ruffle 环境，使用独立终端启动采样服务。

```sh
EVENTS=1 PROBE_OUT=/tmp/events.swf bash tools/layout/build.sh
LONGRUN=1 PROBE_OUT=/tmp/events.swf bash tools/layout/serve.sh
```

另一终端运行 `LONGRUN=1 python tools/pixi/parity/capture.py`，会覆盖 longrun.json。服务在本地直接提供探针 SWF，给软件渲染的初始化留出更长时间。仅运行回归无需重采。

- **原版实测**。破窗离开冷冻机构后，保持同一角色，清零三种负债，初始体温 98.6°F，气温 90°F、无雨。连续调用 100 次 `Player.EndTurn(1, weather)`。在第 25、49、73、97 回合开始前各扣减食物负债 12 小时、水分负债 24 小时，模拟定量补给。首小时保留伤口导致的额外口渴。
- **逐时对照**。`longrun.js` 通过 Pixi 的 `advance` 等待一小时，将百分比还原成负债小时。每小时核对饥饿、口渴、疲劳和体温，绝对误差须小于 1e-7。第 100 小时的实测值为 52、4.5、100、98.6。该对照隔离了天气随机性、地图人口和实际进食操作。
- **Pixi 联调**。`journey.js` 从新角色选择破窗，步行 69 格，搜公寓、饮水、取得多功能刀，到格雷林后走冲刺、叉车、机库和终端路线。每个剧情节点执行 JSON 往返。地图段固定随机数，单独调用规则模块，跳过随机巡逻及沿途无关剧情。它不验证另一条通关路线。
- **浏览器接力**。`check-journey.py` 以该次行程到达格雷林时生成的存档为起点，使用正式游戏页面的 L 键、选项按钮及 Enter 推进 34 次，检查结局 2198、角色存活和刷新后继续。浏览器使用独立配置，不接触个人存档。
- **物品守恒**。`shops.js` 验证带货载具售卖、读档、买回、装备、扣留、午夜补货与重复返还。`progression.js` 检查多层容器上移、循环嵌套、空间不足回滚以及主动防御致死后的路线封锁。

在 tools/pixi 下运行以下命令。

```sh
npm run build
python parity/check.py --report /tmp/pixi-report.json
python parity/check-journey.py
python check-game.py
```

## 第二轮动态生存和多路线验证

沿用上节的 EVENTS 构建和 LONGRUN 服务，在仓库根目录另开终端执行 `DYNAMIC=1 python tools/pixi/parity/capture.py`，写入 `dynamic.json`。常规回归直接读取已提交的样本。

### 100 次结算的输入

每 20 次为一组，共五组。原版探针连续调用同一角色的 EndTurn，Pixi 使用 advance 和战斗实际调用的 combatTick。每组有 19 次一小时结算和一次 36 秒结算，总时长 95 小时 3 分钟。每次核对饥饿、口渴、睡眠负债及体温。战斗步后把 Pixi 世界做一次 JSON 存读，检查下一步的时间和状态。

| 组内回合 | 天气与动作 |
| --- | --- |
| 1–2 | 89°F，等待 |
| 3 | 72°F，降雨，按战斗时间推进 0.01 小时 |
| 4 | 72°F，继续降雨一小时 |
| 5–11 | 89°F，等待回温 |
| 12–13 | 98°F，休息 |
| 14–16 | 98°F，等待 |
| 17–20 | 98°F，连续睡眠四小时 |

第 2 至第 5 组开始时唤醒角色并扣减食物负债 10 小时及水分负债 16 小时。探针在临时 Player 类中调用 Creature 的睡眠设置方法，避免地图自动走时。两端睡眠质量固定为 1，营地加成为零。首次对照第 17 回合出现偏差，原因是 Pixi 随机生成了带睡眠修正的营地。对齐输入后 400 个数值均在 1e-7 容差内。天气序列预设，战斗步只对照时间和生理变化，未模拟双方命中。另有独立的 Pixi 检查，连续 100 次战斗计时只扣一小时营火。

### 随机天气与完整战斗组合样本

组合探针只需一次 Ruffle 运行。沿用上面的 EVENTS 构建和 LONGRUN 服务，在仓库根目录执行：

```sh
ROUNDTWO=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py
```

`roundtwo.json` 的 `weatherSeries` 每小时记录小时、温度、降水/阴云概率、降水、阴云和天气描述；`battleSeries` 每回合记录双方存活、距离、伤口增量、敌方动作、玩家正式动作及当轮可用列表、食物/水分/睡眠负债和核心体温。当前样本包含 72 小时天气和 20 回合拳头近战，玩家 4 次命中、16 次落空，敌方 9 次命中，双方最后存活。

`roundtwo.js` 检查天气状态变化、降水必伴随阴云、平滑温度边界，以及晴天、稳定降水、稳定阴云和降水转晴时的随机调用次数。天气描述文字不进入 Pixi 紧凑状态，但必须消耗相同的随机数以保持后续巡逻和搜刮的随机流。战斗逐轮核对三种生理负债；随机伤口和核心体温不逐点硬回放，避免把不同随机输入强行当作相同战斗。

### 地图与剧情

`ecology.js` 对照有净水和无净水的掠夺者，复核第 71、72 小时存读档、满地面保留物品与重复领取。两名 NPC 均按原版在第 72 小时缺水死亡，携带的净水数量不变；前 24 小时逐时使用下方原版样本核对饥渴与物品数量。另跑 100 轮边界刷新与巡逻，每十轮存读一次，并单独验证诱饵阈值及两种剧情结果。

原版样本通过以下命令重采。服务终端使用 `LONGRUN=1` 延长软件渲染的初始化时间；采集终端的 `ECOLOGY=1` 会自行选择长时页面，不要再叠加其他套件变量。

```sh
# 仓库根目录，终端一
EVENTS=1 PROBE_OUT=/tmp/events.swf bash tools/layout/build.sh
LONGRUN=1 PROBE_OUT=/tmp/events.swf bash tools/layout/serve.sh

# 仓库根目录，终端二
ECOLOGY=1 PROBE_OUT=/tmp/events.swf python tools/pixi/parity/capture.py
```

`ecology.json` 的 `initial` 记录出生位置、成功接收的补给数、含容器内容的物品 ID 和地面目标位置。`series` 每行依次为：小时、画面 x/y、活动、移动次数、食物负债、水分负债、睡眠负债、存活、饥饿/口渴条件 ID、物品 ID 列表、当前格/家/目标格的地面物品数。探针使用真实 AI 和地图，前 24 小时静止以隔离生理结算，之后恢复移动与搜刮。当前样本证实携带补给不会自动食用，并实际观察到拾取、回库存放和第 72 小时死亡；随机位置、次数及 Pixi 轨迹逐点一致性不在该断言范围内。

在 tools/pixi 下执行下列命令。三条路线各自从新世界开始，在格雷林入口把规则回放生成的存档交给正式游戏页面。前两条到达同一个印第安纳结局，第三条验证致死后重载不能继续。

```sh
python parity/check-journey.py --route sprint
python parity/check-journey.py --route strong
python parity/check-journey.py --route fatal
```

冲刺路线走薄弱点 1926 和 1940，强行通过路线走 1927 和 1941。死亡路线在 1939 和 1979 累计五层暴露。地图段沿用固定掉落与路径，随机巡逻和诱饵测试独立运行。

另用 `python parity/check-newgame.py --seed 20261225` 从正式角色创建和冷冻室开场执行完整浏览器流程。该脚本使用 LCG 种子序列而不是常数随机数，逐格点击地图，遇到战斗时只选择 `moves()` 返回的当前可用动作；在 1946 号剧情验证已选行动的刷新续读，并在结局 2198 刷新后重看结局。结果写入 `parity/newgame.json`。

本次是用户明确允许的**测试开挂通关**：页面以 `?god=1` 启动，恢复正常生命、血液、饥渴、精神和核心体温，并在主线中直接补撬棍；正常游戏 URL 不启用该开关。辅助模块只读取存档快照和计算路径、选项，不直接跳转剧情。最终报告 `godMode=true`、`complete=true`，覆盖 34 个主线节点、19 场战斗、21 个战斗回合、1 次近战攻击、73 次巡逻位移、5 个随机事件及 2 次读档。该结果验收流程连通性，不作为正常生存、平衡或无辅助通关证据。`newgame-cold.json` 另保留种子 20261220 在正常规则下第 18 回合失温死亡的报告。
