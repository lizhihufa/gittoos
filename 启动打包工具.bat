@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 青枝打包工具

echo ========================================
echo   青枝打包工具
echo   - Windows 轻量包 / 完整包（可同时打）
echo   - 一键打包 Windows + Linux
echo   - 清理构建缓存 / 版本号同步
echo ========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未找到 Node.js，请先安装 Node.js 后再试。
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo 首次使用，正在安装依赖…
  call npm install
  if errorlevel 1 (
    echo [错误] npm install 失败。
    pause
    exit /b 1
  )
  echo.
)

echo 正在启动网页端打包工具…
echo.
echo 浏览器打开后：
echo   - 可选 Windows 包类型：轻量 / 完整 / 轻量+完整
echo       轻量：*-setup-light.exe（安装时自动下载并静默装 WebView2）
echo       完整：*-setup-full.exe（内嵌 WebView2，安装时静默安装）
echo   - 主按钮：按所选类型打包，并可带上 Linux
echo       Windows → src-tauri\target\release\bundle\nsis\
echo       Linux   → src-tauri\target\release\bundle\deb\qingzhi_*.deb
echo   - 清理缓存会删掉 target 与 dist
echo.
echo Linux 依赖 WSL（Ubuntu）内已装 Rust / Node / webkit。
echo 关闭本窗口即停止打包服务。
echo.

node "packager\server.mjs"
if errorlevel 1 (
  echo.
  echo 启动失败。
  pause
)
