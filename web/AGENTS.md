# Web 移植注意事项与 AI 交接

**每阶段交付前必须[运行原版 SWF 对照](../docs/swf-comparison.md)。** 在两端操作本阶段功能并截图，记录可复现的差异，修复后复测。无法实测的部分标明原因，不能用源码推导代替实测结果。

**当前交接**　先查[最新完成记录](../docs/web-progress.md)，再读[第 14 至 85 阶段路线图与验收目标](../docs/web-roadmap.md)。用户已要求暂缓 SWF 对照，沿用该任务期间按用户要求执行并记录未测项。恢复对照时按上方流程补验。

**第 60 阶段之后**　从[原版复刻覆盖率清单](../docs/web-coverage.md)建立基线，分别记录数据导入、逻辑实现、界面操作和原版实机对照。按[第 61 至 85 阶段计划](../docs/web-roadmap.md#第-61-至-85-阶段计划)推进，每个阶段更新进度和证据，单独提交、推送并核对远端。

第八至十三阶段按用户要求只做源码、XML 和网页验证，未运行原版 SWF 对照。详见[第八阶段记录](../docs/web-progress.md#第八阶段天气体温与庇护)、[第九阶段记录](../docs/web-progress.md#第九阶段衣物穿戴与保温)、[第十阶段记录](../docs/web-progress.md#第十阶段衣物耐久与损坏)、[第十一阶段记录](../docs/web-progress.md#第十一阶段衣物口袋)、[第十二阶段记录](../docs/web-progress.md#第十二阶段物品旋转与空间整理)和[第十三阶段记录](../docs/web-progress.md#第十三阶段多层容器与嵌套收纳)。

本文适用于 `web/`。第 72 阶段已完成[音频暂停、后台恢复与重复播放验证](../docs/web-progress.md#第-72-阶段动画音效音乐和视觉反馈)。按用户最新要求，第 73 阶段不实现原版存档兼容或 Mod，只核对现有拒绝与备份保护并记录边界，再进入第 74 阶段。音频测试使用 mock 与 Chromium 注入的 visibilitychange，不是实体设备或 SWF 实测；全部原音效映射和逐帧动画仍未完成。第 47 至 57 阶段的范围和差异见[全图开发记录](../docs/web-progress.md#第-47-至-57-阶段全图开发记录)。接手前查[第 58 至 60 阶段联调记录](../docs/web-progress.md#第-58-至-60-阶段载具菜单与联调)和[发布检查](../docs/web-release.md)，第 61 阶段已完成[覆盖基线与样本验收](../docs/web-coverage.md#第-61-阶段验收记录)。在 web 目录用 `npm run audit:check` 复核。网页输入变化后先跑 `npm run audit:ui` 和 `npm run audit:generate`，再检查。提交前用 `npm run audit:diff -- HEAD` 核对新增、移除和证据变化。人工证据写在 `audit/reviewed-evidence.json`，构造状态的测试不计入正常入口。以下实现细节以 v0.2.1 为基线。接手时先看[当前进度和下一阶段验收方式](../docs/web-progress.md)，再查[原作规则对照和运行说明](README.md)。仓库根目录的构建脚本用于 Flash 工程。

## 先查原作，再移植给玩家，最后适配小尾

1. **先找依据。** 在根目录 [src/](../src/) 追踪 AS3 的入口、调用顺序和状态变化，在 [data/](../data/) 查 XML 数值，并核对 [DataHandler.as](../src/DataHandler.as) 如何解析。反编译代码有大量 `_locN_` 临时变量。每阶段用尽量相同的初始条件在原版 SWF 中复查，记录仍未确认的差异，避免按常见游戏习惯猜数值。
2. **先做一个可验证的动作。** 记录原作方法、数据行、初始状态、操作及预期结果。先在 TypeScript 中实现并测试成功和失败路径，再接 React 界面、PixiJS 地图和同伴。原版 AS3、XML、贴图保留作对照，网页运行时无需 Flash 或 Ruffle。
3. **区分移植和演示。** 13 × 13 地图、固定掉落、电台任务、简化饥渴与急救、双人指派和互助属于网页演示。保留旧档与回放时，不要把这些数值当作原作依据。没有原作依据的新玩法先搁置，除非用户明确提出。原作有[派系声望](../src/Creature.as#L2102)，目前未找到独立的同伴好感度或信任度计分机制。

## 修改前先确认数据经过哪里

| 要改的内容 | 入口与注意事项 |
| --- | --- |
| XML 和资源 | [import-data.mjs](import-data.mjs) 从上级目录读取 UTF-8 XML。部分文件声明为 `utf8`，解析报错时可先按 UTF-8 读成文本。执行 `npm run prepare-data` 重新生成 `src/content.json`，不要手改生成文件。新增图片核对文件名大小写及 [Vite 资源路径](vite.config.ts)。 |
| 操作与结算 | [game.ts](src/game.ts) 的 `act` 接收玩家操作，非法操作返回原状态。[rules.ts](src/rules.ts) 和 [survival.ts](src/survival.ts) 处理共用规则。地点搜刮模式依次执行同伴行动、判胜、推进时钟和天气、生存结算、判负、恢复行动点、刷新探索。旧版固定掉落在生存结算后推进时钟。胜负确定后提前返回。移植时对照原作调用顺序，避免玩家和同伴各推进一次全局时间。 |
| 时间与地图 | [clock.ts](src/clock.ts) 从第 1 回合起按 UTC 推算游戏时间。[world.ts](src/world.ts) 中全图使用原作交错行和网页编号偏移 250，演示与局部地图保留交错列。用 `terrainAt(id, s.mapSeed)` 读取本局地形，`allTiles` 仅提供固定坐标和模板。剩 1 点可走入消耗 2 点的邻格，低光限制与扣费顺序见 [PlayState](../src/PlayState.as#L1817)。保留地图边缘的遮挡方向，区分历史探索 `seen`、个人视野 `visible` 与界面共享视野 `teamSight`。 |
| 同伴 | [partner.ts](src/partner.ts) 的 `plan` 会被界面和地图多次调用，保持其无副作用。已探索地形可用于寻路，自主选择物资只用小尾当前视野。由 `companionTurn` 执行并逐步检查位置、消耗和库存。 |
| 营地 | [camp.ts](src/camp.ts) 按地格保存营地与装备。两人分别记忆所选位置。生成时使用独立的随机序列，在移动、开局和旧档迁移时初始化。渲染及计划预告只能读取，不能重抽。 |
| 天气与体温 | [weather.ts](src/weather.ts) 只在新局、缺天气的旧档和每次时钟推进时生成天气。天气与营地、搜刮的随机序列分开。按各自营地、睡眠和体温状态结算，使用华氏度，界面取整不回写存档。|
| 穿戴 | [clothing.ts](src/clothing.ts) 按槽位和深度限制件数。物品的收纳图取默认图片索引，穿戴图取对应槽位索引。温度、负重和赤脚状态由穿戴列表推导，别把修正量重复保存。地面用地格、物品定义和未取整的耐久比例区分同款衣物。缺省代表满耐久，0 代表已经损坏。穿脱和转交必须保留所选单件。[口袋](src/pocket.ts)只开放同槽最外层。位置、数量和内件耐久都参与地面分组，使用 [footprint](src/grid.ts) 计算装物后的实际尺寸。 |
| 全图与剧情 | [population.ts](src/population.ts) 和 [wild.ts](src/wild.ts) 管理个体及活动，[battle.ts](src/battle.ts) 按轮次校验动作，[market.ts](src/market.ts) 使用美分与当日货架版本。[import-story.mjs](import-story.mjs) 读取剧情图。[story.ts](src/story.ts) 仅在进入新页时结算，[storyEvents.ts](src/storyEvents.ts) 按地图种子分布事件。剧情、战斗、城内和返程弹窗互斥，保留电台旧档逻辑。 |
| 载具与电量 | [equipment.ts](src/equipment.ts) 处理 207 槽及设备操作。电池用 10.3 表示电量，每节独立。手持、车内、嵌套、营地与地面统一在 [freshness.ts](src/freshness.ts) 中逐小时更新，规划和读档不扣电。格雷林没收的物资在剧情 locker 中。 |
| 设置与音频 | [sound.ts](src/sound.ts) 只在浏览器交互后启动。设置键为 neo.options.v1。音量、菜单预览和下载不消耗游戏时间。 |
| 存档 | [state.ts](src/state.ts) 定义 Zod 校验与迁移，[storage.ts](src/storage.ts) 和 [main.tsx](src/main.tsx) 读写浏览器存储，替换前保留 neo.radio.previous。已有 `neo.radio.v1` 和 `neo.radio.v2`。改背包结构时同步处理旧档，验证数量、归属、探索和指派。读档失败时保留原记录，避免自动保存覆盖。测试用独立浏览器上下文，注意更换端口会切换存档空间。 |

## 多层容器回归用例

[多层容器测试](src/container.test.ts)使用纸板箱、购物袋和罐头。放入时要先腾出来源位置，再按展开尺寸校验各层。取回最后一件时先收起空袋，再检查背包能否接收。[存取预检](src/pocket.ts)和真正的操作使用同一套规则，失败时丢弃草稿。地面分堆、交接、损坏和读档都要保留整棵内容树。随身零件与重量逐层累计，背包的 `bag` 数量只含顶层物资。

## 物品旋转回归用例

[旋转测试](src/rotation.test.ts)覆盖旋转后放置、拒收、口袋、交接和地面物品。用 [footprint](src/grid.ts) 先选空袋或装物尺寸，再按 `angle` 交换宽高。检查放置或接收时传入实际物品的方向和口袋。未确认的方向只存在于 [Packs.tsx](src/Packs.tsx)，不要提前改存档。地面分组要区分外件与内件方向，容器旋转不改变内部坐标。

## 衣物耐久回归用例

参见[耐久测试](src/durability.test.ts)。衣物生成时逐件抽耐久，只有穿戴状态扣除每小时的装备损耗。损坏结算先于体温和行动力恢复。测试两件同款衬衫耐久为 0.51231 和 0.51232，显示都为 51.2%，脱下第二件、转交、放下和读档后，核对原始数值。[口袋测试](src/pocket.test.ts)另测内容物与负重。口袋内物品不重复写入 bag，任务进度需统计随身口袋里的零件。

## 物品堆叠回归用例

- **区分 XML 记录 ID、物品定义和背包里的实例。** 当前导入器按记录 ID 挑选四类演示物资。原作 [DataHandler](../src/DataHandler.as#L2223) 将组号、子组号组合为字符串并处理重映射。例如[水](../data/itemtypes.xml#L1422)的记录 ID 为 `36`，组号与子组号为 `98.1`，堆叠上限为 2。[杂乱的小零件](../data/itemtypes.xml#L3492)的记录 ID 为 `89`，对应 `86.0`。保留字符串形式，子组号 0 有意义。演示中的“电台零件”只是用途标签。
- **先测能否合并，再测合并结果。** 对照 [CanStackOnItem](../src/GUIInventory.as#L1690) 和 [属性 88](../src/DataHandler.as#L2368) 检查组别、忽略子组的条件及目标剩余容量。再追踪 [StackItem](../src/ItemInstance.as#L288) 与 [AddStackedItem](../src/GUIInventorySlot.as#L234)。用目标已有 1 份水、来源有 2 份水的用例验证部分合并。目标应有 2 份，来源剩 1 份，再尝试合并应保持不变。存读档后重测，并让小尾走同一套校验。

## 以后接入付费模型时

当前只运行本地策略。未来按角色可知范围提供状态和允许的操作，模型返回操作建议、角色想法和给玩家的回复。执行前按最新回合和状态重新校验。避免发送完整存档、未探索地图或隐藏掉落。不要在渲染或 `plan` 中发起付费请求。密钥留在服务端，不能放进前端代码、`VITE_*` 环境变量或提交记录。

## 验证与交接

从完整仓库根目录开始，已验证的工具版本为 Node.js 24 和 npm 11。

```sh
cd web
npm ci
npm test
npm run build
```

- [原作规则测试](src/sourceRules.test.ts) 覆盖移动、昼夜与视野。[演示流程测试](src/game.test.ts) 和 [生存与存档测试](src/survival.test.ts) 用于发现既有流程回归。演示通关本身不能证明原作规则一致。
- 改过界面或资源时，用 `npm run preview` 检查桌面与窄屏操作、跨回合、刷新读档。需要单文件时再执行 `npm run bundle`，核对 `standalone/index.html` 的资源加载。
- 按[原版 SWF 对照步骤](../docs/swf-comparison.md)实际运行，至少验证本阶段的主操作、可触发的边界条件和失败路径，记录与网页端的差异。
- 更新[进度文档](../docs/web-progress.md)，写清本轮对照依据、已验证结果、尚存差异和下一步可复现的用例。提交前检查 `git diff --cached --stat`，排除 ZIP、`node_modules/`、`dist/`、`standalone/` 和生成的 `src/content.json`。
