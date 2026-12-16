# Web 移植注意事项与 AI 交接

**每阶段交付前必须[运行原版 SWF 对照](../docs/swf-comparison.md)。** 在两端操作本阶段功能并截图，记录可复现的差异，修复后复测。无法实测的部分标明原因，不能用源码推导代替实测结果。

第八阶段按用户要求只做源码、XML 和网页验证，未运行原版 SWF 对照。详见[第八阶段记录](../docs/web-progress.md#第八阶段天气体温与庇护)。

本文适用于 `web/`。以下实现细节以 v0.2.1 为基线。接手时先看[当前进度和下一阶段验收方式](../docs/web-progress.md)，再查[原作规则对照和运行说明](README.md)。仓库根目录的构建脚本用于 Flash 工程。

## 先查原作，再移植给玩家，最后适配小尾

1. **先找依据。** 在根目录 [src/](../src/) 追踪 AS3 的入口、调用顺序和状态变化，在 [data/](../data/) 查 XML 数值，并核对 [DataHandler.as](../src/DataHandler.as) 如何解析。反编译代码有大量 `_locN_` 临时变量。每阶段用尽量相同的初始条件在原版 SWF 中复查，记录仍未确认的差异，避免按常见游戏习惯猜数值。
2. **先做一个可验证的动作。** 记录原作方法、数据行、初始状态、操作及预期结果。先在 TypeScript 中实现并测试成功和失败路径，再接 React 界面、PixiJS 地图和同伴。原版 AS3、XML、贴图保留作对照，网页运行时无需 Flash 或 Ruffle。
3. **区分移植和演示。** 13 × 13 地图、固定掉落、电台任务、简化饥渴与急救、双人指派和互助属于网页演示。保留旧档与回放时，不要把这些数值当作原作依据。没有原作依据的新玩法先搁置，除非用户明确提出。原作有[派系声望](../src/Creature.as#L2102)，目前未找到独立的同伴好感度或信任度计分机制。

## 修改前先确认数据经过哪里

| 要改的内容 | 入口与注意事项 |
| --- | --- |
| XML 和资源 | [import-data.mjs](import-data.mjs) 从上级目录读取 UTF-8 XML。部分文件声明为 `utf8`，解析报错时可先按 UTF-8 读成文本。执行 `npm run prepare-data` 重新生成 `src/content.json`，不要手改生成文件。新增图片核对文件名大小写及 [Vite 资源路径](vite.config.ts)。 |
| 操作与结算 | [game.ts](src/game.ts) 的 `act` 接收玩家操作，非法操作返回原状态。[rules.ts](src/rules.ts) 和 [survival.ts](src/survival.ts) 处理共用规则。地点搜刮模式依次执行同伴行动、判胜、推进时钟和天气、生存结算、判负、恢复行动点、刷新探索。旧版固定掉落在生存结算后推进时钟。胜负确定后提前返回。移植时对照原作调用顺序，避免玩家和同伴各推进一次全局时间。 |
| 时间与地图 | [clock.ts](src/clock.ts) 从第 1 回合起按 UTC 推算游戏时间。[world.ts](src/world.ts) 使用交错列六边形。剩 1 点可走入消耗 2 点的邻格，低光限制与扣费顺序见 [PlayState](../src/PlayState.as#L1817)。保留地图边缘的遮挡方向，区分历史探索 `seen`、个人视野 `visible` 与界面共享视野 `teamSight`。 |
| 同伴 | [partner.ts](src/partner.ts) 的 `plan` 会被界面和地图多次调用，保持其无副作用。已探索地形可用于寻路，自主选择物资只用小尾当前视野。由 `companionTurn` 执行并逐步检查位置、消耗和库存。 |
| 营地 | [camp.ts](src/camp.ts) 按地格保存营地与装备。两人分别记忆所选位置。生成时使用独立的随机序列，在移动、开局和旧档迁移时初始化。渲染及计划预告只能读取，不能重抽。 |
| 天气与体温 | [weather.ts](src/weather.ts) 只在新局、缺天气的旧档和每次时钟推进时生成天气。天气与营地、搜刮的随机序列分开。按各自营地、睡眠和体温状态结算，使用华氏度，界面取整不回写存档。|
| 存档 | [state.ts](src/state.ts) 定义 Zod 校验与迁移，[main.tsx](src/main.tsx) 读写浏览器存储。已有 `neo.radio.v1` 和 `neo.radio.v2`。改背包结构时同步处理旧档，验证数量、归属、探索和指派。读档失败时保留原记录，避免自动保存覆盖。测试用独立浏览器上下文，注意更换端口会切换存档空间。 |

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
