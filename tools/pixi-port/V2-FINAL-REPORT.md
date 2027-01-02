# 测试架构 V2 最终交付报告

## 1. 范围

- **基线**：`3f7edebb`（`master`），121 个测试文件 / 464 项；原始基线日志：`C:/Users/0/AppData/Local/Temp/pixi-port-test-W7g3zz`（full4，legacy=1，6 workers，1229.8s）。
- **最终提交**：本次提交（见 `git log -1`；未推送前仅本地提交）。全部改动集中在 `tools/pixi-port`，未带入工作区其他已有内容（`.idea`、`.box-agent`、`tools/pixi`、`tools/wsl*`、`启动Pixi游戏.bat`、`COMBAT-*.md`、任务书 `TEST-ARCHITECTURE-V2.md` 保持原状）。
- **改动文件**：
  - 测试基础设施：`test-infra/v2/*`（baseline-manifest、equivalence-map、manifest、verify-manifest、run-v2、dynamic-run/worker、select-affected、engine-harness、seed-sweep-*、build-cache、cache-selftest、isolation-probe、soak-strict、render-lib/render-v2/report-v2/render-selftest、r8.mjs、r8/、r8-generate-v1.mjs、metrics.mjs/metrics-report.mjs、bench-v2.mjs、migration-backlog.mjs、selftest/*）、`test-infra/build-unit.mjs`、`test-infra/soak.mjs`、`test-fast/unit/ensure-build.mjs`、`test-fast/unit/xml-rows.mjs`。
  - 新增测试：`test/v2/*`（engine-seed-sweep、engine-ai-equipment、engine-ai-targeting、engine-save-inventory、browser-query、browser-engine-parity）。
  - 最小生产边界：`src/gui-values.ts`、`src/text-layout.ts`（从既有 `ui-kit`/`text` 拆出）、`src/text.ts`、`src/ui-kit.ts`、`src/world-core.ts`（import 路径）、`src/world-screen.ts`（只读查询方法）、`src/main.ts`（`debugQuery`/`debugSyncUi`/`debugForceWorldBlockedForTest` 测试入口）；未改战斗平衡、事件、商店、随机顺序、存档规则或玩家流程。
  - 测试助手：`test/helpers.mjs`（字段筛选、只读查询、合并比较、真实渲染 flags 校验、指标插桩；保留字符串/函数/对象三种 `initScript` 形态）。
  - 文档与配置：`README.md`、`test-infra/V2-ARCHITECTURE.md`、`test-infra/BASELINE.md`（仅追加 V2 指针，历史数字未改）、`test-infra/V2-MIGRATION-BACKLOG.md`、`test-infra/v2/migration-backlog.json`、`V2-BENCHMARK-REPORT.md`、`V2-FINAL-REPORT.md`、`package.json`、`.gitignore`。
- **V2-01..V2-16 完成情况**：
  - V2-01 基线与等价清单：完成（464 映射、8 additions、缺失/重复/交换模拟校验）。
  - V2-02 量化瓶颈：完成（可开关指标、最慢十项、worker busy/idle、抽样字节；两组样本：L1/L2 与 L3 代表集，L4/L5 全量指标）。
  - V2-03 缩小状态传输：完成（字段筛选、只读 query、100 次读取零副作用、死亡/遭遇/跨帧场景）。
  - V2-04 合并读取/等待：完成（`compareStateFields`/`waitForStateFields`、固定等待指标、候选文件单跑/并行重复见 §3）。
  - V2-05 十种子战斗：完成（3/3，约 14.2s，逐字段 0 diff；原浏览器测试保留 L5）。
  - V2-06 无渲染引擎：完成（L2 14/14，无 Chromium/fixture；普通回合、AI 交换/装备/目标、库存存档代表场景）。
  - V2-07 缓存与隔离：完成（内容指纹、原子写、损坏重建、冷热/A-B-A/并行、XML 内容指纹）。
  - V2-08 等价迁移：完成 3 个高耗时文件 / 11 项（战斗十种子、AI 装备、AI 目标）；剩余 109 文件登记成本/保留原因/优先级。
  - V2-09 选测：完成（领域代表集、回退、doc-only、--base/--files/--explain/--dry-run/--json、自检）。
  - V2-10/11 动态分片与自检：完成（动态调度、fixture 复用、崩溃/超时/重复/事件不符/零测试/skip/todo/失败非零；verify-v2 21/21）。
  - V2-12 严格 soak：完成（自然流程分类统计、fixture 分类、3 种故障注入、恢复模式短跑）；30 分钟长跑未在本次重测。
  - V2-13 真实渲染与报告：完成（强制真实渲染 flags、218 checks、截图非空白、报告校验与 selftest 3/3）。
  - V2-14 R8：完成复现与独立非零报告（A/B/C/E 产品缺陷，D 通过；不修产品缺陷）。
  - V2-15 性能验收与回退：完成实测对照、旧命令保留/实测、回退步骤（见基准报告）；旧 30 分钟 soak 历史不重写。
  - V2-16 文档：完成（README、架构说明、基线指针、迁移 backlog、基准与最终报告）。

## 2. 覆盖

- 基线原始 ID：**464**；映射：**464**；缺失：**0**；重复：**0**；基线文件：121（node 36 项 / browser 428 项）。
- 等价迁移：**11 项**（3 文件，全部 `migrated` → L2+L5；原浏览器测试保留 L5，L4 排除）：B0242–B0243、B0291–B0294、B0358–B0362。
- 新增回归：**19 项**（`equivalence-map.additions` 8 条名称 + 11 条迁移映射；6 个 `test/v2` 文件：engine-seed-sweep 3、engine-ai-equipment 4、engine-ai-targeting 5、engine-save-inventory 2、browser-query 4、browser-engine-parity 1）。
- 最终分层：
  - L1：9 文件 / 36 项（纯 Node）。
  - L2：4 文件 / 14 项（纯 Node，无浏览器）。
  - L3：按改动选择；`src/input.ts` 样本 8 文件 / 32 项（含 1 个 V2 浏览器文件，真实渲染）。
  - L4：124 文件 / **472 项**（453 原测试 + 19 新增；`PIXI_TEST_LEGACY=0`）；未运行真实渲染专属/独立场景：3 个迁移原文件（11 项，仅 L5）、R8、soak。
  - L5：127 文件 / **483 项**（464 基线 + 19 新增；`PIXI_TEST_LEGACY=1` + 实际 flags 校验）。
  - 真实渲染专属：L5 全部浏览器用例 + `test:v2:render`（菜单/世界/战斗）+ R8 浏览器复现。
  - 已知失败：R8-A/B/C/E 产品缺陷（非本轮回归）；L4 最终 472/472 通过（0 失败/0 跳过）；L5 483/483 通过（0 失败/0 跳过）。
- 清单与证据路径：`test-infra/v2/baseline-manifest.json`、`test-infra/v2/equivalence-map.json`、`test-infra/V2-MIGRATION-BACKLOG.md`、`~/.capy/work/v2-daily.log`/`v2-daily-result.json`、`~/.capy/work/v2-full.log`/`v2-full-result.json`、`~/.capy/work/r8-latest.json`/`r8.log`、`~/.capy/work/v2-verify-full.log`、`test-results/v2/render/render-results.json`（gitignore）。

## 3. 性能

| 场景 | 旧耗时 | 新耗时 | 用例与模式是否一致 | 加速倍数或范围变化 | 失败及重试 |
|---|---:|---:|---|---|---|
| 状态读取及最慢十项 | 未插桩（未采集） | L3 `src/input.ts`：8 文件 / 32 项，203.0s；641 次状态读取、1194 次 evaluate、113 次固定等待/11.4s；最慢文件 stage81 199.8s、最慢单测 101.7s | 否（旧无选测/指标）；L3 legacy=1 真实渲染代表集 | 同 7 原文件基线用例累计 426s（非墙钟）；L3 墙钟 203s | 0 失败；首次误触 `--explain` 后取消重跑 |
| 普通局部修改 | 无自动选测 | L3 `--files=src/input.ts` 203.0s；doc-only 0s；选测 dry-run <1s | 部分一致（仅代表集，不等同完整验收） | 比旧全量真实渲染 1229.8s 明显减少，但未达 10–40s（瓶颈见 §5） | 0 失败 |
| 日常全量逻辑 | 旧 `PIXI_TEST_LEGACY=0 npm run test:full:fast`：806.2s（464 项，121 文件，cachePng=true） | L4：790.1s（124 文件 / 472 项，6 workers） | 覆盖不同（L4 排除 11 迁移项、新增 19 项；旧 464 含全部原文件） | 分别展示，不冒充同覆盖加速 | 首次 1 项 `newPage` initScript 回归失败→修复→最终 L4 472/472 通过 |
| 同覆盖快速回归 | 旧 quick legacy=0：806.2s（464 项，121 文件，cachePng=true） | L4：790.1s（472 项，453 原 + 19 新） | 不完全一致（覆盖差 11 迁移 + 19 新增） | 不声明直接百分比；见 §2 基准报告说明 | 旧 quick 0 失败；L4 0 失败 |
| 同覆盖完整真实渲染 | 基线 full4 legacy=1：1229.8s（464 项，原始日志） | L5：1945.1s（127 文件 / 483 项，0 失败/0 跳过，574 次真实渲染 flags 校验，`--no-cache-png`） | 同模式/环境/6 workers；+19 项新增，源码仅最小边界拆分 | 1945.1s vs 基线 1229.8s（慢 715.3s / +58.2%）；L5 为真实渲染 + `--no-cache-png`、覆盖 +19 项，缓存策略与基线 full4（cachePng=true）不同，不声明加速 | 0 失败；最终 L5 483/483 通过 |
| 严格游玩与资源压力 | 旧 30 分钟 soak 未重测（历史数字不重写） | strict --cycles=4 10.2–10.7s ok=true；recovery --seconds=8 8.5–9.2s EXIT=0；3 种故障注入各 exit=1 检出 | 否（短跑/故障注入，不等同 30 分钟长跑） | 不估填 | 0 意外失败；故障按预期非零 |

- L1 三次中位数 2923 ms（2852–2991），36/36；L2 三次中位数 17084 ms（16614–17545），14/14；失败/重试 0。
- V2-04 候选文件单跑/并行各 3 次：单跑 `combat-debug-panel.test.mjs` 3 次 10068/9652/9951 ms（中位 9951，0 失败）；并行 3 文件（debug+inventory+browser-query，3 workers）3 次墙钟 14508/13858/14406 ms（中位 14406，10/10 通过，0 失败），候选文件并行内耗时 12331/11672/12050 ms（比单跑约慢 2s，无失败）。
- 插桩开销：同一 `browser-query.test.mjs` 单跑 metrics 关闭 9312 ms、开启 9600 ms（+288 ms / +3.1%，单样本）；大对象字节按每 10 次采样一次，不逐次序列化完整世界。
- 完整指标与最慢十项见 `V2-BENCHMARK-REPORT.md` §3。

## 4. 可信度

- **等价对照**：十种子 + 死亡场景 Node 与浏览器 full4 逐字段 0 diff；AI 装备/目标与浏览器原测试等价；`browser-engine-parity` 保留浏览器生产路径；save/inventory 读写隔离通过。
- **故障注入**：verify-v2 21/21（manifest missing/duplicate/swap、缓存损坏/空/缺失、动态 runner crash/duplicate/hang/event-mismatch、失败/skip/todo/零测试/预期数不符、构建锁释放、旧 fixture selftest、render selftest）；soak-strict 三种故障 `purchase-failed-injected`/`button-no-response`/`world-blocked` 均 exit=1 检出。
- **跨场景隔离**：`freshRealm` A-B-A/B-A/并行、缓存 A→B→A/损坏重建、页面/context 独立；RNG 游标与事务 sequence 重置通过。
- **缓存失效**：构建内容指纹 + XML 内容指纹；冷热结果一致、改一项输入失效、损坏/空/缺失 artifact 重建、原子写无残留。
- **并发稳定性**：L1/L2 各 3 次 0 失败；L4 首次暴露 `newPage` 函数型 `initScript` 回归（两页 UID 326 vs 436），修复后单测 + 全量 L4 通过；L5 见最终运行；候选慢文件单跑/并行 3 次见上。
- **真实界面**：render-v2 218 checks/0 failures（15.5s），三屏截图非空白、布局/命中校验、实际 flags 校验；render-selftest 3/3；browser-query 4/4 覆盖 100 次只读零副作用、按钮跨帧、遭遇切换、死亡当帧。
- **R8 单列（既有产品缺陷，非本轮回归）**：
  - R8-A 真实旧档 FAIL：`woundAudit` 为 `[]` 而非 `{seq,log}`；缺 `battleLastQueue`/`hostileBattleQueueAudit` 默认值；真实 V1 load 回滚 `"undefined" is not valid JSON`（0/1/2 AI）。
  - R8-B 低温事件 FAIL：seed 2026/9500/10500/11500 在第 13/9/10/4 回合触发 123→1072「低温车」，无合法响应/恢复，无法继续且存档阻断。
  - R8-C 模板 2 战斗 FAIL：seed 2026 邻格模板 2 真实点击后 90.32/90.34/90.70/90.50 全部回滚（AI 选招 90.61 阶段二十四未结算），战斗仍开且无合法响应。
  - R8-D 胜利随机流 PASS：旧回拨记录 17 回合 victory；保留补货消耗新路径 12 回合 victory（initialRestockDraws=790、openingCalls=11606、rngCalls=12063）；注明邻格调试生成/固定时钟/自然生成差异，不将 12/17 当作通用条件。
  - R8-E 正式读档 FAIL：正式世界界面无保存按钮；主菜单读取提示“未实现：读取存档（原版 DataHandler.LoadGame 尚未移植）”；界面证据逻辑保留。
  - 摘要：**“基线回归通过，产品验收未通过”**，`test:v2:r8` 保留非零退出。

## 5. 日常使用

```sh
cd tools/pixi-port
# 快速分层
npm run test:v2:unit
npm run test:v2:engine
npm run test:v2:affected -- --files=src/input.ts --explain
npm run test:v2:affected -- --files=src/input.ts
# 阶段全量（逻辑/快速浏览器）
npm run test:v2:daily
# 正式验收（全部真实渲染）
npm run test:v2:full
# 渲染报告与自检
npm run test:v2:render
npm run test:v2:render:selftest
# R8 缺陷复现（未修复时非零）
npm run test:v2:r8
# 严格/恢复 soak 短跑示例
npm run soak:strict -- --cycles=4
npm run soak:recovery -- --seconds=8 --runs=1
# 自检
npm run test:v2:verify
# 旧架构回退/保留命令
npm test
npm run test:full:fast
npm run test:fast
npm run test:infra
```

所有长命令必须后台运行并重定向日志，每 10 秒用 `<60s` 命令检查 `EXIT=`，禁止 `wait`。

**尚需优化的前三个瓶颈（实测依据）**：
1. 全量 `getState` 快照与序列化：L3 641 次状态读取、抽样前约 190 MB/平均 ~298 KB 每次，evaluate 1194 次累计 222s；旧测试仍大量用 `state()`，需逐文件迁移到 `stateFields`/`compareStateFields`/`query`。
2. 真实 UI 页面启动与等待：L3 34 context/page、35 goto、waitPhase 累计 614s；stage81 单文件 199.8s、单测 101.7s，动态分片无法切分单文件长任务。
3. 固定等待：L3 仍 113 次/11.4s，部分动画/长按/时间边界保留；需替换可证明的固定等待并重复 3 次验证失败率。

**未完成/边界**：R8-A/B/C/E 产品缺陷按任务要求不修；30 分钟 soak 长跑未在本次重测（仅短跑与故障注入）；旧 `legacy=1` 全量以基线 full4 原始日志作为旧架构对照（最终 L5 覆盖 483 项）；剩余 109 个浏览器文件在 `test-infra/V2-MIGRATION-BACKLOG.md` 登记，未全部迁移。
