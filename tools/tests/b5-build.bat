@echo off
rem b5: builds the renderer into .tmp-b5 (never into dist). Log: tools\tests\out\b5-build.log
cd /d %~dp0..\..
call npx vite build --outDir .tmp-b5 --emptyOutDir > tools\tests\out\b5-build.log 2>&1
if errorlevel 1 (echo BUILD FAILED) else (echo BUILD OK)
