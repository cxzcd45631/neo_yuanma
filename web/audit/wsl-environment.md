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

浏览器回放使用 Ubuntu 构建产物，不截图、不读取已有存档。以下入口提供临时端口和隔离浏览器。当前本地工具目录包含 `dist → linux-dist` 和 `standalone → linux-standalone` 两个符号链接，若重建本地环境需恢复它们。

```bash
.wsl-tools/venv/bin/python audit/run-wsl-smoke.py
```

本地依赖安装时如连接较慢，可临时使用可信国内镜像。切换来源时仍应核对锁文件、版本及可获得的校验值。Chromium 和 Node 等二进制下载不得仅凭镜像文件名认定完整。
