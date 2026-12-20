# 原版调试控制台

在仓库根目录运行。先按[布局工具说明](../README.md)安装依赖并保留同一终端中的 `deps`。构建只修改临时源码，使用单独的调试 SWF 和存档前缀。一次只选一种探针。

```bash
export FLEX_HOME="$deps/node_modules/flex-sdk/lib/flex_sdk"
export RUFFLE_DIR="$deps/node_modules/@ruffle-rs/ruffle"
export PROBE_OUT="$(mktemp -d)/console.swf" CONSOLE=1
bash tools/layout/build.sh && bash tools/layout/serve.sh
```

打开 http://127.0.0.1:8765 ，新建游戏并完成开场。进入大地图后按 Esc 下方的反引号键打开控制台。Enter 执行，Shift+Enter 换行，Tab 补全，↑↓ 查看历史，Esc 收起。关闭冻结后再操作。仅供本地可信资源使用。

## 快速复现

| 命令 | 效果 |
| --- | --- |
| `find 撬棍`、`give 23.0 2` | 按中文或 ID 查找，物品放在当前地面。多个匹配时用 ID 指定 |
| `recipe 玻璃小刀` | 学习配方并按材料属性选择工具和原料，打开合成界面手动合成 |
| `skill 医务` | 添加技能 |
| `spawn 狗人 2`、`battle 狗人` | 在相邻空地生成生物，或在当前地块发起遭遇 |
| `inspect`、`inspect 玩家`、`inspect 狗人` | 查看世界、玩家或匹配的生物，也可按实例号查看 |
| `teleport 20 164`、`move 20 164` | 传送或走到相邻可通行格，坐标取自玩家 x、y |
| `time 22:00`、`weather rain 45` | 设置时刻或当前天气，可选 clear、cloud、rain、snow，温度单位为华氏度 |
| `health 70`、`heal` | 调血量百分比，或恢复血量、免疫和疼痛储备并清理创伤数值。疾病等状态可能保留 |
| `turn 3`、`rest 1`、`sleep 1` | 结束回合、休息、睡眠。最多连续 100 回合，遇到交互会停下 |
| `save test`、`load test` | 调用原版存读档。名称限英文、数字、下划线和短横线，默认 quick，同名覆盖 |
| `snapshot A`、`diff A` | 在内存中记录基线，再手动操作后对比。省略名称使用默认基线 |
| `trace off`、`trace on`、`last`、`export` | 开关自动记录、查看最近变化、下载 JSON |

控制台支持多行或分号分隔的命令。批处理出错时保留已执行的操作。一次最多放置 100 件物品或生成 10 个生物。地面容量、原版遭遇条件和配方的特殊要求仍生效。备料按静态 XML 匹配，不能保证所有配方都能直接合成。

## 采集与复查

浏览器或 Playwright 可直接调用页面 API。

```js
await neoLab.run('snapshot A')
await neoLab.run('give 撬棍; recipe 玻璃小刀')
console.table(await neoLab.run('diff A'))
const player = await neoLab.run('inspect 玩家')
console.table(neoLab.frames.at(-1).changes)
```

自动记录普通回合、合成确认、战斗及其他遭遇响应。手动拖动物品等操作可用 snapshot 和 diff 包围。导出包含具名基线 snapshots、最近 100 组变化 frames 和最近 50 个采样点 stages。普通回合的 before、after 包含玩家、地图上有位置的生物、当前地面、天气和日期。ai、wounds、metabolism、exposure 为结算过程中玩家的部分字段，实际顺序和次数由原版逻辑决定。

变化记录含 path、before、after 和数值差 delta。date 单位为毫秒。角色和物品键为当次游戏的实例编号，type 表示数据表类型。读档后应重新采集基线。用 `neoLab.compare(a,b)` 对比相同结构的数据。跨引擎比较前需统一字段、单位和实例标识。

在另一个终端执行实机检查，需要 Python Playwright 和 /usr/bin/chromium。默认检查会覆盖调试环境当前浏览器上下文中的 quick 存档，Playwright 使用独立的临时浏览器上下文。

```bash
python3 tools/layout/console/check.py
CHECK_BATTLE=1 python3 tools/layout/console/check.py
```

新构建的生物快照还记录 activity、home、movesPerTurn、trackingThreshold 和 situationalMorale。可用[操作回放](../../pixi/parity/README.md)核对部分地图 AI 参数。

## 原版实验平台

重新构建 CONSOLE 版。先用临时存档测试，直接写字段会跳过游戏联动校验，可能导致当前存档不可用。

| 命令 | 说明 |
|---|---|
| `fields player`、`fields weather`、`fields tile`、`fields actors.12` | 枚举变量、可读访问器与类型。12 换成 inspect 返回的实例号。可沿对象字段逐层展开，最多六层 |
| `get player.fCoreTemp`、`set player.fFoodDebt 2` | 读取或写入标量。写入只允许在空闲地图执行，值用 JSON 表示。只读访问器不可写，直接访问 getter/setter 可能触发游戏逻辑 |
| `condition add 171`、`condition remove 171` | 调原版玩家状态方法一次，叠加和持续时间遵循原版，count 表示操作后是否存在 |
| `detail clear;detail on;turn;detail show` | 追踪数值和 AI。遇到交互后单独执行 detail show。detail off 停止记录，最多 4000 条，lost 为超限数量 |
| `strike 11 100` | 用当前玩家调用攻击模式 11 的 GetWoundLevel 100 次，返回每次切割与钝击值和均值。最多 3000 次，不含命中和护甲 |
| `loot 70 20` | 调用原版掉落表 70 共 20 次，按顶层物品 ID 汇总堆叠数量并保留各轮结果。最多 500 次，不放入背包 |
| `batch 5 rest 1` | 重复单条命令。最近 20 组实验随 export 导出，报错保留已完成的数据 |

detail 默认关闭。change 记录 Creature.as 内对体温、饥渴、睡眠负债、血量的直接赋值及伤口失血，含实例、函数、源码位置、前后值和差。exposure 给出原版使用的温度阈值、保暖和复温输入。modifier 记录状态编号、施加或移除、目标字段和实际变化。未拆分所有衣物贡献。move 记录 AI 实际移动分支的起终点、活动、目标和士气差，没有目标时不要解读威胁值。combat 只记录经过 GetRandomMove 的候选动作、权重、抽样值和选择。

### 重放随机数

```text
rng record
strike 11 32
rng dump
rng replay
strike 11 32
rng status
rng off
```

记录 src 根目录游戏类中的 Math.random() 调用位置及数值，跳过按帧生成的雨雪画面，最多 10000 次。首个调用点不符或耗尽时标记 failed，随后使用实时随机数。只在 failure 为空且 cursor 等于 size 时判定序列已完整消费。相同调用点不保证游戏状态相同。重放不会恢复存档、帧时序、引擎内部随机源或用户操作。跨会话需使用同一构建和相同初始条件，执行 `await neoLab.request({op:'rng',action:'replay',tape:data.random.tape})`，其中 data 为解析后的导出文件。抽样也消耗随机数。

### 无人值守实验

启动上方服务后，在仓库根目录另开终端运行。输出目录中的同名文件会被覆盖。

```bash
python tools/layout/console/check.py --setup 'rng record' \
  --script 'loot 70 10;strike 11 20' --repeat 3 \
  --watch player.fCoreTemp --out /tmp/neo-sample
```

脚本从原版新游戏开场进入地图，保存 before.png、after.png 和 neo-lab.json。浏览器内也可调用 `await neoLab.experiment(3,'turn',['player.fCoreTemp','player.fFoodDebt'])`。每轮沿用上轮状态，最多 100 轮，需要独立试验可在准备阶段 save 并在每轮开头 load。rows 保留每条命令的 results，stats 统计监测值和末条 strike 均值。遇到交互或命令错误停止，查看 interrupted 和末行 error。命令行自动启用 journal 并生成离线报告 index.html，可搜索、翻页和核查差异。

### 读写内部状态

- 用 `fields game` 查看 PlayState，`fields encounter` 查看当前遭遇。私有和受保护实例变量使用 `lab_类名_变量名`，例如 `get player.lab_Player_m_fMoney`。构建时生成访问器，覆盖范围见 instrument.py 的 CLASSES。
- 数组和 Vector 用点号加下标，例如 `get player.m_vAllWoundSlots.0.m_fPain`。字段路径最多六层。不支持字典对象键、静态字段、替换对象或执行任意 AS3。
- `map;export` 在地图空闲时分页读取全图，world.tiles 含坐标、地形、移动消耗、可通行性、探索状态、气味、掉落表、占用者、已初始化营地及地面物品。扫描不会主动生成未初始化的营地或掉落。扫描期间不要操作地图。
- `wait map`、`wait interaction` 等待地图或交互，可跟超时毫秒数。`wait 500` 等待半秒。`assert player.fCoreTemp > 90` 检查字段，运算符两边留空格，支持 ==、!=、>、>=、<、<=，右值写 JSON。失败时实验停止并记录实际值。

### 调用、状态与决策

`detail on;calls Creature.EndTurn;turn` 开启详细记录和函数前缀筛选。`calls off` 停止函数追踪，`detail show` 查看记录。calls on 会采集大量函数入口，建议使用类名或函数名前缀。函数记录来自 instrument.py 所列游戏类的常规方法，不含引擎、构造器、访问器或完整调用栈。自动赋值追踪覆盖角色、伤口、物品和天气类中可识别的单行数值和布尔成员赋值，跳过初始化与显示刷新。间接写入、复合表达式等仍可能缺失，建议结合前后快照核实。

`journal on` 从空日志开始，保留后续所有阶段和操作差异，每轮实验将详细事件从 SWF 转到网页内存。手动操作可用 `journal flush` 转存。单次转存前上限 4000 条，检查 detail.lost。先 export 再 journal off，关闭后导出恢复滚动窗口。长实验需留意浏览器内存。

`decision 90.28,90.30 100` 让原版 AI 在指定候选中抽取 100 次，可追加实例号。不指定时用首个 AI。最多 1000 次，只测候选权重。要观察实际战斗选择，可在地图执行以下命令，先检查 options 返回的 available，再按实际 ID 操作。

```text
journal on;detail on;battle 狗人;wait interaction;options
select 90.34
unselect 90.34
select 90.34;confirm
```

options 返回可用物品、已选动作和遭遇分支。select 与 unselect 经原版物品转移逻辑操作，confirm 提交当前响应。encounter 和 response 记录遭遇编号、所选物品和下一事件。交互可用动作随场景变化，不能假定每场都出现 90.34。

### 跨进程复现实验

```bash
python tools/layout/console/check.py --record \
  --script 'strike 11 12;decision 90.28,90.30 5' \
  --watch player.fCoreTemp --repeat 2 --out /tmp/record
python tools/layout/console/check.py --replay /tmp/record/neo-lab.json --out /tmp/replay
python tools/layout/console/scenario.py /tmp/replay/neo-lab.json
```

录制在 setup 后保存原版地图存档，再读档开始实验。读档期间按源码位置分流固定种子的随机数，避免原版重新生成天气和 NPC 状态时引入无关差异。脚本期间记录实际随机序列。回放在新的浏览器上下文恢复同一 Ruffle 存档并验证调用点、消费次数、起止快照、阶段、操作结果和监测值。角色、地面和背包的实例键按内容归一化。原始 detail、截图和地图全量导出留给人工复查。错误或差异导致非零退出，结果写入报告。最后一条命令可独立重新生成报告。

仅使用可信的本地录制文件。JSON 包含实验存档，HTML 不嵌入存档。仅支持本工具的 Ruffle 本地存储格式，保持相同构建和数据。原版存档只保存游戏设计中的持久字段，不能冻结运行中的战斗、动画、任意帧或输入。读档后实例号可能变化，尽量避免在录制脚本中写死实例号。录制模式自动管理 save、load、journal 和 rng，实验脚本不要再次切换它们。

### 动态赋值追踪

```text
writes clear;writes on PlayerCondition
condition add 171
writes off;writes show
export
```

- `writes on` 跟踪动态写入，后接可选的文件名或接收者表达式片段。无过滤时，输入和画面刷新也会产生大量记录。开始实验前可先开 `journal on`，每轮自动转存，手动交互时用 `journal flush`。单次转存前保留 8000 条，超限计入 writes.lost。
- JSON 中的 writes.events 包含逻辑帧、源码位置、接收者表达式、对象编号、动态键和写入前后值。对象编号只在本次运行中有效，与 inspect 的实例号分别编号。missing 表示值为 undefined，unreadable 表示无法读取。对象只记录类型和引用编号。额外读取访问器可能触发其原有副作用。
- 当前源码扫描到 1332 处下标写入，含字典、数组、Vector、计算字段、复合赋值、自增减和 delete，另有 26 处 Object 或 * 局部变量的点号属性赋值。writes.py 在临时源码插桩，编译时检查对应位置。数量是静态插桩点统计，单次运行只覆盖走过的路径。新增语法须扩展扫描器和 test_writes.py。原生方法内部变更、push/splice、引擎或第三方字节码内部写入没有通用拦截。

### 逻辑帧录制和恢复

在空闲地图执行 `film record`，工具会保存并重新加载专用 timeline 存档。从读档完成开始记录每次 Flixel 逻辑更新的输入、随机种子、控制台请求和关键状态。录制期间可正常操作游戏，包括进入战斗、选择动作等。帧号 0 表示刚完成读档的基线。录制前的历史无法追溯。

| 命令 | 作用 |
|---|---|
| `film status`、`film pause` | 显示当前位置、记录长度和分叉信息，或在本次更新后暂停 |
| `film seek 84` | 从地图基线重演到第 84 次逻辑更新后暂停。即使该帧在战斗中也不要求有对应存档 |
| `film step 3` | 从暂停位置按原输入前进三帧，省略数字时前进一帧 |
| `film resume` | 在原记录末尾继续录制 |
| `film branch` | 从当前帧继续录制并丢弃后续记录。需要保留旧时间线时请先 export |
| `film stop` | 从当前状态交还控制并退出录制，保留已录时间线 |

离线报告的滑块可查看每帧输入、命令及相邻帧关键字段差异，恢复可交互的游戏需用 film seek 或 --timeline。暂停后可使用 inspect、options、fields、get 等命令验证状态。export 包含 film.save 和 film.steps，文件含原版存档和键鼠输入，仅载入可信记录。新会话进入地图后可执行 `await neoLab.restoreFrame(data.film,84)`。支持最长 36000 帧，达到上限自动暂停。重演耗时随帧号增长。使用相同代码、游戏资源、窗口尺寸和 Ruffle 版本。

命令行示例在战斗中结束录制。先从输出中确认 length，再指定不超过该长度的目标帧。省略 --frame 默认恢复到最后一帧。

```bash
python tools/layout/console/check.py --film \
  --script 'set player.fFoodDebt 3;battle 狗人;wait interaction;wait 1200;options' \
  --out /tmp/film
python tools/layout/console/check.py --timeline /tmp/film/neo-lab.json \
  --frame 10 --out /tmp/restored
CHECK_FRAMES=1 python tools/layout/console/check.py
```

重演按帧核对场景、游戏时间、玩家位置与主要数值、天气、AI 位置与行动点等，以及可读的遭遇选项。首次检测到分叉时暂停并报告帧号。该机制依赖从基线重演，不保存虚拟机堆、调用栈、真实时钟、声音和异步资源状态。不能恢复未录制的历史、指令执行中间点或保证视觉效果逐像素一致。地图读档之前的菜单、开场和切出 PlayState 之后的其他场景不属于录制范围。

## 批量验证物品和合成表

按上方步骤重新构建并启动控制台版本，在仓库根目录的另一终端运行：

```bash
PORT=8765 python tools/layout/console/check.py --catalog /tmp/catalog.json
```

脚本自动进入地图，每批发送 12 条请求。物品记录包含请求的 id 和原版 DataHandler.GetItem 实际返回的 type。配方记录包含候选输入 ids、无候选的材料条件 missing、原版 Recipe.Validate 的 outputs 和耗时 hours。测试物品不放入玩家地图。旧报纸、配方纸条和随机产出可能每次不同。当前 537 个物品均能实例化，105 条配方中 103 条返回产物。更换数据后先检查 failure 和 missing，再决定是否更新 tools/pixi/parity/catalog.json。

批量验证还会用 33.1（AA 电池）和 10.3（电量）实测 19.4 水质检测器及 34.1 手电筒的装填限制、递归电量查询和放电，检查手电筒耗尽后是否切换为 34.0。若有 failure，先写出采集文件供排查，再以非零状态退出。

### 搜索数据清单与掉落抽样

运行 `python tools/layout/console/search_catalog.py --out /tmp/search-catalog.json`，从搜索入口 42 的响应提取地点、遭遇、基础概率和响应规则，并收集地形初始及每小时地点表、奖励表和递归引用。`tools/pixi/parity/search-catalog.json` 是当前数据的快照。地形表记录的是掉落表引用，地点出现概率还受地块系数、生成时机与容量限制影响。

在控制台执行 `loot 45 100` 可调用原版掉落表 45 一百次，结果包括每轮物品数量。也可使用 `check.py --script 'loot 45 100' --out /tmp/search-sample` 自动进入地图并保存实验结果。此命令单独抽取掉落表，不执行完整搜索流程，也不模拟搜索保底、光照、工具或危险判定，不能将抽样频率视为完整搜索概率。原版使用随机数，样本存在波动。

重新构建并启动 CONSOLE 调试版后，在仓库根目录分别运行

```bash
python tools/layout/console/check.py --search-preview /tmp/search-preview.json
python tools/layout/console/check.py --search-drops /tmp/search-drops.json
```

第一条调用原版 HandleScavengeResponse，覆盖 14 类直接搜索遭遇、2 个时段和 15 组工具或技能，共 420 组。为开启的设备装入一格电量。夜视场景把角色最低亮度临时设为 0.1，采集后恢复，技能作为响应输入传入。没有走穿戴和选技能界面。上锁仓库先进入普通遭遇，不计入预览。

第二条调用原版 GenerateTreasure(true)，检查 6 组固定满装物品、12 次随机容器和 7 组强制鉴定掉落。每件物品记录原版 Identified 与 strDesc，读取时不调用会触发技能鉴定的 Description()。随机耐久每次不同。快照保存在 tools/pixi/parity 下的同名文件。更新快照前请检查差异。search-catalog.json 包含递归引用及可生成的容器内容表，共 109 张。

Pixi 另有程序级测试检查搜索技能的一次性条件、开锁技能、工具耐久、鼻敏感事故、地点再生以及概率精度。这些测试使用固定随机数，验证实现的预期行为，并非原版完整搜索过程的实测。搜索保底计时、生物生成和部分设备充能也仍需进一步对照。

运行 `python -m unittest discover -s tools/layout/console -p 'test_search_catalog.py'` 检查地点映射和依赖表。修改 XML 后重新生成快照并检查差异。

同一命令还验证猎枪 60.1、左轮 30.0、高斯步枪 60.10。使用空武器运行 AttackMode.IsLoaded 和 Discharge，检查空仓、装填、射击扣除弹药，以及高斯步枪缺电和消耗 10 格电量的行为。

### 搜寻地点刷新对照

重新构建调试版后，运行 `python tools/layout/console/check.py --search-refresh /tmp/search-refresh.json`。探针在独立地块上用固定初始表 575 和小时表 69 调用原版 `UpdateScavengeItems`，不修改玩家所在地。13 步覆盖不可见、不可通行、搜空、跨小时、满 5 处暂停计时及移除后的补充。结果可与 `tools/pixi/parity/search-refresh.json` 比较。固定表用于验证时序，不能据此推算各地形的随机掉率。

### 营地对照

重新构建并启动 CONSOLE 调试版，运行 `python tools/layout/console/check.py --camps /tmp/camps.json`。探针用独立地块调用 GetCampObject，采集全部 7 张默认营地表的候选，再在表 517 的营地依次加入两种睡袋、油布帐篷和两个警报陷阱。记录的增量依次为睡眠质量、治疗、遮雨温度、警觉和可见度。对照快照在 tools/pixi/parity/camps.json。随机候选的次序和数量可能不同，测试按观测到的分支重放，不验证概率分布或完整睡眠过程。

### 物品扣留与人口上限

重建并启动 CONSOLE 调试版，运行 `python tools/layout/console/check.py --seizure /tmp/seizure.json`。探针对独立物品调用原版 Ingredient.ItemMatches，记录三组筛选结果及 DM 的全局、局部人口上限。它不修改当前背包，也不执行整段扣留剧情。快照见 tools/pixi/parity/seizure.json。
