@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 未检测到 Node.js。请先安装 Node 18 或更高版本后重试。
  pause
  exit /b 1
)
echo 正在启动 ClassFlow Live ...
start "" /b node server.js
timeout /t 3 >nul
start "" http://localhost:8787/?role=teacher
start "" http://localhost:8787/?role=student
echo.
echo 教师端与学生端已打开。关闭本窗口即停止服务。
pause
