# V2-08 等价迁移 Backlog

基线：3f7edebb，121 文件 / 464 项，full4 原始日志合计 6430s（legacy=1，6 workers）。
已从浏览器等价迁移 3 文件 / 11 项（基线耗时 515s）；原纯 Node 9 文件 / 36 项；剩余 109 文件 / 417 项（基线耗时 5915s）。

优先级：P0 ≥60s，P1 20–60s，P2 <20s；成本为基线 full4 日志中该文件全部用例耗时之和。

| 优先级 | 文件 | 领域/环境 | 用例 | 基线耗时ms | 已迁移 | 保留原因 | 后续步骤 |
|---|---|---|---:|---:|---|---|---|
| 已迁移 | test/combat-r3-default-seed-sweep.test.mjs | combat/browser | 2 | 445854 | B0242, B0243 → test/v2/engine-seed-sweep.test.mjs | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 原浏览器测试保留在 L5；Node 等价测试在 L2 |
| P0 | test/creature-ai.test.mjs | ai/browser | 30 | 258203 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r6-01-wound-rng.test.mjs | combat/browser | 3 | 184539 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r4-03-retreat-landing.test.mjs | combat/browser | 8 | 178884 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r6-02-ai-moves.test.mjs | combat/browser | 3 | 145261 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-round-loop.test.mjs | combat/browser | 3 | 138085 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-s54-natural-victory.test.mjs | combat/browser | 1 | 132976 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage81-panels-ui-parity.test.mjs | ui/browser | 5 | 126402 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r6-03-retreat-clock.test.mjs | combat/browser | 3 | 121912 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage9.test.mjs | world/browser | 10 | 117874 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/long-flow-r7.test.mjs | world/browser | 2 | 116017 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage82-resources-audio.test.mjs | ui/browser | 7 | 99835 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r7-rewards-camps.test.mjs | combat/browser | 3 | 97695 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage8.test.mjs | world/browser | 11 | 95690 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/world-s63-scavenge-branches.test.mjs | world/browser | 4 | 94709 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-ai-selection.test.mjs | combat/browser | 4 | 94046 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage7.test.mjs | world/browser | 8 | 92377 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage78-item-identification-description.test.mjs | world/browser | 4 | 90078 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-s55-post-combat-encounters.test.mjs | combat/browser | 8 | 84465 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r4-04-retreat-rng.test.mjs | combat/browser | 1 | 84017 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r4-06-victory-loot-save.test.mjs | combat/browser | 1 | 77284 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r6-04-double-ai-contact.test.mjs | combat/browser | 3 | 74796 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage84-save-migration.test.mjs | save/browser | 4 | 72622 | — | 刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage80-battle-ui-parity.test.mjs | ui/browser | 4 | 72244 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage5.test.mjs | world/browser | 5 | 71684 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-s73-multi-ai-queue.test.mjs | combat/browser | 5 | 69166 | — | 时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage6.test.mjs | world/browser | 7 | 68476 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/world-s62-story-encounters.test.mjs | world/browser | 4 | 68250 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage4.test.mjs | world/browser | 7 | 67834 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-exchange-order.test.mjs | combat/browser | 6 | 67622 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r2-contact.test.mjs | combat/browser | 6 | 66463 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage83-input-window.test.mjs | input/browser | 5 | 66309 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage76-crafting-recipes-tools.test.mjs | world/browser | 4 | 64797 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/world-s72-ai-encounters.test.mjs | world/browser | 7 | 64076 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-r7-normal-victory.test.mjs | combat/browser | 1 | 63926 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/battle-stage.test.mjs | combat/browser | 7 | 62994 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/stage77-shop-pricing-restock.test.mjs | world/browser | 4 | 62393 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P0 | test/combat-multi-ai.test.mjs | combat/browser | 6 | 61298 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 评估拆出纯逻辑断言到 L2，并保留真实点击/渲染断言在 L5 |
| P1 | test/combat-save.test.mjs | combat/browser | 4 | 59719 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage1.test.mjs | world/browser | 7 | 59180 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-r4-02-pounce.test.mjs | combat/browser | 4 | 58156 | — | 时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-ui.test.mjs | combat/browser | 4 | 57662 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-movement.test.mjs | combat/browser | 4 | 56957 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-natural-contact.test.mjs | combat/browser | 6 | 53233 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| 已迁移 | test/creature-s68-ai-targeting.test.mjs | ai/browser | 5 | 52675 | B0358, B0359, B0360, B0361, B0362 → test/v2/engine-ai-targeting.test.mjs | 时间边界/真实等待需保留浏览器 | 原浏览器测试保留在 L5；Node 等价测试在 L2 |
| P1 | test/combat-s71-ai-wounds-medical.test.mjs | combat/browser | 4 | 52629 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s70-ai-equipment-loot.test.mjs | combat/browser | 4 | 52625 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage74-inventory-stacking-containers.test.mjs | world/browser | 2 | 51072 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-r2-default-moves.test.mjs | combat/browser | 2 | 50014 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-ai-death.test.mjs | combat/browser | 5 | 50004 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/creature-s69-path-blocking.test.mjs | ai/browser | 5 | 49711 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-player-death.test.mjs | combat/browser | 5 | 49247 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/world-s67-movement-route.test.mjs | world/browser | 5 | 49164 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s75-weapon-modes-ammo.test.mjs | combat/browser | 2 | 47906 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/save-persistence-audit.test.mjs | save/browser | 2 | 47812 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage79-world-ui-parity.test.mjs | ui/browser | 4 | 47229 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-r3-production-rng.test.mjs | combat/browser | 2 | 46704 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage2.test.mjs | world/browser | 7 | 45658 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage-shop-barter.test.mjs | world/browser | 3 | 45533 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/world-s66-weather-visibility.test.mjs | world/browser | 4 | 45192 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s59-sleep-wake.test.mjs | combat/browser | 3 | 44256 | — | 时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-death-audit.test.mjs | combat/browser | 3 | 44028 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage3.test.mjs | world/browser | 4 | 43745 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-battle-exit.test.mjs | combat/browser | 3 | 43203 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/world-s64-trigger-priority.test.mjs | world/browser | 4 | 42657 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-preflight.test.mjs | combat/browser | 5 | 40897 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/world-encounter-queue.test.mjs | world/browser | 4 | 40175 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-r3-retreat-bystanders.test.mjs | combat/browser | 2 | 39974 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-r4-01-no-action.test.mjs | combat/browser | 3 | 37732 | — | 时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/world-s65-map-rules.test.mjs | world/browser | 5 | 35944 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-special-conditions.test.mjs | combat/browser | 3 | 35126 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-stress.test.mjs | combat/browser | 2 | 33828 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage-restock-shops.test.mjs | world/browser | 3 | 33273 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/medical-fixation.test.mjs | medical/browser | 2 | 31926 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-response.test.mjs | combat/browser | 3 | 30791 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-debug-panel.test.mjs | combat/browser | 3 | 30397 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-ai-attack.test.mjs | combat/browser | 1 | 30364 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-lethal-attacks.test.mjs | combat/browser | 3 | 29528 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-production-rng.test.mjs | combat/browser | 3 | 28659 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/stage-crippled.test.mjs | world/browser | 3 | 28343 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-hit-transaction.test.mjs | combat/browser | 2 | 28216 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-condition-effects.test.mjs | combat/browser | 3 | 28000 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s56-reward-ownership.test.mjs | combat/browser | 2 | 27838 | — | 刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-death-audit-detail.test.mjs | combat/browser | 3 | 27440 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s61-death-causes.test.mjs | combat/browser | 6 | 27352 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s52-loot-rng.test.mjs | combat/browser | 4 | 27062 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/inventory-invariants.test.mjs | world/browser | 3 | 26652 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-r7-death-queue.test.mjs | combat/browser | 3 | 25453 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s51-starting-equipment.test.mjs | combat/browser | 2 | 25220 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-r3-search-sight.test.mjs | combat/browser | 3 | 24555 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/world-story-encounter.test.mjs | world/browser | 2 | 21715 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/combat-s53-natural-weapon-entry.test.mjs | combat/browser | 2 | 21119 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P1 | test/save-restore-exploration.test.mjs | save/browser | 3 | 20533 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 按领域等价对照后迁移逻辑断言，原浏览器路径保留 L5 |
| P2 | test/combat-r2-death.test.mjs | combat/browser | 2 | 19775 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-s57-wound-audit.test.mjs | combat/browser | 2 | 18596 | — | 时间边界/真实等待需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-order-audit.test.mjs | combat/browser | 2 | 18219 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/save-restore-r3-validation.test.mjs | save/browser | 2 | 17669 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| 已迁移 | test/combat-ai-equipment.test.mjs | combat/browser | 4 | 16290 | B0291, B0292, B0293, B0294 → test/v2/engine-ai-equipment.test.mjs | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 原浏览器测试保留在 L5；Node 等价测试在 L2 |
| P2 | test/combat-r7-death-audit-consistency.test.mjs | combat/browser | 2 | 15995 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-player-attack.test.mjs | combat/browser | 1 | 15676 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/save-restore-metadata.test.mjs | save/browser | 1 | 14658 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-end-dm-turn.test.mjs | combat/browser | 2 | 13716 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-s60-food-water-consumables.test.mjs | combat/browser | 3 | 11481 | — | 时间边界/真实等待需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-s58-medical-panel.test.mjs | combat/browser | 2 | 10553 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；时间边界/真实等待需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-ai-wound.test.mjs | combat/browser | 1 | 7486 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/save-restore-r2-validation.test.mjs | save/browser | 1 | 7449 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-move-availability.test.mjs | combat/browser | 1 | 7415 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-actor.test.mjs | combat/browser | 2 | 6980 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-snapshot.test.mjs | combat/browser | 1 | 6218 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器；刷新/存档/页面重载需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-end-to-end.test.mjs | combat/browser | 1 | 6127 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-equipment.test.mjs | combat/browser | 1 | 5893 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| P2 | test/combat-player-validation.test.mjs | combat/browser | 1 | 4147 | — | 真实点击/跨帧/面板/渲染路径需保留浏览器 | 暂保持原测试；仅在出现重复成本或改动热点时迁移 |
| 原Node | test/http-security.test.mjs | unit/node | 3 | 300 | — | 原测试即纯 Node（L1），无浏览器启动成本 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-game-data.test.mjs | unit/node | 2 | 253 | — | 原测试即纯 Node（L1），无浏览器启动成本 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-creature-equipment.test.mjs | unit/node | 4 | 73 | — | 原测试即纯 Node（L1），无浏览器启动成本；时间边界/真实等待需保留浏览器 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-loot-rng.test.mjs | unit/node | 4 | 54 | — | 原测试即纯 Node（L1），无浏览器启动成本 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-combat-check.test.mjs | unit/node | 5 | 21 | — | 原测试即纯 Node（L1），无浏览器启动成本；时间边界/真实等待需保留浏览器 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-starting-equipment.test.mjs | unit/node | 2 | 15 | — | 原测试即纯 Node（L1），无浏览器启动成本；时间边界/真实等待需保留浏览器 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-battle-runtime.test.mjs | unit/node | 7 | 9 | — | 原测试即纯 Node（L1），无浏览器启动成本；时间边界/真实等待需保留浏览器 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-save-migration.test.mjs | unit/node | 3 | 3 | — | 原测试即纯 Node（L1），无浏览器启动成本；刷新/存档/页面重载需保留浏览器 | 保留在 L1；不占用浏览器 |
| 原Node | test/unit-combat-transaction.test.mjs | unit/node | 6 | 3 | — | 原测试即纯 Node（L1），无浏览器启动成本；时间边界/真实等待需保留浏览器；刷新/存档/页面重载需保留浏览器 | 保留在 L1；不占用浏览器 |
