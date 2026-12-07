@echo off
rem Builds the renderer into .tmp-b2 (never into dist). Output: tools\tests\out\b2-build.log
cd /d %~dp0..\..
call npx vite build --outDir .tmp-b2 --emptyOutDir > tools\tests\out\b2-build.log 2>&1
echo exit %errorlevel% >> tools\tests\out\b2-build.log
