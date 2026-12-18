# PixiJS 同帧还原实验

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
