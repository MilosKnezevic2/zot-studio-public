@echo off
rem Zot Studio launcher: installs deps / builds the UI if needed, then starts Electron detached.
setlocal
cd /d "%~dp0"

if not exist "node_modules\" (
  echo [Zot Studio] Installing packages with npm install...
  call npm install
  if errorlevel 1 (
    echo [Zot Studio] npm install failed.
    pause
    exit /b 1
  )
)

set NEED_BUILD=0
if not exist "dist\index.html" set NEED_BUILD=1
if exist "tools\.rebuild" set NEED_BUILD=1

if "%NEED_BUILD%"=="1" (
  echo [Zot Studio] Building the UI with vite build...
  call npx vite build
  if errorlevel 1 (
    echo [Zot Studio] vite build failed.
    pause
    exit /b 1
  )
  if exist "tools\.rebuild" del /q "tools\.rebuild"
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo [Zot Studio] node_modules\electron\dist\electron.exe is missing. Run npm install.
  pause
  exit /b 1
)

start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
endlocal
exit /b 0
