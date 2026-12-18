# 每阶段运行原版 SWF 对照

> **自动化移植辅助工程**按[无图像识别的对照规划](porting-lab.md)执行，以动作回执和结构化状态作为证据。下文的截图步骤不适用于该工程。[运行命令、用例范围和证据限制](../tools/porting-lab/README.md)已单独整理，原有实测记录保持不变。

每个移植阶段实现后、提交前，都要重新运行仓库根目录的 [NEOScavenger.swf](../NEOScavenger.swf)，操作本阶段对应的功能，同步在网页版复测。这里的「原版 SWF」指仓库的汉化重编译版。记录使用的播放器和版本，Ruffle 模拟运行与原生 Adobe Flash Player 分开注明。

1. 先追踪 AS3 调用顺序和 XML 数值，写下要验证的初始条件、动作、成功与失败路径。保留旧档，用隔离的浏览器环境测试。
2. 在 SWF 与网页端尽量匹配地形、时段、天赋、负重和角色状态。执行相同动作，截取关键步骤前后的画面，记录界面提示、数值、消耗、回合与状态变化。地图或随机事件不同要说明。概率判定重复观察，单次结果不能证明概率公式。
3. 发现差异先回查源码和数据，修复后重新操作两端。区分「SWF 画面可见」「源码或 XML 推导」「网页适配」「尚未验证」。只看源码、通过自动化测试或复用上阶段截图都不能替代本次实测。
4. 在[进度文档](web-progress.md)记录播放器、复现步骤、双方结果、截图位置、剩余差异和下一步。若启动或操作受阻，记录具体报错、尝试过的解决办法及未覆盖项，不得标记为已对照。继续完成可执行的验证。通过后按阶段提交推送，核对远端提交号。

## Linux 上的复现方式

在完整仓库根目录用 Bash 执行。下例用临时目录提供本地静态资源，独立于网页移植工程。不要把播放器、依赖或运行时副本提交到仓库。

```bash
root="$PWD"
testdir=$(mktemp -d)
cd "$testdir" || exit 1
npm install --no-audit --no-fund --ignore-scripts @ruffle-rs/ruffle@0.8.0
for entry in NEOScavenger.swf getmods.php getimages.php data img; do
  ln -s "$root/$entry" .
done
cat > index.html <<'HTML'
<!doctype html><meta charset="utf-8">
<style>body{margin:0;background:#000}ruffle-player{display:block;width:100vw;height:100vh}</style>
<body><script src="node_modules/@ruffle-rs/ruffle/ruffle.js"></script>
<script>
const player = window.RufflePlayer.newest().createPlayer()
document.body.append(player)
player.ruffle().load({url:'NEOScavenger.swf',preferredRenderer:'wgpu-webgl',
  autoplay:'on',unmuteOverlay:'hidden',allowScriptAccess:false})
</script>
HTML
python3 -m http.server 8765 --bind 127.0.0.1
```

用支持 WebGL 的 Chromium 访问 `http://127.0.0.1:8765/`。无显示器环境可用 Playwright 启动独立 Chromium，必要时使用软件渲染。核对日志出现 `Used renderer: wgpu-webgl`。此环境的 canvas 和 webgl 后端曾在加载 61% 时报告 `Render backend does not support BitmapData.draw`。两个 PHP 文件按静态文本提供。首次请求 neogame.xml 返回 404 后应继续读 data/*.xml 和 img/。等待主菜单出现，不能只看加载进度。

开局可选「新的故事」，选择「藏匿技能」，确认两次放弃剩余天赋点。在冷冻舱选择藏匿，之后选择破窗离开，确认剧情和教程。地图右侧帐篷进入营地，绿色「歇息」结束回合，红色「睡觉」在疲劳足够后出现。测试结束关闭临时服务。
