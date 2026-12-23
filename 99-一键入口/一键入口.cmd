@echo off
chcp 65001 >nul
title ClassFlow Launcher
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0entry.ps1"
