@echo off
chcp 65001 >nul
title ClassFlow Launcher
for /d %%D in ("%~dp099-*") do powershell -NoProfile -ExecutionPolicy Bypass -File "%%~fD\entry.ps1"
