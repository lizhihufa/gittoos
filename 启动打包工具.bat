@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 青枝打包工具

echo ========================================
echo   青枝打包工具
echo   A 全量安装包（轻量 / 完整 / Linux）
echo   B 差分补丁（旧 setup → 新 setup）
echo   C 前端热更新（zip + 清单）
echo   清理构建缓存 / 版本号同步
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
echo   【A 全量】选 Windows 轻量/完整（或 +Linux），点打包
echo       产物 → src-tauri\target\release\bundle\nsis\
echo   【C 热更】只改前端时：点「打包前端热更新 C」
echo       产物 → release\web\（qingzhi-web-*.zip + qingzhi-web.json）
echo   【B 差分】先有新旧 setup，再选包点「打包差分 B」
echo       产物 → release\delta\（qingzhi-delta.json + *.qbsdiff）
echo   【上传】使用青枝本地 GitHub 登录，一键传到 lizhihufa/gittoos Releases
echo       应用内按 C→B→A 自动选通道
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
