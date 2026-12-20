# NEO Scavenger（汉化整合版 v1.15）反推源码工程

[下一轮开发接手](docs/下一轮开发接手.md)

[核心系统移植任务待办](docs/核心系统移植任务待办.md)

[Windows + WSL 2 环境搭建、原版运行与四项开发工具测试](docs/WSL-Flash.md)

这是从 `..\NEOScavenger.exe` / 原版 SWF 里**反编译并修到能编译、能运行**的 AS3 工程。
本目录自成一体：改源码 → 跑 `build.bat` → 得到 `NEOScavenger.swf` → 双击就能玩。

> 当前活跃开发是 `tools\pixi\` 下的浏览器移植版，进度与交接见[核心系统移植任务待办](docs/核心系统移植任务待办.md)和 [Pixi 说明](tools/pixi/README.md)；本文件主要说明 AS3 反推基线与 SWF 构建。

## 目录结构

| 路径 | 内容 | 说明 |
|---|---|---|
| `src\` | 308 个 `.as` | 反推的源码：234 个游戏类 + 62 个 org.flixel 引擎类 + 12 个 mx 桩/命名空间 |
| `assets\` | 182 个资源 | 原 SWF 里**内嵌**的资源：154 MP3 + 21 PNG + 4 TTF + 3 bin（`[Embed]` 引用） |
| `data\` | 24 个 XML | 游戏数值表（物品、遭遇、生物、地图、配方…），运行时从磁盘读 |
| `img\` | 2336 张 PNG | 全部贴图（含 `x2_` 高清版），运行时从磁盘读 |
| `getmods.php` | `nRows=0` | **必需**的占位文件：启动流程第一步会请求它，文件缺失会导致卡在加载页 |
| `getimages.php` | 88 KB | 同上，网页版的图集清单接口，离线时仅需存在 |
| `build.bat` | 构建入口 | 用 `..\_build\flexsdk` 的 mxmlc 编译，产物 `NEOScavenger.swf` |
| `build-config.xml` | 备用配置 | 纯 AS3 的 mxmlc 配置，路径相对本文件 |
| `tools\` | 5 个 Python 脚本 | 生成/审计/解密工具，见下 |
| `docs\` | 审计证据 | SWF 标签清单、类清单、解密后的字符串表 |
| `out\` | 编译日志 | `build.log` |

## 怎么编译

```
双击 build.bat            （默认文档类 src\Preloader.as）
build.bat src\NEOScavenger.as   （指定入口，调试用）
```

依赖：`..\_build\flexsdk`（Apache Flex 4.16.1）+ JDK 17（`..\_build\jre`，缺失时回退到 `E:\zz_Neo_Scavenger\tools\jre`）。
产物 `NEOScavenger.swf` 必须和 `data\`、`img\`、两个 `.php` 放在同一目录，否则会黑屏或卡在加载页。

编译后在工程根目录运行 `python tools/check_fonts.py`，检查 SWF 中的 PixelMid 和 PixelSuperTiny 是否包含技能选择页所需的中文字形。也可传入调试版 SWF 的路径。

若构建日志出现字体相关的 `Array out of bounds`，即使生成了 SWF 也可能丢字。仓库中的两份 TTF 已按源码的 `unicodeRange` 和原有字形顺序重建了 cmap，并用 OS/2 表的排版升部和降部设置 hhea 和 Windows 字体度量，额外行距设为零，以免标题压住技能按钮。重新导出字体后请再次检查。旧版 Flex 4.6 自带的 Batik 还可能将超过 32767 的字形计数或索引读成负数，需使用支持大字体的工具链。

## 三个必须知道的坑（都已在工程里修好）

1. **文档类必须是 `Preloader`，不能是 `NEOScavenger`。**
   原 SWF 第 1 帧是 `Preloader`：它负责加载 `data\*.xml`，加载完才 `addChild(new NEOScavenger())`。直接拿 `NEOScavenger` 当入口会在 `MenuState.create → DataHandler.GetImage → GetDataSet` 抛 `Error #1009`（数据表还没加载）。
2. **必须 `-use-network=false`。** 否则产物属于 local-with-networking 沙箱，`file://` 下读本地 XML 被拒（`Error #2148`），加载进度永远 0%。
3. **`getmods.php` 不能少。** 启动第一步 `LoadData("getmods.php")` 失败会走 `IOErrorEvent`（它继承自 `ErrorEvent`），直接卡死在加载页；只要文件存在（内容 `nRows=0` 即可）就会继续走本地表回退流程。

## 反推时做的改动（都在 `tools\prepare_src.py` + `tools\inline_strings.py` 里可复现）

- 删除 2 个重复定义文件（`mx\core\IFlexAsset_2.as`、`mx\internal_2.as`），310 → 308；
- 28 个含 `§` 的非法标识符重命名为 `obf_1..obf_28`，正文残留 `§` = 0；
- 清理反混淆残留的空语句（`false;`、`_temp_N;`）；
- `[Embed(source="/_assets/...")]` 改写成相对 `assets\` 的路径；
- 41 处运行时字符串解密调用 `obf_13.obf_5(负数)` 全部替换成**明文字面量**（38 条，见 `docs\strings_map.tsv`）；
- 4 处 `++/--dict[...]` 的隐式 `String→Number` 转换修正为显式 `int()`。

## 已验证

- 编译：0 error（仅字体告警）；
- 运行：主菜单、字体、中文、背景正常；
- 完整性：原 SWF 201 个标签全部有着落（154 sound / 21 image / 4 font / 3 binary / 2 ABC），无 shape、sprite、text、button、morph 标签——画面全部来自 `img\` 与 21 张内嵌图，不存在丢失的美术资源；`data\` 24 张表齐全。

## 已知与原版的差异（外壳层面，不影响玩法）

| 项 | 原版 | 本工程 |
|---|---|---|
| 帧数 | 2 帧（`Preloader` / `NEOScavenger`） | 1 帧（`Preloader` 为文档类，`nextFrame()` 空转） |
| SWF 版本 | 15 | 38（mxmlc 按 target-player 32 输出） |
| 头字段 | 有 Metadata RDF、ScriptLimits | 未写（背景色已设为纯黑） |
| 体积 | 71.3 MB | 52.1 MB（资源重新打包，内容一致） |

## tools 里的脚本

| 脚本 | 用途 |
|---|---|
| `prepare_src.py` | 从 `..\_unpacked\deobf_export\scripts` 生成 `src\` 与 `assets\`（**会覆盖 src，手工改动会丢**） |
| `deobf_strings.py` | 离线解密 3 个 bin 里的字符串表，输出 `arg<TAB>明文` |
| `inline_strings.py` | 把源码里的 `obf_13.obf_5(x)` 换成明文字面量 |
| `audit_classes.py` | 用 `docs\symbols.csv` 对照 `src\`，查缺失类/失效 Embed 路径 |
| `audit_assets.py` | 核对 `data\`、`src\` 里引用的 `*.png` 在 `img\` 是否存在 |

重新生成流程（需要重做时才用）：
```
python tools\prepare_src.py ..\_unpacked\deobf_export\scripts .   # 重建 src/assets
python tools\deobf_strings.py assets\binary                        # 生成 strings_map.tsv
python tools\inline_strings.py .                                   # 内联明文
build.bat
```

## docs 里的证据文件

- `swf_tags.txt` — 原 SWF 全部 201 个标签的转储（`-dumpSWF`）；
- `as3_dump.txt` — 原 SWF 的全部类清单（`-dumpAS3`）；
- `symbols.csv` — SymbolClass/ExportAssets 映射（337 条）；
- `strings_map.tsv` — 解密后的 38 条字符串（`参数 / 索引 / 明文`）。
