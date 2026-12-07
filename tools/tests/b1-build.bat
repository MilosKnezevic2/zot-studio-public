@echo off
rem Builds the UI into .tmp-b1 (never into dist). Log: tools\tests\out\b1-build.log
cd /d %~dp0..\..
if not exist tools\tests\out mkdir tools\tests\out
call npx vite build --outDir .tmp-b1 --emptyOutDir > tools\tests\out\b1-build.log 2>&1
echo exit %errorlevel% >> tools\tests\out\b1-build.log
