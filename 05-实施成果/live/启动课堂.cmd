@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not detected. Install Node 18+ first, then retry.
  pause
  exit /b 1
)
echo Starting ClassFlow Live ...
start "" /b node server.js
timeout /t 3 >nul
start "" http://localhost:8787/?role=teacher
start "" http://localhost:8787/?role=student
echo.
echo Teacher and student pages are open. Close this window to stop the service.
pause
