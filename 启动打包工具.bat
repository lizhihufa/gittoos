@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 青枝打包工具

echo ========================================
echo   青枝打包工具
echo   A 安装包（轻量 / 完整 / Linux）
echo   清理构建缓存 / 版本号同步
echo   上传 GitHub Release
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
echo   【A 安装包】选 Windows 轻量/完整（或 +Linux），点打包
echo       产物 → src-tauri\target\release\bundle\nsis\
echo   【上传】使用青枝本地 GitHub 登录，传到 lizhihufa/gittoos Releases
echo       应用内更新：下载安装包后静默安装（优先轻量包）
echo.
echo 清理缓存会删掉 target 与 dist。
echo Linux 依赖 WSL（Ubuntu）内已装 Rust / Node / webkit。
echo 页面顶部有「执行列表」：可连续点打包，任务排队串行，执行中仍可操作。
echo 关闭本窗口即停止打包服务。
echo.

node "packager\server.mjs"
if errorlevel 1 (
  echo.
  echo 启动失败。
  pause
)
