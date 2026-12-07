@echo off
rem Opens the clickable Zot Studio UX mockup (no zot calls, demo data only).
cd /d %~dp0
if not exist node_modules\ call npm install
call npx vite build
if errorlevel 1 (
  echo Build failed.
  pause
  exit /b 1
)
set ZOT_STUDIO_MOCKUP=1
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
