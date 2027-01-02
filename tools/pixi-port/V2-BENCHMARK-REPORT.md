# V2 基准与测量报告

环境：Windows x86_64，Node `v26.3.0`，12 逻辑 CPU，16 GB 内存，Chrome/Chromium（playwright-core）。基线提交 `3f7edebb`（`master`，121 文件 / 464 项）。所有数字来自实际运行日志或明确标注来源的原始日志；未测项不估填。

## 1. 原始基线（可复用日志）

- 来源：`C:/Users/0/AppData/Local/Temp/pixi-port-test-W7g3zz`（full4 worker 日志、`summary.json`、`SEED_TABLE`），日志副本 `~/.capy/work/full4.log`。
- 模式：旧 `test-infra/run-shards.mjs --workers=6`，`PIXI_TEST_LEGACY=1`，121 文件 / 464 项，0 失败/0 跳过，墙钟 **1229.8s**（1,229,803 ms）。原始事件已提取为 `test-infra/v2/baseline-manifest.json`（464 项实际事件与耗时）。
- 说明：该日志是基线提交的旧架构真实渲染全量；最终提交的 L5 在相同机器/浏览器/worker 数/legacy=1 下重新测量（覆盖 483 项 = 464 基线 + 19 新增）。源代码仅做测试边界最小拆分与只读查询，未改业务规则；对比时保留覆盖差异说明。

## 2. 本次实测总表

| 场景 | 旧耗时 | 新耗时 | 用例与模式是否一致 | 加速倍数或范围变化 | 失败及重试 |
|---|---:|---:|---|---|---|
| 状态读取及最慢十项 | 基线无细粒度指标（未插桩，未采集） | L3 `src/input.ts`：8 文件 / 32 项，墙钟 203.0s；状态读取 641 次，全量字节见 §3；evaluate 1194 次；固定等待 113 次 / 11.4s | 否：旧无选测与插桩；L3 为真实渲染（legacy=1、`--no-cache-png`）代表集 | 同 7 个原文件在 full4 的用例累计 426s（非墙钟）；L3 墙钟 203.0s，仅作量级参考 | 0 失败；1 次初测命令误用 `--explain` 被终止后按日志重跑（非测试失败） |
| 普通局部修改 | 旧无自动选测；需手跑或全量 | L3 `--files=src/input.ts` 203.0s（8 文件 / 32 项）；doc-only 0s 不跑游戏测试；`--dry-run`/`--explain` <1s | 部分：旧无对应命令；L3 只跑代表集，不等同完整验收 | 较旧全量真实渲染 1229.8s 明显减少，但未达 10–40s 目标（见 §4 瓶颈） | 0 失败 |
| 日常全量逻辑 | 旧 `PIXI_TEST_LEGACY=0 npm run test:full:fast`：806.2s（464/464 通过，0 失败/0 跳过，121 文件，cachePng=true，6 workers，legacy=0） | L4 `test:v2:daily`：790.1s（124 文件 / 472 项，legacy=0 快速模式，6 workers） | 否：L4 排除 3 个已迁移原文件/11 项，新增 19 项 V2；旧 464 项含全部原文件 | 覆盖不同，分别展示；L4 全部通过（472/472 通过，0 失败/0 跳过） | 首次 L4 暴露 `combat-round-loop` 1 项失败：`newPage` 丢失函数型 `initScript` 支持导致两页种子不同（UID 326 vs 436）；修复为字符串/函数/对象均支持后单测通过并重跑 L4 |
| 同覆盖快速回归 | 旧 `PIXI_TEST_LEGACY=0 npm run test:full:fast`：806.2s（464 项，121 文件，cachePng=true） | L4：790.1s（472 项，124 文件，453 原测试 + 19 新增；与旧 464 覆盖差 11 迁移项 + 19 新增） | 不完全一致（见说明） | 不声明直接加速百分比；L4 与旧快速套件覆盖不同，分别列出 | L4 0 失败；旧快速 0 失败 |
| 同覆盖完整真实渲染 | 基线 full4（legacy=1）：1229.8s / 464 项（原始日志，基线提交） | L5 `test:v2:full`：1945.1s（127 文件 / 483 项，0 失败/0 跳过，574 次真实渲染 flags 校验全通过，`--no-cache-png`） | 同模式/环境/worker；覆盖 +19 项 V2；源码仅有 V2 测试边界拆分 | 1945.1s vs 基线 1229.8s（慢 715.3s / +58.2%）；差异来自 L5 使用真实渲染 + `--no-cache-png`、覆盖 +19 项 V2、且 L5 验证 574 次真实渲染 flags；缓存策略与基线 full4（cachePng=true）不同，不声明加速，仅记录真实全量结果 | 0 失败；最终 L5 483/483 通过（首次 L4 的 initScript 回归已修复后验证） |
| 严格游玩与资源压力 | 旧 soak 历史长跑未在本次重测（30 分钟 ×3 为历史记录，不重写） | `soak:strict --cycles=4` 10.2–10.7s，ok=true，fixtures 全 true；`soak:recovery --seconds=8 --runs=1` 8.5–9.2s EXIT=0；3 种故障注入各 exit=1 且检出对应原因 | 否：仅短跑与故障注入，不等同 30 分钟长跑 | 未测长跑，不估填；严格模式新增分类统计与真实 UI 自然流程检查 | 0 意外失败；故障注入按预期非零 |

## 3. 指标与瓶颈（V2-02）

### L1 / L2（纯 Node，无浏览器）

- `bench-v2 --modes=unit,engine --repeat=3 --workers=2`（`~/.capy/work/v2-bench-small.json`）：
  - L1 unit：3 次退出码 0,0,0，中位数 **2923 ms**（范围 2852–2991），36/36 通过。
  - L2 engine：3 次退出码 0,0,0，中位数 **17084 ms**（范围 16614–17545），14/14 通过；`evaluateCalls=0/stateReads=0/fixedWaitCalls=0`（无浏览器 fixture）。
- L2 文件耗时（`test-results/v2/engine-latest.json`）：`engine-seed-sweep` 14,248 ms（3 项）、`engine-ai-equipment` 1,650 ms（4 项）、`engine-ai-targeting` 1,482 ms（5 项）、`engine-save-inventory` 1,175 ms（2 项）。基线原浏览器对应文件累计：`combat-r3-default-seed-sweep` 445,854 ms（2 项）、`combat-ai-equipment` 16,290 ms（4 项）、`creature-s68-ai-targeting` 52,674 ms（5 项）。

### L3 代表样本（真实面板/输入，legacy=1，6 workers）

运行：`node test-infra/v2/run-v2.mjs --layer=affected --files=src/input.ts --workers=6 --metrics-out=... --result-out=... --events-out=...`，8 文件 / 32 项，墙钟 **203.0s**，0 失败；35 次真实渲染 flags 检查全通过。

| 文件 | 用例 | 耗时ms | 状态读取 | 状态字节(全量) | evaluate | 固定等待 | 上下文/页面 |
|---|---:|---:|---:|---:|---:|---:|---:|
| stage81-panels-ui-parity.test.mjs | 5 | 199839 | 150 | 51,743,460 | 241 | 58 | 8/8 |
| stage80-battle-ui-parity.test.mjs | 4 | 155701 | 112 | 42,741,778 | 174 | 0 | 4/4 |
| stage83-input-window.test.mjs | 5 | 153464 | 75 | 22,815,244 | 110 | 19 | 3/3 |
| combat-ui.test.mjs | 4 | 146701 | 80 | 22,902,454 | 150 | 0 | 5/5 |
| stage79-world-ui-parity.test.mjs | 4 | 111590 | 96 | 28,860,440 | 148 | 36 | 4/4 |
| browser-query.test.mjs | 4 | 101165 | 38 | 3,359,413 | 192 | 0 | 4/4 |
| inventory-invariants.test.mjs | 3 | 66452 | 52 | 8,515,104 | 93 | 0 | 3/3 |
| combat-debug-panel.test.mjs | 3 | 62215 | 38 | 9,786,014 | 86 | 0 | 3/3 |

- 采样前一次完整指标（修复 `initScript` 前的同代码指标，仅用于量级）：evaluate 1194 次 / 185.9 MB（每次 evaluate 返回体），状态读取 641 次 / 190.7 MB；evaluate 累计 222.1s，状态累计 211.1s，waitPhase 累计 614.0s；newContext/pageOpen 34/34，newPage 13.8s，goto 35 次 / 38.8s；fixedWait 113 次 / 11.4s。按 6 worker 分摊，主要成本是浏览器内 `getState` 全量快照序列化与真实 UI 场景的页面启动/等待。
- L3 该次运行早于抽样改造，表中字节为每次完整序列化（总计 190.7 MB）；随后已改为每 10 次抽样序列化大对象（避免每次都完整序列化世界），报告 JSON 记录 `stateBytesSamples/evaluateBytesSamples` 与均值；修复后的最终 L4/L5 指标见下节与 `~/.capy/work/v2-metrics/`。
- Worker busy/idle（首次 L3 运行）：worker busy 合计 997,160 ms，空闲尾差合计 199,301 ms，墙钟 202,917 ms；最慢文件 `stage81-panels-ui-parity` 199,839 ms（占墙钟 98.5%），最慢单测 101,663 ms（stage 81 repeated clicks）。

### L4 / L5 指标与最慢十项

见最终运行结果（`~/.capy/work/v2-metrics/daily`、`~/.capy/work/v2-metrics/full` 及 `metrics-report.mjs` 输出）：L4 墙钟 789,831 ms；累计文件时间 4,707,620 ms；worker busy 合计 4,707,777 ms，空闲尾差合计 2,388 ms；527 个 context/page、552 次 goto、16,710 次 evaluate、9,353 次状态读取、640 次固定等待（79.1s）；状态字节抽样 984 次/261.1 MB（均值 265.3 KB/次），evaluate 字节抽样 1,721 次/302.3 MB（均值 175.7 KB/次）；waitPhase 2,214 次累计 1,213.4s。最慢文件：creature-ai 165.4s、combat-r4-03-retreat-landing 142.0s、combat-r6-01-wound-rng 134.7s、combat-s54-natural-victory 120.5s、combat-r6-02-ai-moves 117.5s；最慢单测 combat-s54 119.1s。；L5 墙钟 1,945,130 ms；累计文件时间 11,649,300 ms；worker busy 合计 11,649,502 ms，空闲尾差合计 5,730 ms；549 个 context/page、574 次 goto、18,409 次 evaluate、10,239 次状态读取、640 次固定等待（79.1s）；状态字节抽样 1,074 次/298.8 MB（均值 278.2 KB/次），evaluate 字节抽样 1,894 次/318.6 MB（均值 168.2 KB/次）；waitPhase 2,302 次累计 7,486.9s；真实渲染 flags 检查 574 次/0 失败。最慢文件：combat-r3-default-seed-sweep 501.7s（2 项）、creature-ai 495.9s（30 项）、combat-r6-01-wound-rng 271.2s、combat-round-loop 252.7s、combat-r4-03-retreat-landing 248.4s、combat-r6-02-ai-moves 223.8s、stage81-panels-ui-parity 207.4s、stage8 202.8s、stage9 198.5s、combat-s55 194.8s；最慢单测 seed sweep 468.1s、round-loop 195.5s、combat-s54 152.7s。。

## 4. 前三个瓶颈（实测依据）

1. **浏览器全量 `getState` 快照与序列化**：L3 中 641 次状态读取产生约 190 MB 序列化数据（平均约 298 KB/次），evaluate 调用 1194 次、累计 222s；`stateFields`/`compareStateFields`/`query` 已提供只读轻量路径，但大量旧测试仍使用 `state()` 全量快照，迁移它们需要逐文件等价对照。
2. **真实 UI/渲染场景的页面启动与等待**：L3 34 个 context/page、35 次 goto、`waitPhase` 累计 614s（6 worker 分摊后仍占主要墙钟）；`stage81-panels-ui-parity` 单文件 199.8s（5 项），其 101.7s 单测为 repeated clicks 真实交互。L4/L5 中同类文件仍是主要耗时，动态分片只能改善尾差，不能消除单文件长任务。
3. **固定等待与跨帧同步**：L3 仍有 113 次 `waitForTimeout`（11.4s）与 148 次 `waitPhase`（614s 累计）；已新增 `waitForStateFields`/事务序号/按钮状态等待，但部分真实动画/长按/时间边界仍需保留固定等待，后续应按文件替换可证明的固定等待并重测失败率。

## 5. 可信度证据

- 等价对照：`test/v2/engine-seed-sweep.test.mjs` 与浏览器 full4 基线逐字段 0 diff（10 种子 + 独立死亡场景）；`browser-engine-parity.test.mjs` 保留浏览器生产路径对照；`engine-save-inventory` 覆盖普通 endTurn、库存改动保存/读取、新存储/新引擎隔离。
- 故障注入：`verify-v2.mjs` 21/21（含 crash/duplicate/hang/event-mismatch、失败/skip/todo/零测试/预期数不符、manifest missing/duplicate/swap、缓存损坏重建、构建锁释放）；`soak-strict` 3 种故障注入均非零并检出原因；R8 保留产品失败。
- 隔离/缓存：`freshRealm` A-B-A/B-A/并行隔离；构建缓存冷热/A→B→A/损坏重建/原子写；XML 内容指纹；真实渲染 flags 校验与 render-selftest 3/3。
- 并发稳定性：L1/L2 各 3 次重复 0 失败；L3 1 次 32/32；L4 首次 1 项失败定位为 `newPage` 函数型 initScript 回归并修复，最终重跑见 §2；L5 见最终运行。
- 真实界面：`render-v2` 218 checks / 0 failures（15.5s），菜单/世界/战斗截图非空白与布局校验；render-selftest 3/3。
- R8-A..E：A/B/C/E 为既有产品缺陷，D 为旧回拨 vs 保留补货消耗两条路径记录；详见 `V2-FINAL-REPORT.md`。

## 6. 回退与旧命令演练

- 旧命令保留：`npm test`、`npm run test:fast`、`npm run test:full:fast`（可设 `PIXI_TEST_LEGACY=0/1`）、`npm run test:infra`、`npm run test:combat/ai/world/ui`。
- 已实测：`npm run test:infra`（fixture selftest + verify-v2）通过；`npm run test:fast` 见最终验证；旧 `PIXI_TEST_LEGACY=0 npm run test:full:fast` 见 §2。
- 回退步骤：`git revert <V2 提交>`（不要重置工作区），或直接继续使用旧命令；回退后重跑 `npm run test:infra` 与旧全量。V2 未删除旧文件/旧命令/旧测试；生产代码仅最小边界拆分与只读查询。
