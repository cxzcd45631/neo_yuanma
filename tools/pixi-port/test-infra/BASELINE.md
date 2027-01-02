> 阶段 83–86 更新：当前完整测试清单为 **121 个测试文件 / 464 项**（`test-infra/run-shards.mjs` 预期 464）；`categories.json`/`weights.json` 已同步阶段 83–84 新增测试（阶段 83 新增 `stage83-input-window.test.mjs`，5 项；阶段 84 新增 `stage84-save-migration.test.mjs`，4 项与纯 Node `unit-save-migration.test.mjs`，3 项）。阶段 85 新增独立 soak 工具 `test-infra/soak.mjs`（30 分钟 × 3 独立运行，不进入 `node --test` 门禁）；阶段 86 新增 `test-infra/parity-report.mjs`（生成 `PARITY-FINAL-REPORT.md`）与 `test-infra/render-check.mjs`（真实渲染/截图对照）。下方原始基线数据保留为 2026-12-30 重构时记录。
# 测试基础设施重构基线（2026-12-30）

> 阶段 31–50、第七轮与阶段 51–82 更新：当前完整测试清单为 **118 个测试文件 / 452 项**（`test-infra/run-shards.mjs` 预期 452）；`categories.json`/`weights.json` 已同步阶段 51–82 新增测试（阶段 74 新增 `stage74-inventory-stacking-containers.test.mjs`，2 项；阶段 75 新增 `combat-s75-weapon-modes-ammo.test.mjs`，2 项；阶段 76 新增 `stage76-crafting-recipes-tools.test.mjs`，4 项；阶段 77 新增 `stage77-shop-pricing-restock.test.mjs`，4 项；阶段 78 新增 `stage78-item-identification-description.test.mjs`，4 项；阶段 79 新增 `stage79-world-ui-parity.test.mjs`，4 项；阶段 80 新增 `stage80-battle-ui-parity.test.mjs`，4 项；阶段 81 新增 `stage81-panels-ui-parity.test.mjs`，5 项；阶段 82 新增 `stage82-resources-audio.test.mjs`，7 项）。下方原始基线数据保留为 2026-12-30 重构时记录。

- 仓库：`tools/pixi-port`
- 分支/HEAD：`master` / `122dfab`
- 运行环境：Windows x86_64，Node v26.3.0，12 CPU 逻辑核，约 17 GB 内存
- 完整测试命令：`npm test`（即 `node --test --test-concurrency=4 test/*.test.mjs`，未设置 `PIXI_CACHE_PNG`）
- 发现测试文件：31 个；测试总数：147

## 阶段一：原完整回归基准

连续执行 `npm test` 三次（每次均完整通过，无 skipped）：

| 运行 | 退出码 | 墙钟耗时 | tests | pass | fail | Node 自报 duration_ms |
|---|---:|---:|---:|---:|---:|---:|
| 1 | 0 | 417,338 ms | 147 | 147 | 0 | 416,470.3 |
| 2 | 0 | 401,383 ms | 147 | 147 | 0 | 400,608.0 |
| 3 | 0 | 394,597 ms | 147 | 147 | 0 | 393,829.1 |

- 最快：**394.6 s**
- 最慢：**417.3 s**
- 中位数：**401.4 s**
- 测试总数：**147**；失败：**0**；跳过：**0**
- 原始日志保存在本次工作目录的 `~/.capy/work/test-refactor/baseline-{1,2,3}.log`（不提交）。

### 每个测试文件的中位耗时（按测试用例时间累加，毫秒）

| 文件 | 中位耗时 |
|---|---:|
| creature-ai.test.mjs | 262,483 |
| stage8.test.mjs | 105,923 |
| stage9.test.mjs | 97,160 |
| stage7.test.mjs | 84,470 |
| stage4.test.mjs | 72,366 |
| battle-stage.test.mjs | 70,258 |
| stage6.test.mjs | 65,742 |
| stage2.test.mjs | 61,636 |
| stage5.test.mjs | 59,269 |
| stage1.test.mjs | 56,768 |
| combat-movement.test.mjs | 55,997 |
| stage3.test.mjs | 53,063 |
| combat-battle-exit.test.mjs | 52,453 |
| combat-preflight.test.mjs | 48,377 |
| combat-death-audit.test.mjs | 48,218 |
| combat-ai-attack.test.mjs | 34,485 |
| combat-condition-effects.test.mjs | 34,101 |
| inventory-invariants.test.mjs | 31,375 |
| combat-player-attack.test.mjs | 30,908 |
| combat-stress.test.mjs | 29,187 |
| combat-end-dm-turn.test.mjs | 29,067 |
| combat-debug-panel.test.mjs | 28,762 |
| combat-hit-transaction.test.mjs | 27,500 |
| combat-actor.test.mjs | 22,250 |
| combat-order-audit.test.mjs | 20,279 |
| combat-ai-wound.test.mjs | 13,045 |
| combat-move-availability.test.mjs | 11,214 |
| combat-equipment.test.mjs | 11,067 |
| combat-snapshot.test.mjs | 10,103 |
| combat-player-validation.test.mjs | 9,428 |
| http-security.test.mjs | 357 |

注：以上为 Node 报告的测试用例时间累加，不是文件进程墙钟时间；`creature-ai.test.mjs` 是最长单文件，决定分片关键路径。

### 重复启动与重复开场统计（静态扫描）

- 30 个浏览器测试文件各自在 `before` 中调用一次 `launch()`：原完整回归每轮启动 **30 个 HTTP server + 30 个 Chromium browser**；`http-security.test.mjs` 为纯 Node 测试。
- 测试文件中 `newPage(` 调用点共 **150** 处（stage1–9 共 60 处；战斗/AI/库存等 90 处），每次创建独立 `BrowserContext`；`pageerror` 监听在 `newPage` 中保留。
- `openWorld(` 调用点共 **69** 处（另有 28 个函数定义）：每个浏览器测试文件都重复执行主菜单→新游戏→开场遭遇链→世界地图初始化；许多测试文件内部多个子测试再次执行 `openWorld`。
- 资源加载实测（首次进入主菜单→世界地图，单页面）：
  - 浏览器/服务器启动到主菜单可交互：约 **4.7 s**
  - 主菜单→新游戏→开场链→世界地图：约 **0.58 s**
  - 首次世界初始化网络请求：**2,330 个 PNG**、24 个 XML、1 个 JS、2 个 PHP、5 个其他请求；平均单请求约 12 ms，最大约 140 ms。
  - 现有可选 `PIXI_CACHE_PNG=1`（服务端内存缓存 + 单次 `/__test_png` 打包传输、页面逐张解码）在之前阶段完整回归中观察到约 **217–220 s**（4 并发），但不改变测试断言/请求语义；`stage1` 的逐请求错误注入测试由 helper 排除打包 fetch 覆盖。

### 并发数对耗时的影响

在同一批 5 个战斗测试文件（12 项测试，开启现有 `PIXI_CACHE_PNG=1` 以缩短实验时间）上实测：

| `--test-concurrency` | 墙钟耗时 |
|---:|---:|
| 1 | 80.0 s |
| 2 | 43.9 s |
| 4 | 31.0 s |
| 8 | 30.0 s |

在该工作负载上 4 并发已接近收益平台；继续增加并发对单文件关键路径（尤其 `creature-ai.test.mjs`）没有明显收益。分片需要按历史耗时均衡，而不是单纯增加 worker 数。

## 当前基线结论

- 原完整回归 147/147 通过，但每轮约 6.7 分钟，主要成本来自：30 次 browser/server 启动、150 次 context 创建、69 处重复 `openWorld` 开场流程、未开启 PNG 传输缓存、以及 `creature-ai.test.mjs` 单文件长尾。
- `test-fast/run.mjs` 仅有 5 项烟囱检查（其 README 中的“114-test”已过时），不能作为完整回归替代。
- 后续重构只改测试基础设施/helper/脚本/文档，不修改 `src` 生产代码或原测试断言；基线运行期间未修改任何测试行为。

## 阶段二至阶段七：重构实现摘要

- 分片运行器：`test-infra/run-shards.mjs` 自动发现全部 `test/*.test.mjs`，按 `test-infra/weights.json` 的 LPT 均衡分配到 worker；校验每个文件恰好执行一次，输出文件列表、worker 耗时、文件耗时、测试/通过/失败/跳过/总耗时，任何失败或数量不一致返回非零；默认完整期望 **207** 项（`--expected-tests=N` 可覆盖）。
- 共享 fixture：`test-infra/worker-fixture.mjs` 为每个 worker 启动 1 个独立端口 HTTP server 和 1 个 `chromium.launchServer`；`test/helpers.mjs` 在共享模式下通过 CDP 连接，测试文件仍在独立 `node --test` 子进程运行；`env.close()` 只断开连接，不杀共享浏览器。
- 页面隔离：每个测试仍调用 `newPage` 创建独立 `BrowserContext`/page，保留 `pageerror` 收集和 PNG 缓存注入；未复用 page（无可靠游戏 reset API）。`newPage` 增加按测试文件名+页面序号生成的确定性 PRNG 种子，修复 stage9 既有随机地面布局偶发失败；不改生产代码或任何断言。
- 分类：`test-infra/categories.json` 覆盖全部 45 个测试文件；`test:unit` 只运行纯 Node 文件（不启动 browser），其余分类按浏览器测试分组；`npm run test:infra` 运行 fixture 自检。
- 纯 Node 测试：`test-fast/unit/` 提供 XML 行夹具、esbuild 构建脚本与产物加载器；`test-infra/build-unit.mjs` 直接打包真实 `src/battle-runtime.ts`、`src/combat-check.ts`、`src/combat-transaction.ts`、`src/creature-equipment.ts`、`src/game-data.ts` 到 `test-fast/unit/.build/`，5 个 `test/unit-*.test.mjs` 共 24 项测试直接导入构建产物（不复制生产逻辑），已纳入 `npm test`、`test:full:fast` 与 `test:unit`。原有 31 文件 / 147 项测试完整保留，阶段十九新增 1 个浏览器测试文件 / 4 项（`test/combat-ai-equipment.test.mjs`），阶段二十新增 1 个浏览器测试文件 / 4 项（`test/combat-ai-selection.test.mjs`），阶段二十一新增 1 个浏览器测试文件 / 6 项（`test/combat-exchange-order.test.mjs`），阶段二十二新增 1 个浏览器测试文件 / 3 项（`test/combat-special-conditions.test.mjs`），阶段二十三新增 1 个浏览器测试文件 / 3 项（`test/combat-response.test.mjs`），阶段二十四新增 1 个浏览器测试文件 / 3 项（`test/combat-round-loop.test.mjs`），阶段二十五新增 1 个浏览器测试文件 / 3 项（`test/combat-death-audit-detail.test.mjs`），阶段二十六新增 1 个浏览器测试文件 / 5 项（`test/combat-ai-death.test.mjs`），阶段二十七新增 1 个浏览器测试文件 / 5 项（`test/combat-player-death.test.mjs`），阶段二十八新增 1 个浏览器测试文件 / 6 项（`test/combat-multi-ai.test.mjs`），阶段二十九新增 1 个浏览器测试文件 / 4 项（`test/combat-ui.test.mjs`），阶段三十新增 1 个浏览器测试文件 / 4 项（`test/combat-save.test.mjs`），因此当前完整总数为 **48 文件 / 221 项**。

## 阶段八：优化后性能基准

### `npm test`（传统完整门禁，未设置 `PIXI_CACHE_PNG`）

连续 3 次，全部通过，无 skipped：

| 运行 | 退出码 | 墙钟耗时 | tests | pass | fail | skipped | Node duration_ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 0 | 410 s | 171 | 171 | 0 | 0 | 409,196.8 |
| 2 | 0 | 401 s | 171 | 171 | 0 | 0 | 400,214.6 |
| 3 | 0 | 401 s | 171 | 171 | 0 | 0 | 400,099.6 |

- 最快 401 s、最慢 410 s、中位数 **401 s**；测试总数 **171**、失败 **0**、跳过 **0**。
- 与基线（147 项，中位数 401.4 s）基本一致（差约 0.1%，属噪声）；新增 24 项纯 Node 测试仅增加约 1 s，传统命令与浏览器测试语义未变。

### `npm run test:full:fast`（4 workers，PNG 缓存，等价 36 文件 / 171 项）

连续 3 次，全部通过，无 skipped：

| 运行 | 退出码 | 墙钟耗时 | 汇总 Duration | tests | pass | fail | skipped | worker 耗时（w1/w2/w3/w4） |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 0 | 212 s | 211.3 s | 171 | 171 | 0 | 0 | 196.2 / 211.3 / 210.4 / 201.1 s |
| 2 | 0 | 207 s | 206.4 s | 171 | 171 | 0 | 0 | 192.7 / 203.9 / 206.4 / 196.9 s |
| 3 | 0 | 208 s | 207.5 s | 171 | 171 | 0 | 0 | 193.3 / 206.1 / 207.5 / 198.3 s |

- 最快 207 s、最慢 212 s、中位数 **207.5 s**（汇总 Duration 中位数）；测试总数 **171**、通过 **171**、失败 **0**、跳过 **0**。
- 相对原完整基线中位数 **401.4 s** 降低 **193.9 s（约 48.3%）**，达到至少降低 25% 的验收目标；相对原最快 394.6 s 降低约 47.4%。
- 3 次运行 worker 均正常退出，无超时、无 page error、无 skipped、无状态泄漏；未观察到 CPU/内存异常或偶发失败。
- 长尾仍为 `creature-ai.test.mjs`（约 133 s），但通过 LPT 与其他文件搭配后 4 个 worker 耗时差控制在约 15 s 内；继续增加 worker 对单文件长尾收益有限。
- 原始日志保存在 `~/.capy/work/test-refactor/post-seed-test-{1,2,3}.log` 与 `fast-seed-{1,2,3}.log`（不提交）。

### 失败与修复记录（非确定性）

- 重构后首次 `npm test` 运行在 `test/stage9.test.mjs` 的 “Camp nCampItems cap…” 失败：`100.4` 被放入地面容器而非活动营地容器（17/30 !== 26/41）。
- 用未修改的 stage9 用例单独并行复现 12 次出现 1 次，确认是原测试依赖未固定种子的 `Math.random` 生成初始地面物品布局，导致填充地面后剩余空隙在个别布局下足以容纳 `100.4`；不是跨测试状态泄漏，也不是生产代码改动引起。
- 修复仅在测试 helper：`newPage` 在任何页面脚本前安装按测试文件名+页面序号确定的 PRNG 种子（显式覆盖 `Math.random` 的测试仍可覆盖）；未改生产代码、未改原测试文件/断言、未跳过测试。修复后该用例重复并行 4/4 通过，随后 3 次 `npm test` 与 3 次 `test:full:fast` 均 171/171 通过。

## 已知限制

- 未实现 `test-infra/world-fixture.mjs` 的 page 复用：游戏没有可靠 reset API，按安全优先只复用 worker 级 browser/server，测试之间保留独立 `BrowserContext` 和完整真实开场流程。
- `npm run test:fast` 仍是 5 项烟囱检查，不能替代完整回归；完整回归使用 `npm test` 或 `npm run test:full:fast`。
- `stage1.test.mjs` 在快速门禁中继续排除打包 PNG fetch 覆盖，以保留逐请求加载/错误注入测试语义。
- 测试总数由 147 增至 171 是保留原有全部测试并新增 24 项纯 Node 测试的结果，非删减/替换；两个完整入口均为 171 项。

## 阶段九：测试专用加速（2026-12-30）

基线仍是 36 文件 / 171 项，所有断言与文件集合未变，加速开关只由 `test/helpers.mjs` 的 `newPage` 注入测试页面，正常启动不生效。

### 实测结果

| 运行方式 | workers | Duration | 结果 |
|---|---:|---:|---|
| 优化前 `test:full:fast` | 4 | 214.2s | 171/171 通过 |
| 优化后 `test:full:fast`（旧 weights） | 4 | 133.1s | 171/171 通过 |
| 优化后 `test:full:fast`（新 weights） | 6 | 105.3s | 171/171 通过 |
| 优化后 `--workers=8` | 8 | 111.3s | 171/171 通过（受 `creature-ai.test.mjs` 单文件 108.6s 限制） |

- 单页启动实测（单浏览器）：`goto → 主菜单` 从约 2.5s 降到约 1.2s；`state()` 从约 50ms 降到约 20ms；单个测试平均耗时从 4.85s 降到约 2.9s。
- `weights.json` 已按优化后 4-worker 实测文件耗时刷新；`test:full:fast` 默认 worker 数从 4 调整为 6。

### 改动内容

- `DataHandler.tick(drain)` 支持在同一调用内排空连续同步加载步骤；`main.ts` 在 `__PIXI_TEST_FAST_LOAD__` 下用 `setTimeout(0)` 泵驱动加载并跳过非菜单图片的 `fetch`/`createImageBitmap` 校验。
- `__PIXI_TEST_NO_RENDER__` 从 Pixi ticker 移除 `app.render`，保留全部逻辑与状态同步；`stage1`–`stage4` 因 `toDataURL()` 像素断言不启用。
- `stage1.test.mjs` 始终使用原始逐帧加载与渲染，保留加载进度、错误注入与缺失图片断言。
- `__neoPort.getState()` 在 world 阶段先调用 `WorldScreen.sync()`，测试 `state(page)` 不再等待两次 `requestAnimationFrame`。
- 测试启动辅助函数移除点击后固定的 45–80ms 等待和进入世界后的 120–200ms 等待；交互类测试中的固定等待按原样保留。
- 设置 `PIXI_TEST_LEGACY=1` 可关闭全部测试加速开关，用于对照验证。


## 阶段十九至三十审核修复（问题 01–05）

- 当前完整套件为 **58 文件 / 249 项**（第二轮 R2-01–R2-05 新增 4 个浏览器测试文件 / 11 项：`combat-r2-default-moves` 2、`combat-r2-contact` 6、`combat-r2-death` 2、`save-restore-r2-validation` 1）；`test-infra/run-shards.mjs` 默认期望 249 项，`categories.json` 已纳入新增战斗/存读档测试，`weights.json` 已补新文件权重。
- 第二轮 `npm run test:full:fast` 实测：**249/249 通过、0 失败、0 跳过、58 文件、约 214.9s（6 workers）**；`npm test` 249/249（294.6s）、`npm run test:fast` 5/5（6.2s）、`npm run test:infra` 全部通过、`PIXI_TEST_LEGACY=1` 真实渲染关键路径 28/28（132.4s）。


## 第四轮审核修复（R4-01–R4-06）

- 当前完整套件为 **68 文件 / 272 项**（R4 新增 5 个浏览器测试文件 / 12 项：`combat-r4-01-no-action` 3、`combat-r4-02-pounce` 4、`combat-r4-03-retreat-landing` 3、`combat-r4-04-retreat-rng` 1、`combat-r4-06-victory-loot-save` 1；`combat-r3-default-seed-sweep` 由 1 项扩展为 2 项）；`test-infra/run-shards.mjs` 默认期望 272 项，`categories.json` 与 `weights.json` 已同步。
- R4 实测：`npm run build` 成功；`npm run test:full:fast` **272/272**（68 文件、0 失败、0 跳过，281.1s）；`npm test` **272/272**（0 失败、0 跳过，约 328.4s）；`npm run test:fast` **5/5**（6.1s）；`npm run test:infra` 全部通过；`PIXI_TEST_LEGACY=1` 真实渲染 r3/r4 10 个文件 **23/23**（0 失败、0 跳过，约 169.1s）。

## 第五轮审核修复（R5-01–R5-04）

- 当前完整套件为 **68 文件 / 277 项**（R4-03 由 3 项扩展为 8 项，净增 5 项；新增 `test/victory-helpers.mjs` 为测试辅助，不是新测试文件；`test-infra/run-shards.mjs` 默认期望 277 项，`weights.json` 更新 R4-03=30000、R4-04=20000、R4-06=22000，`categories.json` 无需改动）。
- R5 实测：`npm run build` 成功；`npm run test:full:fast` **277/277**（68 文件、0 失败、0 跳过，285.0s）；`npm test` **277/277**（0 失败、0 跳过，约 330.9s）；`npm run test:fast` **5/5**（5.8s）；`npm run test:infra` 全部通过；`PIXI_TEST_LEGACY=1` 真实渲染 r3/r4/r5 10 个文件 **28/28**（0 失败、0 跳过，约 180.9s）；`git diff --check -- tools/pixi-port` 无问题。
- R5-04 正常条件胜利路径未跑通：仅武器保留双方正常条件的种子 1..126 扫描无获胜（多数合法 GameOver；`90.46` 已分派但旧校验误判条件 68 伤口，不是未支持招式；`90.42/90.108` 当时未在 AI 支持列表，R6 已修复），最接近种子 12 完成 33 回合、第 34 回合 `90.40` 后 GameOver；R4-06 继续作为武器及双方条件夹具保留，不冒充正常条件路径。

## 第六轮审核修复（R6-01–R6-06）

- 当前完整套件为 **72 文件 / 289 项**（新增 4 个浏览器测试文件 / 12 项：`combat-r6-01-wound-rng` 3、`combat-r6-02-ai-moves` 3、`combat-r6-03-retreat-clock` 3、`combat-r6-04-double-ai-contact` 3；`test-infra/run-shards.mjs` 默认期望 277→289，`categories.json` 加 4 个 combat 文件，`weights.json` 加 `combat-r6-01-wound-rng=42000`、`combat-r6-02-ai-moves=30000`、`combat-r6-03-retreat-clock=22000`、`combat-r6-04-double-ai-contact=18000`；`test-infra/search-victory-r6.mjs` 为手动搜索脚本，不是测试文件）。
- 测试等待改造：`save-restore-exploration.test.mjs` 搜刮打开/选择/确认/关闭与 `combat-r3-default-seed-sweep.test.mjs` 每次确认改为有限 2000ms 可观测条件等待并输出失败现场；保留严格回合/日期/日志/rounds 推进一次与真实死亡核验；无新增无条件长延时或重复点击。
- R6 实测：单跑 `save-restore-exploration` 3/3 次通过（每次 3 项约 12.4s）；`combat-r3-default-seed-sweep` 3/3 次通过（每次 2 项约 68.8/70.1/66.0s）；新增 R6-01/02/03/04 定向分别 3/3、3/3、3/3、3/3 通过；`npm run test:full:fast` 首次 72 文件 287/289（失败 `combat-r3-retreat-bystanders` 与 `combat-r4-03-retreat-landing`；源码补回撤退落点能力拒绝前缀，R3-03 count=1 结束回合多 AI 按 R6-04 改为回滚断言，0/2 保留），修复重建后复跑 **289/289 通过**（72 文件、0 失败、0 跳过，340.2s）；`npm test` **289/289 通过**（0 失败、0 跳过，403.6s）；`npm run test:fast` **5/5**（6.1s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1` 真实渲染 15 个 r3–r6 文件 + `save-restore-exploration` **43/43 通过**（0 失败、0 跳过，317.9s）；`npm run build` 成功；`git diff --check -- tools/pixi-port` 无问题。真实 61 秒端到端对照：两组并行实际等待 61 秒后均生成 ID 2 模板 26 生物 @(21,160)、committed 62 抽签；故障组先 rolled-back（62 抽签，仅保留原 AI）并恢复计时，重试后与直接组存档快照/原始字节完全一致，总墙钟 70.4s。
- R6-06 正常条件路径仍未达成：R4-06 为武器及双方条件夹具；仅武器正常条件菜刀 21.3 种子 2026,1..40 与扳手 21.4 种子 2026,1..20 全部合法 GameOver，无自然胜利；最接近种子/策略与可重复命令见 README 第六轮章节；未用夹具冒充，未改平衡/随机顺序。


## 第七轮续作（R7-01–R7-06）

- 当前完整套件：**84 文件 / 319 项**（新增 6 个测试文件 / 14 项：`combat-r7-death-audit-consistency` 2、`world-encounter-queue` 4、`combat-r7-rewards-camps` 3、`combat-r7-normal-victory` 1、`save-persistence-audit` 2、`long-flow-r7` 2）。
- `test-infra/run-shards.mjs` 默认期望 305→319；`categories.json` combat 增加 3 个 `combat-r7-*` 文件，world 增加 `world-encounter-queue`、`save-persistence-audit`、`long-flow-r7`；`weights.json` 增加 6 个文件权重（8000/18000/22000/18000/12000/32000）。
- `test-infra/search-victory-r7.mjs` 为手动搜索脚本，不计入套件（与 R6 手动搜索脚本相同定位）。
- R7 源码修复：死亡审计文案对齐；AI 定时条件 `idNext` 转移与死亡消息补发；世界遭遇 2215 营地/地面奖励与溢出回滚；快照持久化免疫/事件历史/随机触发器区域与 AI/触发器/队列校验；`barterTransaction` 故障回滚恢复完整世界快照与消息。
- 最终门禁与真实渲染实测（R7 最终状态）：`npm run build` 成功；`npm run test:full:fast` **319/319**（84 文件、0 失败、0 跳过，370.9s）；`npm test` **319/319**（0 失败、0 跳过，450.1s）；`npm run test:fast` **5/5**（6.4s）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题；完整 `PIXI_TEST_LEGACY=1` 真实渲染模式 `node test-infra/run-shards.mjs --workers=6 --expected-tests=319` **319/319**（84 文件、0 失败、0 跳过，593.7s）。首次完整真实渲染 318/319，仅 `long-flow-r7` flow2 在 5s 医疗界面等待超时（其余 318 项通过）；提高该测试等待上限后单文件真实渲染 2/2（40.2s）、fast 2/2（29.3s），随后完整真实渲染复跑 **319/319**。真实渲染 R7 新文件耗时：`long-flow-r7` 2 项 98.6s、`combat-r7-rewards-camps` 3 项 65.4s、`combat-r7-normal-victory` 1 项 42.1s、`save-persistence-audit` 2 项 30.9s、`world-encounter-queue` 4 项 29.6s、`combat-r7-death-audit-consistency` 2 项 13.1s。
- 证据边界：R7-04 为正常 newgame 技能/自然狗人 + 仅武器夹具菜刀 21.3 模式 8 的正常条件胜利；R7-06 flow2 的战斗与双方条件为 R4-06 夹具、医疗伤口/绷带为夹具，flow1 的 2215 通过调试世界遭遇入口；真实操作覆盖搜寻/剧情/移动/物品 UI/医疗 UI/商店 UI/存档刷新。


## 阶段 51（自然武器与起始装备来源）

- 当前完整套件：**86 文件 / 323 项**（新增 `unit-starting-equipment` 2、`combat-s51-starting-equipment` 2）。
- `test-infra/run-shards.mjs` 默认期望 319→323；`categories.json` unit 增加 `unit-starting-equipment.test.mjs`、combat 增加 `combat-s51-starting-equipment.test.mjs`；`weights.json` 权重 800/12000。
- 实现：`src/starting-equipment.ts`（DM.StartGame 起始装备生成、6 次 treasure 抽签、槽位/耐久/UID/父子关系校验、预检与故障回滚）；`src/game-state.ts` 接入并增加 `debugStartingEquipmentAudit`/`debugStartingEquipmentTransactionForTest`。
- 阶段 51 定向证据：`npm run build` 成功；定向 6 文件 18/18 通过（41.8s）；新增 2 文件 4/4 通过。
- 阶段 51 最终验证：`npm run test:full:fast` **323/323**（86 文件、0 失败、0 跳过，379.0s）；`npm run test:fast` **5/5**（6.1s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s51-starting-equipment.test.mjs` 2/2（14.4s）；`git diff --check -- tools/pixi-port` 无问题。首次全量有 3 项既有战斗测试因新增 6 次起始装备抽签改变隐式玩家 leader 导致顺序断言失败，三处夹具已显式固定 leader（保留原断言），复跑全量通过。

## 阶段 52（装备生成随机流 parity）

- 当前完整套件：**88 文件 / 331 项**（新增 `unit-loot-rng` 4、`combat-s52-loot-rng` 4）。
- `test-infra/run-shards.mjs` 默认期望 323→331；`categories.json` unit 增加 `unit-loot-rng.test.mjs`、combat 增加 `combat-s52-loot-rng.test.mjs`；`weights.json` 权重 1000/18000。
- 阶段 52 定向证据：`npm run build` 成功；定向 10 文件 35/35 通过（39.9s）；新增 2 文件 8/8 通过。
- 阶段 52 最终验证：`npm run test:full:fast` **331/331**（88 文件、0 失败、0 跳过，374.2s）；`npm run test:fast` **5/5**（6.2s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s52-loot-rng.test.mjs` 4/4（18.1s）；`git diff --check -- tools/pixi-port` 无问题。

## 阶段 53（自然武器战斗入口）

- 当前完整套件：**89 文件 / 333 项**（新增 `combat-s53-natural-weapon-entry` 2）。
- `test-infra/run-shards.mjs` 默认期望 331→333；`categories.json` combat 增加 `combat-s53-natural-weapon-entry.test.mjs`；`weights.json` 权重 10000。
- 阶段 53 定向证据：`npm run build` 成功；定向 11 文件 36/36 通过（59.8s）；新增 1 文件 2/2 通过。
- 阶段 53 最终验证：`npm run test:full:fast` **333/333**（89 文件、0 失败、0 跳过，385.1s）；`npm run test:fast` **5/5**（6.2s）；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s53-natural-weapon-entry.test.mjs` 2/2（10.8s）；`git diff --check -- tools/pixi-port` 无问题。
- 已知限制：R7 正常胜利菜刀 `21.3` 武器夹具依赖已由阶段 54 移除；自然武器取得链仍未移植。


## 阶段 54（自然条件下的胜利搜索）

- 当前完整套件：**90 文件 / 334 项**（新增 `combat-s54-natural-victory` 1；更新 `combat-r7-normal-victory` 1 为自然 build）。
- `test-infra/run-shards.mjs` 默认期望 333→334；`categories.json` combat 增加 `combat-s54-natural-victory.test.mjs`；`weights.json` 权重 30000；新增固定种子完整日志 `test-infra/natural-victory-seed-2026.json`（不计入测试；阶段 71 更新为 17 回合、致命条件 194）。
- 阶段 54 定向证据：`npm run build` 成功；`node --test test/combat-s54-natural-victory.test.mjs` 1/1（30.1s）；`node --test test/combat-r7-normal-victory.test.mjs` 1/1（17.3s）；`PIXI_TEST_LEGACY=1 node --test test/combat-s54-natural-victory.test.mjs test/combat-r7-normal-victory.test.mjs` 2/2（45.7s）。
- 阶段 54 最终验证：`npm run test:full:fast` **334/334**（90 文件、0 失败、0 跳过，419.9s）；`npm run test:fast` **5/5**（6.5s）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题。
- 自然胜利边界：种子 2026 使用真实 newgame 技能 `91.3,91.8,91.9,91.6` + 自然缺陷 `96.1`、自然起始装备 `78.4/88.0/89.0`、自然模板 1 狗人条件不变，24 回合由 `90.33` 造成致命条件 197，尸体 396 掉落 `16.1` 一次；`R4-06` 仍为武器+双方条件夹具，`long-flow-r7` flow2 与 `stage-crippled` 的 `21.3` 亦为明确夹具，不冒充自然胜利。


## 阶段 55（战斗后遭遇完整分流）

- 当前完整套件：**91 文件 / 342 项**（新增 `combat-s55-post-combat-encounters` 8）。
- `test-infra/run-shards.mjs` 默认期望 334→342；`categories.json` combat 增加 `combat-s55-post-combat-encounters.test.mjs`；`weights.json` 权重 12000。
- 阶段 55 定向证据：`npm run build` 成功；新增 `node --test test/combat-s55-post-combat-encounters.test.mjs` 8/8（23.6s）；定向回归 53/53（88.8s）与 24/24（84.8s）通过；`test/combat-r6-03-retreat-clock.test.mjs` 一处显式 rolls 夹具 400→410（断言不变，匹配 encounterCheck 事务 RNG 抽签）；`test/creature-ai.test.mjs` 两处用例 4 个 `rngCursor` 断言计入 6 次 EncounterCheck 触发器抽签（断言保持严格等值）。
- 阶段 55 最终验证：`npm run test:full:fast` **342/342**（91 文件、0 失败、0 跳过，414.1s）；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；`PIXI_TEST_LEGACY=1 node --test test/combat-s55-post-combat-encounters.test.mjs` 8/8；`git diff --check -- tools/pixi-port` 无问题。
- 边界：搜寻 45/战斗类型 2 世界触发器未接入；AI 专属 1399 仍沿用现有剧情面板（分类为 `ai-exclusive`）；睡眠 1542/伏击 13 未扩展；阶段 55 胜利/受伤/死亡/AI 死亡测试使用明确调试夹具验证入口分流，不冒充阶段 54 自然胜利。


## 阶段 56（战斗奖励和宝物归属）

- 当前完整套件：**92 文件 / 344 项**（新增 `combat-s56-reward-ownership` 2）。
- `test-infra/run-shards.mjs` 默认期望 342→344；`categories.json` combat 增加 `combat-s56-reward-ownership.test.mjs`；`weights.json` 权重 8000。
- 阶段 56 定向证据：`npm run build` 成功；`node --test test/combat-s56-reward-ownership.test.mjs` 2/2（7.7s）；修复 `adoptPlainItems` 的 `nextUid` 推进缺陷；`PIXI_TEST_LEGACY=1` 定向 2/2；`npm run test:fast`、`npm run test:infra` 通过。
- 边界：AI LootHex/DepositLoot 搜刮未实现；模板 2+ 复杂装备/护甲继续阻断。


## 阶段 57（完整伤口队列）

- 当前完整套件：**93 文件 / 346 项**（新增 `combat-s57-wound-audit` 2）。
- `test-infra/run-shards.mjs` 默认期望 344→346；`categories.json` combat 增加 `combat-s57-wound-audit.test.mjs`；`weights.json` 权重 7000。
- 阶段 57 定向证据：`npm run build` 成功；`node --test test/combat-s57-wound-audit.test.mjs` 2/2（6.8s）；`stage7`+`medical-fixation` 10/10；`PIXI_TEST_LEGACY=1` 2/2；`npm run test:fast`、`npm run test:infra` 通过。
- 边界：审计日志不持久化到存档；AI 伤口独立路径。


## 阶段 58（医疗用品使用规则）

- 当前完整套件：**94 文件 / 348 项**（新增 `combat-s58-medical-panel` 2）。
- `test-infra/run-shards.mjs` 默认期望 346→348；`categories.json` combat 增加 `combat-s58-medical-panel.test.mjs`；`weights.json` 权重 8000。
- 阶段 58 定向证据：`npm run build` 成功；`node --test test/combat-s58-medical-panel.test.mjs` 2/2（6.6s）；`stage7`+`medical-fixation` 10/10；`PIXI_TEST_LEGACY=1` 2/2；`npm run test:fast`、`npm run test:infra` 通过。
- 边界：AS3 医疗使用无时间消耗；复杂手术/战斗医疗/AI 自救未移植。


## 阶段 59（睡眠与惊醒结算）

- 当前完整套件：**95 文件 / 350 项**（新增 `combat-s59-sleep-wake` 3；更新 `creature-ai` 邻近惊醒用例）。
- `test-infra/run-shards.mjs` 默认期望 348→350；`categories.json` combat 增加 `combat-s59-sleep-wake.test.mjs`；`weights.json` 权重 8000。
- 阶段 59 定向证据：`npm run build` 成功；`node --test test/combat-s59-sleep-wake.test.mjs` 3/3（12.2s）；`creature-ai.test.mjs` 30/30；`PIXI_TEST_LEGACY=1` 3/3；`npm run test:fast`、`npm run test:infra` 通过。
- 边界：AI 睡眠/清醒 EndTurn 仍原子阻断；同格战斗阻断睡眠保留。


## 阶段 60（饥饿、口渴和消耗品）

- 当前完整套件：**96 文件 / 353 项**（新增 `combat-s60-food-water-consumables` 3）。
- `test-infra/run-shards.mjs` 默认期望 350→353；`categories.json` combat 增加 `combat-s60-food-water-consumables.test.mjs`；`weights.json` 权重 8000。
- 阶段 60 定向证据：`npm run build` 成功；`node --test test/combat-s60-food-water-consumables.test.mjs` 3/3（6.8s）；`stage7` 8/8；`PIXI_TEST_LEGACY=1` 3/3；`npm run test:fast`、`npm run test:infra` 通过。
- 边界：腐坏按 XML 耐久/替换表；容器内容物腐坏仅在 EndDMTurn 可见地面/营地与角色携带路径触发。


## 阶段 61（死亡与 GameOver 细节）

- 当前完整套件：**97 文件 / 359 项**（新增 `combat-s61-death-causes` 6）。
- `test-infra/run-shards.mjs` 默认期望 353→359；`categories.json` combat 增加 `combat-s61-death-causes.test.mjs`；`weights.json` 权重 9000。
- 阶段 61 定向证据：`npm run build` 成功；`node --test test/combat-s61-death-causes.test.mjs` 6/6；相关死亡/睡眠/医疗回归 26/26；`PIXI_TEST_LEGACY=1` 定向 6/6；`npm run test:fast`、`npm run test:infra` 通过。
- 边界：玩家死亡在正式 EndTurn（含睡眠/休息自动回合）与战斗死亡事务中自动提交 EndGame/GameOver；`debugWorldAddCondition` 等直接夹具仍保留显式死亡事务入口以兼容既有窄范围测试；AI 饥饿/口渴/感染指针阈值尚未接入 AI EndTurn，AI 尸体掉落沿用既有 `nCorpseID` 事务。


## 阶段 62（普通世界事件目录）

- 当前完整套件：**98 文件 / 363 项**（新增 `world-s62-story-encounters` 4）。
- `test-infra/run-shards.mjs` 默认期望 359→363；`categories.json` world 增加 `world-s62-story-encounters.test.mjs`；`weights.json` 权重 9000。
- 阶段 62 定向证据：`npm run build` 成功；`node --test test/world-s62-story-encounters.test.mjs` 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；既有世界/存档回归 `world-story-encounter`、`world-encounter-queue`、`save-persistence-audit`、`long-flow-r7` 共 10/10；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过。
- 目录：`WORLD-ENCOUNTER-CATALOG.md` 扫描 encounters 2264 条（type 0=2228、1=29、2=1、3=6）、triggers 133 条（loc112/date10/hex19/unique107/repeat25）、127 个被引用遭遇全部 type 0、forbiddenhexes 16、barterhexes 3，并记录全部触发遭遇的 XML 行号、触发器、前置条件、响应目标/概率、奖励/移除 treasure 与支持状态。
- 边界：阶段 62 新增 10 个普通剧情遭遇（65/70/840/841/869/2250/2251/2252/2262/2263），仍有一批未支持遭遇留给后续阶段；`setPendingWorldEncounterCurrent` 修复响应链替换当前队列表项，保证 70→2250、2251→2252 正确出队并保留同格后续触发器。


## 阶段 63（搜寻系统完整分支）

- 当前完整套件：**99 文件 / 367 项**（新增 `world-s63-scavenge-branches` 4）。
- `test-infra/run-shards.mjs` 默认期望 363→367；`categories.json` world 增加 `world-s63-scavenge-branches.test.mjs`；`weights.json` 权重 15000。
- 阶段 63 定向证据：`npm run build` 成功；`node --test test/world-s63-scavenge-branches.test.mjs` 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；相关既有回归 `stage6`、`stage7`、`save-restore-exploration`、`save-persistence-audit`、`combat-r7-rewards-camps`、`world-encounter-queue`、`long-flow-r7` 共 29/29；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过。
- 实现：`currentGameHour` 改为基于 0-based 月份与完整小数小时的连续小时数，跨日/跨时间段的 `UpdateScavengeItems` 小时刷新按 AS3 `Date.getTime()` 语义计算；`ScavengeSession.buildPool` 按 `Creature.GetCamp().GetItems()` 把当前营地内容物递归加入响应池（包含懒创建默认营地）；搜寻警觉按 `HandleScavengeResponse` 扫描当前格+半径 1–4 的 `m_fMoraleHidden >= 0` AI 并重定向 `m_tilHome` 到玩家格，否则调用 `CreateTension`（每个生成生物扣减奖励时钟 30s）；`scavTutorialSeen`（bScavTut）写入世界存档快照/校验并随读档恢复。
- 测试：`test/world-s63-scavenge-branches.test.mjs` 4 项：真实地图步行到平原地块，初始 5 个站点逐次真实 UI 搜寻耗尽（AP/站点/搜寻标记）、跨日按时间片刷新重新生成 5 个站点并重复搜寻、存读档恢复教程标记/站点/地面物品且新页面不再显示教程；真实营地把撬棍放入当前营地后进入搜寻 51，验证营地物品进入响应池与预览加成，并验证昼夜光照对掉落/事故/生物预览条比例；真实搜寻 61 在地面满容量时保底奖励 26.4 保留为未放置并提示/记录；AI 警觉分支验证附近 AI 回巢目标重定向（不扣生成惩罚）、负 `m_fMoraleHidden` 条件 150 被跳过并触发 `CreateTension` 生成真实生物、每个生成生物扣 30s。
- 夹具调整：`long-flow-r7` 的 debug 传送路径原先绕过 `UpdateCampItems`，搜寻池按 `GetCamp()` 懒创建默认营地 12.1 后再接收 2215 营地奖励 12.11；测试改为严格断言 `tileCampUids` 含默认营地 12.1 与奖励营地 12.11（长度 2），并继续按 12.11 校验奖励/存读档/移居。`stage6` 原“CreateTension 未模拟”提示断言更新为验证真实生成生物及无未模拟提示。
- 边界：搜寻仍不是完整事务（沿用原版无事务流程）；`CreateTension` 生成生物的装备/营地/战斗初始化仍记录为未实现并保留地图生物状态；天气对搜寻没有独立分支（搜寻只读取地块 `lightLevels`/时间片、DMC 系数和玩家 MinLightLevel）。


## 阶段 64（世界触发器优先级）

- 当前完整套件：**100 文件 / 372 项**（新增 `world-s64-trigger-priority` 4；原基线 368 项）。
- `test-infra/run-shards.mjs` 默认期望 368→372；`categories.json` world 增加 `world-s64-trigger-priority.test.mjs`；`weights.json` 权重 12000。
- 阶段 64 定向证据：`npm run build` 成功；`node --test test/world-s64-trigger-priority.test.mjs` 4/4；`PIXI_TEST_LEGACY=1` 定向 4/4；相关回归 11 文件 70/70；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过；完整 `npm run test:full:fast` **372/372 项、100 文件、0 失败**（`PASS: 372/372 tests, 100 files`）。
- 实现：触发器布尔列按 AS3 `StrToBoolean`（非 `"0"` 即 true，修复 `bUnique=2`）；日期比较使用整数小时（`Math.floor(date.hour)`）并同步开场触发器；`conditionsSatisfiedBy` 仅在 `price > 0` 时检查金钱；`EncounterCheck` `creatures=true` 跳过世界触发器；无遭遇 tension 判断跟踪最后触发遭遇（含 null 遭遇 1）。新增独立 `lastTriggerScreening` 与 `lastEncounterQueueAudit` 运行期记录并通过世界状态与调试 API 暴露，不写入存档，回滚时清空。
- 测试：`test/world-s64-trigger-priority.test.mjs` 4 项：筛选/前置条件与 `bUnique=2` 触发器 6 不支持 1737 原子回滚；同格支持 unique 触发器 3/12/17 队列 `[23,67,134]` 顺序、真实面板 134→67→23、审计分离、unique 消费后不再触发及 tension 时钟；同格 3/4/13 含不支持 26 的阻断与回滚审计；creatures-only `stepAutoTurnOnce` 跳过世界触发器。
- 夹具调整：`combat-r6-03-retreat-clock` 6.03h 触发 112 纳入抽签后严格预期 41→43、62→63；`combat-s55` 混合夹具改到 `43,118`（触发器 3 支持 + 触发器 6 不支持 1737，原触发器 13/70 已受支持）；`creature-ai` 低光 109 夹具改用日期+光照调试设置避免 14 小时回合冻死；完整套件暴露的三个阶段 61 遗留夹具按 AS3 死亡语义更新：`combat-r4-06` 在继续等待前止血并恢复基础生命（避免失血条件 176 致死），`combat-death-audit` 断言血量为 0 的 `UpdateStatus` 会加入致命条件 176 并使 `alive=false` 但审计仍不结算 GameOver，`combat-s60` 在 24h 中毒时序验证前加条件 25 并清零饥渴债务避免冻死/脱水条件 9/32。
- 边界：审计仅运行期；不支持遭遇继续原子阻断；tension 生成生物装备/营地初始化仍为未实现；跨日补货继续由 EndDMTurn 调用。


## 阶段 65（禁区和特殊地图格）

- 当前完整套件：**101 文件 / 377 项**（新增 `world-s65-map-rules` 5；原基线 372 项）。
- `test-infra/run-shards.mjs` 默认期望 372→377；`categories.json` world 增加 `world-s65-map-rules.test.mjs`；`weights.json` 权重 12000。
- 实现：`hextypes.vCondIDs` 过滤 0；AI `spawn` 只拒绝空/不可通行/模板 23，barter/forbidden 可通行格允许生成但 AI 寻路仍拒绝；`createTension` 候选按 `DM.as:261` 使用 passable + forbidden<=0；`alignCreatureToTile`/`applyPlan(nowMs)`/`alignPlayerToHex` 处理旧/新地形 `condIds` 与 JustMoved 98，AI 落点同步留气味；战斗退出 `cleanupActor` 对完整 `getHexRing`（含 null）抽签落点；读档恢复 `barterTile`。
- 阶段 65 定向证据：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/world-s65-map-rules.test.mjs` 5/5；`combat-r3-search-sight`+`combat-r4-02-pounce` 7/7（夹具移除真实移动带入的瞬时 JustMoved 98 并重算缓存视野，保留严格断言）；`npm run test:fast` 5/5（6280ms）；`npm run test:infra` 5 项自检通过。
- 阶段 65 最终验证：完整 `npm run test:full:fast` **377/377**（101 文件、0 失败）通过（首次全量暴露 3 项既有视野夹具受 JustMoved 98 影响，按正确 AS3 行为清理瞬时条件后复跑通过）。
- 边界：AI 营地条件 394 暂未接入；spawn 初始 JustMoved 对齐保持不变；AI 定时条件 `vIDNext` 未实现前 EndTurn 继续原子拒绝；不支持遭遇（1190/26）继续原子阻断。



## 阶段 66（天气、昼夜和视野）

- 当前完整套件：**102 文件 / 381 项**（新增 `world-s66-weather-visibility` 4；原基线 377 项）。
- `test-infra/run-shards.mjs` 默认期望 377→381；`categories.json` world 增加 `world-s66-weather-visibility.test.mjs`；`weights.json` 权重 12000。
- 实现：`getTimeOfDayHour` 与 `WeatherSim.temperature` 用 `Math.floor(date.hour)` 对齐 AS3 `Date.getHours()`；`alignPlayerToHex`/`updateDate`/`endDMTurn` 的天气、可见性、搜刮、营地/时间腐坏抽签统一进入事务 RNG（移除 `Math.random` 回退），失败随世界快照与 RNG 原子回滚；存档校验 `weather`/`weatherLast` 字段类型与 `timeOfDay`/`sheetIndex`/`prevTimeOfDay` 0..5 整数；`debugAdvanceDateHoursForTest` 保留小数小时。
- 阶段 66 定向证据：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/world-s66-weather-visibility.test.mjs` 4/4；定向回归 24/25 后更新 `combat-r6-03-retreat-clock` 显式抽签夹具 410→411 并复跑 3/3；`npm run test:fast` 5/5（5931ms）；`npm run test:infra` 5 项自检通过。
- 夹具调整：首次完整套件暴露 `creature-ai` 5 项既有夹具需计入新增事务天气/跨时段可见性抽签：TimeToSleep 用例 `rngCursor` 10→16、9→15、8→117（6 次天气 + 103 次可见性搜刮），EndTurn 用例 6→12（6 次天气），另外 3 项显式补足抽签序列；断言强度不变。
- 阶段 66 最终验证：完整 `npm run test:full:fast` **381/381**（102 文件、0 失败、0 跳过，454.9s）通过（首次全量暴露 `creature-ai` 5 项既有显式抽签夹具需计入新增天气/可见性抽签，更新后复跑通过）。
- 边界：天气粒子/音效与视觉特效留给阶段 82；`advanceTurnForTest` 探针仍保留显式 `Math.random`；不支持遭遇继续原子阻断并阻断存档。



## 阶段 67（地图移动成本和路线）

- 当前完整套件：**103 文件 / 386 项**（新增 `world-s67-movement-route` 5；原基线 381 项）。
- `test-infra/run-shards.mjs` 默认期望 381→386；`categories.json` world 增加 `world-s67-movement-route.test.mjs`；`weights.json` 权重 12000。
- 实现：`world-core.ts` 新增六邻格与按地形成本加权的 `findHexRoute`；`world-session.ts` 新增 `planPlayerRoute`/`autoWalkPlayer`，Shift+点击逐格执行正式 `movePlayer` 事务并在遭遇/战斗/阻断/AP 耗尽/不支持接触/非法路线中断，记录运行期 `lastRoute`；普通点击保持 AS3 单步与非邻格静默忽略。
- 阶段 67 定向证据：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/world-s67-movement-route.test.mjs` 5/5；相关回归 `stage4`、`world-s65-map-rules`、`world-s66-weather-visibility`、`save-persistence-audit`、`combat-natural-contact` + 新测试共 29/29；`npm run test:fast` 5/5（6101ms）；`npm run test:infra` 5 项自检通过。
- 阶段 67 最终验证：完整 `npm run test:full:fast` **386/386**（103 文件、0 失败、0 跳过，451.8s）通过。
- 边界：路线按地形成本选路，不绕开 AI/触发器/商店格；每步独立提交/回滚；`lastRoute` 不写入存档；原版无多步自动行走，Shift+点击为移植扩展。



## 阶段 68（AI 目标选择）

- 当前完整套件：**104 文件 / 391 项**（新增 `creature-s68-ai-targeting` 5；原基线 386 项）。
- `test-infra/run-shards.mjs` 默认期望 386→391；`categories.json` ai 增加 `creature-s68-ai-targeting.test.mjs`；`weights.json` 权重 12000。
- 实现：`planTurn` 按 AS3 `AICreature.Move` 重写可见格/占用者顺序扫描，包含 367/464 强制玩家目标、同阵营计数与领袖选择/记录高领袖 3 格回退/条件 495、敌对 AI/玩家双向 `canDetect` 与 morale/mode morale（151）/距离修正/符号计分/候选替换、`tileHostileScore<=0` 门控气味追踪与最后合格格胜出、`moraleSituHidden` 与 engaging/following/fleeing 决策、条件 494 地面总值目标选择（`WorldHost.groundTotalValue`/`EncounterEngine.groundTotalValue` 经 `itemTotalValue` 汇总）、`heading` 原始 `getHexRing`（含 null）索引。
- 阶段 68 定向证据：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/creature-s68-ai-targeting.test.mjs` 5/5；`PIXI_TEST_LEGACY=1 node --test test/creature-ai.test.mjs` 30/30；`npm run test:fast` 5/5（6063ms）；`npm run test:infra` 5 项自检通过。
- 夹具调整：`creature-ai.test.mjs` 的 `Other-faction AI detection blocks only when CanSeeCreature succeeds` 给观察者增加条件 392（+0.6 morale）以匹配 AS3 目标计分后的接触路径，保留严格阻断断言；新测试使用固定随机序列与显式视野/条件夹具。
- 边界：条件 494 搜刮/离巢存取/回巢 `DepositLoot` 与装备容量仍整回合原子阻断；AI 营地 394、`Move(false)` 出生完整流程、`HandleEncounter`、商店与战斗结算不在本阶段范围；`lastRoute` 等既有运行期状态不受影响。
- 阶段 68 最终验证：完整 `npm run test:full:fast` **391/391**（104 文件、0 失败、0 跳过，472.9s）通过。



## 阶段 69（AI 路径和阻挡）

- 当前完整套件：**105 文件 / 396 项**（新增 `creature-s69-path-blocking` 5；原基线 391 项）。
- `test-infra/run-shards.mjs` 默认期望 391→396；`categories.json` ai 增加 `creature-s69-path-blocking.test.mjs`；`weights.json` 权重 12000。
- 实现：`planTurn` 的可见格占用者扫描改用计划位置表 `positions`，使同回合先行动 AI 的落点对后续 AI 的领袖/敌对目标/占用判断生效（对齐 AS3 `DM.MoveCreatures` 逐生物 `AlignCreatureToHex` 顺序）；保留单步 `ApproachHex` 六方向/地形成本/疲劳、商店格/动态禁区/`lastFail` 门控、`lastFailTimer` 倒计时与负计时清除、其他阵营占用格整回合阻断、多 AI 接触正式 `wait` 原子回滚与旁观者不变。
- 阶段 69 定向证据：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/creature-s69-path-blocking.test.mjs` 5/5；`npm run test:fast` 5/5（5828ms）；`npm run test:infra` 5 项自检通过。
- 夹具调整：无既有测试修改；新测试使用显式固定随机序列与位置/条件夹具。
- 边界：AI 保留 AS3 `GetHexRing`/`ApproachHex` 单步行为（偶数行空槽），不复用玩家加权多步路线；整回合预检阻断不提交部分步骤；条件 500 停战、`HandleEncounter`、搜刮/存放、商店/战斗结算仍为既有边界。
- 阶段 69 最终验证：完整 `npm run test:full:fast` **396/396**（105 文件、0 失败、0 跳过，475.3s）通过。


## 阶段 70（AI 装备和战利品）

- 当前完整套件：**106 文件 / 400 项**（新增 `combat-s70-ai-equipment-loot` 4；原基线 396 项）。
- `test-infra/run-shards.mjs` 默认期望 396→400；`categories.json` combat 增加 `combat-s70-ai-equipment-loot.test.mjs`；`weights.json` 权重 10000。
- 实现：手持槽 20/21 整组堆叠；AI 装备生成按堆叠组 TakeItem、初始/位移无法安置按 AS3 DropItem 落到地面/营地；条件 151 按实际 pairRange 重算 EquipBestWeapon；AI 私有库存恢复后按真实装备模式/弹药/耐久结算攻击，远程 90.41 接入，`aiEquipmentModeChargesLeft` 与面板 `充能配置N/chargesLeft 物品uid` 显示；AI 护甲汇总装备与自然条件 `ArmorWound`；AI 死亡复用尸体 402 与装备掉落。
- 测试：`test/combat-s70-ai-equipment-loot.test.mjs` 4 项：自然种子 9 模板 2 无调试装备接触、面板模式/弹药/护甲/负重、初始掉落 21.3、战斗存档拒绝；自然种子 9 AI 90.41 消耗弹药 10.0 与耐久 0.38149→0.36149、故障回滚、面板 1/3；自然种子 2026 玻璃瓶耐久耗尽原子拒绝；自然种子 9 AI 死亡 402 尸体 16.2 + 6 件装备掉落、真实物品 UI 拾取 60.4、存读档/刷新归属一致。
- 夹具调整：`combat-ai-selection` 条件 151/远程断言更新为实际 pairRange 20 重算并提交 90.41，保留未解析装备/同阵营/367 拒绝；`combat-s53` 模板 1 自然条件 38 护甲 0→3/1（10 槽 × 0.3/0.1）。
- 边界：AI 损坏替换分支仍与玩家一致原子拒绝；自然模板 2 无夹具接触 AI 常选 90.61/90.38，真实面板交换未支持；AI 搜刮/存放、AI 营地 394 未接入。


## 阶段 71（AI 伤口和医疗行为）

- 当前完整套件：**107 文件 / 404 项**（新增 `combat-s71-ai-wounds-medical` 4；原基线 400 项）。
- `test-infra/run-shards.mjs` 默认期望 400→404；`categories.json` combat 增加 `combat-s71-ai-wounds-medical.test.mjs`；`weights.json` 权重 10000。
- 实现：`ai-wounds.ts` 新增 AI 条件/状态引擎（stackable 计数、定时条件到期与 `idNext`/`chanceNext` 抽签、字段立即副作用、阈值/`ChainCondition`/`SetImmunity`、状态指针分组、`setAIAsleep`、`updateAIStatus`），`MapCreature` 新增 `immunities` 并随快照/存档校验恢复；`AIWoundContext` 接入新引擎与 encumberance 负重指针；`creature-world.ts` 回巢 `sleepAtHome`、完整 AI EndTurn（条件 Update、移除 106、伤口愈合/失血/疼痛系数 0.33、食物/水债务、睡眠/清醒、移动力、血液/免疫恢复、UpdateStatus、detection/lastFailTimer）；`ai-battle.ts` 按 AS3 `GetBattleMove2` 处理睡眠 AI（Asleep=false setter 抽签，仍昏迷返回 `Unconscious`，醒来正常选招）；`world-session.ts` 接入 `gameNowMs`，战斗内 AI EndTurn 复用定时条件/伤口/睡眠/状态逻辑并允许睡眠 AI 结算，保留玩家睡眠与致命目标拒绝。
- 阶段 71 定向证据：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/combat-s71-ai-wounds-medical.test.mjs` 4/4；`combat-end-dm-turn` 2/2；`creature-ai` 30/30；`combat-s54-natural-victory`/`combat-r7-normal-victory` 2/2；`combat-s59-sleep-wake` 3/3；`world-s65-map-rules` 5/5；`npm run test:fast` 5/5；`npm run test:infra` 5 项自检通过。
- 夹具调整：`combat-s54-natural-victory`/`natural-victory-seed-2026.json`/`combat-r7-normal-victory` 按 AS3 疼痛休克与 SetImmunity 更新为 17 回合、致命条件 194（原 24/197）；`combat-s59-sleep-wake` AI 睡眠由未解析阻断更新为 EndTurn 睡眠债务结算；`world-s65-map-rules` 更新为定时 618/98 到期与 SetImmunity 链支持；`combat-end-dm-turn` 睡眠 AI 改为 EndDMTurn 提交结算；`combat-r2-contact`/`combat-r4-01` 条件数组补入默认状态指针（R4-01 含 load 102）；`creature-ai` Default AI discovery/headHomeSleep/Sleep debt >144/EndTurn safe subset 更新为严格 AS3 断言。
- 边界：AS3 `AICreature` 无 UseItem/自救医疗逻辑；初始伤口未解析仍原子阻断；条件 529→530 Despawn 等不支持效果链仍阻断；玩家睡眠中的战斗 EndDMTurn 仍拒绝；AI 搜刮/存放、AI 营地 394、损坏替换未接入。

## 阶段 72（AI 遭遇和非战斗分流）

- 当前完整套件：**108 文件 / 411 项**（新增 `world-s72-ai-encounters` 7；原基线 404 项）。
- `test-infra/run-shards.mjs` 默认期望 404→411；`categories.json` world 增加 `world-s72-ai-encounters.test.mjs`；`weights.json` 权重 14000。
- 实现：新增 `src/ai-encounters.ts`：从 `creatures.xml` 所有模板 `vEncounterIDs` 根出发计算正常响应闭包（150 个 AI 专属遭遇），`isAIExclusiveEncounter` 识别同格 AI 专属遭遇，`aiEncounterPreconditionsOk` 按 `Encounter.PreconditionsOK(AI)` 拒绝 `price > 0` 并检查 AI 条件，`aiConditionFullySupported`/`aiTriggeredEncounterIssue` 校验 AI `HandleEncounter` 子集（type 0、无传送/范围传送/生成生物/移除生物/价格、条件效果与字段、递归检查空需求响应目标）；`src/ai-wounds.ts` 接入 `TriggerEncounter` 字段（目标前置满足时入 AI 队列）、`EmptyGroundSlot` 空操作、`SetWaypoint` 条件效果与 `applyAIBaseConditionEffects` 出生基础条件效果；`src/creature-world.ts` 的 `MapCreature` 新增 `encounterQueue` 并随快照/读档恢复，`spawn` 执行基础条件效果，`planTurn` 在非空队列时按 AS3 `Move` 生成零成本等待步，路径点同格/到达支持遭遇时先检查支持性、额外抽一次 activity 并生成 `arrivedWaypoint` 步，`applyPlan` 推入路径点遭遇并移除路径点；`src/world-session.ts` 新增 `handleAIEncounter`（AI 条件增删、从 AI 装备库存移除 `nRemoveTreasureID`、奖励 `nTreasureID` 放 AI 当前格地面并拒绝营地/容量不足、空选择解析响应、响应目标前置满足后入队）与 `processAIEncounterQueues`（按 leader 降序逐生物弹出并处理，每处理一次扣 1 AP，异常返回失败由 `endTurn`/`stepAutoTurnOnce`/休息停止分支按世界快照+存档字节+事务 RNG+消息原子回滚）；`encounterCheck` 对全部同格占用者（含睡眠/条件 500）扫描 AI 专属遭遇，支持的非战斗专属遭遇保留在 `nonCombatExclusive` 并与世界触发器按 `[exclusive, ...triggered]` 合并，不再创建战斗 236，活动 AI 接触仍创建战斗并将 `[236, exclusive]` 入队；`src/game-state.ts` 响应池加入当前地块营地内容、响应选项与解析改用 `buildResponseOptions`/`resolveNormalResponseRule`（支持材料/充能/物品匹配）、响应目标与物品/材料定义校验、`ChangeFactionRep` 玩家条件效果回调更新玩家与同格同阵营 AI 声望、`key` 参与选择与 `bRemoveUsed` 移除（`treasure:`/`skill:` 代理不消耗库存）；`src/medical.ts`/`src/game-data.ts`/`src/encounter.ts`/`src/main.ts` 补齐效果方法、即时字段、确定性宝物 RNG 与夹具接口。
- 原版依据：`src/DM.as:508-618`（`EncounterCheck` 同格专属遭遇与战斗队列顺序）、`src/AICreature.as:876-1250,1621-1773`（`Move` 队列/路径点分支、`HandleEncounter`、`TriggerEncounter` setter 与 `SetWaypoint`）、`src/Creature.as:2102-2135`（`ChangeFactionRep`）、`src/Encounter.as:315-350`（`PreconditionsOK`）。
- 测试：新增 `test/world-s72-ai-encounters.test.mjs` 7 项：睡眠模板 2 接触 1399 以非战斗队列打开真实面板、无战斗 236、确认后移除玩家条件 506；模板 2 活跃接触 1328 真实面板选项（90.10/90.20/90.23，25.1→1331 因缺少前置 471 隐藏）、选择 90.23 链到 1329 并清除 499/加入 512 后回到保留的战斗；模板 10 专属链 1334→1352→1355→1357→1359 真实面板覆盖材料 94（真实地面物品匹配）、条件 507 `ChangeFactionRep=2,-1` 玩家声望变化、`bRemoveUsed` 消耗选中物品与奖励宝物 530（地面 8.14 与访问记录）；模板 21 基础条件 629 `SetWaypoint` 在真实 `endTurn` 处理 1738 并应用 638 新路径点 1739；不支持的路径点 1739（响应目标 2233/2234 Despawn）原子阻断且日期/回合/AP/生物不变、`rngCursor=0`；AI `TriggerEncounter` 条件 445→1184 在真实 `endTurn` 结算条件 449 并清空队列、无战斗；`encounterQueue` 存档持久化、非法条目 `refused`（`遭遇队列非法`）、缺失旧字段默认 `[]` 并恢复执行。修改 `test/world-encounter-queue.test.mjs` 第 2 项为模板 9/玩家条件 18,461/遭遇 1189 原子阻断（保留严格断言与 `#1189` 消息）；新增 1328 支持断言在阶段 72 新测试中。
- 阶段 72 定向证据：`npm run build` 成功；`node --test test/world-s72-ai-encounters.test.mjs` 7/7（14.8s）；`world-encounter-queue`+`world-s72-ai-encounters` 11/11（15.7s）；定向存档/遭遇回归 16 文件 54/54（70.9s）；`npm run test:fast` 5/5（6120ms）；`npm run test:infra` 5 项自检通过；`git diff --check -- tools/pixi-port` 无问题。
- 夹具调整：首次完整套件暴露 4 项既有夹具以 1328 为“不支持专属遭遇”样本，现按阶段 72 扩展支持更新为仍不支持的 1189/能力失败分支并保留原子回滚严格断言：`combat-natural-contact` 与 `combat-r6-04-double-ai-contact` 的 exclusive 样本改为模板 9/玩家条件 18,461/遭遇 1189；`world-s67-movement-route` 失败路线步改为 (51,68) 睡眠模板 9+玩家 18,461 阻断 1189，(51,69) 模板 2 重试触发战斗，预期 completed 两步、AP 2、玩家落点 (51,69)；`combat-r4-03-retreat-landing` 的 exclusive 落点样本改为落点 AI 未定义条件 999999 触发新战斗能力失败（因 1189 所需玩家条件 18 会使玩家撤退行动不可用），回滚事务与旧战斗可继续断言不变。无断言弱化。
- 阶段 72 最终验证：完整 `npm run test:full:fast` **411/411**（108 文件、0 失败、0 跳过，469.5s）通过。
- 边界：仅支持 AI `HandleEncounter` 的普通 type 0 遭遇，无传送/范围传送/生成生物/移除生物/价格；奖励营地（group 12）与地面容量不足原子阻断；1730/1743/1731 因响应目标含 `LootTarget`/`SetPlayerCondition` 未实现保持不支持，1739 因响应目标 2233/2234 含 `Despawn` 保持不支持；1189 因玩家侧条件 466 `Asleep` 字段未支持保持原子阻断；AI 装备仍仅模板 1/2 可实例化，模板 3+ 的 `nRemoveTreasureID` 在 AI 无装备时为无操作；玩家物品触发的 `TriggerEncounter` 未在本阶段开放（医疗预检仍阻断）。


## 阶段 73（多 AI 交互模型）

- 当前完整套件：**109 文件 / 416 项**（新增 `combat-s73-multi-ai-queue` 5；原基线 411 项）。
- `test-infra/run-shards.mjs` 默认期望 411→416；`categories.json` combat 增加 `combat-s73-multi-ai-queue.test.mjs`；`weights.json` 权重 14000。
- 实现：`battle-runtime.ts` 为 `BattleState` 增加 `addQueue`/`removeQueue`/`factionCounts` 与 `battleAddCreature`/`battleRemoveCreature`/`battleProcessAddQueue`/`battleProcessRemoveQueue`/`battleFactionCounts`/`battleNumberOpponents`；`world-session.ts` 抽取 `buildBattlePlayerActor`/`buildBattleAIActor`/`battleSightResolver` 共用创建与加入，新增 `runCombatTransactionBattleAdd`（AddCreature/ProcessAddQueue 旁观者加入：逐个现有战斗者抽 FLAT 距离、建立双向 CombatPair、更新阵营计数与领导力排序，失败回滚）、`runCombatTransactionBattleRemove`（RemoveCreature/ProcessRemoveQueue 离开：删除双向配对/阵营计数，剩余 <=1 时 CloseBattle 清空战场且不添加 376/500，禁止移除玩家留下多 AI 无玩家战场）、`hostileQueueAudit`/`runCombatTransactionHostileQueue`（按 `DM.UpdateCreatures` 审计非玩家格多阵营同格且至少一方无 500 的敌对队列，真实 AI-vs-AI 自动战斗未完成时安全阻断/只读；同阵营与双方 500 不入队）、`sameFactionAttackIssue` 在玩家攻击和 AI 攻击事务中阻止同阵营目标，并支持 `targetId` 选择玩家攻击目标；`world-screen.ts`/`main.ts` 暴露 `battleLastQueue`/`hostileBattleQueueAudit` 与队列/敌对审计调试 API；`combat-transaction.ts` 增加 `battle-queue`/`battle-hostile-queue` 类型。
- 原版依据：`src/Battle.as:23-44,68-100,154-230,232-318,340-405`（构造加入全部占用者、AddCreature/RemoveCreature、ProcessAddQueue/ProcessRemoveQueue、faction 计数、CloseBattle、GetCreatureOptions 同阵营范围排除）、`src/DM.as:508-618,625-700`（EncounterCheck/UpdateCreatures 非玩家格敌对战斗队列）、`src/AICreature.as:540-790`（GetBattleMove2 同阵营跳过与声望跳过）、`src/CombatPair.as:167,252,482`（CheckRetreat/ChangeFactionRep/ChangeRange 不同阵营判断）。
- 测试：新增 `test/combat-s73-multi-ai-queue.test.mjs` 5 项：S73-01 旁观者加入现有战场（3 战斗者/6 双向配对、FLAT 距离 0.2/0.4 精确值、阵营计数 `{0:1,1:1,2:1}`、领导力顺序、apply/validate 故障回滚、重复/不存在拒绝）；S73-02 旁观者离开与最后移除 CloseBattle（移除 3→2 战斗者/2 配对、保留退出 AI 地图与条件不添加 376/500、移除玩家留下多 AI 拒绝、apply/validate 回滚、最后移除关闭战场且 `closedRemaining=['player']`）；S73-03 同阵营阻止攻击（同阵营配对从 `battleOptionRanges` 排除、AI 选招不选盟友且同阵营声望交换、AI 对同阵营目标攻击拒绝且零抽签、玩家对同阵营 AI 攻击拒绝且零抽签）；S73-04 敌对队列（`debugHostileBattleQueueAudit` 按 leader 降序、不同阵营/同阵营/双方 500/单方 500 规则、`debugCombatTransactionHostileQueue` 检测敌对队列时 refused 零抽签且世界/存档不变、无敌对时 read-only）；S73-05 join/remove 故障重试后世界、消息、RNG 与存档保持一致并恢复原配对。定向回归 10 文件 30/30；`npm run build` 成功；`npm run test:fast` 5/5（6948ms）；`npm run test:infra` 5 项自检通过。
- 夹具调整：无既有测试断言修改；新测试使用显式固定 rolls、条件与 leader/阵营夹具。
- 已知限制：正式地图多 AI 接触仍由 `battleExchangeCapabilityIssue` 安全阻断（阶段二十一仅支持单玩家单 AI 行动交换），`Battle.AddCreature/RemoveCreature` 队列通过事务 API/调试入口开放，不自动从正式地图接触或回合处理；AI-vs-AI 敌对队列仅审计并按 `DM.UpdateCreatures` 规则安全阻断，尚未实现 AI 自主选招/移动/攻击/死亡的真实结算；同阵营阻止攻击在范围计算、AI 选招（既有阶段 28/68）与玩家/AI 直接攻击事务生效，AI 对 AI 不同阵营攻击仍拒绝；CloseBattle 不添加 376/500，退出/死亡语义仍走既有 BattleExit/AIDeath/PlayerDeath 事务。
- 阶段 73 最终验证：完整 `npm run test:full:fast` **416/416**（109 文件、0 失败、0 跳过，452.9s）通过。

## 阶段 82（音效和资源加载）

- 当前完整套件：**118 文件 / 452 项**（新增 `stage82-resources-audio.test.mjs` 7 项；原基线 445 项）。
- `test-infra/run-shards.mjs` 默认期望 445→452；`categories.json` combat/world/ui 增加 `stage82-resources-audio.test.mjs`；`weights.json` 权重 70000。
- 实现：新增 `generated/resources.json` 资源清单（4 字体/154 音效/153 cue/2326 图片/6 动画）与 `src/resources.ts` 统一资源管理器（字体/图片/音效缓存、诊断、事件、FlxSound 等价音量、LRU 24、raw 图片与纹理生命周期、环境循环）；`assets.ts`/`data-handler.ts` 接入缓存与失败诊断、释放 preloader 图片与纹理、补齐 HUD 使用图片；`menu.ts`/`new-game.ts`/`game-over.ts`/`inventory-panel.ts`/`world-screen.ts` 接入标题/技能/结束/物品/脚步/天气环境音与雨雪粒子，`world-screen.destroy` 清理 raw 纹理、crop 缓存与根节点；`world-session.ts` 移除旧天气未实现提示；`main.ts` 暴露资源快照并释放 preloader 资源。
- 测试：`test/stage82-resources-audio.test.mjs` 7 项覆盖冷缓存清单/预加载释放、菜单音量偏好与技能音/热缓存、种子 1 降雨世界粒子/循环/脚步/物品音/raw 缓存与返回菜单释放、标题/raw/物品/字体失败明确诊断、刷新后失败与缓存重置、30 cue LRU 与 3 轮世界循环内存稳定性、GameOver 音效与返回菜单生命周期。
- 阶段 82 定向证据：`npm run build` 成功；`PIXI_TEST_LEGACY=1 node --test test/stage82-resources-audio.test.mjs` 7/7（56.2s）；`npm run test:fast` 5/5（7.1s）；`npm run test:infra` 5 项自检通过；定向回归 `stage1`/`stage79`/`stage81` 16/16，`stage4` 7/7（补充音乐调度限制提示后），合计 23/23；首次完整套件 446 通过/2 失败（两个单元文件因 Node 单元构建缺少 `__RESOURCES__` 顶层引用失败，浏览器测试含 stage82 7/7 全通过）；`resources.ts` 增加 `typeof __RESOURCES__` 空清单回退后单元 8/8 通过，重跑完整 `PIXI_TEST_LEGACY=1 npm run test:full:fast` **452/452**（118 文件、0 失败、0 跳过，1127.8s）通过；`git diff --check -- tools/pixi-port` 无问题。
- 已知限制：`cueEnding01` 已入清单但 `EndState` 结局屏未移植；探索/DMC 音乐调度需随机游标未接入；雨雪粒子使用独立视觉 LCG；`debugResourcePlayCue` 仅作缓存夹具。


## 测试架构 V2（2027-01）

- V2 分层命令、等价迁移清单、选测/动态分片/真实渲染/R8 复现与回退说明见 [V2-ARCHITECTURE.md](V2-ARCHITECTURE.md)。
- V2 实测对照、瓶颈与失败记录见仓库根 [V2-BENCHMARK-REPORT.md](../V2-BENCHMARK-REPORT.md)，交付汇总见 [V2-FINAL-REPORT.md](../V2-FINAL-REPORT.md)，剩余迁移 backlog 见 [V2-MIGRATION-BACKLOG.md](V2-MIGRATION-BACKLOG.md)。
- 上方 2026-12-30 与各阶段历史数字保持不变；V2 不删除旧命令与旧测试，新增 L1/L2/L3/L4/L5、`test:v2:*`、`soak:strict`/`soak:recovery`。
