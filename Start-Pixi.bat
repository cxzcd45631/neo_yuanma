@echo off
setlocal
pushd "%~dp0" || goto failed
where node.exe >nul 2>&1 || goto missing
where npm.cmd >nul 2>&1 || goto missing
node tools\pixi\start.mjs
if errorlevel 1 goto failed
popd
exit /b 0

:missing
echo Please install Node.js LTS for Windows including npm, then try again.
echo https://nodejs.org/
:failed
pause
exit /b 1
