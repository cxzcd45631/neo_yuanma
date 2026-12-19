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
| `fields player`、`fields weather`、`fields tile`、`fields actors.12` | 枚举公开变量与类型。12 换成 inspect 返回的实例号。可沿对象字段逐层展开，最多六层 |
| `get player.fCoreTemp`、`set player.fFoodDebt 2` | 读取或写入公开标量。写入只允许在空闲地图执行，值用 JSON 表示。不支持私有字段、访问器、数组索引或函数调用 |
| `condition add 171`、`condition remove 171` | 调原版玩家状态方法一次，叠加和持续时间遵循原版，count 表示操作后是否存在 |
| `detail clear;detail on;turn;detail show` | 追踪数值和 AI。遇到交互后单独执行 detail show。detail off 停止记录，最多 4000 条，lost 为超限数量 |
| `strike 11 100` | 用当前玩家调用攻击模式 11 的 GetWoundLevel 100 次，返回每次切割与钝击值和均值。最多 3000 次，不含命中和护甲 |
| `loot 70 20` | 调用原版掉落表 70 共 20 次，按顶层物品 ID 汇总堆叠数量并保留各轮结果。最多 500 次，不放入背包 |
| `batch 5 rest 1` | 重复单条命令。最近 20 组实验随 export 导出，报错保留已完成的数据 |

detail 默认关闭。change 记录 Creature.as 内对体温、饥渴、睡眠负债、血量的直接赋值及伤口失血，含实例、函数、源码位置、前后值和差。exposure 给出原版使用的温度阈值、保暖和复温输入。未拆分衣物各自的贡献，也不能覆盖其他类或动态属性写入。move 记录 AI 实际移动分支的起终点、活动、目标和士气差，没有目标时不要解读威胁值。combat 只记录经过 GetRandomMove 的候选动作、权重、抽样值和选择。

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

记录 src 根目录游戏类中的 Math.random() 调用位置及数值，最多 10000 次。首个调用点不符或耗尽时标记 failed，随后使用实时随机数。只在 failure 为空且 cursor 等于 size 时判定序列已完整消费。相同调用点不保证游戏状态相同。重放不会恢复存档、帧时序、引擎内部随机源或用户操作。跨会话需使用同一构建和相同初始条件，执行 `await neoLab.request({op:'rng',action:'replay',tape:data.random.tape})`，其中 data 为解析后的导出文件。抽样也消耗随机数。

### 无人值守实验

启动上方服务后，在仓库根目录另开终端运行。输出目录中的同名文件会被覆盖。

```bash
python tools/layout/console/check.py --setup 'rng record' \
  --script 'loot 70 10;strike 11 20' --repeat 3 \
  --watch player.fCoreTemp --out /tmp/neo-sample
```

脚本从原版新游戏开场进入地图，保存 before.png、after.png 和 neo-lab.json。浏览器内也可调用 `await neoLab.experiment(3,'turn',['player.fCoreTemp','player.fFoodDebt'])`。每轮沿用上轮状态，最多 100 轮，需要独立试验可在准备阶段 save 并在每轮开头 load。rows 保留每条命令的 results，stats 统计监测值和末条 strike 均值。遇到交互或命令错误停止，查看 interrupted 和末行 error。批量实验不会扩大原有 stages 滚动窗口，长序列请分段导出。
