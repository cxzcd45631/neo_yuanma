# 游戏界面绘制采集

在 Linux 仓库根目录运行，需要 Java、Python 3、npm 和 GNU sed。

```bash
deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts --no-audit flex-sdk@4.6.0-0 @ruffle-rs/ruffle@0.8.0
FLEX_HOME="$deps/node_modules/flex-sdk/lib/flex_sdk" bash tools/layout/build.sh
RUFFLE_DIR="$deps/node_modules/@ruffle-rs/ruffle" bash tools/layout/serve.sh
```

浏览器访问本机 8765 端口，等待 MenuState，勾选“显示边框”。点击下载保存最近一次采样，或在控制台读取 `window.layout.elements`。仅在本地使用可信 SWF，页面向调试版开放了 JS 调用。

脚本在临时源码副本插入采集逻辑。Flex 4.6 无法直接读入部分 TTF，因此从本仓库原版 SWF 复用四个 DefineFont3，并在调试版绑定相应字体类。此脚本只适用于本项目。

每约 500 ms 采集一次 FlxSprite.draw，按 order 排序。x、y 属于相机缓冲区，width、height 是源帧尺寸。matrix 非空时用 [a,b,c,d,tx,ty] 直接变换源帧，勿再次叠加 x、y。边框包含透明像素，可能超出画面。多层合成位图内部的内容不单独列出，动态生成的位图可能没有 image。移动背景在采样间隔内会继续滚动。

服务启动后可在另一终端运行 `python3 tools/layout/check.py`（需要 Python Playwright、Pillow 12.1+、/usr/bin/chromium）。它会覆盖本目录的 menu.json、menu.png、bounds.png。对六张静态图片逐像素核对，排除透明区域和后续绘制的普通精灵矩形覆盖区。截图和采样并非同一时刻，滚动背景不做静态断言。

## 导出字段

- `screen` 为 PixiJS 可用的六项仿射变换 [a,b,c,d,tx,ty]，已经包含相机变换。原点在游戏画面左上角，CSS 缩放另算。不要再加 x、y 或相机滚动。使用 `cameras[camera]` 的可见性、宽高和变换做剪裁。隐藏相机也可能提交绘制命令。
- `text` 包含内容、默认字体、字号、RGB 整数颜色和对齐方式。逐字符格式和烘焙在 PNG 内的文字不在此列。
- `button` 记录 FlxButton 的局部尺寸和独立 screen 矩阵、active、alive、on、hover、status（0 普通、1 悬停、2 按下）及提示文字。mask 为 true 时，在按钮局部坐标上对当前帧 alpha 应用 threshold。报告显示外框，选取时不剔除透明区域。物品拖动等自定义交互不一定是按钮。
- `maps` 记录每个实际绘制的地图缓冲区，before 指插入精灵列表的位置。cells 是与视口相交的已绘制地形，含格子行列、运行时地形索引、探索状态、图集裁切和投影坐标。不含未探索的空白格、批量绘制的独立搜索图标和营地图标。地块 x/y 在地图缓冲区内，screenX/screenY 已投影。矩阵缩放和旋转取自地图 screen。最新构建还导出图集 image。旧的 map2 样本由像素比对确认使用 HexSheetSummerMorning.png。

## 复现流程

使用临时浏览器配置，进入新的故事，点医疗技能，确认两次，选择破窗，按提示继续到世界地图。左侧可依次点击制作、物品、身体、营地、载具、技能、小地图和主菜单。实际内容随随机地图、事件和选择变化。

默认编译不包含下列快捷键。要测试难以抵达的场景，使用 `SCENARIOS=1 FLEX_HOME="$deps/node_modules/flex-sdk/lib/flex_sdk" bash tools/layout/build.sh` 重新生成调试版。当前工作区已用该选项构建。调试快捷键会改变角色位置、遭遇和游戏进度，只在独立新档中使用。进入世界地图且游戏获得键盘焦点后使用。

- F8 移到一个已有 AI 角色的可通行地块并调用游戏的战斗检查。
- F7 直接触发僵僵食堂事件 143，之后由游戏处理剧情选择。
- F4 和 F9 分别查找城市废墟和树林，调用原有搜索点生成函数，移到有可用搜索点的地块。随后点击左侧搜索。无匹配地块时不移动。

## 离线查看

在服务的 /layout.html 打开报告，也可直接打开 samples/layout.html。点击表格行高亮，点击画面按矩形筛选。蓝色为地块，绿色为绘制帧，橙色虚线为按钮。过滤框支持文件名、正文和地形。采样时刻与浏览器截图可能相差数帧，移动中的物品、背景和天气尤其明显。

samples/scenes.json 对应同目录中的 PNG 和 JSON。报告标明哪些画面使用了测试快捷键。最初版本六组对照样本保留用于回归检查。

从仓库根目录运行 `python3 tools/layout/samples/verify.py` 核对选定静态图片和地图定位。运行 `python3 tools/layout/samples/report.py > tools/layout/samples/layout.html` 重新生成报告。

## 中文字体修复复测

`samples-fixed/` 保存修复后的 37 组 PNG 和 JSON，文件名对应 `samples/` 的 31 个场景和 6 组早期样本。下载后用浏览器打开 `samples-fixed/compare.html` 可左右切换、并排或纵向对照。静态报告内嵌了两版截图。原始样本和校验脚本保持不变。

复测使用 Ruffle 0.8.0、1360 × 768 和独立新档。除上述快捷键外，临时采集版还用 F9 定位可搜索的平原，用 F4 定位有五处搜索点的城市。仓库调试版仍使用原快捷键。各场景来自多次采集，城市列表与办公楼选择并非同一地点，树林结果为找到物资。餐厅确认按钮处于高亮状态，像素校验使用了对应的 x2_btn_confirm_on.png。
