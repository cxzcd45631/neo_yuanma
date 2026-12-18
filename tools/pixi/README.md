# PixiJS 游戏与界面回放

在仓库根目录执行以下命令。需要 Node.js、npm 和 Python 3。

```sh
npm --prefix tools/pixi ci
npm --prefix tools/pixi run build
python3 -m http.server 8777 --bind 127.0.0.1
```

## 互动版

打开 `http://127.0.0.1:8777/tools/pixi/game.html`，也可以在回放页选择“进入游戏”。点击或拖动天赋和缺陷，剩余点数未用完时再次确认。开场选择窗户或可用技能，确认后沿剧情进入地图。Q 背包、C 身体、R 营地、V 载具、T 天赋、X 制作、M 小地图、Tab 世界地图。Esc 返回或暂停。

存档和设置保存在当前浏览器同源的 localStorage，只有一个进度槽。开启自动保存后开始新故事会提示覆盖。关闭自动保存时通过主菜单手动保存退出。存档不兼容 Flash。

构建时从 samples-fixed 提取布局，运行时从 XML 读取天赋、点数和冷冻设施剧情。世界地图读取 maps 和 hextypes。点击相邻地块移动，点击脚下查看地面，空格结束回合，E 搜寻当前地块一次。小地图显示已探索区域。

开局自带 10×10 背包。点击整叠收放，拖动指定左上格，点击对应整理按钮可合并堆叠。Shift + 点击背包中的浆果或水可补充饱腹或水分，数值见底部。破窗后可在背包中按住 Shift 点击干净的布包扎胸部。搜寻暂按地形固定产出物品，重量仅展示，装备暂时固定。未实现战斗、饥渴伤害或完整事件条件。开场有多个相同条件的分支时采用首个可用结果。

按 X 打开素材栏，技能、装备和物品按格紧密排列，悬停查看名称和数量。点击素材匹配配方，或切换到合成表选择配方，点击右上材料图标切换替代品，确认后优先消耗地面材料，再用背包材料，扣除行动点。成品放在脚下，按 Q 拾取。当前从 recipes、ingredients、itemtypes 和 treasuretable 读取中段线绳、粗制火把和粗制夹板三种配方。每个材料栏仅接受同一种物品，成品暂不能点燃或固定骨折。

构建后运行 `python3 tools/pixi/check-game.py`，使用 Python Playwright 和 /usr/bin/chromium 在独立会话验证拖放、互斥、点数、破窗与医务路线、搜寻、背包收放、包扎、制作、移动、回合、窗口切换和存档恢复。

## 静态回放

浏览器访问 `http://127.0.0.1:8777/tools/pixi/`，默认进入技能选择。用下拉框、上一页/下一页按钮或方向键切换 37 组场景。用 `?scene=cryo` 直接进入开场，`?scene=craft&bare` 隐藏导航并进入制作。场景编号见 `../layout/samples-fixed/scenes.json`。画布为 1360 × 768，窄屏按比例缩放。

回放只读取 JSON、img 中的原始资源和 assets/fonts 中的 TTF。text.ts 按需加载 PixelMid、PixelTiny 和 PixelSuperTiny，按采样的字号、对齐和颜色绘制文本纹理。当前可见文本使用前两种字体。panels.ts 重建网格、面板和遭遇插图。render.ts 按相机裁剪和绘制顺序合成精灵，地图从图集裁出地块。

这是静态场景回放。原始 JSON 缺少部分位图、逐字符颜色、状态条配色和地图标记。回放对这些内容采用近似值或省略，跳过未导出的命中掩码和占位精灵。制作页四件物品在采样时重合，按素材栏起点和物品宽度重新排列。浏览器栅格化、换行、阴影和动画时机也会产生像素差异。页面切换不推进游戏进度。

## 验证 37 组场景

构建后运行 `python3 tools/pixi/check-scenes.py`。依赖 Python Playwright、Pillow、NumPy 和 /usr/bin/chromium。脚本自行启动临时 HTTP 服务，禁止浏览器读取样本 PNG，核对可见文本、字体及地图地块，输出 `rendered/<场景>.png` 和 `rendered/results.json`。within3Percent 表示所有 RGB 通道与参考图相差不超过 3 的像素百分比，meanError 是各像素最大通道绝对误差的均值。skipped 记录跳过的占位或未导出层，overflow 列出估算行数超过采样高度的文本序号。

# 历史实验：两帧冻结图层对比

打开 comparison.html，切换主菜单和制作窗口，拖动滑块比较 Ruffle 与 PixiJS。差异图中黑色代表完全相同，最大单通道绝对差放大 6 倍后显示为灰度。实测数值在 samples/results.json。

## 重跑已采集的样本

在 tools/pixi 下执行，使用 Node、npm、Python 3、Playwright、NumPy、Pillow 和 /usr/bin/chromium。

```sh
npm ci
npm run build
python compare.py
python report.py
```

compare.py 在回环地址启动临时服务并关闭，浏览器对样本 PNG 的请求会被阻止。渲染器只读 JSON 与仓库 img 目录下的原图，Python 在渲染结束后读取参考图，对整个 1360 × 768 区域的 RGB 逐像素比较。不同浏览器、图形后端和颜色管理可能产生小幅差异。生成的 bundle.js 和 node_modules 不纳入 Git。

## 重新采集

按 ../layout/README.md 编译并启动本次修改后的调试版，使用默认端口 8765。另开终端在 tools/pixi 下执行 `python capture.py`，然后重跑上述比较与报告脚本。脚本会创建临时浏览器会话，选择医疗技能、破窗，进入制作窗口，并覆盖两个样本。角色状态和随机事件可能变化。也可在调试页手动勾选“冻结并采集独立图层”，下载 JSON 后取消勾选以继续游戏。不要在正式存档中调试。

## 两种模式

- png 只用尺寸匹配的原始图片。缺失层包括文字、动态背景、进度条和网格等。
- layers 优先采用 PNG。缺少文件名、帧尺寸与整图不同或存在透明度处理时，使用 AS3 的 framePixels，在相机合成前导出单个精灵。argb 是 zlib 压缩的 ARGB 字节，十六进制编码。透明度已烘焙到这些层。PixiJS 将其解码为独立纹理，按相机可见性、剪裁矩形、绘制顺序和变换矩阵重放。

这是两个静态帧的实验。文字和部分面板仍来自 Flash 栅格化结果，不能据此推断浏览器字体、可编辑文字、动画、鼠标交互或制作逻辑已移植。地图地块和其他场景尚未接入本渲染器。动态层的 JSON 较大，仅在冻结时生成。

### 原版对照

[四个窗口并排对照](game-comparison.jpg)左列为仓库 samples-fixed 中的原版调试帧，右列为 PixiJS 选择医务技能并破窗后的截图。从上到下依次为地图、背包、身体和制作。两侧为独立进度，适合核对布局，不能据此判断随机事件或数值一致。

- 地图按 PlayState.as 的 MovePlayer 核对相邻移动、地形消耗和行动点下限。当前未计算角色移动倍率，视野固定，缺少原版地图上的敌人。
- 原版开局背包槽为空。互动版暂时赠送背包，便于测试物品操作。身体窗口仅支持简化的胸部包扎。
- GUIInventory.as 的 UpdateCraftingItems 会汇总随身、地面、营地和技能等材料。ConfirmCraft 将产物先放到地面，放不下时尝试营地，并按配方扣行动点。互动版暂只使用地面和背包，地面不足时取消操作并保留材料。
