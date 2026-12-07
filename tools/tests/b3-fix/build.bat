@echo off
rem Builds the renderer into .tmp-b3 (never into dist). Log: tools\tests\out\b3-build.log
cd /d %~dp0..\..\..
if not exist tools\tests\out mkdir tools\tests\out
call npx vite build --outDir .tmp-b3 --emptyOutDir > tools\tests\out\b3-build.log 2>&1
echo BUILD-EXIT %ERRORLEVEL% >> tools\tests\out\b3-build.log
