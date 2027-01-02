# 测试架构 V2（V2-01..V2-16）

基线：`3f7edebb`（`master`，121 个测试文件 / 464 项）。V2 不删除旧命令、不改写历史验收数字；旧 `npm test`、`npm run test:fast`、`npm run test:full:fast`、`npm run test:infra` 与分类命令继续保留。所有 V2 命令同样遵守 README 的强制约定：后台运行、日志重定向、每 10 秒用 `<60s` 命令检查 `EXIT=`，禁止 `wait`。

## 1. 分层命令

| 命令 | 层级 | 浏览器/渲染 | 当前预期 |
|---|---|---|---:|
| `npm run test:v2:unit` | L1 纯 Node 单元 | 无 | 9 文件 / 36 项 |
| `npm run test:v2:engine` | L2 无渲染引擎/事务 | 无 Chromium、无 fixture | 4 文件 / 14 项 |
| `npm run test:v2:affected -- --files=...` | L3 按改动选测 | 按领域；UI/输入领域 `legacy=1` + 真实渲染校验 | 动态（例：`src/input.ts` → 8 文件 / 32 项） |
| `npm run test:v2:daily` | L4 日常全量逻辑 + 未迁移原测试 | `PIXI_TEST_LEGACY=0` 快速模式 | 472 项（453 原测试 + 19 新增） |
| `npm run test:v2:full` | L5 完整回归 + 全部新增 | `PIXI_TEST_LEGACY=1` + `PIXI_V2_REQUIRE_REAL_RENDER=1` | 483 项（464 基线 + 19 新增） |
| `npm run test:v2:verify` | 映射/缓存/选测/分片/隔离/渲染自检 | 含旧 fixture selftest + render selftest | 21/21 |
| `npm run test:v2:bench -- ...` | 同条件基准 | 按模式 | 见 `V2-BENCHMARK-REPORT.md` |
| `npm run test:v2:r8` | R8-A..E 产品缺陷复现 | 浏览器 + 真实界面 | 当前 2 基线 PASS，A/B/C/E 产品失败，非零退出 |
| `npm run test:v2:render` | 真实渲染报告 | 强制真实渲染 | 菜单/世界/战斗 218 checks |
| `npm run soak:strict` / `soak:recovery` | 严格自然流程 / 恢复 soak | 真实 UI | 长跑单列，不进入 `node --test` 门禁 |

L1/L2 不需要 Chromium；L2 不启动浏览器 fixture，metrics 中 `evaluateCalls/stateReads/fixedWaitCalls` 均为 0。L3 是选测策略，选中测试只运行一次；L4 与 L5 都是完整执行，L4 明确列出未运行的真实渲染专属场景（3 个已迁移原文件 + R8 + soak）。

## 2. 基线与等价清单（V2-01）

- `test-infra/v2/baseline-manifest.json`：从 full4 原始 worker 事件日志提取 464 项实际测试事件（文件、名称、ID、领域、环境、种子、子场景、耗时），不是正则计数。来源：`C:/Users/0/AppData/Local/Temp/pixi-port-test-W7g3zz`（legacy=1、6 workers、121 文件 / 464 项、1229.8s、0 失败）。
- `test-infra/v2/equivalence-map.json`：464 条 `mappings`（缺失/重复 0）+ 8 条 `additions`。其中 3 个原浏览器文件 / 11 项已等价迁移到 Node：
  - `test/combat-r3-default-seed-sweep.test.mjs`（B0242–B0243）→ `test/v2/engine-seed-sweep.test.mjs`（L2+L5）
  - `test/combat-ai-equipment.test.mjs`（B0291–B0294）→ `test/v2/engine-ai-equipment.test.mjs`（L2+L5）
  - `test/creature-s68-ai-targeting.test.mjs`（B0358–B0362）→ `test/v2/engine-ai-targeting.test.mjs`（L2+L5）
- 原浏览器测试不删除：已完全迁移的原文件从 L4 排除、在 L5 保留；`additions` 登记 8 个新增回归名称（`V2-ADD-PARITY`、`V2-ADD-SEEDTIMING`、`V2-ADD-SAVE1/2`、`V2-ADD-QUERY1..4`），与 11 条迁移映射合起来对应 19 项 V2 新增测试。
- `test-infra/v2/manifest.mjs` / `verify-manifest.mjs` 校验 464 项完整性、重复/缺失、same-total swap、新增回归登记；自检模拟 missing/duplicate/swap 均失败。
- 剩余文件逐一登记在 `test-infra/V2-MIGRATION-BACKLOG.md`（由 `node test-infra/v2/migration-backlog.mjs` 生成，JSON 在 `test-infra/v2/migration-backlog.json`）：基线成本、保留原因、P0/P1/P2 优先级与后续步骤。

## 3. 浏览器读取与等待（V2-03 / V2-04）

- `test/helpers.mjs` 增加 `stateFields(page, paths)`、`query(page, selector)`、`queryWithSync`、`compareStateFields(page, expected)`、`waitForStateFields(page, expected, timeout)`。字段筛选在 `page.evaluate` 内完成，只传回断言需要的字段；失败返回实际值、期望值与差异路径，不用单个布尔值掩盖定位信息。
- 只读查询与同步分离：`query` 不结算、不消耗 RNG、不推进计时；`queryWithSync`/显式 `debugSyncUi` 才执行 UI 同步。死亡当帧、遭遇切换、按钮跨帧三种场景在 `test/v2/browser-query.test.mjs` 覆盖（4/4，约 10s）：连续 100 次只读查询零副作用，逐字段比对旧全量状态；按钮真实点击跨帧 + state 等待；死亡同任务内 query 不打开 GameOver。
- 固定等待改造为事务序号/目标 UID/按钮可用/面板状态/回合或场景切换；保留动画、长按、时间流逝和张力计时器的必要等待。`metrics.mjs` 记录 `stateReads/stateBytes/evaluateCalls/evaluateBytes/fixedWaitCalls/waitPhase*`；真实鼠标/键盘/触摸/拖放仍由 Playwright 驱动。
- `newPage` 在 `PIXI_V2_REQUIRE_REAL_RENDER=1` 时校验页面实际 `__PIXI_TEST_ACTIVE_FLAGS__`，未开启真实渲染直接失败。

## 4. 无渲染引擎入口与十种子（V2-05 / V2-06）

- `test-infra/v2/engine-harness.mjs`：复用生产 `GameData`、`EncounterEngine`、`WorldSession`、库存、战斗、存档与生产随机源；只为 localStorage、资源尺寸、时钟提供最小环境接口。新增 `loadFreshGameState`/`freshRealm`（每个种子独立模块实例，事务 sequence 重置到 1）、`battleRuntime` 模块。禁止在测试工具重写公式/AI/预制胜负。
- `test/v2/engine-seed-sweep.test.mjs`（3/3，约 14.2s）：1、2、3、4、5、6、7、8、42、2026 十个种子 + 独立死亡场景（seed 8 pageIndex 11），每个种子恰好一次；`seed-sweep-engine.mjs` 与从浏览器 full4 提取的 `seed-sweep-baseline.json` 逐字段深比较 0 diff（end/completed/rounds/attempts/sequence/rngDraws/rngCommitted/aiMove/actions/conditions/damage/death 全部一致）。基线原浏览器 B0242+B0243 合计约 445.9s；`test/v2/browser-engine-parity.test.mjs` 保留真实浏览器路径并对照生产 Node 引擎。
- `test/v2/engine-ai-equipment.test.mjs` 4/4（约 1.65s）、`engine-ai-targeting.test.mjs` 5/5（约 1.48s）、`engine-save-inventory.test.mjs` 2/2（约 1.18s，普通 endTurn、库存改动保存/读取、新存储/新引擎隔离）。

## 5. 缓存与隔离（V2-07）

- `test-infra/v2/build-cache.mjs`：内容指纹覆盖 `src/*.ts`、`generated/*.json`、`data/*.xml`、`scripts/gen.mjs`、构建脚本、Node/esbuild 版本与构建选项；原子写 `cache-manifest.json`；校验 artifact sha256、空文件、缺失文件。
- `test-infra/build-unit.mjs`：临时目录构建后逐文件 rename，最后原子写 manifest；`test-fast/unit/ensure-build.mjs` 使用指纹 + artifact 校验 + 构建锁（失败/崩溃释放锁，无残留锁目录）。
- `test-fast/unit/xml-rows.mjs`：XML 内容指纹缓存 `readXmlTables`/`xmlInputsFingerprint`/`clearXmlCache`，XML 变化自动失效；缓存不保存“上次通过”。
- `cache-selftest.mjs` 覆盖冷/热、A→B→A、B→A、单独 A、乱序、并行、指纹失效、损坏/空/缺失 artifact 重建、原子写无残留、真实缓存命中；`freshRealm` 隔离 A-B-A/B-A/并行在 `verify-v2.mjs` 验证。

## 6. 按改动选测（V2-09）

`test-infra/v2/select-affected.mjs` 支持 `--base=<git-ref>`、`--files=a,b`、`--explain`、`--dry-run`、`--json`；解析 git diff/merge-base、staged/unstaged/untracked、rename/delete/新增。输出“改动文件 → 原因 → 场景 ID → 模式”。领域代表集：inventory/loot 12 文件、creature/combat 12 文件、save-migration 9 文件、world-screen/input 8 文件（`requireRealRender=true`）；world-session/game-state 回退 L4；helpers/test-infra/package 等回退 L4+L5；纯文档/空差异 `docOnly` 不跑游戏测试；缺失 base、未知 XML、未知文件回退 L4 并告警；L3/L4 将已完全迁移原文件替换为 Node 目标。`select-selftest.mjs` 覆盖表格案例、改名/删除/新增/空差异/未知 XML/缺失历史。

## 7. 动态分片与结果收集（V2-10 / V2-11）

- `dynamic-run.mjs`/`dynamic-worker.mjs`：按文件调度、worker 复用浏览器 fixture、纯 Node 不启动 fixture；事件数核对、退出码、worker busy/idle、超时与取消；成功运行清理临时目录。
- 失败即非零并保留原因：崩溃 worker、超时、重复结果、事件数不符、零测试文件、跳过（skip）、todo、失败断言、预期测试缺失/重复/未登记。故障注入环境变量：`PIXI_V2_SELFTEST_CRASH_WORKER`、`PIXI_V2_SELFTEST_DUPLICATE_RESULT`、`PIXI_V2_SELFTEST_HANG_WORKER`、`PIXI_V2_SELFTEST_EVENT_MISMATCH`。
- `verify-v2.mjs` 当前 21/21：manifest 模拟、缓存、选测、A-B-A/B-A/并行隔离、动态分片所有故障注入、L1 36 项、doc-only、构建锁释放、旧 fixture selftest、render selftest。

## 8. 严格 soak 与真实渲染（V2-12 / V2-13）

- `test-infra/v2/soak-strict.mjs`：自然流程 move/endTurn/遭遇/战斗真实 UI，分类统计 attempts/success/expectedRejections/noScenario/recoveries/failures/netTurns/netMoves，fixture 分类 medical/craft/trade/combat/saveLoad；支持 `--fault=purchase-fail|button-no-response|world-block` 故障注入。`src/main.ts` 增加仅测试用 `debugForceWorldBlockedForTest`；已重建 `dist/game.js`。
- 短跑证据：`soak-strict --cycles=4` 约 10.2–10.7s，`ok=true`，fixtures 全 true；三种故障分别 exit=1 且检出 `purchase-failed-injected`、`button-no-response`、`world-blocked`。`soak.mjs --mode=strict` 分发到严格模式；恢复模式 `--seconds=8 --runs=1` 约 8.5–9.2s EXIT=0；30 分钟长跑未在本次短验证中重跑。
- `render-v2.mjs`/`render-lib.mjs`/`report-v2.mjs`/`render-selftest.mjs`：强制 `PIXI_TEST_LEGACY=1` + `PIXI_V2_REQUIRE_REAL_RENDER=1`，捕获菜单/世界/战斗截图，非空白校验，校验关键元素位置/尺寸/可见性/输入命中、页面错误、报告时间/HEAD/源码指纹/截图存在/实际 test ID；战斗自定义确认按钮排除像素参考但检查可见与命中并写容差说明。正常运行 218 checks / 0 failures（约 15.5s），报告在 `test-results/v2/render/render-results.json`；自检 3/3（约 35s）。

## 9. R8 产品缺陷复现（V2-14）

- `test-infra/v2/r8.mjs`：独立必报，失败保留非零退出与逐项原因。真实 V1 存档由旧提交 `60e3be01` 在独立临时目录（`~/.capy/work/r8-old-60e3be0`，git archive + 原始 data/img/assets + 旧 gen/build）生成，fixtures 位于 `test-infra/v2/r8/v1-{0ai,1ai,2ai}.json` + `metadata.json`，生成脚本 `r8-generate-v1.mjs`（只保留数据 fixture，不含旧业务逻辑）。
- 当前结果（约 32.4s，exit=1）：摘要 **“基线回归通过，产品验收未通过”**。
  - 基线 2 项 PASS（fixtures 来源/sha256/缺新字段；当前 v2 Node save/load 正常）。
  - R8-A FAIL：迁移后 `woundAudit` 为 `[]` 而非 `{seq,log}`；缺 `battleLastQueue`/`hostileBattleQueueAudit` 默认值；真实 V1 load 回滚 `"undefined" is not valid JSON`（0/1/2 AI 三份均复现）。
  - R8-B FAIL：保留补货随机消耗，seed 2026/9500/10500/11500 分别在第 13/9/10/4 回合触发 trigger 123→encounter 1072「低温车」，无合法响应/恢复，无法继续且存档被安全阻断。
  - R8-C FAIL：seed 2026 邻格模板 2 真实地图点击后，90.32/90.34/90.70/90.50 全部回滚（AI 选招 90.61 阶段二十四未结算），战斗保持打开且无合法响应。
  - R8-D PASS：旧回拨记录 17 回合 victory；保留初始补货消耗的新独立路径 12 回合 victory（initialRestockDraws=790、openingCalls=11606、rngCalls=12063）。记录已注明邻格调试生成/固定时钟/自然生成差异，不把 12/17 写成通用胜利条件。
  - R8-E FAIL：正式世界界面无保存入口按钮；主菜单读取提示“未实现：读取存档（原版 DataHandler.LoadGame 尚未移植）”；保留界面证据逻辑 `test-results/v2/r8-e-menu.png`。
- 这些是既有产品缺陷，不是本轮引入的回归；修复后应把对应复现纳入 L4/L5 并保留原始断言。

## 10. 指标、基准与回退（V2-02 / V2-15）

- 运行 `run-v2.mjs --metrics-out=... --result-out=... --events-out=...` 后，用 `node test-infra/v2/metrics-report.mjs --metrics-dir=... --result=... --events=... --out=...` 生成按文件/场景统计（上下文、页面、goto、evaluate、状态读取/字节、等待、固定等待、worker busy/idle、最慢十项）。未采集项在报告中明确标注。
- `bench-v2.mjs` 支持 `--modes=unit,engine,daily,full,affected,old0,old1,old-slow,new-slow --repeat=N --workers=N --timeout-ms=...`，逐次保留日志/退出码/失败，输出 JSON 与表格。
- 旧命令保留；回退步骤：`git revert <V2 提交>` 或直接运行旧命令，然后运行 `npm run test:infra` 与旧全量（按需设置 `PIXI_TEST_LEGACY=0/1`）。V2 对生产代码仅做最小边界拆分与只读查询，不改战斗平衡/事件/商店/随机顺序/存档规则/玩家流程。
- 实测结果、同条件对照与瓶颈见仓库根 `V2-BENCHMARK-REPORT.md`，交付摘要见 `V2-FINAL-REPORT.md`。
