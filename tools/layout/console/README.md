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
