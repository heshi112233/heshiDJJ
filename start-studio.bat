@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 鹤诗的短视频剪辑工作台
echo ============================================================
echo   正在启动：鹤诗的短视频剪辑工作台 (批量粗剪 + GitHub 高星精剪)
echo ============================================================

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 goto :check_fallback_node
goto :check_deps

:check_fallback_node
if exist "C:\Program Files\nodejs\node.exe" goto :use_default_node
echo [错误] 未检测到 Node.js，请先安装 Node.js (v18+) 后重试。
pause
exit /b 1

:use_default_node
set "NODE_EXE=C:\Program Files\nodejs\node.exe"
set "PATH=C:\Program Files\nodejs;%PATH%"

:check_deps
if exist "node_modules" goto :start_studio
echo 首次启动，正在安装工作台依赖，请耐心等待...
call npm.cmd install --no-audit --no-fund
if errorlevel 1 goto :install_failed
goto :start_studio

:install_failed
echo [错误] 依赖安装失败，请检查网络连接后重试。
pause
exit /b 1

:start_studio
echo 正在启动本地视频引擎(3179)与前端工作台(5179)，就绪后自动打开浏览器...
"%NODE_EXE%" "scripts\dev.mjs"
if errorlevel 1 goto :start_failed
exit /b 0

:start_failed
echo [错误] 工作台服务启动失败，请查看上方报错信息。
pause
exit /b 1
