@echo off
cd /d %~dp0..
call npx vite build > tools\build.log 2>&1
echo exit=%errorlevel% >> tools\build.log
