# WSL Ubuntu 本地验证环境

本次环境安装在 `web/.wsl-tools/`，已加入 `.gitignore`，不影响 Windows 的 `node_modules`。当前为 Node.js 24.24.0、npm 11.21.3、Python 3.14、Playwright 1.66.0 和 Chromium 160.0.8195.19。Node 压缩包按官方 SHA-256 校验。Chromium 的完整浏览器和 headless-shell 均已安装，headless-shell 已通过启动与页面渲染验证。

在 WSL 中进入 `web/` 后设置路径。

```bash
export PATH="$PWD/.wsl-tools/node-v24.24.0-linux-x64/bin:$PWD/.wsl-tools:$PATH"
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.wsl-tools/browsers"
export PYTHONDONTWRITEBYTECODE=1
```

Ubuntu 的独立依赖位于 `.wsl-tools/deps/node_modules`。数据导入器当前使用项目 `node_modules` 中的纯 JavaScript XML 解析器。测试配置放在独立依赖目录，避免加载 Windows 的 Rollup 二进制。

```bash
node import-data.mjs
node --test audit/verify-source-inventory.mjs audit/verify-coverage.mjs
node .wsl-tools/deps/node_modules/vitest/vitest.mjs run --config .wsl-tools/deps/vitest.config.mjs
node .wsl-tools/deps/node_modules/typescript/bin/tsc --noEmit
node .wsl-tools/deps/node_modules/vite/bin/vite.js build --config .wsl-tools/deps/vite.config.mjs --outDir .wsl-tools/linux-dist
node .wsl-tools/deps/node_modules/vite/bin/vite.js build --mode standalone --config .wsl-tools/deps/vite.config.mjs --outDir .wsl-tools/linux-standalone
```

独立配置复制了当前 `vite.config.ts` 的构建选项。以后修改正式配置时应同步检查这份本地配置。它不会随仓库提交。

浏览器回放使用 Ubuntu 构建产物，不截图、不读取已有存档。`audit:ui` 会更新普通 `dist`；`run-wsl-smoke.py` 则读取本工具目录下 `dist → linux-dist` 和 `standalone → linux-standalone` 两个符号链接。因此发布回放前需先执行上面两条隔离 Vite 构建命令，不能只依赖 `audit:ui` 的普通构建。若重建本地环境需恢复符号链接。

```bash
.wsl-tools/venv/bin/python audit/run-wsl-smoke.py
```

`tests/release_smoke.py` 直接读取普通 `dist/` 和 `standalone/`，与上述隔离目录不同。`tests/mobile_performance.py` 也读取这两份普通构建，并将结果写入 `audit/mobile-performance.json`。性能采样应在其他浏览器回放结束后单独执行，避免并行 Chromium 影响帧间隔；报告只是本机触屏模拟，不是实体设备数据。

本地依赖安装时如连接较慢，可临时使用可信国内镜像。切换来源时仍应核对锁文件、版本及可获得的校验值。Chromium 和 Node 等二进制下载不得仅凭镜像文件名认定完整。

## 当前审计命令

本机 Windows 与 Ubuntu 共用工作区，项目 `node_modules` 是 Windows 安装。Ubuntu 可使用已安装的 Linux 原生依赖，进入 `web/` 后执行以下命令。`NODE_PATH` 用于 Rollup 的原生依赖查找，`PYTHON` 选用本地 Playwright 环境。

```bash
export PATH="$PWD/.wsl-tools/node-v24.24.0-linux-x64/bin:$PWD/.wsl-tools:$PATH"
export NODE_PATH="$PWD/.wsl-tools/deps/node_modules"
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.wsl-tools/browsers"
export PYTHON="$PWD/.wsl-tools/venv/bin/python"
npm run audit:ui
npm run audit:generate
npm run audit:check
npm test
```

`audit:ui` 自行构建普通版并重放，生成源码及产物指纹。执行前需有 Chromium，脚本通过 PATH 查找 `chromium`，也可使用 Playwright 安装的浏览器路径。旧版清单没有原版定义指纹，比较时显示未知，不能判定定义未变化。
