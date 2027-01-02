import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = resolve(root, '..', '..');
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const m = arg.match(/^--([^=]+)=(.*)$/);
    return m ? [m[1], m[2]] : [arg.replace(/^--/, ''), 'true'];
}));
const outPath = resolve(root, String(args.out ?? 'PARITY-FINAL-REPORT.md'));
const resultsPath = args.results ? resolve(root, String(args.results)) : null;
const soakDir = resolve(String(args['soak-dir'] ?? 'C:/Users/0/.capy/work'));

const STATUS = {
    done: '已移植',
    partial: '部分移植',
    blocked: '原子阻断',
    notStarted: '未开始',
};

const entries = [
    // 世界
    ['W-01', '世界', '加载页、DataHandler 资源加载/回退与主菜单/设置', 'Preloader.as、DataHandler.as、MenuState.as、GUIEscMenu.as', 'data/*.xml、img/*.png、assets/*', 'done', ['test/stage1.test.mjs', 'test/stage2.test.mjs', 'test/stage82-resources-audio.test.mjs'], '自然流程', '真实浏览器加载 2326 张图、字体/音效缓存与失败诊断。'],
    ['W-02', '世界', '新游戏技能/缺陷选择与开场遭遇 2→12→2117→2115', 'PlayState.as、GUIInventory.as(PANEL_SKILLS)、DM.as', 'data/encounters.xml、data/conditions.xml', 'done', ['test/stage2.test.mjs', 'test/stage3.test.mjs'], '自然流程', '真实点击选择 90.1 并推进到离开设施。'],
    ['W-03', '世界', '真实世界地图地形随机化、相机、HUD、探索/视野/天气/昼夜', 'PlayState.as、MapUtils.as、FlxHexmap.as、WeatherNode.as', 'data/maps.xml、data/hextypes.xml', 'done', ['test/stage4.test.mjs', 'test/world-s66-weather-visibility.test.mjs', 'test/stage79-world-ui-parity.test.mjs'], '自然流程', '与 map2.json 布局参考逐项对照。'],
    ['W-04', '世界', '相邻移动、非法移动、AP/奔跑/隐匿/侦查、回合与日期推进', 'PlayState.as、Player.as、Creature.as、FlxHexTile.as', 'data/gamevars.xml、data/encountertriggers.xml', 'done', ['test/stage4.test.mjs', 'test/world-s65-map-rules.test.mjs', 'test/world-s67-movement-route.test.mjs'], '自然流程', '移动成本/路线/自动行走与禁区规则均有真实地图点击证据。'],
    ['W-05', '世界', '普通世界事件目录、剧情遭遇、触发器优先级与唯一触发器', 'PlayState.as、Encounter.as、EncounterTrigger.as、DM.as', 'data/encounters.xml、data/encountertriggers.xml', 'done', ['test/world-s62-story-encounters.test.mjs', 'test/world-s64-trigger-priority.test.mjs', 'test/world-story-encounter.test.mjs', 'test/world-encounter-queue.test.mjs'], '自然流程', '未支持世界遭遇仍原子阻断并明确提示。'],
    ['W-06', '世界', '搜寻系统完整分支（42/69/类型 1/预览/工具/事故/保底）', 'PlayState.as、GUIInventory.as、Encounter.as', 'data/encounters.xml、data/itemtypes.xml', 'done', ['test/stage6.test.mjs', 'test/world-s63-scavenge-branches.test.mjs'], '自然流程', '真实搜寻面板与 E 键入口。'],
    ['W-07', '世界', '营地、睡眠/休息与 DMRUNNING 时间推进', 'PlayState.as、ItemCamp.as、Creature.as、DM.as', 'data/camptypes.xml', 'done', ['test/stage9.test.mjs', 'test/combat-s59-sleep-wake.test.mjs'], '自然流程', '营地惰性生成、睡眠惊醒与逐时循环。'],
    ['W-08', '世界', '结局屏 EndState 与结局音乐入口', 'EndState.as', 'data/encounters.xml', 'notStarted', [], '未支持范围', 'cueEnding01 已纳入资源清单，但结局屏未移植，无正式入口。'],
    ['W-09', '世界', '大地图（M）、技能天赋、载具菜单按钮', 'PlayState.as、GUIMapScreen.as、GUIVehicle*.as', 'img/btn_main_map.png、btn_inv_menu_vehicle.png', 'notStarted', ['test/stage4.test.mjs'], '未支持范围', 'HUD 按钮可见但点击走 logUnimplemented 并记录未实现，不伪造功能。'],
    ['W-10', '世界', 'AI 专属 1399 等边缘遭遇分流', 'DM.as、AICreature.as', 'data/encounters.xml', 'partial', ['test/combat-s55-post-combat-encounters.test.mjs', 'test/world-s72-ai-encounters.test.mjs'], '自然流程', '复用真实剧情面板处理，未新增独立 AI 专属响应器。'],

    // 战斗
    ['C-01', '战斗', '战斗预检、只读审计与公式/命中/掩体/距离预览', 'Battle.as、CombatPair.as、GUIBattleScreen.as', 'data/battlemoves.xml、data/attackmodes.xml', 'done', ['test/combat-preflight.test.mjs', 'test/stage80-battle-ui-parity.test.mjs', 'test/unit-combat-check.test.mjs'], '自然流程', '预览零 RNG、零世界变更。'],
    ['C-02', '战斗', '自然武器、起始装备来源与装备生成随机流 parity', 'Creature.as、EquipBestWeapon、GUIInventory.as', 'data/itemtypes.xml、data/creatures.xml', 'done', ['test/combat-s51-starting-equipment.test.mjs', 'test/combat-s52-loot-rng.test.mjs', 'test/combat-s53-natural-weapon-entry.test.mjs', 'test/combat-s54-natural-victory.test.mjs'], '自然流程', '阶段 54 以自然技能/缺陷/起始装备固定种子 2026 取得自然胜利；部分旧回归仍保留明确武器夹具。'],
    ['C-03', '战斗', '同格接触/战斗创建、Battle/CombatPair 与行动交换', 'Battle.as、CombatPair.as、BattleActor', 'data/battlemoves.xml', 'done', ['test/combat-end-to-end.test.mjs', 'test/combat-natural-contact.test.mjs', 'test/combat-round-loop.test.mjs', 'test/combat-exchange-order.test.mjs'], '自然流程', '事务 RNG 与完整回滚有固定种子证据。'],
    ['C-04', '战斗', '玩家/AI 攻击、伤口/条件、武器耐久与弹药', 'CombatPair.CheckAttack、Creature.CauseWound、BattleActor', 'data/battlemoves.xml、data/conditions.xml、data/itemtypes.xml', 'done', ['test/combat-actor.test.mjs', 'test/combat-ai-attack.test.mjs', 'test/combat-player-attack.test.mjs', 'test/combat-s75-weapon-modes-ammo.test.mjs'], '自然流程', '武器模式/弹药与充能同步；部分测试使用武器/条件夹具。'],
    ['C-05', '战斗', '接近/后退/撤退移动与落点遭遇', 'Battle.as、Creature.as(ExitBattle)、PlayState.as', 'data/battlemoves.xml、data/encountertriggers.xml', 'done', ['test/combat-movement.test.mjs', 'test/combat-r2-contact.test.mjs', 'test/combat-r4-03-retreat-landing.test.mjs', 'test/combat-r6-03-retreat-clock.test.mjs'], '自然流程', '超过 60 秒撤退失败重试与计时器已覆盖。'],
    ['C-06', '战斗', 'AI 死亡/尸体/掉落、玩家死亡/GameOver 与战后队列', 'Battle.as、Creature.KillCreature、PlayState.CheckPlayerDeath、EndGame', 'data/treasuretable.xml、data/encounters.xml', 'done', ['test/combat-ai-death.test.mjs', 'test/combat-player-death.test.mjs', 'test/combat-s55-post-combat-encounters.test.mjs', 'test/combat-s56-reward-ownership.test.mjs', 'test/combat-s70-ai-equipment-loot.test.mjs'], '自然流程', '尸体 treasure/掉落/GameOver 删除 nsSGv1 存档；部分步骤使用条件/伤口夹具。'],
    ['C-07', '战斗', '战斗奖励、阵营声望、特殊条件（Trip/KnockDown/Cover/Threat）', 'Battle.HandleCombatResponse、Creature.ChangeFactionRep', 'data/conditions.xml、data/battlemoves.xml', 'done', ['test/combat-special-conditions.test.mjs', 'test/combat-r7-rewards-camps.test.mjs', 'test/combat-r7-normal-victory.test.mjs', 'test/combat-r7-death-audit-consistency.test.mjs'], '自然流程', '未知字段/效果继续原子阻断。'],
    ['C-08', '战斗', '战斗 UI 面板：双方信息、行动顺序、命中预览、键盘/按钮/返回地图', 'GUIBattleScreen.as、Battle.as、PlayState.as', 'data/battlemoves.xml、generated/gui-values.json', 'done', ['test/stage80-battle-ui-parity.test.mjs', 'test/combat-ui.test.mjs', 'test/combat-debug-panel.test.mjs'], '自然流程', '真实鼠标/键盘/按钮跨帧/禁用拒绝/结束返回地图；像素级原版 HUD 仍部分移植（见 U-07）。'],
    ['C-09', '战斗', '战斗进行中存档与未结算战斗队列', 'PlayState.as、DataHandler.SaveGame', '无', 'blocked', ['test/combat-save.test.mjs', 'test/save-persistence-audit.test.mjs'], '未支持范围', '战斗中/未结算战斗入口原子拒绝且不写入部分存档。'],
    ['C-10', '战斗', '多 AI 全行动交换与部分特殊 AI 招式（如 90.39 等）', 'Battle.as、AICreature.as', 'data/battlemoves.xml', 'blocked', ['test/combat-r3-default-seed-sweep.test.mjs', 'test/combat-r6-02-ai-moves.test.mjs', 'test/combat-r7-death-queue.test.mjs', 'test/combat-s73-multi-ai-queue.test.mjs'], '未支持范围', '双 AI 目标/队列/死亡已有最小闭环，未支持 AI 动作整次回滚并记录原因。'],
    ['C-11', '战斗', '原版像素级战斗 HUD（GUIBattlePanel 左右面板、sprHex、复合精灵、原版图像按钮）', 'GUIBattleScreen.as', 'img/GUIBattlePanel_1360.png 等', 'partial', ['test/stage80-battle-ui-parity.test.mjs'], '部分移植', '以结构化 screen/screenLayout 与面板按钮暴露，不替换既有自定义战斗面板像素布局。'],

    // AI
    ['A-01', 'AI', 'AI 生成/模板/自然装备实例化', 'Creature.as、AICreature.as、DM.as', 'data/creatures.xml、data/itemtypes.xml', 'done', ['test/creature-ai.test.mjs', 'test/combat-ai-equipment.test.mjs', 'test/unit-creature-equipment.test.mjs'], '自然流程', '模板 1 真实装备/容器/耐久与 EquipBestWeapon。'],
    ['A-02', 'AI', 'AI 目标选择、路径、阻挡与痕迹衰减', 'AICreature.as、FlxHexmap.as', 'data/creatures.xml、data/maps.xml', 'done', ['test/creature-s68-ai-targeting.test.mjs', 'test/creature-s69-path-blocking.test.mjs', 'test/creature-ai.test.mjs'], '自然流程', '固定随机流与移动消耗有证据。'],
    ['A-03', 'AI', 'AI 伤口、医疗、状态、条件计时与死亡结算', 'Creature.as、AIWound、Condition', 'data/conditions.xml', 'done', ['test/combat-s71-ai-wounds-medical.test.mjs', 'test/combat-ai-wound.test.mjs', 'test/combat-ai-death.test.mjs'], '自然流程', '含部分伤口/条件夹具用于精确覆盖。'],
    ['A-04', 'AI', 'AI 遭遇与非战斗分流、多 AI 交互/阵营', 'AICreature.as、DM.as、Battle.as', 'data/encounters.xml', 'done', ['test/world-s72-ai-encounters.test.mjs', 'test/combat-multi-ai.test.mjs', 'test/combat-s73-multi-ai-queue.test.mjs'], '自然流程', '同阵营 ExchangeFactionInfo 与异阵营目标评分已覆盖。'],
    ['A-05', 'AI', '模板 2+ 复杂装备/护甲', 'AICreature.as、Creature.as', 'data/creatures.xml、data/itemtypes.xml', 'blocked', ['test/combat-s70-ai-equipment-loot.test.mjs'], '未支持范围', '缺失配置/复杂护甲组合原子阻断并给出原因。'],
    ['A-06', 'AI', 'AI 首领名称后缀与地形格侦查临时显形', 'AICreature.as、PlayState.as', '无', 'partial', ['test/stage79-world-ui-parity.test.mjs'], '部分移植', '保留 m_fLeader 排序值；未建模布尔领袖状态与 m_bVisibleBefore 流程。'],

    // 医疗
    ['M-01', '医疗', '17 部位伤口模型、条件阈值、感染/出血/愈合/疼痛', 'Creature.as、GUIInventoryWound.as', 'data/conditions.xml、generated/wound-slots.json', 'done', ['test/stage5.test.mjs', 'test/combat-s57-wound-audit.test.mjs', 'test/combat-condition-effects.test.mjs'], '自然流程', '初始伤口与 1 小时数值逐位对照。'],
    ['M-02', '医疗', '医疗固定物/包扎/夹板/用药与原子回滚', 'GUIInventory.as、Creature.UseItem、Wound', 'data/itemtypes.xml、data/conditions.xml', 'done', ['test/medical-fixation.test.mjs', 'test/combat-s58-medical-panel.test.mjs', 'test/stage5.test.mjs'], '自然流程', '穿卸/清洗/消毒/口服严格分离，死亡安全阻断。'],
    ['M-03', '医疗', '饥饿、口渴、睡眠/惊醒与消耗品', 'Creature.as、Player.as、Condition', 'data/conditions.xml、data/itemtypes.xml', 'done', ['test/combat-s59-sleep-wake.test.mjs', 'test/combat-s60-food-water-consumables.test.mjs', 'test/stage9.test.mjs'], '自然流程', '逐时条件队列与消耗品效果。'],
    ['M-04', '医疗', '死亡原因、致命条件与 GameOver 细节', 'Creature.KillCreature、Player.CheckPlayerDeath、EndGame', 'data/conditions.xml', 'done', ['test/combat-s61-death-causes.test.mjs', 'test/combat-player-death.test.mjs'], '自然流程', '致命条件/血归零进入 GameOver，部分用夹具准备状态。'],
    ['M-05', '医疗', '嵌物手术/CleanAndDress 等复杂医疗流程', 'Creature.as、GUIInventory.as', 'data/conditions.xml', 'blocked', ['test/medical-fixation.test.mjs'], '未支持范围', '通用条件计时可转换；手术界面与复杂流程未移植并明确阻断。'],

    // 物品
    ['I-01', '物品', '独立 ItemInstance、容器/装备槽/地面容量与不变量', 'GUIInventory.as、Inventory、Item', 'data/itemtypes.xml、generated/image-sizes.json', 'done', ['test/stage5.test.mjs', 'test/stage74-inventory-stacking-containers.test.mjs', 'test/inventory-invariants.test.mjs'], '自然流程', '拖放/穿卸/交换/整理/右键/双击；不变量持续校验。'],
    ['I-02', '物品', '战利品生成、堆叠批次、识别与描述', 'TreasureGroup.GenerateTreasure、Item', 'data/treasuretable.xml、data/itemtypes.xml', 'done', ['test/stage6.test.mjs', 'test/stage74-inventory-stacking-containers.test.mjs', 'test/stage78-item-identification-description.test.mjs', 'test/unit-loot-rng.test.mjs'], '自然流程', '宝物表/容器内容物/磨损/堆叠/识别状态与描述一致性校验。'],
    ['I-03', '物品', '制作/配方/工具耐久/部件/失败回滚', 'Recipe.as、Ingredient.as、GUIInventory(PANEL_CRAFT)', 'data/itemtypes.xml、data/recipes', 'done', ['test/stage76-crafting-recipes-tools.test.mjs', 'test/stage81-panels-ui-parity.test.mjs'], '自然流程', '材料池含随身/地面/营地/技能/虚拟阳光；工具磨损/放电与原子拒绝。'],
    ['I-04', '物品', '商店补货、定价、买卖与归属', 'Shop/Restock、GUIInventory barter', 'data/treasuretable.xml、data/itemtypes.xml', 'done', ['test/stage77-shop-pricing-restock.test.mjs', 'test/stage81-panels-ui-parity.test.mjs'], '自然流程', '真实商店面板双击买卖只提交一次；补货随机流固定种子对照。'],
    ['I-05', '物品', '武器模式/弹药/充能展示与消耗', 'Item、AttackMode、BattleActor', 'data/attackmodes.xml、data/itemtypes.xml', 'done', ['test/combat-s75-weapon-modes-ammo.test.mjs', 'test/combat-equipment.test.mjs'], '自然流程', 'HUD O/L 切换与弹药可核对；部分使用武器夹具。'],
    ['I-06', '物品', '右键上下文菜单 Use/Take/Craft', 'GUIInventory.as:1095-1130', 'img/btn_context_use_up.png、btn_context_take_up.png', 'partial', ['test/stage5.test.mjs', 'test/stage81-panels-ui-parity.test.mjs'], '部分移植', 'Delete/Pad 等右键项未实现，不伪造。'],
    ['I-07', '物品', '手动拖拽堆叠合并/拆分/旋转 UI', 'GUIInventory.as', 'data/itemtypes.xml', 'partial', ['test/stage74-inventory-stacking-containers.test.mjs'], '部分移植', '调试 API 可合并/拆分/旋转；手动拖拽合并仍为独立实例同位置堆叠。'],

    // 遭遇
    ['E-01', '遭遇', '通用遭遇引擎、响应规则与物品/技能响应池', 'Encounter.as、PlayerResponse.Validate、HandleResponse', 'data/encounters.xml', 'done', ['test/stage3.test.mjs', 'test/stage6.test.mjs', 'test/world-encounter-queue.test.mjs'], '自然流程', '真实画布点击与确认，双击保护。'],
    ['E-02', '遭遇', '普通世界事件目录与搜寻遭遇分支', 'Encounter.as、PlayState.as、DM.as', 'data/encounters.xml', 'done', ['test/world-s62-story-encounters.test.mjs', 'test/world-s63-scavenge-branches.test.mjs'], '自然流程', '事件 67 等唯一触发器与搜寻中间事件。'],
    ['E-03', '遭遇', '未支持世界遭遇/未结算队列', 'DM.as、PlayState.as', 'data/encounters.xml', 'blocked', ['test/world-encounter-queue.test.mjs', 'test/stage4.test.mjs'], '未支持范围', '阻止继续结算并明确提示，不消费唯一触发器。'],

    // 存档
    ['S-01', '存档', '非战斗存档/读档、完整字段校验与事务回滚', 'DataHandler.SaveGame/FlxSave', 'localStorage nsSGv1', 'done', ['test/combat-save.test.mjs', 'test/save-restore-exploration.test.mjs', 'test/save-restore-metadata.test.mjs', 'test/save-restore-r2-validation.test.mjs', 'test/save-persistence-audit.test.mjs'], '自然流程', '读档不重放攻击/掉落/时间；故障注入完整回滚。'],
    ['S-02', '存档', '存档版本 v2、v1 历史样本迁移、默认值与未知字段保留', 'Pixi 移植新增（无 AS3 对应）', 'nsSGv1 objSG portSaveVersion 2', 'done', ['test/stage84-save-migration.test.mjs', 'test/unit-save-migration.test.mjs'], '自然流程', '三个历史样本加载→迁移→再保存→刷新验证；未知顶层/meta/map/snapshot 字段保留。'],
    ['S-03', '存档', '损坏 JSON、非法父子引用、未结算队列与迁移失败回滚', 'DataHandler.LoadGame/FlxSave', 'nsSGv1 objSG', 'done', ['test/stage84-save-migration.test.mjs', 'test/save-persistence-audit.test.mjs', 'test/save-restore-r3-validation.test.mjs'], '自然流程', '拒绝时世界与存档字节不变，随后有效存档仍可恢复。'],
    ['S-04', '存档', '战斗/未结算状态存档阻断', 'DataHandler.SaveGame', 'nsSGv1', 'blocked', ['test/combat-save.test.mjs'], '未支持范围', 'Battle/CombatPair 不持久化，原子阻断。'],
    ['S-05', '存档', '原版 AS3/FlxSave 二进制共享对象格式互读', 'FlxSave.as', '原版 .sol/共享对象', 'notStarted', [], '未支持范围', '仅实现 Pixi 自有 JSON 存档格式，不声称读取原版 Flash 存档。'],

    // UI
    ['U-01', 'UI', '主菜单/技能屏/结束屏布局与交互', 'MenuState.as、GUIEscMenu.as、GameOverState.as', 'tools/layout/samples-fixed/menu.json', 'done', ['test/stage1.test.mjs', 'test/stage2.test.mjs', 'test/stage82-resources-audio.test.mjs'], '自然流程', '菜单按钮/设置/帮助/制作组/音量/存档检测。'],
    ['U-02', 'UI', '世界 HUD、状态条、消息窗滚动、地图图标、悬浮与攻击面板', 'PlayState.as、GUITintBar.as、GUIMessageWindow.as、FlxHexmap.as', 'tools/layout/samples-fixed/map2.json', 'done', ['test/stage79-world-ui-parity.test.mjs', 'test/stage4.test.mjs'], '自然流程', 'map2 布局逐项对照与真实画布像素。'],
    ['U-03', 'UI', '遭遇/库存/健康/营地/制作/商店面板统一打开关闭、输入阻断与防重复事务', 'GUIInventory.as、PlayState.KeyHandler', 'tools/layout/samples-fixed/bag.json、body.json、craft.json', 'done', ['test/stage81-panels-ui-parity.test.mjs', 'test/stage80-battle-ui-parity.test.mjs'], '自然流程', '重复点击/滚轮/双击/拖拽与存读档刷新一致性。'],
    ['U-04', 'UI', '音效/音乐/环境循环、资源缓存与失败诊断', 'NEOScavengerSounds.as、FlxSound.as、WeatherNode.as', 'assets/*.mp3、generated/resources.json', 'done', ['test/stage82-resources-audio.test.mjs'], '自然流程', '冷/热缓存、失败诊断、刷新与长流程内存有界；GameOver 音乐入口已接通。'],
    ['U-05', 'UI', '探索音乐调度（cueDMCTrack*/cueExploreTrack*）', 'PlayState.UpdateMusic', 'assets/*.mp3', 'partial', ['test/stage82-resources-audio.test.mjs'], '部分移植', '清单已纳入，但需要原版随机游标，阶段 82 未接入以免改变既有随机流。'],
    ['U-06', 'UI', '像素级原版界面复刻（部分面板）', 'GUIInventory/GUIBattleScreen 像素资源', 'img/*.png', 'partial', ['test/stage79-world-ui-parity.test.mjs', 'test/stage80-battle-ui-parity.test.mjs', 'test/stage81-panels-ui-parity.test.mjs'], '部分移植', '布局/图像/尺寸/坐标与参考一致，部分面板为结构化重绘而非逐像素复刻。'],

    // 输入与窗口
    ['N-01', '输入与窗口', '鼠标/键盘/滚轮输入与坐标换算', 'PlayState.KeyHandler、FlxG.mouse', '无', 'done', ['test/stage79-world-ui-parity.test.mjs', 'test/stage80-battle-ui-parity.test.mjs', 'test/stage81-panels-ui-parity.test.mjs'], '自然流程', '所有屏幕统一 clientToLogical 换算。'],
    ['N-02', '输入与窗口', '窗口缩放/letterbox、高 DPI、触摸模拟与输入中断恢复', 'FlxGame 1360x768 缩放（原版仅固定分辨率）', 'game.html', 'done', ['test/stage83-input-window.test.mjs'], '自然流程', '固定/缩放/竖屏/高 DPI/触摸/pointercancel/blur 覆盖；缩放不改变地图格与拖拽目标。'],
    ['N-03', '输入与窗口', '实体触控手势与多指缩放', '无（浏览器移植扩展）', 'game.html', 'partial', ['test/stage83-input-window.test.mjs'], '部分移植', '单指点击/拖拽可用，次指针被拒绝；未实现双指缩放等手势。'],

    // 性能与稳定
    ['P-01', '性能与稳定', '30 分钟自动探索/战斗/搜寻/医疗/制作/交易/存档循环', '无（移植验收工具）', 'test-infra/soak.mjs', 'done', ['test-infra/soak.mjs'], '混合流程', '记录事件数、回合数、随机游标、存档摘要、页面错误、监听器与堆趋势；正式动作与夹具动作在报告中分开。'],
    ['P-02', '性能与稳定', '至少三次独立 soak 运行结果', '无', 'test-infra/soak.mjs', 'done', ['test-infra/soak.mjs'], '混合流程', '三次独立进程/种子运行，结果见本报告第 4 节。'],
    ['P-03', '性能与稳定', 'AS3 逐项 parity 总验收与证据清单', '全部 src/*.as', 'data/*.xml、img/*.png', 'done', ['test-infra/parity-report.mjs'], '验收报告', '本报告由脚本生成，校验每条证据测试文件存在。'],
];

const counts = (() => {
    const list = (dir, pred) => existsSync(dir) ? readdirSync(dir).filter(pred) : [];
    const srcAs = list(resolve(repoRoot, 'src'), (n) => n.endsWith('.as'));
    const dataXml = list(resolve(repoRoot, 'data'), (n) => n.endsWith('.xml'));
    const imgPng = list(resolve(repoRoot, 'img'), (n) => n.endsWith('.png'));
    const tsFiles = list(resolve(root, 'src'), (n) => n.endsWith('.ts'));
    const testFiles = list(resolve(root, 'test'), (n) => n.endsWith('.test.mjs'));
    let testCases = 0;
    for (const file of testFiles) {
        const text = readFileSync(resolve(root, 'test', file), 'utf8');
        testCases += (text.match(/(?:^|\n)\s*test\s*\(/g) ?? []).length;
    }
    const mainTs = readFileSync(resolve(root, 'src/main.ts'), 'utf8');
    const debugApi = new Set(mainTs.match(/\bdebug[A-Z][A-Za-z0-9]+:/g) ?? []).size;
    return {
        as3Files: srcAs.length, dataXml: dataXml.length, imgPng: imgPng.length,
        tsFiles: tsFiles.length, testFiles: testFiles.length, testCases, debugApi,
    };
})();

const missingEvidence = [];
for (const entry of entries) {
    for (const ev of entry[6]) {
        const full = resolve(root, ev);
        if (!existsSync(full)) missingEvidence.push(`${entry[0]} → ${ev}`);
    }
}

const results = resultsPath && existsSync(resultsPath) ? JSON.parse(readFileSync(resultsPath, 'utf8')) : null;
const soakResults = [];
if (existsSync(soakDir)) {
    for (const name of readdirSync(soakDir).filter((n) => /^soak-run-\d+\.json$/.test(n)).sort()) {
        try {
            const parsed = JSON.parse(readFileSync(resolve(soakDir, name), 'utf8'));
            for (const run of parsed.results ?? []) soakResults.push({ file: name, ...run });
        } catch { /* ignore malformed soak file */ }
    }
}

let gitStatus = '';
let gitHead = '';
try {
    gitHead = execFileSync('git', ['log', '-1', '--oneline'], { cwd: repoRoot, encoding: 'utf8' }).trim();
    gitStatus = execFileSync('git', ['status', '--short', '--', 'tools/pixi-port'], { cwd: repoRoot, encoding: 'utf8' }).trim();
} catch { /* git optional */ }

const flowGroups = {
    '自然流程': entries.filter((e) => e[7] === '自然流程'),
    '武器夹具': [
        ['test/combat-r4-06-victory-loot-save.test.mjs', 'R4-06 保留菜刀 21.3 武器 + 双方条件 25 夹具，不冒充自然胜利（阶段 54 已另证自然胜利）'],
        ['test/long-flow-r7.test.mjs', 'flow2 与 stage-crippled 使用菜刀 21.3 夹具'],
        ['test/combat-s75-weapon-modes-ammo.test.mjs', '武器模式/弹药夹具'],
        ['test/combat-s70-ai-equipment-loot.test.mjs', 'AI 装备/战利品夹具'],
    ],
    '条件夹具': [
        ['test/combat-r2-*.test.mjs / combat-r4-*.test.mjs', '玩家/AI 条件、伤口、弹药与抽签夹具'],
        ['test/stage79-world-ui-parity.test.mjs', '条件 51/137/504/572/836 用于痕迹/悬浮/天气显示覆盖'],
        ['test/stage80-battle-ui-parity.test.mjs', 'debugWorldAddCondition/debugCreaturePatch/debugBattleSetPairSight 状态夹具'],
        ['test/stage81-panels-ui-parity.test.mjs', '伤口/条件/物品/传送/补货/抽签/配方快速暂存/存读档夹具'],
        ['test/stage84-save-migration.test.mjs', '条件 630、AI 模板 2 装备、伤口/包扎夹具用于构造富世界存档'],
        ['test-infra/soak.mjs', '战斗/医疗/制作/商店使用夹具动作；移动/回合/搜寻/库存/存读档使用真实 UI 或正式入口'],
    ],
    '调试入口': [
        ['window.__neoPort.debug*', `共 ${counts.debugApi} 个调试 API（状态夹具、只读审计、事务故障注入、资源缓存、输入快照）；正式交互测试同时走真实鼠标/键盘/滚轮/存读档入口`],
        ['test/stage83-input-window.test.mjs', 'debugInputCancel 仅用于模拟输入中断；正式测试直接派发 pointercancel/blur 并走真实鼠标/触摸事件'],
        ['test-infra/soak.mjs', '使用 debugCreatureSpawn/debugCombatTransactionBattleExit/debugCraftQuick/debugBarterBuy/debugDressWound 等夹具动作推进长流程'],
    ],
    '未支持范围': entries.filter((e) => e[5] === 'blocked' || e[5] === 'notStarted'),
};

function statusCell(status) {
    return `**${STATUS[status]}**`;
}

const lines = [];
lines.push('# Pixi 移植 AS3 逐项 parity 总验收报告（阶段 86）');
lines.push('');
lines.push(`- 生成时间：${new Date().toISOString()}`);
lines.push(`- 生成脚本：\`test-infra/parity-report.mjs\`（重新运行：\`node test-infra/parity-report.mjs --results=test-infra/acceptance-results.json --out=PARITY-FINAL-REPORT.md\`）`);
lines.push(`- 仓库基线：\`${gitHead || 'unknown'}\``);
lines.push('');
lines.push('## 1. 盘点范围与规模');
lines.push('');
lines.push('| 项目 | 数量 | 说明 |');
lines.push('|---|---:|---|');
lines.push(`| AS3 源文件（src/*.as） | ${counts.as3Files} | 反推原版游戏类 + Flixel 引擎 + 桩 |`);
lines.push(`| 数据 XML（data/*.xml） | ${counts.dataXml} | 物品/条件/遭遇/地图/配方/战斗招式等 |`);
lines.push(`| 图片资源（img/*.png） | ${counts.imgPng} | 含 x2_ 高清版 |`);
lines.push(`| Pixi 移植 TS 模块（src/*.ts） | ${counts.tsFiles} | 世界/战斗/AI/医疗/物品/遭遇/存档/UI/输入/资源 |`);
lines.push(`| 测试文件（test/*.test.mjs） | ${counts.testFiles} | 浏览器 + 纯 Node 单元测试 |`);
lines.push(`| 测试用例（静态计数） | ${counts.testCases} | 以 \`node --test\` 运行结果为准 |`);
lines.push(`| 调试 API（__neoPort.debug*） | ${counts.debugApi} | 状态夹具/只读审计/故障注入/输入快照 |`);
lines.push('');
lines.push('## 2. 逐项 parity 清单');
lines.push('');
lines.push('状态定义：**已移植**（正式入口 + 测试证据）、**部分移植**（主路径可用但有明确边界）、**原子阻断**（命中未支持分支时拒绝并回滚，不产生部分状态）、**未开始**（无实现）。');
lines.push('');
const categories = [...new Set(entries.map((e) => e[1]))];
for (const category of categories) {
    const list = entries.filter((e) => e[1] === category);
    lines.push(`### ${category}（${list.length} 项）`);
    lines.push('');
    lines.push('| ID | 功能项 | 原版依据（AS3/XML/资源） | 状态 | 证据测试 | 流程类型 | 说明 |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const e of list) {
        const evidence = e[6].length ? e[6].map((t) => '`' + t + '`').join('<br>') : '—';
        lines.push(`| ${e[0]} | ${e[2]} | ${e[3]}；${e[4]} | ${statusCell(e[5])} | ${evidence} | ${e[7]} | ${e[8]} |`);
    }
    lines.push('');
}
const statusTotals = Object.keys(STATUS).map((key) => `${STATUS[key]} ${entries.filter((e) => e[5] === key).length} 项`).join('，');
lines.push(`**状态汇总**：共 ${entries.length} 项：${statusTotals}。`);
if (missingEvidence.length) {
    lines.push('');
    lines.push(`> ⚠ 证据文件缺失：${missingEvidence.join('；')}`);
}
lines.push('');
lines.push('## 3. 验收门禁与结果');
lines.push('');
if (results) {
    lines.push('| 门禁 | 命令 | 结果 | 耗时 | 证据 |');
    lines.push('|---|---|---|---|---|');
    for (const gate of results.gates ?? []) {
        lines.push(`| ${gate.name} | \`${gate.command}\` | ${gate.result} | ${gate.duration ?? '—'} | ${gate.evidence ?? '—'} |`);
    }
    lines.push('');
    if (results.render) {
        lines.push('### 真实渲染与截图对照');
        lines.push('');
        lines.push(results.render.summary);
        lines.push('');
        for (const shot of results.render.shots ?? []) {
            lines.push(`- ${shot.name}：${shot.path}（${shot.width}x${shot.height}，非黑像素 ${shot.nonBlackRatio}，唯一颜色 ${shot.uniqueColors}，参考 ${shot.reference}，元素对照 ${shot.layoutMatch ?? '—'}）`);
        }
        lines.push('');
    }
    if (results.rng) {
        lines.push('### 随机流摘要');
        lines.push('');
        lines.push(results.rng);
        lines.push('');
    }
} else {
    lines.push('（未提供 `--results=acceptance-results.json`：门禁结果待填入。）');
    lines.push('');
}
lines.push('## 4. 长流程 soak 结果（30 分钟 × 独立运行）');
lines.push('');
if (soakResults.length) {
    lines.push('| 运行 | 种子 | 时长(s) | 周期 | 事件 | 动作计数 | 动作错误 | 页面错误 | 未处理 Promise | 随机游标 | 存档字节 | 存档 SHA-256（前 16 位） | 堆增长 | 监听器(首→末) | 最终世界摘要 |');
    lines.push('|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---|---:|---|---|');
    for (const r of soakResults) {
        const listeners = r.listeners?.first && r.listeners?.last
            ? `win ${r.listeners.first.window}→${r.listeners.last.window} / doc ${r.listeners.first.document}→${r.listeners.last.document} / canvas ${r.listeners.first.canvas}→${r.listeners.last.canvas}`
            : '—';
        const fw = r.finalWorld ?? {};
        const worldText = `hex ${fw.hex?.x},${fw.hex?.y}；turns ${fw.turns}；date ${fw.date?.year}-${fw.date?.month}-${fw.date?.day} ${fw.date?.hour}h；AP ${fw.ap}；money ${fw.money}；items ${fw.inventoryItems}；ground ${fw.groundItems}；creatures ${fw.creatures}；battle ${fw.battle ? 'yes' : 'no'}；blocked ${fw.blocked ?? 'none'}；messages ${fw.messages}`;
        const digest = r.saveDigest ? r.saveDigest.slice(0, 16) : '—';
        const heapMb = r.heap?.growthBytes != null ? (r.heap.growthBytes / 1048576).toFixed(2) + ' MB' : '—';
        const runLabel = r.file?.match(/^soak-run-(\d+)\.json$/)?.[1] ?? r.run;
        lines.push(`| ${runLabel} | ${r.seed} | ${r.durationSeconds} | ${r.cycles} | ${r.events} | ${JSON.stringify(r.actionCounts)} | ${r.actionErrors?.length ?? 0} | ${r.pageErrors?.length ?? 0} | ${r.unhandledRejections?.length ?? 0} | ${r.rngCursor} | ${r.saveBytes ?? '—'} | ${digest} | ${heapMb} | ${listeners} | ${worldText} |`);
    }
    lines.push('');
    const all = soakResults;
    const totalErrors = all.reduce((n, r) => n + (r.actionErrors?.length ?? 0) + (r.pageErrors?.length ?? 0) + (r.unhandledRejections?.length ?? 0), 0);
    lines.push(`- 运行次数：${all.length}；总事件数：${all.reduce((n, r) => n + r.events, 0)}；总动作错误+页面错误+未处理 Promise：${totalErrors}。`);
    const listenerStable = all.every((r) => JSON.stringify(r.listeners?.first) === JSON.stringify(r.listeners?.last));
    lines.push(`- 监听器首末一致：${listenerStable ? '是（window/document/canvas 无持续增长）' : '否（详见各运行结果）'}。`);
    const skipped = all.flatMap((r) => r.skipped ?? []);
    lines.push(`- 跳过项（非错误）：${skipped.length ? [...new Set(skipped)].join('；') : '无'}。`);
    lines.push('- 夹具说明：soak 中移动/回合/搜寻/库存/存读档走正式 UI 或正式入口；战斗/医疗/制作/商店使用调试夹具准备状态与推进（见第 5 节），因此 soak 是稳定性/内存证据，不替代自然流程专项测试。');
    lines.push('');
} else {
    lines.push('（未找到 `soak-run-*.json` 结果文件。）');
    lines.push('');
}
lines.push('## 5. 流程证据分层');
lines.push('');
for (const [title, items] of Object.entries(flowGroups)) {
    lines.push(`### ${title}`);
    lines.push('');
    if (items.length && Array.isArray(items[0]) && items[0].length === 2) {
        for (const [a, b] of items) lines.push(`- \`${a}\`：${b}`);
    } else {
        for (const e of items) lines.push(`- ${e[0]} ${e[2]}（${STATUS[e[5]]}）— ${e[8]}`);
    }
    lines.push('');
}
lines.push('### 明确未支持范围（安全阻断或未开始）');
lines.push('');
for (const e of entries.filter((x) => x[5] === 'blocked' || x[5] === 'notStarted')) {
    lines.push(`- ${e[0]} ${e[2]}：${STATUS[e[5]]} — ${e[8]}`);
}
lines.push('');
lines.push('## 6. 工作区状态报告');
lines.push('');
lines.push('```');
lines.push(gitStatus || '(clean)');
lines.push('```');
lines.push('');
lines.push('阶段 83–86 的实现记录见 `PIXIPORT-STAGES-51-86-NEXT.md` 对应小节；测试基础设施登记见 `test-infra/BASELINE.md`、`test-infra/categories.json`、`test-infra/weights.json`、`test-infra/run-shards.mjs`。');
lines.push('');

writeFileSync(outPath, lines.join('\n'), 'utf8');
process.stdout.write(`wrote ${outPath} (${entries.length} entries, ${soakResults.length} soak runs, missing evidence ${missingEvidence.length})\n`);
if (missingEvidence.length) process.exitCode = 1;
