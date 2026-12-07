@echo off
rem Builds the Windows installer into release\ . Log: tools\dist.log
cd /d %~dp0..
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npx vite build > tools\dist.log 2>&1
if errorlevel 1 goto done
call npx electron-builder --win --x64 --publish never >> tools\dist.log 2>&1
:done
echo exit=%errorlevel% >> tools\dist.log
