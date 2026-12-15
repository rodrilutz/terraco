@echo off
setlocal
title Terraco
cd /d "%~dp0" || exit /b 1
set "PORT=4173"
set "HOST=127.0.0.1"
curl.exe --silent --fail --noproxy "*" --max-time 1 http://127.0.0.1:4173/rooms.js >nul 2>nul
if not errorlevel 1 (
    start "" "http://127.0.0.1:4173/"
    exit /b 0
)
node scripts/local.mjs --open
if errorlevel 1 pause
