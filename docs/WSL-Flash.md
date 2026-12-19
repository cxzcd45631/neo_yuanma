# Windows + WSL 2 上运行原版 Flash 游戏和开发工具

适用于 Windows 上的 Ubuntu 26.04（WSL 2）。下文假设仓库位于 `~/src/neo_yuanma`，使用 `work` 分支。已有仓库可以直接使用，按实际位置修改环境文件中的路径。

**第一次使用建议先做第 1、2、3 节。** 在 Windows 浏览器中进入地图，按反引号键，输入 `inspect 玩家`，看到玩家数据就说明 AS3 和网页之间已经连通。

## 云端实际怎样运行

云端用 Java 启动 Flex SDK 的 mxmlc 编译 AS3。构建脚本复制源码到临时目录，加入采样代码，再从仓库里的原版 SWF 恢复中文字体。Python 在本机提供静态文件，浏览器通过 Ruffle Web 加载 SWF。自动化测试使用 Python Playwright，在 Linux 内启动无头 Chromium，实际点击游戏、读取数据和截图。

- **直接运行原版**用仓库根目录的 `NEOScavenger.swf`，见第 4 节。无需编译，但没有我们加入的调试接口。
- **云端开发和测试**主要运行从 `src/` 构建的调试 SWF。网页请求名始终为 `NEOScavenger_Debug.swf`，实际文件取决于启动方式。调试版与原版共享 `data/` 和 `img/`。
- **PixiJS 版**单独运行，主要用于对比。Ruffle 是 Flash 模拟器，字体、音频和时序可能与 Windows 独立 Flash Player 有细微差别。

云端核对过的版本为 Debian 13、OpenJDK 21、Node.js 24、Python 3.12、Chromium 156。WSL 下无需 Windows Flash 插件、PHP、桌面环境或额外 X Server。

## 1. 准备 WSL 和代码

在 **Windows PowerShell** 中确认发行版名称和 VERSION 列。已有 Ubuntu 直接使用即可。

```powershell
wsl --list --verbose
wsl --version
```

若显示 VERSION 1，可备份后执行 `wsl --set-version "Ubuntu-26.04" 2`。名称按列表替换。以下命令均在 **Ubuntu 的 Bash** 运行。

```bash
cat /etc/os-release
sudo apt update
sudo apt install -y git curl ca-certificates openjdk-21-jdk-headless \
  python3 python3-venv python3-pip nodejs npm fonts-noto-cjk
java -version
node -v
npm -v
python3 --version
which node npm java python3
```

Node 和 npm 应位于 Linux 文件系统。建议 Node 22 或 24，若版本过低，可用已有的 nvm 执行 `nvm install 24` 和 `nvm use 24`。若用了 nvm，建议也设置 `nvm alias default 24`。不要混用 Windows 的 node.exe 和 Linux 的 node_modules。

首次克隆时用以下命令。已有本地改动请先查看 `git status`，无需重克隆或重置。

```bash
mkdir -p ~/src
cd ~/src
git -c core.autocrlf=false clone --branch work https://github.com/cxzcd45631/neo_yuanma.git
cd neo_yuanma
git config --local core.autocrlf false
git status -sb
ls -lh NEOScavenger*.swf
```

建议放在 Linux 家目录。项目有大量小文件和软链接，放在 /mnt/c 下会拖慢读取。Windows 编辑器可通过 VS Code 的 WSL 扩展打开，或在项目目录执行 `explorer.exe .`。保存脚本和 AS3 文件时使用 LF。

## 2. 安装依赖并保存环境

依赖放在家目录，可长期复用。在仓库根目录执行以下命令。

```bash
mkdir -p "$HOME/.local/share/neo-dev" "$HOME/.config"
cat > "$HOME/.config/neo-dev.sh" <<'ENV'
export NEO_ROOT="$HOME/src/neo_yuanma"
export NEO_DEV="$HOME/.local/share/neo-dev"
export FLEX_HOME="$NEO_DEV/node_modules/flex-sdk/lib/flex_sdk"
export RUFFLE_DIR="$NEO_DEV/node_modules/@ruffle-rs/ruffle"
export NEO_CHROMIUM=''
export PORT=8765
unset CONSOLE EVENTS SCENARIOS PROBE_OUT CHECK_BATTLE
if [ -f "$NEO_DEV/venv/bin/activate" ]; then
    source "$NEO_DEV/venv/bin/activate"
fi
cd "$NEO_ROOT"
ENV
source ~/.config/neo-dev.sh
npm install --prefix "$NEO_DEV" --ignore-scripts --no-audit --no-fund \
  flex-sdk@4.6.0-0 @ruffle-rs/ruffle@0.8.0
test -e "$FLEX_HOME/frameworks/localFonts.ser" || touch "$FLEX_HOME/frameworks/localFonts.ser"
ls "$FLEX_HOME/lib/mxmlc.jar" "$FLEX_HOME/frameworks/libs/air/airglobal.swc" \
   "$FLEX_HOME/frameworks/localFonts.ser" "$RUFFLE_DIR/ruffle.js"
python3 -m venv "$NEO_DEV/venv"
source ~/.config/neo-dev.sh
python -m pip install --upgrade pip
python -m pip install playwright 'Pillow>=12.1' numpy
python -m playwright install --with-deps chromium
```

`--ignore-scripts` 只用于上面的 Flex 和 Ruffle 安装。项目的 PixiJS 构建依赖要单独安装，见第 5 节。仅手动玩游戏可跳过 Python 虚拟环境和 Playwright 安装，保留系统 Python 3 即可。

每次打开新的 WSL 终端，先执行 **`source ~/.config/neo-dev.sh`**。它会切换到仓库根目录并清除上次的构建模式。若仓库不在默认位置，先编辑该文件中的 NEO_ROOT。

**验证自动化浏览器**

```bash
python - <<'PY'
import os
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('NEO_CHROMIUM') or None)
    print('Chromium', browser.version)
    browser.close()
PY
```

本仓库测试脚本支持三种浏览器配置。环境变量未设置时沿用云端的 `/usr/bin/chromium`。设为空字符串时由 Playwright 选择它下载的版本，适合 WSL。也可以在环境文件中改为已安装的 Linux 浏览器绝对路径，例如 `export NEO_CHROMIUM=/usr/bin/google-chrome-stable`。不要填 Windows 的 exe 路径。

## 3. 每天开发最常用的启动方式

**终端 A** 编译并启动调试控制台。输出写入家目录，不覆盖仓库里的两个 SWF。

```bash
source ~/.config/neo-dev.sh
export PROBE_OUT="$NEO_DEV/console.swf"
CONSOLE=1 bash tools/layout/build.sh && \
CONSOLE=1 bash tools/layout/serve.sh
```

终端保持运行。在 **Windows Edge 或 Chrome** 打开 <http://localhost:8765/>。打开后等待游戏菜单，点击“新的游戏”，选医务技能，确认并走完开场进入地图。先点游戏区域，再按 Esc 下方的反引号键。建议切到英文输入法。以下命令逐行执行。

```text
inspect 玩家
snapshot A
give 撬棍
diff A
turn 1
last
export
```

`export` 会让 Windows 浏览器下载 neo-lab.json。遇到剧情或战斗时先手动处理，批量回合会暂停。更多操作见[控制台说明](../tools/layout/console/README.md)。

**终端 B** 可独立执行以下测试，不会操作你在 Windows 正玩的标签页。

```bash
source ~/.config/neo-dev.sh
python tools/layout/console/check.py
CHECK_BATTLE=1 python tools/layout/console/check.py
```

第一条自动进入新游戏，检查发物品、合成备料、存读档和回合变化。第二条生成狗人并验证战斗。测试使用临时浏览器上下文，画面为 1360×768，首次载入可能需要几分钟。终端 A 中按 Ctrl+C 停服。

## 4. 只想用 Ruffle 看未经插桩的原版

停止前面的服务也可以，以下命令使用独立端口 8764。在临时目录创建网页和资源链接，避免修改仓库。此页面不开放调试控制台。

```bash
source ~/.config/neo-dev.sh
web=$(mktemp -d)
ln -s "$NEO_ROOT"/{NEOScavenger.swf,img,data,getmods.php,getimages.php} "$web/"
ln -s "$RUFFLE_DIR" "$web/ruffle"
cat > "$web/index.html" <<'HTML'
<!doctype html><meta charset="utf-8"><title>NEO 原版</title>
<style>body{background:#111;margin:0}ruffle-player{width:1360px;height:768px}</style>
<script src="ruffle/ruffle.js"></script>
<body><script>
const game = window.RufflePlayer.newest().createPlayer();
document.body.append(game);
game.ruffle().load({url:"NEOScavenger.swf",autoplay:"on"});
</script></body>
HTML
python3 -m http.server 8764 --bind 127.0.0.1 --directory "$web"
```

在 Windows 打开 <http://localhost:8764/>。如果看到 Click to unmute，点一下画面即可进入菜单。不要用 file:// 打开 HTML。getmods.php 和 getimages.php 在这个项目中是静态文件，保留文件名即可。不同浏览器、端口或主机名下的存档可能不互通。

## 5. 四个开发工具怎么改、怎么测

这里按本仓库的四项用途划分。布局、状态采样、命令控制台可在同一个调试页面使用。自动对比在 WSL 终端运行。

| 开发目标 | 主要修改位置 | 最快的验证方法 |
| --- | --- | --- |
| UI 定位、尺寸、图层和截图 | `tools/layout/LayoutProbe.as`、`geometry.js`、`index.html` | 打开调试页，显示边框，点击“下载当前采样 JSON” |
| 玩家、动物和 NPC 的状态变化 | `tools/layout/console/inject.py`、`probe.as.inc` | 记录 snapshot，操作后 diff，导出 stages |
| 物品、合成、战斗命令控制台 | `tools/layout/console/console.js`、`probe.as.inc` | 执行第 3 节的两组测试，或在浏览器开发者工具运行 `await neoLab.run('inspect 玩家')` |
| 原版和 PixiJS 数值对比 | `tools/pixi/parity/check.py`、`check.js`、`replay.js`、`events.as.inc` | 运行下面的默认回归和自定义 JSON 对比 |

**布局工具**还可以在服务运行时访问 <http://localhost:8765/layout.html> 查看已保存的样本。终端 B 可运行以下命令。第一条会更新受 Git 管理的 menu.json、menu.png 和 bounds.png，第二条检查已有样本。

```bash
source ~/.config/neo-dev.sh
python tools/layout/check.py
python tools/layout/samples-fixed/verify.py
```

**安装并验证 PixiJS**。默认回归不依赖已打开的游戏页面。脚本自行启动临时服务器，读取原版采样并运行 PixiJS 逻辑。

```bash
source ~/.config/neo-dev.sh
npm --prefix tools/pixi ci
npm --prefix tools/pixi run build
python tools/pixi/parity/check.py --report "$NEO_DEV/parity.json"
python tools/pixi/check-game.py
```

本次云端默认基线有 220 项，后续新增样本会改变数量。看输出中的 failed 数和退出码。要手动操作 PixiJS 版，运行 `python3 -m http.server 8777 --bind 127.0.0.1`，浏览器打开 <http://localhost:8777/tools/pixi/game.html>。

**对比刚录制的操作**。先在原版控制台运行 `trace on`，完整结束一次回合、战斗动作或合成，再执行 `export`。把下面的 Windows 用户名和下载目录换成实际路径。

```bash
source ~/.config/neo-dev.sh
cp "/mnt/c/Users/你的用户名/Downloads/neo-lab.json" "$NEO_DEV/neo-lab.json"
python tools/pixi/parity/check.py --lab "$NEO_DEV/neo-lab.json" --report "$NEO_DEV/live.json"
```

报告的 expected 来自原版，actual 来自移植版。只有 snapshot 或 give 没有完整的操作对，会提示缺少样本。回放有固定随机数和简化的装备、营地与 AI 条件，具体范围见[对比说明](../tools/pixi/parity/README.md)。

## 6. 切换构建模式和重新采集

修改 src、LayoutProbe.as、inject.py 或 .as.inc 后重新编译并刷新网页。只改 console.js 和 geometry.js 可以直接 Ctrl+F5。控制台模式的 index.html 是启动时生成的副本，改完要重启服务。改 PixiJS 的 TypeScript 后重新运行 npm 构建。

| 构建变量 | 用途 |
| --- | --- |
| 不设置 | 只有布局采集。普通 serve.sh 默认使用仓库的 NEOScavenger_Debug.swf |
| CONSOLE=1 | 第 3 节的控制台和回合采样，构建和启动都需指定 |
| SCENARIOS=1 | F8 战斗、F7 剧情、F6 骨折、F4/F9 搜寻，详见[布局说明](../tools/layout/README.md) |
| EVENTS=1 | 批量运行原版测试事件，重新生成固定数值基线 |

三个开关一次只用一个。**普通模式下仅设置 PROBE_OUT 不会切换服务使用的文件**。以下两条捕获脚本通过 Playwright 拦截 SWF 请求，加载 PROBE_OUT 指定的文件。这和手动打开网页有区别。

需要重新采集基线时，先停掉 8765 上的控制台服务。在终端 A 启动普通服务。

```bash
source ~/.config/neo-dev.sh
bash tools/layout/serve.sh
```

在终端 B 按需选择一组命令。**重新采集会改写 reference.json 或截图**。日常回归只需要第 5 节，修改基线前先确认工作区没有需要保留的未提交样本。

```bash
source ~/.config/neo-dev.sh
export PROBE_OUT="$NEO_DEV/events.swf"
EVENTS=1 bash tools/layout/build.sh && python tools/pixi/parity/capture.py
git diff --stat -- tools/pixi/parity
python tools/pixi/parity/check.py
```

```bash
source ~/.config/neo-dev.sh
export PROBE_OUT="$NEO_DEV/scenes.swf"
SCENARIOS=1 bash tools/layout/build.sh && python tools/pixi/parity/screens.py
```

## 7. 常见故障

| 现象 | 检查方法 |
| --- | --- |
| Windows 打不开页面 | 在 WSL 里运行 `curl -I http://127.0.0.1:8765/`。若返回 200，在 Windows 试 localhost 和 127.0.0.1，检查 WSL 的 localhost 转发和端口占用 |
| 8765 被占用 | 执行 `ss -ltnp \| grep 8765`。控制台服务和测试可在各自 source 后执行 `export PORT=8794`，浏览器也改端口。布局 check.py 固定用 8765 |
| 反引号没反应 | 检查是否同时用 CONSOLE=1 构建和启动。浏览器 F12 控制台输入 `typeof window.neoLab` 应返回 object。进入地图并解除冻结后再发命令 |
| 中文异常、编译找不到字体 | 保留仓库原始 NEOScavenger.swf，检查 SDK 的 localFonts.ser，确认使用 tools/layout/build.sh。不要把 PROBE_OUT 指向原版 SWF |
| Playwright 下载失败或缺动态库 | 确认能访问 Playwright 下载源。若 Ubuntu 26.04 的依赖安装报错，分开运行 `python -m playwright install chromium` 和 `python -m playwright install-deps chromium`，按缺失库提示处理。已有可用 Linux Chromium 时直接设置 NEO_CHROMIUM |
| 自动化停在开场 | 检查 WSL 实际可用内存和 `/tmp` 空间。编译器使用 -Xmx3g。先只跑一项，确认浏览器能正常载入。个别 favicon.ico 或 neogame.xml 的 404 在云端也出现过，重点看 SWF、WASM、data 和 img 是否正常返回 |
| 脚本报错带 ^M 或找不到插入点 | 检查文件是否被转成 CRLF，或 AS3 更新后注入锚点发生变化。对照 inject.py 和 build.sh 检查，别直接改临时目录 |
| 关掉终端后配置丢失 | 新终端重新执行 `source ~/.config/neo-dev.sh`，再设置本次使用的 PROBE_OUT 和构建模式 |

开发页开启了网页与 SWF 的脚本互通，只在本机加载可信文件。保持 127.0.0.1 绑定，不需要把开发端口暴露到局域网。
