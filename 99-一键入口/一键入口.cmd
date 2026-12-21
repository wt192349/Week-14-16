@echo off
chcp 65001 >nul
title ClassFlow 一键入口
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0entry.ps1"
