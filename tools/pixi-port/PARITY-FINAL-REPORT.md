# Pixi 移植 AS3 逐项 parity 总验收报告（阶段 86）

- 生成时间：2027-01-02T01:16:20.600Z
- 生成脚本：`test-infra/parity-report.mjs`（重新运行：`node test-infra/parity-report.mjs --results=test-infra/acceptance-results.json --out=PARITY-FINAL-REPORT.md`）
- 仓库基线：`78e75859 阶段 82：音效和资源加载`

## 1. 盘点范围与规模

| 项目 | 数量 | 说明 |
|---|---:|---|
| AS3 源文件（src/*.as） | 234 | 反推原版游戏类 + Flixel 引擎 + 桩 |
| 数据 XML（data/*.xml） | 24 | 物品/条件/遭遇/地图/配方/战斗招式等 |
| 图片资源（img/*.png） | 2336 | 含 x2_ 高清版 |
| Pixi 移植 TS 模块（src/*.ts） | 48 | 世界/战斗/AI/医疗/物品/遭遇/存档/UI/输入/资源 |
| 测试文件（test/*.test.mjs） | 121 | 浏览器 + 纯 Node 单元测试 |
| 测试用例（静态计数） | 464 | 以 `node --test` 运行结果为准 |
| 调试 API（__neoPort.debug*） | 173 | 状态夹具/只读审计/故障注入/输入快照 |

## 2. 逐项 parity 清单

状态定义：**已移植**（正式入口 + 测试证据）、**部分移植**（主路径可用但有明确边界）、**原子阻断**（命中未支持分支时拒绝并回滚，不产生部分状态）、**未开始**（无实现）。

### 世界（10 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| W-01 | 加载页、DataHandler 资源加载/回退与主菜单/设置 | Preloader.as、DataHandler.as、MenuState.as、GUIEscMenu.as；data/*.xml、img/*.png、assets/* | **已移植** | `test/stage1.test.mjs`<br>`test/stage2.test.mjs`<br>`test/stage82-resources-audio.test.mjs` | 自然流程 | 真实浏览器加载 2326 张图、字体/音效缓存与失败诊断。 |
| W-02 | 新游戏技能/缺陷选择与开场遭遇 2→12→2117→2115 | PlayState.as、GUIInventory.as(PANEL_SKILLS)、DM.as；data/encounters.xml、data/conditions.xml | **已移植** | `test/stage2.test.mjs`<br>`test/stage3.test.mjs` | 自然流程 | 真实点击选择 90.1 并推进到离开设施。 |
| W-03 | 真实世界地图地形随机化、相机、HUD、探索/视野/天气/昼夜 | PlayState.as、MapUtils.as、FlxHexmap.as、WeatherNode.as；data/maps.xml、data/hextypes.xml | **已移植** | `test/stage4.test.mjs`<br>`test/world-s66-weather-visibility.test.mjs`<br>`test/stage79-world-ui-parity.test.mjs` | 自然流程 | 与 map2.json 布局参考逐项对照。 |
| W-04 | 相邻移动、非法移动、AP/奔跑/隐匿/侦查、回合与日期推进 | PlayState.as、Player.as、Creature.as、FlxHexTile.as；data/gamevars.xml、data/encountertriggers.xml | **已移植** | `test/stage4.test.mjs`<br>`test/world-s65-map-rules.test.mjs`<br>`test/world-s67-movement-route.test.mjs` | 自然流程 | 移动成本/路线/自动行走与禁区规则均有真实地图点击证据。 |
| W-05 | 普通世界事件目录、剧情遭遇、触发器优先级与唯一触发器 | PlayState.as、Encounter.as、EncounterTrigger.as、DM.as；data/encounters.xml、data/encountertriggers.xml | **已移植** | `test/world-s62-story-encounters.test.mjs`<br>`test/world-s64-trigger-priority.test.mjs`<br>`test/world-story-encounter.test.mjs`<br>`test/world-encounter-queue.test.mjs` | 自然流程 | 未支持世界遭遇仍原子阻断并明确提示。 |
| W-06 | 搜寻系统完整分支（42/69/类型 1/预览/工具/事故/保底） | PlayState.as、GUIInventory.as、Encounter.as；data/encounters.xml、data/itemtypes.xml | **已移植** | `test/stage6.test.mjs`<br>`test/world-s63-scavenge-branches.test.mjs` | 自然流程 | 真实搜寻面板与 E 键入口。 |
| W-07 | 营地、睡眠/休息与 DMRUNNING 时间推进 | PlayState.as、ItemCamp.as、Creature.as、DM.as；data/camptypes.xml | **已移植** | `test/stage9.test.mjs`<br>`test/combat-s59-sleep-wake.test.mjs` | 自然流程 | 营地惰性生成、睡眠惊醒与逐时循环。 |
| W-08 | 结局屏 EndState 与结局音乐入口 | EndState.as；data/encounters.xml | **未开始** | — | 未支持范围 | cueEnding01 已纳入资源清单，但结局屏未移植，无正式入口。 |
| W-09 | 大地图（M）、技能天赋、载具菜单按钮 | PlayState.as、GUIMapScreen.as、GUIVehicle*.as；img/btn_main_map.png、btn_inv_menu_vehicle.png | **未开始** | `test/stage4.test.mjs` | 未支持范围 | HUD 按钮可见但点击走 logUnimplemented 并记录未实现，不伪造功能。 |
| W-10 | AI 专属 1399 等边缘遭遇分流 | DM.as、AICreature.as；data/encounters.xml | **部分移植** | `test/combat-s55-post-combat-encounters.test.mjs`<br>`test/world-s72-ai-encounters.test.mjs` | 自然流程 | 复用真实剧情面板处理，未新增独立 AI 专属响应器。 |

### 战斗（11 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| C-01 | 战斗预检、只读审计与公式/命中/掩体/距离预览 | Battle.as、CombatPair.as、GUIBattleScreen.as；data/battlemoves.xml、data/attackmodes.xml | **已移植** | `test/combat-preflight.test.mjs`<br>`test/stage80-battle-ui-parity.test.mjs`<br>`test/unit-combat-check.test.mjs` | 自然流程 | 预览零 RNG、零世界变更。 |
| C-02 | 自然武器、起始装备来源与装备生成随机流 parity | Creature.as、EquipBestWeapon、GUIInventory.as；data/itemtypes.xml、data/creatures.xml | **已移植** | `test/combat-s51-starting-equipment.test.mjs`<br>`test/combat-s52-loot-rng.test.mjs`<br>`test/combat-s53-natural-weapon-entry.test.mjs`<br>`test/combat-s54-natural-victory.test.mjs` | 自然流程 | 阶段 54 以自然技能/缺陷/起始装备固定种子 2026 取得自然胜利；部分旧回归仍保留明确武器夹具。 |
| C-03 | 同格接触/战斗创建、Battle/CombatPair 与行动交换 | Battle.as、CombatPair.as、BattleActor；data/battlemoves.xml | **已移植** | `test/combat-end-to-end.test.mjs`<br>`test/combat-natural-contact.test.mjs`<br>`test/combat-round-loop.test.mjs`<br>`test/combat-exchange-order.test.mjs` | 自然流程 | 事务 RNG 与完整回滚有固定种子证据。 |
| C-04 | 玩家/AI 攻击、伤口/条件、武器耐久与弹药 | CombatPair.CheckAttack、Creature.CauseWound、BattleActor；data/battlemoves.xml、data/conditions.xml、data/itemtypes.xml | **已移植** | `test/combat-actor.test.mjs`<br>`test/combat-ai-attack.test.mjs`<br>`test/combat-player-attack.test.mjs`<br>`test/combat-s75-weapon-modes-ammo.test.mjs` | 自然流程 | 武器模式/弹药与充能同步；部分测试使用武器/条件夹具。 |
| C-05 | 接近/后退/撤退移动与落点遭遇 | Battle.as、Creature.as(ExitBattle)、PlayState.as；data/battlemoves.xml、data/encountertriggers.xml | **已移植** | `test/combat-movement.test.mjs`<br>`test/combat-r2-contact.test.mjs`<br>`test/combat-r4-03-retreat-landing.test.mjs`<br>`test/combat-r6-03-retreat-clock.test.mjs` | 自然流程 | 超过 60 秒撤退失败重试与计时器已覆盖。 |
| C-06 | AI 死亡/尸体/掉落、玩家死亡/GameOver 与战后队列 | Battle.as、Creature.KillCreature、PlayState.CheckPlayerDeath、EndGame；data/treasuretable.xml、data/encounters.xml | **已移植** | `test/combat-ai-death.test.mjs`<br>`test/combat-player-death.test.mjs`<br>`test/combat-s55-post-combat-encounters.test.mjs`<br>`test/combat-s56-reward-ownership.test.mjs`<br>`test/combat-s70-ai-equipment-loot.test.mjs` | 自然流程 | 尸体 treasure/掉落/GameOver 删除 nsSGv1 存档；部分步骤使用条件/伤口夹具。 |
| C-07 | 战斗奖励、阵营声望、特殊条件（Trip/KnockDown/Cover/Threat） | Battle.HandleCombatResponse、Creature.ChangeFactionRep；data/conditions.xml、data/battlemoves.xml | **已移植** | `test/combat-special-conditions.test.mjs`<br>`test/combat-r7-rewards-camps.test.mjs`<br>`test/combat-r7-normal-victory.test.mjs`<br>`test/combat-r7-death-audit-consistency.test.mjs` | 自然流程 | 未知字段/效果继续原子阻断。 |
| C-08 | 战斗 UI 面板：双方信息、行动顺序、命中预览、键盘/按钮/返回地图 | GUIBattleScreen.as、Battle.as、PlayState.as；data/battlemoves.xml、generated/gui-values.json | **已移植** | `test/stage80-battle-ui-parity.test.mjs`<br>`test/combat-ui.test.mjs`<br>`test/combat-debug-panel.test.mjs` | 自然流程 | 真实鼠标/键盘/按钮跨帧/禁用拒绝/结束返回地图；像素级原版 HUD 仍部分移植（见 U-07）。 |
| C-09 | 战斗进行中存档与未结算战斗队列 | PlayState.as、DataHandler.SaveGame；无 | **原子阻断** | `test/combat-save.test.mjs`<br>`test/save-persistence-audit.test.mjs` | 未支持范围 | 战斗中/未结算战斗入口原子拒绝且不写入部分存档。 |
| C-10 | 多 AI 全行动交换与部分特殊 AI 招式（如 90.39 等） | Battle.as、AICreature.as；data/battlemoves.xml | **原子阻断** | `test/combat-r3-default-seed-sweep.test.mjs`<br>`test/combat-r6-02-ai-moves.test.mjs`<br>`test/combat-r7-death-queue.test.mjs`<br>`test/combat-s73-multi-ai-queue.test.mjs` | 未支持范围 | 双 AI 目标/队列/死亡已有最小闭环，未支持 AI 动作整次回滚并记录原因。 |
| C-11 | 原版像素级战斗 HUD（GUIBattlePanel 左右面板、sprHex、复合精灵、原版图像按钮） | GUIBattleScreen.as；img/GUIBattlePanel_1360.png 等 | **部分移植** | `test/stage80-battle-ui-parity.test.mjs` | 部分移植 | 以结构化 screen/screenLayout 与面板按钮暴露，不替换既有自定义战斗面板像素布局。 |

### AI（6 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| A-01 | AI 生成/模板/自然装备实例化 | Creature.as、AICreature.as、DM.as；data/creatures.xml、data/itemtypes.xml | **已移植** | `test/creature-ai.test.mjs`<br>`test/combat-ai-equipment.test.mjs`<br>`test/unit-creature-equipment.test.mjs` | 自然流程 | 模板 1 真实装备/容器/耐久与 EquipBestWeapon。 |
| A-02 | AI 目标选择、路径、阻挡与痕迹衰减 | AICreature.as、FlxHexmap.as；data/creatures.xml、data/maps.xml | **已移植** | `test/creature-s68-ai-targeting.test.mjs`<br>`test/creature-s69-path-blocking.test.mjs`<br>`test/creature-ai.test.mjs` | 自然流程 | 固定随机流与移动消耗有证据。 |
| A-03 | AI 伤口、医疗、状态、条件计时与死亡结算 | Creature.as、AIWound、Condition；data/conditions.xml | **已移植** | `test/combat-s71-ai-wounds-medical.test.mjs`<br>`test/combat-ai-wound.test.mjs`<br>`test/combat-ai-death.test.mjs` | 自然流程 | 含部分伤口/条件夹具用于精确覆盖。 |
| A-04 | AI 遭遇与非战斗分流、多 AI 交互/阵营 | AICreature.as、DM.as、Battle.as；data/encounters.xml | **已移植** | `test/world-s72-ai-encounters.test.mjs`<br>`test/combat-multi-ai.test.mjs`<br>`test/combat-s73-multi-ai-queue.test.mjs` | 自然流程 | 同阵营 ExchangeFactionInfo 与异阵营目标评分已覆盖。 |
| A-05 | 模板 2+ 复杂装备/护甲 | AICreature.as、Creature.as；data/creatures.xml、data/itemtypes.xml | **原子阻断** | `test/combat-s70-ai-equipment-loot.test.mjs` | 未支持范围 | 缺失配置/复杂护甲组合原子阻断并给出原因。 |
| A-06 | AI 首领名称后缀与地形格侦查临时显形 | AICreature.as、PlayState.as；无 | **部分移植** | `test/stage79-world-ui-parity.test.mjs` | 部分移植 | 保留 m_fLeader 排序值；未建模布尔领袖状态与 m_bVisibleBefore 流程。 |

### 医疗（5 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| M-01 | 17 部位伤口模型、条件阈值、感染/出血/愈合/疼痛 | Creature.as、GUIInventoryWound.as；data/conditions.xml、generated/wound-slots.json | **已移植** | `test/stage5.test.mjs`<br>`test/combat-s57-wound-audit.test.mjs`<br>`test/combat-condition-effects.test.mjs` | 自然流程 | 初始伤口与 1 小时数值逐位对照。 |
| M-02 | 医疗固定物/包扎/夹板/用药与原子回滚 | GUIInventory.as、Creature.UseItem、Wound；data/itemtypes.xml、data/conditions.xml | **已移植** | `test/medical-fixation.test.mjs`<br>`test/combat-s58-medical-panel.test.mjs`<br>`test/stage5.test.mjs` | 自然流程 | 穿卸/清洗/消毒/口服严格分离，死亡安全阻断。 |
| M-03 | 饥饿、口渴、睡眠/惊醒与消耗品 | Creature.as、Player.as、Condition；data/conditions.xml、data/itemtypes.xml | **已移植** | `test/combat-s59-sleep-wake.test.mjs`<br>`test/combat-s60-food-water-consumables.test.mjs`<br>`test/stage9.test.mjs` | 自然流程 | 逐时条件队列与消耗品效果。 |
| M-04 | 死亡原因、致命条件与 GameOver 细节 | Creature.KillCreature、Player.CheckPlayerDeath、EndGame；data/conditions.xml | **已移植** | `test/combat-s61-death-causes.test.mjs`<br>`test/combat-player-death.test.mjs` | 自然流程 | 致命条件/血归零进入 GameOver，部分用夹具准备状态。 |
| M-05 | 嵌物手术/CleanAndDress 等复杂医疗流程 | Creature.as、GUIInventory.as；data/conditions.xml | **原子阻断** | `test/medical-fixation.test.mjs` | 未支持范围 | 通用条件计时可转换；手术界面与复杂流程未移植并明确阻断。 |

### 物品（7 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| I-01 | 独立 ItemInstance、容器/装备槽/地面容量与不变量 | GUIInventory.as、Inventory、Item；data/itemtypes.xml、generated/image-sizes.json | **已移植** | `test/stage5.test.mjs`<br>`test/stage74-inventory-stacking-containers.test.mjs`<br>`test/inventory-invariants.test.mjs` | 自然流程 | 拖放/穿卸/交换/整理/右键/双击；不变量持续校验。 |
| I-02 | 战利品生成、堆叠批次、识别与描述 | TreasureGroup.GenerateTreasure、Item；data/treasuretable.xml、data/itemtypes.xml | **已移植** | `test/stage6.test.mjs`<br>`test/stage74-inventory-stacking-containers.test.mjs`<br>`test/stage78-item-identification-description.test.mjs`<br>`test/unit-loot-rng.test.mjs` | 自然流程 | 宝物表/容器内容物/磨损/堆叠/识别状态与描述一致性校验。 |
| I-03 | 制作/配方/工具耐久/部件/失败回滚 | Recipe.as、Ingredient.as、GUIInventory(PANEL_CRAFT)；data/itemtypes.xml、data/recipes | **已移植** | `test/stage76-crafting-recipes-tools.test.mjs`<br>`test/stage81-panels-ui-parity.test.mjs` | 自然流程 | 材料池含随身/地面/营地/技能/虚拟阳光；工具磨损/放电与原子拒绝。 |
| I-04 | 商店补货、定价、买卖与归属 | Shop/Restock、GUIInventory barter；data/treasuretable.xml、data/itemtypes.xml | **已移植** | `test/stage77-shop-pricing-restock.test.mjs`<br>`test/stage81-panels-ui-parity.test.mjs` | 自然流程 | 真实商店面板双击买卖只提交一次；补货随机流固定种子对照。 |
| I-05 | 武器模式/弹药/充能展示与消耗 | Item、AttackMode、BattleActor；data/attackmodes.xml、data/itemtypes.xml | **已移植** | `test/combat-s75-weapon-modes-ammo.test.mjs`<br>`test/combat-equipment.test.mjs` | 自然流程 | HUD O/L 切换与弹药可核对；部分使用武器夹具。 |
| I-06 | 右键上下文菜单 Use/Take/Craft | GUIInventory.as:1095-1130；img/btn_context_use_up.png、btn_context_take_up.png | **部分移植** | `test/stage5.test.mjs`<br>`test/stage81-panels-ui-parity.test.mjs` | 部分移植 | Delete/Pad 等右键项未实现，不伪造。 |
| I-07 | 手动拖拽堆叠合并/拆分/旋转 UI | GUIInventory.as；data/itemtypes.xml | **部分移植** | `test/stage74-inventory-stacking-containers.test.mjs` | 部分移植 | 调试 API 可合并/拆分/旋转；手动拖拽合并仍为独立实例同位置堆叠。 |

### 遭遇（3 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| E-01 | 通用遭遇引擎、响应规则与物品/技能响应池 | Encounter.as、PlayerResponse.Validate、HandleResponse；data/encounters.xml | **已移植** | `test/stage3.test.mjs`<br>`test/stage6.test.mjs`<br>`test/world-encounter-queue.test.mjs` | 自然流程 | 真实画布点击与确认，双击保护。 |
| E-02 | 普通世界事件目录与搜寻遭遇分支 | Encounter.as、PlayState.as、DM.as；data/encounters.xml | **已移植** | `test/world-s62-story-encounters.test.mjs`<br>`test/world-s63-scavenge-branches.test.mjs` | 自然流程 | 事件 67 等唯一触发器与搜寻中间事件。 |
| E-03 | 未支持世界遭遇/未结算队列 | DM.as、PlayState.as；data/encounters.xml | **原子阻断** | `test/world-encounter-queue.test.mjs`<br>`test/stage4.test.mjs` | 未支持范围 | 阻止继续结算并明确提示，不消费唯一触发器。 |

### 存档（5 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| S-01 | 非战斗存档/读档、完整字段校验与事务回滚 | DataHandler.SaveGame/FlxSave；localStorage nsSGv1 | **已移植** | `test/combat-save.test.mjs`<br>`test/save-restore-exploration.test.mjs`<br>`test/save-restore-metadata.test.mjs`<br>`test/save-restore-r2-validation.test.mjs`<br>`test/save-persistence-audit.test.mjs` | 自然流程 | 读档不重放攻击/掉落/时间；故障注入完整回滚。 |
| S-02 | 存档版本 v2、v1 历史样本迁移、默认值与未知字段保留 | Pixi 移植新增（无 AS3 对应）；nsSGv1 objSG portSaveVersion 2 | **已移植** | `test/stage84-save-migration.test.mjs`<br>`test/unit-save-migration.test.mjs` | 自然流程 | 三个历史样本加载→迁移→再保存→刷新验证；未知顶层/meta/map/snapshot 字段保留。 |
| S-03 | 损坏 JSON、非法父子引用、未结算队列与迁移失败回滚 | DataHandler.LoadGame/FlxSave；nsSGv1 objSG | **已移植** | `test/stage84-save-migration.test.mjs`<br>`test/save-persistence-audit.test.mjs`<br>`test/save-restore-r3-validation.test.mjs` | 自然流程 | 拒绝时世界与存档字节不变，随后有效存档仍可恢复。 |
| S-04 | 战斗/未结算状态存档阻断 | DataHandler.SaveGame；nsSGv1 | **原子阻断** | `test/combat-save.test.mjs` | 未支持范围 | Battle/CombatPair 不持久化，原子阻断。 |
| S-05 | 原版 AS3/FlxSave 二进制共享对象格式互读 | FlxSave.as；原版 .sol/共享对象 | **未开始** | — | 未支持范围 | 仅实现 Pixi 自有 JSON 存档格式，不声称读取原版 Flash 存档。 |

### UI（6 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| U-01 | 主菜单/技能屏/结束屏布局与交互 | MenuState.as、GUIEscMenu.as、GameOverState.as；tools/layout/samples-fixed/menu.json | **已移植** | `test/stage1.test.mjs`<br>`test/stage2.test.mjs`<br>`test/stage82-resources-audio.test.mjs` | 自然流程 | 菜单按钮/设置/帮助/制作组/音量/存档检测。 |
| U-02 | 世界 HUD、状态条、消息窗滚动、地图图标、悬浮与攻击面板 | PlayState.as、GUITintBar.as、GUIMessageWindow.as、FlxHexmap.as；tools/layout/samples-fixed/map2.json | **已移植** | `test/stage79-world-ui-parity.test.mjs`<br>`test/stage4.test.mjs` | 自然流程 | map2 布局逐项对照与真实画布像素。 |
| U-03 | 遭遇/库存/健康/营地/制作/商店面板统一打开关闭、输入阻断与防重复事务 | GUIInventory.as、PlayState.KeyHandler；tools/layout/samples-fixed/bag.json、body.json、craft.json | **已移植** | `test/stage81-panels-ui-parity.test.mjs`<br>`test/stage80-battle-ui-parity.test.mjs` | 自然流程 | 重复点击/滚轮/双击/拖拽与存读档刷新一致性。 |
| U-04 | 音效/音乐/环境循环、资源缓存与失败诊断 | NEOScavengerSounds.as、FlxSound.as、WeatherNode.as；assets/*.mp3、generated/resources.json | **已移植** | `test/stage82-resources-audio.test.mjs` | 自然流程 | 冷/热缓存、失败诊断、刷新与长流程内存有界；GameOver 音乐入口已接通。 |
| U-05 | 探索音乐调度（cueDMCTrack*/cueExploreTrack*） | PlayState.UpdateMusic；assets/*.mp3 | **部分移植** | `test/stage82-resources-audio.test.mjs` | 部分移植 | 清单已纳入，但需要原版随机游标，阶段 82 未接入以免改变既有随机流。 |
| U-06 | 像素级原版界面复刻（部分面板） | GUIInventory/GUIBattleScreen 像素资源；img/*.png | **部分移植** | `test/stage79-world-ui-parity.test.mjs`<br>`test/stage80-battle-ui-parity.test.mjs`<br>`test/stage81-panels-ui-parity.test.mjs` | 部分移植 | 布局/图像/尺寸/坐标与参考一致，部分面板为结构化重绘而非逐像素复刻。 |

### 输入与窗口（3 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| N-01 | 鼠标/键盘/滚轮输入与坐标换算 | PlayState.KeyHandler、FlxG.mouse；无 | **已移植** | `test/stage79-world-ui-parity.test.mjs`<br>`test/stage80-battle-ui-parity.test.mjs`<br>`test/stage81-panels-ui-parity.test.mjs` | 自然流程 | 所有屏幕统一 clientToLogical 换算。 |
| N-02 | 窗口缩放/letterbox、高 DPI、触摸模拟与输入中断恢复 | FlxGame 1360x768 缩放（原版仅固定分辨率）；game.html | **已移植** | `test/stage83-input-window.test.mjs` | 自然流程 | 固定/缩放/竖屏/高 DPI/触摸/pointercancel/blur 覆盖；缩放不改变地图格与拖拽目标。 |
| N-03 | 实体触控手势与多指缩放 | 无（浏览器移植扩展）；game.html | **部分移植** | `test/stage83-input-window.test.mjs` | 部分移植 | 单指点击/拖拽可用，次指针被拒绝；未实现双指缩放等手势。 |

### 性能与稳定（3 项）

| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |
|---|---|---|---|---|---|---|
| P-01 | 30 分钟自动探索/战斗/搜寻/医疗/制作/交易/存档循环 | 无（移植验收工具）；test-infra/soak.mjs | **已移植** | `test-infra/soak.mjs` | 混合流程 | 记录事件数、回合数、随机游标、存档摘要、页面错误、监听器与堆趋势；正式动作与夹具动作在报告中分开。 |
| P-02 | 至少三次独立 soak 运行结果 | 无；test-infra/soak.mjs | **已移植** | `test-infra/soak.mjs` | 混合流程 | 三次独立进程/种子运行，结果见本报告第 4 节。 |
| P-03 | AS3 逐项 parity 总验收与证据清单 | 全部 src/*.as；data/*.xml、img/*.png | **已移植** | `test-infra/parity-report.mjs` | 验收报告 | 本报告由脚本生成，校验每条证据测试文件存在。 |

**状态汇总**：共 59 项：已移植 42 项，部分移植 8 项，原子阻断 6 项，未开始 3 项。

## 3. 验收门禁与结果

| 门禁 | 命令 | 结果 | 耗时 | 证据 |
|---|---|---|---|---|
| 构建 | `npm run build` | 成功 | — | gen.mjs + tsc --noEmit + build.mjs 全部通过 |
| 快速全量 | `npm run test:fast` | 5/5 通过 | 7.5s | test-fast 快速套件（单元/构建/烟雾） |
| 测试基础设施自检 | `npm run test:infra` | 5/5 通过 | 16.1s | test-infra/fixture-selftest.mjs 夹具与分片自检 |
| 定向回归 | `PIXI_TEST_LEGACY=1 node --test test/combat-save.test.mjs test/save-persistence-audit.test.mjs test/world-s65-map-rules.test.mjs test/stage3.test.mjs test/stage6.test.mjs test/stage81-panels-ui-parity.test.mjs` | 27/27 通过 | 320.8s | 存档/世界/面板回归 |
| 阶段 83 输入与窗口测试 | `PIXI_TEST_LEGACY=1 node --test test/stage83-input-window.test.mjs` | 5/5 通过 | 37.6s | 固定/缩放/竖屏/高 DPI/触摸/输入中断 |
| 阶段 84 存档迁移测试 | `PIXI_TEST_LEGACY=1 node --test test/stage84-save-migration.test.mjs` | 4/4 通过 | 50.0s | v1 历史样本迁移、未知字段保留、损坏拒绝、故障回滚 |
| 存档迁移单元测试 | `node --test test/unit-save-migration.test.mjs` | 3/3 通过 | 0.4s | v1→v2 默认值、幂等、未知字段路径、非法结构拒绝 |
| 定向稳定性复跑 | `PIXI_TEST_LEGACY=1 node --test --test-concurrency=5 test/combat-r4-06-victory-loot-save.test.mjs test/combat-r7-normal-victory.test.mjs test/combat-r4-04-retreat-rng.test.mjs test/stage78-item-identification-description.test.mjs test/stage83-input-window.test.mjs` | 12/12 通过 | 102.1s | 张力时钟冻结与固定等待加固后并发复跑 |
| UI 泄漏修复定向回归 | `PIXI_TEST_LEGACY=1 node --test --test-concurrency=4 test/stage79-world-ui-parity.test.mjs test/stage80-battle-ui-parity.test.mjs test/stage81-panels-ui-parity.test.mjs test/stage82-resources-audio.test.mjs` | 20/20 通过 | 101.8s | 第一阶段泄漏修复（FlxTextSprite.destroy、消息/标签/战斗按钮释放）后 UI 定向回归 |
| 泄漏修复后 180s soak 冒烟 | `node test-infra/soak.mjs --seconds=180 --runs=1 --seed=9500 --out=C:/Users/0/.capy/work/soak-smoke18.json` | 0 错误（92 周期/95 事件） | 184.6s | 第二阶段泄漏修复后堆首末 30,661,544→25,289,652（-5.37MB），监听器 26/3/21 首末一致，Chrome 工作集约 430–450MB |
| 真实渲染与截图对照 | `npm run render-check` | 3 张截图通过 | — | menu/world/battle 均 1360x768、非黑像素与颜色数达标、参考尺寸一致、pageErrors=0 |
| 完整全量 | `PIXI_TEST_LEGACY=1 npm run test:full:fast` | 464/464 通过 | 1229.8s | 泄漏修复后完整全量：121 文件、6 workers、0 失败、0 跳过 |
| 长流程 soak | `node test-infra/soak.mjs --minutes=30 --runs=1 --seed=9500/10500/11500 --out=C:/Users/0/.capy/work/soak-run-1/2/3.json` | 3 次独立 30 分钟运行全部通过 | 1804.84s / 1804.09s / 1806.58s | soak-run-1/2/3.json：552/638/678 周期、554/640/680 事件、0 动作错误/页面错误/未处理 Promise、监听器 26/3/21 首末一致、堆增长 +9.60/+22.65/-7.57MB、Chrome 工作集约 490–535MB 稳定；详见报告第 4 节 |

### 真实渲染与截图对照

真实 Chromium 渲染 1360x768 画布并截图对照参考：菜单/世界/战斗三屏非黑像素比例分别为 0.8279/0.231/0.7926，唯一颜色 170/225/178，均与参考尺寸 1360x768 一致，页面错误 0。

- menu：C:/Users/0/.capy/work/render/menu.png（1360x768，非黑像素 0.8279，唯一颜色 170，参考 menu2.png 1360x768 尺寸一致=true，元素对照 1360x768 参考布局 27 个元素；实际画布 1360x768；尺寸一致=true）
- world：C:/Users/0/.capy/work/render/world.png（1360x768，非黑像素 0.231，唯一颜色 225，参考 map2.png 1360x768 尺寸一致=true，元素对照 1360x768 参考布局 79 个元素；实际画布 1360x768；尺寸一致=true）
- battle：C:/Users/0/.capy/work/render/battle.png（1360x768，非黑像素 0.7926，唯一颜色 178，参考 battle.png 1360x768 尺寸一致=true，元素对照 1360x768 参考布局 100 个元素；实际画布 1360x768；尺寸一致=true）

### 随机流摘要

所有定向/完整测试使用固定种子 LCG（`openWorldSeeded`/`openNaturalNewGameWorld`）并在存档、战斗事务、AI 死亡与装备事务中断言 `__seedCalls`/`rngCursor` 一致；soak 记录每次运行结束的随机游标与存档 SHA-256。

## 4. 长流程 soak 结果（30 分钟 × 独立运行）

| 运行 | 种子 | 时长(s) | 周期 | 事件 | 动作计数 | 动作错误 | 页面错误 | 未处理 Promise | 随机游标 | 存档字节 | 存档 SHA-256（前 16 位） | 堆增长 | 监听器(首→末) | 最终世界摘要 |
|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---|---:|---|---|
| 1 | 9500 | 1804.84 | 552 | 554 | {"move":62,"turn":62,"scavenge":3,"inventory":61,"medical":61,"craft":61,"barter":61,"combat":61,"save":61,"load":61} | 0 | 0 | 0 | 14474 | 505515 | 227fb0d2cdb1d387 | 9.60 MB | win 26→26 / doc 3→3 / canvas 21→21 | hex 20,156；turns 3；date 2064-9-14 9h；AP 3.9；money $999.98；items 1249；ground 580；creatures 1；battle yes；blocked combat；messages 40 |
| 2 | 10500 | 1804.09 | 638 | 640 | {"move":71,"turn":71,"scavenge":3,"inventory":71,"medical":71,"craft":71,"barter":71,"combat":71,"save":70,"load":70} | 0 | 0 | 0 | 14765 | 444867 | 5f757bb91ab741d5 | 22.65 MB | win 26→26 / doc 3→3 / canvas 21→21 | hex 21,166；turns 3；date 2064-9-14 9h；AP 3.9；money $999.98；items 1000；ground 438；creatures 1；battle no；blocked none；messages 40 |
| 3 | 11500 | 1806.58 | 678 | 680 | {"move":76,"turn":76,"scavenge":3,"inventory":75,"medical":75,"craft":75,"barter":75,"combat":75,"save":75,"load":75} | 0 | 0 | 0 | 14802 | 449100 | 841a1baf578b75dc | -7.57 MB | win 26→26 / doc 3→3 / canvas 21→21 | hex 20,162；turns 4；date 2064-9-14 10h；AP 3.9；money $999.98；items 970；ground 383；creatures 1；battle yes；blocked combat；messages 40 |

- 运行次数：3；总事件数：1874；总动作错误+页面错误+未处理 Promise：0。
- 监听器首末一致：是（window/document/canvas 无持续增长）。
- 跳过项（非错误）：recover:blocked-load；scavenge:no-site。
- 夹具说明：soak 中移动/回合/搜寻/库存/存读档走正式 UI 或正式入口；战斗/医疗/制作/商店使用调试夹具准备状态与推进（见第 5 节），因此 soak 是稳定性/内存证据，不替代自然流程专项测试。

## 5. 流程证据分层

### 自然流程

- W-01 加载页、DataHandler 资源加载/回退与主菜单/设置（已移植）— 真实浏览器加载 2326 张图、字体/音效缓存与失败诊断。
- W-02 新游戏技能/缺陷选择与开场遭遇 2→12→2117→2115（已移植）— 真实点击选择 90.1 并推进到离开设施。
- W-03 真实世界地图地形随机化、相机、HUD、探索/视野/天气/昼夜（已移植）— 与 map2.json 布局参考逐项对照。
- W-04 相邻移动、非法移动、AP/奔跑/隐匿/侦查、回合与日期推进（已移植）— 移动成本/路线/自动行走与禁区规则均有真实地图点击证据。
- W-05 普通世界事件目录、剧情遭遇、触发器优先级与唯一触发器（已移植）— 未支持世界遭遇仍原子阻断并明确提示。
- W-06 搜寻系统完整分支（42/69/类型 1/预览/工具/事故/保底）（已移植）— 真实搜寻面板与 E 键入口。
- W-07 营地、睡眠/休息与 DMRUNNING 时间推进（已移植）— 营地惰性生成、睡眠惊醒与逐时循环。
- W-10 AI 专属 1399 等边缘遭遇分流（部分移植）— 复用真实剧情面板处理，未新增独立 AI 专属响应器。
- C-01 战斗预检、只读审计与公式/命中/掩体/距离预览（已移植）— 预览零 RNG、零世界变更。
- C-02 自然武器、起始装备来源与装备生成随机流 parity（已移植）— 阶段 54 以自然技能/缺陷/起始装备固定种子 2026 取得自然胜利；部分旧回归仍保留明确武器夹具。
- C-03 同格接触/战斗创建、Battle/CombatPair 与行动交换（已移植）— 事务 RNG 与完整回滚有固定种子证据。
- C-04 玩家/AI 攻击、伤口/条件、武器耐久与弹药（已移植）— 武器模式/弹药与充能同步；部分测试使用武器/条件夹具。
- C-05 接近/后退/撤退移动与落点遭遇（已移植）— 超过 60 秒撤退失败重试与计时器已覆盖。
- C-06 AI 死亡/尸体/掉落、玩家死亡/GameOver 与战后队列（已移植）— 尸体 treasure/掉落/GameOver 删除 nsSGv1 存档；部分步骤使用条件/伤口夹具。
- C-07 战斗奖励、阵营声望、特殊条件（Trip/KnockDown/Cover/Threat）（已移植）— 未知字段/效果继续原子阻断。
- C-08 战斗 UI 面板：双方信息、行动顺序、命中预览、键盘/按钮/返回地图（已移植）— 真实鼠标/键盘/按钮跨帧/禁用拒绝/结束返回地图；像素级原版 HUD 仍部分移植（见 U-07）。
- A-01 AI 生成/模板/自然装备实例化（已移植）— 模板 1 真实装备/容器/耐久与 EquipBestWeapon。
- A-02 AI 目标选择、路径、阻挡与痕迹衰减（已移植）— 固定随机流与移动消耗有证据。
- A-03 AI 伤口、医疗、状态、条件计时与死亡结算（已移植）— 含部分伤口/条件夹具用于精确覆盖。
- A-04 AI 遭遇与非战斗分流、多 AI 交互/阵营（已移植）— 同阵营 ExchangeFactionInfo 与异阵营目标评分已覆盖。
- M-01 17 部位伤口模型、条件阈值、感染/出血/愈合/疼痛（已移植）— 初始伤口与 1 小时数值逐位对照。
- M-02 医疗固定物/包扎/夹板/用药与原子回滚（已移植）— 穿卸/清洗/消毒/口服严格分离，死亡安全阻断。
- M-03 饥饿、口渴、睡眠/惊醒与消耗品（已移植）— 逐时条件队列与消耗品效果。
- M-04 死亡原因、致命条件与 GameOver 细节（已移植）— 致命条件/血归零进入 GameOver，部分用夹具准备状态。
- I-01 独立 ItemInstance、容器/装备槽/地面容量与不变量（已移植）— 拖放/穿卸/交换/整理/右键/双击；不变量持续校验。
- I-02 战利品生成、堆叠批次、识别与描述（已移植）— 宝物表/容器内容物/磨损/堆叠/识别状态与描述一致性校验。
- I-03 制作/配方/工具耐久/部件/失败回滚（已移植）— 材料池含随身/地面/营地/技能/虚拟阳光；工具磨损/放电与原子拒绝。
- I-04 商店补货、定价、买卖与归属（已移植）— 真实商店面板双击买卖只提交一次；补货随机流固定种子对照。
- I-05 武器模式/弹药/充能展示与消耗（已移植）— HUD O/L 切换与弹药可核对；部分使用武器夹具。
- E-01 通用遭遇引擎、响应规则与物品/技能响应池（已移植）— 真实画布点击与确认，双击保护。
- E-02 普通世界事件目录与搜寻遭遇分支（已移植）— 事件 67 等唯一触发器与搜寻中间事件。
- S-01 非战斗存档/读档、完整字段校验与事务回滚（已移植）— 读档不重放攻击/掉落/时间；故障注入完整回滚。
- S-02 存档版本 v2、v1 历史样本迁移、默认值与未知字段保留（已移植）— 三个历史样本加载→迁移→再保存→刷新验证；未知顶层/meta/map/snapshot 字段保留。
- S-03 损坏 JSON、非法父子引用、未结算队列与迁移失败回滚（已移植）— 拒绝时世界与存档字节不变，随后有效存档仍可恢复。
- U-01 主菜单/技能屏/结束屏布局与交互（已移植）— 菜单按钮/设置/帮助/制作组/音量/存档检测。
- U-02 世界 HUD、状态条、消息窗滚动、地图图标、悬浮与攻击面板（已移植）— map2 布局逐项对照与真实画布像素。
- U-03 遭遇/库存/健康/营地/制作/商店面板统一打开关闭、输入阻断与防重复事务（已移植）— 重复点击/滚轮/双击/拖拽与存读档刷新一致性。
- U-04 音效/音乐/环境循环、资源缓存与失败诊断（已移植）— 冷/热缓存、失败诊断、刷新与长流程内存有界；GameOver 音乐入口已接通。
- N-01 鼠标/键盘/滚轮输入与坐标换算（已移植）— 所有屏幕统一 clientToLogical 换算。
- N-02 窗口缩放/letterbox、高 DPI、触摸模拟与输入中断恢复（已移植）— 固定/缩放/竖屏/高 DPI/触摸/pointercancel/blur 覆盖；缩放不改变地图格与拖拽目标。

### 武器夹具

- `test/combat-r4-06-victory-loot-save.test.mjs`：R4-06 保留菜刀 21.3 武器 + 双方条件 25 夹具，不冒充自然胜利（阶段 54 已另证自然胜利）
- `test/long-flow-r7.test.mjs`：flow2 与 stage-crippled 使用菜刀 21.3 夹具
- `test/combat-s75-weapon-modes-ammo.test.mjs`：武器模式/弹药夹具
- `test/combat-s70-ai-equipment-loot.test.mjs`：AI 装备/战利品夹具

### 条件夹具

- `test/combat-r2-*.test.mjs / combat-r4-*.test.mjs`：玩家/AI 条件、伤口、弹药与抽签夹具
- `test/stage79-world-ui-parity.test.mjs`：条件 51/137/504/572/836 用于痕迹/悬浮/天气显示覆盖
- `test/stage80-battle-ui-parity.test.mjs`：debugWorldAddCondition/debugCreaturePatch/debugBattleSetPairSight 状态夹具
- `test/stage81-panels-ui-parity.test.mjs`：伤口/条件/物品/传送/补货/抽签/配方快速暂存/存读档夹具
- `test/stage84-save-migration.test.mjs`：条件 630、AI 模板 2 装备、伤口/包扎夹具用于构造富世界存档
- `test-infra/soak.mjs`：战斗/医疗/制作/商店使用夹具动作；移动/回合/搜寻/库存/存读档使用真实 UI 或正式入口

### 调试入口

- `window.__neoPort.debug*`：共 173 个调试 API（状态夹具、只读审计、事务故障注入、资源缓存、输入快照）；正式交互测试同时走真实鼠标/键盘/滚轮/存读档入口
- `test/stage83-input-window.test.mjs`：debugInputCancel 仅用于模拟输入中断；正式测试直接派发 pointercancel/blur 并走真实鼠标/触摸事件
- `test-infra/soak.mjs`：使用 debugCreatureSpawn/debugCombatTransactionBattleExit/debugCraftQuick/debugBarterBuy/debugDressWound 等夹具动作推进长流程

### 未支持范围

- W-08 结局屏 EndState 与结局音乐入口（未开始）— cueEnding01 已纳入资源清单，但结局屏未移植，无正式入口。
- W-09 大地图（M）、技能天赋、载具菜单按钮（未开始）— HUD 按钮可见但点击走 logUnimplemented 并记录未实现，不伪造功能。
- C-09 战斗进行中存档与未结算战斗队列（原子阻断）— 战斗中/未结算战斗入口原子拒绝且不写入部分存档。
- C-10 多 AI 全行动交换与部分特殊 AI 招式（如 90.39 等）（原子阻断）— 双 AI 目标/队列/死亡已有最小闭环，未支持 AI 动作整次回滚并记录原因。
- A-05 模板 2+ 复杂装备/护甲（原子阻断）— 缺失配置/复杂护甲组合原子阻断并给出原因。
- M-05 嵌物手术/CleanAndDress 等复杂医疗流程（原子阻断）— 通用条件计时可转换；手术界面与复杂流程未移植并明确阻断。
- E-03 未支持世界遭遇/未结算队列（原子阻断）— 阻止继续结算并明确提示，不消费唯一触发器。
- S-04 战斗/未结算状态存档阻断（原子阻断）— Battle/CombatPair 不持久化，原子阻断。
- S-05 原版 AS3/FlxSave 二进制共享对象格式互读（未开始）— 仅实现 Pixi 自有 JSON 存档格式，不声称读取原版 Flash 存档。

### 明确未支持范围（安全阻断或未开始）

- W-08 结局屏 EndState 与结局音乐入口：未开始 — cueEnding01 已纳入资源清单，但结局屏未移植，无正式入口。
- W-09 大地图（M）、技能天赋、载具菜单按钮：未开始 — HUD 按钮可见但点击走 logUnimplemented 并记录未实现，不伪造功能。
- C-09 战斗进行中存档与未结算战斗队列：原子阻断 — 战斗中/未结算战斗入口原子拒绝且不写入部分存档。
- C-10 多 AI 全行动交换与部分特殊 AI 招式（如 90.39 等）：原子阻断 — 双 AI 目标/队列/死亡已有最小闭环，未支持 AI 动作整次回滚并记录原因。
- A-05 模板 2+ 复杂装备/护甲：原子阻断 — 缺失配置/复杂护甲组合原子阻断并给出原因。
- M-05 嵌物手术/CleanAndDress 等复杂医疗流程：原子阻断 — 通用条件计时可转换；手术界面与复杂流程未移植并明确阻断。
- E-03 未支持世界遭遇/未结算队列：原子阻断 — 阻止继续结算并明确提示，不消费唯一触发器。
- S-04 战斗/未结算状态存档阻断：原子阻断 — Battle/CombatPair 不持久化，原子阻断。
- S-05 原版 AS3/FlxSave 二进制共享对象格式互读：未开始 — 仅实现 Pixi 自有 JSON 存档格式，不声称读取原版 Flash 存档。

## 6. 工作区状态报告

```
M tools/pixi-port/README.md
 M tools/pixi-port/game.html
 M tools/pixi-port/package.json
 M tools/pixi-port/src/crafting-panel.ts
 M tools/pixi-port/src/encounter.ts
 M tools/pixi-port/src/inventory-panel.ts
 M tools/pixi-port/src/main.ts
 M tools/pixi-port/src/menu.ts
 M tools/pixi-port/src/text.ts
 M tools/pixi-port/src/ui-kit.ts
 M tools/pixi-port/src/world-screen.ts
 M tools/pixi-port/src/world-session.ts
 M tools/pixi-port/test-fast/unit/ensure-build.mjs
 M tools/pixi-port/test-infra/BASELINE.md
 M tools/pixi-port/test-infra/build-unit.mjs
 M tools/pixi-port/test-infra/categories.json
 M tools/pixi-port/test-infra/run-shards.mjs
 M tools/pixi-port/test-infra/weights.json
 M tools/pixi-port/test/combat-r4-04-retreat-rng.test.mjs
 M tools/pixi-port/test/combat-save.test.mjs
 M tools/pixi-port/test/save-persistence-audit.test.mjs
 M tools/pixi-port/test/stage78-item-identification-description.test.mjs
 M tools/pixi-port/test/victory-helpers.mjs
 M tools/pixi-port/test/world-s65-map-rules.test.mjs
?? tools/pixi-port/COMBAT-NEXT-STAGES-PROMPT.md
?? tools/pixi-port/COMBAT-STAGES-19-30-FIX-R2.md
?? tools/pixi-port/COMBAT-STAGES-19-30-FIX-R3.md
?? tools/pixi-port/COMBAT-STAGES-19-30-FIX-R4.md
?? tools/pixi-port/COMBAT-STAGES-19-30-FIX-R5.md
?? tools/pixi-port/COMBAT-STAGES-19-30-FIX-R6.md
?? tools/pixi-port/COMBAT-STAGES-19-30-FIX.md
?? tools/pixi-port/COMBAT-STAGES-31-50-NEXT.md
?? tools/pixi-port/COMBAT-STAGES-37-39-41-47-50-CONTINUE.md
?? tools/pixi-port/PARITY-FINAL-REPORT.md
?? tools/pixi-port/PIXIPORT-STAGES-51-86-NEXT.md
?? tools/pixi-port/src/input.ts
?? tools/pixi-port/src/save-migration.ts
?? tools/pixi-port/test-infra/acceptance-results.json
?? tools/pixi-port/test-infra/parity-report.mjs
?? tools/pixi-port/test-infra/render-check.mjs
?? tools/pixi-port/test-infra/soak.mjs
?? tools/pixi-port/test/stage83-input-window.test.mjs
?? tools/pixi-port/test/stage84-save-migration.test.mjs
?? tools/pixi-port/test/unit-save-migration.test.mjs
```

阶段 83–86 的实现记录见 `PIXIPORT-STAGES-51-86-NEXT.md` 对应小节；测试基础设施登记见 `test-infra/BASELINE.md`、`test-infra/categories.json`、`test-infra/weights.json`、`test-infra/run-shards.mjs`。
