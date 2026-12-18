@echo off
chcp 65001 >nul
title GuitarToolkit PC Web
cd /d "%~dp0"
"%~dp0GuitarToolkit.Web.exe" --open-browser
if errorlevel 1 (
  echo.
  echo 启动失败：如 8787 端口已被占用，请先关闭原来的工具箱窗口。
  echo 也可以运行 GuitarToolkit.Web.exe --port 8790 --open-browser 使用其他端口。
  pause
)
