@echo off
title Henderson's Thrift
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org then double-click this file again.
  start "" https://nodejs.org/en/download
  pause
  exit /b
)
if not exist node_modules (
  echo First run: installing the shop. This takes a minute...
  call npm install
  if errorlevel 1 (
    echo Install failed. Check your internet connection and try again.
    pause
    exit /b
  )
)
echo Starting Henderson's Thrift. Your browser will open by itself.
set OPEN_BROWSER=1
node server.js
pause
