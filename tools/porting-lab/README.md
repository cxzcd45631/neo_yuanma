# Porting Lab · 原版与 Web 规则对照

在仓库根目录运行。两个进程分别执行 AS3 和 Web 规则，由 Python 比较事件记录。全程不读取屏幕、不采集截图、不使用 OCR 或鼠标坐标。未修改仓库中的 AS3、SWF、XML 或 Web 游戏代码。设计背景见[移植辅助工程规划](../../docs/porting-lab.md)。

## 环境

Linux / WSL 下需要 Java、Node.js、Python 和 PATH 中的 Chromium。当前云环境已安装。新检出可用以下命令准备依赖。测试组合为 OpenJDK 21、Node 24、Python 3.12、Chromium 156。Flex 是 4.6.0 build 23201，与原 Windows 构建所用的 Apache Flex 4.16.1 有区别。

```bash
lab=tools/porting-lab
export LAB_HOME="${LAB_HOME:-$PWD/$lab/.local}"
mkdir -p "$LAB_HOME"
python3 -m venv "$LAB_HOME/venv"
source "$LAB_HOME/venv/bin/activate"
python -m pip install 'fonttools==4.61.1' 'playwright==1.62.0'
npm install --prefix "$LAB_HOME" --ignore-scripts --no-audit --no-fund --save-exact \
  @ruffle-rs/ruffle@0.8.0 flex-sdk@4.6.0-0
# npm 包省略了 flex-config.xml 所引用的空目录
mkdir -p "$LAB_HOME/node_modules/flex-sdk/lib/flex_sdk/frameworks/libs/player"
(cd web && npm ci --no-audit --no-fund)
python3 "$lab/run.py" doctor
```

可用 `FLEX_HOME` 指向已有 Flex SDK 根目录。编译器需支持现有 Batik 和 airglobal 参数。所有临时文件、日志和构建默认位于本目录下已忽略的 `.local/`。程序会运行 Web 现有的 `npm run prepare-data`。若换用外部依赖目录，先设置绝对路径 `LAB_HOME`。

## 开始对照

```bash
python3 tools/porting-lab/run.py control
python3 tools/porting-lab/run.py run run-toggle
python3 tools/porting-lab/run.py run all --repeat 3
python3 tools/porting-lab/run.py run partial
python3 tools/porting-lab/run.py run overload
python3 -m unittest discover -s tools/porting-lab
```

每次运行会打印独立的记录目录。将目录传给 `replay` 可在没有播放器的情况下重算。用 `verify` 对成功的 `all` 或 `run-toggle` 记录进行故障注入，内存副本分别修改第 1 步 AP、删除终止事件、重复动作步骤。原记录保持不变。

```bash
dir=$(ls -td "${LAB_HOME:-tools/porting-lab/.local}"/runs/all-* | head -1)
python3 tools/porting-lab/run.py replay "$dir"
python3 tools/porting-lab/run.py verify "$dir"
```

### 如何看报告

- `manifest.json` 记录版本、提交、构建命令和输入摘要。编译命令中的临时目录在退出时删除。重建用 `run`，缓存按源码和工具输入及产物摘要校验。
- `case.json` 给出动作序列。两份 JSONL 通过文件名区分端，按 `run / seq / phase` 和 `data.step / data.action` 定位。先核验完整性与开局路径，再比较每步执行前、执行后及附加观测值。只报告首个分歧，后续步骤不判分。已完成用例在离线复算前校验两份轨迹和场景的摘要。摘要只能发现文件变化，无法证明资料来源。
- `report.md` 和 `diff.json` 给出结果。离线生成的文件使用 `replay-` 前缀。若加载失败，查 `micro.log`、`probe.log`、`web.log`、`prepare.log` 和 `build/<模式>/build.log`。首次访问 neogame.xml 后返回 404 是已有 XML 回退路径。不要把单次资源失败、进程存在或日志为空当成测试成功。
- 返回值 0 表示指定断言通过，1 表示发现行为差异或共同违反断言，2 表示环境、执行或协议错误，3 表示初态不一致。包含多次运行时保留各次记录。**判定完整范围需同时运行 all、partial 和 overload。** 后两项必须使用独立的初始状态。

## M0–M4 的实际范围

| 阶段与命令 | 实际执行 | 证据边界 |
| --- | --- | --- |
| M0 · `control` 和每次 `run` | 无探针构建检查 SWF、getmods、全套 XML 与图片请求。微型 SWF 验证中文、布尔、浮点及运行 ID。完整探针采集载入、主菜单和可控地图事件 | 只在 Ruffle 0.8.0、wgpu-webgl、UTC 下验证。无探针构建只验证资源加载 |
| M1 · `run-toggle` | 新故事、91.2 藏匿、两次确认、剧情节点 2 → 8 → 16 → 19 → 2116 → 2115，进入地图。开关奔跑，另设零储备检查拒绝 | AS3 调用技能槽转移、按钮回调与确认逻辑。Web 用 expedition、beginStory 和 act。没有验证鼠标命中或 UI 外观 |
| M2 · `field` | 开关隐匿、奔跑、成本 1 的相邻格、储备耗尽、结束回合。检查坐标、AP、储备、疲劳、食水和时钟 | 跨帧等待控制权恢复并核对一次 EndDMTurn。场景仅覆盖此路线，遇到意外剧情则停止 |
| M2 · `partial`、`overload` | 0.25 AP 移动。单独测试已过重但本回合尚余 2 AP 的情况 | 构造规则用例。AS3 添加条件 56；Web 放入 19 件 86.9 并设置食水欠账，断言负重等级后通过存档校验 |
| M3 · `items` | 表 234 的 5、0、10、13 片及表 324、325 的固定六片。五片用例另查装包、取一片、转交、读档 | 只控制目标表抽样。AS3 使用两个 5.5 容器和 ItemInstance.SaveData。Web 使用拾取、取出、转交与 JSON 存档。未验证原生完整存档文件或自然购买 |
| M4 · `systems` | NPC 种类 1 的派系声望增加再撤销。双目标战斗检查前后切换及 2、5 两个独立距离。餐馆检查余额不足、套餐 813 和账单 835 的合并效果 | 设置了参战者、排序、距离、钱包和进城条件。只证明这些规则，未验证完整战斗、NPC 所有决策或从起点步行入城 |
| M4 · `all` | 串联开局、奔跑、隐匿、移动、生存结算、物品、NPC、战斗和用餐，共 12 步 | 物品、NPC、战斗及餐馆使用各自的受控前置状态，属于组合回归，不能当作自然通关 |

### 实现约定

1. [build.py](build.py) 在临时副本插入探针，按唯一锚点匹配。复用网页字体修复逻辑，并把两个异常字体限制到项目源码和数据使用的字符集，规避旧版编译器的字形索引限制。字体外观不参与验收。显式保留 trace，保留本地文件沙箱和 Preloader 入口。工具不会覆盖根目录 SWF。
2. [host.py](host.py) 仅在回环地址临时提供资源。每次使用独立浏览器，关闭脚本桥接。AS3 在更新边界推进白名单脚本，日志只取带前缀的 JSON。使用帧上限及墙钟超时，缺事件即失败。
3. [web.mjs](web.mjs) 通过仓库的 Vite 加载实际模块。Web 的 runEnabled 是规则推导。满水瓶展开成 11.4 与两个 98.1。包内只比较物品键、父子关系、数量与分堆，忽略数组顺序和摆放；13 片在 AS3 中为 3+10，在 Web 中为 10+3。受控抽样不代表自然掉落概率。
4. [compare.py](compare.py) 负责事件协议、字段核验和业务断言。扩展场景时同步更新 CASES、[AS3 调度表](as3/PlayState.inc)、Web 动作和独立预期。对关键字段添加失败用例。不要将构造状态升级为正常入口或原生 Flash 对照证据。
